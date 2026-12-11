// 系統設定
var System = {};

System.port = window.location.port;

let folder = window.location.href.substring(0, window.location.href.lastIndexOf("/"));

// System.webDomain = window.location.protocol + '//' + window.location.hostname + ((System.port && System.port != '') ? `:${System.port}` : '');
System.webDomain = folder;
System.libPath = '/include/js/';
System.exePath = '/include/js/page/';
System.langPath = '/include/lang/';
System.includePath = 'include';
System.IdPrefix = 'COPSYS';
// 使用者設定
var User = {};
// 這一頁畫面上的資料，讀寫資料庫 & 讀寫HD 用
var Page = {
    entryDoc: null,
    pageID: '',
    objIDs: {},
    trigUpdateCon: {},

    pageLayout: {},
    pageName: {},
    pageSetting: {},

    UserData: {},
    ProgData: {},
};
// 丟暫時用資料
var Temporary = {};

var Db;

const moduleMode = false;

function dbInit() {
    let dbInfo = {
        apiKey: "AIzaSyC9ANjmiWYdWo4q5s8mxWTF6kMDkpvRGeo",
        authDomain: "naturalagriculture-d1819.firebaseapp.com",
        projectId: "naturalagriculture-d1819",
        storageBucket: "naturalagriculture-d1819.appspot.com",
        messagingSenderId: "775198388396",
        appId: "1:775198388396:web:b875a8477f7bb2e82a2f09",
        measurementId: "G-F79EJ0SW1C"
    };
    if (window.location.hostname.includes('shumei.com.tw')) {
        jQuery.ajax({
            type: "POST",
            url: `/db.php`,
            async: false,
            error: function () {
                // Fallback to local naturalagriculture-d1819 config
            },
            success: function (data) {
                try {
                    const parsed = JSON.parse(data);
                    if (parsed && parsed.apiKey) dbInfo = parsed;
                } catch (e) {}
            }
        });
    }
    Db = firebase.initializeApp({
        apiKey: dbInfo.apiKey,
        authDomain: dbInfo.authDomain,
        projectId: dbInfo.projectId,
        storageBucket: dbInfo.storageBucket,
        messagingSenderId: dbInfo.messagingSenderId,
        appId: dbInfo.appId,
        measurementId: dbInfo.measurementId
    }, dbInfo.projectId);
}
// async function waitForFirebaseAuth() {
//     return new Promise((resolve) => {
//         Db.auth().onAuthStateChanged(function (user) {
//             if (user) {
//                 // 使用者已登入
//                 // console.log('使用者：', user);
//                 resolve(user);
//             } else {
//                 // 使用者未登入
//                 console.log('未登入');
//                 resolve(false);
//             }
//         });
//     });
// }
async function waitForFirebaseAuth() {
    const auth = Db.auth();
    // 如果已經有 user，就不要再掛 listener，直接回傳
    if (auth.currentUser) return auth.currentUser;

    return new Promise((resolve) => {
        const unsub = auth.onAuthStateChanged((user) => {
            unsub();                  // 關閉監聽，避免之後又觸發別的流程
            resolve(user || false);
        });
    });
}
async function signOutFirebase() {
    Db.auth().signOut()
        .then(() => {
            console.log("User signed out successfully.");
            // Redirect to a login page or show a message
        })
        .catch((error) => {
            console.error("Error signing out:", error);
        });
}
function loadingOverlaySwitch(on) {
    if (on) {
        if (Temporary._overlay) {
            // 已有，不再加
        } else {
            let overlay = document.createElement("div");
            overlay.id = "loading-overlay";
            overlay.style.position = "fixed";
            overlay.style.top = "0";
            overlay.style.left = "0";
            overlay.style.width = "100vw";
            overlay.style.height = "100vh";
            overlay.style.backgroundColor = "rgba(255, 255, 255, 0.7)"; // 淡色遮罩
            overlay.style.zIndex = "9999"; // 確保在最上層
            overlay.style.display = "flex";
            overlay.style.alignItems = "center";
            overlay.style.justifyContent = "center";
            overlay.style.cursor = "wait";// 插入 overlay
            document.body.appendChild(overlay);
            // 可選：加入 loading 動畫（如 spinner）
            overlay.innerHTML = '<div style="border: 5px solid #ccc; border-top: 5px solid #333; width: 40px; height: 40px; border-radius: 50%; animation: spin 1s linear infinite;"></div>';
            /* 可選：CSS 加入 loading 動畫 (在ERP.css)
            const style = document.createElement("style");
            style.innerHTML = `
            @keyframes spin {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
            }`;
            document.head.appendChild(style);
            */
            Temporary._overlay = overlay;
        }
    } else {
        // overlay.style.opacity = "0"; // 設定透明度為 0（開始淡出）
        // setTimeout(() => overlay.remove(), 300); // 300ms 後移除元素
        if (Temporary._overlay) { Temporary._overlay.remove(); }
        document.querySelectorAll('#loading-overlay').forEach(el => el.remove());
        Temporary._overlay = null;
    }
}
jQuery(document).ready(async function ($) {
    // 刪除不用檢查權限的cookie
    document.cookie = "checkpermission=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
    dbInit();
    // 攔截尚未匯入本地的分頁連結，避免跳回轉圈中的線上原站
    document.addEventListener('click', function (e) {
        const anchor = e.target.closest('a[data-unimported-url]');
        if (!anchor) return;
        e.preventDefault();
        const url = anchor.getAttribute('data-unimported-url') || '';
        const name = url.split('/').pop() || url;
        alert(`此頁面「${name}」尚未匯入本地。\n\n若要匯入：\n1. 在瀏覽器開啟 ${url} 並另存 HTML\n2. 執行：node scripts/import_dcc_page.js <存檔路徑> ${name}`);
    });

    let user = await waitForFirebaseAuth();
    if (!user) {
        user = await new Promise((resolve) => {
            const box = document.createElement('div');
            box.id = 'local-auth-overlay';
            box.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(10,15,37,0.85);display:flex;align-items:center;justify-content:center;';
            box.innerHTML = `
              <div style="background:#fff;color:#222;padding:24px;border-radius:10px;width:320px;box-shadow:0 10px 30px rgba(0,0,0,0.3);font-family:sans-serif;">
                <h5 style="margin:0 0 12px;font-weight:700;">DCC 本地端 Firebase 登入</h5>
                <p style="font-size:12px;color:#666;margin:0 0 12px;">請登入 naturalagriculture-d1819 帳號以載入資料：</p>
                <input id="local-auth-email" type="email" placeholder="Email" style="width:100%;padding:8px;margin-bottom:8px;border:1px solid #ccc;border-radius:4px;box-sizing:border-box;">
                <input id="local-auth-pass" type="password" placeholder="密碼" style="width:100%;padding:8px;margin-bottom:10px;border:1px solid #ccc;border-radius:4px;box-sizing:border-box;">
                <div id="local-auth-err" style="color:#c00;font-size:12px;margin-bottom:8px;display:none;"></div>
                <button id="local-auth-btn" style="width:100%;padding:9px;background:#0170B9;color:#fff;border:none;border-radius:4px;cursor:pointer;font-weight:600;">登入</button>
              </div>`;
            document.body.appendChild(box);
            document.getElementById('local-auth-btn').onclick = async () => {
                const email = document.getElementById('local-auth-email').value.trim();
                const pass = document.getElementById('local-auth-pass').value;
                const errEl = document.getElementById('local-auth-err');
                try {
                    const cred = await Db.auth().signInWithEmailAndPassword(email, pass);
                    box.remove();
                    resolve(cred.user);
                } catch (e) {
                    errEl.textContent = e.message;
                    errEl.style.display = 'block';
                }
            };
        });
    }
    User.uid = user ? user.uid : '';
    // console.log('user =', user);

    loadingOverlaySwitch(true);

    try {
        if (typeof window.Clusterize === 'undefined') {
            await jQuery.getScript(`${System.webDomain}/include/library/Clusterize/clusterize.min.js`).fail(function () {
                console.warn('Fail getScript: clusterize.min.js');
            });
        }

        // --------------- Initialization ---------------
        let iniFile = `${System.webDomain}${System.libPath}Initialization.js`;
        await jQuery.getScript(iniFile, function () {
        }).fail(function () {
            console.log('Fail getScript:' + iniFile);
        });
        await Initialization();

        // --------------- Next State Initial --------------- (依上一頁的不同 做不同的Initial)
        let previousPage = sessionStorage.getItem('previousPage');
        // console.log('previousPage =', previousPage);
        switch (Page.pageID) {
            case '000':
                // --------------- 
                switch (previousPage) {
                    case '000':
                        break;
                    default:
                    // 不需做個別Initial
                }
                break;
            default:
        }

        // --------------- 頁面主要執行程式---------------
        await callPage();
        console.log('>>>>>>>>>> Done >>>>>>>>>>');
    } catch (err) {
        console.error('[DCC main.js]', err);
    } finally {
        loadingOverlaySwitch(false);
    }

    async function callPage() {
        let getFiles = [
            `${System.webDomain}${System.exePath}page${Page.pageID}.js` // This Page
        ];
        for (let i = 0; i < Page.popupIds.length; i++) {
            getFiles.push(`${System.webDomain}${System.exePath}page${Page.popupIds[i]}.js`);
            // getFiles.push(`${System.webDomain}${System.exePath}funcLib${Page.popupIds[i]}.js`);
        }
        // await promiseAll(getScript, getFiles);
        const { loaded, skipped } = await loadAllScripts(getFiles);
    }
});