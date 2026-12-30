# Reviewing an achievement

[Watch all three side by side](comparison.mp4) · [Medal](medal.mp4) · [Orbit](orbit.mp4) · [Bloom](bloom.mp4)

The clips show the same synthetic collection on 5 December 2026. A learner reviewed cards on every day of November, took four days off and studied again today. **Thirty Strong** was earned on **30 November**. The current streak is **one day**.

| A saved ID with a gap in its history | A verified run with daily counts |
| --- | --- |
| [![Thirty Strong is unverified with a best of 16 days](legacy-review.png)](legacy-review.png) | [![November study dates and the number of cards on each day](evidence-review.png)](evidence-review.png) |

## What to check in the app

1. Open **Progress**. Each locked row states the rule and shows a best or current count when study data is available. Earned rows show the date. A saved award with no matching history offers a fresh check with Anki.
2. Open **Thirty Strong**. Compare its dated range with the current streak. Choose **View activity** and page through all 30 counts. Back returns to the award.
3. Switch styles during the reveal, replay it, then use **Continue**. The chosen style persists. Try **Settings → Celebrations → Achievement preview** on a profile with no reviews. The preview has no earned date or proof and creates no award.
4. Turn off **Celebration animation** or request reduced motion at the system level. Each style opens in its final pose, with the same evidence and no replay button.

## How a date is established

The [catalog](../../core/achievements.blood) has 32 achievements across four groups. Its 15 kinds of rules cover streaks, daily and rolling totals, increasing daily counts, returns after a break, active days, calendar patterns, introductions, queue completion and combinations of those observations. A calendar month takes 28–31 days. Thirty Strong always takes 30 consecutive days.

The provider searches count each card once per study day across all decks. A card answered again on another day counts for that day too. [Anki documents exact-day searches](https://docs.ankiweb.net/manual/searching#answered) such as `prop:rated=-7`. Deck exclusions apply to clearing the queue. Introductions and cleared queues need a same-day observation.

The app labels days using the local 04:00 rollover. Anki supplies the relative day buckets, so a custom Anki cutoff can affect how a bucket lines up with a calendar date. The ordinary read covers today and 118 previous days. An uninterrupted longer streak extends that read back to its first gap. The displayed date is the earliest match in the history available to this profile. An earlier lifetime achievement outside that history may be unknowable.

The [local record](../../shared/award_store.blood) keeps the dates and card counts for each qualifying range, with any required same-day facts. It contains no card contents. A live read can correct the part it covers. Previously verified dates beyond the read window survive. The desktop uses AnkiConnect profile names. Android exposes a single AnkiDroid provider identity.

## Motion review

The design takes cues from [Duolingo’s range of beginner and rare badges](https://blog.duolingo.com/achievement-badges/), its [streak animation process](https://blog.duolingo.com/streak-milestone-design-animation/) and the [Google Play achievement checklist](https://developer.android.com/games/pgs/quality). Each treatment has original geometry and timing. The controls and dates stay still during the reveal.

- **Medal** turns a gold coin toward the reader, unfolds its ribbons and sweeps a highlight across the bevel. The engraving uses the selected goal’s threshold. A star represents rules without a single useful number and the settings sample.
- **Orbit** grows a planet and sends a comet behind it and back across the foreground. Two moons settle into place.
- **Bloom** opens a bud in layers. Leaves and outer petals arrive first, followed by the centre, stamens and drifting petals.

## Reproduce the recordings

Run from the repository root with Blood 0.0.26, FFmpeg with libx264 and wgpu-native v29. The build uses bubblewrap when the SDK lives outside `/usr/local`.

```bash
WGPU_PREFIX=/path/to/unpacked/wgpu-native-v29 blood/linux/capture-achievements.sh
BLOOD_NO_VERDICT_CACHE=1 blood test --frozen blood/shared blood/verification
```

The [capture entry](../../app/award_capture.blood) responds to the ordinary AnkiConnect requests in memory and drives the shared app with a fixed 60 Hz clock. It renders a 360 × 760 logical viewport at 3× density through the Linux offscreen renderer. No desktop profile, network request, device or live app is involved in recording.

The [script](../../linux/capture-achievements.sh) streams the framebuffer directly to FFmpeg. Each individual MP4 has 180 frames at 1080 × 2280. The comparison scales and joins those three videos. Raw frame hashes, filmstrips, reduced-motion frames and supporting screens stay in `target/achievement-review/`. The script checks for at least 100 distinct frames, a stable last 15 and identical frames throughout the reduced-motion sample. These deterministic recordings demonstrate the actual drawing and timing. They do not measure frame delivery on a physical device.

For an English Android test installation, the [cold preview journey](../../../.maestro/blood-achievement-preview.yaml) works without a review today. The [full journey](../../../.maestro/blood-android.yaml) also exercises earned activity when its fixture has reviews.
