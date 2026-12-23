# 📱 学财助手 Pro v3.0 (Study & Finance Hub)

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Android%2010%2B%20(Capacitor%206)-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Android" />
  <img src="https://img.shields.io/badge/UI-Global%20Glassmorphism-6366F1?style=for-the-badge" alt="Glassmorphism" />
  <img src="https://img.shields.io/badge/Music-MusicFree%20Full%20Engine-EC4899?style=for-the-badge" alt="MusicFree" />
  <img src="https://img.shields.io/badge/Dict-CET4%2F6%20%C2%B7%20%E8%80%83%E7%A0%94%20%C2%B7%20Collins-059669?style=for-the-badge" alt="Dictionary" />
  <img src="https://img.shields.io/badge/Privacy-Private%20%26%20Local--First-F59E0B?style=for-the-badge" alt="Privacy" />
</p>

<p align="center">
  <b>纯自用、零服务器、私有仓库友好的全能学习与生活助手：全局流光毛玻璃、WakeUp 风格周网格课表、现代分级提醒与番茄钟、MusicFree 全曲库音乐、四六级/考研真题/柯林斯双解词典、高精度 OCR、AI 小熊猫桌宠与客户端直连全球股市</b>
</p>

---

## ✨ v3.0 核心升级亮点

### 1. 🎨 全局毛玻璃拟态 & 60fps 跟手交互
- **真·全局毛玻璃**：GPU 合成流光背景层，顶栏、底栏、天气仪表盘、所有卡片、输入框、弹窗、周课表、提醒倒计时、全屏响铃与悬浮查词卡统一半透明磨砂质感，完美适配浅色/暗黑模式与全面屏安全区。
- **100% 跟手零掉帧**：底栏液态胶囊采用 Pointer Events + `requestAnimationFrame` + GPU `translate3d` 实时跟随，松手瞬间切换页面，彻底根治拖动卡顿。

### 2. 📅 WakeUp 风格周网格课表 & 多通道一键导入
- **视觉周课表**：默认呈现 7 天 × 12 节彩色毛玻璃网格课表（自动对齐日期、今日高亮、冲突课程角标、当前时间红色进度线、左右滑动切周、网格/列表一键切换、支持自定义 12 节作息时间）。
- **所见即所得排课**：点击任意空格子直接新增课程，点击任意课程块可查看详情、编辑、换色、写系统闹钟/系统日历或删除。
- **多通道一键导入与本地备份**：
  - **📷 截图/拍照 OCR 智能识别导入**（兼容教务截图换行、单双周、教师与教学楼教室解析）；
  - **📋 教务文本 / WakeUp JSON / ICS 日历 / CSV** 一键粘贴或选文件批量导入；
  - **📤 纯本地 JSON / ICS 导出备份**，所有数据仅存本机。

### 3. ⏰ 现代化提醒中心、贪睡响铃 & 专注番茄钟
- **实时倒计时 Hero 卡**：自动汇总下一节课与最近考试/待办，每秒动态刷新。
- **现代分级日程**：支持 `考试 / 日程 / 待办 / 闹钟` 分类、高/中/低优先级、重复周期、**双阶段提前预警**（如提前 1 天 + 提前 30 分钟）与完成打卡。
- **毛玻璃全屏响铃 + 贪睡**：内置 4 种铃声风格（清脆风铃渐强 / 轻快钢琴 / 经典唤醒 / 纯震动），支持 **5 分钟 / 10 分钟贪睡再响**，并保留手机底层系统闹钟与日历同步。
- **专注番茄钟**：15/25/45/60 分钟学习倒计时，专注结束自动提醒并统计次数。

### 4. 🎵 MusicFree 全曲库音乐引擎 & 跨源同步歌词
- **内置免费完整版音源**：新增 **B站全曲库（完整高码率音频流，原生 `Referer` 透传）** 与 **5sing 完整曲库**，配合网易公开源与 Audius 欧美完整源，告别“搜不到 / 只有 30 秒试听”。
- **跨源同步 LRC 歌词 & 一键换完整源**：自动跨源匹配滚动歌词（点击歌词跳转进度）；遇到试听或异常源时支持一键「🔁 换完整源」；内置 3 组精选 GitHub/Gitee 开源社区 MusicFree 聚合订阅源。
- **零占用后台播放 & 硬件 EQ**：原生 `MusicService` 前台服务 + 5 种音效预设 + 3 段均衡器 + 本地音频 SAF 原路径直读 + 4 种离线助眠白噪音。

### 5. 🌐 权威词典翻译：四六级 / 考研真题 / 柯林斯英英 / 英美双发音
- **英美双真人发音**：提供 `🇺🇸 美音` 与 `🇬🇧 英音` 双按钮真人发声，并修复 Android 原生 TTS `en-GB` / `en-US` 口音区分。
- **5 大权威模块**：自动标注 `CET4 / CET6 / 考研 / IELTS / TOEFL / GRE` 与柯林斯星级，覆盖**历年真题原句、写作高分表达、柯林斯高阶双解、英英权威解释、近义词辨析、常用固定短语、网络流行热词短语、词根词缀巧记与词源**。
- **国内直连高速引擎**：有道全量接口设为第 1 顺位（国内直连秒出整句翻译与完整词典，不受 Google 限流影响），Google / MyMemory / FreeDictionary 多重兜底。
- **全局点词悬浮查词卡 & 生词本**：在例句、译文、资料库笔记中**单击任意英文词**弹出轻量毛玻璃悬浮释义卡，双击跳完整详情；内置**生词本**支持按考试标签筛选、遮罩背诵自测与本地导出。

### 6. 🔒 隐私安全与客户端直连股市
- **私有仓库友好**：股市模块默认改为**客户端直连东方财富 / Yahoo 实时拉取 A股/港股/美股/欧亚行情**，无需公开 GitHub 仓库；所有 API Key、课表、生词本、音乐插件均仅存本机。

---

## 🛠️ 本地开发与预览

```bash
npm install
npm run build     # 打包 src/app.js -> www/app.js
npm run preview   # 启动仅限本机 127.0.0.1:4173 的预览服务（含本地跨域转发）
```

## ⬇️ 获取最新 Android APK

推送代码到你的私有仓库后，GitHub Actions（`.github/workflows/build_android_apk.yml`）会自动云端编译并上传私有构建产物 `StudyStockApp-Android-APK`（仅仓库所有者可见与下载）。

---

## 📂 目录结构

```text
study-stock-app/
├── package.json                           # 依赖与构建/本地预览脚本
├── capacitor.config.json                  # Capacitor Android 应用配置
├── stocks.json                            # 关注指数与个股配置
├── scripts/
│   ├── dev_preview.mjs                    # 仅监听 127.0.0.1 的本机预览与代理脚本
│   └── fetch_stocks.py                    # Actions 定时股市与新闻抓取脚本
├── www/
│   └── index.html                         # 全局毛玻璃样式与移动端 UI 结构
├── src/
│   ├── app.js                             # 主入口（外观/60fps导航/天气/响铃/资料库/直连股市）
│   ├── utils.js                           # 安全转义、存储、HTTP 与本地预览桥接工具
│   ├── schedule-pro.js                    # WakeUp风格周网格课表、多通道导入与提醒番茄钟
│   ├── music-pro.js                       # MusicFree全曲库引擎、跨源歌词与播放器
│   ├── dict-pro.js                        # 四六级/考研/柯林斯双解词典、悬浮查词与生词本
│   ├── ocr-web.js                         # 网页/离线/远程三模 OCR 识别桥接
│   └── panda-pet.js                       # 可吸附隐藏 AI 小熊猫桌宠
└── .github/workflows/
    ├── build_android_apk.yml              # 云端编译 Android APK（含 MusicService & RapidOCR）
    └── update_stocks.yml                  # 定时更新市场数据
```
