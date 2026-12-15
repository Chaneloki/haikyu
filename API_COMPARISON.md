# 外部服務查證

## 2026-12-15 實際連線診斷

- 以現有本機設定作一次短請求：Gemini Developer API `gemini-3.8-flash` 返回 HTTP 400 `invalid_request`，訊息為 `User location is not supported for the API use.`。同一網絡下 DeepSeek `deepseek-flash` 返回 HTTP 200；Fish TTS `s3-pro-free` 和 ASR `transcribe-2-pro` 亦返回 HTTP 200。Fish ASR 的真實回應含 `<|speaker:0|>` 及方括號聲音事件；[官方 ASR 文件](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text)確認可用 `diarize=false` 和 `tag_audio_events=false` 關閉這些標記，程式亦會在送角色模型前作備用清理。測試只證明當次本機網絡，不代表 iPhone 或之後的連線狀況。
- [Google Gemini Developer API 官方可用地區](https://aistudio.google.com/docs/available-regions)目前沒有列出香港；官方文件指未列地區可考慮另外的 Gemini Enterprise Agent Platform。Vertex／Agent Platform 是不同服務、認證及收費設定，本專案尚未接入，不能將其香港區域列表當作 Developer API 已可用的證據。
- 現有紀錄中的 Gemini `uncertain` 請求沒有保存 HTTP 原因，不能反推所有舊失敗均由地區引起。新請求會區分地區、額度／頻率、餘額、逾時和網絡錯誤；地區或限流失敗後停止自動重試。已確認的 4xx 拒絕記作 `rejected`、估算費用為零，避免耗盡本地預算；逾時或網絡中斷仍保守記作 `uncertain`。舊紀錄不會憑猜測改寫。三個服務的 GitHub Pages Origin CORS 預檢已通過，但這不等於 iPhone 實際請求一定成功。

## Gemini 媒體感知補核（2026-12-15，香港）

- [Gemini 3.8 Flash 模型卡](https://aistudio.google.com/docs/models/gemini-3.8-flash) 列出正式模型代號 `gemini-3.8-flash`、文字／圖片／影片／音訊輸入、文字輸出、1,048,576 輸入 Token、65,536 輸出 Token、結構化輸出和工具呼叫。`gemini-3.6-flash` 亦在[官方價格表](https://aistudio.google.com/docs/pricing#gemini-3.6-flash)。本專案只接入 Gemini Developer API 的媒體理解，沒有切換日常聊天模型。
- [Developer API 影片理解文件](https://aistudio.google.com/docs/video-understanding) 支援公開 YouTube URL（預覽能力），可以不提供起止時間而以一次請求處理全片；`content_layers: ["transcript"]` 可只讀帶時間戳的逐字稿。官方列出 1M 上下文模型在低解析度下最多約 3 小時影片；輸出仍受模型 Token 上限、實際影片可存取性及帳戶配額限制。影片輸入可指定 `start_offset`、`end_offset` 和處理層。私人影片、未列出影片、受地區或權限限制的影片不保證可用。YouTube IFrame 播放器不直接提供字幕文字；[YouTube captions.download](https://developers.google.com/youtube/data/reference/rest/v3/captions/download) 需要影片編輯權限，不能拿來讀取任意影片字幕。
- [Interactions API](https://aistudio.google.com/docs/interactions-overview) 的 REST 端點為 `https://generativelanguage.googleapis.com/v1beta/interactions`。本專案送 `store:false`，避免把互動留在服務端作延續。Google 影片／音訊分析結果仍屬模型生成，逐字稿標成 AI 生成和待核對，不能當成官方字幕。
- [標準價格](https://aistudio.google.com/docs/pricing#gemini-3.8-flash)：3.8 Flash 和 3.6 Flash 在 2026-12-31 前為每百萬輸入 Token USD 0.75、輸出含思考 Token USD 3.75；2027-01-01 起為 USD 1.50／7.50。免費層列作免費，但實際帳戶資格、配額、地區、帳單及可能的其他收費未經個人金鑰測試。程式以 USD 兌 HKD 8 作**估算**，不是即時匯率或實際帳單；影片預留按較高 Token 量估，可能仍有偏差。快取定價詳見官方表，程式未使用顯式快取。
- [Vertex AI 影片理解](https://docs.cloud.google.com/gemini/platform/models/capabilities/video-understanding) 亦列公開 YouTube URL 或帳戶擁有的影片；它需要 Google Cloud 專案、權限、地區及 Vertex 認證。本次**沒有接入 Vertex AI**。香港帳戶的實際可用性未經登入或付款驗證。
- 手機 GitHub Pages 使用本人在瀏覽器輸入的金鑰直接調 Gemini；本機伺服器則把金鑰留在私人環境檔。兩者皆預設關閉 Gemini 功能。2026-12-15 較早的一次本機文字測試曾令 `gemini-3.8-flash` 回 `OK`，輸入 6／輸出 1 Token，程式估算 HK$0.0001；同日較後的短請求則返回上述地區錯誤，不能據早前成功推斷目前可用。[思考 Token 文件](https://aistudio.google.com/docs/thinking#token-limits) 指明 `max_output_tokens` 包括思考，因此測試已改為低思考量及 512 Token 上限。另以[Google 官方示範 YouTube 影片](https://aistudio.google.com/docs/video-understanding#youtube)較早實測頭 5 秒：適配器得到 1 個時間標記句子及片段摘要，輸入 412／輸出 98 Token，程式估算 HK$0.0055。應用程式完整播放器流程、字幕準確度及手機端真實請求仍待驗證。以 GitHub Pages Origin 的 OPTIONS 預檢確認 Gemini 端點允許 `POST`、`content-type`、`x-goog-api-key`，但這不能取代實際手機測試。

查證日 2026-12-13（香港）。僅查官方文件，未建立帳戶、傳送聊天、取得金鑰或呼叫付費端點。價格為美元／百萬 Token 的牌價，未計個人優惠、匯率、稅費或額外工具。啟用前需重新查價及確認合約。

|模型與範圍|一般輸入|快取命中|輸出|上下文|
|---|---:|---:|---:|---|
|deepseek-flash 離峰／尖峰|0.15 / 0.30|0.003 / 0.006|0.60 / 1.20|1M|
|deepseek-v4-pro 離峰／尖峰|0.66 / 1.32|0.022 / 0.044|1.98 / 3.96|1M|
|qwen3.7-plus 香港 Global ≤256K|0.276|0.056|1.101|1M|
|同上 >256K 至 1M|0.826|0.166|3.301|1M|
|qwen3.7-plus 新加坡 International ≤256K|0.40|0.08|1.60|1M|
|同上 >256K 至 1M|1.20|0.24|4.80|1M|

- [DeepSeek 模型和定價](https://api-docs.deepseek.com/quick_start/pricing/) 列出 OpenAI 相容基址 https://api.deepseek.com 。兩款均有工具和 JSON 輸出，不能據此保證嚴格 Schema。Flash 有視覺能力，Pro 沒有。未核實即時語音、粵語聲線、香港專區或香港個人帳戶資格。
- [Qwen 官方模型卡](https://www.alibabacloud.com/help/en/model-studio/qwen3-7-plus) 列明以上兩區均接收文字、圖片及影片，輸出文字，支援函式呼叫與結構化輸出。表內為隱式快取。香港短／長兩檔顯式快取建立 0.344 / 1.032，讀取 0.028 / 0.083。新加坡建立 0.5 / 1.5，讀取 0.04 / 0.12。[定價頁](https://www.alibabacloud.com/help/en/model-studio/model-pricing?tool=qwen) 的限時折扣未計入。
- [Model Studio 地區基址](https://www.alibabacloud.com/help/en/model-studio/error-code-start) 確認新加坡相容端點為 https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1 。香港模型列在 Global 範圍，不應推定推理及資料留在香港。香港專用端點、個人帳戶註冊、付款、條款和實際合法可用性仍待確認。兩家皆不以網頁可讀推斷獲准使用。
- [Qwen-Omni-Realtime](https://www.alibabacloud.com/help/en/model-studio/realtime) 文件列新加坡與北京，Qwen3.8-Omni-Flash-Realtime 支援雙向音視訊、WebSocket、WebRTC、工具、文字及語音輸出，辨識 113 種語言或方言，生成 36 種，預設 Tina。實際 API 識別碼、費率、長度、繁中及粵語效果與可用聲線需在目標區確認。只選官方授權聲音。
- [YouTube 官方嵌入參數](https://developers.google.com/youtube/player_parameters) 支援影片及播放清單，播放器至少 200 × 200。Phase 4 可由 Music 連結解析 ID，再用官方可見播放器，搜尋另走 YouTube Data API。尚未核實 YouTube Music 完整第三方播放 API。不可嵌入時外開，禁止抽軌或隱藏控制，播放時間不能證明模型聽到音訊。

初選一般文字可比較 Flash 和 Qwen，影片可另測 Qwen。正式付費前須獲確認、設定伺服器金鑰、限制上下文、以最壞費率預留費用、加入日月和累計 HK$100 測試上限，失敗時停用付費路線。本機 Mock 不產生 API 費用，外部聊天可在後台另行啟用。

## 接口更新

已按 [DeepSeek Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/) 及 [Qwen 相容介面](https://docs.modelstudio.console.alibabacloud.com/en/model-studio/qwen-api-via-openai-chat-completions) 接入文字請求格式。只以注入的本機傳輸測試，沒有使用外部金鑰。實際地區相容性、雙語品質和帳單仍待核對。見 [閘門說明](API.md)。

## 2026-12-13 語音及相片補充

[Fish Audio 開發指南](https://github.com/fishaudio/docs/blob/main/developer-guide/getting-started/quickstart.mdx)的 POST https://api.fish.audio/v1/tts 使用 Bearer 和 model 標頭。只選 s3-pro-free 開發測試模式，受公平使用限制，失敗不轉收費方案。[日語支援](https://fish.audio/text-to-speech/japanese/)和[商用 API 定價](https://fish.audio/text-to-speech-api/)另見官方說明。沒有以真實帳戶驗證香港資格、配額、聲線品質及延遲。未上傳參考片段。

[DeepSeek 視覺指南](https://api-docs.deepseek.com/guides/vision/)對應 Flash 單輪 image_url，使用 JPEG data URL。每張額外預留 65536 個輸入單位作保守估算，實際以服務方帳單為準。[MediaWiki Action API](https://www.mediawiki.org/wiki/API:Action_API/en) 可查中文維基條目及摘要，非全網索引。

## 2026-12-13 搜尋來源

本機已用公開關鍵字驗證五種來源。除中文維基外，[Apple Search API](https://performance-partners.apple.com/search-api) 取日本區歌曲和 Podcast 目錄及官方連結，[Open Library Search](https://openlibrary.org/dev/docs/api/search) 取書目及作品識別碼，[Algolia Hacker News Search](https://hn.algolia.com/api) 取文章標題、日期、分數及討論 ID。查詢未使用金鑰或帳戶。搜尋覆蓋以上服務，不能代表完整網絡。日向的選題和感想使用所選聊天模型計價。

## 共同娛樂（2026-12-13 核對）
YouTube Music 支援分享歌曲及歌單網址。此版本接受分享連結，播放使用官方 YouTube IFrame Player API，保留可見控制項，依播放器回報保存播放秒數及歌單項目索引。是否可播放視乎影片擁有者、地區、登入及瀏覽器；介面一直提供原站入口。[YouTube Music 分享說明](https://support.google.com/youtubemusic/answer/9198182) · [IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) · [歌單參數](https://developers.google.com/youtube/player_parameters) · [播放器規範](https://developers.google.com/youtube/terms/required-minimum-functionality)

Google 另提供 YouTube Data API 的搜尋端點，需配置 Google API 專案及配額。此版本直接使用既有 Apple Music 日本區目錄搜尋服務，另提供 YouTube Music 官方搜尋頁。伺服器可選設定 YOUTUBE_DATA_API_KEY 後改用 search.list 搜尋可嵌入音樂影片。預設使用 Apple 目錄，測試未消耗 Google 專案配額。[search.list](https://developers.google.com/youtube/data/reference/rest/v3/search/list)

2026-12-14 補核：[YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) 提供播放狀態、時間及字幕顯示選項，沒有向外頁提供目前對白文字的接口。[captions.download](https://developers.google.com/youtube/data/reference/rest/v3/captions/download) 要求有編輯該影片字幕的權限及 OAuth；一般觀看者不能據此讀取任意影片字幕。未匯入字幕或啟用 Gemini 感知時，外部 YouTube 觀影只會用標題、進度和用戶明確提供的片段描述。

## 2026-12-14 Fish 瀏覽器語音核對

[Fish TTS 官方接口](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech) 確認 `POST /v1/tts`、Bearer Key、`model: s3-pro-free`、`reference_id` 及 MP3 輸出。[Fish ASR 官方接口](https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text) 確認 `POST /v1/asr`、multipart 錄音、`model: transcribe-2-pro`、WebM 和 MP4/M4A 等瀏覽器格式及 `text` 回傳。以 GitHub Pages Origin 對兩個端點發 OPTIONS 預檢，均回 `204` 和允許跨來源標頭；2026-12-15 本機用已設金鑰作短 TTS 和合成語音 ASR 測試，兩者均回 HTTP 200。TTS 開發免費層有使用限制，ASR Pro 可能收費；實際帳單、iPhone Safari 錄音及手機網絡仍待本人裝置驗證。瀏覽器直接持有金鑰，安全性不等於伺服器端秘密保管。
