#!/usr/bin/env node
/**
 * 秀明自然農法 2025-12 歷史備份與真實名冊 冪等匯入 Firestore 腳本
 *
 * 安全紅線：
 * 1. 預設永遠為 --dry-run，絕不連線或寫入線上 Firestore。
 * 2. 若需真實執行，必須同時指定 --execute 與 --confirm-project <projectId>（須與 --project 一致）。
 * 3. 預設禁止寫入官方舊站專案 naturalagriculture-d1819（除非顯式加註 --allow-legacy-prod）。
 * 4. 全面採用確定性文件 ID + set(..., { merge: true })，重複執行完全冪等。
 * 5. 含電話/Email PII 之真實採種農友名冊僅匯入後台專用集合 seed_providers_registry，嚴禁寫入 public/。
 *
 * 使用方式：
 *   node scripts/import_seed_backup_2025_12.js                         # 預設 --dry-run 完整檢核與統計
 *   node scripts/import_seed_backup_2025_12.js --dry-run --json        # 輸出 JSON 檢核報告
 *   node scripts/import_seed_backup_2025_12.js --execute --project shumei-2025 --confirm-project shumei-2025
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const taxonomy = require('../public/js/seed-taxonomy.js');

const DEFAULT_SOURCE_DIR =
  '/Users/tsaisungen/.gemini/antigravity/brain/27d14644-0a3e-4414-97e8-a0d47436edc9/scratch/drive_sync';
const DEFAULT_PROJECT_ID = 'shumei-2025';
const LEGACY_PROD_PROJECT_ID = 'naturalagriculture-d1819';
const WORKSPACE_PUBLIC_DIR = path.resolve(__dirname, '../public');

// 最終選用之 Google Drive 官方全量備份檔對照表
const CANONICAL_SOURCES = Object.freeze({
  provided: {
    driveId: '1IKyf6ejtkoGtmgUZ5asNEtB7CJEO5FLs',
    relPath: 'backups/provided_seeds_2025_12_official__1IKyf6ej.json',
    collection: 'SeedExchange/SeedExchange/Provide',
    description: '2025-12 官方全量提供清冊 (621筆 / 6,396包)'
  },
  claimed: {
    driveId: '12b0ZjMfFlOQHYTQ8GK6nCXRLg556grxe',
    relPath: 'backups/claimed_seeds_2025_12_official__12b0ZjMf.json',
    collection: 'SeedExchange/SeedExchange/Receive',
    description: '2025-12 官方全量領取清冊 (3,118筆 / 3,413包)'
  },
  members: {
    driveId: '1Cv630sfDLNcw50C-HxBUZuKvAoA9XKYC',
    relPath: 'backups/shumei_members_2025_12_official__1Cv630sf.json',
    collection: 'seed_exchange_members_2025_12',
    description: '2025-12 官方全量參與會員統計 (326人)'
  },
  structured44: {
    driveId: '17m-IgjB0fY5m0oB_XARIdMbXqeZlaMva',
    relPath: 'backups/seed_exchange_2025_12__17m-IgjB.json',
    collection: 'SeedExchange/SeedExchange/Provide (merge enrichment)',
    description: '2025-12-25 結構化長編碼詳檔補充 (44筆)'
  },
  providers: {
    driveId: '1lvBvBSs3QkTFOWAgCkMMrUYlnA6DnYGI',
    relPath: 'kits/kit_real_roster/providers.json',
    collection: 'seed_providers_registry',
    description: '真實名冊版採種農友名冊 (2,283人, 含PII僅限工作人員)'
  }
});

const META_COLLECTION = 'SeedExchange/SeedExchange/Meta';
const META_DOC_ID = 'backup_2025_12';

function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

function parseCliArgs(argv) {
  const args = {
    dryRun: true,
    execute: false,
    project: DEFAULT_PROJECT_ID,
    confirmProject: '',
    allowLegacyProd: false,
    sourceDir: DEFAULT_SOURCE_DIR,
    skipProviders: false,
    only: null,
    batchSize: 400,
    json: false,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
    } else if (token === '--dry-run') {
      args.dryRun = true;
      args.execute = false;
    } else if (token === '--execute') {
      args.execute = true;
      args.dryRun = false;
    } else if (token === '--allow-legacy-prod') {
      args.allowLegacyProd = true;
    } else if (token === '--skip-providers') {
      args.skipProviders = true;
    } else if (token === '--json') {
      args.json = true;
    } else if (token === '--project' && argv[i + 1]) {
      args.project = argv[++i];
    } else if (token === '--confirm-project' && argv[i + 1]) {
      args.confirmProject = argv[++i];
    } else if (token === '--source-dir' && argv[i + 1]) {
      args.sourceDir = path.resolve(argv[++i]);
    } else if (token === '--only' && argv[i + 1]) {
      args.only = argv[++i]
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    } else if (token === '--batch-size' && argv[i + 1]) {
      const n = parseInt(argv[++i], 10);
      if (Number.isFinite(n)) {
        args.batchSize = Math.max(1, Math.min(450, n));
      }
    } else {
      throw new Error(`未知參數: ${token}（請使用 --help 查看說明）`);
    }
  }

  return args;
}

function printHelp() {
  console.log(`
秀明自然農法 2025-12 官方備份冪等匯入 Firestore 腳本

用法：
  node scripts/import_seed_backup_2025_12.js [選項]

選項：
  --dry-run                    只做解析、資料完整性與編碼檢核，不寫入 Firestore（預設）
  --execute                    啟用真實寫入（必須同時搭配 --confirm-project <id>）
  --project <projectId>        目標 Firebase 專案 ID（預設：${DEFAULT_PROJECT_ID}）
  --confirm-project <id>       安全確認用專案 ID，必須與 --project 完全相符才允許寫入
  --allow-legacy-prod          允許寫入官方舊站 ${LEGACY_PROD_PROJECT_ID}（高風險，預設封鎖）
  --source-dir <path>          Drive 同步暫存目錄（預設：${DEFAULT_SOURCE_DIR}）
  --skip-providers             略過匯入 2,283 筆含 PII 農友名冊 (seed_providers_registry)
  --only <list>                僅處理指定目標（逗號分隔：provide,receive,members,providers,meta）
  --batch-size <n>             Firestore WriteBatch 每批筆數（1~450，預設：400）
  --json                       以 JSON 格式輸出統計與檢核報告
  -h, --help                   顯示此說明
`);
}

function readJsonChecked(sourceDir, relPath) {
  const fullPath = path.join(sourceDir, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`找不到必要來源檔案: ${fullPath}`);
  }
  const raw = fs.readFileSync(fullPath, 'utf8');
  const parsed = JSON.parse(raw);
  return {
    fullPath,
    bytes: Buffer.byteLength(raw, 'utf8'),
    sha256: sha256Hex(raw),
    data: parsed
  };
}

function makeDeterministicMemberDocId(member) {
  const uid = String(member.uid || '').trim();
  const name = String(member.name || '').trim();
  const firstActive = String(member.first_active || '').trim();
  if (uid && uid !== 'XXX') {
    return uid;
  }
  if (uid === 'XXX') {
    return `legacy_xxx_${sha256Hex(name).slice(0, 12)}`;
  }
  return `legacy_provider_${sha256Hex(`${name}|${firstActive}`).slice(0, 12)}`;
}

function scanPublicForAccidentalPii(publicDir) {
  const forbiddenPatterns = [
    /^providers\.(json|js)$/i,
    /shumei_members_2025_12/i,
    /claimed_seeds_2025_12/i,
    /provided_seeds_2025_12/i,
    /2296|2283/i
  ];
  const findings = [];
  if (!fs.existsSync(publicDir)) {
    return { scanned: false, findings };
  }

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        if (forbiddenPatterns.some((rx) => rx.test(entry.name))) {
          findings.push(path.relative(publicDir, full));
        }
      }
    }
  }
  walk(publicDir);
  return { scanned: true, findings };
}

function buildImportPlan(options) {
  const sourceDir = options.sourceDir || DEFAULT_SOURCE_DIR;
  const skipProviders = Boolean(options.skipProviders);
  const errors = [];
  const warnings = [];

  const providedFile = readJsonChecked(sourceDir, CANONICAL_SOURCES.provided.relPath);
  const claimedFile = readJsonChecked(sourceDir, CANONICAL_SOURCES.claimed.relPath);
  const membersFile = readJsonChecked(sourceDir, CANONICAL_SOURCES.members.relPath);
  const structuredFile = readJsonChecked(sourceDir, CANONICAL_SOURCES.structured44.relPath);
  const providersFile = skipProviders
    ? null
    : readJsonChecked(sourceDir, CANONICAL_SOURCES.providers.relPath);

  const providedRecords = Array.isArray(providedFile.data.records) ? providedFile.data.records : [];
  const claimedRecords = Array.isArray(claimedFile.data.claims) ? claimedFile.data.claims : [];
  const memberRecords = Array.isArray(membersFile.data.members) ? membersFile.data.members : [];
  const structuredRecords = Array.isArray(structuredFile.data.seeds) ? structuredFile.data.seeds : [];
  const providerRecords = providersFile && Array.isArray(providersFile.data) ? providersFile.data : [];

  // Header metadata cross-checks
  if (providedFile.data.totalRecords !== providedRecords.length) {
    errors.push(`提供清冊筆數與標頭不符: header=${providedFile.data.totalRecords}, actual=${providedRecords.length}`);
  }
  if (claimedFile.data.totalRecords !== claimedRecords.length) {
    errors.push(`領取清冊筆數與標頭不符: header=${claimedFile.data.totalRecords}, actual=${claimedRecords.length}`);
  }
  if (membersFile.data.totalMembers !== memberRecords.length) {
    errors.push(`會員名冊筆數與標頭不符: header=${membersFile.data.totalMembers}, actual=${memberRecords.length}`);
  }
  if (structuredFile.data.totalRecords !== structuredRecords.length) {
    errors.push(`結構化編碼詳檔筆數與標頭不符: header=${structuredFile.data.totalRecords}, actual=${structuredRecords.length}`);
  }

  // Index 44 structured records by legacyBatchNumber (= packagingNumber) & validate official seedCode
  const structuredByBatch = new Map();
  let validSeedCodesCount = 0;
  for (const s of structuredRecords) {
    const batchKey = String(s.legacyBatchNumber || '').trim();
    if (!batchKey) {
      errors.push(`結構化詳檔項目 #${s.itemNumber} 缺少 legacyBatchNumber`);
      continue;
    }
    if (structuredByBatch.has(batchKey)) {
      errors.push(`結構化詳檔 legacyBatchNumber 重複: ${batchKey}`);
    }
    structuredByBatch.set(batchKey, s);

    const parsed = taxonomy.parseOfficialCode(s.seedCode);
    if (!parsed.valid) {
      errors.push(`官方編碼驗證失敗 (${s.seedCode}): ${parsed.errors.join('; ')}`);
    } else {
      validSeedCodesCount += 1;
    }
  }

  // Aggregate claim stats per seedId
  const claimsBySeedId = new Map();
  let totalPackagesClaimed = 0;
  let anonymousClaimsCount = 0;
  const claimIdsSeen = new Set();

  for (const c of claimedRecords) {
    const txId = String(c.transactionId || '').trim();
    if (!txId) {
      errors.push(`領取紀錄 itemNumber=${c.itemNumber} 缺少 transactionId`);
      continue;
    }
    if (claimIdsSeen.has(txId)) {
      errors.push(`領取紀錄 transactionId 重複: ${txId}`);
    }
    claimIdsSeen.add(txId);

    const qty = Number(c.claimQuantity) || 0;
    totalPackagesClaimed += qty;
    if (!c.claimantUid || c.claimantUid === 'XXX') {
      anonymousClaimsCount += 1;
    }

    const seedId = String(c.seedId || '').trim();
    if (!seedId) {
      errors.push(`領取紀錄 ${txId} 缺少 seedId`);
    } else {
      const agg = claimsBySeedId.get(seedId) || { count: 0, packages: 0 };
      agg.count += 1;
      agg.packages += qty;
      claimsBySeedId.set(seedId, agg);
    }
  }

  if (claimedFile.data.totalPackagesClaimed !== totalPackagesClaimed) {
    errors.push(
      `領取總包數與標頭不符: header=${claimedFile.data.totalPackagesClaimed}, actual=${totalPackagesClaimed}`
    );
  }

  // Transform Provide documents (621)
  const provideDocs = [];
  const provideIdSet = new Set();
  const provideMetaBySeedId = new Map();
  let totalPackagesProvided = 0;
  let enrichedProvideCount = 0;
  let enrichedProviderMismatch = 0;
  const importedAtIso = new Date().toISOString();

  for (const r of providedRecords) {
    const docId = String(r.documentId || '').trim();
    if (!docId) {
      errors.push(`提供紀錄 itemNumber=${r.itemNumber} 缺少 documentId`);
      continue;
    }
    if (provideIdSet.has(docId)) {
      errors.push(`提供紀錄 documentId 重複: ${docId}`);
    }
    provideIdSet.add(docId);

    const pkgNum = String(r.packagingNumber || '').trim();
    const numPkgs = Number(r.numberOfPackages) || 0;
    totalPackagesProvided += numPkgs;

    const claimAgg = claimsBySeedId.get(docId) || { count: 0, packages: 0 };
    const enriched = structuredByBatch.get(pkgNum) || null;

    if (enriched) {
      enrichedProvideCount += 1;
      if (enriched.provider && r.provider && enriched.provider !== r.provider) {
        enrichedProviderMismatch += 1;
        warnings.push(`批號 ${pkgNum} 提供者名稱不一致: provide=${r.provider}, structured=${enriched.provider}`);
      }
      provideMetaBySeedId.set(docId, {
        seedCode: enriched.seedCode || '',
        seedName: enriched.varietyDisplayName || enriched.cropName || ''
      });
    }

    const regionInfo = enriched ? taxonomy.getRegionInfo(enriched.regionCode) : null;
    const familyInfo = enriched ? taxonomy.getFamilyInfo(enriched.cropFamilyCode) : null;
    const methodInfo = enriched ? taxonomy.getMethodInfo(enriched.farmingMethodCode) : null;

    const doc = {
      documentId: docId,
      itemNumber: Number(r.itemNumber) || 0,
      provider: String(r.provider || '').trim(),
      packagingNumber: pkgNum,
      numberOfPackages: numPkgs,
      date: String(r.date || '').trim(),
      editorUid: String(r.editorUid || '').trim(),
      status: String(r.status || 'Editing').trim(),
      // Computed exchange reconciliation
      claimedCount: claimAgg.count,
      claimedPackages: claimAgg.packages,
      remainingPackages: Math.max(0, numPkgs - claimAgg.packages),
      // Historical import provenance
      eventTag: '2025-12',
      eventSession: '2025-12',
      eventDate: enriched ? enriched.eventDate : providedFile.data.eventDate || '2025-12-06',
      isHistorical: true,
      sourceSystem: 'naturalagriculture-d1819',
      sourceBackupDriveId: CANONICAL_SOURCES.provided.driveId,
      importedAt: importedAtIso
    };

    if (enriched) {
      doc.seedCode = enriched.seedCode;
      doc.shumeiCode = enriched.seedCode;
      doc.seedName = enriched.varietyDisplayName || enriched.cropName || '';
      doc.cropName = enriched.cropName || '';
      doc.subVariety = enriched.subVariety || '';
      doc.varietyDisplayName = enriched.varietyDisplayName || enriched.cropName || '';
      doc.cropFamilyCode = familyInfo ? familyInfo.code : enriched.cropFamilyCode || '';
      doc.cropFamilyName = familyInfo ? familyInfo.name : enriched.cropFamilyName || '';
      doc.varietyCode = enriched.varietyCode || '';
      doc.farmingMethodCode = methodInfo ? methodInfo.code : enriched.farmingMethodCode || '';
      doc.farmingMethod = methodInfo ? methodInfo.name : enriched.farmingMethod || '';
      doc.harvestDate = enriched.harvestDate || '';
      doc.regionCode = regionInfo ? regionInfo.code : enriched.regionCode || '';
      doc.county = regionInfo ? regionInfo.name : enriched.county || '';
      doc.district = enriched.district || '';
      doc.enrichedFromDriveId = CANONICAL_SOURCES.structured44.driveId;
    }

    provideDocs.push({
      collection: CANONICAL_SOURCES.provided.collection,
      id: docId,
      data: doc
    });
  }

  if (providedFile.data.totalPackagesProvided !== totalPackagesProvided) {
    errors.push(
      `提供總包數與標頭不符: header=${providedFile.data.totalPackagesProvided}, actual=${totalPackagesProvided}`
    );
  }
  if (enrichedProvideCount !== structuredRecords.length) {
    errors.push(`結構化詳檔關聯不完整: matched=${enrichedProvideCount}, expected=${structuredRecords.length}`);
  }

  // Transform Receive documents (3,118) & check referential integrity
  const receiveDocs = [];
  let matchedClaimRefs = 0;
  let orphanClaimRefs = 0;

  for (const c of claimedRecords) {
    const txId = String(c.transactionId || '').trim();
    const seedId = String(c.seedId || '').trim();
    const hasParent = provideIdSet.has(seedId);
    if (hasParent) matchedClaimRefs += 1;
    else orphanClaimRefs += 1;

    const claimantUid = String(c.claimantUid || '').trim();
    const parentMeta = provideMetaBySeedId.get(seedId) || { seedCode: '', seedName: '' };
    const doc = {
      transactionId: txId,
      itemNumber: Number(c.itemNumber) || 0,
      claimantName: String(c.claimantName || '').trim(),
      claimantUid: claimantUid,
      isAnonymousLegacy: !claimantUid || claimantUid === 'XXX',
      claimQuantity: Number(c.claimQuantity) || 1,
      claimDate: String(c.claimDate || '').trim(),
      seedId: seedId,
      seedPackagingNumber: String(c.seedPackagingNumber || '').trim(),
      seedProvider: String(c.seedProvider || '').trim(),
      seedCode: parentMeta.seedCode,
      seedName: parentMeta.seedName,
      status: String(c.status || '已出庫領取').trim(),
      eventTag: '2025-12',
      eventSession: '2025-12',
      eventDate: claimedFile.data.eventDate || '2025-12-06',
      isHistorical: true,
      sourceSystem: 'naturalagriculture-d1819',
      sourceBackupDriveId: CANONICAL_SOURCES.claimed.driveId,
      importedAt: importedAtIso
    };

    receiveDocs.push({
      collection: CANONICAL_SOURCES.claimed.collection,
      id: txId,
      data: doc
    });
  }

  if (orphanClaimRefs > 0) {
    errors.push(`有 ${orphanClaimRefs} 筆領取紀錄找不到對應的提供清冊 documentId`);
  }

  // Transform 2025-12 Member Summary documents (326)
  const memberDocs = [];
  const memberIdSet = new Set();
  const memberRoleBreakdown = {};
  let emptyUidMembers = 0;
  let xxxUidMembers = 0;

  for (const m of memberRecords) {
    const docId = makeDeterministicMemberDocId(m);
    if (memberIdSet.has(docId)) {
      errors.push(`會員統計確定性 docId 發生碰撞: ${docId}`);
    }
    memberIdSet.add(docId);

    const uid = String(m.uid || '').trim();
    if (!uid) emptyUidMembers += 1;
    if (uid === 'XXX') xxxUidMembers += 1;
    const role = String(m.role || '').trim();
    memberRoleBreakdown[role] = (memberRoleBreakdown[role] || 0) + 1;

    memberDocs.push({
      collection: CANONICAL_SOURCES.members.collection,
      id: docId,
      data: {
        memberDocId: docId,
        name: String(m.name || '').trim(),
        nameLower: String(m.name || '').trim().toLowerCase(),
        uid: uid,
        hasOfficialUid: Boolean(uid && uid !== 'XXX'),
        role: role,
        providedCount: Number(m.provided_count) || 0,
        providedPackages: Number(m.provided_packages) || 0,
        receivedCount: Number(m.received_count) || 0,
        receivedPackages: Number(m.received_packages) || 0,
        firstActive: String(m.first_active || '').trim(),
        lastActive: String(m.last_active || '').trim(),
        eventTag: '2025-12',
        eventSession: '2025-12',
        isHistorical: true,
        sourceBackupDriveId: CANONICAL_SOURCES.members.driveId,
        importedAt: importedAtIso
      }
    });
  }

  if (emptyUidMembers > 0 || xxxUidMembers > 0) {
    warnings.push(
      `2025-12 會員統計中含 ${emptyUidMembers} 筆空 UID 純提供者與 ${xxxUidMembers} 筆現場代領彙總帳號 (XXX)，已改用確定性雜湊 ID 避免覆寫碰撞`
    );
  }

  // Transform Real Provider Roster (2,283 PII records - staff-only collection)
  const providerDocs = [];
  const providerIdSet = new Set();
  let providersWithValidPhone = 0;
  let providersMissingPhone = 0;
  let providersInvalidRegion = 0;

  for (const p of providerRecords) {
    const docId = String(p.id || '').trim();
    if (!docId) {
      errors.push('農友名冊存在缺少 id 的紀錄');
      continue;
    }
    if (providerIdSet.has(docId)) {
      errors.push(`農友名冊 id 重複: ${docId}`);
    }
    providerIdSet.add(docId);

    const phoneDigits = taxonomy.normalizePhone(p.phone);
    if (phoneDigits.length >= 7) providersWithValidPhone += 1;
    else providersMissingPhone += 1;

    const regInfo =
      taxonomy.getRegionInfo(p.regionCode) ||
      taxonomy.normalizeRegionFromAddress(`${p.regionName || ''} ${p.district || ''}`);
    if (!regInfo) {
      providersInvalidRegion += 1;
    }

    providerDocs.push({
      collection: CANONICAL_SOURCES.providers.collection,
      id: docId,
      data: {
        id: docId,
        name: String(p.name || '').trim(),
        nameLower: String(p.name || '').trim().toLowerCase(),
        phone: String(p.phone || '').trim(),
        phoneDigits: phoneDigits,
        farm: String(p.farm || '').trim(),
        regionCode: regInfo ? regInfo.code : String(p.regionCode || '').trim(),
        regionName: regInfo ? regInfo.name : String(p.regionName || '').trim(),
        district: String(p.district || '').trim(),
        email: String(p.email || '').trim(),
        experience: String(p.experience || '').trim(),
        specialty: String(p.specialty || '').trim(),
        role: String(p.role || '秀明採種會員農友').trim(),
        createDate: String(p.createDate || '').trim(),
        containsPII: true,
        accessLevel: 'farmStaffOnly',
        sourceBackupDriveId: CANONICAL_SOURCES.providers.driveId,
        importedAt: importedAtIso
      }
    });
  }

  if (providersInvalidRegion > 0) {
    warnings.push(`真實農友名冊中有 ${providersInvalidRegion} 筆 regionCode 無法對應官方字典，保留原值`);
  }

  // Public PII safety audit
  const publicPiiAudit = scanPublicForAccidentalPii(WORKSPACE_PUBLIC_DIR);
  if (publicPiiAudit.findings.length > 0) {
    errors.push(`安全紅線違規：在 public/ 偵測到疑似會員名冊或備份靜態檔: ${publicPiiAudit.findings.join(', ')}`);
  }

  // Import Manifest Meta Doc
  const metaDoc = {
    collection: META_COLLECTION,
    id: META_DOC_ID,
    data: {
      id: META_DOC_ID,
      eventTag: '2025-12',
      taxonomyVersion: taxonomy.VERSION,
      importedAt: importedAtIso,
      sources: {
        provided: { driveId: CANONICAL_SOURCES.provided.driveId, sha256: providedFile.sha256, count: provideDocs.length },
        claimed: { driveId: CANONICAL_SOURCES.claimed.driveId, sha256: claimedFile.sha256, count: receiveDocs.length },
        members: { driveId: CANONICAL_SOURCES.members.driveId, sha256: membersFile.sha256, count: memberDocs.length },
        structured44: { driveId: CANONICAL_SOURCES.structured44.driveId, sha256: structuredFile.sha256, count: structuredRecords.length },
        providers: providersFile
          ? { driveId: CANONICAL_SOURCES.providers.driveId, sha256: providersFile.sha256, count: providerDocs.length }
          : { skipped: true, count: 0 }
      },
      totals: {
        provideDocs: provideDocs.length,
        totalPackagesProvided,
        receiveDocs: receiveDocs.length,
        totalPackagesClaimed,
        memberDocs: memberDocs.length,
        providerDocs: providerDocs.length,
        enrichedProvideCount
      }
    }
  };

  // Filter collections by --only if provided
  const buckets = {
    provide: provideDocs,
    receive: receiveDocs,
    members: memberDocs,
    providers: providerDocs,
    meta: [metaDoc]
  };

  const selectedKeys = options.only
    ? options.only.filter((k) => Object.prototype.hasOwnProperty.call(buckets, k))
    : Object.keys(buckets);

  if (options.only && selectedKeys.length !== options.only.length) {
    const invalid = options.only.filter((k) => !Object.prototype.hasOwnProperty.call(buckets, k));
    errors.push(`--only 包含無效目標: ${invalid.join(', ')}（可用：provide,receive,members,providers,meta）`);
  }

  const operations = [];
  for (const key of selectedKeys) {
    for (const item of buckets[key]) {
      operations.push(item);
    }
  }

  const batchSize = options.batchSize || 400;
  const totalBatches = Math.ceil(operations.length / batchSize);

  const summary = {
    mode: options.execute ? 'EXECUTE' : 'DRY_RUN',
    targetProject: options.project || DEFAULT_PROJECT_ID,
    taxonomyVersion: taxonomy.VERSION,
    sourceDir,
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      provided: {
        collection: CANONICAL_SOURCES.provided.collection,
        driveId: CANONICAL_SOURCES.provided.driveId,
        records: provideDocs.length,
        uniqueProviders: providedFile.data.totalUniqueProviders,
        totalPackages: totalPackagesProvided,
        enrichedWithOfficialCode: enrichedProvideCount,
        enrichedProviderMismatch
      },
      claimed: {
        collection: CANONICAL_SOURCES.claimed.collection,
        driveId: CANONICAL_SOURCES.claimed.driveId,
        records: receiveDocs.length,
        uniqueClaimants: claimedFile.data.totalUniqueClaimants,
        totalPackages: totalPackagesClaimed,
        referentialIntegrityMatched: matchedClaimRefs,
        referentialIntegrityOrphans: orphanClaimRefs,
        anonymousLegacyClaims: anonymousClaimsCount
      },
      structured44: {
        driveId: CANONICAL_SOURCES.structured44.driveId,
        records: structuredRecords.length,
        validOfficialCodes: validSeedCodesCount,
        matchedToProvide: enrichedProvideCount
      },
      members: {
        collection: CANONICAL_SOURCES.members.collection,
        driveId: CANONICAL_SOURCES.members.driveId,
        records: memberDocs.length,
        roleBreakdown: memberRoleBreakdown,
        emptyUidCount: emptyUidMembers,
        xxxUidCount: xxxUidMembers
      },
      providers: {
        collection: CANONICAL_SOURCES.providers.collection,
        driveId: CANONICAL_SOURCES.providers.driveId,
        skipped: skipProviders,
        records: providerDocs.length,
        withValidPhone: providersWithValidPhone,
        missingOrShortPhone: providersMissingPhone,
        invalidRegionCount: providersInvalidRegion,
        containsPII: true
      },
      securityAudit: {
        publicDirScanned: publicPiiAudit.scanned,
        publicPiiFindings: publicPiiAudit.findings
      },
      writePlan: {
        selectedTargets: selectedKeys,
        totalOperations: operations.length,
        batchSize,
        totalBatches,
        idempotentStrategy: 'deterministic docId + set(data, { merge: true })'
      }
    }
  };

  return { summary, operations };
}

function resolveFirebaseAdmin() {
  const candidates = [
    path.resolve(__dirname, '../functions/node_modules/firebase-admin'),
    'firebase-admin'
  ];
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (_) {
      // try next
    }
  }
  throw new Error('無法載入 firebase-admin（請確認 functions/node_modules 已安裝依賴）');
}

async function executeFirestoreImport(plan, args) {
  if (!args.execute || args.dryRun) {
    throw new Error('安全保護：executeFirestoreImport 僅可在 --execute 模式下呼叫');
  }
  if (!args.confirmProject || args.confirmProject !== args.project) {
    throw new Error(
      `安全保護：真實寫入必須加上 --confirm-project ${args.project} 以二次確認目標專案`
    );
  }
  if (args.project === LEGACY_PROD_PROJECT_ID && !args.allowLegacyProd) {
    throw new Error(
      `安全保護：已封鎖寫入官方舊站正式庫 ${LEGACY_PROD_PROJECT_ID}（若確有授權請加 --allow-legacy-prod）`
    );
  }
  if (!plan.summary.valid) {
    throw new Error(`資料驗證未通過，中止寫入: ${plan.summary.errors.join(' | ')}`);
  }

  const admin = resolveFirebaseAdmin();
  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: args.project
    });
  }
  const db = admin.firestore();

  const batchSize = args.batchSize || 400;
  let committed = 0;
  let batchIndex = 0;

  for (let i = 0; i < plan.operations.length; i += batchSize) {
    batchIndex += 1;
    const chunk = plan.operations.slice(i, i + batchSize);
    const batch = db.batch();
    for (const op of chunk) {
      const ref = db.collection(op.collection).doc(op.id);
      batch.set(ref, op.data, { merge: true });
    }
    await batch.commit();
    committed += chunk.length;
    if (!args.json) {
      console.log(`  [Batch ${batchIndex}/${plan.summary.stats.writePlan.totalBatches}] 已冪等寫入 ${committed}/${plan.operations.length} 筆`);
    }
  }

  return { committed, totalBatches: batchIndex };
}

function printHumanReport(summary) {
  const s = summary.stats;
  console.log('====================================================================');
  console.log(`秀明自然農法 2025-12 官方備份匯入檢核報告 [${summary.mode}]`);
  console.log('====================================================================');
  console.log(`目標專案       : ${summary.targetProject}`);
  console.log(`官方分類字典   : v${summary.taxonomyVersion}`);
  console.log(`來源暫存目錄   : ${summary.sourceDir}`);
  console.log(`檢核狀態       : ${summary.valid ? 'PASS (100% 通過)' : 'FAIL (發現錯誤)'}`);
  console.log('--------------------------------------------------------------------');
  console.log(`[1] 提供清冊 -> ${s.provided.collection}`);
  console.log(`    Drive ID   : ${s.provided.driveId}`);
  console.log(`    筆數/包數  : ${s.provided.records} 筆 / ${s.provided.totalPackages} 包 (${s.provided.uniqueProviders} 位提供者)`);
  console.log(`    長編碼合併 : ${s.provided.enrichedWithOfficialCode}/${s.structured44.records} 筆 (驗證通過 ${s.structured44.validOfficialCodes}/${s.structured44.records})`);
  console.log(`[2] 領取清冊 -> ${s.claimed.collection}`);
  console.log(`    Drive ID   : ${s.claimed.driveId}`);
  console.log(`    筆數/包數  : ${s.claimed.records} 筆 / ${s.claimed.totalPackages} 包 (${s.claimed.uniqueClaimants} 位領取者)`);
  console.log(`    參照完整性 : ${s.claimed.referentialIntegrityMatched}/${s.claimed.records} 筆對應 Provide (孤兒 ${s.claimed.referentialIntegrityOrphans} 筆, 現場代領XXX ${s.claimed.anonymousLegacyClaims} 筆)`);
  console.log(`[3] 參與會員 -> ${s.members.collection}`);
  console.log(`    Drive ID   : ${s.members.driveId}`);
  console.log(`    總人數     : ${s.members.records} 人 (${JSON.stringify(s.members.roleBreakdown)})`);
  console.log(`[4] 真實農友 -> ${s.providers.collection} (PII 僅限工作人員)`);
  console.log(`    Drive ID   : ${s.providers.driveId}`);
  console.log(`    狀態/筆數  : ${s.providers.skipped ? '已略過 (--skip-providers)' : `${s.providers.records} 人 (有效電話 ${s.providers.withValidPhone}, 缺電話/短碼 ${s.providers.missingOrShortPhone})`}`);
  console.log('--------------------------------------------------------------------');
  console.log(`[安全審計] public/ 靜態 PII 掃描: ${s.securityAudit.publicPiiFindings.length === 0 ? 'CLEAN (零個資外洩)' : 'VIOLATION: ' + s.securityAudit.publicPiiFindings.join(', ')}`);
  console.log(`[寫入計畫] 目標: ${s.writePlan.selectedTargets.join(', ')} | 總筆數: ${s.writePlan.totalOperations} | 批次: ${s.writePlan.totalBatches} 批 (每批 ${s.writePlan.batchSize})`);
  console.log(`[冪等策略] ${s.writePlan.idempotentStrategy}`);

  if (summary.warnings.length > 0) {
    console.log('--------------------------------------------------------------------');
    console.log('注意事項 (Warnings):');
    summary.warnings.forEach((w, idx) => console.log(`  ${idx + 1}. ${w}`));
  }
  if (summary.errors.length > 0) {
    console.log('--------------------------------------------------------------------');
    console.log('錯誤清單 (Errors):');
    summary.errors.forEach((e, idx) => console.log(`  ${idx + 1}. ${e}`));
  }
  console.log('====================================================================');
  if (summary.mode === 'DRY_RUN') {
    console.log('ℹ️  目前為 --dry-run 模擬驗證模式，未對任何線上 Firestore 進行寫入。');
  }
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const plan = buildImportPlan(args);

  if (args.execute) {
    const execResult = await executeFirestoreImport(plan, args);
    plan.summary.execution = execResult;
  }

  if (args.json) {
    console.log(JSON.stringify(plan.summary, null, 2));
  } else {
    printHumanReport(plan.summary);
  }

  if (!plan.summary.valid) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`[ERROR] ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  CANONICAL_SOURCES,
  DEFAULT_SOURCE_DIR,
  DEFAULT_PROJECT_ID,
  parseCliArgs,
  makeDeterministicMemberDocId,
  scanPublicForAccidentalPii,
  buildImportPlan,
  executeFirestoreImport
};
