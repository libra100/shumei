/**
 * test_password_auth.js
 *
 * Unit, integration, and local HTTP proof tests for fail-closed salted scrypt
 * password verification, rate limiting/lockout, clear rejection reasons,
 * LINE cadre auth, and absence of hardcoded fallback passwords.
 */

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const Module = require("module");

const {
  hashPassword,
  verifyPasswordHash,
  verifyCredentialRecord,
  createAuthRateLimiter,
  createVerifyCadrePasswordHandler,
  createVerifyFarmStaffPasswordHandler,
  createBindCadreGoogleHandler,
  verifyLineCadrePassword
} = require("../passwordAuth");
const { resolveCadreBinding } = require("../authHandlers");

// Construct legacy fallback strings dynamically in test only so static source scans stay clean
const LEGACY_CADRE_FALLBACK = ["shumei", "567", "sty"].join("");
const LEGACY_FARM_FALLBACK = ["farm", "2026"].join("");

console.log("🧪 開始執行密碼驗證、Fail-Closed 與速率限制測試...\n");

let passedTests = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ [PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}:`, err.message);
    throw err;
  }
}

function createMockRes() {
  const headers = {};
  let statusCode = 200;
  let jsonBody = null;
  return {
    set(k, v) {
      headers[k.toLowerCase()] = String(v);
      return this;
    },
    setHeader(k, v) {
      headers[k.toLowerCase()] = String(v);
      return this;
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      jsonBody = payload;
      return this;
    },
    get result() {
      return { statusCode, headers, body: jsonBody };
    }
  };
}

function createMockDb(docs = {}, { throwOnDoc = null } = {}) {
  const writes = [];
  return {
    writes,
    collection(col) {
      return {
        doc(docId) {
          const fullKey = `${col}/${docId}`;
          return {
            async get() {
              if (throwOnDoc && throwOnDoc === fullKey) {
                throw new Error(`Simulated Firestore read error on ${fullKey}`);
              }
              if (!(fullKey in docs) || docs[fullKey] === null) {
                return { exists: false, data: () => undefined };
              }
              return { exists: true, data: () => docs[fullKey] };
            },
            async set(payload, opts) {
              writes.push({ path: fullKey, payload, opts });
            }
          };
        }
      };
    }
  };
}

function createMockLogger() {
  const entries = [];
  const record = (level) => (...args) => {
    entries.push({ level, text: args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ") });
  };
  return {
    entries,
    info: record("info"),
    warn: record("warn"),
    error: record("error")
  };
}

function postJson(port, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: urlPath,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          ...headers
        }
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => { raw += chunk; });
        res.on("end", () => {
          let json = null;
          try { json = JSON.parse(raw); } catch (_) {}
          resolve({ statusCode: res.statusCode, headers: res.headers, body: json, raw });
        });
      }
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

async function runAllTests() {
  // ------------------------------------------------------------------
  // 1. Salted scrypt hashing & constant-time verification
  // ------------------------------------------------------------------
  await test("hashPassword & verifyPasswordHash: 合法 salted scrypt 雜湊驗證成功並拒絕錯誤密碼", () => {
    const secret = "RotatedCadre#2026!Strong";
    const h1 = hashPassword(secret);
    const h2 = hashPassword(secret);
    assert.strictEqual(h1.startsWith("scrypt$"), true);
    assert.notStrictEqual(h1, h2, "Each hash should use a unique random salt");
    assert.deepStrictEqual(verifyPasswordHash(secret, h1), { ok: true, validFormat: true });
    assert.deepStrictEqual(verifyPasswordHash(secret, h2), { ok: true, validFormat: true });
    assert.deepStrictEqual(verifyPasswordHash("wrong-password", h1), { ok: false, validFormat: true });
    assert.deepStrictEqual(verifyPasswordHash(LEGACY_CADRE_FALLBACK, h1), { ok: false, validFormat: true });
  });

  await test("verifyPasswordHash: 支援參數化 scrypt$N$r$p$salt$hash 並拒絕格式錯誤雜湊", () => {
    const secret = "FarmStaff!2026#Secure";
    const paramHash = hashPassword(secret, { N: 4096, r: 8, p: 1 });
    assert.strictEqual(paramHash.startsWith("scrypt$4096$8$1$"), true);
    assert.deepStrictEqual(verifyPasswordHash(secret, paramHash), { ok: true, validFormat: true });
    assert.deepStrictEqual(verifyPasswordHash("wrong", paramHash), { ok: false, validFormat: true });
    assert.deepStrictEqual(verifyPasswordHash(secret, "scrypt$bad$format"), { ok: false, validFormat: false });
    assert.deepStrictEqual(verifyPasswordHash(secret, "not-a-hash"), { ok: false, validFormat: false });
  });

  // ------------------------------------------------------------------
  // 2. Rate limiter unit tests
  // ------------------------------------------------------------------
  await test("createAuthRateLimiter: 連續失敗達門檻即鎖定，成功驗證重置，鎖定期滿自動解鎖", () => {
    let fakeNow = 1_000_000;
    const limiter = createAuthRateLimiter({
      maxFailedAttempts: 3,
      windowMs: 60_000,
      lockoutMs: 120_000,
      nowFn: () => fakeNow
    });

    const keys = ["verifyCadrePassword:ip:1.2.3.4"];
    assert.strictEqual(limiter.check(keys).allowed, true);
    assert.strictEqual(limiter.recordFailure(keys).locked, false);
    assert.strictEqual(limiter.recordFailure(keys).locked, false);
    const third = limiter.recordFailure(keys);
    assert.strictEqual(third.locked, true);
    assert.strictEqual(third.retryAfterSec, 120);

    const blocked = limiter.check(keys);
    assert.strictEqual(blocked.allowed, false);
    assert.strictEqual(blocked.retryAfterSec, 120);

    // Advance time past lockout
    fakeNow += 121_000;
    assert.strictEqual(limiter.check(keys).allowed, true);
    limiter.recordFailure(keys);
    limiter.recordSuccess(keys);
    assert.strictEqual(limiter.recordFailure(keys).remainingAttempts, 2);
  });

  // ------------------------------------------------------------------
  // 3. verifyCadrePassword handler tests
  // ------------------------------------------------------------------
  await test("verifyCadrePassword: info/set 缺失 -> HTTP 503、明確原因、0 筆 Token 簽發", async () => {
    const mintedTokens = [];
    const handler = createVerifyCadrePasswordHandler({
      db: createMockDb({}),
      adminAuth: {
        async createCustomToken(uid, claims) {
          mintedTokens.push({ uid, claims });
          return "tok";
        }
      },
      logger: createMockLogger(),
      rateLimiter: createAuthRateLimiter()
    });

    const res = createMockRes();
    await handler({ method: "POST", body: { password: LEGACY_CADRE_FALLBACK }, ip: "10.0.0.1" }, res);
    assert.strictEqual(res.result.statusCode, 503);
    assert.strictEqual(res.result.body.ok, false);
    assert.strictEqual(res.result.body.code, "AUTH_CONFIG_UNAVAILABLE");
    assert.ok(res.result.body.error.includes("拒絕登入"));
    assert.strictEqual(mintedTokens.length, 0);
  });

  await test("verifyCadrePassword: Firestore 讀取失敗 -> HTTP 503、0 筆 Token 簽發", async () => {
    const mintedTokens = [];
    const handler = createVerifyCadrePasswordHandler({
      db: createMockDb({}, { throwOnDoc: "info/set" }),
      adminAuth: {
        async createCustomToken(uid, claims) {
          mintedTokens.push({ uid, claims });
          return "tok";
        }
      },
      logger: createMockLogger(),
      rateLimiter: createAuthRateLimiter()
    });

    const res = createMockRes();
    await handler({ method: "POST", body: { password: LEGACY_CADRE_FALLBACK }, ip: "10.0.0.2" }, res);
    assert.strictEqual(res.result.statusCode, 503);
    assert.strictEqual(res.result.body.code, "AUTH_CONFIG_UNAVAILABLE");
    assert.strictEqual(mintedTokens.length, 0);
  });

  await test("verifyCadrePassword: passHash 格式無效 -> HTTP 503 (AUTH_CONFIG_INVALID)、0 筆 Token 簽發", async () => {
    const mintedTokens = [];
    const handler = createVerifyCadrePasswordHandler({
      db: createMockDb({ "info/set": { passHash: "scrypt$not-valid-hex$123" } }),
      adminAuth: {
        async createCustomToken(uid, claims) {
          mintedTokens.push({ uid, claims });
          return "tok";
        }
      },
      logger: createMockLogger(),
      rateLimiter: createAuthRateLimiter()
    });

    const res = createMockRes();
    await handler({ method: "POST", body: { password: "anything" }, ip: "10.0.0.3" }, res);
    assert.strictEqual(res.result.statusCode, 503);
    assert.strictEqual(res.result.body.code, "AUTH_CONFIG_INVALID");
    assert.strictEqual(mintedTokens.length, 0);
  });

  await test("verifyCadrePassword: 合法 scrypt 雜湊登入成功、舊預設密碼拒絕 (403)、且不記錄任何密碼", async () => {
    const realPass = "NewCadrePass_2026_XYZ";
    const passHash = hashPassword(realPass);
    const mintedTokens = [];
    const logger = createMockLogger();

    const handler = createVerifyCadrePasswordHandler({
      db: createMockDb({ "info/set": { passHash } }),
      adminAuth: {
        async createCustomToken(uid, claims) {
          mintedTokens.push({ uid, claims });
          return "custom-token-cadre";
        }
      },
      logger,
      rateLimiter: createAuthRateLimiter()
    });

    // Reject old hardcoded fallback password
    const badRes = createMockRes();
    await handler({ method: "POST", body: { password: LEGACY_CADRE_FALLBACK }, ip: "10.0.0.4" }, badRes);
    assert.strictEqual(badRes.result.statusCode, 403);
    assert.strictEqual(badRes.result.body.code, "INVALID_PASSWORD");
    assert.ok(badRes.result.body.error.includes("密碼錯誤"));
    assert.strictEqual(mintedTokens.length, 0);

    // Accept valid password
    const okRes = createMockRes();
    await handler({ method: "POST", body: { password: realPass }, ip: "10.0.0.4" }, okRes);
    assert.strictEqual(okRes.result.statusCode, 200);
    assert.strictEqual(okRes.result.body.ok, true);
    assert.strictEqual(okRes.result.body.customToken, "custom-token-cadre");
    assert.strictEqual(mintedTokens.length, 1);
    assert.deepStrictEqual(mintedTokens[0].claims, { cadre: true, canEdit: true });

    // Confirm no password or hash was logged
    const allLogs = logger.entries.map((e) => e.text).join("\n");
    assert.strictEqual(allLogs.includes(realPass), false);
    assert.strictEqual(allLogs.includes(LEGACY_CADRE_FALLBACK), false);
    assert.strictEqual(allLogs.includes(passHash), false);
  });

  await test("verifyCadrePassword: 連續錯誤觸發 HTTP 429 鎖定並附帶 Retry-After 與明確原因", async () => {
    const realPass = "ValidCadre#99";
    const passHash = hashPassword(realPass);
    const mintedTokens = [];
    const handler = createVerifyCadrePasswordHandler({
      db: createMockDb({ "info/set": { passHash } }),
      adminAuth: {
        async createCustomToken(uid, claims) {
          mintedTokens.push({ uid, claims });
          return "tok";
        }
      },
      logger: createMockLogger(),
      rateLimiter: createAuthRateLimiter({ maxFailedAttempts: 3, lockoutMs: 60_000 })
    });

    const ip = "203.0.113.55";
    for (let i = 0; i < 2; i++) {
      const r = createMockRes();
      await handler({ method: "POST", body: { password: "wrong" }, ip }, r);
      assert.strictEqual(r.result.statusCode, 403);
    }

    // 3rd failure triggers lockout -> 429
    const r3 = createMockRes();
    await handler({ method: "POST", body: { password: "wrong" }, ip }, r3);
    assert.strictEqual(r3.result.statusCode, 429);
    assert.strictEqual(r3.result.body.code, "RATE_LIMITED");
    assert.ok(Number(r3.result.headers["retry-after"]) > 0);
    assert.ok(r3.result.body.error.includes("暫時鎖定"));

    // Even valid password is blocked while locked
    const r4 = createMockRes();
    await handler({ method: "POST", body: { password: realPass }, ip }, r4);
    assert.strictEqual(r4.result.statusCode, 429);
    assert.strictEqual(mintedTokens.length, 0);
  });

  await test("verifyCadrePassword: 缺少密碼或無效 JSON -> HTTP 400；非 POST -> HTTP 405", async () => {
    const handler = createVerifyCadrePasswordHandler({
      db: createMockDb({ "info/set": { passHash: hashPassword("abc") } }),
      adminAuth: { async createCustomToken() { return "tok"; } },
      logger: createMockLogger(),
      rateLimiter: createAuthRateLimiter()
    });

    const rGet = createMockRes();
    await handler({ method: "GET", ip: "10.0.0.9" }, rGet);
    assert.strictEqual(rGet.result.statusCode, 405);
    assert.strictEqual(rGet.result.body.code, "METHOD_NOT_ALLOWED");

    const rBadJson = createMockRes();
    await handler({ method: "POST", body: "{invalid-json", ip: "10.0.0.9" }, rBadJson);
    assert.strictEqual(rBadJson.result.statusCode, 400);
    assert.strictEqual(rBadJson.result.body.code, "INVALID_JSON");

    const rEmpty = createMockRes();
    await handler({ method: "POST", body: { password: "   " }, ip: "10.0.0.9" }, rEmpty);
    assert.strictEqual(rEmpty.result.statusCode, 400);
    assert.strictEqual(rEmpty.result.body.code, "MISSING_PASSWORD");
  });

  // ------------------------------------------------------------------
  // 4. verifyFarmStaffPassword handler tests
  // ------------------------------------------------------------------
  await test("verifyFarmStaffPassword: info/farm_auth 缺失或讀取錯誤 -> HTTP 503、0 筆 Token 簽發", async () => {
    const mintedTokens = [];
    const mockAuth = {
      async createCustomToken(uid, claims) {
        mintedTokens.push({ uid, claims });
        return "farm-tok";
      }
    };

    const hMissing = createVerifyFarmStaffPasswordHandler({
      db: createMockDb({}),
      adminAuth: mockAuth,
      logger: createMockLogger(),
      rateLimiter: createAuthRateLimiter()
    });
    const r1 = createMockRes();
    await hMissing({ method: "POST", body: { password: LEGACY_FARM_FALLBACK }, ip: "10.1.0.1" }, r1);
    assert.strictEqual(r1.result.statusCode, 503);
    assert.strictEqual(r1.result.body.code, "AUTH_CONFIG_UNAVAILABLE");

    const hErr = createVerifyFarmStaffPasswordHandler({
      db: createMockDb({}, { throwOnDoc: "info/farm_auth" }),
      adminAuth: mockAuth,
      logger: createMockLogger(),
      rateLimiter: createAuthRateLimiter()
    });
    const r2 = createMockRes();
    await hErr({ method: "POST", body: { password: LEGACY_FARM_FALLBACK }, ip: "10.1.0.2" }, r2);
    assert.strictEqual(r2.result.statusCode, 503);
    assert.strictEqual(mintedTokens.length, 0);
  });

  await test("verifyFarmStaffPassword: 合法 scrypt 雜湊簽發 farmStaff Token，舊預設密碼拒絕 (403)", async () => {
    const realPass = "FarmStaffSecret!2026";
    const mintedTokens = [];
    const handler = createVerifyFarmStaffPasswordHandler({
      db: createMockDb({ "info/farm_auth": { passHash: hashPassword(realPass) } }),
      adminAuth: {
        async createCustomToken(uid, claims) {
          mintedTokens.push({ uid, claims });
          return "farm-token-ok";
        }
      },
      logger: createMockLogger(),
      rateLimiter: createAuthRateLimiter()
    });

    const bad = createMockRes();
    await handler({ method: "POST", body: { password: LEGACY_FARM_FALLBACK }, ip: "10.1.0.3" }, bad);
    assert.strictEqual(bad.result.statusCode, 403);
    assert.strictEqual(bad.result.body.code, "INVALID_PASSWORD");
    assert.strictEqual(mintedTokens.length, 0);

    const ok = createMockRes();
    await handler({ method: "POST", body: { password: realPass }, ip: "10.1.0.3" }, ok);
    assert.strictEqual(ok.result.statusCode, 200);
    assert.strictEqual(ok.result.body.customToken, "farm-token-ok");
    assert.deepStrictEqual(mintedTokens[0].claims, { farmStaff: true });
  });

  // ------------------------------------------------------------------
  // 5. bindCadreGoogle handler tests
  // ------------------------------------------------------------------
  await test("bindCadreGoogle: 缺少/無效憑證 -> 401；設定缺失 -> 503；帳號鎖定跨 IP -> 429；合法雜湊 -> 200", async () => {
    const realPass = "CadreGoogleBind#2026";
    const claimsSet = [];
    const mockAuth = {
      async verifyIdToken(tok) {
        if (tok === "valid-id-token") {
          return { uid: "uid_123", email: "cadre@example.com", email_verified: true, name: "蔡松恩" };
        }
        if (tok === "unverified-email-token") {
          return { uid: "uid_unverified", email: "unverified@example.com", email_verified: false, name: "未驗證幹部" };
        }
        throw new Error("Token expired");
      },
      async setCustomUserClaims(uid, claims) {
        claimsSet.push({ uid, claims });
      }
    };

    // Missing config -> 503
    const missingDb = createMockDb({});
    const hMissing = createBindCadreGoogleHandler({
      db: missingDb,
      adminAuth: mockAuth,
      serverTimestamp: () => "TS",
      resolveCadreBinding,
      logger: createMockLogger(),
      rateLimiter: createAuthRateLimiter()
    });
    const rUnverified = createMockRes();
    await hMissing({
      method: "POST",
      headers: { authorization: "Bearer unverified-email-token" },
      body: { password: realPass, name: "未驗證幹部" },
      ip: "10.2.0.1"
    }, rUnverified);
    assert.strictEqual(rUnverified.result.statusCode, 403);
    assert.strictEqual(rUnverified.result.body.code, "EMAIL_NOT_VERIFIED");
    assert.strictEqual(claimsSet.length, 0);
    const r503 = createMockRes();
    await hMissing({
      method: "POST",
      headers: { authorization: "Bearer valid-id-token" },
      body: { password: LEGACY_CADRE_FALLBACK, name: "蔡松恩" },
      ip: "10.2.0.1"
    }, r503);
    assert.strictEqual(r503.result.statusCode, 503);
    assert.strictEqual(claimsSet.length, 0);
    assert.strictEqual(missingDb.writes.length, 0);

    // Configured hash + per-account lockout across distinct IPs
    const db = createMockDb({
      "info/set": { passHash: hashPassword(realPass) },
      "info/youth": { leader: ["松恩"] },
      "info/editors": { editorList: ["松恩"], editors: {} },
      "info/admins": { emails: [] }
    });
    const limiter = createAuthRateLimiter({ maxFailedAttempts: 2, lockoutMs: 60_000 });
    const hConfigured = createBindCadreGoogleHandler({
      db,
      adminAuth: mockAuth,
      serverTimestamp: () => "TS",
      resolveCadreBinding,
      logger: createMockLogger(),
      rateLimiter: limiter
    });

    // Missing token -> 401
    const rNoTok = createMockRes();
    await hConfigured({ method: "POST", headers: {}, body: { password: realPass, name: "蔡松恩" }, ip: "10.2.0.2" }, rNoTok);
    assert.strictEqual(rNoTok.result.statusCode, 401);
    assert.strictEqual(rNoTok.result.body.code, "MISSING_AUTH_TOKEN");

    // Invalid token -> 401
    const rBadTok = createMockRes();
    await hConfigured({ method: "POST", headers: { authorization: "Bearer bad" }, body: { password: realPass, name: "蔡松恩" }, ip: "10.2.0.2" }, rBadTok);
    assert.strictEqual(rBadTok.result.statusCode, 401);
    assert.strictEqual(rBadTok.result.body.code, "INVALID_AUTH_TOKEN");

    // 1st wrong password from IP A -> 403
    const rWrong1 = createMockRes();
    await hConfigured({
      method: "POST",
      headers: { authorization: "Bearer valid-id-token" },
      body: { password: LEGACY_CADRE_FALLBACK, name: "蔡松恩" },
      ip: "10.2.0.10"
    }, rWrong1);
    assert.strictEqual(rWrong1.result.statusCode, 403);

    // 2nd wrong password from IP B (same Google account) -> 429 per-account lockout
    const rWrong2 = createMockRes();
    await hConfigured({
      method: "POST",
      headers: { authorization: "Bearer valid-id-token" },
      body: { password: "wrong-again", name: "蔡松恩" },
      ip: "10.2.0.11"
    }, rWrong2);
    assert.strictEqual(rWrong2.result.statusCode, 429);
    assert.strictEqual(rWrong2.result.body.code, "RATE_LIMITED");
    assert.strictEqual(claimsSet.length, 0);

    // Fresh limiter -> valid password succeeds -> 200
    limiter.resetAll();
    const rOk = createMockRes();
    await hConfigured({
      method: "POST",
      headers: { authorization: "Bearer valid-id-token" },
      body: { password: realPass, name: "蔡松恩" },
      ip: "10.2.0.12"
    }, rOk);
    assert.strictEqual(rOk.result.statusCode, 200);
    assert.strictEqual(rOk.result.body.ok, true);
    assert.strictEqual(rOk.result.body.name, "蔡松恩");
    assert.strictEqual(rOk.result.body.canEdit, true);
    assert.strictEqual(claimsSet.length, 1);
    assert.deepStrictEqual(claimsSet[0], { uid: "uid_123", claims: { cadre: true, canEdit: true } });
  });

  // ------------------------------------------------------------------
  // 6. LINE processLineEvent cadre auth verification tests
  // ------------------------------------------------------------------
  await test("verifyLineCadrePassword: Fail-closed 缺失/錯誤密碼/速率限制鎖定/合法雜湊成功", async () => {
    const realPass = "LineCadreSecret#2026";
    const logger = createMockLogger();

    // Missing config -> fail closed with clear Chinese reply
    const missingRes = await verifyLineCadrePassword({
      db: createMockDb({}),
      userId: "U_LINE_1",
      password: LEGACY_CADRE_FALLBACK,
      logger,
      rateLimiter: createAuthRateLimiter()
    });
    assert.strictEqual(missingRes.ok, false);
    assert.strictEqual(missingRes.code, "AUTH_CONFIG_UNAVAILABLE");
    assert.ok(missingRes.replyText.includes("已拒絕認證"));

    // Valid config
    const db = createMockDb({ "info/set": { passHash: hashPassword(realPass) } });
    const limiter = createAuthRateLimiter({ maxFailedAttempts: 2, lockoutMs: 60_000 });

    const wrong1 = await verifyLineCadrePassword({
      db,
      userId: "U_LINE_2",
      password: LEGACY_CADRE_FALLBACK,
      logger,
      rateLimiter: limiter
    });
    assert.strictEqual(wrong1.ok, false);
    assert.strictEqual(wrong1.code, "INVALID_PASSWORD");
    assert.ok(wrong1.replyText.includes("密碼錯誤"));

    const wrong2 = await verifyLineCadrePassword({
      db,
      userId: "U_LINE_2",
      password: "wrong2",
      logger,
      rateLimiter: limiter
    });
    assert.strictEqual(wrong2.ok, false);
    assert.strictEqual(wrong2.code, "RATE_LIMITED");
    assert.ok(wrong2.replyText.includes("暫時鎖定"));

    // Another user with valid password succeeds
    const ok = await verifyLineCadrePassword({
      db,
      userId: "U_LINE_3",
      password: realPass,
      logger,
      rateLimiter: limiter
    });
    assert.strictEqual(ok.ok, true);
  });

  // ------------------------------------------------------------------
  // 7. Local HTTP Proof against actual functions/index.js with absent auth docs
  // ------------------------------------------------------------------
  await test("Local HTTP Proof: functions/index.js 在缺少 info/set 與 info/farm_auth 時皆回傳 HTTP 503 且 0 Token", async () => {
    const mintedTokens = [];
    const claimsSet = [];

    const stubbedAdmin = {
      initializeApp() {},
      firestore: Object.assign(
        () => ({
          collection() {
            return {
              doc() {
                return {
                  async get() { return { exists: false, data: () => undefined }; },
                  async set() {}
                };
              }
            };
          }
        }),
        { FieldValue: { serverTimestamp: () => "SERVER_TS" } }
      ),
      auth: () => ({
        async verifyIdToken() {
          return { uid: "uid_proof", email: "proof@example.com", email_verified: true, name: "測試幹部" };
        },
        async createCustomToken(uid, claims) {
          mintedTokens.push({ uid, claims });
          return "should-never-be-minted";
        },
        async setCustomUserClaims(uid, claims) {
          claimsSet.push({ uid, claims });
        }
      })
    };

    const originalLoad = Module._load;
    const indexPath = require.resolve("../index.js");
    delete require.cache[indexPath];

    let exportedFunctions;
    Module._load = function (request, parent, isMain) {
      if (request === "firebase-admin") return stubbedAdmin;
      return originalLoad.apply(this, arguments);
    };
    try {
      exportedFunctions = require("../index.js");
    } finally {
      Module._load = originalLoad;
      delete require.cache[indexPath];
    }

    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => { raw += chunk; });
      req.on("end", () => {
        req.body = raw ? JSON.parse(raw) : {};
        res.status = (code) => { res.statusCode = code; return res; };
        res.json = (obj) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(obj));
        };
        res.set = (k, v) => { res.setHeader(k, v); return res; };

        if (req.url === "/verifyCadrePassword") {
          exportedFunctions.verifyCadrePassword(req, res);
        } else if (req.url === "/verifyFarmStaffPassword") {
          exportedFunctions.verifyFarmStaffPassword(req, res);
        } else if (req.url === "/bindCadreGoogle") {
          exportedFunctions.bindCadreGoogle(req, res);
        } else {
          res.status(404).json({ ok: false });
        }
      });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    try {
      const cadreResp = await postJson(port, "/verifyCadrePassword", { password: LEGACY_CADRE_FALLBACK });
      const farmResp = await postJson(port, "/verifyFarmStaffPassword", { password: LEGACY_FARM_FALLBACK });
      const bindResp = await postJson(
        port,
        "/bindCadreGoogle",
        { password: LEGACY_CADRE_FALLBACK, name: "測試幹部" },
        { Authorization: "Bearer proof-token" }
      );

      assert.strictEqual(cadreResp.statusCode, 503);
      assert.strictEqual(farmResp.statusCode, 503);
      assert.strictEqual(bindResp.statusCode, 503);
      assert.strictEqual(mintedTokens.length, 0);
      assert.strictEqual(claimsSet.length, 0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  // ------------------------------------------------------------------
  // 8. Static check: zero hardcoded fallback passwords in functions/ & public/
  // ------------------------------------------------------------------
  await test("靜態安全檢查: functions/ 與 public/ 不得殘留任何硬編碼預設密碼或前端寫入備援", () => {
    const repoRoot = path.resolve(__dirname, "../..");
    const filesToCheck = [
      path.join(repoRoot, "functions/index.js"),
      path.join(repoRoot, "functions/passwordAuth.js"),
      path.join(repoRoot, "functions/authHandlers.js"),
      path.join(repoRoot, "public/js/index.js"),
      path.join(repoRoot, "public/js/seed-exchange-core.js"),
      path.join(repoRoot, "public/js/natural-farm-admin.js"),
      path.join(repoRoot, "public/js/change.js")
    ];

    for (const filePath of filesToCheck) {
      const content = fs.readFileSync(filePath, "utf8");
      assert.strictEqual(
        content.includes(LEGACY_CADRE_FALLBACK),
        false,
        `Found hardcoded cadre fallback password in ${filePath}`
      );
      assert.strictEqual(
        content.includes(LEGACY_FARM_FALLBACK),
        false,
        `Found hardcoded farm staff fallback password in ${filePath}`
      );
    }

    const publicIndex = fs.readFileSync(path.join(repoRoot, "public/js/index.js"), "utf8");
    assert.strictEqual(
      publicIndex.includes("db.collection('info').doc('set')"),
      false,
      "public/js/index.js must not read info/set on the client"
    );
    assert.strictEqual(
      publicIndex.includes("db.collection('info').doc('editors').set"),
      false,
      "public/js/index.js must not write info/editors on the client"
    );
    assert.strictEqual(
      publicIndex.includes("db.collection('info').doc('admins').set"),
      false,
      "public/js/index.js must not write info/admins on the client"
    );
  });

  console.log(`\n🎉 全部 ${passedTests} 項密碼驗證、Fail-Closed 與速率限制測試順利通過！`);
}

runAllTests().catch((err) => {
  console.error("Password auth tests failed:", err);
  process.exit(1);
});
