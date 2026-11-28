/**
 * events.js - 活動發布、線上報名與現場 QR Code 簽到
 */

if (!firebase.apps.length) {
  firebase.initializeApp({
    apiKey: 'AIzaSyA8KmjgG2SWv2XVTlqMcxxa2PbljlX7ueU',
    authDomain: 'shumei-2025.firebaseapp.com',
    databaseURL: 'https://shumei-2025.firebaseio.com',
    projectId: 'shumei-2025',
  });
}
const db = firebase.firestore();
const auth = firebase.auth();

let allEvents = [];
let allRegistrations = [];
let currentCategory = 'all';
let qrScanner = null;

function isLeaderUser() {
  return sessionStorage.getItem('SHUMEI_LEADER_AUTH') === 'true' ||
         localStorage.getItem('SHUMEI_LEADER_AUTH') === 'true' ||
         localStorage.getItem('SHUMEI_USER_ROLE') === 'leader';
}

function canEditEvents() {
  if (!isLeaderUser()) return false;
  const storedCanEdit = sessionStorage.getItem('SHUMEI_CAN_EDIT') ?? localStorage.getItem('SHUMEI_CAN_EDIT');
  return storedCanEdit !== 'false';
}

function escapeEventHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getCachedMemberName() {
  const last = (localStorage.getItem('SHUMEI_LAST_REPORTER_NAME') || '').trim();
  if (last) return last;
  try {
    const raw = localStorage.getItem('SHUMEI_MEMBER_IDENTITY');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.name) return String(parsed.name).trim();
    }
  } catch (e) {
    // ignore JSON parse error
  }
  return '';
}

function applyEventsRoleUI() {
  const actionsEl = document.getElementById('events-cadre-actions');
  const publishBtn = document.getElementById('btn-publish-event');
  if (!actionsEl) return;
  if (isLeaderUser()) {
    actionsEl.classList.remove('d-none');
    actionsEl.classList.add('d-flex');
    if (publishBtn) publishBtn.classList.toggle('d-none', !canEditEvents());
  } else {
    actionsEl.classList.add('d-none');
    actionsEl.classList.remove('d-flex');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  applyEventsRoleUI();
  loadEventsData();
  loadRegistrationsData();
  if (isLeaderUser()) {
    loadCadresForEventPublish();
  }
});

// 載入幹部清單供活動負責人欄位選擇
function loadCadresForEventPublish() {
  const datalist = document.getElementById('cadres-datalist');
  if (!datalist) return;

  Promise.all([
    db.collection('info').doc('editors').get().catch(() => null),
    db.collection('info').doc('youth').get().catch(() => null)
  ]).then(([editorsDoc, youthDoc]) => {
    const cadreNames = new Set();
    if (editorsDoc && editorsDoc.exists) {
      const data = editorsDoc.data() || {};
      (data.editorList || []).forEach(name => cadreNames.add(name));
      Object.keys(data.editors || {}).forEach(name => cadreNames.add(name));
    }
    if (youthDoc && youthDoc.exists) {
      const leaders = youthDoc.data().leader || [];
      leaders.forEach(name => cadreNames.add(name));
    }
    datalist.innerHTML = Array.from(cadreNames).map(n => `<option value="${n}">${n}</option>`).join('');
  }).catch(err => console.warn("Failed to load cadres for event publish:", err));
}

// 載入活動資料
function loadEventsData() {
  const saved = localStorage.getItem('SHUMEI_ACTIVITIES_EVENTS');
  if (saved) {
    try {
      allEvents = JSON.parse(saved);
    } catch (e) {
      allEvents = [];
    }
  } else {
    allEvents = [];
    localStorage.setItem('SHUMEI_ACTIVITIES_EVENTS', JSON.stringify(allEvents));
  }

  // 嘗試從 Firestore 同步
  db.collection('activities_events').get().then(snapshot => {
    if (!snapshot.empty) {
      const remoteEvents = [];
      snapshot.forEach(doc => remoteEvents.push({ id: doc.id, ...doc.data() }));
      allEvents = remoteEvents;
      localStorage.setItem('SHUMEI_ACTIVITIES_EVENTS', JSON.stringify(allEvents));
    }
    renderEvents();
  }).catch(err => {
    console.warn("Firestore events sync warning:", err);
    renderEvents();
  });
}

// 載入報名清單
function loadRegistrationsData() {
  const saved = localStorage.getItem('SHUMEI_ACTIVITIES_REGISTRATIONS');
  if (saved) {
    try {
      allRegistrations = JSON.parse(saved);
    } catch (e) {
      allRegistrations = [];
    }
  } else {
    allRegistrations = [];
  }
}

// 渲染活動卡片
function renderEvents() {
  const container = document.getElementById('events-container');
  container.innerHTML = '';

  const filtered = currentCategory === 'all' 
    ? allEvents 
    : allEvents.filter(e => e.category === currentCategory);

  document.getElementById('event-count-text').innerText = filtered.length;

  if (filtered.length === 0) {
    const categoryText = currentCategory === 'all' ? '' : `「${currentCategory}」類別的`;
    const actionHint = isLeaderUser()
      ? '點擊右上角「發布」建立。'
      : '敬請期待幹部最新公告。';
    container.innerHTML = `
      <div class="col-12 text-center text-muted py-5">
        <i class="fa-solid fa-calendar-xmark fa-3x mb-3 opacity-50"></i>
        <p>目前尚無${categoryText}公開活動，${actionHint}</p>
      </div>
    `;
    return;
  }

  filtered.forEach(evt => {
    const isFull = evt.capacity > 0 && evt.registeredCount >= evt.capacity;
    const capacityText = evt.capacity > 0 
      ? `已報名 <strong>${evt.registeredCount || 0}</strong> / ${evt.capacity} 人`
      : `已報名 <strong>${evt.registeredCount || 0}</strong> 人 (名額不限)`;

    let badgeColor = 'bg-info text-dark';
    if (evt.category === '研修營隊') badgeColor = 'bg-warning text-dark';
    else if (evt.category === '自然農法') badgeColor = 'bg-success text-white';

    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(evt.location)}`;
    const formatTime = evt.startTime ? evt.startTime.replace('T', ' ') : '待定';

    container.innerHTML += `
      <div class="col-12 col-md-6 col-lg-4">
        <div class="event-card p-3 h-100 d-flex flex-column justify-content-between">
          <div>
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="event-badge ${badgeColor}">${evt.category}</span>
              ${isFull ? '<span class="badge bg-danger" style="font-size: 10px;">名額已滿</span>' : '<span class="badge bg-success" style="font-size: 10px;">開放報名</span>'}
            </div>

            <h6 class="text-white font-weight-bold mb-1">${evt.title}</h6>
            
            <div class="small text-muted mb-1" style="font-size: 11px;">
              <i class="fa-regular fa-clock me-1 text-warning"></i>${formatTime}
            </div>

            <div class="small text-light mb-1" style="font-size: 11px;">
              <a href="${mapsUrl}" target="_blank" class="text-decoration-none text-info" title="在 Google 地圖開啟">
                <i class="fa-solid fa-location-dot me-1 text-danger"></i>${evt.location}
              </a>
            </div>

            <div class="small text-info mb-1" style="font-size: 11px;">
              <i class="fa-solid fa-user-tie me-1"></i>負責人：<strong class="text-white">${evt.responsiblePerson || evt.leader || evt.inCharge || evt['負責人'] || '尚未指定'}</strong>
            </div>

            <div class="small text-muted mb-2" style="font-size: 11px;">
              <i class="fa-solid fa-ticket me-1 text-light"></i>費用：<span class="text-light">${evt.fee || '免費'}</span>
            </div>

            <p class="small text-muted mb-2" style="line-height: 1.4; font-size: 11px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${evt.desc || '無特別說明'}</p>
          </div>

          <div>
            <div class="small text-muted mb-2" style="font-size: 11px;">${capacityText}</div>
            <button class="btn btn-sm btn-primary-custom w-100 py-1 interactive font-weight-bold" 
              ${isFull ? 'disabled' : ''} 
              onclick="openRegisterModal('${evt.id}', '${evt.title.replace(/'/g, "\\'")}')"
              style="font-size: 12px;">
              ${isFull ? '名額已滿' : '<i class="fa-solid fa-signature me-1"></i> 即刻線上報名'}
            </button>
            ${isLeaderUser() ? `
            <button class="btn btn-sm btn-outline-info w-100 py-1 mt-1 interactive"
              onclick="openEventRosterModal('${evt.id}')"
              style="font-size: 11px;">
              <i class="fa-solid fa-users me-1"></i> 報名名單與簽到狀態
            </button>` : ''}
            ${canEditEvents() ? `
            <button class="btn btn-sm btn-outline-warning w-100 py-1 mt-1 interactive"
              onclick="openEditEventModal('${evt.id}')"
              style="font-size: 11px;">
              <i class="fa-solid fa-pen-to-square me-1"></i> 編輯活動 / 設定負責人
            </button>` : ''}
          </div>
        </div>
      </div>
    `;
  });
}

// 類別過濾
function filterEvents(category, btn) {
  currentCategory = category;
  document.querySelectorAll('#category-filter button').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderEvents();
}

// ================= 報名流程與憑證生成 =================

function openRegisterModal(eventId, eventTitle) {
  document.getElementById('reg-event-id').value = eventId;
  document.getElementById('reg-event-title').innerText = `報名：${eventTitle}`;
  document.getElementById('reg-user-name').value = getCachedMemberName();
  document.getElementById('reg-user-phone').value = '';
  document.getElementById('reg-user-group').value = '';
  document.getElementById('reg-user-notes').value = '';

  new bootstrap.Modal(document.getElementById('registerModal')).show();
}

async function submitRegistration() {
  const eventId = document.getElementById('reg-event-id').value;
  const name = document.getElementById('reg-user-name').value.trim();
  const phone = document.getElementById('reg-user-phone').value.trim();
  const group = document.getElementById('reg-user-group').value.trim();
  const notes = document.getElementById('reg-user-notes').value.trim();

  if (!name || !phone) {
    alert("請填寫參加者姓名與聯絡電話！");
    return;
  }

  const targetEvent = allEvents.find(e => e.id === eventId);
  if (!targetEvent) return;

  try {
    if (!auth.currentUser) {
      await auth.signInAnonymously();
    }
  } catch (authErr) {
    console.warn("Anonymous auth for registration warning:", authErr);
  }
  const currentUid = auth.currentUser ? auth.currentUser.uid : null;

  const ticketCode = `SHM-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random()*1000)}`;

  const regItem = {
    ticketCode: ticketCode,
    eventId: eventId,
    eventTitle: targetEvent.title,
    eventTime: targetEvent.startTime,
    eventLoc: targetEvent.location,
    name: name,
    phone: phone,
    group: group,
    notes: notes,
    uid: currentUid,
    checkedIn: false,
    timestamp: new Date().toISOString()
  };

  try {
    await db.collection('activities_registrations').doc(ticketCode).set({
      ...regItem,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    await db.collection('activities_events').doc(eventId).update({
      registeredCount: firebase.firestore.FieldValue.increment(1)
    }).catch(() => {});
    db.collection('events').doc(eventId).update({
      registeredCount: firebase.firestore.FieldValue.increment(1)
    }).catch(() => {});
  } catch (err) {
    console.warn("Firestore registration sync warning:", err);
  }

  allRegistrations.push(regItem);
  localStorage.setItem('SHUMEI_ACTIVITIES_REGISTRATIONS', JSON.stringify(allRegistrations));

  // 人數加 1
  targetEvent.registeredCount = (targetEvent.registeredCount || 0) + 1;
  localStorage.setItem('SHUMEI_ACTIVITIES_EVENTS', JSON.stringify(allEvents));

  // 關閉報名 Modal
  bootstrap.Modal.getInstance(document.getElementById('registerModal'))?.hide();
  renderEvents();

  // 展現專屬入場 QR Code 憑證
  showTicketModal(regItem);
}

function showTicketModal(regItem) {
  document.getElementById('ticket-event-name').innerText = regItem.eventTitle;
  document.getElementById('ticket-time-loc').innerText = `${regItem.eventTime} | ${regItem.eventLoc}`;
  document.getElementById('ticket-user-name').innerText = regItem.name;
  document.getElementById('ticket-code').innerText = regItem.ticketCode;

  // 生成 QR Code
  const qrContainer = document.getElementById('ticket-qrcode');
  qrContainer.innerHTML = '';
  new QRCode(qrContainer, {
    text: regItem.ticketCode,
    width: 180,
    height: 180,
    colorDark: "#111111",
    colorLight: "#ffffff",
    correctLevel: QRCode.CorrectLevel.H
  });

  new bootstrap.Modal(document.getElementById('ticketModal')).show();
}

// ================= 發布新活動 =================

function openPublishModal() {
  if (!canEditEvents()) {
    alert("此功能僅限可編輯幹部使用。");
    return;
  }
  const editIdEl = document.getElementById('pub-edit-id');
  if (editIdEl) editIdEl.value = '';
  const modalTitleEl = document.getElementById('publishModalTitle');
  if (modalTitleEl) modalTitleEl.innerText = '發布新活動與集會';
  const submitBtnEl = document.getElementById('pub-submit-btn');
  if (submitBtnEl) submitBtnEl.innerText = '即刻公開發布';

  document.getElementById('pub-title').value = '';
  document.getElementById('pub-category').value = '研修營隊';
  document.getElementById('pub-start-time').value = '';
  document.getElementById('pub-capacity').value = '30';
  document.getElementById('pub-location').value = '';
  const respEl = document.getElementById('pub-responsible');
  if (respEl) respEl.value = '';
  document.getElementById('pub-fee').value = '免費參加';
  document.getElementById('pub-desc').value = '';

  new bootstrap.Modal(document.getElementById('publishModal')).show();
}

function openEditEventModal(eventId) {
  if (!canEditEvents()) {
    alert("此功能僅限可編輯幹部使用。");
    return;
  }
  const evt = allEvents.find(e => e.id === eventId);
  if (!evt) return;

  const editIdEl = document.getElementById('pub-edit-id');
  if (editIdEl) editIdEl.value = evt.id;
  const modalTitleEl = document.getElementById('publishModalTitle');
  if (modalTitleEl) modalTitleEl.innerText = '編輯活動與設定負責人';
  const submitBtnEl = document.getElementById('pub-submit-btn');
  if (submitBtnEl) submitBtnEl.innerText = '儲存更新';

  document.getElementById('pub-title').value = evt.title || '';
  document.getElementById('pub-category').value = evt.category || '特別集會';
  document.getElementById('pub-start-time').value = (evt.startTime || '').slice(0, 16);
  document.getElementById('pub-capacity').value = evt.capacity ?? 0;
  document.getElementById('pub-location').value = evt.location || '';
  const respEl = document.getElementById('pub-responsible');
  if (respEl) respEl.value = evt.responsiblePerson || evt.leader || evt.inCharge || evt['負責人'] || '';
  document.getElementById('pub-fee').value = evt.fee || '免費參加';
  document.getElementById('pub-desc').value = evt.desc || '';

  new bootstrap.Modal(document.getElementById('publishModal')).show();
}

function submitPublishEvent() {
  if (!canEditEvents()) {
    alert("此功能僅限可編輯幹部使用。");
    return;
  }

  const editId = (document.getElementById('pub-edit-id')?.value || '').trim();
  const title = document.getElementById('pub-title').value.trim();
  const category = document.getElementById('pub-category').value;
  const startTime = document.getElementById('pub-start-time').value;
  const capacity = parseInt(document.getElementById('pub-capacity').value) || 0;
  const location = document.getElementById('pub-location').value.trim();
  const responsiblePerson = (document.getElementById('pub-responsible')?.value || '').trim();
  const fee = document.getElementById('pub-fee').value.trim();
  const desc = document.getElementById('pub-desc').value.trim();

  if (!title || !startTime || !location) {
    alert("請完整填寫活動名稱、開始時間與集合地點！");
    return;
  }

  if (editId) {
    const idx = allEvents.findIndex(e => e.id === editId);
    const updatedFields = {
      title,
      category,
      startTime,
      capacity,
      location,
      fee,
      desc,
      responsiblePerson,
      updatedAt: new Date().toISOString()
    };
    if (idx >= 0) {
      allEvents[idx] = { ...allEvents[idx], ...updatedFields };
      localStorage.setItem('SHUMEI_ACTIVITIES_EVENTS', JSON.stringify(allEvents));
    }

    db.collection('activities_events').doc(editId).set(updatedFields, { merge: true }).catch(err => {
      console.warn("Firestore update activities_events warning:", err);
    });
    db.collection('events').doc(editId).set(updatedFields, { merge: true }).catch(err => {
      console.warn("Firestore update events warning:", err);
    });

    bootstrap.Modal.getInstance(document.getElementById('publishModal'))?.hide();
    renderEvents();
    alert(`✅ 已更新活動「${title}」！${responsiblePerson ? `\n👤 指定負責人：${responsiblePerson}` : '\n⚠️ 目前尚未指定負責人'}`);
    return;
  }

  const newEvent = {
    id: 'evt_' + Date.now(),
    title: title,
    category: category,
    startTime: startTime,
    capacity: capacity,
    registeredCount: 0,
    location: location,
    fee: fee,
    desc: desc,
    responsiblePerson: responsiblePerson,
    remindersSent: [],
    status: 'open',
    createdAt: new Date().toISOString()
  };

  allEvents.unshift(newEvent);
  localStorage.setItem('SHUMEI_ACTIVITIES_EVENTS', JSON.stringify(allEvents));

  // 寫入 activities_events 與 events 集合確保雲端排程通知即時比對
  db.collection('activities_events').doc(newEvent.id).set(newEvent).catch(err => {
    console.warn("Firestore publish activities_events warning:", err);
  });
  db.collection('events').doc(newEvent.id).set(newEvent).catch(err => {
    console.warn("Firestore publish events warning:", err);
  });

  bootstrap.Modal.getInstance(document.getElementById('publishModal'))?.hide();
  renderEvents();
  alert(`🎉 活動「${title}」已成功公開發布！${responsiblePerson ? `\n👤 指定負責人：${responsiblePerson}` : ''}`);
}

// ================= 現場相機 QR Code 簽到掃描器 =================

function openScannerModal() {
  if (!isLeaderUser()) {
    alert("此功能僅限幹部使用，請先以幹部身分登入。");
    return;
  }
  new bootstrap.Modal(document.getElementById('scannerModal')).show();
  startScanner();
}

function startScanner() {
  const resultEl = document.getElementById('scan-result');
  resultEl.className = 'p-2 rounded-2 bg-dark text-center small text-light border border-secondary';
  resultEl.innerText = '鏡頭就緒，請對準學員手機憑證 QR Code...';

  if (!qrScanner) {
    qrScanner = new Html5Qrcode("scanner-reader");
  }

  qrScanner.start(
    { facingMode: "environment" },
    { fps: 10, qrbox: { width: 220, height: 220 } },
    (decodedText) => {
      handleScannedTicket(decodedText);
    },
    (errorMessage) => {
      // 掃描過程中忽視一般無條碼錯誤
    }
  ).catch(err => {
    resultEl.className = 'p-2 rounded-2 bg-danger text-center small text-white';
    resultEl.innerText = '無法啟動相機鏡頭，請確認瀏覽器相機授權。';
  });
}

async function handleScannedTicket(code) {
  const resultEl = document.getElementById('scan-result');
  let reg = null;

  try {
    const docSnap = await db.collection('activities_registrations').doc(code).get().catch(() => null);
    if (docSnap && docSnap.exists) {
      reg = { ticketCode: docSnap.id, ...docSnap.data() };
    }
  } catch (err) {
    console.warn("Firestore ticket lookup warning:", err);
  }

  if (!reg) {
    reg = allRegistrations.find(r => r.ticketCode === code) || null;
  }

  if (reg) {
    if (reg.checkedIn) {
      resultEl.className = 'p-2 rounded-2 bg-warning text-dark text-center font-weight-bold';
      resultEl.innerText = `⚠️【重複報到】${reg.name} 之前已完成簽到！`;
    } else {
      const checkInTime = new Date().toLocaleTimeString();
      reg.checkedIn = true;
      reg.checkInTime = checkInTime;

      try {
        await db.collection('activities_registrations').doc(code).update({
          checkedIn: true,
          checkInTime: checkInTime,
          checkedInAt: firebase.firestore.FieldValue.serverTimestamp()
        });
      } catch (updErr) {
        console.warn("Firestore ticket check-in update warning:", updErr);
      }

      const localIdx = allRegistrations.findIndex(r => r.ticketCode === code);
      if (localIdx >= 0) {
        allRegistrations[localIdx] = { ...allRegistrations[localIdx], checkedIn: true, checkInTime };
      } else {
        allRegistrations.push(reg);
      }
      localStorage.setItem('SHUMEI_ACTIVITIES_REGISTRATIONS', JSON.stringify(allRegistrations));

      resultEl.className = 'p-2 rounded-2 bg-success text-white text-center font-weight-bold';
      resultEl.innerText = `✅【簽到成功】${reg.name} 歡迎參加！(${checkInTime})`;

      // 播放輕柔成功音效（Web Audio API）
      playCheckInBeep();
    }
  } else {
    resultEl.className = 'p-2 rounded-2 bg-danger text-white text-center';
    resultEl.innerText = `❌ 無效的報到代碼：${code}`;
  }
}

// ================= 幹部檢視活動報名名單 =================

async function openEventRosterModal(eventId) {
  if (!isLeaderUser()) return;
  const evt = allEvents.find(e => e.id === eventId);
  const titleEl = document.getElementById('roster-modal-title');
  const badgeEl = document.getElementById('roster-summary-badge');
  const bodyEl = document.getElementById('event-roster-body');
  if (titleEl) titleEl.innerText = evt ? `${evt.title} - 報名名單` : '活動報名名單';
  if (badgeEl) badgeEl.innerText = '讀取中...';
  if (bodyEl) bodyEl.innerHTML = '<div class="text-center py-4 text-muted small">正在同步雲端報名名單...</div>';

  const modalEl = document.getElementById('eventRosterModal');
  if (modalEl) bootstrap.Modal.getOrCreateInstance(modalEl).show();

  let list = [];
  try {
    const snap = await db.collection('activities_registrations').where('eventId', '==', eventId).get();
    snap.forEach(doc => list.push({ ticketCode: doc.id, ...doc.data() }));
  } catch (err) {
    console.warn("Firestore roster fetch warning, falling back to local cache:", err);
  }

  if (list.length === 0) {
    list = allRegistrations.filter(r => r.eventId === eventId);
  }

  const checkedInCount = list.filter(r => r.checkedIn).length;
  if (badgeEl) badgeEl.innerText = `共 ${list.length} 人報名 · 已簽到 ${checkedInCount} 人`;

  if (!bodyEl) return;
  if (list.length === 0) {
    bodyEl.innerHTML = '<div class="text-center py-4 text-muted small">目前尚無任何報名紀錄。</div>';
    return;
  }

  bodyEl.innerHTML = list.map(reg => `
    <div class="p-3 rounded-2 d-flex flex-wrap justify-content-between align-items-center gap-2" style="background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1);">
      <div>
        <div class="fw-bold text-white">${escapeEventHtml(reg.name || '未命名')} <span class="small text-info fw-normal ms-1">${escapeEventHtml(reg.group || '')}</span></div>
        <div class="small text-muted" style="font-size: 11px;">📞 ${escapeEventHtml(reg.phone || '-')} · 🎟️ ${escapeEventHtml(reg.ticketCode || '')}</div>
        ${reg.notes ? `<div class="small text-light mt-1" style="font-size: 11px;">備註：${escapeEventHtml(reg.notes)}</div>` : ''}
      </div>
      <div>
        ${reg.checkedIn
          ? `<span class="badge bg-success px-2 py-1">已簽到 ${escapeEventHtml(reg.checkInTime || '')}</span>`
          : `<button class="btn btn-sm btn-outline-info py-1 px-2" onclick="checkInFromRoster('${escapeEventHtml(reg.ticketCode)}', '${escapeEventHtml(eventId)}')">手動簽到</button>`}
      </div>
    </div>
  `).join('');
}

async function checkInFromRoster(ticketCode, eventId) {
  if (!isLeaderUser()) return;
  const checkInTime = new Date().toLocaleTimeString();
  try {
    await db.collection('activities_registrations').doc(ticketCode).update({
      checkedIn: true,
      checkInTime,
      checkedInAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  } catch (err) {
    console.warn("Manual roster check-in sync warning:", err);
  }

  const localItem = allRegistrations.find(r => r.ticketCode === ticketCode);
  if (localItem) {
    localItem.checkedIn = true;
    localItem.checkInTime = checkInTime;
    localStorage.setItem('SHUMEI_ACTIVITIES_REGISTRATIONS', JSON.stringify(allRegistrations));
  }
  playCheckInBeep();
  openEventRosterModal(eventId);
}

function stopScanner() {
  if (qrScanner) {
    qrScanner.stop().then(() => {
      qrScanner.clear();
      qrScanner = null;
    }).catch(err => console.warn("Stop scanner error:", err));
  }
}

// 報到成功嗶聲音效
function playCheckInBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime); // A5 音階
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.2);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
  } catch (e) {
    // 忽視音訊錯誤
  }
}
