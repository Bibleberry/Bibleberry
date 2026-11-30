package com.example.bibleberry.r20poc.authslot;

import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Failure.COMMIT_UNKNOWN;
import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Failure.CORRUPT;
import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Failure.INVALID_UPDATE;
import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Failure.UNAVAILABLE;
import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Kind.CLEAR;
import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Kind.INSTALL;
import static com.example.bibleberry.r20poc.authslot.EncryptedSessionSlot.Kind.ROTATE;
import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

import org.junit.Before;
import org.junit.Test;

public class EncryptedSessionSlotTest {
    private static final EncryptedSessionSlot.Tokens TOKENS = new EncryptedSessionSlot.Tokens(
            "synthetic-account", "synthetic-access-01", "synthetic-refresh-01", 1800000000000.125);
    private static final EncryptedSessionSlot.Tokens ROTATED = new EncryptedSessionSlot.Tokens(
            "synthetic-account", "synthetic-access-02", "synthetic-refresh-02", 1800000100000.25);

    private static final class TestBackend implements EncryptedSessionSlot.Backend {
        byte[] bytes;
        SecretKey key;
        boolean readUnavailable;
        boolean keyUnavailable;
        boolean failBeforePublication;
        boolean failAfterPublication;
        int publications;

        @Override
        public byte[] read() throws IOException {
            if (readUnavailable) throw new IOException("synthetic read failure");
            return bytes == null ? null : bytes.clone();
        }

        @Override
        public SecretKey key() throws IOException {
            if (keyUnavailable) throw new IOException("synthetic key failure");
            return key;
        }

        @Override
        public SecretKey createKey() {
            key = new SecretKeySpec(new byte[32], "AES");
            return key;
        }

        @Override
        public boolean replace(byte[] sealed) throws IOException {
            if (failBeforePublication) throw new IOException("synthetic write failure");
            bytes = sealed.clone();
            publications++;
            return !failAfterPublication;
        }
    }

    private TestBackend backend;
    private EncryptedSessionSlot slot;

    @Before
    public void setUp() {
        backend = new TestBackend();
        slot = new EncryptedSessionSlot(backend);
    }

    @Test
    public void installsRotatesClearsAndFencesStaleClients() throws Exception {
        EncryptedSessionSlot second = new EncryptedSessionSlot(backend);
        EncryptedSessionSlot.Snapshot empty = slot.load();
        assertNull(empty.owner);
        assertNull(empty.record);
        assertEquals(empty.revision, second.load().revision);

        EncryptedSessionSlot.Snapshot installed = slot.compareAndSet(empty.revision, INSTALL, TOKENS);
        assertEquals(installed.revision, installed.owner);
        assertEquals(TOKENS.accessToken, second.load().record.accessToken);
        byte[] afterInstall = backend.bytes.clone();
        assertNull(second.compareAndSet(empty.revision, CLEAR, null));
        assertArrayEquals(afterInstall, backend.bytes);

        EncryptedSessionSlot.Snapshot rotated = second.compareAndSet(installed.revision, ROTATE, ROTATED);
        assertEquals(installed.owner, rotated.owner);
        assertNotEquals(installed.revision, rotated.revision);
        assertEquals(ROTATED.refreshToken, slot.load().record.refreshToken);
        assertEquals(ROTATED.expiresAt, slot.load().record.expiresAt, 0);

        EncryptedSessionSlot.Snapshot cleared = slot.compareAndSet(rotated.revision, CLEAR, null);
        assertNull(cleared.owner);
        assertNull(cleared.record);
        assertNotEquals(empty.revision, cleared.revision);
        assertEquals(cleared.revision, new EncryptedSessionSlot(backend).load().revision);
        assertNull(second.compareAndSet(empty.revision, INSTALL, TOKENS));
        EncryptedSessionSlot.Snapshot reinstalled = second.compareAndSet(cleared.revision, INSTALL, TOKENS);
        assertNotEquals(installed.owner, reinstalled.owner);
        assertEquals(empty.revision.length(), reinstalled.revision.length());
    }

    @Test
    public void distinctInstancesCommitOnlyOneConcurrentCas() throws Exception {
        String revision = slot.load().revision;
        EncryptedSessionSlot second = new EncryptedSessionSlot(backend);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch waiting = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            Future<EncryptedSessionSlot.Snapshot> left = pool.submit(() -> {
                waiting.countDown();
                assertTrue(start.await(5, TimeUnit.SECONDS));
                return slot.compareAndSet(revision, INSTALL, TOKENS);
            });
            Future<EncryptedSessionSlot.Snapshot> right = pool.submit(() -> {
                waiting.countDown();
                assertTrue(start.await(5, TimeUnit.SECONDS));
                return second.compareAndSet(revision, INSTALL, ROTATED);
            });
            assertTrue(waiting.await(5, TimeUnit.SECONDS));
            start.countDown();
            EncryptedSessionSlot.Snapshot a = left.get(5, TimeUnit.SECONDS);
            EncryptedSessionSlot.Snapshot b = right.get(5, TimeUnit.SECONDS);
            assertTrue((a == null) != (b == null));
            assertEquals((a == null ? b : a).revision, slot.load().revision);
            assertEquals(2, backend.publications);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    public void authenticatedFrameContainsNoPlainRecordOrIdentifiers() throws Exception {
        String revision = slot.load().revision;
        Set<String> ivs = new HashSet<>();
        Set<String> revisions = new HashSet<>();
        assertTrue(revisions.add(revision));
        for (int i = 0; i < 32; i++) {
            EncryptedSessionSlot.Snapshot installed = slot.compareAndSet(revision, INSTALL, TOKENS);
            String frame = new String(backend.bytes, StandardCharsets.ISO_8859_1);
            assertFalse(frame.contains(TOKENS.accountId));
            assertFalse(frame.contains(TOKENS.accessToken));
            assertFalse(frame.contains(TOKENS.refreshToken));
            assertFalse(frame.contains(installed.revision));
            assertFalse(frame.contains(installed.owner));
            assertTrue(ivs.add(Arrays.toString(Arrays.copyOfRange(backend.bytes, 1, 13))));
            revision = installed.revision;
            assertTrue(revisions.add(revision));
        }
        assertNotEquals(revision, new EncryptedSessionSlot(new TestBackend()).load().revision);
    }

    @Test
    public void corruptionAndUnavailableDoNotLookEmptyOrRepairTheSlot() throws Exception {
        String empty = slot.load().revision;
        slot.compareAndSet(empty, INSTALL, TOKENS);
        byte[] sealed = backend.bytes.clone();

        backend.readUnavailable = true;
        expect(UNAVAILABLE, slot::load);
        backend.readUnavailable = false;
        backend.keyUnavailable = true;
        expect(UNAVAILABLE, slot::load);
        backend.keyUnavailable = false;
        assertArrayEquals(sealed, backend.bytes);

        backend.bytes[backend.bytes.length - 1] ^= 1;
        expect(CORRUPT, slot::load);
        expect(CORRUPT, () -> slot.compareAndSet(empty, INSTALL, TOKENS));
        backend.bytes = null;
        expect(CORRUPT, slot::load);
        backend.bytes = sealed;
        backend.key = null;
        expect(CORRUPT, slot::load);
        assertEquals(2, backend.publications);
    }

    @Test
    public void failedPublicationAndLostAcknowledgementHaveDifferentOutcomes() throws Exception {
        String empty = slot.load().revision;
        byte[] original = backend.bytes.clone();
        backend.failBeforePublication = true;
        expect(UNAVAILABLE, () -> slot.compareAndSet(empty, INSTALL, TOKENS));
        assertArrayEquals(original, backend.bytes);
        assertEquals(empty, slot.load().revision);

        backend.failBeforePublication = false;
        backend.failAfterPublication = true;
        expect(COMMIT_UNKNOWN, () -> slot.compareAndSet(empty, INSTALL, TOKENS));
        EncryptedSessionSlot.Snapshot observed = new EncryptedSessionSlot(backend).load();
        assertNotEquals(empty, observed.revision);
        assertEquals(TOKENS.accessToken, observed.record.accessToken);
        assertNull(slot.compareAndSet(empty, INSTALL, TOKENS));
        assertEquals(2, backend.publications);
    }

    @Test
    public void staleCasAndIncompleteInitializationNeverPublishAnEmptyReset() throws Exception {
        assertNull(slot.compareAndSet("stale", INSTALL, TOKENS));
        assertNull(backend.key);
        assertEquals(0, backend.publications);

        backend.failBeforePublication = true;
        expect(UNAVAILABLE, slot::load);
        backend.failBeforePublication = false;
        expect(CORRUPT, () -> new EncryptedSessionSlot(backend).load());
        assertEquals(0, backend.publications);
    }

    @Test
    public void invalidMatchingUpdateCommitsNothing() throws Exception {
        String revision = slot.load().revision;
        expect(INVALID_UPDATE, () -> slot.compareAndSet(revision, ROTATE, ROTATED));
        expect(INVALID_UPDATE, () -> slot.compareAndSet(revision, INSTALL, null));
        expect(INVALID_UPDATE, () -> slot.compareAndSet(revision, CLEAR, TOKENS));
        expect(INVALID_UPDATE, () -> slot.compareAndSet(revision, INSTALL,
                new EncryptedSessionSlot.Tokens("account", "a".repeat(65536), "refresh", 1)));
        assertEquals(revision, slot.load().revision);
        assertEquals(1, backend.publications);
    }

    private interface Operation {
        Object run() throws Exception;
    }

    private static void expect(EncryptedSessionSlot.Failure failure, Operation operation) {
        EncryptedSessionSlot.SlotException error =
                assertThrows(EncryptedSessionSlot.SlotException.class, operation::run);
        assertEquals(failure, error.failure);
        assertEquals(failure.name(), error.getMessage());
    }
}
