firebase.initializeApp({
  apiKey: 'AIzaSyA8KmjgG2SWv2XVTlqMcxxa2PbljlX7ueU',
  authDomain: 'shumei-2025.firebaseapp.com',
  databaseURL: 'https://shumei-2025.firebaseio.com',
  projectId: 'shumei-2025',
});
const db = firebase.firestore();
const auth = firebase.auth();
let day = new Date();

var leader, write, pass, data;
var canEditMode = false;
const table = document.getElementById('body');

function applyAdminEditPermissions(allowEdit) {
  canEditMode = allowEdit === true;
  sessionStorage.setItem('SHUMEI_CAN_EDIT', canEditMode ? 'true' : 'false');
  localStorage.setItem('SHUMEI_CAN_EDIT', canEditMode ? 'true' : 'false');

  const btnHeaderAdd = document.getElementById('btn-header-add-member');
  const btnFabAdd = document.getElementById('btn-fab-add-member');
  const thColEdit = document.getElementById('th-col-edit');
  const modeBadge = document.getElementById('admin-mode-badge');

  if (btnHeaderAdd) btnHeaderAdd.classList.toggle('d-none', !canEditMode);
  if (btnFabAdd) btnFabAdd.classList.toggle('d-none', !canEditMode);
  if (thColEdit) thColEdit.classList.toggle('d-none', !canEditMode);
  if (modeBadge) {
    modeBadge.classList.remove('d-none');
    if (canEditMode) {
      modeBadge.innerText = '✏️ 編輯模式';
      modeBadge.className = 'badge rounded-pill ms-2 bg-info bg-opacity-25 text-info border border-info border-opacity-50';
    } else {
      modeBadge.innerText = '👁️ 唯讀檢視';
      modeBadge.className = 'badge rounded-pill ms-2 bg-warning bg-opacity-25 text-warning border border-warning border-opacity-50';
    }
  }
}

auth.onAuthStateChanged(async (user) => {
  if (!user) {
    window.location.href = '/index.html';
    return;
  }

  const isLeaderFlag = sessionStorage.getItem('SHUMEI_LEADER_AUTH') === 'true' ||
                       localStorage.getItem('SHUMEI_LEADER_AUTH') === 'true' ||
                       localStorage.getItem('SHUMEI_USER_ROLE') === 'leader';

  if (user.isAnonymous || (!user.email && (user.uid || '').startsWith('cadre_pwd_'))) {
    const tokenRes = await user.getIdTokenResult(true).catch(() => ({ claims: {} }));
    const claims = (tokenRes && tokenRes.claims) || {};
    if (!isLeaderFlag || claims.cadre !== true) {
      sessionStorage.removeItem('SHUMEI_LEADER_AUTH');
      sessionStorage.removeItem('SHUMEI_CAN_EDIT');
      sessionStorage.removeItem('SHUMEI_CADRE_NAME');
      localStorage.removeItem('SHUMEI_LEADER_AUTH');
      localStorage.removeItem('SHUMEI_USER_ROLE');
      localStorage.removeItem('SHUMEI_CAN_EDIT');
      localStorage.removeItem('SHUMEI_CADRE_NAME');
      if (memberUnsubscribe) {
        memberUnsubscribe();
        memberUnsubscribe = null;
      }
      await auth.signOut().catch(() => {});
      window.location.replace('/index.html?reauth=cadre');
      return;
    }
    let claimCanEdit = sessionStorage.getItem('SHUMEI_CAN_EDIT') !== 'false' && localStorage.getItem('SHUMEI_CAN_EDIT') !== 'false';
    if (typeof claims.canEdit === 'boolean') {
      claimCanEdit = claims.canEdit;
    }
    applyAdminEditPermissions(claimCanEdit);
    console.log("幹部(密碼/匿名)登入 UID:", user.uid, "canEdit:", canEditMode);
    initData();
    return;
  }

  if (user.email) {
    const emailLower = user.email.trim().toLowerCase();
    try {
      const [adminsDoc, editorsDoc, tokenRes] = await Promise.all([
        db.collection('info').doc('admins').get().catch(() => null),
        db.collection('info').doc('editors').get().catch(() => null),
        user.getIdTokenResult().catch(() => ({ claims: {} }))
      ]);
      const claims = (tokenRes && tokenRes.claims) || {};
      const adminsEmails = (adminsDoc && adminsDoc.exists && Array.isArray(adminsDoc.data().emails))
        ? adminsDoc.data().emails.map(e => String(e || '').trim().toLowerCase())
        : [];
      const inAdmins = adminsEmails.includes(emailLower);

      const edData = (editorsDoc && editorsDoc.exists) ? (editorsDoc.data() || {}) : {};
      const edMap = edData.editors || {};
      const emailToName = edData.emailToName || {};
      const matchedKey = emailToName[emailLower] || Object.keys(edMap).find(k => String(edMap[k]?.email || '').trim().toLowerCase() === emailLower);
      const matchedRec = matchedKey ? edMap[matchedKey] : null;

      if (matchedRec && matchedRec.active === false) {
        alert("您的幹部授權已暫停，將導向一般信徒專區。");
        window.location.replace('/member/index.html');
        return;
      }

      if (inAdmins || matchedRec || claims.cadre === true) {
        const allowEdit = Boolean(
          inAdmins ||
          (matchedRec && matchedRec.canEdit === true) ||
          claims.canEdit === true
        );
        sessionStorage.setItem('SHUMEI_LEADER_AUTH', 'true');
        localStorage.setItem('SHUMEI_LEADER_AUTH', 'true');
        localStorage.setItem('SHUMEI_USER_ROLE', 'leader');
        applyAdminEditPermissions(allowEdit);
        initData();
      } else {
        alert("您的 Google 帳號尚未綁定幹部身分，請先至登入頁完成幹部綁定。");
        window.location.replace('/index.html');
      }
    } catch (error) {
      console.error("驗證權限時發生錯誤:", error);
      window.location.replace('/member/index.html');
    }
    return;
  }

  window.location.replace('/member/index.html');
});

function signOut() {
  sessionStorage.removeItem('SHUMEI_LEADER_AUTH');
  sessionStorage.removeItem('SHUMEI_CAN_EDIT');
  sessionStorage.removeItem('SHUMEI_CADRE_NAME');
  localStorage.removeItem('SHUMEI_LEADER_AUTH');
  localStorage.removeItem('SHUMEI_USER_ROLE');
  localStorage.removeItem('SHUMEI_CAN_EDIT');
  localStorage.removeItem('SHUMEI_CADRE_NAME');
  if (memberUnsubscribe) {
    memberUnsubscribe();
    memberUnsubscribe = null;
  }
  auth.signOut().then(() => {
    window.location.href = '/index.html';
  });
}

let isAbleInitialized = false;
let memberUnsubscribe = null;
let isInitialMemberLoad = true;
let currentFilterValue = '青年部';
let filterDropdownsInitialized = false;
const recentlyAddedMemberIds = new Set();

function escapeAdminHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showNewMemberToast(addedMembers) {
  if (!Array.isArray(addedMembers) || addedMembers.length === 0) return;
  const container = document.getElementById('member-toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'member-live-toast';

  const titleText = addedMembers.length === 1
    ? '✨ 新增成員資料'
    : `✨ 新增 ${addedMembers.length} 筆成員資料`;

  const itemsHtml = addedMembers.slice(0, 5).map((m) => {
    const safeName = escapeAdminHtml(m.name || '未命名');
    const safeDate = escapeAdminHtml(m.joinDate || '');
    const safeId = escapeAdminHtml(m.id || '');
    const groupTag = m.leader ? escapeAdminHtml(m.leader + '組') : '未分組';
    const editBtnHtml = canEditMode
      ? `<button type="button" class="btn btn-sm py-0 px-2 ms-1" style="font-size: 11px; border-radius: 999px; background: rgba(0, 243, 255, 0.16); color: #00F3FF; border: 1px solid rgba(0, 243, 255, 0.45);" data-focus-id="${safeId}" data-open-edit="true">安排組別</button>`
      : '';
    return `
      <div class="d-flex align-items-center justify-content-between gap-2 mt-2 pt-2" style="border-top: 1px solid rgba(148,163,184,0.2);">
        <div>
          <div class="fw-bold" style="font-size: 14px;">${safeName} <span class="badge bg-secondary bg-opacity-50 fw-normal ms-1" style="font-size: 10px;">${groupTag}</span></div>
          <div style="font-size: 12px; opacity: 0.82;">📅 入信日期：${safeDate}</div>
        </div>
        <div class="d-flex align-items-center flex-shrink-0">
          <button type="button" class="btn btn-sm btn-outline-light py-0 px-2" style="font-size: 11px; border-radius: 999px;" data-focus-id="${safeId}" data-open-edit="false">查看</button>
          ${editBtnHtml}
        </div>
      </div>
    `;
  }).join('');

  const extraHtml = addedMembers.length > 5
    ? `<div class="small mt-2" style="opacity: 0.75;">...以及其他 ${addedMembers.length - 5} 筆新增資料</div>`
    : '';

  toast.innerHTML = `
    <div class="d-flex align-items-center justify-content-between gap-2">
      <div class="fw-bold" style="font-size: 13px; letter-spacing: 0.02em;">${titleText}（名單已即時更新）</div>
      <button type="button" class="btn-close btn-close-white" style="font-size: 10px;" aria-label="關閉"></button>
    </div>
    ${itemsHtml}
    ${extraHtml}
  `;

  toast.querySelectorAll('[data-focus-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      focusNewMember(btn.dataset.focusId, btn.dataset.openEdit === 'true');
    });
  });

  const closeBtn = toast.querySelector('.btn-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => toast.remove());
  }

  container.prepend(toast);

  // 15 秒後自動淡出移除
  setTimeout(() => {
    if (toast.isConnected) {
      toast.style.transition = 'opacity 0.35s ease, transform 0.35s ease';
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-8px)';
      setTimeout(() => toast.remove(), 360);
    }
  }, 15000);
}

function focusNewMember(docId, openEditModal) {
  if (!data || !docId) return;
  const matchedDoc = data.docs ? data.docs.find(d => d.id === docId) : null;
  const memberName = matchedDoc ? (matchedDoc.data()?.name || '') : '';
  const searchInput = document.getElementById('search-input');

  // 若目前篩選看不到這筆資料，改以姓名搜尋立即定位顯示
  const existingRow = document.getElementById('row-' + docId);
  const existingCard = document.getElementById('card-' + docId);
  if (!existingRow && !existingCard && memberName && searchInput) {
    searchInput.value = memberName;
    executeSearch(memberName);
  }

  const targetEl = document.getElementById('row-' + docId) || document.getElementById('card-' + docId);
  if (targetEl) {
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    targetEl.classList.remove('new-member-highlight');
    void targetEl.offsetWidth;
    targetEl.classList.add('new-member-highlight');
  }

  if (openEditModal && canEditMode) {
    set(docId);
    const setModalEl = document.getElementById('setModal');
    if (setModalEl && typeof bootstrap !== 'undefined') {
      const modalInstance = bootstrap.Modal.getInstance(setModalEl) || new bootstrap.Modal(setModalEl);
      modalInstance.show();
    }
  }
}

function renderCurrentMemberView() {
  if (!data || !isAbleInitialized) return;
  const searchInput = document.getElementById('search-input');
  const q = searchInput ? searchInput.value.trim() : '';
  if (q.length > 0) {
    executeSearch(q);
  } else {
    renderFilteredMembers(currentFilterValue);
  }
}

function startMemberRealtimeListener() {
  if (memberUnsubscribe) {
    memberUnsubscribe();
    memberUnsubscribe = null;
  }
  isInitialMemberLoad = true;
  memberUnsubscribe = db.collection('member').onSnapshot(
    (querySnapshot) => {
      data = querySnapshot;
      const liveBadge = document.getElementById('live-sync-badge');
      if (liveBadge) liveBadge.classList.remove('d-none');

      if (isInitialMemberLoad) {
        isInitialMemberLoad = false;
        const urlParams = new URLSearchParams(window.location.search);
        const qParam = urlParams.get('q') || urlParams.get('search');
        if (qParam && qParam.trim()) {
          applyInitialUrlSearchIfReady();
        } else if (isAbleInitialized) {
          renderCurrentMemberView();
        }
        return;
      }

      // 即時監聽：偵測新增成員資料
      const addedMembers = [];
      let hasAnyChange = false;
      querySnapshot.docChanges().forEach((change) => {
        hasAnyChange = true;
        if (change.type === 'added') {
          const d = change.doc.data() || {};
          addedMembers.push({
            id: change.doc.id,
            name: d.name || '未命名',
            joinDate: change.doc.id.split('A')[0],
            part: d.part || '青年部',
            leader: d.leader || ''
          });
          recentlyAddedMemberIds.add(change.doc.id);
        }
      });

      if (hasAnyChange && isAbleInitialized) {
        renderCurrentMemberView();
      }
      if (addedMembers.length > 0 && isAbleInitialized) {
        showNewMemberToast(addedMembers);
        setTimeout(() => {
          addedMembers.forEach(m => recentlyAddedMemberIds.delete(m.id));
        }, 4000);
      }
    },
    (err) => {
      console.error('成員即時監聽發生錯誤:', err);
    }
  );
}

function applyInitialUrlSearchIfReady() {
  if (!data || !isAbleInitialized) return;
  const urlParams = new URLSearchParams(window.location.search);
  const qParam = urlParams.get('q') || urlParams.get('search');
  if (qParam && qParam.trim()) {
    const searchInput = document.getElementById('search-input');
    if (searchInput) {
      searchInput.value = qParam.trim();
      executeSearch(qParam.trim());
    }
  }
}

function initData() {
  startMemberRealtimeListener();
  able();
}

function login() {
  window.location.replace('/index.html?reauth=cadre');
}

function submitQueryPassword() {
  window.location.replace('/index.html?reauth=cadre');
}

function getCurrentEditorLabel() {
  const user = auth.currentUser;
  if (user && user.email) {
    return `${user.displayName || user.email} (${user.email})`;
  }
  return '幹部 (網頁密碼驗證)';
}

function syncEditorsRegistry() {
  Promise.all([
    db.collection('info').doc('youth').get(),
    db.collection('info').doc('admins').get(),
    db.collection('info').doc('editors').get()
  ]).then(([youthDoc, adminsDoc, editorsDoc]) => {
    const youthLeaders = (youthDoc.exists && Array.isArray(youthDoc.data().leader)) ? youthDoc.data().leader : [];
    const adminEmails = (adminsDoc.exists && Array.isArray(adminsDoc.data().emails)) ? adminsDoc.data().emails : [];
    const existing = editorsDoc.exists ? editorsDoc.data() : {};
    const mergedList = Array.from(new Set([...(existing.editorList || []), ...youthLeaders]));
    const mergedEmails = Array.from(new Set([...(existing.webAdminEmails || []), ...adminEmails]));

    return db.collection('info').doc('editors').set({
      editorList: mergedList,
      webAdminEmails: mergedEmails,
      editors: existing.editors || {},
      lineUserIdToName: existing.lineUserIdToName || {},
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  }).catch(err => console.warn("同步 info/editors 編輯人員名單略過:", err));
}

function able() {
  isAbleInitialized = true;
  initFilterDropdowns();
  const urlParams = new URLSearchParams(window.location.search);
  const qParam = urlParams.get('q') || urlParams.get('search');

  if (qParam && qParam.trim()) {
    applyInitialUrlSearchIfReady();
  } else {
    getDate('青年部');
  }

  if (canEditMode) {
    remove();
    const btnUpload = document.getElementById('btn_upload');
    if (btnUpload) {
      btnUpload.setAttribute('onclick', 'get_date()');
    }
    syncEditorsRegistry();
    db.collection('info').doc('set').update({
      login: true,
    }).catch(err => console.warn("Failed to update global login status:", err));
  }
}

async function syncPublicMemberDirectoryFromClient() {
  if (!canEditMode) return;
  try {
    const snap = await db.collection('member').get();
    const entries = [];
    snap.forEach((mDoc) => {
      const md = mDoc.data() || {};
      const mName = typeof md.name === 'string' ? md.name.trim() : '';
      if (!mName) return;
      const guides = Array.isArray(md.guide)
        ? md.guide.map(g => String(g || '').trim()).filter(Boolean)
        : (typeof md.guide === 'string' && md.guide.trim() ? [md.guide.trim()] : []);
      entries.push({
        id: mDoc.id,
        name: mName,
        leader: typeof md.leader === 'string' ? md.leader.trim() : '',
        part: typeof md.part === 'string' ? md.part.trim() : '',
        guide: guides
      });
    });
    entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    await db.collection('info').doc('member_directory').set({
      members: entries,
      count: entries.length,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  } catch (err) {
    console.warn("同步 info/member_directory 略過:", err);
  }
}

function get_lead(ele) {
  if (!ele) return;
  db.collection('info')
    .doc('youth')
    .get()
    .then((doc) => {
      leader = (doc.exists && Array.isArray(doc.data().leader)) ? doc.data().leader : [];
      const existingValues = new Set(Array.from(ele.options).map(o => o.value));
      leader.forEach((opt) => {
        if (!existingValues.has(opt)) {
          var child = document.createElement('option');
          child.value = opt;
          child.innerText = opt;
          ele.appendChild(child);
          existingValues.add(opt);
        }
      });
    })
    .catch((err) => {
      console.log('Error getting document:', err);
    });
}

function get_part(ele) {
  if (!ele) return;
  db.collection('info')
    .doc('org')
    .get()
    .then((doc) => {
      part = (doc.exists && Array.isArray(doc.data().part)) ? doc.data().part : [];
      const existingValues = new Set(Array.from(ele.options).map(o => o.value));
      part.forEach((opt) => {
        if (!existingValues.has(opt)) {
          var child = document.createElement('option');
          child.value = opt;
          child.innerText = opt;
          ele.appendChild(child);
          existingValues.add(opt);
        }
      });
    })
    .catch((err) => {
      console.log('Error getting document:', err);
    });
}

function excel() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('group');
  var tableData = [],
    leaders = [],
    max = 20;

  leader.forEach((lead) => {
    var list = [];
    leaders.push({ name: lead });
    data.forEach((doc) => {
      let d = doc.data();
      if (d.leader == lead && d.connect && (d.part == '青年部' || d.part == '大學生')) {
        let cellValue = d.name;
        if (d.part == '大學生') {
          cellValue = '__col__' + cellValue;
        }
        list.push(cellValue);
      }
    });
    tableData.push(list);
  });

  var fin = [];
  var newLeaders = [];
  tableData.forEach((group, index) => {
    let leaderName = leaders[index].name;
    if (group.length > max) {
      for (let j = 0; j < group.length; j += max) {
        fin.push(group.slice(j, j + max));
        if (j === 0) {
          newLeaders.push({ name: leaderName });
        } else {
          newLeaders.push({ name: ' ' });
        }
      }
    } else if (group.length > 0) {
      fin.push(group);
      newLeaders.push({ name: leaderName });
    } else {
      fin.push([]);
      newLeaders.push({ name: leaderName });
    }
  });
  leaders = newLeaders;
  fin = transpose(fin);

  sheet.addRow(leaders.map((l) => l.name));
  fin.forEach((row) => {
    sheet.addRow(row);
  });

  sheet.eachRow((row, rowNumber) => {
    row.eachCell((cell) => {
      let isCollege = false;
      if (typeof cell.value === 'string' && cell.value.startsWith('__col__')) {
        cell.value = cell.value.substring(7);
        isCollege = true;
      }
      cell.font = { 
        name: '宋體-繁',
        size: 14, 
        bold: (rowNumber === 1),
        underline: isCollege 
      };
    });
  });

  sheet.properties.defaultColWidth = 15;
  sheet.pageSetup.paperSize = 9; // A4
  sheet.pageSetup.orientation = 'landscape';
  sheet.pageSetup.fitToPage = true;
  sheet.pageSetup.fitToWidth = 1;
  sheet.pageSetup.fitToHeight = 0;
  sheet.pageSetup.margins = {
    left: 0.25, right: 0.25,
    top: 0.5, bottom: 0.5,
    header: 0.3, footer: 0.3
  };

  workbook.xlsx.writeBuffer().then((content) => {
    const link = document.createElement('a');
    const blobData = new Blob([content], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    link.download = '青年部秀勉名單.xlsx';
    link.href = URL.createObjectURL(blobData);
    link.click();
    URL.revokeObjectURL(link.href);
  });
}

function transpose(cols) {
  const maxLen = Math.max(...cols.map((arr) => arr.length));
  const rows = [];
  for (let i = 0; i < maxLen; i++) {
    rows.push(cols.map((col) => col[i] || ''));
  }
  return rows;
}

// GanttCraft Schedule Fetching (上秀勉、換神光袋)
let ganttScheduleMap = {};
let ganttSchedulePromise = null;

function fetchGanttSchedule() {
  if (ganttSchedulePromise) return ganttSchedulePromise;
  ganttSchedulePromise = fetch("https://firestore.googleapis.com/v1/projects/gantt-craft-2026/databases/(default)/documents/ganttcraft_projects/shumei")
    .then(res => {
      if (!res.ok) throw new Error("GanttCraft network response was not ok");
      return res.json();
    })
    .then(json => {
      const rawAssignments = json.fields?.shumeiAssignments?.arrayValue?.values || [];
      const now = new Date();
      const currentYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      
      ganttScheduleMap = {};
      rawAssignments.forEach(item => {
        const fields = item.mapValue?.fields;
        if (!fields) return;
        const staffId = fields.staffId?.stringValue || '';
        const tagId = fields.tagId?.stringValue || '';
        const date = fields.date?.stringValue || '';
        
        if (date.startsWith(currentYearMonth) && staffId) {
          if (!ganttScheduleMap[staffId]) {
            ganttScheduleMap[staffId] = { study: false, studyDate: '', bag: false, bagDate: '' };
          }
          if (tagId === 'tag_study' || tagId === '上秀勉') {
            ganttScheduleMap[staffId].study = true;
            ganttScheduleMap[staffId].studyDate = date;
          }
          if (tagId === 'tag_bag' || tagId === '換神光袋') {
            ganttScheduleMap[staffId].bag = true;
            ganttScheduleMap[staffId].bagDate = date;
          }
        }
      });
      return ganttScheduleMap;
    })
    .catch(err => {
      console.warn("Could not load GanttCraft schedule:", err);
      return {};
    });
  return ganttSchedulePromise;
}

// Call eagerly
fetchGanttSchedule();

function initFilterDropdowns() {
  if (filterDropdownsInitialized) return;
  filterDropdownsInitialized = true;

  var list_lead = document.getElementById('leader');
  var set_lead = document.getElementById('set_lead');
  var list_part = document.getElementById('list_part');
  var leader_add = document.getElementById('leader_add');

  if (list_lead) {
    list_lead.innerHTML = '<option value="">全部名單</option><option value="未分組">未分組</option><option value="青年部">青年部</option><option value="大學生">大學生</option><option value="男子部">男子部</option><option value="婦女部">婦女部</option>';
    list_lead.value = currentFilterValue;
    get_lead(list_lead);
  }
  if (set_lead) {
    set_lead.innerHTML = '<option value="">未分組</option>';
    get_lead(set_lead);
  }
  if (list_part) {
    list_part.innerHTML = '<option value="青年部">青年部</option><option value="大學生">大學生</option><option value="男子部">男子部</option><option value="婦女部">婦女部</option>';
    get_part(list_part);
  }
  if (leader_add) {
    leader_add.innerHTML = '<option value="">未分組</option>';
    get_lead(leader_add);
  }
}

async function renderFilteredMembers(s) {
  const filterVal = (s === undefined || s === null) ? '' : String(s);
  currentFilterValue = filterVal;

  const list_lead = document.getElementById('leader');
  if (list_lead && list_lead.value !== filterVal) {
    list_lead.value = filterVal;
  }

  table.innerHTML = '';
  const cardList = document.getElementById('card-list');
  if (cardList) cardList.innerHTML = '';

  await fetchGanttSchedule();

  if (!data) return;

  data.forEach((doc) => {
    const d = doc.data() || {};
    let match = false;
    if (filterVal === '') {
      match = true;
    } else if (filterVal === '未分組') {
      match = !d.leader || String(d.leader).trim() === '';
    } else if (filterVal === '青年部') {
      match = d.part === '青年部' || d.part === '大學生';
    } else if (['大學生', '男子部', '婦女部'].includes(filterVal)) {
      match = d.part === filterVal;
    } else {
      match = d.leader === filterVal;
    }

    if (match) {
      list(doc);
    }
  });
}

async function getDate(s) {
  initFilterDropdowns();
  await renderFilteredMembers(s);
}

function list(doc) {
  const d = doc.data();
  const docId = String(doc.id || '');
  const rawJoinDate = docId.split('A')[0];
  const rawAdress = String(d.adress || '');
  const connt = d.connect ? '可' : '否';
  const bornStr = String(d.born || '');
  const yearsold = bornStr.length >= 4 ? day.getFullYear() - Number.parseInt(bornStr.slice(0, 4)) : 0;
  const guide0 = (d.guide && d.guide.length > 0) ? String(d.guide[0] || '') : '';
  const guide1 = (d.guide && d.guide.length > 1) ? String(d.guide[1] || '') : '';

  const safeJoinDate = escapeAdminHtml(rawJoinDate);
  const safeName = escapeAdminHtml(d.name || '');
  const safeGuide0 = escapeAdminHtml(guide0);
  const safeGuide1 = escapeAdminHtml(guide1);
  const safeGuidesJoined = escapeAdminHtml([guide0, guide1].filter(Boolean).join(', ') || '無');
  const safeSewajin = escapeAdminHtml(d.sewajin || '');
  const safeSewajinOrNone = escapeAdminHtml(d.sewajin || '無');
  const safeAdress = escapeAdminHtml(rawAdress);
  const safeAdressOrNone = escapeAdminHtml(rawAdress || '無');
  const safeTel = escapeAdminHtml(d.tel || '');
  const safePhone = escapeAdminHtml(d.phone || '');
  const safeBornStr = escapeAdminHtml(bornStr);
  const safeLeader = escapeAdminHtml(d.leader || '');
  const safeLeaderOrUnassigned = escapeAdminHtml(d.leader || '未分組');
  const safeNote = escapeAdminHtml(d.note || '');
  const safeAgeColor = yearsold > 35 ? '#FFA100' : (yearsold < 18 ? '#00F3FF' : 'inherit');

  // Get GanttCraft schedule status for this member
  const sched = ganttScheduleMap[docId] ||
                ganttScheduleMap[rawJoinDate] ||
                ganttScheduleMap[d.name] ||
                { study: false, bag: false, studyDate: '', bagDate: '' };
  const safeStudyDate = escapeAdminHtml(sched.studyDate || '');
  const safeBagDate = escapeAdminHtml(sched.bagDate || '');

  const studyPill = sched.study
    ? `<span class="schedule-pill study-active" title="本月已排程上秀勉 (${safeStudyDate})">✓ 秀勉</span>`
    : `<span class="schedule-pill study-inactive" title="本月尚未排程上秀勉">— 秀勉</span>`;

  const bagPill = sched.bag
    ? `<span class="schedule-pill bag-active" title="本月已排程換神光袋 (${safeBagDate})">✓ 神光袋</span>`
    : `<span class="schedule-pill bag-inactive" title="本月尚未排程換神光袋">— 神光袋</span>`;

  // 1. Table Row (Desktop)
  var tr = document.createElement('tr');
  tr.id = 'row-' + docId;
  tr.classList.add('stagger-item');
  if (recentlyAddedMemberIds.has(docId)) {
    tr.classList.add('new-member-highlight');
  }
  const delay = Math.min(table.children.length * 50, 1000);
  tr.style.animationDelay = delay + 'ms';

  const rowHtml = `
    <th><span class="glow-badge" style="background: rgba(255,255,255,0.1); border:none;">${safeJoinDate}</span></th>
    <td style="font-weight: 600; color: var(--primary-color); white-space: nowrap;">
      ${safeName}
      <span class="d-inline-flex gap-1 ms-1 align-middle">
        ${studyPill}
        ${bagPill}
      </span>
    </td>
    <td>${safeGuide0}</td>
    <td>${safeGuide1}</td>
    <td>${safeSewajin}</td>
    <td class="js-open-map" style="cursor: pointer; color: #00F3FF; text-decoration: underline;">
      ${safeAdress}
    </td>
    <td>${safeTel}</td>
    <td>${safePhone}</td>
    <td style="color: ${safeAgeColor};">
      <span class="age-tooltip-container" data-age="${yearsold}歲">${safeBornStr}</span>
    </td>
    <td><span class="glow-badge" style="background: rgba(255,255,255,0.1);">${safeLeader}</span></td>
    <td>${safeNote}</td>
    <td><span class="glow-badge ${d.connect ? 'primary' : ''}">${connt}</span></td>
    ${canEditMode ? `<td>
      <button type="button" class="btn btn-sm btn-outline-primary interactive js-edit-member" style="border-color: var(--primary-color); color: var(--primary-color);" data-bs-toggle="modal" data-bs-target="#setModal">修改</button>
    </td>` : ''}
  `;
  tr.innerHTML = rowHtml;
  const rowMapCell = tr.querySelector('.js-open-map');
  if (rowMapCell) {
    rowMapCell.addEventListener('click', () => openGoogleMaps(rawAdress));
  }
  const rowEditBtn = tr.querySelector('.js-edit-member');
  if (rowEditBtn) {
    rowEditBtn.addEventListener('click', () => set(docId));
  }
  table.appendChild(tr);

  // 2. Card View (Mobile Compact Collapsible)
  const cardList = document.getElementById('card-list');
  if (cardList) {
    var card = document.createElement('div');
    card.id = 'card-' + docId;
    card.classList.add('member-card-compact', 'stagger-item');
    if (recentlyAddedMemberIds.has(docId)) {
      card.classList.add('new-member-highlight');
    }
    const cardDelay = Math.min(cardList.children.length * 20, 500);
    card.style.animationDelay = cardDelay + 'ms';
    card.addEventListener('click', () => toggleCard(docId));

    const rawPhoneNum = String(d.phone || d.tel || '');
    const safePhoneDisplay = escapeAdminHtml(rawPhoneNum);
    const safePhoneHref = escapeAdminHtml(rawPhoneNum.replace(/[^\d+\-()*#]/g, ''));
    const phoneBtn = safePhoneHref ? `
      <a href="tel:${safePhoneHref}" class="quick-icon-btn phone-btn" title="撥打電話：${safePhoneDisplay}">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.62 10.79a15.05 15.05 0 006.59 6.59l2.2-2.2a1 1 0 011.02-.24c1.12.37 2.33.57 3.57.57a1 1 0 011 1V20a1 1 0 01-1 1A17 17 0 013 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.24.2 2.45.57 3.57a1 1 0 01-.25 1.02l-2.2 2.2z"/></svg>
      </a>
    ` : '';
    const mapBtn = rawAdress ? `
      <button type="button" class="quick-icon-btn map-btn js-open-map" title="導航至：${safeAdress}">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 110-5 2.5 2.5 0 010 5z"/></svg>
      </button>
    ` : '';
    const editBtn = canEditMode ? `
      <button type="button" class="quick-icon-btn edit-btn js-edit-member" data-bs-toggle="modal" data-bs-target="#setModal" title="編輯成員資料">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>
      </button>
    ` : '';
    const chevronBtn = `
      <button type="button" class="quick-icon-btn chevron-btn js-toggle-card" title="展開/收合詳情">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
      </button>
    `;

    const cardHtml = `
      <div class="member-card-compact-header">
        <div class="d-flex flex-column gap-1 flex-grow-1 overflow-hidden">
          <div class="d-flex align-items-center gap-2 overflow-hidden">
            <span class="member-compact-name">${safeName}</span>
            <span class="glow-badge py-0 px-2" style="font-size: 10px; border:none; background: rgba(255,255,255,0.08);">${safeLeaderOrUnassigned}</span>
            <span class="badge-dot ${d.connect ? 'connected' : 'disconnected'}" title="${connt}接觸"></span>
          </div>
          <div class="d-flex align-items-center gap-1">
            ${studyPill}
            ${bagPill}
          </div>
        </div>
        <div class="d-flex align-items-center gap-1 flex-shrink-0 js-stop-prop">
          ${phoneBtn}
          ${mapBtn}
          ${editBtn}
          ${chevronBtn}
        </div>
      </div>
      <div class="member-card-expandable-body js-stop-prop" id="body-${escapeAdminHtml(docId)}" style="display: none;">
        <div class="member-details pt-2 mt-2" style="border-top: 1px solid var(--glass-border);">
          <div class="row g-2" style="font-size: 12px;">
            <div class="col-6"><span class="text-muted">入信：</span>${safeJoinDate}</div>
            <div class="col-6"><span class="text-muted">年齡：</span><span style="color: ${safeAgeColor}">${yearsold}歲 (${safeBornStr || '無'})</span></div>
            <div class="col-6"><span class="text-muted">介紹人：</span>${safeGuidesJoined}</div>
            <div class="col-6"><span class="text-muted">世話人：</span>${safeSewajinOrNone}</div>
            <div class="col-12"><span class="text-muted">電話：</span>${safePhone ? `${safePhone} (手機)` : ''} ${safeTel ? `${safeTel} (市話)` : ''}</div>
            <div class="col-12 js-open-map" style="cursor: pointer; color: #00F3FF; word-break: break-all;">
              <span class="text-muted">地址：</span><u>${safeAdressOrNone}</u>
            </div>
            <div class="col-12 mt-1 pt-1" style="border-top: 1px dashed rgba(255,255,255,0.08);">
              <span class="text-muted">本月秀勉排程：</span>
              <span class="${sched.study ? 'text-success fw-bold' : 'text-muted'}">${sched.study ? '✓ 已安排 (' + safeStudyDate + ')' : '未安排'}</span>
              <span class="text-muted mx-2">|</span>
              <span class="text-muted">換神光袋：</span>
              <span class="${sched.bag ? 'text-warning fw-bold' : 'text-muted'}">${sched.bag ? '✓ 已安排 (' + safeBagDate + ')' : '未安排'}</span>
            </div>
            ${safeNote ? `<div class="col-12"><div class="p-2 rounded mt-1" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); font-size: 12px;"><span class="text-muted">備註：</span>${safeNote}</div></div>` : ''}
          </div>
        </div>
      </div>
    `;
    card.innerHTML = cardHtml;
    card.querySelectorAll('.js-stop-prop').forEach((el) => {
      el.addEventListener('click', (e) => e.stopPropagation());
    });
    card.querySelectorAll('.js-open-map').forEach((el) => {
      el.addEventListener('click', () => openGoogleMaps(rawAdress));
    });
    const cardEditBtn = card.querySelector('.js-edit-member');
    if (cardEditBtn) {
      cardEditBtn.addEventListener('click', () => set(docId));
    }
    const cardChevronBtn = card.querySelector('.js-toggle-card');
    if (cardChevronBtn) {
      cardChevronBtn.addEventListener('click', () => toggleCard(docId));
    }
    cardList.appendChild(card);
  }
}

function remove() {
  db.collection('info')
    .doc('set')
    .get()
    .then((doc) => {
      var body = document.getElementsByClassName('write');
      write = doc.data().write;
      Array.from(body).forEach((item) => {
        if (write) item.classList.remove('d-none');
        else item.classList.add('d-none');
      });
    });
}

function get(o) {
  db.collection('member')
    .doc(o)
    .get()
    .then((doc) => {
      document.getElementById('set_sewa').value = doc.data().sewajin || '';
      document.getElementById('set_adress').value = doc.data().adress || '';
      document.getElementById('set_tel').value = doc.data().tel || '';
      document.getElementById('set_phone').value = doc.data().phone || '';
      document.getElementById('set_lead').value = doc.data().leader || '';
      document.getElementById('set_note').value = doc.data().note || '';
      document.getElementById('list_part').value = doc.data().part || '青年部';
      if (doc.data().connect) {
        document.getElementById('set_cnt_y').checked = true;
      } else {
        document.getElementById('set_cnt_n').checked = true;
      }
    })
    .catch((e) => {
      console.log(e);
    });
}

function resetUploadBtn() {
  const btnUpload = document.getElementById('btn_upload');
  if (btnUpload) {
    btnUpload.disabled = false;
    btnUpload.innerText = '上傳儲存';
  }
}

function get_date() {
  if (!canEditMode) {
    alert('您的帳號目前為唯讀權限，無法進行新增或編輯。');
    return;
  }
  const joinInput = document.getElementById('join');
  const nameInput = document.getElementById('name');
  const date = joinInput ? joinInput.value.trim() : '';
  const name = nameInput ? nameInput.value.trim() : '';

  if (!date) {
    alert("請選擇「入信日期」（必填欄位）");
    if (joinInput) joinInput.focus();
    return;
  }
  if (!name) {
    alert("請輸入「姓名」（必填欄位）");
    if (nameInput) nameInput.focus();
    return;
  }

  const btnUpload = document.getElementById('btn_upload');
  if (btnUpload) {
    btnUpload.disabled = true;
    btnUpload.innerText = '儲存中...';
  }

  check_num(date);
}

function check_num(date) {
  db.collection('member')
    .doc(date)
    .get()
    .then((doc) => {
      if (doc.exists) {
        check_num(date + 'A');
      } else {
        add(date);
      }
    })
    .catch((e) => {
      console.error("檢查成員編號重複失敗:", e);
      alert("檢查成員編號時發生錯誤：" + (e.message || e));
      resetUploadBtn();
    });
}

function add(join) {
  if (!canEditMode) {
    alert('您的帳號目前為唯讀權限，無法進行新增或編輯。');
    resetUploadBtn();
    return;
  }
  const name = (document.getElementById('name').value || '').trim();
  let guide1 = (document.getElementById('guide1').value || '').trim();
  let guide2 = (document.getElementById('guide2').value || '').trim();
  const sewajin = (document.getElementById('sewajin').value || '').trim();
  const adress = (document.getElementById('adress').value || '').trim();
  const tel = (document.getElementById('tel').value || '').trim();
  const phone = (document.getElementById('phone').value || '').trim();
  const born = (document.getElementById('born').value || '').trim();
  let leaderVal = document.getElementById('leader_add').value;
  let note = (document.getElementById('note').value || '').trim();
  const connect = document.getElementsByName('connect');
  let cont = true;
  let post = '';
  
  if (connect[1] && connect[1].checked) cont = false;

  if (guide1.length < 1) guide1 = '';
  if (guide2.length < 1) guide2 = '';

  if (leaderVal == '青年部') leaderVal = '';

  if (note.includes('助教師')) {
    post += '助教師';
    note = note.replace('助教師', '').trim();
  } else if (note.includes('世話人')) {
    post += '世話人';
    note = note.replace('世話人', '').trim();
  }

  const editorLabel = getCurrentEditorLabel();
  db.collection('member')
    .doc(join)
    .set({
      name: name,
      guide: [guide1, guide2],
      sewajin: sewajin,
      adress: adress,
      tel: tel,
      phone: phone,
      born: born,
      leader: leaderVal,
      note: note,
      post: post,
      connect: cont,
      part: '青年部',
      createdBy: editorLabel,
      lastEditor: editorLabel,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    })
    .then(() => {
      alert('成員「' + name + '」資料新增成功！');
      clear();
      resetUploadBtn();
      
      // 成功後關閉 Modal
      const addModalEl = document.getElementById('addMemberModal');
      if (addModalEl && typeof bootstrap !== 'undefined') {
        const modalInstance = bootstrap.Modal.getInstance(addModalEl) || new bootstrap.Modal(addModalEl);
        modalInstance.hide();
      }

      // 同步無個資公開名冊（名單畫面由 Firestore 即時監聽自動更新並跳出通知）
      syncPublicMemberDirectoryFromClient();
    })
    .catch((err) => {
      console.error("儲存成員資料失敗:", err);
      alert("儲存成員失敗！\n錯誤原因：" + (err.message || err));
      resetUploadBtn();
    });
}

function set(o) {
  if (!canEditMode) {
    alert('您的帳號目前為唯讀權限，無法進行編輯或刪除。');
    return;
  }
  var name;
  db.collection('member')
    .doc(o)
    .get()
    .then((doc) => {
      var title = document.getElementById('ModalTitle');
      var btn_up = document.getElementById('btn_up');
      var btn_del = document.getElementById('btn_del');
      name = doc.data().name;
      title.innerText = o.split('A')[0] + ' ' + name;
      btn_up.setAttribute('onclick', 'set_up("' + o + '")');
      btn_del.setAttribute(
        'onclick',
        'del("' + doc.data().name + '", "' + o + '")'
      );
      get(o);
    })
    .catch((err) => {
      console.error("讀取成員資料失敗:", err);
      alert("讀取成員資料失敗：" + (err.message || err));
    });
}

function set_up(o) {
  if (!canEditMode) {
    alert('您的帳號目前為唯讀權限，無法進行更新。');
    return;
  }
  const btnUp = document.getElementById('btn_up');
  if (btnUp) {
    btnUp.disabled = true;
    btnUp.innerText = '更新中...';
  }

  const sewajin = (document.getElementById('set_sewa').value || '').trim();
  const adress = (document.getElementById('set_adress').value || '').trim();
  const tel = (document.getElementById('set_tel').value || '').trim();
  const phone = (document.getElementById('set_phone').value || '').trim();
  const leaderVal = document.getElementById('set_lead').value;
  let note = (document.getElementById('set_note').value || '').trim();
  const part = document.getElementById('list_part').value;
  const conect = document.getElementsByName('conect');
  let cont = true;
  let post = '';
  
  if (conect[1] && conect[1].checked) cont = false;

  if (note.includes('助教師')) {
    post += '助教師';
    note = note.replace('助教師', '').trim();
  } else if (note.includes('世話人')) {
    post += '世話人';
    note = note.replace('世話人', '').trim();
  }

  const editorLabel = getCurrentEditorLabel();
  db.collection('member')
    .doc(o)
    .update({
      sewajin: sewajin,
      adress: adress,
      tel: tel,
      phone: phone,
      leader: leaderVal,
      note: note,
      part: part,
      post: post,
      connect: cont,
      lastEditor: editorLabel,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    })
    .then(() => {
      alert('資料更新成功！');
      if (btnUp) {
        btnUp.disabled = false;
        btnUp.innerText = '更新儲存';
      }
      const setModalEl = document.getElementById('setModal');
      if (setModalEl && typeof bootstrap !== 'undefined') {
        const modalInstance = bootstrap.Modal.getInstance(setModalEl) || new bootstrap.Modal(setModalEl);
        modalInstance.hide();
      }
      syncPublicMemberDirectoryFromClient();
    })
    .catch((err) => {
      console.error("更新成員資料失敗:", err);
      alert("更新資料失敗！\n錯誤原因：" + (err.message || err));
      if (btnUp) {
        btnUp.disabled = false;
        btnUp.innerText = '更新儲存';
      }
    });
}

function del(n, o) {
  if (!canEditMode) {
    alert('您的帳號目前為唯讀權限，無法進行刪除。');
    return;
  }
  if (confirm('確定要刪除「' + n + '」的資料嗎？此動作無法復原！')) {
    const btnDel = document.getElementById('btn_del');
    if (btnDel) {
      btnDel.disabled = true;
      btnDel.innerText = '刪除中...';
    }
    db.collection('member')
      .doc(o)
      .delete()
      .then(() => {
        alert('已成功刪除「' + n + '」的資料');
        if (btnDel) {
          btnDel.disabled = false;
          btnDel.innerText = '刪除資料';
        }
        const setModalEl = document.getElementById('setModal');
        if (setModalEl && typeof bootstrap !== 'undefined') {
          const modalInstance = bootstrap.Modal.getInstance(setModalEl) || new bootstrap.Modal(setModalEl);
          modalInstance.hide();
        }
        syncPublicMemberDirectoryFromClient();
      })
      .catch((e) => {
        console.error("刪除失敗:", e);
        alert("刪除失敗！\n錯誤原因：" + (e.message || e));
        if (btnDel) {
          btnDel.disabled = false;
          btnDel.innerText = '刪除資料';
        }
      });
  }
}

function clear() {
  document.getElementById('join').value = '';
  document.getElementById('name').value = '';
  document.getElementById('guide1').value = '';
  document.getElementById('guide2').value = '';
  document.getElementById('sewajin').value = '';
  document.getElementById('adress').value = '';
  document.getElementById('tel').value = '';
  document.getElementById('phone').value = '';
  document.getElementById('born').value = '';
  document.getElementById('leader_add').value = '';
  document.getElementById('note').value = '';
}

let searchDebounceTimer = null;

function searchAll(query) {
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }

  const rawQuery = (query || '').trim();

  // 若輸入框清空，立即恢復組別列表，不延遲
  if (rawQuery.length === 0) {
    table.innerHTML = '';
    const cardList = document.getElementById('card-list');
    if (cardList) cardList.innerHTML = '';
    getDate(document.getElementById('leader')?.value || '青年部');
    return;
  }

  // 150ms 輕量防抖，提升手機注音/拼音輸入流暢度
  searchDebounceTimer = setTimeout(() => {
    executeSearch(rawQuery);
  }, 150);
}

function executeSearch(rawQuery) {
  table.innerHTML = '';
  const cardList = document.getElementById('card-list');
  if (cardList) cardList.innerHTML = '';

  if (!data) return;

  // 支援多關鍵字（以空白切分，AND 聯集匹配）
  const terms = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return;

  let matchCount = 0;

  data.forEach((doc) => {
    const d = doc.data() || {};
    const guides = Array.isArray(d.guide) ? d.guide.join(' ') : (d.guide || '');
    const conntStr = d.connect ? '已接觸' : '未接觸';

    // 整合全欄位可搜尋字串池 (含姓名、組別、部別、入信日期、生日、電話、地址、備註、引導人等)
    const searchableText = [
      d.name || '',
      doc.id || '',
      doc.id ? doc.id.split('A')[0] : '',
      d.leader || '',
      d.leader ? `${d.leader}組` : '',
      d.part || '',
      d.post || '',
      d.born || '',
      d.sewajin || '',
      d.tel || '',
      d.phone || '',
      d.adress || '',
      d.note || '',
      guides,
      conntStr
    ].join(' ').toLowerCase();

    // 必須所有搜尋詞組皆命中
    const isMatch = terms.every((term) => searchableText.includes(term));

    if (isMatch) {
      matchCount++;
      list(doc);
    }
  });

  if (matchCount === 0) {
    const safeQuery = rawQuery.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const emptyRow = document.createElement('tr');
    emptyRow.innerHTML = `
      <td colspan="${canEditMode ? 13 : 12}" class="text-center py-5 text-muted">
        <div class="fs-5 fw-semibold mb-1">🔍 查無符合條件的成員</div>
        <div class="small">搜尋「${safeQuery}」沒有找到相符的姓名、組別、部別、電話、地址或備註</div>
      </td>
    `;
    table.appendChild(emptyRow);

    if (cardList) {
      cardList.innerHTML = `
        <div class="text-center py-5 text-muted glass-card my-2">
          <div class="fs-5 fw-semibold mb-1">🔍 查無符合條件的成員</div>
          <div class="small">搜尋「${safeQuery}」沒有找到相符資料</div>
        </div>
      `;
    }
  }
}

function openGoogleMaps(address) {
  if (!address || address === '無') return;
  const url = `https://www.google.com/maps/dir//${encodeURIComponent(address)}`;
  window.open(url);
}

function toggleCard(id) {
  const body = document.getElementById('body-' + id);
  const card = document.getElementById('card-' + id);
  if (!body || !card) return;
  const isHidden = body.style.display === 'none';
  body.style.display = isHidden ? 'block' : 'none';
  card.classList.toggle('is-expanded', isHidden);
}

let allCardsExpanded = false;
function toggleAllCards() {
  allCardsExpanded = !allCardsExpanded;
  const bodies = document.querySelectorAll('.member-card-expandable-body');
  const cards = document.querySelectorAll('.member-card-compact');
  bodies.forEach(b => b.style.display = allCardsExpanded ? 'block' : 'none');
  cards.forEach(c => c.classList.toggle('is-expanded', allCardsExpanded));
  const btn = document.getElementById('btnToggleAll');
  if (btn) {
    btn.innerHTML = allCardsExpanded
      ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" class="me-1" style="vertical-align: -2px;"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-14v3h3v2h-5V5h2z"/></svg>折疊全部'
      : '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" class="me-1" style="vertical-align: -2px;"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>展開全部';
  }
}

