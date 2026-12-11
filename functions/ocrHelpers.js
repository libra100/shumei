/**
 * functions/ocrHelpers.js
 *
 * 入信願書 OCR 輔助純函式：
 * 1. 依圖片二進位檔頭 (Magic Bytes) 偵測 MIME Type
 * 2. 西元、民國年、日本年號（令和/平成/昭和）日期正規化為 YYYY-MM-DD
 * 3. 人名清理與異體字/手寫 1 字容錯名冊對齊
 * 4. 電話、市話、地址、部門標準化
 * 5. 防重複建檔比對與所屬組長 (leader) 自動推斷
 */

const { normalizeToDbMemberName } = require("./nameResolver");

const CJK_VARIANT_MAP = {
  "臺": "台",
  "彦": "彥",
  "眞": "真",
  "髙": "高",
  "﨑": "崎",
  "沢": "澤",
  "辺": "邊",
  "斉": "齊",
  "斎": "齊",
  "齋": "齊",
  "広": "廣",
  "栄": "榮",
  "恵": "惠",
  "桜": "櫻",
  "稲": "稻",
  "藤": "藤",
  "濱": "浜",
  "濵": "浜"
};

/**
 * 將全形英數轉半形。
 * @param {string} str
 * @returns {string}
 */
function toHalfWidthAlnum(str) {
  return String(str || "").replace(/[！-～]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
  );
}

/**
 * 對齊常見繁簡與日文異體字（例如 臺->台、彦->彥）。
 * @param {string|null|undefined} str
 * @returns {string}
 */
function normalizeCjkVariants(str) {
  if (!str) return "";
  return String(str)
    .split("")
    .map((ch) => CJK_VARIANT_MAP[ch] || ch)
    .join("");
}

/**
 * 清理 OCR 擷取的人名，剔除職稱、印章雜訊與全半形括號補充註記。
 * @param {string|null|undefined} rawName
 * @returns {string}
 */
function cleanPersonName(rawName) {
  if (rawName === null || rawName === undefined) return "";
  let s = toHalfWidthAlnum(String(rawName)).trim();
  if (!s || s === "null" || s === "未提供" || s === "未註明" || s === "無") {
    return "";
  }
  // 移除全半形括號註記，例如 (代)、（助教師）
  s = s.replace(/[（(][^）)]*[）)]/g, "");
  // 移除職稱與印章雜訊
  s = s.replace(/(?:助教師|世話人|小組長|組長|教師|先生|師兄|師姐|師姊)/g, "");
  // 移除常見末端或獨立「印」字樣（僅移除「印」搭配空白或圈章，不誤傷姓名中含「印」字的罕見情況）
  s = s.replace(/(?:^|\s)印(?:\s|$)|[【\[]?印[】\]]?$/g, "");
  // 壓縮空白
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

/**
 * 依據檔案開頭 Magic Bytes 判斷圖片 MIME 類型，預設回傳 "image/jpeg"。
 * @param {Buffer|Uint8Array|null|undefined} buffer
 * @returns {"image/png"|"image/webp"|"image/jpeg"}
 */
function detectImageMimeType(buffer) {
  if (!buffer || buffer.length < 4) {
    return "image/jpeg";
  }
  const b0 = buffer[0];
  const b1 = buffer[1];
  const b2 = buffer[2];
  const b3 = buffer[3];

  // PNG: 89 50 4E 47
  if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) {
    return "image/png";
  }

  // WebP: RIFF .... WEBP
  if (
    buffer.length >= 12 &&
    b0 === 0x52 && b1 === 0x49 && b2 === 0x46 && b3 === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
  ) {
    return "image/webp";
  }

  // JPEG: FF D8 FF
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) {
    return "image/jpeg";
  }

  return "image/jpeg";
}

function formatValidDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * 將入信願書可能出現的各種日期格式（西元、台灣民國年、日本令和/平成/昭和年號）
 * 正規化為 "YYYY-MM-DD"；無效或空白時回傳 null。
 * @param {string|null|undefined} rawDate
 * @returns {string|null}
 */
function normalizeAdmissionDate(rawDate) {
  if (rawDate === null || rawDate === undefined) return null;
  const trimmed = String(rawDate).trim();
  if (!trimmed || trimmed === "null" || trimmed === "未提供" || trimmed === "未註明") {
    return null;
  }

  const normalized = toHalfWidthAlnum(trimmed);

  // 1. 日本年號：令和 (+2018)、平成 (+1988)、昭和 (+1925)
  const jpMatch = normalized.match(
    /(令和|平成|昭和)\s*(元|\d{1,2})\s*[年/\-.]\s*(\d{1,2})\s*[月/\-.]\s*(\d{1,2})\s*日?/
  );
  if (jpMatch) {
    const era = jpMatch[1];
    const eraYear = jpMatch[2] === "元" ? 1 : parseInt(jpMatch[2], 10);
    const month = parseInt(jpMatch[3], 10);
    const day = parseInt(jpMatch[4], 10);
    const baseOffset = era === "令和" ? 2018 : era === "平成" ? 1988 : 1925;
    return formatValidDate(baseOffset + eraYear, month, day);
  }

  // 2. 台灣民國中文格式：民國 115 年 11 月 28 日
  const rocCnMatch = normalized.match(
    /民國\s*(\d{1,3})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/
  );
  if (rocCnMatch) {
    const rocYear = parseInt(rocCnMatch[1], 10);
    const month = parseInt(rocCnMatch[2], 10);
    const day = parseInt(rocCnMatch[3], 10);
    return formatValidDate(1911 + rocYear, month, day);
  }

  // 3. 數字年月日（支援 2026-11-28、2026/11/28、2026.11.28、2026年11月28日 及民國短年 115/11/28）
  const numMatch = normalized.match(
    /^(\d{1,4})\s*(?:年|[\/.\-])\s*(\d{1,2})\s*(?:月|[\/.\-])\s*(\d{1,2})\s*日?$/
  );
  if (numMatch) {
    let year = parseInt(numMatch[1], 10);
    const month = parseInt(numMatch[2], 10);
    const day = parseInt(numMatch[3], 10);
    if (year > 0 && year < 200) {
      year += 1911;
    }
    return formatValidDate(year, month, day);
  }

  // 4. 連寫純數字格式：8 碼西元 (20260315) 或 7 碼民國 (1150315)
  const compactWestMatch = normalized.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compactWestMatch) {
    return formatValidDate(
      parseInt(compactWestMatch[1], 10),
      parseInt(compactWestMatch[2], 10),
      parseInt(compactWestMatch[3], 10)
    );
  }
  const compactRocMatch = normalized.match(/^(\d{3})(\d{2})(\d{2})$/);
  if (compactRocMatch) {
    return formatValidDate(
      1911 + parseInt(compactRocMatch[1], 10),
      parseInt(compactRocMatch[2], 10),
      parseInt(compactRocMatch[3], 10)
    );
  }

  return null;
}

/**
 * 取得台北時區今日日期字串 (YYYY-MM-DD)。
 * @param {Date|string|number} [now]
 * @returns {string}
 */
function getTodayTaipeiDateStr(now = new Date()) {
  const baseDate = now instanceof Date ? now : new Date(now);
  const taipeiMs = baseDate.getTime() + 8 * 60 * 60 * 1000;
  const d = new Date(taipeiMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * 標準化台灣行動電話為純 10 碼數字（對齊既有資料庫慣例）。
 * @param {string|null|undefined} rawPhone
 * @returns {string}
 */
function normalizeMobilePhone(rawPhone) {
  if (rawPhone === null || rawPhone === undefined) return "";
  const half = toHalfWidthAlnum(String(rawPhone)).trim();
  if (!half || half === "null" || half === "未提供" || half === "未註明" || half === "無") {
    return "";
  }
  let digits = half.replace(/[^\d+]/g, "");
  if (digits.startsWith("+886")) {
    digits = "0" + digits.slice(4);
  } else if (digits.startsWith("886") && digits.length >= 11) {
    digits = "0" + digits.slice(3);
  }
  digits = digits.replace(/\D/g, "");
  if (/^09\d{8}$/.test(digits)) {
    return digits;
  }
  return digits || half;
}

/**
 * 標準化市話/家用電話，如 "(02) 2700-1234" -> "02-27001234"。
 * @param {string|null|undefined} rawTel
 * @returns {string}
 */
function normalizeLandlineTel(rawTel) {
  if (rawTel === null || rawTel === undefined) return "";
  let s = toHalfWidthAlnum(String(rawTel)).trim();
  if (!s || s === "null" || s === "未提供" || s === "未註明" || s === "無") {
    return "";
  }
  const parenMatch = s.match(/^\(?(\d{2,4})\)?[\s\-]*(\d{3,4})[\s\-]*(\d{4})$/);
  if (parenMatch) {
    return `${parenMatch[1]}-${parenMatch[2]}${parenMatch[3]}`;
  }
  return s.replace(/\s+/g, "");
}

/**
 * 標準化通訊地址：全形英數轉半形、「臺」轉「台」、壓縮空白。
 * @param {string|null|undefined} rawAddress
 * @returns {string}
 */
function normalizeAddress(rawAddress) {
  if (rawAddress === null || rawAddress === undefined) return "";
  const trimmed = String(rawAddress).trim();
  if (!trimmed || trimmed === "null" || trimmed === "未提供" || trimmed === "未註明" || trimmed === "無") {
    return "";
  }
  const half = toHalfWidthAlnum(trimmed);
  return half.replace(/臺/g, "台").replace(/\s+/g, " ").trim();
}

/**
 * 解析所屬部門，合法值為 青年部 / 大學生 / 男子部 / 婦女部，預設 "青年部"。
 * @param {string|null|undefined} rawPart
 * @returns {"青年部"|"大學生"|"男子部"|"婦女部"}
 */
function resolveAdmissionPart(rawPart) {
  const clean = String(rawPart || "").trim();
  if (!clean || clean === "null") return "青年部";
  if (clean.includes("大學")) return "大學生";
  if (clean.includes("男子")) return "男子部";
  if (clean.includes("婦女") || clean.includes("婦人")) return "婦女部";
  if (clean.includes("青年")) return "青年部";
  return "青年部";
}

function countSingleDiff(a, b) {
  if (a.length !== b.length) return 99;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) diff++;
    if (diff > 1) return diff;
  }
  return diff;
}

/**
 * 將 OCR 姓名與現有 Firestore `member` 名冊進行異體字／簡稱／1字手寫錯字對齊。
 * @param {string|null|undefined} rawName
 * @param {Array<Object>} memberDocs
 * @returns {string}
 */
function alignNameToMemberBook(rawName, memberDocs = []) {
  const cleaned = cleanPersonName(rawName);
  if (!cleaned) return "";

  const validMembers = (Array.isArray(memberDocs) ? memberDocs : []).filter(
    (m) => m && typeof m.name === "string" && m.name.trim() !== ""
  );
  if (validMembers.length === 0) return cleaned;

  const cleanedVar = normalizeCjkVariants(cleaned);

  // 1. 異體字正規化後的精準比對
  const exactMatch = validMembers.find(
    (m) => normalizeCjkVariants(cleanPersonName(m.name)) === cleanedVar
  );
  if (exactMatch) {
    return exactMatch.name.trim();
  }

  // 2. 複用 nameResolver 唯一簡稱/包含匹配
  const viaResolver = normalizeToDbMemberName(cleaned, validMembers);
  if (viaResolver !== cleaned) {
    return viaResolver;
  }

  // 3. 3 字以上手寫單字誤讀容錯（必須在全名冊中唯一命中）
  if (cleanedVar.length >= 3) {
    const fuzzyMatches = Array.from(
      new Set(
        validMembers
          .filter((m) => countSingleDiff(cleanedVar, normalizeCjkVariants(cleanPersonName(m.name))) === 1)
          .map((m) => m.name.trim())
      )
    );
    if (fuzzyMatches.length === 1) {
      return fuzzyMatches[0];
    }
  }

  return cleaned;
}

/**
 * 檢查名冊中是否已存在相同成員（同名且出生日／入信日／手機任一符合），防止重複拍願書建檔。
 * @param {Array<Object>} memberDocs
 * @param {{ name: string, born?: string|null, joinDate?: string|null, phone?: string|null }} candidate
 * @returns {Object|null}
 */
function findDuplicateMember(memberDocs = [], candidate = {}) {
  const candName = normalizeCjkVariants(cleanPersonName(candidate.name));
  if (!candName) return null;

  const candBorn = normalizeAdmissionDate(candidate.born);
  const candJoin = normalizeAdmissionDate(candidate.joinDate);
  const candPhone = normalizeMobilePhone(candidate.phone);

  for (const m of Array.isArray(memberDocs) ? memberDocs : []) {
    if (!m || !m.name) continue;
    const mName = normalizeCjkVariants(cleanPersonName(m.name));
    if (mName !== candName) continue;

    const mBorn = normalizeAdmissionDate(m.born);
    const mIdBase = String(m.id || "").replace(/A+$/, "");
    const mPhone = normalizeMobilePhone(m.phone);

    if (candBorn && mBorn && candBorn === mBorn) {
      return m;
    }
    if (candJoin && mIdBase && candJoin === mIdBase) {
      return m;
    }
    if (candPhone && mPhone && candPhone === mPhone) {
      return m;
    }
  }

  return null;
}

function matchLeaderAlias(name, validLeaders = []) {
  const clean = normalizeCjkVariants(cleanPersonName(name));
  if (!clean) return "";
  for (const l of validLeaders) {
    const cleanLeader = normalizeCjkVariants(String(l || "").trim());
    if (!cleanLeader) continue;
    if (clean === cleanLeader || clean.endsWith(cleanLeader) || clean.includes(cleanLeader)) {
      return String(l).trim();
    }
  }
  return "";
}

/**
 * 依據介紹人（優先看第 2 位實際介紹人，再看第 1 位導師）或上傳幹部資料自動推斷所屬組長 (leader)。
 * @param {{ alignedGuides?: string[], memberDocs?: Object[], editorDetail?: Object|null, validLeaders?: string[] }} opts
 * @returns {string}
 */
function inferMemberLeader({
  alignedGuides = [],
  memberDocs = [],
  editorDetail = null,
  validLeaders = []
} = {}) {
  const guides = Array.isArray(alignedGuides) ? alignedGuides.filter(Boolean) : [];
  const members = Array.isArray(memberDocs) ? memberDocs : [];
  const leadersList = Array.isArray(validLeaders) ? validLeaders.filter(Boolean) : [];

  // 1. 反序檢查介紹人（優先第 2 位實際介紹人，再檢查第 1 位導師）
  for (let i = guides.length - 1; i >= 0; i--) {
    const gName = cleanPersonName(guides[i]);
    if (!gName) continue;

    if (leadersList.length > 0) {
      const directLeader = matchLeaderAlias(gName, leadersList);
      if (directLeader) return directLeader;
    }

    const gVar = normalizeCjkVariants(gName);
    const gDoc = members.find(
      (m) => m && normalizeCjkVariants(cleanPersonName(m.name)) === gVar
    );
    if (gDoc && gDoc.leader && String(gDoc.leader).trim()) {
      const candidateLeader = String(gDoc.leader).trim();
      if (leadersList.length === 0 || leadersList.includes(candidateLeader)) {
        return candidateLeader;
      }
      const mapped = matchLeaderAlias(candidateLeader, leadersList);
      if (mapped) return mapped;
    }
  }

  // 2. 回退檢查上傳幹部資訊 (info/editors)
  if (editorDetail && typeof editorDetail === "object") {
    const candidates = [
      editorDetail.alias,
      editorDetail.group ? String(editorDetail.group).replace(/組$/, "") : "",
      editorDetail.name
    ].filter(Boolean);

    for (const cand of candidates) {
      if (leadersList.length > 0) {
        const matched = matchLeaderAlias(cand, leadersList);
        if (matched) return matched;
      } else {
        return String(cand).trim();
      }
    }
  }

  return "";
}

const PENDING_ADMISSION_TTL_MS = 15 * 60 * 1000;

function stripBotMention(rawText) {
  return String(rawText || "").replace(/@shumei\s+helper/gi, "").trim();
}

function stripDateReplyPrefix(rawText) {
  const withoutMention = toHalfWidthAlnum(stripBotMention(rawText)).trim();
  return withoutMention
    .replace(/^(?:入信日期|入信日|補入信日期|補日期|日期|確認日期|確認)\s*[:：]?\s*/, "")
    .trim();
}

/**
 * 解析幹部針對待補入信日期之暫存願書所回覆的日期文字。
 * @param {string|null|undefined} rawText
 * @param {Date|string|number} [now]
 * @returns {string|null} YYYY-MM-DD 或 null
 */
function parsePendingAdmissionDateReply(rawText, now = new Date()) {
  const cleaned = stripDateReplyPrefix(rawText);
  if (!cleaned) return null;
  if (/^(?:今天|今日)$/.test(cleaned)) {
    return getTodayTaipeiDateStr(now);
  }
  return normalizeAdmissionDate(cleaned);
}

/**
 * 判斷訊息格式是否像是使用者嘗試輸入日期（即使月份或日數無效）。
 * @param {string|null|undefined} rawText
 * @returns {boolean}
 */
function looksLikeDateAttempt(rawText) {
  const cleaned = stripDateReplyPrefix(rawText);
  if (!cleaned) return false;
  return /^(?:(?:令和|平成|昭和)\s*(?:元|\d{1,2})\s*[年/\-.]\s*\d{1,2}\s*[月/\-.]\s*\d{1,2}\s*日?|民國\s*\d{1,3}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日?|\d{1,4}\s*(?:年|[\/.\-])\s*\d{1,2}\s*(?:月|[\/.\-])\s*\d{1,2}\s*日?|\d{7,8})$/.test(cleaned);
}

/**
 * 判斷是否為取消待補日期暫存願書指令。
 * @param {string|null|undefined} rawText
 * @returns {boolean}
 */
function isCancelPendingAdmissionCmd(rawText) {
  const cleaned = stripBotMention(rawText);
  return /^(?:取消|取消建檔|取消願書|作廢|不用了|先不要)$/.test(cleaned);
}

/**
 * 檢查待補入信日期暫存資料是否仍在 15 分鐘有效期限內。
 * @param {object|null|undefined} pendingData
 * @param {number} [nowMs]
 * @returns {boolean}
 */
function isPendingAdmissionActive(pendingData, nowMs = Date.now()) {
  return Boolean(
    pendingData &&
    pendingData.name &&
    Number.isFinite(Number(pendingData.expiresAtMs)) &&
    Number(pendingData.expiresAtMs) > nowMs
  );
}

module.exports = {
  detectImageMimeType,
  normalizeAdmissionDate,
  getTodayTaipeiDateStr,
  normalizeCjkVariants,
  cleanPersonName,
  normalizeMobilePhone,
  normalizeLandlineTel,
  normalizeAddress,
  resolveAdmissionPart,
  alignNameToMemberBook,
  findDuplicateMember,
  inferMemberLeader,
  PENDING_ADMISSION_TTL_MS,
  parsePendingAdmissionDateReply,
  looksLikeDateAttempt,
  isCancelPendingAdmissionCmd,
  isPendingAdmissionActive
};
