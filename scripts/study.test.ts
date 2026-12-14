import { expect, test } from 'bun:test';
import { calculateStudy, type StudyInput } from '../native-shell/study';

const input: StudyInput = {
  days: [4, 1, 7, 9, 10, 3, 0, 9],
  today: 150, newToday: 17, introduced: 240, averageDays: 30,
  dueReviews: 0, includedReview: true, milestone: 'streakTarget', target: null,
};

const study = (patch: Partial<StudyInput>) => calculateStudy({ ...input, ...patch });

test('a time change cannot freeze a streak and an open day does not break it', () => {
  for (let n = 0; n <= 365; n++) {
    const days = [...Array<number>(6 + n).fill(1), 0, 8];
    expect(calculateStudy({ ...input, days }).streak).toBe(7 + n);
    expect(calculateStudy({ ...input, days, today: 0 }).streak).toBe(6 + n);
  }
  expect(calculateStudy({ ...input, days: [0, 1] }).streak).toBe(1);
  expect(calculateStudy({ ...input, days: [0, 1], today: 0 }).streak).toBe(0);
});

test('averages use completed days including zeros, excluding today and older cards', () => {
  const days = [...Array<number>(29).fill(0), 45, 600];
  const result = calculateStudy({ ...input, days });
  expect(result.dailyReviewed).toBe(2);
  expect(result.dailyLearned).toBe(8);
});

test('only included reviews count for queue clearance and streak multiples only celebrate today', () => {
  expect(study({}).celebrate).toBe(true);
  expect(study({ target: 8 }).celebrate).toBe(false);
  expect(study({ today: 0, target: 6 }).celebrate).toBe(false);
  expect(study({ milestone: 'reviewTarget', target: 151 }).celebrate).toBe(false);
  expect(study({ milestone: 'newTarget', target: 17 }).celebrate).toBe(true);
  expect(study({ milestone: 'firstReview' }).celebrate).toBe(true);
  for (const patch of [{ includedReview: false }, { dueReviews: 1 }, { today: 0 }]) {
    const result = study({ milestone: 'finishDue', ...patch });
    expect(result.queueCleared).toBe(false);
    expect(result.celebrate).toBe(false);
  }
  expect(study({ milestone: 'finishDue' }).celebrate).toBe(true);
});
