package com.ankistreak.blood;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** No OAuth credentials or bearer tokens cross the JNI boundary. */
final class Session {
    private static final String ALIAS = BuildConfig.DEBUG ? "anki-streak-blood" : "anki-streak-friends";
    private static final String KEYSTORE = "AndroidKeyStore";
    private final SharedPreferences store;

    Session(Context context) {
        store = context.getSharedPreferences(BuildConfig.DEBUG ? "account" : "nsh-friends", Context.MODE_PRIVATE);
    }

    private SecretKey key() throws GeneralSecurityException, IOException {
        KeyStore keys = KeyStore.getInstance(KEYSTORE);
        keys.load(null);
        if (keys.getKey(ALIAS, null) instanceof SecretKey found) return found;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    boolean present() { return store.contains("session"); }

    void clear() throws IOException {
        if (!store.edit().remove("session").commit()) throw new IOException("Session removal failed");
    }

    void save(String token) throws GeneralSecurityException, IOException {
        if (token.isEmpty() || token.contains("\n") || token.contains("\r")) throw new IOException("Invalid token");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = cipher.getIV();
        byte[] ciphertext = cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
        byte[] data = ByteBuffer.allocate(iv.length + ciphertext.length).put(iv).put(ciphertext).array();
        if (!store.edit().putString("session", Base64.encodeToString(data, Base64.NO_WRAP)).commit())
            throw new IOException("Session storage failed");
    }

    String read() throws IOException, GeneralSecurityException {
        String stored = store.getString("session", null);
        if (stored == null) return null;
        try {
            byte[] data = Base64.decode(stored, Base64.NO_WRAP);
            if (data.length <= 28) throw new IllegalArgumentException();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, data, 0, 12));
            return new String(cipher.doFinal(data, 12, data.length - 12), StandardCharsets.UTF_8);
        } catch (javax.crypto.BadPaddingException | android.security.keystore.KeyPermanentlyInvalidatedException |
                 IllegalArgumentException unusable) {
            clear();
            return null;
        }
    }
}
