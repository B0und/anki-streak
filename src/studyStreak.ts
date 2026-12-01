import { Schema } from 'effect';

const hour = 3_600_000;
const day = 24 * hour;

export const studyClock = Schema.Struct({
  at: Schema.Int,
  zone: Schema.String,
  offset: Schema.Int,
  changes: Schema.Int,
  changedAt: Schema.Int,
});

export const travelCutover = Schema.Struct({
  earliest: Schema.Int,
  latest: Schema.Int,
  creditedStreak: Schema.optional(Schema.Int),
});

type StudyClock = typeof studyClock.Type;
type TravelCutover = typeof travelCutover.Type;
type StreakObservation = { clock: StudyClock; today: number; streak: number };
type StreakState = { streak: number; streakPending?: boolean; travel?: TravelCutover };

function firstCutoffAfter(at: number, offset: number, rollover: number) {
  const midnight = Math.floor((at + offset) / day) * day - offset;
  const cutoff = midnight + rollover * hour;
  return cutoff > at ? cutoff : cutoff + day;
}

function startTravel(previous: StreakObservation & StreakState, clock: StudyClock): TravelCutover {
  const { at, changedAt, changes, offset } = clock;
  const singleChange = changes === previous.clock.changes + 1 && changedAt >= previous.clock.at && changedAt <= at;
  const earliest = previous.clock.at;
  const latest = singleChange ? changedAt : at;
  // Anki's rollover is on a local hour. Within the same old hour, a witnessed review
  // already credits the still-open day even if the destination bucket can't see it.
  const oldOffset = previous.clock.offset;
  const oldDayStillOpen = Math.floor((previous.clock.at + oldOffset) / hour) === Math.floor((latest + oldOffset) / hour);
  const preservesOpenDay = oldDayStillOpen && changes <= previous.clock.changes + 1
    && !previous.streakPending && previous.today > 0;
  // If only the offset changed, we have no reliable time for the clock jump.
  return { earliest, latest, creditedStreak: preservesOpenDay && offset !== oldOffset && clock.zone !== previous.clock.zone
    ? previous.streak : undefined };
}

function continueTravel(travel: TravelCutover, observation: StreakObservation): StreakState | undefined {
  const { clock, today, streak } = observation;
  const start = today > 0 ? 0 : 1;
  const gap = start + streak;
  // prop:rated measures 24-hour windows from the next cutoff. Even without its
  // configured hour, this bounds the earliest start of the first closed gap.
  if (gap > 0 && clock.at - (gap + 1) * day >= travel.latest) return { streak };

  const base = travel.creditedStreak;
  if (base === undefined) return undefined;
  let confirmed: number | undefined;
  // The provider doesn't expose the configured rollover. Accept a result only
  // if every possible local rollover hour and cutover time gives the same count.
  for (let rollover = 0; rollover < 24; rollover++) {
    const next = firstCutoffAfter(clock.at, clock.offset, rollover);
    for (const cutover of [travel.earliest, travel.latest]) {
      const newDays = (next - firstCutoffAfter(cutover, clock.offset, rollover)) / day;
      const candidate = newDays > gap ? streak : base + Math.max(0, newDays - start);
      if (confirmed !== undefined && confirmed !== candidate) return undefined;
      confirmed = candidate;
    }
  }
  return { streak: confirmed ?? base, travel };
}

export function updateStudyStreak(
  previous: (StreakState & { clock?: StudyClock; today: number }) | undefined,
  observation: StreakObservation,
): StreakState {
  const { clock, streak } = observation;
  if (!previous?.clock) return { streak };
  if (clock.at < previous.clock.at) {
    return { streak: previous.streak, streakPending: true, travel: { earliest: clock.at, latest: clock.at } };
  }
  const changed = clock.offset !== previous.clock.offset || clock.changes - previous.clock.changes > 1;
  const travel = changed
    ? startTravel({ ...previous, clock: previous.clock }, clock)
    : previous.travel;
  if (!travel) return { streak };
  const continued = continueTravel(travel, observation);
  if (continued) return continued;
  const completeWindowCount = Math.floor((clock.at - travel.latest) / day);
  const newStreak = Math.min(streak, Math.max(0, completeWindowCount - Number(observation.today === 0)));
  return { streak: Math.max(previous.streak, newStreak), streakPending: true, travel };
}
