# 🎭 Cue Master (專業開源跨平台劇場影音播放控制系統)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-green.svg)](#)
[![Node](https://img.shields.io/badge/Node-%3E%3D18.0.0-brightgreen.svg)](#)
[![Electron](https://img.shields.io/badge/Electron-Desktop%20Ready-blueviolet.svg)](#)

> **擺脫 macOS 與昂貴專用軟體的門檻！**  
> Cue Master 是一套專為中小型劇團、學校劇社、舞監與獨立劇場創作者量身打造的**跨平台開源影音播控與字幕聯控系統**。  
> 兼具**原生桌面程式的順暢、Web 跨裝置無線協同的高靈活性**，以及劇場實戰所需的**極致防呆與緊急應變機制**。

---

## 🌟 核心特色

### 1. 🎭 專為劇場實戰打造的「單人執台雙軌並行」工作流
在許多中小型演出中，音響／影像技術人員常需兼顧現場對白字幕播映：
* **主軌道 (音效 / 影像 / 淡入淡出 Cue)**：
  * `[Space]`（空白鍵）：執行目前 Standby 待命 Cue。
  * `[↑]` / `[↓]`：自由上下選取待命 Cue，完全不干擾當前正在播放的影音。
  * **滑鼠雙擊任一 Cue**：演出中臨時突發狀況（如演員漏詞、跳段），立刻中斷舊狀態並**零延遲直接播放該 Cue**。
  * **快速雙擊 `[Esc]`**：全場 **PANIC 緊急煞車**（1秒平滑淡出所有音效並畫面全黑歸零）。
* **副軌道 (即時台詞字幕推進)**：
  * 主控台 Show 播放模式底部內建 **即時字幕播控橫幅 (Live Subtitle Strip)**。
  * `[PageDown]`：下一句字幕推進（平滑過渡，完全不影響選 Cue）。
  * `[PageUp]`：上一句字幕回退。
  * `[ \ ]` 鍵：一鍵黑幕隱藏字幕 (Blank / Toggle)。
  * **滑鼠雙擊任一字幕行**：演員臨時搶話或跳詞時，立刻插播該句台詞。

### 2. 📺 智慧雙螢幕與外接投影系統 (`/stage` & `/subtitle-screen`)
* **原生雙螢幕自動偵測**：Electron 桌面模式下，一鍵點擊「開啟舞台投影」，自動識別外接投影螢幕並全螢幕置頂呈現。
* **True Black 純黑畫布**：進入全螢幕後永久純黑，自動隱藏滑鼠游標與作業系統視窗元件，絕不漏光出戲。
* **無黑色塊透明字幕疊加**：支援高對比純淨黑邊陰影文字疊加於舞台影像上方，完美呈現如電影般的透明質感。
* **獨立純字幕投影副螢幕 (`/subtitle-screen`)**：若劇場備有專用字幕機（如觀眾席兩側字幕電視），可單獨投影純字幕畫面。

### 3. 📱 跨裝置多工協同：獨立字幕播控台 (`/subtitle-deck`)
* 支援由專職字幕員透過 **iPad、手機或第二台筆電** 連線至同一區域網路：
  * 網址：`http://主機IP:8080/subtitle-deck`
* 毫秒級 WebSocket 雙向即時廣播同步，主控台與平板字幕員任一方推動字幕，全場螢幕同步更新！

### 4. 🔄 雙向相容 QLab 5 專案檔 (`.qlab5`)
* 內建基於 Python 3 的原生二進位 Plist 解析核心，支援：
  * **無痛匯入**：直接讀取 macOS QLab 5 專案檔，自動提取 Audio / Video / Fade / Group 等 Cue 結構與時間參數。
  * **雙向導出**：將 Cue Master 編修後之專案導出為標準二進位 `.qlab5` 檔案，在 macOS 上 100% 正常載入。

### 5. 🎬 一按 GO 就交叉淡化，可關閉字幕
* 視訊與圖片 Cue 一按 GO：新畫面淡入、舊畫面淡出同時進行（預設 1 秒，可在專案檔用 `fadeIn` 指定，0 為直接切換）。
* 淡化 Cue 可用 `fadeTarget` 指定只淡聲音 (`audio`)、只淡畫面 (`visual`) 或全部 (`all`)。
* 頂端「💬 字幕：開／關」按鈕：關閉後舞台不顯示任何字幕，設定隨專案檔儲存 (`subtitlesEnabled`)。
* 不內建任何範本專案或範例字幕；💾 儲存會寫到程式資料夾裡的 `專案存檔/<專案名稱>.json`。

### 6. 🎚️ 執台細節
* **聲音 Cue 整段音量**：編輯模式下，聲音 Cue 有音量控制軸 (0–100%，同時顯示 dB)，存在專案檔欄位 `volume`；拉動時正在播的聲音立刻跟著變，淡入會回到這個音量。
* **類型名稱統一為 `SoundCue`**：舊專案檔裡的 `AudioCue` 開啟時自動當成 `SoundCue`，存檔後寫成 `SoundCue`；導出 QLab 5 時仍寫成 QLab 的 Audio Cue。
* **STOP 不跳回第一項**：按 STOP 全部停止後，待命游標停在原本的位置。
* **⏎ Enter GO 選項**：GO 正下方的「⏎ Enter GO」小按鈕點一下開／關，打開後演出模式按 Enter 也會執行 GO（預設關閉，記在這台電腦上）。
* **GO／STOP／PANIC 位置**：STOP 緊貼在 GO 旁邊；PANIC 隔開一段距離放在最右，避免誤觸。
* **底部面板可關閉、可整個收起**：底部每一格面板右上角有 ×，關掉後按「↺ 顯示已關閉的面板」叫回來；面板上方的「▾ 收起下方面板」一鍵把整個下半部收起，再按「▴ 展開下方面板」放回來（都記在這台電腦上）。
* **編輯工具列收成下拉選單**：「📁 檔案」（新增專案、開啟、導出 QLab 5、素材資料夾）、「➕ 新增 Cue」、「🧱 Cue 結構」（上移、下移、縮排、取消縮排、複製、刪除）；💾 儲存仍放在外面。試聽改在下方屬性面板的「▶️ 試聽選取 Cue」。

### 7. ✂️ 素材剪輯與音量線
編輯模式選一個聲音或視訊 Cue，按屬性面板的「✂️ 剪輯 / 音量線…」打開剪輯視窗：
* **波形與音量線**：在波形上點一下加音量點，拖曳改時間與大小聲（0–200%，靠近 100% 會吸附），雙擊或按 Delete 刪點，整首歌哪裡大聲哪裡小聲都能調。
* **剪頭剪尾**：拖曳波形左右兩條黃線，或直接輸入開始／結束秒數。
* **聲音淡入淡出**：輸入秒數，套在剪過的開頭與結尾（只作用在聲音，畫面淡化仍由 `fadeIn` 與淡化 Cue 控制）。
* **主音量**：與屬性面板的音量控制軸是同一個值。
* 視窗裡空白鍵預覽、Esc 關閉；「Duration 改成剪後長度」把 Cue 的 Duration 改成剪後的長度。
* 演出、試聽、舞台影片都會照剪輯播放；淡化 Cue 照常作用，與剪輯音量相乘。超過 100% 的音量需要音效引擎放大，引擎沒啟動時最多 100%。
* 專案檔欄位（沒剪輯就不寫）：`trimStart`、`trimEnd`（秒，0 表示播到結尾）、`clipFadeIn`、`clipFadeOut`、`volumeEnvelope`（`[{ "t": 檔案秒數, "v": 0–200 }]`）。舊專案檔不需改。
* 導出 QLab 5 時只帶得過去剪頭剪尾（Start / End Time）；音量線、聲音淡入淡出不會帶過去。

---

## 🚀 快速上手 (Quick Start)

### 系統需求
* **Node.js**：v18.0.0 以上
* **Python**（選配，僅在匯入/導出原生 `.qlab5` 檔案時需要）：Python 3.8+

---

### 方法 A：Windows 一鍵啟動
專案根目錄下已附帶一鍵批次檔，直接雙擊：
👉 `啟動 Cue Master.bat`

> 若環境中已安裝相依套件，將優先以 **Electron 原生桌面應用程式** 開啟；若無，則會自動啟動本地伺服器並為您開啟預設瀏覽器控制台。

### 方法 B：macOS 一鍵啟動
在 macOS 終端機或 Finder 中執行：
👉 `啟動 Cue Master.command`

### 方法 C：標準命令列啟動
1. 複製或下載本專案至本地端：
   ```bash
   git clone https://github.com/your-username/cuemaster.git
   cd cuemaster
   ```
2. 安裝必要相依套件：
   ```bash
   npm install
   ```
3. 啟動原生桌面程式：
   ```bash
   npm start
   ```
   *或僅啟動微型服務核心（適用於無圖形介面主機或平板伺服端）：*
   ```bash
   npm run server
   ```

啟動後，控制端點如下：
* **主控台介面 (Control Console)**：`http://localhost:8080`
* **舞台投影螢幕 (Stage Output)**：`http://localhost:8080/stage`（按 `F11` 進入全螢幕）
* **獨立字幕播控台 (Subtitle Deck)**：`http://localhost:8080/subtitle-deck`
* **獨立純字幕螢幕 (Subtitle Screen)**：`http://localhost:8080/subtitle-screen`
* **實境演練模擬器 (Simulator)**：`http://localhost:8080/simulator`

---

## ⌨️ 劇場快捷鍵清單 (Hotkeys Cheatsheet)

| 按鍵 | 功能說明 | 作用範圍 |
| :--- | :--- | :--- |
| **`[Space]` (空白鍵)** | 執行待命 Cue (GO) | 主控台 (演出模式) |
| **`[Enter]`** | 執行待命 Cue (GO)，需先開啟「⏎ Enter GO」 | 主控台 (演出模式) |
| **`[↑]` / `[↓]`** | 上下移動待命游標 (Standby) | 主控台 (演出模式) |
| **滑鼠雙擊 Cue** | 緊急立刻播放指定 Cue（清理舊狀態並立刻發聲/投影） | 主控台 / 模擬器 |
| **連續雙擊 `[Esc]`** | **全場 PANIC 緊急煞車**（1秒淡出靜音並全黑） | 全系統通用 |
| **`[PageDown]`** | 下一句字幕推進 | 主控台 / 字幕控制台 |
| **`[PageUp]`** | 上一句字幕回退 | 主控台 / 字幕控制台 |
| **`[ \ ]`** | 一鍵隱藏／顯現字幕 (Blank Toggle) | 主控台 / 字幕控制台 |
| **滑鼠雙擊字幕行** | 緊急跳轉並即時投影該句台詞 | 主控台 / 字幕控制台 |
| **`[F11]`** | 進入／退出全螢幕 | 舞台投影與字幕視窗 |

---

## 📝 字幕劇本語法範例 (`.txt` / `.srt`)

字幕模組支援直接載入純文字檔案 (`.txt`) 或標準字幕檔 (`.srt`)：
* **一般對白**：一行一句，空行自動分頁。
* **舞台指示過濾**：文字中的 `[指示]` 或 `(指示)` 會自動過濾，不投放到公眾螢幕。
* **歌詞排版標籤**：
  * 開頭加 `[歌詞靠左]`：該頁文字靠左對齊，支援多行歌詞。
  * 開頭加 `[歌詞靠右]`：該頁文字靠右對齊。
* **雙語字幕**：支援第一行為中文、第二行為英文，系統自動以高對比排版呈現。

---

## 📂 專案檔案架構

```text
cuemaster/
├── main.js                  # Electron 桌面主行程、原生視窗與多螢幕管理
├── server.js                # Node.js 本機伺服器、HTTP Range 串流與 WebSocket 中心
├── project_service.js       # 專案資料模型、自動備份、媒體掃描與 REST API 路由
├── package.json             # 專案依賴與腳本定義
├── LICENSE                  # MIT 開源授權條款
├── README.md                # 專案說明文檔
├── 啟動 Cue Master.bat       # Windows 一鍵啟動腳本
├── 啟動 Cue Master.command   # macOS 一鍵啟動腳本
├── 啟動實境測試模擬器.bat    # 舞監模擬演練啟動腳本
├── src/
│   ├── qlab_bridge.py       # Python 3 二進位 Plist 解析與逆向編碼引擎
│   └── browse_folder.ps1    # Windows 原生置頂資料夾選取器
├── public/
│   ├── index.html           # 專業劇場暗黑高對比主控台 UI
│   ├── app.js               # Web Audio 多軌音訊引擎、Cue 排程、字幕條邏輯
│   ├── clip-gain.js         # 素材剪輯播放 (音量線、剪頭尾、淡入淡出)，主控台與舞台共用
│   ├── clip-editor.js       # ✂️ 剪輯 / 音量線 視窗
│   ├── style.css            # 主控台樣式庫
│   ├── stage.html / .js     # 舞台專用 True Black 投影螢幕與字幕圖層
│   ├── subtitle-deck.*      # 獨立專職字幕員控制台 (HTML / JS / CSS)
│   ├── subtitle-screen.html # 獨立純字幕投影螢幕
│   └── simulator.*          # 劇場實境演練模擬器
└── 專案存檔/               # 💾 儲存的專案檔 (第一次儲存時自動建立)
```

---

## 📦 打包發佈原生執行檔

若您需要打包成免安裝綠色版或安裝檔發送給演出團隊：

```bash
# 打包綠色免安裝目錄 (Unpacked Directory)
npm run pack

# 打包正式安裝包 (Windows: NSIS installer & Portable / macOS: DMG / Linux: AppImage)
npm run dist
```
打包產物將生成於 `dist/` 資料夾內。

---

## 🤝 歡迎參與開源貢獻 (Contributing)

歡迎劇場技術同好、音響工程師、舞台監督與開發者共同參與完善 Cue Master：
1. Fork 本倉庫。
2. 建立您的特性分支 (`git checkout -b feature/AmazingFeature`)。
3. 提交您的修改 (`git commit -m 'Add some AmazingFeature'`)。
4. 推送至分支 (`git push origin feature/AmazingFeature`)。
5. 開啟 Pull Request。

---

## 📄 授權條款 (License)

本專案採用 [MIT License](LICENSE) 開源授權，歡迎任何個人、劇團或非營利組織自由使用與改作。
