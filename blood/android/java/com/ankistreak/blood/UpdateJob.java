package com.ankistreak.blood;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.Handler;
import android.os.Looper;

import java.io.IOException;

/** Quietly prepares the latest signed APK on unmetered networks. */
public final class UpdateJob extends JobService {
    private Thread thread;

    @Override public boolean onStartJob(JobParameters params) {
        Handler handler = new Handler(Looper.getMainLooper());
        thread = new Thread(() -> {
            Thread worker = Thread.currentThread();
            boolean retry = false;
            try {
                new Updates(getApplicationContext()).prepareInstalledChannel();
            } catch (IOException failure) {
                retry = true;
            } catch (Exception failure) {
                retry = false;
            }
            boolean again = retry;
            handler.post(() -> {
                if (worker == thread) {
                    thread = null;
                    jobFinished(params, again);
                }
            });
        }, "update-prefetch");
        thread.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        Thread active = thread;
        thread = null;
        if (active != null) active.interrupt();
        return true;
    }
}
