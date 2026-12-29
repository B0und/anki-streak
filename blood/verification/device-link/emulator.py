"""An isolated desktop peer for the Android Maestro flow, loopback only.

No release hooks or Anki Streak services. The Android emulator aliases
10.0.2.2 to 127.0.0.1. Only a disposable certificate and the invitation
are ever written here. Both synthetic portraits stay in memory.
"""
import hashlib
import json
import secrets
import socket
import ssl
import struct
import subprocess
import sys
from pathlib import Path


def portrait(happy):
    # A small moon with two visibly distinct expressions, straight RGBA.
    edge = 160
    pixels = bytearray(struct.pack("<II", edge, edge))
    for j in range(edge):
        y = j - 82
        for i in range(edge):
            x = abs(i - 80)
            color = (0, 0, 0, 0)
            if x*x + y*y < 72**2:
                color = (255, 207, 97, 255) if happy else (162, 199, 255, 255)
                if (x - 44)**2 + (y - 11)**2 < 10**2:
                    color = (255, 144, 138, 255)
                eye = (x - 26)**2 + (y + 10)**2 < 7**2 if happy else abs(y + 9) < 3 and abs(x - 26) < 10
                mouth = x < 23 and abs(y - (29 - x*x/39 if happy else 21)) < 3
                if eye or mouth:
                    color = (38, 34, 69, 255)
            pixels.extend(color)
    return bytes(pixels)


def text(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def control(kind, transfer=0, manifest=""):
    return text(dict(kind=kind, transfer=transfer, manifest=manifest)).encode()


def send(peer, data):
    peer.sendall(struct.pack(">I", len(data)) + data)


def read(peer, count):
    data = bytearray()
    while len(data) < count:
        part = peer.recv(count - len(data))
        if not part:
            raise ConnectionError("Phone disconnected early")
        data.extend(part)
    return bytes(data)


def receive(peer):
    size, = struct.unpack(">I", read(peer, 4))
    if not 0 < size <= 1024 * 1024:
        raise ValueError("Unexpected frame size")
    return read(peer, size)


def fixture():
    identifier = "custom-00112233445566778899aabbccddeeff"
    theme = dict(id=identifier, name="Orbit", palette="roxy",
                 waitingWidth=160, waitingHeight=160, happyWidth=160, happyHeight=160)
    return dict(version=1, appearance="system", compactLayout="studyPulse", tallLayout="focus",
                character=identifier, transparency=30, reviewTarget=20, newTarget=5, streakTarget=7,
                milestone="firstReview", animate="on", custom=[theme])


def exchange(peer, digits):
    setup = fixture()

    def packet():
        manifest = text(setup).encode()
        return b"\0" + struct.pack("<I", len(manifest)) + manifest + portrait(False) + portrait(True)

    send(peer, digits.encode())
    if receive(peer) != control("confirm"):
        raise ValueError("Expected confirmation")
    send(peer, control("confirm"))
    send(peer, control("offer", 1, text(setup)))
    if receive(peer) != control("accept", 1):
        raise ValueError("Expected explicit approval")
    send(peer, packet())
    if receive(peer) != control("applied", 1):
        raise ValueError("Expected durable phone save")
    # Maestro selects a built-in on Android. The unselected custom theme
    # and both original files must still come back byte for byte.
    setup["character"] = "miku"
    frame = receive(peer)
    transfer = json.loads(frame)["transfer"]
    if not isinstance(transfer, int) or transfer <= 0 or frame != control("offer", transfer, text(setup)):
        raise ValueError("Unexpected settings or private fields in the phone's offer")
    send(peer, control("accept", transfer))
    if receive(peer) != packet():
        raise ValueError("Expected changed settings and both unchanged images")
    send(peer, control("applied", transfer))
    if peer.recv(1):
        raise ValueError("Unexpected traffic after disconnect")
    print("OK: approved, saved, changed on Android, both images returned, disconnected.")


def main(root):
    pem, key = root / "leaf.pem", root / "key.pem"
    subprocess.run(["openssl", "req", "-new", "-x509", "-nodes", "-days", "1",
                    "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
                    "-subj", "/CN=Anki Streak Test", "-keyout", key, "-out", pem],
                   check=True, stderr=subprocess.DEVNULL)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(pem, key)
    pin = hashlib.sha256(ssl.PEM_cert_to_DER_cert(pem.read_text())).hexdigest()
    key.unlink()
    pem.unlink()
    digits = f"{secrets.randbelow(1000000):06d}"
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.settimeout(180)
        listener.listen(1)
        port = listener.getsockname()[1]
        invitation = f"ankistreak://pair/v1/10.0.2.2/{port}/{pin}"
        (root / "pair.tmp").write_text(f"{invitation}\n{digits[:3]} {digits[3:]}\n")
        (root / "pair.tmp").rename(root / "pair")
        client, _ = listener.accept()
    with client:
        client.settimeout(90)
        with context.wrap_socket(client, server_side=True) as peer:
            exchange(peer, digits)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
