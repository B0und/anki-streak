package com.ankistreak.anime

import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.BadPaddingException
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class Session(private val prefs: SharedPreferences) {
  private companion object {
    val lock = Any()
  }
  val current get() = prefs.getString("session", null)
  private val alias = "anki-streak-friends"
  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(alias, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance("AES", "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    }.generateKey()
  }

  fun save(token: String) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val bytes = cipher.iv + cipher.doFinal(token.toByteArray())
    synchronized(lock) {
      prefs.edit().putString("session", Base64.encodeToString(bytes, Base64.NO_WRAP)).apply()
    }
  }

  // An old in-flight report can fail after a new account has signed in.
  fun clear(encoded: String) = synchronized(lock) {
    if (current == encoded) prefs.edit().remove("session").apply()
  }

  fun read(encoded: String): String {
    try {
      val bytes = Base64.decode(encoded, Base64.NO_WRAP)
      require(bytes.size > 12 + 16)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
      return String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8)
    } catch (failure: Exception) {
      if (failure is BadPaddingException || failure is KeyPermanentlyInvalidatedException ||
        failure is IllegalArgumentException) clear(encoded)
      throw failure
    }
  }
}
