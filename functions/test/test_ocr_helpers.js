/**
 * functions/test/test_ocr_helpers.js
 * 驗證入信願書 OCR 影像偵測、多國年號正規化、人名對齊、電話/地址/部門標準化、防重複與組長推斷。
 */

const assert = require("assert");
const {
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
} = require("../ocrHelpers");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}:`, err.message);
    throw err;
  }
}

console.log("🧪 開始執行 OCR 輔助工具單元測試...\n");

// 1. detectImageMimeType
test("detectImageMimeType: 辨識 PNG Magic Bytes", () => {
  const buf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.strictEqual(detectImageMimeType(buf), "image/png");
});

test("detectImageMimeType: 辨識 WebP Magic Bytes", () => {
  const buf = Buffer.from("524946460000000057454250", "hex");
  assert.strictEqual(detectImageMimeType(buf), "image/webp");
});

test("detectImageMimeType: 辨識 JPEG Magic Bytes", () => {
  const buf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  assert.strictEqual(detectImageMimeType(buf), "image/jpeg");
});

test("detectImageMimeType: 未知或空 Buffer 安全預設 image/jpeg", () => {
  assert.strictEqual(detectImageMimeType(Buffer.from([0x00, 0x01, 0x02])), "image/jpeg");
  assert.strictEqual(detectImageMimeType(null), "image/jpeg");
});

// 2. normalizeAdmissionDate
test("normalizeAdmissionDate: 西元斜線與點分隔補零", () => {
  assert.strictEqual(normalizeAdmissionDate("2026/5/3"), "2026-05-03");
  assert.strictEqual(normalizeAdmissionDate("2026.11.28"), "2026-11-28");
  assert.strictEqual(normalizeAdmissionDate("2026-11-28"), "2026-11-28");
});

test("normalizeAdmissionDate: 台灣民國年中文與短年份換算", () => {
  assert.strictEqual(normalizeAdmissionDate("民國 115 年 11 月 28 日"), "2026-11-28");
  assert.strictEqual(normalizeAdmissionDate("112/3/9"), "2023-03-09");
  assert.strictEqual(normalizeAdmissionDate("85.12.1"), "1996-12-01");
});

test("normalizeAdmissionDate: 日本年號令和 (含元年)、平成、昭和換算", () => {
  assert.strictEqual(normalizeAdmissionDate("令和元年5月1日"), "2019-05-01");
  assert.strictEqual(normalizeAdmissionDate("令和 8 年 11 月 28 日"), "2026-11-28");
  assert.strictEqual(normalizeAdmissionDate("平成30年4月15日"), "2018-04-15");
  assert.strictEqual(normalizeAdmissionDate("昭和60年10月3日"), "1985-10-03");
});

test("normalizeAdmissionDate: 無效日期與空值回傳 null", () => {
  assert.strictEqual(normalizeAdmissionDate(null), null);
  assert.strictEqual(normalizeAdmissionDate(""), null);
  assert.strictEqual(normalizeAdmissionDate("未提供"), null);
  assert.strictEqual(normalizeAdmissionDate("2026-02-30"), null);
  assert.strictEqual(normalizeAdmissionDate("不清楚"), null);
});

// 3. getTodayTaipeiDateStr
test("getTodayTaipeiDateStr: 依台北時區輸出 YYYY-MM-DD", () => {
  const result = getTodayTaipeiDateStr(new Date("2026-11-27T20:00:00Z"));
  assert.strictEqual(result, "2026-11-28");
  assert.match(getTodayTaipeiDateStr(), /^\d{4}-\d{2}-\d{2}$/);
});

// 4. cleanPersonName & normalizeCjkVariants
test("cleanPersonName & normalizeCjkVariants: 去除職稱、括號註記與印章字樣", () => {
  assert.strictEqual(cleanPersonName("陳彥宏（助教師）"), "陳彥宏");
  assert.strictEqual(cleanPersonName(" 蔡松恩 小組長 "), "蔡松恩");
  assert.strictEqual(cleanPersonName("王美玲 [印]"), "王美玲");
  assert.strictEqual(cleanPersonName("未提供"), "");
  assert.strictEqual(normalizeCjkVariants("陳彦宏 臺北市"), "陳彥宏 台北市");
});

// 5. normalizeMobilePhone, normalizeLandlineTel, normalizeAddress
test("normalizeMobilePhone: 統一台灣手機為純 10 碼數字", () => {
  assert.strictEqual(normalizeMobilePhone("0927-965-180"), "0927965180");
  assert.strictEqual(normalizeMobilePhone("０９１２　３４５６７８"), "0912345678");
  assert.strictEqual(normalizeMobilePhone("+886-912-345-678"), "0912345678");
  assert.strictEqual(normalizeMobilePhone("未提供"), "");
});

test("normalizeLandlineTel & normalizeAddress: 統一市話與地址全半形/台字", () => {
  assert.strictEqual(normalizeLandlineTel("(02) 2700-1234"), "02-27001234");
  assert.strictEqual(normalizeAddress("臺北市北投區文林北路２８４巷６號４Ｆ"), "台北市北投區文林北路284巷6號4F");
});

// 6. resolveAdmissionPart
test("resolveAdmissionPart: 合法部門正規化與預設青年部", () => {
  assert.strictEqual(resolveAdmissionPart("男子部"), "男子部");
  assert.strictEqual(resolveAdmissionPart("大學生組"), "大學生");
  assert.strictEqual(resolveAdmissionPart("婦女部"), "婦女部");
  assert.strictEqual(resolveAdmissionPart("婦人部"), "婦女部");
  assert.strictEqual(resolveAdmissionPart(null), "青年部");
  assert.strictEqual(resolveAdmissionPart("不明欄位"), "青年部");
});

// 7. alignNameToMemberBook
test("alignNameToMemberBook: 支援異體字精準對齊、簡稱升級與 1 字手寫錯字修正", () => {
  const members = [
    { id: "2010-01-01", name: "陳彥宏", leader: "泰佑" },
    { id: "2008-05-05", name: "藤原忠康", leader: "松恩" },
    { id: "2015-03-03", name: "蔡松恩", leader: "松恩" }
  ];
  assert.strictEqual(alignNameToMemberBook("陳彦宏（助教師）", members), "陳彥宏");
  assert.strictEqual(alignNameToMemberBook("松恩", members), "蔡松恩");
  assert.strictEqual(alignNameToMemberBook("藤原忠唐", members), "藤原忠康");
  assert.strictEqual(alignNameToMemberBook("全新陌生人", members), "全新陌生人");
});

// 8. findDuplicateMember
test("findDuplicateMember: 同名且生日/入信日/手機任一相符應擋下重複，不同人則放行", () => {
  const members = [
    { id: "2026-01-22", name: "林思雲", born: "2000-10-01", phone: "0927965180" },
    { id: "2011-08-07A", name: "唐暐婷", born: "1992-02-20", phone: "" }
  ];
  assert.strictEqual(
    findDuplicateMember(members, { name: "林思雲", born: "2000/10/1" })?.id,
    "2026-01-22"
  );
  assert.strictEqual(
    findDuplicateMember(members, { name: "林思雲", joinDate: "2026-01-22" })?.id,
    "2026-01-22"
  );
  assert.strictEqual(
    findDuplicateMember(members, { name: "林思雲", phone: "0927-965-180" })?.id,
    "2026-01-22"
  );
  assert.strictEqual(
    findDuplicateMember(members, { name: "唐暐婷", joinDate: "2011-08-07" })?.id,
    "2011-08-07A"
  );
  // 同姓名但生日/入信日/手機皆不同 -> 視為同名不同人，不應誤擋
  assert.strictEqual(
    findDuplicateMember(members, { name: "林思雲", born: "1995-01-01", joinDate: "2026-11-28", phone: "0911000222" }),
    null
  );
});

// 9. inferMemberLeader
test("inferMemberLeader: 優先看第 2 介紹人、本人即組長、繼承介紹人組長及幹部回退", () => {
  const validLeaders = ["泰佑", "惠婷", "家綺", "菱瞳", "和生", "宗珉", "松恩"];
  const members = [
    { id: "2010-01-01", name: "藤原忠康", leader: "泰佑" },
    { id: "2012-02-02", name: "陳彥宏", leader: "和生" },
    { id: "2015-03-03", name: "蔡松恩", leader: "泰佑" }
  ];

  // 第 2 位介紹人直接為組長本人 (蔡松恩 -> 松恩)
  assert.strictEqual(
    inferMemberLeader({ alignedGuides: ["藤原忠康", "蔡松恩"], memberDocs: members, validLeaders }),
    "松恩"
  );

  // 優先繼承第 2 位介紹人 (陳彥宏) 的組長 (和生)，而非第 1 位導師的 (泰佑)
  assert.strictEqual(
    inferMemberLeader({ alignedGuides: ["藤原忠康", "陳彥宏"], memberDocs: members, validLeaders }),
    "和生"
  );

  // 若介紹人查無組長，回退至上傳幹部 info/editors 的 group/alias
  assert.strictEqual(
    inferMemberLeader({
      alignedGuides: ["未知介紹人"],
      memberDocs: members,
      editorDetail: { name: "松下和生", alias: "和生", group: "和生組" },
      validLeaders
    }),
    "和生"
  );
});

// 10. 方案 A：連寫日期與待補入信日期暫存回覆解析
test("normalizeAdmissionDate & parsePendingAdmissionDateReply: 支援連寫數字、前綴、@標記與今天", () => {
  assert.strictEqual(normalizeAdmissionDate("20260315"), "2026-03-15");
  assert.strictEqual(normalizeAdmissionDate("1150315"), "2026-03-15");
  assert.strictEqual(normalizeAdmissionDate("20260230"), null);

  const fixedNow = new Date("2026-11-28T01:00:00Z"); // 台北 2026-11-28 09:00
  assert.strictEqual(parsePendingAdmissionDateReply("2026-03-15", fixedNow), "2026-03-15");
  assert.strictEqual(parsePendingAdmissionDateReply("115/3/15", fixedNow), "2026-03-15");
  assert.strictEqual(parsePendingAdmissionDateReply("20260315", fixedNow), "2026-03-15");
  assert.strictEqual(parsePendingAdmissionDateReply("令和8年3月15日", fixedNow), "2026-03-15");
  assert.strictEqual(parsePendingAdmissionDateReply("入信日期：115/3/15", fixedNow), "2026-03-15");
  assert.strictEqual(parsePendingAdmissionDateReply("@Shumei Helper 2026-03-15", fixedNow), "2026-03-15");
  assert.strictEqual(parsePendingAdmissionDateReply("今天", fixedNow), "2026-11-28");
  assert.strictEqual(parsePendingAdmissionDateReply("今日", fixedNow), "2026-11-28");
  assert.strictEqual(parsePendingAdmissionDateReply("2026-02-30", fixedNow), null);
  assert.strictEqual(parsePendingAdmissionDateReply("淨靈統計", fixedNow), null);
});

test("looksLikeDateAttempt, isCancelPendingAdmissionCmd & isPendingAdmissionActive: 無效日期、取消指令與 15 分鐘效期", () => {
  assert.strictEqual(looksLikeDateAttempt("2026-02-30"), true);
  assert.strictEqual(looksLikeDateAttempt("115/13/45"), true);
  assert.strictEqual(looksLikeDateAttempt("20260230"), true);
  assert.strictEqual(looksLikeDateAttempt("淨靈統計"), false);

  assert.strictEqual(isCancelPendingAdmissionCmd("取消"), true);
  assert.strictEqual(isCancelPendingAdmissionCmd("取消建檔"), true);
  assert.strictEqual(isCancelPendingAdmissionCmd("@Shumei Helper 取消"), true);
  assert.strictEqual(isCancelPendingAdmissionCmd("不要取消"), false);

  const now = 1_700_000_000_000;
  assert.strictEqual(PENDING_ADMISSION_TTL_MS, 15 * 60 * 1000);
  assert.strictEqual(isPendingAdmissionActive({ name: "王小明", expiresAtMs: now + 60_000 }, now), true);
  assert.strictEqual(isPendingAdmissionActive({ name: "王小明", expiresAtMs: now - 1 }, now), false);
  assert.strictEqual(isPendingAdmissionActive({ name: "", expiresAtMs: now + 60_000 }, now), false);
});

console.log(`\n🎉 全數 ${passed} 項 OCR 輔助工具測試通過！`);
