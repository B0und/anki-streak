# Native app screens

The [Blood gallery](../../../tools/gallery/README.md) runs the production
view and model with deterministic replies from a test host. The two
comparisons use the same language, theme, character, study day and window
size at `0c76ef7` and `7809e7f`. Phone images here use the Android model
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
| [Russian at 200% text size](large.png) | At 830 × 635, inspect a day, place a desktop widget, edit goals and decide an Agent request. |
| [Phone in landscape](landscape.png) | At 640 × 320, study, edit goals, open Friends or create an invite with the smaller vertical space. |
| [Phone in landscape at 200%](short.png) | At 540 × 320, check both goal editors, the Agent request and client, the 1:1 widget preview and sign-in with an invite. |

## Reproduce the images

Run these commands from the repository root with the dependencies in the
[gallery guide](../../../tools/gallery/README.md). Each run writes PNGs,
semantic bounds and a manifest under `target/gallery`. The last command
groups the selected screens by task under `target/gallery/album`. It keeps
account identifiers, generated invitations and server addresses out of the images.

```sh
bun tools/gallery.ts --baseline --out before --pages friends-out,home --sizes 830,390
bun tools/gallery.ts --out pairs --compare before --pages friends-out,home --sizes 830,390
bun tools/gallery.ts --pages all --out after --smoke --journeys --traverse --insets 28,24
bun tools/gallery.ts --out large --sizes 830 --language ru --font-scale 200 --traverse \
  --pages day,widget,goals,agent-approval-notice
bun tools/gallery.ts --out landscape --sizes 640x320 --platform android --language ru --insets 28,24 \
  --smoke --traverse --pages home,goals,friends-out,invite
bun tools/gallery.ts --out short --sizes 540x320 --platform android --language ru --insets 28,24 \
  --font-scale 200 --theme light --portrait miku --smoke --traverse --pages goals,agent-approval,widget-inspect,friends-out
bun tools/gallery/album.ts after pairs large landscape short
```

For large text, a short window and the on-screen keyboard, run these additional checks.

```sh
bun tools/gallery.ts --out large-all --sizes 320,390,830,1440,760x320,640x340 --language ru \
  --font-scale 200 --insets 28,24 --smoke --traverse --pages home,day,goals,widget,settings,friends-long,leaders-long
bun tools/gallery.ts --out landscape-large --sizes 915x412,740x360,640x320,540x320 --platform android \
  --language ru --font-scale 200 --insets 28,24 --smoke --traverse --pages home,day,settings,goals,widget,profile
bun tools/gallery.ts --out keyboard --sizes 320,390 --insets 32,314 --tabs 2 \
  --smoke --traverse --pages decks,goals,profile,invite,interval,invite-preview,invite-code-out
```

## Working with the shared UI

The [theme](../../../blood/shared/theme.blood) defines the type roles,
character palettes, motion preference and spacing. [Controls](../../../blood/shared/controls.blood)
own their input targets, disabled states, accessible labels and feedback.
Use the measured label width to decide when adjacent actions should stack.
The [shell](../../../blood/shared/shell.blood) bounds the study area at
1040 logical points and centers short forms. Content scrolls between the
toolbar and the phone navigation. When the bottom labels outgrow a single
row, two rows keep all five destination names visible.

On Linux, use **Ctrl+1** through **Ctrl+7** for Today, Widget, Progress,
Ranking, Friends, Agent and Settings. **Ctrl+R** refreshes study data or
the current Friends list. **Ctrl++**, **Ctrl+−** and **Ctrl+0** adjust or
reset the text size. Settings lists the shortcuts. **Appearance** also
has controls for changing text size. Open the connection status in the
sidebar for setup and recovery steps, including when saved totals are visible.

Tab and Shift+Tab reveal controls as you move through a list. A group of
goal presets takes one Tab stop. Use the arrow keys to select a value or
Home and End for the first and last choices. Leaving an edited form
shows the saved and draft values together before you discard changes.
On Today and Progress, **Study in Anki** sits next to the due count.
When Anki is offline, Today labels the saved data. **Daily goals** shows the
remaining personal target and how many of those cards should be new.
The two segmented meters show progress. The streak milestone is separate.
Within history, arrow keys move between days and weeks. On a phone,
tap a cell for its date or open **Browse days** for larger controls.
Step one day at a time or use **−7d** and **+7d** to move by a week.
An outline marks today and a dot marks the selected day. When viewing
an older date, use the separate **Today**
button to return. Tap **Done** or outside the controls to close.

On phones, open **Friends** and choose **Ranking**. Back returns to Friends.
Entering through **Settings → Friends account** keeps Friends selected and
returns to Settings when you leave. On Linux, Ranking and Friends each
have a dedicated navigation item. **Use invite code** also works before
sign-in. An invitation can be dismissed. Adding a friend requires a
separate confirmation after signing in and completing a profile. Check
the sharing details at confirmation. Friends see your name and, if you
share your streak, its length and last check time. If Android
recreates the screen during confirmation, the app checks the sender again.
The [signed-out invite journey](../../../.maestro/blood-preauth.yaml)
uses the disposable Friends fixture and the test APK. It rotates to
landscape and back both before sign-in and at the named confirmation.
Cancel leaves the invite unaccepted and the streak private.

The in-app widget preview keeps the launcher's proportions. A localized
caption repeats small metrics in app text that follows the user's font
size. **Layout** presents five compact designs or four tall designs.
**Inspect** shows the widget dimensions and current zoom. Short windows
start at 1:1. After you zoom or pan, rotation preserves your choice. Choose
**1:1** for actual size or **Fit** for the entire widget. Drag, use the
on-screen pan buttons or move with the arrow keys to inspect details.
If the Android launcher rejects a pin request, the manual steps identify
the exact launcher entry, **Compact (4×1)** or **Tall (4×2)**.

Run the [rotation journey](../../../.maestro/blood-rotation.yaml) on
the English test AVD with goals of 20 total cards and 5 new cards. Set
`MAESTRO_REVIEWED` and `MAESTRO_YESTERDAY` to the known counts for the two
study days. It rotates while viewing yesterday, inspecting the widget at
300% and 1:1, and editing goals. It discards the draft at the end.

The four stationery illustrations belong to app screens and occupy
a separate image slot from widget and character textures.
