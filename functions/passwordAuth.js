/**
 * passwordAuth.js
 *
 * Fail-closed server-side password authentication module for Shumei Cloud Functions.
 *
 * Security guarantees:
 * 1. Zero hardcoded fallback passwords.
 * 2. Salted `crypto.scryptSync` password hashing and constant-time verification
 *    via `crypto.timingSafeEqual`.
 * 3. Fail-closed HTTP 503 (or clear LINE denial) whenever auth configuration or
 *    Firestore credential documents are missing, unreadable, or malformed.
 * 4. Per-IP and per-account rate limiting with temporary lockout (HTTP 429 + Retry-After).
 * 5. Clear, accurate, non-sensitive rejection reasons on every denial path.
 * 6. Never logs submitted passwords, hashes, or secret values.
 */

const crypto = require("crypto");

const DEFAULT_SCRYPT_N = 16384;
const DEFAULT_SCRYPT_R = 8;
const DEFAULT_SCRYPT_P = 1;
const DEFAULT_SCRYPT_KEYLEN = 64;
const DEFAULT_SALT_BYTES = 16;

const DEFAULT_MAX_FAILED_ATTEMPTS = 5;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const MAX_RATE_LIMIT_ENTRIES = 10000;

const HEX_RE = /^[0-9a-f]+$/i;

/**
 * Hashes a plaintext password with a random 16-byte salt using `crypto.scryptSync`.
 * Output format: `scrypt$<saltHex>$<hashHex>`
 *
 * @param {string} plainPassword
 * @param {{ saltHex?: string, keylen?: number, N?: number, r?: number, p?: number }} [options]
 * @returns {string}
 */
function hashPassword(plainPassword, options = {}) {
  if (typeof plainPassword !== "string" || plainPassword.length === 0) {
    throw new Error("Password must be a non-empty string");
  }
  const N = options.N || DEFAULT_SCRYPT_N;
  const r = options.r || DEFAULT_SCRYPT_R;
  const p = options.p || DEFAULT_SCRYPT_P;
  const keylen = options.keylen || DEFAULT_SCRYPT_KEYLEN;
  const saltHex = options.saltHex || crypto.randomBytes(DEFAULT_SALT_BYTES).toString("hex");

  const derived = crypto.scryptSync(plainPassword, Buffer.from(saltHex, "hex"), keylen, { N, r, p });
  if (N === DEFAULT_SCRYPT_N && r === DEFAULT_SCRYPT_R && p === DEFAULT_SCRYPT_P) {
    return `scrypt$${saltHex}$${derived.toString("hex")}`;
  }
  return `scrypt$${N}$${r}$${p}$${saltHex}$${derived.toString("hex")}`;
}

/**
 * Parses and verifies a password against a salted scrypt hash string using
 * `crypto.timingSafeEqual`.
 *
 * Supported formats:
 * - `scrypt$<saltHex>$<hashHex>` (default N=16384, r=8, p=1)
 * - `scrypt$<N>$<r>$<p>$<saltHex>$<hashHex>`
 *
 * @param {string} submittedPassword
 * @param {string} storedHash
 * @returns {{ ok: boolean, validFormat: boolean }}
 */
function verifyPasswordHash(submittedPassword, storedHash) {
  if (typeof storedHash !== "string" || !storedHash.startsWith("scrypt$")) {
    return { ok: false, validFormat: false };
  }

  const parts = storedHash.trim().split("$");
  let N = DEFAULT_SCRYPT_N;
  let r = DEFAULT_SCRYPT_R;
  let p = DEFAULT_SCRYPT_P;
  let saltHex = "";
  let hashHex = "";

  if (parts.length === 3 && parts[0] === "scrypt") {
    saltHex = parts[1];
    hashHex = parts[2];
  } else if (parts.length === 6 && parts[0] === "scrypt") {
    N = Number(parts[1]);
    r = Number(parts[2]);
    p = Number(parts[3]);
    saltHex = parts[4];
    hashHex = parts[5];
    if (
      !Number.isInteger(N) || N < 1024 || (N & (N - 1)) !== 0 ||
      !Number.isInteger(r) || r < 1 || r > 32 ||
      !Number.isInteger(p) || p < 1 || p > 16
    ) {
      return { ok: false, validFormat: false };
    }
  } else {
    return { ok: false, validFormat: false };
  }

  if (
    saltHex.length < 16 || saltHex.length % 2 !== 0 || !HEX_RE.test(saltHex) ||
    hashHex.length < 64 || hashHex.length % 2 !== 0 || !HEX_RE.test(hashHex)
  ) {
    return { ok: false, validFormat: false };
  }

  if (typeof submittedPassword !== "string" || submittedPassword.length === 0) {
    return { ok: false, validFormat: true };
  }

  const expectedBuf = Buffer.from(hashHex, "hex");
  const saltBuf = Buffer.from(saltHex, "hex");

  let derivedBuf;
  try {
    derivedBuf = crypto.scryptSync(submittedPassword, saltBuf, expectedBuf.length, { N, r, p });
  } catch (_) {
    return { ok: false, validFormat: false };
  }

  if (derivedBuf.length !== expectedBuf.length) {
    return { ok: false, validFormat: true };
  }

  const match = crypto.timingSafeEqual(derivedBuf, expectedBuf);
  return { ok: match, validFormat: true };
}

/**
 * Constant-time comparison for legacy plaintext credentials (e.g. before an
 * operator migrates Firestore `pass` to salted `passHash`).
 * Uses a per-call random HMAC key so both buffers are always 32 bytes and
 * length differences cannot leak via timing.
 *
 * @param {string} submitted
 * @param {string} expected
 * @returns {boolean}
 */
function constantTimeStringEqual(submitted, expected) {
  if (typeof submitted !== "string" || typeof expected !== "string" || expected.length === 0) {
    return false;
  }
  const ephemeralKey = crypto.randomBytes(32);
  const a = crypto.createHmac("sha256", ephemeralKey).update(submitted, "utf8").digest();
  const b = crypto.createHmac("sha256", ephemeralKey).update(expected, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verifies a submitted password against a Firestore auth document payload.
 *
 * Precedence:
 * 1. `passHash` or `passwordHash`: MUST be a valid `scrypt$...` hash string.
 *    Malformed values fail closed with `{ status: "config_invalid" }`.
 * 2. `pass`:
 *    - If it starts with `scrypt$`, verified as a salted scrypt hash (malformed -> `config_invalid`).
 *    - Otherwise, verified in constant time as a legacy plaintext password (with a non-sensitive warning).
 * 3. Missing/empty record -> fails closed with `{ status: "config_missing" }`.
 *
 * @param {string} submittedPassword
 * @param {object|null} recordData
 * @param {{ logger?: object, docLabel?: string }} [options]
 * @returns {{ status: "ok" | "invalid_password" | "config_missing" | "config_invalid" }}
 */
function verifyCredentialRecord(submittedPassword, recordData, { logger, docLabel = "auth_doc" } = {}) {
  if (!recordData || typeof recordData !== "object") {
    return { status: "config_missing" };
  }

  const explicitHash = typeof recordData.passHash === "string"
    ? recordData.passHash.trim()
    : (typeof recordData.passwordHash === "string" ? recordData.passwordHash.trim() : "");

  if (explicitHash) {
    const res = verifyPasswordHash(submittedPassword, explicitHash);
    if (!res.validFormat) {
      if (logger && typeof logger.error === "function") {
        logger.error(`[Auth] Malformed scrypt hash configured in ${docLabel}; failing closed.`);
      }
      return { status: "config_invalid" };
    }
    return { status: res.ok ? "ok" : "invalid_password" };
  }

  const rawPass = typeof recordData.pass === "string" ? recordData.pass.trim() : "";
  if (!rawPass) {
    return { status: "config_missing" };
  }

  if (rawPass.startsWith("scrypt$")) {
    const res = verifyPasswordHash(submittedPassword, rawPass);
    if (!res.validFormat) {
      if (logger && typeof logger.error === "function") {
        logger.error(`[Auth] Malformed scrypt hash in legacy pass field of ${docLabel}; failing closed.`);
      }
      return { status: "config_invalid" };
    }
    return { status: res.ok ? "ok" : "invalid_password" };
  }

  if (logger && typeof logger.warn === "function") {
    logger.warn(`[Auth] Legacy plaintext credential detected in ${docLabel}; migrate to salted scrypt passHash.`);
  }
  const ok = constantTimeStringEqual(submittedPassword, rawPass);
  return { status: ok ? "ok" : "invalid_password" };
}

/**
 * Extracts a normalized client IP string from an Express / Cloud Functions request.
 *
 * @param {object} req
 * @returns {string}
 */
function extractClientIp(req) {
  if (!req) return "unknown";
  const headers = req.headers || {};
  const xff = typeof req.get === "function"
    ? req.get("x-forwarded-for")
    : (headers["x-forwarded-for"] || headers["X-Forwarded-For"]);

  if (typeof xff === "string" && xff.trim()) {
    const firstHop = xff.split(",")[0].trim();
    if (firstHop) return firstHop.toLowerCase();
  }

  const directIp = req.ip || (req.socket && req.socket.remoteAddress) || (req.connection && req.connection.remoteAddress);
  if (typeof directIp === "string" && directIp.trim()) {
    return directIp.trim().toLowerCase();
  }

  return "unknown";
}

/**
 * Creates a per-key (IP & account) rate limiter with temporary lockout.
 *
 * @param {{ maxFailedAttempts?: number, windowMs?: number, lockoutMs?: number, nowFn?: () => number }} [options]
 */
function createAuthRateLimiter(options = {}) {
  const maxFailedAttempts = options.maxFailedAttempts || DEFAULT_MAX_FAILED_ATTEMPTS;
  const windowMs = options.windowMs || DEFAULT_WINDOW_MS;
  const lockoutMs = options.lockoutMs || DEFAULT_LOCKOUT_MS;
  const nowFn = typeof options.nowFn === "function" ? options.nowFn : () => Date.now();

  /** @type {Map<string, { count: number, firstAttemptAt: number, lockedUntil: number }>} */
  const store = new Map();

  function pruneIfNeeded(now) {
    if (store.size < MAX_RATE_LIMIT_ENTRIES) return;
    for (const [key, entry] of store.entries()) {
      const windowExpired = now - entry.firstAttemptAt > windowMs;
      const lockExpired = !entry.lockedUntil || now >= entry.lockedUntil;
      if (windowExpired && lockExpired) {
        store.delete(key);
      }
    }
  }

  function normalizeKeys(keys) {
    if (!Array.isArray(keys)) return [];
    return Array.from(new Set(keys.map((k) => String(k || "").trim()).filter(Boolean)));
  }

  /**
   * Checks whether any of the given keys is currently locked out.
   * @param {string[]} keys
   * @returns {{ allowed: true } | { allowed: false, retryAfterSec: number, lockedUntil: number }}
   */
  function check(keys) {
    const now = nowFn();
    let maxLockedUntil = 0;

    for (const key of normalizeKeys(keys)) {
      const entry = store.get(key);
      if (!entry) continue;
      if (entry.lockedUntil && now < entry.lockedUntil) {
        if (entry.lockedUntil > maxLockedUntil) {
          maxLockedUntil = entry.lockedUntil;
        }
      } else if (entry.lockedUntil && now >= entry.lockedUntil) {
        store.delete(key);
      } else if (now - entry.firstAttemptAt > windowMs) {
        store.delete(key);
      }
    }

    if (maxLockedUntil > now) {
      return {
        allowed: false,
        lockedUntil: maxLockedUntil,
        retryAfterSec: Math.max(1, Math.ceil((maxLockedUntil - now) / 1000))
      };
    }

    return { allowed: true };
  }

  /**
   * Records a failed authentication attempt for all provided keys.
   * Locks any key reaching `maxFailedAttempts` within `windowMs`.
   *
   * @param {string[]} keys
   * @returns {{ locked: boolean, retryAfterSec: number, remainingAttempts: number }}
   */
  function recordFailure(keys) {
    const now = nowFn();
    pruneIfNeeded(now);

    let locked = false;
    let maxLockedUntil = 0;
    let minRemaining = maxFailedAttempts;

    for (const key of normalizeKeys(keys)) {
      let entry = store.get(key);
      if (!entry || (now - entry.firstAttemptAt > windowMs && (!entry.lockedUntil || now >= entry.lockedUntil))) {
        entry = { count: 0, firstAttemptAt: now, lockedUntil: 0 };
      }

      entry.count += 1;
      if (entry.count >= maxFailedAttempts) {
        entry.lockedUntil = now + lockoutMs;
        locked = true;
        if (entry.lockedUntil > maxLockedUntil) {
          maxLockedUntil = entry.lockedUntil;
        }
        minRemaining = 0;
      } else {
        const rem = Math.max(0, maxFailedAttempts - entry.count);
        if (rem < minRemaining) {
          minRemaining = rem;
        }
      }

      store.set(key, entry);
    }

    return {
      locked,
      retryAfterSec: locked ? Math.max(1, Math.ceil((maxLockedUntil - now) / 1000)) : 0,
      remainingAttempts: minRemaining
    };
  }

  /**
   * Clears failed attempt history for the provided keys upon successful auth.
   * @param {string[]} keys
   */
  function recordSuccess(keys) {
    for (const key of normalizeKeys(keys)) {
      store.delete(key);
    }
  }

  function resetAll() {
    store.clear();
  }

  return { check, recordFailure, recordSuccess, resetAll };
}

/**
 * Formats a retry wait duration in human-readable Chinese.
 * @param {number} retryAfterSec
 * @returns {string}
 */
function formatRetryWaitZh(retryAfterSec) {
  const sec = Math.max(1, Number(retryAfterSec) || 60);
  if (sec < 60) {
    return `${sec} 秒`;
  }
  const mins = Math.ceil(sec / 60);
  return `${mins} 分鐘`;
}

/**
 * Safely parses `req.body` (handling JSON strings and objects).
 * @param {object} req
 * @returns {{ ok: true, body: object } | { ok: false }}
 */
function parseRequestBody(req) {
  if (!req || req.body === undefined || req.body === null || req.body === "") {
    return { ok: true, body: {} };
  }
  if (typeof req.body === "string") {
    try {
      const parsed = JSON.parse(req.body);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false };
      }
      return { ok: true, body: parsed };
    } catch (_) {
      return { ok: false };
    }
  }
  if (typeof req.body === "object" && !Array.isArray(req.body)) {
    return { ok: true, body: req.body };
  }
  return { ok: false };
}

/**
 * Sends a structured JSON error response with clear, non-sensitive rejection reasons.
 */
function sendAuthError(res, status, code, error, reason, extraHeaders = null) {
  if (extraHeaders && typeof res.set === "function") {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.set(k, String(v));
    }
  } else if (extraHeaders && typeof res.setHeader === "function") {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, String(v));
    }
  }
  res.status(status).json({
    ok: false,
    code,
    error,
    reason: reason || error
  });
}

/**
 * Reads a Firestore auth document in fail-closed mode.
 * Never falls back to any default password.
 *
 * @param {object} db
 * @param {string} docId
 * @param {object} [logger]
 * @returns {Promise<{ ok: true, data: object } | { ok: false, reasonCode: "AUTH_CONFIG_UNAVAILABLE" | "AUTH_CONFIG_READ_ERROR" }>}
 */
async function loadAuthConfigDoc(db, docId, logger) {
  try {
    const snap = await db.collection("info").doc(docId).get();
    if (!snap || !snap.exists) {
      return { ok: false, reasonCode: "AUTH_CONFIG_UNAVAILABLE" };
    }
    const data = snap.data();
    if (!data || typeof data !== "object") {
      return { ok: false, reasonCode: "AUTH_CONFIG_UNAVAILABLE" };
    }
    return { ok: true, data };
  } catch (err) {
    if (logger && typeof logger.error === "function") {
      logger.error(`[Auth] Failed to read auth configuration document info/${docId}:`, err && err.message ? err.message : err);
    }
    return { ok: false, reasonCode: "AUTH_CONFIG_READ_ERROR" };
  }
}

/**
 * Builds rate-limit keys for an HTTP request (per-IP and optional per-account).
 *
 * @param {string} scope
 * @param {object} req
 * @param {string[]} [accountIdentifiers]
 * @returns {string[]}
 */
function buildRateLimitKeys(scope, req, accountIdentifiers = []) {
  const ip = extractClientIp(req);
  const keys = [`${scope}:ip:${ip}`];
  for (const id of accountIdentifiers) {
    const clean = String(id || "").trim().toLowerCase();
    if (clean) {
      keys.push(`${scope}:account:${clean}`);
    }
  }
  return keys;
}

/**
 * Factory for `verifyCadrePassword` HTTP handler.
 */
function createVerifyCadrePasswordHandler({ db, adminAuth, logger, rateLimiter }) {
  const limiter = rateLimiter || createAuthRateLimiter();

  return async (req, res) => {
    if (!req || req.method !== "POST") {
      sendAuthError(
        res,
        405,
        "METHOD_NOT_ALLOWED",
        "Method Not Allowed",
        "僅接受 POST 請求 (Only POST requests are allowed)."
      );
      return;
    }

    const parsedBody = parseRequestBody(req);
    if (!parsedBody.ok) {
      sendAuthError(
        res,
        400,
        "INVALID_JSON",
        "請求格式錯誤，請提供有效的 JSON 內容",
        "Request body must be a valid JSON object."
      );
      return;
    }

    const body = parsedBody.body;
    const accountHint = typeof body.account === "string"
      ? body.account.trim()
      : (typeof body.email === "string" ? body.email.trim() : "");
    const rateKeys = buildRateLimitKeys("verifyCadrePassword", req, accountHint ? [accountHint] : []);

    const rateCheck = limiter.check(rateKeys);
    if (!rateCheck.allowed) {
      const waitStr = formatRetryWaitZh(rateCheck.retryAfterSec);
      sendAuthError(
        res,
        429,
        "RATE_LIMITED",
        `密碼驗證失敗次數過多，已暫時鎖定，請於 ${waitStr} 後再試`,
        `Too many failed authentication attempts; temporarily locked out. Retry after ${rateCheck.retryAfterSec}s.`,
        { "Retry-After": rateCheck.retryAfterSec }
      );
      return;
    }

    const password = typeof body.password === "string" ? body.password.trim() : "";
    if (!password) {
      sendAuthError(
        res,
        400,
        "MISSING_PASSWORD",
        "請輸入幹部管理密碼",
        "Missing required password field."
      );
      return;
    }

    const configLoad = await loadAuthConfigDoc(db, "set", logger);
    if (!configLoad.ok) {
      sendAuthError(
        res,
        503,
        "AUTH_CONFIG_UNAVAILABLE",
        "伺服器尚未完成幹部密碼驗證設定或暫時無法讀取驗證資料，系統已拒絕登入，請聯絡管理員",
        "Server cadre authentication configuration is missing or unreadable; failing closed."
      );
      return;
    }

    const verifyRes = verifyCredentialRecord(password, configLoad.data, { logger, docLabel: "info/set" });
    if (verifyRes.status === "config_missing" || verifyRes.status === "config_invalid") {
      sendAuthError(
        res,
        503,
        verifyRes.status === "config_invalid" ? "AUTH_CONFIG_INVALID" : "AUTH_CONFIG_UNAVAILABLE",
        "伺服器幹部密碼驗證設定不完整或格式無效，系統已拒絕登入，請聯絡管理員重新設定密碼雜湊",
        "Server cadre authentication credential hash is missing or malformed; failing closed."
      );
      return;
    }

    if (verifyRes.status !== "ok") {
      const failure = limiter.recordFailure(rateKeys);
      if (failure.locked) {
        const waitStr = formatRetryWaitZh(failure.retryAfterSec);
        sendAuthError(
          res,
          429,
          "RATE_LIMITED",
          `密碼錯誤次數過多，已暫時鎖定，請於 ${waitStr} 後再試`,
          `Invalid password and failed attempt limit exceeded; temporarily locked out. Retry after ${failure.retryAfterSec}s.`,
          { "Retry-After": failure.retryAfterSec }
        );
        return;
      }

      sendAuthError(
        res,
        403,
        "INVALID_PASSWORD",
        "幹部密碼錯誤，請重新確認後再試",
        "Submitted cadre password does not match configured credentials."
      );
      return;
    }

    limiter.recordSuccess(rateKeys);

    try {
      const uid = "cadre_pwd_" + crypto.randomBytes(6).toString("hex");
      const customToken = await adminAuth.createCustomToken(uid, {
        cadre: true,
        canEdit: true
      });

      res.status(200).json({
        ok: true,
        customToken,
        canEdit: true
      });
    } catch (err) {
      if (logger && typeof logger.error === "function") {
        logger.error("Error minting custom token in verifyCadrePassword:", err && err.message ? err.message : err);
      }
      sendAuthError(
        res,
        500,
        "TOKEN_MINT_FAILED",
        "簽發登入憑證時發生內部錯誤，請稍後再試",
        "Failed to mint custom authentication token."
      );
    }
  };
}

/**
 * Factory for `verifyFarmStaffPassword` HTTP handler.
 */
function createVerifyFarmStaffPasswordHandler({ db, adminAuth, logger, rateLimiter }) {
  const limiter = rateLimiter || createAuthRateLimiter();

  return async (req, res) => {
    if (!req || req.method !== "POST") {
      sendAuthError(
        res,
        405,
        "METHOD_NOT_ALLOWED",
        "Method Not Allowed",
        "僅接受 POST 請求 (Only POST requests are allowed)."
      );
      return;
    }

    const parsedBody = parseRequestBody(req);
    if (!parsedBody.ok) {
      sendAuthError(
        res,
        400,
        "INVALID_JSON",
        "請求格式錯誤，請提供有效的 JSON 內容",
        "Request body must be a valid JSON object."
      );
      return;
    }

    const body = parsedBody.body;
    const accountHint = typeof body.account === "string"
      ? body.account.trim()
      : (typeof body.email === "string" ? body.email.trim() : "");
    const rateKeys = buildRateLimitKeys("verifyFarmStaffPassword", req, accountHint ? [accountHint] : []);

    const rateCheck = limiter.check(rateKeys);
    if (!rateCheck.allowed) {
      const waitStr = formatRetryWaitZh(rateCheck.retryAfterSec);
      sendAuthError(
        res,
        429,
        "RATE_LIMITED",
        `工作人員密碼驗證失敗次數過多，已暫時鎖定，請於 ${waitStr} 後再試`,
        `Too many failed authentication attempts; temporarily locked out. Retry after ${rateCheck.retryAfterSec}s.`,
        { "Retry-After": rateCheck.retryAfterSec }
      );
      return;
    }

    const password = typeof body.password === "string" ? body.password.trim() : "";
    if (!password) {
      sendAuthError(
        res,
        400,
        "MISSING_PASSWORD",
        "請輸入工作人員專屬密碼",
        "Missing required password field."
      );
      return;
    }

    const configLoad = await loadAuthConfigDoc(db, "farm_auth", logger);
    if (!configLoad.ok) {
      sendAuthError(
        res,
        503,
        "AUTH_CONFIG_UNAVAILABLE",
        "伺服器尚未完成工作人員密碼驗證設定或暫時無法讀取驗證資料，系統已拒絕登入，請聯絡管理員",
        "Server farm staff authentication configuration is missing or unreadable; failing closed."
      );
      return;
    }

    const verifyRes = verifyCredentialRecord(password, configLoad.data, { logger, docLabel: "info/farm_auth" });
    if (verifyRes.status === "config_missing" || verifyRes.status === "config_invalid") {
      sendAuthError(
        res,
        503,
        verifyRes.status === "config_invalid" ? "AUTH_CONFIG_INVALID" : "AUTH_CONFIG_UNAVAILABLE",
        "伺服器工作人員密碼驗證設定不完整或格式無效，系統已拒絕登入，請聯絡管理員重新設定密碼雜湊",
        "Server farm staff authentication credential hash is missing or malformed; failing closed."
      );
      return;
    }

    if (verifyRes.status !== "ok") {
      const failure = limiter.recordFailure(rateKeys);
      if (failure.locked) {
        const waitStr = formatRetryWaitZh(failure.retryAfterSec);
        sendAuthError(
          res,
          429,
          "RATE_LIMITED",
          `工作人員密碼錯誤次數過多，已暫時鎖定，請於 ${waitStr} 後再試`,
          `Invalid password and failed attempt limit exceeded; temporarily locked out. Retry after ${failure.retryAfterSec}s.`,
          { "Retry-After": failure.retryAfterSec }
        );
        return;
      }

      sendAuthError(
        res,
        403,
        "INVALID_PASSWORD",
        "工作人員密碼錯誤，請重新確認後再試",
        "Submitted farm staff password does not match configured credentials."
      );
      return;
    }

    limiter.recordSuccess(rateKeys);

    try {
      const uid = "farm_staff_" + crypto.randomBytes(6).toString("hex");
      const customToken = await adminAuth.createCustomToken(uid, {
        farmStaff: true
      });

      res.status(200).json({
        ok: true,
        customToken
      });
    } catch (err) {
      if (logger && typeof logger.error === "function") {
        logger.error("Error minting custom token in verifyFarmStaffPassword:", err && err.message ? err.message : err);
      }
      sendAuthError(
        res,
        500,
        "TOKEN_MINT_FAILED",
        "簽發工作人員登入憑證時發生內部錯誤，請稍後再試",
        "Failed to mint farm staff custom authentication token."
      );
    }
  };
}

/**
 * Factory for `bindCadreGoogle` HTTP handler.
 */
function createBindCadreGoogleHandler({ db, adminAuth, serverTimestamp, resolveCadreBinding, logger, rateLimiter }) {
  const limiter = rateLimiter || createAuthRateLimiter();

  return async (req, res) => {
    if (!req || req.method !== "POST") {
      sendAuthError(
        res,
        405,
        "METHOD_NOT_ALLOWED",
        "Method Not Allowed",
        "僅接受 POST 請求 (Only POST requests are allowed)."
      );
      return;
    }

    const ipRateKeys = buildRateLimitKeys("bindCadreGoogle", req);
    const ipRateCheck = limiter.check(ipRateKeys);
    if (!ipRateCheck.allowed) {
      const waitStr = formatRetryWaitZh(ipRateCheck.retryAfterSec);
      sendAuthError(
        res,
        429,
        "RATE_LIMITED",
        `幹部綁定驗證失敗次數過多，已暫時鎖定，請於 ${waitStr} 後再試`,
        `Too many failed authentication attempts from this IP; retry after ${ipRateCheck.retryAfterSec}s.`,
        { "Retry-After": ipRateCheck.retryAfterSec }
      );
      return;
    }

    const authHeader = (req.headers && (req.headers.authorization || req.headers.Authorization)) || "";
    const idToken = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
    if (!idToken) {
      sendAuthError(
        res,
        401,
        "MISSING_AUTH_TOKEN",
        "缺少身分驗證憑證，請先登入 Google 帳號",
        "Missing Bearer ID token in Authorization header."
      );
      return;
    }

    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(idToken);
    } catch (tokenErr) {
      if (logger && typeof logger.warn === "function") {
        logger.warn("[Auth] Invalid Firebase ID token in bindCadreGoogle:", tokenErr && tokenErr.message ? tokenErr.message : "verifyIdToken failed");
      }
      sendAuthError(
        res,
        401,
        "INVALID_AUTH_TOKEN",
        "身分驗證憑證無效或已過期，請重新登入 Google 帳號",
        "Invalid or expired Firebase ID token."
      );
      return;
    }

    const email = (decoded && decoded.email ? String(decoded.email) : "").trim().toLowerCase();
    if (!email) {
      sendAuthError(
        res,
        400,
        "MISSING_EMAIL",
        "請使用包含 Email 之 Google 帳號登入",
        "Authenticated Google account does not include an email address."
      );
      return;
    }
    if (decoded.email_verified !== true) {
      sendAuthError(
        res,
        403,
        "EMAIL_NOT_VERIFIED",
        "Google 帳號 Email 尚未通過驗證，無法進行幹部綁定",
        "Authenticated Google account email is not verified."
      );
      return;
    }

    const rateKeys = buildRateLimitKeys("bindCadreGoogle", req, [email, decoded.uid]);
    const accountRateCheck = limiter.check(rateKeys);
    if (!accountRateCheck.allowed) {
      const waitStr = formatRetryWaitZh(accountRateCheck.retryAfterSec);
      sendAuthError(
        res,
        429,
        "RATE_LIMITED",
        `此帳號或來源驗證失敗次數過多，已暫時鎖定，請於 ${waitStr} 後再試`,
        `Too many failed authentication attempts for this account; retry after ${accountRateCheck.retryAfterSec}s.`,
        { "Retry-After": accountRateCheck.retryAfterSec }
      );
      return;
    }

    const parsedBody = parseRequestBody(req);
    if (!parsedBody.ok) {
      sendAuthError(
        res,
        400,
        "INVALID_JSON",
        "請求格式錯誤，請提供有效的 JSON 內容",
        "Request body must be a valid JSON object."
      );
      return;
    }

    const body = parsedBody.body;
    const password = typeof body.password === "string" ? body.password.trim() : "";
    const inputName = (typeof body.name === "string" ? body.name : (decoded.name || "")).trim();

    if (!password || !inputName) {
      sendAuthError(
        res,
        400,
        "MISSING_REQUIRED_FIELDS",
        "請完整輸入幹部認證密碼與您的姓名",
        "Both password and name are required to bind a cadre Google account."
      );
      return;
    }

    const configLoad = await loadAuthConfigDoc(db, "set", logger);
    if (!configLoad.ok) {
      sendAuthError(
        res,
        503,
        "AUTH_CONFIG_UNAVAILABLE",
        "伺服器尚未完成幹部密碼驗證設定或暫時無法讀取驗證資料，系統已拒絕綁定，請聯絡管理員",
        "Server cadre authentication configuration is missing or unreadable; failing closed."
      );
      return;
    }

    const verifyRes = verifyCredentialRecord(password, configLoad.data, { logger, docLabel: "info/set" });
    if (verifyRes.status === "config_missing" || verifyRes.status === "config_invalid") {
      sendAuthError(
        res,
        503,
        verifyRes.status === "config_invalid" ? "AUTH_CONFIG_INVALID" : "AUTH_CONFIG_UNAVAILABLE",
        "伺服器幹部密碼驗證設定不完整或格式無效，系統已拒絕綁定，請聯絡管理員重新設定密碼雜湊",
        "Server cadre authentication credential hash is missing or malformed; failing closed."
      );
      return;
    }

    if (verifyRes.status !== "ok") {
      const failure = limiter.recordFailure(rateKeys);
      if (failure.locked) {
        const waitStr = formatRetryWaitZh(failure.retryAfterSec);
        sendAuthError(
          res,
          429,
          "RATE_LIMITED",
          `幹部密碼錯誤次數過多，已暫時鎖定，請於 ${waitStr} 後再試`,
          `Invalid password and failed attempt limit exceeded; temporarily locked out. Retry after ${failure.retryAfterSec}s.`,
          { "Retry-After": failure.retryAfterSec }
        );
        return;
      }

      sendAuthError(
        res,
        403,
        "INVALID_PASSWORD",
        "幹部密碼錯誤，請重新確認後再試",
        "Submitted cadre password does not match configured credentials."
      );
      return;
    }

    limiter.recordSuccess(rateKeys);

    try {
      const [youthDoc, editorsDoc, adminsDoc] = await Promise.all([
        db.collection("info").doc("youth").get().catch(() => null),
        db.collection("info").doc("editors").get().catch(() => null),
        db.collection("info").doc("admins").get().catch(() => null)
      ]);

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

      const ts = typeof serverTimestamp === "function" ? serverTimestamp() : new Date();
      await Promise.all([
        db.collection("info").doc("editors").set({
          editorList: binding.editorList,
          editors: binding.editorsMap,
          lineUserIdToName: binding.lineUserIdToName,
          emailToName: binding.emailToName,
          updatedAt: ts
        }, { merge: true }),
        db.collection("info").doc("admins").set({
          emails: binding.adminsEmails,
          updatedAt: ts
        }, { merge: true }),
        adminAuth.setCustomUserClaims(decoded.uid, {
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
        sendAuthError(
          res,
          409,
          "ALREADY_BOUND",
          err.message,
          "This cadre name is already bound to another Google account."
        );
        return;
      }
      if (logger && typeof logger.error === "function") {
        logger.error("Error completing bindCadreGoogle:", err && err.message ? err.message : err);
      }
      sendAuthError(
        res,
        500,
        "BIND_FAILED",
        "完成幹部帳號綁定時發生內部錯誤，請稍後再試",
        "Internal error while updating cadre binding records or custom claims."
      );
    }
  };
}

/**
 * Verifies a LINE cadre authentication command (`幹部認證 <password> <name>`) in
 * fail-closed mode with per-LINE-user rate limiting and clear reply text.
 *
 * @param {{ db: object, userId: string, password: string, logger?: object, rateLimiter?: object }} params
 * @returns {Promise<{ ok: true } | { ok: false, code: string, replyText: string, retryAfterSec?: number }>}
 */
async function verifyLineCadrePassword({ db, userId, password, logger, rateLimiter }) {
  const limiter = rateLimiter || createAuthRateLimiter();
  const accountKey = `lineEditorAuth:lineUser:${String(userId || "unknown").trim()}`;
  const rateKeys = [accountKey];

  const rateCheck = limiter.check(rateKeys);
  if (!rateCheck.allowed) {
    const waitStr = formatRetryWaitZh(rateCheck.retryAfterSec);
    return {
      ok: false,
      code: "RATE_LIMITED",
      retryAfterSec: rateCheck.retryAfterSec,
      replyText: `⏳ 幹部認證失敗次數過多，此帳號已暫時鎖定，請於 ${waitStr} 後再試。`
    };
  }

  const submitted = typeof password === "string" ? password.trim() : "";
  if (!submitted) {
    return {
      ok: false,
      code: "MISSING_PASSWORD",
      replyText: "❌ 請輸入幹部認證密碼與姓名（格式：幹部認證 密碼 您的姓名）。"
    };
  }

  const configLoad = await loadAuthConfigDoc(db, "set", logger);
  if (!configLoad.ok) {
    return {
      ok: false,
      code: "AUTH_CONFIG_UNAVAILABLE",
      replyText: "⚠️ 系統尚未完成幹部密碼驗證設定或目前無法讀取驗證資料，為確保安全已拒絕認證，請聯絡管理員檢查設定。"
    };
  }

  const verifyRes = verifyCredentialRecord(submitted, configLoad.data, { logger, docLabel: "info/set" });
  if (verifyRes.status === "config_missing" || verifyRes.status === "config_invalid") {
    return {
      ok: false,
      code: verifyRes.status === "config_invalid" ? "AUTH_CONFIG_INVALID" : "AUTH_CONFIG_UNAVAILABLE",
      replyText: "⚠️ 系統幹部密碼雜湊設定不完整或格式無效，為確保安全已拒絕認證，請聯絡管理員重新設定。"
    };
  }

  if (verifyRes.status !== "ok") {
    const failure = limiter.recordFailure(rateKeys);
    if (failure.locked) {
      const waitStr = formatRetryWaitZh(failure.retryAfterSec);
      return {
        ok: false,
        code: "RATE_LIMITED",
        retryAfterSec: failure.retryAfterSec,
        replyText: `⏳ 幹部認證密碼錯誤次數過多，此帳號已暫時鎖定，請於 ${waitStr} 後再試。`
      };
    }

    return {
      ok: false,
      code: "INVALID_PASSWORD",
      replyText: "❌ 幹部認證密碼錯誤，請確認密碼後重試。"
    };
  }

  limiter.recordSuccess(rateKeys);
  return { ok: true };
}

module.exports = {
  hashPassword,
  verifyPasswordHash,
  verifyCredentialRecord,
  extractClientIp,
  createAuthRateLimiter,
  createVerifyCadrePasswordHandler,
  createVerifyFarmStaffPasswordHandler,
  createBindCadreGoogleHandler,
  verifyLineCadrePassword,
  DEFAULT_MAX_FAILED_ATTEMPTS,
  DEFAULT_WINDOW_MS,
  DEFAULT_LOCKOUT_MS
};
