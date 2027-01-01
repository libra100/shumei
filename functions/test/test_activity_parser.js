/**
 * test_activity_parser.js - LINE 活動日期登錄解析與正規化單元測試
 */

const assert = require("assert");
const {
  parseActivityQueryIntent,
  isActivityAssignIntent,
  isActivityCreateIntent,
  normalizeDateTimeForActivity,
  normalizeActivityCategory,
  resolveActivityResponsiblePersons,
  buildActivityEventRecord,
  matchTargetActivity
} = require("../activityParser");

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`  ✅ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}`);
    console.error(`     ${err.message}`);
    failed++;
  }
}

console.log("🧪 開始執行 LINE 活動日期登錄解析單元測試...\n");

runTest("isActivityCreateIntent: 明確「登錄活動 / 新增活動 / 12月活動登錄」指令（私聊與群組皆觸發）", () => {
  assert.strictEqual(isActivityCreateIntent("登錄活動 12/5 10:00 種子交換會 客家公園 負責人松恩", false), true);
  assert.strictEqual(isActivityCreateIntent("新增活動：12/13 青年座談 14:00 台北會館", false), true);
  assert.strictEqual(isActivityCreateIntent("安排下月活動\n12/5 種子交換會", true), true);
  const decMsg = "12月活動登錄\n12/4、12、24百淨靈\n12/13、30奉仕隊\n12/18市集—士林\n12/25市集—雙連\n12/27光之餐桌—台中";
  assert.strictEqual(isActivityCreateIntent(decMsg, true), true);
  assert.strictEqual(isActivityCreateIntent(decMsg, false), true);
});

runTest("isActivityCreateIntent: 私聊直接回覆 26 日提醒（多筆日期行程列表）", () => {
  const msg = "12/5 10:00 2026全國種子交換會 客家公園 負責人松恩\n12/13 14:00 青年座談 台北會館 負責人惠雯";
  assert.strictEqual(isActivityCreateIntent(msg, true), true);
  // 群組未加明確指令不誤觸發
  assert.strictEqual(isActivityCreateIntent(msg, false), false);
});

runTest("isActivityCreateIntent: 私聊單行日期＋活動語境可辨識", () => {
  assert.strictEqual(isActivityCreateIntent("12/5 種子交換會 地點客家公園 負責人松恩", true), true);
  assert.strictEqual(isActivityCreateIntent("12月20日 參拜護持 09:00 台北支部", true), true);
});

runTest("isActivityCreateIntent: 排除活動查詢、淨靈打卡、靈線查詢與個人座談紀錄", () => {
  assert.strictEqual(isActivityCreateIntent("近期活動", true), false);
  assert.strictEqual(isActivityCreateIntent("下月活動", true), false);
  assert.strictEqual(isActivityCreateIntent("12/5 跟王小明座談 感覺很好", true), false);
  assert.strictEqual(isActivityCreateIntent("今天淨靈3次信徒", true), false);
  assert.strictEqual(isActivityCreateIntent("王小明的介紹人是誰", true), false);
  assert.strictEqual(isActivityCreateIntent("建議：希望增加12/5提醒", true), false);
});

runTest("normalizeDateTimeForActivity: 支援標準 ISO、中文月日、無年份跨年推算與上下午時間", () => {
  const novRef = { year: 2026, month: 11, day: 26 };
  assert.strictEqual(normalizeDateTimeForActivity("2026-12-05", "10:00", novRef), "2026-12-05T10:00");
  assert.strictEqual(normalizeDateTimeForActivity("12/5", "下午2點半", novRef), "2026-12-05T14:30");
  assert.strictEqual(normalizeDateTimeForActivity("12月13日", "", novRef), "2026-12-13");
  assert.strictEqual(normalizeDateTimeForActivity("12/27", "null", novRef), "2026-12-27");
  // 11 月底規劃隔年 1 月活動應自動推算為 2027
  assert.strictEqual(normalizeDateTimeForActivity("1/10", "09:30", novRef), "2027-01-10T09:30");
  assert.strictEqual(normalizeDateTimeForActivity("無效日期", "10:00", novRef), null);
});

runTest("normalizeActivityCategory: 依關鍵字自動對應標準四分類", () => {
  assert.strictEqual(normalizeActivityCategory("", "2026全國種子交換會"), "自然農法");
  assert.strictEqual(normalizeActivityCategory("", "冬季青年研修營"), "研修營隊");
  assert.strictEqual(normalizeActivityCategory("", "十二月青年座談"), "青年座談");
  assert.strictEqual(normalizeActivityCategory("", "月次祭參拜"), "特別集會");
  assert.strictEqual(normalizeActivityCategory("自然農法", "特別活動"), "自然農法");
});

runTest("resolveActivityResponsiblePersons: 幹部簡稱自動升級全名並判定 LINE 綁定狀態", () => {
  const editorsData = {
    editors: {
      "蔡松恩": { name: "蔡松恩", alias: "松恩", lineUserId: "U_SONGEN", active: true },
      "王惠雯": { name: "王惠雯", alias: "惠雯", lineUserId: "", active: true }
    },
    lineUserIdToName: { "U_SONGEN": "蔡松恩" }
  };
  const memberDocs = [
    { id: "m1", name: "蔡松恩" },
    { id: "m2", name: "王惠雯" }
  ];

  const res = resolveActivityResponsiblePersons("松恩、惠雯", editorsData, memberDocs);
  assert.strictEqual(res.responsiblePerson, "蔡松恩、王惠雯");
  assert.strictEqual(res.resolvedList.length, 2);
  assert.strictEqual(res.resolvedList[0].isBound, true);
  assert.strictEqual(res.resolvedList[1].isBound, false);
});

runTest("buildActivityEventRecord: 產出符合 Firestore Rules isValidEvent 規範之活動物件", () => {
  const editorsData = {
    editors: { "蔡松恩": { name: "蔡松恩", alias: "松恩", lineUserId: "U_SONGEN", active: true } },
    lineUserIdToName: { "U_SONGEN": "蔡松恩" }
  };
  const built = buildActivityEventRecord(
    {
      title: "2026全國種子交換會",
      category: "",
      date: "12/5",
      time: "10:00",
      location: "台北市客家文化主題公園",
      responsiblePerson: "松恩",
      capacity: 100,
      fee: "免費參加",
      desc: "全國種子交換與自然農法推廣"
    },
    {
      taipeiDate: { year: 2026, month: 11, day: 26 },
      editorsData,
      memberDocs: [{ id: "m1", name: "蔡松恩" }],
      id: "evt_test_001",
      createdAt: "2026-11-26T09:00:00.000Z"
    }
  );

  assert.ok(built);
  assert.strictEqual(built.eventRecord.id, "evt_test_001");
  assert.strictEqual(built.eventRecord.title, "2026全國種子交換會");
  assert.strictEqual(built.eventRecord.category, "自然農法");
  assert.strictEqual(built.eventRecord.startTime, "2026-12-05T10:00");
  assert.strictEqual(built.eventRecord.responsiblePerson, "蔡松恩");
  assert.strictEqual(built.eventRecord.registeredCount, 0);
  assert.strictEqual(built.eventRecord.status, "open");
  assert.strictEqual(built.resolvedLeaders[0].isBound, true);
});

runTest("isActivityAssignIntent: 辨識補設定／變更負責人且不與活動建檔衝突", () => {
  assert.strictEqual(isActivityAssignIntent("設定負責人 12/5 種子交換會 松恩"), true);
  assert.strictEqual(isActivityAssignIntent("把 2026全國種子交換會 負責人改為松恩、惠雯"), true);
  assert.strictEqual(isActivityAssignIntent("登錄活動 12/5 種子交換會 負責人松恩"), false);
  assert.strictEqual(isActivityCreateIntent("設定負責人 12/5 種子交換會 松恩", true), false);
});

runTest("isActivityCreateIntent: 支援「12月活動」簡寫多日清單（私聊與群組）", () => {
  const realMsg = "12月活動\n12/4、12、24百淨靈\n12/13、30奉仕隊\n12/18市集—士林\n12/25市集—雙連\n12/27光之餐桌—台中";
  assert.strictEqual(isActivityCreateIntent(realMsg, true), true);
  assert.strictEqual(isActivityCreateIntent(realMsg, false), true);
  assert.strictEqual(normalizeActivityCategory("", "光之餐桌—台中"), "自然農法");
  assert.strictEqual(normalizeActivityCategory("", "市集—士林"), "自然農法");
});

runTest("matchTargetActivity: 依標題與日期比對既有活動（支援部分標題或精確日期）", () => {
  const eventsList = [
    { id: "e1", data: { title: "2026全國種子交換會", startTime: "2026-12-05T10:00" } },
    { id: "e2", data: { title: "十二月青年座談", startTime: "2026-12-13T14:00" } }
  ];
  const ref = { year: 2026, month: 11, day: 28 };
  assert.strictEqual(matchTargetActivity(eventsList, "種子交換會", "12/5", ref).id, "e1");
  assert.strictEqual(matchTargetActivity(eventsList, "", "12/13", ref).id, "e2");
  assert.strictEqual(matchTargetActivity(eventsList, "不存在的活動", "", ref), null);
});

runTest("parseActivityQueryIntent: 支援「這個月活動」、「下個月活動」、「1月活動」、「近期活動」且不誤攔截建檔/指派/座談", () => {
  const janRef = { year: 2027, month: 1, day: 1 };
  assert.deepStrictEqual(parseActivityQueryIntent("這個月活動", janRef), { isQuery: true, mode: "month", targetYear: 2027, targetMonth: 1 });
  assert.deepStrictEqual(parseActivityQueryIntent("這個月有什麼活動？", janRef), { isQuery: true, mode: "month", targetYear: 2027, targetMonth: 1 });
  assert.deepStrictEqual(parseActivityQueryIntent("本月活動", janRef), { isQuery: true, mode: "month", targetYear: 2027, targetMonth: 1 });
  assert.deepStrictEqual(parseActivityQueryIntent("@Shumei Helper 這個月的活動", janRef), { isQuery: true, mode: "month", targetYear: 2027, targetMonth: 1 });
  assert.deepStrictEqual(parseActivityQueryIntent("下個月活動", janRef), { isQuery: true, mode: "month", targetYear: 2027, targetMonth: 2 });
  assert.deepStrictEqual(parseActivityQueryIntent("下月有什麼活動", janRef), { isQuery: true, mode: "month", targetYear: 2027, targetMonth: 2 });

  const decRef = { year: 2026, month: 12, day: 20 };
  assert.deepStrictEqual(parseActivityQueryIntent("下個月活動", decRef), { isQuery: true, mode: "month", targetYear: 2027, targetMonth: 1 });
  assert.deepStrictEqual(parseActivityQueryIntent("1月活動", decRef), { isQuery: true, mode: "month", targetYear: 2027, targetMonth: 1 });
  assert.deepStrictEqual(parseActivityQueryIntent("請問3月份有哪些活動嗎", janRef), { isQuery: true, mode: "month", targetYear: 2027, targetMonth: 3 });

  assert.deepStrictEqual(parseActivityQueryIntent("近期活動", janRef), { isQuery: true, mode: "upcoming" });
  assert.deepStrictEqual(parseActivityQueryIntent("最近有什麼活動", janRef), { isQuery: true, mode: "upcoming" });
  assert.deepStrictEqual(parseActivityQueryIntent("活動負責人", janRef), { isQuery: true, mode: "upcoming" });

  assert.deepStrictEqual(parseActivityQueryIntent("這個月的活動有什麼", janRef), { isQuery: true, mode: "month", targetYear: 2027, targetMonth: 1 });
  assert.strictEqual(isActivityCreateIntent("新增行程\n台中自然農法交流會\n2027/1/15\n13：00開始", true), true);
  assert.strictEqual(isActivityCreateIntent("增加活動\n2027/1/15 台中自然農法交流會", true), true);

  // 排除建檔、指派、建議與座談會查詢
  assert.strictEqual(parseActivityQueryIntent("12月活動登錄\n12/4百淨靈\n12/13奉仕隊", decRef).isQuery, false);
  assert.strictEqual(parseActivityQueryIntent("登錄活動 1/10 新年祭", janRef).isQuery, false);
  assert.strictEqual(parseActivityQueryIntent("設定負責人 1/10 新年祭 松恩", janRef).isQuery, false);
  assert.strictEqual(parseActivityQueryIntent("建議：希望增加活動通知", janRef).isQuery, false);
  assert.strictEqual(parseActivityQueryIntent("本月座談會", janRef).isQuery, false);
});

console.log(`\n${failed === 0 ? "🎉" : "⚠️"} 全部 ${passed} 項活動登錄解析單元測試${failed === 0 ? "順利通過！" : `通過，${failed} 項失敗`}`);
if (failed > 0) process.exit(1);
