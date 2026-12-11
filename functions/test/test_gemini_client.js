const assert = require("assert");
const {
  GEMINI_MODEL_FALLBACK_ORDER,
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
  ACTIVITY_ASSIGN_CONFIG
} = require("../geminiClient");

const noopLogger = {
  info: () => {},
  warn: () => {},
  error: () => {}
};

function assertNoLegacySchemaKeys(node, path = "root") {
  if (!node || typeof node !== "object") return;
  assert.strictEqual(Object.prototype.hasOwnProperty.call(node, "nullable"), false, `Unexpected OpenAPI 'nullable' at ${path}`);
  if (typeof node.type === "string") {
    assert.strictEqual(node.type, node.type.toLowerCase(), `Schema type must be lowercase at ${path}`);
  }
  if (Array.isArray(node.type)) {
    for (const item of node.type) {
      assert.strictEqual(item, item.toLowerCase(), `Schema union type must be lowercase at ${path}`);
    }
  }
  for (const [key, val] of Object.entries(node)) {
    if (val && typeof val === "object") {
      assertNoLegacySchemaKeys(val, `${path}.${key}`);
    }
  }
}

async function runTests() {
  let passed = 0;

  // Test 1: GEMINI_MODEL_FALLBACK_ORDER matches Gemini 4 -> 3.8 Flash -> 3.5 Flash-Lite
  assert.deepStrictEqual(GEMINI_MODEL_FALLBACK_ORDER, [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite"
  ]);
  passed++;

  // Test 2: createGeminiClient returns GoogleGenAI with interactions.create
  const realClient = createGeminiClient("dummy-api-key");
  assert.ok(realClient && realClient.interactions && typeof realClient.interactions.create === "function");
  passed++;

  // Test 3: Primary model succeeds with default thinkingLevel="low" and store=false
  {
    const calls = [];
    const mockClient = {
      interactions: {
        create: async (req) => {
          calls.push(req);
          return { output_text: "座談會" };
        }
      }
    };
    const res = await callGeminiSafe(mockClient, "分類這段建議", noopLogger, { retryDelayMs: 0 });
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].model, "gemini-4-hydrogen");
    assert.strictEqual(calls[0].input, "分類這段建議");
    assert.strictEqual(calls[0].store, false);
    assert.deepStrictEqual(calls[0].generation_config, { thinking_level: "low" });
    assert.strictEqual(calls[0].response_format, undefined);
    assert.strictEqual(res.text, "座談會");
    assert.strictEqual(res.usedModel, "gemini-4-hydrogen");
    assert.ok(typeof res.latencyMs === "number");
  }
  passed++;

  // Test 4: Fallback chain: 1st fails (429), 2nd fails (503), 3rd succeeds
  {
    const attemptedModels = [];
    const mockClient = {
      interactions: {
        create: async (req) => {
          attemptedModels.push(req.model);
          if (req.model === "gemini-4-hydrogen") {
            const err = new Error("[429] Resource exhausted");
            err.status = 429;
            throw err;
          }
          if (req.model === "gemini-3.8-flash") {
            const err = new Error("[503] Unavailable");
            err.status = 503;
            throw err;
          }
          return { output_text: "{\"ok\":true}" };
        }
      }
    };
    const res = await callGeminiSafe(mockClient, "hello", noopLogger, { retryDelayMs: 0 });
    assert.deepStrictEqual(attemptedModels, [
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite"
    ]);
    assert.strictEqual(res.usedModel, "gemini-3.5-flash-lite");
    assert.strictEqual(res.text, "{\"ok\":true}");
  }
  passed++;

  // Test 5: Throws last error when all models fail
  {
    const mockClient = {
      interactions: {
        create: async (req) => {
          throw new Error(`fail-${req.model}`);
        }
      }
    };
    let caught = null;
    try {
      await callGeminiSafe(mockClient, "hello", noopLogger, { retryDelayMs: 0 });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.message === "fail-gemini-3.5-flash-lite");
  }
  passed++;

  // Test 6: Per-model timeout triggers fallback to next model
  {
    const attemptedModels = [];
    const mockClient = {
      interactions: {
        create: async (req) => {
          attemptedModels.push(req.model);
          if (req.model === "gemini-4-hydrogen") {
            await new Promise((r) => setTimeout(r, 80));
            return { output_text: "too late" };
          }
          return { output_text: "fast fallback" };
        }
      }
    };
    const res = await callGeminiSafe(mockClient, "hello", noopLogger, { retryDelayMs: 0 }, 20);
    assert.deepStrictEqual(attemptedModels, ["gemini-4-hydrogen", "gemini-3.8-flash"]);
    assert.strictEqual(res.usedModel, "gemini-3.8-flash");
    assert.strictEqual(res.text, "fast fallback");
  }
  passed++;

  // Test 7: Empty text response triggers fallback cleanly
  {
    const attemptedModels = [];
    const mockClient = {
      interactions: {
        create: async (req) => {
          attemptedModels.push(req.model);
          if (req.model === "gemini-4-hydrogen") {
            return { output_text: "   " };
          }
          return { output_text: "valid text" };
        }
      }
    };
    const res = await callGeminiSafe(mockClient, "hello", noopLogger, { retryDelayMs: 0 });
    assert.deepStrictEqual(attemptedModels, ["gemini-4-hydrogen", "gemini-3.8-flash"]);
    assert.strictEqual(res.usedModel, "gemini-3.8-flash");
    assert.strictEqual(res.text, "valid text");
  }
  passed++;

  // Test 8: extractInteractionText handles output_text and steps fallback
  assert.strictEqual(extractInteractionText({ output_text: "direct" }), "direct");
  assert.strictEqual(
    extractInteractionText({
      steps: [
        { type: "thought", summary: [{ type: "text", text: "hidden reasoning" }] },
        {
          type: "model_output",
          content: [
            { type: "text", text: "Hello " },
            { type: "text", text: "World" }
          ]
        }
      ]
    }),
    "Hello World"
  );
  assert.strictEqual(extractInteractionText({}), "");
  passed++;

  // Test 9: normalizeInteractionInput wraps content blocks into v1 UserInputStep and preserves existing steps
  assert.strictEqual(normalizeInteractionInput("plain"), "plain");
  assert.deepStrictEqual(
    normalizeInteractionInput([
      "ocr prompt",
      { type: "text", text: "typed text" },
      { type: "image", data: "WFla", mime_type: "image/png" }
    ]),
    [
      {
        type: "user_input",
        content: [
          { type: "text", text: "ocr prompt" },
          { type: "text", text: "typed text" },
          { type: "image", data: "WFla", mime_type: "image/png" }
        ]
      }
    ]
  );
  const preWrappedSteps = [
    { type: "user_input", content: [{ type: "text", text: "already wrapped" }] }
  ];
  assert.deepStrictEqual(normalizeInteractionInput(preWrappedSteps), preWrappedSteps);
  passed++;

  // Test 10: ADMISSION_OCR_CONFIG & ACTIVITY_CREATE_CONFIG pass thinking_level, temperature, response_format, and UserInputStep input
  {
    const recorded = [];
    const mockClient = {
      interactions: {
        create: async (req) => {
          recorded.push(req);
          return { output_text: "{\"isAdmissionForm\":true}" };
        }
      }
    };
    await callGeminiSafe(
      mockClient,
      [
        { type: "text", text: "ocr" },
        { type: "image", data: "base64==", mime_type: "image/jpeg" }
      ],
      noopLogger,
      { ...ADMISSION_OCR_CONFIG, retryDelayMs: 0 }
    );
    await callGeminiSafe(mockClient, "create activity", noopLogger, { ...ACTIVITY_CREATE_CONFIG, retryDelayMs: 0 });
    assert.deepStrictEqual(recorded[0].input, [
      {
        type: "user_input",
        content: [
          { type: "text", text: "ocr" },
          { type: "image", data: "base64==", mime_type: "image/jpeg" }
        ]
      }
    ]);
    assert.strictEqual(recorded[0].generation_config.thinking_level, "low");
    assert.strictEqual(recorded[0].generation_config.temperature, 0);
    assert.strictEqual(recorded[0].response_format.type, "text");
    assert.strictEqual(recorded[0].response_format.mime_type, "application/json");
    assert.ok(recorded[0].response_format.schema.properties.part, "ADMISSION_OCR_CONFIG must expose part property");
    assert.strictEqual(recorded[1].generation_config.thinking_level, "medium");
    assert.strictEqual(recorded[1].generation_config.temperature, undefined);
    assert.strictEqual(recorded[1].response_format.schema.type, "object");
  }
  passed++;

  // Test 11: Validate all 6 structured output configs (standard JSON Schema, no nullable:true or uppercase types)
  const configs = [
    ["ADMISSION_OCR_CONFIG", ADMISSION_OCR_CONFIG, "low"],
    ["JYOREI_LOG_CONFIG", JYOREI_LOG_CONFIG, "low"],
    ["LINEAGE_QUERY_CONFIG", LINEAGE_QUERY_CONFIG, "low"],
    ["SEMINAR_PARSE_CONFIG", SEMINAR_PARSE_CONFIG, "low"],
    ["ACTIVITY_CREATE_CONFIG", ACTIVITY_CREATE_CONFIG, "medium"],
    ["ACTIVITY_ASSIGN_CONFIG", ACTIVITY_ASSIGN_CONFIG, "low"]
  ];
  for (const [name, cfg, expectedThinking] of configs) {
    assert.strictEqual(cfg.thinkingLevel, expectedThinking, `${name} thinkingLevel mismatch`);
    assert.notStrictEqual(cfg.thinkingLevel, "minimal", `${name} must never use minimal`);
    assert.strictEqual(cfg.responseFormat.type, "text", `${name} responseFormat.type mismatch`);
    assert.strictEqual(cfg.responseFormat.mime_type, "application/json", `${name} mime_type mismatch`);
    assert.strictEqual(cfg.responseFormat.schema.type, "object", `${name} root schema type mismatch`);
    assertNoLegacySchemaKeys(cfg.responseFormat.schema, name);
  }
  passed++;

  // Test 12: parseGeminiJson handles raw JSON and markdown code fences
  assert.deepStrictEqual(parseGeminiJson('{"a":1,"b":"ok"}'), { a: 1, b: "ok" });
  assert.deepStrictEqual(parseGeminiJson('```json\n{"a":2}\n```'), { a: 2 });
  passed++;

  console.log(`ALL ${passed} GEMINI CLIENT TESTS PASSED!`);
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
