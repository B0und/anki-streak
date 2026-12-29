package com.ankistreak.blood;

import android.app.NotificationManager;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.CancellationSignal;
import android.util.Log;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Separate from widget refresh. The OS may defer or skip any polling window. */
public final class NudgeJob extends JobService {
    static final int ID = 2;
    static final String CHANNEL = "friends";
    private static final ExecutorService polls = Executors.newSingleThreadExecutor();
    private CancellationSignal running;

    static void schedule(Context context, boolean on) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        boolean scheduled = scheduler.getPendingJob(ID) != null;
        if (!on) {
            if (scheduled) scheduler.cancel(ID);
            // Foreground delivery can post even if the OS declined the job.
            context.getSystemService(NotificationManager.class).cancel(ID);
        } else if (!scheduled) {
            int result = scheduler.schedule(new JobInfo.Builder(ID, new ComponentName(context, NudgeJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(JobInfo.getMinPeriodMillis()).setPersisted(true).build());
            if (result != JobScheduler.RESULT_SUCCESS) Log.w("AnkiStreak", "Friend reminders not scheduled");
        }
    }

    @Override public boolean onStartJob(JobParameters params) {
        android.net.Network network = params.getNetwork();
        if (network == null) return false;
        CancellationSignal stop = new CancellationSignal();
        running = stop;
        polls.execute(() -> {
            try {
                new Platform(getApplicationContext()).claimNudge(network, stop);
            } catch (Exception unavailable) {
                if (!stop.isCanceled()) Log.w("AnkiStreak", "Friend reminders unavailable");
            } finally {
                getMainExecutor().execute(() -> {
                    if (running != stop) return;
                    running = null;
                    jobFinished(params, false);
                });
            }
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        // Android can provide a fresh JobParameters instance with a stop reason.
        if (running != null) running.cancel();
        running = null;
        return false;
    }
}
