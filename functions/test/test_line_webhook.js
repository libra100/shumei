/**
 * test_line_webhook.js
 *
 * 單元測試：LINE Webhook HMAC-SHA256 簽章驗證與各類否決情境明確原因回傳
 */

const assert = require("assert");
const crypto = require("crypto");
const {
  verifyLineSignature,
  validateLineWebhookRequest,
  createLineWebhookHandler
} = require("../lineWebhookSignature");

console.log("🧪 開始執行 LINE Webhook HMAC-SHA256 簽章驗證單元測試...\n");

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

function signBody(rawBody, secret) {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("base64");
}

function createMockRes() {
  return {
    statusCode: null,
    body: null,
    jsonBody: null,
    ended: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    },
    json(payload) {
      this.jsonBody = payload;
      this.body = payload;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    }
  };
}

function createMockPubSub() {
  const published = [];
  return {
    published,
    topic(topicName) {
      return {
        async publishMessage(msg) {
          published.push({ topicName, msg });
          return `msg-${published.length}`;
        }
      };
    }
  };
}

function createMockLogger() {
  const warnings = [];
  const errors = [];
  return {
    warnings,
    errors,
    warn(message, meta) {
      warnings.push({ message, meta });
    },
    error(message, err) {
      errors.push({ message, err });
    }
  };
}

function createMockReq({ method = "POST", headers = {}, body = {}, rawBody }) {
  const normalizedHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    normalizedHeaders[k.toLowerCase()] = v;
  }
  return {
    method,
    headers: normalizedHeaders,
    body,
    rawBody,
    get(name) {
      return normalizedHeaders[String(name).toLowerCase()];
    }
  };
}

const TEST_SECRET = "test-channel-secret-shumei-12345";
const INERT_EVENT_PAYLOAD = {
  events: [
    {
      type: "message",
      replyToken: "TEST_MARKER_TOKEN",
      source: { type: "user", userId: "TEST_MARKER_UID" },
      message: { type: "text", text: "TEST_MARKER_PING" }
    }
  ]
};

async function runAllTests() {
  await test("verifyLineSignature: 合法 Buffer 與 HMAC-SHA256 簽章回傳 true", () => {
    const rawBody = Buffer.from(JSON.stringify(INERT_EVENT_PAYLOAD), "utf8");
    const sig = signBody(rawBody, TEST_SECRET);
    assert.strictEqual(verifyLineSignature(rawBody, sig, TEST_SECRET), true);
  });

  await test("verifyLineSignature: 合法字串 rawBody 亦回傳 true", () => {
    const rawStr = JSON.stringify(INERT_EVENT_PAYLOAD);
    const sig = signBody(rawStr, TEST_SECRET);
    assert.strictEqual(verifyLineSignature(rawStr, sig, TEST_SECRET), true);
  });

  await test("verifyLineSignature: 不同長度簽章安全回傳 false 且不拋出 RangeError", () => {
    const rawBody = Buffer.from(JSON.stringify(INERT_EVENT_PAYLOAD), "utf8");
    assert.strictEqual(verifyLineSignature(rawBody, "short", TEST_SECRET), false);
    assert.strictEqual(verifyLineSignature(rawBody, "a".repeat(200), TEST_SECRET), false);
  });

  await test("verifyLineSignature: 空值、缺少參數或空 Buffer 皆安全回傳 false", () => {
    const rawBody = Buffer.from("{}", "utf8");
    const sig = signBody(rawBody, TEST_SECRET);
    assert.strictEqual(verifyLineSignature(null, sig, TEST_SECRET), false);
    assert.strictEqual(verifyLineSignature(Buffer.alloc(0), sig, TEST_SECRET), false);
    assert.strictEqual(verifyLineSignature("", sig, TEST_SECRET), false);
    assert.strictEqual(verifyLineSignature(rawBody, "", TEST_SECRET), false);
    assert.strictEqual(verifyLineSignature(rawBody, null, TEST_SECRET), false);
    assert.strictEqual(verifyLineSignature(rawBody, sig, ""), false);
    assert.strictEqual(verifyLineSignature(rawBody, sig, "   "), false);
  });

  await test("lineWebhook: 合法 HMAC-SHA256 簽章 -> HTTP 200 且發佈 1 筆事件至 Pub/Sub", async () => {
    const rawBody = Buffer.from(JSON.stringify(INERT_EVENT_PAYLOAD), "utf8");
    const sig = signBody(rawBody, TEST_SECRET);
    const pubsub = createMockPubSub();
    const logger = createMockLogger();
    const handler = createLineWebhookHandler({
      getChannelSecret: () => TEST_SECRET,
      pubsub,
      logger
    });

    const req = createMockReq({
      method: "POST",
      headers: { "x-line-signature": sig },
      body: INERT_EVENT_PAYLOAD,
      rawBody
    });
    const res = createMockRes();

    await handler(req, res);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body, "OK");
    assert.strictEqual(pubsub.published.length, 1);
    assert.strictEqual(pubsub.published[0].topicName, "process-line-event");
    assert.strictEqual(pubsub.published[0].msg.json.event.source.userId, "TEST_MARKER_UID");
    assert.strictEqual(logger.warnings.length, 0);
  });

  await test("lineWebhook: 合法簽章的空事件驗證探測 (events: []) -> HTTP 200 且 0 筆 Pub/Sub 發佈", async () => {
    const probePayload = { destination: "U_DEST", events: [] };
    const rawBody = Buffer.from(JSON.stringify(probePayload), "utf8");
    const sig = signBody(rawBody, TEST_SECRET);
    const pubsub = createMockPubSub();
    const logger = createMockLogger();
    const handler = createLineWebhookHandler({
      getChannelSecret: () => TEST_SECRET,
      pubsub,
      logger
    });

    const req = createMockReq({
      method: "POST",
      headers: { "x-line-signature": sig },
      body: probePayload,
      rawBody
    });
    const res = createMockRes();

    await handler(req, res);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body, "OK");
    assert.strictEqual(pubsub.published.length, 0);
  });

  await test("lineWebhook: 空事件驗證探測若缺少簽章亦須拒絕 (HTTP 401)", async () => {
    const probePayload = { destination: "U_DEST", events: [] };
    const rawBody = Buffer.from(JSON.stringify(probePayload), "utf8");
    const pubsub = createMockPubSub();
    const logger = createMockLogger();
    const handler = createLineWebhookHandler({
      getChannelSecret: () => TEST_SECRET,
      pubsub,
      logger
    });

    const req = createMockReq({
      method: "POST",
      headers: {},
      body: probePayload,
      rawBody
    });
    const res = createMockRes();

    await handler(req, res);

    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(pubsub.published.length, 0);
    assert.strictEqual(res.jsonBody.code, "MISSING_SIGNATURE");
    assert.ok(res.jsonBody.reason.includes("x-line-signature"));
    assert.strictEqual(logger.warnings.length, 1);
  });

  await test("lineWebhook: 缺少 x-line-signature 標頭 -> HTTP 401、0 發佈、明確告知缺少標頭原因", async () => {
    const rawBody = Buffer.from(JSON.stringify(INERT_EVENT_PAYLOAD), "utf8");
    const pubsub = createMockPubSub();
    const logger = createMockLogger();
    const handler = createLineWebhookHandler({
      getChannelSecret: () => TEST_SECRET,
      pubsub,
      logger
    });

    const req = createMockReq({
      method: "POST",
      headers: {},
      body: INERT_EVENT_PAYLOAD,
      rawBody
    });
    const res = createMockRes();

    await handler(req, res);

    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(pubsub.published.length, 0);
    assert.strictEqual(res.jsonBody.code, "MISSING_SIGNATURE");
    assert.ok(res.jsonBody.reason.includes("x-line-signature"));
    assert.strictEqual(JSON.stringify(res.jsonBody).includes(TEST_SECRET), false);
    assert.strictEqual(logger.warnings.length, 1);
  });

  await test("lineWebhook: 偽造／錯誤簽章 (invalid-signature-marker) -> HTTP 401、0 發佈、明確告知簽章無效", async () => {
    const rawBody = Buffer.from(JSON.stringify(INERT_EVENT_PAYLOAD), "utf8");
    const pubsub = createMockPubSub();
    const logger = createMockLogger();
    const handler = createLineWebhookHandler({
      getChannelSecret: () => TEST_SECRET,
      pubsub,
      logger
    });

    const req = createMockReq({
      method: "POST",
      headers: { "x-line-signature": "invalid-signature-marker" },
      body: INERT_EVENT_PAYLOAD,
      rawBody
    });
    const res = createMockRes();

    await handler(req, res);

    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(pubsub.published.length, 0);
    assert.strictEqual(res.jsonBody.code, "INVALID_SIGNATURE");
    assert.ok(res.jsonBody.reason.toLowerCase().includes("signature"));
    assert.strictEqual(JSON.stringify(res.jsonBody).includes(TEST_SECRET), false);
    assert.strictEqual(logger.warnings.length, 1);
  });

  await test("lineWebhook: 竄改請求內容 (tampered rawBody) -> HTTP 401、0 發佈、明確告知簽章不符", async () => {
    const originalRaw = Buffer.from(JSON.stringify(INERT_EVENT_PAYLOAD), "utf8");
    const sig = signBody(originalRaw, TEST_SECRET);
    const tamperedPayload = {
      events: [
        {
          type: "message",
          replyToken: "TEST_MARKER_TOKEN",
          source: { type: "user", userId: "IMPERSONATED_ADMIN_UID" },
          message: { type: "text", text: "TEST_MARKER_PING" }
        }
      ]
    };
    const tamperedRaw = Buffer.from(JSON.stringify(tamperedPayload), "utf8");

    const pubsub = createMockPubSub();
    const logger = createMockLogger();
    const handler = createLineWebhookHandler({
      getChannelSecret: () => TEST_SECRET,
      pubsub,
      logger
    });

    const req = createMockReq({
      method: "POST",
      headers: { "x-line-signature": sig },
      body: tamperedPayload,
      rawBody: tamperedRaw
    });
    const res = createMockRes();

    await handler(req, res);

    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(pubsub.published.length, 0);
    assert.strictEqual(res.jsonBody.code, "INVALID_SIGNATURE");
    assert.ok(res.jsonBody.reason.includes("does not match"));
    assert.strictEqual(logger.warnings.length, 1);
  });

  await test("lineWebhook: 錯誤的 LINE_CHANNEL_SECRET -> HTTP 401、0 發佈、且不外洩任何密鑰", async () => {
    const rawBody = Buffer.from(JSON.stringify(INERT_EVENT_PAYLOAD), "utf8");
    const sigFromWrongSecret = signBody(rawBody, "wrong-secret-value");
    const pubsub = createMockPubSub();
    const logger = createMockLogger();
    const handler = createLineWebhookHandler({
      getChannelSecret: () => TEST_SECRET,
      pubsub,
      logger
    });

    const req = createMockReq({
      method: "POST",
      headers: { "x-line-signature": sigFromWrongSecret },
      body: INERT_EVENT_PAYLOAD,
      rawBody
    });
    const res = createMockRes();

    await handler(req, res);

    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(pubsub.published.length, 0);
    assert.strictEqual(res.jsonBody.code, "INVALID_SIGNATURE");
    assert.strictEqual(JSON.stringify(res.jsonBody).includes(TEST_SECRET), false);
    assert.strictEqual(JSON.stringify(res.jsonBody).includes("wrong-secret-value"), false);
    assert.strictEqual(logger.warnings.length, 1);
  });

  await test("lineWebhook: 伺服器未設定 LINE_CHANNEL_SECRET (空字串或拋錯) -> HTTP 500、0 發佈、明確告知原因", async () => {
    const rawBody = Buffer.from(JSON.stringify(INERT_EVENT_PAYLOAD), "utf8");
    const sig = signBody(rawBody, TEST_SECRET);

    for (const getChannelSecret of [() => "", () => "   ", () => { throw new Error("secret missing"); }]) {
      const pubsub = createMockPubSub();
      const logger = createMockLogger();
      const handler = createLineWebhookHandler({ getChannelSecret, pubsub, logger });

      const req = createMockReq({
        method: "POST",
        headers: { "x-line-signature": sig },
        body: INERT_EVENT_PAYLOAD,
        rawBody
      });
      const res = createMockRes();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 500);
      assert.strictEqual(pubsub.published.length, 0);
      assert.strictEqual(res.jsonBody.code, "SERVER_MISCONFIGURED");
      assert.ok(res.jsonBody.reason.includes("LINE_CHANNEL_SECRET"));
      assert.strictEqual(JSON.stringify(res.jsonBody).includes(TEST_SECRET), false);
      assert.ok(logger.warnings.length >= 1);
    }
  });

  await test("lineWebhook: 缺少或空的 req.rawBody -> HTTP 400、0 發佈、明確告知缺少 rawBody", async () => {
    const pubsub = createMockPubSub();
    const logger = createMockLogger();
    const handler = createLineWebhookHandler({
      getChannelSecret: () => TEST_SECRET,
      pubsub,
      logger
    });

    const req = createMockReq({
      method: "POST",
      headers: { "x-line-signature": "some-signature" },
      body: INERT_EVENT_PAYLOAD,
      rawBody: undefined
    });
    const res = createMockRes();

    await handler(req, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(pubsub.published.length, 0);
    assert.strictEqual(res.jsonBody.code, "MISSING_RAW_BODY");
    assert.ok(res.jsonBody.reason.includes("req.rawBody"));
    assert.strictEqual(logger.warnings.length, 1);
  });

  await test("lineWebhook: 非 POST HTTP 方法 (GET) -> HTTP 405、0 發佈、明確告知僅接受 POST", async () => {
    const pubsub = createMockPubSub();
    const logger = createMockLogger();
    const handler = createLineWebhookHandler({
      getChannelSecret: () => TEST_SECRET,
      pubsub,
      logger
    });

    const req = createMockReq({
      method: "GET",
      headers: {},
      body: {}
    });
    const res = createMockRes();

    await handler(req, res);

    assert.strictEqual(res.statusCode, 405);
    assert.strictEqual(pubsub.published.length, 0);
    assert.strictEqual(res.jsonBody.code, "METHOD_NOT_ALLOWED");
    assert.ok(res.jsonBody.reason.includes("POST"));
    assert.strictEqual(logger.warnings.length, 1);
  });

  await test("validateLineWebhookRequest: 支援未提供 req.get 時由 req.headers 大小寫不敏感讀取標頭", () => {
    const rawBody = Buffer.from(JSON.stringify(INERT_EVENT_PAYLOAD), "utf8");
    const sig = signBody(rawBody, TEST_SECRET);
    const result = validateLineWebhookRequest(
      {
        method: "POST",
        headers: { "X-Line-Signature": sig },
        rawBody
      },
      TEST_SECRET
    );
    assert.deepStrictEqual(result, { ok: true });
  });

  console.log(`\n🎉 全部 ${passedTests} 項 LINE Webhook 簽章驗證單元測試順利通過！`);
}

runAllTests().catch((err) => {
  console.error("\n💥 測試執行失敗：", err);
  process.exit(1);
});
