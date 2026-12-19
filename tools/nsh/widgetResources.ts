import { dailyGoals, defaultLayout, studyPolicy, widgetLayouts } from '../../src/studyPolicy';
import { themes } from '../../src/themes';

const entries = Object.entries(themes).map(([id, art]) =>
  `  WidgetTheme("${id}", R.drawable.${art.happy}, R.drawable.${art.waiting}),`
);
await Bun.write('.nsh-build/kotlin/WidgetResources.kt', `package com.ankistreak.anime

internal const val STUDY_ROLLOVER_HOUR = ${studyPolicy.rolloverHour}
internal const val HISTORY_DAYS = ${studyPolicy.historyWeeks * 7}
internal const val AVERAGE_DAYS = ${studyPolicy.averageDays}
internal const val DUE_REVIEWS = "${studyPolicy.dueSearch}"

internal const val DEFAULT_LAYOUT = "${defaultLayout}"
internal const val DEFAULT_REVIEW_GOAL = ${dailyGoals.reviewTarget}
internal const val DEFAULT_NEW_GOAL = ${dailyGoals.newTarget}
internal val widgetLayouts = mapOf(
${Object.entries(widgetLayouts).map(([size, layouts]) =>
  `  "${size}" to setOf(${layouts.map(id => `"${id}"`).join(', ')}),`
).join('\n')}
)

internal val widgetResources = listOf(
${entries.join('\n')}
)
`);
