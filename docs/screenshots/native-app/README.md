# Native app screens

The [Blood gallery](../../../tools/gallery/README.md) runs the production
view and model with deterministic replies from a test host. The two
comparisons use the same language, theme, character, study day and window
size at `0c76ef7` and `11767dd`. Phone images here use the Android model
with Linux font rendering. The multi-screen phone images reserve 28 and
24 logical points for the top and bottom system insets.

| Screen | What to check |
| --- | --- |
| [Friends before and after](friends.png) | At 830 × 635, sign-in fits its label, and the page explains sharing and invitations. |
| [Home before and after](home.png) | At 390 × 844, Anki's due count, today's work and the remaining personal goals are distinct. |
| [Desktop tasks](desktop.png) | Inspect a day, replay a medal, configure a desktop widget or learn about agent access. |
| [Phone tasks](phone.png) | Progress, widget settings, the settings index and both study goals. |
| [Phone details](details.png) | Browse dates, pan a zoomed widget, recover from an offline collection and add a widget manually. |
| [Friends states](access.png) | Recover from unavailable sign-in, choose a name, correct an invalid profile and retry a failed request. |
| [Russian at 320 × 680](russian.png) | Setup, sharing, empty ranking, invitations and agent approval on a small phone. |
| [Russian at 1440 × 900](decks.png) | Desktop deck selection with mixed-script names. The Japanese text uses Noto Sans CJK JP. |

## Reproduce the images

Run these commands from the repository root with the dependencies in the
[gallery guide](../../../tools/gallery/README.md). Each run writes PNGs,
semantic bounds and a manifest under `target/gallery`. The last command
groups the selected screens by task under `target/gallery/album`. It keeps
account identifiers, generated invitations and server addresses out of the images.

```sh
bun tools/gallery.ts --baseline --out before --pages friends-out,home --sizes 830,390
bun tools/gallery.ts --out pairs --compare before --pages friends-out,home --sizes 830,390
bun tools/gallery.ts --pages all --out after --smoke --insets 28,24
bun tools/gallery/album.ts
```

For large text, a short window and the on-screen keyboard, run these additional checks.

```sh
bun tools/gallery.ts --out large --sizes 320,390,830,1440,760x320,640x340 --language ru \
  --font-scale 200 --insets 28,24 --smoke --pages home,day,goals,widget,settings,friends-long,leaders-long
bun tools/gallery.ts --out landscape --sizes 915x412,740x360,640x320,540x320 --platform android \
  --language ru --font-scale 200 --insets 28,24 --smoke --pages home,day,settings,goals,widget,profile
bun tools/gallery.ts --out keyboard --sizes 320,390 --insets 32,314 --tabs 2 \
  --smoke --pages decks,goals,profile,invite,interval,invite-preview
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
weeks. On a phone, tap the calendar or **Browse days** to open the
same details with larger previous and next controls. Select **Today**
to jump to the current date. Tap **Done** or outside the controls to close.

On phones, open **Friends** and choose **Ranking**. Back returns to Friends.
Entering through **Settings → Friends account** keeps Friends selected and
returns to Settings when you leave. On Linux, Ranking and Friends each
have a dedicated navigation item.

The in-app widget preview keeps the launcher's proportions. A localized
caption repeats small metrics in app text that follows the user's font
size. The four stationery illustrations belong to app screens and occupy
a separate image slot from widget and character textures.
