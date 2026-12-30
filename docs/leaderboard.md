# Study with friends

Open **Ranking → Try all 5 views · Demo**. No account is needed. The same seven fictional profiles travel with you across views. Use **Try 5 reviews** to change your score, then **Exit demo** to return. Demo actions stay in memory and never send a notification or change your Anki collection.

**По-русски** — Откройте **Рейтинг → Открыть демо · 5 видов**. Кнопка **Повторить 5 карт** меняет только демонстрационный счёт. В разделе **Правила и примеры** можно посмотреть, как выглядят ничья, устаревшие данные и потеря связи. **Выйти** возвращает к обычному рейтингу.

[Roll call](#roll-call) · [Sprint](#sprint) · [Summit](#summit) · [Duo](#duo) · [League](#league) · [Reminders](#reminders) · [Data and privacy](#data-and-privacy) · [Reproduce the tour](#reproduce-the-tour)

These are unedited screenshots of the Blood app rendered by its Linux WGPU host at 2×. The phone layouts use the same native view code at narrow widths. They are separate from Android device tests. Tap any image to inspect the full PNG.

## Roll call

Three friends have already studied. One card is enough to join them. Choose **2 still to go** to move that group above the others. Ilya’s update expired and Sam has no report. Neither counts as waiting.

<p>
  <a href="screenshots/leaderboard/roll-call.png"><img width="71%" src="screenshots/leaderboard/roll-call.png" alt="All seven demo accounts grouped by today’s activity, with a nudge available for Nika."></a>
  <a href="screenshots/leaderboard/roll-call-phone.png"><img width="27%" src="screenshots/leaderboard/roll-call-phone.png" alt="Phone layout with the waiting group first."></a>
</p>

## Sprint

Start with the closest person ahead. In the demo you need 18 cards to catch Leo. After four taps on **Try 5 reviews** you’ve passed him and need eight more to tie Mira. Choose **Chase first place** for a longer goal. The large runner compares you with the chosen friend. The small lanes compare everyone with the leader.

<p>
  <a href="screenshots/leaderboard/sprint.png"><img width="71%" src="screenshots/leaderboard/sprint.png" alt="The runner has covered 20 of the 28 cards needed to tie Mira."></a>
  <a href="screenshots/leaderboard/sprint-phone.png"><img width="27%" src="screenshots/leaderboard/sprint-phone.png" alt="The Russian phone view targets Yuki in first place instead."></a>
</p>

## Summit

Choose a target for the group. At 88 of 100 cards, another 12 would finish this climb. An expired report can remove a contribution, but it never lowers the selected target. The target belongs to you and sends no invitations.

<p>
  <a href="screenshots/leaderboard/summit.png"><img width="71%" src="screenshots/leaderboard/summit.png" alt="A mountain route with 88 of 100 cards and rounded contributions of 48, 32 and 20 percent."></a>
  <a href="screenshots/leaderboard/summit-phone.png"><img width="27%" src="screenshots/leaderboard/summit-phone.png" alt="Russian month-to-date group total above the selected 2,000-card goal."></a>
</p>

## Duo

Choose a friend by tapping their name. Each ring fills on that person’s first reviewed card today, even when the score below covers a longer period. Choose the bell separately to preview a reminder. Only you see your choice of partner.

<p>
  <a href="screenshots/leaderboard/duo.png"><img width="71%" src="screenshots/leaderboard/duo.png" alt="The Russian desktop view shows both Kit and Mira checked in, with 48 cards between them."></a>
  <a href="screenshots/leaderboard/duo-phone.png"><img width="27%" src="screenshots/leaderboard/duo-phone.png" alt="A ready invitation to join Yuki with one card."></a>
</p>

## League

Switch to **This month → Mature**. Yuki leads today’s reviewed cards, but Mira leads the monthly mature-card score. **Show places near me** narrows the list to your position and up to two people on either side while keeping everyone’s overall rank. Streaks have a single current value, so the date controls disappear.

<p>
  <a href="screenshots/leaderboard/league.png"><img width="71%" src="screenshots/leaderboard/league.png" alt="Mira leads monthly mature cards. Today’s check-in is separate from the monthly score."></a>
  <a href="screenshots/leaderboard/league-phone.png"><img width="27%" src="screenshots/leaderboard/league-phone.png" alt="Russian all-time mature-card standings with Leo in first place."></a>
</p>

[![Nearby streak ranks, including a current 15-day streak with today’s activity unknown.](screenshots/leaderboard/streaks.png)](screenshots/leaderboard/streaks.png)

## Reminders

In the demo, tap Nika’s bell and choose a phrase. **Try a demo nudge** shows a local confirmation. It does not create an inbox item. On a real account, sending is a separate, explicit action.

| Signed-out start at 320 units | Choose a phrase and preview it | Offline at 390 units |
| --- | --- | --- |
| [![Russian invitation to open the five-view demo.](screenshots/leaderboard/welcome-narrow.png)](screenshots/leaderboard/welcome-narrow.png) | [![Three fixed messages and an isolated demo preview.](screenshots/leaderboard/nudge-phone.png)](screenshots/leaderboard/nudge-phone.png) | [![The disconnected demo hides scores and offers to reconnect.](screenshots/leaderboard/offline-phone.png)](screenshots/leaderboard/offline-phone.png) |

To receive real reminders, open **Friends → Edit profile**, enable **Share reviewed card counts**, then **Allow friends to nudge me**. Save the profile. Android also needs notification permission and an enabled Friends channel. Turn reminders off for everyone in the profile or use **Mute nudges** beside one friend. An accepted friendship and a fresh zero from the recipient are required.

- Pick one of three phrases. The recipient’s device displays it in their selected language.
- The server accepts at most one reminder per sender–recipient pair, eight sent and three received in a rolling 24-hour window. A separate request limit applies to attempts and claims.
- The app polls while active. Linux uses `notify-send` and needs a running app and a notification service. Android also uses a network-constrained [JobScheduler job](https://developer.android.com/reference/android/app/job/JobInfo.Builder#setPeriodic(long)) that the OS can defer. Delivery is best effort. There is no push service.
- A device checks only between 08:00 and 21:00 in its local time and requires an eligible local study snapshot. A reminder expires within two hours or at the recipient’s study-day boundary, whichever comes first. The server rechecks the friendship, opt-in, mute and latest count at claim time.
- The first eligible device to claim a reminder consumes it across the account. A lost reply or blocked notification can therefore drop it. A queue confirmation means the server accepted the request. It cannot confirm delivery or a read.

## Try the edge cases

Open **Scoring and demo options**. Each example starts on today’s reviewed cards and keeps your current view. Try **Nika’s update expires** in Summit. Switch to League for **Nobody has shared scores** and **Three people tie for third**. **Lose connection** also works in any view.

| A zero expires and the target stays at 100 | No scores and an empty podium | Three people share third place |
| --- | --- | --- |
| [![Summit still has 88 of 100 after Nika’s zero expires.](screenshots/leaderboard/summit-expired.png)](screenshots/leaderboard/summit-expired.png) | [![An empty League has dashes and waits for shared scores.](screenshots/leaderboard/league-empty.png)](screenshots/leaderboard/league-empty.png) | [![A shared podium label includes all three third-place learners.](screenshots/leaderboard/league-tie.png)](screenshots/leaderboard/league-tie.png) |

## Data and privacy

**Reviewed** counts distinct retained cards rated during the selected period across the entire connected profile. Repeating a card twice in the same period counts once. **Mature** uses the same search with a current interval of at least 21 days. **This month** starts on the first local study day of the current month. **All time** counts retained cards with a rating in the available history since the Unix epoch. Deleted cards and repeated answers do not inflate these totals. The [Anki search manual](https://docs.ankiweb.net/manual/searching) documents the rating searches and the version requirement for windows longer than 31 days.

The app uses the existing 04:00 study-day convention with the reporting device’s offset. A friend in a different time zone may be on a different study day. A custom Anki rollover can differ. The app drops counts from standings and reminders after two hours or at the reported day boundary. A streak can remain current for 48 hours. **Updated** gives the age of the report. The app does not collect the time of a friend’s last review. Unsupported, missing, expired and offline counts never join the zero group.

Sharing a streak does not grant consent to share counts. Opting in enables an additional local read and shares six aggregate counts plus observation and expiry times with accepted friends. No card text, card IDs or deck names go to Friends. The server keeps the latest report until it is replaced or sharing is revoked. Expiry stops ranking and reminder eligibility, while the last report can still be returned to accepted friends as stale data. Turning off count sharing clears the stored report and disables reminders when the save succeeds. An older client saving its streak-only profile also clears the new grants. On an older server, the app offers streaks only.

## Design references

The short, fixed phrases and pair check-ins draw on [Duolingo Friends Quests](https://blog.duolingo.com/friends-quests/). The contribution strip draws on [Strava’s group goals](https://support.strava.com/en-us/articles/15401736-how-do-group-challenges-work-on-strava). [GameKit leaderboard scopes](https://developer.apple.com/documentation/gamekit/gkleaderboard/loadentries%28for%3Atimescope%3Arange%3Acompletionhandler%3A%29) helped separate the selected time window from nearby places. The five scenes, companions and icons are drawn locally with Blood canvas primitives. There are no downloaded avatars or copied game assets.

## Reproduce the tour

Use the repository’s pinned Blood toolchain with the unpacked wgpu-native v29 SDK. If the headers and library are already under `/usr/local`, omit the environment assignment.

```sh
WGPU_PREFIX=/path/to/unpacked/wgpu-native-v29 blood/linux/build.sh
blood/linux/leaderboard-tour.sh target/leaderboard-tour
```

The [capture script](../blood/linux/leaderboard-tour.sh) selects each case using the same model messages as the visible controls. The [headless entry point](../blood/app/board.blood) runs before opening a profile, signing in, contacting Anki or starting a network worker. To regenerate the files in this tour, pass `docs/screenshots/leaderboard` as the output directory.
