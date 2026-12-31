package com.ankistreak.blood;

import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.system.ErrnoException;
import android.system.Os;
import androidx.core.content.FileProvider;
import java.io.FileNotFoundException;
import java.io.IOException;

/** One read-only grant per export. Enforce expiry even after process death. */
public final class StudioProvider extends FileProvider {
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException();
        ParcelFileDescriptor fd = super.openFile(uri, mode);
        try {
            long modified = Os.fstat(fd.getFileDescriptor()).st_mtime * 1000;
            if (StudioFiles.fresh(modified, System.currentTimeMillis())) return fd;
        } catch (ErrnoException invalid) { /* Refuse descriptors we cannot verify. */ }
        try { fd.close(); } catch (IOException ignored) {}
        throw new FileNotFoundException();
    }
}
