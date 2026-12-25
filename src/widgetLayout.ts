/**
 * Portable layout decisions for the launcher widget.
 *
 * These are the static spacing, type and bar geometry choices used when a
 * launcher refreshes a pinned widget. [tools/nsh/widgetResources.ts] generates
 * them into `WidgetLayoutModel` during the Android build, so a launcher-only
 * refresh reuses the same values without opening the app or starting a script
 * runtime. Keep measurements that need the widget bounds, the character aspect
 * or translated label lengths in Android.
 *
 * `src/` modules stay free of Bun and Android imports so both builds share them.
 *
 * Naming: an `Alpha` suffix is an 8-bit opacity out of 255 and a `Lines` suffix
 * is a line count. Every other value is a Float dp, sp, ratio or factor.
 */
export const widgetLayout = {
  // Card surface and portrait placement.
  cardRadius: 20,
  portraitEndPadding: 6,

  // Launcher size classes and the thresholds that select a layout variant.
  tallMinHeight: 150,
  tallMinAspect: 0.52,
  narrowWidth: 240,

  // Card margins, footer heights and the compact stacked summary.
  cardMarginNarrow: 10,
  cardMargin: 16,
  questFooterMinHeight: 126,
  questFooterHeightNarrow: 44,
  questFooterHeight: 52,
  weekFooterHeightNarrow: 36,
  weekFooterHeight: 46,
  shortMaxHeight: 100,
  stackedMinHeight: 230,
  stackedMinAspect: 0.82,
  stackedTextHeightFactor: 0.42,

  // Portrait and summary column proportions.
  weekPortraitGap: 8,
  weekWidthFactor: 0.48,
  stackedImageWidthFactor: 0.88,
  compactImageWidthFactor: 0.46,
  questImageWidthFactor: 0.55,
  imageWidthFactor: 0.59,
  imageHeightInset: 10,
  portraitFitInset: 6,

  // Value and caption typesetting.
  valueCharFactor: 0.63,
  numberMaxTallNarrow: 42,
  numberMaxTall: 64,
  numberMaxShort: 34,
  numberMaxCompact: 52,
  valueHeightFactor: 0.45,
  valueHeightFactorCurrent: 0.29,
  valueHeightFactorOther: 0.35,
  labelSizeSmall: 11,
  labelSize: 15,

  // Status row shown while the snapshot is loading or the review data is unusable.
  unreadyRowMaxWidth: 260,
  unreadyNarrowImageWidth: 49,
  unreadyImageWidth: 65,
  unreadyImageHeight: 48,
  unreadyMessageSize: 13,
  unreadyMessageStart: 8,
  unreadyMessageLines: 3,

  // Summary stack: streak or review count, caption, quest pips and averages.
  secondarySizeShort: 11,
  secondarySizeNarrow: 14,
  secondarySize: 18,
  secondaryTopShort: 4,
  secondaryTop: 12,
  averagesSize: 10,
  averagesTopShort: 0,
  averagesTop: 4,
  questRowTopShort: 4,
  questRowTop: 7,
  questSegmentMin: 6,
  questSegmentMax: 24,
  questSegmentEnd: 4,
  questSegmentHeightShort: 4,
  questSegmentHeight: 5,
  questSegmentRadius: 2,
  questSegmentAlpha: 0x37,

  // Daily quest footer bars.
  questTrackInset: 12,
  questFontNarrow: 10,
  questFont: 13,
  questColumnPadding: 6,
  questLabelGap: 6,
  questBarTop: 5,
  questBarHeight: 4,
  questBarRadius: 2,
  questTrackAlpha: 0x37,
  questDividerOpacity: 0.2,

  // Week footer: seven day bars plus the caption above the reviewed count.
  weekCaptionHeightFactor: 1.3,
  weekGapNarrow: 7,
  weekGap: 10,
  weekCaptionCharFactor: 0.55,
  weekStreakHeightFactor: 1.25,
  weekAreaGap: 4,
  weekFontHeightFactor: 1.08,
  streakSizeNarrow: 14,
  streakSize: 18,
  streakCharFactor: 0.51,
  weekBarGapNarrow: 5,
  weekBarGap: 6,
  weekBarHeight: 5,
  weekTodayInset: 2,
  weekTodayHeight: 3,
  weekLabelSizeNarrow: 9,
  weekLabelSize: 11,
  weekLabelTop: 4,
  weekRowTopNarrow: 7,
  weekRowTop: 10,
  weekFutureAlpha: 0x1A,
  weekMissedAlpha: 0x44,
  weekDividerOpacity: 0.2,

  // Study Pulse header, footer cells and portrait rail.
  pulseRadius: 11,
  pulseInsetNarrow: 8,
  pulseInset: 12,
  pulseFooterFactor: 0.42,
  pulseRailWidthFactor: 0.285,
  pulseRailHeightFactor: 1.15,
  pulseRailInsetFactor: 0.8,
  pulseFontHeightFactor: 0.57,
  pulseFontWidthFactor: 0.45,
  pulseFontCharFactor: 0.62,
  pulseHeaderTop: 2,
  pulseCellMax: 70,
  pulseIconMax: 10,
  pulseIconFooterFactor: 0.34,
  pulseIconCellFactor: 0.29,
  pulseLabelMax: 9,
  pulseLabelFooterFactor: 0.3,
  pulseLabelCellInset: 5,
  pulseLabelCharFactor: 0.65,
  pulseNumberMax: 12.5,
  pulseNumberFooterFactor: 0.42,
  pulseNumberCellInset: 7,
  pulseNumberCharFactor: 0.74,
  pulseNumberRail: 3,
  pulseValueCharFactor: 0.65,
  pulseValueGap: 6,
  pulseCaptionMax: 7,
  pulseCaptionHeaderFactor: 0.16,
  pulseCaptionInset: 5,
  pulseCaptionCharFactor: 0.65,
  pulseCaptionStart: 5,
  pulseCaptionBottomFactor: 0.16,
} as const;

export type WidgetLayout = typeof widgetLayout;

/**
 * Responsive copy and product labels for the launcher widget.
 *
 * Summary variants are keyed by the mode WidgetCard derives from the layout
 * and available space. Each summary row is [caption, secondary, count field],
 * where count field is either `today` or `streak`. Short variants append
 * `Short` to the mode. Order in `pulse` matches the streak, average reviews
 * and average new cards values rendered by WidgetLayout.kt.
 */
export const widgetCopy = {
  summary: {
    quests: ['widgetDailyQuests', 'widgetStreak', 'streak'],
    questsShort: ['widgetDailyQuests', 'widgetStreakCount', 'streak'],
    pulse: ['pulseToday', 'widgetStreak', 'streak'],
    pulseShort: ['pulseToday', 'widgetStreakCount', 'streak'],
    week: ['widgetReviewed', 'widgetStreak', 'streak'],
    weekShort: ['widgetReviewed', 'widgetStreakCount', 'streak'],
    first: ['streak', 'widgetReviewCount', 'today'],
    firstShort: ['shortStreak', 'widgetReviewCount', 'today'],
    default: ['reviewed', 'widgetStreak', 'streak'],
    defaultShort: ['shortReviews', 'widgetStreakCount', 'streak'],
  },
  status: {
    loading: 'refreshing',
    unavailable: 'reviewsUnavailable',
  },
  statusDefault: 'connectWidget',
  weekdays: [
    'widgetMonday',
    'widgetTuesday',
    'widgetWednesday',
    'widgetThursday',
    'widgetFriday',
    'widgetSaturday',
    'widgetSunday',
  ],
  pulse: [
    ['pulseStreak', 'widget_pulse_streak'],
    ['pulseReviews', 'widget_pulse_reviews'],
    ['pulseNew', 'widget_pulse_new'],
  ],
} as const;

/** Product defaults shared by the launcher theme and preview. */
export const widgetDefaults = {
  theme: 'miku',
} as const;
