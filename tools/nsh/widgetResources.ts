import { agentPolicy, previewSample } from '../../src/agentPolicy';
import { maxGoal, preferenceKeys } from '../../src/widgetSettings';
import { dailyGoals, defaultLayout, studyPolicy, widgetLayouts } from '../../src/studyPolicy';
import { themes } from '../../src/themes';
import { widgetCopy, widgetDefaults, widgetLayout } from '../../src/widgetLayout';

const entries = Object.entries(themes).map(([id, art]) =>
  `  WidgetTheme("${id}", R.drawable.${art.happy}, R.drawable.${art.waiting}),`
);
// Alpha bytes and line counts stay Int; every other layout value is a Float dp,
// sp, ratio or factor. See src/widgetLayout.ts for the naming rule.
const layoutConstants = Object.entries(widgetLayout).map(([name, value]) =>
  `  const val ${name} = ${name.endsWith('Alpha') || name.endsWith('Lines') ? value : `${value}f`}`
);
await Bun.write('.nsh-build/kotlin/WidgetResources.kt', `package com.ankistreak.anime

internal val STUDY_PREFERENCE_KEYS = listOf(${studyPolicy.preferenceKeys.map(key => JSON.stringify(key)).join(', ')})
internal const val LEAVE_REFRESH_DELAY_MS = ${studyPolicy.leaveRefreshDelayMs}L
internal const val EVENT_COALESCE_MS = ${studyPolicy.eventCoalesceMs}L
internal const val REFRESH_INTERVAL_MINUTES = ${studyPolicy.refreshIntervalMinutes}L
internal const val HISTORY_DAYS = ${studyPolicy.historyWeeks * 7}
internal const val HISTORY_READ_DAYS = ${studyPolicy.historyWeeks * 7 - 1}
internal const val DUE_REVIEWS = "${studyPolicy.dueSearch}"
internal const val INTRODUCED_SEARCH = "${studyPolicy.introducedSearch}"
internal const val NEW_TODAY_SEARCH = "${studyPolicy.newTodaySearch}"
internal const val RATED_TODAY = "${studyPolicy.ratedTodaySearch}"
internal const val RATED_DAYS_AGO_PREFIX = "${studyPolicy.ratedDaysAgoPrefix}"
internal val REDRAW_READ_KINDS = setOf(${studyPolicy.redrawReadKinds.map(id => `"${id}"`).join(', ')})

internal const val MAX_GOAL = ${maxGoal}
internal val PREFERENCE_KEYS = setOf(${preferenceKeys.map(key => `"${key}"`).join(', ')})
internal const val PORTRAIT_BYTES = ${agentPolicy.maxPortraitBytes}
internal const val PREVIEW_BYTES = ${agentPolicy.maxPreviewBytes}
internal const val PORTRAIT_MIN_EDGE = ${agentPolicy.minEdge}
internal const val PORTRAIT_MAX_EDGE = ${agentPolicy.maxEdge}
internal const val PORTRAIT_STORED_EDGE = ${agentPolicy.storedEdge}
internal const val PORTRAIT_TRANSFER_MS = ${agentPolicy.transferMs}
internal const val CHARACTER_LIMIT = ${agentPolicy.maxCharacters}
internal const val CHARACTER_NAME_LIMIT = ${agentPolicy.maxCharacterName}
internal const val PREVIEW_WIDTH = ${previewSample.width}f
internal const val PREVIEW_HEIGHT = ${previewSample.height}f
internal const val PREVIEW_ACTIVITY = """${JSON.stringify(previewSample.activity)}"""

internal const val DEFAULT_LAYOUT = "${defaultLayout}"
internal const val DEFAULT_THEME = "${widgetDefaults.theme}"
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

internal val PULSE_ICONS = listOf(${widgetCopy.pulse.map(([, icon]) => `R.drawable.${icon}`).join(', ')})
internal val widgetResources = listOf(
${entries.join('\n')}
)
`);
