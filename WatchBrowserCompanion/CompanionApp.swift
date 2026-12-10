import SwiftUI

@main
struct WatchBrowserCompanionApp: App {
    var body: some Scene {
        WindowGroup {
            ZStack {
                Color.black.ignoresSafeArea()
                VStack(spacing: 14) {
                    Image(systemName: "applewatch")
                        .font(.system(size: 52, weight: .semibold))
                        .foregroundStyle(Color(red: 0.416, green: 0.831, blue: 0.922))
                    Text("手錶應用程式")
                        .font(.title2.bold())
                        .foregroundStyle(.white)
                    Text("此 App 用於將 WatchBrowser 安裝至配對的 Apple Watch。")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    Text("請在手錶上開啟「手錶應用程式」，點選畫面右下角的齒輪圖示設定伺服器網址（支援 https:// 或同 Wi-Fi 的 http://區域網路IP:8787）。")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .padding(28)
            }
            .preferredColorScheme(.dark)
        }
    }
}
