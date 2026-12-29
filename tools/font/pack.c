// Offline FreeType adapter. The app receives only coverage masks and metrics.
#include <ft2build.h>
#include FT_FREETYPE_H
#include <locale.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <wchar.h>
#include <zlib.h>

enum { EM = 112, LIMIT = 2 * 1024 * 1024, MAX_GLYPHS = 512 };
static uint8_t raw[LIMIT], packed[LIMIT];
static size_t used = 4;

static void put16(int n) {
    uint16_t bits = (uint16_t)n;
    raw[used++] = (uint8_t)bits;
    raw[used++] = (uint8_t)(bits >> 8);
}

static int order(const void *a, const void *b) {
    wchar_t x = *(const wchar_t *)a, y = *(const wchar_t *)b;
    return (x > y) - (x < y);
}

int main(int argc, char **argv) {
    if (argc != 4) return 1;
    char *end;
    long weight = strtol(argv[2], &end, 10);
    if (*end || weight < 100 || weight > 900) {
        fputs("Expected a weight from 100 to 900.\n", stderr);
        return 1;
    }

    // Include enough punctuation and numerals for both app locales. The
    // optional UTF-8 sample lets a designer add just the other glyphs used.
    setlocale(LC_CTYPE, "");
    wchar_t codes[2 * MAX_GLYPHS];
    size_t n = mbstowcs(codes, argv[3], MAX_GLYPHS + 1);
    if (n > MAX_GLYPHS) {
        fputs("Expected up to 512 extra characters in a UTF-8 locale.\n", stderr);
        return 1;
    }
    for (int c = 32; c <= 126; c++) codes[n++] = c;
    for (int c = 160; c <= 255; c++) if (c != 173) codes[n++] = c;
    for (int c = 0x400; c <= 0x45f; c++) codes[n++] = c;
    for (const wchar_t *s = L"–—‘’“”„•… ‰₽€№↑↓−∞≤≥●�"; *s; s++) codes[n++] = *s;
    qsort(codes, n, sizeof(*codes), order);

    FT_Library lib;
    FT_Face face;
    if (FT_Init_FreeType(&lib) || FT_New_Face(lib, argv[1], 0, &face) ||
        !FT_IS_SCALABLE(face) || FT_Select_Charmap(face, FT_ENCODING_UNICODE) ||
        FT_Set_Pixel_Sizes(face, 0, EM)) {
        fputs("Could not load a scalable Unicode typeface.\n", stderr);
        return 1;
    }
    int count = 0, visible = 0;
    for (size_t i = 0; i < n; i++) {
        uint32_t c = codes[i];
        if ((i && codes[i - 1] == codes[i]) || c < 32 || (c >= 127 && c < 160)) continue;
        FT_UInt id = FT_Get_Char_Index(face, c);
        if (!id || FT_Load_Glyph(face, id, FT_LOAD_NO_HINTING | FT_LOAD_NO_BITMAP)) continue;
        FT_GlyphSlot g = face->glyph;
        if (g->advance.x <= 0 || g->advance.x > EM * 2 * 64 ||
            g->metrics.width > 2 * EM * 64 || g->metrics.height > 2 * EM * 64 ||
            FT_Render_Glyph(g, FT_RENDER_MODE_NORMAL)) continue;
        FT_Bitmap m = g->bitmap;
        if (m.pixel_mode != FT_PIXEL_MODE_GRAY || m.pitch < (int)m.width ||
            g->bitmap_left < -EM || g->bitmap_left > EM ||
            g->bitmap_top < -EM || g->bitmap_top > 2 * EM ||
            m.width > 2 * EM || m.rows > 2 * EM || m.width * 16 > g->advance.x) continue;
        if (c == 32 || c == 160 || c == 0x202f) {
            m.width = m.rows = 0;
        } else {
            int ink = 0;
            for (unsigned y = 0; y < m.rows; y++)
                for (unsigned x = 0; x < m.width; x++) ink |= m.buffer[y * m.pitch + x];
            if (!ink) continue;
            visible++;
        }
        if (count == MAX_GLYPHS || used + 14 + m.width * m.rows > LIMIT) {
            fputs("Face exceeds the atlas limit. Use a smaller subset.\n", stderr);
            return 1;
        }
        put16((int)(c & 0xffff));
        put16((int)(c >> 16));
        put16((int)g->advance.x);
        put16(g->bitmap_left);
        put16(g->bitmap_top);
        put16((int)m.width);
        put16((int)m.rows);
        for (unsigned y = 0; y < m.rows; y++) {
            for (unsigned x = 0; x < m.width; x++) raw[used++] = m.buffer[y * m.pitch + x];
        }
        count++;
    }
    FT_Done_Face(face);
    FT_Done_FreeType(lib);
    if (!visible) {
        fputs("No supported characters in this font.\n", stderr);
        return 1;
    }
    size_t size = used;
    used = 0;
    put16(count);
    put16((int)weight);
    uLongf bytes = LIMIT - 5;
    if (compress2(packed, &bytes, raw, size, Z_BEST_COMPRESSION) != Z_OK ||
        fwrite("ASFT\1", 1, 5, stdout) != 5 || fwrite(packed, 1, bytes, stdout) != bytes ||
        fflush(stdout)) return 1;
    fprintf(stderr, "%d glyphs, %lu bytes\n", count, bytes + 5);
    return 0;
}
