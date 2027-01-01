/**
 * Shumei Cadres & LINE Mapping Manager (幹部名單與 LINE 綁定管理)
 */

firebase.initializeApp({
  apiKey: 'AIzaSyA8KmjgG2SWv2XVTlqMcxxa2PbljlX7ueU',
  authDomain: 'shumei-2025.firebaseapp.com',
  databaseURL: 'https://shumei-2025.firebaseio.com',
  projectId: 'shumei-2025',
});

const auth = firebase.auth();
const db = firebase.firestore();

// System Preset Dropdown Options (系統預設選單項目)
const DEFAULT_CADRE_CONFIG = {
  roles: [
    "小組長",
    "副組長",
    "青年幹部",
    "世話人 / 助教師",
    "專案負責人",
    "總會幹部"
  ],
  groups: [
    "松恩組",
    "泰佑組",
    "惠婷組",
    "家綺組",
    "菱瞳組",
    "和生組",
    "宗珉組",
    "懿翎組",
    "大學生組",
    "秀明自然農法 / 市集組",
    "現場櫃檯 / 接待組",
    "資訊 / 文宣影音組",
    "跨組 / 總會直屬"
  ]
};

// Global State
let cadreConfig = {
  roles: [...DEFAULT_CADRE_CONFIG.roles],
  groups: [...DEFAULT_CADRE_CONFIG.groups]
};
let currentCadresData = {
  editorList: [],
  editors: {},
  lineUserIdToName: {},
  emailToName: {}
};
let allMemberNames = [];
let currentUserCanEdit = false;
let currentFilter = 'all'; // 'all', 'bound', 'unbound'
let cadreModalInstance = null;
let lineGuideModalInstance = null;
let cadreConfigModalInstance = null;

function canEditCadres() {
  return currentUserCanEdit === true;
}

function applyCadresRoleUI() {
  const allow = canEditCadres();
  const cfgBtn = document.getElementById('btn-open-cadre-config');
  const addBtn = document.getElementById('btn-add-cadre');
  if (cfgBtn) cfgBtn.classList.toggle('d-none', !allow);
  if (addBtn) addBtn.classList.toggle('d-none', !allow);
}

function computeSyncedAdminsEmails(existingAdminsEmails = [], editorsMap = {}, extraExcluded = new Set()) {
  const activeEditableSet = new Set();
  const nonEditableOrInactiveSet = new Set(extraExcluded);

  Object.values(editorsMap || {}).forEach((editor) => {
    if (!editor || typeof editor !== 'object') return;
    const em = String(editor.email || '').trim().toLowerCase();
    if (!em) return;
    if (editor.active !== false && editor.canEdit === true) {
      activeEditableSet.add(em);
      nonEditableOrInactiveSet.delete(em);
    } else if (!activeEditableSet.has(em)) {
      nonEditableOrInactiveSet.add(em);
    }
  });

  const merged = [];
  const seen = new Set();
  (Array.isArray(existingAdminsEmails) ? existingAdminsEmails : []).forEach((raw) => {
    const em = String(raw || '').trim().toLowerCase();
    if (!em || nonEditableOrInactiveSet.has(em) || seen.has(em)) return;
    seen.add(em);
    merged.push(em);
  });
  activeEditableSet.forEach((em) => {
    if (!seen.has(em)) {
      seen.add(em);
      merged.push(em);
    }
  });
  return merged;
}

async function syncAdminsWhitelistFromEditors(editorsMap, extraExcluded = new Set()) {
  try {
    const adminsRef = db.collection('info').doc('admins');
    const adminsSnap = await adminsRef.get().catch(() => null);
    const existing = (adminsSnap && adminsSnap.exists && Array.isArray(adminsSnap.data().emails))
      ? adminsSnap.data().emails
      : [];
    const synced = computeSyncedAdminsEmails(existing, editorsMap, extraExcluded);
    await adminsRef.set({
      emails: synced,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  } catch (err) {
    console.warn("同步 info/admins 白名單略過:", err);
  }
}

// Auth Listener
auth.onAuthStateChanged(async (user) => {
  if (!user) {
    window.location.href = '/index.html';
    return;
  }

  const isLeader = sessionStorage.getItem('SHUMEI_LEADER_AUTH') === 'true' ||
                   localStorage.getItem('SHUMEI_LEADER_AUTH') === 'true' ||
                   localStorage.getItem('SHUMEI_USER_ROLE') === 'leader';

  if (user.isAnonymous || (!user.email && (user.uid || '').startsWith('cadre_pwd_'))) {
    const tokenRes = await user.getIdTokenResult(true).catch(() => ({ claims: {} }));
    const claims = (tokenRes && tokenRes.claims) || {};
    if (!isLeader || claims.cadre !== true) {
      sessionStorage.removeItem('SHUMEI_LEADER_AUTH');
      sessionStorage.removeItem('SHUMEI_CAN_EDIT');
      sessionStorage.removeItem('SHUMEI_CADRE_NAME');
      localStorage.removeItem('SHUMEI_LEADER_AUTH');
      localStorage.removeItem('SHUMEI_USER_ROLE');
      localStorage.removeItem('SHUMEI_CAN_EDIT');
      localStorage.removeItem('SHUMEI_CADRE_NAME');
      if (unsubscribeEditors) { unsubscribeEditors(); unsubscribeEditors = null; }
      if (unsubscribeConfig) { unsubscribeConfig(); unsubscribeConfig = null; }
      if (user.isAnonymous) {
        await auth.signOut().catch(() => {});
      }
      window.location.href = '/index.html?reauth=cadre';
      return;
    }
    let claimCanEdit = sessionStorage.getItem('SHUMEI_CAN_EDIT') !== 'false' && localStorage.getItem('SHUMEI_CAN_EDIT') !== 'false';
    if (typeof claims.canEdit === 'boolean') {
      claimCanEdit = claims.canEdit;
    }
    currentUserCanEdit = claimCanEdit;
  } else if (user.email) {
    const emailLower = user.email.trim().toLowerCase();
    try {
      const [adminsSnap, editorsSnap, tokenRes] = await Promise.all([
        db.collection('info').doc('admins').get().catch(() => null),
        db.collection('info').doc('editors').get().catch(() => null),
        user.getIdTokenResult(true).catch(() => ({ claims: {} }))
      ]);
      const claims = (tokenRes && tokenRes.claims) || {};
      const adminsEmails = (adminsSnap && adminsSnap.exists && Array.isArray(adminsSnap.data().emails))
        ? adminsSnap.data().emails.map(e => String(e || '').trim().toLowerCase())
        : [];
      const inAdmins = adminsEmails.includes(emailLower);

      const edData = (editorsSnap && editorsSnap.exists) ? (editorsSnap.data() || {}) : {};
      const edMap = edData.editors || {};
      const emailToName = edData.emailToName || {};
      const matchedKey = emailToName[emailLower] || Object.keys(edMap).find(k => String(edMap[k]?.email || '').trim().toLowerCase() === emailLower);
      const matchedRec = matchedKey ? edMap[matchedKey] : null;

      if (matchedRec && matchedRec.active === false) {
        window.location.href = '/member/index.html';
        return;
      }
      if (!inAdmins && !matchedRec && claims.cadre !== true) {
        window.location.href = '/member/index.html';
        return;
      }
      currentUserCanEdit = Boolean(
        inAdmins ||
        (matchedRec && matchedRec.canEdit === true) ||
        claims.canEdit === true
      );
      sessionStorage.setItem('SHUMEI_LEADER_AUTH', 'true');
      localStorage.setItem('SHUMEI_LEADER_AUTH', 'true');
      localStorage.setItem('SHUMEI_USER_ROLE', 'leader');
      sessionStorage.setItem('SHUMEI_CAN_EDIT', currentUserCanEdit ? 'true' : 'false');
      localStorage.setItem('SHUMEI_CAN_EDIT', currentUserCanEdit ? 'true' : 'false');
    } catch (err) {
      console.error("Verify cadre permission failed:", err);
      currentUserCanEdit = false;
    }
  } else {
    window.location.href = '/index.html';
    return;
  }

  applyCadresRoleUI();
  initCadresPage();
});

function signOut() {
  if (unsubscribeEditors) {
    unsubscribeEditors();
    unsubscribeEditors = null;
  }
  if (unsubscribeConfig) {
    unsubscribeConfig();
    unsubscribeConfig = null;
  }
  sessionStorage.removeItem('SHUMEI_LEADER_AUTH');
  sessionStorage.removeItem('SHUMEI_CAN_EDIT');
  sessionStorage.removeItem('SHUMEI_CADRE_NAME');
  localStorage.removeItem('SHUMEI_LEADER_AUTH');
  localStorage.removeItem('SHUMEI_USER_ROLE');
  localStorage.removeItem('SHUMEI_CAN_EDIT');
  localStorage.removeItem('SHUMEI_CADRE_NAME');
  auth.signOut().then(() => {
    window.location.href = '/index.html';
  });
}

function initCadresPage() {
  if (window.bootstrap) {
    const editEl = document.getElementById('cadreEditModal');
    if (editEl) cadreModalInstance = new bootstrap.Modal(editEl);
    const guideEl = document.getElementById('lineGuideModal');
    if (guideEl) lineGuideModalInstance = new bootstrap.Modal(guideEl);
    const configEl = document.getElementById('cadreConfigModal');
    if (configEl) cadreConfigModalInstance = new bootstrap.Modal(configEl);
  }

  loadSystemPassword();
  loadAllMemberNames();
  listenToCadreConfig();
  listenToCadresData();
}

/**
 * 即時監聽 info/cadre_config 自訂職稱與組別清單
 */
let unsubscribeConfig = null;
function listenToCadreConfig() {
  if (unsubscribeConfig) unsubscribeConfig();

  unsubscribeConfig = db.collection('info').doc('cadre_config').onSnapshot((doc) => {
    if (doc.exists) {
      const data = doc.data();
      const roles = (Array.isArray(data.roles) && data.roles.length > 0) ? data.roles : DEFAULT_CADRE_CONFIG.roles;
      const groups = (Array.isArray(data.groups) && data.groups.length > 0) ? data.groups : DEFAULT_CADRE_CONFIG.groups;
      cadreConfig = { roles, groups };
    } else {
      cadreConfig = {
        roles: [...DEFAULT_CADRE_CONFIG.roles],
        groups: [...DEFAULT_CADRE_CONFIG.groups]
      };
    }
    populateDropdownOptions();
    renderCadres();
  }, (err) => {
    console.warn("Failed to listen to cadre_config:", err);
    cadreConfig = {
      roles: [...DEFAULT_CADRE_CONFIG.roles],
      groups: [...DEFAULT_CADRE_CONFIG.groups]
    };
    populateDropdownOptions();
  });
}

/**
 * 填充下拉選單選項
 */
function populateDropdownOptions(selectedTitle, selectedGroup) {
  const titleSelect = document.getElementById('cadre-title-select');
  const groupSelect = document.getElementById('cadre-group-select');

  if (titleSelect) {
    const currentVal = selectedTitle || titleSelect.value || cadreConfig.roles[0];
    let roles = [...cadreConfig.roles];
    if (currentVal && !roles.includes(currentVal)) {
      roles.unshift(currentVal);
    }
    titleSelect.innerHTML = roles.map(r => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('');
    titleSelect.value = currentVal;
  }

  if (groupSelect) {
    const currentVal = selectedGroup || groupSelect.value || cadreConfig.groups[0];
    let groups = [...cadreConfig.groups];
    if (currentVal && !groups.includes(currentVal)) {
      groups.unshift(currentVal);
    }
    groupSelect.innerHTML = groups.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');
    groupSelect.value = currentVal;
  }
}

/**
 * 解析職稱與所屬組別 (向下相容歷史字串)
 */
function parseCadreRole(item) {
  let roleTitle = (item.roleTitle || '').trim();
  let group = (item.group || '').trim();

  if (!roleTitle && !group && item.role) {
    const rawRole = String(item.role).trim();
    if (rawRole.includes('•')) {
      const parts = rawRole.split('•').map(s => s.trim());
      roleTitle = parts[0] || '';
      group = parts[1] || '';
    } else if (rawRole.includes(' / ')) {
      const parts = rawRole.split(' / ').map(s => s.trim());
      roleTitle = parts[0] || '';
      group = parts[1] || '';
    } else {
      if (cadreConfig.groups.includes(rawRole)) {
        roleTitle = '小組長';
        group = rawRole;
      } else {
        roleTitle = rawRole;
        group = '跨組 / 總會直屬';
      }
    }
  }

  if (!roleTitle) roleTitle = '青年幹部';
  if (!group) group = '跨組 / 總會直屬';

  return { roleTitle, group };
}

/**
 * 設定 LINE 認證教學指令預留格式 (遵循資安原則，不在畫面明碼顯示密碼)
 */
function loadSystemPassword() {
  const cmdEl = document.getElementById('sample-line-command');
  if (cmdEl) {
    cmdEl.innerText = '幹部認證 專屬密碼 您的姓名（不用加中括號）';
  }
}

/**
 * 載入資料庫所有成員姓名供下拉輔助選擇
 */
function loadAllMemberNames() {
  db.collection('info').doc('member_directory').get().then((doc) => {
    if (doc.exists && Array.isArray(doc.data().members) && doc.data().members.length > 0) {
      allMemberNames = Array.from(new Set(doc.data().members.map(m => (m.name || '').trim()).filter(Boolean)))
        .sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      const datalist = document.getElementById('member-names-datalist');
      if (datalist) {
        datalist.innerHTML = allMemberNames.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
      }
      return;
    }
    return db.collection('member').get().then((snap) => {
      const namesSet = new Set();
      snap.forEach((mDoc) => {
        const d = mDoc.data();
        if (d.name && d.name.trim()) {
          namesSet.add(d.name.trim());
        }
      });
      allMemberNames = Array.from(namesSet).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      const datalist = document.getElementById('member-names-datalist');
      if (datalist) {
        datalist.innerHTML = allMemberNames.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
      }
    });
  }).catch(err => console.warn("Failed to load member names for datalist:", err));
}

/**
 * 即時監聽 info/editors 集合文件
 */
let unsubscribeEditors = null;
function listenToCadresData() {
  if (unsubscribeEditors) unsubscribeEditors();

  unsubscribeEditors = db.collection('info').doc('editors').onSnapshot((doc) => {
    if (doc.exists) {
      const data = doc.data();
      currentCadresData = {
        editorList: Array.isArray(data.editorList) ? data.editorList : [],
        editors: data.editors || {},
        lineUserIdToName: data.lineUserIdToName || {},
        emailToName: data.emailToName || {}
      };
      renderCadres();
    } else {
      // 若尚未建立，嘗試從 info/youth 載入小組長預設名單
      initializeFromYouthLeaders();
    }
  }, (err) => {
    if (!auth.currentUser) return;
    console.error("Error listening to info/editors:", err);
    if (err && err.code === 'permission-denied') {
      showToast("目前登入憑證缺少幹部讀取權限，請點擊右上角「登出」後重新以幹部密碼或已綁定 Google 帳號登入。");
    } else {
      showToast("無法即時連線幹部資料: " + err.message);
    }
  });
}

function initializeFromYouthLeaders() {
  db.collection('info').doc('youth').get().then((yDoc) => {
    const youthLeaders = (yDoc.exists && Array.isArray(yDoc.data().leader)) ? yDoc.data().leader : [];
    currentCadresData = {
      editorList: youthLeaders,
      editors: {},
      lineUserIdToName: {}
    };
    youthLeaders.forEach(name => {
      currentCadresData.editors[name] = {
        name: name,
        role: "青年小組長",
        active: true,
        lineDisplayName: "",
        lineUserId: ""
      };
    });
    renderCadres();
  }).catch(err => {
    console.warn("Init from youth leaders failed:", err);
    renderCadres();
  });
}

function reloadCadresData() {
  listenToCadresData();
  showToast("已重新整理幹部名冊");
}

/**
 * 渲染名單主體與 KPI 卡片
 */
function renderCadres() {
  const list = currentCadresData.editorList || [];
  const editorsMap = currentCadresData.editors || {};
  const search = (document.getElementById('cadre-search-input')?.value || '').trim().toLowerCase();

  let totalCount = 0;
  let boundCount = 0;
  let unboundCount = 0;

  const cadreItems = list.map((name) => {
    const item = editorsMap[name] || { name: name, role: "青年幹部", active: true };
    const isBound = Boolean(item.lineUserId && item.lineUserId.trim());
    const parsed = parseCadreRole(item);
    
    totalCount++;
    if (isBound && item.active !== false) {
      boundCount++;
    } else {
      unboundCount++;
    }

    return {
      name: name,
      alias: (item.alias || '').trim(),
      roleTitle: parsed.roleTitle,
      group: parsed.group,
      role: item.role || `${parsed.roleTitle} • ${parsed.group}`,
      lineDisplayName: item.lineDisplayName || "",
      lineUserId: item.lineUserId || "",
      email: (item.email || "").trim().toLowerCase(),
      canEdit: item.canEdit !== false,
      active: item.active !== false,
      verifiedAt: item.verifiedAt || "",
      updatedAt: item.updatedAt || "",
      isBound: isBound
    };
  });

  // 更新 KPI 卡片
  const statTotal = document.getElementById('stat-total-cadres');
  const statBound = document.getElementById('stat-bound-cadres');
  const statUnbound = document.getElementById('stat-unbound-cadres');
  const statRate = document.getElementById('stat-active-rate');
  const countAll = document.getElementById('count-all');
  const countBound = document.getElementById('count-bound');
  const countUnbound = document.getElementById('count-unbound');

  if (statTotal) statTotal.innerText = totalCount;
  if (statBound) statBound.innerText = boundCount;
  if (statUnbound) statUnbound.innerText = unboundCount;
  if (countAll) countAll.innerText = totalCount;
  if (countBound) countBound.innerText = boundCount;
  if (countUnbound) countUnbound.innerText = unboundCount;

  const rate = totalCount > 0 ? Math.round((boundCount / totalCount) * 100) : 0;
  if (statRate) statRate.innerText = `${rate}%`;

  // 篩選與搜尋 (支援多關鍵字空白切分)
  const filtered = cadreItems.filter(item => {
    if (currentFilter === 'bound' && !item.isBound) return false;
    if (currentFilter === 'unbound' && item.isBound) return false;

    if (search) {
      const terms = search.split(/\s+/).filter(Boolean);
      const pool = [
        item.name || '',
        item.alias || '',
        item.lineDisplayName || '',
        item.email || '',
        item.role || '',
        item.roleTitle || '',
        item.group || '',
        item.lineUserId || ''
      ].join(' ').toLowerCase();

      return terms.every(t => pool.includes(t));
    }
    return true;
  });

  // 渲染 HTML
  const container = document.getElementById('cadres-list-container');
  if (!container) return;

  const allowEdit = canEditCadres();

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="text-center py-5 text-muted glass-card">
        <i class="fa-solid fa-users-slash fs-2 mb-2"></i>
        <div>找不到符合條件的幹部資料</div>
        ${allowEdit ? '<button class="btn btn-sm btn-outline-info mt-3" onclick="openAddCadreModal()">＋ 新增此幹部</button>' : ''}
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(item => {
    const maskedUid = item.lineUserId ? (item.lineUserId.slice(0, 6) + '...' + item.lineUserId.slice(-4)) : '';
    const statusBadge = item.isBound
      ? `<span class="line-badge-bound"><i class="fa-brands fa-line fs-6"></i> 已綁定 (${escapeHtml(item.lineDisplayName || '已認證')})</span>`
      : `<span class="line-badge-unbound"><i class="fa-solid fa-hourglass-half"></i> 尚未綁定 LINE</span>`;

    const googleBadge = item.email
      ? `<span class="badge bg-info bg-opacity-10 border border-info border-opacity-50 text-info px-2 py-1" style="font-size: 11px;"><i class="fa-brands fa-google me-1"></i>${escapeHtml(item.email)}</span>`
      : `<span class="badge bg-dark border border-secondary border-opacity-50 text-muted px-2 py-1" style="font-size: 11px;"><i class="fa-brands fa-google me-1"></i>未綁定 Google</span>`;

    const editPermBadge = item.canEdit
      ? `<span class="badge bg-success bg-opacity-15 border border-success border-opacity-50 text-success px-2 py-1" style="font-size: 11px;">✏️ 可編輯</span>`
      : `<span class="badge bg-warning bg-opacity-15 border border-warning border-opacity-50 text-warning px-2 py-1" style="font-size: 11px;">👁️ 唯讀幹部</span>`;
    
    const activeBadge = !item.active
      ? `<span class="badge bg-secondary ms-1">已暫停授權</span>`
      : '';

    const aliasBadge = item.alias
      ? `<span class="badge bg-black bg-opacity-40 border border-secondary border-opacity-50 text-muted px-2 py-1" style="font-size: 11px;"><i class="fa-solid fa-tag me-1"></i>簡稱：${escapeHtml(item.alias)}</span>`
      : '';

    return `
      <div class="cadre-card">
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
          <div class="d-flex align-items-center gap-3">
            <div class="rounded-circle d-flex align-items-center justify-content-center fw-bold" style="width: 46px; height: 46px; background: rgba(0, 243, 255, 0.15); color: #00F3FF; border: 1px solid rgba(0, 243, 255, 0.3); font-size: 18px;">
              ${escapeHtml(item.name.slice(0, 1))}
            </div>
            <div>
              <div class="d-flex align-items-center gap-2 flex-wrap">
                <span class="fs-5 fw-bold text-white">${escapeHtml(item.name)}</span>
                ${aliasBadge}
                <span class="badge bg-black bg-opacity-40 border border-info border-opacity-50 text-info px-2 py-1" style="font-size: 11px;">
                  <i class="fa-solid fa-user-tag me-1"></i>${escapeHtml(item.roleTitle)}
                </span>
                <span class="badge bg-black bg-opacity-40 border border-secondary border-opacity-50 text-light px-2 py-1" style="font-size: 11px;">
                  <i class="fa-solid fa-users me-1 text-muted"></i>${escapeHtml(item.group)}
                </span>
                ${editPermBadge}
                ${activeBadge}
              </div>
              <div class="small text-muted mt-1 d-flex flex-wrap align-items-center gap-2">
                <span>LINE 暱稱：<strong class="text-white">${escapeHtml(item.lineDisplayName || '—')}</strong></span>
                ${maskedUid ? `<span class="font-monospace text-muted">(${maskedUid})</span>` : ''}
                ${googleBadge}
                ${item.verifiedAt ? `<span class="text-muted" style="font-size: 11px;">• 認證: ${escapeHtml(item.verifiedAt)}</span>` : ''}
              </div>
            </div>
          </div>

          <div class="d-flex flex-wrap align-items-center gap-2 ms-auto">
            <div>${statusBadge}</div>
            
            ${allowEdit ? `
              <button class="btn btn-sm btn-outline-info interactive" onclick="copyCadreLineCommand('${escapeHtml(item.name)}')" title="複製此幹部的 LINE 認證指令">
                <i class="fa-regular fa-copy me-1"></i> 複製指令
              </button>
              <button class="btn btn-sm btn-outline-light interactive" onclick="openEditCadreModal('${escapeHtml(item.name)}')" title="編輯、綁定 Google 或設定權限">
                <i class="fa-solid fa-pen-to-square"></i> 編輯
              </button>
              ${item.isBound ? `
                <button class="btn btn-sm btn-outline-warning interactive" onclick="unbindCadre('${escapeHtml(item.name)}')" title="解除此 LINE 帳號綁定">
                  <i class="fa-solid fa-link-slash"></i> 解綁 LINE
                </button>
              ` : ''}
              ${item.email ? `
                <button class="btn btn-sm btn-outline-secondary interactive" onclick="unbindGoogleCadre('${escapeHtml(item.name)}')" title="解除此 Google 帳號綁定">
                  <i class="fa-brands fa-google"></i> 解綁 Gmail
                </button>
              ` : ''}
            ` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function setFilter(type, el) {
  currentFilter = type;
  document.querySelectorAll('.filter-pill').forEach(pill => pill.classList.remove('active'));
  if (el) el.classList.add('active');
  renderCadres();
}

function filterCadresList() {
  renderCadres();
}

/**
 * 彈窗操作：新增幹部
 */
function openAddCadreModal() {
  if (!canEditCadres()) {
    alert("您的帳號目前為唯讀權限，無法新增幹部。");
    return;
  }
  document.getElementById('edit-original-name').value = '';
  document.getElementById('cadre-db-name').value = '';
  document.getElementById('cadre-db-name').disabled = false;
  const aliasEl = document.getElementById('cadre-alias');
  if (aliasEl) aliasEl.value = '';
  populateDropdownOptions(cadreConfig.roles[0], cadreConfig.groups[0]);
  document.getElementById('cadre-line-name').value = '';
  document.getElementById('cadre-line-uid').value = '';
  const emailEl = document.getElementById('cadre-google-email');
  if (emailEl) emailEl.value = '';
  document.getElementById('cadre-active-switch').checked = true;
  const editSwitch = document.getElementById('cadre-can-edit-switch');
  if (editSwitch) editSwitch.checked = true;
  document.getElementById('btn-delete-cadre').style.display = 'none';

  const modalTitle = document.getElementById('cadreEditModalLabel');
  if (modalTitle) modalTitle.innerHTML = '<i class="fa-solid fa-user-plus text-info"></i> 新增幹部與權限綁定';

  if (cadreModalInstance) cadreModalInstance.show();
}

/**
 * 彈窗操作：編輯幹部
 */
function openEditCadreModal(name) {
  if (!canEditCadres()) {
    alert("您的帳號目前為唯讀權限，無法編輯幹部設定。");
    return;
  }
  const item = (currentCadresData.editors && currentCadresData.editors[name]) || { name: name, role: "青年幹部", active: true };
  const parsed = parseCadreRole(item);
  
  document.getElementById('edit-original-name').value = name;
  document.getElementById('cadre-db-name').value = name;
  document.getElementById('cadre-db-name').disabled = true; // 名稱不隨意修改，需改請刪除重加
  const aliasEl = document.getElementById('cadre-alias');
  if (aliasEl) aliasEl.value = item.alias || '';
  populateDropdownOptions(parsed.roleTitle, parsed.group);
  document.getElementById('cadre-line-name').value = item.lineDisplayName || '';
  document.getElementById('cadre-line-uid').value = item.lineUserId || '';
  const emailEl = document.getElementById('cadre-google-email');
  if (emailEl) emailEl.value = item.email || '';
  document.getElementById('cadre-active-switch').checked = item.active !== false;
  const editSwitch = document.getElementById('cadre-can-edit-switch');
  if (editSwitch) editSwitch.checked = item.canEdit !== false;
  document.getElementById('btn-delete-cadre').style.display = 'inline-block';

  const modalTitle = document.getElementById('cadreEditModalLabel');
  if (modalTitle) modalTitle.innerHTML = `<i class="fa-solid fa-user-pen text-info"></i> 編輯幹部「${escapeHtml(name)}」綁定與權限`;

  if (cadreModalInstance) cadreModalInstance.show();
}

/**
 * 儲存幹部設定、Google Email 白名單與編輯權限
 */
async function saveCadreMapping(event) {
  if (event) event.preventDefault();
  if (!canEditCadres()) {
    alert("您的帳號目前為唯讀權限，無法儲存設定。");
    return;
  }

  const originalName = document.getElementById('edit-original-name').value.trim();
  const dbName = document.getElementById('cadre-db-name').value.trim();
  const alias = (document.getElementById('cadre-alias')?.value || '').trim();
  const titleSelect = document.getElementById('cadre-title-select');
  const groupSelect = document.getElementById('cadre-group-select');
  const roleTitle = (titleSelect ? titleSelect.value : '').trim() || '青年幹部';
  const group = (groupSelect ? groupSelect.value : '').trim() || '跨組 / 總會直屬';
  const compositeRole = `${roleTitle} • ${group}`;

  let lineName = document.getElementById('cadre-line-name').value.trim();
  let lineUid = document.getElementById('cadre-line-uid').value.trim();
  let googleEmail = (document.getElementById('cadre-google-email')?.value || '').trim().toLowerCase();
  const active = document.getElementById('cadre-active-switch').checked;
  const canEdit = document.getElementById('cadre-can-edit-switch')
    ? document.getElementById('cadre-can-edit-switch').checked
    : true;

  if (!dbName) {
    alert("請輸入資料庫成員姓名");
    return;
  }

  const saveBtn = document.getElementById('btn-save-cadre');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerText = '儲存中...';
  }

  try {
    const docRef = db.collection('info').doc('editors');
    const docSnap = await docRef.get();
    const existingData = docSnap.exists ? docSnap.data() : {};

    let editorList = Array.isArray(existingData.editorList) ? [...existingData.editorList] : [];
    let editorsMap = existingData.editors || {};
    let lineMap = existingData.lineUserIdToName || {};
    let emailToName = existingData.emailToName || {};

    if (!editorList.includes(dbName)) {
      editorList.push(dbName);
    }

    const oldItem = editorsMap[dbName] || {};
    const extraExcluded = new Set();

    // 若原先有舊的 lineUid 但這次更動了，清除舊映射
    if (oldItem.lineUserId && oldItem.lineUserId !== lineUid) {
      delete lineMap[oldItem.lineUserId];
    }
    // 若原先有舊的 email 但被清空或更換，清除舊映射
    const oldEmailLower = String(oldItem.email || '').trim().toLowerCase();
    if (oldEmailLower && oldEmailLower !== googleEmail) {
      delete emailToName[oldEmailLower];
      extraExcluded.add(oldEmailLower);
    }

    // 若設定了簡稱 (如「松恩」)，且名冊中曾殘留該舊名稱，自動整合避免重複顯示
    if (alias && alias !== dbName) {
      if (editorsMap[alias]) {
        const oldAliasItem = editorsMap[alias];
        if (!lineUid && oldAliasItem.lineUserId) {
          lineUid = oldAliasItem.lineUserId;
          lineName = oldAliasItem.lineDisplayName || lineName;
        }
        if (!googleEmail && oldAliasItem.email) {
          googleEmail = String(oldAliasItem.email).trim().toLowerCase();
        }
        delete editorsMap[alias];
      }
      editorList = editorList.filter(n => n !== alias);
    }

    // 清理重複使用相同 Email 的舊條目
    if (googleEmail) {
      Object.keys(emailToName).forEach((emKey) => {
        if (emKey.toLowerCase() === googleEmail && emailToName[emKey] !== dbName) {
          delete emailToName[emKey];
        }
      });
    }

    // 建立新項目
    editorsMap[dbName] = {
      ...oldItem,
      name: dbName,
      alias: alias,
      roleTitle: roleTitle,
      group: group,
      role: compositeRole, // 向下相容
      lineDisplayName: lineName,
      lineUserId: lineUid,
      email: googleEmail,
      canEdit: canEdit,
      active: active,
      verifiedAt: lineUid ? (oldItem.verifiedAt || new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })) : '',
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    if (lineUid) {
      lineMap[lineUid] = dbName;
    }
    if (googleEmail && active) {
      emailToName[googleEmail] = dbName;
    } else if (googleEmail && !active) {
      delete emailToName[googleEmail];
      extraExcluded.add(googleEmail);
    }

    await docRef.set({
      editorList: editorList,
      editors: editorsMap,
      lineUserIdToName: lineMap,
      emailToName: emailToName,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    await syncAdminsWhitelistFromEditors(editorsMap, extraExcluded);

    if (cadreModalInstance) cadreModalInstance.hide();
    showToast(`幹部「${dbName}」資料與權限已成功儲存！`);
  } catch (err) {
    console.error("Error saving cadre mapping:", err);
    alert("儲存失敗: " + err.message);
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerText = '💾 儲存設定';
    }
  }
}

/**
 * 一鍵解除 LINE 綁定
 */
async function unbindCadre(name) {
  if (!canEditCadres()) return;
  if (!confirm(`確定要為幹部「${name}」解除 LINE 帳號綁定嗎？\n解除後其 LINE 小幫手查詢與 OCR 權限將暫時撤銷，需重新認證。`)) {
    return;
  }

  try {
    const docRef = db.collection('info').doc('editors');
    const docSnap = await docRef.get();
    if (!docSnap.exists) return;

    const existingData = docSnap.data();
    const editorsMap = existingData.editors || {};
    const lineMap = existingData.lineUserIdToName || {};

    if (editorsMap[name]) {
      const oldUid = editorsMap[name].lineUserId;
      if (oldUid && lineMap[oldUid]) {
        delete lineMap[oldUid];
      }
      editorsMap[name].lineUserId = "";
      editorsMap[name].lineDisplayName = "";
      editorsMap[name].verifiedAt = "";
      editorsMap[name].updatedAt = firebase.firestore.FieldValue.serverTimestamp();
    }

    await docRef.update({
      editors: editorsMap,
      lineUserIdToName: lineMap,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    showToast(`已解除「${name}」的 LINE 綁定`);
  } catch (err) {
    console.error("Error unbinding cadre:", err);
    alert("解綁失敗: " + err.message);
  }
}

/**
 * 一鍵解除 Google Email 綁定
 */
async function unbindGoogleCadre(name) {
  if (!canEditCadres()) return;
  if (!confirm(`確定要為幹部「${name}」解除 Google Email 綁定嗎？\n解除後該 Gmail 將無法直接免密碼登入幹部系統。`)) {
    return;
  }

  try {
    const docRef = db.collection('info').doc('editors');
    const docSnap = await docRef.get();
    if (!docSnap.exists) return;

    const existingData = docSnap.data();
    const editorsMap = existingData.editors || {};
    const emailToName = existingData.emailToName || {};
    const extraExcluded = new Set();

    if (editorsMap[name]) {
      const oldEmail = String(editorsMap[name].email || '').trim().toLowerCase();
      if (oldEmail) {
        delete emailToName[oldEmail];
        extraExcluded.add(oldEmail);
      }
      editorsMap[name].email = "";
      editorsMap[name].googleUid = "";
      editorsMap[name].updatedAt = firebase.firestore.FieldValue.serverTimestamp();
    }

    await docRef.set({
      editors: editorsMap,
      emailToName: emailToName,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    await syncAdminsWhitelistFromEditors(editorsMap, extraExcluded);
    showToast(`已解除「${name}」的 Google Email 綁定`);
  } catch (err) {
    console.error("Error unbinding Google cadre:", err);
    alert("解除綁定失敗: " + err.message);
  }
}

/**
 * 移除幹部
 */
async function deleteCadreMapping() {
  if (!canEditCadres()) return;
  const name = document.getElementById('edit-original-name').value.trim();
  if (!name) return;

  if (!confirm(`確定要將「${name}」自幹部與編輯名冊中永久移除嗎？`)) {
    return;
  }

  try {
    const docRef = db.collection('info').doc('editors');
    const docSnap = await docRef.get();
    if (!docSnap.exists) return;

    const existingData = docSnap.data();
    let editorList = Array.isArray(existingData.editorList) ? existingData.editorList.filter(n => n !== name) : [];
    let editorsMap = existingData.editors || {};
    let lineMap = existingData.lineUserIdToName || {};
    let emailToName = existingData.emailToName || {};
    const extraExcluded = new Set();

    if (editorsMap[name]) {
      const oldUid = editorsMap[name].lineUserId;
      if (oldUid && lineMap[oldUid]) {
        delete lineMap[oldUid];
      }
      const oldEmail = String(editorsMap[name].email || '').trim().toLowerCase();
      if (oldEmail) {
        delete emailToName[oldEmail];
        extraExcluded.add(oldEmail);
      }
      delete editorsMap[name];
    }

    await docRef.set({
      editorList: editorList,
      editors: editorsMap,
      lineUserIdToName: lineMap,
      emailToName: emailToName,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    await syncAdminsWhitelistFromEditors(editorsMap, extraExcluded);

    if (cadreModalInstance) cadreModalInstance.hide();
    showToast(`已自名單移除幹部「${name}」`);
  } catch (err) {
    console.error("Error deleting cadre:", err);
    alert("移除失敗: " + err.message);
  }
}

/**
 * 複製專屬 LINE 認證指令 (以預留格式取代明碼密碼)
 */
function copyCadreLineCommand(name) {
  const cmd = `幹部認證 專屬密碼 ${name}`;
  copyTextToClipboard(cmd, `已複製格式「${cmd}」！請將 專屬密碼 換成幹部密碼後傳給幹部（不用加中括號）。`);
}

function copySampleCommand() {
  const cmd = `幹部認證 專屬密碼 您的姓名`;
  copyTextToClipboard(cmd, `已複製範例指令格式「${cmd}」`);
}

function openLineGuideModal() {
  if (lineGuideModalInstance) lineGuideModalInstance.show();
}

function copyTextToClipboard(text, successMsg) {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(() => {
      showToast(successMsg);
    }).catch(err => {
      fallbackCopy(text, successMsg);
    });
  } else {
    fallbackCopy(text, successMsg);
  }
}

function fallbackCopy(text, successMsg) {
  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.style.position = "fixed";
  textArea.style.left = "-9999px";
  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();
  try {
    document.execCommand('copy');
    showToast(successMsg);
  } catch (err) {
    alert("複製失敗，請手動複製：" + text);
  }
  document.body.removeChild(textArea);
}

function showToast(message) {
  const toastEl = document.getElementById('actionToast');
  const msgEl = document.getElementById('toast-message');
  if (msgEl) msgEl.innerText = message;
  if (toastEl && window.bootstrap) {
    const toast = new bootstrap.Toast(toastEl, { delay: 3500 });
    toast.show();
  }
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * 開啟自訂/微調職稱與組別選項對話框
 */
function openConfigModal() {
  if (!canEditCadres()) return;
  const rolesText = document.getElementById('config-roles-text');
  const groupsText = document.getElementById('config-groups-text');

  if (rolesText) rolesText.value = cadreConfig.roles.join('\n');
  if (groupsText) groupsText.value = cadreConfig.groups.join('\n');

  updateConfigCounts();
  if (cadreConfigModalInstance) cadreConfigModalInstance.show();
}

/**
 * 即時統計項目數量
 */
function updateConfigCounts() {
  const rolesText = document.getElementById('config-roles-text')?.value || '';
  const groupsText = document.getElementById('config-groups-text')?.value || '';

  const roleCount = rolesText.split('\n').map(s => s.trim()).filter(Boolean).length;
  const groupCount = groupsText.split('\n').map(s => s.trim()).filter(Boolean).length;

  const roleBadge = document.getElementById('badge-roles-count');
  const groupBadge = document.getElementById('badge-groups-count');
  if (roleBadge) roleBadge.innerText = `${roleCount} 項`;
  if (groupBadge) groupBadge.innerText = `${groupCount} 項`;
}

/**
 * 恢復系統預設清單
 */
function resetConfigToDefault() {
  if (!confirm("確定要將職稱與組別選單清單恢復為系統預設值嗎？")) return;

  const rolesText = document.getElementById('config-roles-text');
  const groupsText = document.getElementById('config-groups-text');

  if (rolesText) rolesText.value = DEFAULT_CADRE_CONFIG.roles.join('\n');
  if (groupsText) groupsText.value = DEFAULT_CADRE_CONFIG.groups.join('\n');

  updateConfigCounts();
  showToast("已帶入預設清單，點擊「儲存」即可生效");
}

/**
 * 儲存自訂選單設定至 info/cadre_config
 */
async function saveCadreConfig() {
  if (!canEditCadres()) return;
  const rolesText = document.getElementById('config-roles-text')?.value || '';
  const groupsText = document.getElementById('config-groups-text')?.value || '';

  const roles = rolesText.split('\n').map(s => s.trim()).filter(Boolean);
  const groups = groupsText.split('\n').map(s => s.trim()).filter(Boolean);

  if (roles.length === 0) {
    alert("請至少保留一個職稱/級別項目！");
    return;
  }
  if (groups.length === 0) {
    alert("請至少保留一個所屬組別項目！");
    return;
  }

  const saveBtn = document.getElementById('btn-save-config');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerText = '儲存中...';
  }

  try {
    await db.collection('info').doc('cadre_config').set({
      roles: roles,
      groups: groups,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    cadreConfig = { roles, groups };
    populateDropdownOptions();

    if (cadreConfigModalInstance) cadreConfigModalInstance.hide();
    showToast("🎉 職稱與組別選單設定已成功更新！");
  } catch (err) {
    console.error("Failed to save cadre config:", err);
    alert("儲存選單設定失敗：" + err.message);
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerText = '💾 儲存選單設定';
    }
  }
}
