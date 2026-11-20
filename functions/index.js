const { onRequest } = require("firebase-functions/v2/https");
const { onMessagePublished } = require("firebase-functions/v2/pubsub");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { defineSecret } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const crypto = require("crypto");
const { messagingApi } = require("@line/bot-sdk");
const { GoogleGenerativeAI, SchemaType } = require("@google/generative-ai");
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
  normalizeSeminarNameField
} = require("./nameResolver");
const {
  resolveCadreBinding,
  rebuildMemberDirectory
} = require("./authHandlers");

admin.initializeApp();
const db = admin.firestore();
const pubsub = new PubSub();

// Define secrets that will need to be configured in Firebase Secret Manager
const lineChannelSecret = defineSecret("LINE_CHANNEL_SECRET");
const lineChannelAccessToken = defineSecret("LINE_CHANNEL_ACCESS_TOKEN");
const geminiApiKey = defineSecret("GEMINI_API_KEY");

// 1. Function to handle LINE Webhook (Fast Response)
exports.lineWebhook = onRequest(
  { secrets: [lineChannelSecret, lineChannelAccessToken, geminiApiKey], region: "asia-east1" },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("Method Not Allowed");
      return;
    }

    try {
      const events = req.body.events;
      if (!events || events.length === 0) {
        res.status(200).send("OK");
        return;
      }

      // Publish each event to Pub/Sub for background processing
      await Promise.all(
        events.map(async (event) => {
          // 支援文字訊息與圖片訊息 (圖片用於入信願書 OCR)
          if (event.type !== "message" || (event.message.type !== "text" && event.message.type !== "image")) {
            return Promise.resolve(null);
          }
          
          const topic = pubsub.topic("process-line-event");
          return topic.publishMessage({
            json: { event }
          });
        })
      );

      // Return 200 OK immediately so LINE doesn't timeout
      res.status(200).send("OK");
    } catch (error) {
      logger.error("Error handling webhook", error);
      res.status(500).end();
    }
  }
);

// Structured Output (JSON Schema) 設定：確保 Gemini 100% 回傳合法 JSON
const ADMISSION_OCR_CONFIG = {
  responseMimeType: "application/json",
  responseSchema: {
    type: SchemaType.OBJECT,
    properties: {
      isAdmissionForm: { type: SchemaType.BOOLEAN, description: "照片內容是否為入信願書" },
      name: { type: SchemaType.STRING, nullable: true, description: "入信者姓名" },
      joinDate: { type: SchemaType.STRING, nullable: true, description: "入信日期 YYYY-MM-DD" },
      born: { type: SchemaType.STRING, nullable: true, description: "出生年月日 YYYY-MM-DD" },
      guide: {
        type: SchemaType.ARRAY,
        items: { type: SchemaType.STRING },
        nullable: true,
        description: "介紹人姓名字串陣列"
      },
      sewajin: { type: SchemaType.STRING, nullable: true, description: "世話人" },
      adress: { type: SchemaType.STRING, nullable: true, description: "通訊地址" },
      phone: { type: SchemaType.STRING, nullable: true, description: "行動電話" },
      tel: { type: SchemaType.STRING, nullable: true, description: "市話/家用電話" },
      note: { type: SchemaType.STRING, nullable: true, description: "備註或其他文字，如助教師" },
      reply: { type: SchemaType.STRING, nullable: true, description: "若非入信願書，簡短友善告知" }
    },
    required: ["isAdmissionForm"]
  }
};

const JYOREI_LOG_CONFIG = {
  responseMimeType: "application/json",
  responseSchema: {
    type: SchemaType.OBJECT,
    properties: {
      isJyoreiLog: { type: SchemaType.BOOLEAN, description: "是否為淨靈/施光打卡紀錄" },
      believerCount: { type: SchemaType.INTEGER, nullable: true, description: "信徒人次，預設0" },
      nonBelieverCount: { type: SchemaType.INTEGER, nullable: true, description: "未信徒人次，預設0" },
      totalCount: { type: SchemaType.INTEGER, nullable: true, description: "總人次" },
      targetNames: {
        type: SchemaType.ARRAY,
        items: { type: SchemaType.STRING },
        nullable: true,
        description: "施光對象名字陣列"
      },
      date: { type: SchemaType.STRING, nullable: true, description: "日期 YYYY-MM-DD" },
      reply: { type: SchemaType.STRING, nullable: true, description: "若非打卡時的親切回應" }
    },
    required: ["isJyoreiLog"]
  }
};

const LINEAGE_QUERY_CONFIG = {
  responseMimeType: "application/json",
  responseSchema: {
    type: SchemaType.OBJECT,
    properties: {
      intent: {
        type: SchemaType.STRING,
        enum: ["contact_query", "downline_query", "lineage_query", "other"],
        description: "查詢意圖"
      },
      targetMemberName: { type: SchemaType.STRING, nullable: true, description: "欲查詢的成員姓名" }
    },
    required: ["intent"]
  }
};

const SEMINAR_PARSE_CONFIG = {
  responseMimeType: "application/json",
  responseSchema: {
    type: SchemaType.OBJECT,
    properties: {
      isRegistration: { type: SchemaType.BOOLEAN, description: "是否為單筆座談會報名/登記" },
      date: { type: SchemaType.STRING, nullable: true, description: "日期 YYYY-MM-DD" },
      time: { type: SchemaType.STRING, nullable: true, description: "時間" },
      location: { type: SchemaType.STRING, nullable: true, description: "地點" },
      memberName: { type: SchemaType.STRING, nullable: true, description: "主要會談的青年成員姓名" },
      feelings: { type: SchemaType.STRING, nullable: true, description: "當下的感受或內容" },
      goals: { type: SchemaType.STRING, nullable: true, description: "信仰提升的目標或討論重點" },
      attendees: { type: SchemaType.STRING, nullable: true, description: "其他參加者名單" },
      reply: { type: SchemaType.STRING, nullable: true, description: "若非登記且使用者在提問時的回應內容" }
    },
    required: ["isRegistration"]
  }
};

function parseGeminiJson(rawText) {
  const trimmed = (rawText || "").trim();
  try {
    return JSON.parse(trimmed);
  } catch (_) {
    const cleanText = trimmed.replace(/^```json/i, "").replace(/^```/, "").replace(/```$/, "").trim();
    return JSON.parse(cleanText);
  }
}

// Helper: 智慧 Gemini 呼叫器 (含多模型自動備援 Fallback、重試與結構化輸出支援)
async function callGeminiSafe(genAI, promptOrParts, logger, generationConfig = null) {
  const modelsToTry = [
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash"
  ];
  let lastError = null;

  for (let i = 0; i < modelsToTry.length; i++) {
    const modelName = modelsToTry[i];
    try {
      logger.info(`[Gemini] Attempting call with model: ${modelName}`);
      const modelParams = { model: modelName };
      if (generationConfig) {
        modelParams.generationConfig = generationConfig;
      }
      const m = genAI.getGenerativeModel(modelParams);
      const startTime = Date.now();
      const res = await m.generateContent(promptOrParts);
      logger.info(`[Gemini] Model ${modelName} succeeded in ${Date.now() - startTime}ms`);
      res.usedModel = modelName;
      res.latencyMs = Date.now() - startTime;
      return res;
    } catch (err) {
      lastError = err;
      const status = err.status || (err.message && err.message.match(/\[(\d{3})\]/)?.[1]);
      logger.warn(`[Gemini] Model ${modelName} failed (status: ${status || 'unknown'}): ${err.message}`);
      if (i < modelsToTry.length - 1) {
        await new Promise(r => setTimeout(r, 800));
      }
    }
  }
  throw lastError;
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
      return "🙏 淨靈打卡格式未能完全辨識～\n💡 建議直接輸入例如：「今天施光2次信徒」或「今天跟小明淨靈3次」。";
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

// 2. Background Function to process the event using Gemini API
exports.processLineEvent = onMessagePublished(
  {
    topic: "process-line-event",
    secrets: [lineChannelSecret, lineChannelAccessToken, geminiApiKey],
    region: "asia-east1"
  },
  async (pubsubEvent) => {
    const event = pubsubEvent.data.message.json.event;
    if (!event) return;
    
    const isImage = event.message.type === "image";
    const userMessage = event.message.text || "";
    const replyToken = event.replyToken;
    const userId = event.source ? event.source.userId : null;
    const sourceType = event.source ? event.source.type : "user";
    const isPrivateChat = sourceType === "user";

    const client = new messagingApi.MessagingApiClient({
      channelAccessToken: lineChannelAccessToken.value()
    });

    // 判斷是否需要處理
    const lowerMessage = userMessage.toLowerCase();
    const isTagged = lowerMessage.includes("@shumei helper");

    // 關鍵字判斷
    const isGenericStatsCmd = /^(?:統計|查詢統計|統計查詢|查看統計|統計結果|各項統計)$/.test(userMessage.trim());
    const isEditorAuthCmd = /^(?:幹部認證|綁定幹部|編輯認證)\s+(\S+)\s+(.+)$/.test(userMessage.trim());
    const isEditorListCmd = /^(?:編輯人員名單|幹部名單|查看編輯人員)$/.test(userMessage.trim());
    const isJyoreiKeyword = /淨靈|施光|御光|jyorei/i.test(userMessage);
    const isLineageKeyword = /介紹人|世話人|組長|下線|靈線|電話|住址|地址/.test(userMessage);
    const isSeminarKeyword = /登記|紀錄|座談|回報/.test(userMessage);
    const isActivityCmd = /^(?:活動|活動查詢|查詢活動|近期活動|活動日程|本月活動|下月活動|活動清單|活動負責人)$/.test(userMessage.trim()) || userMessage.includes("近期活動") || userMessage.includes("活動日程") || userMessage.includes("活動負責人") || (isPrivateChat && userMessage.trim() === "活動");
    const isFeedbackQueryCmd = /^(?:查看建議|升級建議|建議清單|待確認建議|查看反饋|反饋清單)$/.test(userMessage.trim());
    const isFeedbackCmd = /^(?:建議|反饋|許願|功能建議|升級建議|回報問題|系統建議)(?:\s+|：|:)(.+)$/i.test(userMessage.trim()) ||
      (/^(?:我希望|希望能|能不能|可不可以|可以請小助理|希望小助理|許願)/.test(userMessage.trim()) && userMessage.trim().length >= 4);

    // 個人對話 (1對1) 或圖片一律處理；群組或聊天室則需標記機器人或命中關鍵字
    const isForBot = isPrivateChat || isTagged || isGenericStatsCmd || isEditorAuthCmd || isEditorListCmd || isJyoreiKeyword || isLineageKeyword || isSeminarKeyword || isActivityCmd || isFeedbackCmd || isFeedbackQueryCmd || isImage;

    if (!isForBot) {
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

    logger.info(`[LineEvent] From ${userName} (${userId || "unknown"}), type=${sourceType}, isImage=${isImage}, text="${userMessage.slice(0, 80)}"`);

    const genAI = new GoogleGenerativeAI(geminiApiKey.value());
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

      try {
        const match = userMessage.trim().match(/^(?:幹部認證|綁定幹部|編輯認證)\s+(\S+)\s+(.+)$/);
        const inputPass = match[1].trim();
        const inputName = match[2].trim();

        const [setDoc, youthDoc, editorsDoc] = await Promise.all([
          db.collection("info").doc("set").get(),
          db.collection("info").doc("youth").get(),
          db.collection("info").doc("editors").get()
        ]);

        const validPass = (setDoc.exists && setDoc.data().pass) ? String(setDoc.data().pass) : "shumei567sty";
        if (inputPass !== validPass) {
          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: "❌ 認證密碼錯誤，請確認幹部查詢密碼後重試。" }]
          });
          return;
        }

        const youthLeaders = (youthDoc.exists && Array.isArray(youthDoc.data().leader)) ? youthDoc.data().leader : [];
        const existingEditorsData = editorsDoc.exists ? editorsDoc.data() : {};
        let currentEditorList = Array.isArray(existingEditorsData.editorList)
          ? [...existingEditorsData.editorList]
          : [...youthLeaders];
        const updatedEditorsMap = existingEditorsData.editors || {};
        const updatedLineMap = existingEditorsData.lineUserIdToName || {};

        // 智慧比對既有幹部 (支援全名與簡稱/別名雙向匹配，例如「蔡松恩」vs「松恩」、「官泰佑」vs「泰佑」)
        let matchedTargetKey = null;
        for (const key of Object.keys(updatedEditorsMap)) {
          const item = updatedEditorsMap[key] || {};
          const alias = (item.alias || '').trim();
          const itemName = (item.name || key).trim();

          if (key === inputName || itemName === inputName || (alias && alias === inputName)) {
            matchedTargetKey = key;
            break;
          }
          if (inputName.length >= 2 && (key.includes(inputName) || inputName.includes(key))) {
            matchedTargetKey = key;
            break;
          }
        }

        if (!matchedTargetKey) {
          for (const item of currentEditorList) {
            if (item === inputName || (inputName.length >= 2 && (item.includes(inputName) || inputName.includes(item)))) {
              matchedTargetKey = item;
              break;
            }
          }
        }

        let finalNameKey = inputName;
        let inheritedData = {};

        if (matchedTargetKey) {
          inheritedData = updatedEditorsMap[matchedTargetKey] || {};
          // 若原先為短簡稱 (如「松恩」) 而輸入為長全名 (如「蔡松恩」)，升級為全名並記錄簡稱別名
          if (inputName.length > matchedTargetKey.length) {
            finalNameKey = inputName;
            inheritedData.alias = matchedTargetKey;
            delete updatedEditorsMap[matchedTargetKey];
            currentEditorList = currentEditorList.map(n => n === matchedTargetKey ? finalNameKey : n);
          } else {
            finalNameKey = matchedTargetKey;
            if (inputName !== finalNameKey && !inheritedData.alias) {
              inheritedData.alias = inputName;
            }
          }
        } else {
          currentEditorList.push(finalNameKey);
        }

        currentEditorList = Array.from(new Set(currentEditorList));

        // 整合職稱與組別資訊
        const roleTitle = inheritedData.roleTitle || "小組長";
        const group = inheritedData.group || (finalNameKey.includes("組") ? finalNameKey : `${inheritedData.alias || finalNameKey}組`);
        const compositeRole = inheritedData.role || `${roleTitle} • ${group}`;

        updatedEditorsMap[finalNameKey] = {
          ...inheritedData,
          name: finalNameKey,
          lineDisplayName: userName,
          lineUserId: userId,
          role: compositeRole,
          roleTitle: roleTitle,
          group: group,
          active: true,
          verifiedAt: nowStr,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        };

        updatedLineMap[userId] = finalNameKey;

        await db.collection("info").doc("editors").set({
          editorList: currentEditorList,
          editors: updatedEditorsMap,
          lineUserIdToName: updatedLineMap,
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        const aliasHint = inheritedData.alias ? ` (簡稱/別名：${inheritedData.alias})` : "";
        await client.replyMessage({
          replyToken,
          messages: [{
            type: "text",
            text: `🎉 幹部身分認證成功！\n\n👤 編輯人員姓名：${finalNameKey}${aliasHint}\n📱 LINE 暱稱：${userName}\n🏢 所屬組別：${group}\n🔑 權限狀態：已啟用\n\n您已正式登錄至資料庫 [info/editors] 幹部名冊中，現在可以直接拍照上傳入信願書或私聊查詢成員聯絡資訊！`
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

    if (isEditorListCmd && isPrivateChat) {
      const authStatus = await checkEditorPermission(userId);
      if (!authStatus.isEditor) {
        await client.replyMessage({
          replyToken,
          messages: [{ type: "text", text: "🔒 您尚未綁定幹部身分。\n請輸入：「幹部認證 [密碼] [您的姓名]」完成認證。" }]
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
- 淨靈統計 (與淨靈人次登記、施光回報、御神體、淨靈統計有關)
- 成員資料 (與名冊、靈線、介紹人、世話人、電話地址有關)
- 系統功能 (與小助理系統介面、操作流程、通知提醒、通用功能有關)
- 其他建議 (不屬於以上類別的其他建議)

使用者建議內容：
"${content}"

請只回傳分類名稱（例如："座談會"、"入信願書"、"活動日程"、"淨靈統計"、"成員資料"、"系統功能" 或 "其他建議"），不要加任何其他字或標點符號。`;
          const catRes = await callGeminiSafe(genAI, categoryPrompt, logger);
          usedModel = catRes.usedModel;
          const rawCat = catRes.response.text().trim();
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
            text: `📊【秀明小助理 統計與查詢導引】\n\n請問您想查看哪一項統計或名單呢？請直接輸入關鍵字：\n\n1. 🙏 輸入「淨靈統計」：查詢全會與個人累積施光人次\n2. 🍑 輸入「本月座談會」：查詢當月青年座談名單與日程\n3. 📅 輸入「近期活動」：查詢近期籌辦活動與負責人日程\n4. 🌿 輸入「介紹人 王小明」：查詢成員靈線與聯絡資訊\n\n💡 若您希望小助理增加其他專屬統計功能，歡迎隨時回覆「建議：想要新增...」，小助理會為您記錄喔！`
          }]
        });
        return;
      }
    }

    // ==========================================
    // 功能一：紙本「入信願書」拍照 OCR 自動建檔
    // ==========================================
    if (isImage) {
      try {
        const authStatus = await checkEditorPermission(userId);
        // 若在 1 對 1 私聊傳圖片，驗證是否為已認證編輯人員
        if (isPrivateChat && !authStatus.isEditor) {
          await client.replyMessage({
            replyToken,
            messages: [{
              type: "text",
              text: "🔒 權限不足：拍照上傳「入信願書」新增成員僅限授權幹部操作。\n\n若您是幹部，請先在 1 對 1 私聊輸入指令完成認證：\n幹部認證 [專屬密碼] [您的姓名]\n\n※ 認證密碼請洽青年部負責幹部。"
            }]
          });
          return;
        }
        const editorLabel = authStatus.editorName ? `${authStatus.editorName} (LINE)` : `${userName} (LINE)`;
        const blobClient = new messagingApi.MessagingApiBlobClient({ channelAccessToken: lineChannelAccessToken.value() });
        const stream = await blobClient.getMessageContent(event.message.id);
        const chunks = [];
        for await (const chunk of stream) {
          chunks.push(chunk);
        }
        const imageBase64 = Buffer.concat(chunks).toString("base64");

        const ocrPrompt = `
這是一張「入信願書」（Admission Form）的照片。請將照片中的文字進行 OCR 辨識，並擷取以下資訊，最後以 JSON 格式回傳。
請務必將民國年份 (例如：民國 112 年 或 85年) 自動轉換為西元年份 (例如：2023 或 1996)，格式必須為 YYYY-MM-DD。
如果未提供某個欄位，請回傳 null 或空字串。

請以 JSON 格式回傳，必須包含以下欄位：
- isAdmissionForm (布林值：照片內容是否為入信願書，若否則設為 false)
- name (字串：入信者姓名)
- joinDate (字串：入信日期，格式為 YYYY-MM-DD，請自動將民國轉為西元)
- born (字串：出生年月日，格式為 YYYY-MM-DD，請自動將民國轉為西元)
- guide (陣列：介紹人姓名字串陣列，通常有1~2位)
- sewajin (字串：世話人)
- adress (字串：通訊地址)
- phone (字串：行動電話)
- tel (字串：市話/家用電話)
- note (字串：備註或其他文字，如助教師)
- reply (字串：若非入信願書，請簡短友善告知)

請直接回傳純 JSON 字串，不要包含任何 Markdown 標記（例如 \`\`\`json 等）。
`;
        const aiResponse = await callGeminiSafe(genAI, [
          ocrPrompt,
          {
            inlineData: {
              data: imageBase64,
              mimeType: "image/jpeg"
            }
          }
        ], logger, ADMISSION_OCR_CONFIG);

        let parsedData;
        try {
          const rawText = aiResponse.response.text();
          parsedData = parseGeminiJson(rawText);
        } catch (e) {
          logger.error("Failed to parse admission OCR JSON", e);
          if (isPrivateChat || isTagged) {
            await client.replyMessage({
              replyToken,
              messages: [{ type: "text", text: "📷 願書文字辨識解析異常，可能照片稍有晃動或反光，請嘗試由上往下平拍再傳送一次。" }]
            });
          }
          return;
        }

        if (parsedData.isAdmissionForm && parsedData.name && parsedData.joinDate) {
          // 檢查 ID 碰撞並遞增補綴 'A'
          let joinDateId = parsedData.joinDate;
          let exists = true;
          while (exists) {
            const docSnap = await db.collection("member").doc(joinDateId).get();
            if (docSnap.exists) {
              joinDateId += "A";
            } else {
              exists = false;
            }
          }

          const guideList = Array.isArray(parsedData.guide) ? parsedData.guide.filter(Boolean) : (parsedData.guide ? [parsedData.guide] : []);

          await db.collection("member").doc(joinDateId).set({
            name: parsedData.name.trim(),
            guide: guideList,
            sewajin: parsedData.sewajin || "",
            adress: parsedData.adress || "",
            tel: parsedData.tel || "",
            phone: parsedData.phone || "",
            born: parsedData.born || "",
            leader: "",
            note: parsedData.note || "",
            post: (parsedData.note && parsedData.note.includes("助教師")) ? "助教師" : ((parsedData.note && parsedData.note.includes("世話人")) ? "世話人" : ""),
            connect: true,
            part: "青年部",
            source: "line_ocr",
            createdBy: editorLabel,
            lastEditor: editorLabel,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          });

          const webUrl = "https://shumei-2025.web.app/youth/admin.html?q=" + encodeURIComponent(parsedData.name);
          const replyText = appendModelTag(`🎉 收到入信願書！已成功為「${parsedData.name}」建立成員資料。\n\n📅 入信日期：${parsedData.joinDate} (編號: ${joinDateId})\n🎂 出生日期：${parsedData.born || "未註明"}\n🤝 介紹人：${guideList.join("、") || "無"}\n🌾 世話人：${parsedData.sewajin || "無"}\n📞 電話：${parsedData.phone || parsedData.tel || "未註明"}\n🏠 地址：${parsedData.adress || "未註明"}\n✍️ 建檔人員：${editorLabel}\n\n🔗 點此查看青年部名冊：\n${webUrl}`, aiResponse.usedModel);

          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: replyText }]
          });
          return;
        } else {
          // 非願書照片
          if (isPrivateChat || isTagged) {
            const replyMsg = appendModelTag(parsedData.reply || "這張照片看起來不是「入信願書」喔！請傳送平整清晰的紙本願書照片。", aiResponse.usedModel);
            await client.replyMessage({
              replyToken,
              messages: [{ type: "text", text: replyMsg }]
            });
          }
          return;
        }
      } catch (err) {
        logger.error("Error processing admission image OCR", err);
        if (isPrivateChat || isTagged) {
          await client.replyMessage({
            replyToken,
            messages: [{ type: "text", text: getFriendlyErrorMessage(err, "ocr") }]
          }).catch(e => logger.error("Error sending error reply", e));
        }
        return;
      }
    }

    // ==========================================
    // 功能二：淨靈 / 施光 口語打卡與統計查詢 (不記錄施光時間)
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

請分析使用者的訊息，判斷是否為「淨靈/施光打卡紀錄」。
注意：本系統「不需要」且「不記錄」施光時間/分鐘數，只記錄人數與次數（人次）。
使用者可能說：「今天施光2次信徒、1次未信徒」、「給小明淨靈」、「今天在家淨靈2次」。
如果使用者未特別指明信徒或未信徒，預設全數計為信徒人次 (believerCount)。

請以 JSON 格式回傳：
- isJyoreiLog (布林值：是否為淨靈/施光打卡紀錄，若否則設為 false)
- believerCount (整數：信徒人次，預設0)
- nonBelieverCount (整數：未信徒人次，預設0)
- totalCount (整數：總人次，必須大於0)
- targetNames (字串陣列：施光對象名字，若無則為空陣列)
- date (字串：日期 YYYY-MM-DD，若有相對時間如今天/昨天請推算)
- reply (字串：若非打卡時的親切回應，否則 null)

使用者訊息：
"${userMessage}"
`;
        const aiResponse = await callGeminiSafe(genAI, jyoreiPrompt, logger, JYOREI_LOG_CONFIG);
        const rawText = aiResponse.response.text();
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
          let replyText = `🙏 感謝您的誠心實踐！已成功記錄淨靈打卡！\n\n👤 實踐者：${userName}\n📅 日期：${logDate}\n✨ 本次施光：共 ${tCount} 人次\n   • 信徒：${bCount} 人次\n   • 未信徒：${nbCount} 人次\n🎯 施光對象：${targetsStr}\n\n🔗 查看全會即時打卡動態：\nhttps://shumei-2025.web.app/activities/jyorei.html`;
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
        const rawText = aiResponse.response.text();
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
                  text: "🔒 權限不足：成員電話與地址僅限「已認證幹部」查詢。\n\n若您是幹部，請先在 1 對 1 私聊輸入指令完成認證：\n幹部認證 [專屬密碼] [您的姓名]\n\n※ 認證密碼請洽青年部負責幹部。"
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
            if (sem.attendees && sem.attendees !== "無" && sem.attendees.trim() !== "") {
              let cleanedAttendees = sem.attendees.replace(/[,，\s]+/g, "、").replace(/^、|、$/g, "");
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
        const todayTaipei = getTaipeiDate();

        // 篩選從今天開始未來的活動 (包含今天)
        const upcoming = [];
        for (const item of eventsList) {
          const evt = item.data;
          const parsed = parseEventDateTime(evt);
          if (!parsed) continue;
          const diffDays = getDaysUntilEvent(parsed, todayTaipei);
          if (diffDays >= 0) {
            const leaders = extractResponsiblePersons(evt);
            const leaderStatuses = leaders.map(name => {
              const match = matchEditorLineUser(name, editorsMap, editorsData.lineUserIdToName);
              return match.isBound ? `✅ ${name} (已綁定 LINE)` : `⏳ ${name} (尚未綁定 LINE)`;
            });

            upcoming.push({
              title: evt.title || "未命名活動",
              category: evt.category || "活動",
              location: evt.location || "神慈秀明會",
              displayDate: parsed.displayStr,
              diffDays,
              registeredCount: evt.registeredCount || 0,
              leadersStr: leaderStatuses.length > 0 ? leaderStatuses.join("、") : "⚠️ 尚未指定負責人"
            });
          }
        }

        // 依日期先後排序
        upcoming.sort((a, b) => a.diffDays - b.diffDays);

        if (upcoming.length === 0) {
          await client.replyMessage({
            replyToken,
            messages: [{
              type: "text",
              text: `📅【秀明近期活動日程】\n\n目前系統中尚無近期公開活動排程。\n可至活動系統發布新活動並指定負責人：\nhttps://shumei-2025.web.app/activities/events.html`
            }]
          });
          return;
        }

        let replyLines = `📅【秀明近期活動與負責人日程表】\n\n`;
        upcoming.slice(0, 8).forEach((act, idx) => {
          let timingTag = act.diffDays === 0 ? "🔥【今天】" : (act.diffDays === 1 ? "⚡【明天】" : (act.diffDays === 2 ? "⏳【後天】" : `(${act.diffDays}天後)`));
          replyLines += `${idx + 1}. ${act.title} ${timingTag}\n`;
          replyLines += `   📅 時間：${act.displayDate}\n`;
          replyLines += `   📍 地點：${act.location}\n`;
          replyLines += `   👤 負責人：${act.leadersStr}\n`;
          replyLines += `   👥 報名：${act.registeredCount} 人\n\n`;
        });

        replyLines += `🔗 查看完整活動清單或發布新活動：\nhttps://shumei-2025.web.app/activities/events.html`;

        await client.replyMessage({
          replyToken,
          messages: [{
            type: "text",
            text: replyLines.trim()
          }]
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
        const text = aiResponse.response.text();
        parsedData = parseGeminiJson(text);
      } catch (e) {
        logger.error("Failed to parse Gemini response as JSON", e);
        if (!isPrivateChat && !isTagged) return;
        throw new Error("AI 解析失敗");
      }

      let replyText = "";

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
          time: parsedData.time || "未提供",
          location: parsedData.location || "未提供",
          feelings: parsedData.feelings || "未提供",
          goals: parsedData.goals || "未提供",
          attendees: finalAttendees || "無",
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        };
        if (matchedTargetDoc && matchedTargetDoc.id) {
          seminarPayload.memberId = matchedTargetDoc.id;
        }

        const registrationRef = db.collection("seminars").doc();
        await registrationRef.set(seminarPayload);

        const webUrl = "https://shumei-2025.web.app/youth/seminar.html?q=" + encodeURIComponent(finalMemberName);

        replyText = "收到您的登記資訊！\n\n成員：" + finalMemberName + "\n日期：" + parsedData.date + " " + (parsedData.time || "") + "\n地點：" + (parsedData.location || "未提供") + "\n感受：" + (parsedData.feelings || "未提供") + "\n目標：" + (parsedData.goals || "未提供") + "\n參加者：" + (finalAttendees || "無") + "\n\n已為您成功同步至網站紀錄！\n🔗 點此查看網站紀錄：\n" + webUrl;
      } else {
        if (parsedData.reply && (isPrivateChat || isTagged)) {
          replyText = parsedData.reply;
        } else if (isPrivateChat || isTagged) {
          replyText = "您好！我是秀明青年小助理～\n您可以透過我完成以下功能：\n1. 📅 查詢「近期活動」與「活動負責人」\n2. 📷 拍照上傳「入信願書」自動建檔\n3. 🙏 傳送「今天施光2次信徒」登記淨靈人次或「淨靈統計」\n4. 🌿 詢問成員靈線、介紹人或私訊查詢電話地址\n5. 🍑 紀錄座談會或查詢「本月座談會」！\n\n💡 若您希望小助理增加新功能，歡迎隨時回覆「建議：想要新增...」，小助理會為您記錄並列入升級評估清單喔！";
        }
      }

      if (replyText !== "") {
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

      const validPass = (setDoc.exists && setDoc.data().pass) ? String(setDoc.data().pass) : "shumei567sty";
      if (password !== validPass) {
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
      const validPass = (setDoc.exists && setDoc.data().pass) ? String(setDoc.data().pass) : "shumei567sty";

      if (password !== validPass) {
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
        ? String(farmAuthDoc.data().pass)
        : "farm2026";

      if (password !== validPass) {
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

