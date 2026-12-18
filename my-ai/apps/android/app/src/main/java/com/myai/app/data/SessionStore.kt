package com.myai.app.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/** Persists the auth session in Android-Keystore-backed encrypted storage. */
interface SessionStore {
    fun load(): AuthSession?
    fun save(s: AuthSession)
    fun clear()
    fun deviceId(): String?
    fun saveDeviceId(id: String)
}

class EncryptedSessionStore(context: Context) : SessionStore {
    private val prefs: SharedPreferences = EncryptedSharedPreferences.create(
        context, "session",
        MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )
    override fun load(): AuthSession? {
        val a = prefs.getString("access", null) ?: return null
        val r = prefs.getString("refresh", null) ?: return null
        val id = prefs.getString("uid", null)
        return AuthSession(a, r, id?.let { AuthUser(it, prefs.getString("email", null)) })
    }
    override fun save(s: AuthSession) {
        prefs.edit().putString("access", s.accessToken).putString("refresh", s.refreshToken)
            .putString("uid", s.user?.id).putString("email", s.user?.email).apply()
    }
    override fun clear() { prefs.edit().remove("access").remove("refresh").remove("uid").remove("email").apply() } // device id survives sign-out so "this device" stays stable
    override fun deviceId(): String? = prefs.getString("device", null)
    override fun saveDeviceId(id: String) { prefs.edit().putString("device", id).apply() }
}

class MemorySessionStore : SessionStore {
    private var s: AuthSession? = null
    override fun load() = s
    override fun save(s: AuthSession) { this.s = s }
    override fun clear() { s = null }
    private var dev: String? = null
    override fun deviceId() = dev
    override fun saveDeviceId(id: String) { dev = id }
}
