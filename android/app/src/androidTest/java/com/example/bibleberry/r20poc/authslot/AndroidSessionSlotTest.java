package com.example.bibleberry.r20poc.authslot;

import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Failure.CORRUPT;
import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Kind.CLEAR;
import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Kind.INSTALL;
import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Kind.ROTATE;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;

import android.content.Context;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.UUID;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class AndroidSessionSlotTest {
    private static final EncryptedSessionSlot.Tokens TOKENS = new EncryptedSessionSlot.Tokens(
            "synthetic-android-account", "synthetic-android-access", "synthetic-android-refresh", 1800000000000.125);

    private Context context;
    private KeyStore keyStore;
    private String suffix;
    private String alias;
    private File file;
    private File pending;

    @Before
    public void setUp() throws Exception {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        suffix = UUID.randomUUID().toString();
        alias = AndroidSessionSlot.KEY_ALIAS + ".test." + suffix;
        File directory = context.getNoBackupFilesDir();
        file = new File(directory, AndroidSessionSlot.SLOT_FILE + ".test." + suffix);
        pending = new File(directory, file.getName() + ".pending");
        keyStore = KeyStore.getInstance(AndroidSessionSlot.KEYSTORE);
        keyStore.load(null);
    }

    @After
    public void cleanTestSlot() throws Exception {
        if (keyStore != null) keyStore.deleteEntry(alias);
        if (file != null && file.exists() && !file.delete()) throw new IllegalStateException();
        if (pending != null && pending.exists() && !pending.delete()) throw new IllegalStateException();
    }

    @Test
    public void persistsEncryptedSlotAndEmptyRevisionAcrossNativeInstances() throws Exception {
        EncryptedSessionSlot first = AndroidSessionSlot.openForTest(context, suffix);
        EncryptedSessionSlot.Snapshot empty = first.load();
        assertNull(empty.record);
        assertNull(empty.owner);
        byte[] emptyFrame = readFile();

        EncryptedSessionSlot.Snapshot installed = first.compareAndSet(empty.revision, INSTALL, TOKENS);
        byte[] filledFrame = readFile();
        Key key = keyStore.getKey(alias, null);
        assertNotNull(key);
        assertNull(key.getEncoded());
        assertFalse(Arrays.equals(Arrays.copyOfRange(emptyFrame, 1, 13), Arrays.copyOfRange(filledFrame, 1, 13)));
        String raw = new String(filledFrame, StandardCharsets.ISO_8859_1);
        assertFalse(raw.contains(TOKENS.accountId));
        assertFalse(raw.contains(TOKENS.accessToken));
        assertFalse(raw.contains(TOKENS.refreshToken));
        assertFalse(raw.contains(installed.revision));
        assertFalse(raw.contains(installed.owner));
        assertFalse(pending.exists());
        assertFalse(new File(context.getFilesDir(), file.getName()).exists());

        EncryptedSessionSlot second = AndroidSessionSlot.openForTest(context, suffix);
        assertEquals(TOKENS.expiresAt, second.load().record.expiresAt, 0);
        assertNull(second.compareAndSet(empty.revision, CLEAR, null));
        EncryptedSessionSlot.Snapshot rotated = second.compareAndSet(installed.revision, ROTATE, TOKENS);
        assertEquals(installed.owner, rotated.owner);
        assertNotEquals(installed.revision, rotated.revision);
        EncryptedSessionSlot.Snapshot cleared = first.compareAndSet(rotated.revision, CLEAR, null);
        assertNull(cleared.record);
        assertNull(cleared.owner);
        assertNotEquals(empty.revision, cleared.revision);
        EncryptedSessionSlot reopened = AndroidSessionSlot.openForTest(context, suffix);
        assertEquals(cleared.revision, reopened.load().revision);
        assertNull(reopened.compareAndSet(empty.revision, INSTALL, TOKENS));
    }

    @Test
    public void tamperingIsCorruptionAndCannotBeClearedThroughStaleCas() throws Exception {
        EncryptedSessionSlot slot = AndroidSessionSlot.openForTest(context, suffix);
        String previous = slot.load().revision;
        slot.compareAndSet(previous, INSTALL, TOKENS);
        try (RandomAccessFile edited = new RandomAccessFile(file, "rw")) {
            long last = edited.length() - 1;
            edited.seek(last);
            int original = edited.readUnsignedByte();
            edited.seek(last);
            edited.write(original ^ 1);
        }
        assertEquals(CORRUPT, assertThrows(EncryptedSessionSlot.SlotException.class, slot::load).failure);
        assertEquals(CORRUPT, assertThrows(EncryptedSessionSlot.SlotException.class,
                () -> slot.compareAndSet(previous, CLEAR, null)).failure);
    }

    @Test
    public void missingKeyDoesNotResetTheExistingSlot() throws Exception {
        EncryptedSessionSlot slot = AndroidSessionSlot.openForTest(context, suffix);
        slot.load();
        keyStore.deleteEntry(alias);
        assertEquals(CORRUPT, assertThrows(EncryptedSessionSlot.SlotException.class, slot::load).failure);
        assertNull(keyStore.getKey(alias, null));
    }

    private byte[] readFile() throws Exception {
        try (FileInputStream input = new FileInputStream(file);
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) bytes.write(buffer, 0, count);
            return bytes.toByteArray();
        }
    }
}
