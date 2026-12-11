/**
 * test_seed_exchange.js
 *
 * 單元測試：秀明種子交換會後端邏輯（電話正規化與比對、去敏 PII 防護、提供者驗證、
 * 集點卡與報到額度核發、離開掃碼領取防超額與原子扣庫存、官方序號生成、批次上傳、個人雙清單與權限控管）
 */

const assert = require("assert");
const { SEED_PHOTO_RECOGNIZE_CONFIG } = require("../geminiClient");
const {
  PROVIDE_COLLECTION_PATH,
  RECEIVE_COLLECTION_PATH,
  COUNTERS_DOC_PATH,
  MAX_SEED_PHOTO_BASE64_BYTES,
  normalizeTaiwanPhone,
  phonesMatch,
  maskPhone,
  stripPiiFields,
  sanitizeProviderPublicProfile,
  buildProvideRecord,
  computeQuotaGrant,
  validateClaimBatch,
  verifySeedProviderInDb,
  searchSeedProvidersInDb,
  grantParticipantQuotaInDb,
  confirmSeedClaimsInDb,
  getNextSeedSeqInDb,
  batchUploadSeedsInDb,
  getMySeedHistoryInDb,
  normalizeHarvestYearMonth,
  normalizeRegionFromPhoto,
  normalizeRecognizedSeedItem,
  createSeedExchangeEndpoints
} = require("../seedExchangeHandlers");

console.log("🧪 開始執行秀明種子交換會後端單元測試...\n");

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

/**
 * 輕量記憶體 Mock Firestore（支援 collection / subcollection / doc / where / limit / batch / runTransaction）
 */
function createMockDb(initialDocs = {}) {
  const store = new Map();
  for (const [path, data] of Object.entries(initialDocs)) {
    store.set(path, JSON.parse(JSON.stringify(data)));
  }

  function makeDocRef(fullPath) {
    const parts = fullPath.split("/");
    const id = parts[parts.length - 1];
    return {
      id,
      path: fullPath,
      async get() {
        const exists = store.has(fullPath);
        const val = exists ? JSON.parse(JSON.stringify(store.get(fullPath))) : undefined;
        return { id, exists, data: () => val };
      },
      async set(payload, opts = {}) {
        if (opts && opts.merge && store.has(fullPath)) {
          store.set(fullPath, { ...store.get(fullPath), ...JSON.parse(JSON.stringify(payload)) });
        } else {
          store.set(fullPath, JSON.parse(JSON.stringify(payload)));
        }
      },
      async update(patch) {
        if (!store.has(fullPath)) {
          throw new Error(`Document not found for update: ${fullPath}`);
        }
        store.set(fullPath, { ...store.get(fullPath), ...JSON.parse(JSON.stringify(patch)) });
      }
    };
  }

  function makeQuery(colPath, filters = [], maxLimit = null) {
    return {
      where(field, op, value) {
        return makeQuery(colPath, [...filters, { field, op, value }], maxLimit);
      },
      limit(n) {
        return makeQuery(colPath, filters, n);
      },
      doc(docId) {
        return makeDocRef(`${colPath}/${docId}`);
      },
      async get() {
        const prefix = `${colPath}/`;
        const docs = [];
        for (const [fullPath, data] of store.entries()) {
          if (!fullPath.startsWith(prefix)) continue;
          const rest = fullPath.slice(prefix.length);
          if (rest.includes("/")) continue; // 僅限直接子文件
          let match = true;
          for (const f of filters) {
            if (f.op === "==" && data[f.field] !== f.value) {
              match = false;
              break;
            }
          }
          if (match) {
            const snapData = JSON.parse(JSON.stringify(data));
            docs.push({ id: rest, exists: true, data: () => snapData });
          }
        }
        const sliced = maxLimit !== null ? docs.slice(0, maxLimit) : docs;
        return {
          empty: sliced.length === 0,
          size: sliced.length,
          docs: sliced,
          forEach(cb) {
            sliced.forEach(cb);
          }
        };
      }
    };
  }

  return {
    _store: store,
    collection(colPath) {
      return makeQuery(colPath);
    },
    doc(fullPath) {
      return makeDocRef(fullPath);
    },
    batch() {
      const ops = [];
      return {
        set(ref, data, opts) {
          ops.push({ type: "set", ref, data, opts });
        },
        update(ref, patch) {
          ops.push({ type: "update", ref, patch });
        },
        async commit() {
          for (const op of ops) {
            if (op.type === "set") await op.ref.set(op.data, op.opts);
            if (op.type === "update") await op.ref.update(op.patch);
          }
        }
      };
    },
    async runTransaction(fn) {
      const stagedWrites = [];
      const tx = {
        async get(ref) {
          return ref.get();
        },
        set(ref, data, opts) {
          stagedWrites.push({ type: "set", ref, data, opts });
        },
        update(ref, patch) {
          stagedWrites.push({ type: "update", ref, patch });
        }
      };
      const result = await fn(tx);
      for (const w of stagedWrites) {
        if (w.type === "set") await w.ref.set(w.data, w.opts);
        if (w.type === "update") await w.ref.update(w.patch);
      }
      return result;
    }
  };
}

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

async function runAllTests() {
  // 1. 電話正規化與比對
  await test("normalizeTaiwanPhone & phonesMatch: 支援破折號、+886、缺前導 0 與防短字串誤匹配", () => {
    assert.strictEqual(normalizeTaiwanPhone("0921-683-978"), "0921683978");
    assert.strictEqual(normalizeTaiwanPhone("+886 921-683-978"), "0921683978");
    assert.strictEqual(normalizeTaiwanPhone("921683978"), "0921683978");
    assert.strictEqual(phonesMatch("0921-683-978", "0921683978"), true);
    assert.strictEqual(phonesMatch("0997551363", "97551363"), true);
    assert.strictEqual(phonesMatch("097551363", "97551363"), true);
    assert.strictEqual(phonesMatch("0912345678", "0912345679"), false);
    assert.strictEqual(phonesMatch("123", "123"), false);
    assert.strictEqual(phonesMatch("", "0921683978"), false);
  });

  // 2. 去敏與遮蔽
  await test("maskPhone & sanitizeProviderPublicProfile: 嚴格遮蔽電話並剔除原始電話與 Email", () => {
    assert.strictEqual(maskPhone("0921-683-978"), "0921***978");
    const pub = sanitizeProviderPublicProfile("PRV-0002", {
      id: "PRV-0002",
      name: "吳庭伊",
      phone: "0921-683-978",
      email: "secret@example.com",
      farm: "基隆市自然農法田",
      regionCode: "TW01",
      regionName: "基隆市",
      district: "仁愛區",
      role: "秀明青年採種農友"
    });
    assert.strictEqual(pub.phoneMasked, "0921***978");
    assert.strictEqual("phone" in pub, false);
    assert.strictEqual("email" in pub, false);
    assert.strictEqual("address" in pub, false);

    const stripped = stripPiiFields({ name: "林農友", phone: "0911111111", email: "a@b.c", tel: "02", adress: "台北", address: "台北", claimantPhone: "09" });
    assert.deepStrictEqual(stripped, { name: "林農友" });
  });

  // 3. buildProvideRecord
  await test("buildProvideRecord: 非工作人員強制 pending_review，且公開集合零 PII", () => {
    const rec = buildProvideRecord({
      provider: "陳惠雯",
      cropName: "白杏菜",
      cropFamilyCode: "am",
      farmingMethodCode: "n",
      regionCode: "tw03",
      packages: 15,
      phone: "0912-345-678",
      email: "private@shumei.org",
      status: "archived_to_bank" // 一般使用者嘗試偽造狀態
    }, { uid: "uid_farmer_1", isStaff: false, nowIso: "2026-11-28T10:00:00.000Z" });

    assert.strictEqual(rec.provideDoc.status, "pending_review");
    assert.strictEqual(rec.catalogDoc.status, "pending_review");
    assert.strictEqual(rec.provideDoc.cropFamilyCode, "AM");
    assert.strictEqual(rec.provideDoc.farmingMethodCode, "N");
    assert.strictEqual(rec.provideDoc.regionCode, "TW03");
    assert.strictEqual("phone" in rec.provideDoc, false);
    assert.strictEqual("email" in rec.provideDoc, false);
    assert.strictEqual("phone" in rec.catalogDoc, false);
    assert.strictEqual("email" in rec.catalogDoc, false);
    // 僅 staff/owner 讀取之 vault 保留聯絡方式
    assert.strictEqual(rec.vaultDoc.phone, "0912-345-678");
  });

  await test("buildProvideRecord: 工作人員批次匯入允許直接設為 available 或 verified", () => {
    const rec = buildProvideRecord({
      provider: "主辦單位整理",
      seedName: "黑柿番茄",
      family: "SO",
      method: "S",
      region: "TW03",
      packages: 20,
      status: "verified"
    }, { uid: "farm_staff_01", isStaff: true, nowIso: "2026-11-28T10:00:00.000Z" });

    assert.strictEqual(rec.provideDoc.status, "verified");
    assert.strictEqual(rec.catalogDoc.status, "verified");
    assert.strictEqual(rec.provideDoc.remainingPackages, 20);
    assert.strictEqual(rec.provideDoc.claimedPackages, 0);
  });

  // 4. verifySeedProviderInDb
  await test("verifySeedProviderInDb: 姓名＋電話完全吻合回傳去敏檔案與 2025-12 統計，電話錯誤則不外洩任何資料", async () => {
    const db = createMockDb({
      "seed_providers_registry/PRV-0002": {
        id: "PRV-0002",
        name: "吳庭伊",
        phone: "0921-683-978",
        email: "wu@hidden.org",
        farm: "基隆市自然農法田",
        regionCode: "TW01",
        regionName: "基隆市",
        district: "仁愛區",
        role: "秀明青年採種農友"
      },
      "seed_exchange_members_2025_12/mem_1": {
        name: "吳庭伊",
        role: "種子提供與領取會員",
        provided_count: 5,
        provided_packages: 22,
        received_count: 4,
        received_packages: 4
      }
    });

    const okRes = await verifySeedProviderInDb(db, { name: "吳庭伊", phone: "0921683978" });
    assert.strictEqual(okRes.ok, true);
    assert.strictEqual(okRes.matched, true);
    assert.strictEqual(okRes.provider.id, "PRV-0002");
    assert.strictEqual(okRes.provider.phoneMasked, "0921***978");
    assert.strictEqual("phone" in okRes.provider, false);
    assert.strictEqual("email" in okRes.provider, false);
    assert.strictEqual(okRes.history2025.provided_packages, 22);

    const wrongPhoneRes = await verifySeedProviderInDb(db, { name: "吳庭伊", phone: "0900000000" });
    assert.strictEqual(wrongPhoneRes.ok, true);
    assert.strictEqual(wrongPhoneRes.matched, false);
    assert.strictEqual(wrongPhoneRes.provider, undefined);
  });

  // 5. searchSeedProvidersInDb (staff search)
  await test("searchSeedProvidersInDb: 支援姓名、PRV 編號、電話片段搜尋並附帶 2025-12 統計", async () => {
    const db = createMockDb({
      "seed_providers_registry/PRV-0001": { id: "PRV-0001", name: "黃瓊儀", phone: "97551363", farm: "新北田", regionCode: "TW03", regionName: "新北市" },
      "seed_providers_registry/PRV-0002": { id: "PRV-0002", name: "吳庭伊", phone: "0921-683-978", farm: "基隆田", regionCode: "TW01", regionName: "基隆市" }
    });

    const byId = await searchSeedProvidersInDb(db, { query: "PRV-0002" });
    assert.strictEqual(byId.results.length, 1);
    assert.strictEqual(byId.results[0].name, "吳庭伊");

    const byPhone = await searchSeedProvidersInDb(db, { query: "683978" });
    assert.strictEqual(byPhone.results.length, 1);
    assert.strictEqual(byPhone.results[0].id, "PRV-0002");
  });

  // 6. computeQuotaGrant & grantParticipantQuotaInDb (集點卡最高 5 點／5 包 + 提供者一換一不受 5 包上限)
  await test("grantParticipantQuotaInDb: 集點卡最高 5 點／5 包攔截 STAMP_CARD_LIMIT_EXCEEDED，提供者 1:1 不受 5 包上限", async () => {
    const db = createMockDb({
      "exchange_participants/uid_stamp_1": {
        name: "集點卡小美",
        phone: "0933111222",
        quota: 0,
        usedQuota: 0,
        selectedBags: [],
        claimedItems: [],
        status: "pending",
        entryType: "stamp_card",
        stampCardCode: "SC-2026-088",
        stampCardVerified: false
      },
      "exchange_participants/uid_provider_1": {
        name: "一換一提供農友",
        phone: "0911222333",
        quota: 0,
        usedQuota: 0,
        selectedBags: [],
        claimedItems: [],
        status: "pending",
        entryType: "provider"
      }
    });

    // (1) 集點卡點數超過 5 點 (stampPoints: 6) -> 400 STAMP_CARD_LIMIT_EXCEEDED
    await assert.rejects(
      async () => grantParticipantQuotaInDb(db, {
        participantId: "uid_stamp_1",
        mode: "set",
        quota: 5,
        entryType: "stamp_card",
        stampPoints: 6,
        stampCardVerified: true,
        staffUid: "farm_staff_01"
      }),
      (err) => err.statusCode === 400 && err.code === "STAMP_CARD_LIMIT_EXCEEDED"
    );

    // (2) 集點卡單次核額超過 5 包 (setQuota: 6) -> 400 STAMP_CARD_LIMIT_EXCEEDED
    await assert.rejects(
      async () => grantParticipantQuotaInDb(db, {
        participantId: "uid_stamp_1",
        setQuota: 6,
        entryType: "stamp_card",
        stampPoints: 5,
        verifyStampCard: true,
        staffUid: "farm_staff_01"
      }),
      (err) => err.statusCode === 400 && err.code === "STAMP_CARD_LIMIT_EXCEEDED"
    );

    // (3) 集點卡合法先核發 3 包（3 點）
    const res1 = await grantParticipantQuotaInDb(db, {
      participantId: "uid_stamp_1",
      mode: "set",
      quota: 3,
      entryType: "stamp_card",
      stampPoints: 3,
      stampCardVerified: true,
      staffUid: "farm_staff_01",
      nowIso: "2026-11-28T11:00:00.000Z"
    });
    assert.strictEqual(res1.ok, true);
    assert.strictEqual(res1.newQuota, 3);
    assert.strictEqual(res1.participant.stampPoints, 3);
    assert.strictEqual(res1.participant.status, "active");
    assert.strictEqual(res1.participant.stampCardVerified, true);

    // (4) 集點卡再加 3 包（累計 6 > 5）-> 400 STAMP_CARD_LIMIT_EXCEEDED
    await assert.rejects(
      async () => grantParticipantQuotaInDb(db, {
        participantId: "uid_stamp_1",
        addQuota: 3,
        verifyStampCard: true,
        staffName: "前台同工",
        staffUid: "farm_staff_01"
      }),
      (err) => err.statusCode === 400 && err.code === "STAMP_CARD_LIMIT_EXCEEDED"
    );

    // (5) 集點卡再補 2 包（累計 5 == 上限 5）-> 成功
    const res2 = await grantParticipantQuotaInDb(db, {
      participantId: "uid_stamp_1",
      addQuota: 2,
      stampPoints: 5,
      verifyStampCard: true,
      staffName: "前台同工",
      reason: "補齊集點卡至 5 點",
      staffUid: "farm_staff_01"
    });
    assert.strictEqual(res2.newQuota, 5);
    assert.strictEqual(res2.participant.stampPoints, 5);
    assert.strictEqual(res2.participant.quotaLogs.length, 2);
    assert.strictEqual(res2.participant.quotaLogs[1].by, "前台同工");

    // (6) 若此人同時又帶 8 包自留種作為提供者（1:1 規則），額度加 8 -> 總額度 13 包不受集點卡 5 包限制
    const res3 = await grantParticipantQuotaInDb(db, {
      participantId: "uid_stamp_1",
      addQuota: 8,
      entryType: "provider",
      reason: "額外提供 8 包種子（一換一）",
      staffUid: "farm_staff_01"
    });
    assert.strictEqual(res3.newQuota, 13);

    // (7) 混合身分後若試圖再以集點卡加碼 1 包（集點卡部分 5 + 1 = 6 > 5）-> 仍須攔截 400 STAMP_CARD_LIMIT_EXCEEDED
    await assert.rejects(
      async () => grantParticipantQuotaInDb(db, {
        participantId: "uid_stamp_1",
        addQuota: 1,
        verifyStampCard: true,
        staffUid: "farm_staff_01"
      }),
      (err) => err.statusCode === 400 && err.code === "STAMP_CARD_LIMIT_EXCEEDED"
    );

    // (8) 純提供者帶 12 包種子（一換一）-> 直接核給 12 包不受 5 包限制
    const resProv = await grantParticipantQuotaInDb(db, {
      participantId: "uid_provider_1",
      setQuota: 12,
      entryType: "provider",
      reason: "提供 12 包自留種一換一",
      staffUid: "farm_staff_01"
    });
    assert.strictEqual(resProv.newQuota, 12);
    assert.strictEqual(resProv.participant.status, "active");

    // (9) 測試不可小於已用額度
    assert.throws(() => {
      computeQuotaGrant({ quota: 5, usedQuota: 4, status: "active" }, { mode: "set", quota: 3 });
    }, /不可小於已使用額度/);
  });

  // 7. validateClaimBatch & confirmSeedClaimsInDb (防超額、防超賣、原子扣帳與出關核銷)
  await test("confirmSeedClaimsInDb: 超額請求回傳 409 OVER_QUOTA 且完全不更動庫存與額度", async () => {
    const db = createMockDb({
      "exchange_participants/uid_u1": {
        name: "王小明",
        uid: "uid_u1",
        quota: 3,
        usedQuota: 1,
        selectedBags: ["SEED-001"],
        claimedItems: [{ seedId: "s0", quantity: 1 }],
        status: "active"
      },
      [`${PROVIDE_COLLECTION_PATH}/seed_A`]: {
        documentId: "seed_A",
        provider: "陳惠雯",
        cropName: "白杏菜",
        seedCode: "AM-AM-N-TW03-2312-0640",
        numberOfPackages: 10,
        remainingPackages: 5,
        claimedPackages: 5,
        status: "available"
      }
    });

    await assert.rejects(
      async () => confirmSeedClaimsInDb(db, {
        participantId: "uid_u1",
        items: [{ seedId: "seed_A", quantity: 3 }], // 剩餘額度僅 2，請求 3 -> OVER_QUOTA
        actorUid: "uid_u1",
        isStaff: false
      }),
      (err) => err.statusCode === 409 && err.code === "OVER_QUOTA"
    );

    // 確認庫存未被誤扣
    const seedSnap = await db.collection(PROVIDE_COLLECTION_PATH).doc("seed_A").get();
    assert.strictEqual(seedSnap.data().remainingPackages, 5);
  });

  await test("confirmSeedClaimsInDb: 合法多包領取原子扣減 Provide + seed_temp_catalog、寫入無 PII Receive 並支援核銷出關", async () => {
    const db = createMockDb({
      "exchange_participants/uid_u2": {
        name: "林農友",
        phone: "0988777666",
        uid: "uid_u2",
        quota: 4,
        usedQuota: 0,
        selectedBags: [],
        claimedItems: [],
        status: "active"
      },
      [`${PROVIDE_COLLECTION_PATH}/seed_B`]: {
        documentId: "seed_B",
        provider: "陳惠雯",
        cropName: "綠茄",
        seedCode: "SO-GRE-N-TW03-2112-0639",
        tempCode: "TMP-2611-002",
        numberOfPackages: 3,
        remainingPackages: 2,
        claimedPackages: 1,
        status: "available"
      },
      "seed_temp_catalog/seed_B": {
        id: "seed_B",
        seedName: "綠茄",
        tempCode: "TMP-2611-002",
        packages: 3,
        remainingPackages: 2,
        claimedPackages: 1,
        providerAlias: "陳惠雯",
        status: "available"
      }
    });

    const res = await confirmSeedClaimsInDb(db, {
      participantId: "uid_u2",
      items: [{ seedId: "seed_B", quantity: 2 }],
      finalizeExit: true,
      actorUid: "uid_u2",
      isStaff: false,
      nowIso: "2026-11-28T12:00:00.000Z"
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.usedQuota, 2);
    assert.strictEqual(res.remainingQuota, 2);
    assert.strictEqual(res.status, "completed");
    assert.strictEqual(res.claims.length, 1);
    assert.strictEqual("phone" in res.claims[0], false);
    assert.strictEqual("claimantPhone" in res.claims[0], false);

    // 驗證 Provide 與 seed_temp_catalog 庫存歸零並自動切換為 fully_exchanged
    const provAfter = (await db.collection(PROVIDE_COLLECTION_PATH).doc("seed_B").get()).data();
    assert.strictEqual(provAfter.remainingPackages, 0);
    assert.strictEqual(provAfter.claimedPackages, 3);
    assert.strictEqual(provAfter.status, "fully_exchanged");

    const catAfter = (await db.collection("seed_temp_catalog").doc("seed_B").get()).data();
    assert.strictEqual(catAfter.remainingPackages, 0);
    assert.strictEqual(catAfter.status, "fully_exchanged");

    // 驗證 Receive 子集合已寫入
    const rcvSnap = await db.collection(RECEIVE_COLLECTION_PATH).get();
    assert.strictEqual(rcvSnap.size, 1);
    assert.strictEqual(rcvSnap.docs[0].data().claimantName, "林農友");
    assert.strictEqual(rcvSnap.docs[0].data().claimQuantity, 2);
  });

  // 8. getNextSeedSeqInDb
  await test("getNextSeedSeqInDb: 原子遞增官方 4 碼與暫存 3 碼序號", async () => {
    const db = createMockDb();
    const s1 = await getNextSeedSeqInDb(db, { scope: "temp", prefix: "TMP-2611" });
    const s2 = await getNextSeedSeqInDb(db, { scope: "temp", prefix: "TMP-2611" });
    const o1 = await getNextSeedSeqInDb(db, { scope: "official", prefix: "2611" });

    assert.strictEqual(s1.seq, 1);
    assert.strictEqual(s1.padded, "001");
    assert.strictEqual(s2.seq, 2);
    assert.strictEqual(s2.padded, "002");
    assert.strictEqual(o1.seq, 1);
    assert.strictEqual(o1.padded, "0001");
    assert.strictEqual((await db.doc(COUNTERS_DOC_PATH).get()).data().temp_TMP_2611 === undefined, true);
  });

  // 9. batchUploadSeedsInDb
  await test("batchUploadSeedsInDb: 批次上傳同步寫入 Provide + seed_temp_catalog + seed_temp_vault 且確保公開集合無 PII", async () => {
    const db = createMockDb();
    const res = await batchUploadSeedsInDb(db, {
      uid: "farm_staff_01",
      isStaff: true,
      eventSession: "2026-11",
      items: [
        { provider: "陳惠雯", cropName: "白杏菜", cropFamilyCode: "AM", regionCode: "TW03", packages: 10, phone: "0911222333", status: "available" },
        { provider: "洪瑋均", cropName: "黑豆", cropFamilyCode: "FA", regionCode: "TW10", packages: 8, email: "x@y.z", status: "verified" }
      ]
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.uploadedCount, 2);
    assert.strictEqual(res.totalPackages, 18);

    const provSnap = await db.collection(PROVIDE_COLLECTION_PATH).get();
    const catSnap = await db.collection("seed_temp_catalog").get();
    const vaultSnap = await db.collection("seed_temp_vault").get();
    assert.strictEqual(provSnap.size, 2);
    assert.strictEqual(catSnap.size, 2);
    assert.strictEqual(vaultSnap.size, 2);

    provSnap.docs.forEach((d) => {
      assert.strictEqual("phone" in d.data(), false);
      assert.strictEqual("email" in d.data(), false);
    });
    catSnap.docs.forEach((d) => {
      assert.strictEqual("phone" in d.data(), false);
      assert.strictEqual("email" in d.data(), false);
    });
  });

  // 10. getMySeedHistoryInDb (2025-12 歷史 vs 本次雙清單分離)
  await test("getMySeedHistoryInDb: 正確合併並區分 2025-12 歷史備份與本次即時提供／領取雙清單", async () => {
    const db = createMockDb({
      "exchange_participants/uid_songen": {
        name: "蔡松恩",
        uid: "uid_songen",
        quota: 5,
        usedQuota: 1,
        status: "active"
      },
      "seed_exchange_members_2025_12/mem_songen": {
        name: "蔡松恩",
        role: "種子提供與領取會員",
        provided_count: 2,
        provided_packages: 10,
        received_count: 1,
        received_packages: 1
      },
      [`${PROVIDE_COLLECTION_PATH}/D25OLD001`]: {
        documentId: "D25OLD001",
        provider: "蔡松恩",
        cropName: "歷史黑豆",
        numberOfPackages: 5,
        date: "2025-12-06T02:00:00.000Z",
        source: "backup_2025_12"
      },
      [`${PROVIDE_COLLECTION_PATH}/LIVE2026_1`]: {
        documentId: "LIVE2026_1",
        provider: "蔡松恩",
        uid: "uid_songen",
        cropName: "2026 自留玉米",
        numberOfPackages: 6,
        date: "2026-11-28T03:00:00.000Z",
        eventSession: "2026-11"
      },
      [`${RECEIVE_COLLECTION_PATH}/D25C6A03317NT`]: {
        transactionId: "D25C6A03317NT",
        claimantName: "蔡松恩",
        claimantUid: "GZvuUgHH8eeSG84sS4iO54rAzlt2", // 舊站 UID 不同
        claimQuantity: 1,
        claimDate: "2025-12-06T02:03:31.236Z",
        seedProvider: "洪素誼",
        source: "backup_2025_12"
      },
      [`${RECEIVE_COLLECTION_PATH}/RCV2026_1`]: {
        transactionId: "RCV2026_1",
        claimantName: "蔡松恩",
        claimantUid: "uid_songen",
        uid: "uid_songen",
        claimQuantity: 1,
        claimDate: "2026-11-28T05:00:00.000Z",
        seedName: "綠茄",
        eventSession: "2026-11"
      }
    });

    const hist = await getMySeedHistoryInDb(db, { uid: "uid_songen", isStaff: false });
    assert.strictEqual(hist.ok, true);
    assert.strictEqual(hist.name, "蔡松恩");
    assert.strictEqual(hist.member2025.provided_packages, 10);
    assert.strictEqual(hist.history2025Summary.provided_packages, 10);
    assert.strictEqual(Array.isArray(hist.provided), true);
    assert.strictEqual(Array.isArray(hist.received), true);
    assert.strictEqual(hist.provided.length, 2);
    assert.strictEqual(hist.received.length, 2);
    assert.strictEqual(hist.providedBySession.current.length, 1);
    assert.strictEqual(hist.providedBySession.history2025.length, 1);
    assert.strictEqual(hist.receivedBySession.current.length, 1);
    assert.strictEqual(hist.receivedBySession.history2025.length, 1);
  });

  // 11. HTTP 端點權限檢查（非 farmStaff 禁止呼叫 searchSeedProviders 與 grantParticipantQuota）
  await test("createSeedExchangeEndpoints: 嚴格驗證 Bearer Token 與 farmStaff 權限，阻擋未授權存取", async () => {
    const db = createMockDb({
      "seed_providers_registry/PRV-0001": { id: "PRV-0001", name: "黃瓊儀", phone: "97551363" }
    });
    const mockAuth = {
      async verifyIdToken(token) {
        if (token === "regular_token") return { uid: "user_1" };
        if (token === "staff_token") return { uid: "staff_1", farmStaff: true };
        throw new Error("Invalid token");
      }
    };
    const fakeOnRequest = (_opts, handler) => handler;
    const silentLogger = { error() {}, warn() {}, info() {} };
    const endpoints = createSeedExchangeEndpoints({
      db,
      onRequest: fakeOnRequest,
      logger: silentLogger,
      authInstance: mockAuth
    });

    // 未帶 token -> 401
    const res401 = createMockRes();
    await endpoints.searchSeedProviders({ method: "POST", headers: {}, body: { query: "黃" } }, res401);
    assert.strictEqual(res401.statusCode, 401);

    // 一般登入者（非 farmStaff）-> 403
    const res403 = createMockRes();
    await endpoints.searchSeedProviders(
      { method: "POST", headers: { authorization: "Bearer regular_token" }, body: { query: "黃" } },
      res403
    );
    assert.strictEqual(res403.statusCode, 403);

    const resGrant403 = createMockRes();
    await endpoints.grantParticipantQuota(
      { method: "POST", headers: { authorization: "Bearer regular_token" }, body: { participantId: "u1", quota: 10 } },
      resGrant403
    );
    assert.strictEqual(resGrant403.statusCode, 403);

    // farmStaff -> 200
    const res200 = createMockRes();
    await endpoints.searchSeedProviders(
      { method: "POST", headers: { authorization: "Bearer staff_token" }, body: { query: "黃瓊儀" } },
      res200
    );
    assert.strictEqual(res200.statusCode, 200);
    assert.strictEqual(res200.body.results.length, 1);

    // farmStaff 呼叫 grantParticipantQuota 集點卡超過 5 包 -> HTTP 400 + code: STAMP_CARD_LIMIT_EXCEEDED
    await db.collection("exchange_participants").doc("u_stamp_http").set({
      name: "集點卡HTTP測試",
      quota: 0,
      usedQuota: 0,
      status: "pending",
      entryType: "stamp_card"
    });
    const resStamp400 = createMockRes();
    await endpoints.grantParticipantQuota(
      {
        method: "POST",
        headers: { authorization: "Bearer staff_token" },
        body: { participantId: "u_stamp_http", setQuota: 6, entryType: "stamp_card", stampPoints: 6, verifyStampCard: true }
      },
      resStamp400
    );
    assert.strictEqual(resStamp400.statusCode, 400);
    assert.strictEqual(resStamp400.body.ok, false);
    assert.strictEqual(resStamp400.body.code, "STAMP_CARD_LIMIT_EXCEEDED");
    assert.strictEqual(/最高\s*5\s*點/.test(resStamp400.body.error), true);
  });

  // 12. validateClaimBatch 邊界測試
  await test("validateClaimBatch: 攔截 pending、completed、空陣列與無效數量", () => {
    assert.strictEqual(validateClaimBatch({ status: "pending", quota: 5 }, [{ seedId: "a", quantity: 1 }]).code, "NOT_ACTIVE");
    assert.strictEqual(validateClaimBatch({ status: "completed", quota: 5 }, [{ seedId: "a", quantity: 1 }]).code, "ALREADY_COMPLETED");
    assert.strictEqual(validateClaimBatch({ status: "active", quota: 5 }, []).code, "EMPTY_ITEMS");
    assert.strictEqual(validateClaimBatch({ status: "active", quota: 5 }, [{ seedId: "a", quantity: 0 }]).code, "INVALID_QUANTITY");
  });

  // 13. 與 scripts/import_seed_backup_2025_12.js 實際欄位（camelCase + isHistorical + phoneDigits）完全相容
  await test("import_seed_backup_2025_12.js schema compatibility: 支援 camelCase 會員統計、phoneDigits 與 isHistorical", async () => {
    const db = createMockDb({
      "seed_providers_registry/PRV-0001": {
        id: "PRV-0001",
        name: "黃瓊儀",
        phone: "97551363",
        phoneDigits: "97551363",
        farm: "新北市自然農法田",
        regionCode: "TW03",
        regionName: "新北市",
        containsPII: true,
        accessLevel: "farmStaffOnly"
      },
      "seed_exchange_members_2025_12/legacy_provider_abc": {
        memberDocId: "legacy_provider_abc",
        name: "黃瓊儀",
        nameLower: "黃瓊儀",
        uid: "",
        hasOfficialUid: false,
        role: "種子提供者",
        providedCount: 3,
        providedPackages: 18,
        receivedCount: 0,
        receivedPackages: 0,
        firstActive: "2025-12-06T02:00:00.000Z",
        lastActive: "2025-12-06T05:00:00.000Z",
        eventTag: "2025-12",
        eventSession: "2025-12",
        isHistorical: true
      },
      [`${PROVIDE_COLLECTION_PATH}/D25HIST999`]: {
        documentId: "D25HIST999",
        provider: "黃瓊儀",
        numberOfPackages: 6,
        date: "2025-12-06T02:00:00.000Z",
        eventTag: "2025-12",
        isHistorical: true,
        sourceSystem: "naturalagriculture-d1819"
      }
    });

    const vRes = await verifySeedProviderInDb(db, { name: "黃瓊儀", phone: "0997551363" });
    assert.strictEqual(vRes.matched, true);
    assert.strictEqual(vRes.history2025.providedCount, 3);
    assert.strictEqual(vRes.history2025.providedPackages, 18);
    assert.strictEqual(vRes.history2025.provided_packages, 18);

    const hRes = await getMySeedHistoryInDb(db, { uid: "staff_1", targetName: "黃瓊儀", isStaff: true });
    assert.strictEqual(hRes.providedBySession.history2025.length, 1);
    assert.strictEqual(hRes.providedBySession.current.length, 0);
    assert.strictEqual(hRes.provided.length, 1);
  });

  // 14. 同批重複 seedId：防超賣攔截與累計扣減僅單次 tx.update
  await test("confirmSeedClaimsInDb: 同批重複 seedId 正確累計扣減庫存且單文件僅更新一次，庫存不足立即攔截 OUT_OF_STOCK", async () => {
    const db = createMockDb({
      "exchange_participants/uid_dup": {
        name: "重複掃碼測試農友",
        uid: "uid_dup",
        quota: 10,
        usedQuota: 0,
        selectedBags: [],
        claimedItems: [],
        status: "active"
      },
      [`${PROVIDE_COLLECTION_PATH}/seed_dup`]: {
        documentId: "seed_dup",
        provider: "陳惠雯",
        cropName: "決明子",
        seedCode: "FA-CAS-N-TW03-2410-0637",
        numberOfPackages: 3,
        remainingPackages: 3,
        claimedPackages: 0,
        status: "available"
      },
      "seed_temp_catalog/seed_dup": {
        id: "seed_dup",
        seedName: "決明子",
        tempCode: "TMP-2611-010",
        packages: 3,
        remainingPackages: 3,
        claimedPackages: 0,
        providerAlias: "陳惠雯",
        status: "available"
      }
    });

    // (A) 累計請求 4 包 > 庫存 3 包（拆成兩筆 2 + 2），必須拋出 409 OUT_OF_STOCK 且零副作用
    await assert.rejects(
      async () => confirmSeedClaimsInDb(db, {
        participantId: "uid_dup",
        items: [
          { seedId: "seed_dup", quantity: 2 },
          { seedId: "seed_dup", quantity: 2 }
        ],
        actorUid: "uid_dup",
        isStaff: false
      }),
      (err) => err.statusCode === 409 && err.code === "OUT_OF_STOCK"
    );

    // 確認失敗交易未更動庫存或額度
    assert.strictEqual((await db.collection(PROVIDE_COLLECTION_PATH).doc("seed_dup").get()).data().remainingPackages, 3);
    assert.strictEqual((await db.collection("seed_temp_catalog").doc("seed_dup").get()).data().remainingPackages, 3);
    assert.strictEqual((await db.collection("exchange_participants").doc("uid_dup").get()).data().usedQuota, 0);

    // (B) 累計請求 3 包 == 庫存 3 包（拆成兩筆 1 + 2），追蹤每個文件 tx.update 次數必須為 1
    const updateCounts = {};
    const origRunTx = db.runTransaction.bind(db);
    db.runTransaction = async (fn) => origRunTx(async (tx) => {
      const origUpdate = tx.update.bind(tx);
      tx.update = (ref, patch) => {
        updateCounts[ref.path] = (updateCounts[ref.path] || 0) + 1;
        return origUpdate(ref, patch);
      };
      return fn(tx);
    });

    const okRes = await confirmSeedClaimsInDb(db, {
      participantId: "uid_dup",
      items: [
        { seedId: "seed_dup", quantity: 1 },
        { seedId: "seed_dup", quantity: 2 }
      ],
      finalizeExit: false,
      actorUid: "uid_dup",
      isStaff: false
    });

    assert.strictEqual(okRes.ok, true);
    assert.strictEqual(okRes.usedQuota, 3);
    assert.strictEqual(okRes.remainingQuota, 7);
    assert.strictEqual(okRes.claims.length, 2);

    const provAfter = (await db.collection(PROVIDE_COLLECTION_PATH).doc("seed_dup").get()).data();
    const catAfter = (await db.collection("seed_temp_catalog").doc("seed_dup").get()).data();
    assert.strictEqual(provAfter.remainingPackages, 0);
    assert.strictEqual(provAfter.claimedPackages, 3);
    assert.strictEqual(provAfter.status, "fully_exchanged");
    assert.strictEqual(catAfter.remainingPackages, 0);
    assert.strictEqual(catAfter.claimedPackages, 3);
    assert.strictEqual(catAfter.status, "fully_exchanged");

    // 確保同批重複 seedId 對 Provide 與 seed_temp_catalog 各僅執行 1 次 tx.update
    assert.strictEqual(updateCounts[`${PROVIDE_COLLECTION_PATH}/seed_dup`], 1);
    assert.strictEqual(updateCounts["seed_temp_catalog/seed_dup"], 1);
  });

  // 15. SEED_PHOTO_RECOGNIZE_CONFIG 結構化輸出 Schema 驗證
  await test("SEED_PHOTO_RECOGNIZE_CONFIG: 符合 Interactions API JSON Schema 規範（無 OpenAPI nullable、全小寫 type）", () => {
    assert.strictEqual(SEED_PHOTO_RECOGNIZE_CONFIG.thinkingLevel, "low");
    assert.strictEqual(SEED_PHOTO_RECOGNIZE_CONFIG.temperature, 0);
    assert.strictEqual(SEED_PHOTO_RECOGNIZE_CONFIG.responseFormat.type, "text");
    assert.strictEqual(SEED_PHOTO_RECOGNIZE_CONFIG.responseFormat.mime_type, "application/json");
    const rootSchema = SEED_PHOTO_RECOGNIZE_CONFIG.responseFormat.schema;
    assert.strictEqual(rootSchema.type, "object");
    assert.deepStrictEqual(rootSchema.required, ["isSeedPhoto", "items"]);
    const itemProps = rootSchema.properties.items.items.properties;
    for (const k of [
      "cropName", "subVariety", "cropFamilyCode", "varietyCode", "farmingMethodCode",
      "harvestDate", "generation", "regionCode", "regionName", "providerName",
      "packages", "grams", "notes", "confidence", "unclearFields"
    ]) {
      assert.ok(itemProps[k], `Missing schema property: ${k}`);
    }
    const checkNoLegacy = (node) => {
      if (!node || typeof node !== "object") return;
      assert.strictEqual(Object.prototype.hasOwnProperty.call(node, "nullable"), false);
      if (typeof node.type === "string") assert.strictEqual(node.type, node.type.toLowerCase());
      if (Array.isArray(node.type)) node.type.forEach((t) => assert.strictEqual(t, t.toLowerCase()));
      Object.values(node).forEach((v) => { if (v && typeof v === "object") checkNoLegacy(v); });
    };
    checkNoLegacy(rootSchema);
  });

  // 16. 民國年、臺->台與正規化單測
  await test("normalizeHarvestYearMonth / normalizeRegionFromPhoto / normalizeRecognizedSeedItem: 民國年轉西元、臺轉台去括號與非法代碼清洗", () => {
    assert.strictEqual(normalizeHarvestYearMonth("114年12月"), "2025-12");
    assert.strictEqual(normalizeHarvestYearMonth("民國115年5月"), "2026-05");
    assert.strictEqual(normalizeHarvestYearMonth("115/5"), "2026-05");
    assert.strictEqual(normalizeHarvestYearMonth("令和7年10月"), "2025-10");
    assert.strictEqual(normalizeHarvestYearMonth("2025.09.12"), "2025-09");

    assert.deepStrictEqual(normalizeRegionFromPhoto("", "臺中市（清水區）"), { regionCode: "TW08", regionName: "台中市" });
    assert.deepStrictEqual(normalizeRegionFromPhoto("", "臺南後壁"), { regionCode: "TW14", regionName: "台南市" });
    assert.deepStrictEqual(normalizeRegionFromPhoto("tw19", "臺東縣"), { regionCode: "TW19", regionName: "台東縣" });

    const norm = normalizeRecognizedSeedItem({
      cropName: "臺南3號黑豆",
      cropFamilyCode: "INVALID",
      farmingMethodCode: "秀明自然農法",
      harvestDate: "114年11月",
      generation: "F4",
      regionName: "臺中市(北屯)",
      packages: 0,
      grams: -5
    });
    assert.strictEqual(norm.cropName, "台南3號黑豆");
    assert.strictEqual(norm.cropFamilyCode, "ZZ");
    assert.strictEqual(norm.farmingMethodCode, "S");
    assert.strictEqual(norm.harvestDate, "2025-11");
    assert.strictEqual(norm.generation, 4);
    assert.strictEqual(norm.regionCode, "TW08");
    assert.strictEqual(norm.regionName, "台中市");
    assert.strictEqual(norm.packages, 1);
    assert.strictEqual(norm.grams, 0);
  });

  // 17. recognizeSeedPhoto HTTP 端點安全防護（401 未登入、400 不支援格式、413 過大圖）與 mock Gemini 單包／多包辨識
  await test("recognizeSeedPhoto: 攔截 401/400/413 並以 mock Gemini 正確辨識單包與多包手寫種子標籤", async () => {
    const db = createMockDb();
    const mockAuth = {
      async verifyIdToken(token) {
        if (token === "anon_token") return { uid: "anon_u1", firebase: { sign_in_provider: "anonymous" } };
        if (token === "staff_token") return { uid: "staff_1", farmStaff: true };
        throw new Error("Invalid ID token");
      }
    };

    const recordedAiReqs = [];
    let nextAiPayload = null;
    const mockAiClient = {
      interactions: {
        async create(reqBody) {
          recordedAiReqs.push(reqBody);
          return { output_text: JSON.stringify(nextAiPayload) };
        }
      }
    };

    const fakeOnRequest = (_opts, handler) => handler;
    const silentLogger = { error() {}, warn() {}, info() {} };
    const endpoints = createSeedExchangeEndpoints({
      db,
      onRequest: fakeOnRequest,
      logger: silentLogger,
      authInstance: mockAuth,
      aiClient: mockAiClient
    });

    // (1) 未帶 Bearer Token -> 401
    const resNoAuth = createMockRes();
    await endpoints.recognizeSeedPhoto(
      { method: "POST", headers: {}, body: { imageBase64: "AAAA", mimeType: "image/jpeg" } },
      resNoAuth
    );
    assert.strictEqual(resNoAuth.statusCode, 401);
    assert.strictEqual(resNoAuth.body.code, "UNAUTHORIZED");

    // (2) 無效 Token -> 401
    const resBadAuth = createMockRes();
    await endpoints.recognizeSeedPhoto(
      { method: "POST", headers: { authorization: "Bearer bad_token" }, body: { imageBase64: "AAAA", mimeType: "image/jpeg" } },
      resBadAuth
    );
    assert.strictEqual(resBadAuth.statusCode, 401);

    // (3) 不支援 mimeType (image/gif) -> 400
    const resBadMime = createMockRes();
    await endpoints.recognizeSeedPhoto(
      { method: "POST", headers: { authorization: "Bearer anon_token" }, body: { imageBase64: "R0lGODlh", mimeType: "image/gif" } },
      resBadMime
    );
    assert.strictEqual(resBadMime.statusCode, 400);
    assert.strictEqual(resBadMime.body.code, "UNSUPPORTED_MIME_TYPE");

    // (4) Base64 超過 6MB -> 413（且不應呼叫 Gemini）
    const oversized = "A".repeat(MAX_SEED_PHOTO_BASE64_BYTES + 10);
    const resTooBig = createMockRes();
    await endpoints.recognizeSeedPhoto(
      { method: "POST", headers: { authorization: "Bearer anon_token" }, body: { imageBase64: oversized, mimeType: "image/jpeg" } },
      resTooBig
    );
    assert.strictEqual(resTooBig.statusCode, 413);
    assert.strictEqual(resTooBig.body.code, "IMAGE_TOO_LARGE");
    assert.strictEqual(recordedAiReqs.length, 0);

    // (5) 匿名登入單包辨識（含民國年 115/5 + 臺北轉台北 + data URI 前綴自動剝離）
    nextAiPayload = {
      isSeedPhoto: true,
      summary: "辨識到 1 包黑柿番茄自留種",
      items: [
        {
          cropName: "黑柿番茄",
          subVariety: "在來黑柿",
          cropFamilyCode: "SO",
          varietyCode: "TM",
          farmingMethodCode: "秀明",
          harvestDate: "115年5月",
          generation: "第5代",
          regionCode: "",
          regionName: "臺北市(北投區)",
          providerName: "陳農友",
          packages: 4,
          grams: 20,
          notes: "耐梅雨",
          confidence: 0.94,
          unclearFields: []
        }
      ]
    };
    const resSingle = createMockRes();
    await endpoints.recognizeSeedPhoto(
      {
        method: "POST",
        headers: { authorization: "Bearer anon_token" },
        body: { imageBase64: "data:image/jpeg;base64,/9j/4AAQSkZJRg==", mimeType: "image/jpeg" }
      },
      resSingle
    );
    assert.strictEqual(resSingle.statusCode, 200);
    assert.strictEqual(resSingle.body.ok, true);
    assert.strictEqual(resSingle.body.isSeedPhoto, true);
    assert.strictEqual(resSingle.body.usedModel, "gemini-4-hydrogen");
    assert.strictEqual(resSingle.body.items.length, 1);
    assert.strictEqual(resSingle.body.items[0].cropFamilyCode, "SO");
    assert.strictEqual(resSingle.body.items[0].farmingMethodCode, "S");
    assert.strictEqual(resSingle.body.items[0].harvestDate, "2026-05");
    assert.strictEqual(resSingle.body.items[0].generation, 5);
    assert.strictEqual(resSingle.body.items[0].regionCode, "TW02");
    assert.strictEqual(resSingle.body.items[0].regionName, "台北市");
    assert.strictEqual(resSingle.body.items[0].packages, 4);
    assert.strictEqual(resSingle.body.items[0].grams, 20);
    // 確認傳給 Interactions API v1 的多模態圖片輸入必包裝為 UserInputStep 格式
    assert.strictEqual(Array.isArray(recordedAiReqs[0].input), true);
    assert.strictEqual(recordedAiReqs[0].input.length, 1);
    assert.strictEqual(recordedAiReqs[0].input[0].type, "user_input");
    assert.strictEqual(Array.isArray(recordedAiReqs[0].input[0].content), true);
    assert.strictEqual(recordedAiReqs[0].input[0].content[0].type, "text");
    assert.strictEqual(recordedAiReqs[0].input[0].content[1].type, "image");
    assert.strictEqual(recordedAiReqs[0].input[0].content[1].data, "/9j/4AAQSkZJRg==");
    assert.strictEqual(recordedAiReqs[0].input[0].content[1].mime_type, "image/jpeg");

    // (6) 工作人員多包照片辨識（一張圖含 2 包不同作物 + 民國 114 年 + 臺東轉台東 + 有機）
    nextAiPayload = {
      isSeedPhoto: true,
      summary: "照片內含 2 包種子",
      items: [
        {
          cropName: "白杏菜",
          subVariety: "",
          cropFamilyCode: "am",
          varietyCode: "am",
          farmingMethodCode: "自然農法",
          harvestDate: "114/12",
          generation: 3,
          regionCode: "TW03",
          regionName: "新北市",
          providerName: "陳惠雯",
          packages: 6,
          grams: 30,
          notes: "",
          confidence: 0.91,
          unclearFields: []
        },
        {
          cropName: "高雄139水稻",
          subVariety: "在來系",
          cropFamilyCode: "PO",
          varietyCode: "K39",
          farmingMethodCode: "有機栽培",
          harvestDate: "民國114年10月",
          generation: "F8",
          regionCode: "",
          regionName: "臺東縣（池上）",
          providerName: "王農友",
          packages: 10,
          grams: null,
          notes: "日照田區",
          confidence: 0.86,
          unclearFields: ["grams"]
        }
      ]
    };
    const resMulti = createMockRes();
    await endpoints.recognizeSeedPhoto(
      {
        method: "POST",
        headers: { authorization: "Bearer staff_token" },
        body: { imageBase64: "iVBORw0KGgo=", mimeType: "image/png" }
      },
      resMulti
    );
    assert.strictEqual(resMulti.statusCode, 200);
    assert.strictEqual(resMulti.body.items.length, 2);
    assert.strictEqual(resMulti.body.items[0].cropFamilyCode, "AM");
    assert.strictEqual(resMulti.body.items[0].farmingMethodCode, "N");
    assert.strictEqual(resMulti.body.items[0].harvestDate, "2025-12");
    assert.strictEqual(resMulti.body.items[1].farmingMethodCode, "O");
    assert.strictEqual(resMulti.body.items[1].harvestDate, "2025-10");
    assert.strictEqual(resMulti.body.items[1].generation, 8);
    assert.strictEqual(resMulti.body.items[1].regionCode, "TW19");
    assert.strictEqual(resMulti.body.items[1].regionName, "台東縣");
    assert.strictEqual(resMulti.body.items[1].grams, 0);
    assert.deepStrictEqual(resMulti.body.items[1].unclearFields, ["grams"]);

    // (7) 上游 Gemini 發生技術異常時不洩漏原始 API 錯誤字串，回傳友善中文訊息
    const failingAiClient = {
      interactions: {
        async create() {
          throw Object.assign(new Error("400 internal v1 schema trace detail"), { status: 400 });
        }
      }
    };
    const failEndpoints = createSeedExchangeEndpoints({
      db,
      onRequest: fakeOnRequest,
      logger: silentLogger,
      authInstance: mockAuth,
      aiClient: failingAiClient
    });
    const resFriendly = createMockRes();
    await failEndpoints.recognizeSeedPhoto(
      {
        method: "POST",
        headers: { authorization: "Bearer anon_token" },
        body: { imageBase64: "/9j/4AAQSkZJRg==", mimeType: "image/jpeg" }
      },
      resFriendly
    );
    assert.strictEqual(resFriendly.statusCode, 500);
    assert.strictEqual(resFriendly.body.ok, false);
    assert.strictEqual(resFriendly.body.error.includes("internal v1 schema"), false);
    assert.strictEqual(resFriendly.body.error.includes("辨識"), true);
  });

  console.log(`\n🎉 全部 ${passedTests} 項秀明種子交換會後端單元測試順利通過！`);
}

runAllTests().catch((err) => {
  console.error("Seed exchange handler tests failed:", err);
  process.exit(1);
});
