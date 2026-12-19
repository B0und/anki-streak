import { studyPolicy } from '../../src/studyPolicy';
import { themes } from '../../src/themes';

const entries = Object.entries(themes).map(([id, art]) =>
  `  WidgetTheme("${id}", R.drawable.${art.happy}, R.drawable.${art.waiting}),`
);
await Bun.write('.nsh-build/kotlin/WidgetResources.kt', `package com.ankistreak.anime

internal const val STUDY_ROLLOVER_HOUR = ${studyPolicy.rolloverHour}
internal const val HISTORY_DAYS = ${studyPolicy.historyWeeks * 7}
internal const val AVERAGE_DAYS = ${studyPolicy.averageDays}
internal const val DUE_REVIEWS = "${studyPolicy.dueSearch}"

internal val widgetResources = listOf(
${entries.join('\n')}
)
`);
