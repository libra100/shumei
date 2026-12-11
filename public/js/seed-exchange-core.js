/**
 * 秀明自然農法 種子交換會前端共用核心模組 (seed-exchange-core.js)
 *
 * 職責：
 * 1. 串接官方字典模組 `window.ShumeiSeedTaxonomy` (v2.2 方案 B 全無括號版)。
 * 2. 對齊 `shumei-2025` Firebase Auth / Firestore 規則與 Cloud Functions API 契約。
 * 3. 提供離線容錯與本機沙盒模式 (localhost / 127.0.0.1 預設不寫入線上正式 Firestore，確保零污染)。
 * 4. 提供統一導覽列、毛玻璃 Toast / Modal (零瀏覽器 alert/confirm)、相機 QR 掃描器與批次匯入解析器。
 *
 * 安全原則：
 * - 嚴禁在前端靜態檔案硬編碼任何真實會員姓名、電話、Email 或名冊個資。
 * - 嚴禁直連非 shumei-2025 專案。
 */
(function (root) {
  'use strict';

  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyA8KmjgG2SWv2XVTlqMcxxa2PbljlX7ueU',
    authDomain: 'shumei-2025.firebaseapp.com',
    databaseURL: 'https://shumei-2025.firebaseio.com',
    projectId: 'shumei-2025'
  };

  const FUNCTIONS_BASE = 'https://asia-east1-shumei-2025.cloudfunctions.net';
  const CURRENT_EVENT_SESSION = '2026-spring';
  const HISTORICAL_SESSION = '2025-12';
  const STAMP_CARD_MAX_POINTS = 5;

  const STORAGE_KEYS = {
    PARTICIPANTS: 'SHUMEI_EXCHANGE_PARTICIPANTS_V2',
    PROVIDE: 'SHUMEI_EXCHANGE_PROVIDE_V2',
    RECEIVE: 'SHUMEI_EXCHANGE_RECEIVE_V2',
    HISTORICAL_BACKUP_PROVIDE: 'SHUMEI_HISTORICAL_BACKUP_PROVIDE_V2',
    TEMP_VAULT: 'SHUMEI_SWAP_TEMP_VAULT',
    PUBLIC_CATALOG: 'SHUMEI_SWAP_PUBLIC_CATALOG',
    SWAP_CLAIMS: 'SHUMEI_SWAP_CLAIMS',
    ACTIVE_USER: 'SHUMEI_EXCHANGE_ACTIVE_USER_V2',
    MEMBERS_2025: 'SHUMEI_EXCHANGE_MEMBERS_2025_V2',
    LOCAL_UID: 'SHUMEI_EXCHANGE_LOCAL_UID',
    SANDBOX_STAFF: 'SHUMEI_SANDBOX_STAFF_AUTH',
    SANDBOX_SEEDED: 'SHUMEI_EXCHANGE_SANDBOX_SEEDED_V3'
  };

  // =========================================================================
  // 1. 環境偵測與 Firebase 安全初始化
  // =========================================================================

  function isLocalhostHost() {
    if (typeof window === 'undefined' || !window.location) return false;
    const host = window.location.hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  }

  function isLocalSandbox() {
    if (typeof window === 'undefined' || !window.location) return true;
    const params = new URLSearchParams(window.location.search || '');
    if (params.get('liveFirebase') === '1') return false;
    if (params.get('sandbox') === '1') return true;
    return isLocalhostHost();
  }

  let firebaseDb = null;
  let firebaseAuth = null;

  function initFirebase() {
    if (typeof firebase === 'undefined') return { db: null, auth: null };
    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CONFIG);
      }
      firebaseDb = firebase.firestore();
      firebaseAuth = firebase.auth();
      if (!isLocalSandbox()) {
        firebaseDb.enablePersistence({ synchronizeTabs: true }).catch(function () {});
      }
    } catch (err) {
      console.warn('[SeedCore] Firebase init fallback:', err && err.message ? err.message : err);
    }
    return { db: firebaseDb, auth: firebaseAuth };
  }

  initFirebase();

  function getTaxonomy() {
    return (typeof window !== 'undefined' && window.ShumeiSeedTaxonomy) || null;
  }

  // =========================================================================
  // 2. 基礎工具函式
  // =========================================================================

  function escapeHtml(text) {
    if (text == null) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function normalizePhone(phone) {
    const tax = getTaxonomy();
    if (tax && typeof tax.normalizePhone === 'function') {
      return tax.normalizePhone(phone);
    }
    return String(phone == null ? '' : phone).replace(/\D/g, '');
  }

  function formatDateTime(isoOrTs) {
    if (!isoOrTs) return '—';
    try {
      let d;
      if (typeof isoOrTs === 'object' && typeof isoOrTs.toDate === 'function') {
        d = isoOrTs.toDate();
      } else if (typeof isoOrTs === 'object' && typeof isoOrTs.seconds === 'number') {
        d = new Date(isoOrTs.seconds * 1000);
      } else {
        d = new Date(isoOrTs);
      }
      if (isNaN(d.getTime())) return String(isoOrTs);
      return d.toLocaleString('zh-TW', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
    } catch (_) {
      return String(isoOrTs);
    }
  }

  function formatDateOnly(isoOrStr) {
    if (!isoOrStr) return '—';
    const str = String(isoOrStr);
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    try {
      const d = new Date(str);
      if (isNaN(d.getTime())) return str.slice(0, 10);
      return d.toISOString().slice(0, 10);
    } catch (_) {
      return str.slice(0, 10);
    }
  }

  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      console.warn('[SeedCore] localStorage write warning:', err);
    }
  }

  function generateId(prefix) {
    const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
    return prefix + '_' + Date.now() + '_' + rand;
  }

  function getLocalUid() {
    let uid = localStorage.getItem(STORAGE_KEYS.LOCAL_UID);
    if (!uid) {
      uid = 'local_u_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      localStorage.setItem(STORAGE_KEYS.LOCAL_UID, uid);
    }
    return uid;
  }

  function getRegionText(regionCode, withCode) {
    const tax = getTaxonomy();
    if (tax && typeof tax.getRegionLabel === 'function') {
      return tax.getRegionLabel(regionCode, { withCode: withCode !== false }) || String(regionCode || '');
    }
    return String(regionCode || '');
  }

  function getFamilyText(familyCode) {
    const tax = getTaxonomy();
    if (tax && typeof tax.getFamilyInfo === 'function') {
      const info = tax.getFamilyInfo(familyCode);
      if (info) return info.code + ' ' + info.name;
    }
    return String(familyCode || '');
  }

  function getMethodText(methodCode) {
    const tax = getTaxonomy();
    if (tax && typeof tax.getMethodInfo === 'function') {
      const info = tax.getMethodInfo(methodCode);
      if (info) return info.name;
    }
    return String(methodCode || '秀明自然農法');
  }

  // =========================================================================
  // 3. 本機沙盒初始化（本次暫時倉預設清空 0 筆；2025-12 歷史備份獨立隔離，待確認才匯入）
  // =========================================================================

  function ensureSandboxSeedData() {
    if (!isLocalSandbox()) return;
    if (localStorage.getItem(STORAGE_KEYS.SANDBOX_SEEDED) === '1') return;

    const nowIso = new Date().toISOString();

    // 2025-12 歷史備份獨立存放（絕不自動灌入本次暫時倉，須經使用者確認或掃碼命中提醒確認後才匯入）
    const demoHistoricalProvide = [
      {
        id: 'hist_prov_2025_001',
        documentId: 'hist_prov_2025_001',
        itemNumber: 1,
        provider: '示範農友甲',
        providerName: '示範農友甲',
        seedName: '大葉日本茼蒿',
        cropName: '大葉日本茼蒿',
        seedCode: 'AS-TG-S-TW03-2510-0012',
        packagingNumber: 'AS-TG-S-TW03-2510-0012',
        cropFamilyCode: 'AS',
        cropFamilyName: '菊科',
        varietyCode: 'TG',
        farmingMethodCode: 'S',
        farmingMethod: '秀明自然農法',
        regionCode: 'TW03',
        regionName: '新北市',
        county: '新北市',
        harvestDate: '2025-10',
        generation: 4,
        numberOfPackages: 8,
        packages: 8,
        remainingPackages: 8,
        claimedPackages: 0,
        date: '2025-12-14',
        eventSession: HISTORICAL_SESSION,
        isHistorical: true,
        status: 'archived',
        uid: 'sandbox_demo_provider_a'
      },
      {
        id: 'hist_prov_2025_002',
        documentId: 'hist_prov_2025_002',
        itemNumber: 2,
        provider: '示範農友甲',
        providerName: '示範農友甲',
        seedName: '黃秋葵',
        cropName: '黃秋葵',
        seedCode: 'MA-YO1-S-TW03-2509-0045',
        packagingNumber: 'MA-YO1-S-TW03-2509-0045',
        cropFamilyCode: 'MA',
        cropFamilyName: '錦葵科',
        varietyCode: 'YO1',
        farmingMethodCode: 'S',
        farmingMethod: '秀明自然農法',
        regionCode: 'TW03',
        regionName: '新北市',
        county: '新北市',
        harvestDate: '2025-09',
        generation: 5,
        numberOfPackages: 6,
        packages: 6,
        remainingPackages: 6,
        claimedPackages: 0,
        date: '2025-12-14',
        eventSession: HISTORICAL_SESSION,
        isHistorical: true,
        status: 'archived',
        uid: 'sandbox_demo_provider_a'
      },
      {
        id: 'hist_prov_2025_003',
        documentId: 'hist_prov_2025_003',
        itemNumber: 3,
        provider: '示範農友乙',
        providerName: '示範農友乙',
        seedName: '台南3號 青仁黑豆',
        cropName: '台南3號 青仁黑豆',
        seedCode: 'FA-N03-S-TW17-2511-0088',
        packagingNumber: 'FA-N03-S-TW17-2511-0088',
        cropFamilyCode: 'FA',
        cropFamilyName: '豆科',
        varietyCode: 'N03',
        farmingMethodCode: 'S',
        farmingMethod: '秀明自然農法',
        regionCode: 'TW17',
        regionName: '宜蘭縣',
        county: '宜蘭縣',
        harvestDate: '2025-11',
        generation: 6,
        numberOfPackages: 10,
        packages: 10,
        remainingPackages: 10,
        claimedPackages: 0,
        date: '2025-12-14',
        eventSession: HISTORICAL_SESSION,
        isHistorical: true,
        status: 'archived',
        uid: 'sandbox_demo_provider_b'
      }
    ];

    const demoHistoricalReceive = [
      {
        id: 'hist_recv_2025_001',
        transactionId: 'HIST-202512-001',
        itemNumber: 1,
        claimantName: '示範農友甲',
        claimantUid: 'sandbox_demo_provider_a',
        uid: 'sandbox_demo_provider_a',
        claimQuantity: 2,
        claimDate: '2025-12-14',
        seedId: 'hist_prov_ext_101',
        seedPackagingNumber: 'SO-MOM-S-TW10-2508-0101',
        seedCode: 'SO-MOM-S-TW10-2508-0101',
        seedName: '桃太郎番茄',
        cropName: '桃太郎番茄',
        cropFamilyCode: 'SO',
        seedProvider: '示範農友乙',
        eventSession: HISTORICAL_SESSION,
        isHistorical: true,
        status: 'confirmed'
      },
      {
        id: 'hist_recv_2025_002',
        transactionId: 'HIST-202512-002',
        itemNumber: 2,
        claimantName: '示範農友甲',
        claimantUid: 'sandbox_demo_provider_a',
        uid: 'sandbox_demo_provider_a',
        claimQuantity: 1,
        claimDate: '2025-12-14',
        seedId: 'hist_prov_ext_202',
        seedPackagingNumber: 'BR-WH1-S-TW15-2510-0202',
        seedCode: 'BR-WH1-S-TW15-2510-0202',
        seedName: '白玉蘿蔔',
        cropName: '白玉蘿蔔',
        cropFamilyCode: 'BR',
        seedProvider: '示範農友丙',
        eventSession: HISTORICAL_SESSION,
        isHistorical: true,
        status: 'confirmed'
      }
    ];

    const demoParticipants = [
      {
        id: 'sandbox_demo_provider_a',
        uid: 'sandbox_demo_provider_a',
        name: '示範農友甲',
        phone: '',
        email: '',
        farm: '北海岸自然農園',
        regionCode: 'TW03',
        regionName: '新北市',
        providerId: 'PRV-DEMO-01',
        providerVerified: true,
        entryType: 'provider',
        seedName: '',
        variety: '',
        weight: 0,
        quota: 5,
        usedQuota: 0,
        selectedBags: [],
        claimedItems: [],
        stampCardCode: '',
        stampPoints: 0,
        stampCardVerified: false,
        status: 'active',
        eventSession: CURRENT_EVENT_SESSION,
        notes: '示範已有額度可入場人員',
        quotaLogs: [{ delta: 5, reason: '既有額度示範', at: nowIso, by: '前台示範' }],
        createdAt: nowIso,
        updatedAt: nowIso
      },
      {
        id: 'sandbox_demo_stamp_b',
        uid: 'sandbox_demo_stamp_b',
        name: '示範集點夥伴',
        phone: '',
        email: '',
        farm: '蘭陽自然田區',
        regionCode: 'TW17',
        regionName: '宜蘭縣',
        providerId: '',
        providerVerified: false,
        entryType: 'stamp_card',
        seedName: '',
        variety: '',
        weight: 0,
        quota: 0,
        usedQuota: 0,
        selectedBags: [],
        claimedItems: [],
        stampCardCode: 'CARD-2026-008',
        stampPoints: 5,
        stampCardVerified: false,
        status: 'pending',
        eventSession: CURRENT_EVENT_SESSION,
        notes: '持實體集點卡待前台核對給予額度',
        quotaLogs: [],
        createdAt: nowIso,
        updatedAt: nowIso
      }
    ];

    const demoMembers2025 = [
      {
        id: 'sandbox_demo_provider_a',
        name: '示範農友甲',
        uid: 'sandbox_demo_provider_a',
        role: 'both',
        provided_count: 2,
        provided_packages: 14,
        received_count: 2,
        received_packages: 3,
        first_active: '2025-12-14',
        last_active: '2025-12-14'
      }
    ];

    // 本次暫時倉與可領取目錄預設清空（0 筆），絕不自動混入舊資料
    writeStorage(STORAGE_KEYS.PUBLIC_CATALOG, []);
    writeStorage(STORAGE_KEYS.TEMP_VAULT, []);
    writeStorage(STORAGE_KEYS.SWAP_CLAIMS, []);
    writeStorage(STORAGE_KEYS.HISTORICAL_BACKUP_PROVIDE, demoHistoricalProvide);
    writeStorage(STORAGE_KEYS.PROVIDE, demoHistoricalProvide);
    writeStorage(STORAGE_KEYS.RECEIVE, demoHistoricalReceive);
    if (!readStorage(STORAGE_KEYS.PARTICIPANTS, null)) {
      writeStorage(STORAGE_KEYS.PARTICIPANTS, demoParticipants);
    }
    if (!readStorage(STORAGE_KEYS.MEMBERS_2025, null)) {
      writeStorage(STORAGE_KEYS.MEMBERS_2025, demoMembers2025);
    }
    localStorage.setItem(STORAGE_KEYS.SANDBOX_SEEDED, '1');
  }

  ensureSandboxSeedData();

  // =========================================================================
  // 4. 身分驗證與工作人員權限管理
  // =========================================================================

  async function ensureSignedIn() {
    if (isLocalSandbox()) {
      const uid = getLocalUid();
      return { uid: uid, isAnonymous: true, displayName: '', email: '', isSandbox: true };
    }
    if (!firebaseAuth) return { uid: getLocalUid(), isAnonymous: true };
    if (firebaseAuth.currentUser) return firebaseAuth.currentUser;
    try {
      const cred = await firebaseAuth.signInAnonymously();
      return cred.user;
    } catch (err) {
      console.warn('[SeedCore] Anonymous sign-in fallback:', err && err.message);
      return { uid: getLocalUid(), isAnonymous: true };
    }
  }

  async function signInWithGoogle() {
    if (isLocalSandbox()) {
      const uid = getLocalUid();
      const profile = getActiveUser() || {
        uid: uid,
        participantId: uid,
        name: '示範農友甲',
        farm: '北海岸自然農園',
        regionCode: 'TW03',
        regionName: '新北市',
        authProvider: 'sandbox_google'
      };
      setActiveUser(profile);
      return { ok: true, user: profile };
    }
    if (!firebaseAuth) return { ok: false, error: 'Firebase Auth 尚未就緒' };
    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      const res = await firebaseAuth.signInWithPopup(provider);
      const user = res.user;
      const existing = getActiveUser() || {};
      const merged = Object.assign({}, existing, {
        uid: user.uid,
        participantId: user.uid,
        name: existing.name || user.displayName || '',
        email: existing.email || user.email || '',
        authProvider: 'google'
      });
      setActiveUser(merged);
      return { ok: true, user: merged };
    } catch (err) {
      return { ok: false, error: (err && err.message) || 'Google 登入已取消或失敗' };
    }
  }

  async function isStaffAuthenticated() {
    if (isLocalSandbox() && sessionStorage.getItem(STORAGE_KEYS.SANDBOX_STAFF) === 'true') {
      return true;
    }
    if (firebaseAuth && firebaseAuth.currentUser) {
      try {
        const tokenRes = await firebaseAuth.currentUser.getIdTokenResult();
        if (tokenRes && tokenRes.claims && tokenRes.claims.farmStaff === true) {
          return true;
        }
      } catch (_) {}
    }
    return sessionStorage.getItem('SHUMEI_FARM_STAFF_AUTH') === 'true' &&
      Boolean(firebaseAuth && firebaseAuth.currentUser && !firebaseAuth.currentUser.isAnonymous);
  }

  async function loginStaffWithPassword(password) {
    const pwd = String(password || '').trim();
    if (!pwd) return { ok: false, error: '請輸入工作人員密碼' };
    try {
      const resp = await fetch(FUNCTIONS_BASE + '/verifyFarmStaffPassword', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pwd })
      });
      const data = await resp.json().catch(function () { return {}; });
      if (!resp.ok || !data.ok || !data.customToken) {
        return { ok: false, error: data.error || '工作人員密碼錯誤或驗證服務暫時無法使用' };
      }
      sessionStorage.setItem('SHUMEI_FARM_STAFF_AUTH', 'true');
      if (firebaseAuth) {
        await firebaseAuth.signInWithCustomToken(data.customToken);
      }
      return { ok: true, mode: 'live' };
    } catch (err) {
      return { ok: false, error: (err && err.message) || '無法連線至工作人員驗證服務' };
    }
  }

  function enableLocalSandboxStaffMode() {
    if (!isLocalSandbox()) {
      return { ok: false, error: '正式環境僅限使用工作人員專屬密碼驗證' };
    }
    sessionStorage.setItem(STORAGE_KEYS.SANDBOX_STAFF, 'true');
    return { ok: true, mode: 'sandbox' };
  }

  async function logoutStaff() {
    sessionStorage.removeItem('SHUMEI_FARM_STAFF_AUTH');
    sessionStorage.removeItem(STORAGE_KEYS.SANDBOX_STAFF);
    if (!isLocalSandbox() && firebaseAuth) {
      try {
        await firebaseAuth.signOut();
      } catch (_) {}
    }
  }

  async function getAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (!isLocalSandbox() && firebaseAuth && firebaseAuth.currentUser) {
      try {
        const token = await firebaseAuth.currentUser.getIdToken();
        if (token) headers.Authorization = 'Bearer ' + token;
      } catch (_) {}
    }
    return headers;
  }

  function getActiveUser() {
    return readStorage(STORAGE_KEYS.ACTIVE_USER, null);
  }

  function setActiveUser(userObj) {
    if (!userObj) {
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_USER);
      return null;
    }
    const clean = Object.assign({
      uid: userObj.uid || getLocalUid(),
      participantId: userObj.participantId || userObj.uid || getLocalUid(),
      name: String(userObj.name || '').trim(),
      phone: String(userObj.phone || '').trim(),
      email: String(userObj.email || '').trim(),
      farm: String(userObj.farm || '').trim(),
      regionCode: String(userObj.regionCode || 'TW03').toUpperCase(),
      regionName: userObj.regionName || getRegionText(userObj.regionCode || 'TW03', false),
      providerId: userObj.providerId || '',
      entryType: userObj.entryType || 'provider',
      updatedAt: new Date().toISOString()
    }, userObj);
    writeStorage(STORAGE_KEYS.ACTIVE_USER, clean);
    return clean;
  }

  function clearActiveUser() {
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_USER);
  }

  // =========================================================================
  // 5. 毛玻璃 Toast、確認 Modal 與工作人員登入 Modal（零 alert/confirm）
  // =========================================================================

  function ensureToastContainer() {
    let container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'position-fixed top-0 start-50 translate-middle-x p-3';
      container.style.cssText = 'z-index: 99999; max-width: 92vw; width: 440px; pointer-events: none;';
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast(message, type, duration) {
    const container = ensureToastContainer();
    const kind = type || 'success';
    const ms = duration || 4200;
    const iconMap = {
      success: 'fa-circle-check text-success',
      warning: 'fa-triangle-exclamation text-warning',
      info: 'fa-circle-info text-info',
      danger: 'fa-circle-xmark text-danger'
    };
    const borderMap = {
      success: 'rgba(82, 183, 136, 0.55)',
      warning: 'rgba(255, 161, 0, 0.65)',
      info: 'rgba(0, 243, 255, 0.55)',
      danger: 'rgba(239, 68, 68, 0.7)'
    };
    const toastId = 'toast_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
    const el = document.createElement('div');
    el.id = toastId;
    el.setAttribute('role', 'alert');
    el.className = 'toast align-items-center text-white shadow-lg mb-2 show';
    el.style.cssText = [
      'pointer-events: auto;',
      'background: rgba(13, 30, 21, 0.94);',
      'backdrop-filter: blur(18px);',
      '-webkit-backdrop-filter: blur(18px);',
      'border: 1px solid ' + (borderMap[kind] || borderMap.success) + ';',
      'border-radius: 14px;',
      'box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);'
    ].join('');
    el.innerHTML =
      '<div class="d-flex align-items-center">' +
        '<div class="toast-body d-flex align-items-center gap-2">' +
          '<i class="fa-solid ' + (iconMap[kind] || iconMap.success) + ' fs-5"></i>' +
          '<span class="small fw-semibold">' + escapeHtml(message) + '</span>' +
        '</div>' +
        '<button type="button" class="btn-close btn-close-white me-2 m-auto" aria-label="Close"></button>' +
      '</div>';
    el.querySelector('.btn-close').addEventListener('click', function () {
      el.remove();
    });
    container.appendChild(el);
    setTimeout(function () {
      if (el && el.parentNode) el.remove();
    }, ms);
  }

  function showConfirmModal(options) {
    const opts = options || {};
    return new Promise(function (resolve) {
      let modalEl = document.getElementById('shumeiCoreConfirmModal');
      if (!modalEl) {
        modalEl = document.createElement('div');
        modalEl.id = 'shumeiCoreConfirmModal';
        modalEl.className = 'modal fade';
        modalEl.tabIndex = -1;
        modalEl.innerHTML =
          '<div class="modal-dialog modal-dialog-centered">' +
            '<div class="modal-content farm-modal-dialog">' +
              '<div class="farm-modal-header d-flex justify-content-between align-items-center">' +
                '<h5 class="modal-title fw-bold text-white" id="shumeiConfirmTitle"></h5>' +
                '<button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>' +
              '</div>' +
              '<div class="farm-modal-body">' +
                '<p class="text-light small mb-0" id="shumeiConfirmMessage"></p>' +
              '</div>' +
              '<div class="farm-modal-footer d-flex justify-content-end gap-2">' +
                '<button type="button" class="btn btn-sm btn-outline-light rounded-pill px-3" id="shumeiConfirmCancel" data-bs-dismiss="modal"></button>' +
                '<button type="button" class="btn btn-sm btn-primary-custom rounded-pill px-4" id="shumeiConfirmOk"></button>' +
              '</div>' +
            '</div>' +
          '</div>';
        document.body.appendChild(modalEl);
      }

      document.getElementById('shumeiConfirmTitle').textContent = opts.title || '請確認操作';
      document.getElementById('shumeiConfirmMessage').textContent = opts.message || '';
      const btnCancel = document.getElementById('shumeiConfirmCancel');
      const btnOk = document.getElementById('shumeiConfirmOk');
      btnCancel.textContent = opts.cancelText || '取消';
      btnOk.textContent = opts.confirmText || '確認';
      btnOk.className = opts.variant === 'danger'
        ? 'btn btn-sm btn-danger rounded-pill px-4 interactive'
        : 'btn btn-sm btn-primary-custom rounded-pill px-4 interactive';

      let settled = false;
      const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

      function done(val) {
        if (settled) return;
        settled = true;
        resolve(val);
      }

      btnOk.onclick = function () {
        done(true);
        modal.hide();
      };
      modalEl.addEventListener('hidden.bs.modal', function onHidden() {
        modalEl.removeEventListener('hidden.bs.modal', onHidden);
        done(false);
      });
      modal.show();
    });
  }

  function openStaffAuthModal(options) {
    const opts = options || {};
    let modalEl = document.getElementById('shumeiCoreStaffAuthModal');
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'shumeiCoreStaffAuthModal';
      modalEl.className = 'modal fade';
      modalEl.tabIndex = -1;
      modalEl.innerHTML =
        '<div class="modal-dialog modal-dialog-centered">' +
          '<div class="modal-content farm-modal-dialog">' +
            '<div class="farm-modal-header d-flex justify-content-between align-items-center">' +
              '<h5 class="modal-title fw-bold text-white"><i class="fa-solid fa-shield-halved text-warning me-2"></i>種子交換會工作人員驗證</h5>' +
              '<button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>' +
            '</div>' +
            '<div class="farm-modal-body">' +
              '<p class="small text-muted mb-3">進入前台集點卡核額、農友名冊查詢、批次上架或出口放行工作台，請輸入工作人員專屬密碼。</p>' +
              '<form id="shumeiCoreStaffForm">' +
                '<div class="mb-3">' +
                  '<label for="shumeiCoreStaffPwd" class="form-label small text-light">工作人員專屬密碼</label>' +
                  '<input type="password" id="shumeiCoreStaffPwd" class="form-control bg-dark text-white border-secondary" placeholder="請輸入工作人員密碼" autocomplete="current-password" required>' +
                '</div>' +
                '<div id="shumeiCoreStaffErr" class="alert alert-danger py-2 small d-none" role="alert"></div>' +
                '<button type="submit" id="shumeiCoreStaffSubmitBtn" class="btn btn-primary-custom w-100 rounded-pill py-2 fw-bold interactive">' +
                  '<i class="fa-solid fa-key me-1"></i> 驗證並啟用前台權限' +
                '</button>' +
              '</form>' +
              '<div id="shumeiCoreSandboxStaffWrap" class="mt-3 pt-3 border-top border-secondary border-opacity-25 d-none">' +
                '<div class="small text-info mb-2"><i class="fa-solid fa-flask me-1"></i> 偵測到本機測試環境 (localhost)，可啟用本機沙盒前台模式（僅寫入本機瀏覽器暫存，絕不觸及正式資料庫）：</div>' +
                '<button type="button" id="shumeiCoreSandboxStaffBtn" class="btn btn-outline-info w-100 rounded-pill py-2 fw-semibold interactive">' +
                  '<i class="fa-solid fa-vial-circle-check me-1"></i> 啟用本機沙盒前台模式' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';
      document.body.appendChild(modalEl);
    }

    const form = document.getElementById('shumeiCoreStaffForm');
    const pwdInput = document.getElementById('shumeiCoreStaffPwd');
    const errEl = document.getElementById('shumeiCoreStaffErr');
    const submitBtn = document.getElementById('shumeiCoreStaffSubmitBtn');
    const sandboxWrap = document.getElementById('shumeiCoreSandboxStaffWrap');
    const sandboxBtn = document.getElementById('shumeiCoreSandboxStaffBtn');

    pwdInput.value = '';
    errEl.classList.add('d-none');
    errEl.textContent = '';

    if (isLocalSandbox()) {
      sandboxWrap.classList.remove('d-none');
    } else {
      sandboxWrap.classList.add('d-none');
    }

    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

    form.onsubmit = async function (e) {
      e.preventDefault();
      errEl.classList.add('d-none');
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> 驗證中...';
      const res = await loginStaffWithPassword(pwdInput.value);
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fa-solid fa-key me-1"></i> 驗證並啟用前台權限';
      if (res.ok) {
        modal.hide();
        showToast('🛡️ 工作人員權限已啟用', 'success');
        if (typeof opts.onSuccess === 'function') opts.onSuccess(res);
      } else {
        errEl.textContent = res.error || '驗證失敗';
        errEl.classList.remove('d-none');
      }
    };

    sandboxBtn.onclick = function () {
      const res = enableLocalSandboxStaffMode();
      if (res.ok) {
        modal.hide();
        showToast('🧪 已啟用本機沙盒前台模式（僅寫入本機暫存）', 'info');
        if (typeof opts.onSuccess === 'function') opts.onSuccess(res);
      }
    };

    modal.show();
    setTimeout(function () {
      if (pwdInput) pwdInput.focus();
    }, 300);
  }

  // =========================================================================
  // 6. 統一頂部導覽列與手機底部快捷列（嚴格區分個人視角 vs 已登入工作人員視角）
  // =========================================================================

  const PERSONAL_NAV_ITEMS = [
    { key: 'checkin', href: '/seed/checkin.html', icon: 'fa-clipboard-user', label: '報到', fullLabel: '個人報到' },
    { key: 'swap', href: '/seed/swap.html', icon: 'fa-camera', label: '拍照登錄', fullLabel: '拍照登錄種子' },
    { key: 'my-seeds', href: '/seed/my-seeds.html', icon: 'fa-list-check', label: '我的清單', fullLabel: '我的提供與領取' }
  ];

  const STAFF_EXTRA_NAV_ITEM = {
    key: 'staff',
    href: '/seed/staff.html',
    icon: 'fa-shield-halved',
    label: '前台總控',
    fullLabel: '前台管理總控台'
  };

  let lastNavRenderArgs = null;

  function buildNavLinksHtml(items, activeKey) {
    return items.map(function (item) {
      const isActive = item.key === activeKey;
      const cls = isActive
        ? 'btn btn-sm rounded-pill px-3 py-1 fw-bold interactive'
        : 'btn btn-sm btn-outline-light rounded-pill px-3 py-1 interactive';
      const style = isActive
        ? 'background: linear-gradient(135deg, #1B4332, #2d6a4f); color: #00F3FF; border: 1px solid #00F3FF; box-shadow: 0 0 12px rgba(0,243,255,0.3);'
        : 'border-color: rgba(116, 198, 157, 0.35);';
      return (
        '<a href="' + item.href + '" class="' + cls + '" style="' + style + '">' +
          '<i class="fa-solid ' + item.icon + ' me-1"></i>' + item.fullLabel +
        '</a>'
      );
    }).join('');
  }

  function renderNavDom(container, activeKey, opts, isStaff) {
    const isPersonalPage = ['checkin', 'swap', 'my-seeds'].indexOf(activeKey) !== -1;
    const visibleItems = (!isPersonalPage && isStaff)
      ? PERSONAL_NAV_ITEMS.concat([STAFF_EXTRA_NAV_ITEM])
      : PERSONAL_NAV_ITEMS.slice();

    const sandboxBadge = isLocalSandbox()
      ? '<span class="badge rounded-pill ms-2" style="background:rgba(0,243,255,0.14);color:#00F3FF;border:1px solid rgba(0,243,255,0.4);font-size:0.68rem;">本機沙盒</span>'
      : '';

    let rightControlsHtml = '';
    if (!isPersonalPage) {
      rightControlsHtml = isStaff
        ? '<a href="/seed/staff.html" id="navStaffPortalLink" class="btn btn-sm btn-warning text-dark rounded-pill px-3 py-1 fw-bold interactive">' +
            '<i class="fa-solid fa-shield-check me-1"></i>前台總控台' +
          '</a>' +
          '<button id="navStaffLogoutBtn" type="button" class="btn btn-sm btn-outline-danger rounded-pill px-2 py-1 interactive" title="登出工作人員模式">' +
            '<i class="fa-solid fa-right-from-bracket"></i>' +
          '</button>'
        : '<a href="/seed/staff.html" id="navStaffPortalLink" class="btn btn-sm btn-outline-warning rounded-pill px-3 py-1 fw-bold interactive" title="工作人員管理入口">' +
            '<i class="fa-solid fa-shield-halved me-1"></i>工作人員登入' +
          '</a>';
      rightControlsHtml +=
        '<a href="/farm/natural-farm.html" class="btn btn-sm btn-outline-secondary rounded-pill px-2 py-1 text-light" title="返回秀明自然農法首頁">' +
          '<i class="fa-solid fa-house"></i>' +
        '</a>';
    }

    container.innerHTML =
      '<div class="container d-flex justify-content-between align-items-center flex-wrap gap-2">' +
        '<div class="d-flex align-items-center gap-2">' +
          '<a href="/seed/checkin.html" class="farm-brand">' +
            '<div class="farm-brand-logo"><img src="/logo.png" alt="Shumei Logo"></div>' +
            '<div>' +
              '<div class="d-flex align-items-center" style="font-size: 1rem; font-weight: 700; color: #fff;">' +
                escapeHtml(opts.title || '秀明種子交換會') + sandboxBadge +
              '</div>' +
              '<div style="font-size: 0.72rem; color: var(--farm-cyan-neon); font-weight: 600;">' +
                escapeHtml(opts.subtitle || 'Shumei Seed Exchange') +
              '</div>' +
            '</div>' +
          '</a>' +
        '</div>' +
        '<nav class="d-none d-md-flex align-items-center gap-2 flex-wrap" aria-label="種子交換會主導覽">' +
          buildNavLinksHtml(visibleItems, activeKey) +
        '</nav>' +
        '<div class="d-flex align-items-center gap-2">' +
          '<span id="navUserQuotaBadge" class="badge rounded-pill d-none" style="background:rgba(255,161,0,0.18);color:#FFA100;border:1px solid rgba(255,161,0,0.45);padding:6px 10px;"></span>' +
          rightControlsHtml +
        '</div>' +
      '</div>';

    // Mobile floating glass bottom bar (strictly personal items when !isStaff)
    let bottomNav = document.getElementById('seedExchangeBottomNav');
    if (!bottomNav) {
      bottomNav = document.createElement('nav');
      bottomNav.id = 'seedExchangeBottomNav';
      bottomNav.className = 'bottom-nav d-md-none';
      bottomNav.setAttribute('aria-label', '手機快速導覽');
      document.body.appendChild(bottomNav);
    }
    bottomNav.innerHTML = visibleItems.map(function (item) {
      const activeCls = item.key === activeKey ? ' active' : '';
      return (
        '<a href="' + item.href + '" class="bottom-nav-item' + activeCls + '">' +
          '<i class="fa-solid ' + item.icon + ' mb-1" style="font-size:1.05rem;"></i>' +
          '<span>' + item.label + '</span>' +
        '</a>'
      );
    }).join('');

    const logoutBtn = document.getElementById('navStaffLogoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async function () {
        const confirmed = await showConfirmModal({
          title: '登出工作人員模式',
          message: '確定要登出工作人員前台權限嗎？',
          confirmText: '登出前台',
          variant: 'danger'
        });
        if (confirmed) {
          await logoutStaff();
          await refreshNavStaffBadge();
          showToast('已登出工作人員模式', 'info');
          if (typeof opts.onStaffStateChange === 'function') opts.onStaffStateChange(false);
        }
      });
    }
  }

  function renderExchangeNav(containerId, activeKey, options) {
    const opts = options || {};
    const container = document.getElementById(containerId);
    if (!container) return;

    lastNavRenderArgs = { containerId: containerId, activeKey: activeKey, opts: opts };
    // 先依同步可知狀態渲染（預設未登入只顯示個人頁面，絕不閃現工作人員入口）
    const initialStaffGuess = isLocalSandbox() && sessionStorage.getItem(STORAGE_KEYS.SANDBOX_STAFF) === 'true';
    renderNavDom(container, activeKey, opts, initialStaffGuess);

    isStaffAuthenticated().then(function (isStaff) {
      if (isStaff !== initialStaffGuess) {
        renderNavDom(container, activeKey, opts, isStaff);
      }
    }).catch(function () {});
  }

  async function refreshNavStaffBadge() {
    if (!lastNavRenderArgs) return;
    const container = document.getElementById(lastNavRenderArgs.containerId);
    if (!container) return;
    const isStaff = await isStaffAuthenticated();
    renderNavDom(container, lastNavRenderArgs.activeKey, lastNavRenderArgs.opts, isStaff);
  }

  function updateNavQuotaPill(participant) {
    const pill = document.getElementById('navUserQuotaBadge');
    if (!pill) return;
    if (!participant || !participant.name) {
      pill.classList.add('d-none');
      return;
    }
    const stats = getParticipantQuotaStats(participant);
    pill.classList.remove('d-none');
    pill.innerHTML =
      '<i class="fa-solid fa-user-check me-1"></i>' +
      escapeHtml(participant.name) + ' ｜ 剩 <strong>' + stats.remainingQuota + '</strong> / ' + stats.totalQuota + ' 包';
  }

  // =========================================================================
  // 7. 農友名冊查驗 (民眾安全 API / 前台名冊查詢)
  // =========================================================================

  async function verifyProviderIdentity(name, phone) {
    const cleanName = String(name || '').trim();
    const cleanPhone = normalizePhone(phone);
    if (!cleanName || !cleanPhone) {
      return { ok: false, matched: false, message: '請輸入提供者姓名與聯絡電話' };
    }

    if (!isLocalSandbox()) {
      try {
        const resp = await fetch(FUNCTIONS_BASE + '/verifySeedProvider', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: cleanName, phone: cleanPhone })
        });
        if (resp.ok) {
          const data = await resp.json();
          return data;
        }
      } catch (err) {
        console.warn('[SeedCore] verifySeedProvider unreachable, using fallback:', err && err.message);
      }
    }

    // 本機沙盒或函式尚未部署時，比對已報到名單與 2025 歷史統計
    const participants = await listParticipantsLocalOnly();
    const match = participants.find(function (p) {
      return String(p.name || '').trim() === cleanName &&
        (!p.phone || normalizePhone(p.phone) === cleanPhone);
    });
    const members2025 = readStorage(STORAGE_KEYS.MEMBERS_2025, []);
    const histMatch = members2025.find(function (m) {
      return String(m.name || '').trim() === cleanName;
    }) || null;

    if (match) {
      return {
        ok: true,
        matched: true,
        provider: {
          id: match.providerId || match.id,
          name: match.name,
          farm: match.farm || '',
          regionCode: match.regionCode || 'TW03',
          regionName: match.regionName || getRegionText(match.regionCode || 'TW03', false),
          phoneMasked: cleanPhone.length >= 7 ? cleanPhone.slice(0, 4) + '***' + cleanPhone.slice(-3) : '***'
        },
        history2025: histMatch,
        fallback: true
      };
    }

    return {
      ok: true,
      matched: false,
      provider: null,
      history2025: histMatch,
      message: '未於既有農友名冊中找到吻合資料，可直接建立本次新報到紀錄。',
      fallback: true
    };
  }

  async function searchProvidersStaff(query) {
    const q = String(query || '').trim();
    const qLower = q.toLowerCase();
    const qDigits = normalizePhone(q);

    if (!isLocalSandbox() && await isStaffAuthenticated()) {
      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(FUNCTIONS_BASE + '/searchSeedProviders', {
          method: 'POST',
          headers: headers,
          body: JSON.stringify({ query: q, limit: 30 })
        });
        if (resp.ok) {
          const data = await resp.json();
          const list = (data && data.ok) ? (data.results || data.providers) : null;
          if (Array.isArray(list)) {
            return list;
          }
        }
      } catch (err) {
        console.warn('[SeedCore] searchSeedProviders API fallback to Firestore:', err && err.message);
      }

      if (firebaseDb) {
        try {
          const snap = await firebaseDb.collection('seed_providers_registry').limit(300).get();
          const all = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
          return all.filter(function (p) {
            if (!q) return true;
            return String(p.name || '').toLowerCase().indexOf(qLower) !== -1 ||
              String(p.farm || '').toLowerCase().indexOf(qLower) !== -1 ||
              String(p.id || '').toLowerCase().indexOf(qLower) !== -1 ||
              (qDigits && normalizePhone(p.phone).indexOf(qDigits) !== -1);
          }).slice(0, 30);
        } catch (err) {
          console.warn('[SeedCore] seed_providers_registry read fallback:', err && err.message);
        }
      }
    }

    // 沙盒或離線回退：以已報到提供者 + 2025 統計清單作為可查結果
    const parts = readStorage(STORAGE_KEYS.PARTICIPANTS, []);
    const hist = readStorage(STORAGE_KEYS.MEMBERS_2025, []);
    const map = {};
    parts.forEach(function (p) {
      map[p.name] = {
        id: p.providerId || p.id,
        name: p.name,
        phone: p.phone || '',
        farm: p.farm || '',
        regionCode: p.regionCode || 'TW03',
        regionName: p.regionName || getRegionText(p.regionCode || 'TW03', false),
        history2025: null
      };
    });
    hist.forEach(function (h) {
      if (map[h.name]) {
        map[h.name].history2025 = h;
      } else {
        map[h.name] = {
          id: h.id,
          name: h.name,
          phone: '',
          farm: '',
          regionCode: 'TW03',
          regionName: '新北市',
          history2025: h
        };
      }
    });
    return Object.values(map).filter(function (item) {
      if (!q) return true;
      return String(item.name || '').toLowerCase().indexOf(qLower) !== -1 ||
        String(item.farm || '').toLowerCase().indexOf(qLower) !== -1 ||
        String(item.id || '').toLowerCase().indexOf(qLower) !== -1 ||
        (qDigits && normalizePhone(item.phone).indexOf(qDigits) !== -1);
    }).slice(0, 30);
  }

  // =========================================================================
  // 8. 報到人員與額度管理 (`exchange_participants`)
  // =========================================================================

  function normalizeParticipant(raw) {
    if (!raw) return null;
    const quota = Math.max(0, parseInt(raw.quota, 10) || 0);
    const claimedItems = Array.isArray(raw.claimedItems) ? raw.claimedItems : [];
    const selectedBags = Array.isArray(raw.selectedBags) ? raw.selectedBags : [];
    const derivedUsed = claimedItems.reduce(function (sum, item) {
      return sum + (parseInt(item.quantity, 10) || 1);
    }, 0);
    const usedQuota = typeof raw.usedQuota === 'number'
      ? Math.max(0, raw.usedQuota)
      : Math.max(derivedUsed, selectedBags.length);
    return Object.assign({}, raw, {
      id: raw.id || raw.uid || generateId('part'),
      uid: raw.uid || raw.id || '',
      name: String(raw.name || '').trim(),
      phone: String(raw.phone || '').trim(),
      email: String(raw.email || '').trim(),
      farm: String(raw.farm || '').trim(),
      regionCode: String(raw.regionCode || 'TW03').toUpperCase(),
      regionName: raw.regionName || getRegionText(raw.regionCode || 'TW03', false),
      entryType: raw.entryType || 'provider',
      seedName: String(raw.seedName || ''),
      variety: String(raw.variety || ''),
      weight: parseInt(raw.weight, 10) || 0,
      quota: quota,
      usedQuota: usedQuota,
      selectedBags: selectedBags,
      claimedItems: claimedItems,
      stampCardCode: String(raw.stampCardCode || ''),
      stampPoints: parseInt(raw.stampPoints, 10) || 0,
      stampCardVerified: Boolean(raw.stampCardVerified),
      providerVerified: Boolean(raw.providerVerified),
      status: raw.status || 'pending',
      eventSession: raw.eventSession || CURRENT_EVENT_SESSION,
      quotaLogs: Array.isArray(raw.quotaLogs) ? raw.quotaLogs : [],
      notes: String(raw.notes || '')
    });
  }

  function getParticipantQuotaStats(participant) {
    const p = normalizeParticipant(participant);
    if (!p) {
      return {
        totalQuota: 0,
        usedQuota: 0,
        remainingQuota: 0,
        canEnterSelection: false,
        statusLabel: '尚未報到',
        statusTone: 'secondary'
      };
    }
    const remaining = Math.max(0, p.quota - p.usedQuota);
    const canEnter = p.status === 'active' && remaining > 0;
    let statusLabel = '待核對額度';
    let statusTone = 'warning';
    if (p.status === 'completed') {
      statusLabel = '已完成核銷離場';
      statusTone = 'info';
    } else if (p.status === 'active' && remaining > 0) {
      statusLabel = '可入場挑選';
      statusTone = 'success';
    } else if (p.status === 'active' && remaining === 0) {
      statusLabel = '額度已用畢';
      statusTone = 'warning';
    } else if (p.entryType === 'stamp_card' && !p.stampCardVerified) {
      statusLabel = '集點卡待核對';
      statusTone = 'warning';
    }
    return {
      totalQuota: p.quota,
      usedQuota: p.usedQuota,
      remainingQuota: remaining,
      canEnterSelection: canEnter,
      statusLabel: statusLabel,
      statusTone: statusTone
    };
  }

  function listParticipantsLocalOnly() {
    return readStorage(STORAGE_KEYS.PARTICIPANTS, []).map(normalizeParticipant);
  }

  function upsertLocalParticipant(record) {
    const norm = normalizeParticipant(record);
    const list = listParticipantsLocalOnly();
    const idx = list.findIndex(function (p) { return p.id === norm.id; });
    if (idx >= 0) {
      list[idx] = norm;
    } else {
      list.unshift(norm);
    }
    writeStorage(STORAGE_KEYS.PARTICIPANTS, list);
    return norm;
  }

  async function listParticipants() {
    const localList = listParticipantsLocalOnly();
    if (isLocalSandbox() || !firebaseDb) {
      return localList;
    }

    const isStaff = await isStaffAuthenticated();
    try {
      if (isStaff) {
        const snap = await firebaseDb.collection('exchange_participants').get();
        const remote = snap.docs.map(function (d) {
          return normalizeParticipant(Object.assign({ id: d.id }, d.data()));
        });
        remote.sort(function (a, b) {
          return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''));
        });
        writeStorage(STORAGE_KEYS.PARTICIPANTS, remote);
        return remote;
      }
      const user = await ensureSignedIn();
      if (user && user.uid) {
        const docSnap = await firebaseDb.collection('exchange_participants').doc(user.uid).get();
        if (docSnap.exists) {
          const item = normalizeParticipant(Object.assign({ id: docSnap.id }, docSnap.data()));
          upsertLocalParticipant(item);
          return [item];
        }
      }
    } catch (err) {
      console.warn('[SeedCore] listParticipants fallback:', err && err.message);
    }
    return localList;
  }

  async function getParticipantById(participantId) {
    if (!participantId) return null;
    const localList = listParticipantsLocalOnly();
    const localMatch = localList.find(function (p) {
      return p.id === participantId || p.uid === participantId;
    }) || null;

    if (isLocalSandbox() || !firebaseDb) {
      return localMatch;
    }

    try {
      const snap = await firebaseDb.collection('exchange_participants').doc(participantId).get();
      if (snap.exists) {
        const item = normalizeParticipant(Object.assign({ id: snap.id }, snap.data()));
        upsertLocalParticipant(item);
        return item;
      }
    } catch (err) {
      console.warn('[SeedCore] getParticipantById fallback:', err && err.message);
    }
    return localMatch;
  }

  function getProviderCurrentPackages(name, uid) {
    const cleanName = String(name || '').trim();
    const cleanUid = String(uid || '').trim();
    if (!cleanName && !cleanUid) return { batchCount: 0, totalPackages: 0 };

    const vault = readStorage(STORAGE_KEYS.TEMP_VAULT, []);
    const catalog = readStorage(STORAGE_KEYS.PUBLIC_CATALOG, []);
    const provideCurrent = readStorage(STORAGE_KEYS.PROVIDE, []).filter(function (p) {
      return !p.isHistorical && p.eventSession !== HISTORICAL_SESSION;
    });

    const merged = mergeById(vault, mergeById(catalog, provideCurrent));
    const matched = merged.filter(function (item) {
      if (item.status === 'rejected') return false;
      const byName = cleanName && (
        String(item.providerName || '').trim() === cleanName ||
        String(item.provider || '').trim() === cleanName ||
        String(item.providerAlias || '').trim() === cleanName
      );
      const byUid = cleanUid && (
        String(item.uid || '').trim() === cleanUid ||
        String(item.providerUid || '').trim() === cleanUid
      );
      return Boolean(byName || byUid);
    });

    const totalPackages = matched.reduce(function (sum, item) {
      const pkgs = parseInt(item.packages != null ? item.packages : item.numberOfPackages, 10) || 0;
      return sum + Math.max(0, pkgs);
    }, 0);

    return {
      batchCount: matched.length,
      totalPackages: totalPackages
    };
  }

  async function registerParticipant(payload) {
    let user = await ensureSignedIn();
    const isStaff = await isStaffAuthenticated();
    const nowIso = new Date().toISOString();
    const isStaffWalkin = Boolean(payload.asStaffWalkin && isStaff);
    const cleanName = String(payload.name || '').trim();
    const rawStampPoints = parseInt(payload.stampPoints, 10) || 0;
    const requestedEntryType = payload.entryType || 'provider';
    const requestedWalkinQuota = Math.max(0, parseInt(payload.quota, 10) || 0);

    // 集點卡規則強制檢核：最高 5 點（最多 5 包）
    if (rawStampPoints > STAMP_CARD_MAX_POINTS) {
      return {
        ok: false,
        code: 'STAMP_CARD_LIMIT_EXCEEDED',
        error: '集點卡最高 5 點（最多換 5 包），請確認集點卡點數！'
      };
    }
    if (isStaffWalkin && requestedEntryType === 'stamp_card' && requestedWalkinQuota > STAMP_CARD_MAX_POINTS) {
      return {
        ok: false,
        code: 'STAMP_CARD_LIMIT_EXCEEDED',
        error: '集點卡最高 5 點（最多核發 5 包額度），已攔截超額核發！'
      };
    }

    let docId = payload.id || (isStaffWalkin ? generateId('walkin') : user.uid);
    let existing = await getParticipantById(docId);
    let effectiveUid = isStaffWalkin ? (payload.uid || docId) : user.uid;

    // 防護：同裝置切換為不同姓名報到者時，絕不可覆寫前一位紀錄或繼承其額度與集點卡狀態！
    if (existing && existing.name && cleanName && existing.name !== cleanName) {
      if (isLocalSandbox() || isStaff) {
        docId = generateId(isStaffWalkin ? 'walkin' : 'part');
        effectiveUid = docId;
        existing = null;
      } else if (firebaseAuth && firebaseAuth.currentUser && firebaseAuth.currentUser.isAnonymous) {
        try {
          await firebaseAuth.signOut();
          const freshCred = await firebaseAuth.signInAnonymously();
          user = freshCred.user;
          docId = user.uid;
          effectiveUid = user.uid;
          existing = null;
        } catch (err) {
          return {
            ok: false,
            error: '此裝置尚保留前一位報到者「' + existing.name + '」的紀錄，無法直接覆寫，請改由前台代客報到。'
          };
        }
      } else {
        return {
          ok: false,
          error: '目前帳號已綁定「' + existing.name + '」的報到紀錄，為避免覆寫他人額度，請由工作人員前台代客報到或切換帳號。'
        };
      }
    }

    const regionCode = String(payload.regionCode || (existing && existing.regionCode) || 'TW03').toUpperCase();
    const regionName = payload.regionName || getRegionText(regionCode, false);
    const initialQuota = isStaffWalkin
      ? Math.max(0, parseInt(payload.quota, 10) || 0)
      : (existing ? existing.quota : 0);
    const initialStatus = isStaffWalkin
      ? (initialQuota > 0 ? 'active' : 'pending')
      : (existing ? existing.status : 'pending');

    const record = normalizeParticipant({
      id: docId,
      uid: effectiveUid,
      name: cleanName,
      phone: String(payload.phone || '').trim(),
      email: String(payload.email || '').trim(),
      farm: String(payload.farm || '').trim(),
      regionCode: regionCode,
      regionName: regionName,
      providerId: payload.providerId || (existing && existing.providerId) || '',
      providerVerified: Boolean(payload.providerVerified || (existing && existing.providerVerified)),
      entryType: payload.entryType || (existing && existing.entryType) || 'provider',
      seedName: String(payload.seedName || (existing && existing.seedName) || ''),
      variety: String(payload.variety || (existing && existing.variety) || ''),
      weight: parseInt(payload.weight, 10) || (existing ? existing.weight : 0),
      quota: initialQuota,
      usedQuota: existing ? existing.usedQuota : 0,
      selectedBags: existing ? existing.selectedBags : [],
      claimedItems: existing ? existing.claimedItems : [],
      stampCardCode: String(payload.stampCardCode || (existing && existing.stampCardCode) || '').trim(),
      stampPoints: parseInt(payload.stampPoints, 10) || (existing ? existing.stampPoints : 0),
      stampCardVerified: isStaffWalkin
        ? Boolean(payload.stampCardVerified)
        : Boolean(existing && existing.stampCardVerified),
      status: initialStatus,
      eventSession: CURRENT_EVENT_SESSION,
      notes: String(payload.notes || (existing && existing.notes) || '').trim(),
      quotaLogs: existing ? existing.quotaLogs : (isStaffWalkin && initialQuota > 0
        ? [{ delta: initialQuota, reason: payload.reason || '前台報到核發額度', at: nowIso, by: payload.staffName || '前台人員' }]
        : []),
      createdAt: (existing && existing.createdAt) || nowIso,
      updatedAt: nowIso
    });

    upsertLocalParticipant(record);

    if (!isStaffWalkin) {
      setActiveUser({
        uid: record.uid,
        participantId: record.id,
        name: record.name,
        phone: record.phone,
        email: record.email,
        farm: record.farm,
        regionCode: record.regionCode,
        regionName: record.regionName,
        providerId: record.providerId,
        entryType: record.entryType
      });
    }

    if (!isLocalSandbox() && firebaseDb) {
      try {
        const firestoreDoc = Object.assign({}, record);
        delete firestoreDoc.id;
        if (!isStaff) {
          firestoreDoc.providerVerified = false;
          firestoreDoc.stampCardVerified = false;
          delete firestoreDoc.verifiedBy;
          delete firestoreDoc.verifiedAt;
          delete firestoreDoc.checkedOutBy;
          delete firestoreDoc.checkedOutAt;
        }
        if (!existing) {
          await firebaseDb.collection('exchange_participants').doc(docId).set(firestoreDoc);
        } else if (isStaff) {
          await firebaseDb.collection('exchange_participants').doc(docId).set(firestoreDoc, { merge: true });
        } else if (existing.status === 'pending') {
          await firebaseDb.collection('exchange_participants').doc(docId).update({
            name: record.name,
            phone: record.phone,
            email: record.email,
            farm: record.farm,
            regionCode: record.regionCode,
            regionName: record.regionName,
            seedName: record.seedName,
            variety: record.variety,
            weight: record.weight,
            entryType: record.entryType,
            stampCardCode: record.stampCardCode,
            stampPoints: record.stampPoints,
            notes: record.notes,
            updatedAt: nowIso
          });
        }
      } catch (err) {
        console.warn('[SeedCore] Firestore registerParticipant fallback:', err && err.message);
      }
    }

    return { ok: true, participant: record };
  }

  async function grantParticipantQuota(options) {
    const opts = options || {};
    const participantId = opts.participantId;
    if (!participantId) return { ok: false, error: '缺少報到人員編號' };

    const isStaff = await isStaffAuthenticated();
    if (!isStaff) return { ok: false, error: '此操作僅限工作人員前台權限' };

    const target = await getParticipantById(participantId);
    if (!target) return { ok: false, error: '找不到該位報到人員紀錄' };

    const nowIso = new Date().toISOString();
    let newQuota = target.quota;
    let delta = 0;
    if (typeof opts.setQuota === 'number' && !isNaN(opts.setQuota)) {
      newQuota = Math.max(0, Math.floor(opts.setQuota));
      delta = newQuota - target.quota;
    } else {
      delta = Math.floor(parseInt(opts.addQuota, 10) || 0);
      newQuota = Math.max(0, target.quota + delta);
    }

    const isStampGrant = target.entryType === 'stamp_card' || Boolean(opts.verifyStampCard);
    if (opts.stampPoints !== undefined && (parseInt(opts.stampPoints, 10) || 0) > STAMP_CARD_MAX_POINTS) {
      return {
        ok: false,
        code: 'STAMP_CARD_LIMIT_EXCEEDED',
        error: '集點卡最高 5 點（最多換 5 包），不可超過 5 點！'
      };
    }
    if (isStampGrant && newQuota > STAMP_CARD_MAX_POINTS) {
      return {
        ok: false,
        code: 'STAMP_CARD_LIMIT_EXCEEDED',
        error: '集點卡最高 5 點（累計額度上限 5 包），目前已有 ' + target.quota + ' 包，不可核發至 ' + newQuota + ' 包！'
      };
    }

    const logEntry = {
      delta: delta,
      newQuota: newQuota,
      reason: opts.reason || (opts.verifyStampCard ? '前台核對集點卡發放額度' : '前台核發/調整額度'),
      by: opts.staffName || '前台工作人員',
      at: nowIso
    };

    const updated = normalizeParticipant(Object.assign({}, target, {
      quota: newQuota,
      status: newQuota > target.usedQuota ? 'active' : (target.status === 'pending' && newQuota > 0 ? 'active' : target.status),
      stampCardVerified: opts.verifyStampCard ? true : target.stampCardVerified,
      stampCardCode: opts.stampCardCode !== undefined ? String(opts.stampCardCode) : target.stampCardCode,
      stampPoints: opts.stampPoints !== undefined ? (parseInt(opts.stampPoints, 10) || 0) : target.stampPoints,
      verifiedBy: opts.staffName || '前台工作人員',
      verifiedAt: nowIso,
      quotaLogs: (target.quotaLogs || []).concat([logEntry]),
      updatedAt: nowIso
    }));

    // Call Cloud Function on production first, fallback to direct Firestore update
    if (!isLocalSandbox()) {
      let syncedViaApi = false;
      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(FUNCTIONS_BASE + '/grantParticipantQuota', {
          method: 'POST',
          headers: headers,
          body: JSON.stringify({
            participantId: participantId,
            mode: typeof opts.setQuota === 'number' ? 'set' : 'add',
            quota: typeof opts.setQuota === 'number' ? newQuota : Math.max(0, delta),
            entryType: updated.entryType,
            stampCardVerified: Boolean(updated.stampCardVerified),
            stampCardCode: updated.stampCardCode,
            stampPoints: updated.stampPoints,
            reason: logEntry.reason,
            staffName: logEntry.by
          })
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.ok) syncedViaApi = true;
        }
      } catch (err) {
        console.warn('[SeedCore] grantParticipantQuota API fallback:', err && err.message);
      }

      if (!syncedViaApi && firebaseDb) {
        try {
          await firebaseDb.collection('exchange_participants').doc(participantId).update({
            quota: updated.quota,
            status: updated.status,
            stampCardVerified: updated.stampCardVerified,
            stampCardCode: updated.stampCardCode,
            stampPoints: updated.stampPoints,
            verifiedBy: updated.verifiedBy,
            verifiedAt: updated.verifiedAt,
            quotaLogs: updated.quotaLogs,
            updatedAt: updated.updatedAt
          });
        } catch (err) {
          console.warn('[SeedCore] Firestore grantParticipantQuota fallback:', err && err.message);
        }
      }
    }

    upsertLocalParticipant(updated);
    return { ok: true, participant: updated };
  }

  // =========================================================================
  // 9. 批次匯入已整理種子解析與上傳引擎 (CSV / JSON / Excel 貼上表格)
  // =========================================================================

  function parseCsvRows(text, delimiter) {
    const rows = [];
    let currentRow = [];
    let currentCell = '';
    let inQuotes = false;
    const sep = delimiter || ',';

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      const next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          currentCell += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          currentCell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === sep) {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentCell.trim());
        if (currentRow.some(function (c) { return c !== ''; })) rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        i += 1;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentCell.trim());
        if (currentRow.some(function (c) { return c !== ''; })) rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }
    currentRow.push(currentCell.trim());
    if (currentRow.some(function (c) { return c !== ''; })) rows.push(currentRow);
    return rows;
  }

  const HEADER_ALIASES = {
    seedName: ['作物名稱', '品種名稱', '種子名稱', '品名', '作物', 'seedname', 'cropname', 'varietyname', 'name'],
    variety: ['品種特徵', '副品種', '俗名', '品系', 'subvariety', 'variety'],
    familyCode: ['科別', '植物科屬', '植物科別', '科屬碼', '科屬', 'family', 'familycode', 'cropfamilycode', 'cropfamilyname'],
    varietyCode: ['品種簡碼', '簡碼', 'varietycode'],
    methodCode: ['農法', '農法代碼', '農法類型', 'method', 'methodcode', 'farmingmethod', 'farmingmethodcode'],
    regionCode: ['採種地區', '採種縣市', '縣市', '產地', '產地區域', '地區', 'region', 'regioncode', 'county'],
    harvestDate: ['採種年月', '採收年月', '採收日期', '採種年份', 'harvestdate', 'harvestyear', 'date'],
    generation: ['代數', '世代', '留種世代', '自家採種世代', 'generation'],
    packages: ['包數', '分裝包數', '帶來數量', '數量', 'packages', 'numberofpackages', 'qty', 'quantity'],
    grams: ['重量', '總重量', '公克', '克重', 'grams', 'weight'],
    providerName: ['提供者', '提供農友', '農友', '姓名', 'provider', 'providername'],
    farm: ['農莊', '分會', '單位', 'farm'],
    storageLocation: ['儲位', '庫位', 'storagelocation', 'storage'],
    seedCode: ['官方編碼', '長編碼', '編碼', '包裝編號', 'seedcode', 'officialcode', 'packagingnumber', 'tempcode'],
    notes: ['備註', '心得', '特性', '故事', 'notes', 'note']
  };

  function matchHeaderField(rawHeader) {
    const clean = String(rawHeader || '')
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase()
      .replace(/[\s*()（）\-_]/g, '');
    const keys = Object.keys(HEADER_ALIASES);
    for (let i = 0; i < keys.length; i += 1) {
      const field = keys[i];
      const aliases = HEADER_ALIASES[field];
      for (let j = 0; j < aliases.length; j += 1) {
        const aliasNorm = aliases[j].toLowerCase().replace(/[\s*()（）\-_]/g, '');
        if (clean === aliasNorm || (aliasNorm.length >= 2 && clean.indexOf(aliasNorm) !== -1)) {
          return field;
        }
      }
    }
    return null;
  }

  function normalizeBatchRow(rawObj, index, defaultProvider, seqStart) {
    const tax = getTaxonomy();
    const errors = [];
    const warnings = [];

    const seedName = String(rawObj.seedName || rawObj.cropName || rawObj.varietyName || rawObj.name || '').trim();
    if (!seedName) {
      errors.push('缺少作物／品種名稱');
    }

    // 1. 解析是否已提供完整官方長編碼
    const providedCode = String(rawObj.seedCode || rawObj.officialCode || rawObj.packagingNumber || '').trim().toUpperCase();
    let parsedProvided = null;
    if (providedCode && tax && typeof tax.parseOfficialCode === 'function') {
      const p = tax.parseOfficialCode(providedCode);
      if (p.valid) parsedProvided = p;
    }

    // 2. 科屬推導
    let famInfo = null;
    if (rawObj.familyCode && tax) {
      famInfo = tax.getFamilyInfo(rawObj.familyCode);
    }
    if (!famInfo && parsedProvided && parsedProvided.family) {
      famInfo = parsedProvided.family;
    }
    if (!famInfo && seedName && tax && typeof tax.findStandardVarieties === 'function') {
      const matches = tax.findStandardVarieties(seedName);
      if (matches.length > 0) {
        famInfo = tax.getFamilyInfo(matches[0].familyCode);
      }
    }
    if (!famInfo) {
      famInfo = (tax && tax.FAMILIES && tax.FAMILIES.ZZ) || { code: 'ZZ', name: '特用林木 其他科屬', latin: 'Miscellaneous' };
      if (seedName) warnings.push('未指明科屬，暫歸類為 ZZ 特用林木 其他科屬');
    }

    // 3. 農法推導
    let methInfo = (tax && tax.getMethodInfo(rawObj.methodCode)) || null;
    if (!methInfo && parsedProvided && parsedProvided.method) methInfo = parsedProvided.method;
    if (!methInfo) methInfo = (tax && tax.FARMING_METHODS && tax.FARMING_METHODS.S) || { code: 'S', name: '秀明自然農法' };

    // 4. 採種地區推導（無括號）
    let regInfo = null;
    if (rawObj.regionCode && tax) {
      regInfo = tax.getRegionInfo(rawObj.regionCode) || tax.normalizeRegionFromAddress(rawObj.regionCode);
    }
    if (!regInfo && parsedProvided && parsedProvided.region) regInfo = parsedProvided.region;
    if (!regInfo && defaultProvider && defaultProvider.regionCode && tax) {
      regInfo = tax.getRegionInfo(defaultProvider.regionCode);
    }
    if (!regInfo) {
      regInfo = (tax && tax.TAIWAN_REGIONS_MAP && tax.TAIWAN_REGIONS_MAP.TW03) || { code: 'TW03', name: '新北市' };
      warnings.push('未指明採種地區，預設套用 TW03 新北市');
    }

    // 5. 採收年月
    const rawHarvest = String(rawObj.harvestDate || (parsedProvided && parsedProvided.harvestDate) || '').trim();
    const yymm = tax ? tax.formatHarvestYYMM(rawHarvest) : '2605';
    const harvestDate = '20' + yymm.slice(0, 2) + '-' + yymm.slice(2, 4);

    // 6. 品種簡碼與官方編碼
    const varietyCode = (rawObj.varietyCode && /^[A-Za-z0-9]{2,5}$/.test(String(rawObj.varietyCode).trim()))
      ? String(rawObj.varietyCode).trim().toUpperCase()
      : (parsedProvided ? parsedProvided.varietyCode : (tax ? tax.deriveVarietyCode(seedName, famInfo.code) : 'VA'));

    const seqNum = (seqStart || 1) + index;
    const isOfficialMode = Boolean(rawObj.asOfficialCode || parsedProvided);
    const finalCode = parsedProvided
      ? parsedProvided.code
      : (tax
        ? tax.generateOfficialCode({
            familyCode: famInfo.code,
            varietyCode: varietyCode,
            varietyName: seedName,
            methodCode: methInfo.code,
            regionCode: regInfo.code,
            harvestDate: harvestDate,
            seq: seqNum,
            isTemp: !isOfficialMode
          })
        : famInfo.code + '-' + varietyCode + '-' + methInfo.code + '-' + regInfo.code + '-' + yymm + '-' + String(seqNum).padStart(3, '0'));

    const packages = Math.max(1, parseInt(rawObj.packages, 10) || 5);
    const grams = Math.max(0, parseInt(rawObj.grams, 10) || (packages * 5));
    const generation = Math.max(1, parseInt(rawObj.generation, 10) || 3);
    const providerName = String(rawObj.providerName || (defaultProvider && defaultProvider.name) || '現場整理種子').trim();
    const storageLocation = String(rawObj.storageLocation || 'ST-04').trim().toUpperCase();

    if (tax && typeof tax.validateOfficialCode === 'function') {
      const validation = tax.validateOfficialCode(finalCode);
      if (!validation.valid) {
        validation.errors.forEach(function (err) { errors.push(err); });
      }
    }

    return {
      rowIndex: index + 1,
      selected: errors.length === 0,
      valid: errors.length === 0,
      errors: errors,
      warnings: warnings,
      seedName: seedName,
      variety: String(rawObj.variety || '').trim(),
      familyCode: famInfo.code,
      familyName: famInfo.name,
      scientificName: famInfo.latin || 'Plantae',
      varietyCode: varietyCode,
      methodCode: methInfo.code,
      methodName: methInfo.name,
      regionCode: regInfo.code,
      regionName: regInfo.name,
      harvestDate: harvestDate,
      generation: generation,
      packages: packages,
      grams: grams,
      providerName: providerName,
      farm: String(rawObj.farm || (defaultProvider && defaultProvider.farm) || '').trim(),
      storageLocation: /^ST-0[1-4]$/.test(storageLocation) ? storageLocation : 'ST-04',
      seedCode: finalCode,
      tempId: tax ? tax.generateTempReceiptId(harvestDate, seqNum) : ('TMP-' + yymm + '-' + String(seqNum).padStart(3, '0')),
      notes: String(rawObj.notes || '').trim()
    };
  }

  function parseBatchSeedInput(rawText, options) {
    const opts = options || {};
    const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!text) return { ok: false, error: '請貼上表格內容或上傳 CSV / JSON 檔案', rows: [] };

    const existingCount = readStorage(STORAGE_KEYS.PUBLIC_CATALOG, []).length;
    const seqStart = opts.seqStart || (existingCount + 1);
    const defaultProvider = opts.defaultProvider || getActiveUser();

    // 1. JSON detection
    if (text.startsWith('[') || text.startsWith('{')) {
      try {
        const parsed = JSON.parse(text);
        const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.items) ? parsed.items : (Array.isArray(parsed.seeds) ? parsed.seeds : [parsed]));
        const rows = arr.map(function (obj, idx) {
          return normalizeBatchRow(Object.assign({}, obj, { asOfficialCode: opts.asOfficialCode }), idx, defaultProvider, seqStart);
        });
        return { ok: true, format: 'json', rows: rows };
      } catch (err) {
        return { ok: false, error: 'JSON 格式解析失敗：' + err.message, rows: [] };
      }
    }

    // 2. Auto-detect TSV (Excel / Google Sheets copy-paste) vs CSV
    const firstLine = text.split(/\r?\n/)[0] || '';
    const delimiter = firstLine.indexOf('\t') !== -1 ? '\t' : ',';
    const matrix = parseCsvRows(text, delimiter);
    if (matrix.length === 0) {
      return { ok: false, error: '未偵測到任何資料列', rows: [] };
    }

    // Check whether row 0 is a header row
    const mappedHeaders = matrix[0].map(matchHeaderField);
    const matchedHeaderCount = mappedHeaders.filter(Boolean).length;

    let dataRows;
    let colFields;
    if (matchedHeaderCount >= 2) {
      colFields = mappedHeaders;
      dataRows = matrix.slice(1);
    } else {
      // Positional fallback: 作物名稱, 科別, 農法, 採種地區, 採收年月, 代數, 包數, 提供者, 備註
      colFields = ['seedName', 'familyCode', 'methodCode', 'regionCode', 'harvestDate', 'generation', 'packages', 'providerName', 'notes'];
      dataRows = matrix;
    }

    if (dataRows.length === 0) {
      return { ok: false, error: '檔案僅有標題列，沒有種子資料列', rows: [] };
    }

    const rows = dataRows.map(function (cols, idx) {
      const obj = { asOfficialCode: opts.asOfficialCode };
      colFields.forEach(function (field, colIdx) {
        if (field && cols[colIdx] !== undefined) {
          obj[field] = cols[colIdx];
        }
      });
      return normalizeBatchRow(obj, idx, defaultProvider, seqStart);
    });

    return { ok: true, format: delimiter === '\t' ? 'tsv' : 'csv', rows: rows };
  }

  function downloadBatchTemplateCSV() {
    const headers = ['作物名稱', '科別', '品種簡碼', '農法', '採種地區', '採收年月', '代數', '包數', '總重量', '提供者', '儲位', '備註'];
    const sampleRows = [
      ['綠皮櫛瓜', 'CU', 'ZC', 'S', 'TW03', '2026-05', '4', '8', '40', '請填寫農友姓名', 'ST-04', '無農藥無肥料自家採種'],
      ['台南3號 青仁黑豆', 'FA', 'N03', 'S', 'TW17', '2026-04', '6', '10', '50', '請填寫農友姓名', 'ST-01', '耐高濕飽滿黑亮'],
      ['高雄139', 'PO', 'K39', 'S', 'TW19', '2026-05', '8', '12', '60', '請填寫農友姓名', 'ST-03', '日照田區自留稻種']
    ];
    const csvLines = [headers.join(',')].concat(sampleRows.map(function (r) {
      return r.map(function (cell) { return '"' + String(cell).replace(/"/g, '""') + '"'; }).join(',');
    }));
    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'shumei_seed_batch_template_v2.2.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast('已下載官方標準種子批次上傳範本 CSV', 'success');
  }

  async function batchUploadSeeds(parsedRows, options) {
    const opts = options || {};
    const validRows = (parsedRows || []).filter(function (r) { return r && r.valid && r.selected !== false; });
    if (validRows.length === 0) {
      return { ok: false, error: '沒有通過驗證且已勾選的種子列可上傳' };
    }

    const user = await ensureSignedIn();
    const isStaff = await isStaffAuthenticated();
    const nowIso = new Date().toISOString();
    const targetStatus = (isStaff && opts.publishDirectly) ? 'pending_review' : 'pending_review';

    const provideList = readStorage(STORAGE_KEYS.PROVIDE, []);
    const catalogList = readStorage(STORAGE_KEYS.PUBLIC_CATALOG, []);
    const vaultList = readStorage(STORAGE_KEYS.TEMP_VAULT, []);
    const uploadedRecords = [];

    validRows.forEach(function (row, idx) {
      const docId = generateId('batch_seed_' + (idx + 1));
      const baseCatalog = {
        id: docId,
        documentId: docId,
        tempId: row.tempId,
        tempCode: row.seedCode,
        officialCode: opts.asOfficialCode ? row.seedCode : '',
        seedCode: row.seedCode,
        packagingNumber: row.seedCode,
        seedName: row.seedName,
        cropName: row.seedName,
        family: row.familyCode,
        cropFamilyCode: row.familyCode,
        cropFamilyName: row.familyName,
        variety: row.variety || row.seedName,
        varietyCode: row.varietyCode,
        scientificName: row.scientificName,
        harvestDate: row.harvestDate,
        generation: row.generation,
        method: row.methodCode,
        farmingMethodCode: row.methodCode,
        farmingMethod: row.methodName,
        packages: row.packages,
        numberOfPackages: row.packages,
        remainingPackages: row.packages,
        claimedPackages: 0,
        grams: row.grams,
        provider: row.providerName,
        providerName: row.providerName,
        providerAlias: row.providerName.split(' ')[0],
        farm: row.farm || '',
        region: row.regionCode,
        regionCode: row.regionCode,
        regionName: row.regionName,
        county: row.regionName,
        traits: [],
        notes: row.notes || '',
        storageLocation: row.storageLocation || 'ST-04',
        status: targetStatus,
        eventSession: CURRENT_EVENT_SESSION,
        isHistorical: false,
        source: 'batch_upload',
        uid: user.uid,
        date: nowIso.slice(0, 10),
        createdAt: nowIso,
        updatedAt: nowIso
      };

      // 零 PII 公開提供與目錄文件
      const provideDoc = Object.assign({}, baseCatalog);
      delete provideDoc.phone;
      delete provideDoc.email;

      provideList.unshift(provideDoc);
      catalogList.unshift(provideDoc);
      vaultList.unshift(Object.assign({}, baseCatalog, {
        phone: opts.providerPhone || '',
        email: opts.providerEmail || ''
      }));
      uploadedRecords.push(provideDoc);
    });

    writeStorage(STORAGE_KEYS.PROVIDE, provideList);
    writeStorage(STORAGE_KEYS.PUBLIC_CATALOG, catalogList);
    writeStorage(STORAGE_KEYS.TEMP_VAULT, vaultList);

    // 正式環境同步寫入 Firestore / Cloud Function
    if (!isLocalSandbox()) {
      let syncedViaApi = false;
      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(FUNCTIONS_BASE + '/batchUploadSeeds', {
          method: 'POST',
          headers: headers,
          body: JSON.stringify({
            items: uploadedRecords,
            eventSession: CURRENT_EVENT_SESSION
          })
        });
        if (resp.ok) {
          const resData = await resp.json();
          if (resData && resData.ok) syncedViaApi = true;
        }
      } catch (err) {
        console.warn('[SeedCore] batchUploadSeeds API fallback to Firestore:', err && err.message);
      }

      if (!syncedViaApi && firebaseDb) {
        try {
          const batch = firebaseDb.batch();
          uploadedRecords.forEach(function (rec) {
            const provideRef = firebaseDb.collection('SeedExchange').doc('SeedExchange').collection('Provide').doc(rec.id);
            const catalogRef = firebaseDb.collection('seed_temp_catalog').doc(rec.id);
            const vaultRef = firebaseDb.collection('seed_temp_vault').doc(rec.id);
            batch.set(provideRef, rec);
            batch.set(catalogRef, {
              id: rec.id,
              tempId: rec.tempId,
              tempCode: rec.tempCode,
              officialCode: rec.officialCode,
              seedCode: rec.seedCode,
              seedName: rec.seedName,
              family: rec.family,
              cropFamilyCode: rec.cropFamilyCode,
              cropFamilyName: rec.cropFamilyName,
              variety: rec.variety,
              varietyCode: rec.varietyCode,
              scientificName: rec.scientificName,
              harvestDate: rec.harvestDate,
              generation: rec.generation,
              method: rec.method,
              packages: rec.packages,
              remainingPackages: rec.remainingPackages,
              claimedPackages: 0,
              providerAlias: rec.providerAlias,
              farm: rec.farm,
              region: rec.region,
              regionCode: rec.regionCode,
              regionName: rec.regionName,
              traits: rec.traits,
              notes: rec.notes,
              uid: rec.uid,
              status: rec.status,
              eventSession: rec.eventSession,
              source: rec.source,
              createdAt: rec.createdAt,
              updatedAt: rec.updatedAt
            });
            batch.set(vaultRef, {
              id: rec.id,
              tempId: rec.tempId,
              tempCode: rec.tempCode,
              officialCode: rec.officialCode,
              seedCode: rec.seedCode,
              seedName: rec.seedName,
              family: rec.family,
              cropFamilyCode: rec.cropFamilyCode,
              cropFamilyName: rec.cropFamilyName,
              variety: rec.variety,
              varietyCode: rec.varietyCode,
              scientificName: rec.scientificName,
              harvestDate: rec.harvestDate,
              generation: rec.generation,
              method: rec.method,
              packages: rec.packages,
              remainingPackages: rec.remainingPackages,
              claimedPackages: 0,
              grams: rec.grams,
              providerName: rec.providerName,
              farm: rec.farm,
              phone: opts.providerPhone || '',
              email: opts.providerEmail || '',
              region: rec.region,
              regionCode: rec.regionCode,
              regionName: rec.regionName,
              traits: rec.traits,
              notes: rec.notes,
              uid: rec.uid,
              status: rec.status,
              storageLocation: rec.storageLocation,
              eventSession: rec.eventSession,
              source: rec.source,
              createdAt: rec.createdAt,
              updatedAt: rec.updatedAt
            });
          });
          await batch.commit();
        } catch (err) {
          console.warn('[SeedCore] Firestore batch upload fallback:', err && err.message);
        }
      }
    }

    const totalPackages = uploadedRecords.reduce(function (s, r) { return s + (r.packages || 0); }, 0);
    return {
      ok: true,
      count: uploadedRecords.length,
      totalPackages: totalPackages,
      records: uploadedRecords
    };
  }

  // =========================================================================
  // 10. 種子目錄查詢、掃碼辨識與出口領取核銷引擎 (`confirm.html`)
  // =========================================================================

  async function fetchSeedCatalog() {
    const localCatalog = readStorage(STORAGE_KEYS.PUBLIC_CATALOG, []);
    if (isLocalSandbox() || !firebaseDb) {
      return localCatalog;
    }

    try {
      const [catSnap, provSnap] = await Promise.all([
        firebaseDb.collection('seed_temp_catalog').get(),
        firebaseDb.collection('SeedExchange').doc('SeedExchange').collection('Provide').where('eventSession', '==', CURRENT_EVENT_SESSION).get().catch(function () { return { docs: [] }; })
      ]);
      const byKey = {};
      catSnap.docs.forEach(function (d) {
        const data = Object.assign({ id: d.id }, d.data());
        byKey[data.id] = data;
      });
      provSnap.docs.forEach(function (d) {
        const data = Object.assign({ id: d.id }, d.data());
        if (!byKey[data.id]) byKey[data.id] = data;
      });
      const merged = Object.values(byKey);
      if (merged.length > 0) {
        writeStorage(STORAGE_KEYS.PUBLIC_CATALOG, merged);
        return merged;
      }
    } catch (err) {
      console.warn('[SeedCore] fetchSeedCatalog fallback:', err && err.message);
    }
    return localCatalog;
  }

  async function lookupSeedByCode(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) return null;

    const tax = getTaxonomy();
    let code = raw;
    if (raw.indexOf('/trace/') !== -1) {
      code = raw.split('/trace/').pop().split(/[?#]/)[0].trim();
    } else if (tax && typeof tax.extractCodeFromQrPayload === 'function') {
      code = tax.extractCodeFromQrPayload(raw);
    }
    const upper = code.toUpperCase();
    const lower = code.toLowerCase();

    const catalog = await fetchSeedCatalog();
    const currentProvide = readStorage(STORAGE_KEYS.PROVIDE, []).filter(function (p) {
      return !p.isHistorical && p.eventSession !== HISTORICAL_SESSION;
    });
    const currentAll = mergeById(catalog, currentProvide);

    const exact = currentAll.find(function (item) {
      const keys = [item.seedCode, item.officialCode, item.tempCode, item.tempId, item.packagingNumber, item.id, item.documentId];
      return keys.some(function (k) { return k && String(k).toUpperCase() === upper; });
    });
    if (exact) {
      return { found: true, source: 'catalog', item: exact };
    }

    const partial = currentAll.find(function (item) {
      return (item.seedName && String(item.seedName).toLowerCase().indexOf(lower) !== -1) ||
        (item.cropName && String(item.cropName).toLowerCase().indexOf(lower) !== -1) ||
        (item.tempCode && String(item.tempCode).toUpperCase().indexOf(upper) !== -1) ||
        (item.seedCode && String(item.seedCode).toUpperCase().indexOf(upper) !== -1);
    });
    if (partial) {
      return { found: true, source: 'catalog_partial', item: partial };
    }

    // 檢查是否命中 2025-12 歷史備份（回傳 historical_backup，由畫面提醒使用者確認後再匯入本次暫時倉！）
    const histList = await fetchHistoricalBackupProvides();
    const histMatch = histList.find(function (item) {
      const keys = [item.seedCode, item.officialCode, item.packagingNumber, item.documentId, item.id];
      return keys.some(function (k) { return k && String(k).toUpperCase() === upper; }) ||
        (item.seedName && String(item.seedName).toLowerCase() === lower);
    });
    if (histMatch) {
      return { found: true, source: 'historical_backup', item: histMatch };
    }

    // 若符合官方 6 段長編碼，自動解譯結構方便現場快速收錄核銷
    if (tax && typeof tax.parseOfficialCode === 'function') {
      const parsed = tax.parseOfficialCode(code);
      if (parsed.valid) {
        const matchedName = parsed.matchedVarieties && parsed.matchedVarieties.length
          ? parsed.matchedVarieties[0].name
          : (parsed.familyName + ' ' + parsed.varietyCode);
        return {
          found: true,
          source: 'parsed_code',
          item: {
            id: 'code_' + parsed.code,
            seedCode: parsed.code,
            tempCode: parsed.code,
            packagingNumber: parsed.code,
            seedName: matchedName,
            cropName: matchedName,
            family: parsed.familyCode,
            cropFamilyCode: parsed.familyCode,
            cropFamilyName: parsed.familyName,
            varietyCode: parsed.varietyCode,
            method: parsed.methodCode,
            farmingMethod: parsed.methodName,
            regionCode: parsed.regionCode,
            regionName: parsed.regionName,
            harvestDate: parsed.harvestDate,
            provider: '現場實體包裝',
            providerAlias: '現場實體包裝',
            remainingPackages: 99,
            packages: 99
          }
        };
      }
    }

    return { found: false, code: upper };
  }

  async function confirmSeedClaims(options) {
    const opts = options || {};
    const participantId = opts.participantId;
    const items = Array.isArray(opts.items) ? opts.items : [];
    const finalizeExit = opts.finalizeExit !== false;

    if (!participantId) return { ok: false, code: 'NO_PARTICIPANT', error: '請先選擇或登入領取人' };
    if (items.length === 0) return { ok: false, code: 'EMPTY_ITEMS', error: '待確認清單是空的，請先掃描或加入種子' };

    const participant = await getParticipantById(participantId);
    if (!participant) return { ok: false, code: 'NOT_FOUND', error: '找不到該位領取人的報到紀錄' };

    const stats = getParticipantQuotaStats(participant);
    const totalRequested = items.reduce(function (sum, it) {
      return sum + Math.max(1, parseInt(it.quantity, 10) || 1);
    }, 0);

    if (participant.status !== 'active') {
      return {
        ok: false,
        code: 'NOT_ACTIVE',
        error: participant.status === 'completed'
          ? '此使用者已完成離場核銷，若需再次領取請由前台調整額度與狀態。'
          : '此使用者尚未核發額度，請先至「報到」頁由前台核對集點卡或提供者資料後給予額度！'
      };
    }

    if (totalRequested > stats.remainingQuota) {
      return {
        ok: false,
        code: 'QUOTA_EXCEEDED',
        remaining: stats.remainingQuota,
        requested: totalRequested,
        error: '領取總包數 (' + totalRequested + ' 包) 已超過剩餘額度 (' + stats.remainingQuota + ' 包)，已攔截放行！請減少包數或由前台加發額度。'
      };
    }

    const nowIso = new Date().toISOString();
    const receiptCode = 'EXIT-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + Math.floor(1000 + Math.random() * 9000);
    const newUsedQuota = participant.usedQuota + totalRequested;
    const nextStatus = (finalizeExit || newUsedQuota >= participant.quota) ? 'completed' : 'active';

    const receiveRecords = [];
    const swapClaimRecords = [];
    const newClaimedItems = (participant.claimedItems || []).slice();
    const newSelectedBags = (participant.selectedBags || []).slice();

    items.forEach(function (it, idx) {
      const qty = Math.max(1, parseInt(it.quantity, 10) || 1);
      const txId = generateId('recv_' + (idx + 1));
      const code = it.seedCode || it.tempCode || it.packagingNumber || it.id;
      const recvRec = {
        id: txId,
        transactionId: receiptCode + '-' + String(idx + 1).padStart(2, '0'),
        receiptCode: receiptCode,
        claimantName: participant.name,
        claimantUid: participant.uid || participant.id,
        uid: participant.uid || participant.id,
        participantId: participant.id,
        claimQuantity: qty,
        claimDate: nowIso.slice(0, 10),
        seedId: it.id || code,
        seedPackagingNumber: code,
        seedCode: code,
        tempCode: it.tempCode || code,
        seedName: it.seedName || it.cropName || code,
        cropName: it.seedName || it.cropName || code,
        cropFamilyCode: it.cropFamilyCode || it.family || '',
        variety: it.variety || '',
        regionCode: it.regionCode || it.region || '',
        seedProvider: it.provider || it.providerAlias || it.providerName || '現場分享農友',
        eventSession: CURRENT_EVENT_SESSION,
        isHistorical: false,
        confirmedBy: opts.confirmedBy || '現場確認放行',
        confirmedAt: nowIso,
        notes: opts.notes || '',
        status: 'confirmed',
        source: 'confirm_page',
        createdAt: nowIso,
        updatedAt: nowIso
      };
      receiveRecords.push(recvRec);

      swapClaimRecords.push({
        id: 'claim_' + txId,
        claimCode: recvRec.transactionId,
        vaultItemId: it.id || code,
        tempCode: code,
        seedCode: code,
        seedName: recvRec.seedName,
        claimantName: participant.name,
        claimantPhone: participant.phone || '',
        targetRegion: participant.regionCode || 'TW03',
        packagesClaimed: qty,
        notes: opts.notes || '',
        eventSession: CURRENT_EVENT_SESSION,
        uid: participant.uid || participant.id,
        createdAt: nowIso
      });

      newClaimedItems.push({
        seedId: recvRec.seedId,
        seedCode: code,
        seedName: recvRec.seedName,
        seedProvider: recvRec.seedProvider,
        quantity: qty,
        receiptCode: receiptCode,
        confirmedAt: nowIso
      });
      for (let q = 0; q < qty; q += 1) {
        newSelectedBags.push(code);
      }
    });

    const updatedParticipant = normalizeParticipant(Object.assign({}, participant, {
      usedQuota: newUsedQuota,
      claimedItems: newClaimedItems,
      selectedBags: newSelectedBags,
      status: nextStatus,
      checkedOutAt: nextStatus === 'completed' ? nowIso : (participant.checkedOutAt || ''),
      checkedOutBy: opts.confirmedBy || '現場確認放行',
      updatedAt: nowIso
    }));

    // Update localStorage stores atomically
    upsertLocalParticipant(updatedParticipant);

    const receiveList = readStorage(STORAGE_KEYS.RECEIVE, []);
    writeStorage(STORAGE_KEYS.RECEIVE, receiveRecords.concat(receiveList));

    const swapClaims = readStorage(STORAGE_KEYS.SWAP_CLAIMS, []);
    writeStorage(STORAGE_KEYS.SWAP_CLAIMS, swapClaimRecords.concat(swapClaims));

    // Decrement catalog / provide / vault remaining counts locally
    function decrementList(key) {
      const list = readStorage(key, []);
      let changed = false;
      const updatedList = list.map(function (entry) {
        const matched = items.find(function (it) {
          return (it.id && entry.id === it.id) ||
            (it.seedCode && (entry.seedCode === it.seedCode || entry.tempCode === it.seedCode));
        });
        if (!matched) return entry;
        changed = true;
        const qty = Math.max(1, parseInt(matched.quantity, 10) || 1);
        const curRem = typeof entry.remainingPackages === 'number' ? entry.remainingPackages : (parseInt(entry.packages, 10) || 1);
        const nextRem = Math.max(0, curRem - qty);
        const nextClaimed = (parseInt(entry.claimedPackages, 10) || 0) + qty;
        return Object.assign({}, entry, {
          remainingPackages: nextRem,
          claimedPackages: nextClaimed,
          status: nextRem === 0 && entry.status === 'pending_review' ? 'fully_exchanged' : entry.status,
          updatedAt: nowIso
        });
      });
      if (changed) writeStorage(key, updatedList);
    }

    decrementList(STORAGE_KEYS.PUBLIC_CATALOG);
    decrementList(STORAGE_KEYS.PROVIDE);
    decrementList(STORAGE_KEYS.TEMP_VAULT);

    // Sync to live backend on production
    if (!isLocalSandbox()) {
      let syncedViaApi = false;
      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(FUNCTIONS_BASE + '/confirmSeedClaims', {
          method: 'POST',
          headers: headers,
          body: JSON.stringify({
            participantId: participantId,
            items: items.map(function (it) {
              return {
                seedId: it.id || it.seedCode,
                seedCode: it.seedCode || it.tempCode || it.id,
                seedName: it.seedName || it.cropName,
                seedProvider: it.provider || it.providerAlias || '',
                quantity: Math.max(1, parseInt(it.quantity, 10) || 1)
              };
            }),
            finalizeExit: finalizeExit,
            notes: opts.notes || '',
            confirmedBy: opts.confirmedBy || ''
          })
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.ok) syncedViaApi = true;
        }
      } catch (err) {
        console.warn('[SeedCore] confirmSeedClaims API fallback to Firestore:', err && err.message);
      }

      if (!syncedViaApi && firebaseDb) {
        try {
          const batch = firebaseDb.batch();
          const partRef = firebaseDb.collection('exchange_participants').doc(participantId);
          batch.update(partRef, {
            usedQuota: updatedParticipant.usedQuota,
            claimedItems: updatedParticipant.claimedItems,
            selectedBags: updatedParticipant.selectedBags,
            status: updatedParticipant.status,
            checkedOutAt: updatedParticipant.checkedOutAt,
            updatedAt: nowIso
          });
          receiveRecords.forEach(function (rec) {
            const recvRef = firebaseDb.collection('SeedExchange').doc('SeedExchange').collection('Receive').doc(rec.id);
            batch.set(recvRef, rec);
          });
          swapClaimRecords.forEach(function (cl) {
            const clRef = firebaseDb.collection('seed_swap_claims').doc(cl.id);
            batch.set(clRef, cl);
          });
          await batch.commit();
        } catch (err) {
          console.warn('[SeedCore] Firestore confirmSeedClaims fallback:', err && err.message);
        }
      }
    }

    return {
      ok: true,
      receiptCode: receiptCode,
      participant: updatedParticipant,
      records: receiveRecords,
      totalClaimedNow: totalRequested,
      remainingQuota: Math.max(0, updatedParticipant.quota - updatedParticipant.usedQuota)
    };
  }

    // =========================================================================
  // 10.5 清空本次暫時倉、過去備份審閱確認匯入、與拍照掃描重複提醒引擎
  // =========================================================================

  async function clearTempVault(options) {
    const opts = options || {};
    const isStaff = await isStaffAuthenticated();
    if (!isStaff) {
      return { ok: false, error: '清空本次暫時倉僅限工作人員前台權限' };
    }

    const prevVault = readStorage(STORAGE_KEYS.TEMP_VAULT, []);
    const prevCatalog = readStorage(STORAGE_KEYS.PUBLIC_CATALOG, []);
    const clearedVaultCount = prevVault.length;
    const clearedCatalogCount = prevCatalog.length;

    // 僅清空本次暫時倉與本次可領取目錄，絕對保留 2025-12 歷史備份！
    writeStorage(STORAGE_KEYS.TEMP_VAULT, []);
    writeStorage(STORAGE_KEYS.PUBLIC_CATALOG, []);
    if (opts.clearSwapClaims !== false) {
      writeStorage(STORAGE_KEYS.SWAP_CLAIMS, []);
    }

    const allProvide = readStorage(STORAGE_KEYS.PROVIDE, []);
    const preservedHistorical = allProvide.filter(function (p) {
      return Boolean(p.isHistorical || p.eventSession === HISTORICAL_SESSION);
    });
    writeStorage(STORAGE_KEYS.PROVIDE, preservedHistorical);

    if (!isLocalSandbox() && firebaseDb) {
      try {
        const [vaultSnap, catSnap] = await Promise.all([
          firebaseDb.collection('seed_temp_vault').get(),
          firebaseDb.collection('seed_temp_catalog').get()
        ]);
        const refs = [];
        vaultSnap.docs.forEach(function (d) { refs.push(d.ref); });
        catSnap.docs.forEach(function (d) { refs.push(d.ref); });
        for (let i = 0; i < refs.length; i += 400) {
          const batch = firebaseDb.batch();
          refs.slice(i, i + 400).forEach(function (ref) { batch.delete(ref); });
          await batch.commit();
        }
      } catch (err) {
        console.warn('[SeedCore] Firestore clearTempVault fallback:', err && err.message);
      }
    }

    return {
      ok: true,
      clearedVaultCount: clearedVaultCount,
      clearedCatalogCount: clearedCatalogCount
    };
  }

  async function fetchHistoricalBackupProvides() {
    let backups = readStorage(STORAGE_KEYS.HISTORICAL_BACKUP_PROVIDE, []).slice();
    const provideList = readStorage(STORAGE_KEYS.PROVIDE, []);
    provideList.forEach(function (p) {
      if (p.isHistorical || p.eventSession === HISTORICAL_SESSION) {
        backups.push(p);
      }
    });

    if (!isLocalSandbox() && firebaseDb) {
      try {
        const snap = await firebaseDb
          .collection('SeedExchange').doc('SeedExchange').collection('Provide')
          .where('isHistorical', '==', true)
          .limit(1000)
          .get();
        if (snap && !snap.empty) {
          const remote = snap.docs.map(function (d) {
            return Object.assign({ id: d.id, documentId: d.id, isHistorical: true }, d.data());
          });
          backups = mergeById(remote, backups);
        }
      } catch (err) {
        console.warn('[SeedCore] fetchHistoricalBackupProvides fallback:', err && err.message);
      }
    }

    // Deduplicate
    const byId = {};
    backups.forEach(function (b) {
      const k = b.documentId || b.id || b.seedCode || b.packagingNumber;
      if (!k) return;
      byId[k] = Object.assign({}, b, {
        id: k,
        documentId: k,
        seedName: b.seedName || b.cropName || b.varietyDisplayName || b.packagingNumber || '歷史種子',
        seedCode: b.seedCode || b.packagingNumber || b.officialCode || k,
        providerName: b.provider || b.providerName || '歷史提供農友',
        packages: Math.max(1, parseInt(b.numberOfPackages != null ? b.numberOfPackages : b.packages, 10) || 1),
        regionCode: b.regionCode || 'TW03',
        cropFamilyCode: b.cropFamilyCode || b.family || 'ZZ',
        farmingMethodCode: b.farmingMethodCode || b.method || 'S',
        harvestDate: b.harvestDate || '2025-12',
        isHistorical: true
      });
    });

    return Object.values(byId);
  }

  function stageBackupItemsFromFileText(rawText) {
    const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!text) return { ok: false, error: '檔案內容為空', items: [] };

    let parsedItems = [];
    if (text.startsWith('[') || text.startsWith('{')) {
      try {
        const data = JSON.parse(text);
        const arr = Array.isArray(data) ? data : (Array.isArray(data.records) ? data.records : (Array.isArray(data.items) ? data.items : [data]));
        parsedItems = arr.map(function (raw, idx) {
          const id = raw.documentId || raw.id || raw.seedCode || raw.packagingNumber || ('backup_file_' + (idx + 1));
          const seedName = raw.cropName || raw.seedName || raw.varietyDisplayName || raw.packagingNumber || ('歷史項目 #' + (idx + 1));
          return {
            id: String(id),
            documentId: String(id),
            seedName: String(seedName).trim(),
            cropName: String(seedName).trim(),
            seedCode: String(raw.seedCode || raw.packagingNumber || raw.legacyBatchNumber || id).trim(),
            packagingNumber: String(raw.packagingNumber || raw.legacyBatchNumber || raw.seedCode || '').trim(),
            provider: String(raw.provider || raw.providerName || '歷史提供農友').trim(),
            providerName: String(raw.provider || raw.providerName || '歷史提供農友').trim(),
            cropFamilyCode: String(raw.cropFamilyCode || raw.family || 'ZZ').toUpperCase(),
            cropFamilyName: String(raw.cropFamilyName || ''),
            varietyCode: String(raw.varietyCode || ''),
            farmingMethodCode: String(raw.farmingMethodCode || raw.method || 'S').toUpperCase(),
            regionCode: String(raw.regionCode || 'TW03').toUpperCase(),
            regionName: String(raw.county || raw.regionName || getRegionText(raw.regionCode || 'TW03', false)),
            harvestDate: String(raw.harvestDate || raw.date || '2025-12').slice(0, 7),
            generation: parseInt(raw.generation, 10) || 1,
            packages: Math.max(1, parseInt(raw.numberOfPackages != null ? raw.numberOfPackages : raw.packages, 10) || 1),
            date: String(raw.date || raw.eventDate || '2025-12-14').slice(0, 10),
            notes: String(raw.notes || ''),
            isHistorical: true,
            eventSession: HISTORICAL_SESSION
          };
        });
      } catch (err) {
        return { ok: false, error: '備份 JSON 解析失敗：' + err.message, items: [] };
      }
    } else {
      const batchRes = parseBatchSeedInput(text, { asOfficialCode: true });
      if (!batchRes.ok) return { ok: false, error: batchRes.error, items: [] };
      parsedItems = batchRes.rows.map(function (r, idx) {
        return {
          id: 'backup_csv_' + (idx + 1) + '_' + r.seedCode,
          documentId: 'backup_csv_' + (idx + 1) + '_' + r.seedCode,
          seedName: r.seedName,
          cropName: r.seedName,
          seedCode: r.seedCode,
          packagingNumber: r.seedCode,
          provider: r.providerName,
          providerName: r.providerName,
          cropFamilyCode: r.familyCode,
          cropFamilyName: r.familyName,
          varietyCode: r.varietyCode,
          farmingMethodCode: r.methodCode,
          regionCode: r.regionCode,
          regionName: r.regionName,
          harvestDate: r.harvestDate,
          generation: r.generation,
          packages: r.packages,
          date: '2025-12',
          notes: r.notes,
          isHistorical: true,
          eventSession: HISTORICAL_SESSION
        };
      });
    }

    // 暫存於歷史備份區供比對與確認，絕不自動匯入暫時倉！
    const existing = readStorage(STORAGE_KEYS.HISTORICAL_BACKUP_PROVIDE, []);
    writeStorage(STORAGE_KEYS.HISTORICAL_BACKUP_PROVIDE, mergeById(parsedItems, existing));
    return { ok: true, items: parsedItems };
  }

  async function importConfirmedBackupItems(itemsToImport, options) {
    const opts = options || {};
    const list = Array.isArray(itemsToImport) ? itemsToImport : [];
    if (list.length === 0) {
      return { ok: false, error: '請先勾選至少 1 筆要確認匯入的歷史備份種子' };
    }

    const tax = getTaxonomy();
    const existingCount = readStorage(STORAGE_KEYS.PUBLIC_CATALOG, []).length;
    const normalizedRows = list.map(function (item, idx) {
      return normalizeBatchRow({
        seedName: item.seedName || item.cropName,
        variety: item.variety || item.subVariety || '',
        familyCode: item.cropFamilyCode || item.family || 'ZZ',
        varietyCode: item.varietyCode || '',
        methodCode: item.farmingMethodCode || item.method || 'S',
        regionCode: item.regionCode || item.county || 'TW03',
        harvestDate: item.harvestDate || '2026-05',
        generation: item.generation || 3,
        packages: Math.max(1, parseInt(item.importPackages != null ? item.importPackages : item.packages, 10) || 1),
        providerName: item.providerName || item.provider || '歷史備份提供者',
        storageLocation: item.storageLocation || 'ST-04',
        seedCode: (tax && item.seedCode && tax.validateOfficialCode(item.seedCode).valid) ? item.seedCode : '',
        notes: (item.notes ? item.notes + ' ｜ ' : '') + '由 2025-12 歷史備份確認匯入',
        asOfficialCode: opts.asOfficialCode !== false
      }, idx, null, existingCount + 1);
    });

    const uploadRes = await batchUploadSeeds(normalizedRows, {
      asOfficialCode: opts.asOfficialCode !== false,
      publishDirectly: true
    });
    return uploadRes;
  }

  async function findDuplicateOrHistoricalMatches(query) {
    const q = query || {};
    const tax = getTaxonomy();
    const rawCode = String(q.rawCode || q.seedCode || q.tempCode || '').trim();
    const extracted = rawCode
      ? (rawCode.indexOf('/trace/') !== -1
        ? rawCode.split('/trace/').pop().split(/[?#]/)[0].trim()
        : (tax && typeof tax.extractCodeFromQrPayload === 'function' ? tax.extractCodeFromQrPayload(rawCode) : rawCode))
      : '';
    const codeUpper = extracted.toUpperCase();
    const seedNameNorm = String(q.seedName || '').trim().toLowerCase();
    const providerNorm = String(q.providerName || '').trim().toLowerCase();

    function isMatch(item) {
      const itemCodes = [item.seedCode, item.officialCode, item.tempCode, item.tempId, item.packagingNumber, item.documentId, item.id]
        .filter(Boolean)
        .map(function (c) { return String(c).toUpperCase(); });
      if (codeUpper && itemCodes.some(function (c) { return c === codeUpper; })) {
        return { matchedBy: '編碼完全相符', score: 100 };
      }
      const itemName = String(item.seedName || item.cropName || '').trim().toLowerCase();
      const itemProvider = String(item.providerName || item.provider || item.providerAlias || '').trim().toLowerCase();
      if (seedNameNorm && itemName && itemName === seedNameNorm) {
        if (providerNorm && itemProvider && itemProvider === providerNorm) {
          return { matchedBy: '同作物且同提供者', score: 90 };
        }
        return { matchedBy: '相同作物名稱', score: 70 };
      }
      if (codeUpper && codeUpper.length >= 4 && itemCodes.some(function (c) { return c.indexOf(codeUpper) !== -1; })) {
        return { matchedBy: '編碼部分相符', score: 60 };
      }
      return null;
    }

    const currentVault = mergeById(
      readStorage(STORAGE_KEYS.TEMP_VAULT, []),
      readStorage(STORAGE_KEYS.PUBLIC_CATALOG, [])
    );
    const currentMatches = [];
    currentVault.forEach(function (item) {
      const m = isMatch(item);
      if (m) currentMatches.push(Object.assign({}, item, { matchReason: m.matchedBy, matchScore: m.score }));
    });
    currentMatches.sort(function (a, b) { return b.matchScore - a.matchScore; });

    const historicalList = await fetchHistoricalBackupProvides();
    const historicalMatches = [];
    historicalList.forEach(function (item) {
      const m = isMatch(item);
      if (m) historicalMatches.push(Object.assign({}, item, { matchReason: m.matchedBy, matchScore: m.score }));
    });
    historicalMatches.sort(function (a, b) { return b.matchScore - a.matchScore; });

    return {
      hasDuplicate: currentMatches.length > 0,
      hasHistoricalMatch: historicalMatches.length > 0,
      currentMatches: currentMatches,
      historicalMatches: historicalMatches
    };
  }

  function promptDuplicateOrBackupConfirmModal(options) {
    const opts = options || {};
    const currentMatches = opts.currentMatches || [];
    const historicalMatches = opts.historicalMatches || [];
    const topHist = historicalMatches[0] || null;
    const topCurr = currentMatches[0] || null;

    return new Promise(function (resolve) {
      let modalEl = document.getElementById('shumeiDuplicateBackupModal');
      if (!modalEl) {
        modalEl = document.createElement('div');
        modalEl.id = 'shumeiDuplicateBackupModal';
        modalEl.className = 'modal fade';
        modalEl.tabIndex = -1;
        modalEl.innerHTML =
          '<div class="modal-dialog modal-dialog-centered">' +
            '<div class="modal-content farm-modal-dialog">' +
              '<div class="farm-modal-header d-flex justify-content-between align-items-center">' +
                '<h5 class="modal-title fw-bold text-white" id="dupModalTitle"><i class="fa-solid fa-triangle-exclamation text-warning me-2"></i>掃描／登記重複與歷史備份提醒</h5>' +
                '<button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>' +
              '</div>' +
              '<div class="farm-modal-body">' +
                '<div id="dupModalCurrentBox" class="p-3 rounded-3 mb-3 d-none" style="background: rgba(0,243,255,0.1); border: 1px solid rgba(0,243,255,0.45);"></div>' +
                '<div id="dupModalHistBox" class="p-3 rounded-3 mb-3 d-none" style="background: rgba(255,161,0,0.12); border: 1px solid rgba(255,161,0,0.5);"></div>' +
                '<div id="dupModalPkgWrap" class="mb-3 d-none">' +
                  '<label for="dupModalImportPackages" class="form-label small text-light">本次確認匯入至暫時倉的包數：</label>' +
                  '<input type="number" id="dupModalImportPackages" class="form-control bg-dark text-warning fw-bold border-warning" min="1" max="500" value="5">' +
                '</div>' +
                '<div id="dupModalActions" class="d-grid gap-2"></div>' +
              '</div>' +
            '</div>' +
          '</div>';
        document.body.appendChild(modalEl);
      }

      const currBox = document.getElementById('dupModalCurrentBox');
      const histBox = document.getElementById('dupModalHistBox');
      const pkgWrap = document.getElementById('dupModalPkgWrap');
      const pkgInput = document.getElementById('dupModalImportPackages');
      const actionsEl = document.getElementById('dupModalActions');

      if (topCurr) {
        currBox.classList.remove('d-none');
        currBox.innerHTML =
          '<div class="small fw-bold text-info mb-1"><i class="fa-solid fa-clone me-1"></i>本次暫時倉已有重複項目（' + escapeHtml(topCurr.matchReason || '相符') + '）</div>' +
          '<div class="text-white fw-bold">' + escapeHtml(topCurr.seedName) + ' <code class="text-warning">' + escapeHtml(topCurr.seedCode || topCurr.tempCode) + '</code></div>' +
          '<div class="small text-muted">提供者：' + escapeHtml(topCurr.providerName || topCurr.providerAlias || '—') + ' ｜ 剩餘 ' + (topCurr.remainingPackages != null ? topCurr.remainingPackages : topCurr.packages) + ' 包</div>';
      } else {
        currBox.classList.add('d-none');
      }

      if (topHist) {
        histBox.classList.remove('d-none');
        pkgWrap.classList.remove('d-none');
        pkgInput.value = Math.max(1, parseInt(topHist.packages, 10) || 5);
        histBox.innerHTML =
          '<div class="small fw-bold text-warning mb-1"><i class="fa-solid fa-clock-rotate-left me-1"></i>命中 2025-12 歷史備份紀錄（' + escapeHtml(topHist.matchReason || '相符') + '）</div>' +
          '<div class="text-white fw-bold">' + escapeHtml(topHist.seedName) + ' <code class="text-warning">' + escapeHtml(topHist.seedCode) + '</code></div>' +
          '<div class="small text-light">原提供者：' + escapeHtml(topHist.providerName || topHist.provider || '—') + ' ｜ 地區：' + escapeHtml(getRegionText(topHist.regionCode, false)) + ' ｜ 過去紀錄：' + topHist.packages + ' 包（' + escapeHtml(topHist.date || '2025-12') + '）</div>';
      } else {
        histBox.classList.add('d-none');
        pkgWrap.classList.add('d-none');
      }

      actionsEl.innerHTML = '';
      let settled = false;
      const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

      function finish(res) {
        if (settled) return;
        settled = true;
        modal.hide();
        resolve(res);
      }

      if (topHist) {
        const btnImport = document.createElement('button');
        btnImport.type = 'button';
        btnImport.id = 'btnDupConfirmImportBackup';
        btnImport.className = 'btn btn-warning text-dark fw-bold rounded-pill py-2.5 interactive';
        btnImport.innerHTML = '<i class="fa-solid fa-file-import me-1"></i> 確認從 2025-12 備份匯入本次暫時倉';
        btnImport.onclick = function () {
          finish({
            action: 'import_backup',
            item: topHist,
            packages: Math.max(1, parseInt(pkgInput.value, 10) || topHist.packages || 1)
          });
        };
        actionsEl.appendChild(btnImport);
      }

      if (topCurr && opts.allowUseExisting !== false) {
        const btnExisting = document.createElement('button');
        btnExisting.type = 'button';
        btnExisting.id = 'btnDupUseExisting';
        btnExisting.className = 'btn btn-outline-info fw-bold rounded-pill py-2 interactive';
        btnExisting.innerHTML = '<i class="fa-solid fa-check me-1"></i> 直接使用暫時倉現有紀錄（不重複建立）';
        btnExisting.onclick = function () {
          finish({ action: 'use_existing', item: topCurr });
        };
        actionsEl.appendChild(btnExisting);
      }

      if (opts.allowCreateNew) {
        const btnNew = document.createElement('button');
        btnNew.type = 'button';
        btnNew.id = 'btnDupCreateNew';
        btnNew.className = 'btn btn-outline-success fw-bold rounded-pill py-2 interactive';
        btnNew.innerHTML = '<i class="fa-solid fa-plus me-1"></i> 仍以全新批次獨立登記';
        btnNew.onclick = function () {
          finish({ action: 'create_new' });
        };
        actionsEl.appendChild(btnNew);
      }

      const btnCancel = document.createElement('button');
      btnCancel.type = 'button';
      btnCancel.className = 'btn btn-sm btn-outline-secondary rounded-pill py-2';
      btnCancel.textContent = '略過 / 取消';
      btnCancel.onclick = function () { finish({ action: 'cancel' }); };
      actionsEl.appendChild(btnCancel);

      modalEl.addEventListener('hidden.bs.modal', function onHidden() {
        modalEl.removeEventListener('hidden.bs.modal', onHidden);
        if (!settled) {
          settled = true;
          resolve({ action: 'cancel' });
        }
      });

      modal.show();
    });
  }

  // =========================================================================
  // 11. 個人「提供」與「領取」雙清單聚合 (即時 + 2025-12 歷史備份)
  // =========================================================================

  async function fetchMySeedLists(queryOpts) {
    const opts = queryOpts || {};
    const active = getActiveUser();
    const targetName = String(opts.name || (active && active.name) || '').trim();
    const targetUid = String(opts.uid || (active && active.uid) || '').trim();

    let allProvides = readStorage(STORAGE_KEYS.PROVIDE, []).slice();
    let allReceives = readStorage(STORAGE_KEYS.RECEIVE, []).slice();
    let members2025 = readStorage(STORAGE_KEYS.MEMBERS_2025, []).slice();

    // 合併暫時倉新增項目（確保 swap.html 登記的也能立即出現在提供清單）
    const tempCatalog = readStorage(STORAGE_KEYS.PUBLIC_CATALOG, []);
    const seenProvideKeys = new Set(allProvides.map(function (p) { return p.id || p.documentId || p.tempCode; }));
    tempCatalog.forEach(function (item) {
      const k = item.id || item.tempCode;
      if (!seenProvideKeys.has(k)) {
        seenProvideKeys.add(k);
        allProvides.unshift(item);
      }
    });

    if (!isLocalSandbox()) {
      let fetchedViaApi = false;
      try {
        const headers = await getAuthHeaders();
        const resp = await fetch(FUNCTIONS_BASE + '/getMySeedHistory', {
          method: 'POST',
          headers: headers,
          body: JSON.stringify({ name: targetName, uid: targetUid })
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.ok) {
            fetchedViaApi = true;
            const provList = Array.isArray(data.provided)
              ? data.provided
              : ((data.provided && (data.provided.current || []).concat(data.provided.history2025 || [])) || []);
            const recvList = Array.isArray(data.received)
              ? data.received
              : ((data.received && (data.received.current || []).concat(data.received.history2025 || [])) || []);
            if (provList.length > 0) allProvides = mergeById(provList, allProvides);
            if (recvList.length > 0) allReceives = mergeById(recvList, allReceives);
            const histObj = data.history2025Summary || data.member2025;
            if (histObj) members2025 = [histObj];
          }
        }
      } catch (err) {
        console.warn('[SeedCore] getMySeedHistory API fallback to Firestore:', err && err.message);
      }

      if (!fetchedViaApi && firebaseDb) {
        try {
          const queries = [];
          if (targetName) {
            queries.push(
              firebaseDb.collection('SeedExchange').doc('SeedExchange').collection('Provide')
                .where('provider', '==', targetName).get()
                .then(function (s) { return { type: 'provide', docs: s.docs }; })
                .catch(function () { return { type: 'provide', docs: [] }; })
            );
            queries.push(
              firebaseDb.collection('SeedExchange').doc('SeedExchange').collection('Receive')
                .where('claimantName', '==', targetName).get()
                .then(function (s) { return { type: 'receive', docs: s.docs }; })
                .catch(function () { return { type: 'receive', docs: [] }; })
            );
            queries.push(
              firebaseDb.collection('seed_exchange_members_2025_12')
                .where('name', '==', targetName).get()
                .then(function (s) { return { type: 'member2025', docs: s.docs }; })
                .catch(function () { return { type: 'member2025', docs: [] }; })
            );
          }
          if (targetUid) {
            queries.push(
              firebaseDb.collection('SeedExchange').doc('SeedExchange').collection('Provide')
                .where('uid', '==', targetUid).get()
                .then(function (s) { return { type: 'provide', docs: s.docs }; })
                .catch(function () { return { type: 'provide', docs: [] }; })
            );
            queries.push(
              firebaseDb.collection('SeedExchange').doc('SeedExchange').collection('Receive')
                .where('claimantUid', '==', targetUid).get()
                .then(function (s) { return { type: 'receive', docs: s.docs }; })
                .catch(function () { return { type: 'receive', docs: [] }; })
            );
          }
          const results = await Promise.all(queries);
          results.forEach(function (res) {
            const list = res.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
            if (res.type === 'provide') allProvides = mergeById(list, allProvides);
            if (res.type === 'receive') allReceives = mergeById(list, allReceives);
            if (res.type === 'member2025' && list.length > 0) members2025 = list;
          });
        } catch (err) {
          console.warn('[SeedCore] Firestore history query fallback:', err && err.message);
        }
      }
    }

    function matchesUser(item, nameFields, uidFields) {
      if (opts.includeAll) return true;
      if (!targetName && !targetUid) return false;
      const nameHit = targetName && nameFields.some(function (f) {
        return item[f] && String(item[f]).trim() === targetName;
      });
      const uidHit = targetUid && uidFields.some(function (f) {
        return item[f] && String(item[f]).trim() === targetUid;
      });
      return Boolean(nameHit || uidHit);
    }

    const myProvided = allProvides.filter(function (p) {
      return matchesUser(p, ['provider', 'providerName', 'providerAlias'], ['uid', 'providerUid', 'editorUid']);
    }).map(function (p) {
      const isHist = Boolean(p.isHistorical || p.eventSession === HISTORICAL_SESSION || (p.date && String(p.date).startsWith('2025-12')));
      return Object.assign({}, p, {
        sessionType: isHist ? '2025-12' : 'current',
        displayName: p.seedName || p.cropName || p.varietyDisplayName || p.packagingNumber || '未命名種子',
        displayCode: p.seedCode || p.officialCode || p.packagingNumber || p.tempCode || p.documentId || p.id,
        displayPackages: parseInt(p.numberOfPackages != null ? p.numberOfPackages : p.packages, 10) || 0,
        displayDate: p.date || formatDateOnly(p.createdAt)
      });
    });

    const myReceived = allReceives.filter(function (r) {
      return matchesUser(r, ['claimantName'], ['claimantUid', 'uid', 'participantId']);
    }).map(function (r) {
      const isHist = Boolean(r.isHistorical || r.eventSession === HISTORICAL_SESSION || (r.claimDate && String(r.claimDate).startsWith('2025-12')));
      return Object.assign({}, r, {
        sessionType: isHist ? '2025-12' : 'current',
        displayName: r.seedName || r.cropName || r.seedPackagingNumber || '種子包',
        displayCode: r.seedCode || r.seedPackagingNumber || r.tempCode || r.seedId || '',
        displayQuantity: parseInt(r.claimQuantity != null ? r.claimQuantity : r.packagesClaimed, 10) || 1,
        displayDate: r.claimDate || formatDateOnly(r.createdAt)
      });
    });

    myProvided.sort(function (a, b) {
      if (a.sessionType !== b.sessionType) return a.sessionType === 'current' ? -1 : 1;
      return String(b.createdAt || b.displayDate || '').localeCompare(String(a.createdAt || a.displayDate || ''));
    });

    myReceived.sort(function (a, b) {
      if (a.sessionType !== b.sessionType) return a.sessionType === 'current' ? -1 : 1;
      return String(b.createdAt || b.displayDate || '').localeCompare(String(a.createdAt || a.displayDate || ''));
    });

    const member2025 = members2025.find(function (m) {
      return (targetName && m.name === targetName) || (targetUid && m.uid === targetUid);
    }) || null;

    return {
      provided: myProvided,
      received: myReceived,
      member2025: member2025
    };
  }

  function mergeById(primary, secondary) {
    const map = {};
    (secondary || []).forEach(function (item) {
      const k = item.id || item.documentId || item.transactionId || item.tempCode;
      if (k) map[k] = item;
    });
    (primary || []).forEach(function (item) {
      const k = item.id || item.documentId || item.transactionId || item.tempCode;
      if (k) map[k] = Object.assign({}, map[k] || {}, item);
    });
    return Object.values(map);
  }

  // =========================================================================
  // 12. QR Code 渲染、100x60mm 熱感標籤與相機掃描器工具
  // =========================================================================

  function renderQrCode(containerEl, text, size) {
    if (!containerEl) return;
    const sz = size || 160;
    containerEl.innerHTML = '';
    if (typeof QRCode !== 'undefined') {
      try {
        new QRCode(containerEl, {
          text: String(text || ''),
          width: sz,
          height: sz,
          colorDark: '#1b4332',
          colorLight: '#ffffff',
          correctLevel: QRCode.CorrectLevel ? QRCode.CorrectLevel.M : 0
        });
        return;
      } catch (err) {
        console.warn('[SeedCore] QRCode render fallback:', err);
      }
    }
    containerEl.innerHTML =
      '<div style="width:' + sz + 'px;height:' + sz + 'px;border:2px dashed #1b4332;display:flex;align-items:center;justify-content:center;font-family:monospace;font-size:11px;color:#1b4332;padding:8px;word-break:break-all;background:#fff;">' +
        escapeHtml(text) +
      '</div>';
  }

  async function startQrScanner(elementId, options) {
    const opts = options || {};
    if (typeof Html5Qrcode === 'undefined') {
      const msg = '尚未載入相機掃描模組，請改用手動輸入編碼。';
      if (typeof opts.onError === 'function') opts.onError(msg);
      return null;
    }
    const scanner = new Html5Qrcode(elementId);
    let lastDecoded = '';
    let lastTime = 0;
    try {
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 230, height: 230 } },
        function (decodedText) {
          const now = Date.now();
          if (opts.continuous) {
            if (decodedText === lastDecoded && (now - lastTime) < 1600) return;
            lastDecoded = decodedText;
            lastTime = now;
            if (typeof opts.onDecode === 'function') opts.onDecode(decodedText);
          } else {
            stopQrScanner(scanner);
            if (typeof opts.onDecode === 'function') opts.onDecode(decodedText);
          }
        },
        function () {}
      );
      return scanner;
    } catch (err) {
      const msg = '無法開啟相機（可能無鏡頭或未授權），請直接使用手動輸入或搜尋選取。';
      if (typeof opts.onError === 'function') opts.onError(msg, err);
      return null;
    }
  }

  async function stopQrScanner(scanner) {
    if (!scanner) return;
    try {
      await scanner.stop();
    } catch (_) {}
    try {
      await scanner.clear();
    } catch (_) {}
  }

  // =========================================================================
  // 13. 拍照＋AI 視覺模型辨識登錄種子模組 (recognizeSeedPhoto + 共用核對卡 UI)
  // =========================================================================

  function fileToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function (ev) { resolve(ev.target.result); };
      reader.onerror = function (err) { reject(err); };
      reader.readAsDataURL(file);
    });
  }

  async function compressImageFile(file, maxDim, quality) {
    const limit = maxDim || 1600;
    const q = quality || 0.90;
    const dataUrl = await fileToDataUrl(file);

    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      const rawBase64 = String(dataUrl).split(',')[1] || '';
      return {
        imageBase64: rawBase64,
        mimeType: (file && file.type) || 'image/jpeg',
        previewDataUrl: dataUrl,
        width: 0,
        height: 0
      };
    }

    return new Promise(function (resolve) {
      const img = new Image();
      img.onload = function () {
        try {
          let w = img.naturalWidth || img.width || 800;
          let h = img.naturalHeight || img.height || 600;
          if (w > limit || h > limit) {
            const ratio = Math.min(limit / w, limit / h);
            w = Math.max(1, Math.round(w * ratio));
            h = Math.max(1, Math.round(h * ratio));
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const compressedUrl = canvas.toDataURL('image/jpeg', q);
          const b64 = compressedUrl.split(',')[1] || '';
          resolve({
            imageBase64: b64,
            mimeType: 'image/jpeg',
            previewDataUrl: compressedUrl,
            width: w,
            height: h
          });
        } catch (_) {
          const b64 = String(dataUrl).split(',')[1] || '';
          resolve({
            imageBase64: b64,
            mimeType: (file && file.type) || 'image/jpeg',
            previewDataUrl: dataUrl,
            width: 0,
            height: 0
          });
        }
      };
      img.onerror = function () {
        const b64 = String(dataUrl).split(',')[1] || '';
        resolve({
          imageBase64: b64,
          mimeType: (file && file.type) || 'image/jpeg',
          previewDataUrl: dataUrl,
          width: 0,
          height: 0
        });
      };
      img.src = dataUrl;
    });
  }

  function normalizeAiRecognizedItem(rawItem, index, defaultProvider, seqStart) {
    const tax = getTaxonomy();
    const raw = rawItem || {};
    const cropName = String(raw.cropName || raw.seedName || raw.varietyName || '').trim();
    const subVariety = String(raw.subVariety || raw.variety || '').trim();

    let famInfo = tax ? tax.getFamilyInfo(raw.cropFamilyCode || raw.family) : null;
    if (!famInfo && cropName && tax) {
      const m = tax.findStandardVarieties(cropName);
      if (m.length > 0) famInfo = tax.getFamilyInfo(m[0].familyCode);
    }
    if (!famInfo) {
      famInfo = (tax && tax.FAMILIES && tax.FAMILIES.ZZ) || { code: 'ZZ', name: '特用林木 其他科屬', latin: 'Plantae' };
    }

    const methInfo = (tax && tax.getMethodInfo(raw.farmingMethodCode || raw.method || 'S')) || { code: 'S', name: '秀明自然農法' };
    const regInfo = (tax && (tax.getRegionInfo(raw.regionCode) || tax.normalizeRegionFromAddress(raw.regionName || raw.regionCode || ''))) ||
      (defaultProvider && defaultProvider.regionCode && tax && tax.getRegionInfo(defaultProvider.regionCode)) ||
      { code: 'TW03', name: '新北市' };

    const yymm = tax ? tax.formatHarvestYYMM(raw.harvestDate) : '2605';
    const harvestDate = '20' + yymm.slice(0, 2) + '-' + yymm.slice(2, 4);
    const varietyCode = (raw.varietyCode && /^[A-Za-z0-9]{2,5}$/.test(String(raw.varietyCode).trim()))
      ? String(raw.varietyCode).trim().toUpperCase()
      : (tax ? tax.deriveVarietyCode(cropName, famInfo.code) : 'VA');

    const seqNum = (seqStart || 1) + index;
    const seedCode = tax
      ? tax.generateOfficialCode({
          familyCode: famInfo.code,
          varietyCode: varietyCode,
          varietyName: cropName,
          methodCode: methInfo.code,
          regionCode: regInfo.code,
          harvestDate: harvestDate,
          seq: seqNum,
          isTemp: true
        })
      : (famInfo.code + '-' + varietyCode + '-' + methInfo.code + '-' + regInfo.code + '-' + yymm + '-TMP' + String(seqNum).padStart(3, '0'));

    const packages = Math.max(1, parseInt(raw.packages, 10) || 1);
    const generation = Math.max(1, parseInt(raw.generation, 10) || 1);
    const grams = Math.max(0, parseInt(raw.grams, 10) || (packages * 5));
    const providerName = String(raw.providerName || (defaultProvider && defaultProvider.name) || '').trim();
    const unclearFields = Array.isArray(raw.unclearFields) ? raw.unclearFields.map(String) : [];

    return {
      cropName: cropName,
      subVariety: subVariety,
      cropFamilyCode: famInfo.code,
      cropFamilyName: famInfo.name,
      scientificName: famInfo.latin || 'Plantae',
      varietyCode: varietyCode,
      farmingMethodCode: methInfo.code,
      farmingMethod: methInfo.name,
      harvestDate: harvestDate,
      generation: generation,
      regionCode: regInfo.code,
      regionName: regInfo.name,
      providerName: providerName,
      packages: packages,
      grams: grams,
      notes: String(raw.notes || '').trim(),
      confidence: typeof raw.confidence === 'number' ? raw.confidence : 0.88,
      unclearFields: unclearFields,
      seedCode: seedCode,
      selected: true
    };
  }

  async function recognizeSeedFromImageFile(file, options) {
    const opts = options || {};
    if (!file) return { ok: false, error: '未選擇照片檔案' };

    const compressed = await compressImageFile(file, 1600, 0.90);
    const activeUser = opts.defaultProvider || getActiveUser();
    const existingCount = readStorage(STORAGE_KEYS.PUBLIC_CATALOG, []).length;

    // 本機沙盒模式：回傳清楚標註的模擬辨識結果以利離線與 E2E 驗證（正式站一律呼叫真實 Gemini AI）
    if (isLocalSandbox()) {
      const fname = String(file.name || 'seed_photo.jpg');
      const fallbackProvider = (activeUser && activeUser.name) || '現場拍照農友';
      const mockItems = [
        normalizeAiRecognizedItem({
          cropName: '綠皮櫛瓜',
          subVariety: '自家留種在來系',
          cropFamilyCode: 'CU',
          varietyCode: 'ZC',
          farmingMethodCode: 'S',
          harvestDate: '2026-05',
          generation: 4,
          regionCode: (activeUser && activeUser.regionCode) || 'TW03',
          regionName: getRegionText((activeUser && activeUser.regionCode) || 'TW03', false),
          providerName: fallbackProvider,
          packages: 5,
          grams: 25,
          notes: 'AI 拍照辨識（本機沙盒示範：' + fname + '）',
          confidence: 0.94,
          unclearFields: []
        }, 0, activeUser, existingCount + 1),
        normalizeAiRecognizedItem({
          cropName: '台南3號 青仁黑豆',
          subVariety: '青仁黑豆',
          cropFamilyCode: 'FA',
          varietyCode: 'N03',
          farmingMethodCode: 'S',
          harvestDate: '2026-04',
          generation: 5,
          regionCode: 'TW17',
          regionName: '宜蘭縣',
          providerName: fallbackProvider,
          packages: 3,
          grams: 15,
          notes: 'AI 同張照片多包辨識（本機沙盒示範）',
          confidence: 0.86,
          unclearFields: ['generation']
        }, 1, activeUser, existingCount + 1)
      ];

      return {
        ok: true,
        isSeedPhoto: true,
        isSandboxMock: true,
        usedModel: 'sandbox-vision-demo',
        summary: '本機沙盒模擬辨識完成（共辨識 2 包種子，實際部署站將呼叫 Gemini 視覺模型即時辨識）',
        previewDataUrl: compressed.previewDataUrl,
        items: mockItems
      };
    }

    // 正式環境：確保 Firebase Auth 已登入（匿名或正式），帶 ID Token 呼叫 Cloud Function
    try {
      await ensureSignedIn();
      const headers = await getAuthHeaders();
      const resp = await fetch(FUNCTIONS_BASE + '/recognizeSeedPhoto', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
          imageBase64: compressed.imageBase64,
          mimeType: compressed.mimeType
        })
      });
      const data = await resp.json().catch(function () { return {}; });
      if (!resp.ok || !data.ok) {
        return {
          ok: false,
          statusCode: resp.status,
          error: data.error || 'AI 照片辨識服務暫時無法使用，請稍後再試或改用手動填寫。',
          previewDataUrl: compressed.previewDataUrl
        };
      }

      const rawItems = Array.isArray(data.items) ? data.items : [];
      const normalized = rawItems.map(function (it, idx) {
        return normalizeAiRecognizedItem(it, idx, activeUser, existingCount + 1);
      });

      return {
        ok: true,
        isSeedPhoto: data.isSeedPhoto !== false,
        isSandboxMock: false,
        usedModel: data.usedModel || 'gemini-vision',
        latencyMs: data.latencyMs || 0,
        summary: data.summary || ('AI 已完成照片辨識，共擷取 ' + normalized.length + ' 筆種子資料'),
        previewDataUrl: compressed.previewDataUrl,
        items: normalized
      };
    } catch (err) {
      return {
        ok: false,
        error: '連線至 AI 辨識服務失敗：' + ((err && err.message) || '請檢查網路連線'),
        previewDataUrl: compressed.previewDataUrl
      };
    }
  }

  function mountAiPhotoUploadWidget(containerId, options) {
    const opts = options || {};
    const container = document.getElementById(containerId);
    if (!container) return null;

    const uidPrefix = containerId.replace(/[^a-zA-Z0-9_-]/g, '_');
    let recognizedCards = [];
    let uploadedThumbnails = [];
    let activeStream = null;
    let currentFacingMode = 'environment';
    let isCapturingShot = false;

    container.innerHTML =
      '<div class="p-4 rounded-4" style="background: linear-gradient(135deg, rgba(27,67,50,0.45), rgba(13,30,21,0.82)); backdrop-filter: blur(15px); border: 1.5px solid rgba(0,243,255,0.4); box-shadow: 0 12px 32px rgba(0,0,0,0.38);">' +
        '<div class="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-3">' +
          '<div>' +
            '<span class="farm-badge-pill cyan mb-1"><i class="fa-solid fa-wand-magic-sparkles me-1"></i> AI 視覺辨識 ． 拍照秒登錄</span>' +
            '<h3 class="h4 fw-bold text-white mb-1">拍照／選圖 AI 模型辨識登錄種子</h3>' +
            '<p class="small text-light opacity-75 mb-0">拍下種子包裝或手寫標籤（支援一張多包與多張連選），AI 自動辨識作物、科屬、農法、採種縣市與包數，核對官方長編碼後一鍵入庫。</p>' +
          '</div>' +
          '<span class="badge rounded-pill" style="background:rgba(255,161,0,0.16);color:#ffca3a;border:1px solid rgba(255,161,0,0.45);padding:6px 12px;">種子一換一（帶幾包換幾包）</span>' +
        '</div>' +

        '<div class="row g-2 mb-3">' +
          '<div class="col-md-4 col-sm-6">' +
            '<button type="button" id="' + uidPrefix + '_btnOpenCam" class="btn btn-primary-custom w-100 py-3 fw-bold rounded-4 interactive mb-0 d-flex align-items-center justify-content-center gap-2" style="min-height:56px;border:1.5px solid #00F3FF;font-size:0.95rem;">' +
              '<i class="fa-solid fa-camera fs-5"></i><span>開啟即時相機拍照</span>' +
            '</button>' +
            '<input type="file" id="' + uidPrefix + '_camInput" accept="image/*" capture="environment" class="d-none">' +
          '</div>' +
          '<div class="col-md-4 col-sm-6">' +
            '<button type="button" id="' + uidPrefix + '_btnNativeCam" class="btn btn-outline-warning w-100 py-3 fw-bold rounded-4 interactive mb-0 d-flex align-items-center justify-content-center gap-2" style="min-height:56px;font-size:0.92rem;">' +
              '<i class="fa-solid fa-mobile-screen-button fs-5"></i><span>📱 用手機原生相機拍（近拍最清晰）</span>' +
            '</button>' +
          '</div>' +
          '<div class="col-md-4 col-12">' +
            '<label class="btn btn-outline-info w-100 py-3 fw-bold rounded-4 interactive mb-0 d-flex align-items-center justify-content-center gap-2" style="min-height:56px;cursor:pointer;font-size:0.95rem;">' +
              '<i class="fa-solid fa-images fs-5"></i><span>選擇相簿照片（多張連選）</span>' +
              '<input type="file" id="' + uidPrefix + '_galleryInput" accept="image/*" multiple class="d-none">' +
            '</label>' +
          '</div>' +
        '</div>' +

        '<div id="' + uidPrefix + '_liveCamBox" class="p-3 rounded-4 mb-3 d-none" style="background: rgba(9,22,15,0.88); backdrop-filter: blur(15px); border: 1.5px solid rgba(0,243,255,0.55); box-shadow: 0 8px 24px rgba(0,0,0,0.45);">' +
          '<div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">' +
            '<div class="d-flex align-items-center gap-2 flex-wrap">' +
              '<span class="badge bg-info text-dark fw-bold"><i class="fa-solid fa-video me-1"></i>即時相機預覽</span>' +
              '<span id="' + uidPrefix + '_lensLabel" class="small text-light opacity-75">後鏡頭 (environment)</span>' +
              '<span id="' + uidPrefix + '_resBadge" class="badge bg-dark border border-info text-info font-mono d-none">HD</span>' +
            '</div>' +
            '<label class="form-check-label small text-light d-flex align-items-center gap-1" style="cursor:pointer;">' +
              '<input type="checkbox" id="' + uidPrefix + '_chkAutoCloseCam" class="form-check-input mt-0">' +
              '<span>拍完自動關閉鏡頭</span>' +
            '</label>' +
          '</div>' +

          '<div id="' + uidPrefix + '_liveVideoWrap" class="position-relative rounded-4 overflow-hidden mb-3" style="background:#000; border: 1px solid rgba(255,255,255,0.14);">' +
            '<video id="' + uidPrefix + '_liveVideo" autoplay playsinline muted style="width:100%;max-height:380px;min-height:220px;object-fit:cover;display:block;"></video>' +
            '<div style="position:absolute;inset:12%;border:2px dashed rgba(0,243,255,0.75);border-radius:1rem;pointer-events:none;box-shadow:0 0 0 9999px rgba(0,0,0,0.22);"></div>' +
            '<div style="position:absolute;bottom:10px;left:50%;transform:translateX(-50%);pointer-events:none;background:rgba(13,30,21,0.86);border:1px solid rgba(0,243,255,0.45);color:#e6fff7;padding:4px 12px;border-radius:999px;font-size:0.76rem;white-space:nowrap;">' +
              '<i class="fa-solid fa-crosshairs text-info me-1"></i>光線充足、文字對齊框內更清晰' +
            '</div>' +
            '<div id="' + uidPrefix + '_shutterFlash" style="position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none;transition:opacity 0.18s ease;"></div>' +
          '</div>' +

          '<div id="' + uidPrefix + '_liveCamControls" class="d-flex flex-wrap gap-2 justify-content-center">' +
            '<button type="button" id="' + uidPrefix + '_btnCaptureShot" class="btn btn-primary-custom flex-grow-1 py-2.5 px-4 fw-bold rounded-pill interactive" style="min-height:48px;border:1.5px solid #00F3FF;">' +
              '<i class="fa-solid fa-camera-retro me-1"></i>📸 拍攝並 AI 辨識' +
            '</button>' +
            '<button type="button" id="' + uidPrefix + '_btnSwitchLens" class="btn btn-outline-info py-2.5 px-3 fw-bold rounded-pill interactive">' +
              '<i class="fa-solid fa-camera-rotate me-1"></i>🔄 切換鏡頭' +
            '</button>' +
            '<button type="button" id="' + uidPrefix + '_btnCloseCam" class="btn btn-outline-danger py-2.5 px-3 fw-bold rounded-pill interactive">' +
              '<i class="fa-solid fa-xmark me-1"></i>✖️ 關閉相機' +
            '</button>' +
          '</div>' +

          '<div id="' + uidPrefix + '_camFallbackBox" class="p-3 rounded-3 d-none" style="background: rgba(255,161,0,0.12); border: 1px solid rgba(255,161,0,0.5);">' +
            '<div class="small text-warning fw-bold mb-2"><i class="fa-solid fa-triangle-exclamation me-1"></i><span id="' + uidPrefix + '_camErrorMsg">無法啟用即時鏡頭</span></div>' +
            '<div class="d-flex flex-wrap gap-2">' +
              '<button type="button" id="' + uidPrefix + '_btnFallbackSysCam" class="btn btn-warning text-dark fw-bold rounded-pill px-4 py-2 interactive">' +
                '<i class="fa-solid fa-folder-open me-1"></i>改用系統相機 / 選擇照片' +
              '</button>' +
              '<button type="button" id="' + uidPrefix + '_btnRetryCam" class="btn btn-outline-info btn-sm rounded-pill px-3">重試開啟相機</button>' +
              '<button type="button" id="' + uidPrefix + '_btnCloseFallback" class="btn btn-outline-secondary btn-sm rounded-pill px-3">關閉提示</button>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div id="' + uidPrefix + '_thumbStrip" class="d-flex flex-wrap gap-2 mb-3 d-none"></div>' +

        '<div id="' + uidPrefix + '_loadingBox" class="p-3 rounded-3 mb-3 d-none" style="background: rgba(13,30,21,0.75); border: 1px solid rgba(0,243,255,0.35);">' +
          '<div class="d-flex align-items-center gap-2 mb-2 text-info fw-bold small">' +
            '<span class="spinner-border spinner-border-sm"></span>' +
            '<span id="' + uidPrefix + '_loadingText">正在壓縮照片並呼叫 AI 模型辨識種子資訊...</span>' +
          '</div>' +
          '<div class="skeleton-shimmer mb-2" style="height:22px;width:65%;"></div>' +
          '<div class="skeleton-shimmer" style="height:48px;width:100%;"></div>' +
        '</div>' +

        '<div id="' + uidPrefix + '_summaryBanner" class="p-2.5 px-3 rounded-3 mb-3 small d-none"></div>' +

        '<div id="' + uidPrefix + '_cardsWrap" class="d-grid gap-3 mb-3"></div>' +

        '<div id="' + uidPrefix + '_commitBar" class="d-none pt-3 border-top border-secondary border-opacity-25">' +
          '<div class="d-flex justify-content-between align-items-center flex-wrap gap-2">' +
            '<div class="small text-light" id="' + uidPrefix + '_commitSummary"></div>' +
            '<div class="d-flex gap-2 flex-wrap">' +
              '<button type="button" id="' + uidPrefix + '_btnClear" class="btn btn-sm btn-outline-secondary rounded-pill px-3">清除重拍</button>' +
              '<button type="button" id="' + uidPrefix + '_btnCommit" class="btn btn-primary-custom rounded-pill px-4 py-2 fw-bold interactive">' +
                '<i class="fa-solid fa-check-double me-1"></i>確認登錄存入資料庫' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    const btnOpenCam = document.getElementById(uidPrefix + '_btnOpenCam');
    const btnNativeCam = document.getElementById(uidPrefix + '_btnNativeCam');
    const camInput = document.getElementById(uidPrefix + '_camInput');
    const galleryInput = document.getElementById(uidPrefix + '_galleryInput');
    const liveCamBox = document.getElementById(uidPrefix + '_liveCamBox');
    const lensLabel = document.getElementById(uidPrefix + '_lensLabel');
    const resBadge = document.getElementById(uidPrefix + '_resBadge');
    const chkAutoCloseCam = document.getElementById(uidPrefix + '_chkAutoCloseCam');
    const liveVideoWrap = document.getElementById(uidPrefix + '_liveVideoWrap');
    const liveVideo = document.getElementById(uidPrefix + '_liveVideo');
    const shutterFlash = document.getElementById(uidPrefix + '_shutterFlash');
    const liveCamControls = document.getElementById(uidPrefix + '_liveCamControls');
    const btnCaptureShot = document.getElementById(uidPrefix + '_btnCaptureShot');
    const btnSwitchLens = document.getElementById(uidPrefix + '_btnSwitchLens');
    const btnCloseCam = document.getElementById(uidPrefix + '_btnCloseCam');
    const camFallbackBox = document.getElementById(uidPrefix + '_camFallbackBox');
    const camErrorMsg = document.getElementById(uidPrefix + '_camErrorMsg');
    const btnFallbackSysCam = document.getElementById(uidPrefix + '_btnFallbackSysCam');
    const btnRetryCam = document.getElementById(uidPrefix + '_btnRetryCam');
    const btnCloseFallback = document.getElementById(uidPrefix + '_btnCloseFallback');
    const thumbStrip = document.getElementById(uidPrefix + '_thumbStrip');
    const loadingBox = document.getElementById(uidPrefix + '_loadingBox');
    const loadingText = document.getElementById(uidPrefix + '_loadingText');
    const summaryBanner = document.getElementById(uidPrefix + '_summaryBanner');
    const cardsWrap = document.getElementById(uidPrefix + '_cardsWrap');
    const commitBar = document.getElementById(uidPrefix + '_commitBar');
    const commitSummary = document.getElementById(uidPrefix + '_commitSummary');
    const btnClear = document.getElementById(uidPrefix + '_btnClear');
    const btnCommit = document.getElementById(uidPrefix + '_btnCommit');

    function stopActiveStreamOnly() {
      if (activeStream) {
        try {
          activeStream.getTracks().forEach(function (track) {
            try { track.stop(); } catch (_) {}
          });
        } catch (_) {}
        activeStream = null;
      }
      if (liveVideo) {
        try { liveVideo.pause(); } catch (_) {}
        try { liveVideo.srcObject = null; } catch (_) {}
      }
    }

    function stopLiveCamera() {
      stopActiveStreamOnly();
      if (liveCamBox) liveCamBox.classList.add('d-none');
      if (camFallbackBox) camFallbackBox.classList.add('d-none');
    }

    function showCameraFallback(reasonText) {
      stopActiveStreamOnly();
      liveCamBox.classList.remove('d-none');
      liveVideoWrap.classList.add('d-none');
      liveCamControls.classList.add('d-none');
      camFallbackBox.classList.remove('d-none');
      camErrorMsg.textContent = reasonText;
      showToast(reasonText, 'warning', 5000);
    }

    function describeCameraError(err) {
      const name = (err && err.name) || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        return '尚未授予瀏覽器相機權限（NotAllowedError），請允許網站存取相機，或點擊下方「改用系統相機 / 選擇照片」。';
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return '偵測不到可用的相機鏡頭裝置，請點擊下方「改用系統相機 / 選擇照片」上傳照片。';
      }
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        return '相機正被其他應用程式佔用中，請關閉佔用軟體後重試，或改用下方選擇照片。';
      }
      return '無法啟動即時相機（' + (name || (err && err.message) || '未知錯誤') + '），請改用下方「改用系統相機 / 選擇照片」。';
    }

    async function startLiveCamera(requestedFacing) {
      if (requestedFacing) currentFacingMode = requestedFacing;
      stopActiveStreamOnly();

      if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        showCameraFallback('此瀏覽器或目前非 HTTPS 安全連線不支援即時鏡頭，請點擊下方「改用系統相機 / 選擇照片」。');
        return false;
      }

      liveCamBox.classList.remove('d-none');
      camFallbackBox.classList.add('d-none');
      liveVideoWrap.classList.remove('d-none');
      liveCamControls.classList.remove('d-none');
      lensLabel.textContent = currentFacingMode === 'user' ? '前鏡頭 (user)' : '後鏡頭 (environment)';

      function updateResBadge(w, h, afEnabled) {
        if (!resBadge) return;
        if (w > 0 && h > 0) {
          resBadge.textContent = w + '×' + h + (afEnabled ? ' · AF' : '');
          resBadge.classList.remove('d-none');
        }
      }

      let stream = null;
      const nonRecoverableErrors = ['NotAllowedError', 'PermissionDeniedError', 'SecurityError', 'NotFoundError', 'DevicesNotFoundError'];
      const constraintSteps = [
        { video: { facingMode: { ideal: currentFacingMode }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
        { video: { facingMode: { ideal: currentFacingMode }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
        { video: true, audio: false }
      ];
      let lastErr = null;
      for (let i = 0; i < constraintSteps.length; i += 1) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraintSteps[i]);
          break;
        } catch (err) {
          lastErr = err;
          const errName = (err && err.name) || '';
          if (nonRecoverableErrors.indexOf(errName) !== -1) {
            break;
          }
        }
      }
      if (!stream) {
        showCameraFallback(describeCameraError(lastErr));
        return false;
      }

      activeStream = stream;
      let afEnabled = false;
      const videoTrack = typeof stream.getVideoTracks === 'function' ? stream.getVideoTracks()[0] : null;
      if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
        try {
          const caps = videoTrack.getCapabilities() || {};
          if (Array.isArray(caps.focusMode) && caps.focusMode.indexOf('continuous') !== -1 && typeof videoTrack.applyConstraints === 'function') {
            await videoTrack.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {});
            afEnabled = true;
          }
        } catch (_) {}
      }
      if (videoTrack && typeof videoTrack.getSettings === 'function') {
        try {
          const s = videoTrack.getSettings() || {};
          if (s.width && s.height) updateResBadge(s.width, s.height, afEnabled);
        } catch (_) {}
      }

      liveVideo.muted = true;
      liveVideo.playsInline = true;
      liveVideo.onloadedmetadata = function () {
        if (liveVideo.videoWidth && liveVideo.videoHeight) {
          updateResBadge(liveVideo.videoWidth, liveVideo.videoHeight, afEnabled);
        }
      };
      liveVideo.srcObject = stream;
      try {
        await liveVideo.play();
      } catch (_) {}
      if (liveVideo.videoWidth && liveVideo.videoHeight) {
        updateResBadge(liveVideo.videoWidth, liveVideo.videoHeight, afEnabled);
      }

      showToast('📷 即時相機已開啟（光線充足、文字對齊框內更清晰；手機近拍也可改點「用手機原生相機拍」）', 'info', 3500);
      return true;
    }

    function canvasToJpegFile(canvas, filename) {
      return new Promise(function (resolve, reject) {
        function wrapBlob(blob) {
          if (!blob) {
            reject(new Error('無法產生照片檔案'));
            return;
          }
          try {
            resolve(new File([blob], filename, { type: 'image/jpeg', lastModified: Date.now() }));
          } catch (_) {
            blob.name = filename;
            resolve(blob);
          }
        }
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob(function (blob) {
            if (blob) {
              wrapBlob(blob);
              return;
            }
            try {
              const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
              const bin = atob(dataUrl.split(',')[1] || '');
              const arr = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
              wrapBlob(new Blob([arr], { type: 'image/jpeg' }));
            } catch (e) {
              reject(e);
            }
          }, 'image/jpeg', 0.92);
        } else {
          try {
            const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
            const bin = atob(dataUrl.split(',')[1] || '');
            const arr = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
            wrapBlob(new Blob([arr], { type: 'image/jpeg' }));
          } catch (e) {
            reject(e);
          }
        }
      });
    }

    async function capturePhotoFromLiveCamera() {
      if (isCapturingShot) return;
      if (!activeStream || !liveVideo) {
        showToast('相機尚未就緒，請先點擊「開啟即時相機拍照」', 'warning');
        return;
      }
      isCapturingShot = true;
      btnCaptureShot.disabled = true;
      const origHtml = btnCaptureShot.innerHTML;
      btnCaptureShot.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>擷取畫面並辨識中...';

      try {
        const w = liveVideo.videoWidth || liveVideo.clientWidth || 1920;
        const h = liveVideo.videoHeight || liveVideo.clientHeight || 1080;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, w);
        canvas.height = Math.max(1, h);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(liveVideo, 0, 0, canvas.width, canvas.height);

        if (shutterFlash) {
          shutterFlash.style.opacity = '0.75';
          setTimeout(function () { shutterFlash.style.opacity = '0'; }, 140);
        }

        const photoFile = await canvasToJpegFile(canvas, 'seed_camera_' + Date.now() + '.jpg');
        if (chkAutoCloseCam && chkAutoCloseCam.checked) {
          stopLiveCamera();
        }
        await handleFiles([photoFile]);
      } catch (err) {
        showToast('擷取相機畫面失敗：' + ((err && err.message) || '請重試'), 'danger');
      } finally {
        isCapturingShot = false;
        btnCaptureShot.disabled = false;
        btnCaptureShot.innerHTML = origHtml;
      }
    }

    function recomputeCardCode(card, idx) {
      const tax = getTaxonomy();
      if (!tax) return;
      const existingCount = readStorage(STORAGE_KEYS.PUBLIC_CATALOG, []).length;
      const fam = tax.getFamilyInfo(card.cropFamilyCode) || tax.FAMILIES.ZZ;
      card.cropFamilyCode = fam.code;
      card.cropFamilyName = fam.name;
      card.scientificName = fam.latin || 'Plantae';
      const vc = (card.varietyCode && /^[A-Za-z0-9]{2,5}$/.test(card.varietyCode))
        ? card.varietyCode.toUpperCase()
        : tax.deriveVarietyCode(card.cropName, fam.code);
      card.varietyCode = vc;
      const reg = tax.getRegionInfo(card.regionCode) || tax.TAIWAN_REGIONS_MAP.TW03;
      card.regionCode = reg.code;
      card.regionName = reg.name;
      const meth = tax.getMethodInfo(card.farmingMethodCode) || tax.FARMING_METHODS.S;
      card.farmingMethodCode = meth.code;
      card.farmingMethod = meth.name;
      card.seedCode = tax.generateOfficialCode({
        familyCode: fam.code,
        varietyCode: vc,
        varietyName: card.cropName,
        methodCode: meth.code,
        regionCode: reg.code,
        harvestDate: card.harvestDate,
        seq: existingCount + idx + 1,
        isTemp: !opts.asOfficialCode
      });
    }

    function renderThumbnails() {
      if (uploadedThumbnails.length === 0) {
        thumbStrip.classList.add('d-none');
        thumbStrip.innerHTML = '';
        return;
      }
      thumbStrip.classList.remove('d-none');
      thumbStrip.innerHTML = uploadedThumbnails.map(function (t) {
        return (
          '<div class="position-relative rounded-3 overflow-hidden border border-info border-opacity-50" style="width:74px;height:74px;background:#000;">' +
            '<img src="' + t.url + '" alt="' + escapeHtml(t.name) + '" style="width:100%;height:100%;object-fit:cover;">' +
          '</div>'
        );
      }).join('');
    }

    function updateCommitSummary() {
      const activeCards = recognizedCards.filter(function (c) { return c.selected && c.cropName.trim(); });
      const totalPkgs = activeCards.reduce(function (s, c) { return s + Math.max(1, parseInt(c.packages, 10) || 1); }, 0);
      commitSummary.innerHTML =
        '已勾選 <strong class="text-info">' + activeCards.length + '</strong> 筆種子（共 <strong class="text-warning">' + totalPkgs + ' 包</strong> → 依一換一規則對應 <strong class="text-success">' + totalPkgs + ' 包</strong>額度）';
      btnCommit.disabled = activeCards.length === 0;
    }

    function renderCards() {
      if (recognizedCards.length === 0) {
        cardsWrap.innerHTML = '';
        commitBar.classList.add('d-none');
        return;
      }
      commitBar.classList.remove('d-none');
      const tax = getTaxonomy();

      cardsWrap.innerHTML = recognizedCards.map(function (card, idx) {
        recomputeCardCode(card, idx);
        const unclearSet = new Set((card.unclearFields || []).map(function (s) { return String(s).toLowerCase(); }));
        const hasUnclear = unclearSet.size > 0;
        const fieldCls = function (name) {
          return unclearSet.has(name.toLowerCase()) ? 'border-warning' : 'border-secondary';
        };
        const confPct = Math.round((card.confidence || 0.9) * 100);

        return (
          '<div class="p-3 rounded-4 border ' + (hasUnclear ? 'border-warning' : 'border-info') + ' border-opacity-50" style="background: rgba(13,30,21,0.82);" data-ai-card-idx="' + idx + '">' +
            '<div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2 pb-2 border-bottom border-secondary border-opacity-25">' +
              '<div class="d-flex align-items-center gap-2">' +
                '<input type="checkbox" class="form-check-input ai-card-check" data-idx="' + idx + '" ' + (card.selected ? 'checked' : '') + '>' +
                '<strong class="text-white">AI 辨識核對卡 #' + (idx + 1) + '</strong>' +
                '<span class="badge bg-info text-dark font-mono">信心 ' + confPct + '%</span>' +
                (hasUnclear ? '<span class="badge bg-warning text-dark"><i class="fa-solid fa-triangle-exclamation me-1"></i>建議複核模糊欄位</span>' : '') +
              '</div>' +
              '<button type="button" class="btn btn-sm btn-outline-danger rounded-pill px-2 py-0 ai-card-remove" data-idx="' + idx + '"><i class="fa-solid fa-trash"></i> 移除</button>' +
            '</div>' +

            '<div class="row g-2 mb-2">' +
              '<div class="col-md-4">' +
                '<label class="form-label small text-light mb-1">作物 / 品種名稱 *</label>' +
                '<input type="text" class="form-control form-control-sm bg-dark text-white ' + fieldCls('cropName') + ' ai-f-crop" data-idx="' + idx + '" value="' + escapeHtml(card.cropName) + '" required>' +
              '</div>' +
              '<div class="col-md-4">' +
                '<label class="form-label small text-light mb-1">植物科屬 (17 科屬)</label>' +
                '<select class="form-select form-select-sm bg-dark text-white ' + fieldCls('cropFamilyCode') + ' ai-f-family" data-idx="' + idx + '"></select>' +
              '</div>' +
              '<div class="col-md-2 col-6">' +
                '<label class="form-label small text-light mb-1">品種簡碼</label>' +
                '<input type="text" maxlength="5" class="form-control form-control-sm bg-dark text-warning font-mono fw-bold ' + fieldCls('varietyCode') + ' ai-f-varcode" data-idx="' + idx + '" value="' + escapeHtml(card.varietyCode) + '">' +
              '</div>' +
              '<div class="col-md-2 col-6">' +
                '<label class="form-label small text-light mb-1">包數 (1:1) *</label>' +
                '<input type="number" min="1" max="500" class="form-control form-control-sm bg-dark text-info fw-bold ' + fieldCls('packages') + ' ai-f-pkgs" data-idx="' + idx + '" value="' + card.packages + '">' +
              '</div>' +
              '<div class="col-md-3 col-6">' +
                '<label class="form-label small text-light mb-1">採種農法</label>' +
                '<select class="form-select form-select-sm bg-dark text-white ' + fieldCls('farmingMethodCode') + ' ai-f-method" data-idx="' + idx + '"></select>' +
              '</div>' +
              '<div class="col-md-3 col-6">' +
                '<label class="form-label small text-light mb-1">採種地區 (無括號)</label>' +
                '<select class="form-select form-select-sm bg-dark text-white ' + fieldCls('regionCode') + ' ai-f-region" data-idx="' + idx + '"></select>' +
              '</div>' +
              '<div class="col-md-2 col-6">' +
                '<label class="form-label small text-light mb-1">採收年月</label>' +
                '<input type="month" class="form-control form-control-sm bg-dark text-white ' + fieldCls('harvestDate') + ' ai-f-date" data-idx="' + idx + '" value="' + escapeHtml(card.harvestDate) + '">' +
              '</div>' +
              '<div class="col-md-2 col-6">' +
                '<label class="form-label small text-light mb-1">留種世代</label>' +
                '<input type="number" min="1" max="99" class="form-control form-control-sm bg-dark text-white ' + fieldCls('generation') + ' ai-f-gen" data-idx="' + idx + '" value="' + card.generation + '">' +
              '</div>' +
              '<div class="col-md-2 col-12">' +
                '<label class="form-label small text-light mb-1">提供農友 *</label>' +
                '<input type="text" class="form-control form-control-sm bg-dark text-white ' + fieldCls('providerName') + ' ai-f-provider" data-idx="' + idx + '" value="' + escapeHtml(card.providerName) + '" placeholder="提供者姓名">' +
              '</div>' +
            '</div>' +

            '<div class="d-flex justify-content-between align-items-center flex-wrap gap-2 p-2 rounded-3" style="background: rgba(27,67,50,0.55); border: 1px solid rgba(0,243,255,0.35);">' +
              '<div class="small"><span class="text-info fw-bold">官方 14~18 碼長編碼預覽：</span><code class="text-warning fw-bold fs-6 ai-code-preview" data-idx="' + idx + '">' + escapeHtml(card.seedCode) + '</code></div>' +
              '<span class="badge bg-success bg-opacity-75 ai-pkg-badge" data-idx="' + idx + '">提供 ' + card.packages + ' 包 → 一換一 ' + card.packages + ' 包</span>' +
            '</div>' +
            ((card._dupMatch && (card._dupMatch.hasDuplicate || card._dupMatch.hasHistoricalMatch))
              ? '<div class="mt-2 p-2 rounded-3 d-flex justify-content-between align-items-center flex-wrap gap-2" style="background: rgba(255,161,0,0.14); border: 1px solid rgba(255,161,0,0.55);">' +
                  '<div class="small text-warning">' +
                    '<i class="fa-solid fa-triangle-exclamation me-1"></i>' +
                    (card._dupMatch.hasDuplicate ? '本次暫時倉已有重複紀錄；' : '') +
                    (card._dupMatch.hasHistoricalMatch ? '命中 2025-12 歷史備份紀錄（' + escapeHtml((card._dupMatch.historicalMatches[0] && card._dupMatch.historicalMatches[0].seedName) || '') + '）' : '') +
                  '</div>' +
                  '<button type="button" class="btn btn-sm btn-warning text-dark fw-bold rounded-pill px-3 ai-card-dup-resolve" data-idx="' + idx + '"><i class="fa-solid fa-code-compare me-1"></i>確認比對 / 匯入備份</button>' +
                '</div>'
              : '') +
          '</div>'
        );
      }).join('');

      // Populate official taxonomy selects inside each rendered card
      recognizedCards.forEach(function (card, idx) {
        const cardEl = cardsWrap.querySelector('[data-ai-card-idx="' + idx + '"]');
        if (!cardEl || !tax) return;
        tax.renderFamilySelect(cardEl.querySelector('.ai-f-family'), { selectedValue: card.cropFamilyCode });
        tax.renderMethodSelect(cardEl.querySelector('.ai-f-method'), { selectedValue: card.farmingMethodCode });
        tax.renderRegionSelectWithOptgroups(cardEl.querySelector('.ai-f-region'), { includePlaceholder: false, selectedValue: card.regionCode });
      });

      // Bind live edit events
      cardsWrap.querySelectorAll('.ai-card-check').forEach(function (el) {
        el.onchange = function () {
          recognizedCards[Number(this.dataset.idx)].selected = this.checked;
          updateCommitSummary();
        };
      });
      cardsWrap.querySelectorAll('.ai-card-remove').forEach(function (el) {
        el.onclick = function () {
          recognizedCards.splice(Number(this.dataset.idx), 1);
          renderCards();
        };
      });
      cardsWrap.querySelectorAll('.ai-card-dup-resolve').forEach(function (el) {
        el.onclick = async function () {
          const idx = Number(this.dataset.idx);
          const card = recognizedCards[idx];
          if (!card || !card._dupMatch) return;
          const decision = await promptDuplicateOrBackupConfirmModal({
            currentMatches: card._dupMatch.currentMatches,
            historicalMatches: card._dupMatch.historicalMatches,
            allowUseExisting: true,
            allowCreateNew: true
          });
          if (decision.action === 'import_backup' && decision.item) {
            const impRes = await importConfirmedBackupItems([Object.assign({}, decision.item, { importPackages: decision.packages })], {
              asOfficialCode: Boolean(opts.asOfficialCode)
            });
            if (impRes.ok) {
              showToast('已從 2025-12 歷史備份確認匯入「' + decision.item.seedName + '」(' + decision.packages + ' 包)', 'success');
              recognizedCards.splice(idx, 1);
              renderCards();
              if (typeof opts.onSaved === 'function') opts.onSaved(impRes);
            }
          } else if (decision.action === 'use_existing') {
            showToast('已保留暫時倉現有紀錄並略過此筆重複卡', 'info');
            recognizedCards.splice(idx, 1);
            renderCards();
          } else if (decision.action === 'create_new') {
            card._dupMatch = null;
            renderCards();
          }
        };
      });

      function syncField(selector, prop, transform, reDeriveVarCode) {
        cardsWrap.querySelectorAll(selector).forEach(function (el) {
          const handler = function () {
            const idx = Number(this.dataset.idx);
            const card = recognizedCards[idx];
            if (!card) return;
            card[prop] = transform ? transform(this.value) : this.value;
            if (reDeriveVarCode && tax) {
              card.varietyCode = tax.deriveVarietyCode(card.cropName, card.cropFamilyCode);
              const vcInput = cardsWrap.querySelector('.ai-f-varcode[data-idx="' + idx + '"]');
              if (vcInput) vcInput.value = card.varietyCode;
            }
            recomputeCardCode(card, idx);
            const codeEl = cardsWrap.querySelector('.ai-code-preview[data-idx="' + idx + '"]');
            if (codeEl) codeEl.textContent = card.seedCode;
            const pkgBadge = cardsWrap.querySelector('.ai-pkg-badge[data-idx="' + idx + '"]');
            if (pkgBadge) pkgBadge.textContent = '提供 ' + card.packages + ' 包 → 一換一 ' + card.packages + ' 包';
            updateCommitSummary();
          };
          el.oninput = handler;
          el.onchange = handler;
        });
      }

      syncField('.ai-f-crop', 'cropName', function (v) { return v.trim(); }, true);
      syncField('.ai-f-family', 'cropFamilyCode', null, true);
      syncField('.ai-f-varcode', 'varietyCode', function (v) { return v.trim().toUpperCase(); }, false);
      syncField('.ai-f-pkgs', 'packages', function (v) { return Math.max(1, parseInt(v, 10) || 1); }, false);
      syncField('.ai-f-method', 'farmingMethodCode', null, false);
      syncField('.ai-f-region', 'regionCode', null, false);
      syncField('.ai-f-date', 'harvestDate', null, false);
      syncField('.ai-f-gen', 'generation', function (v) { return Math.max(1, parseInt(v, 10) || 1); }, false);
      syncField('.ai-f-provider', 'providerName', function (v) { return v.trim(); }, false);

      updateCommitSummary();
    }

    async function handleFiles(fileList) {
      const files = Array.from(fileList || []).filter(Boolean);
      if (files.length === 0) return;

      loadingBox.classList.remove('d-none');
      summaryBanner.classList.add('d-none');

      const defaultProvider = typeof opts.getDefaultProvider === 'function'
        ? opts.getDefaultProvider()
        : getActiveUser();

      let totalFound = 0;
      let lastSummary = '';
      let isMock = false;

      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        loadingText.textContent = '正在辨識第 ' + (i + 1) + ' / ' + files.length + ' 張照片（' + f.name + '）...';
        const res = await recognizeSeedFromImageFile(f, { defaultProvider: defaultProvider });
        if (res.previewDataUrl) {
          uploadedThumbnails.push({ name: f.name, url: res.previewDataUrl });
          renderThumbnails();
        }
        if (res.ok && res.isSeedPhoto === false) {
          showToast(res.summary || '此照片似乎不是種子包裝或標籤，請重新對焦拍攝種子袋。', 'warning', 5000);
        } else if (res.ok && Array.isArray(res.items) && res.items.length > 0) {
          for (let k = 0; k < res.items.length; k += 1) {
            const it = res.items[k];
            const dup = await findDuplicateOrHistoricalMatches({
              seedCode: it.seedCode,
              seedName: it.cropName,
              providerName: it.providerName
            });
            if (dup && (dup.hasDuplicate || dup.hasHistoricalMatch)) {
              it._dupMatch = dup;
            }
          }
          recognizedCards = recognizedCards.concat(res.items);
          totalFound += res.items.length;
          lastSummary = res.summary || '';
          if (res.isSandboxMock) isMock = true;
        } else if (!res.ok) {
          showToast(res.error || '照片辨識失敗', 'warning', 5000);
        }
      }

      loadingBox.classList.add('d-none');

      if (totalFound > 0) {
        summaryBanner.className = 'p-2.5 px-3 rounded-3 mb-3 small ' + (isMock ? 'bg-info bg-opacity-10 text-info border border-info border-opacity-50' : 'bg-success bg-opacity-15 text-success border border-success border-opacity-50');
        summaryBanner.innerHTML = '<i class="fa-solid fa-sparkles me-1"></i> ' + escapeHtml(lastSummary || ('AI 已成功辨識 ' + totalFound + ' 筆種子資料，請核對下方卡片後按「確認登錄存入資料庫」。'));
        summaryBanner.classList.remove('d-none');
        renderCards();
        showToast('📸 AI 已辨識 ' + totalFound + ' 筆種子資料，請核對後確認登錄！', 'success');
      } else {
        showToast('未能從照片中辨識出種子標籤文字，請重新對焦拍攝或展開下方手動填寫。', 'warning', 4500);
      }

      camInput.value = '';
      galleryInput.value = '';
    }

    btnOpenCam.addEventListener('click', function () { startLiveCamera(currentFacingMode); });
    if (btnNativeCam) btnNativeCam.addEventListener('click', function () { camInput.click(); });
    btnCaptureShot.addEventListener('click', function () { capturePhotoFromLiveCamera(); });
    btnSwitchLens.addEventListener('click', function () {
      const nextFacing = currentFacingMode === 'environment' ? 'user' : 'environment';
      startLiveCamera(nextFacing);
    });
    btnCloseCam.addEventListener('click', function () {
      stopLiveCamera();
      showToast('已關閉相機並釋放鏡頭', 'info', 2000);
    });
    btnFallbackSysCam.addEventListener('click', function () { camInput.click(); });
    btnRetryCam.addEventListener('click', function () { startLiveCamera(currentFacingMode); });
    btnCloseFallback.addEventListener('click', function () { stopLiveCamera(); });

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', stopLiveCamera);
      window.addEventListener('beforeunload', stopLiveCamera);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('hidden.bs.tab', function () {
        if (activeStream && container && container.offsetParent === null) {
          stopLiveCamera();
        }
      });
    }

    camInput.addEventListener('change', function (e) { handleFiles(e.target.files); });
    galleryInput.addEventListener('change', function (e) { handleFiles(e.target.files); });

    btnClear.addEventListener('click', function () {
      stopLiveCamera();
      recognizedCards = [];
      uploadedThumbnails = [];
      renderThumbnails();
      renderCards();
      summaryBanner.classList.add('d-none');
    });

    btnCommit.addEventListener('click', async function () {
      const selectedCards = recognizedCards.filter(function (c) { return c.selected && c.cropName.trim(); });
      if (selectedCards.length === 0) {
        showToast('請至少保留 1 筆已填寫作物名稱的辨識卡', 'warning');
        return;
      }

      const activeUser = typeof opts.getDefaultProvider === 'function' ? opts.getDefaultProvider() : getActiveUser();
      const missingProvider = selectedCards.find(function (c) { return !c.providerName && !(activeUser && activeUser.name); });
      if (missingProvider) {
        showToast('請於辨識核對卡填寫「提供農友」姓名再送出', 'warning');
        return;
      }

      btnCommit.disabled = true;
      btnCommit.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> 寫入資料庫中...';

      const existingCount = readStorage(STORAGE_KEYS.PUBLIC_CATALOG, []).length;
      const rowsToUpload = selectedCards.map(function (c, idx) {
        return normalizeBatchRow({
          seedName: c.cropName,
          variety: c.subVariety,
          familyCode: c.cropFamilyCode,
          varietyCode: c.varietyCode,
          methodCode: c.farmingMethodCode,
          regionCode: c.regionCode,
          harvestDate: c.harvestDate,
          generation: c.generation,
          packages: c.packages,
          grams: c.grams,
          providerName: c.providerName || (activeUser && activeUser.name) || '現場拍照提供者',
          farm: (activeUser && activeUser.farm) || '',
          notes: c.notes || 'AI 拍照辨識登錄',
          asOfficialCode: Boolean(opts.asOfficialCode)
        }, idx, activeUser, existingCount + 1);
      });

      const res = await batchUploadSeeds(rowsToUpload, {
        asOfficialCode: Boolean(opts.asOfficialCode),
        providerPhone: (activeUser && activeUser.phone) || '',
        providerEmail: (activeUser && activeUser.email) || ''
      });

      btnCommit.disabled = false;
      btnCommit.innerHTML = '<i class="fa-solid fa-check-double me-1"></i>確認登錄存入資料庫';

      if (res.ok) {
        // Remember active user name for seamless my-seeds sync
        const firstProv = rowsToUpload[0] && rowsToUpload[0].providerName;
        if (firstProv && (!activeUser || !activeUser.name)) {
          setActiveUser({
            name: firstProv,
            regionCode: rowsToUpload[0].regionCode,
            regionName: rowsToUpload[0].regionName
          });
        }
        stopLiveCamera();
        recognizedCards = [];
        uploadedThumbnails = [];
        renderThumbnails();
        renderCards();
        summaryBanner.classList.add('d-none');
        showToast('🎉 AI 拍照辨識登錄成功！已寫入 ' + res.count + ' 筆種子（共 ' + res.totalPackages + ' 包 → 一換一可換 ' + res.totalPackages + ' 包）！', 'success', 5500);
        if (typeof opts.onSaved === 'function') opts.onSaved(res);
      } else {
        showToast(res.error || '登錄寫入失敗', 'danger');
      }
    });

    return {
      clear: function () { btnClear.click(); },
      stopCamera: stopLiveCamera,
      getCards: function () { return recognizedCards; }
    };
  }

  // =========================================================================
  // 公開 API 掛載
  // =========================================================================

  root.ShumeiSeedCore = {
    FIREBASE_CONFIG: FIREBASE_CONFIG,
    FUNCTIONS_BASE: FUNCTIONS_BASE,
    CURRENT_EVENT_SESSION: CURRENT_EVENT_SESSION,
    HISTORICAL_SESSION: HISTORICAL_SESSION,
    STAMP_CARD_MAX_POINTS: STAMP_CARD_MAX_POINTS,
    STORAGE_KEYS: STORAGE_KEYS,
    db: firebaseDb,
    auth: firebaseAuth,
    isLocalSandbox: isLocalSandbox,
    escapeHtml: escapeHtml,
    normalizePhone: normalizePhone,
    formatDateTime: formatDateTime,
    formatDateOnly: formatDateOnly,
    readStorage: readStorage,
    writeStorage: writeStorage,
    generateId: generateId,
    getRegionText: getRegionText,
    getFamilyText: getFamilyText,
    getMethodText: getMethodText,
    ensureSignedIn: ensureSignedIn,
    signInWithGoogle: signInWithGoogle,
    isStaffAuthenticated: isStaffAuthenticated,
    loginStaffWithPassword: loginStaffWithPassword,
    enableLocalSandboxStaffMode: enableLocalSandboxStaffMode,
    logoutStaff: logoutStaff,
    getAuthHeaders: getAuthHeaders,
    getActiveUser: getActiveUser,
    setActiveUser: setActiveUser,
    clearActiveUser: clearActiveUser,
    showToast: showToast,
    showConfirmModal: showConfirmModal,
    openStaffAuthModal: openStaffAuthModal,
    renderExchangeNav: renderExchangeNav,
    refreshNavStaffBadge: refreshNavStaffBadge,
    updateNavQuotaPill: updateNavQuotaPill,
    verifyProviderIdentity: verifyProviderIdentity,
    searchProvidersStaff: searchProvidersStaff,
    normalizeParticipant: normalizeParticipant,
    getParticipantQuotaStats: getParticipantQuotaStats,
    listParticipants: listParticipants,
    getParticipantById: getParticipantById,
    getProviderCurrentPackages: getProviderCurrentPackages,
    registerParticipant: registerParticipant,
    grantParticipantQuota: grantParticipantQuota,
    parseBatchSeedInput: parseBatchSeedInput,
    downloadBatchTemplateCSV: downloadBatchTemplateCSV,
    batchUploadSeeds: batchUploadSeeds,
    fetchSeedCatalog: fetchSeedCatalog,
    lookupSeedByCode: lookupSeedByCode,
    confirmSeedClaims: confirmSeedClaims,
    clearTempVault: clearTempVault,
    fetchHistoricalBackupProvides: fetchHistoricalBackupProvides,
    stageBackupItemsFromFileText: stageBackupItemsFromFileText,
    importConfirmedBackupItems: importConfirmedBackupItems,
    findDuplicateOrHistoricalMatches: findDuplicateOrHistoricalMatches,
    promptDuplicateOrBackupConfirmModal: promptDuplicateOrBackupConfirmModal,
    fetchMySeedLists: fetchMySeedLists,
    renderQrCode: renderQrCode,
    startQrScanner: startQrScanner,
    stopQrScanner: stopQrScanner,
    compressImageFile: compressImageFile,
    recognizeSeedFromImageFile: recognizeSeedFromImageFile,
    mountAiPhotoUploadWidget: mountAiPhotoUploadWidget
  };
})(typeof window !== 'undefined' ? window : globalThis);
