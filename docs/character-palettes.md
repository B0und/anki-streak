# Add a built-in character palette

For a personal character that uses an existing palette, see [Add a custom character](../README.md#add-a-custom-character).

1. Add the character to `themes` and `themeOrder` in [themes.ts](../src/themes.ts). Choose a six-digit sRGB seed from the artwork. Set each portrait's aspect ratio to its width divided by its height.
2. Put the waiting and happy portraits in [drawable-nodpi](../modules/anki-activity/android/src/main/res/drawable-nodpi/). Use unique lossless WebP files up to 800,000 bytes each. Match the resource names in `themes`. [Gradle generates the portrait bindings](../tools/nsh/widgetResources.ts).
3. Add the launcher and foreground PNGs to the same directory. Use [Emilia's adaptive icon](../modules/anki-activity/android/src/main/res/drawable-anydpi-v26/launcher_emilia.xml) as a template. Define the new [background color](../modules/anki-activity/android/src/main/res/values/launcher_colors.xml).
4. Register a disabled `.Launcher_<id>` alias in the [Android manifest](../host/src/main/AndroidManifest.xml). [WidgetTheme.kt](../host/src/main/java/WidgetTheme.kt) enables the alias when the user selects that palette.
5. Run `bun run palettes:generate` and `bun run check:portraits`. Commit the [generated palettes](../src/character-palettes.ts) with the artwork and theme.

The [palette generator](../tools/widget/palettes.ts) keeps each color's OKLCH lightness, applies the seed's hue, and scales chroma to fit sRGB. It checks text contrast and the order of review-history colors in both app modes.

The checks assume opaque backgrounds. [Compare both moods on the launcher](widget-screenshots.md) with the intended wallpaper and transparency.
