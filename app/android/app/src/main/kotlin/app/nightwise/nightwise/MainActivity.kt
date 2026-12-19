package app.nightwise.nightwise

import android.speech.tts.TextToSpeech
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.util.Locale

class MainActivity : FlutterActivity() {
    private var speech: TextToSpeech? = null
    private var ready = false

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        speech = TextToSpeech(this) { status ->
            ready = status == TextToSpeech.SUCCESS
            if (ready) speech?.language = Locale("en", "IN")
        }
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "app.nightwise/voice")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "speak" -> {
                        if (!ready) result.error("NOT_READY", "Speech engine unavailable", null)
                        else {
                            speech?.speak(call.arguments as? String ?: "", TextToSpeech.QUEUE_FLUSH, null, "nightwise")
                            result.success(null)
                        }
                    }
                    "stop" -> { speech?.stop(); result.success(null) }
                    else -> result.notImplemented()
                }
            }
    }

    override fun onDestroy() {
        speech?.stop()
        speech?.shutdown()
        speech = null
        super.onDestroy()
    }
}
