package com.example.bibleberry.r20poc.authslot;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;

import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Native storage primitive. Deliberately has no Capacitor or provider entry point. */
final class EncryptedSessionSlot {
    static final int MAX_SEALED_BYTES = 256 * 1024;
    private static final int FORMAT = 1;
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;
    private static final byte[] AAD = "Bibleberry Android session slot v1".getBytes(StandardCharsets.UTF_8);
    private static final SecureRandom RANDOM = new SecureRandom();

    // Every instance of the one slot in the supported app process uses this monitor.
    private static final Object SLOT_MONITOR = new Object();

    enum Kind { INSTALL, ROTATE, CLEAR }
    enum Failure { CORRUPT, UNAVAILABLE, COMMIT_UNKNOWN, INVALID_UPDATE }

    static final class SlotException extends Exception {
        private static final long serialVersionUID = 1L;

        final Failure failure;

        SlotException(Failure failure) {
            super(failure.name());
            this.failure = failure;
        }
    }

    static final class Tokens {
        final String accountId;
        final String accessToken;
        final String refreshToken;
        final double expiresAt;

        // The payload format fixes AuthTokenStore's record version (1) and method (emailOtp).
        Tokens(String accountId, String accessToken, String refreshToken, double expiresAt) {
            this.accountId = accountId;
            this.accessToken = accessToken;
            this.refreshToken = refreshToken;
            this.expiresAt = expiresAt;
        }
    }

    static final class Snapshot {
        final String revision;
        final String owner;
        final Tokens record;

        private Snapshot(String revision, String owner, Tokens record) {
            this.revision = revision;
            this.owner = owner;
            this.record = record;
        }
    }

    interface Backend {
        // Null means confirmed absence. I/O and Keystore failures must throw.
        byte[] read() throws IOException, SlotException;
        SecretKey key() throws IOException, GeneralSecurityException;
        SecretKey createKey() throws GeneralSecurityException;

        // A throw precedes publication. False means publication occurred but durability is unknown.
        boolean replace(byte[] sealed) throws IOException;
    }

    private final Backend backend;

    EncryptedSessionSlot(Backend backend) {
        this.backend = backend;
    }

    Snapshot load() throws SlotException {
        synchronized (SLOT_MONITOR) {
            return readOrInitialize();
        }
    }

    /** Returns null on a stale revision. COMMIT_UNKNOWN requires explicit reconciliation. */
    Snapshot compareAndSet(String expected, Kind kind, Tokens tokens) throws SlotException {
        synchronized (SLOT_MONITOR) {
            // A CAS never initializes an absent slot. Only load creates the first empty revision.
            Snapshot current = read();
            if (current == null || !current.revision.equals(expected)) return null;
            if (kind == null || (kind == Kind.CLEAR ? tokens != null : !valid(tokens))
                    || (kind == Kind.ROTATE && current.owner == null)) {
                throw new SlotException(Failure.INVALID_UPDATE);
            }
            String revision = newRevision();
            String owner = kind == Kind.INSTALL ? revision : kind == Kind.ROTATE ? current.owner : null;
            Snapshot next = new Snapshot(revision, owner, tokens);
            persist(next, existingKey());
            return next;
        }
    }

    private Snapshot readOrInitialize() throws SlotException {
        Snapshot current = read();
        if (current != null) return current;
        Snapshot empty = new Snapshot(newRevision(), null, null);
        persist(empty, createKey());
        return empty;
    }

    private Snapshot read() throws SlotException {
        byte[] sealed;
        try {
            sealed = backend.read();
        } catch (IOException | RuntimeException e) {
            throw new SlotException(Failure.UNAVAILABLE);
        }
        SecretKey key = existingKey();
        if (sealed == null && key == null) return null;
        if (sealed == null || key == null) throw new SlotException(Failure.CORRUPT);
        return unseal(sealed, key);
    }

    private SecretKey existingKey() throws SlotException {
        try {
            return backend.key();
        } catch (IOException | GeneralSecurityException | RuntimeException e) {
            throw new SlotException(Failure.UNAVAILABLE);
        }
    }

    private SecretKey createKey() throws SlotException {
        try {
            return backend.createKey();
        } catch (GeneralSecurityException | RuntimeException e) {
            throw new SlotException(Failure.UNAVAILABLE);
        }
    }

    private void persist(Snapshot snapshot, SecretKey key) throws SlotException {
        if (key == null) throw new SlotException(Failure.CORRUPT);
        byte[] plaintext = encode(snapshot);
        byte[] sealed;
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key); // AndroidKeyStore generates a fresh IV.
            byte[] iv = cipher.getIV();
            if (iv == null || iv.length != IV_BYTES) throw new SlotException(Failure.UNAVAILABLE);
            cipher.updateAAD(AAD);
            byte[] ciphertext = cipher.doFinal(plaintext);
            sealed = new byte[1 + IV_BYTES + ciphertext.length];
            sealed[0] = FORMAT;
            System.arraycopy(iv, 0, sealed, 1, IV_BYTES);
            System.arraycopy(ciphertext, 0, sealed, 1 + IV_BYTES, ciphertext.length);
        } catch (GeneralSecurityException | RuntimeException e) {
            throw new SlotException(Failure.UNAVAILABLE);
        } finally {
            Arrays.fill(plaintext, (byte) 0);
        }
        try {
            if (!backend.replace(sealed)) throw new SlotException(Failure.COMMIT_UNKNOWN);
        } catch (IOException e) {
            throw new SlotException(Failure.UNAVAILABLE);
        }
    }

    private static Snapshot unseal(byte[] sealed, SecretKey key) throws SlotException {
        if (sealed.length < 1 + IV_BYTES + TAG_BITS / 8 || sealed.length > MAX_SEALED_BYTES
                || sealed[0] != FORMAT) {
            throw new SlotException(Failure.CORRUPT);
        }
        byte[] plaintext;
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, sealed, 1, IV_BYTES));
            cipher.updateAAD(AAD);
            plaintext = cipher.doFinal(sealed, 1 + IV_BYTES, sealed.length - 1 - IV_BYTES);
        } catch (AEADBadTagException e) {
            throw new SlotException(Failure.CORRUPT);
        } catch (GeneralSecurityException | RuntimeException e) {
            throw new SlotException(Failure.UNAVAILABLE);
        }
        try {
            return decode(plaintext);
        } finally {
            Arrays.fill(plaintext, (byte) 0);
        }
    }

    private static byte[] encode(Snapshot snapshot) throws SlotException {
        try (ByteArrayOutputStream bytes = new ByteArrayOutputStream();
             DataOutputStream stream = new DataOutputStream(bytes)) {
            stream.writeUTF(snapshot.revision);
            stream.writeBoolean(snapshot.record != null);
            if (snapshot.record != null) {
                stream.writeUTF(snapshot.owner);
                stream.writeUTF(snapshot.record.accountId);
                stream.writeUTF(snapshot.record.accessToken);
                stream.writeUTF(snapshot.record.refreshToken);
                stream.writeDouble(snapshot.record.expiresAt);
            }
            return bytes.toByteArray();
        } catch (IOException e) {
            throw new SlotException(Failure.INVALID_UPDATE);
        }
    }

    private static Snapshot decode(byte[] plaintext) throws SlotException {
        try (DataInputStream stream = new DataInputStream(new ByteArrayInputStream(plaintext))) {
            String revision = stream.readUTF();
            int hasRecord = stream.readUnsignedByte();
            if (hasRecord > 1) throw new SlotException(Failure.CORRUPT);
            String owner = hasRecord == 1 ? stream.readUTF() : null;
            Tokens tokens = hasRecord == 1
                    ? new Tokens(stream.readUTF(), stream.readUTF(), stream.readUTF(), stream.readDouble())
                    : null;
            if (!validId(revision) || (hasRecord == 1 && (!validId(owner) || !valid(tokens)))
                    || stream.read() != -1) {
                throw new SlotException(Failure.CORRUPT);
            }
            return new Snapshot(revision, owner, tokens);
        } catch (IOException e) {
            throw new SlotException(Failure.CORRUPT);
        }
    }

    private static boolean valid(Tokens tokens) {
        return tokens != null && tokens.accountId != null && !tokens.accountId.isEmpty()
                && tokens.accessToken != null && !tokens.accessToken.isEmpty()
                && tokens.refreshToken != null && !tokens.refreshToken.isEmpty()
                && Double.isFinite(tokens.expiresAt);
    }

    private static boolean validId(String id) {
        return id != null && id.length() == 64 && id.matches("[0-9a-f]+");
    }

    // Fresh entropy for every candidate, including writes following an ambiguous acknowledgement.
    private static String newRevision() {
        byte[] random = new byte[32];
        RANDOM.nextBytes(random);
        StringBuilder id = new StringBuilder(64);
        for (byte value : random) {
            id.append(Character.forDigit((value & 0xff) >>> 4, 16));
            id.append(Character.forDigit(value & 0xf, 16));
        }
        return id.toString();
    }
}
