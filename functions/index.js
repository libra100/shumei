const { onRequest } = require("firebase-functions/v2/https");
const { onMessagePublished } = require("firebase-functions/v2/pubsub");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { defineSecret } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const crypto = require("crypto");
const { messagingApi } = require("@line/bot-sdk");
const {
  createGeminiClient,
  callGeminiSafe,
  parseGeminiJson,
  ADMISSION_OCR_CONFIG,
  JYOREI_LOG_CONFIG,
  LINEAGE_QUERY_CONFIG,
  SEMINAR_PARSE_CONFIG,
  ACTIVITY_CREATE_CONFIG,
  ACTIVITY_ASSIGN_CONFIG
} = require("./geminiClient");
const { PubSub } = require("@google-cloud/pubsub");
const {
  getTaipeiDate,
  getNextMonthInfo,
  sendMonthlyPlanningReminder,
  sendUpcomingActivityReminders,
  getAllEventsFromDatabase,
  parseEventDateTime,
  extractResponsiblePersons,
  matchEditorLineUser,
  getDaysUntilEvent
} = require("./activityReminders");
const {
  resolveLineSpeakerName,
  normalizeSeminarNameField,
  cleanSeminarOptionalField,
  buildSeminarRegistrationFlexMessage
} = require("./nameResolver");
const {
  normalizeEmail,
  timingSafePasswordEqual,
  resolveCadreBinding,
  resolveLineEditorBinding,
  rebuildMemberDirectory,
  parseEditorAuthCommand
} = require("./authHandlers");
const {
  createSeedExchangeEndpoints
} = require("./seedExchangeHandlers");
const {
  parseActivityQueryIntent,
  isActivityAssignIntent,
  isActivityCreateIntent,
  resolveActivityResponsiblePersons,
  buildActivityEventRecord,
  matchTargetActivity
} = require("./activityParser");
const {
  detectImageMimeType,
  normalizeAdmissionDate,
  cleanPersonName,
  normalizeMobilePhone,
  normalizeLandlineTel,
  normalizeAddress,
  resolveAdmissionPart,
  alignNameToMemberBook,
  findDuplicateMember,
  PENDING_ADMISSION_TTL_MS,
  parsePendingAdmissionDateReply,
  looksLikeDateAttempt,
  isCancelPendingAdmissionCmd,
  isPendingAdmissionActive
} = require("./ocrHelpers");
const {
  syncDutyCalendarToFirestore,
  sendUpcomingDutyReminders,
  formatDutyScheduleReply
} = require("./dutyCalendarSync");
const {
  createLineWebhookHandler
} = require("./lineWebhookSignature");

admin.initializeApp();
const db = admin.firestore();
const pubsub = new PubSub();

// Define secrets that will need to be configured in Firebase Secret Manager
const lineChannelSecret = defineSecret("LINE_CHANNEL_SECRET");
const lineChannelAccessToken = defineSecret("LINE_CHANNEL_ACCESS_TOKEN");
const geminiApiKey = defineSecret("GEMINI_API_KEY");

// 1. Function to handle LINE Webhook (Fast Response with HMAC-SHA256 Signature Verification)
exports.lineWebhook = onRequest(
  { secrets: [lineChannelSecret], region: "asia-east1" },
  createLineWebhookHandler({
    getChannelSecret: () => lineChannelSecret.value(),
    pubsub,
    logger
  })
);

// Helper: 先嘗試以 replyToken 回覆，若逾時失效且為 1對1 私聊則改用 pushMessage 補發
async function replyOrPushMessage(client, { replyToken, userId, isPrivateChat, messages, logger }) {
  if (replyToken) {
    try {
      await client.replyMessage({ replyToken, messages });
      return "reply";
    } catch (replyErr) {
      logger.warn(`[LINE] replyMessage failed (${replyErr.message || replyErr}), checking pushMessage fallback`);
      if (isPrivateChat && userId) {
        await client.pushMessage({ to: userId, messages });
        return "push";
      }
      throw replyErr;
    }
  }
  if (isPrivateChat && userId) {
    await client.pushMessage({ to: userId, messages });
    return "push";
  }
  return null;
}

// Helper: 在回覆底部附加運算模型標籤
function appendModelTag(text, modelName) {
  if (!text || !modelName) return text;
  return `${text.trimEnd()}\n\n⚡ 運算模型：${modelName}`;
}

// Helper: 依據錯誤原因產生差異化、人性化的回覆說明
function getFriendlyErrorMessage(err, context = "general") {
  const errMsg = (err && err.message) ? err.message : String(err);
  const status = err.status || (errMsg.match(/\[(\d{3})\]/)?.[1]);

  if (status == 503 || errMsg.includes("503") || errMsg.includes("high demand") || errMsg.includes("Service Unavailable")) {
    return "🤖 AI 雲端模型目前瞬間用量較大（503 暫時忙碌），小助理已自動排隊但暫時逾時，請稍候 5 ~ 10 秒後再傳送一次喔！";
  }
  if (status == 429 || errMsg.includes("429") || errMsg.includes("Quota") || errMsg.includes("ResourceExhausted")) {
    return "⏳ AI 呼叫頻率已達雲端上限（429 流量管制），請稍等約 10 秒後再試～";
  }
  if (errMsg.includes("timeout") || errMsg.includes("ETIMEDOUT") || errMsg.includes("DEADLINE_EXCEEDED")) {
    return "⏱️ 伺服器處理連線逾時（可能因網路延遲或傳送內容較大），請確認網路連線後再試一次！";
  }
  if (errMsg.includes("JSON") || errMsg.includes("AI 解析失敗")) {
    if (context === "jyorei") {
      return "🙏 淨靈打卡格式未能完全辨識～\n💡 建議直接輸入例如：「今天淨靈2次信徒」或「今天跟小明淨靈3次」。";
    }
    if (context === "ocr") {
      return "📷 願書辨識未完全成功，照片可能反光或傾斜，請盡量由上往下平拍再傳送一次！";
    }
    if (context === "lineage") {
      return "🌿 靈線查詢未能辨識出人名～\n💡 建議輸入：「王小明的介紹人是誰？」或「誰是陳小華的世話人？」。";
    }
    if (context === "seminar") {
      return "🍑 座談會登記提醒：請提供會談對象的姓名與日期（例如：「今天與王小明座談...」）。";
    }
    return "🤔 小助理未能完全辨識這段文字的意思，請換個更簡潔直白的描述再試一次！";
  }
  return `抱歉，系統處理時發生異常（${errMsg.slice(0, 35)}...），請稍後再試一次。`;
}

// Helper: 將已齊備入信日期與姓名的願書資料寫入 member 集合（含防重複檢查與 ID 碰撞處理）
async function commitAdmissionMember({ memberDocs, admissionData, joinDate, editorLabel, usedModel }) {
  const duplicateDoc = findDuplicateMember(memberDocs, {
    name: admissionData.name,
    born: admissionData.born,
    joinDate,
    phone: admissionData.phone
  });
  if (duplicateDoc) {
    const existingUrl = "https://shumei-2025.web.app/youth/admin.html?q=" + encodeURIComponent(duplicateDoc.name);
    const dupGuides = Array.isArray(duplicateDoc.guide) ? duplicateDoc.guide.filter(Boolean).join("、") : "無";
    const dupMsg = appendModelTag(
      `⚠️ 名冊中已存在「${duplicateDoc.name}」（編號: ${duplicateDoc.id}），為避免重複建檔已略過新增。\n\n📅 入信日期：${duplicateDoc.id.replace(/A+$/, "")}\n🎂 出生日期：${duplicateDoc.born || "未註明"}\n🤝 介紹人：${dupGuides}\n🚩 所屬組長：${duplicateDoc.leader || "未分組"}\n\n🔗 前往確認或更新資料：\n${existingUrl}`,
      usedModel
    );
    return { duplicate: true, replyText: dupMsg };
  }

  let joinDateId = joinDate;
  let exists = true;
  while (exists) {
    const docSnap = await db.collection("member").doc(joinDateId).get();
    if (docSnap.exists) {
      joinDateId += "A";
    } else {
      exists = false;
    }
  }

  const guideList = Array.isArray(admissionData.guide) ? admissionData.guide.filter(Boolean) : [];
  const guideAlignNotes = Array.isArray(admissionData.guideAlignNotes) ? admissionData.guideAlignNotes : [];
  const unclearFields = Array.isArray(admissionData.unclearFields) ? admissionData.unclearFields : [];
  const noteStr = admissionData.note || "";

  await db.collection("member").doc(joinDateId).set({
    name: admissionData.name,
    guide: guideList,
    sewajin: admissionData.sewajin || "",
    adress: admissionData.adress || "",
    tel: admissionData.tel || "",
    phone: admissionData.phone || "",
    born: admissionData.born || "",
    leader: admissionData.leader || "",
    note: noteStr,
    post: admissionData.post !== undefined
      ? admissionData.post
      : ((noteStr && noteStr.includes("助教師")) ? "助教師" : ((noteStr && noteStr.includes("世話人")) ? "世話人" : "")),
    connect: true,
    part: admissionData.part || "青年部",
    source: "line_ocr",
    createdBy: editorLabel,
    lastEditor: editorLabel,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  });

  const webUrl = "https://shumei-2025.web.app/youth/admin.html?q=" + encodeURIComponent(admissionData.name);
  const alignNotice = guideAlignNotes.length > 0
    ? `\n✨ 已自動對齊名冊姓名：${guideAlignNotes.join("、")}`
    : "";
  const unclearNote = unclearFields.length > 0
    ? `\n🔍 建議至名冊複核以下較模糊欄位：${unclearFields.join("、")}`
    : "";

  const replyText = appendModelTag(
    `🎉 收到入信願書！已成功為「${admissionData.name}」建立成員資料。\n\n📅 入信日期：${joinDate} (編號: ${joinDateId})\n🎂 出生日期：${admissionData.born || "未註明"}\n🤝 介紹人：${guideList.join("、") || "無"}\n🌾 世話人：${admissionData.sewajin || "無"}\n🚩 所屬組別：${admissionData.leader || "未分組（待統一安排）"}\n🏛️ 所屬部門：${admissionData.part || "青年部"}\n📞 電話：${admissionData.phone || admissionData.tel || "未註明"}\n🏠 地址：${admissionData.adress || "未註明"}\n✍️ 建檔人員：${editorLabel}${alignNotice}${unclearNote}\n\n🔗 點此查看青年部名冊：\n${webUrl}`,
    usedModel
  );

  return { duplicate: false, joinDateId, replyText };
}

// 2. Background Function to process the event using Gemini API
exports.processLineEvent = onMessagePublished(
  {
    topic: "process-line-event",
    secrets: [lineChannelSecret, lineChannelAccessToken, geminiApiKey],
    region: "asia-east1",
    timeoutSeconds: 180,
    memory: "512MiB"
  },
  async (pubsubEvent) => {
    const event = pubsubEvent.data.message.json.event;
    if (!event) return;
    
    const isImage = event.message.type === "image";
    const userMessage = event.message.text || "";
    const replyToken = event.replyToken;
    const userId = event.source ? event.source.userId : null;
    const groupId = event.source ? (event.source.groupId || event.source.roomId || null) : null;
    const sourceType = event.source ? event.source.type : "user";
    const isPrivateChat = sourceType === "user";

    const client = new messagingApi.MessagingApiClient({
      channelAccessToken: lineChannelAccessToken.value()
    });

    // 安全上限：避免過長文字觸發過量 AI Token 消耗
    const MAX_MESSAGE_LENGTH = 2000;
    if (!isImage && userMessage.length > MAX_MESSAGE_LENGTH) {
      if (isPrivateChat) {
        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{ type: "text", text: "⚠️ 訊息內容過長（上限 2,000 字），請精簡後再試。" }]
        });
      }
      return;
    }

    // 判斷是否需要處理
    const lowerMessage = userMessage.toLowerCase();
    const isTagged = lowerMessage.includes("@shumei helper");

    // 關鍵字判斷
    const isGenericStatsCmd = /^(?:統計|查詢統計|統計查詢|查看統計|統計結果|各項統計)$/.test(userMessage.trim());
    const editorAuthParsed = parseEditorAuthCommand(userMessage);
    const isEditorAuthCmd = editorAuthParsed.isAuthIntent;
    const isEditorListCmd = /^(?:編輯人員名單|幹部名單|查看編輯人員)$/.test(userMessage.trim());
    const isBindLeaderGroupCmd = /^(?:@shumei\s+helper\s+)?(?:綁定小組長群組|設定小組長群組|綁定青年部小組長群組|綁定通知群組)$/i.test(userMessage.trim());
    const isDutySyncCmd = /^(?:@shumei\s+helper\s+)?(?:同步值班表|更新值班表|同步行事曆)$/i.test(userMessage.trim());
    const isDutyQueryCmd = /^(?:@shumei\s+helper\s+)?(?:值班|值宿|值班表|值宿表|近期值班|本週值班|本月值班|今日值班|今天誰值班|誰值班|我的值班)$/i.test(userMessage.trim());
    const isJyoreiKeyword = /淨靈|御光|jyorei/i.test(userMessage);
    const isLineageKeyword = /介紹人|世話人|組長|下線|靈線|電話|住址|地址/.test(userMessage);
    const isSeminarKeyword = /登記|紀錄|座談|回報/.test(userMessage);
    const todayTaipeiForRouting = getTaipeiDate();
    const activityQueryIntent = parseActivityQueryIntent(userMessage, todayTaipeiForRouting);
    const isActivityCmd = activityQueryIntent.isQuery || (isPrivateChat && userMessage.trim() === "活動");
    const isActivityAssignCmd = !isActivityCmd && isActivityAssignIntent(userMessage);
    const isActivityCreateCmd = !isActivityCmd && !isActivityAssignCmd && isActivityCreateIntent(userMessage, isPrivateChat);
    const isFeedbackQueryCmd = /^(?:查看建議|升級建議|建議清單|待確認建議|查看反饋|反饋清單)$/.test(userMessage.trim());
    const isFeedbackCmd = /^(?:建議|反饋|許願|功能建議|升級建議|回報問題|系統建議)(?:\s+|：|:)(.+)$/i.test(userMessage.trim()) ||
      (/^(?:我希望|希望能|能不能|可不可以|可以請小助理|希望小助理|許願)/.test(userMessage.trim()) && userMessage.trim().length >= 4);

    // 個人對話 (1對1) 或圖片一律處理；群組或聊天室則需標記機器人、命中關鍵字或疑似回覆待補入信日期
    const isOriginallyForBot = isPrivateChat || isTagged || isGenericStatsCmd || isEditorAuthCmd || isEditorListCmd || isBindLeaderGroupCmd || isDutySyncCmd || isDutyQueryCmd || isJyoreiKeyword || isLineageKeyword || isSeminarKeyword || isActivityCmd || isActivityAssignCmd || isActivityCreateCmd || isFeedbackCmd || isFeedbackQueryCmd || isImage;
    const isPendingAdmissionReplyCandidate = !isImage && Boolean(userId) && (
      parsePendingAdmissionDateReply(userMessage) !== null ||
      isCancelPendingAdmissionCmd(userMessage) ||
      looksLikeDateAttempt(userMessage)
    );

    if (!isOriginallyForBot && !isPendingAdmissionReplyCandidate) {
      return; // 忽略群組中的一般閒聊，不回覆且不呼叫 AI
    }

    // 取得發話者在 LINE 的顯示名稱
    let userName = "發言者";
    try {
      if (userId) {
        const profile = await client.getProfile(userId);
        userName = profile.displayName || "發言者";
      }
    } catch (e) {
      logger.error("Failed to get user profile", e);
    }

    logger.info(`[LineEvent] From ${userName} (${userId || "unknown"}), type=${sourceType}, groupId=${groupId || "none"}, isImage=${isImage}, text="${userMessage.slice(0, 80)}"`);

    // 1 對 1 私聊立即顯示 LINE 輸入中載入動畫（非阻塞），讓使用者知道小助理正在處理
    if (isPrivateChat && userId && typeof client.showLoadingAnimation === "function") {
      client.showLoadingAnimation({ chatId: userId, loadingSeconds: 60 }).catch((loadErr) => {
        logger.warn("[LINE] showLoadingAnimation failed", loadErr && loadErr.message);
      });
    }

    const genAI = createGeminiClient(geminiApiKey.value());
    const nowStr = new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });

    // 輔助函式：檢查發話者是否為已認證的幹部/編輯人員 (對應 Firestore info/editors)
    async function checkEditorPermission(lineUid) {
      if (!lineUid) return { isEditor: false, editorName: null };
      try {
        const editorsDoc = await db.collection("info").doc("editors").get();
        if (!editorsDoc.exists) return { isEditor: false, editorName: null };
        const data = editorsDoc.data() || {};
        const lineMap = data.lineUserIdToName || {};
        const matchedName = lineMap[lineUid];
        if (matchedName) {
          const editorDetail = (data.editors && data.editors[matchedName]) || {};
          if (editorDetail.active !== false) {
            return { isEditor: true, editorName: matchedName };
          }
        }
        return { isEditor: false, editorName: null };
      } catch (e) {
        logger.error("Error checking editor permission", e);
        return { isEditor: false, editorName: null };
      }
    }

    // ==========================================
    // 功能零：LINE 幹部認證與編輯人員名單管理 (對應 info/editors)
    // ==========================================
    if (isEditorAuthCmd) {
      if (!isPrivateChat) {
        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: "🔒 為避免密碼外洩，請在與我的「1 對 1 私聊」中輸入幹部認證指令喔！" }]
        });
        return;
      }

      if (!editorAuthParsed.isValid) {
        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{
            type: "text",
            text: "🔑【幹部認證格式說明】\n請直接輸入（不用加中括號，用空白隔開即可）：\n\n幹部認證 密碼 您的姓名\n\n💡 範例：\n幹部認證 專屬密碼 王小明\n\n※ 認證密碼請洽青年部負責幹部。"
          }]
        });
        return;
      }

      try {
        const inputPass = editorAuthParsed.password;
        const inputName = editorAuthParsed.name;

        const [setDoc, youthDoc, editorsDoc] = await Promise.all([
          db.collection("info").doc("set").get(),
          db.collection("info").doc("youth").get(),
          db.collection("info").doc("editors").get()
        ]);

        const validPass = (setDoc.exists && setDoc.data().pass) ? String(setDoc.data().pass).trim() : "";
        if (!validPass) {
          logger.error("Missing info/set.pass configuration during LINE editor authentication");
          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: "⚠️ 系統尚未設定幹部認證密碼，請聯絡管理員檢查設定。" }]
          });
          return;
        }
        if (!timingSafePasswordEqual(inputPass, validPass)) {
          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: "❌ 認證密碼錯誤，請確認幹部查詢密碼後重試。" }]
          });
          return;
        }

        const youthLeaders = (youthDoc.exists && Array.isArray(youthDoc.data().leader)) ? youthDoc.data().leader : [];
        const existingEditorsData = editorsDoc.exists ? editorsDoc.data() : {};

        const binding = resolveLineEditorBinding(existingEditorsData, youthLeaders, {
          userId,
          userName,
          inputName,
          nowStr
        });

        if (binding.conflict) {
          await client.replyMessage({
            replyToken,
            messages: [{
              type: "text",
              text: `⚠️「${binding.matchedTargetKey}」已綁定其他 LINE 帳號，為確保帳號安全無法直接覆蓋。若需更換綁定，請聯絡管理員於網頁「幹部管理」頁先解除原綁定。`
            }]
          });
          return;
        }

        binding.editorsMap[binding.finalNameKey].updatedAt = admin.firestore.FieldValue.serverTimestamp();

        await db.collection("info").doc("editors").set({
          editorList: binding.editorList,
          editors: binding.editorsMap,
          lineUserIdToName: binding.lineUserIdToName,
          emailToName: binding.emailToName,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        const aliasHint = binding.alias ? ` (簡稱/別名：${binding.alias})` : "";
        const editStatus = binding.canEdit ? "已啟用（可編輯）" : "已啟用（唯讀，待管理員開放編輯）";
        await client.replyMessage({
          replyToken,
          messages: [{
            type: "text",
            text: `🎉 幹部身分認證成功！\n\n👤 編輯人員姓名：${binding.finalNameKey}${aliasHint}\n📱 LINE 暱稱：${userName}\n🏢 所屬組別：${binding.group}\n🔑 權限狀態：${editStatus}\n\n您已正式登錄至資料庫 [info/editors] 幹部名冊中！`
          }]
        });
        return;
      } catch (err) {
        logger.error("Error in editor authentication", err);
        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: "認證過程發生錯誤，請稍後再試。" }]
        });
        return;
      }
    }

    if (isBindLeaderGroupCmd) {
      if (isPrivateChat || !groupId) {
        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{ type: "text", text: "💡 請在「青年部小組長群組」中輸入：\n@Shumei Helper 綁定小組長群組\n\n綁定後，活動通知就會自動以精簡三行格式發送至該群組，並同時私訊完整提醒給小組長！" }]
        });
        return;
      }
      const authStatus = await checkEditorPermission(userId);
      if (!authStatus.isEditor) {
        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: "🔒 綁定通知群組僅限已認證幹部操作。請先在私聊輸入：\n幹部認證 專屬密碼 您的姓名（不用加中括號）" }]
        });
        return;
      }
      try {
        await db.collection("info").doc("line_groups").set({
          leaderGroupId: groupId,
          updatedBy: authStatus.editorName || userName,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        await client.replyMessage({
          replyToken,
          messages: [{
            type: "text",
            text: "✅ 已綁定此群組為「青年部小組長活動通知群組」！\n\n之後本群組只會收到精簡版通知，例如：\n📌 活動名稱：光之餐桌\n📅 活動時間：2026-12-27\n📍 集合地點：台中\n\n（完整籌備細節會以 1 對 1 私訊發送給已綁定 LINE 的小組長。）"
          }]
        });
        return;
      } catch (err) {
        logger.error("Error binding leader group", err);
        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: "綁定群組時發生錯誤，請稍後再試。" }]
        });
        return;
      }
    }

    if (isDutySyncCmd) {
      const authStatus = await checkEditorPermission(userId);
      if (!authStatus.isEditor) {
        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{ type: "text", text: "🔒 手動同步值班表僅限已認證幹部操作。" }]
        });
        return;
      }
      try {
        const syncRes = await syncDutyCalendarToFirestore({ db, logger });
        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{
            type: "text",
            text: `✅ 已從 Google 共享行事曆完成同步！\n\n🛎️ 值班／值宿班表：${syncRes.dutyShiftsCount} 筆\n📅 全天祭典／集會：${syncRes.calendarEventsCount} 筆\n\n🔗 查看完整值班表：\nhttps://shumei-2025.web.app/scheduling/duty.html`
          }]
        });
        return;
      } catch (err) {
        logger.error("Error syncing duty calendar via LINE", err);
        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{ type: "text", text: "同步值班行事曆時發生錯誤，請稍後再試。" }]
        });
        return;
      }
    }

    if (isDutyQueryCmd) {
      try {
        const todayTaipei = getTaipeiDate();
        const todayStr = `${todayTaipei.year}-${String(todayTaipei.month).padStart(2, "0")}-${String(todayTaipei.day).padStart(2, "0")}`;
        const shiftsSnap = await db.collection("duty_shifts").get();
        const shifts = [];
        shiftsSnap.forEach((doc) => {
          const d = doc.data() || {};
          if (d.date && d.staffName) shifts.push(d);
        });
        shifts.sort((a, b) => `${a.date} ${a.startTime || ""}`.localeCompare(`${b.date} ${b.startTime || ""}`));

        const q = userMessage.trim();
        let filtered = shifts.filter(s => s.date >= todayStr);
        let header = "🛎️【秀明近期值宿／值班表】";
        if (q.includes("今日") || q.includes("今天")) {
          filtered = shifts.filter(s => s.date === todayStr);
          header = `🛎️【今日值班 ${todayStr}】`;
        } else if (q.includes("我的")) {
          const authStatus = await checkEditorPermission(userId);
          const targetName = authStatus.editorName || userName;
          filtered = filtered.filter(s => s.staffName && (targetName.includes(s.staffName) || s.staffName.includes(targetName)));
          header = `🛎️【${targetName} 近期值班表】`;
        }
        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{ type: "text", text: formatDutyScheduleReply(filtered, header) }]
        });
        return;
      } catch (err) {
        logger.error("Error querying duty shifts via LINE", err);
      }
    }

    if (isEditorListCmd) {
      if (!isPrivateChat) {
        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: "🔒 為保護隱私與管理秩序，請在與我的 1 對 1 私聊中查看授權編輯人員名單喔！" }]
        });
        return;
      }
      const authStatus = await checkEditorPermission(userId);
      if (!authStatus.isEditor) {
        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: "🔒 您尚未綁定幹部身分。\n請輸入：\n幹部認證 專屬密碼 您的姓名（不用加中括號）" }]
        });
        return;
      }
      const editorsDoc = await db.collection("info").doc("editors").get();
      const data = editorsDoc.exists ? editorsDoc.data() : {};
      const list = data.editorList || [];
      const editorsMap = data.editors || {};
      const lines = list.map((name, idx) => {
        const info = editorsMap[name];
        const status = (info && info.lineUserId && info.active !== false) ? `✅ 已綁定 LINE (${info.lineDisplayName})` : "⏳ 尚未綁定 LINE";
        return `${idx + 1}. ${name} — ${status}`;
      });
      await client.replyMessage({
        replyToken,
        messages: [{
          type: "text",
          text: `📋【資料庫授權編輯人員名單】\n(對應位置：info/editors)\n\n${lines.join("\n") || "尚無名單"}`
        }]
      });
      return;
    }

    // ==========================================
    // 功能零點五：使用者功能升級建議與反饋收集 (每月 26 日統一推播管理員)
    // ==========================================
    if (isFeedbackQueryCmd) {
      if (!isPrivateChat) {
        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: "🔒 為保護隱私與管理秩序，請在與我的 1 對 1 私聊中查看建議清單喔！" }]
        });
        return;
      }
      const authStatus = await checkEditorPermission(userId);
      if (!authStatus.isEditor) {
        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: "🔒 權限不足：查看使用者升級建議僅限授權幹部查詢。" }]
        });
        return;
      }
      try {
        const feedbackSnap = await db.collection("system_feedbacks")
          .where("status", "==", "pending")
          .get();

        if (feedbackSnap.empty) {
          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: "📋【使用者功能升級建議】\n\n目前系統中尚無待確認的升級建議喔！✨" }]
          });
          return;
        }

        const sortedDocs = feedbackSnap.docs.sort((a, b) => {
          const tA = a.data().createdAt?.toMillis?.() || (a.data().createdAt?.seconds ? a.data().createdAt.seconds * 1000 : 0);
          const tB = b.data().createdAt?.toMillis?.() || (b.data().createdAt?.seconds ? b.data().createdAt.seconds * 1000 : 0);
          return tB - tA;
        }).slice(0, 15);

        let listText = "📋【使用者功能升級建議清單】\n(將於每月 26 日排程統一推播給幹部)\n\n";
        let idx = 1;
        sortedDocs.forEach(doc => {
          const d = doc.data();
          const user = d.userName || "使用者";
          const content = d.content || "";
          const cat = d.category ? `【${d.category}】` : "";
          listText += `${idx}. ${cat}${user}：\n   「${content}」\n\n`;
          idx++;
        });
        listText += `共計 ${feedbackSnap.size} 則待確認建議。\n💡 幹部與管理員將於每月 26 日活動籌備提醒時統一收到彙整報告！`;

        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: listText.trim() }]
        });
        return;
      } catch (err) {
        logger.error("Error fetching feedback list", err);
      }
    }

    if (isFeedbackCmd) {
      try {
        let content = userMessage.trim();
        const prefixMatch = userMessage.trim().match(/^(?:建議|反饋|許願|功能建議|升級建議|回報問題|系統建議)(?:\s+|：|:)(.+)$/i);
        if (prefixMatch && prefixMatch[1]) {
          content = prefixMatch[1].trim();
        }

        // 呼叫 Gemini 進行快速智能分類標籤判斷 (若失敗預設 "系統功能")
        let category = "系統功能";
        let usedModel = null;
        try {
          const categoryPrompt = `你是一個負責分類使用者功能建議的 AI 助手。
請閱讀以下使用者的功能建議，將其分類為以下類別之一：
- 座談會 (與青年座談、座談登記、心得、座談統計、歷史查詢有關)
- 入信願書 (與紙本願書、拍照辨識、OCR、新信徒建檔、欄位辨識有關)
- 活動日程 (與活動通知、行事曆、活動負責人提醒、活動報名有關)
- 淨靈統計 (與淨靈人次登記、淨靈回報、御神體、淨靈統計有關)
- 成員資料 (與名冊、靈線、介紹人、世話人、電話地址有關)
- 系統功能 (與小助理系統介面、操作流程、通知提醒、通用功能有關)
- 其他建議 (不屬於以上類別的其他建議)

使用者建議內容：
"${content}"

請只回傳分類名稱（例如："座談會"、"入信願書"、"活動日程"、"淨靈統計"、"成員資料"、"系統功能" 或 "其他建議"），不要加任何其他字或標點符號。`;
          const catRes = await callGeminiSafe(genAI, categoryPrompt, logger);
          usedModel = catRes.usedModel;
          const rawCat = catRes.text.trim();
          const validCategories = ["座談會", "入信願書", "活動日程", "淨靈統計", "成員資料", "系統功能", "其他建議"];
          const matchedCat = validCategories.find(c => rawCat.includes(c));
          if (matchedCat) {
            category = matchedCat;
          }
        } catch (catErr) {
          logger.warn("Auto categorization error, using default category", catErr);
        }

        await db.collection("system_feedbacks").add({
          userName,
          userId: userId || "",
          content,
          category,
          status: "pending",
          source: isPrivateChat ? "line_private" : "line_group",
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        });

        let replyText = `📝 感謝您的寶貴反饋！\n\n小助理已為您記錄此項功能調整需求（分類標籤：【${category}】）：\n「${content}」\n\n我們已將其列入「下次系統升級確認清單」中，管理員將於每月 26 日排程統一進行評估與規劃更新！感謝您一同讓小助理更完善～🙏`;
        if (usedModel) {
          replyText = appendModelTag(replyText, usedModel);
        }

        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: replyText }]
        });
        return;
      } catch (err) {
        logger.error("Error recording user feedback", err);
      }
    }

    // ==========================================
    // 功能零點六：各項統計查詢導引 (當使用者詢問「統計」但未指明類別時)
    // ==========================================
    if (isGenericStatsCmd && !isJyoreiKeyword && !isSeminarKeyword) {
      if (isPrivateChat || isTagged) {
        await client.replyMessage({
          replyToken,
          messages: [{
            type: "text",
            text: `📊【秀明小助理 統計與查詢導引】\n\n請問您想查看哪一項統計或名單呢？請直接輸入關鍵字：\n\n1. 🙏 輸入「淨靈統計」：查詢全會與個人累積淨靈人次\n2. 🍑 輸入「本月座談會」：查詢當月青年座談名單與日程\n3. 📅 輸入「近期活動」：查詢近期籌辦活動與負責人日程\n4. 🌿 輸入「介紹人 王小明」：查詢成員靈線與聯絡資訊\n\n💡 若您希望小助理增加其他專屬統計功能，歡迎隨時回覆「建議：想要新增...」，小助理會為您記錄喔！`
          }]
        });
        return;
      }
    }

    // ==========================================
    // 功能零點七：待補「入信日期」之暫存願書回覆處理 (15 分鐘 TTL)
    // ==========================================
    if (isPendingAdmissionReplyCandidate) {
      try {
        const pendingRef = db.collection("pending_admissions").doc(userId);
        const pendingSnap = await pendingRef.get();
        if (pendingSnap.exists) {
          const pendingData = pendingSnap.data() || {};
          if (!isPendingAdmissionActive(pendingData)) {
            await pendingRef.delete().catch(() => {});
            if (isPrivateChat && (parsePendingAdmissionDateReply(userMessage) !== null || isCancelPendingAdmissionCmd(userMessage))) {
              await replyOrPushMessage(client, {
                replyToken,
                userId,
                isPrivateChat,
                logger,
                messages: [{
                  type: "text",
                  text: `⌛「${pendingData.name || "前一份"}」的入信願書暫存已超過 15 分鐘自動清除（未寫入名冊），請重新拍照上傳願書。`
                }]
              });
              return;
            }
          } else if (isCancelPendingAdmissionCmd(userMessage)) {
            await pendingRef.delete();
            await replyOrPushMessage(client, {
              replyToken,
              userId,
              isPrivateChat,
              logger,
              messages: [{
                type: "text",
                text: `🗑️ 已取消「${pendingData.name}」的待補日期暫存資料，未寫入名冊。`
              }]
            });
            return;
          } else {
            const replyJoinDate = parsePendingAdmissionDateReply(userMessage);
            if (replyJoinDate) {
              const memberSnap = await db.collection("member").get();
              const memberDocs = [];
              memberSnap.forEach((doc) => {
                memberDocs.push({ id: doc.id, ...doc.data() });
              });
              const commitRes = await commitAdmissionMember({
                memberDocs,
                admissionData: pendingData,
                joinDate: replyJoinDate,
                editorLabel: pendingData.editorLabel || `${userName} (LINE)`,
                usedModel: pendingData.usedModel || null
              });
              await pendingRef.delete();
              await replyOrPushMessage(client, {
                replyToken,
                userId,
                isPrivateChat,
                logger,
                messages: [{ type: "text", text: commitRes.replyText }]
              });
              return;
            }
            if (looksLikeDateAttempt(userMessage)) {
              await replyOrPushMessage(client, {
                replyToken,
                userId,
                isPrivateChat,
                logger,
                messages: [{
                  type: "text",
                  text: `⚠️ 您輸入的日期格式或日數有誤，請重新回覆「${pendingData.name}」的入信日期（例如：2026-03-15、115/3/15、20260315，或「今天」）；輸入「取消」則放棄暫存。`
                }]
              });
              return;
            }
          }
        }
      } catch (pendingErr) {
        logger.error("Error handling pending admission reply", pendingErr);
      }
      if (!isOriginallyForBot) {
        return;
      }
    }

    // ==========================================
    // 功能一：紙本「入信願書」拍照 OCR 自動建檔
    // ==========================================
    if (isImage) {
      try {
        const authStatus = await checkEditorPermission(userId);
        // 所有聊天場景（私聊與群組）均須為已認證幹部才可觸發入信願書 OCR
        if (!authStatus.isEditor) {
          if (isPrivateChat) {
            await replyOrPushMessage(client, {
              replyToken,
              userId,
              isPrivateChat,
              logger,
              messages: [{
                type: "text",
                text: "🔒 權限不足：拍照上傳「入信願書」新增成員僅限授權幹部操作。\n\n若您是幹部，請先在 1 對 1 私聊輸入指令完成認證：\n幹部認證 專屬密碼 您的姓名（不用加中括號）\n\n※ 認證密碼請洽青年部負責幹部。"
              }]
            });
          } else {
            logger.info(`[OCR] Ignoring image from non-editor in group/room (userId=${userId || "unknown"})`);
          }
          return;
        }
        const editorLabel = authStatus.editorName ? `${authStatus.editorName} (LINE)` : `${userName} (LINE)`;
        const blobClient = new messagingApi.MessagingApiBlobClient({ channelAccessToken: lineChannelAccessToken.value() });
        const stream = await blobClient.getMessageContent(event.message.id);
        const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
        const chunks = [];
        let totalBytes = 0;
        for await (const chunk of stream) {
          totalBytes += chunk.length;
          if (totalBytes > MAX_IMAGE_BYTES) {
            if (typeof stream.destroy === "function") stream.destroy();
            logger.warn(`[OCR] Image rejected: exceeded ${MAX_IMAGE_BYTES} bytes limit`);
            if (isPrivateChat) {
              await replyOrPushMessage(client, {
                replyToken,
                userId,
                isPrivateChat,
                logger,
                messages: [{ type: "text", text: "⚠️ 圖片檔案過大（上限 10 MB），請壓縮後再重新上傳。" }]
              });
            }
            return;
          }
          chunks.push(chunk);
        }
        const imageBuffer = Buffer.concat(chunks);
        const imageMimeType = detectImageMimeType(imageBuffer);
        const imageBase64 = imageBuffer.toString("base64");

        const ocrPrompt = `
這是一張「入信願書」（Admission Form，支援台灣繁體中文與日本神慈秀明會日文漢字／假名表格）的照片，可能包含直書／橫書排版、手寫字、印章、輕微傾斜或光影不均。請盡力進行高精度 OCR 辨識，並擷取以下資訊後以 JSON 格式回傳：
1. 請將台灣民國年份（+1911，如民國 115 年 -> 2026）與日本年號（令和 +2018、平成 +1988、昭和 +1925，令和元年 = 2019）自動轉換為西元 YYYY-MM-DD。
2. 只要照片明顯為入信願書表格，isAdmissionForm 一律設為 true；切勿因為單一欄位模糊或空白就把整張判成 false！
3. 「介紹人 (guide)」請依表單欄位順序保留 [第一介紹人/導師, 第二介紹人]（若只有一位則回傳 1 位），務必剔除姓名前後的職稱與印章雜訊（如 助教師、世話人、先生、印、括號註記），且不要把「世話人」重複放進 guide。
4. 行動電話請盡量輸出純數字（如 0912345678，不含 "-" 與空白）；地址請統一使用半形阿拉伯數字與標準繁體「台」字。
5. 若願書有明確勾選或註明所屬部門（如「青年部」、「大學生」、「男子部」、「婦女部」），請填入 part，若未特別註記請回傳 null。
6. 若個別欄位空白或字跡較模糊無法確定，該欄位請回傳 null，並將無法確定的欄位名稱（例如 "入信日期"、"出生日期"、"地址"）加入 unclearFields 陣列。

必須包含以下 JSON 欄位：
- isAdmissionForm (布林值：照片內容是否為入信願書，若明顯不是才設為 false)
- name (字串：入信者純姓名)
- joinDate (字串：入信日期 YYYY-MM-DD，無法確定則為 null)
- born (字串：出生年月日 YYYY-MM-DD，無法確定則為 null)
- guide (陣列：依序排列之介紹人純姓名字串陣列，通常有1~2位)
- sewajin (字串：世話人純姓名)
- part (字串：所屬部門「青年部」|「大學生」|「男子部」|「婦女部」，未註明則為 null)
- adress (字串：通訊地址)
- phone (字串：行動電話純數字)
- tel (字串：市話/家用電話)
- note (字串：備註或其他文字，如助教師)
- unclearFields (陣列：字跡模糊或空白的欄位名稱陣列)
- reply (字串：僅在 isAdmissionForm 為 false 時，簡短友善告知照片內容為何)
`;
        const aiResponse = await callGeminiSafe(genAI, [
          { type: "text", text: ocrPrompt },
          { type: "image", data: imageBase64, mime_type: imageMimeType }
        ], logger, ADMISSION_OCR_CONFIG);

        let parsedData;
        try {
          const rawText = aiResponse.text;
          parsedData = parseGeminiJson(rawText);
        } catch (e) {
          logger.error("Failed to parse admission OCR JSON", e);
          if (isPrivateChat || isTagged) {
            await replyOrPushMessage(client, {
              replyToken,
              userId,
              isPrivateChat,
              logger,
              messages: [{ type: "text", text: "📷 願書文字辨識解析異常，可能照片稍有晃動或反光，請嘗試由上往下平拍再傳送一次。" }]
            });
          }
          return;
        }

        const parsedName = cleanPersonName(parsedData.name);
        const normalizedJoinDate = normalizeAdmissionDate(parsedData.joinDate);
        const normalizedBorn = normalizeAdmissionDate(parsedData.born);
        const normalizedPhone = normalizeMobilePhone(parsedData.phone);
        const normalizedTel = normalizeLandlineTel(parsedData.tel);
        const normalizedAdress = normalizeAddress(parsedData.adress);
        const resolvedPart = resolveAdmissionPart(parsedData.part);
        const unclearFields = Array.isArray(parsedData.unclearFields) ? parsedData.unclearFields.filter(Boolean) : [];

        logger.info("[AdmissionOCR] Result summary", {
          isAdmissionForm: Boolean(parsedData.isAdmissionForm),
          hasName: Boolean(parsedName),
          hasRawJoinDate: Boolean(parsedData.joinDate),
          normalizedJoinDate: normalizedJoinDate || null,
          resolvedPart,
          unclearFields,
          mimeType: imageMimeType,
          bytes: imageBuffer.length,
          model: aiResponse.usedModel || null
        });

        // 情況 A：已辨識出為願書且取得入信者姓名（含防重複檢查、名冊對齊；因統一上傳不自動分組；缺入信日期改暫存 15 分鐘待補）
        if (parsedData.isAdmissionForm && parsedName) {
          const memberSnap = await db.collection("member").get();

          const memberDocs = [];
          memberSnap.forEach((doc) => {
            memberDocs.push({ id: doc.id, ...doc.data() });
          });

          const rawGuideList = Array.isArray(parsedData.guide)
            ? parsedData.guide.filter(Boolean)
            : (parsedData.guide ? [parsedData.guide] : []);
          const guideAlignNotes = [];
          const alignedGuides = [];
          const seenGuides = new Set();
          for (const g of rawGuideList) {
            const cleanedG = cleanPersonName(g);
            if (!cleanedG) continue;
            const alignedG = alignNameToMemberBook(cleanedG, memberDocs);
            if (alignedG && alignedG !== cleanedG) {
              guideAlignNotes.push(`${cleanedG} → ${alignedG}`);
            }
            if (alignedG && !seenGuides.has(alignedG)) {
              seenGuides.add(alignedG);
              alignedGuides.push(alignedG);
            }
          }

          const cleanedSewajin = cleanPersonName(parsedData.sewajin);
          const alignedSewajin = cleanedSewajin ? alignNameToMemberBook(cleanedSewajin, memberDocs) : "";
          if (alignedSewajin && alignedSewajin !== cleanedSewajin) {
            guideAlignNotes.push(`${cleanedSewajin} → ${alignedSewajin}`);
          }

          const finalBorn = normalizedBorn || (parsedData.born && String(parsedData.born).trim() !== "null" ? String(parsedData.born).trim() : "");
          const noteStr = parsedData.note && String(parsedData.note).trim() !== "null" ? String(parsedData.note).trim() : "";
          const admissionData = {
            name: parsedName,
            guide: alignedGuides,
            sewajin: alignedSewajin,
            adress: normalizedAdress,
            tel: normalizedTel,
            phone: normalizedPhone,
            born: finalBorn,
            leader: "",
            note: noteStr,
            post: (noteStr && noteStr.includes("助教師")) ? "助教師" : ((noteStr && noteStr.includes("世話人")) ? "世話人" : ""),
            part: resolvedPart,
            guideAlignNotes,
            unclearFields
          };

          // 若入信日期明確：立即防重複檢查並寫入 member
          if (normalizedJoinDate) {
            const commitRes = await commitAdmissionMember({
              memberDocs,
              admissionData,
              joinDate: normalizedJoinDate,
              editorLabel,
              usedModel: aiResponse.usedModel
            });
            if (userId) {
              db.collection("pending_admissions").doc(userId).delete().catch(() => {});
            }
            await replyOrPushMessage(client, {
              replyToken,
              userId,
              isPrivateChat,
              logger,
              messages: [{ type: "text", text: commitRes.replyText }]
            });
            return;
          }

          // 若缺入信日期：先用已有欄位（姓名+生日/手機）預檢是否重複；未重複則暫存 15 分鐘等幹部回覆日期
          const preDuplicateDoc = findDuplicateMember(memberDocs, {
            name: parsedName,
            born: finalBorn,
            joinDate: null,
            phone: normalizedPhone
          });
          if (preDuplicateDoc) {
            const existingUrl = "https://shumei-2025.web.app/youth/admin.html?q=" + encodeURIComponent(preDuplicateDoc.name);
            const dupGuides = Array.isArray(preDuplicateDoc.guide) ? preDuplicateDoc.guide.filter(Boolean).join("、") : "無";
            const dupMsg = appendModelTag(
              `⚠️ 名冊中已存在「${preDuplicateDoc.name}」（編號: ${preDuplicateDoc.id}），為避免重複建檔已略過新增。\n\n📅 入信日期：${preDuplicateDoc.id.replace(/A+$/, "")}\n🎂 出生日期：${preDuplicateDoc.born || "未註明"}\n🤝 介紹人：${dupGuides}\n🚩 所屬組長：${preDuplicateDoc.leader || "未分組"}\n\n🔗 前往確認或更新資料：\n${existingUrl}`,
              aiResponse.usedModel
            );
            await replyOrPushMessage(client, {
              replyToken,
              userId,
              isPrivateChat,
              logger,
              messages: [{ type: "text", text: dupMsg }]
            });
            return;
          }

          if (userId) {
            await db.collection("pending_admissions").doc(userId).set({
              ...admissionData,
              editorLabel,
              usedModel: aiResponse.usedModel || null,
              expiresAtMs: Date.now() + PENDING_ADMISSION_TTL_MS,
              createdAt: admin.firestore.FieldValue.serverTimestamp()
            });

            const alignNotice = guideAlignNotes.length > 0
              ? `\n✨ 已自動對齊名冊姓名：${guideAlignNotes.join("、")}`
              : "";
            const replyHint = isPrivateChat
              ? "💬 請在 15 分鐘內直接回覆入信日期（例如：2026-03-15、115/3/15、20260315，或回覆「今天」），我會立即以正確主鍵完成建檔；輸入「取消」則放棄暫存。"
              : "💬 請在 15 分鐘內 @Shumei Helper 並附上入信日期（例如：@Shumei Helper 2026-03-15 或 115/3/15），我會立即完成建檔；輸入「@Shumei Helper 取消」則放棄暫存。";

            const pendingMsg = appendModelTag(
              `📄 已辨識為「入信願書」（入信者：**${parsedName}**），但願書上的「入信日期」空白或較模糊。\n\n⚠️ 因資料庫主鍵為入信日期，此筆資料已先為您**暫存 15 分鐘（尚未寫入名冊）**：\n🎂 出生日期：${finalBorn || "未註明"}\n🤝 介紹人：${alignedGuides.join("、") || "無"}\n🌾 世話人：${alignedSewajin || "無"}\n🚩 所屬組別：未分組（待統一安排）\n🏛️ 所屬部門：${resolvedPart}\n📞 電話：${normalizedPhone || normalizedTel || "未註明"}\n🏠 地址：${normalizedAdress || "未註明"}${alignNotice}\n\n${replyHint}`,
              aiResponse.usedModel
            );

            await replyOrPushMessage(client, {
              replyToken,
              userId,
              isPrivateChat,
              logger,
              messages: [{ type: "text", text: pendingMsg }]
            });
            return;
          }

          const noDateMsg = appendModelTag(
            `📄 已辨識為「入信願書」（入信者：${parsedName}），但「入信日期」空白或較模糊無法確認。因名冊主鍵為入信日期，尚未寫入資料庫，請對準入信日期區再傳送一次！`,
            aiResponse.usedModel
          );
          await replyOrPushMessage(client, {
            replyToken,
            userId,
            isPrivateChat,
            logger,
            messages: [{ type: "text", text: noDateMsg }]
          });
          return;
        }

        // 情況 B：確認是入信願書，但關鍵的「入信者姓名」字跡模糊無法辨識
        if (parsedData.isAdmissionForm && !parsedName) {
          if (isPrivateChat || isTagged) {
            const guideList = Array.isArray(parsedData.guide) ? parsedData.guide.filter(Boolean) : (parsedData.guide ? [parsedData.guide] : []);
            const detectedSummary = [
              `📅 入信日期：${normalizedJoinDate || parsedData.joinDate || "未辨識"}`,
              `🤝 介紹人：${guideList.join("、") || "未辨識"}`,
              `🌾 世話人：${parsedData.sewajin || "未辨識"}`,
              `📞 電話：${parsedData.phone || parsedData.tel || "未辨識"}`
            ].join("\n");
            const replyMsg = appendModelTag(
              `📄 已辨識為「入信願書」，但「入信者姓名」字跡較模糊無法確認。\n\n目前辨識到的欄位如下：\n${detectedSummary}\n\n📷 請在光線充足處對準「入信者姓名區」由上往下平拍再傳送一次，我會為您完成建檔！`,
              aiResponse.usedModel
            );
            await replyOrPushMessage(client, {
              replyToken,
              userId,
              isPrivateChat,
              logger,
              messages: [{ type: "text", text: replyMsg }]
            });
          }
          return;
        }

        // 情況 C：非願書照片
        if (isPrivateChat || isTagged) {
          const replyMsg = appendModelTag(parsedData.reply || "這張照片看起來不是「入信願書」喔！請傳送平整清晰的紙本願書照片。", aiResponse.usedModel);
          await replyOrPushMessage(client, {
            replyToken,
            userId,
            isPrivateChat,
            logger,
            messages: [{ type: "text", text: replyMsg }]
          });
        }
        return;
      } catch (err) {
        logger.error("Error processing admission image OCR", err);
        if (isPrivateChat || isTagged) {
          await replyOrPushMessage(client, {
            replyToken,
            userId,
            isPrivateChat,
            logger,
            messages: [{ type: "text", text: getFriendlyErrorMessage(err, "ocr") }]
          }).catch(e => logger.error("Error sending error reply", e));
        }
        return;
      }
    }

    // ==========================================
    // 功能一點五：LINE 補設定／變更既有活動負責人 & 直接回覆登錄活動日期 (優先於淨靈關鍵字，避免「百淨靈」等活動名稱被淨靈打卡攔截)
    // ==========================================
    if (isActivityAssignCmd && !isImage) {
      const authStatus = await checkEditorPermission(userId);
      if (!authStatus.isEditor) {
        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{
            type: "text",
            text: "🔒 設定／變更活動負責人僅限已認證之幹部操作。\n請先於 1 對 1 私聊中輸入：\n幹部認證 專屬密碼 您的姓名（不用加中括號）"
          }]
        });
        return;
      }

      try {
        const todayTaipei = getTaipeiDate();
        const [eventsList, editorsDoc, memberSnap] = await Promise.all([
          getAllEventsFromDatabase(db, logger),
          db.collection("info").doc("editors").get().catch(() => null),
          db.collection("member").get().catch(() => null)
        ]);
        const editorsData = (editorsDoc && editorsDoc.exists) ? (editorsDoc.data() || {}) : {};
        const memberDocs = [];
        if (memberSnap && !memberSnap.empty) {
          memberSnap.forEach(doc => {
            const d = doc.data() || {};
            if (d.name) memberDocs.push({ id: doc.id, ...d });
          });
        }

        const assignPrompt = `
現在的台北時間是：${nowStr}（西元 ${todayTaipei.year} 年 ${todayTaipei.month} 月 ${todayTaipei.day} 日）
請分析以下訊息，擷取幹部想「補設定／變更負責人」的目標活動名稱、日期（如有）以及負責人姓名。
若未指定年份，11~12 月面對 1~2 月請推算為 ${todayTaipei.year + 1} 年，其餘為 ${todayTaipei.year} 年。

使用者訊息：
"${userMessage}"
`;
        const aiRes = await callGeminiSafe(genAI, assignPrompt, logger, ACTIVITY_ASSIGN_CONFIG);
        const parsed = parseGeminiJson(aiRes.text);

        if (parsed && parsed.isAssignResponsible && parsed.responsiblePerson) {
          const matchedEvent = matchTargetActivity(
            eventsList,
            parsed.targetTitle || "",
            parsed.targetDate || "",
            todayTaipei
          );

          if (!matchedEvent) {
            await replyOrPushMessage(client, {
              replyToken,
              userId,
              isPrivateChat,
              logger,
              messages: [{
                type: "text",
                text: `🤔 找不到符合「${parsed.targetTitle || parsed.targetDate || "該條件"}」的公開活動。\n請先輸入「近期活動」確認活動名稱與日期後，再輸入：\n設定負責人 [活動名稱或日期] [負責人姓名]`
              }]
            });
            return;
          }

          const { responsiblePerson, resolvedList } = resolveActivityResponsiblePersons(
            parsed.responsiblePerson,
            editorsData,
            memberDocs
          );

          const evtId = matchedEvent.id;
          const updatePayload = {
            responsiblePerson,
            updatedAt: new Date().toISOString()
          };
          await Promise.all([
            db.collection("activities_events").doc(evtId).set(updatePayload, { merge: true }),
            db.collection("events").doc(evtId).set(updatePayload, { merge: true })
          ]);

          const evtData = matchedEvent.data || {};
          const leaderDisplay = resolvedList.length > 0
            ? resolvedList.map(l => l.isBound ? `✅ ${l.name} (已綁定 LINE)` : `⏳ ${l.name} (尚未綁定 LINE)`).join("、")
            : responsiblePerson;

          let replyMsg = `✅ 已成功更新活動負責人！\n\n`;
          replyMsg += `📌 活動名稱：${evtData.title || evtId}\n`;
          if (evtData.startTime) replyMsg += `📅 活動時間：${String(evtData.startTime).replace("T", " ")}\n`;
          replyMsg += `👤 指定負責人：${leaderDisplay}\n\n`;
          replyMsg += `🔔 系統將於活動前自動提醒已綁定 LINE 的負責人！`;
          replyMsg = appendModelTag(replyMsg, aiRes.usedModel);

          await replyOrPushMessage(client, {
            replyToken,
            userId,
            isPrivateChat,
            logger,
            messages: [{ type: "text", text: replyMsg.trim() }]
          });
          return;
        }

        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{
            type: "text",
            text: (parsed && parsed.reply) || "請提供活動名稱（或日期）與負責人姓名，例如：\n設定負責人 12/5 種子交換會 松恩"
          }]
        });
        return;
      } catch (err) {
        logger.error("Error assigning activity responsible person:", err);
        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{ type: "text", text: getFriendlyErrorMessage(err, "general") }]
        });
        return;
      }
    }

    if (isActivityCreateCmd && !isImage) {
      const authStatus = await checkEditorPermission(userId);
      const isExplicitCreateCmd = /^(?:新增活動|增加活動|新增行程|增加行程|發布活動|發佈活動|登錄活動|登記活動|建立活動|排入活動|活動登錄|活動登記|(?:\d{1,2}月(?:份)?)?(?:活動|行程|日程)(?:登錄|登記|排程|安排))/.test(userMessage.trim());
      if (!authStatus.isEditor) {
        if (isExplicitCreateCmd) {
          await replyOrPushMessage(client, {
            replyToken,
            userId,
            isPrivateChat,
            logger,
            messages: [{
              type: "text",
              text: "🔒 發布／登錄活動日程僅限已認證之幹部操作。\n請先於 1 對 1 私聊中輸入：\n幹部認證 專屬密碼 您的姓名（不用加中括號）"
            }]
          });
          return;
        }
      } else {
        try {
          const todayTaipei = getTaipeiDate();
          const [editorsDoc, memberSnap] = await Promise.all([
            db.collection("info").doc("editors").get().catch(() => null),
            db.collection("member").get().catch(() => null)
          ]);
          const editorsData = (editorsDoc && editorsDoc.exists) ? (editorsDoc.data() || {}) : {};
          const memberDocs = [];
          if (memberSnap && !memberSnap.empty) {
            memberSnap.forEach(doc => {
              const d = doc.data() || {};
              if (d.name) memberDocs.push({ id: doc.id, ...d });
            });
          }

          const activityPrompt = `
現在的台北時間是：${nowStr}（西元 ${todayTaipei.year} 年 ${todayTaipei.month} 月 ${todayTaipei.day} 日）
發話者是已認證幹部：「${authStatus.editorName || userName}」

請分析以下訊息，判斷幹部是否正在「登錄／發布一筆或多筆活動日期」（例如回覆每月 26 日活動籌備提醒，提供下個月的活動日期、名稱、地點或負責人）。

規則：
1. 若包含一筆或多筆活動排程（例如多行日期與活動名稱），請全部擷取進 events 陣列，isActivityCreate 設為 true。
   ⚠️ 若同一行出現多個日期省略月份（例如「12/4、12、24百淨靈」代表 12/4、12/12、12/24 三場，「12/13、30奉仕隊」代表 12/13、12/30 兩場），請務必拆分成多筆獨立的 event 物件，每筆的 date 僅填單一 YYYY-MM-DD（不可填多個日期）。
2. date 必須換算為 YYYY-MM-DD（若目前為 11~12 月而活動在 1~2 月，年份請推算為 ${todayTaipei.year + 1} 年；若訊息寫跨日如 12/5-12/6，date 填開始日 12/5 並在 desc 備註結束日）。
3. time 請換算為 24 小時制 HH:mm（若未提及時間填 null）。
4. category 僅能從 ["研修營隊", "青年座談", "自然農法", "特別集會"] 中選最貼切的一項。
5. 若發話者沒明確說負責人，responsiblePerson 填 null（不要亂猜）。
6. 如果這段話只是閒聊、提問或個人座談會心得紀錄，請將 isActivityCreate 設為 false、events 設為 []。

使用者訊息：
"${userMessage}"
`;

          const aiRes = await callGeminiSafe(genAI, activityPrompt, logger, ACTIVITY_CREATE_CONFIG);
          const parsed = parseGeminiJson(aiRes.text);

          if (parsed && parsed.isActivityCreate && Array.isArray(parsed.events) && parsed.events.length > 0) {
            const createdResults = [];
            for (let i = 0; i < parsed.events.length; i++) {
              const built = buildActivityEventRecord(parsed.events[i], {
                taipeiDate: todayTaipei,
                editorsData,
                memberDocs,
                index: i
              });
              if (!built) continue;

              const { eventRecord, resolvedLeaders } = built;
              await Promise.all([
                db.collection("activities_events").doc(eventRecord.id).set(eventRecord),
                db.collection("events").doc(eventRecord.id).set(eventRecord)
              ]);
              createdResults.push({ eventRecord, resolvedLeaders });
            }

            if (createdResults.length > 0) {
              let replyMsg = `🎉 已透過 LINE 成功登錄 ${createdResults.length} 場活動！\n\n`;
              createdResults.forEach(({ eventRecord, resolvedLeaders }, idx) => {
                const displayTime = eventRecord.startTime.replace("T", " ");
                const leaderDisplay = resolvedLeaders.length > 0
                  ? resolvedLeaders.map(l => l.isBound ? `✅ ${l.name} (已綁定 LINE)` : `⏳ ${l.name} (尚未綁定 LINE)`).join("、")
                  : "⚠️ 尚未指定負責人";
                replyMsg += `${idx + 1}. 【${eventRecord.category}】${eventRecord.title}\n`;
                replyMsg += `   📅 時間：${displayTime}\n`;
                replyMsg += `   📍 地點：${eventRecord.location}\n`;
                replyMsg += `   👤 負責人：${leaderDisplay}\n`;
                if (eventRecord.desc) {
                  replyMsg += `   📝 備註：${eventRecord.desc}\n`;
                }
                replyMsg += `\n`;
              });
              replyMsg += `🔔 系統將於活動前自動提醒已綁定 LINE 的負責人！\n💡 若尚未指定負責人，之後可隨時回覆「設定負責人 活動名稱 姓名」補上。\n🔗 查看與管理活動：\nhttps://shumei-2025.web.app/activities/events.html`;
              replyMsg = appendModelTag(replyMsg, aiRes.usedModel);

              await replyOrPushMessage(client, {
                replyToken,
                userId,
                isPrivateChat,
                logger,
                messages: [{ type: "text", text: replyMsg.trim() }]
              });
              return;
            }
          }

          // 若幹部明確輸入「登錄活動」但缺少必要日期或名稱，給予清楚格式範例
          if (isExplicitCreateCmd) {
            const hint = (parsed && parsed.reply)
              ? parsed.reply
              : "📅 請提供活動的「日期」與「名稱」，支援一次輸入多場喔！\n\n💡 範例：\n登錄活動\n12/5 10:00 2026全國種子交換會 客家公園 負責人松恩\n12/13 14:00 青年座談 台北會館 負責人惠雯";
            await replyOrPushMessage(client, {
              replyToken,
              userId,
              isPrivateChat,
              logger,
              messages: [{ type: "text", text: hint }]
            });
            return;
          }
        } catch (err) {
          logger.error("Error handling LINE activity creation:", err);
          await replyOrPushMessage(client, {
            replyToken,
            userId,
            isPrivateChat,
            logger,
            messages: [{ type: "text", text: getFriendlyErrorMessage(err, "general") }]
          });
          return;
        }
      }
    }

    // ==========================================
    // 功能二：淨靈口語打卡與統計查詢 (不記錄淨靈時間)
    // ==========================================
    if (isJyoreiKeyword) {
      const isJyoreiStats = /統計|幾次|總計|累積/.test(userMessage);

      // 2A. 查詢淨靈統計
      if (isJyoreiStats) {
        try {
          const snapshot = await db.collection("jyorei_logs").get();
          let grandTotal = 0;
          let totalBelievers = 0;
          let totalNonBelievers = 0;
          let myGrandTotal = 0;
          let myBelievers = 0;
          let myNonBelievers = 0;

          snapshot.forEach(doc => {
            const d = doc.data();
            const b = parseInt(d.totalBeliever ?? d.selfBeliever ?? 0) || 0;
            const nb = parseInt(d.totalNonBeliever ?? d.selfNonBeliever ?? 0) || 0;
            const g = parseInt(d.grandTotal ?? (b + nb)) || (b + nb);

            grandTotal += g;
            totalBelievers += b;
            totalNonBelievers += nb;

            if (d.reporter === userName || d.lineUserId === userId) {
              myGrandTotal += g;
              myBelievers += b;
              myNonBelievers += nb;
            }
          });

          let replyText = `✨【秀明淨靈實踐統計】✨\n\n`;
          replyText += `🌍 全會累積打卡：${snapshot.size} 筆\n`;
          replyText += `🙏 全會總人次：${grandTotal.toLocaleString()} 人次\n`;
          replyText += `   • 信徒：${totalBelievers.toLocaleString()} 人次\n`;
          replyText += `   • 未信徒：${totalNonBelievers.toLocaleString()} 人次\n\n`;
          replyText += `👤 您 (${userName}) 的實踐累積：\n`;
          replyText += `   • 總人次：${myGrandTotal.toLocaleString()} 人次\n`;
          replyText += `   • 信徒：${myBelievers.toLocaleString()} 人次\n`;
          replyText += `   • 未信徒：${myNonBelievers.toLocaleString()} 人次\n\n`;
          replyText += `🔗 查看全會即時打卡動態：\nhttps://shumei-2025.web.app/activities/jyorei.html`;

          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: replyText }]
          });
          return;
        } catch (err) {
          logger.error("Error fetching jyorei stats", err);
        }
      }

      // 2B. 自然語言登記淨靈打卡
      try {
        const jyoreiPrompt = `
現在的台北時間是：${nowStr}
目前發話者的名稱是：「${userName}」

請分析使用者的訊息，判斷是否為「淨靈打卡紀錄」。
注意：本系統「不需要」且「不記錄」淨靈時間/分鐘數，只記錄人數與次數（人次）。
使用者可能說：「今天淨靈2次信徒、1次未信徒」、「給小明淨靈」、「今天在家淨靈2次」。
如果使用者未特別指明信徒或未信徒，預設全數計為信徒人次 (believerCount)。

請以 JSON 格式回傳：
- isJyoreiLog (布林值：是否為淨靈打卡紀錄，若否則設為 false)
- believerCount (整數：信徒人次，預設0)
- nonBelieverCount (整數：未信徒人次，預設0)
- totalCount (整數：總人次，必須大於0)
- targetNames (字串陣列：淨靈對象名字，若無則為空陣列)
- date (字串：日期 YYYY-MM-DD，若有相對時間如今天/昨天請推算)
- reply (字串：若非打卡時的親切回應，否則 null)

使用者訊息：
"${userMessage}"
`;
        const aiResponse = await callGeminiSafe(genAI, jyoreiPrompt, logger, JYOREI_LOG_CONFIG);
        const rawText = aiResponse.text;
        const parsedData = parseGeminiJson(rawText);

        if (parsedData.isJyoreiLog && parsedData.totalCount > 0) {
          const logDate = parsedData.date || new Date().toISOString().split("T")[0];
          const bCount = parsedData.believerCount || 0;
          const nbCount = parsedData.nonBelieverCount || 0;
          const tCount = parsedData.totalCount || (bCount + nbCount);

          await db.collection("jyorei_logs").add({
            date: logDate,
            reporter: userName,
            lineUserId: userId,
            selfBeliever: bCount,
            selfNonBeliever: nbCount,
            selfTotal: tCount,
            totalBeliever: bCount,
            totalNonBeliever: nbCount,
            grandTotal: tCount,
            targetNames: parsedData.targetNames || [],
            source: "line",
            timestamp: admin.firestore.FieldValue.serverTimestamp()
          });

          const targetsStr = (parsedData.targetNames && parsedData.targetNames.length > 0) ? parsedData.targetNames.join("、") : "未特別註明";
          let replyText = `🙏 感謝您的誠心實踐！已成功記錄淨靈打卡！\n\n👤 實踐者：${userName}\n📅 日期：${logDate}\n✨ 本次淨靈：共 ${tCount} 人次\n   • 信徒：${bCount} 人次\n   • 未信徒：${nbCount} 人次\n🎯 淨靈對象：${targetsStr}\n\n🔗 查看全會即時打卡動態：\nhttps://shumei-2025.web.app/activities/jyorei.html`;
          replyText = appendModelTag(replyText, aiResponse.usedModel);

          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: replyText }]
          });
          return;
        } else if (parsedData.reply && (isPrivateChat || isTagged)) {
          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: appendModelTag(parsedData.reply, aiResponse.usedModel) }]
          });
          return;
        }
      } catch (err) {
        logger.error("Error processing jyorei log", err);
        if (replyToken && (isPrivateChat || isTagged)) {
          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: getFriendlyErrorMessage(err, "jyorei") }]
          }).catch(e => logger.error("Error sending error reply", e));
        }
        return;
      }
    }

    // ==========================================
    // 功能三：幹部專屬成員與靈線快查助理
    // ==========================================
    if (isLineageKeyword) {
      try {
        const queryPrompt = `
請分析以下使用者的詢問，判斷意圖為以下哪一種：
1. "contact_query": 詢問成員的電話、市話、手機或通訊地址 (例如："查 官泰佑 電話"、"查 豔良 住址"、"小明電話")
2. "downline_query": 詢問某成員的下線、他介紹了誰入信 (例如："小明的下線有誰"、"美美介紹了誰"、"誰是泰佑介紹的")
3. "lineage_query": 詢問成員的介紹人、世話人、組長、組別或基本靈線脈絡 (例如："小明的介紹人是誰"、"誰是陳小華的世話人"、"美美所屬組別")
4. "other": 非以上查詢

請以 JSON 格式回傳：
- intent (字串："contact_query" | "downline_query" | "lineage_query" | "other")
- targetMemberName (字串：欲查詢的成員姓名，若未提及則為 null)

使用者訊息：
"${userMessage}"
`;
        const aiResponse = await callGeminiSafe(genAI, queryPrompt, logger, LINEAGE_QUERY_CONFIG);
        const rawText = aiResponse.text;
        const parsedQuery = parseGeminiJson(rawText);

        if (parsedQuery.intent !== "other" && parsedQuery.targetMemberName) {
          const targetName = parsedQuery.targetMemberName.trim();

          // 隱私與幹部權限防護規則：
          // 1. 群組中禁止公開回覆電話與地址
          // 2. 1對1私聊必須通過「幹部認證」在 [info/editors] 名單內才可查詢
          if (parsedQuery.intent === "contact_query") {
            if (!isPrivateChat) {
              await client.replyMessage({
                replyToken,
                messages: [{ type: "text", text: `🔒 為保護個人隱私，查詢「${targetName}」的電話與通訊地址，請在 1 對 1 私聊向我查詢喔！` }]
              });
              return;
            }
            const authStatus = await checkEditorPermission(userId);
            if (!authStatus.isEditor) {
              await client.replyMessage({
                replyToken,
                messages: [{
                  type: "text",
                  text: "🔒 權限不足：成員電話與地址僅限「已認證幹部」查詢。\n\n若您是幹部，請先在 1 對 1 私聊輸入指令完成認證：\n幹部認證 專屬密碼 您的姓名（不用加中括號）\n\n※ 認證密碼請洽青年部負責幹部。"
                }]
              });
              return;
            }
          }

          // 查詢 Firestore member
          const memberSnapshot = await db.collection("member").get();
          let matchedMember = null;
          let downlines = [];

          memberSnapshot.forEach(doc => {
            const data = doc.data();
            const name = (data.name || "").trim();
            if (name === targetName || name.includes(targetName) || targetName.includes(name)) {
              if (!matchedMember) matchedMember = { id: doc.id, ...data };
            }

            // 檢查下線 (guide 陣列中是否包含 targetName)
            if (data.guide && Array.isArray(data.guide)) {
              if (data.guide.some(g => g && (g.includes(targetName) || targetName.includes(g)))) {
                downlines.push(name || doc.id);
              }
            }
          });

          // 3A. 聯絡資訊查詢 (僅在 1 對 1 私聊)
          if (parsedQuery.intent === "contact_query") {
            if (!matchedMember) {
              await client.replyMessage({
                replyToken,
                messages: [{ type: "text", text: appendModelTag(`查無成員「${targetName}」的聯絡資訊。\n可至青年部名冊查詢：https://shumei-2025.web.app/youth/admin.html`, aiResponse.usedModel) }]
              });
              return;
            }

            const phone = matchedMember.phone || "未提供";
            const tel = matchedMember.tel || "未提供";
            const adress = matchedMember.adress || "未提供";
            const replyText = appendModelTag(`👤【${matchedMember.name}】聯絡資訊：\n\n📱 行動電話：${phone}\n☎️ 市內電話：${tel}\n🏠 通訊地址：${adress}\n\n🔗 查看名冊：\nhttps://shumei-2025.web.app/youth/admin.html?q=${encodeURIComponent(matchedMember.name)}`, aiResponse.usedModel);

            await client.replyMessage({
              replyToken,
              messages: [{ type: "text", text: replyText }]
            });
            return;
          }

          // 3B. 查詢下線名單
          if (parsedQuery.intent === "downline_query") {
            let replyText = `🌱【${targetName}】介紹入信的下線名單：\n\n`;
            if (downlines.length === 0) {
              replyText += `目前系統中尚無由 ${targetName} 擔任介紹人的成員紀錄。`;
            } else {
              replyText += downlines.map((m, i) => `${i + 1}. ${m}`).join("\n");
              replyText += `\n\n共計 ${downlines.length} 位成員。`;
            }
            replyText += `\n\n🔗 查看完整靈線圖：\nhttps://shumei-2025.web.app/youth/lineage.html`;
            replyText = appendModelTag(replyText, aiResponse.usedModel);

            await client.replyMessage({
              replyToken,
              messages: [{ type: "text", text: replyText }]
            });
            return;
          }

          // 3C. 查詢介紹人 / 世話人 / 靈線脈絡
          if (parsedQuery.intent === "lineage_query") {
            if (!matchedMember) {
              await client.replyMessage({
                replyToken,
                messages: [{ type: "text", text: appendModelTag(`查無成員「${targetName}」的靈線資料。\n可至青年部名冊查詢：https://shumei-2025.web.app/youth/admin.html`, aiResponse.usedModel) }]
              });
              return;
            }

            const guideStr = (matchedMember.guide && matchedMember.guide.length > 0) ? matchedMember.guide.filter(Boolean).join("、") : "無";
            const sewajinStr = matchedMember.sewajin || "無";
            const leaderStr = matchedMember.leader || "未分組";
            const partStr = matchedMember.part || "青年部";

            const replyText = appendModelTag(`🌿【${matchedMember.name}】靈線與成員資訊：\n\n🤝 介紹人：${guideStr}\n🌾 世話人：${sewajinStr}\n🚩 所屬組長：${leaderStr}\n🏛️ 所屬部門：${partStr}\n📅 入信編號：${matchedMember.id.split('A')[0]}\n\n🔗 查看 3D 靈線關係網絡：\nhttps://shumei-2025.web.app/youth/lineage.html`, aiResponse.usedModel);

            await client.replyMessage({
              replyToken,
              messages: [{ type: "text", text: replyText }]
            });
            return;
          }
        }
      } catch (err) {
        logger.error("Error processing lineage query", err);
        if (replyToken && (isPrivateChat || isTagged)) {
          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: getFriendlyErrorMessage(err, "lineage") }]
          }).catch(e => logger.error("Error sending error reply", e));
        }
        return;
      }
    }

    // ==========================================
    // 功能四：座談會名單與日程查詢 (支援「本月座談會」、「座談會」等)
    // ==========================================
    const isSeminarQuery = /^(?:座談會|座談|查詢座談會|查詢座談)$/.test(userMessage.trim()) ||
      /座談.*(?:本月|當月|這個?月|上個?月|下個?月|\d{1,2}月|名單|列表|紀錄|日程|行程|有哪些|總結)/.test(userMessage.trim()) ||
      /(?:本月|當月|這個?月|上個?月|下個?月|\d{1,2}月).*座談/.test(userMessage.trim()) ||
      /座談.*統計/.test(userMessage.trim());

    if (isSeminarQuery) {
      try {
        const snapshot = await db.collection("seminars").get();
        const seminars = [];
        
        // 取得台北時間的當月
        const now = new Date();
        const tzOffset = 8 * 60; // 台北時區 +8
        const localNow = new Date(now.getTime() + tzOffset * 60 * 1000);
        let targetYear = localNow.getUTCFullYear();
        let targetMonth = localNow.getUTCMonth() + 1;

        if (userMessage.includes("上個月") || userMessage.includes("上月")) {
          targetMonth -= 1;
          if (targetMonth === 0) {
            targetMonth = 12;
            targetYear -= 1;
          }
        } else {
          const monthMatch = userMessage.match(/(\d{1,2})月/);
          if (monthMatch) {
            let m = parseInt(monthMatch[1]);
            if (m >= 1 && m <= 12) {
              targetMonth = m;
              if (targetMonth > localNow.getUTCMonth() + 1) {
                targetYear -= 1;
              }
            }
          }
        }

        snapshot.forEach(doc => {
          const data = doc.data();
          if (data.date) {
            let y, m, d;
            let match = data.date.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
            if (match) {
              y = parseInt(match[1]);
              m = parseInt(match[2]);
              d = parseInt(match[3]);
            } else {
              const pd = new Date(data.date);
              if (!isNaN(pd.getTime())) {
                y = pd.getFullYear();
                m = pd.getMonth() + 1;
                d = pd.getDate();
              }
            }
            if (y === targetYear && m === targetMonth) {
              seminars.push({ ...data, m, d });
            }
          }
        });

        if (seminars.length === 0) {
          await client.replyMessage({
            replyToken: replyToken,
            messages: [{ type: "text", text: `🍑【桃子座談會】\n\n${targetMonth}月目前尚無座談會登記紀錄喔！\n可至網站查看完整歷史紀錄：\nhttps://shumei-2025.web.app/youth/seminar.html` }],
          });
          return;
        }

        // 排序日期
        seminars.sort((a, b) => a.d - b.d);

        const grouped = {};
        seminars.forEach(sem => {
          const dateKey = sem.m + "/" + sem.d;
          if (!grouped[dateKey]) grouped[dateKey] = [];
          grouped[dateKey].push(sem);
        });

        let replyText = `🍑【桃子座談會 ${targetMonth}月】\n\n`;
        let count = 1;
        
        for (const dateKey of Object.keys(grouped)) {
          replyText += "🔺" + dateKey + "\n";
          grouped[dateKey].forEach(sem => {
            let attendeesStr = "";
            const cleanedSemAttendees = cleanSeminarOptionalField(sem.attendees);
            if (cleanedSemAttendees) {
              let cleanedAttendees = cleanedSemAttendees.replace(/[,，\s]+/g, "、").replace(/^、|、$/g, "");
              attendeesStr = "（" + cleanedAttendees + "）";
            }
            replyText += count + "." + sem.memberName + attendeesStr + "\n";
            count++;
          });
          replyText += "\n";
        }

        replyText += `🔗 查看座談會詳細紀錄：\nhttps://shumei-2025.web.app/youth/seminar.html`;

        await client.replyMessage({
          replyToken: replyToken,
          messages: [{ type: "text", text: replyText.trim() }],
        });
        return;
      } catch (err) {
        logger.error("Error fetching seminar stats", err);
      }
    }

    // ==========================================
    // 功能四點五：近期活動與活動負責人快查
    // ==========================================
    if (isActivityCmd) {
      try {
        const [eventsList, editorsDoc] = await Promise.all([
          getAllEventsFromDatabase(db, logger),
          db.collection("info").doc("editors").get().catch(() => null)
        ]);

        const editorsData = editorsDoc && editorsDoc.exists ? editorsDoc.data() : {};
        const editorsMap = editorsData.editors || {};
        const todayTaipei = todayTaipeiForRouting;
        const isMonthMode = activityQueryIntent.mode === "month" && activityQueryIntent.targetYear && activityQueryIntent.targetMonth;

        // 依月份查詢或篩選從今天開始未來的活動 (包含今天)
        const matchedEvents = [];
        for (const item of eventsList) {
          const evt = item.data;
          const parsed = parseEventDateTime(evt);
          if (!parsed) continue;
          const diffDays = getDaysUntilEvent(parsed, todayTaipei);
          const include = isMonthMode
            ? (parsed.y === activityQueryIntent.targetYear && parsed.m === activityQueryIntent.targetMonth)
            : (diffDays >= 0);
          if (include) {
            const leaders = extractResponsiblePersons(evt);
            const leaderStatuses = leaders.map(name => {
              const match = matchEditorLineUser(name, editorsMap, editorsData.lineUserIdToName);
              return match.isBound ? `✅ ${name} (已綁定 LINE)` : `⏳ ${name} (尚未綁定 LINE)`;
            });

            matchedEvents.push({
              title: evt.title || "未命名活動",
              category: evt.category || "活動",
              location: evt.location || "神慈秀明會",
              displayDate: parsed.displayStr,
              dayNum: parsed.d,
              diffDays,
              registeredCount: evt.registeredCount || 0,
              leadersStr: leaderStatuses.length > 0 ? leaderStatuses.join("、") : "⚠️ 尚未指定負責人"
            });
          }
        }

        // 依日期先後排序
        if (isMonthMode) {
          matchedEvents.sort((a, b) => (a.dayNum - b.dayNum) || a.displayDate.localeCompare(b.displayDate));
        } else {
          matchedEvents.sort((a, b) => a.diffDays - b.diffDays);
        }

        if (matchedEvents.length === 0) {
          const emptyText = isMonthMode
            ? `📅【秀明 ${activityQueryIntent.targetYear}年${activityQueryIntent.targetMonth}月 活動日程】\n\n${activityQueryIntent.targetMonth}月目前尚無公開活動排程。\n可至活動系統發布新活動並指定負責人：\nhttps://shumei-2025.web.app/activities/events.html`
            : `📅【秀明近期活動日程】\n\n目前系統中尚無近期公開活動排程。\n可至活動系統發布新活動並指定負責人：\nhttps://shumei-2025.web.app/activities/events.html`;
          await replyOrPushMessage(client, {
            replyToken,
            userId,
            isPrivateChat,
            logger,
            messages: [{ type: "text", text: emptyText }]
          });
          return;
        }

        let replyLines = isMonthMode
          ? `📅【秀明 ${activityQueryIntent.targetYear}年${activityQueryIntent.targetMonth}月 活動與負責人日程表】\n\n`
          : `📅【秀明近期活動與負責人日程表】\n\n`;
        const displayList = isMonthMode ? matchedEvents : matchedEvents.slice(0, 8);
        displayList.forEach((act, idx) => {
          let timingTag;
          if (act.diffDays < 0) {
            timingTag = "(已結束)";
          } else if (act.diffDays === 0) {
            timingTag = "🔥【今天】";
          } else if (act.diffDays === 1) {
            timingTag = "⚡【明天】";
          } else if (act.diffDays === 2) {
            timingTag = "⏳【後天】";
          } else {
            timingTag = `(${act.diffDays}天後)`;
          }
          replyLines += `${idx + 1}. ${act.title} ${timingTag}\n`;
          replyLines += `   📅 時間：${act.displayDate}\n`;
          replyLines += `   📍 地點：${act.location}\n`;
          replyLines += `   👤 負責人：${act.leadersStr}\n`;
          replyLines += `   👥 報名：${act.registeredCount} 人\n\n`;
        });

        replyLines += `🔗 查看完整活動清單或發布新活動：\nhttps://shumei-2025.web.app/activities/events.html`;

        await replyOrPushMessage(client, {
          replyToken,
          userId,
          isPrivateChat,
          logger,
          messages: [{ type: "text", text: replyLines.trim() }]
        });
        return;
      } catch (err) {
        logger.error("Error handling activity query command:", err);
      }
    }

    // ==========================================
    // 功能五：座談會登記與一般問答 (優先將 LINE 暱稱解析為資料庫對應人名)
    // ==========================================
    try {
      const [editorsDoc, memberSnap] = await Promise.all([
        db.collection("info").doc("editors").get().catch(() => null),
        db.collection("member").get().catch(() => null)
      ]);
      const editorsData = (editorsDoc && editorsDoc.exists) ? (editorsDoc.data() || {}) : {};
      const memberDocs = [];
      if (memberSnap && !memberSnap.empty) {
        memberSnap.forEach(doc => {
          const d = doc.data() || {};
          if (d.name) {
            memberDocs.push({ id: doc.id, ...d });
          }
        });
      }
      const speakerInfo = resolveLineSpeakerName(userId, userName, editorsData, memberDocs);
      const speakerDbName = speakerInfo.resolvedName || userName;
      logger.info(`[NameResolver] Speaker "${userName}" (${userId || "unknown"}) -> "${speakerDbName}" via ${speakerInfo.matchedSource}`);

      const prompt = `
現在的台北時間是：${nowStr}
目前發話者在資料庫對應的姓名是：「${speakerDbName}」（LINE 暱稱為：「${userName}」）

請分析以下使用者的訊息，判斷是否為「單筆座談會報名/登記」，或是一般的疑問/閒聊。
只要使用者提到「進行座談」、「跟...座談」、「開會」、「見面」且包含人名與時間地點，就請視為座談會登記 (isRegistration: true)。

⚠️ 重要排除與回覆規則：
1. 如果訊息內容屬於「統計列表」、「總覽簡報」、「名單整理」、「座談會行程總結」（例如含有多個日期如 🔺8/21、8/22、或多位成員的整理列表），請務必將 \`isRegistration\` 設為 \`false\`！
2. 如果無法確定或無法擷取出明確的「成員姓名 (memberName)」或「日期 (date)」，請務必將 \`isRegistration\` 設為 \`false\`！
3. 如果使用者是在「詢問問題」（例如：「誰有超過100件」、「請問...」等非登記內容）：
   - 如果詢問的是秀明小助理目前尚未支援的新功能（例如蔬菜訂購、請假表單、尚未開放的專屬資料等），請在 \`reply\` 欄位親切回答小助理目前尚無此功能，並貼心引導：「💡 若您希望小助理增加此項功能，可直接回覆『建議：想要新增...』，小助理會為您記錄並交給幹部評估喔！」
   - 如果是一般問答、聖業疑問或閒聊，請在 \`reply\` 欄位給出親切簡短的回覆。

如果訊息中有提到相對時間（例如：今天、明天、後天、下週一等），請務必根據上方提供的「現在的台北時間」自動推算，並將 \`date\` 轉換成絕對的日期格式（例如：YYYY/MM/DD 或 YYYY-MM-DD）。
如果訊息內容有提到「我」或發話者自己，請將「我」自動對應並統一替換成發話者在資料庫的姓名（${speakerDbName}），並在擷取成員名單、對象者或參加者時，優先使用資料庫真實姓名而非 LINE 暱稱。

請以 JSON 格式回傳，必須包含以下欄位：
- isRegistration (布林值：是否為單筆座談會報名/登記，若否則設為 false)
- date (字串：日期，若無則為 null)
- time (字串：時間，若無則為 null)
- location (字串：地點，若無則為 null)
- memberName (字串：對象者/主要會談的青年成員姓名，若無則為 null)
- feelings (字串：當下的感受或內容，若無則為 null)
- goals (字串：信仰提升的目標或討論重點，若無則為 null)
- attendees (字串：其他參加者名單，若無則為 null)
- reply (字串：若非登記且使用者在提問時的回應內容；若是群組一般閒聊則為 null)

若完全無關座談或為列表統計，isRegistration 請設為 false。
請直接回傳 JSON 字串，不要包含任何 Markdown 標記（例如 \`\`\`json 等）。

使用者訊息：
"${userMessage}"
`;
      
      const aiResponse = await callGeminiSafe(genAI, prompt, logger, SEMINAR_PARSE_CONFIG);

      let parsedData;
      try {
        const text = aiResponse.text;
        parsedData = parseGeminiJson(text);
      } catch (e) {
        logger.error("Failed to parse Gemini response as JSON", e);
        if (!isPrivateChat && !isTagged) return;
        throw new Error("AI 解析失敗");
      }

      let replyText = "";
      let replyMessages = null;

      const hasMember = parsedData.memberName && parsedData.memberName !== "未提供" && parsedData.memberName !== "null";
      const hasDate = parsedData.date && parsedData.date !== "未提供" && parsedData.date !== "null";
      const isValidRegistration = parsedData.isRegistration && hasMember && hasDate;

      if (isValidRegistration) {
        const finalMemberName = normalizeSeminarNameField(
          parsedData.memberName,
          userName,
          speakerDbName,
          editorsData,
          memberDocs,
          false
        );
        const finalAttendees = normalizeSeminarNameField(
          parsedData.attendees || "無",
          userName,
          speakerDbName,
          editorsData,
          memberDocs,
          true
        );
        const matchedTargetDoc = memberDocs.find(m => m.name && m.name.trim() === finalMemberName);

        const seminarPayload = {
          userId: userId,
          source: "line",
          reporterName: speakerDbName,
          lineDisplayName: userName,
          memberName: finalMemberName,
          date: parsedData.date,
          time: cleanSeminarOptionalField(parsedData.time),
          location: cleanSeminarOptionalField(parsedData.location),
          feelings: cleanSeminarOptionalField(parsedData.feelings),
          goals: cleanSeminarOptionalField(parsedData.goals),
          attendees: cleanSeminarOptionalField(finalAttendees),
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        };
        if (matchedTargetDoc && matchedTargetDoc.id) {
          seminarPayload.memberId = matchedTargetDoc.id;
        }

        const registrationRef = db.collection("seminars").doc();
        await registrationRef.set(seminarPayload);

        const webUrl = "https://shumei-2025.web.app/youth/seminar.html?q=" + encodeURIComponent(finalMemberName);

        replyMessages = [buildSeminarRegistrationFlexMessage({
          memberName: finalMemberName,
          date: parsedData.date,
          time: seminarPayload.time,
          location: seminarPayload.location,
          feelings: seminarPayload.feelings,
          goals: seminarPayload.goals,
          attendees: seminarPayload.attendees,
          webUrl,
          usedModel: aiResponse.usedModel
        })];
      } else {
        if (parsedData.reply && (isPrivateChat || isTagged)) {
          replyText = parsedData.reply;
        } else if (isPrivateChat || isTagged) {
          replyText = "您好！我是秀明青年小助理～\n您可以透過我完成以下功能：\n1. 📅 查詢「近期活動」與「活動負責人」\n2. 📷 拍照上傳「入信願書」自動建檔\n3. 🙏 傳送「今天淨靈2次信徒」登記淨靈人次或「淨靈統計」\n4. 🌿 詢問成員靈線、介紹人或私訊查詢電話地址\n5. 🍑 紀錄座談會或查詢「本月座談會」！\n\n💡 若您希望小助理增加新功能，歡迎隨時回覆「建議：想要新增...」，小助理會為您記錄並列入升級評估清單喔！";
        }
      }

      if (replyMessages) {
        await client.replyMessage({
          replyToken: replyToken,
          messages: replyMessages,
        });
      } else if (replyText !== "") {
        replyText = appendModelTag(replyText, aiResponse.usedModel);
        await client.replyMessage({
          replyToken: replyToken,
          messages: [{ type: "text", text: replyText }],
        });
      }

    } catch (error) {
      logger.error("Error processing event", error);
      if (replyToken && (isPrivateChat || isTagged)) {
        await client.replyMessage({
          replyToken: replyToken,
          messages: [{ type: "text", text: getFriendlyErrorMessage(error, "seminar") }],
        }).catch(e => logger.error("Error sending error reply", e));
      }
    }
  }
);

// ==========================================
// 6. 排程功能：每個月 26 日活動規劃與設定負責人提醒 (Monthly Planning Reminder)
// ==========================================
exports.monthlyActivityPlanningReminder = onSchedule(
  {
    schedule: "0 9 26 * *",
    timeZone: "Asia/Taipei",
    region: "asia-east1",
    secrets: [lineChannelSecret, lineChannelAccessToken]
  },
  async (event) => {
    logger.info("Executing monthlyActivityPlanningReminder on the 26th at 09:00 Taipei time...");
    let client = null;
    try {
      client = new messagingApi.MessagingApiClient({
        channelAccessToken: lineChannelAccessToken.value()
      });
    } catch (e) {
      logger.error("Failed to initialize LINE client with secret for monthly reminder:", e);
      return;
    }

    try {
      const summary = await sendMonthlyPlanningReminder({
        db,
        client,
        dryRun: false,
        logger
      });
      logger.info("monthlyActivityPlanningReminder completed successfully:", summary);
    } catch (err) {
      logger.error("Error executing monthlyActivityPlanningReminder:", err);
    }
  }
);

// ==========================================
// 7. 排程功能：每日活動到期自動跳出通知提醒負責人 (Upcoming Activity Notification)
// ==========================================
exports.dailyActivityReminder = onSchedule(
  {
    schedule: "30 8 * * *",
    timeZone: "Asia/Taipei",
    region: "asia-east1",
    secrets: [lineChannelSecret, lineChannelAccessToken]
  },
  async (event) => {
    logger.info("Executing dailyActivityReminder daily at 08:30 Taipei time...");
    let client = null;
    try {
      client = new messagingApi.MessagingApiClient({
        channelAccessToken: lineChannelAccessToken.value()
      });
    } catch (e) {
      logger.error("Failed to initialize LINE client with secret for daily reminder:", e);
      return;
    }

    try {
      const summary = await sendUpcomingActivityReminders({
        db,
        client,
        dryRun: false,
        logger
      });
      logger.info("dailyActivityReminder completed successfully:", summary);
    } catch (err) {
      logger.error("Error executing dailyActivityReminder:", err);
    }
  }
);

// ==========================================
// 8. 測試與手動觸發端點：活動通知測試與驗證 (HTTP Test Trigger)
// ==========================================
exports.testActivityNotifications = onRequest(
  {
    region: "asia-east1",
    secrets: [lineChannelSecret, lineChannelAccessToken]
  },
  async (req, res) => {
    // 身分驗證：僅允許具備 editable 權限之幹部或已驗證管理員呼叫
    const authHeader = req.headers.authorization || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!idToken) {
      res.status(401).json({ success: false, error: "Unauthorized: missing Bearer token" });
      return;
    }

    let decoded = null;
    try {
      decoded = await admin.auth().verifyIdToken(idToken);
    } catch (authErr) {
      logger.warn("testActivityNotifications rejected invalid token:", authErr.message || authErr);
      res.status(401).json({ success: false, error: "Unauthorized: invalid token" });
      return;
    }

    const adminsDoc = await db.collection("info").doc("admins").get().catch(() => null);
    const adminsEmails = (adminsDoc && adminsDoc.exists && Array.isArray(adminsDoc.data().emails))
      ? adminsDoc.data().emails.map((e) => normalizeEmail(e)).filter(Boolean)
      : [];
    const emailLower = decoded.email ? normalizeEmail(decoded.email) : "";
    const isAuthorized = (decoded.cadre === true && decoded.canEdit === true)
      || (emailLower && decoded.email_verified === true && adminsEmails.includes(emailLower));

    if (!isAuthorized) {
      res.status(403).json({ success: false, error: "Forbidden: requires authorized editable admin" });
      return;
    }

    // 支援 GET 與 POST 參數
    const params = req.method === "POST" ? req.body : req.query;
    const type = params.type || "all";
    const forceDate = params.forceDate || null;
    // 安全防護：預設為 dryRun=true，除非明確認證 dryRun=false
    const isDryRun = params.dryRun === "false" || params.dryRun === false ? false : true;

    logger.info(`testActivityNotifications invoked. type=${type}, dryRun=${isDryRun}, forceDate=${forceDate}`);

    let client = null;
    try {
      client = new messagingApi.MessagingApiClient({
        channelAccessToken: lineChannelAccessToken.value()
      });
    } catch (e) {
      logger.warn("Could not retrieve lineChannelAccessToken from secret manager:", e.message || e);
      client = new messagingApi.MessagingApiClient({
        channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN || "dummy-token-for-dry-run"
      });
    }

    const executionResults = {};
    try {
      if (type === "monthly" || type === "monthly_planning") {
        executionResults.monthly = await sendMonthlyPlanningReminder({
          db,
          client,
          dryRun: isDryRun,
          forceDate,
          logger
        });
      } else if (type === "daily" || type === "upcoming_activities") {
        executionResults.upcoming = await sendUpcomingActivityReminders({
          db,
          client,
          dryRun: isDryRun,
          forceDate,
          logger
        });
      } else {
        // 預設執行兩者
        executionResults.monthly = await sendMonthlyPlanningReminder({
          db,
          client,
          dryRun: isDryRun,
          forceDate,
          logger
        });
        executionResults.upcoming = await sendUpcomingActivityReminders({
          db,
          client,
          dryRun: isDryRun,
          forceDate,
          logger
        });
      }

      res.status(200).json({
        success: true,
        dryRun: isDryRun,
        message: isDryRun ? "Simulation completed successfully (dryRun=true, no actual LINE push sent)" : "Notifications sent successfully via LINE",
        results: executionResults
      });
    } catch (err) {
      logger.error("Error in testActivityNotifications:", err);
      res.status(500).json({
        success: false,
        error: err.message || String(err)
      });
    }
  }
);

// ==========================================
// 9. 幹部 Google 帳號首次綁定端點 (方案 A+B)
// ==========================================
exports.bindCadreGoogle = onRequest(
  { region: "asia-east1", cors: true },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }

    try {
      const authHeader = req.headers.authorization || "";
      const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!idToken) {
        res.status(401).json({ ok: false, error: "缺少身分驗證憑證" });
        return;
      }

      const decoded = await admin.auth().verifyIdToken(idToken);
      const email = (decoded.email || "").trim().toLowerCase();
      if (!email) {
        res.status(400).json({ ok: false, error: "請使用包含 Email 之 Google 帳號登入" });
        return;
      }
      if (decoded.email_verified !== true) {
        res.status(403).json({ ok: false, error: "Google 帳號 Email 尚未通過驗證，無法進行幹部綁定" });
        return;
      }

      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const password = String(body.password || "").trim();
      const inputName = String(body.name || decoded.name || "").trim();

      if (!password || !inputName) {
        res.status(400).json({ ok: false, error: "請完整輸入幹部認證密碼與您的姓名" });
        return;
      }

      const [setDoc, youthDoc, editorsDoc, adminsDoc] = await Promise.all([
        db.collection("info").doc("set").get(),
        db.collection("info").doc("youth").get().catch(() => null),
        db.collection("info").doc("editors").get().catch(() => null),
        db.collection("info").doc("admins").get().catch(() => null)
      ]);

      const validPass = (setDoc.exists && setDoc.data().pass) ? String(setDoc.data().pass).trim() : "";
      if (!validPass) {
        logger.error("Missing info/set.pass configuration in bindCadreGoogle");
        res.status(500).json({ ok: false, error: "系統尚未設定幹部認證密碼，請聯絡管理員" });
        return;
      }
      if (!timingSafePasswordEqual(password, validPass)) {
        res.status(403).json({ ok: false, error: "幹部密碼錯誤，請重新確認" });
        return;
      }

      const youthLeaders = (youthDoc && youthDoc.exists && Array.isArray(youthDoc.data().leader))
        ? youthDoc.data().leader
        : [];
      const existingEditorsData = (editorsDoc && editorsDoc.exists) ? (editorsDoc.data() || {}) : {};
      const existingAdminsData = (adminsDoc && adminsDoc.exists) ? (adminsDoc.data() || {}) : {};
      const nowStr = new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });

      const binding = resolveCadreBinding(existingEditorsData, existingAdminsData, youthLeaders, {
        email,
        uid: decoded.uid,
        inputName,
        nowStr
      });

      await Promise.all([
        db.collection("info").doc("editors").set({
          editorList: binding.editorList,
          editors: binding.editorsMap,
          lineUserIdToName: binding.lineUserIdToName,
          emailToName: binding.emailToName,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true }),
        db.collection("info").doc("admins").set({
          emails: binding.adminsEmails,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true }),
        admin.auth().setCustomUserClaims(decoded.uid, {
          cadre: true,
          canEdit: binding.canEdit
        })
      ]);

      res.status(200).json({
        ok: true,
        name: binding.finalNameKey,
        canEdit: binding.canEdit,
        email: binding.email
      });
    } catch (err) {
      if (err && (err.statusCode === 409 || err.code === "ALREADY_BOUND")) {
        res.status(409).json({ ok: false, error: err.message });
        return;
      }
      logger.error("Error in bindCadreGoogle:", err);
      res.status(500).json({ ok: false, error: err.message || "綁定失敗" });
    }
  }
);

// ==========================================
// 10. 幹部密碼登入驗證並簽發 Custom Token (供 LINE 瀏覽器與跨裝置密碼登入)
// ==========================================
exports.verifyCadrePassword = onRequest(
  { region: "asia-east1", cors: true },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }

    try {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const password = String(body.password || "").trim();
      if (!password) {
        res.status(400).json({ ok: false, error: "請輸入幹部管理密碼" });
        return;
      }

      const setDoc = await db.collection("info").doc("set").get();
      const validPass = (setDoc.exists && setDoc.data().pass) ? String(setDoc.data().pass).trim() : "";

      if (!validPass) {
        logger.error("Missing info/set.pass configuration in verifyCadrePassword");
        res.status(500).json({ ok: false, error: "系統尚未設定幹部認證密碼，請聯絡管理員" });
        return;
      }

      if (!timingSafePasswordEqual(password, validPass)) {
        res.status(403).json({ ok: false, error: "密碼錯誤，請重新確認後再試" });
        return;
      }

      const uid = "cadre_pwd_" + crypto.randomBytes(6).toString("hex");
      const customToken = await admin.auth().createCustomToken(uid, {
        cadre: true,
        canEdit: true
      });

      res.status(200).json({
        ok: true,
        customToken,
        canEdit: true
      });
    } catch (err) {
      logger.error("Error in verifyCadrePassword:", err);
      res.status(500).json({ ok: false, error: err.message || "驗證失敗" });
    }
  }
);

// ==========================================
// 11. 自然農法與種子交換會獨立工作人員驗證並簽發 Custom Token
// ==========================================
exports.verifyFarmStaffPassword = onRequest(
  { region: "asia-east1", cors: true },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }

    try {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const password = String(body.password || "").trim();
      if (!password) {
        res.status(400).json({ ok: false, error: "請輸入工作人員專屬密碼" });
        return;
      }

      const farmAuthDoc = await db.collection("info").doc("farm_auth").get().catch(() => null);
      const validPass = (farmAuthDoc && farmAuthDoc.exists && farmAuthDoc.data().pass)
        ? String(farmAuthDoc.data().pass).trim()
        : "";

      if (!validPass) {
        logger.error("Missing info/farm_auth.pass configuration in verifyFarmStaffPassword");
        res.status(500).json({ ok: false, error: "系統尚未設定工作人員密碼，請聯絡管理員設定 info/farm_auth" });
        return;
      }

      if (!timingSafePasswordEqual(password, validPass)) {
        res.status(403).json({ ok: false, error: "工作人員密碼錯誤，請重新確認" });
        return;
      }

      const uid = "farm_staff_" + crypto.randomBytes(6).toString("hex");
      const customToken = await admin.auth().createCustomToken(uid, {
        farmStaff: true
      });

      res.status(200).json({
        ok: true,
        customToken
      });
    } catch (err) {
      logger.error("Error in verifyFarmStaffPassword:", err);
      res.status(500).json({ ok: false, error: err.message || "驗證失敗" });
    }
  }
);

// ==========================================
// 12. 自動同步零個資公開名冊 `info/member_directory`
// ==========================================
exports.syncPublicMemberDirectory = onDocumentWritten(
  { document: "member/{docId}", region: "asia-east1" },
  async () => {
    try {
      const count = await rebuildMemberDirectory(db);
      logger.info(`[MemberDirectory] Synced ${count} PII-free member records to info/member_directory`);
    } catch (err) {
      logger.error("[MemberDirectory] Failed to sync public member directory:", err);
    }
  }
);

// ==========================================
// 13. 秀明種子交換會安全後端 API（報到查驗 / 名冊查詢 / 集點卡核額 / 領取確認 / 序號 / 批次上傳 / 雙清單 / AI 拍照辨識）
// ==========================================
const seedExchangeEndpoints = createSeedExchangeEndpoints({ db, onRequest, logger, geminiApiKey });
exports.verifySeedProvider = seedExchangeEndpoints.verifySeedProvider;
exports.searchSeedProviders = seedExchangeEndpoints.searchSeedProviders;
exports.grantParticipantQuota = seedExchangeEndpoints.grantParticipantQuota;
exports.confirmSeedClaims = seedExchangeEndpoints.confirmSeedClaims;
exports.getNextSeedSeq = seedExchangeEndpoints.getNextSeedSeq;
exports.batchUploadSeeds = seedExchangeEndpoints.batchUploadSeeds;
exports.getMySeedHistory = seedExchangeEndpoints.getMySeedHistory;
exports.recognizeSeedPhoto = seedExchangeEndpoints.recognizeSeedPhoto;

// ==========================================
// 14. 每日 08:00 台北時間自動同步 Google 共享行事曆「秀明(值宿值班表)」並推播個人值班提醒
// ==========================================
exports.dailyDutyCalendarSync = onSchedule(
  {
    schedule: "0 8 * * *",
    timeZone: "Asia/Taipei",
    region: "asia-east1",
    secrets: [lineChannelAccessToken]
  },
  async () => {
    logger.info("Executing dailyDutyCalendarSync daily at 08:00 Taipei time...");
    try {
      const syncRes = await syncDutyCalendarToFirestore({ db, logger });
      logger.info("[DutySync] Daily sync completed:", {
        dutyShiftsCount: syncRes.dutyShiftsCount,
        calendarEventsCount: syncRes.calendarEventsCount
      });

      const client = new messagingApi.MessagingApiClient({
        channelAccessToken: lineChannelAccessToken.value()
      });
      const reminderRes = await sendUpcomingDutyReminders({ db, client, dryRun: false, logger });
      logger.info("[DutyReminder] Daily duty reminders summary:", reminderRes);
    } catch (err) {
      logger.error("Error executing dailyDutyCalendarSync:", err);
    }
  }
);

