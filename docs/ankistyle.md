# AnkiStyle files

A `.ankistyle` file carries the active widget design. V1 covers the original compact and tall choices, palette and background transparency. V2 adds a custom default, exact sizes or inclusive ranges, including their drawings, normalized pixel layers and font masks. Built-in resources come from the recipient’s installed app. Every included custom character carries both poses. Check all art and literal text for personal details before sharing.

See [Share a widget](widget-sharing.md) for the English and Russian user flows.

The file leaves out study history, targets, decks, accounts, device settings, position, pin IDs, custom names and local identifiers. Design dimensions and exact logical size rules are part of the drawing. The app creates and reads the file locally. Any app or document provider you choose can retain a copy.

## V2 wire format

The entire file is limited to 16 MiB. All binary lengths and the checksum use little-endian unsigned 32-bit integers. The [file codec](../blood/shared/portable_file.blood) and [media codec](../blood/shared/portable_media.blood) are shared by Linux and Android.

| Order | Field |
| --- | --- |
| 1 | Ten ASCII bytes `ANKISTYLE2` |
| 2 | Header length and canonical UTF-8 JSON, at most 256 KiB |
| 3 | Waiting and happy frames for each included custom character in header order |
| 4 | Length and frame for each distinct private image, in first-reference order across saved designs and layers |
| 5 | Length and glyph atlas for each distinct private font in the same traversal order |
| 6 | CRC-32 of all preceding bytes including the signature |

The exact header fields are `compact`, `tall`, `transparency`, `character`, `custom` and `library`. The library contains only assigned saved documents, one optional default source, exact rules and optional `ranges`. Each range carries a source and an area with inclusive `minWidth`, `minHeight`, `maxWidth` and `maxHeight`. Exact matches win and ranges cannot overlap. The app exports a selected individual widget as a standalone default, leaving its launcher ID and other widgets behind. A document can include a `style` object with `character` and `transparency`. Older documents inherit the package values and keep their original IDs. The library accepts at most 12 saved designs, 32 exact rules, 32 ranges, 24 distinct layer images and 24 distinct font atlases. At most 32 custom characters can be referenced. A single [layer document](widget-designer.md#portable-document-v1) is still version 1 and limited to 16 KiB, 32 layers, four private images and two private fonts. The file version and drawing version are independent.

Each pixel frame has width and height followed by row-major straight RGBA bytes. Both dimensions are 1–384 and must agree with the character metadata when present. Fully transparent pixels have zero RGB. Fonts are validated [ASFT masks](../blood/shared/lettering.blood) with at most 512 glyphs and 2 MiB each before and after bounded decompression. No source font program, file path, image container, executable code or remote resource is loaded from the design.

The writer gives layouts, layers and characters neutral names, rewrites references and computes stable keys from the normalized contents and order. The receiver re-derives those keys and the complete allowlisted header. Orphan designs, missing or surplus media, duplicate or unrecognized fields, bad references, invalid masks, unsupported versions and trailing bytes are refused. User-entered text in actual layers remains visible data, even when a responsive rule hides it at the current size.

The [active design projection](../blood/shared/portable_library.blood) includes both poses for each named character layer. A layer that follows the selected character, an assigned built-in layout or a size without a visible custom layout also requires the selected pair. If no rule needs that pair, the header carries its built-in palette and omits the private portraits. The sender checks coverage over all supported logical sizes, including responsive layer boundaries and exact overrides. An extra theme selected for a peer session never expands a file export.

## V1 wire format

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

The exact file size is 42 plus 8 times the total number of pixels, up to 2,359,338 bytes for two 384 × 384 poses.

The short form for built-ins is exactly 21 ASCII bytes. `AS1-` precedes the eight digits at offsets 10–17, a hyphen and the eight checksum digits. The reader restores the signature and sixteen zero dimension digits before validating the complete file with the same decoder. Custom images cannot travel in a code.

## Import boundary

1. The host bounds each read and retains the selected bytes in memory. The shared parser validates structure and content. The preview uses a separate resource cache and sample data. Cancelling leaves local files and settings unchanged.
2. **Add to collection** is the default. The other actions are **Use on this widget** and **Replace setup**. Saving becomes available once the selected preview has rendered. The app checks the ticket, allocation and local edits, then matches the digest against the retained file before writing. It never reopens a picker path after approval.
3. The app validates the complete file and installs only media referenced by the resulting local settings. Matching stored content is reused. A collision with different bytes fails. Each character directory is staged as a complete pair. Each normalized layer asset is created exclusively and synced before publishing settings. A failed preference write removes files created by this import. A process kill can leave unused private files. Startup can recover unreferenced design assets from the saved library.

CRC-32 detects accidental damage. Anyone can recompute it. The format provides no authentication or content moderation. Pixels can depict sensitive or misleading content, and arbitrary information can be encoded in visible pixel values. Treat files as untrusted and import them through the app’s preview.

Run `blood test --frozen blood/shared/{design_file,portable,studio}_tests.blood --timeout 120` to check the wire examples, bounds, round trips, malformed inputs and private storage behavior.
