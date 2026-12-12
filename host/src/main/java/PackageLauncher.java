package com.longbridge.nsh;

// Use the same signed-package trial and rollback path as NSH's AppActivity.
public final class PackageLauncher {
  public static boolean load(NshView view) {
    view.useStandaloneLimits();
    view.ownSystemBars();
    return view.loadAssetBundle("nsh", true);
  }
}
