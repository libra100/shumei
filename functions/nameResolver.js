/**
 * nameResolver.js - LINE 暱稱與資料庫成員真實姓名解析模組
 *
 * 用途：
 * 在透過 LINE Bot 登錄座談會等活動時，將發話者的 LINE User ID / 暱稱
 * 優先解析對應至 Firestore `member` 名冊與 `info/editors` 的真實資料庫人名。
 */

/**
 * 依據原始姓名或幹部簡稱，嘗試對齊 Firestore `member` 集合中的完整姓名。
 *
 * @param {string} rawName 原始姓名或簡稱（例如 "松恩"）
 * @param {Array<Object>} memberDocs 成員名冊陣列 ([{ id, name, ... }])
 * @returns {string} 對齊後的完整資料庫姓名；若無法唯一對應則回傳原字串
 */
function normalizeToDbMemberName(rawName, memberDocs = []) {
  const clean = String(rawName || "").trim();
  if (!clean) return "";

  const validMembers = (Array.isArray(memberDocs) ? memberDocs : []).filter(
    (m) => m && typeof m.name === "string" && m.name.trim() !== ""
  );

  // 1. 精準比對
  const exact = validMembers.find((m) => m.name.trim() === clean);
  if (exact) return exact.name.trim();

  // 2. 簡稱升級完整姓名 (長度至少 2 字，且須在名冊中唯一對應)
  if (clean.length >= 2) {
    const suffixMatches = validMembers.filter((m) => m.name.trim().endsWith(clean));
    const uniqueSuffixNames = Array.from(new Set(suffixMatches.map((m) => m.name.trim())));
    if (uniqueSuffixNames.length === 1) {
      return uniqueSuffixNames[0];
    }

    const containsMatches = validMembers.filter((m) => m.name.trim().includes(clean));
    const uniqueContainsNames = Array.from(new Set(containsMatches.map((m) => m.name.trim())));
    if (uniqueContainsNames.length === 1) {
      return uniqueContainsNames[0];
    }
  }

  return clean;
}

/**
 * 依姓名在 memberDocs 中尋找對應文件（精準比對）
 */
function findMemberDocByName(name, memberDocs = []) {
  const clean = String(name || "").trim();
  if (!clean) return null;
  return (
    (Array.isArray(memberDocs) ? memberDocs : []).find(
      (m) => m && typeof m.name === "string" && m.name.trim() === clean
    ) || null
  );
}

/**
 * 解析 LINE 發話者對應的資料庫真實人名。
 *
 * 優先序：
 * 1. `editorsData.lineUserIdToName[lineUserId]` 或 `editors` 中相同 `lineUserId`
 * 2. `memberDocs` 中紀錄了相同 `lineUserId` 之成員
 * 3. `editorsData.editors` 中 `lineDisplayName`（忽略大小寫與前後空白）或 key/name/alias 吻合
 * 4. `memberDocs` 中精準吻合 `lineDisplayName`，或「最長且唯一」長度 >= 2 被包含於 `lineDisplayName` 之成員姓名
 *    (例如 LINE 顯示名稱為 "ソンアン蔡松恩" -> 解析為資料庫 "蔡松恩")
 * 5. 備援：回傳 `lineDisplayName || "發言者"`
 *
 * @param {string} lineUserId
 * @param {string} lineDisplayName
 * @param {Object} [editorsData]
 * @param {Array<Object>} [memberDocs]
 * @returns {{ resolvedName: string, matchedSource: string, memberId: string|null }}
 */
function resolveLineSpeakerName(lineUserId, lineDisplayName, editorsData = {}, memberDocs = []) {
  const cleanUid = String(lineUserId || "").trim();
  const cleanDisp = String(lineDisplayName || "").trim();
  const lowerDisp = cleanDisp.toLowerCase();

  const editorsMap = (editorsData && editorsData.editors) || {};
  const lineUserIdToName = (editorsData && editorsData.lineUserIdToName) || {};
  const validMembers = (Array.isArray(memberDocs) ? memberDocs : []).filter(
    (m) => m && typeof m.name === "string" && m.name.trim() !== ""
  );

  // 1A. editorsData.lineUserIdToName[lineUserId]
  if (cleanUid && lineUserIdToName[cleanUid]) {
    const mappedName = String(lineUserIdToName[cleanUid]).trim();
    if (mappedName) {
      const editorRec = editorsMap[mappedName];
      if (!editorRec || editorRec.active !== false) {
        const resolved = normalizeToDbMemberName(
          (editorRec && editorRec.name) || mappedName,
          validMembers
        );
        const doc = findMemberDocByName(resolved, validMembers);
        return {
          resolvedName: resolved,
          matchedSource: "editors_line_uid_map",
          memberId: doc ? doc.id || null : null
        };
      }
    }
  }

  // 1B. editorsData.editors[key].lineUserId === cleanUid
  if (cleanUid) {
    for (const [key, editor] of Object.entries(editorsMap)) {
      if (!editor || editor.active === false) continue;
      if (String(editor.lineUserId || "").trim() === cleanUid) {
        const resolved = normalizeToDbMemberName(editor.name || key, validMembers);
        const doc = findMemberDocByName(resolved, validMembers);
        return {
          resolvedName: resolved,
          matchedSource: "editors_record_uid",
          memberId: doc ? doc.id || null : null
        };
      }
    }
  }

  // 2. memberDocs 中有直接綁定 lineUserId 之一般信徒
  if (cleanUid) {
    const matchedMember = validMembers.find(
      (m) => String(m.lineUserId || "").trim() === cleanUid
    );
    if (matchedMember) {
      return {
        resolvedName: matchedMember.name.trim(),
        matchedSource: "member_line_uid",
        memberId: matchedMember.id || null
      };
    }
  }

  // 3. editorsData.editors 中比對 lineDisplayName (或 key/name/alias 精準命中)
  if (cleanDisp) {
    for (const [key, editor] of Object.entries(editorsMap)) {
      if (!editor || editor.active === false) continue;
      const dispCandidate = String(editor.lineDisplayName || "").trim().toLowerCase();
      if (dispCandidate && dispCandidate === lowerDisp) {
        const resolved = normalizeToDbMemberName(editor.name || key, validMembers);
        const doc = findMemberDocByName(resolved, validMembers);
        return {
          resolvedName: resolved,
          matchedSource: "editors_display_name",
          memberId: doc ? doc.id || null : null
        };
      }
    }
    for (const [key, editor] of Object.entries(editorsMap)) {
      if (!editor || editor.active === false) continue;
      const candidates = [key, editor.name, editor.alias]
        .filter((v) => typeof v === "string" && v.trim() !== "")
        .map((v) => v.trim().toLowerCase());
      if (candidates.includes(lowerDisp)) {
        const resolved = normalizeToDbMemberName(editor.name || key, validMembers);
        const doc = findMemberDocByName(resolved, validMembers);
        return {
          resolvedName: resolved,
          matchedSource: "editors_name_or_alias",
          memberId: doc ? doc.id || null : null
        };
      }
    }
  }

  // 4A. memberDocs 精準比對 lineDisplayName
  if (cleanDisp) {
    const exactMember = validMembers.find(
      (m) => m.name.trim().toLowerCase() === lowerDisp
    );
    if (exactMember) {
      return {
        resolvedName: exactMember.name.trim(),
        matchedSource: "member_exact_name",
        memberId: exactMember.id || null
      };
    }

    // 4B. lineDisplayName 中包含唯一最長的資料庫成員姓名 (例如 "ソンアン蔡松恩" -> "蔡松恩")
    const contained = validMembers.filter((m) => {
      const mName = m.name.trim();
      return mName.length >= 2 && cleanDisp.includes(mName);
    });
    if (contained.length > 0) {
      const maxLen = Math.max(...contained.map((m) => m.name.trim().length));
      const longestMatches = contained.filter((m) => m.name.trim().length === maxLen);
      const uniqueNames = Array.from(new Set(longestMatches.map((m) => m.name.trim())));
      if (uniqueNames.length === 1) {
        const chosenDoc = longestMatches[0];
        return {
          resolvedName: uniqueNames[0],
          matchedSource: "member_substring_in_display_name",
          memberId: chosenDoc.id || null
        };
      }
    }
  }

  // 5. 備援回傳 LINE 顯示名稱
  return {
    resolvedName: cleanDisp || "發言者",
    matchedSource: "line_display_name_fallback",
    memberId: null
  };
}

/**
 * 將座談會單筆欄位（如 memberName）或名單欄位（如 attendees）中出現的 LINE 暱稱／幹部別名，
 * 正規化為資料庫對應人名，同時保護非名冊對象（如「林博士」、「武田朋子」）不被誤改。
 *
 * @param {string|null|undefined} rawValue
 * @param {string} speakerLineName
 * @param {string} speakerDbName
 * @param {Object} [editorsData]
 * @param {Array<Object>} [memberDocs]
 * @param {boolean} [isList]
 * @returns {string|null|undefined}
 */
function normalizeSeminarNameField(
  rawValue,
  speakerLineName,
  speakerDbName,
  editorsData = {},
  memberDocs = [],
  isList = false
) {
  if (rawValue === null || rawValue === undefined) return rawValue;
  const trimmed = String(rawValue).trim();
  if (!trimmed || trimmed === "未提供" || trimmed === "無" || trimmed === "null") {
    return trimmed || rawValue;
  }

  const cleanSpeakerLine = String(speakerLineName || "").trim();
  const cleanSpeakerDb = String(speakerDbName || "").trim();
  const editorsMap = (editorsData && editorsData.editors) || {};
  const validMembers = (Array.isArray(memberDocs) ? memberDocs : []).filter(
    (m) => m && typeof m.name === "string" && m.name.trim() !== ""
  );

  function resolveSingleToken(token) {
    const t = String(token || "").trim();
    if (!t || t === "未提供" || t === "無" || t === "null") return t;

    // 1. 等於發話者 LINE 暱稱 -> 替換為發話者資料庫姓名
    if (cleanSpeakerLine && cleanSpeakerDb && t === cleanSpeakerLine) {
      return cleanSpeakerDb;
    }

    // 2. 若已精準存在於 member 名冊，直接保留原姓名
    if (validMembers.some((m) => m.name.trim() === t)) {
      return t;
    }

    // 3. 若精準吻合任一啟用幹部之 lineDisplayName、alias、name 或 key，轉換並正規化
    const lowerT = t.toLowerCase();
    for (const [key, editor] of Object.entries(editorsMap)) {
      if (!editor || editor.active === false) continue;
      const matchFields = [editor.lineDisplayName, editor.alias, editor.name, key]
        .filter((v) => typeof v === "string" && v.trim() !== "")
        .map((v) => v.trim().toLowerCase());
      if (matchFields.includes(lowerT)) {
        return normalizeToDbMemberName(editor.name || key, validMembers);
      }
    }

    // 4. 若字串未精準命中名冊，檢查是否包含「長度 >= 3 且唯一最長」之資料庫姓名 (如 "ソンアン蔡松恩")
    const containedLong = validMembers.filter((m) => {
      const mName = m.name.trim();
      return mName.length >= 3 && t.includes(mName);
    });
    if (containedLong.length > 0) {
      const maxLen = Math.max(...containedLong.map((m) => m.name.trim().length));
      const longestMatches = containedLong.filter((m) => m.name.trim().length === maxLen);
      const uniqueNames = Array.from(new Set(longestMatches.map((m) => m.name.trim())));
      if (uniqueNames.length === 1) {
        return uniqueNames[0];
      }
    }

    // 5. 保護非名冊對象（例如新朋友、家人）原樣保留
    return t;
  }

  if (!isList) {
    return resolveSingleToken(trimmed);
  }

  const tokens = trimmed
    .split(/[,，、\n]+/)
    .map((s) => s.trim())
    .filter((s) => s !== "" && s !== "無" && s !== "未提供" && s !== "null");

  const resolvedList = [];
  const seen = new Set();
  tokens.forEach((tok) => {
    const resolved = resolveSingleToken(tok);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      resolvedList.push(resolved);
    }
  });

  return resolvedList.length > 0 ? resolvedList.join("、") : "無";
}

const EMPTY_SEMINAR_VALUES = new Set(["未提供", "未指定", "未註明", "無", "null", "undefined", "n/a"]);

/**
 * 清理座談會選填欄位：將「未提供」「無」「null」等佔位字樣統一正規化為空字串 ""。
 * @param {string|null|undefined} value
 * @returns {string}
 */
function cleanSeminarOptionalField(value) {
  if (value === null || value === undefined) return "";
  const trimmed = String(value).trim();
  if (!trimmed || EMPTY_SEMINAR_VALUES.has(trimmed.toLowerCase())) {
    return "";
  }
  return trimmed;
}

/**
 * 組合座談會登記成功回覆訊息：若選填欄位（時間、地點、感受、目標、參加者）為空或「未提供」，則不顯示該項目。
 * @param {object} params
 * @param {string} params.memberName
 * @param {string} params.date
 * @param {string|null|undefined} [params.time]
 * @param {string|null|undefined} [params.location]
 * @param {string|null|undefined} [params.feelings]
 * @param {string|null|undefined} [params.goals]
 * @param {string|null|undefined} [params.attendees]
 * @param {string} params.webUrl
 * @returns {string}
 */
function buildSeminarRegistrationReply({
  memberName,
  date,
  time,
  location,
  feelings,
  goals,
  attendees,
  webUrl
}) {
  const cleanTime = cleanSeminarOptionalField(time);
  const cleanLocation = cleanSeminarOptionalField(location);
  const cleanFeelings = cleanSeminarOptionalField(feelings);
  const cleanGoals = cleanSeminarOptionalField(goals);
  const cleanAttendees = cleanSeminarOptionalField(attendees);

  const lines = [
    `成員：${memberName}`,
    `日期：${date}${cleanTime ? " " + cleanTime : ""}`
  ];
  if (cleanLocation) lines.push(`地點：${cleanLocation}`);
  if (cleanFeelings) lines.push(`感受：${cleanFeelings}`);
  if (cleanGoals) lines.push(`目標：${cleanGoals}`);
  if (cleanAttendees) lines.push(`參加者：${cleanAttendees}`);

  return (
    "收到您的登記資訊！\n\n" +
    lines.join("\n") +
    "\n\n已為您成功同步至網站紀錄！\n🔗 點此查看網站紀錄：\n" +
    webUrl
  );
}

/**
 * 組合座談會登記成功之 LINE Flex Message 圖文卡：選填欄位為空或「未提供」時自動隱藏不顯示。
 * @param {object} params
 * @param {string} params.memberName
 * @param {string} params.date
 * @param {string|null|undefined} [params.time]
 * @param {string|null|undefined} [params.location]
 * @param {string|null|undefined} [params.feelings]
 * @param {string|null|undefined} [params.goals]
 * @param {string|null|undefined} [params.attendees]
 * @param {string} params.webUrl
 * @param {string|null|undefined} [params.usedModel]
 * @returns {object} LINE Flex Message 物件
 */
function buildSeminarRegistrationFlexMessage({
  memberName,
  date,
  time,
  location,
  feelings,
  goals,
  attendees,
  webUrl,
  usedModel
}) {
  const safeName = String(memberName || "").trim() || "未指定";
  const safeDate = String(date || "").trim() || "未指定";
  const cleanTime = cleanSeminarOptionalField(time);
  const cleanLocation = cleanSeminarOptionalField(location);
  const cleanFeelings = cleanSeminarOptionalField(feelings);
  const cleanGoals = cleanSeminarOptionalField(goals);
  const cleanAttendees = cleanSeminarOptionalField(attendees);
  const cleanModel = String(usedModel || "").trim();

  const makeInfoRow = (label, value) => ({
    type: "box",
    layout: "horizontal",
    spacing: "sm",
    contents: [
      { type: "text", text: label, size: "sm", color: "#64748B", flex: 2 },
      { type: "text", text: value, size: "sm", color: "#0F172A", weight: "bold", flex: 5, wrap: true }
    ]
  });

  const bodyContents = [
    makeInfoRow("日期", `${safeDate}${cleanTime ? " " + cleanTime : ""}`)
  ];
  if (cleanLocation) bodyContents.push(makeInfoRow("地點", cleanLocation));
  if (cleanAttendees) bodyContents.push(makeInfoRow("參加者", cleanAttendees));

  const detailBlocks = [];
  if (cleanFeelings) detailBlocks.push({ label: "當下感受", value: cleanFeelings });
  if (cleanGoals) detailBlocks.push({ label: "信仰目標", value: cleanGoals });

  if (detailBlocks.length > 0) {
    bodyContents.push({ type: "separator", margin: "md" });
    detailBlocks.forEach((blk) => {
      bodyContents.push({
        type: "box",
        layout: "vertical",
        spacing: "xs",
        margin: "md",
        contents: [
          { type: "text", text: blk.label, size: "xs", color: "#64748B", weight: "bold" },
          { type: "text", text: blk.value, size: "sm", color: "#1E293B", wrap: true }
        ]
      });
    });
  }

  if (cleanModel) {
    bodyContents.push({
      type: "text",
      text: `⚡ 運算模型：${cleanModel}`,
      size: "xxs",
      color: "#94A3B8",
      margin: "md",
      wrap: true
    });
  }

  return {
    type: "flex",
    altText: `🍑 座談會登記成功｜${safeName} (${safeDate})`.slice(0, 400),
    contents: {
      type: "bubble",
      size: "mega",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: "#0F766E",
        paddingAll: "18px",
        contents: [
          {
            type: "text",
            text: "🍑 桃子座談會｜登記成功",
            color: "#CCFBF1",
            size: "xs",
            weight: "bold"
          },
          {
            type: "text",
            text: `成員：${safeName}`,
            color: "#FFFFFF",
            size: "lg",
            weight: "bold",
            wrap: true,
            margin: "xs"
          }
        ]
      },
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        paddingAll: "18px",
        contents: bodyContents
      },
      footer: {
        type: "box",
        layout: "vertical",
        paddingAll: "14px",
        paddingTop: "0px",
        contents: [
          {
            type: "button",
            style: "primary",
            color: "#0F766E",
            height: "sm",
            action: {
              type: "uri",
              label: "🔗 查看網站紀錄",
              uri: webUrl
            }
          }
        ]
      }
    }
  };
}

module.exports = {
  normalizeToDbMemberName,
  resolveLineSpeakerName,
  normalizeSeminarNameField,
  cleanSeminarOptionalField,
  buildSeminarRegistrationReply,
  buildSeminarRegistrationFlexMessage
};
