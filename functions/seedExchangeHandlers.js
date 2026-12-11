/**
 * seedExchangeHandlers.js - 秀明自然農法種子交換會後端核心邏輯與安全 API 處理模組
 *
 * 核心職責：
 * 1. 無 PII 外洩之提供者身分查驗（verifySeedProvider）：比對 seed_providers_registry（2,283人名冊），僅回傳單一本人去敏資訊與 2025-12 統計。
 * 2. 工作人員（farmStaff）專屬名冊查詢（searchSeedProviders）與集點卡／報到額度原子核發（grantParticipantQuota）。
 * 3. 離開掃碼確認領取（confirmSeedClaims）：Firestore Transaction 原子檢查剩餘額度（防超額）、扣減種子庫存、寫入 SeedExchange/SeedExchange/Receive 與核銷。
 * 4. 官方流水序號生成（getNextSeedSeq，相容官方 getNextSeq 規範）。
 * 5. 批次上傳已整理種子（batchUploadSeeds）：自動去敏寫入 Provide + seed_temp_catalog（並可選寫入 seed_temp_vault）。
 * 6. 個人「提供」與「領取」雙清單聚合查詢（getMySeedHistory）：整合 2025-12 歷史備份與本次即時紀錄。
 */

const admin = require("firebase-admin");
const crypto = require("crypto");
const {
  createGeminiClient,
  callGeminiSafe,
  parseGeminiJson,
  SEED_PHOTO_RECOGNIZE_CONFIG
} = require("./geminiClient");

const PROVIDE_COLLECTION_PATH = "SeedExchange/SeedExchange/Provide";
const RECEIVE_COLLECTION_PATH = "SeedExchange/SeedExchange/Receive";
const COUNTERS_DOC_PATH = "SeedExchange/counters";
const MAX_STAMP_CARD_POINTS = 5;
const MAX_SEED_PHOTO_BASE64_BYTES = 6 * 1024 * 1024;
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic"
]);
const ALLOWED_FAMILY_CODES = new Set([
  "CU", "FA", "PO", "BR", "SO", "AS", "MA", "LA",
  "AP", "AM", "AL", "CO", "PG", "LI", "AR", "ZI", "ZZ"
]);
const TAIWAN_REGION_CODE_TO_NAME = Object.freeze({
  TW01: "基隆市",
  TW02: "台北市",
  TW03: "新北市",
  TW04: "桃園市",
  TW05: "新竹市",
  TW06: "新竹縣",
  TW07: "苗栗縣",
  TW08: "台中市",
  TW09: "彰化縣",
  TW10: "南投縣",
  TW11: "雲林縣",
  TW12: "嘉義市",
  TW13: "嘉義縣",
  TW14: "台南市",
  TW15: "高雄市",
  TW16: "屏東縣",
  TW17: "宜蘭縣",
  TW18: "花蓮縣",
  TW19: "台東縣",
  TW20: "澎湖縣",
  TW21: "金門縣",
  TW22: "連江縣"
});
const INTERNATIONAL_REGION_CODE_TO_NAME = Object.freeze({
  PE: "秘魯",
  ES: "西班牙",
  US: "美國"
});

const ALLOWED_FARMING_METHODS = new Set(["S", "N", "O", "C"]);
const ALLOWED_STAFF_PROVIDE_STATUSES = new Set([
  "pending_review",
  "verified",
  "available",
  "fully_exchanged",
  "archived_to_bank",
  "rejected",
  "Editing",
  "已建檔流通"
]);
const ALLOWED_ENTRY_TYPES = new Set([
  "provider",
  "stamp_card",
  "existing_quota",
  "staff_walkin"
]);
const PII_FIELDS = ["phone", "email", "tel", "address", "adress", "claimantPhone"];

/**
 * 正規化台灣／國際電話號碼為純數字字串（支援 0912-345-678、+886-912-345-678、缺前導 0 之 9 碼手機）
 * @param {string} rawPhone
 * @returns {string}
 */
function normalizeTaiwanPhone(rawPhone) {
  const raw = String(rawPhone || "").trim();
  if (!raw) return "";
  const hasPlus = raw.startsWith("+");
  let digits = raw.replace(/\D/g, "");
  if (!digits) return "";

  if ((hasPlus || digits.length >= 11) && digits.startsWith("886")) {
    digits = "0" + digits.slice(3);
  }
  if (digits.length === 9 && digits.startsWith("9")) {
    digits = "0" + digits;
  }
  return digits;
}

/**
 * 嚴格比對輸入電話與名冊電話（防止空字串或短字串誤匹配，容許歷史 Excel 遺失單一前導 0）
 * @param {string} inputPhone
 * @param {string} storedPhone
 * @returns {boolean}
 */
function phonesMatch(inputPhone, storedPhone) {
  const a = normalizeTaiwanPhone(inputPhone);
  const b = normalizeTaiwanPhone(storedPhone);
  if (a.length < 7 || b.length < 7) return false;
  if (a === b) return true;
  if (("0" + a) === b || a === ("0" + b)) return true;
  // 部分舊檔可能為 8 碼缺少 '09' 僅剩後 8 碼，僅在輸入為 10 碼 09 開頭且後 8 碼完全吻合時才接受
  if (a.length === 10 && a.startsWith("09") && b.length === 8 && a.slice(2) === b) {
    return true;
  }
  return false;
}

/**
 * 遮蔽電話號碼（僅保留前後少數數字供本人確認）
 * @param {string} rawPhone
 * @returns {string}
 */
function maskPhone(rawPhone) {
  const digits = normalizeTaiwanPhone(rawPhone);
  if (digits.length >= 9) {
    return `${digits.slice(0, 4)}***${digits.slice(-3)}`;
  }
  if (digits.length >= 7) {
    return `${digits.slice(0, 2)}***${digits.slice(-2)}`;
  }
  return digits ? "***" : "";
}

/**
 * 去除所有敏感 PII 欄位
 * @param {Object} obj
 * @returns {Object}
 */
function stripPiiFields(obj = {}) {
  const clean = { ...obj };
  for (const field of PII_FIELDS) {
    delete clean[field];
  }
  return clean;
}

/**
 * 建立供民眾端報到確認使用之去敏農友檔案（嚴禁包含明碼電話與 Email）
 * @param {string} docId
 * @param {Object} data
 */
function sanitizeProviderPublicProfile(docId, data = {}) {
  return {
    id: String(data.id || docId || "").trim(),
    name: String(data.name || "").trim(),
    farm: String(data.farm || "").trim(),
    regionCode: String(data.regionCode || "").trim(),
    regionName: String(data.regionName || "").trim(),
    district: String(data.district || "").trim(),
    experience: String(data.experience || "").trim(),
    specialty: String(data.specialty || "").trim(),
    role: String(data.role || "").trim(),
    phoneMasked: maskPhone(data.phone)
  };
}

/**
 * 建立供工作人員（farmStaff）查驗用之農友摘要
 * @param {string} docId
 * @param {Object} data
 */
function sanitizeProviderStaffProfile(docId, data = {}) {
  return {
    id: String(data.id || docId || "").trim(),
    name: String(data.name || "").trim(),
    phone: String(data.phone || "").trim(),
    email: String(data.email || "").trim(),
    farm: String(data.farm || "").trim(),
    regionCode: String(data.regionCode || "").trim(),
    regionName: String(data.regionName || "").trim(),
    district: String(data.district || "").trim(),
    experience: String(data.experience || "").trim(),
    specialty: String(data.specialty || "").trim(),
    role: String(data.role || "").trim(),
    createDate: String(data.createDate || "").trim()
  };
}

/**
 * 正規化字串長度與空白
 */
function cleanStr(val, maxLen = 200) {
  return String(val === undefined || val === null ? "" : val).trim().slice(0, maxLen);
}

/**
 * 解析非負整數
 */
function toSafeInt(val, fallback, minVal, maxVal) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.trunc(num);
  if (rounded < minVal || rounded > maxVal) return fallback;
  return rounded;
}

/**
 * 建立符合 firestore.rules 契約之提供紀錄（Provide、seed_temp_catalog 無 PII；vault 僅保留 staff/owner 可見之聯絡資訊）
 * @param {Object} rawInput
 * @param {Object} ctx { uid, isStaff, docId, tempCode, eventSession, nowIso }
 */
function buildProvideRecord(rawInput = {}, ctx = {}) {
  const nowIso = ctx.nowIso || new Date().toISOString();
  const isStaff = Boolean(ctx.isStaff);
  const uid = cleanStr(ctx.uid || rawInput.uid || "", 128);
  const provider = cleanStr(rawInput.provider || rawInput.providerName || "", 100);
  const cropName = cleanStr(rawInput.cropName || rawInput.seedName || "", 200);

  if (!provider) {
    throw new Error("缺少提供者姓名 (provider)");
  }
  if (!cropName) {
    throw new Error("缺少作物／種子名稱 (cropName / seedName)");
  }

  const rawPackages = rawInput.numberOfPackages !== undefined
    ? rawInput.numberOfPackages
    : rawInput.packages;
  const packages = toSafeInt(rawPackages, NaN, 1, 10000);
  if (!Number.isFinite(packages)) {
    throw new Error(`包數必須為 1 ~ 10000 的整數 (cropName: ${cropName})`);
  }

  const claimedPackages = toSafeInt(rawInput.claimedPackages, 0, 0, packages);
  const remainingPackages = rawInput.remainingPackages !== undefined
    ? toSafeInt(rawInput.remainingPackages, Math.max(0, packages - claimedPackages), 0, packages)
    : Math.max(0, packages - claimedPackages);

  const cropFamilyCode = cleanStr(rawInput.cropFamilyCode || rawInput.family || "ZZ", 20).toUpperCase() || "ZZ";
  const cropFamilyName = cleanStr(rawInput.cropFamilyName || "", 100);
  const variety = cleanStr(rawInput.variety || rawInput.subVariety || "", 200);
  const varietyCode = cleanStr(rawInput.varietyCode || "", 20).toUpperCase();
  const varietyDisplayName = cleanStr(rawInput.varietyDisplayName || (variety ? `${cropName} ${variety}` : cropName), 200);
  const scientificName = cleanStr(rawInput.scientificName || "", 200);

  const rawMethod = cleanStr(rawInput.farmingMethodCode || rawInput.method || "S", 10).toUpperCase();
  const farmingMethodCode = ALLOWED_FARMING_METHODS.has(rawMethod) ? rawMethod : "S";
  const methodNameMap = {
    S: "秀明自然農法",
    N: "廣義自然農法",
    O: "有機栽培",
    C: "慣行農法"
  };
  const farmingMethod = cleanStr(rawInput.farmingMethod || methodNameMap[farmingMethodCode], 100);

  const regionCode = cleanStr(rawInput.regionCode || rawInput.region || "TW03", 20).toUpperCase() || "TW03";
  const regionName = cleanStr(rawInput.regionName || rawInput.county || "", 100);
  const district = cleanStr(rawInput.district || "", 100);
  const harvestDate = cleanStr(rawInput.harvestDate || nowIso.slice(0, 7), 64);
  const generation = toSafeInt(rawInput.generation, 1, 0, 1000);
  const grams = toSafeInt(rawInput.grams, packages * 5, 0, 1000000);
  const farm = cleanStr(rawInput.farm || "", 200);
  const providerId = cleanStr(rawInput.providerId || "", 64);
  const storageLocation = cleanStr(rawInput.storageLocation || "ST-04", 200);
  const notes = cleanStr(rawInput.notes || "", 2000);
  const traits = Array.isArray(rawInput.traits)
    ? rawInput.traits.map((t) => cleanStr(t, 60)).filter(Boolean).slice(0, 20)
    : [];

  const docId = cleanStr(ctx.docId || rawInput.documentId || rawInput.id || `prov_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`, 128);
  const tempCode = cleanStr(ctx.tempCode || rawInput.tempCode || rawInput.seedCode || `TMP-${nowIso.slice(2, 4)}${nowIso.slice(5, 7)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`, 128);
  const seedCode = cleanStr(rawInput.seedCode || rawInput.officialCode || "", 128);
  const packagingNumber = cleanStr(rawInput.packagingNumber || rawInput.legacyBatchNumber || "", 64);
  const eventSession = cleanStr(ctx.eventSession || rawInput.eventSession || nowIso.slice(0, 7), 64);
  const eventDate = cleanStr(rawInput.eventDate || nowIso.slice(0, 10), 64);

  let status = "pending_review";
  if (isStaff) {
    const requestedStatus = cleanStr(rawInput.status || "available", 50);
    status = ALLOWED_STAFF_PROVIDE_STATUSES.has(requestedStatus) ? requestedStatus : "available";
  }

  const catalogStatus = ["pending_review", "verified", "available", "fully_exchanged", "archived_to_bank", "rejected"].includes(status)
    ? status
    : "available";

  const source = cleanStr(rawInput.source || (isStaff ? "staff_batch" : "provider_intake"), 64);

  const provideDoc = stripPiiFields({
    id: docId,
    documentId: docId,
    provider,
    providerId,
    providerUid: uid,
    uid,
    editorUid: uid,
    packagingNumber,
    numberOfPackages: packages,
    packages,
    remainingPackages,
    claimedPackages,
    date: nowIso,
    eventDate,
    eventSession,
    status,
    seedCode,
    officialCode: seedCode,
    tempCode,
    cropName,
    seedName: cropName,
    subVariety: variety,
    variety,
    varietyDisplayName,
    cropFamilyCode,
    cropFamilyName,
    family: cropFamilyCode,
    varietyCode,
    scientificName,
    farmingMethod,
    farmingMethodCode,
    method: farmingMethodCode,
    generation,
    harvestDate,
    county: regionName,
    district,
    regionCode,
    regionName,
    region: regionCode,
    farm,
    grams,
    traits,
    storageLocation,
    notes,
    source,
    createdAt: nowIso,
    updatedAt: nowIso
  });

  const catalogDoc = stripPiiFields({
    id: docId,
    tempId: docId,
    tempCode,
    seedCode,
    officialCode: seedCode,
    seedName: cropName,
    family: cropFamilyCode,
    cropFamilyCode,
    cropFamilyName,
    variety,
    varietyCode,
    scientificName,
    harvestDate,
    generation,
    method: farmingMethodCode,
    packages,
    remainingPackages,
    claimedPackages,
    providerAlias: provider.split(/\s+/)[0] || provider,
    providerId,
    farm,
    region: regionCode,
    regionCode,
    regionName,
    traits,
    notes,
    storageLocation,
    eventSession,
    source,
    uid,
    status: catalogStatus,
    createdAt: nowIso,
    updatedAt: nowIso
  });

  const vaultDoc = {
    id: docId,
    tempId: docId,
    tempCode,
    seedCode,
    officialCode: seedCode,
    seedName: cropName,
    family: cropFamilyCode,
    cropFamilyCode,
    cropFamilyName,
    variety,
    varietyCode,
    scientificName,
    harvestDate,
    generation,
    method: farmingMethodCode,
    packages,
    remainingPackages,
    claimedPackages,
    grams,
    providerName: provider,
    providerId,
    farm,
    phone: cleanStr(rawInput.phone || "", 50),
    email: cleanStr(rawInput.email || "", 254),
    region: regionCode,
    regionCode,
    regionName,
    traits,
    notes,
    uid,
    status: catalogStatus,
    storageLocation,
    eventSession,
    source,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  return { docId, tempCode, seedCode, provideDoc, catalogDoc, vaultDoc };
}

/**
 * 計算參與者歷史已核發之集點卡額度總和（優先由 quotaLogs 的 stamp_card 紀錄累加，避免將提供者 1:1 種子額度混算）
 * @param {Object} existingData
 * @returns {number}
 */
function computeExistingStampCardQuota(existingData = {}) {
  const prevLogs = Array.isArray(existingData.quotaLogs) ? existingData.quotaLogs : [];
  const stampLogs = prevLogs.filter((l) => l && l.entryType === "stamp_card");
  if (stampLogs.length > 0) {
    const sum = stampLogs.reduce((acc, l) => acc + (Number(l.delta) || 0), 0);
    return Math.max(0, Math.trunc(sum));
  }
  if (existingData.entryType === "stamp_card") {
    return toSafeInt(existingData.quota, 0, 0, 1000);
  }
  return 0;
}

/**
 * 計算工作人員核發／累加額度後的 participant 更新內容（純函式）
 * 規則：
 * - 種子一換一：提供者（entryType === 'provider'）依實際提供總包數 1:1 核發，不受 5 包上限限制。
 * - 集點卡最高 5 點（最多換 5 包）：stampPoints 嚴格限 0..5；當 entryType === 'stamp_card' 或 verifyStampCard === true 時，
 *   集點卡單次／累計核額不得超過 5 包（超過拋出 400 STAMP_CARD_LIMIT_EXCEEDED；若同時為提供者則僅限縮集點卡部分）。
 * @param {Object} existingData
 * @param {Object} grantInput
 */
function computeQuotaGrant(existingData = {}, grantInput = {}) {
  let mode = grantInput.mode === "add" ? "add" : "set";
  let rawQuota = grantInput.quota;
  if (grantInput.setQuota !== undefined && grantInput.setQuota !== null && grantInput.setQuota !== "") {
    mode = "set";
    rawQuota = grantInput.setQuota;
  } else if (grantInput.addQuota !== undefined && grantInput.addQuota !== null && grantInput.addQuota !== "") {
    mode = "add";
    rawQuota = grantInput.addQuota;
  }

  const amount = toSafeInt(rawQuota, NaN, 0, 1000);
  if (!Number.isFinite(amount)) {
    throw Object.assign(new Error("額度必須為 0 ~ 1000 的整數"), { statusCode: 400, code: "INVALID_QUOTA" });
  }

  // 驗證集點卡點數上限（嚴格限制 0 ~ 5 點）
  let validatedStampPoints = undefined;
  if (grantInput.stampPoints !== undefined && grantInput.stampPoints !== null && grantInput.stampPoints !== "") {
    const numPoints = Number(grantInput.stampPoints);
    if (!Number.isFinite(numPoints) || !Number.isInteger(numPoints) || numPoints < 0 || numPoints > MAX_STAMP_CARD_POINTS) {
      throw Object.assign(
        new Error(`集點卡最高 ${MAX_STAMP_CARD_POINTS} 點（最多換 ${MAX_STAMP_CARD_POINTS} 包），輸入點數 (${grantInput.stampPoints}) 不可超過上限`),
        {
          statusCode: 400,
          code: "STAMP_CARD_LIMIT_EXCEEDED",
          details: { maxStampCardPoints: MAX_STAMP_CARD_POINTS, stampPoints: grantInput.stampPoints }
        }
      );
    }
    validatedStampPoints = numPoints;
  }

  const previousQuota = toSafeInt(existingData.quota, 0, 0, 1000);
  const usedQuota = toSafeInt(
    existingData.usedQuota,
    Array.isArray(existingData.claimedItems) ? existingData.claimedItems.length : 0,
    0,
    1000
  );

  const newQuota = mode === "add" ? previousQuota + amount : amount;
  if (newQuota > 1000) {
    throw Object.assign(new Error(`核發後總額度 (${newQuota}) 超過系統上限 1000`), { statusCode: 400, code: "QUOTA_OUT_OF_RANGE" });
  }
  if (newQuota < usedQuota) {
    throw Object.assign(new Error(`新額度 (${newQuota}) 不可小於已使用額度 (${usedQuota})`), { statusCode: 400, code: "BELOW_USED_QUOTA" });
  }

  const nowIso = grantInput.nowIso || new Date().toISOString();
  const staffUid = cleanStr(grantInput.staffUid || "staff", 128);
  const staffName = cleanStr(grantInput.staffName || staffUid, 100);
  const verifyStampFlag = grantInput.stampCardVerified !== undefined
    ? Boolean(grantInput.stampCardVerified)
    : (grantInput.verifyStampCard !== undefined ? Boolean(grantInput.verifyStampCard) : undefined);

  const isExplicitProviderGrant = grantInput.entryType === "provider" && grantInput.verifyStampCard !== true;
  const isStampCardGrant = !isExplicitProviderGrant && (
    grantInput.entryType === "stamp_card" ||
    grantInput.verifyStampCard === true ||
    verifyStampFlag === true ||
    (existingData.entryType === "stamp_card" && !grantInput.entryType)
  );

  const prevStampGranted = computeExistingStampCardQuota(existingData);
  if (isStampCardGrant) {
    if (mode === "add") {
      const nextStampTotal = prevStampGranted + amount;
      if (amount > MAX_STAMP_CARD_POINTS || nextStampTotal > MAX_STAMP_CARD_POINTS) {
        throw Object.assign(
          new Error(`集點卡最高 ${MAX_STAMP_CARD_POINTS} 點（最多換 ${MAX_STAMP_CARD_POINTS} 包）：目前集點卡已核發 ${prevStampGranted} 包，本次再核發 ${amount} 包將超過上限`),
          {
            statusCode: 400,
            code: "STAMP_CARD_LIMIT_EXCEEDED",
            details: {
              maxStampCardPoints: MAX_STAMP_CARD_POINTS,
              previousStampQuota: prevStampGranted,
              requested: amount,
              wouldBeTotal: nextStampTotal
            }
          }
        );
      }
    } else {
      const nonStampQuota = Math.max(0, previousQuota - prevStampGranted);
      const effectiveStampQuota = nonStampQuota > 0
        ? Math.max(0, newQuota - nonStampQuota)
        : newQuota;
      if (effectiveStampQuota > MAX_STAMP_CARD_POINTS) {
        throw Object.assign(
          new Error(`集點卡最高 ${MAX_STAMP_CARD_POINTS} 點（最多換 ${MAX_STAMP_CARD_POINTS} 包），集點卡額度 (${effectiveStampQuota} 包) 不可超過上限`),
          {
            statusCode: 400,
            code: "STAMP_CARD_LIMIT_EXCEEDED",
            details: {
              maxStampCardPoints: MAX_STAMP_CARD_POINTS,
              previousStampQuota: prevStampGranted,
              requestedStampQuota: effectiveStampQuota
            }
          }
        );
      }
    }
  }

  const logEntryType = isStampCardGrant
    ? "stamp_card"
    : (ALLOWED_ENTRY_TYPES.has(grantInput.entryType) ? grantInput.entryType : (existingData.entryType || "provider"));
  const entryType = ALLOWED_ENTRY_TYPES.has(grantInput.entryType)
    ? grantInput.entryType
    : (existingData.entryType === "provider" ? "provider" : logEntryType);

  const prevLogs = Array.isArray(existingData.quotaLogs) ? existingData.quotaLogs : [];
  const logEntry = {
    mode,
    delta: newQuota - previousQuota,
    previousQuota,
    newQuota,
    entryType: logEntryType,
    reason: cleanStr(grantInput.reason || grantInput.notes || (isStampCardGrant ? "集點卡核對發放（上限5包）" : "前台核發一換一額度"), 200),
    stampCardCode: cleanStr(grantInput.stampCardCode || existingData.stampCardCode || "", 100),
    staffUid,
    by: staffName,
    at: nowIso
  };
  const quotaLogs = [...prevLogs, logEntry].slice(-50);

  let nextStatus = existingData.status || "active";
  if (nextStatus === "pending" || grantInput.reopen === true || (nextStatus === "completed" && newQuota > usedQuota)) {
    nextStatus = "active";
  }

  const patch = {
    quota: newQuota,
    usedQuota,
    status: nextStatus,
    entryType,
    verifiedBy: staffUid,
    verifiedAt: nowIso,
    quotaLogs,
    updatedAt: nowIso
  };

  if (grantInput.stampCardCode !== undefined) {
    patch.stampCardCode = cleanStr(grantInput.stampCardCode, 100);
  }
  if (validatedStampPoints !== undefined) {
    patch.stampPoints = validatedStampPoints;
  }
  if (verifyStampFlag !== undefined) {
    patch.stampCardVerified = verifyStampFlag;
  } else if (isStampCardGrant) {
    patch.stampCardVerified = true;
  }
  if (grantInput.notes !== undefined) {
    patch.notes = cleanStr(grantInput.notes, 1000);
  }

  return {
    patch,
    previousQuota,
    newQuota,
    usedQuota,
    remainingQuota: Math.max(0, newQuota - usedQuota),
    logEntry
  };
}

/**
 * 驗證離開掃碼領取清單與剩餘額度（純函式，防超額攔截）
 * @param {Object} participantData
 * @param {Array<Object>} items
 */
function validateClaimBatch(participantData, items) {
  if (!participantData || typeof participantData !== "object") {
    return { ok: false, statusCode: 404, code: "PARTICIPANT_NOT_FOUND", error: "找不到參與者報到資料" };
  }
  if (participantData.status === "completed") {
    return { ok: false, statusCode: 409, code: "ALREADY_COMPLETED", error: "此參與者已完成出口核銷放行，無法再新增領取紀錄" };
  }
  if (participantData.status !== "active") {
    return { ok: false, statusCode: 403, code: "NOT_ACTIVE", error: "參與者尚未通過報到核額，請先至報到處核對額度" };
  }
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, statusCode: 400, code: "EMPTY_ITEMS", error: "請至少掃描或輸入一筆種子再確認領取" };
  }
  if (items.length > 100) {
    return { ok: false, statusCode: 400, code: "TOO_MANY_ITEMS", error: "單次確認最多 100 筆種子項目" };
  }

  const normalizedItems = [];
  let totalRequested = 0;

  for (let i = 0; i < items.length; i++) {
    const raw = items[i] || {};
    const seedId = cleanStr(raw.seedId || raw.vaultItemId || raw.id || "", 128);
    const seedCode = cleanStr(raw.seedCode || raw.officialCode || "", 128);
    const tempCode = cleanStr(raw.tempCode || raw.seedPackagingNumber || "", 128);
    const seedName = cleanStr(raw.seedName || raw.cropName || seedCode || tempCode || seedId, 200);
    const seedProvider = cleanStr(raw.seedProvider || raw.provider || "", 100);
    const quantity = toSafeInt(raw.quantity !== undefined ? raw.quantity : raw.claimQuantity, NaN, 1, 100);

    if (!seedId && !seedCode && !tempCode) {
      return { ok: false, statusCode: 400, code: "INVALID_ITEM", error: `第 ${i + 1} 筆缺少種子編號或 ID` };
    }
    if (!Number.isFinite(quantity)) {
      return { ok: false, statusCode: 400, code: "INVALID_QUANTITY", error: `第 ${i + 1} 筆領取包數必須為 1 ~ 100 整數` };
    }

    totalRequested += quantity;
    normalizedItems.push({
      seedId,
      seedCode,
      tempCode,
      seedName,
      seedProvider,
      cropFamilyCode: cleanStr(raw.cropFamilyCode || raw.family || "", 20),
      variety: cleanStr(raw.variety || "", 200),
      regionCode: cleanStr(raw.regionCode || "", 20),
      quantity
    });
  }

  const quota = toSafeInt(participantData.quota, 0, 0, 1000);
  const usedQuota = toSafeInt(
    participantData.usedQuota,
    Array.isArray(participantData.claimedItems)
      ? participantData.claimedItems.reduce((sum, it) => sum + toSafeInt(it.quantity || it.claimQuantity, 1, 1, 100), 0)
      : 0,
    0,
    1000
  );
  const remainingQuota = Math.max(0, quota - usedQuota);

  if (totalRequested > remainingQuota) {
    return {
      ok: false,
      statusCode: 409,
      code: "OVER_QUOTA",
      quota,
      usedQuota,
      remainingQuota,
      requested: totalRequested,
      error: `超過可用額度！目前剩餘 ${remainingQuota} 包，本次請求 ${totalRequested} 包`
    };
  }

  return {
    ok: true,
    quota,
    usedQuota,
    totalRequested,
    newUsedQuota: usedQuota + totalRequested,
    remainingAfter: remainingQuota - totalRequested,
    normalizedItems
  };
}

/**
 * 查詢 2025-12 歷史參與統計（無 PII）
 */
async function lookupMemberHistory2025(db, name) {
  const cleanName = cleanStr(name, 100);
  if (!cleanName) return null;
  try {
    const snap = await db.collection("seed_exchange_members_2025_12")
      .where("name", "==", cleanName)
      .limit(1)
      .get();
    if (!snap || snap.empty) return null;
    const doc = snap.docs[0];
    const d = doc.data() || {};
    const providedCount = Number(d.providedCount !== undefined ? d.providedCount : (d.provided_count || 0));
    const providedPackages = Number(d.providedPackages !== undefined ? d.providedPackages : (d.provided_packages || 0));
    const receivedCount = Number(d.receivedCount !== undefined ? d.receivedCount : (d.received_count || 0));
    const receivedPackages = Number(d.receivedPackages !== undefined ? d.receivedPackages : (d.received_packages || 0));
    const firstActive = d.firstActive || d.first_active || "";
    const lastActive = d.lastActive || d.last_active || "";
    return {
      id: doc.id,
      name: d.name || cleanName,
      role: d.role || "",
      providedCount,
      providedPackages,
      receivedCount,
      receivedPackages,
      firstActive,
      lastActive,
      provided_count: providedCount,
      provided_packages: providedPackages,
      received_count: receivedCount,
      received_packages: receivedPackages,
      first_active: firstActive,
      last_active: lastActive
    };
  } catch (_) {
    return null;
  }
}

/**
 * 1. 無 PII 洩漏之提供者身分查驗（姓名＋電話雙重比對）
 */
async function verifySeedProviderInDb(db, { name, phone }) {
  const cleanName = cleanStr(name, 100);
  const normPhone = normalizeTaiwanPhone(phone);
  if (!cleanName || normPhone.length < 7) {
    return { ok: false, statusCode: 400, error: "請完整輸入姓名與有效聯絡電話（至少 7 碼數字）" };
  }

  const snap = await db.collection("seed_providers_registry")
    .where("name", "==", cleanName)
    .get();

  let matchedDoc = null;
  if (snap && !snap.empty) {
    for (const doc of snap.docs) {
      const data = doc.data() || {};
      if (phonesMatch(normPhone, data.phone) || phonesMatch(normPhone, data.phoneDigits)) {
        matchedDoc = { id: doc.id, data };
        break;
      }
    }
  }

  if (!matchedDoc) {
    return { ok: true, matched: false };
  }

  const history2025 = await lookupMemberHistory2025(db, matchedDoc.data.name || cleanName);
  return {
    ok: true,
    matched: true,
    provider: sanitizeProviderPublicProfile(matchedDoc.id, matchedDoc.data),
    history2025
  };
}

/**
 * 2. 工作人員專用名冊查詢（僅限 farmStaff）
 */
async function searchSeedProvidersInDb(db, { query, limit = 30 }) {
  const q = cleanStr(query, 100);
  const maxResults = toSafeInt(limit, 30, 1, 100);
  if (!q) {
    return { ok: true, results: [], totalMatched: 0 };
  }

  const qLower = q.toLowerCase();
  const qDigits = normalizeTaiwanPhone(q);

  const results = [];
  const seenIds = new Set();

  // 若輸入為精準 PRV-xxxx ID，優先直接查文件
  if (/^prv-\d+$/i.test(q)) {
    const directSnap = await db.collection("seed_providers_registry").doc(q.toUpperCase()).get();
    if (directSnap && directSnap.exists) {
      seenIds.add(directSnap.id);
      results.push(sanitizeProviderStaffProfile(directSnap.id, directSnap.data() || {}));
    }
  }

  if (results.length < maxResults) {
    const snap = await db.collection("seed_providers_registry").get();
    if (snap && !snap.empty) {
      for (const doc of snap.docs) {
        if (seenIds.has(doc.id)) continue;
        const d = doc.data() || {};
        const nameMatch = String(d.name || "").toLowerCase().includes(qLower);
        const idMatch = String(d.id || doc.id).toLowerCase().includes(qLower);
        const farmMatch = String(d.farm || "").toLowerCase().includes(qLower);
        const phoneDigits = normalizeTaiwanPhone(d.phone);
        const phoneMatch = qDigits.length >= 4 && phoneDigits.includes(qDigits);

        if (nameMatch || idMatch || farmMatch || phoneMatch) {
          seenIds.add(doc.id);
          results.push(sanitizeProviderStaffProfile(doc.id, d));
          if (results.length >= maxResults) break;
        }
      }
    }
  }

  // 批次附加 2025-12 歷史參與統計
  const enriched = await Promise.all(
    results.map(async (item) => ({
      ...item,
      history2025: await lookupMemberHistory2025(db, item.name)
    }))
  );

  return {
    ok: true,
    providers: enriched,
    results: enriched,
    totalMatched: enriched.length
  };
}

/**
 * 3. 工作人員原子核發／調整參與者額度（含集點卡核額與現場代建檔）
 */
async function grantParticipantQuotaInDb(db, input = {}) {
  const participantId = cleanStr(input.participantId || "", 128);
  if (!participantId) {
    return { ok: false, statusCode: 400, error: "缺少參與者編號 (participantId)" };
  }

  const partRef = db.collection("exchange_participants").doc(participantId);
  const nowIso = input.nowIso || new Date().toISOString();

  const txResult = await db.runTransaction(async (tx) => {
    const snap = await tx.get(partRef);
    let existingData = null;

    if (!snap.exists) {
      if (!input.createIfMissing) {
        throw Object.assign(new Error("找不到參與者報到紀錄"), { statusCode: 404 });
      }
      const cleanName = cleanStr(input.name, 100);
      if (!cleanName) {
        throw Object.assign(new Error("代建檔需提供參與者姓名"), { statusCode: 400 });
      }
      existingData = {
        name: cleanName,
        phone: cleanStr(input.phone || "", 50),
        email: cleanStr(input.email || "", 254),
        seedName: cleanStr(input.seedName || "", 200),
        variety: cleanStr(input.variety || "", 200),
        weight: toSafeInt(input.weight, 0, 0, 1000000),
        farm: cleanStr(input.farm || "", 200),
        regionCode: cleanStr(input.regionCode || "", 20),
        regionName: cleanStr(input.regionName || "", 100),
        providerId: cleanStr(input.providerId || "", 64),
        quota: 0,
        usedQuota: 0,
        selectedBags: [],
        claimedItems: [],
        status: "pending",
        uid: cleanStr(input.uid || participantId, 128),
        eventSession: cleanStr(input.eventSession || nowIso.slice(0, 7), 64),
        createdAt: nowIso,
        timestamp: nowIso
      };
    } else {
      existingData = snap.data() || {};
    }

    const grant = computeQuotaGrant(existingData, { ...input, nowIso });
    const merged = { ...existingData, ...grant.patch };

    if (!snap.exists) {
      tx.set(partRef, merged);
    } else {
      tx.update(partRef, grant.patch);
    }

    return {
      participantId,
      participant: merged,
      previousQuota: grant.previousQuota,
      newQuota: grant.newQuota,
      usedQuota: grant.usedQuota,
      remainingQuota: grant.remainingQuota,
      logEntry: grant.logEntry
    };
  });

  return { ok: true, ...txResult };
}

/**
 * 4. 離開時原子確認領取（防超額 + 扣庫存 + 寫入 Receive 與 seed_swap_claims + 可選核銷出關）
 */
async function confirmSeedClaimsInDb(db, {
  participantId,
  items,
  finalizeExit = false,
  notes = "",
  eventSession = "",
  actorUid,
  isStaff = false,
  nowIso
}) {
  const cleanPartId = cleanStr(participantId || "", 128);
  if (!cleanPartId) {
    return { ok: false, statusCode: 400, error: "缺少參與者編號 (participantId)" };
  }

  const tsIso = nowIso || new Date().toISOString();
  const sessionLabel = cleanStr(eventSession || tsIso.slice(0, 7), 64);
  const partRef = db.collection("exchange_participants").doc(cleanPartId);

  const txResult = await db.runTransaction(async (tx) => {
    const partSnap = await tx.get(partRef);
    const partData = partSnap.exists ? (partSnap.data() || {}) : null;

    if (!partData) {
      throw Object.assign(new Error("找不到參與者報到資料"), { statusCode: 404, code: "PARTICIPANT_NOT_FOUND" });
    }
    if (!isStaff && cleanPartId !== actorUid && partData.uid !== actorUid) {
      throw Object.assign(new Error("無權限替其他參與者登記領取"), { statusCode: 403, code: "FORBIDDEN" });
    }

    const validation = validateClaimBatch(partData, items);
    if (!validation.ok) {
      throw Object.assign(new Error(validation.error), {
        statusCode: validation.statusCode,
        code: validation.code,
        details: validation
      });
    }

    // 先在 Transaction 內對唯一 seedId 去重讀取一次 Provide 與 seed_temp_catalog（Firestore 規定所有 read 必須在 write 之前）
    const uniqueSeedIds = Array.from(
      new Set(validation.normalizedItems.map((it) => it.seedId).filter(Boolean))
    );
    const seedStateMap = new Map();
    for (const seedId of uniqueSeedIds) {
      const provRef = db.collection(PROVIDE_COLLECTION_PATH).doc(seedId);
      const catRef = db.collection("seed_temp_catalog").doc(seedId);
      const [provSnap, catSnap] = await Promise.all([tx.get(provRef), tx.get(catRef)]);
      const provData = provSnap && provSnap.exists ? (provSnap.data() || {}) : null;
      const catData = catSnap && catSnap.exists ? (catSnap.data() || {}) : null;
      seedStateMap.set(seedId, {
        provRef,
        provData,
        provRemaining: provData
          ? (provData.remainingPackages !== undefined
            ? toSafeInt(provData.remainingPackages, 0, 0, 100000)
            : toSafeInt(provData.numberOfPackages, 0, 0, 100000))
          : 0,
        provClaimed: provData ? toSafeInt(provData.claimedPackages, 0, 0, 100000) : 0,
        provChanged: false,
        catRef,
        catData,
        catRemaining: catData ? toSafeInt(catData.remainingPackages, 0, 0, 10000) : 0,
        catClaimed: catData ? toSafeInt(catData.claimedPackages, 0, 0, 10000) : 0,
        catChanged: false
      });
    }

    // 驗證庫存並於記憶體 Map 累計扣減（確保同批重複 seedId 不會覆寫扣帳或繞過防超賣）
    const createdClaims = [];
    const newClaimedItems = Array.isArray(partData.claimedItems) ? [...partData.claimedItems] : [];
    const newSelectedBags = Array.isArray(partData.selectedBags) ? [...partData.selectedBags] : [];

    for (let idx = 0; idx < validation.normalizedItems.length; idx++) {
      const item = validation.normalizedItems[idx];
      const state = item.seedId ? seedStateMap.get(item.seedId) : null;
      let resolvedSeedName = item.seedName;
      let resolvedProvider = item.seedProvider;
      let resolvedSeedCode = item.seedCode;
      let resolvedTempCode = item.tempCode;

      if (state && state.provData) {
        const pd = state.provData;
        if (state.provRemaining < item.quantity) {
          throw Object.assign(
            new Error(`種子「${pd.cropName || pd.seedName || item.seedName}」剩餘庫存不足（剩 ${state.provRemaining} 包，請求 ${item.quantity} 包）`),
            { statusCode: 409, code: "OUT_OF_STOCK" }
          );
        }
        state.provRemaining -= item.quantity;
        state.provClaimed += item.quantity;
        state.provChanged = true;
        resolvedSeedName = pd.cropName || pd.seedName || resolvedSeedName;
        resolvedProvider = pd.provider || resolvedProvider;
        resolvedSeedCode = pd.seedCode || pd.officialCode || resolvedSeedCode;
        resolvedTempCode = pd.tempCode || pd.packagingNumber || resolvedTempCode;
      }

      if (state && state.catData) {
        const cd = state.catData;
        if (state.catRemaining < item.quantity) {
          throw Object.assign(
            new Error(`暫時倉目錄「${cd.seedName || item.seedName}」剩餘庫存不足（剩 ${state.catRemaining} 包）`),
            { statusCode: 409, code: "OUT_OF_STOCK" }
          );
        }
        state.catRemaining -= item.quantity;
        state.catClaimed += item.quantity;
        state.catChanged = true;
        resolvedSeedName = cd.seedName || resolvedSeedName;
        resolvedProvider = cd.providerAlias || resolvedProvider;
        resolvedSeedCode = cd.seedCode || cd.officialCode || resolvedSeedCode;
        resolvedTempCode = cd.tempCode || resolvedTempCode;
      }

      const txId = `RCV_${Date.now()}_${idx}_${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      const receiveDoc = stripPiiFields({
        id: txId,
        transactionId: txId,
        claimantName: cleanStr(partData.name || "參與者", 100),
        claimantUid: cleanStr(partData.uid || cleanPartId, 128),
        uid: cleanStr(partData.uid || cleanPartId, 128),
        participantId: cleanPartId,
        claimQuantity: item.quantity,
        claimDate: tsIso,
        seedId: item.seedId || resolvedSeedCode || resolvedTempCode,
        seedPackagingNumber: resolvedTempCode,
        seedProvider: resolvedProvider || "現場交換種子",
        seedName: resolvedSeedName,
        cropName: resolvedSeedName,
        seedCode: resolvedSeedCode,
        tempCode: resolvedTempCode,
        cropFamilyCode: item.cropFamilyCode,
        variety: item.variety,
        regionCode: item.regionCode,
        status: finalizeExit ? "已出庫領取" : "confirmed",
        eventSession: sessionLabel,
        eventDate: tsIso.slice(0, 10),
        confirmedBy: isStaff ? actorUid : cleanStr(partData.uid || actorUid, 128),
        confirmedAt: tsIso,
        notes: cleanStr(notes, 1000),
        source: isStaff ? "staff_exit_confirm" : "self_exit_confirm",
        createdAt: tsIso,
        updatedAt: tsIso
      });

      createdClaims.push({ txId, receiveDoc });

      newClaimedItems.push({
        transactionId: txId,
        seedId: receiveDoc.seedId,
        seedCode: resolvedSeedCode,
        tempCode: resolvedTempCode,
        seedName: resolvedSeedName,
        seedProvider: receiveDoc.seedProvider,
        quantity: item.quantity,
        claimedAt: tsIso
      });

      const bagLabel = resolvedSeedCode || resolvedTempCode || receiveDoc.seedId;
      for (let q = 0; q < item.quantity; q++) {
        if (newSelectedBags.length < 200) {
          newSelectedBags.push(bagLabel);
        }
      }
    }

    // 執行所有寫入（每個 Provide / seed_temp_catalog 文件僅更新一次最終累計庫存）
    for (const state of seedStateMap.values()) {
      if (state.provChanged && state.provData) {
        tx.update(state.provRef, {
          remainingPackages: state.provRemaining,
          claimedPackages: state.provClaimed,
          status: state.provRemaining === 0 ? "fully_exchanged" : (state.provData.status || "available"),
          updatedAt: tsIso
        });
      }
      if (state.catChanged && state.catData) {
        tx.update(state.catRef, {
          remainingPackages: state.catRemaining,
          claimedPackages: state.catClaimed,
          status: state.catRemaining === 0 ? "fully_exchanged" : (state.catData.status || "available"),
          updatedAt: tsIso
        });
      }
    }

    for (const { txId, receiveDoc } of createdClaims) {
      tx.set(db.collection(RECEIVE_COLLECTION_PATH).doc(txId), receiveDoc);
    }

    const partPatch = {
      usedQuota: validation.newUsedQuota,
      claimedItems: newClaimedItems.slice(-200),
      selectedBags: newSelectedBags.slice(-200),
      updatedAt: tsIso
    };
    if (finalizeExit) {
      partPatch.status = "completed";
      partPatch.checkedOutAt = tsIso;
      partPatch.checkedOutBy = actorUid;
    }
    tx.update(partRef, partPatch);

    return {
      participantId: cleanPartId,
      quota: validation.quota,
      usedQuota: validation.newUsedQuota,
      remainingQuota: validation.remainingAfter,
      status: finalizeExit ? "completed" : partData.status,
      claims: createdClaims.map((c) => c.receiveDoc)
    };
  });

  return { ok: true, ...txResult };
}

/**
 * 5. 原子序號產生器（相容官方 getNextSeq 規範）
 */
async function getNextSeedSeqInDb(db, { scope = "temp", prefix = "" } = {}) {
  const safeScope = scope === "official" ? "official" : "temp";
  const safePrefix = cleanStr(prefix || new Date().toISOString().slice(2, 7).replace("-", ""), 40)
    .replace(/[^A-Za-z0-9_-]/g, "");
  const key = `${safeScope}_${safePrefix || "default"}`;
  const counterRef = db.doc(COUNTERS_DOC_PATH);

  const nextSeq = await db.runTransaction(async (tx) => {
    const snap = await tx.get(counterRef);
    const data = snap.exists ? (snap.data() || {}) : {};
    const current = toSafeInt(data[key], 0, 0, 999999);
    const next = current + 1;
    tx.set(counterRef, {
      [key]: next,
      updatedAt: new Date().toISOString()
    }, { merge: true });
    return next;
  });

  const padLen = safeScope === "official" ? 4 : 3;
  return {
    ok: true,
    scope: safeScope,
    prefix: safePrefix,
    seq: nextSeq,
    padded: String(nextSeq).padStart(padLen, "0")
  };
}

/**
 * 6. 批次上傳本次已整理好的種子（支援 staff 批次匯入與提供者一次多筆登記）
 */
async function batchUploadSeedsInDb(db, {
  items,
  uid,
  isStaff = false,
  eventSession = "",
  includeVault = true,
  nowIso
}) {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, statusCode: 400, error: "請提供至少 1 筆種子資料" };
  }
  if (items.length > 200) {
    return { ok: false, statusCode: 400, error: "單次批次上傳上限為 200 筆，請分批上傳" };
  }

  const tsIso = nowIso || new Date().toISOString();
  const yymm = tsIso.slice(2, 4) + tsIso.slice(5, 7);
  const built = [];

  for (let i = 0; i < items.length; i++) {
    try {
      const seqStr = String(i + 1).padStart(3, "0");
      const rec = buildProvideRecord(items[i], {
        uid,
        isStaff,
        eventSession,
        nowIso: tsIso,
        tempCode: items[i]?.tempCode || `TMP-${yymm}-${seqStr}-${crypto.randomBytes(1).toString("hex").toUpperCase()}`
      });
      built.push(rec);
    } catch (err) {
      return { ok: false, statusCode: 400, error: `第 ${i + 1} 筆資料格式錯誤：${err.message}` };
    }
  }

  // 每批最多 150 筆（每筆寫 2~3 個集合，嚴格低於 Firestore 單一 batch 500 筆上限）
  const chunkSize = includeVault ? 150 : 200;
  for (let offset = 0; offset < built.length; offset += chunkSize) {
    const chunk = built.slice(offset, offset + chunkSize);
    const batch = db.batch();
    for (const rec of chunk) {
      batch.set(db.collection(PROVIDE_COLLECTION_PATH).doc(rec.docId), rec.provideDoc);
      batch.set(db.collection("seed_temp_catalog").doc(rec.docId), rec.catalogDoc);
      if (includeVault) {
        batch.set(db.collection("seed_temp_vault").doc(rec.docId), rec.vaultDoc);
      }
    }
    await batch.commit();
  }

  return {
    ok: true,
    uploadedCount: built.length,
    totalPackages: built.reduce((sum, r) => sum + r.provideDoc.numberOfPackages, 0),
    items: built.map((r) => ({
      id: r.docId,
      tempCode: r.tempCode,
      seedCode: r.seedCode,
      cropName: r.provideDoc.cropName,
      provider: r.provideDoc.provider,
      numberOfPackages: r.provideDoc.numberOfPackages,
      status: r.provideDoc.status
    }))
  };
}

/**
 * 7. 查詢個人「提供」與「領取」雙清單（含 2025-12 歷史備份與本次即時紀錄）
 */
async function getMySeedHistoryInDb(db, { uid, targetName = "", isStaff = false }) {
  const cleanUid = cleanStr(uid, 128);
  if (!cleanUid) {
    return { ok: false, statusCode: 401, error: "缺少身分驗證資訊" };
  }

  let participant = null;
  const partSnap = await db.collection("exchange_participants").doc(cleanUid).get();
  if (partSnap && partSnap.exists) {
    participant = { id: partSnap.id, ...(partSnap.data() || {}) };
  }

  const resolvedName = (isStaff && cleanStr(targetName, 100))
    ? cleanStr(targetName, 100)
    : cleanStr((participant && participant.name) || targetName, 100);

  const provideMap = new Map();
  const receiveMap = new Map();

  // 查詢 Provide (by uid + by provider name)
  const provideQueries = [
    db.collection(PROVIDE_COLLECTION_PATH).where("uid", "==", cleanUid).get()
  ];
  if (resolvedName) {
    provideQueries.push(
      db.collection(PROVIDE_COLLECTION_PATH).where("provider", "==", resolvedName).get()
    );
  }
  const provideSnaps = await Promise.all(provideQueries);
  for (const snap of provideSnaps) {
    if (!snap || snap.empty) continue;
    for (const doc of snap.docs) {
      provideMap.set(doc.id, stripPiiFields({ id: doc.id, ...(doc.data() || {}) }));
    }
  }

  // 查詢 Receive (by claimantUid + by uid + by claimantName)
  const receiveQueries = [
    db.collection(RECEIVE_COLLECTION_PATH).where("claimantUid", "==", cleanUid).get(),
    db.collection(RECEIVE_COLLECTION_PATH).where("uid", "==", cleanUid).get()
  ];
  if (resolvedName) {
    receiveQueries.push(
      db.collection(RECEIVE_COLLECTION_PATH).where("claimantName", "==", resolvedName).get()
    );
  }
  const receiveSnaps = await Promise.all(receiveQueries);
  for (const snap of receiveSnaps) {
    if (!snap || snap.empty) continue;
    for (const doc of snap.docs) {
      receiveMap.set(doc.id, stripPiiFields({ id: doc.id, ...(doc.data() || {}) }));
    }
  }

  const isHistorical2025 = (rec) => {
    if (rec.isHistorical === true) return true;
    const src = String(rec.source || rec.sourceSystem || "");
    const ev = String(rec.eventTag || rec.eventSession || rec.eventDate || rec.date || rec.claimDate || "");
    return src.includes("2025") || src.includes("naturalagriculture") || ev.startsWith("2025-12") || ev.startsWith("2025-11");
  };

  const allProvided = Array.from(provideMap.values());
  const allReceived = Array.from(receiveMap.values());
  const history2025Summary = resolvedName ? await lookupMemberHistory2025(db, resolvedName) : null;

  return {
    ok: true,
    uid: cleanUid,
    name: resolvedName,
    participant,
    member2025: history2025Summary,
    history2025Summary,
    provided: allProvided,
    received: allReceived,
    providedBySession: {
      current: allProvided.filter((r) => !isHistorical2025(r)),
      history2025: allProvided.filter(isHistorical2025)
    },
    receivedBySession: {
      current: allReceived.filter((r) => !isHistorical2025(r)),
      history2025: allReceived.filter(isHistorical2025)
    }
  };
}

/**
 * 8. 種子拍照 AI 視覺辨識（驗證圖片格式/大小、組裝官方 v2.2 提示詞、呼叫 Gemini Interactions API 並二次清洗正規化）
 */
function toHalfWidthDigits(str) {
  return String(str || "").replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
}

function normalizeTaiwanTaiChar(str) {
  return String(str || "").replace(/臺/g, "台");
}

function stripParenthesesText(str) {
  return String(str || "").replace(/[（(][^）)]*[）)]/g, "").replace(/[（()）]/g, "").trim();
}

function normalizeSeedPhotoBase64(imageBase64, mimeType) {
  let raw = String(imageBase64 || "").trim();
  let resolvedMime = String(mimeType || "").trim().toLowerCase();

  // 容許前端傳入 data:image/jpeg;base64,... 前綴並自動剝離
  const dataUriMatch = raw.match(/^data:([^;]+);base64,(.+)$/is);
  if (dataUriMatch) {
    if (!resolvedMime) {
      resolvedMime = dataUriMatch[1].trim().toLowerCase();
    }
    raw = dataUriMatch[2].trim();
  }

  // 清除空白與換行
  const cleanedBase64 = raw.replace(/\s+/g, "");
  if (!cleanedBase64) {
    throw Object.assign(new Error("缺少照片資料 (imageBase64)"), {
      statusCode: 400,
      code: "MISSING_IMAGE"
    });
  }

  if (!ALLOWED_IMAGE_MIME_TYPES.has(resolvedMime)) {
    throw Object.assign(
      new Error(`不支援的圖片格式 (${resolvedMime || "未指定"})，僅支援 image/jpeg、image/png、image/webp、image/heic`),
      { statusCode: 400, code: "UNSUPPORTED_MIME_TYPE" }
    );
  }

  const base64Bytes = Buffer.byteLength(cleanedBase64, "utf8");
  if (base64Bytes > MAX_SEED_PHOTO_BASE64_BYTES) {
    throw Object.assign(
      new Error("照片資料超過 6MB 上限，請壓縮圖片後再重試"),
      { statusCode: 413, code: "IMAGE_TOO_LARGE", details: { maxBytes: MAX_SEED_PHOTO_BASE64_BYTES, actualBytes: base64Bytes } }
    );
  }

  return { imageBase64: cleanedBase64, mimeType: resolvedMime };
}

function normalizeHarvestYearMonth(rawVal) {
  const text = toHalfWidthDigits(String(rawVal || "").trim());
  if (!text) return "";

  const pad2 = (m) => String(m).padStart(2, "0");
  const validYm = (y, m) => {
    if (y < 1990 || y > 2100 || m < 1 || m > 12) return "";
    return `${y}-${pad2(m)}`;
  };

  // 1. 西元 YYYY-MM / YYYY/M / YYYY.MM / YYYY年M月（含後接日）
  const westMatch = text.match(/(?:^|\D)((?:19|20)\d{2})\s*[-/.年]\s*(\d{1,2})(?:\D|$)/);
  if (westMatch) {
    return validYm(parseInt(westMatch[1], 10), parseInt(westMatch[2], 10));
  }

  // 2. 6 碼西元 YYYYMM（如 202512）
  const compactWest = text.match(/^(20\d{2})(0[1-9]|1[0-2])(?:\d{2})?$/);
  if (compactWest) {
    return validYm(parseInt(compactWest[1], 10), parseInt(compactWest[2], 10));
  }

  // 3. 台灣民國年（民國114年12月 / 115/5 / 115.05 / 114-11-20）
  const rocMatch = text.match(/(?:民國\s*)?(\d{2,3})\s*[-/.年]\s*(\d{1,2})(?:\D|$)/);
  if (rocMatch) {
    const rocYear = parseInt(rocMatch[1], 10);
    if (rocYear >= 80 && rocYear <= 199) {
      return validYm(rocYear + 1911, parseInt(rocMatch[2], 10));
    }
  }

  // 4. 日本令和年號（令和元年5月 / 令和7年10月）
  const reiwaMatch = text.match(/令和\s*(元|\d{1,2})\s*年\s*(\d{1,2})\s*月?/);
  if (reiwaMatch) {
    const ry = reiwaMatch[1] === "元" ? 1 : parseInt(reiwaMatch[1], 10);
    return validYm(ry + 2018, parseInt(reiwaMatch[2], 10));
  }

  // 5. 4 碼 YYMM（如 2512）
  const yymmMatch = text.match(/^([2-3]\d)(0[1-9]|1[0-2])$/);
  if (yymmMatch) {
    return validYm(2000 + parseInt(yymmMatch[1], 10), parseInt(yymmMatch[2], 10));
  }

  // 6. 僅民國年（民國115年 / 114年）或僅西元年（2025年）-> 補 -01
  const rocYearOnly = text.match(/(?:民國\s*)?(\d{2,3})\s*年?$/);
  if (rocYearOnly) {
    const ry = parseInt(rocYearOnly[1], 10);
    if (ry >= 80 && ry <= 199) return `${ry + 1911}-01`;
  }
  const westYearOnly = text.match(/^((?:19|20)\d{2})\s*年?$/);
  if (westYearOnly) {
    return `${westYearOnly[1]}-01`;
  }

  return "";
}

function normalizeFarmingMethodFromPhoto(rawMethod) {
  const raw = String(rawMethod || "").trim();
  if (!raw) return "S";
  const upper = raw.toUpperCase();
  if (ALLOWED_FARMING_METHODS.has(upper)) return upper;
  if (raw.includes("秀明")) return "S";
  if (raw.includes("自然")) return "N";
  if (raw.includes("有機")) return "O";
  if (raw.includes("慣行") || raw.includes("一般") || raw.includes("友善")) return "C";
  return "S";
}

function normalizeGenerationFromPhoto(rawGen) {
  if (rawGen === null || rawGen === undefined || rawGen === "") return 1;
  if (typeof rawGen === "number" && Number.isFinite(rawGen)) {
    return Math.max(0, Math.min(1000, Math.trunc(rawGen)));
  }
  const text = toHalfWidthDigits(String(rawGen).trim());
  const numMatch = text.match(/(\d+)/);
  if (numMatch) {
    return Math.max(0, Math.min(1000, parseInt(numMatch[1], 10)));
  }
  const zhDigits = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  for (const [zh, num] of Object.entries(zhDigits)) {
    if (text.includes(zh)) return num;
  }
  return 1;
}

function normalizeRegionFromPhoto(rawCode, rawName) {
  const code = String(rawCode || "").trim().toUpperCase();
  const cleanName = stripParenthesesText(normalizeTaiwanTaiChar(rawName || ""));

  if (TAIWAN_REGION_CODE_TO_NAME[code]) {
    return { regionCode: code, regionName: TAIWAN_REGION_CODE_TO_NAME[code] };
  }
  if (INTERNATIONAL_REGION_CODE_TO_NAME[code]) {
    return { regionCode: code, regionName: INTERNATIONAL_REGION_CODE_TO_NAME[code] };
  }
  if (/^JP(0[1-9]|[1-3][0-9]|4[0-7])$/.test(code)) {
    return { regionCode: code, regionName: cleanName };
  }

  if (cleanName) {
    // 1. 精準比對全名（如 新竹市 vs 新竹縣、嘉義市 vs 嘉義縣）
    for (const [twCode, twName] of Object.entries(TAIWAN_REGION_CODE_TO_NAME)) {
      if (cleanName.includes(twName)) {
        return { regionCode: twCode, regionName: twName };
      }
    }
    // 2. 兩字簡稱比對（排除新竹/嘉義預設對應縣）
    for (const [twCode, twName] of Object.entries(TAIWAN_REGION_CODE_TO_NAME)) {
      const shortName = twName.slice(0, 2);
      if (shortName === "新竹" && twCode === "TW05") continue;
      if (shortName === "嘉義" && twCode === "TW12") continue;
      if (cleanName.includes(shortName)) {
        return { regionCode: twCode, regionName: twName };
      }
    }
    if (cleanName.includes("秘魯")) return { regionCode: "PE", regionName: "秘魯" };
    if (cleanName.includes("西班牙")) return { regionCode: "ES", regionName: "西班牙" };
    if (cleanName.includes("美國")) return { regionCode: "US", regionName: "美國" };
  }

  return { regionCode: "", regionName: cleanName };
}

function normalizeRecognizedSeedItem(rawItem = {}) {
  const cropName = cleanStr(normalizeTaiwanTaiChar(rawItem.cropName || rawItem.seedName || ""), 200);
  const subVariety = cleanStr(normalizeTaiwanTaiChar(rawItem.subVariety || rawItem.variety || ""), 200);

  const rawFamily = cleanStr(rawItem.cropFamilyCode || rawItem.family || "", 20).toUpperCase();
  const cropFamilyCode = ALLOWED_FAMILY_CODES.has(rawFamily) ? rawFamily : "ZZ";

  const rawVarCode = cleanStr(rawItem.varietyCode || "", 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const varietyCode = (rawVarCode.length >= 2 && rawVarCode.length <= 5) ? rawVarCode : "";

  const farmingMethodCode = normalizeFarmingMethodFromPhoto(rawItem.farmingMethodCode || rawItem.farmingMethod || rawItem.method);
  const harvestDate = normalizeHarvestYearMonth(rawItem.harvestDate);
  const generation = normalizeGenerationFromPhoto(rawItem.generation);
  const { regionCode, regionName } = normalizeRegionFromPhoto(rawItem.regionCode, rawItem.regionName || rawItem.county);

  const providerName = cleanStr(rawItem.providerName || rawItem.provider || "", 100);
  const packages = toSafeInt(rawItem.packages, 1, 1, 10000);
  const grams = (rawItem.grams !== null && rawItem.grams !== undefined && rawItem.grams !== "")
    ? toSafeInt(rawItem.grams, 0, 0, 1000000)
    : 0;
  const notes = cleanStr(normalizeTaiwanTaiChar(rawItem.notes || ""), 1000);

  let confidence = Number(rawItem.confidence);
  if (!Number.isFinite(confidence)) confidence = 0.75;
  confidence = Math.round(Math.max(0, Math.min(1, confidence)) * 100) / 100;

  const unclearSet = new Set(
    Array.isArray(rawItem.unclearFields)
      ? rawItem.unclearFields.map((f) => cleanStr(f, 64)).filter(Boolean)
      : []
  );
  if (!cropName) unclearSet.add("cropName");
  if (!harvestDate) unclearSet.add("harvestDate");
  if (!regionCode) unclearSet.add("regionCode");

  return {
    cropName,
    subVariety,
    cropFamilyCode,
    varietyCode,
    farmingMethodCode,
    harvestDate,
    generation,
    regionCode,
    regionName,
    providerName,
    packages,
    grams,
    notes,
    confidence,
    unclearFields: Array.from(unclearSet)
  };
}

function buildSeedPhotoPrompt() {
  return `你是「秀明自然農法種子交換會」的專業種子包裝視覺辨識助手。請仔細閱讀這張種子照片（可能是單包或多包手寫夾鏈袋、牛皮紙袋、印刷標籤、或紙本種子清單），擷取所有種子資訊並嚴格依照 JSON Schema 回傳。

請遵守以下官方 v2.2 編碼與分類規則：
1. 若照片明顯與種子包裝/標籤/農作物無關，將 isSeedPhoto 設為 false、items 設為 [] 並在 summary 簡短提醒。若包含多包不同種子，請依序拆分為 items 陣列中的多筆資料。
2. 官方 17 科屬代碼（cropFamilyCode 必須是以下兩碼之一）：
   - 核心 8 科屬：CU 葫蘆科、FA 豆科、PO 禾本科、BR 十字花科、SO 茄科、AS 菊科、MA 錦葵科、LA 唇形科
   - 延伸 9 科屬：AP 繖形科、AM 莧科、AL 石蒜科 蔥科、CO 旋花科、PG 蓼科、LI 天門冬科 百合科、AR 天南星科、ZI 薑科、ZZ 特用林木 其他科屬
3. 農法代碼（farmingMethodCode 必須是以下之一）：
   - 寫「秀明」或「秀明自然農法」→ S
   - 寫「自然農法」或「自然栽培」→ N
   - 寫「有機」→ O
   - 寫「慣行」或一般市售 → C
   - 未標明則預設 S
4. 採種地區代碼（regionCode 與無括號 regionName，統一使用「台」而非「臺」）：
   - 台灣全 22 縣市：TW01 基隆市、TW02 台北市、TW03 新北市、TW04 桃園市、TW05 新竹市、TW06 新竹縣、TW07 苗栗縣、TW08 台中市、TW09 彰化縣、TW10 南投縣、TW11 雲林縣、TW12 嘉義市、TW13 嘉義縣、TW14 台南市、TW15 高雄市、TW16 屏東縣、TW17 宜蘭縣、TW18 花蓮縣、TW19 台東縣、TW20 澎湖縣、TW21 金門縣、TW22 連江縣
   - 日本都道府縣：JP01 北海道 ~ JP47 三重縣（例如 JP13 東京都、JP24 滋賀縣、JP25 京都府、JP27 兵庫縣、JP46 沖繩縣）
   - 國際原種：PE 秘魯、ES 西班牙、US 美國
5. 採收年月（harvestDate）：一律輸出西元 YYYY-MM。台灣民國年請自動 +1911（例如 114年12月 → 2025-12，115/5 → 2026-05）；日本令和請自動 +2018。
6. 自留世代（generation）：例如 F3、第3代、自留3代 → 輸出整數 3；未註明則輸出 null。
7. 包數（packages）與克重（grams）：若畫面同一品種擺放多包或標示「5包」，請填對應正整數（預設 1）；若標示克重如「15g」填 15，未標明則 null。
8. 提供農友（providerName）：辨識標籤上的姓名或農莊名（未寫則 null）。
9. 凡字跡潦草、反光模糊或未標明需使用者確認之欄位，請將欄位鍵名放入 unclearFields 陣列。`;
}

async function recognizeSeedPhotoWithAi({
  imageBase64,
  mimeType,
  aiClient,
  logger,
  callGeminiFn = callGeminiSafe,
  geminiConfig = SEED_PHOTO_RECOGNIZE_CONFIG
}) {
  const normalizedImg = normalizeSeedPhotoBase64(imageBase64, mimeType);
  if (!aiClient) {
    throw Object.assign(new Error("AI 辨識服務尚未就緒（缺少 Gemini Client）"), {
      statusCode: 500,
      code: "AI_CLIENT_UNAVAILABLE"
    });
  }

  const promptParts = [
    { type: "text", text: buildSeedPhotoPrompt() },
    { type: "image", data: normalizedImg.imageBase64, mime_type: normalizedImg.mimeType }
  ];

  const aiRes = await callGeminiFn(aiClient, promptParts, logger, geminiConfig);
  const parsed = parseGeminiJson(aiRes.text);
  const isSeedPhoto = Boolean(parsed && parsed.isSeedPhoto);
  const rawItems = Array.isArray(parsed && parsed.items) ? parsed.items : [];
  const items = isSeedPhoto
    ? rawItems.map(normalizeRecognizedSeedItem).filter((it) => it.cropName || it.notes || it.providerName)
    : [];

  return {
    ok: true,
    isSeedPhoto,
    summary: cleanStr(normalizeTaiwanTaiChar((parsed && parsed.summary) || (isSeedPhoto ? `已辨識出 ${items.length} 項種子` : "未偵測到種子包裝或標籤")), 300),
    items,
    usedModel: aiRes.usedModel || "",
    latencyMs: typeof aiRes.latencyMs === "number" ? aiRes.latencyMs : 0
  };
}

/**
 * 解析 HTTP 請求 JSON body
 */
function parseJsonBody(req) {
  if (!req || req.body === undefined || req.body === null) return {};
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body || "{}");
    } catch (_) {
      return {};
    }
  }
  return typeof req.body === "object" ? req.body : {};
}

/**
 * 驗證 Authorization: Bearer <idToken>
 */
async function verifyBearerToken(req, authInstance = admin.auth()) {
  const authHeader = (req && req.headers && (req.headers.authorization || req.headers.Authorization)) || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken) return null;
  return authInstance.verifyIdToken(idToken);
}

/**
 * 建立可供 functions/index.js 最小侵入式掛載的 Cloud Functions v2 HTTP 端點集合
 */
function createSeedExchangeEndpoints({ db, onRequest, logger, authInstance, geminiApiKey, aiClient }) {
  const getAuth = () => authInstance || admin.auth();
  const opts = { region: "asia-east1", cors: true };
  const aiPhotoOpts = {
    ...(geminiApiKey ? { secrets: [geminiApiKey] } : {}),
    region: "asia-east1",
    cors: true,
    memory: "512MiB",
    timeoutSeconds: 60
  };

  const verifySeedProvider = onRequest(opts, async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }
    try {
      const body = parseJsonBody(req);
      const result = await verifySeedProviderInDb(db, { name: body.name, phone: body.phone });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      logger.error("[SeedExchange] verifySeedProvider error:", err);
      res.status(500).json({ ok: false, error: err.message || "查驗失敗" });
    }
  });

  const searchSeedProviders = onRequest(opts, async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }
    try {
      const decoded = await verifyBearerToken(req, getAuth());
      if (!decoded) {
        res.status(401).json({ ok: false, error: "缺少有效身分驗證憑證" });
        return;
      }
      if (decoded.farmStaff !== true) {
        res.status(403).json({ ok: false, error: "僅限授權工作人員查詢完整農友名冊" });
        return;
      }
      const body = parseJsonBody(req);
      const result = await searchSeedProvidersInDb(db, { query: body.query, limit: body.limit });
      res.status(200).json(result);
    } catch (err) {
      logger.error("[SeedExchange] searchSeedProviders error:", err);
      res.status(500).json({ ok: false, error: err.message || "查詢失敗" });
    }
  });

  const grantParticipantQuota = onRequest(opts, async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }
    try {
      const decoded = await verifyBearerToken(req, getAuth());
      if (!decoded) {
        res.status(401).json({ ok: false, error: "缺少有效身分驗證憑證" });
        return;
      }
      if (decoded.farmStaff !== true) {
        res.status(403).json({ ok: false, error: "僅限授權工作人員核發或調整額度" });
        return;
      }
      const body = parseJsonBody(req);
      const result = await grantParticipantQuotaInDb(db, { ...body, staffUid: decoded.uid });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      logger.error("[SeedExchange] grantParticipantQuota error:", err);
      res.status(err.statusCode || 500).json({
        ok: false,
        ...(err.code ? { code: err.code } : {}),
        error: err.message || "核發額度失敗",
        ...(err.details ? { details: err.details } : {})
      });
    }
  });

  const confirmSeedClaims = onRequest(opts, async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }
    try {
      const decoded = await verifyBearerToken(req, getAuth());
      if (!decoded) {
        res.status(401).json({ ok: false, error: "請先登入後再確認領取" });
        return;
      }
      const body = parseJsonBody(req);
      const isStaff = decoded.farmStaff === true;
      const targetParticipantId = body.participantId || decoded.uid;
      const result = await confirmSeedClaimsInDb(db, {
        participantId: targetParticipantId,
        items: body.items,
        finalizeExit: Boolean(body.finalizeExit),
        notes: body.notes || "",
        eventSession: body.eventSession || "",
        actorUid: decoded.uid,
        isStaff
      });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      logger.error("[SeedExchange] confirmSeedClaims error:", err);
      res.status(err.statusCode || 500).json({
        ok: false,
        code: err.code || "CLAIM_CONFIRM_FAILED",
        error: err.message || "確認領取失敗",
        ...(err.details ? { details: err.details } : {})
      });
    }
  });

  const getNextSeedSeq = onRequest(opts, async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }
    try {
      const decoded = await verifyBearerToken(req, getAuth());
      if (!decoded) {
        res.status(401).json({ ok: false, error: "請先登入後再取得流水序號" });
        return;
      }
      const body = parseJsonBody(req);
      const result = await getNextSeedSeqInDb(db, { scope: body.scope, prefix: body.prefix });
      res.status(200).json(result);
    } catch (err) {
      logger.error("[SeedExchange] getNextSeedSeq error:", err);
      res.status(500).json({ ok: false, error: err.message || "序號生成失敗" });
    }
  });

  const batchUploadSeeds = onRequest(opts, async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }
    try {
      const decoded = await verifyBearerToken(req, getAuth());
      if (!decoded) {
        res.status(401).json({ ok: false, error: "請先登入後再批次上傳種子" });
        return;
      }
      const body = parseJsonBody(req);
      const result = await batchUploadSeedsInDb(db, {
        items: body.items,
        uid: decoded.uid,
        isStaff: decoded.farmStaff === true,
        eventSession: body.eventSession || "",
        includeVault: body.includeVault !== false
      });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      logger.error("[SeedExchange] batchUploadSeeds error:", err);
      res.status(500).json({ ok: false, error: err.message || "批次上傳失敗" });
    }
  });

  const getMySeedHistory = onRequest(opts, async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }
    try {
      const decoded = await verifyBearerToken(req, getAuth());
      if (!decoded) {
        res.status(401).json({ ok: false, error: "請先登入後再查詢個人種子清單" });
        return;
      }
      const body = parseJsonBody(req);
      const result = await getMySeedHistoryInDb(db, {
        uid: decoded.uid,
        targetName: body.name || "",
        isStaff: decoded.farmStaff === true
      });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      logger.error("[SeedExchange] getMySeedHistory error:", err);
      res.status(500).json({ ok: false, error: err.message || "查詢個人清單失敗" });
    }
  });

  const recognizeSeedPhoto = onRequest(aiPhotoOpts, async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ ok: false, error: "Method Not Allowed" });
      return;
    }
    try {
      let decoded = null;
      try {
        decoded = await verifyBearerToken(req, getAuth());
      } catch (_) {
        decoded = null;
      }
      if (!decoded) {
        res.status(401).json({ ok: false, code: "UNAUTHORIZED", error: "請先登入（匿名或工作人員皆可）後再使用 AI 拍照辨識" });
        return;
      }

      const body = parseJsonBody(req);
      const client = aiClient || (geminiApiKey ? createGeminiClient(geminiApiKey.value()) : null);
      const result = await recognizeSeedPhotoWithAi({
        imageBase64: body.imageBase64,
        mimeType: body.mimeType,
        aiClient: client,
        logger
      });
      res.status(200).json(result);
    } catch (err) {
      logger.error("[SeedExchange] recognizeSeedPhoto error:", err);
      const isClientValidationErr = Boolean(
        err && (err.code === "MISSING_IMAGE" || err.code === "UNSUPPORTED_MIME_TYPE" || err.code === "IMAGE_TOO_LARGE")
      );
      if (isClientValidationErr) {
        res.status(err.statusCode || 400).json({
          ok: false,
          code: err.code,
          error: err.message,
          ...(err.details ? { details: err.details } : {})
        });
        return;
      }

      const rawMsg = String((err && err.message) || "");
      const upstreamStatus = Number(err && err.status) || 0;
      let friendlyMsg = "AI 種子照片辨識暫時發生異常，請保持光線充足重新拍攝，或先改用手動填寫。";
      let errCode = "RECOGNIZE_FAILED";
      if (upstreamStatus === 429 || rawMsg.includes("429") || rawMsg.includes("ResourceExhausted")) {
        friendlyMsg = "AI 辨識目前流量較高，請稍候約 10 秒後再重試。";
        errCode = "AI_RATE_LIMITED";
      } else if (upstreamStatus === 503 || rawMsg.includes("503") || rawMsg.includes("Unavailable")) {
        friendlyMsg = "AI 辨識服務暫時忙碌，請稍候 5～10 秒後再試一次。";
        errCode = "AI_TEMPORARILY_UNAVAILABLE";
      } else if (rawMsg.includes("ETIMEDOUT") || rawMsg.includes("timeout") || rawMsg.includes("DEADLINE_EXCEEDED")) {
        friendlyMsg = "AI 辨識連線逾時，請確認網路狀態或稍後再拍一次。";
        errCode = "AI_TIMEOUT";
      }

      res.status(500).json({
        ok: false,
        code: errCode,
        error: friendlyMsg
      });
    }
  });

  return {
    verifySeedProvider,
    searchSeedProviders,
    grantParticipantQuota,
    confirmSeedClaims,
    getNextSeedSeq,
    batchUploadSeeds,
    getMySeedHistory,
    recognizeSeedPhoto
  };
}

module.exports = {
  PROVIDE_COLLECTION_PATH,
  RECEIVE_COLLECTION_PATH,
  COUNTERS_DOC_PATH,
  MAX_STAMP_CARD_POINTS,
  MAX_SEED_PHOTO_BASE64_BYTES,
  ALLOWED_IMAGE_MIME_TYPES,
  ALLOWED_FAMILY_CODES,
  TAIWAN_REGION_CODE_TO_NAME,
  normalizeTaiwanPhone,
  phonesMatch,
  maskPhone,
  stripPiiFields,
  sanitizeProviderPublicProfile,
  sanitizeProviderStaffProfile,
  buildProvideRecord,
  computeExistingStampCardQuota,
  computeQuotaGrant,
  validateClaimBatch,
  lookupMemberHistory2025,
  verifySeedProviderInDb,
  searchSeedProvidersInDb,
  grantParticipantQuotaInDb,
  confirmSeedClaimsInDb,
  getNextSeedSeqInDb,
  batchUploadSeedsInDb,
  getMySeedHistoryInDb,
  normalizeSeedPhotoBase64,
  normalizeHarvestYearMonth,
  normalizeFarmingMethodFromPhoto,
  normalizeGenerationFromPhoto,
  normalizeRegionFromPhoto,
  normalizeRecognizedSeedItem,
  buildSeedPhotoPrompt,
  recognizeSeedPhotoWithAi,
  parseJsonBody,
  verifyBearerToken,
  createSeedExchangeEndpoints
};
