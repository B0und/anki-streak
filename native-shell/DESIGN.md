# Anki Streak design system

This document describes the native-shell (NSH TSX) interface. The Android launcher
widget and app shell share the same character palettes. On the NSH side, the
established look is a calm, personal study companion: a large character portrait and
streak number anchor Home, cards group settings and actions, and each character owns
a light/dark palette with warm surfaces and a strong accent.

## Targets and layout

- Primary target: Android phones in the host app. Touch targets default to 48 dp /
  48 pt (`min-h-12`), and bottom sheets handle secondary choices.
- Desktop and web share the same token classes and semantic controls: keyboard focus
  is visible (`focus-visible:outline-2 ... outline-ring`), pressable rows get hover
  washes, and overlays use the NSH base dismissal model. The interface is responsive
  to `windowSize()` and the existing 640 pt content column.
- Layout keeps the existing structure: 20 pt page insets (18 pt on Settings), cards
  with 16 pt padding and 12 pt internal gaps, 48 pt controls, 56–60 pt rows, 64 pt
  cards, and a compact 17-week history grid. Settings groups use 20 pt corners; cards
  use 16 pt; controls and inputs use 12 pt; small nested parts use 10 pt; sheets use
  24 pt.

## Theme tokens

`nsh.json` defines the default Miku light/dark tokens for class checking and the
first frame. `theme.ts` converts every character palette (`palettes[id].app.light`
and `.dark`) into the same semantic roles and applies it through `setTheme`. The
light and dark maps stay separate, so `setColorScheme` switches appearance natively
without JavaScript. The mounted `App` root calls `useAppTheme()` once (and owns the
reactive `setColorScheme` effect); screens do not register theme effects and
`theme.ts` does not mutate the theme at import time. The saved character palette
therefore applies everywhere, including onboarding, Progress, and the award screen,
and follows palette and light/dark changes reactively.

| Role | Character palette source / value | Used for |
| --- | --- | --- |
| `background` / `foreground` | palette `background` / `text` | window ground and primary text |
| `card` / `card-foreground` | palette `surface` / `text` | cards, rows, sheets, dialogs |
| `popover` / `popover-foreground` | palette `surface` / `text` | overlay surfaces |
| `primary` / `primary-foreground` | palette `accent` / `onAccent` | primary actions, selected states, focus ring |
| `secondary`, `muted`, `accent` | palette `subtle` | subtle action/selection/hover washes |
| `muted-foreground` | palette `muted` | secondary copy, icons at rest |
| `border` / `input` | palette `line` | hairlines, input borders |
| `ring` | palette `accent` | keyboard focus ring |
| `hero` | palette `hero` | streak hero, portrait badge, selected tile (text uses `foreground` / `primary`, never `card-foreground`) |
| `destructive` / `destructive-foreground` | fixed accessible light/dark red | destructive confirmations |
| `reward-ink` | fixed light/dark stamp ink | review stamp illustration |
| `scrim` | `#00000099` | modal and sheet backdrops |
| `category-purple`, `category-blue`, `category-rose`, `category-amber`, `category-teal` | fixed accessible light/dark hues | Settings category icon badges |
| `radius`, `radius-small`, `radius-card`, `radius-panel`, `radius-sheet` | 12 / 10 / 16 / 20 / 24 pt | shape hierarchy |

## Token exceptions

- Raw color literals live only in theme definitions (`theme.ts`, `nsh.json`),
  generated character data (`generated/data.ts`), and illustration canvases.
- Data colors remain data: the history heatmap and legend read `colors().heat` (the
  character's generated heat scale); its cell geometry (rounded 3 pt chart squares
  with computed side length) is likewise a dense-chart exception.
- Medal and portrait/art canvases keep their illustration colors in `art.tsx` and
  `medal.tsx`; the review stamp receives `reward-ink`.
- The award screen in `App.tsx` retains its fixed art-directed backdrop and cream ink
  (`#231713`, `#FFF3CE`, `#E0C9B4`) to match the medal illustration.
- `App.tsx`'s legacy shell sections (onboarding Intro, Progress quest rows, header,
  StudyRefresh, screen ground, and award layout) still use `colors()` palette values
  and inline geometry/type rather than token classes (including the 640 pt content
  column, header sizes 23/28/30 pt, Progress row/bar geometry, the Intro 238 pt media
  cap, and the award screen backdrop/cream ink); those palette reads follow the saved
  character and light/dark reactively. Refactored feature screens do not introduce
  raw colors outside these documented sources.
- Literal geometry exceptions are limited to chart/illustration/widget-preview
  boundaries: `Home.tsx` keeps the computed 17-week heatmap cell size, 26 pt weekday
  lane, 3 pt gaps, 3 pt cell corners and 11 pt legend swatches, plus the 48/52 hero
  portrait/streak split, 84% milestone bar and 76 pt streak numeral; `Widget.tsx`
  mirrors Android widget bounds and aspect in its preview (168/188 pt preview height,
  bounds scaling, 16 pt or square preview corners, 36 pt sample art in a 44 pt box,
  and the 112 × 120 portrait crop); `Social.tsx` skeleton bars use percentage widths
  in the loading placeholders.
- Motion scale values are tokens too: `Button` uses the documented 0.98 press scale
  (`active:scale-[0.98]`, not a Tailwind scale step), while `IconButton` uses
  Tailwind's `scale-95`; reduced motion resets both to 1.

## The `ui` layer

All reusable presentation lives in `ui.tsx`; feature screens compose these controls
and layout/text-token classes rather than importing controls from `nsh/base` or
hand-building controls from pressable views.

| Component | Wraps / purpose | Variants and states |
| --- | --- | --- |
| `Card`, `Label`, `IconBadge`, `StatusCard` | Surface, secondary copy, icon badge, status row | token surfaces/radii; active status border |
| `Button` | `nsh/base` `Button` | `primary`, `default`, `ghost`, `destructive`; `default` 48 pt or `large` 56 pt; disabled, busy (busy disables presses to prevent double-submit), icon/detail |
| `IconButton` | `nsh/base` `Button` | 48 × 48 pt square, `default`/`ghost`/`primary`, selected; used for the header back action |
| `Pressable` | `nsh/base` `Button` | `plain`, `row`, `card`, `quiet`; hover/pressed feedback, focus ring with `insetFocus` for clipped cells, disabled/selected states, used for custom rows/cells and achievement rows |
| `NavigationRow` | `nsh/base` `Button` | 60 pt Settings list row with leading icon/tone, summary, divider, stacked layout |
| `TabBar`, `TabItem` | `nsh/base` `Tabs` + `Tab` | 56 pt bottom navigation with roving arrow/Home/End focus, selected state, hover/pressed wash, focus ring |
| `Choices` | `nsh/base` `RadioGroup` + `Radio` | `segmented`, `filled`, `tiles`; horizontal arrow axis, required localized group name and per-option accessible labels |
| `RadioList`, `RadioRow`, `RadioCard` | `nsh/base` `RadioGroup` + `Radio` | 56 pt rows/cards, standalone/grouped, media/tile cards; vertical default axis, required localized group name; hover/pressed washes; media card uses inset focus inside its clipping radius |
| `CheckRow` | `nsh/base` `Checkbox` | 56 pt checked row with Lucide icon indicator and hover/pressed washes |
| `SwitchRow` | `nsh/base` `Switch` | labeled 48 pt row with trailing switch, token track/thumb, and hover/pressed wash |
| `Input` | `nsh/base` `Input` | `field` and `metric` variants, focus border/ring, placeholder token |
| `Slider` | `nsh/base` `Slider` | token track, indicator, range, thumb, drag states |
| `BottomSheet`, `ModalDialog` | `nsh/base` `Sheet`, `Dialog` | shared scrim, sheet surface, title/description, safe-area footer padding |

Icons are drawn from `art.tsx`/`iconPaths.ts` (Lucide geometry) through `Icon`; no
glyph characters or emoji are used as GUI icons. Buttons use the default cursor;
only URLs and external resources would use a link style.

## Interaction and accessibility

- Every action in the feature screens is a `nsh/base` control through `ui`: roles,
  names, checked/selected/busy/disabled states, keyboard activation and overlay
  focus/dismissal come from the base elements. Icon-only controls pass
  `accessibilityLabel`.
- Focus rings use `focus-visible` with `outline-ring`; scrolling/clipped rows fall
  back to an inset ring from NSH so keyboard focus remains visible. Dense history
  cells, media cards with `overflow-hidden`, and grouped/tab controls explicitly use
  inset focus rings.
- App shell back, bottom tabs, and achievement rows use the shared `IconButton`,
  `TabBar`/`TabItem`, and `Pressable` controls so keyboard activation, focus rings,
  selected/disabled states, and screen-reader names match the feature screens.
  `Tabs` activates on arrow/Home/End focus moves; when the dirty Goals guard holds a
  tab change, focus can keep moving across the pending tabs, cancel returns focus to
  the currently selected tab, and discard focuses the selected destination tab so
  focus and page stay in sync.
- Every `RadioGroup` has a localized accessible name and the axis matching its
  layout: horizontal for `Choices`, vertical for `RadioList`.
- Press feedback is a quiet wash plus scale (0.98) on buttons (0.95 on icon buttons)
  and a stronger wash on tabs, rows, switches, check rows, cards and plain pressables;
  the dense heatmap cells fall back to the 90 → 70 percent opacity range because their
  inline data background wins over class washes. Disabled controls suppress
  hover/press and dim.
- Touch targets are 48 pt by default (`Button`, `IconButton`, `Choices`, `CheckRow`,
  `SwitchRow`, inputs, sheet actions, `Slider`). Rows are 56–60 pt and cards 64 pt. The 17-week
  history heatmap is a dense data grid exception; cells keep their chart geometry
  with hit slop and selection border and are still exposed as named buttons.
- Translations and accessibility labels use Lingui runtime macros (`msg`, `plural`)
  at callsites with the compiled catalogs in `src/locales`; `store.ts` exposes the
  locale-bound `t` helper for NSH callsites. Visual refactors do not change copy or
  test selectors.

## Motion inventory

Motion is native (NSH transitions/animations and base overlay motion). Tokens are
Tailwind's `duration-150 ease-out` for control feedback, `animate-pulse` for
skeletons, and the native base timings for overlays; `motion-reduce:*` turns
transitions/animations off.

| Change | Motion / tool | Reduced motion |
| --- | --- | --- |
| Button hover/pressed/disabled; icon button press | color wash + press scale 0.98 / 0.95, `duration-150 ease-out` | transition off, scale 1 |
| Pressable row/card/quiet/plain hover/press | token color wash; heatmap cells use opacity 90 → 70, `duration-150 ease-out`; rows do not scale | transition off |
| Choice/radio/checkbox/switch selection and hover/press | background/border color transition 150 ms; hover/pressed muted washes on rows/cards/switch/check; switch track color + thumb translate 150 ms | transition off, thumb jumps |
| Bottom tab selection and hover/press | shared `Tab` selected color transition 150 ms; hover/pressed muted washes; arrow / Home / End move focus natively (no sliding indicator) | transition off |
| Slider thumb hover/press/drag | thumb scale 1.05 / 1.1, follows pointer in the same frame; range updates immediately | transition off |
| Sheet open/close; dialog open/close | `nsh/base` `Sheet` slide/backdrop fade and `Dialog` slide; backdrop scrim fades | base motion becomes instant |
| Loading friend board | three skeleton rows `animate-pulse` | `animate-none` |
| Home refresh indicator | `createMotion({ enter: 'spin' })` loop while saved Home data is checking/refreshing | spin lands at rest |
| Home streak count | 950 ms `requestAnimationFrame` count-up when celebration starts | immediate final count |
| Award celebration | 2100 ms canvas medal/particles animation in `medal.tsx`; award screen appears at once | static medal (animation skipped) |
| Onboarding step, page, and palette changes | content and token re-theme at once (sibling state; no slide), matching the existing navigation and screen layout | same (instant) |
| Busy label, progress fills, history selection | instant text/width/border updates; values track state without transition | same (instant) |
| Achievement replay | row press feedback, then award screen and medal animation; locked rows are disabled | no scale/wash transition; static medal |

No sound is part of the current design. Loading/progress uses existing status text
and animation only where a wait is real (board fetch, refresh indicator, award
celebration).

## Verification procedure

1. `bun run nsh check native-shell` and `bun run nsh build native-shell` for types
   and class warnings.
2. Headless `nsh test` flows for the shared controls, sheets/dialogs, theme switch
   and dark appearance.
3. On the Android target, walk Home, Widget, Settings overview/subpages, Friends,
   and the celebrate screen in light and dark with at least two character palettes;
   check both languages and keyboard/back behavior where available.
4. Run the repository `bun run check` and Maestro flows centrally before release.

## Linux desktop

Use a persistent 68 pt navigation rail with a selected icon and a dedicated
Settings action at the bottom. Each destination replaces the main screen.
The Today view uses a wide character banner, three horizontal study metrics
and a 17-week history grid. Compact actions use the existing hover, focus and
pressed states. Keep the existing celebration and reduced-motion behavior.
Navigation swaps content without moving the rail or sliding panels over it.
