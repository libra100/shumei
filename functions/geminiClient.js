const { GoogleGenAI } = require("@google/genai");

/**
 * Gemini model fallback order for LINE message processing.
 * Primary: gemini-4-hydrogen (Gemini 4 GA).
 * Fallbacks: gemini-3.8-flash -> gemini-3.5-flash-lite.
 */
const GEMINI_MODEL_FALLBACK_ORDER = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite"
];

/**
 * Fast fallback order for lightweight text/JSON LINE commands (1-2s typical latency).
 */
const GEMINI_FAST_MODEL_FALLBACK_ORDER = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-4-hydrogen"
];

/**
 * Creates a GoogleGenAI client instance from an API key.
 * @param {string} apiKey
 * @returns {GoogleGenAI}
 */
function createGeminiClient(apiKey) {
  return new GoogleGenAI({ apiKey });
}

const INTERACTION_CONTENT_TYPES = new Set(["text", "image", "audio", "video", "document"]);

function isInteractionContentPart(part) {
  return typeof part === "string" ||
    Boolean(part && typeof part === "object" && INTERACTION_CONTENT_TYPES.has(part.type));
}

/**
 * Normalizes a string or multimodal parts array into Interactions API v1 `input`.
 * Raw content parts (strings or { type: 'text'|'image'|'audio'|'video'|'document' })
 * are wrapped into a `user_input` step: `[{ type: "user_input", content: [...] }]`.
 * Already-wrapped step arrays (e.g. `[{ type: "user_input", ... }]`) are preserved as-is.
 * @param {string|Array<string|object>} promptOrParts
 * @returns {string|Array<object>}
 */
function normalizeInteractionInput(promptOrParts) {
  if (typeof promptOrParts === "string") {
    return promptOrParts;
  }
  if (!Array.isArray(promptOrParts) || promptOrParts.length === 0) {
    return promptOrParts;
  }
  if (promptOrParts.every(isInteractionContentPart)) {
    const contentParts = promptOrParts.map((part) => (
      typeof part === "string" ? { type: "text", text: part } : part
    ));
    return [{ type: "user_input", content: contentParts }];
  }
  return promptOrParts;
}

/**
 * Extracts text from an Interactions API response (`output_text` or `steps` fallback).
 * @param {object} interaction
 * @returns {string}
 */
function extractInteractionText(interaction) {
  if (typeof interaction?.output_text === "string" && interaction.output_text.length > 0) {
    return interaction.output_text;
  }
  if (Array.isArray(interaction?.steps)) {
    const texts = [];
    for (const step of interaction.steps) {
      if (step && step.type === "model_output" && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item && item.type === "text" && typeof item.text === "string") {
            texts.push(item.text);
          }
        }
      }
    }
    if (texts.length > 0) {
      return texts.join("");
    }
  }
  return "";
}

/**
 * Parses a JSON string returned by Gemini, stripping optional Markdown code fences.
 * @param {string} rawText
 * @returns {any}
 */
function parseGeminiJson(rawText) {
  const trimmed = (rawText || "").trim();
  try {
    return JSON.parse(trimmed);
  } catch (_) {
    const cleanText = trimmed.replace(/^```json/i, "").replace(/^```/, "").replace(/```$/, "").trim();
    return JSON.parse(cleanText);
  }
}

/**
 * Calls the Gemini Interactions API with per-model timeout and automatic fallback.
 * @param {object} aiClient - GoogleGenAI instance (or mock with `interactions.create`)
 * @param {string|Array<string|object>} promptOrParts
 * @param {object} logger
 * @param {object|null} options - `{ responseFormat, thinkingLevel, models, retryDelayMs }`
 * @param {number} timeoutMs
 * @returns {Promise<{ text: string, usedModel: string, latencyMs: number, interaction: object }>}
 */
async function callGeminiSafe(aiClient, promptOrParts, logger, options = null, timeoutMs = 45000) {
  const opts = options || {};
  const models = Array.isArray(opts.models) && opts.models.length > 0
    ? opts.models
    : GEMINI_MODEL_FALLBACK_ORDER;
  const thinkingLevel = opts.thinkingLevel || "low";
  const responseFormat = opts.responseFormat || null;
  const retryDelayMs = typeof opts.retryDelayMs === "number" ? opts.retryDelayMs : 800;
  const effectiveTimeoutMs = typeof opts.timeoutMs === "number" ? opts.timeoutMs : timeoutMs;
  const normalizedInput = normalizeInteractionInput(promptOrParts);

  let lastError = null;

  for (let i = 0; i < models.length; i++) {
    const modelName = models[i];
    let timerId = null;
    try {
      if (logger && typeof logger.info === "function") {
        logger.info(`[Gemini] Attempting call with model: ${modelName}`);
      }
      const generationConfig = {
        thinking_level: thinkingLevel
      };
      if (typeof opts.temperature === "number") {
        generationConfig.temperature = opts.temperature;
      }
      const requestBody = {
        model: modelName,
        input: normalizedInput,
        store: false,
        generation_config: generationConfig
      };
      if (responseFormat) {
        requestBody.response_format = responseFormat;
      }

      const startTime = Date.now();
      const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
          reject(new Error(`ETIMEDOUT: Model ${modelName} timed out after ${effectiveTimeoutMs}ms`));
        }, effectiveTimeoutMs);
      });

      const interaction = await Promise.race([
        aiClient.interactions.create(requestBody),
        timeoutPromise
      ]);

      const text = extractInteractionText(interaction);
      if (!text || !text.trim()) {
        throw new Error(`Empty response from model ${modelName}`);
      }

      const latencyMs = Date.now() - startTime;
      if (logger && typeof logger.info === "function") {
        logger.info(`[Gemini] Model ${modelName} succeeded in ${latencyMs}ms`);
      }
      return {
        text,
        usedModel: modelName,
        latencyMs,
        interaction
      };
    } catch (err) {
      lastError = err;
      const status = err && (err.status || (err.message && err.message.match(/\[(\d{3})\]/)?.[1]));
      if (logger && typeof logger.warn === "function") {
        logger.warn(`[Gemini] Model ${modelName} failed (status: ${status || "unknown"}): ${err && err.message}`);
      }
      if (i < models.length - 1 && retryDelayMs > 0) {
        await new Promise((r) => setTimeout(r, retryDelayMs));
      }
    } finally {
      if (timerId) {
        clearTimeout(timerId);
      }
    }
  }

  throw lastError;
}

// Structured Output (JSON Schema) 設定：確保 Gemini Interactions API 回傳合法 JSON
const ADMISSION_OCR_CONFIG = {
  thinkingLevel: "low",
  temperature: 0,
  responseFormat: {
    type: "text",
    mime_type: "application/json",
    schema: {
      type: "object",
      properties: {
        isAdmissionForm: { type: "boolean", description: "照片內容是否為入信願書" },
        name: { type: ["string", "null"], description: "入信者姓名（去除職稱與印章雜訊）" },
        joinDate: { type: ["string", "null"], description: "入信日期 YYYY-MM-DD" },
        born: { type: ["string", "null"], description: "出生年月日 YYYY-MM-DD" },
        guide: {
          type: ["array", "null"],
          items: { type: "string" },
          description: "介紹人姓名字串陣列（依表單順序保留 [第一介紹人/導師, 第二介紹人]，去除職稱與印章字樣，勿混入世話人）"
        },
        sewajin: { type: ["string", "null"], description: "世話人姓名（純姓名，去除職稱與括號註記）" },
        part: { type: ["string", "null"], description: "所屬部門：僅當表單明確勾選或註明時填入「青年部」、「大學生」、「男子部」或「婦女部」，未註記則為 null" },
        adress: { type: ["string", "null"], description: "通訊地址（使用半形阿拉伯數字與標準繁體「台」字）" },
        phone: { type: ["string", "null"], description: "行動電話（請輸出純數字，例如 0912345678，勿含連字號或空白）" },
        tel: { type: ["string", "null"], description: "市話/家用電話（例如 02-27001234）" },
        note: { type: ["string", "null"], description: "備註或其他文字，如助教師" },
        unclearFields: {
          type: ["array", "null"],
          items: { type: "string" },
          description: "字跡模糊或空白而無法確認的欄位名稱陣列"
        },
        reply: { type: ["string", "null"], description: "若非入信願書，簡短友善告知" }
      },
      required: ["isAdmissionForm"]
    }
  }
};

const JYOREI_LOG_CONFIG = {
  models: GEMINI_FAST_MODEL_FALLBACK_ORDER,
  timeoutMs: 15000,
  thinkingLevel: "low",
  responseFormat: {
    type: "text",
    mime_type: "application/json",
    schema: {
      type: "object",
      properties: {
        isJyoreiLog: { type: "boolean", description: "是否為淨靈/施光打卡紀錄" },
        believerCount: { type: ["integer", "null"], description: "信徒人次，預設0" },
        nonBelieverCount: { type: ["integer", "null"], description: "未信徒人次，預設0" },
        totalCount: { type: ["integer", "null"], description: "總人次" },
        targetNames: {
          type: ["array", "null"],
          items: { type: "string" },
          description: "施光對象名字陣列"
        },
        date: { type: ["string", "null"], description: "日期 YYYY-MM-DD" },
        reply: { type: ["string", "null"], description: "若非打卡時的親切回應" }
      },
      required: ["isJyoreiLog"]
    }
  }
};

const LINEAGE_QUERY_CONFIG = {
  models: GEMINI_FAST_MODEL_FALLBACK_ORDER,
  timeoutMs: 15000,
  thinkingLevel: "low",
  responseFormat: {
    type: "text",
    mime_type: "application/json",
    schema: {
      type: "object",
      properties: {
        intent: {
          type: "string",
          enum: ["contact_query", "downline_query", "lineage_query", "other"],
          description: "查詢意圖"
        },
        targetMemberName: { type: ["string", "null"], description: "欲查詢的成員姓名" }
      },
      required: ["intent"]
    }
  }
};

const SEMINAR_PARSE_CONFIG = {
  models: GEMINI_FAST_MODEL_FALLBACK_ORDER,
  timeoutMs: 15000,
  thinkingLevel: "low",
  responseFormat: {
    type: "text",
    mime_type: "application/json",
    schema: {
      type: "object",
      properties: {
        isRegistration: { type: "boolean", description: "是否為單筆座談會報名/登記" },
        date: { type: ["string", "null"], description: "日期 YYYY-MM-DD" },
        time: { type: ["string", "null"], description: "時間" },
        location: { type: ["string", "null"], description: "地點" },
        memberName: { type: ["string", "null"], description: "主要會談的青年成員姓名" },
        feelings: { type: ["string", "null"], description: "當下的感受或內容" },
        goals: { type: ["string", "null"], description: "信仰提升的目標或討論重點" },
        attendees: { type: ["string", "null"], description: "其他參加者名單" },
        reply: { type: ["string", "null"], description: "若非登記且使用者在提問時的回應內容" }
      },
      required: ["isRegistration"]
    }
  }
};

const ACTIVITY_CREATE_CONFIG = {
  models: GEMINI_FAST_MODEL_FALLBACK_ORDER,
  timeoutMs: 15000,
  thinkingLevel: "medium",
  responseFormat: {
    type: "text",
    mime_type: "application/json",
    schema: {
      type: "object",
      properties: {
        isActivityCreate: { type: "boolean", description: "是否為登錄或發布活動日期的請求" },
        events: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "活動名稱" },
              category: { type: ["string", "null"], description: "類別：研修營隊、青年座談、自然農法、特別集會" },
              date: { type: "string", description: "日期 YYYY-MM-DD" },
              time: { type: ["string", "null"], description: "開始時間 HH:mm，若未提供則為 null" },
              location: { type: ["string", "null"], description: "集合或活動地點" },
              responsiblePerson: { type: ["string", "null"], description: "負責人姓名（多人可用頓號分隔）" },
              capacity: { type: ["integer", "null"], description: "人數上限，不限填 0" },
              fee: { type: ["string", "null"], description: "費用說明" },
              desc: { type: ["string", "null"], description: "活動補充說明" }
            },
            required: ["title", "date"]
          }
        },
        reply: { type: ["string", "null"], description: "若缺少日期或活動名稱時的引導提示" }
      },
      required: ["isActivityCreate", "events"]
    }
  }
};

const ACTIVITY_ASSIGN_CONFIG = {
  models: GEMINI_FAST_MODEL_FALLBACK_ORDER,
  timeoutMs: 15000,
  thinkingLevel: "low",
  responseFormat: {
    type: "text",
    mime_type: "application/json",
    schema: {
      type: "object",
      properties: {
        isAssignResponsible: { type: "boolean", description: "是否為設定或變更活動負責人的請求" },
        targetTitle: { type: ["string", "null"], description: "目標活動名稱關鍵字" },
        targetDate: { type: ["string", "null"], description: "目標活動日期 YYYY-MM-DD，若未提及則為 null" },
        responsiblePerson: { type: ["string", "null"], description: "欲指派的負責人姓名（多人用頓號分隔）" },
        reply: { type: ["string", "null"], description: "缺少活動名稱或負責人時的提示" }
      },
      required: ["isAssignResponsible"]
    }
  }
};

const SEED_PHOTO_RECOGNIZE_CONFIG = {
  thinkingLevel: "low",
  temperature: 0,
  responseFormat: {
    type: "text",
    mime_type: "application/json",
    schema: {
      type: "object",
      properties: {
        isSeedPhoto: { type: "boolean", description: "照片是否包含種子包裝、手寫或印刷種子標籤、或種子清冊" },
        summary: { type: ["string", "null"], description: "簡短繁體中文摘要說明辨識結果，若非種子照片則友善提示" },
        items: {
          type: "array",
          description: "照片中辨識出的所有種子項目（單包為 1 筆，多包並列請依序拆成多筆）",
          items: {
            type: "object",
            properties: {
              cropName: { type: ["string", "null"], description: "作物或品種中文主名稱（如 黑柿番茄、白杏菜、台南3號青仁黑豆）" },
              subVariety: { type: ["string", "null"], description: "副品種、俗名、顏色或特色（無則 null）" },
              cropFamilyCode: { type: ["string", "null"], description: "官方 v2.2 17 科屬兩碼代碼：CU/FA/PO/BR/SO/AS/MA/LA/AP/AM/AL/CO/PG/LI/AR/ZI/ZZ" },
              varietyCode: { type: ["string", "null"], description: "2~5 碼大寫英數品種簡碼（無法判斷則 null）" },
              farmingMethodCode: { type: ["string", "null"], description: "官方農法碼：S(秀明自然農法)/N(廣義自然農法)/O(有機栽培)/C(慣行農法)" },
              harvestDate: { type: ["string", "null"], description: "採收年月 YYYY-MM（民國年如 114/115 自動加 1911 換算為 2025/2026）" },
              generation: { type: ["integer", "null"], description: "自家留種世代整數（如 F3/第3代 -> 3，未註明則 null）" },
              regionCode: { type: ["string", "null"], description: "採種地區代碼（台灣 TW01~TW22、日本 JP01~JP47、PE/ES/US，無法判斷則 null）" },
              regionName: { type: ["string", "null"], description: "採種縣市中文名稱（無括號、統一使用「台」字，如 台北市、台中市、台南市、台東縣）" },
              providerName: { type: ["string", "null"], description: "提供農友姓名或農莊名稱（未寫則 null）" },
              packages: { type: ["integer", "null"], description: "種子包數正整數（未標明則 1）" },
              grams: { type: ["integer", "null"], description: "重量公克數整數（未標明則 null）" },
              notes: { type: ["string", "null"], description: "標籤上手寫或印刷之特性、心得、地點細節或備註" },
              confidence: { type: ["number", "null"], description: "辨識信心度 0.0 ~ 1.0" },
              unclearFields: {
                type: ["array", "null"],
                items: { type: "string" },
                description: "字跡模糊、被遮擋或標籤未標明需使用者複核的欄位名稱陣列"
              }
            },
            required: ["cropName"]
          }
        }
      },
      required: ["isSeedPhoto", "items"]
    }
  }
};

module.exports = {
  GEMINI_MODEL_FALLBACK_ORDER,
  GEMINI_FAST_MODEL_FALLBACK_ORDER,
  createGeminiClient,
  normalizeInteractionInput,
  extractInteractionText,
  parseGeminiJson,
  callGeminiSafe,
  ADMISSION_OCR_CONFIG,
  JYOREI_LOG_CONFIG,
  LINEAGE_QUERY_CONFIG,
  SEMINAR_PARSE_CONFIG,
  ACTIVITY_CREATE_CONFIG,
  ACTIVITY_ASSIGN_CONFIG,
  SEED_PHOTO_RECOGNIZE_CONFIG
};
