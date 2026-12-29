# AnkiStyle v1

A `.ankistyle` file carries one widget design. Both layout choices, a palette and the background transparency travel together. Built-in artwork uses the recipient’s installed assets. A custom design includes the actual pixels of both poses, including the pose that is currently hidden. Check both images for personal details before sharing them.

See [Share a widget](widget-sharing.md) for the English and Russian user flows.

The file leaves out study history, targets, decks, accounts, device settings, position, size, custom names and local identifiers. The app creates and reads the file locally. Any app or document provider you choose can retain a copy.

## Wire format

The file starts with the ten ASCII bytes `ANKISTYLE1`. Every subsequent byte is an ASCII digit `0`–`9` or uppercase `A`–`F`. Each field is a zero-padded hexadecimal number, most significant digit first. The format has no optional sections, spaces, byte order mark or final newline.

| Byte offset | Width in bytes | Field |
| --- | --- | --- |
| 0 | 10 | Fixed signature and version |
| 10 | 2 | Palette ID |
| 12 | 2 | Compact layout ID |
| 14 | 2 | Tall layout ID |
| 16 | 2 | Background transparency, 0 to 100 percent (`00`–`64`) |
| 18 | 4 | Waiting width |
| 22 | 4 | Waiting height |
| 26 | 4 | Happy width |
| 30 | 4 | Happy height |
| 34 | 8 per pixel | Waiting pixels followed by happy pixels |
| Last 8 | 8 | CRC-32 of every preceding byte, including the signature |

Palette IDs `00` through `08` map in order to `miku`, `2b`, `emilia`, `rudeus`, `roxy`, `sylphiette`, `eris`, `ruijerd` and `astolfo`. Layout IDs `00` through `04` map to `current`, `focus`, `first`, `dailyQuests` and `studyPulse`. Only compact layouts allow `04`. The CRC uses the reflected IEEE polynomial `0xEDB88320`, with the check value `CBF43926` for `123456789`.

All four dimensions are zero for a built-in design. Otherwise both poses must be present. Each side is 1–384 pixels and the longer side may be at most 32 times the shorter. Each pixel is eight digits of straight `RRGGBBAA`, left to right and top to bottom. A pixel with zero alpha must be `00000000`. The writer clears hidden RGB when converting old art.

The exact file size is 42 plus 8 times the total number of pixels, up to 2,359,338 bytes for two 384 × 384 poses. The following complete file selects the default design.

```text
ANKISTYLE1000000000000000000000000D19F934F
```

The short form for built-ins is exactly 21 ASCII bytes. `AS1-` precedes the eight digits at offsets 10–17, a hyphen and the eight checksum digits. The reader restores the signature and sixteen zero dimension digits before validating the complete file with the same decoder. The example above becomes `AS1-00000000-D19F934F`. Custom images cannot travel in a code.

## Import boundary

1. The host limits reads before passing the bytes to Blood. The parser checks the signature, alphabet, IDs, dimensions, exact length, checksum and transparent pixels before it allocates either pose. It rejects trailing bytes and unknown versions.
2. The app previews the validated data in memory. It never evaluates file content, resolves links from it, unpacks archives or invokes an image decoder for this format.
3. After confirmation, a custom import rechecks both frames and stages them in a fresh private directory. Only a complete pair is promoted. The app chooses a random local ID and fixed filenames. Each stored frame has two little-endian 32-bit dimensions followed by straight RGBA bytes.

CRC-32 detects accidental damage. Anyone can recompute it. The format provides no authentication or content moderation. Pixels can depict sensitive or misleading content, and arbitrary information can be encoded in visible pixel values. Treat files as untrusted and import them through the app’s preview.

Run `blood test blood/shared/design_file_tests.blood --frozen` to check the wire examples, bounds, round trips, malformed inputs and private storage behavior.
