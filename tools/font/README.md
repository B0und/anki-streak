# Widget fonts

Run the converter on the agent's computer with a trusted, licensed local TTF or OTF file. It needs a C compiler, pkg-config, FreeType and zlib. App builds use the two checked-in Roboto atlases directly.

```sh
tools/font/pack.sh ./MySerif.ttf ./regular.asfont
tools/font/pack.sh ./MySerif-Bold.otf ./bold.asfont 700 "Ω Σ"
```

In an approved Agent session, call `begin_widget_font_upload` and PUT the resulting atlas to the one-time upload URL. Set the text layer's `font` to `font-` followed by the returned asset ID. Keep the original font on the computer. Prepare a separate atlas for each actual weight or italic face.

The optional third argument is the face's native weight, defaulting to 400. A heavier layer weight expands its mask before scaling. A lighter layer weight keeps the native stroke. The fourth argument adds characters from a UTF-8 sample. The default subset includes printable ASCII, most Latin-1, Cyrillic covering Russian, and common punctuation. Missing characters fall back to the corresponding Roboto weight. This single-line format has no contextual shaping, ligatures, color emoji or font programs.

## Rebuild the bundled faces

```sh
tools/font/pack.sh blood/fonts/Roboto-Regular.ttf tools/font/Roboto-Regular.asfont
tools/font/pack.sh blood/fonts/Roboto-Bold.ttf tools/font/Roboto-Bold.asfont 700
blood test --frozen blood/shared/lettering_tests.blood
```

## Version 1 format

Each atlas starts with four ASCII bytes `ASFT`, a version byte `01`, then one zlib stream. Both the file and decompressed stream are limited to 2 MiB. All fields are little-endian. The stream begins with two unsigned 16-bit integers for glyph count (1–512) and native weight (100–900). Records follow in strictly increasing Unicode scalar order.

Each record contains a 32-bit scalar, a 16-bit positive advance in 26.6 fixed point, signed 16-bit left and top bearings, and unsigned 16-bit width and height. The next `width × height` bytes are a top-to-bottom, row-major coverage mask at 112 pixels per em, with no row padding. A value of 255 means full coverage. Each side is limited to 224 pixels. Spaces use zero-sized masks. The reader rejects malformed records, duplicate characters and trailing data.
