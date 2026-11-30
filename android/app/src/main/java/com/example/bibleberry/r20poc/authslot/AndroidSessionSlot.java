package com.example.bibleberry.r20poc.authslot;

import android.app.ActivityManager;
import android.app.Application;
import android.content.Context;
import android.os.Build;
import android.os.Process;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.List;

import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/** Android binding for the single native proof slot. Open only from the application process. */
final class AndroidSessionSlot implements EncryptedSessionSlot.Backend {
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String KEY_ALIAS = "com.example.bibleberry.auth-session-slot.v1";
    private static final String SLOT_FILE = "bibleberry-auth-session-slot.v1";

    private final File directory;
    private final File slot;
    private final File staging;
    private final String keyAlias;

    private AndroidSessionSlot(File directory, String name, String keyAlias) {
        this.directory = directory;
        this.slot = new File(directory, name);
        this.staging = new File(directory, name + ".pending");
        this.keyAlias = keyAlias;
    }

    static EncryptedSessionSlot open(Context context) throws EncryptedSessionSlot.SlotException {
        return open(context, SLOT_FILE, KEY_ALIAS);
    }

    // Instrumentation uses a separate slot in the same no-backup directory.
    static EncryptedSessionSlot openForTest(Context context, String suffix)
            throws EncryptedSessionSlot.SlotException {
        if (!suffix.matches("[0-9a-f-]{36}")) throw new IllegalArgumentException();
        return open(context, SLOT_FILE + ".test." + suffix, KEY_ALIAS + ".test." + suffix);
    }

    private static EncryptedSessionSlot open(Context context, String name, String keyAlias)
            throws EncryptedSessionSlot.SlotException {
        try {
            Context application = context.getApplicationContext();
            if (application == null || !application.getPackageName().equals(processName(application))) {
                throw new EncryptedSessionSlot.SlotException(EncryptedSessionSlot.Failure.UNAVAILABLE);
            }
            File directory = application.getNoBackupFilesDir();
            if (directory == null || !directory.isDirectory()) {
                throw new EncryptedSessionSlot.SlotException(EncryptedSessionSlot.Failure.UNAVAILABLE);
            }
            return new EncryptedSessionSlot(new AndroidSessionSlot(directory, name, keyAlias));
        } catch (RuntimeException e) {
            throw new EncryptedSessionSlot.SlotException(EncryptedSessionSlot.Failure.UNAVAILABLE);
        }
    }

    private static String processName(Context application) {
        if (Build.VERSION.SDK_INT >= 28) return Application.getProcessName();
        ActivityManager manager = application.getSystemService(ActivityManager.class);
        List<ActivityManager.RunningAppProcessInfo> processes = manager == null
                ? null : manager.getRunningAppProcesses();
        if (processes == null) return null;
        for (ActivityManager.RunningAppProcessInfo process : processes) {
            if (process.pid == Process.myPid() && process.uid == Process.myUid()) return process.processName;
        }
        return null;
    }

    @Override
    public byte[] read() throws IOException, EncryptedSessionSlot.SlotException {
        try {
            Os.lstat(slot.getPath());
        } catch (ErrnoException e) {
            if (e.errno == OsConstants.ENOENT) return null;
            throw new IOException();
        }
        try (FileInputStream input = new FileInputStream(slot);
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (bytes.size() + count > EncryptedSessionSlot.MAX_SEALED_BYTES) {
                    throw new EncryptedSessionSlot.SlotException(EncryptedSessionSlot.Failure.CORRUPT);
                }
                bytes.write(buffer, 0, count);
            }
            return bytes.toByteArray();
        }
    }

    @Override
    public SecretKey key() throws IOException, GeneralSecurityException {
        KeyStore store = KeyStore.getInstance(KEYSTORE);
        store.load(null);
        return (SecretKey) store.getKey(keyAlias, null);
    }

    @Override
    public SecretKey createKey() throws GeneralSecurityException {
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        generator.init(new KeyGenParameterSpec.Builder(keyAlias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build());
        return generator.generateKey();
    }

    @Override
    public boolean replace(byte[] sealed) throws IOException {
        FileDescriptor parent;
        try (FileOutputStream output = new FileOutputStream(staging)) {
            output.write(sealed);
            output.getFD().sync();
        } catch (RuntimeException e) {
            throw new IOException();
        }
        try {
            parent = Os.open(directory.getPath(), OsConstants.O_RDONLY | OsConstants.O_DIRECTORY, 0);
        } catch (ErrnoException | RuntimeException e) {
            throw new IOException();
        }
        try {
            Os.rename(staging.getPath(), slot.getPath());
        } catch (ErrnoException | RuntimeException e) {
            closeDirectory(parent);
            throw new IOException();
        }

        try {
            Os.fsync(parent);
            return true;
        } catch (ErrnoException | RuntimeException e) {
            return false;
        } finally {
            closeDirectory(parent);
        }
    }

    private static void closeDirectory(FileDescriptor descriptor) {
        try {
            Os.close(descriptor);
        } catch (ErrnoException | RuntimeException ignored) {
            // Closing a directory handle cannot change the result of publication or fsync.
        }
    }
}
