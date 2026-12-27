/**
 * functions/test/test_duty_calendar_sync.js
 * 驗證 Google 共享行事曆 ICS 解析、全天/值宿分類、冪等寫入與個人 LINE 值班提醒。
 */

const assert = require("assert");
const {
  parseDutyIcsCalendar,
  syncDutyCalendarToFirestore,
  buildDutyReminderMessage,
  sendUpcomingDutyReminders,
  formatDutyScheduleReply
} = require("../dutyCalendarSync");

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}:`, err.message);
    throw err;
  }
}

const SAMPLE_ICS = `BEGIN:VCALENDAR
VERSION:2.0
X-WR-CALNAME:秀明(值宿值班表)
X-WR-TIMEZONE:Antarctica/Casey
BEGIN:VEVENT
DTSTART:20170228T105900Z
DTEND:20170228T120000Z
UID:old-train-2017
STATUS:CONFIRMED
SUMMARY:台鐵搭車\\,搭乘5116自強列車
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261223
DTEND;VALUE=DATE:20261224
UID:evt-birthday-2026
STATUS:CONFIRMED
SUMMARY:明主樣降誕祭9:00
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20261231
DTEND;VALUE=DATE:20270101
UID:evt-oharae-2026
STATUS:CONFIRMED
SUMMARY:大祓
END:VEVENT
BEGIN:VEVENT
DTSTART:20261224T143000Z
DTEND:20261224T233000Z
UID:shift-songen-overnight
STATUS:CONFIRMED
SUMMARY:松恩
END:VEVENT
BEGIN:VEVENT
DTSTART:20261225T070000Z
DTEND:20261225T100000Z
UID:shift-huixiang-day
STATUS:CONFIRMED
SUMMARY:惠香
END:VEVENT
BEGIN:VEVENT
DTSTART:20261228T010000Z
DTEND:20261228T040000Z
UID:shift-cancelled
STATUS:CANCELLED
SUMMARY:取消班
END:VEVENT
END:VCALENDAR`;

async function run() {
  console.log("🧪 開始執行 Google 行事曆值班同步單元測試...\n");

  await test("parseDutyIcsCalendar: 忽略 2017 舊資料與 CANCELLED，正確換算台北時區與值宿/值班分類", () => {
    const res = parseDutyIcsCalendar(SAMPLE_ICS, { minYear: 2026 });
    assert.strictEqual(res.skippedCount, 2);
    assert.strictEqual(res.calendarEvents.length, 2);
    assert.strictEqual(res.dutyShifts.length, 2);

    const bday = res.calendarEvents.find(e => e.title.includes("降誕祭"));
    assert.strictEqual(bday.startTime, "2026-12-23T09:00");
    const oharae = res.calendarEvents.find(e => e.title === "大祓");
    assert.strictEqual(oharae.startTime, "2026-12-31");

    const overnight = res.dutyShifts.find(s => s.staffName === "松恩");
    assert.strictEqual(overnight.date, "2026-12-24");
    assert.strictEqual(overnight.startTime, "22:30");
    assert.strictEqual(overnight.endDate, "2026-12-25");
    assert.strictEqual(overnight.endTime, "07:30");
    assert.strictEqual(overnight.isOvernight, true);
    assert.strictEqual(overnight.shiftType, "值宿");

    const dayShift = res.dutyShifts.find(s => s.staffName === "惠香");
    assert.strictEqual(dayShift.date, "2026-12-25");
    assert.strictEqual(dayShift.startTime, "15:00");
    assert.strictEqual(dayShift.endTime, "18:00");
    assert.strictEqual(dayShift.isOvernight, false);
    assert.strictEqual(dayShift.shiftType, "值班");
  });

  await test("syncDutyCalendarToFirestore: 冪等同步且保留既有 remindersSent 與負責人", async () => {
    const store = new Map();
    const makeDocRef = (col, id) => ({
      id,
      get: async () => {
        const key = `${col}/${id}`;
        return store.has(key) ? { exists: true, data: () => store.get(key) } : { exists: false };
      },
      set: async (data) => {
        const key = `${col}/${id}`;
        store.set(key, { ...(store.get(key) || {}), ...data });
      }
    });
    const mockDb = {
      collection: (col) => ({
        doc: (id) => makeDocRef(col, id)
      })
    };
    const mockFetch = async () => ({ ok: true, status: 200, text: async () => SAMPLE_ICS });

    const r1 = await syncDutyCalendarToFirestore({ db: mockDb, fetchFn: mockFetch, logger: { info: () => {} } });
    assert.strictEqual(r1.dutyShiftsCount, 2);
    assert.strictEqual(r1.calendarEventsCount, 2);

    // 模擬已發送過提醒並指派負責人
    const shiftKey = Array.from(store.keys()).find(k => k.startsWith("duty_shifts/"));
    store.get(shiftKey).remindersSent = ["duty_today_2026-12-24"];
    const actKey = Array.from(store.keys()).find(k => k.startsWith("activities_events/"));
    store.get(actKey).responsiblePerson = "蔡松恩";

    // 二次同步應保留 remindersSent 與 responsiblePerson
    await syncDutyCalendarToFirestore({ db: mockDb, fetchFn: mockFetch, logger: { info: () => {} } });
    assert.deepStrictEqual(store.get(shiftKey).remindersSent, ["duty_today_2026-12-24"]);
    assert.strictEqual(store.get(actKey).responsiblePerson, "蔡松恩");
  });

  await test("sendUpcomingDutyReminders & formatDutyScheduleReply: 僅私訊已綁定人員並防重複", async () => {
    const pushed = [];
    const shiftDocs = [
      { id: "s1", data: { date: "2026-12-24", startTime: "22:30", endTime: "07:30", isOvernight: true, shiftType: "值宿", staffName: "松恩", location: "神慈秀明會", remindersSent: [] } },
      { id: "s2", data: { date: "2026-12-25", startTime: "15:00", endTime: "18:00", isOvernight: false, shiftType: "值班", staffName: "惠香", location: "神慈秀明會", remindersSent: [] } }
    ];
    const mockDb = {
      collection: (col) => {
        if (col === "duty_shifts") {
          return {
            get: async () => ({
              forEach: (cb) => shiftDocs.forEach(d => cb({
                id: d.id,
                ref: { set: async (upd) => Object.assign(d.data, upd) },
                data: () => d.data
              }))
            })
          };
        }
        if (col === "info") {
          return {
            doc: (id) => ({
              get: async () => id === "editors" ? ({
                exists: true,
                data: () => ({
                  editors: { "蔡松恩": { name: "蔡松恩", alias: "松恩", lineUserId: "U_SONGEN", active: true } }
                })
              }) : { exists: false }
            })
          };
        }
        return { doc: () => ({ get: async () => ({ exists: false }) }) };
      }
    };
    const mockClient = {
      pushMessage: async ({ to, messages }) => pushed.push({ to, text: messages[0].text })
    };

    const res = await sendUpcomingDutyReminders({
      db: mockDb,
      client: mockClient,
      dryRun: false,
      forceDate: "2026-12-24T08:00:00+08:00"
    });
    assert.strictEqual(res.checkedCount, 2);
    assert.strictEqual(res.sentCount, 1);
    assert.strictEqual(res.skippedUnboundCount, 1);
    assert.strictEqual(pushed[0].to, "U_SONGEN");
    assert.ok(pushed[0].text.includes("值宿提醒"));

    const formatted = formatDutyScheduleReply(shiftDocs.map(d => d.data));
    assert.ok(formatted.includes("【值宿】松恩"));
    assert.ok(formatted.includes("【值班】惠香"));
    assert.ok(buildDutyReminderMessage(shiftDocs[0].data, "蔡松恩", "今天").includes("22:30 - 07:30（隔日）"));
  });

  console.log(`\n🎉 全部 ${passed} 項值班行事曆同步單元測試順利通過！`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
