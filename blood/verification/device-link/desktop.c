// Include the implementation to inject truncated/oversized frames *after*
// the normal send checks. No malformed-frame API is present in the app.
#ifndef STREAK_LINK_LOOPBACK_TEST
#error "This test must never open a LAN listener"
#endif
#include "../../app/device_link.c"
#include <assert.h>

static int next(uint64_t handle) {
    int step;
    while ((step = streak_link_step(handle)) == 0) usleep(1000);
    return step;
}

static void qr(const uint8_t *url, size_t length) {
    uint8_t matrix[57 * 57];
    assert(!streak_link_qr(url, length, matrix, 8));
    int side = (int)streak_link_qr(url, length, matrix, sizeof(matrix));
    assert(side > 0 && side <= 57);
    FILE *file = fopen("pair.pgm", "wb");
    assert(file);
    int edge = (side + 8) * 5;
    fprintf(file, "P5\n%d %d\n255\n", edge, edge);
    for (int y = 0; y < edge; y++) {
        for (int x = 0; x < edge; x++) {
            int row = y / 5 - 4, col = x / 5 - 4;
            bool black = row >= 0 && row < side && col >= 0 && col < side && matrix[row * side + col];
            fputc(black ? 0 : 255, file);
        }
    }
    assert(fclose(file) == 0);
}

static void roundtrip(uint64_t h) {
    uint8_t *buf = calloc(MAX_FRAME + 1, 1);
    assert(buf);
    assert(!streak_link_send(h, buf, 0) && !streak_link_send(h, buf, MAX_FRAME + 1));
    const size_t lengths[] = {1, 257, MAX_FRAME};
    for (size_t i = 0; i < sizeof(lengths) / sizeof(*lengths); i++) {
        assert(next(h) == 2);
        size_t size = streak_link_size(h);
        assert(size == lengths[i]);
        assert(!streak_link_read(h, buf, size - 1));
        assert(streak_link_read(h, buf, size));
        assert(!streak_link_read(h, buf, size));
        for (size_t j = 0; j < size; j++) {
            assert(buf[j] == (uint8_t)(j * 37 + 3));
            buf[j] ^= 0x80;
        }
        assert(streak_link_send(h, buf, size));
        assert(!streak_link_send(h, buf, size));
        memset(buf, 0, size);
        assert(next(h) == 3);
    }
    free(buf);
}

int main(int argc, char **argv) {
    assert(argc == 2);
    const char *mode = argv[1];
    alarm(20);
    uint64_t h = streak_link_open();
    assert(h);
    Link *link = (Link *)(uintptr_t)h;
    uint8_t url[128], code[6];
    size_t n = streak_link_url(h, url, sizeof(url));
    assert(n && !streak_link_url(h, url, n - 1));
    assert(!streak_link_code(h, code, sizeof(code)));
    if (!strcmp(mode, "tls12")) assert(SSL_set_max_proto_version(link->tls, TLS1_2_VERSION));
    if (!strcmp(mode, "qr")) qr(url, n);
    if (!strcmp(mode, "write-stop")) {
        int size = 65536;
        assert(!setsockopt(link->fd, SOL_SOCKET, SO_RCVBUF, &size, sizeof(size)));
    }
    if (!strcmp(mode, "expired")) {
        link->deadline = now_ms();
        assert(streak_link_step(h) == -1 && !streak_link_url(h, url, sizeof(url)));
        streak_link_close(h);
        printf("%.*s\n", (int)n, url);
        return 0;
    }
    printf("%.*s\n", (int)n, url);
    fflush(stdout);
    if (!strcmp(mode, "bad-pin")) {
        assert(next(h) == -1 && streak_link_step(h) == -1);
        assert(!streak_link_code(h, code, sizeof(code)));
        streak_link_close(h);
        return 0;
    }
    assert(next(h) == 1 && streak_link_code(h, code, sizeof(code)) == sizeof(code));
    assert(!streak_link_url(h, url, sizeof(url)));
    printf("%.*s\n", (int)sizeof(code), code);
    fflush(stdout);
    if (!strcmp(mode, "qr") || !strcmp(mode, "tls12")) {
        roundtrip(h);
    } else if (!strcmp(mode, "write-stop")) {
        // Stop consuming while the sender still has most of the packet.
        // The client must be able to cancel without help from the peer.
        while (!link->in.offset) {
            assert(streak_link_step(h) == 0);
            usleep(1000);
        }
        assert(!streak_link_size(h));
        puts("partial");
        fflush(stdout);
        assert(getchar() == 'X');
    } else if (!strcmp(mode, "empty") || !strcmp(mode, "oversize") ||
               !strcmp(mode, "truncated") || !strcmp(mode, "stall")) {
        assert(streak_link_send(h, code, 1));
        uint32_t length = htonl(!strcmp(mode, "empty") ? 0 : !strcmp(mode, "oversize") ? MAX_FRAME + 1 : 16);
        memcpy(link->out.data, &length, 4);
        assert(next(h) == 3);
        if (strcmp(mode, "truncated")) assert(next(h) == -1);
    } else {
        // A dropped client, a bad length or a partial upload is never a frame.
        assert(next(h) == -1 && !streak_link_size(h));
    }
    streak_link_close(h);
    return 0;
}
