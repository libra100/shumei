/**
 * functions/dutyCalendarSync.js
 *
 * Google 共享行事曆「秀明(值宿值班表)」ICS 同步工具：
 * 1. 解析公開 ICS 行事曆（自動展開折行、解碼跳脫字元、統一轉為 Asia/Taipei 時區）
 * 2. 過濾舊資料（預設忽略 2026-01-01 以前之紀錄）
 * 3. 分類：
 *    - 全天事件 (VALUE=DATE) -> 祭典/集會活動 (events & activities_events)
 *    - 指定時段事件 -> 值班/值宿班表 (duty_shifts)
 * 4. 提供冪等寫入 (idempotent merge，保留既有 remindersSent) 與 LINE 個人值班提醒推播
 */

const crypto = require("crypto");
const defaultLogger = require("firebase-functions/logger");
const { getTaipeiDate, getDaysUntilEvent, matchEditorLineUser, safePushMessage } = require("./activityReminders");

const DEFAULT_DUTY_CALENDAR_ID = "o937145419@gmail.com";
const DEFAULT_DUTY_ICS_URL = `https://calendar.google.com/calendar/ical/${encodeURIComponent(DEFAULT_DUTY_CALENDAR_ID)}/public/basic.ics`;
const DEFAULT_MIN_YEAR = 2026;

/**
 * 解碼 ICS 文字欄位跳脫字元
 * @param {string} val
 * @returns {string}
 */
function unescapeIcsText(val) {
  return String(val || "")
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

/**
 * 將 ICS 時間字串轉為台北時區結構 { dateStr: "YYYY-MM-DD", timeStr: "HH:mm" | "", isAllDay: boolean, y, m, d }
 * @param {string} propLine 例如 "DTSTART:20261210T010000Z" 或 "DTSTART;VALUE=DATE:20261226"
 */
function parseIcsDateProp(propLine) {
  if (!propLine) return null;
  const colonIdx = propLine.indexOf(":");
  if (colonIdx === -1) return null;
  const meta = propLine.slice(0, colonIdx);
  const rawVal = propLine.slice(colonIdx + 1).trim();
  if (!rawVal) return null;

  // 全天事件 VALUE=DATE:YYYYMMDD
  if (/VALUE=DATE/i.test(meta) || /^\d{8}$/.test(rawVal)) {
    const m = rawVal.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) return null;
    const y = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10);
    const d = parseInt(m[3], 10);
    return {
      dateStr: `${m[1]}-${m[2]}-${m[3]}`,
      timeStr: "",
      isAllDay: true,
      y,
      m: mo,
      d
    };
  }

  // UTC 時間戳記 YYYYMMDDTHHMMSSZ
  const utcMatch = rawVal.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (utcMatch) {
    const dt = new Date(Date.UTC(
      parseInt(utcMatch[1], 10),
      parseInt(utcMatch[2], 10) - 1,
      parseInt(utcMatch[3], 10),
      parseInt(utcMatch[4], 10),
      parseInt(utcMatch[5], 10),
      parseInt(utcMatch[6], 10)
    ));
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(dt);
    const get = (t) => parts.find(p => p.type === t)?.value || "00";
    const yy = get("year");
    const mo = get("month");
    const dd = get("day");
    const hh = get("hour") === "24" ? "00" : get("hour");
    const mi = get("minute");
    return {
      dateStr: `${yy}-${mo}-${dd}`,
      timeStr: `${hh}:${mi}`,
      isAllDay: false,
      y: parseInt(yy, 10),
      m: parseInt(mo, 10),
      d: parseInt(dd, 10)
    };
  }

  // 本地無時區時間戳記 YYYYMMDDTHHMMSS
  const localMatch = rawVal.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/);
  if (localMatch) {
    return {
      dateStr: `${localMatch[1]}-${localMatch[2]}-${localMatch[3]}`,
      timeStr: `${localMatch[4]}:${localMatch[5]}`,
      isAllDay: false,
      y: parseInt(localMatch[1], 10),
      m: parseInt(localMatch[2], 10),
      d: parseInt(localMatch[3], 10)
    };
  }

  return null;
}

/**
 * 依據 UID 產生穩定的 Firestore docId
 * @param {string} prefix
 * @param {string} uid
 */
function buildDeterministicDocId(prefix, uid) {
  const hash = crypto.createHash("sha256").update(String(uid)).digest("hex").slice(0, 16);
  return `${prefix}_${hash}`;
}

/**
 * 解析 ICS 原始內容為分類後的 dutyShifts 與 calendarEvents
 * @param {string} icsText
 * @param {{ minYear?: number, calendarId?: string }} [options]
 * @returns {{ dutyShifts: Array<object>, calendarEvents: Array<object>, skippedCount: number }}
 */
function parseDutyIcsCalendar(icsText, options = {}) {
  const minYear = options.minYear !== undefined ? options.minYear : DEFAULT_MIN_YEAR;
  const calendarId = options.calendarId || DEFAULT_DUTY_CALENDAR_ID;

  if (!icsText || typeof icsText !== "string") {
    return { dutyShifts: [], calendarEvents: [], skippedCount: 0 };
  }

  const unfolded = icsText.replace(/\r?\n[ \t]/g, "");
  const blocks = unfolded.split("BEGIN:VEVENT").slice(1);
  const dutyShifts = [];
  const calendarEvents = [];
  let skippedCount = 0;

  for (const rawBlock of blocks) {
    const endIdx = rawBlock.indexOf("END:VEVENT");
    const block = endIdx >= 0 ? rawBlock.slice(0, endIdx) : rawBlock;
    const lines = block.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

    const findPropLine = (key) => lines.find(l => l.startsWith(`${key}:`) || l.startsWith(`${key};`)) || "";
    const getPropValue = (key) => {
      const line = findPropLine(key);
      if (!line) return "";
      const idx = line.indexOf(":");
      return idx >= 0 ? unescapeIcsText(line.slice(idx + 1)) : "";
    };

    const status = getPropValue("STATUS").toUpperCase();
    if (status === "CANCELLED") {
      skippedCount++;
      continue;
    }

    const uid = getPropValue("UID");
    const summary = getPropValue("SUMMARY");
    const description = getPropValue("DESCRIPTION");
    const location = getPropValue("LOCATION");
    const startParsed = parseIcsDateProp(findPropLine("DTSTART"));
    const endParsed = parseIcsDateProp(findPropLine("DTEND"));

    if (!uid || !summary || !startParsed || startParsed.y < minYear) {
      skippedCount++;
      continue;
    }

    if (startParsed.isAllDay) {
      // 全天祭典/集會：若標題內含時間（如「明主樣降誕祭9:00」），擷取為 startTime
      const embeddedTimeMatch = summary.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
      const eventStartTime = embeddedTimeMatch
        ? `${startParsed.dateStr}T${embeddedTimeMatch[1].padStart(2, "0")}:${embeddedTimeMatch[2]}`
        : startParsed.dateStr;

      calendarEvents.push({
        id: buildDeterministicDocId("gcal", uid),
        uid,
        title: summary,
        category: "特別集會",
        startTime: eventStartTime,
        capacity: 0,
        registeredCount: 0,
        location: location || "神慈秀明會",
        fee: "免費參加",
        desc: description || "",
        responsiblePerson: "",
        status: "open",
        source: "google_calendar_ics",
        calendarId
      });
    } else {
      const isOvernight = Boolean(endParsed && endParsed.dateStr !== startParsed.dateStr);
      const shiftType = isOvernight ? "值宿" : "值班";
      const endDateStr = endParsed ? endParsed.dateStr : startParsed.dateStr;
      const endTimeStr = endParsed ? endParsed.timeStr : "";

      dutyShifts.push({
        id: buildDeterministicDocId("duty", uid),
        uid,
        staffName: summary.trim(),
        rawSummary: summary,
        date: startParsed.dateStr,
        startTime: startParsed.timeStr,
        endDate: endDateStr,
        endTime: endTimeStr,
        isOvernight,
        shiftType,
        desc: description || "",
        location: location || "神慈秀明會",
        source: "google_calendar_ics",
        calendarId
      });
    }
  }

  dutyShifts.sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  calendarEvents.sort((a, b) => a.startTime.localeCompare(b.startTime));

  return { dutyShifts, calendarEvents, skippedCount };
}

/**
 * 抓取並同步 Google 共享行事曆至 Firestore (duty_shifts, events, activities_events)
 * @param {{ db: object, icsUrl?: string, minYear?: number, fetchFn?: Function, logger?: object }} params
 */
async function syncDutyCalendarToFirestore({
  db,
  icsUrl = DEFAULT_DUTY_ICS_URL,
  minYear = DEFAULT_MIN_YEAR,
  fetchFn = fetch,
  logger = defaultLogger
}) {
  const res = await fetchFn(icsUrl);
  if (!res || !res.ok) {
    throw new Error(`Failed to fetch ICS calendar: HTTP ${res ? res.status : "unknown"}`);
  }
  const icsText = await res.text();
  const { dutyShifts, calendarEvents, skippedCount } = parseDutyIcsCalendar(icsText, { minYear });
  const nowIso = new Date().toISOString();

  // 1. 寫入 duty_shifts（保留既有 remindersSent）
  for (const shift of dutyShifts) {
    const ref = db.collection("duty_shifts").doc(shift.id);
    const existing = await ref.get().catch(() => null);
    const existingData = existing && existing.exists ? (existing.data() || {}) : {};
    await ref.set({
      ...shift,
      remindersSent: Array.isArray(existingData.remindersSent) ? existingData.remindersSent : [],
      updatedAt: nowIso
    }, { merge: true });
  }

  // 2. 寫入祭典/集會至 events 與 activities_events（保留既有 remindersSent 與負責人）
  for (const evt of calendarEvents) {
    const evtRef = db.collection("events").doc(evt.id);
    const actRef = db.collection("activities_events").doc(evt.id);
    const existing = await actRef.get().catch(() => null);
    const existingData = existing && existing.exists ? (existing.data() || {}) : {};
    const mergedPayload = {
      ...evt,
      responsiblePerson: existingData.responsiblePerson || "",
      remindersSent: Array.isArray(existingData.remindersSent) ? existingData.remindersSent : [],
      registeredCount: existingData.registeredCount || 0,
      createdAt: existingData.createdAt || nowIso,
      updatedAt: nowIso
    };
    await Promise.all([
      actRef.set(mergedPayload, { merge: true }),
      evtRef.set(mergedPayload, { merge: true })
    ]);
  }

  if (logger && typeof logger.info === "function") {
    logger.info(`[DutySync] Synced ${dutyShifts.length} duty shifts, ${calendarEvents.length} calendar events (skipped ${skippedCount})`);
  }

  return {
    dutyShiftsCount: dutyShifts.length,
    calendarEventsCount: calendarEvents.length,
    skippedCount,
    dutyShifts,
    calendarEvents
  };
}

/**
 * 組合個人值班/值宿提醒訊息
 * @param {object} shift
 * @param {string} displayName
 * @param {string} timingDesc
 */
function buildDutyReminderMessage(shift, displayName, timingDesc) {
  const timeRange = shift.startTime && shift.endTime
    ? `${shift.startTime} - ${shift.endTime}${shift.isOvernight ? "（隔日）" : ""}`
    : (shift.startTime || "依班表");
  return `🛎️【秀明${shift.shiftType || "值班"}提醒】\n${displayName} 您好：\n\n您${timingDesc}有安排「${shift.shiftType || "值班"}」喔！\n\n📅 日期：${shift.date}\n⏰ 時段：${timeRange}\n📍 地點：${shift.location || "神慈秀明會"}\n\n感謝您的誠心奉事！🙏`;
}

/**
 * 發送今日與明日之個人值班/值宿私訊提醒（僅推播給已綁定 LINE 之人員，並防重複）
 * @param {{ db: object, client: object, dryRun?: boolean, forceDate?: Date|string, logger?: object }} params
 */
async function sendUpcomingDutyReminders({ db, client, dryRun = false, forceDate = null, logger = defaultLogger }) {
  const todayTaipei = getTaipeiDate(forceDate || new Date());
  const [shiftsSnap, editorsSnap] = await Promise.all([
    db.collection("duty_shifts").get().catch(() => null),
    db.collection("info").doc("editors").get().catch(() => null)
  ]);

  if (!shiftsSnap) {
    return { checkedCount: 0, sentCount: 0, failedCount: 0, skippedUnboundCount: 0 };
  }

  const editorsData = editorsSnap && editorsSnap.exists ? (editorsSnap.data() || {}) : {};
  const editorsMap = editorsData.editors || {};
  const lineUserIdToName = editorsData.lineUserIdToName || {};

  let checkedCount = 0;
  let sentCount = 0;
  let failedCount = 0;
  let skippedUnboundCount = 0;

  const docs = [];
  shiftsSnap.forEach(d => docs.push({ id: d.id, ref: d.ref, data: d.data() || {} }));

  for (const item of docs) {
    const s = item.data;
    if (!s.date || !s.staffName) continue;
    const m = String(s.date).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) continue;
    const diffDays = getDaysUntilEvent({
      y: parseInt(m[1], 10),
      m: parseInt(m[2], 10),
      d: parseInt(m[3], 10)
    }, todayTaipei);

    if (diffDays !== 0 && diffDays !== 1) continue;
    checkedCount++;

    const timingKey = diffDays === 0 ? "today" : "tomorrow";
    const timingDesc = diffDays === 0 ? "今天" : "明天";
    const reminderId = `duty_${timingKey}_${s.date}`;
    const sentList = Array.isArray(s.remindersSent) ? s.remindersSent : [];
    if (sentList.includes(reminderId)) continue;

    const match = matchEditorLineUser(s.staffName, editorsMap, lineUserIdToName);
    if (!match.isBound || !match.lineUserId) {
      skippedUnboundCount++;
      continue;
    }

    const msg = buildDutyReminderMessage(s, match.name || s.staffName, timingDesc);
    if (dryRun) {
      sentCount++;
      continue;
    }

    const res = await safePushMessage(client, match.lineUserId, msg, logger);
    if (res.success) {
      sentCount++;
      await item.ref.set({
        remindersSent: [...sentList, reminderId],
        lastReminderAt: new Date().toISOString()
      }, { merge: true }).catch(() => {});
    } else {
      failedCount++;
    }
  }

  return { checkedCount, sentCount, failedCount, skippedUnboundCount };
}

/**
 * 格式化值班查詢結果給 LINE 回覆
 * @param {Array<object>} shifts
 * @param {string} headerTitle
 */
function formatDutyScheduleReply(shifts, headerTitle = "🛎️【秀明值宿／值班表】") {
  if (!Array.isArray(shifts) || shifts.length === 0) {
    return `${headerTitle}\n\n目前查詢期間尚無排定班表喔！`;
  }
  const lines = shifts.slice(0, 15).map((s) => {
    const timeStr = s.startTime && s.endTime
      ? `${s.startTime}-${s.endTime}${s.isOvernight ? "(隔日)" : ""}`
      : (s.startTime || "");
    const tag = s.isOvernight ? "【值宿】" : "【值班】";
    return `• ${s.date}${timeStr ? " " + timeStr : ""} ${tag}${s.staffName}`;
  });
  return `${headerTitle}\n\n${lines.join("\n")}\n\n🔗 查看完整值班表：\nhttps://shumei-2025.web.app/scheduling/duty.html`;
}

module.exports = {
  DEFAULT_DUTY_CALENDAR_ID,
  DEFAULT_DUTY_ICS_URL,
  unescapeIcsText,
  parseIcsDateProp,
  parseDutyIcsCalendar,
  syncDutyCalendarToFirestore,
  buildDutyReminderMessage,
  sendUpcomingDutyReminders,
  formatDutyScheduleReply
};
