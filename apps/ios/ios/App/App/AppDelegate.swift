// #ios-proof (issue 237): เปลือกแอปสำหรับพิสูจน์บน iPhone จำลองเท่านั้น ไม่ใช่แอปที่จะปล่อย
// ช่องสั่งงาน: เครื่อง macOS วาง Documents/cmd.json {id, js} → แอปรัน js ในหน้าเว็บ → เขียน Documents/res-<id>.json
import AVFoundation
import Capacitor
import UIKit
import WebKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        Proof.log("launch")
        // ข้อ 5: PROOF_AUDIO=1 = ตั้ง AVAudioSession แบบแอปโทร (คู่กับ UIBackgroundModes: audio ใน Info.plist)
        if ProcessInfo.processInfo.environment["PROOF_AUDIO"] == "1" {
            do {
                let s = AVAudioSession.sharedInstance()
                try s.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetoothHFP])
                try s.setActive(true)
                Proof.log("audio session active")
            } catch {
                Proof.log("audio session error \(error)")
            }
        }
        return true
    }
    func applicationWillTerminate(_ application: UIApplication) { Proof.log("terminate") }

    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

enum Proof {
    static let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    static func log(_ s: String) {
        let line = "\(Int(Date().timeIntervalSince1970 * 1000)) \(s)\n"
        let f = dir.appendingPathComponent("log.txt")
        if let h = try? FileHandle(forWritingTo: f) {
            h.seekToEndOfFile()
            h.write(Data(line.utf8))
            try? h.close()
        } else {
            try? line.write(to: f, atomically: true, encoding: .utf8)
        }
    }
}

class ProofViewController: CAPBridgeViewController {
    private var lastId = ""
    private var timer: Timer?
    private var beats = 0

    // กันยิงเว็บจริง: ในแอปโหลดได้เฉพาะเซิร์ฟเวอร์ทดสอบในเครื่อง
    private static let rules = """
    [{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^wss?://"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https://localhost:8790/"},"action":{"type":"ignore-previous-rules"}},
     {"trigger":{"url-filter":"^wss://localhost:8790/"},"action":{"type":"ignore-previous-rules"}}]
    """

    override func viewDidLoad() {
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "local-only", encodedContentRuleList: Self.rules) { [weak self] list, error in
            guard let self, let list else { return Proof.log("rules error \(String(describing: error))") }
            self.webView?.configuration.userContentController.add(list)
            Proof.log("rules on")
            self.loadWebView()
        }
        for (name, n) in [("background", UIApplication.didEnterBackgroundNotification), ("foreground", UIApplication.willEnterForegroundNotification)] {
            NotificationCenter.default.addObserver(forName: n, object: nil, queue: .main) { _ in Proof.log(name) }
        }
        timer = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak self] _ in self?.poll() }
    }

    private func poll() {
        beats += 1
        if beats % 5 == 0 { Proof.log("beat") }
        guard let d = try? Data(contentsOf: Proof.dir.appendingPathComponent("cmd.json")),
              let o = try? JSONSerialization.jsonObject(with: d) as? [String: String],
              let id = o["id"], let js = o["js"], id != lastId else { return }
        lastId = id
        webView?.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { r in
            var out: [String: Any] = [:]
            switch r {
            case .success(let v): out["ok"] = v as? String ?? String(describing: v)
            case .failure(let e): out["error"] = String(describing: e)
            }
            if let d = try? JSONSerialization.data(withJSONObject: out) {
                try? d.write(to: Proof.dir.appendingPathComponent("res-\(id).json"), options: .atomic)
            }
        }
    }
}
