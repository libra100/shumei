/**
 * authHandlers.js - 幹部權限綁定 (Google + 密碼)、農法工作人員驗證與無個資公開名冊同步模組
 *
 * 核心職責：
 * 1. 正規化 Email，並安全計算 `info/editors` 與 `info/admins` 權限同步。
 * 2. 區分「可編輯幹部 (`canEdit: true`)」與「唯讀幹部 (`canEdit: false`)」。
 * 3. 從 `member` 集合建立零個資 (PII-free) 公開名冊 `info/member_directory`，供一般信徒選單使用。
 */

const admin = require("firebase-admin");
const crypto = require("crypto");

/**
 * 以常數時間比較輸入密碼與系統設定密碼（先經 SHA-256 雜湊避免長度外洩）。
 * 若任一端為空字串或非有效字串，一律回傳 false（fail-closed）。
 * @param {string} inputPass
 * @param {string} storedPass
 * @returns {boolean}
 */
function timingSafePasswordEqual(inputPass, storedPass) {
  const input = typeof inputPass === "string" ? inputPass.trim() : String(inputPass || "").trim();
  const stored = typeof storedPass === "string" ? storedPass.trim() : String(storedPass || "").trim();
  if (!input || !stored) return false;
  const a = crypto.createHash("sha256").update(input, "utf8").digest();
  const b = crypto.createHash("sha256").update(stored, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * 安全比對既有幹部鍵值：
 * 1. 優先精準比對 key、name、alias、editorList 與 youthLeaders。
 * 2. 僅在輸入為 3 字以上全名時，允許對既有 2 字以上簡稱做姓氏前綴升級匹配
 *    （例如既有「松恩」→ 輸入「蔡松恩」；禁止「蔡松」反向匹配「蔡松恩」之任意子字串劫持）。
 *
 * @param {string} cleanName
 * @param {Object} editorsMap
 * @param {Array<string>} editorList
 * @param {Array<string>} youthLeaders
 * @returns {{ matchedTargetKey: string|null, matchedFromListOnly: boolean }}
 */
function findMatchingCadreKey(cleanName, editorsMap = {}, editorList = [], youthLeaders = []) {
  // 1. 精準比對 editorsMap（key / name / alias）
  for (const [key, item] of Object.entries(editorsMap || {})) {
    const rec = item || {};
    const alias = String(rec.alias || "").trim();
    const itemName = String(rec.name || key).trim();
    if (key === cleanName || itemName === cleanName || (alias && alias === cleanName)) {
      return { matchedTargetKey: key, matchedFromListOnly: false };
    }
  }
  // 2. 精準比對 editorList / youthLeaders
  for (const item of editorList) {
    if (item === cleanName) {
      return { matchedTargetKey: item, matchedFromListOnly: true };
    }
  }
  for (const yl of youthLeaders) {
    if (yl === cleanName) {
      return { matchedTargetKey: yl, matchedFromListOnly: true };
    }
  }
  // 3. 安全簡稱升級：輸入長度 >= 3 且以既有長度 >= 2 的簡稱/姓名結尾（例如「松恩」→「蔡松恩」）
  if (cleanName.length >= 3) {
    for (const [key, item] of Object.entries(editorsMap || {})) {
      const rec = item || {};
      const alias = String(rec.alias || "").trim();
      if (key.length >= 2 && cleanName.endsWith(key)) {
        return { matchedTargetKey: key, matchedFromListOnly: false };
      }
      if (alias.length >= 2 && cleanName.endsWith(alias)) {
        return { matchedTargetKey: key, matchedFromListOnly: false };
      }
    }
    for (const item of editorList) {
      if (typeof item === "string" && item.length >= 2 && cleanName.endsWith(item)) {
        return { matchedTargetKey: item, matchedFromListOnly: true };
      }
    }
    for (const yl of youthLeaders) {
      if (typeof yl === "string" && yl.length >= 2 && cleanName.endsWith(yl)) {
        return { matchedTargetKey: yl, matchedFromListOnly: true };
      }
    }
  }
  return { matchedTargetKey: null, matchedFromListOnly: false };
}

/**
 * 將 Email 正規化為去空白小寫字串
 * @param {string} email
 * @returns {string}
 */
function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

/**
 * 過濾所有敏感個資 (電話、地址、生日、備註)，僅保留公開分組與姓名查詢欄位
 * @param {string} docId
 * @param {Object} data
 * @returns {{ id: string, name: string, leader: string, part: string, guide: Array<string> }|null}
 */
function buildMemberDirectoryEntry(docId, data = {}) {
  const cleanName = typeof data.name === "string" ? data.name.trim() : "";
  if (!docId || !cleanName) return null;

  let guideList = [];
  if (Array.isArray(data.guide)) {
    guideList = data.guide.map((g) => String(g || "").trim()).filter(Boolean);
  } else if (typeof data.guide === "string" && data.guide.trim()) {
    guideList = [data.guide.trim()];
  }

  return {
    id: String(docId),
    name: cleanName,
    leader: typeof data.leader === "string" ? data.leader.trim() : "",
    part: typeof data.part === "string" ? data.part.trim() : "",
    guide: guideList
  };
}

/**
 * 依據 `editors` 權限與 `active` 狀態計算應同步寫入 `info/admins.emails` 的可編輯白名單。
 * - 保留原本就存在於 `existingAdminsEmails` 且未被 `editors` 停用或降為唯讀之管理員信箱。
 * - 自動納入所有啟用且 `canEdit === true` 的幹部信箱。
 * - 移除已被停用 (`active === false`) 或降為唯讀 (`canEdit === false`) 之信箱。
 *
 * @param {Array<string>} existingAdminsEmails
 * @param {Object} editorsMap
 * @returns {Array<string>}
 */
function computeSyncedAdminsEmails(existingAdminsEmails = [], editorsMap = {}) {
  const activeEditableSet = new Set();
  const nonEditableOrInactiveSet = new Set();

  Object.values(editorsMap || {}).forEach((editor) => {
    if (!editor || typeof editor !== "object") return;
    const em = normalizeEmail(editor.email);
    if (!em) return;
    if (editor.active !== false && editor.canEdit === true) {
      activeEditableSet.add(em);
      nonEditableOrInactiveSet.delete(em);
    } else {
      if (!activeEditableSet.has(em)) {
        nonEditableOrInactiveSet.add(em);
      }
    }
  });

  const merged = [];
  const seen = new Set();

  (Array.isArray(existingAdminsEmails) ? existingAdminsEmails : []).forEach((raw) => {
    const em = normalizeEmail(raw);
    if (!em || nonEditableOrInactiveSet.has(em) || seen.has(em)) return;
    seen.add(em);
    merged.push(em);
  });

  activeEditableSet.forEach((em) => {
    if (!seen.has(em)) {
      seen.add(em);
      merged.push(em);
    }
  });

  return merged;
}

/**
 * 依據既有 `info/editors`、`info/admins` 與 `info/youth.leader` 解析並建立幹部 Google 帳號綁定結果。
 *
 * 編輯權限規則：
 * - 若命中既有幹部且已明確設定 boolean `canEdit`，沿用原設定。
 * - 若為既有幹部或小組長名單成員且未設定 `canEdit`（歷史資料相容），預設 `canEdit = true`。
 * - 若已在 `info/admins.emails` 白名單，預設 `canEdit = true`。
 * - 若為自行輸入的全新名字（不在既有名單內），預設為唯讀幹部 `canEdit = false`，須由管理員核准開放編輯。
 *
 * @param {Object} existingEditorsData
 * @param {Object} existingAdminsData
 * @param {Array<string>} youthLeaders
 * @param {Object} bindingInput { email, uid, inputName, nowStr }
 */
function resolveCadreBinding(
  existingEditorsData = {},
  existingAdminsData = {},
  youthLeaders = [],
  { email, uid, inputName, nowStr } = {}
) {
  const emailLower = normalizeEmail(email);
  const cleanUid = String(uid || "").trim();
  const cleanName = String(inputName || "").trim();
  const timestampStr = nowStr || new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });

  if (!emailLower) {
    throw new Error("Missing verified Google email");
  }
  if (!cleanName) {
    throw new Error("Missing cadre name");
  }

  const safeYouthLeaders = Array.isArray(youthLeaders) ? [...youthLeaders] : [];
  let editorList = Array.isArray(existingEditorsData.editorList)
    ? [...existingEditorsData.editorList]
    : [...safeYouthLeaders];
  const editorsMap = { ...(existingEditorsData.editors || {}) };
  const lineUserIdToName = { ...(existingEditorsData.lineUserIdToName || {}) };
  const emailToName = { ...(existingEditorsData.emailToName || {}) };
  const existingAdminsEmails = Array.isArray(existingAdminsData.emails)
    ? existingAdminsData.emails
    : [];
  const existingAdminsLowerSet = new Set(existingAdminsEmails.map(normalizeEmail).filter(Boolean));

  // 1. 安全比對既有幹部 (精準比對優先，僅允許全名以既有簡稱結尾之升級匹配)
  const { matchedTargetKey, matchedFromListOnly } = findMatchingCadreKey(
    cleanName,
    editorsMap,
    editorList,
    safeYouthLeaders
  );

  let finalNameKey = cleanName;
  let inheritedData = {};

  if (matchedTargetKey) {
    inheritedData = editorsMap[matchedTargetKey] ? { ...editorsMap[matchedTargetKey] } : {};
    const existingBoundEmail = normalizeEmail(inheritedData.email);
    if (existingBoundEmail && existingBoundEmail !== emailLower) {
      const err = new Error("此幹部姓名已綁定其他 Google 帳號，如需更換請先由管理員於幹部管理頁解除原綁定。");
      err.code = "ALREADY_BOUND";
      err.statusCode = 409;
      throw err;
    }
    if (cleanName.length > matchedTargetKey.length) {
      // 由短簡稱升級為完整姓名，遷移原紀錄與映射
      finalNameKey = cleanName;
      inheritedData.alias = inheritedData.alias || matchedTargetKey;
      delete editorsMap[matchedTargetKey];
      editorList = editorList.map((n) => (n === matchedTargetKey ? finalNameKey : n));
      Object.keys(lineUserIdToName).forEach((lUid) => {
        if (lineUserIdToName[lUid] === matchedTargetKey) {
          lineUserIdToName[lUid] = finalNameKey;
        }
      });
      Object.keys(emailToName).forEach((emKey) => {
        if (emailToName[emKey] === matchedTargetKey) {
          emailToName[emKey] = finalNameKey;
        }
      });
    } else {
      finalNameKey = matchedTargetKey;
      if (cleanName !== finalNameKey && !inheritedData.alias) {
        inheritedData.alias = cleanName;
      }
    }
  }

  if (!editorList.includes(finalNameKey)) {
    editorList.push(finalNameKey);
  }
  editorList = Array.from(new Set(editorList));

  // 2. 決定編輯權限 (canEdit)
  const inAdminsBefore = existingAdminsLowerSet.has(emailLower);
  let canEdit = false;
  if (typeof inheritedData.canEdit === "boolean") {
    canEdit = inheritedData.canEdit;
  } else if (matchedTargetKey || matchedFromListOnly || inAdminsBefore) {
    canEdit = true;
  } else {
    // 非既有名單內的新建幹部帳號，預設為唯讀幹部 (需管理員開啟編輯)
    canEdit = false;
  }

  // 若此 Email 曾綁定於其他人名底下，清理舊的 emailToName 與舊欄位上的重複綁定
  Object.keys(emailToName).forEach((emKey) => {
    if (normalizeEmail(emKey) === emailLower && emailToName[emKey] !== finalNameKey) {
      delete emailToName[emKey];
    }
  });
  const replacedOldEmails = new Set();
  if (inheritedData.email) {
    const oldEmLower = normalizeEmail(inheritedData.email);
    if (oldEmLower && oldEmLower !== emailLower) {
      delete emailToName[oldEmLower];
      replacedOldEmails.add(oldEmLower);
    }
  }

  const roleTitle = inheritedData.roleTitle || (canEdit ? "小組長" : "青年幹部");
  const group = inheritedData.group || (finalNameKey.includes("組") ? finalNameKey : `${inheritedData.alias || finalNameKey}組`);
  const compositeRole = inheritedData.role || `${roleTitle} • ${group}`;

  editorsMap[finalNameKey] = {
    ...inheritedData,
    name: finalNameKey,
    email: emailLower,
    googleUid: cleanUid,
    googleBoundAt: inheritedData.googleBoundAt || timestampStr,
    canEdit,
    active: true,
    roleTitle,
    group,
    role: compositeRole
  };

  emailToName[emailLower] = finalNameKey;

  const filteredExistingAdmins = existingAdminsEmails.filter(
    (raw) => !replacedOldEmails.has(normalizeEmail(raw))
  );
  const adminsEmails = computeSyncedAdminsEmails(filteredExistingAdmins, editorsMap);

  return {
    finalNameKey,
    canEdit,
    email: emailLower,
    editorList,
    editorsMap,
    lineUserIdToName,
    emailToName,
    adminsEmails
  };
}

/**
 * 重新建構並寫入零個資公開名冊 `info/member_directory`
 * @param {FirebaseFirestore.Firestore} db
 */
async function rebuildMemberDirectory(db) {
  const snapshot = await db.collection("member").get();
  const entries = [];
  snapshot.forEach((doc) => {
    const entry = buildMemberDirectoryEntry(doc.id, doc.data());
    if (entry) {
      entries.push(entry);
    }
  });

  entries.sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));

  await db.collection("info").doc("member_directory").set({
    members: entries,
    count: entries.length,
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  });

  return entries.length;
}

/**
 * 彈性解析 LINE「幹部認證」指令，相容中括號（全/半形、混用）、有無空白、換行與純查詢格式。
 * @param {string} rawText
 * @returns {{ isAuthIntent: boolean, isValid: boolean, password?: string, name?: string }}
 */
function parseEditorAuthCommand(rawText) {
  const cleaned = String(rawText || "").replace(/@shumei\s+helper/gi, "").trim();
  if (!cleaned) return { isAuthIntent: false, isValid: false };

  const prefixMatch = cleaned.match(/^(?:幹部認證|綁定幹部|編輯認證)([\s\S]*)$/);
  if (!prefixMatch) return { isAuthIntent: false, isValid: false };

  const afterCmd = prefixMatch[1];
  // 僅當指令後接空白、冒號、括號、結尾，或短語助詞（如「幹部認證啊」）時視為認證意圖
  if (afterCmd && !/^(?:[:：\s\[［【(（]|(?:啊|呢|嗎|怎麼用|教學|格式)?$)/.test(afterCmd)) {
    return { isAuthIntent: false, isValid: false };
  }

  const rest = afterCmd.replace(/^[:：\s]+/, "").trim();
  if (!rest || /^(?:啊|呢|嗎|怎麼用|教學|格式)$/.test(rest)) {
    return { isAuthIntent: true, isValid: false };
  }

  const stripOuterBrackets = (s) => {
    const trimmed = String(s || "").trim();
    const m = trimmed.match(/^[\[［【(（]\s*(.+?)\s*[\]］】)）]$/);
    return m ? m[1].trim() : trimmed;
  };

  // 1. 密碼有加括號（全/半形/混用皆可，括號後有無空白皆可）
  let match = rest.match(/^[\[［【(（]\s*([^\[\]［］【】()（）\s]+)\s*[\]］】)）][\s:：]*(.+)$/s);
  if (match) {
    const password = match[1].trim();
    const name = stripOuterBrackets(match[2]);
    if (password && name) {
      return { isAuthIntent: true, isValid: true, password, name };
    }
    return { isAuthIntent: true, isValid: false };
  }

  // 2. 標準空白／換行分隔
  match = rest.match(/^([^\s\[［【(（\]］】)）]+)[\s]+(.+)$/s);
  if (match) {
    const password = match[1].trim();
    const name = stripOuterBrackets(match[2]);
    if (password && name) {
      return { isAuthIntent: true, isValid: true, password, name };
    }
  }

  return { isAuthIntent: true, isValid: false };
}

/**
 * 安全解析並建立 LINE 幹部綁定結果：
 * - 精準比對優先，僅允許全名以既有簡稱結尾之安全升級（防止 2 字子字串劫持）。
 * - 若目標幹部已綁定其他 LINE userId，回傳 `{ conflict: true, matchedTargetKey }` 拒絕覆蓋。
 * - 若為非既有名單內之全新名字，預設 `canEdit: false`（須由管理員核准編輯權限）。
 *
 * @param {Object} existingEditorsData
 * @param {Array<string>} youthLeaders
 * @param {Object} bindingInput { userId, userName, inputName, nowStr }
 */
function resolveLineEditorBinding(
  existingEditorsData = {},
  youthLeaders = [],
  { userId, userName, inputName, nowStr } = {}
) {
  const cleanUserId = String(userId || "").trim();
  const cleanName = String(inputName || "").trim();
  const displayName = String(userName || "").trim() || "發言者";
  const timestampStr = nowStr || new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });

  if (!cleanUserId) {
    throw new Error("Missing LINE userId");
  }
  if (!cleanName) {
    throw new Error("Missing cadre name");
  }

  const safeYouthLeaders = Array.isArray(youthLeaders) ? [...youthLeaders] : [];
  let editorList = Array.isArray(existingEditorsData.editorList)
    ? [...existingEditorsData.editorList]
    : [...safeYouthLeaders];
  const editorsMap = { ...(existingEditorsData.editors || {}) };
  const lineUserIdToName = { ...(existingEditorsData.lineUserIdToName || {}) };
  const emailToName = { ...(existingEditorsData.emailToName || {}) };

  const { matchedTargetKey } = findMatchingCadreKey(
    cleanName,
    editorsMap,
    editorList,
    safeYouthLeaders
  );

  let finalNameKey = cleanName;
  let inheritedData = {};

  if (matchedTargetKey) {
    inheritedData = editorsMap[matchedTargetKey] ? { ...editorsMap[matchedTargetKey] } : {};
    const existingLineUid = String(inheritedData.lineUserId || "").trim();
    if (existingLineUid && existingLineUid !== cleanUserId) {
      return {
        conflict: true,
        matchedTargetKey
      };
    }

    if (cleanName.length > matchedTargetKey.length) {
      finalNameKey = cleanName;
      inheritedData.alias = inheritedData.alias || matchedTargetKey;
      delete editorsMap[matchedTargetKey];
      editorList = editorList.map((n) => (n === matchedTargetKey ? finalNameKey : n));
      Object.keys(lineUserIdToName).forEach((lUid) => {
        if (lineUserIdToName[lUid] === matchedTargetKey) {
          lineUserIdToName[lUid] = finalNameKey;
        }
      });
      Object.keys(emailToName).forEach((emKey) => {
        if (emailToName[emKey] === matchedTargetKey) {
          emailToName[emKey] = finalNameKey;
        }
      });
    } else {
      finalNameKey = matchedTargetKey;
      if (cleanName !== finalNameKey && !inheritedData.alias) {
        inheritedData.alias = cleanName;
      }
    }
  }

  if (!editorList.includes(finalNameKey)) {
    editorList.push(finalNameKey);
  }
  editorList = Array.from(new Set(editorList));

  // 清除同一 LINE userId 先前指向其他名稱的舊映射
  Object.keys(lineUserIdToName).forEach((lUid) => {
    if (lUid === cleanUserId && lineUserIdToName[lUid] !== finalNameKey) {
      delete lineUserIdToName[lUid];
    }
  });

  const canEdit = typeof inheritedData.canEdit === "boolean"
    ? inheritedData.canEdit
    : Boolean(matchedTargetKey);
  const roleTitle = inheritedData.roleTitle || (canEdit ? "小組長" : "青年幹部");
  const group = inheritedData.group || (finalNameKey.includes("組") ? finalNameKey : `${inheritedData.alias || finalNameKey}組`);
  const compositeRole = inheritedData.role || `${roleTitle} • ${group}`;

  editorsMap[finalNameKey] = {
    ...inheritedData,
    name: finalNameKey,
    lineDisplayName: displayName,
    lineUserId: cleanUserId,
    role: compositeRole,
    roleTitle,
    group,
    canEdit,
    active: true,
    verifiedAt: timestampStr
  };

  lineUserIdToName[cleanUserId] = finalNameKey;

  return {
    conflict: false,
    finalNameKey,
    alias: inheritedData.alias || "",
    group,
    canEdit,
    editorList,
    editorsMap,
    lineUserIdToName,
    emailToName
  };
}

module.exports = {
  normalizeEmail,
  timingSafePasswordEqual,
  buildMemberDirectoryEntry,
  computeSyncedAdminsEmails,
  findMatchingCadreKey,
  resolveCadreBinding,
  resolveLineEditorBinding,
  rebuildMemberDirectory,
  parseEditorAuthCommand
};
