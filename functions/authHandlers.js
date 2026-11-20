/**
 * authHandlers.js - 幹部權限綁定 (Google + 密碼)、農法工作人員驗證與無個資公開名冊同步模組
 *
 * 核心職責：
 * 1. 正規化 Email，並安全計算 `info/editors` 與 `info/admins` 權限同步。
 * 2. 區分「可編輯幹部 (`canEdit: true`)」與「唯讀幹部 (`canEdit: false`)」。
 * 3. 從 `member` 集合建立零個資 (PII-free) 公開名冊 `info/member_directory`，供一般信徒選單使用。
 */

const admin = require("firebase-admin");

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

  // 1. 智慧比對既有幹部 (支援 Key、name、alias 及 >= 2 字之子字串/簡稱對應)
  let matchedTargetKey = null;
  for (const [key, item] of Object.entries(editorsMap)) {
    const rec = item || {};
    const alias = String(rec.alias || "").trim();
    const itemName = String(rec.name || key).trim();
    if (key === cleanName || itemName === cleanName || (alias && alias === cleanName)) {
      matchedTargetKey = key;
      break;
    }
    if (cleanName.length >= 2 && (key.includes(cleanName) || cleanName.includes(key))) {
      matchedTargetKey = key;
      break;
    }
  }

  let matchedFromListOnly = false;
  if (!matchedTargetKey) {
    for (const item of editorList) {
      if (item === cleanName || (cleanName.length >= 2 && (item.includes(cleanName) || cleanName.includes(item)))) {
        matchedTargetKey = item;
        matchedFromListOnly = true;
        break;
      }
    }
  }
  if (!matchedTargetKey) {
    for (const yl of safeYouthLeaders) {
      if (yl === cleanName || (cleanName.length >= 2 && (yl.includes(cleanName) || cleanName.includes(yl)))) {
        matchedTargetKey = yl;
        matchedFromListOnly = true;
        break;
      }
    }
  }

  let finalNameKey = cleanName;
  let inheritedData = {};

  if (matchedTargetKey) {
    inheritedData = editorsMap[matchedTargetKey] ? { ...editorsMap[matchedTargetKey] } : {};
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

module.exports = {
  normalizeEmail,
  buildMemberDirectoryEntry,
  computeSyncedAdminsEmails,
  resolveCadreBinding,
  rebuildMemberDirectory
};
