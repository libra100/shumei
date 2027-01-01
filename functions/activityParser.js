/**
 * activityParser.js - LINE 活動日期登錄意圖辨識、日期正規化與活動建檔工具
 * 支援幹部直接回覆每月 26 日活動籌備提醒（單筆或多筆活動一次登錄）
 */

const { normalizeToDbMemberName } = require("./nameResolver");
const { matchEditorLineUser } = require("./activityReminders");

const DATE_PATTERN = /(?:\d{4}\s*[\/\-年]\s*)?\d{1,2}\s*[\/\-月]\s*\d{1,2}\s*日?/;
const EXPLICIT_ASSIGN_PREFIX = /^(?:設定負責人|指定負責人|指派負責人|設定活動負責人|指定活動負責人|指派活動負責人|更新負責人|變更負責人|負責人設定)(?:[\s:：\n]|$)/;
const EXPLICIT_ASSIGN_PHRASE = /(?:設定|指定|指派|更新|變更|改為|補上|補填).*負責人|負責人(?:設定|指定|指派|改為|更新為|為|是)/;
const EXPLICIT_CREATE_PREFIX = /^(?:新增活動|增加活動|新增行程|增加行程|發布活動|發佈活動|登錄活動|登記活動|建立活動|排入活動|活動登錄|活動登記|活動排程|下月活動安排|本月活動安排|(?:\d{1,2}月(?:份)?)?(?:活動|行程|日程)(?:登錄|登記|排程|安排))(?:[\s:：\n]|$)/;
const EXPLICIT_CREATE_PHRASE = /(?:新增|增加|發布|發佈|登錄|登記|建立|排入|安排)(?:下個?月|本月)?(?:的)?(?:活動|行程|日程)/;
const ACTIVITY_QUERY_ONLY = /^(?:活動|活動查詢|查詢活動|近期活動|活動日程|本月活動|下月活動|活動清單|活動負責人)$/;
const SEMINAR_NOTE_EXCLUSION = /(?:座談會?(?:紀錄|心得|登記)|(?:跟|與)[^\s，。,、]{1,8}座談)/;
const ACTIVITY_CONTEXT_CUE = /(?:負責人|活動|集會|研修|營隊|農法|種子|交換會|參拜|茶會|工作坊|法會|月次祭|感恩祭|地點)/;
const VALID_CATEGORIES = ["研修營隊", "青年座談", "自然農法", "特別集會"];

/**
 * 判斷訊息是否為「查詢活動」（支援「這個月活動」、「本月活動」、「下個月有什麼活動」、「1月活動」、「近期活動」等自然語句）
 * @param {string} rawText
 * @param {{ year: number, month: number, day: number }|null} [taipeiDate]
 * @returns {{ isQuery: boolean, mode?: "month"|"upcoming", targetYear?: number, targetMonth?: number }}
 */
function parseActivityQueryIntent(rawText, taipeiDate = null) {
  const cleaned = String(rawText || "").replace(/@shumei\s+helper/gi, "").trim();
  if (!cleaned) return { isQuery: false };

  // 排除活動建檔、指派負責人、建議反饋、含具體月日的訊息或多行列表
  if (EXPLICIT_CREATE_PREFIX.test(cleaned) || EXPLICIT_CREATE_PHRASE.test(cleaned)) {
    return { isQuery: false };
  }
  if (EXPLICIT_ASSIGN_PREFIX.test(cleaned) || EXPLICIT_ASSIGN_PHRASE.test(cleaned)) {
    return { isQuery: false };
  }
  if (/^(?:建議|反饋|許願|功能建議|升級建議|回報問題|系統建議)(?:\s+|：|:)/.test(cleaned)) {
    return { isQuery: false };
  }
  const lines = cleaned.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const datedLines = lines.filter(l => DATE_PATTERN.test(l));
  if (datedLines.length >= 2 || DATE_PATTERN.test(cleaned)) {
    return { isQuery: false };
  }

  // 避免攔截座談會查詢（例如「本月座談會」）
  const hasActivityWord = /活動|行程|日程/.test(cleaned);
  if (cleaned.includes("座談") && !hasActivityWord) {
    return { isQuery: false };
  }

  const refYear = (taipeiDate && taipeiDate.year) || new Date().getFullYear();
  const refMonth = (taipeiDate && taipeiDate.month) || (new Date().getMonth() + 1);

  // 1. 指定月份（例如「1月活動」、「請問12月有什麼活動嗎」、「3月份活動日程」）
  const specificMonthMatch = cleaned.match(/(\d{1,2})\s*月(?:份)?(?:的|有什麼|有哪些|有什么|查詢|清單|安排|行程|日程|活動|\s)*(?:活動|行程|日程)/);
  if (specificMonthMatch) {
    const m = parseInt(specificMonthMatch[1], 10);
    if (m >= 1 && m <= 12) {
      const targetYear = (refMonth >= 11 && m <= 2) ? (refYear + 1) : refYear;
      return { isQuery: true, mode: "month", targetYear, targetMonth: m };
    }
  }

  // 2. 這個月／本月／當月（例如「這個月活動」、「這個月有什麼活動？」、「本月活動」）
  if (/(?:這個?月|這月|本月|當月)(?:份|的|有什麼|有哪些|有什么|查詢|清單|安排|行程|日程|活動|\s)*(?:活動|行程|日程)/.test(cleaned)) {
    return { isQuery: true, mode: "month", targetYear: refYear, targetMonth: refMonth };
  }

  // 3. 下個月／下月／次月（例如「下個月活動」、「下月有什麼活動」）
  if (/(?:下個?月|下月|次月)(?:份|的|有什麼|有哪些|有什么|查詢|清單|安排|行程|日程|活動|\s)*(?:活動|行程|日程)/.test(cleaned)) {
    const targetYear = refMonth === 12 ? refYear + 1 : refYear;
    const targetMonth = refMonth === 12 ? 1 : refMonth + 1;
    return { isQuery: true, mode: "month", targetYear, targetMonth };
  }

  // 4. 一般近期活動查詢
  if (
    ACTIVITY_QUERY_ONLY.test(cleaned) ||
    cleaned.includes("近期活動") ||
    cleaned.includes("活動日程") ||
    cleaned.includes("活動負責人") ||
    cleaned.includes("活動清單") ||
    /(?:最近|接下來|近期|查詢|查看|有什麼|有哪些)(?:的)?活動/.test(cleaned)
  ) {
    return { isQuery: true, mode: "upcoming" };
  }

  return { isQuery: false };
}

/**
 * 判斷訊息是否為「補設定／變更既有活動負責人」意圖
 * @param {string} text
 * @returns {boolean}
 */
function isActivityAssignIntent(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed || ACTIVITY_QUERY_ONLY.test(trimmed)) return false;
  if (parseActivityQueryIntent(trimmed).isQuery) return false;
  if (EXPLICIT_CREATE_PREFIX.test(trimmed) || EXPLICIT_CREATE_PHRASE.test(trimmed)) return false;
  if (EXPLICIT_ASSIGN_PREFIX.test(trimmed)) return true;
  // 若同時包含「設定/指定/改為/補上...負責人」且不是多行建檔清單，視為補設定負責人
  const datedLines = trimmed.split(/\r?\n/).filter(l => DATE_PATTERN.test(l));
  if (datedLines.length >= 2) return false;
  return EXPLICIT_ASSIGN_PHRASE.test(trimmed);
}

/**
 * 判斷訊息是否為「登錄／發布活動」意圖
 * @param {string} text
 * @param {boolean} isPrivateChat
 * @returns {boolean}
 */
function isActivityCreateIntent(text, isPrivateChat = false) {
  const trimmed = String(text || "").trim();
  if (!trimmed || ACTIVITY_QUERY_ONLY.test(trimmed)) return false;
  if (parseActivityQueryIntent(trimmed).isQuery) return false;
  if (isActivityAssignIntent(trimmed)) return false;

  // 明確指令（私聊與群組皆觸發）
  if (EXPLICIT_CREATE_PREFIX.test(trimmed) || EXPLICIT_CREATE_PHRASE.test(trimmed)) {
    return true;
  }

  // 多行日程列表（例如「12月活動\n12/4、12、24百淨靈\n12/13、30奉仕隊」）
  const lines = trimmed.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const datedLines = lines.filter(l => DATE_PATTERN.test(l));
  if (/^\d{1,2}月(?:份)?(?:活動|行程|日程)/.test(lines[0] || "") && datedLines.length >= 2) {
    return true;
  }

  // 非私聊不使用隱性日期推測，避免誤攔截群組一般聊天
  if (!isPrivateChat) return false;

  // 排除淨靈打卡、靈線個資查詢、建議反饋、個人座談會紀錄
  if (/淨靈|御光|jyorei/i.test(trimmed)) return false;
  if (/介紹人|世話人|下線|靈線|電話|住址|地址/.test(trimmed)) return false;
  if (/^(?:建議|反饋|許願|功能建議|升級建議|回報問題|系統建議)(?:\s+|：|:)/.test(trimmed)) return false;
  if (SEMINAR_NOTE_EXCLUSION.test(trimmed)) return false;

  if (datedLines.length >= 2) {
    return true;
  }

  // 單行包含明確日期 + 活動語境關鍵字
  if (DATE_PATTERN.test(trimmed) && ACTIVITY_CONTEXT_CUE.test(trimmed)) {
    return true;
  }

  return false;
}

/**
 * 正規化日期與時間為 YYYY-MM-DDTHH:mm（對齊 events.html 與 parseEventDateTime）
 * @param {string} dateStr
 * @param {string} timeStr
 * @param {{ year: number, month: number, day: number }} taipeiDate
 * @returns {string|null}
 */
function normalizeDateTimeForActivity(dateStr, timeStr, taipeiDate) {
  const refYear = (taipeiDate && taipeiDate.year) || new Date().getFullYear();
  const refMonth = (taipeiDate && taipeiDate.month) || (new Date().getMonth() + 1);

  const rawDate = String(dateStr || "").trim();
  if (!rawDate) return null;

  let year = null;
  let month = null;
  let day = null;
  let embeddedTime = "";

  // 1. 支援 YYYY-MM-DDTHH:mm 或 YYYY/MM/DD HH:mm
  const isoMatch = rawDate.match(/^(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})日?(?:[T\s](\d{1,2}):(\d{2}))?/);
  if (isoMatch) {
    year = parseInt(isoMatch[1], 10);
    month = parseInt(isoMatch[2], 10);
    day = parseInt(isoMatch[3], 10);
    if (isoMatch[4] && isoMatch[5]) {
      embeddedTime = `${isoMatch[4].padStart(2, "0")}:${isoMatch[5]}`;
    }
  } else {
    // 2. 無年份格式：12/5、12月5日、12-05
    const mdMatch = rawDate.match(/^(\d{1,2})\s*[\/\-月]\s*(\d{1,2})\s*日?$/);
    if (!mdMatch) return null;
    month = parseInt(mdMatch[1], 10);
    day = parseInt(mdMatch[2], 10);
    // 若現在是 11~12 月而輸入 1~2 月，自動推算為明年度
    year = (refMonth >= 11 && month <= 2) ? (refYear + 1) : refYear;
  }

  if (!month || month < 1 || month > 12 || !day || day < 1 || day > 31) {
    return null;
  }

  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");

  // 解析時間：僅在有明確提供時間時才附加 THH:mm，否則僅回傳日期 YYYY-MM-DD
  const rawTime = String(timeStr || embeddedTime || "").trim();
  if (rawTime && rawTime !== "null" && rawTime !== "未提供" && rawTime !== "待定") {
    const isPM = /下午|晚上|PM/i.test(rawTime);
    const isAM = /上午|早上|AM/i.test(rawTime);
    const colonMatch = rawTime.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
    const zhMatch = rawTime.match(/(\d{1,2})\s*[點時](?:\s*(\d{1,2})\s*分?|半)?/);

    if (colonMatch || zhMatch) {
      let hour = 0;
      let minute = 0;
      if (colonMatch) {
        hour = parseInt(colonMatch[1], 10);
        minute = parseInt(colonMatch[2], 10);
      } else {
        hour = parseInt(zhMatch[1], 10);
        if (rawTime.includes("半")) {
          minute = 30;
        } else if (zhMatch[2]) {
          minute = parseInt(zhMatch[2], 10);
        }
      }

      if (isPM && hour >= 1 && hour < 12) hour += 12;
      if (isAM && hour === 12) hour = 0;
      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        const hh = String(hour).padStart(2, "0");
        const min = String(minute).padStart(2, "0");
        return `${year}-${mm}-${dd}T${hh}:${min}`;
      }
    }
  }

  return `${year}-${mm}-${dd}`;
}

/**
 * 將活動類別對應至前台標準四分類
 * @param {string} rawCategory
 * @param {string} title
 * @returns {string}
 */
function normalizeActivityCategory(rawCategory, title = "") {
  const combined = `${rawCategory || ""} ${title || ""}`;
  if (VALID_CATEGORIES.includes(rawCategory)) return rawCategory;
  if (/自然農法|農法|種子|農事|市集|盆栽|光之餐桌|食農/.test(combined)) return "自然農法";
  if (/研修|營隊|講習|培訓/.test(combined)) return "研修營隊";
  if (/座談|讀書會|交流/.test(combined)) return "青年座談";
  return "特別集會";
}

/**
 * 解析並正規化活動負責人（簡稱對應資料庫全名＋檢查 LINE 綁定狀態）
 * @param {string} rawResponsible
 * @param {Object} editorsData
 * @param {Array} memberDocs
 */
function resolveActivityResponsiblePersons(rawResponsible, editorsData = {}, memberDocs = []) {
  const raw = String(rawResponsible || "").trim();
  if (!raw || raw === "null" || raw === "無" || raw === "未指定") {
    return { responsiblePerson: "", resolvedList: [] };
  }

  const editorsMap = (editorsData && editorsData.editors) || {};
  const lineUserIdToName = (editorsData && editorsData.lineUserIdToName) || {};

  const parts = raw
    .split(/[、,，\/&＆\s]+/)
    .map(s => s.trim())
    .filter(s => s && !["無", "未指定", "待定", "null"].includes(s));

  const seen = new Set();
  const resolvedList = [];

  for (const part of parts) {
    let dbName = normalizeToDbMemberName(part, memberDocs) || part;
    const match = matchEditorLineUser(dbName, editorsMap, lineUserIdToName);
    if (match.name && match.name.length >= dbName.length) {
      dbName = match.name;
    }
    if (seen.has(dbName)) continue;
    seen.add(dbName);
    resolvedList.push({
      name: dbName,
      isBound: Boolean(match.isBound)
    });
  }

  return {
    responsiblePerson: resolvedList.map(r => r.name).join("、"),
    resolvedList
  };
}

/**
 * 將 AI 解析出的單筆活動轉為符合 Firestore 與 events.html 規格的資料物件
 * @param {Object} rawItem
 * @param {Object} options
 */
function buildActivityEventRecord(rawItem, options = {}) {
  if (!rawItem || typeof rawItem !== "object") return null;

  const title = String(rawItem.title || "").trim().slice(0, 200);
  if (!title || title === "null") return null;

  const startTime = normalizeDateTimeForActivity(rawItem.date, rawItem.time, options.taipeiDate);
  if (!startTime) return null;

  const category = normalizeActivityCategory(rawItem.category, title);
  const location = String(rawItem.location || "").trim().slice(0, 300) || "神慈秀明會";
  const fee = String(rawItem.fee || "").trim().slice(0, 200) || "免費參加";
  const desc = String(rawItem.desc || "").trim().slice(0, 5000);
  const parsedCap = parseInt(rawItem.capacity, 10);
  const capacity = Number.isFinite(parsedCap) && parsedCap >= 0 && parsedCap <= 100000 ? parsedCap : 0;

  const { responsiblePerson, resolvedList } = resolveActivityResponsiblePersons(
    rawItem.responsiblePerson,
    options.editorsData,
    options.memberDocs
  );

  const indexSuffix = options.index !== undefined ? `_${options.index}` : "";
  const id = options.id || `evt_${Date.now()}${indexSuffix}`;

  const eventRecord = {
    id,
    title,
    category,
    startTime,
    capacity,
    registeredCount: 0,
    location,
    fee,
    desc,
    responsiblePerson,
    remindersSent: [],
    status: "open",
    createdAt: options.createdAt || new Date().toISOString()
  };

  return { eventRecord, resolvedLeaders: resolvedList };
}

/**
 * 依活動名稱或日期比對資料庫中最適合的既有活動
 * @param {Array<{ id: string, collectionName?: string, data: Object }>} eventsList
 * @param {string} targetTitle
 * @param {string} targetDateStr
 * @param {{ year: number, month: number, day: number }} taipeiDate
 */
function matchTargetActivity(eventsList = [], targetTitle = "", targetDateStr = "", taipeiDate = null) {
  const cleanTitle = String(targetTitle || "").trim().toLowerCase();
  const normDateTime = targetDateStr ? normalizeDateTimeForActivity(targetDateStr, "", taipeiDate) : null;
  const targetYmd = normDateTime ? normDateTime.slice(0, 10) : "";

  if (!cleanTitle && !targetYmd) return null;

  let bestItem = null;
  let bestScore = 0;

  for (const item of eventsList) {
    const evt = (item && item.data) || {};
    const evtTitle = String(evt.title || "").trim().toLowerCase();
    const evtStart = String(evt.startTime || evt.date || "").slice(0, 10);

    let score = 0;
    if (cleanTitle && evtTitle) {
      if (evtTitle === cleanTitle) score += 10;
      else if (evtTitle.includes(cleanTitle) || cleanTitle.includes(evtTitle)) score += 6;
    }
    if (targetYmd && evtStart && evtStart === targetYmd) {
      score += 5;
    }

    // 只有日期沒有標題時，需確切命中日期；只有標題時需標題至少部分吻合
    if ((cleanTitle && score >= 6) || (!cleanTitle && targetYmd && score >= 5)) {
      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }
  }

  return bestItem;
}

module.exports = {
  parseActivityQueryIntent,
  isActivityAssignIntent,
  isActivityCreateIntent,
  normalizeDateTimeForActivity,
  normalizeActivityCategory,
  resolveActivityResponsiblePersons,
  buildActivityEventRecord,
  matchTargetActivity
};
