package com.ankistreak.blood;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;

public final class RefreshJob extends JobService {
    private static final int ID = 1;

    static boolean enabled(Context context) {
        return context.getSystemService(JobScheduler.class).getPendingJob(ID) != null;
    }

    static void schedule(Context context, boolean on) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (on == enabled(context)) return;
        if (on) {
            scheduler.schedule(new JobInfo.Builder(ID, new ComponentName(context, RefreshJob.class))
                .setPeriodic(JobInfo.getMinPeriodMillis()).setPersisted(true).build());
        } else scheduler.cancel(ID);
    }

    @Override public boolean onStartJob(JobParameters params) {
        Platform.refresh(this, "job", () -> jobFinished(params, false));
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) { return true; }

    public static final class ClockChange extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            PendingResult result = goAsync();
            Platform.refresh(context, intent.getAction(), result::finish);
        }
    }
}
