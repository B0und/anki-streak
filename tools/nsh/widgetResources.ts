import { dailyGoals, defaultLayout, studyPolicy, widgetLayouts } from '../../src/studyPolicy';
import { themes } from '../../src/themes';
import { widgetLayout } from '../../src/widgetLayout';

const entries = Object.entries(themes).map(([id, art]) =>
  `  WidgetTheme("${id}", R.drawable.${art.happy}, R.drawable.${art.waiting}),`
);
// Alpha bytes and line counts stay Int; every other layout value is a Float dp,
// sp, ratio or factor. See src/widgetLayout.ts for the naming rule.
const layoutConstants = Object.entries(widgetLayout).map(([name, value]) =>
  `  const val ${name} = ${name.endsWith('Alpha') || name.endsWith('Lines') ? value : `${value}f`}`
);
await Bun.write('.nsh-build/kotlin/WidgetResources.kt', `package com.ankistreak.anime

internal const val STUDY_ROLLOVER_HOUR = ${studyPolicy.rolloverHour}
internal const val HISTORY_DAYS = ${studyPolicy.historyWeeks * 7}
internal const val AVERAGE_DAYS = ${studyPolicy.averageDays}
internal const val DUE_REVIEWS = "${studyPolicy.dueSearch}"
internal const val RATED_TODAY = "${studyPolicy.ratedTodaySearch}"
internal val REDRAW_READ_KINDS = setOf(${studyPolicy.redrawReadKinds.map(id => `"${id}"`).join(', ')})

internal const val DEFAULT_LAYOUT = "${defaultLayout}"
internal const val DEFAULT_REVIEW_GOAL = ${dailyGoals.reviewTarget}
internal const val DEFAULT_NEW_GOAL = ${dailyGoals.newTarget}
internal val widgetLayouts = mapOf(
${Object.entries(widgetLayouts).map(([size, layouts]) =>
  `  "${size}" to setOf(${layouts.map(id => `"${id}"`).join(', ')}),`
).join('\n')}
)

// Generated from src/widgetLayout.ts. Keep the launcher geometry there.
internal object WidgetLayoutModel {
${layoutConstants.join('\n')}
}

internal val widgetResources = listOf(
${entries.join('\n')}
)
`);
