import { msg } from '@lingui/core/runtime-macro';

/**
 * Catalog keys consumed by the Android launcher widget.
 *
 * Kotlin looks up these stable keys in `widgets.json`, while the translated
 * strings come from the Lingui catalogs. Placeholder tokens stay in the
 * emitted JSON so Kotlin can fill the current counts.
 */
export const widgetMessages = {
  widgetDailyQuests: msg({ message: 'Daily quests', context: 'widget', comment: 'Daily quests caption on the home-screen widget.' }),
  widgetStreak: msg`${{ count: '{count}' }}-day streak`,
  streak: msg`Day streak`,
  widgetStreakCount: msg`Streak: ${{ count: '{count}' }}`,
  pulseToday: msg`cards today`,
  widgetReviewed: msg`cards today`,
  widgetReviewCount: msg`Cards: ${{ count: '{count}' }}`,
  shortStreak: msg`Streak`,
  shortReviews: msg`Cards`,
  reviewed: msg`Cards today`,
  newCards: msg`New`,
  widgetAverages: msg`${{ reviews: '{reviews}' }} reviews · ${{ learned: '{learned}' }} new per day`,
  refreshing: msg`Refreshing…`,
  reviewsUnavailable: msg`Reviews unavailable`,
  connectWidget: msg`Open Anki Streak to connect`,
  widgetMonday: msg`mon`,
  widgetTuesday: msg`tue`,
  widgetWednesday: msg`wed`,
  widgetThursday: msg`thu`,
  widgetFriday: msg`fri`,
  widgetSaturday: msg`sat`,
  widgetSunday: msg`sun`,
  pulseStreak: msg`streak`,
  pulseReviews: msg`avg. reviews`,
  pulseNew: msg`avg. new`,
  pinFallback: msg`Touch and hold your home screen, then choose Widgets → Anki Streak.`,
  rewardToast: msg`Milestone reached!`,
  cheers: msg`Keep up the great reviews!`,
  rewards: msg`Review celebrations`,
} as const;

export type WidgetMessageKey = keyof typeof widgetMessages;
