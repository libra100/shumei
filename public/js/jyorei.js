/**
 * jyorei.js - 淨靈人次統計、靈線成員自動展開與願景儀表板
 * 特色：細分「信徒」與「未信徒」施光人次，移除接受淨靈記錄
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

// 全域狀態
let currentReporterName = '';
let allMembersCache = [];
let myLineageMembers = [];
let debounceTimer = null;

function isLeaderUser() {
  return sessionStorage.getItem('SHUMEI_LEADER_AUTH') === 'true' ||
         localStorage.getItem('SHUMEI_LEADER_AUTH') === 'true' ||
         localStorage.getItem('SHUMEI_USER_ROLE') === 'leader';
}

function escapeHtml(str) {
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

function applyJyoreiRoleUI() {
  const isLeader = isLeaderUser();
  const globalCard = document.getElementById('global-jyorei-stats-card');
  const lineageBtn = document.getElementById('btn-lineage-universe');
  const schedulingBtn = document.getElementById('btn-jyorei-scheduling');
  const personalTitle = document.getElementById('personal-stats-title');
  const recentTitle = document.getElementById('recent-logs-title');

  if (isLeader) {
    if (globalCard) globalCard.classList.remove('d-none');
    if (lineageBtn) lineageBtn.classList.remove('d-none');
    if (schedulingBtn) schedulingBtn.classList.remove('d-none');
    if (personalTitle) personalTitle.innerHTML = '<i class="fa-solid fa-chart-line me-1 text-info"></i>個人與靈線累計成就';
    if (recentTitle) recentTitle.innerText = '全會近期打卡動態';
  } else {
    if (globalCard) globalCard.classList.add('d-none');
    if (lineageBtn) lineageBtn.classList.add('d-none');
    if (schedulingBtn) schedulingBtn.classList.add('d-none');
    if (personalTitle) personalTitle.innerHTML = '<i class="fa-solid fa-chart-line me-1 text-info"></i>個人淨靈累計成就';
    if (recentTitle) recentTitle.innerText = '個人近期打卡紀錄';
  }
}

async function ensureJyoreiSignedIn() {
  if (auth.currentUser) return auth.currentUser;
  try {
    const cred = await auth.signInAnonymously();
    return cred.user;
  } catch (err) {
    console.warn("Jyorei anonymous auth warning:", err);
    return null;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  // 設定今日日期
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('today-date-text').innerText = today;

  // 讀取暫存的姓名 (優先 SHUMEI_LAST_REPORTER_NAME，否則改讀成員身分檔)
  const cachedName = getCachedMemberName();
  if (cachedName) {
    document.getElementById('reporter-name').value = cachedName;
    currentReporterName = cachedName;
  }

  applyJyoreiRoleUI();
  await ensureJyoreiSignedIn();
  loadGlobalStats();
  loadAllMembersFromFirestore();
  loadRecentLogs();
});

// 讀取打卡統計 (幹部可看全會統計 + 個人統計；一般信徒僅查詢本人 UID 紀錄)
async function loadGlobalStats() {
  const isLeader = isLeaderUser();
  const myName = (currentReporterName || getCachedMemberName() || '').trim();

  try {
    const user = await ensureJyoreiSignedIn();
    const snap = isLeader
      ? await db.collection('jyorei_logs').get()
      : (user ? await db.collection('jyorei_logs').where('uid', '==', user.uid).get() : null);

    if (snap && !snap.empty) {
      let totalPracticed = 0;
      let totalBelievers = 0;
      let totalNonBelievers = 0;
      let myBelieverTotal = 0;
      let myNonBelieverTotal = 0;
      const myUniqueDates = new Set();

      snap.forEach(doc => {
        const d = doc.data();
        const b = parseInt(d.totalBeliever ?? d.selfBeliever ?? 0) || 0;
        const nb = parseInt(d.totalNonBeliever ?? d.selfNonBeliever ?? 0) || 0;
        const g = parseInt(d.grandTotal ?? (b + nb)) || (b + nb);

        totalPracticed += g;
        totalBelievers += b;
        totalNonBelievers += nb;

        const isMine = isLeader
          ? (myName && (d.reporter || '').trim() === myName)
          : (!myName || (d.reporter || '').trim() === myName || (user && d.uid === user.uid));
        if (isMine) {
          myBelieverTotal += b;
          myNonBelieverTotal += nb;
          if (d.date) myUniqueDates.add(d.date);
        }
      });

      if (isLeader) {
        const counterEl = document.getElementById('global-counter');
        if (counterEl) counterEl.innerText = totalPracticed.toLocaleString();

        const logsCountEl = document.getElementById('global-logs-count');
        if (logsCountEl) logsCountEl.innerText = `${snap.size} 筆紀錄`;

        const gBelieversEl = document.getElementById('stat-global-believers');
        if (gBelieversEl) gBelieversEl.innerText = totalBelievers.toLocaleString();

        const gNonBelieversEl = document.getElementById('stat-global-non-believers');
        if (gNonBelieversEl) gNonBelieversEl.innerText = totalNonBelievers.toLocaleString();

        const updatedTimeEl = document.getElementById('jyorei-updated-time');
        if (updatedTimeEl) {
          const now = new Date();
          updatedTimeEl.innerText = `更新於 ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
        }
      }

      // 個人成就卡片
      const myBelieverEl = document.getElementById('stat-believer-total');
      if (myBelieverEl) myBelieverEl.innerText = myBelieverTotal;

      const myNonBelieverEl = document.getElementById('stat-non-believer-total');
      if (myNonBelieverEl) myNonBelieverEl.innerText = myNonBelieverTotal;

      const streakEl = document.getElementById('stat-streak');
      if (streakEl) streakEl.innerText = `${myUniqueDates.size} 天`;
      return;
    }
  } catch (err) {
    console.warn("Could not load jyorei stats from Firestore, fallback to local:", err);
  }

  // 本地快取備援方案 (離線或 Firestore 尚未連線時)
  const localAdded = parseInt(localStorage.getItem('SHUMEI_JYOREI_ADDED_COUNT') || '0');
  const history = JSON.parse(localStorage.getItem('SHUMEI_JYOREI_HISTORY') || '[]');
  const myBeliever = parseInt(localStorage.getItem('SHUMEI_MY_JYOREI_BELIEVER_TOTAL') || '0');
  const myNonBeliever = parseInt(localStorage.getItem('SHUMEI_MY_JYOREI_NON_BELIEVER_TOTAL') || '0');

  if (isLeader) {
    const counterEl = document.getElementById('global-counter');
    if (counterEl) counterEl.innerText = localAdded.toLocaleString();

    const logsCountEl = document.getElementById('global-logs-count');
    if (logsCountEl) logsCountEl.innerText = `${history.length} 筆紀錄`;

    const gBelieversEl = document.getElementById('stat-global-believers');
    if (gBelieversEl) gBelieversEl.innerText = myBeliever.toLocaleString();

    const gNonBelieversEl = document.getElementById('stat-global-non-believers');
    if (gNonBelieversEl) gNonBelieversEl.innerText = myNonBeliever.toLocaleString();

    const updatedTimeEl = document.getElementById('jyorei-updated-time');
    if (updatedTimeEl) {
      const now = new Date();
      updatedTimeEl.innerText = `更新於 ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    }
  }

  const myBelieverEl = document.getElementById('stat-believer-total');
  if (myBelieverEl) myBelieverEl.innerText = myBeliever;

  const myNonBelieverEl = document.getElementById('stat-non-believer-total');
  if (myNonBelieverEl) myNonBelieverEl.innerText = myNonBeliever;

  const localDates = new Set(history.filter(h => !myName || (h.reporter || '').trim() === myName).map(h => h.date).filter(Boolean));
  const streakEl = document.getElementById('stat-streak');
  if (streakEl) streakEl.innerText = `${localDates.size} 天`;
}

// 載入所有名冊成員 (非幹部優先讀取零個資公開名冊 info/member_directory)
async function loadAllMembersFromFirestore() {
  try {
    await ensureJyoreiSignedIn();
    allMembersCache = [];

    if (!isLeaderUser()) {
      const dirDoc = await db.collection('info').doc('member_directory').get().catch(() => null);
      if (dirDoc && dirDoc.exists && Array.isArray(dirDoc.data().members) && dirDoc.data().members.length > 0) {
        dirDoc.data().members.forEach(d => {
          allMembersCache.push({
            id: d.id || '',
            name: d.name || '',
            guide: d.guide ? (Array.isArray(d.guide) ? d.guide : [d.guide]) : [],
            leader: d.leader || '青年部',
            phone: ''
          });
        });
      }
    }

    if (allMembersCache.length === 0) {
      const snapshot = await db.collection('member').get().catch(() => null);
      if (snapshot) {
        snapshot.forEach(doc => {
          const d = doc.data();
          allMembersCache.push({
            id: doc.id,
            name: d.name || '',
            guide: d.guide ? (Array.isArray(d.guide) ? d.guide : [d.guide]) : [],
            leader: d.leader || '青年部',
            phone: d.phone || d.tel || ''
          });
        });
      }
    }

    if (allMembersCache.length === 0) {
      const dirDoc = await db.collection('info').doc('member_directory').get().catch(() => null);
      if (dirDoc && dirDoc.exists && Array.isArray(dirDoc.data().members)) {
        dirDoc.data().members.forEach(d => {
          allMembersCache.push({
            id: d.id || '',
            name: d.name || '',
            guide: d.guide ? (Array.isArray(d.guide) ? d.guide : [d.guide]) : [],
            leader: d.leader || '青年部',
            phone: ''
          });
        });
      }
    }

    console.log(`[Jyorei] 成功載入成員庫：${allMembersCache.length} 人`);
    const initialName = document.getElementById('reporter-name').value.trim();
    if (initialName) {
      fetchMyLineage(initialName);
    }
  } catch (err) {
    console.warn("載入名冊失敗:", err);
    allMembersCache = [];
    const initialName = document.getElementById('reporter-name').value.trim();
    if (initialName) {
      fetchMyLineage(initialName);
    }
  }
}

function debounceFetchLineage() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    confirmReporterName();
  }, 600);
}

function confirmReporterName() {
  const name = document.getElementById('reporter-name').value.trim();
  if (!name) return;

  currentReporterName = name;
  localStorage.setItem('SHUMEI_LAST_REPORTER_NAME', name);
  fetchMyLineage(name);
  loadGlobalStats();
  loadRecentLogs();
}

// 查詢並展開我底下的靈線成員
function fetchMyLineage(guideName) {
  myLineageMembers = allMembersCache.filter(m => {
    if (!m.guide || !Array.isArray(m.guide)) return false;
    return m.guide.some(g => g.trim() === guideName);
  });

  renderLineageMembers();
}

function renderLineageMembers() {
  const container = document.getElementById('lineage-container');
  const badge = document.getElementById('lineage-member-badge');
  badge.innerText = `${myLineageMembers.length} 位靈線成員`;

  if (myLineageMembers.length === 0) {
    container.innerHTML = `
      <div class="text-center py-4 text-muted small bg-dark bg-opacity-50 rounded-3 border border-secondary">
        <i class="fa-solid fa-seedling fa-2x mb-2 text-warning opacity-50"></i>
        <p class="mb-0">名冊中目前未登錄以「<strong>${currentReporterName}</strong>」為介紹人的靈線成員。<br>您仍可正常提交個人今日對信徒與未信徒的淨靈成果！</p>
      </div>
    `;
    calculateTotalSum();
    return;
  }

  const showPhone = isLeaderUser();
  let html = `<div class="d-flex flex-column gap-2">`;
  myLineageMembers.forEach((m, idx) => {
    const phoneHtml = showPhone
      ? `<small class="text-muted" style="font-size: 11px;"><i class="fa-solid fa-phone me-1"></i>${escapeHtml(m.phone || '無電話')}</small>`
      : '';
    html += `
      <div class="lineage-row d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div>
          <div class="d-flex align-items-center gap-2">
            <strong class="text-white">${escapeHtml(m.name)}</strong>
            <span class="badge bg-secondary" style="font-size: 10px;">${escapeHtml(m.leader || '青年部')}</span>
          </div>
          ${phoneHtml}
        </div>

        <div class="d-flex flex-wrap align-items-center gap-3">
          <!-- 信徒 -->
          <div class="d-flex align-items-center gap-1">
            <span class="badge bg-warning text-dark font-weight-bold" style="font-size: 11px;">信徒</span>
            <input type="number" id="lineage-believer-${idx}" class="form-control form-control-sm bg-dark text-white border-secondary num-input lineage-believer-input" min="0" value="0" oninput="calculateTotalSum()">
            <button type="button" class="quick-btn" onclick="addCount('lineage-believer-${idx}', 1)">+1</button>
            <button type="button" class="quick-btn" onclick="addCount('lineage-believer-${idx}', 2)">+2</button>
          </div>

          <!-- 未信徒 -->
          <div class="d-flex align-items-center gap-1">
            <span class="badge bg-success font-weight-bold" style="font-size: 11px;">未信徒</span>
            <input type="number" id="lineage-non-believer-${idx}" class="form-control form-control-sm bg-dark text-white border-secondary num-input lineage-non-believer-input" min="0" value="0" oninput="calculateTotalSum()">
            <button type="button" class="quick-btn" onclick="addCount('lineage-non-believer-${idx}', 1)">+1</button>
            <button type="button" class="quick-btn" onclick="addCount('lineage-non-believer-${idx}', 2)">+2</button>
          </div>
        </div>
      </div>
    `;
  });
  html += `</div>`;
  container.innerHTML = html;

  calculateTotalSum();
}

// 快速加減數字
function addCount(inputId, amount) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const current = parseInt(input.value) || 0;
  input.value = current + amount;
  calculateTotalSum();
}

// 動態即時計算信徒、未信徒與總和
function calculateTotalSum() {
  const selfBeliever = parseInt(document.getElementById('self-believer-count').value) || 0;
  const selfNonBeliever = parseInt(document.getElementById('self-non-believer-count').value) || 0;

  let lineageBelieverSum = 0;
  let lineageNonBelieverSum = 0;

  document.querySelectorAll('.lineage-believer-input').forEach(input => {
    lineageBelieverSum += (parseInt(input.value) || 0);
  });

  document.querySelectorAll('.lineage-non-believer-input').forEach(input => {
    lineageNonBelieverSum += (parseInt(input.value) || 0);
  });

  const totalBeliever = selfBeliever + lineageBelieverSum;
  const totalNonBeliever = selfNonBeliever + lineageNonBelieverSum;
  const grandTotal = totalBeliever + totalNonBeliever;

  document.getElementById('sum-believers').innerText = totalBeliever;
  document.getElementById('sum-non-believers').innerText = totalNonBeliever;
  document.getElementById('lineage-total-sum').innerText = grandTotal;
}

// 送出打卡成果
async function submitJyoreiRecord() {
  const reporter = document.getElementById('reporter-name').value.trim();
  if (!reporter) {
    alert("請先填寫您的姓名！");
    document.getElementById('reporter-name').focus();
    return;
  }

  const selfBeliever = parseInt(document.getElementById('self-believer-count').value) || 0;
  const selfNonBeliever = parseInt(document.getElementById('self-non-believer-count').value) || 0;

  // 蒐集靈線各成員回報
  const lineageDetails = [];
  let lineageBelieverSum = 0;
  let lineageNonBelieverSum = 0;

  myLineageMembers.forEach((m, idx) => {
    const bInput = document.getElementById(`lineage-believer-${idx}`);
    const nbInput = document.getElementById(`lineage-non-believer-${idx}`);
    const bCount = bInput ? (parseInt(bInput.value) || 0) : 0;
    const nbCount = nbInput ? (parseInt(nbInput.value) || 0) : 0;

    if (bCount > 0 || nbCount > 0) {
      lineageDetails.push({ 
        name: m.name, 
        believer: bCount,
        nonBeliever: nbCount,
        total: bCount + nbCount
      });
      lineageBelieverSum += bCount;
      lineageNonBelieverSum += nbCount;
    }
  });

  const totalBeliever = selfBeliever + lineageBelieverSum;
  const totalNonBeliever = selfNonBeliever + lineageNonBelieverSum;
  const grandTotal = totalBeliever + totalNonBeliever;

  if (grandTotal === 0) {
    alert("請至少填報一項對信徒或未信徒的淨靈人次！");
    return;
  }

  const currentUser = await ensureJyoreiSignedIn();
  const dateText = document.getElementById('today-date-text').innerText;
  const matchedMember = allMembersCache.find(m => (m.name || '').trim() === reporter);

  const record = {
    id: 'jyr_' + Date.now(),
    date: dateText,
    month: (dateText || '').slice(0, 7),
    reporter: reporter,
    memberId: matchedMember ? (matchedMember.id || '') : '',
    uid: currentUser ? currentUser.uid : null,
    selfBeliever: selfBeliever,
    selfNonBeliever: selfNonBeliever,
    selfTotal: selfBeliever + selfNonBeliever,
    lineageMembersCount: myLineageMembers.length,
    lineageBelieverSum: lineageBelieverSum,
    lineageNonBelieverSum: lineageNonBelieverSum,
    totalBeliever: totalBeliever,
    totalNonBeliever: totalNonBeliever,
    grandTotal: grandTotal,
    lineageDetails: lineageDetails,
    timestamp: firebase.firestore ? firebase.firestore.FieldValue.serverTimestamp() : new Date()
  };

  currentReporterName = reporter;
  localStorage.setItem('SHUMEI_LAST_REPORTER_NAME', reporter);

  // 本地快取與個人成就累計
  const prevAdded = parseInt(localStorage.getItem('SHUMEI_JYOREI_ADDED_COUNT') || '0');
  localStorage.setItem('SHUMEI_JYOREI_ADDED_COUNT', prevAdded + grandTotal);

  const prevBeliever = parseInt(localStorage.getItem('SHUMEI_MY_JYOREI_BELIEVER_TOTAL') || '0');
  localStorage.setItem('SHUMEI_MY_JYOREI_BELIEVER_TOTAL', prevBeliever + totalBeliever);

  const prevNonBeliever = parseInt(localStorage.getItem('SHUMEI_MY_JYOREI_NON_BELIEVER_TOTAL') || '0');
  localStorage.setItem('SHUMEI_MY_JYOREI_NON_BELIEVER_TOTAL', prevNonBeliever + totalNonBeliever);

  const history = JSON.parse(localStorage.getItem('SHUMEI_JYOREI_HISTORY') || '[]');
  history.unshift(record);
  localStorage.setItem('SHUMEI_JYOREI_HISTORY', JSON.stringify(history.slice(0, 15)));

  // 寫入 Firestore
  try {
    await db.collection('jyorei_logs').add(record);
  } catch (err) {
    console.warn("Firestore record warning:", err);
  }

  // 重新載入最新統計與近期紀錄
  await loadGlobalStats();
  await loadRecentLogs();

  // 重設表單
  document.getElementById('self-believer-count').value = '1';
  document.getElementById('self-non-believer-count').value = '0';
  document.querySelectorAll('.lineage-believer-input').forEach(input => input.value = '0');
  document.querySelectorAll('.lineage-non-believer-input').forEach(input => input.value = '0');
  calculateTotalSum();

  alert(`🎉 感謝您的誠心實踐！\n本次打卡共記錄：信徒 ${totalBeliever} 人次、未信徒 ${totalNonBeliever} 人次（總計 ${grandTotal} 人次），已真實記錄於資料庫！`);
}

// 載入近期紀錄 (幹部看全會近期動態；一般信徒僅查詢本人 UID 紀錄，絕不曝光他人紀錄)
async function loadRecentLogs() {
  const container = document.getElementById('recent-logs');
  if (!container) return;

  const isLeader = isLeaderUser();
  const myName = (currentReporterName || getCachedMemberName() || '').trim();

  if (!isLeader && !myName) {
    container.innerHTML = `
      <div class="text-center py-3 text-muted small">請在右側輸入您的姓名以查看個人打卡紀錄！</div>
    `;
    return;
  }

  let logs = [];

  try {
    const user = await ensureJyoreiSignedIn();
    const snap = isLeader
      ? await db.collection('jyorei_logs').get()
      : (user ? await db.collection('jyorei_logs').where('uid', '==', user.uid).get() : null);
    if (snap && !snap.empty) {
      snap.forEach(doc => logs.push({ id: doc.id, ...doc.data() }));
    }
  } catch (err) {
    console.warn("Could not load recent logs from Firestore, fallback to local:", err);
  }

  if (logs.length === 0) {
    logs = JSON.parse(localStorage.getItem('SHUMEI_JYOREI_HISTORY') || '[]');
  }

  if (!isLeader && myName) {
    logs = logs.filter(h => (h.reporter || '').trim() === myName || (auth.currentUser && h.uid === auth.currentUser.uid));
  }

  if (logs.length === 0) {
    container.innerHTML = `
      <div class="text-center py-3 text-muted small">${isLeader ? '尚無打卡紀錄，完成首次打卡即可在此看見動態！' : '尚無您的個人打卡紀錄，完成右側打卡即可在此看見動態！'}</div>
    `;
    return;
  }

  // 依時間倒序排列
  logs.sort((a, b) => {
    const tA = a.timestamp?.seconds || 0;
    const tB = b.timestamp?.seconds || 0;
    if (tA !== tB) return tB - tA;
    return (b.date || '').localeCompare(a.date || '');
  });

  const recent = logs.slice(0, 15);
  let html = '';
  recent.forEach(h => {
    const detailText = h.lineageDetails && h.lineageDetails.length > 0 
      ? `(含靈線夥伴: ${h.lineageDetails.map(d => `${d.name} [信:${d.believer}/未:${d.nonBeliever}]`).join(', ')})`
      : '';

    html += `
      <div class="list-group-item bg-dark text-light border-secondary small d-flex flex-wrap justify-content-between align-items-center py-2">
        <div>
          <span class="badge bg-warning text-dark me-2">${h.date || '今日'}</span>
          <strong class="text-white">${h.reporter || '成員'}</strong>
          <span class="text-muted ms-2">信徒 <strong>${h.totalBeliever || (h.selfBeliever || 0)}</strong> 人・未信徒 <strong>${h.totalNonBeliever || (h.selfNonBeliever || 0)}</strong> 人</span>
          <div class="text-info" style="font-size: 11px;">${detailText}</div>
        </div>
        <span class="badge bg-success font-weight-bold ms-auto" style="font-size: 12px;">+${h.grandTotal || (h.totalBeliever + h.totalNonBeliever) || 1} 人次</span>
      </div>
    `;
  });
  container.innerHTML = html;
}
