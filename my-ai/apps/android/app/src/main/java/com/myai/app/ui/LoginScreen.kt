package com.myai.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.myai.app.data.SignUpResult

@Composable
fun LoginScreen(configured: Boolean, onSignIn: (String, String, (String) -> Unit) -> Unit,
                onSignUp: (String, String, (SignUpResult) -> Unit, (String) -> Unit) -> Unit) {
    var signup by remember { mutableStateOf(false) }
    var email by remember { mutableStateOf("") }
    var pw by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var info by remember { mutableStateOf<String?>(null) }

    AuroraBackground {
        Column(Modifier.fillMaxSize().systemBarsPadding().imePadding().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
            AiOrb(size = 96.dp)
            Text("MY AI", style = MaterialTheme.typography.headlineLarge)
            Text("Your personal voice assistant", color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(24.dp))
            Column(Modifier.widthIn(max = 420.dp).clip(RoundedCornerShape(28.dp)).background(MaterialTheme.colorScheme.surface.copy(alpha = .8f)).padding(20.dp)) {
                if (!configured) Text("App is not configured: set SUPABASE_URL and SUPABASE_ANON_KEY in local.properties and rebuild.", color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(bottom = 12.dp))
                OutlinedTextField(email, { email = it }, label = { Text("Email") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), shape = RoundedCornerShape(16.dp))
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(pw, { pw = it }, label = { Text("Password") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), shape = RoundedCornerShape(16.dp))
                error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 10.dp)) }
                info?.let { Text(it, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 10.dp)) }
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = {
                        busy = true; error = null; info = null
                        val fail: (String) -> Unit = { error = it; busy = false }
                        if (signup) onSignUp(email.trim(), pw, { r -> busy = false; if (r is SignUpResult.ConfirmEmail) info = "Check your inbox to confirm your email, then sign in." }, fail)
                        else onSignIn(email.trim(), pw, fail)
                    },
                    enabled = configured && !busy && email.isNotBlank() && pw.length >= 8,
                    modifier = Modifier.fillMaxWidth().height(52.dp), shape = RoundedCornerShape(16.dp),
                ) { if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) else Text(if (signup) "Create account" else "Sign in") }
                TextButton(onClick = { signup = !signup; error = null; info = null }, modifier = Modifier.align(Alignment.CenterHorizontally)) {
                    Text(if (signup) "I already have an account" else "Create an account")
                }
            }
        }
    }
}
