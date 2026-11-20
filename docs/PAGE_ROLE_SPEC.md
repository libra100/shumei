# 神慈秀明會系統 — 頁面功能定義與使用對象規範 (v2.0 全面分權與安全架構定案)

> **文件目的**：明確定義全站各 HTML 頁面的「核心功能」、「目標使用對象（角色）」、「前後端雙層存取權限（前端守衛 + Firestore Security Rules）」、「導覽歸屬」與「跨模組雲端資料連動」。  
> **版本狀態**：**v2.0**（已完成 Google 方案 A+B 幹部綁定、單一名冊 `admin.html` 讀寫分權、農法／種子會獨立工作人員驗證、活動／排程／淨靈雲端同步、零個資公開名冊 `info/member_directory` 及正式 [`firestore.rules`](../firestore.rules) 安全規則）。

---

## 一、 使用對象角色定義（Role Taxonomy）

| 角色代碼 | 角色名稱 | 登入／驗證機制（前端 + Firebase Claims） | 核心使用情境與資料庫權限 |
| :--- | :--- | :--- | :--- |
| **`Public`** | **未登入訪客／公開受眾** | 免登入（寫入動作自動觸發匿名登入取得 `uid`） | 系統入口登入、公開活動／自然農法體驗報名、種子現場繳交登記與自助選種、LINE 情境展示。僅可讀取公開集合與建立歸屬本人 `uid` 的報名/登記文件。 |
| **`Member`** | **一般信徒／青年成員** | 匿名登入（`SHUMEI_USER_ROLE = "member"`）或 LINE 連結進入 | 查看個人排程與表達工作報名意願、登記與編輯本人座談會紀錄、個人淨靈打卡（`.where('uid', '==', uid)`）、活動報名、查詢個人研修輪調任務。讀取零個資公開名冊 `info/member_directory`（不含電話／地址／生日）。 |
| **`CadreReadOnly`** | **唯讀幹部（一般組長／協助幹部）** | Google Email 已綁定（`info/editors` 且 `canEdit = false`，或 `{ cadre: true, canEdit: false }`） | 檢視儀表板總覽、青年名冊（唯讀瀏覽、無增刪改欄位）、分組出席檢視、活動報名名單與現場 QR 簽到核銷、全會淨靈與靈線統計查詢、排程台檢視。**無法修改名冊、分組項目、幹部權限或發布/刪除活動與招募項目。** |
| **`CadreAdmin`** | **可編輯幹部（核心管理者）** | 幹部密碼（`verifyCadrePassword` 核發 `{ cadre: true, canEdit: true }` Custom Token）或 Google 綁定具備 `canEdit = true`／列於 `info/admins` | 完整權限：名冊增刪改匯入、幹部名單／Google Email／`canEdit` 權限管理、分組與招募工作項目編輯、活動發布／刪除、座談會刪除、研修排班發布、系統回饋管理。 |
| **`FarmStaff`** | **農法／種子會獨立工作人員** | 獨立專屬密碼驗證（`verifyFarmStaffPassword` 核發 `{ farmStaff: true }` Custom Token；存於 `sessionStorage.SHUMEI_FARM_STAFF_AUTH`） | 完全獨立於青年幹部系統之外，負責自然農法體驗後台與種子交換會現場查驗、暫時倉轉庫與物流出關核對。 |
| **`Kiosk`** | **現場公用設備模式** | 獨立現場 PIN 碼解鎖（`1223`，頁內強制匿名登入讀取 `info/member_directory`） | 置於會館現場供青年依組別快速報到（完全隔離，無任何對外或後台連結）。 |

---

## 二、 關鍵安全架構與資料流升級摘要（v2.0 新增）

### 1. Google 幹部帳號「方案 A+B 整合綁定」
- **安全修復**：移除早期 `index.js` 中任何 Google 登入即寫入 `SHUMEI_LEADER_AUTH` 的漏洞。
- **方案 A（首次自助綁定）**：若 Google 帳號登入後未命中任何白名單或 `editors` 停用，開啟 `#googleCadreBindModal` 要求輸入「幹部姓名 + 幹部認證密碼」，送交 [`verifyCadrePassword` / `bindCadreGoogle`](../functions/index.js) Cloud Function 驗證並同步寫入 `info/editors`、`emailToName` 與 Custom Claims（現有幹部保留 `canEdit`，未知新姓名預設 `canEdit: false` 唯讀）。
- **方案 B（管理員預填與停用管理）**：於 [`/youth/cadres.html`](../public/youth/cadres.html) 支援管理員預先填入幹部 Google Email、開關「允許編輯寫入 (`canEdit`)」、停用 (`active = false`) 或一鍵解除綁定，並自動同步 `info/admins.emails`。
- **跨裝置密碼登入 Token 化**：幹部輸入管理密碼透過 [`verifyCadrePassword`](../functions/index.js) 簽發 `{ cadre: true, canEdit: true }` Firebase Custom Token，直接滿足後端 `firestore.rules` 驗證。

### 2. 單一名冊整合（移除 `list.html`）與全站讀寫分權
- **已移除檔案**：刪除歷史遺留的唯讀頁 `public/youth/list.html` 與 `public/js/list.js`。
- **轉址保護**：[`firebase.json`](../firebase.json) 與 [`public/js/redirect.js`](../public/js/redirect.js) 已將 `/list`、`/list.html`、`/youth/list`、`/youth/list.html` 全數轉址至 [`/youth/admin.html`](../public/youth/admin.html)。
- **權限開關連動**：依 `canEdit`（或 `SHUMEI_CAN_EDIT`）於 [`admin.html`](../public/youth/admin.html)、[`cadres.html`](../public/youth/cadres.html)、[`group.html`](../public/youth/group.html)、[`dashboard.html`](../public/youth/dashboard.html)、[`seminar.html`](../public/youth/seminar.html)、[`events.html`](../public/activities/events.html) 自動開啟或隱藏編輯／新增／刪除／清空／發布控制項，無需維護雙頁面。

### 3. 自然農法與種子交換會三大後台用途與獨立驗證
> 為回應系統盤點確認之「三個後台各自分屬何項業務」，各頁職責與隔離措施如下：

| 後台路徑 | 後台定位與管理內容 | 目標對象 | 隔離與驗證機制 |
| :--- | :--- | :--- | :--- |
| [`/farm/natural-farm-admin.html`](../public/farm/natural-farm-admin.html) | **秀明自然農法體驗活動與社群營運後台**：管理 5 大分頁（KPI 看板、`natural_events` 活動場次、`natural_bookings` 報名與 QR 核銷、`natural_reviews`/`natural_feed` 內容審核、`natural_volunteers` 志工 CRM） | `FarmStaff` | 全螢幕 `#farm-staff-auth-layer` 密碼遮罩未過前不載入任何 Firestore 報名與志工資料；移除所有青年系統入口連結；前台 [`/farm/natural-farm.html`](../public/farm/natural-farm.html) 之「後台管理」按鈕預設 `d-none` 隱藏。 |
| [`/seed/swap.html`](../public/seed/swap.html) | **種子交換會「交流會暫時倉」工作人員端**：民眾於前台登記種子後進入 `seed_temp_vault`，工作人員切換至「交流會暫時倉」看板查驗品質並依 NamingRule 配發官方編碼轉入 `seeds` 正式種子庫 | `Public`（登記） / `FarmStaff`（暫時倉） | 未通過 `verifyFarmStaffPassword` 驗證前，不讀取 `seed_temp_vault` 亦不可切換至 `#view-staff`；公開登記完成彈窗不再顯示切入後台按鈕；民眾寫入綁定匿名 `uid` 且狀態鎖定為 `pending_review`。 |
| [`/seed/change.html`](../public/seed/change.html) | **種子交換會現場物流／報到／貼標／出關工作人員後台**：審核入場種子並發放選種額度 (`pending` → `active`)、分裝掃碼、出口核對超額與放行 (`completed`) | `Public`（自助報到與選種） / `FarmStaff`（工作人員後台） | 移除明碼預設密碼 `"1234"` prompt，改以 `#changeStaffModal` 呼叫 `verifyFarmStaffPassword`；非工作人員之 Firestore 即時監聽嚴格限縮為單筆 `.doc(user.uid)`，無法讀取其他參加者電話與紀錄。 |

### 4. 排程台 × 活動報名 × 淨靈深度連動與跨裝置簽到
- **統一排程台入口**：於 [`unified-nav.js`](../public/js/unified-nav.js) 幹部桌面頂部導覽與 `[更多]` 抽屜、[`dashboard.html`](../public/youth/dashboard.html)、[`events.html`](../public/activities/events.html)、[`jyorei.html`](../public/activities/jyorei.html) 加入 [`/scheduling/index.html`](../public/scheduling/index.html)（GanttCraft）連結（不顯示於一般信徒選單）。
- **活動報名雲端化（[`events.js`](../public/js/events.js)）**：報名自動匿名登入並寫入 `activities_registrations/{ticketCode}`（含 `uid`、`checkedIn: false`）及原子遞增 `activities_events`/`events` 之 `registeredCount`；幹部可透過相機掃描 QR Code 或點選活動卡片「報名名單與簽到狀態」Modal 進行跨裝置核銷與手動簽到。
- **總覽儀表板整合（[`dashboard.html`](../public/youth/dashboard.html) / [`dashboard.js`](../public/js/dashboard.js)）**：`#sec-overview` 即時同步 `activities_events` 近期活動與報名進度；`#sec-jyorei` 即時連動 GanttCraft 本月 `tag_johrei`（淨靈實踐）與 `tag_nonbeliever`（未信徒引導）排班數及報名人數。

### 5. 零個資公開名冊 (`info/member_directory`) 與個人範圍查詢
- 新增 [`syncPublicMemberDirectory`](../functions/index.js) Firestore Trigger（`member/{docId}` 變更自動重建）與 [`authHandlers.buildMemberDirectoryEntry`](../functions/authHandlers.js)，嚴格僅保留 `{ id, name, leader, part, guide }` 五項非敏感欄位。
- [`member.js`](../public/js/member.js)、[`seminar.js`](../public/js/seminar.js)、[`jyorei.js`](../public/js/jyorei.js)（非幹部）與 [`front.js`](../public/js/front.js) 優先讀取 `info/member_directory`，避免一般信徒頁面觸發 `member` 個資集合查詢。
- [`jyorei.js`](../public/js/jyorei.js) 對一般信徒改為 `.where('uid', '==', user.uid)` 僅查詢本人淨靈打卡紀錄。

### 6. 正式 Firestore Security Rules（[`/firestore.rules`](../firestore.rules)）
- 已透過 Firebase CLI `--dry-run` 編譯驗證並掛載至 [`firebase.json`](../firebase.json)：
  - `info/farm_auth`：完全封鎖用戶端讀寫（僅 Cloud Functions Admin SDK 可存取）。
  - `info/set`：僅 `isEditableAdmin()` 可讀寫。
  - `info/admins`、`info/editors`、`info/cadre_config`、`info/org`、`allowed_users`：`isCadre()` 可讀、`isEditableAdmin()` 可寫。
  - `member/{docId}`：`isCadre()` 可讀、`isEditableAdmin()` 可寫；一般信徒改讀 `info/member_directory`。
  - `seminars/{docId}`：`isSignedIn()` 可讀與建立（`createdByUid == uid`）、建立者或 `isEditableAdmin()` 可更新、僅 `isEditableAdmin()` 可刪除。
  - `jyorei_logs/{docId}`、`activities_registrations/{ticketCode}`：`isCadre()` 或文件本人 `uid` 可讀；建立須綁定本人 `uid`。
  - `natural_bookings`、`natural_volunteers`、`seed_temp_vault`、`exchange_participants`：`isFarmStaff()` 管理讀寫／核銷；民眾僅可建立／讀取屬於自身 `uid` 之紀錄（並限制不可自改 `checkedIn` / `quota` / `status`）。
  - 結尾設全域 Default Deny（`match /{document=**} { allow read, write: if false; }`）。

---

## 三、 全站頁面功能定義與歸屬總表

### 1. 系統入口與基礎頁

| 頁面路徑 | 頁面標題 | 核心功能定義 | 使用對象 | 權限／守衛狀態 |
| :--- | :--- | :--- | :--- | :--- |
| [`/index.html`](../public/index.html) | 神慈秀明會 - 青年名單系統 | 全站統一入口（信徒匿名入口；幹部密碼 Custom Token + Google A+B 白名單綁定） | `Public` | 依 Custom Claims／白名單驗證後導向 |
| [`/404.html`](../public/404.html) | 404 找不到頁面 | 錯誤導向與自動舊網址轉向（含 `/list*` → `/youth/admin.html`） | `Public` | 公開 |

---

### 2. 青年部幹部專屬管理模組（`CadreReadOnly` + `CadreAdmin` 依 `canEdit` 切換）

> 由 [`unified-nav.js`](../public/js/unified-nav.js) 的 `CADRE_EXCLUSIVE_PATHS` 與後端 `firestore.rules` 雙重保護。

| 頁面路徑 | 頁面標題 | 核心功能定義 | 使用對象 | `canEdit` 分權差異 |
| :--- | :--- | :--- | :--- | :--- |
| [`/youth/dashboard.html`](../public/youth/dashboard.html) | 青年部 - 幹部總覽儀表板 | 成員統計、GanttCraft 排程與 `tag_johrei`/`tag_nonbeliever` 淨靈連動、雲端活動與報名統計、關懷密度清單 | `CadreReadOnly` / `CadreAdmin` | 唯讀幹部顯示「唯讀檢視模式」徽章，隱藏「編輯招募項目」與「清空本月意願」按鈕 |
| [`/youth/admin.html`](../public/youth/admin.html) | 青年部名單管理系統 | 唯一青年成員名冊查詢、URL `?q=` 快速搜尋與維護頁面（已整併並取代 `list.html`） | `CadreReadOnly` / `CadreAdmin` | `CadreAdmin` 顯示新增／編輯／刪除控制項並同步重建 `info/member_directory`；`CadreReadOnly` 僅供查詢檢視 |
| [`/youth/cadres.html`](../public/youth/cadres.html) | 幹部名單與 Google/LINE 綁定 | 管理幹部清單、LINE UID 綁定、預填 Google Email 白名單與切換「允許編輯 (`canEdit`)」 | `CadreReadOnly` / `CadreAdmin` | 僅 `CadreAdmin` 可編輯、切換 `canEdit`、新增幹部與解除綁定 |
| [`/youth/group.html`](../public/youth/group.html) | 青年部分組 - 活動紀錄 | 依組別檢視組員與本月活動參與狀態 | `CadreReadOnly` / `CadreAdmin` | `CadreReadOnly` 隱藏儲存與活動項目管理功能 |
| [`/youth/lineage.html`](../public/youth/lineage.html) | 青年部名單 - 靈線宇宙 | 視覺化引導人與被推薦者樹狀／宇宙圖譜 | `CadreReadOnly` / `CadreAdmin` | 全體幹部檢視 |
| [`/scheduling/index.html`](../public/scheduling/index.html) | 排程與值班管理 (GanttCraft) | 導向至 GanttCraft 甘特圖排班與活動值班台（已納入幹部頂欄與 `[更多]` 抽屜） | `CadreReadOnly` / `CadreAdmin` | 幹部專屬入口 |

---

### 3. 依角色共構分流模組（`Member` + `Cadre` 共用）

| 頁面路徑 | 頁面標題 | 一般信徒（`Member`）權限 | 幹部（`CadreReadOnly` / `CadreAdmin`）權限 | 資料安全與同步 |
| :--- | :--- | :--- | :--- | :--- |
| [`/youth/seminar.html`](../public/youth/seminar.html) | 登記座談會 - 青年部系統 | 讀取 `info/member_directory` 挑選負責人、登記與僅編輯本人 `createdByUid` 紀錄（不可刪除） | 瀏覽全會紀錄；僅 `CadreAdmin` 可編輯所有紀錄與刪除紀錄 | LINE Webhook 透過 [`functions/nameResolver.js`](../functions/nameResolver.js) 對應資料庫人名 |
| [`/activities/training.html`](../public/activities/training.html) | 研修營運與輪調排班系統 | 僅顯示「個人任務查詢」與當期梯次橫幅 | 執事排班大表、個人任務查詢、家庭拜訪、匯出 | 發布同步至 `info/training_current` |
| [`/activities/jyorei.html`](../public/activities/jyorei.html) | 淨靈統計與靈線願景儀表板 | 讀取 `info/member_directory`、隱藏全會統計／靈線電話／排程按鈕、僅查 `.where('uid', '==', uid)` | 檢視全會實踐統計、`member` 靈線、排程台與靈線宇宙連結 | 寫入含 `uid`、`month`、`memberId` 供 Rules 與儀表板使用 |
| [`/activities/events.html`](../public/activities/events.html) | 活動發布、線上報名與 QR 簽到 | 瀏覽公開活動、線上報名寫入 `activities_registrations`（並原子遞增 `registeredCount`）取得 QR 憑證 | 檢視每場「報名名單與簽到狀態」Modal、相機掃碼跨裝置核銷；僅 `CadreAdmin` 可見「發布」按鈕 | `firestore.rules` 禁止一般信徒自改 `checkedIn` 或覆寫活動欄位 |

---

### 4. 一般信徒專屬首頁 & 獨立現場櫃檯 & 農法與種子模組

| 頁面路徑 | 頁面標題 | 使用對象 | 核心機制摘要 |
| :--- | :--- | :--- | :--- |
| [`/member/index.html`](../public/member/index.html) | 秀明青年 - 成員專區 | `Member` / `Cadre` | 讀取 `info/member_directory`（降級備援 `member`）、查看排程與提交本月意願、5 大常用服務捷徑 |
| [`/scheduling/front.html`](../public/scheduling/front.html) | 現場自助櫃檯 | `Kiosk`（PIN `1223`） | 完全隔離不載入 `unified-nav.js`；匿名登入讀取 `info/member_directory` |
| [`/farm/natural-farm.html`](../public/farm/natural-farm.html) | 自然農法推廣與活動社群平台 | `Public` / `Member` / `FarmStaff` | 預設隱藏「後台管理」按鈕（僅 `FarmStaff` 顯示）；報名寫入含 `uid` 之 `natural_bookings` |
| [`/farm/natural-farm-admin.html`](../public/farm/natural-farm-admin.html) | 自然農法活動營運管理後台 | `FarmStaff` | 全螢幕密碼遮罩、獨立後台登出、不連線青年部系統 |
| [`/seed/swap.html`](../public/seed/swap.html) | 種子交換會現場登記與暫時倉 | `Public` / `FarmStaff` | 民眾登記含 `uid` 與 `pending_review`；暫時倉看板需 `FarmStaff` 驗證才載入與切換 |
| [`/seed/change.html`](../public/seed/change.html) | 種子交換會現場物流與自助選種 | `Public` / `FarmStaff` | 一般民眾僅監聽本人 `.doc(uid)`；工作人員通過 `verifyFarmStaffPassword` 後解鎖審核／打包／放行分頁 |

---

### 5. 宣傳、教學與歷史封存頁面

| 頁面路徑 | 頁面標題 | 使用對象 | 備註 |
| :--- | :--- | :--- | :--- |
| [`/line-scenarios.html`](../public/line-scenarios.html) | 秀明小助理 × LINE 全方位智能連動 | `Public` / `Member` / `Cadre` | 靜態說明頁 |
| [`/poster.html`](../public/poster.html) | LINE AI 智能助理 - 宣傳海報 | `Public` | 靜態宣傳頁 |
| `/archive/*` | 歷史暫存與舊活動頁 | *(封存)* | 不納入正式導覽與 PWA 快取 |
