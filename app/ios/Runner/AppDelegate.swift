import Flutter
import UIKit
import AVFoundation

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let speech = AVSpeechSynthesizer()
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "NightWiseVoice") {
      let channel = FlutterMethodChannel(name: "app.nightwise/voice", binaryMessenger: registrar.messenger())
      channel.setMethodCallHandler { [weak self] call, result in
        guard let self = self else { result(nil); return }
        switch call.method {
        case "speak":
          try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .voicePrompt, options: [.duckOthers])
          try? AVAudioSession.sharedInstance().setActive(true)
          self.speech.stopSpeaking(at: .immediate)
          let utterance = AVSpeechUtterance(string: call.arguments as? String ?? "")
          utterance.voice = AVSpeechSynthesisVoice(language: "en-IN")
          self.speech.speak(utterance)
          result(nil)
        case "stop":
          self.speech.stopSpeaking(at: .immediate)
          try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
          result(nil)
        default: result(FlutterMethodNotImplemented)
        }
      }
    }
  }
}
