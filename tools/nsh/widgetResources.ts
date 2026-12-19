import { themes } from '../../src/themes';

const entries = Object.entries(themes).map(([id, art]) =>
  `  WidgetTheme("${id}", R.drawable.${art.happy}, R.drawable.${art.waiting}),`
);
await Bun.write('.nsh-build/kotlin/WidgetResources.kt', `package com.ankistreak.anime

internal val widgetResources = listOf(
${entries.join('\n')}
)
`);
