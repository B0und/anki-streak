#define _GNU_SOURCE
#include "device_link.h"
#include <arpa/inet.h>
#include <errno.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <openssl/err.h>
#include <openssl/rand.h>
#include <openssl/ssl.h>
#include <qrencode.h>
#include <stdio.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

enum {
    MAX_FRAME = 16 * 1024 * 1024, INVITE_MS = 300000, HANDSHAKE_MS = 10000,
    FRAME_MS = 60000, IDLE_MS = 900000
};

typedef struct {
    uint8_t *data;
    size_t size, offset;
    uint64_t deadline;
} Frame;

typedef struct {
    enum { LISTENING, HANDSHAKE, SEND_CODE, CONNECTED, FAILED } phase;
    int fd;
    uint32_t address, mask;
    SSL *tls;
    BIO *net;
    char url[128], code[7];
    uint64_t deadline;
    uint32_t header;
    size_t header_at;
    Frame in, out;
} Link;

static uint64_t now_ms(void) {
    struct timespec time;
    clock_gettime(CLOCK_BOOTTIME, &time);
    return (uint64_t)time.tv_sec * 1000 + time.tv_nsec / 1000000;
}

static bool private_ip(uint32_t ip) {
    return ip >> 24 == 10 || ip >> 20 == 0xac1 || ip >> 16 == 0xc0a8;
}

#ifndef STREAK_LINK_LOOPBACK_TEST
static bool choose_interface(Link *link) {
    struct ifaddrs *list;
    if (getifaddrs(&list) != 0) return false;
    int best = 0;
    for (struct ifaddrs *it = list; it; it = it->ifa_next) {
        const unsigned int required = IFF_UP | IFF_RUNNING | IFF_BROADCAST;
        if (!it->ifa_addr || !it->ifa_netmask || it->ifa_addr->sa_family != AF_INET ||
            (it->ifa_flags & required) != required || (it->ifa_flags & (IFF_LOOPBACK | IFF_POINTOPOINT))) continue;
        uint32_t ip = ntohl(((struct sockaddr_in *)it->ifa_addr)->sin_addr.s_addr);
        uint32_t mask = ntohl(((struct sockaddr_in *)it->ifa_netmask)->sin_addr.s_addr);
        if (!private_ip(ip) || !mask || ~mask < 3) continue;
        const char *name = it->ifa_name;
        int priority = !strncmp(name, "wl", 2) ? 3 :
            (!strncmp(name, "en", 2) || !strncmp(name, "eth", 3)) ? 2 : 1;
        if (priority > best) {
            link->address = ip;
            link->mask = mask;
            best = priority;
        }
    }
    freeifaddrs(list);
    return best != 0;
}
#endif

static bool local_peer(const Link *link, uint32_t ip) {
    return private_ip(ip) && ip != link->address && ((ip ^ link->address) & link->mask) == 0 &&
        (ip & ~link->mask) != 0 && (ip | link->mask) != UINT32_MAX;
}

// Nothing is written to a key file or the system trust store. The QR carries
// the SHA-256 pin of this one leaf. Only this SSL object keeps the key alive.
static bool identity(Link *link, char pin[65]) {
    SSL_CTX *ctx = SSL_CTX_new(TLS_server_method());
    EVP_PKEY *key = EVP_PKEY_Q_keygen(NULL, NULL, "EC", "prime256v1");
    X509 *cert = X509_new();
    X509_NAME *subject = X509_NAME_new();
    unsigned char digest[EVP_MAX_MD_SIZE];
    unsigned int length;
    bool ok = false;
    if (!ctx || !key || !cert || !subject || !X509_set_version(cert, 2) ||
        !ASN1_INTEGER_set(X509_get_serialNumber(cert), 1) ||
        !X509_gmtime_adj(X509_getm_notBefore(cert), -300) || !X509_gmtime_adj(X509_getm_notAfter(cert), 3600) ||
        !X509_NAME_add_entry_by_txt(subject, "CN", MBSTRING_ASC,
            (const unsigned char *)"Anki Streak", -1, -1, 0) ||
        !X509_set_subject_name(cert, subject) || !X509_set_issuer_name(cert, subject) || !X509_set_pubkey(cert, key) ||
        X509_sign(cert, key, EVP_sha256()) <= 0 ||
        !X509_digest(cert, EVP_sha256(), digest, &length) || length != 32 ||
        !SSL_CTX_use_cert_and_key(ctx, cert, key, NULL, 1) ||
        !SSL_CTX_set_min_proto_version(ctx, TLS1_2_VERSION) ||
        !SSL_CTX_set_cipher_list(ctx, "ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384") ||
        !SSL_CTX_set_num_tickets(ctx, 0)) goto done;
    SSL_CTX_set_options(ctx, SSL_OP_NO_TICKET | SSL_OP_NO_RENEGOTIATION | SSL_OP_NO_COMPRESSION);
    SSL_CTX_set_session_cache_mode(ctx, SSL_SESS_CACHE_OFF);
    link->tls = SSL_new(ctx);
    BIO *internal;
    if (!link->tls || !BIO_new_bio_pair(&internal, 0, &link->net, 0)) goto done;
    SSL_set_bio(link->tls, internal, internal);
    SSL_set_mode(link->tls, SSL_MODE_ENABLE_PARTIAL_WRITE);
    SSL_set_accept_state(link->tls);
    for (unsigned int i = 0; i < length; i++) snprintf(pin + 2 * i, 3, "%02x", digest[i]);
    ok = true;
done:
    X509_NAME_free(subject);
    X509_free(cert);
    EVP_PKEY_free(key);
    SSL_CTX_free(ctx);
    return ok;
}

static void drop(Frame *frame) {
    OPENSSL_clear_free(frame->data, frame->size);
    *frame = (Frame){0};
}

void streak_link_close(uint64_t handle) {
    Link *link = (Link *)(uintptr_t)handle;
    if (!link) return;
    if (link->fd >= 0) close(link->fd);
    SSL_free(link->tls);
    BIO_free(link->net);
    drop(&link->in);
    drop(&link->out);
    OPENSSL_clear_free(link, sizeof(*link));
}

uint64_t streak_link_open(void) {
    Link *link = OPENSSL_zalloc(sizeof(*link));
    if (!link) return 0;
    link->fd = -1;
#ifdef STREAK_LINK_LOOPBACK_TEST
    link->address = INADDR_LOOPBACK;
    link->mask = 0xff000000;
#else
    if (!choose_interface(link)) goto fail;
#endif
    char pin[65], ip[INET_ADDRSTRLEN];
    struct sockaddr_in local = { .sin_family = AF_INET, .sin_addr.s_addr = htonl(link->address) };
    socklen_t size = sizeof(local);
    link->fd = socket(AF_INET, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (link->fd < 0 || !identity(link, pin) ||
        bind(link->fd, (struct sockaddr *)&local, size) != 0 ||
        getsockname(link->fd, (struct sockaddr *)&local, &size) != 0 || listen(link->fd, 1) != 0 ||
        !inet_ntop(AF_INET, &local.sin_addr, ip, sizeof(ip))) goto fail;
    snprintf(link->url, sizeof(link->url), "ankistreak://pair/v1/%s/%u/%s", ip, ntohs(local.sin_port), pin);
    link->deadline = now_ms() + INVITE_MS;
    return (uintptr_t)link;
fail:
    streak_link_close((uintptr_t)link);
    return 0;
}

uint64_t streak_link_url(uint64_t handle, uint8_t *out, uint64_t cap) {
    const Link *link = (Link *)(uintptr_t)handle;
    if (!link || link->phase != LISTENING || !out) return 0;
    size_t length = strlen(link->url);
    if (length > cap) return 0;
    memcpy(out, link->url, length);
    return length;
}

uint64_t streak_link_qr(const uint8_t *url, uint64_t length, uint8_t *out, uint64_t cap) {
    if (!url || !out || !length || length > 128) return 0;
    QRcode *qr = QRcode_encodeData((int)length, url, 0, QR_ECLEVEL_M);
    if (!qr) return 0;
    uint64_t side = qr->width;
    if (side * side > cap) side = 0;
    for (uint64_t i = 0; i < side * side; i++) out[i] = qr->data[i] & 1;
    QRcode_free(qr);
    return side;
}

static bool retry(void) {
    return errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR;
}

static int accept_peer(Link *link) {
    struct sockaddr_in peer = {0};
    socklen_t size = sizeof(peer);
    int fd = accept4(link->fd, (struct sockaddr *)&peer, &size, SOCK_NONBLOCK | SOCK_CLOEXEC);
    if (fd < 0) return retry() ? 0 : -1;
    uint32_t ip = ntohl(peer.sin_addr.s_addr);
    bool allowed = local_peer(link, ip);
#ifdef STREAK_LINK_LOOPBACK_TEST
    allowed = ip == INADDR_LOOPBACK;
#endif
    if (size != sizeof(peer) || peer.sin_family != AF_INET || !allowed) {
        close(fd);
        return 0;
    }
    close(link->fd);
    link->fd = fd;
    link->phase = HANDSHAKE;
    link->deadline = now_ms() + HANDSHAKE_MS;
    return 0;
}

// A bounded OpenSSL BIO pair lets us use MSG_NOSIGNAL without changing the
// process's signal handlers. Always drain TLS output, even on WANT_READ.
static int pump(Link *link) {
    char *buf;
    int progress = 0;
    int n = BIO_nread0(link->net, &buf);
    if (n > 0) {
        int sent = (int)send(link->fd, buf, n, MSG_NOSIGNAL);
        if (sent > 0 && BIO_nread(link->net, &buf, sent) == sent) progress = 1;
        else if (sent >= 0 || !retry()) return -1;
    }
    n = BIO_nwrite0(link->net, &buf);
    if (n > 0) {
        int got = (int)recv(link->fd, buf, n, 0);
        if (got > 0 && BIO_nwrite(link->net, &buf, got) == got) progress = 1;
        else if (got >= 0 || !retry()) return -1;
    }
    return progress;
}

static bool queue(Link *link, const uint8_t *data, size_t length) {
    if (!data || !length || length > MAX_FRAME || link->out.data) return false;
    uint8_t *buffer = OPENSSL_malloc(4 + length);
    if (!buffer) return false;
    uint32_t header = htonl((uint32_t)length);
    memcpy(buffer, &header, 4);
    memcpy(buffer + 4, data, length);
    link->out = (Frame){ .data = buffer, .size = 4 + length, .deadline = now_ms() + FRAME_MS };
    return true;
}

static bool blocked(SSL *tls, int result) {
    int reason = SSL_get_error(tls, result);
    return reason == SSL_ERROR_WANT_READ || reason == SSL_ERROR_WANT_WRITE;
}

static int handshake(Link *link) {
    ERR_clear_error();
    int result = SSL_accept(link->tls);
    if (result != 1) return blocked(link->tls, result) ? 0 : -1;
    uint32_t code;
    do {
        if (RAND_bytes((uint8_t *)&code, sizeof(code)) != 1) return -1;
    } while (code >= 4294000000u);
    snprintf(link->code, sizeof(link->code), "%06u", code % 1000000u);
    link->phase = SEND_CODE;
    return queue(link, (const uint8_t *)link->code, 6) ? 1 : -1;
}

static int receive(Link *link) {
    Frame *in = &link->in;
    const bool header = link->header_at < 4;
    if (!header && (!in->data || in->offset >= in->size)) return -1;
    uint8_t *dest = header ? (uint8_t *)&link->header + link->header_at : in->data + in->offset;
    size_t n, remaining = header ? 4 - link->header_at : in->size - in->offset;
    ERR_clear_error();
    int result = SSL_read_ex(link->tls, dest, remaining, &n);
    if (result != 1) return blocked(link->tls, result) ? 0 : -1;
    if (header) {
        if (!link->header_at) in->deadline = now_ms() + FRAME_MS;
        link->header_at += n;
        if (link->header_at == 4) {
            in->size = ntohl(link->header);
            if (!in->size || in->size > MAX_FRAME) return -1;
            in->data = OPENSSL_malloc(in->size);
            if (!in->data) return -1;
        }
    } else {
        in->offset += n;
    }
    return 1;
}

static int step(Link *link) {
    uint64_t now = now_ms();
    if (now >= link->deadline || (link->in.deadline && now >= link->in.deadline) ||
        (link->out.deadline && now >= link->out.deadline)) return -1;
    if (link->phase == LISTENING) return accept_peer(link);
    // Keep each poll bounded, including when both peers have a full frame.
    for (int i = 0; i < 32; i++) {
        int progress = pump(link);
        if (progress < 0) return -1;
        if (link->phase == HANDSHAKE) {
            int result = handshake(link);
            if (result < 0) return -1;
            if (!result && !progress && !BIO_pending(link->net)) return 0;
            continue;
        }
        Frame *out = &link->out;
        if (out->data && out->offset < out->size) {
            ERR_clear_error();
            size_t n;
            int result = SSL_write_ex(link->tls, out->data + out->offset, out->size - out->offset, &n);
            if (result == 1) {
                out->offset += n;
                progress = 1;
            } else if (!blocked(link->tls, result)) return -1;
        }
        if (out->data && out->offset == out->size && !BIO_pending(link->net)) {
            drop(out);
            link->deadline = now + IDLE_MS;
            if (link->phase == SEND_CODE) {
                link->phase = CONNECTED;
                return 1;
            }
            return 3;
        }
        if (link->phase == CONNECTED) {
            if (link->in.data && link->in.offset == link->in.size) return 2;
            int result = receive(link);
            if (result < 0) return -1;
            if (link->in.data && link->in.offset == link->in.size) {
                link->deadline = now + IDLE_MS;
                return 2;
            }
            progress |= result;
        }
        if (!progress) break;
    }
    return 0;
}

int32_t streak_link_step(uint64_t handle) {
    Link *link = (Link *)(uintptr_t)handle;
    if (!link || link->phase == FAILED) return -1;
    int event = step(link);
    if (event < 0) {
        link->phase = FAILED;
        close(link->fd);
        link->fd = -1;
    }
    return event;
}

uint64_t streak_link_code(uint64_t handle, uint8_t *out, uint64_t cap) {
    const Link *link = (Link *)(uintptr_t)handle;
    if (!link || link->phase != CONNECTED || !out || cap < 6) return 0;
    memcpy(out, link->code, 6);
    return 6;
}

uint64_t streak_link_size(uint64_t handle) {
    const Link *link = (Link *)(uintptr_t)handle;
    if (!link || link->phase != CONNECTED || link->in.offset != link->in.size) return 0;
    return link->in.size;
}

bool streak_link_read(uint64_t handle, uint8_t *out, uint64_t cap) {
    Link *link = (Link *)(uintptr_t)handle;
    size_t n = streak_link_size(handle);
    if (!n || !out || cap < n) return false;
    memcpy(out, link->in.data, n);
    drop(&link->in);
    link->header_at = 0;
    return true;
}

bool streak_link_send(uint64_t handle, const uint8_t *data, uint64_t length) {
    Link *link = (Link *)(uintptr_t)handle;
    return link && link->phase == CONNECTED && queue(link, data, length);
}
