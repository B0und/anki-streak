# Native app screens

The [Blood gallery](../../../tools/gallery/README.md) runs the production
view and model with deterministic replies from a test host. The two
comparisons use the same language, theme, character, study day and window
size at `0c76ef7` and `38e9af1`. Phone images here use the Android model
with Linux font rendering. The multi-screen phone images reserve 28 and
24 logical points for the top and bottom system insets.

| Screen | What to check |
| --- | --- |
| [Friends before and after](friends.png) | At 830 × 635, sign-in fits its label, and the page explains sharing and invitations. |
| [Home before and after](home.png) | At 390 × 844, Anki's due count, today's work and the remaining personal goals are distinct. |
| [Desktop tasks](desktop.png) | Inspect a day, replay a medal, configure a desktop widget or start an agent session. |
| [Phone tasks](phone.png) | Progress, widget settings, the settings index and both study goals. |
| [Friends states](access.png) | The directory, account settings, an incoming invitation and retry after a failed request. |
| [Russian at 320 × 680](russian.png) | Setup, sharing, ranking, an invite link and agent approval on a small phone. |
| [Russian at 1440 × 900](decks.png) | Desktop deck selection with mixed-script names. The Japanese text uses Noto Sans CJK JP. |

## Reproduce the images

Run these commands from the repository root with the dependencies in the
[gallery guide](../../../tools/gallery/README.md). Each run writes PNGs,
semantic bounds and a manifest under `target/gallery`. The two comparison
images above are from `pairs/`. The other sheets group native captures by
task and reduce them to their logical dimensions.

```sh
bun tools/gallery.ts --baseline --out before --pages friends-out,home --sizes 830,390
bun tools/gallery.ts --out pairs --compare before --pages friends-out,home --sizes 830,390
bun tools/gallery.ts --pages all --out after --smoke --insets 28,24
bun tools/gallery.ts --out large --sizes 320,390,830,1440,760x320 --language ru \
  --font-scale 200 --insets 28,24 --smoke --pages home,day,goals,widget,settings,friends-long,leaders-long
```

## Working with the shared UI

The [theme](../../../blood/shared/theme.blood) defines the type roles,
character palettes, motion preference and spacing. [Controls](../../../blood/shared/controls.blood)
own their input targets, disabled states, accessible labels and feedback.
Use the measured label width to decide when adjacent actions should stack.
The [shell](../../../blood/shared/shell.blood) bounds the study area at
1040 logical points. Narrower forms keep its leading edge. Content scrolls
between the toolbar and the phone navigation.

On Linux, use **Ctrl+1** through **Ctrl+7** for Today, Widget, Progress,
Ranking, Friends, Agent and Settings. **Ctrl+R** refreshes study data or
the current Friends list. **Ctrl++**, **Ctrl+−** and **Ctrl+0** adjust or
reset the text size. Within history, arrow keys move between days and
weeks. On a phone, **Browse days** opens the same details with larger
previous and next controls.

The in-app widget preview keeps the launcher's proportions. A localized
caption repeats small metrics in app text that follows the user's font
size. The four stationery illustrations belong to app screens and occupy
a separate image slot from widget and character textures.
