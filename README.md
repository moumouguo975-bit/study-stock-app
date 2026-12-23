# 📱 学财助手 Pro v3.1 (全平台版)

> **全平台学习与生活工作台**：全局流光毛玻璃 · WakeUp 风格周网格课表 · 现代分级提醒与番茄钟 · MusicFree 全曲库音乐（B站完整高码率/5sing/网易/Audius） · 四六级/考研真题/柯林斯双解词典（英美双发音） · 高精度 OCR · **AI 小熊猫多中转 Agent 工作台（CC-Switch/WorkBuddy/多协议多模型 + App 实操 + 高清中文 PDF/Excel 导出）** · 客户端直连全球股市

<p align="center">
  <a href="https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-latest.apk"><img src="https://img.shields.io/badge/Android-APK%20%E7%9B%B4%E9%93%BE%E4%B8%8B%E8%BD%BD-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Android APK" /></a>
  <a href="https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Windows-x64-Portable.exe"><img src="https://img.shields.io/badge/Windows-x64%20%E7%BB%BF%E8%89%B2%E7%89%88-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows" /></a>
  <a href="https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Linux-x64.AppImage"><img src="https://img.shields.io/badge/Linux-AppImage-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="Linux" /></a>
  <a href="https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-macOS-arm64.dmg"><img src="https://img.shields.io/badge/macOS-Apple%20Silicon-000000?style=for-the-badge&logo=apple&logoColor=white" alt="macOS" /></a>
  <a href="https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-iOS-unsigned.ipa"><img src="https://img.shields.io/badge/iOS-IPA%20%E4%BE%A7%E8%BD%BD%E5%8C%85-555555?style=for-the-badge&logo=ios&logoColor=white" alt="iOS IPA" /></a>
</p>

<p align="center">
  <a href="#download">⬇️ 全平台下载总表</a>
  &nbsp;|&nbsp;
  <a href="#android">📱 Android</a>
  &nbsp;|&nbsp;
  <a href="#ios">🍎 iOS / iPadOS</a>
  &nbsp;|&nbsp;
  <a href="#windows">🪟 Windows</a>
  &nbsp;|&nbsp;
  <a href="#linux">🐧 Linux</a>
  &nbsp;|&nbsp;
  <a href="#macos">💻 macOS</a>
  &nbsp;|&nbsp;
  <a href="#features">✨ 核心功能</a>
  &nbsp;|&nbsp;
  <a href="https://github.com/moumouguo975-bit/study-stock-app/releases/latest">📦 全部发行版</a>
</p>

---

<a id="download"></a>
## ⬇️ 全平台一键下载总表

| 平台 | 适用系统 | 推荐直接下载（免登录免解压） | 备选安装包 / 安装方式 |
| :--- | :--- | :--- | :--- |
| **📱 Android** | Android 10+ 手机/平板 | [**StudyStockApp-latest.apk**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-latest.apk) | [ADB / PowerShell 一键装](#android) |
| **🍎 iOS / iPadOS** | iPhone / iPad | [**StudyStockApp-iOS-unsigned.ipa**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-iOS-unsigned.ipa) | [TrollStore / AltStore / Safari PWA](#ios) |
| **🪟 Windows** | Windows 10 / 11 (x64) | [**绿色便携单文件 .exe**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Windows-x64-Portable.exe) | [**标准安装版 Setup.exe**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Windows-x64-Setup.exe) · [PowerShell 一键装](#windows) |
| **🐧 Linux** | Ubuntu / Debian / Arch / Fedora (x64) | [**通用免安装 .AppImage**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Linux-x64.AppImage) | [**Debian/Ubuntu .deb**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Linux-amd64.deb) · [终端一行安装](#linux) |
| **💻 macOS** | macOS 12+ (M1–M4 / Intel) | [**Apple Silicon (arm64).dmg**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-macOS-arm64.dmg) | [**Intel (x64).dmg**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-macOS-x64.dmg) · [打开说明](#macos) |

> 🔎 查看所有历史版本与云端编译日志：[Releases 页面](https://github.com/moumouguo975-bit/study-stock-app/releases) · [Android 编译记录](https://github.com/moumouguo975-bit/study-stock-app/actions/workflows/build_android_apk.yml) · [Win/Linux/macOS/iOS 编译记录](https://github.com/moumouguo975-bit/study-stock-app/actions/workflows/build_multiplatform.yml)

---

<a id="android"></a>
## 📱 Android 安装方式

- **方式 1（最简单）**：手机浏览器直接点击 [**StudyStockApp-latest.apk**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-latest.apk) 下载并安装。
- **方式 2（Windows PowerShell 一键下载 / ADB 直装到手机）**：
```powershell
$apk = "$env:USERPROFILE\Desktop\StudyStockApp-latest.apk"; Invoke-WebRequest "https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-latest.apk" -OutFile $apk; if (Get-Command adb -ErrorAction SilentlyContinue) { adb install -r $apk } else { explorer.exe "/select,$apk" }
```

---

<a id="ios"></a>
## 🍎 iOS / iPadOS 安装方式

- **方式 1（原生 App 侧载，支持 TrollStore / AltStore / Sideloadly / 爱思助手）**：
  直接下载未签名安装包 [**StudyStockApp-iOS-unsigned.ipa**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-iOS-unsigned.ipa)，使用 TrollStore 永久免签安装，或通过 Sideloadly / AltStore 自签安装到 iPhone / iPad。
- **方式 2（零签名 Safari PWA 全屏桌面应用）**：
  本项目已内置完整 PWA 清单（`manifest.webmanifest`）、桌面图标与离线缓存（`sw.js`）。在局域网或自部署地址用 Safari 打开后，点击底部 **分享按钮 →「添加到主屏幕」**，即可获得全屏无地址栏的原生级图标体验。

---

<a id="windows"></a>
## 🪟 Windows 安装方式

- **免安装绿色版**：直接下载 [**StudyStockApp-Windows-x64-Portable.exe**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Windows-x64-Portable.exe)，双击即开（内置独立代理内核，翻译/四六级考研词典/B站5sing音乐/股市零跨域直连）。
- **标准安装版**：下载 [**StudyStockApp-Windows-x64-Setup.exe**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Windows-x64-Setup.exe) 创建桌面快捷方式。
- **PowerShell 一行下载并直接运行绿色版**：
```powershell
$exe = "$env:USERPROFILE\Desktop\StudyStockApp.exe"; Invoke-WebRequest "https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Windows-x64-Portable.exe" -OutFile $exe; Start-Process $exe
```
- **PowerShell 一行拉取源码并在浏览器本地预览（免下桌面包）**：
```powershell
git clone https://github.com/moumouguo975-bit/study-stock-app.git; Set-Location study-stock-app; npm install; npm run build; Start-Process "http://127.0.0.1:4173"; npm run preview
```

---

<a id="linux"></a>
## 🐧 Linux 安装方式（Ubuntu / Debian / Arch / Fedora）

- **通用 AppImage（一行命令下载并运行）**：
```bash
curl -L "https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Linux-x64.AppImage" -o ~/StudyStockApp.AppImage && chmod +x ~/StudyStockApp.AppImage && ~/StudyStockApp.AppImage --no-sandbox
```
- **Ubuntu / Debian / Deepin / Mint（`.deb` 一行安装）**：
```bash
curl -L "https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-Linux-amd64.deb" -o /tmp/studystock.deb && sudo apt install -y /tmp/studystock.deb
```

---

<a id="macos"></a>
## 💻 macOS 安装方式（Apple Silicon & Intel）

- **Apple Silicon (M1 / M2 / M3 / M4)**：下载 [**StudyStockApp-macOS-arm64.dmg**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-macOS-arm64.dmg)
- **Intel Mac**：下载 [**StudyStockApp-macOS-x64.dmg**](https://github.com/moumouguo975-bit/study-stock-app/releases/latest/download/StudyStockApp-macOS-x64.dmg)
- 拖入 `Applications` 文件夹后，因开源未购买苹果开发者签名，首次打开若提示“无法验证开发者”，在终端执行一行解除隔离即可正常打开：
```bash
xattr -cr /Applications/StudyStockApp.app && open /Applications/StudyStockApp.app
```

---

<a id="features"></a>
## ✨ v3.1 核心功能全景

1. **🎨 全局毛玻璃拟态 & 60fps 跟手交互**：GPU 合成流光背景，顶栏/底栏/卡片/课表/提醒/弹窗全覆盖，浅色/暗黑模式自动适配；手机端与电脑宽屏双套自适应布局。
2. **📅 WakeUp 风格周网格课表 & 一键导入**：7×12 彩色毛玻璃周网格、自定义节次作息、点空格子排课、点课块编辑换色、左右滑动切周；支持 **OCR 识图导入 / 教务文本粘贴 / WakeUp JSON / ICS 日历导入导出**。
3. **⏰ 现代化提醒中心、贪睡响铃 & 番茄钟**：实时倒计时卡片、高/中/低优先级与双阶段提前预警、4 种渐强铃声 + 5/10 分钟贪睡、15–60 分钟专注番茄钟、Android 底层系统闹钟/日历同步。
4. **🎵 MusicFree 全曲库音乐 & 跨源 LRC 歌词**：内置 **B站全曲库（完整高码率）** + **5sing 完整曲库** + 网易公开 + Audius，支持自动跨源滚动歌词、一键「换完整源」、社区开源聚合订阅源、本地音频直读、硬件 EQ 与助眠白噪音。
5. **🌐 权威词典翻译（四六级/考研/柯林斯/英美双发音）**：国内直连高速引擎，展示 `CET4/CET6/考研/IELTS/TOEFL/GRE` 考纲标签、柯林斯星级、历年真题原句、写作高分表达、英英双解、近义辨析、网络流行短语、词根词缀；**单击任意英文词弹出轻量毛玻璃悬浮释义卡**，内置生词本支持遮罩背诵自测。
6. **🐼 AI 小熊猫多中转 Agent 工作台**：支持 **CC-Switch / WorkBuddy / OneAPI / OpenRouter / Claude (Anthropic 协议) / Gemini 原生 / DeepSeek / 本地 Ollama** 多档案管理、一键拉取多厂商模型列表、自定义 HTTP Headers、模式切换（Agent操控 / 资料精析 / 深度思考 / 闲聊）、精细上下文与资料库文件挂载、多模态发图解题；**真正可操控 App**（读写课表、新建/打卡提醒、OCR 读取导入资料并分析整理、查词存生词本，以及**一键导出真实高清中文 PDF / 标准 Excel `.xlsx` / CSV / Markdown 文件**）。
7. **📈 客户端直连全球股市 & 每日财经**：支持 A股/港股/美股/欧亚指数与个股实时走势图（5日/1月/3月/1年十字准星查价），所有个人数据 100% 仅存本地。

---

<a id="structure"></a>
## 📂 目录结构

```text
study-stock-app/
├── package.json                           # Web/Capacitor 依赖与打包脚本
├── capacitor.config.json                  # Android / iOS 原生工程配置
├── desktop/
│   ├── package.json                       # Electron 跨平台桌面端配置 (Win/Linux/macOS)
│   ├── main.js                            # 桌面端主进程（内置零跨域本地代理）
│   └── icon.png                           # 桌面应用图标
├── www/
│   ├── index.html                         # 全局毛玻璃移动端 + 宽屏响应式 UI
│   ├── manifest.webmanifest               # iOS / Android / 桌面 PWA 清单
│   ├── sw.js                              # PWA 离线外壳 Service Worker
│   └── icon.svg / icon-192.png / icon-512.png / apple-touch-icon.png
├── src/
│   ├── app.js                             # 主入口（外观/60fps导航/天气/响铃/资料库/直连股市）
│   ├── utils.js                           # 安全转义、存储、HTTP 与桌面/本地代理桥接
│   ├── schedule-pro.js                    # WakeUp风格周网格课表、多通道导入与提醒番茄钟
│   ├── music-pro.js                       # MusicFree全曲库引擎、跨源歌词与播放器
│   ├── dict-pro.js                        # 四六级/考研/柯林斯双解词典、悬浮查词与生词本
│   ├── ocr-web.js                         # 免费网页 / 离线 RapidOCR / 远程 Umi-OCR 桥接
│   ├── doc-exporter.js                    # 高清中文 PDF / 标准 Excel (.xlsx) / CSV / Markdown 导出引擎
│   └── panda-pet.js                       # AI 小熊猫多中转 Agent 工作台（多协议/多模态/工具调用）
├── scripts/
│   ├── dev_preview.mjs                    # 仅监听 127.0.0.1 的本机预览脚本
│   └── fetch_stocks.py                    # Actions 定时股市与新闻抓取脚本
└── .github/workflows/
    ├── build_android_apk.yml              # 自动编译 Android APK 并发布至 Latest Release
    ├── build_multiplatform.yml            # 自动编译 Windows / Linux / macOS / iOS 并发布至 Latest Release
    └── update_stocks.yml                  # 定时更新市场数据
```
