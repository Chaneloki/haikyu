# ACROSS WORLDS API v1

服務啟動後開啟 [OpenAPI 3.1](http://127.0.0.1:4317/api/v1/openapi.json) 或在管理後台下載。由 server/contracts.ts 的 Zod 結構產生請求規格。回應欄位以下列說明和前端 State 為準，尚未完整定義每種回應的 JSON Schema。

## 同源單人介面

基址 http://127.0.0.1:4317/api/v1 。POST 使用 application/json 及與 Host 一致的 Origin。設定密碼後先 POST /login 傳入 password，後續攜帶 aw Cookie。POST /logout 使用空物件。GET /session 查看 secured。舊版 /api/action 和無版本路徑保留。只供本機主人使用，未開放跨站或多租戶權限。

|路徑|用途|
|---|---|
|GET /state、/profiles、/providers|完整主人快照、人格和版本、可用模型及預算。快照含私人資料，不能作為公開社交介面|
|GET /messages、/events、/memories、/usage|由新至舊，limit 1–200（預設 50），offset 預設 0，回傳 items、limit、offset|
|POST /messages|content 必填，reply 為可選訊息 UUID。可傳 Idempotency-Key UUID，重送相同內容不重複寫入。未完成或不同內容回傳 409，先查歷史再決定是否重試|
|POST /messages/bookmark、/memories/lock、/memories/delete|以 id 切換收藏、鎖定或刪除。切換操作勿自動重送|
|POST /memories|content、kind、scope、importance。傳 id 編輯，新增時可用 fromMessage 關聯本人歷史訊息|
|POST /profiles/draft、/profiles/publish|profile 為完整欄位字典。發佈建立新版本|
|POST /preferences/translation|enabled 布林值，切換是否顯示已儲存的繁中譯文|
|GET /image/{key}、POST /images|讀取圖片或設定 key 與 value，支援 avatar、background|
|POST /providers/settings、/providers/select、/providers/test|參數、模型選擇、隔離測試。外部請求需伺服器允許及 confirmExternal。測試回傳 reply，不會寫入正式聊天|
|GET /export、/capabilities|JSON 備份匯出、可用操作及日後介面|

一般寫入成功回傳新的完整快照。訊息 content 保留事件原文，japanese 與 translation 可為空。外部服務失敗不造假回覆，403 代表停用或權限問題，409 代表衝突，422 為上下文超限，429 為登入或預算限制，502 為外部請求或翻譯格式錯誤。網路傳輸期間序列化寫入，衝突回 BUSY。資料庫不在等候外部回覆時鎖定。

## 服務閘門

本機 Mock 可直接測試。外部模型預設禁用。可在「服務與用量」透過 POST /providers/credentials 寫入 provider（deepseek 或 qwen）、key 及 Qwen 所需的 workspace。移除時傳 provider 和 remove=true。伺服器在 DATA_DIR 下以權限 0600 寫入 .deepseek.env 或 .qwen.env，檔案未加密，排除於 SQLite 備份、JSON 匯出和預設 Git 路徑外。伺服器不回傳金鑰。儲存不會發出外部請求。介面金鑰需另行確認測試或切換，無需重啟。更換或移除使用中的金鑰會切回本機。另一個選項是由伺服器 .env 管理金鑰，優先於介面設定，須設 ALLOW_PAID_AI=yes 並重啟。明確設定 ALLOW_PAID_AI=no 會禁止兩種方式的付費聊天請求。確認選擇會持久保存，日後傳送內容包括已發佈完整人設、相關記憶和當次文字。請勿在角色設定內填金鑰。測試只送固定文字。若曾啟用，可改選 Mock 並關閉環境開關。

依官網價格以 1 USD = 8 HKD 的估算假設及最高一般費率預留，用輸入位元組加餘量及輸出限制預估。取得 usage 後改以回傳 Token 估算，沒有扣除快取優惠。失敗或中斷保留 uncertain / reserved 額度，禁止盲目重試。日、月按香港時間，預設 HK$3、30，累計 HK$100。這是本機估算，非供應商保證。費用以供應商帳單為準。

## 尚未接入

規格內 x-status 為 planned 的路由固定回傳 HTTP 501，包括高品質獨立路由、通用社交生成、決策、模型記憶提取、向量、全雙工即時通話、獨立影像服務、通用計時陪伴、世界及通知。尚未提供 SSE、WebRTC 或跨設備連接。翻譯目前隨每個聊天回應一併返回，沒有獨立通用翻譯服務。

## 對話節奏

前台改用 POST /messages/send，正文含 content、選用 reply 和唯一 requestKey（UUID）。訊息及記憶先落盤，成功回傳 State，含 conversation.pending、typing、last、error、followups。POST /messages/typing 只傳空物件延長等待，不傳草稿。待處理時查 GET /messages/status，有新消息再讀 /state。POST /preferences/followups 傳 enabled，關閉會撤銷額外補充。原 POST /messages 維持同步相容。

服務只要收到新一批訊息就會在安靜約 1.85 秒後執行一次推理，輸入中會延後，首句起約 13 秒封頂。模型可輸出一至三組雙語訊息和一組選擇性補充。後者每小時最多一次，角色深夜不發。切換人設、模型或憑證時清除未發送的補充。失敗訊息保留，不自動重試。網絡請求期間可繼續收新訊息，部分後台變更回傳 BUSY。

## 刪除與清空

POST /messages/delete 傳 id 及可選 forgetLinked（預設 false），只會連帶移除直接關聯的未鎖定記憶。POST /history/clear 傳 target（messages、memories、both）、confirm（true）、最新 GET /state 的 revision 和可選 includeLocked（預設 false）。快照過期回 409 HISTORY_CHANGED。外部請求進行中回 409 BUSY，不會自動重試。單則記憶仍透過 POST /memories/delete 移除。

## 聊天媒體

- POST /messages/send 的 attachment 可省略。kind 為 voice 時附 data（單聲道 16 kHz PCM16 WAV 的純 base64），image 時附 data（JPEG 純 base64）和 vision 布林值，call 或 web 只填 kind。content 仍須填轉寫、說明或分享文字。GET /attachments/{id} 以訊息 ID 取得二進位檔。
- POST /audio/transcribe 傳 data 及 language（zh、ja、en、auto），回傳 text。POST /audio/speech 傳日向訊息 id 及 voice（local 或 fish），回傳 MP3。fish 需 confirmExternal=true。POST /providers/credentials 可傳 provider=fish、key、voiceId（可用空字串）及 authorized=true，檔案為 DATA_DIR/.fish.env。
- POST /search 傳 query、limit 和可選 source（wiki、music、podcast、books、stories）。預設 wiki。items 包含 title、url、snippet 和可選 source。只連已接入的服務。

POST /audio/preview 需 confirmExternal=true，只以已設定的 Fish 聲線生成固定日文試音 MP3，不讀取對話、不保存試音。POST /preferences/voice 的 fish 布林值選擇預設播放器和通話聲音。使用自訂預設聲線需已設定有效格式的 Voice ID 和金鑰。更新已儲存的 Fish 憑證可省略 key 沿用舊金鑰，會清除 Fish 合成快取並重設預設為本機。state.speech 回傳 voiceId、preferred 和 blocked，不包含金鑰。

POST /preferences/discovery 傳 enabled 布林值，啟用時需 confirmExternal=true，只對當前外部聊天模型生效。POST /messages/send 的 lookup 附件支援 query（1 至 120 字）及與 /search 相同的 source。回覆以 medium=web 及 article JSON 字串保存來源卡。

POST /discovery/now 需 confirmExternal=true。成功回傳更新後的 state。409 表示正在處理另一個回合，404 會區分 NO_IDEA、NO_RESULTS、ALREADY_SHARED、UNVERIFIED_RESULTS 和 INVALID_PICK，502 SEARCH_FAILED 表示搜尋失敗。模型費用記入 provider_calls 的 discovery-query 和 discovery-share，手動請求不佔每日自動探索配額。不可自動重送。

GET /providers 的 lastDiscovery 只保留最近一次探索的 at、manual、code。即時試用可合併同輪模型提出的兩組搜尋結果，不重試收費模型。若未選取結果，POST /discovery/now 回傳 HTTP 200、狀態 DECLINED_SHARE 及一次性的 preview 陣列，不會保存未選取的條目。

## 雙人朋友圈

GET /social/posts 回傳 items（動態及留言）、likes、pending、auto、replyLimit、name 和 avatar 等。GET /social/photo/{id} 讀取需登入的相片。以下 POST 回傳更新後的朋友圈，操作身份由服務端指定。

| 路徑 | 請求內容 |
|---|---|
| /social/posts | content 最長 1800 字，可附 photo（JPEG 純 base64），至少一項非空。可附 requestKey UUID |
| /social/comments | postId、content 最長 600 字、可選同串留言 parentId 及 requestKey |
| /social/reactions、/social/bookmark | postId 及 liked 或 saved 布林值 |
| /social/delete | id 及 confirm=true。刪除留言保留子回覆，刪除動態清整串 |
| /social/profile | name 及可選 avatar（JPEG 純 base64，空字串移除） |
| /social/settings | enabled、replyLimit（1 至 5），外部模型啟用需 confirmExternal=true |
| /social/hinata | 無 target 時請日向發文，指定用戶動態或留言 target 時請他回應。外部請求需 confirmExternal=true，禁止自動重試 |

社交生成使用現有聊天供應商，記入 provider_calls 的 social。獨立通用 /ai/social 仍是未開放的預留介面。

### 媒體陪伴
GET /api/v1/media/library 讀取共同清單、日期、進度和討論。POST resolve、add、search、recommend、progress、favorite、react 的 JSON 欄位見 /api/v1/openapi.json 下的 /media 路徑。POST /api/v1/media/upload?title=名稱 接收 application/octet-stream 影片，GET /api/v1/media/file/{id} 提供已登入工作階段可用的 Range 串流。每次播放以同一 session UUID 更新進度。
