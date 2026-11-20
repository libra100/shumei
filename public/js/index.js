firebase.initializeApp({
  apiKey: 'AIzaSyA8KmjgG2SWv2XVTlqMcxxa2PbljlX7ueU',
  authDomain: 'shumei-2025.firebaseapp.com',
  databaseURL: 'https://shumei-2025.firebaseio.com',
  projectId: 'shumei-2025',
});
const auth = firebase.auth();
const db = firebase.firestore();

const FUNCTIONS_BASE_URL = 'https://asia-east1-shumei-2025.cloudfunctions.net';

// Enable offline persistence for Firestore
db.enablePersistence().catch((err) => {
  if (err.code == 'failed-precondition') {
    console.warn("Firestore offline persistence failed: Multiple tabs open.");
  } else if (err.code == 'unimplemented') {
    console.warn("Firestore offline persistence failed: Browser not supported.");
  }
});

let leaderPasswordModalInstance = null;
let googleCadreBindModalInstance = null;
let isHandlingGoogleBindRedirect = false;

function showLoading() {
  const loading = document.getElementById('loading');
  if (loading) loading.style.display = 'inline-block';
}

function hideLoading() {
  const loading = document.getElementById('loading');
  if (loading) loading.style.display = 'none';
}

function clearLeaderSessionFlags() {
  sessionStorage.removeItem('SHUMEI_LEADER_AUTH');
  sessionStorage.removeItem('SHUMEI_CAN_EDIT');
  sessionStorage.removeItem('SHUMEI_CADRE_NAME');
  localStorage.removeItem('SHUMEI_LEADER_AUTH');
  localStorage.removeItem('SHUMEI_USER_ROLE');
  localStorage.removeItem('SHUMEI_CAN_EDIT');
  localStorage.removeItem('SHUMEI_CADRE_NAME');
}

function setLeaderSessionFlags({ canEdit = true, cadreName = '' } = {}) {
  sessionStorage.setItem('SHUMEI_LEADER_AUTH', 'true');
  localStorage.setItem('SHUMEI_LEADER_AUTH', 'true');
  localStorage.setItem('SHUMEI_USER_ROLE', 'leader');
  sessionStorage.setItem('SHUMEI_CAN_EDIT', canEdit ? 'true' : 'false');
  localStorage.setItem('SHUMEI_CAN_EDIT', canEdit ? 'true' : 'false');
  if (cadreName) {
    sessionStorage.setItem('SHUMEI_CADRE_NAME', cadreName);
    localStorage.setItem('SHUMEI_CADRE_NAME', cadreName);
  }
}

function openLeaderPasswordModal() {
  const modalEl = document.getElementById('leaderPasswordModal');
  if (!modalEl) return;
  if (!leaderPasswordModalInstance && window.bootstrap) {
    leaderPasswordModalInstance = new bootstrap.Modal(modalEl);
  }
  
  // 重置表單狀態
  const inputEl = document.getElementById('leaderPasswordInput');
  const alertEl = document.getElementById('leaderPasswordAlert');
  const submitBtn = document.getElementById('btnSubmitLeaderPassword');
  const spinner = document.getElementById('pwdSubmitSpinner');
  const btnText = document.getElementById('pwdSubmitText');

  if (inputEl) inputEl.value = '';
  if (alertEl) {
    alertEl.classList.add('d-none');
    alertEl.innerText = '';
  }
  if (submitBtn) submitBtn.disabled = false;
  if (spinner) spinner.classList.add('d-none');
  if (btnText) btnText.innerText = '確認登入';

  if (leaderPasswordModalInstance) {
    leaderPasswordModalInstance.show();
  }
  setTimeout(() => {
    if (inputEl) inputEl.focus();
  }, 400);
}

function toggleLeaderPasswordVisibility() {
  const input = document.getElementById('leaderPasswordInput');
  const btn = document.getElementById('togglePasswordBtn');
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    if (btn) btn.innerText = '🙈';
  } else {
    input.type = 'password';
    if (btn) btn.innerText = '👁️';
  }
}

async function submitLeaderPassword(event) {
  if (event) event.preventDefault();
  const inputEl = document.getElementById('leaderPasswordInput');
  const alertEl = document.getElementById('leaderPasswordAlert');
  const submitBtn = document.getElementById('btnSubmitLeaderPassword');
  const spinner = document.getElementById('pwdSubmitSpinner');
  const btnText = document.getElementById('pwdSubmitText');

  const entered = (inputEl ? inputEl.value : '').trim();
  if (!entered) {
    if (alertEl) {
      alertEl.innerText = '請輸入幹部管理密碼';
      alertEl.classList.remove('d-none');
    }
    return;
  }

  // 進入驗證 Loading 狀態
  if (submitBtn) submitBtn.disabled = true;
  if (spinner) spinner.classList.remove('d-none');
  if (btnText) btnText.innerText = '驗證中...';
  if (alertEl) alertEl.classList.add('d-none');

  const setErrorUI = (msg) => {
    if (alertEl) {
      alertEl.innerText = msg;
      alertEl.classList.remove('d-none');
    }
    if (submitBtn) submitBtn.disabled = false;
    if (spinner) spinner.classList.add('d-none');
    if (btnText) btnText.innerText = '確認登入';
  };

  try {
    // 優先使用後端 Cloud Function 驗證並簽發具備 { cadre: true, canEdit: true } Claims 之 Custom Token
    let verifiedByServer = false;
    try {
      const resp = await fetch(`${FUNCTIONS_BASE_URL}/verifyCadrePassword`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: entered })
      });
      if (resp.status === 403) {
        const errData = await resp.json().catch(() => ({}));
        setErrorUI(errData.error || '密碼錯誤，請重新確認後再試');
        return;
      }
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.ok && data.customToken) {
          isHandlingGoogleBindRedirect = true;
          await auth.signInWithCustomToken(data.customToken);
          verifiedByServer = true;
        }
      }
    } catch (cfErr) {
      console.warn("Cloud Function 驗證連線失敗，切換至相容備援模式:", cfErr);
    }

    if (!verifiedByServer) {
      let validPass = 'shumei567sty';
      try {
        const doc = await db.collection('info').doc('set').get();
        if (doc.exists && doc.data().pass) {
          validPass = String(doc.data().pass);
        }
      } catch (fetchErr) {
        console.warn("讀取線上密碼失敗，使用預設幹部密碼驗證:", fetchErr);
      }

      if (entered !== validPass) {
        setErrorUI('密碼錯誤，請重新確認後再試');
        return;
      }

      if (!auth.currentUser) {
        await auth.signInAnonymously();
      }
    }

    setLeaderSessionFlags({ canEdit: true, cadreName: '幹部 (密碼登入)' });

    if (leaderPasswordModalInstance) {
      leaderPasswordModalInstance.hide();
    }

    showLoading();
    window.location.href = '/youth/dashboard.html';
  } catch (error) {
    isHandlingGoogleBindRedirect = false;
    console.error("幹部密碼登入發生錯誤:", error);
    setErrorUI('登入失敗: ' + (error.message || error));
  }
}

function signInWithGoogle() {
  // 安全修復：點選 Google 登入時不得預先設定任何幹部授權旗標，必須經白名單/綁定驗證後才核發
  clearLeaderSessionFlags();
  showLoading();

  const provider = new firebase.auth.GoogleAuthProvider();
  auth.signInWithPopup(provider)
    .then(() => {
      // 成功後由 onAuthStateChanged 進行白名單／幹部綁定檢查
    })
    .catch((error) => {
      console.error("Google登入失敗:", error);
      hideLoading();
      alert("登入失敗: " + error.message);
    });
}

function signInAsGuest(role) {
  showLoading();
  clearLeaderSessionFlags();
  localStorage.setItem('SHUMEI_USER_ROLE', 'member');

  auth.signInAnonymously()
    .then(() => {
      window.location.href = '/member/index.html';
    })
    .catch((error) => {
      console.error("匿名登入失敗:", error);
      hideLoading();
      alert("登入失敗: " + error.message);
    });
}

async function openGoogleCadreBindModal(user) {
  const modalEl = document.getElementById('googleCadreBindModal');
  if (!modalEl) return;
  if (!googleCadreBindModalInstance && window.bootstrap) {
    googleCadreBindModalInstance = new bootstrap.Modal(modalEl);
  }

  const emailEl = document.getElementById('bindGoogleEmailDisplay');
  const nameInput = document.getElementById('bindGoogleNameInput');
  const pwdInput = document.getElementById('bindGooglePasswordInput');
  const alertEl = document.getElementById('bindGoogleAlert');
  const submitBtn = document.getElementById('btnSubmitGoogleBind');
  const spinner = document.getElementById('bindGoogleSpinner');
  const btnText = document.getElementById('bindGoogleBtnText');

  if (emailEl) emailEl.innerText = user.email || '-';
  if (nameInput) nameInput.value = user.displayName || '';
  if (pwdInput) pwdInput.value = '';
  if (alertEl) {
    alertEl.classList.add('d-none');
    alertEl.innerText = '';
  }
  if (submitBtn) submitBtn.disabled = false;
  if (spinner) spinner.classList.add('d-none');
  if (btnText) btnText.innerText = '完成幹部綁定並登入';

  // 載入建議幹部姓名清單
  const datalist = document.getElementById('bind-cadre-names-datalist');
  if (datalist && datalist.options.length === 0) {
    try {
      const youthDoc = await db.collection('info').doc('youth').get();
      if (youthDoc.exists && Array.isArray(youthDoc.data().leader)) {
        datalist.innerHTML = youthDoc.data().leader
          .map(n => `<option value="${String(n).replace(/"/g, '&quot;')}">${n}</option>`)
          .join('');
      }
    } catch (_) {
      // ignore suggestion load failure
    }
  }

  if (googleCadreBindModalInstance) {
    googleCadreBindModalInstance.show();
  }
  setTimeout(() => {
    if (nameInput) nameInput.focus();
  }, 350);
}

async function cancelGoogleCadreBinding() {
  if (googleCadreBindModalInstance) {
    googleCadreBindModalInstance.hide();
  }
  clearLeaderSessionFlags();
  try {
    await auth.signOut();
  } catch (_) {}
  hideLoading();
}

async function switchGoogleUserToMember() {
  if (googleCadreBindModalInstance) {
    googleCadreBindModalInstance.hide();
  }
  clearLeaderSessionFlags();
  showLoading();
  try {
    await auth.signOut();
  } catch (_) {}
  signInAsGuest('member');
}

async function submitGoogleCadreBinding(event) {
  if (event) event.preventDefault();
  const user = auth.currentUser;
  if (!user || !user.email) {
    alert("請先登入您的 Google 帳號");
    return;
  }

  const nameInput = document.getElementById('bindGoogleNameInput');
  const pwdInput = document.getElementById('bindGooglePasswordInput');
  const alertEl = document.getElementById('bindGoogleAlert');
  const submitBtn = document.getElementById('btnSubmitGoogleBind');
  const spinner = document.getElementById('bindGoogleSpinner');
  const btnText = document.getElementById('bindGoogleBtnText');

  const inputName = (nameInput ? nameInput.value : '').trim();
  const password = (pwdInput ? pwdInput.value : '').trim();

  const setBindError = (msg) => {
    if (alertEl) {
      alertEl.innerText = msg;
      alertEl.classList.remove('d-none');
    }
    if (submitBtn) submitBtn.disabled = false;
    if (spinner) spinner.classList.add('d-none');
    if (btnText) btnText.innerText = '完成幹部綁定並登入';
  };

  if (!inputName || !password) {
    setBindError('請完整輸入您的姓名與幹部認證密碼');
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  if (spinner) spinner.classList.remove('d-none');
  if (btnText) btnText.innerText = '綁定中...';
  if (alertEl) alertEl.classList.add('d-none');

  try {
    let boundResult = null;
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch(`${FUNCTIONS_BASE_URL}/bindCadreGoogle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`
        },
        body: JSON.stringify({ password, name: inputName })
      });
      if (resp.status === 403 || resp.status === 400 || resp.status === 401) {
        const errData = await resp.json().catch(() => ({}));
        setBindError(errData.error || '驗證失敗，請確認密碼與帳號設定');
        return;
      }
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.ok) {
          boundResult = data;
          // 強制刷新 Token 以取得最新的 Custom Claims
          await user.getIdToken(true);
        }
      }
    } catch (cfErr) {
      console.warn("bindCadreGoogle Cloud Function 未就緒，嘗試本地備援寫入:", cfErr);
    }

    if (!boundResult) {
      // 備援寫入流程 (適用於 Functions 尚未部署時之平滑過渡)
      let validPass = 'shumei567sty';
      try {
        const setDoc = await db.collection('info').doc('set').get();
        if (setDoc.exists && setDoc.data().pass) {
          validPass = String(setDoc.data().pass);
        }
      } catch (_) {}

      if (password !== validPass) {
        setBindError('幹部認證密碼錯誤，請重新確認');
        return;
      }

      const emailLower = user.email.trim().toLowerCase();
      const [youthDoc, editorsDoc, adminsDoc] = await Promise.all([
        db.collection('info').doc('youth').get().catch(() => null),
        db.collection('info').doc('editors').get().catch(() => null),
        db.collection('info').doc('admins').get().catch(() => null)
      ]);

      const youthLeaders = (youthDoc && youthDoc.exists && Array.isArray(youthDoc.data().leader)) ? youthDoc.data().leader : [];
      const existingEditors = (editorsDoc && editorsDoc.exists) ? (editorsDoc.data() || {}) : {};
      const existingAdmins = (adminsDoc && adminsDoc.exists && Array.isArray(adminsDoc.data().emails)) ? adminsDoc.data().emails : [];
      let editorList = Array.isArray(existingEditors.editorList) ? [...existingEditors.editorList] : [...youthLeaders];
      const editorsMap = { ...(existingEditors.editors || {}) };
      const emailToName = { ...(existingEditors.emailToName || {}) };

      const matchedKey = Object.keys(editorsMap).find(k => k === inputName || k.includes(inputName) || inputName.includes(k))
        || editorList.find(k => k === inputName || k.includes(inputName) || inputName.includes(k));
      const finalName = matchedKey ? (inputName.length > matchedKey.length ? inputName : matchedKey) : inputName;
      const inherited = (matchedKey && editorsMap[matchedKey]) ? editorsMap[matchedKey] : {};
      const canEdit = typeof inherited.canEdit === 'boolean' ? inherited.canEdit : Boolean(matchedKey);

      if (!editorList.includes(finalName)) editorList.push(finalName);
      editorsMap[finalName] = {
        ...inherited,
        name: finalName,
        email: emailLower,
        googleUid: user.uid,
        canEdit,
        active: true,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      emailToName[emailLower] = finalName;

      const adminSet = new Set(existingAdmins.map(e => String(e || '').trim().toLowerCase()).filter(Boolean));
      if (canEdit) adminSet.add(emailLower);

      await db.collection('info').doc('editors').set({
        editorList,
        editors: editorsMap,
        emailToName,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });

      if (canEdit) {
        await db.collection('info').doc('admins').set({
          emails: Array.from(adminSet),
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
      }

      boundResult = { ok: true, name: finalName, canEdit };
    }

    isHandlingGoogleBindRedirect = true;
    setLeaderSessionFlags({ canEdit: boundResult.canEdit, cadreName: boundResult.name });
    if (googleCadreBindModalInstance) {
      googleCadreBindModalInstance.hide();
    }
    showLoading();
    window.location.href = '/youth/dashboard.html';
  } catch (err) {
    console.error("Google 幹部綁定失敗:", err);
    setBindError('綁定失敗：' + (err.message || '無寫入權限，請聯絡管理員於幹部名單預填您的 Email。'));
  }
}

// 監聽登入狀態，如果已經登入且經過完整驗證，自動導向對應頁面
auth.onAuthStateChanged(async (user) => {
  if (!user || isHandlingGoogleBindRedirect) return;

  const uid = user.uid || '';
  const isLeaderFlag = sessionStorage.getItem('SHUMEI_LEADER_AUTH') === 'true' ||
                       localStorage.getItem('SHUMEI_LEADER_AUTH') === 'true' ||
                       localStorage.getItem('SHUMEI_USER_ROLE') === 'leader';

  // 1. 匿名使用者或密碼登入核發之 Custom Token (`cadre_pwd_*`)
  if (user.isAnonymous || (!user.email && uid.startsWith('cadre_pwd_'))) {
    if (isLeaderFlag) {
      showLoading();
      window.location.href = '/youth/dashboard.html';
    }
    return;
  }

  // 農法工作人員 Custom Token 不參與青年入口自動導向
  if (!user.email && uid.startsWith('farm_staff_')) {
    return;
  }

  // 2. Google 登入使用者：驗證是否在管理員／幹部白名單中
  if (user.email) {
    showLoading();
    const emailLower = user.email.trim().toLowerCase();

    try {
      let claims = {};
      try {
        const tokenRes = await user.getIdTokenResult();
        claims = tokenRes.claims || {};
      } catch (_) {}

      const [adminsDoc, editorsDoc] = await Promise.all([
        db.collection('info').doc('admins').get().catch(() => null),
        db.collection('info').doc('editors').get().catch(() => null)
      ]);

      const adminsEmails = (adminsDoc && adminsDoc.exists && Array.isArray(adminsDoc.data().emails))
        ? adminsDoc.data().emails.map(e => String(e || '').trim().toLowerCase())
        : [];
      const inAdmins = adminsEmails.includes(emailLower);

      const editorsData = (editorsDoc && editorsDoc.exists) ? (editorsDoc.data() || {}) : {};
      const editorsMap = editorsData.editors || {};
      const emailToName = editorsData.emailToName || {};

      let matchedEditorName = emailToName[emailLower] || '';
      let matchedEditorRec = matchedEditorName ? editorsMap[matchedEditorName] : null;
      if (!matchedEditorRec) {
        for (const [k, rec] of Object.entries(editorsMap)) {
          if (rec && String(rec.email || '').trim().toLowerCase() === emailLower) {
            matchedEditorName = rec.name || k;
            matchedEditorRec = rec;
            break;
          }
        }
      }

      const isActiveEditor = Boolean(matchedEditorRec && matchedEditorRec.active !== false);
      const isDisabledEditor = Boolean(matchedEditorRec && matchedEditorRec.active === false);

      if ((inAdmins || isActiveEditor || claims.cadre === true) && !isDisabledEditor) {
        const canEdit = Boolean(
          inAdmins ||
          (matchedEditorRec && matchedEditorRec.canEdit === true) ||
          claims.canEdit === true
        );
        setLeaderSessionFlags({
          canEdit,
          cadreName: matchedEditorName || user.displayName || user.email
        });
        window.location.href = '/youth/dashboard.html';
        return;
      }

      // 尚未綁定幹部（或已被停用）：清除幹部旗標並彈出首次綁定對話框
      clearLeaderSessionFlags();
      hideLoading();
      openGoogleCadreBindModal(user);
    } catch (err) {
      console.error("驗證 Google 幹部資格時發生錯誤:", err);
      clearLeaderSessionFlags();
      hideLoading();
      openGoogleCadreBindModal(user);
    }
  }
});
