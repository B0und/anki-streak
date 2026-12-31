"""An isolated desktop peer for the Android Maestro flow, loopback only.

No release hooks or Anki Streak services. The Android emulator aliases
10.0.2.2 to 127.0.0.1. Only a disposable certificate and the invitation
are ever written here. Both synthetic portraits stay in memory.
"""
import hashlib
import json
import os
import secrets
import socket
import ssl
import struct
import subprocess
import sys
import zlib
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


def packet(manifest, assets):
    header = manifest.encode()
    frame = b"\0" + struct.pack("<I", len(header)) + header + assets
    # Copying a v1 style on Android upgrades the reply to v2, even if the
    # selected widget needs no portrait files. Every v2 frame ends in a CRC.
    if json.loads(manifest)["version"] == 2:
        frame += struct.pack("<I", zlib.crc32(frame))
    return frame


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


def receive(peer, limit=1024 * 1024):
    size, = struct.unpack(">I", read(peer, 4))
    if not 0 < size <= limit:
        raise ValueError("Unexpected frame size")
    return read(peer, size)


def fixture():
    identifier = "custom-00112233445566778899aabbccddeeff"
    theme = dict(id=identifier, name="Orbit", palette="roxy",
                 waitingWidth=160, waitingHeight=160, happyWidth=160, happyHeight=160)
    return dict(version=1, appearance="system", compactLayout="studyPulse", tallLayout="focus",
                character=identifier, transparency=30, reviewTarget=20, newTarget=5, streakTarget=7,
                milestone="firstReview", animate="on", custom=[theme])


def trial():
    # A synthetic packet from the isolated Agent + native peer journey.
    path = os.environ.get("SYNC_PACKET")
    if not path:
        return fixture(), portrait(False) + portrait(True)
    with Path(path).open("rb") as source:
        raw = source.read(16 * 1024 * 1024 + 1)
    if not 9 < len(raw) <= 16 * 1024 * 1024 or raw[0] != 0:
        raise ValueError("Invalid trial.packet size or signature")
    end = 5 + struct.unpack_from("<I", raw, 1)[0]
    if end > min(5 + 256 * 1024, len(raw) - 4) or zlib.crc32(raw[:-4]) != struct.unpack_from("<I", raw, -4)[0]:
        raise ValueError("Invalid trial.packet header length or checksum")
    setup = json.loads(raw[5:end])
    if (setup.get("version") != 2 or text(setup).encode() != raw[5:end]
            or setup.get("character") != fixture()["custom"][0]["palette"]
            or setup.get("custom") != []
            or [entry["design"]["name"] for entry in setup["library"]["saved"]] != ["Night sky"] * 2):
        raise ValueError("Use trial.packet from the isolated native peer journey")
    return setup, raw[end:-4]


def check_return(original, assets, manifest):
    if original["version"] == 2:
        if manifest != text(original):
            raise ValueError("The complete imported setup changed")
        return assets
    # The legacy fixture makes its first independent copy on Android.
    # An unpinned preview creates an exact rule. A real home screen
    # widget travels alone, with no local pin ID or unused Orbit art.
    offer = json.loads(manifest)
    library = offer["library"]
    if set(library) != {"saved", "sizes", "fallback"} or len(library["saved"]) != 1:
        raise ValueError("Expected one portable style and no private assignments")
    item, = library["saved"]
    design = item["design"]
    if (set(item) != {"id", "design"} or design["style"] != {"character": "miku", "transparency": 30}
            or design["name"] not in ("Study Pulse · Miku", "Daily Focus · Miku")
            or not any(layer.get("image") == "character" for layer in design["layers"])):
        raise ValueError("The copy lost its drawing, artwork or transparency")
    expected = dict(original, version=2, library=library)
    if library["fallback"]:
        if library["fallback"] != item["id"] or library["sizes"]:
            raise ValueError("An independent widget leaked neighboring settings")
        expected.update(character="miku", custom=[])
        assets = b""
    elif library["sizes"] != [dict(width=design["width"], height=design["height"], source=item["id"])]:
        raise ValueError("Expected an exact rule for the preview size")
    if offer != expected or manifest != text(offer):
        raise ValueError("Unexpected settings or private fields in the phone's offer")
    return assets


def exchange(peer, digits, setup, assets):
    send(peer, digits.encode())
    if receive(peer) != control("confirm"):
        raise ValueError("Expected confirmation")
    send(peer, control("confirm"))
    send(peer, control("offer", 1, text(setup)))
    if receive(peer) != control("accept", 1):
        raise ValueError("Expected explicit approval")
    send(peer, packet(text(setup), assets))
    if receive(peer) != control("applied", 1):
        raise ValueError("Expected durable phone save")
    frame = receive(peer)
    offer = json.loads(frame)
    transfer = offer["transfer"]
    manifest = offer["manifest"]
    if type(transfer) != int or transfer <= 0 or frame != control("offer", transfer, manifest):
        raise ValueError("Invalid offer")
    returned = check_return(setup, assets, manifest)
    send(peer, control("accept", transfer))
    expected = packet(manifest, returned)
    if receive(peer, len(expected)) != expected:
        raise ValueError("Expected the accepted settings and only the active media")
    send(peer, control("applied", transfer))
    if peer.recv(1):
        raise ValueError("Unexpected traffic after disconnect")
    print(f"OK: v{setup['version']} approved, saved, {len(returned)} referenced media bytes returned, disconnected.")


def main(root):
    setup, assets = trial()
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
            exchange(peer, digits, setup, assets)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
