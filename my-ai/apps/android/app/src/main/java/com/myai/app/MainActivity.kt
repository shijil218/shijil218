package com.myai.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.myai.app.ui.AppRoot
import com.myai.app.ui.MyAITheme

class MainActivity : ComponentActivity() {
    private val vm: ChatViewModel by viewModels()
    /** Never keep the microphone open in the background. */
    override fun onStop() { super.onStop(); vm.stopConversation() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val mode by vm.theme.collectAsState()
            MyAITheme(mode) {
                val session by vm.session.collectAsState()
                AppRoot(vm, signedIn = session != null)
            }
        }
    }
}
