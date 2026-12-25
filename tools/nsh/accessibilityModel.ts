const ankiPackage = 'com.ichi2.anki';

export const accessibilityModel = {
  transientPackages: [
    'android',
    'com.android.systemui',
    'com.android.keyguard',
    'com.android.permissioncontroller',
    'com.google.android.permissioncontroller',
  ],
  transitions: {
    enter: ankiPackage,
    // Leaving these foreground states refreshes the widget. `null` is the unknown
    // initial foreground before the first observed window, which may have been AnkiDroid.
    leaveFrom: [null, ankiPackage],
  },
} as const;

const quote = (value: string | null) => (value === null ? 'null' : `"${value}"`);

await Bun.write('.nsh-build/kotlin/AccessibilityModel.kt', `package com.ankistreak.anime

// Generated from tools/nsh/accessibilityModel.ts.
internal const val ANKI_PACKAGE = ${quote(accessibilityModel.transitions.enter)}
internal val TRANSIENT_PACKAGES = setOf(${accessibilityModel.transientPackages.map(quote).join(', ')})
internal val LEAVE_FROM_FOREGROUND = setOf<String?>(${accessibilityModel.transitions.leaveFrom.map(quote).join(', ')})
`);
