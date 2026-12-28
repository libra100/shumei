/**
 * lineWebhookSignature.js
 *
 * Pure HMAC-SHA256 signature verification helper and fail-closed HTTP handler
 * factory for the Shumei LINE Messaging API webhook.
 */

const crypto = require("crypto");

/**
 * Verifies a LINE Messaging API webhook HMAC-SHA256 signature against the raw
 * request body using constant-time comparison.
 *
 * @param {Buffer|string} rawBody - Raw request body bytes (preferred as Buffer).
 * @param {string} signature - Value of the `x-line-signature` HTTP header.
 * @param {string} channelSecret - Configured LINE Channel Secret.
 * @returns {boolean} True iff the signature is valid.
 */
function verifyLineSignature(rawBody, signature, channelSecret) {
  if (typeof channelSecret !== "string" || channelSecret.trim().length === 0) {
    return false;
  }
  if (typeof signature !== "string" || signature.trim().length === 0) {
    return false;
  }

  let bodyBuffer = null;
  if (Buffer.isBuffer(rawBody)) {
    if (rawBody.length === 0) return false;
    bodyBuffer = rawBody;
  } else if (typeof rawBody === "string") {
    if (rawBody.length === 0) return false;
    bodyBuffer = Buffer.from(rawBody, "utf8");
  } else {
    return false;
  }

  const expectedSignature = crypto
    .createHmac("sha256", channelSecret)
    .update(bodyBuffer)
    .digest("base64");

  const expectedBuf = Buffer.from(expectedSignature, "utf8");
  const providedBuf = Buffer.from(signature.trim(), "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Extracts the `x-line-signature` header from an Express/Cloud Functions request
 * object in a case-insensitive manner.
 *
 * @param {object} req
 * @returns {string} The trimmed header value, or "" if missing/invalid.
 */
function extractLineSignatureHeader(req) {
  if (!req) return "";

  if (typeof req.get === "function") {
    const val = req.get("x-line-signature");
    return typeof val === "string" ? val.trim() : "";
  }

  if (req.headers && typeof req.headers === "object") {
    for (const [key, val] of Object.entries(req.headers)) {
      if (key.toLowerCase() === "x-line-signature") {
        return typeof val === "string" ? val.trim() : "";
      }
    }
  }

  return "";
}

/**
 * Validates an incoming LINE webhook HTTP request in fail-closed order and
 * returns a structured result with a clear, non-sensitive rejection reason on
 * every failure path.
 *
 * @param {object} req
 * @param {string} channelSecret
 * @returns {{ ok: true } | { ok: false, status: number, code: string, error: string, reason: string }}
 */
function validateLineWebhookRequest(req, channelSecret) {
  if (!req || req.method !== "POST") {
    return {
      ok: false,
      status: 405,
      code: "METHOD_NOT_ALLOWED",
      error: "Method Not Allowed",
      reason: "Only POST requests are allowed for the LINE webhook endpoint. (此 LINE Webhook 僅接受 POST 請求)"
    };
  }

  if (typeof channelSecret !== "string" || channelSecret.trim().length === 0) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_MISCONFIGURED",
      error: "Internal Server Error",
      reason: "LINE_CHANNEL_SECRET is not configured on the server; webhook signature verification cannot be performed. (伺服器未設定 LINE_CHANNEL_SECRET，無法驗證 Webhook 簽章)"
    };
  }

  const signature = extractLineSignatureHeader(req);
  if (!signature) {
    return {
      ok: false,
      status: 401,
      code: "MISSING_SIGNATURE",
      error: "Unauthorized",
      reason: "Missing required x-line-signature header. (缺少必要的 x-line-signature 請求標頭，已拒絕請求)"
    };
  }

  const rawBody = req.rawBody;
  const hasRawBody = Buffer.isBuffer(rawBody)
    ? rawBody.length > 0
    : (typeof rawBody === "string" && rawBody.length > 0);
  if (!hasRawBody) {
    return {
      ok: false,
      status: 400,
      code: "MISSING_RAW_BODY",
      error: "Bad Request",
      reason: "Raw request body (req.rawBody) is missing or empty, so LINE webhook signature verification cannot be performed. (缺少原始請求內容 req.rawBody，無法進行 LINE Webhook 簽章驗證)"
    };
  }

  if (!verifyLineSignature(rawBody, signature, channelSecret)) {
    return {
      ok: false,
      status: 401,
      code: "INVALID_SIGNATURE",
      error: "Unauthorized",
      reason: "Invalid x-line-signature: HMAC-SHA256 signature does not match the request body. (LINE Webhook 簽章驗證失敗，x-line-signature 與請求內容不相符)"
    };
  }

  return { ok: true };
}

/**
 * Builds the HTTP request handler for `exports.lineWebhook`.
 *
 * @param {object} deps
 * @param {() => string} deps.getChannelSecret - Returns LINE_CHANNEL_SECRET value.
 * @param {object} deps.pubsub - Google Cloud Pub/Sub client instance.
 * @param {object} deps.logger - Logger with `.warn` and `.error` methods.
 * @returns {(req: object, res: object) => Promise<void>}
 */
function createLineWebhookHandler({ getChannelSecret, pubsub, logger }) {
  return async (req, res) => {
    let channelSecret = "";
    try {
      channelSecret = typeof getChannelSecret === "function" ? getChannelSecret() : "";
    } catch (secretErr) {
      if (logger && typeof logger.warn === "function") {
        logger.warn("[lineWebhook] Failed to read LINE_CHANNEL_SECRET from configuration", {
          message: secretErr && secretErr.message ? secretErr.message : String(secretErr)
        });
      }
      channelSecret = "";
    }

    const validation = validateLineWebhookRequest(req, channelSecret);
    if (!validation.ok) {
      if (logger && typeof logger.warn === "function") {
        logger.warn("[lineWebhook] Request rejected", {
          status: validation.status,
          code: validation.code,
          reason: validation.reason,
          method: req ? req.method : undefined
        });
      }
      res.status(validation.status).json({
        error: validation.error,
        code: validation.code,
        reason: validation.reason
      });
      return;
    }

    try {
      const events = req.body && Array.isArray(req.body.events) ? req.body.events : [];
      if (events.length === 0) {
        res.status(200).send("OK");
        return;
      }

      // Publish each event to Pub/Sub for background processing
      await Promise.all(
        events.map(async (event) => {
          // 支援文字訊息與圖片訊息 (圖片用於入信願書 OCR)
          if (
            !event ||
            event.type !== "message" ||
            !event.message ||
            (event.message.type !== "text" && event.message.type !== "image")
          ) {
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
      if (logger && typeof logger.error === "function") {
        logger.error("Error handling webhook", error);
      }
      res.status(500).json({
        error: "Internal Server Error",
        code: "WEBHOOK_PROCESSING_ERROR",
        reason: "An internal server error occurred while processing the LINE webhook request. (處理 LINE Webhook 時發生伺服器內部錯誤)"
      });
    }
  };
}

module.exports = {
  verifyLineSignature,
  extractLineSignatureHeader,
  validateLineWebhookRequest,
  createLineWebhookHandler
};
