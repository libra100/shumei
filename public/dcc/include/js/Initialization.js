async function Initialization() {

    { // 檢查網路連線狀態
        // 初始連線狀態
        if (navigator.onLine) {
            consoleLog('網路已連線');
        } else {
            consoleLog('網路已斷線');
        }
        // 偵測網路重新連線事件
        window.addEventListener('online', () => {
            consoleLog('網路已重新連線');
        });
        // 偵測網路斷線事件
        window.addEventListener('offline', () => {
            consoleLog('網路已斷線');
        });
        function consoleLog(text) {
            console.log(`%c ${text} `, `background: #013220; color: yellow; line-height: 20px;`);
        }
    }
    { // Check Page Type
        if (document.body.classList.contains('isWebApp')) {
            Page.isWebApp = true;
        }
    }
    { // Get Page ID
        let bodyClassList = document.querySelector('body').classList;
        // console.log('bodyClassList =', bodyClassList);
        for (let i = 0; i < bodyClassList.length; i++) {
            if (bodyClassList[i].includes('page-id-') || bodyClassList[i].includes('postid-')) {
                Page.pageID = bodyClassList[i].split('-').pop();
            }
            if (bodyClassList.contains('single-elementor_library')) { // Popup/Template Editor用
                Page.specific = 'Template';
            }
        }
        if (Page.isWebApp) { // 串ColumnID
            Page.pageID = document.head.getAttribute('pageId');
        }
    }

    // 不快取，確保拿到最新版本號
    const res = await fetch(`${System.webDomain}${System.libPath}version.json?ts=` + Date.now(), { cache: 'no-store' });
    const { version } = await res.json();
    console.log('version =', version);
    { // ------------------------------ Load JS Library
        let getFiles = [
            `${System.webDomain}${System.libPath}GeneralLib${version ? `.${version}` : ''}.js`,
            `${System.webDomain}${System.libPath}TableProc${version ? `.${version}` : ''}.js`,
            // `${System.webDomain}${System.libPath}TableProcSpecific.js`,
            `${System.webDomain}${System.libPath}UserInput${version ? `.${version}` : ''}.js`,
            `${System.webDomain}${System.libPath}RegisterTransfer${version ? `.${version}` : ''}.js`,
            `${System.webDomain}${System.libPath}dynamicObject${version ? `.${version}` : ''}.js`,
            `${System.webDomain}${System.exePath}funcLib${Page.pageID}${version ? `.${version}` : ''}.js`,
            // `https://www.gstatic.com/firebasejs/8.10.1/firebase-functions.js`,

            // `${System.webDomain}/${System.includePath}/library/table/dataTables.fixedColumns.min.js`, // 凍結Column Library
        ];

        // let getFilesPromise = [];
        // for (let i = 0; i < getFiles.length; i++) {
        //     getFilesPromise[i] = new Promise((resolve) => {
        //         resolve(getScript(getFiles[i]));
        //     });
        // }
        // // 啟動平行處理
        // await Promise.all(getFilesPromise);

        const { loaded, skipped } = await loadAllScripts(getFiles);
    }


    User.currUserID = User.uid; // currUserID為主要使用的Key
    // if (!User.currUserID) User.currUserID = null; // 避免非登入系統autoSaveEditor undefined
    if (!User.currUserID) {
        let anonymousUserInfo = localStorage.getItem('anonymousUserInfo');
        if (anonymousUserInfo) {
	        userInfo = JSON.parse(anonymousUserInfo);
	        User.currUserID = userInfo.docId;
	        User.Name = userInfo.Name;
    	}
    }
    { // ------------------------------ Read Configuration
        let pageLayoutPath = `/Page/Page/PageLayout/${Page.pageID}`;
        // if (Page.pageID == '62741') { pageLayoutPath = `/Test/Test/PageLayout/${Page.pageID}`; }
        if (develop.isEditor) {
            pageLayoutPath = `/PageLayout/${Page.pageID}`;
        }

        let allConf = [
            // { // 使用者權限
            //     variable: 'User.Permission',
            //     dbPath: `/HRManag/${User.currUserID}/Permission/Permission`,
            // },
            // { // 個人設定
            //     variable: 'User.UserConfig',
            //     dbPath: `/HRManag/${User.currUserID}/UserConfig/UserConfig`,
            // },
            { // 個人資訊
                variable: 'User.UserInfo',
                dbPath: `/User/${User.currUserID}`,
            },
            { // System Config
                variable: 'System.systemConfig',
                dbPath: `/System/System`,
            },
            { // 系統參數
                variable: 'System.parameters',
                dbPath: '/System/Parameters',
            },
            { // Page Layout Tree
                variable: 'Page.pageLayout',
                dbPath: pageLayoutPath,
            },
            { // Page Setting
                variable: 'Page.pageSetting',
                dbPath: `/Page/Page/PageSetting/${Page.pageID}`,
            },
            { // Page Name Table
                variable: 'Page.pageName',
                dbPath: '/Page/Page/PageName/PageName',
            },
            { // 
                variable: 'Page.pagePath',
                dbPath: `/Page/Page/PagePath/${Page.pageID}`,
            }
        ];

        let confData = {};
        let allDbPath = [];
        for (let i = 0; i < allConf.length; i++) {
            allDbPath.push(allConf[i].dbPath);
        }
        await promiseAll(readConf, allDbPath);

        for (let i = 0; i < allDbPath.length; i++) {
            let dbPath = allDbPath[i];
            let variable;
            for (let j = 0; j < allConf.length; j++) {
                if (allConf[j].dbPath == dbPath) {
                    variable = allConf[j].variable;
                    break;
                }
            }
            assignRamVal(dbPath, variable);
        }

        // 處理RAM中 User.Name
        if (User.UserInfo.isAnonymous) { // 匿名登入
            if (!User.UserInfo.Name) {
                if (false) { // -#- 之後依流程定義
                    // Popup 填寫
                    triggerPopup(62859);
                }
            }
        } else if (User.UserInfo.Name) {
            User.Name = User.UserInfo.Name;
        } else {
            User.Name = 'Guest';
        }
        if (!User.currUserID) {
	        User.currUserID = 'XXX';
	    }

        // Display User Name on Top Right
        let userNameEle = document.querySelector('#COPSYS_System-System_DisplayUserName');
        if (userNameEle && userNameEle.querySelector('span.elementor-button-text')) {
            userNameEle.querySelector('span.elementor-button-text').textContent = User.Name;
        } else if (userNameEle && userNameEle.querySelector('span')) {
            userNameEle.querySelector('span').textContent = User.Name;
        }
        // JSON.parse : Page.pageLayout.data
        try {
            Page.pageLayout.data = JSON.parse(Page.pageLayout.data);
        } catch (e) {
            Page.pageLayout.data = [];
        }
        // 
        if (Page.pagePath.pagePath) {
            Page.pagePath = Page.pagePath.pagePath;
        } else {
            Page.pagePath = [];
        }

        async function readConf(dbPath) {
            confData[dbPath] = await DBreadDocFromPath(dbPath);
        }
        function assignRamVal(dbPath, variable) {
            let readData = confData[dbPath];
            // console.log(dbPath, ':', readData);
            let var_split = variable.split('.');
            // console.log('var_split =', var_split);
            let entry = window[var_split[0]];
            for (let i = 1; i < var_split.length; i++) {
                let key = var_split[i];
                if (i == (var_split.length - 1)) {
                    entry[key] = readData; // 資料存入
                } else {
                    if (key in entry) {
                    } else {
                        entry[key] = {}; // 路徑不存在,建立entry
                    }
                    entry = entry[key]; // 更新entry
                }
            }
        }
    }
    if (false) { // ------------------------------ Append Popup
        Page.popupIds = [];
        if (develop.isEditor) {
            { // 用這招Component會拉不進去，因為要編輯的Popup是Append上去的
                // await wa_appendPopupProc(2528); // Message
                // await wa_appendPopupProc(develop.dicPopupId);
                // if (LayoutEditor.nowEditing == 'popup') {
                //     // 上面動作會導致要編輯的Popup不見，重新trigger
                //     await triggerPopup(Page.pageID);
                // }
            }
            if (LayoutEditor.nowEditing == 'popup') {
            } else {
                await wa_appendPopupProc(2528); // Message
                await wa_appendPopupProc(develop.dicPopupId);
            }
        } else if (Page.specific == 'Template') {
            // 不用Append?
        } else {
            { // 用DB裡的 Page.pageLayout.pagePopupId
                let allPopup = Page.pageLayout.pagePopupId;
                if (allPopup) uniquePush(Page.popupIds, allPopup);
            }
        }
    }
    { // fix_bug ------------------------------ Append Popup
        Page.popupIds = [];
        { // 用DB裡的 Page.pageLayout.pagePopupId
            let allPopup = Page.pageLayout.pagePopupId;
            if (allPopup) uniquePush(Page.popupIds, allPopup);
        }
        { // Initial時用HTML找
            let allA = document.getElementsByTagName('A');
            for (let i = 0; i < allA.length; i++) {
                let href = allA[i].getAttribute('href');
                let popupId = decodeHrefPopupId(href);
                if (popupId) {
                    uniquePush(Page.popupIds, popupId);
                }
            }
            let generalPopup = ['2528', '21333', '31438', '50166', '58126'];
            uniquePush(Page.popupIds, generalPopup);

        }
        for (let i = 0; i < Page.popupIds.length; i++) {
            await wa_appendPopupProc(Page.popupIds[i]);
        }
        async function wa_appendPopupProc(popupId, win, doc, pageData) {
            let isWpPreview = false;
            if (!win) { win = window; }
            if (!doc) { doc = document; isWpPreview = true; }
            if (!pageData) { pageData = Page.pageLayout.data; }
            // console.log('popupId =', popupId);
            // --- Trigger Popup
            if (typeof popupId == 'string' || typeof popupId == 'number') {
                // elementorProFrontend.modules.popup.showPopup({ id: popupId });
                try {
                    win.elementorProFrontend.modules.popup.showPopup({ id: popupId });
                    if (!isWpPreview) await delayMs(500);
                } catch (e) {
                    console.warn(`appendPopupProc failed, popupId : ${popupId}`);
                    return;
                }
            } else { // input is DOM element <a>
                popupId.click();
            }

            // --- 找到所有HTML上Popup
            let allPopup = doc.querySelectorAll('.elementor-popup-modal');
            let popup;
            // --- 找到正在顯示的Popup
            for (let j = 0; j < allPopup.length; j++) {
                let style = allPopup[j].getAttribute('style');
                if (!style.includes('display: none')) {
                    popup = allPopup[j];
                    break;
                }
            }
            if (popup) {
                // --- append 新畫面、移除內建畫面
                let content = popup.querySelector('.dialog-widget-content');
                let message = popup.querySelector('.dialog-message');
                message.remove();
                let copyMessage = message.cloneNode(true);
                copyMessage.classList.add('newAppend');
                copyMessage.classList.add('mem-popup');
                copyMessage.setAttribute('id', `popupWindow-${popupId}`)
                // ----- Popup Type
                let popupType;
                for (let i = 0; i < pageData.length; i++) {
                    if (pageData[i]._fromPopup == popupId) {
                        popupType = pageData[i]._popupType; // 這個要不要跟link裡的pageType整合??
                        break;
                    }
                }
                // console.log('popupId =', popupId);
                // console.log('popupType =', popupType);
                if (popupType) { copyMessage.setAttribute('popupType', popupType); }
                content.appendChild(copyMessage);
                // --- 調整Label Width
                if (isWpPreview) FormFieldLabelWidthDOM(`#elementor-popup-modal-${popupId} `);
                // --- 啟用Tab功能
                if (isWpPreview) enablePopupTabSwitch(popup);
                // --- 關閉Popup
                popup.setAttribute('style', 'display: none');
            }
            function enablePopupTabSwitch(popup) {
                let tabTitle = popup.querySelectorAll('.elementor-tab-title');
                for (let i = 0; i < tabTitle.length; i++) {
                    jQuery(tabTitle[i]).click(async function (event) {
                        for (let j = 0; j < tabTitle.length; j++) {
                            if (j == i) {
                                tabTitle[j].classList.add('elementor-active');
                                tabTitle[j].setAttribute('aria-selected', true);
                                tabTitle[j].setAttribute('tabindex', '0');
                            } else {
                                tabTitle[j].classList.remove('elementor-active');
                                tabTitle[j].setAttribute('aria-selected', false);
                                tabTitle[j].setAttribute('tabindex', '-1');
                            }
                        }
                    });
                }
            }
        }
        function decodeHrefPopupId(href) { // 從連結取得Popup ID，不是Popup則return null
            let popupId = null;
            if (href && href.includes('action%3Dpopup')) { // 是Popup
                // decode URI
                let decodedURI = decodeURIComponent(href);
                let base64Settings = decodedURI.split('settings=')[1];
                // Base64 Decoding
                let settingsStr = atob(base64Settings);
                let settings = JSON.parse(settingsStr);
                if (settings.id) {
                    popupId = settings.id;
                }
            }
            return popupId;
        }
    }
    {
        let popups = document.querySelectorAll('div[elementorTypeIsPopup]');
        for (const popup of popups) {
            let popupId = popup.getAttribute('elementorTypeIsPopup');
            popup.className = `elementor elementor-${popupId} elementor-location-popup`;
            popup.setAttribute('data-elementor-type', 'popup');
        }
    }
    popupWindowProcessing();
    { // ------------------------------ Get Popup FuncLib
        let getFiles = [];
        for (let i = 0; i < Page.popupIds.length; i++) {
            getFiles.push(`${System.webDomain}${System.exePath}funcLib${Page.popupIds[i]}.js`);
        }
        // getFiles.push(`${System.webDomain}${System.libPath}TableProcSpecific.js`); // fix_bug
        // await promiseAll(getScript, getFiles);

        const { loaded, skipped } = await loadAllScripts(getFiles);
    }
    let objIdList = getObjIdListPL(Page.pageLayout.data);
    { // ------------------------------ Initial RAM : Page.objIDs
        Page.objIDs = {};
        subFunction(Page.pageLayout.data);
        function subFunction(eles) {
            for (let i = 0; i < eles.length; i++) {
                let ele = eles[i];
                let objId = ele.id; // WP ID or COPSYS ID
                if (isValidId(objId)) {
                    // console.log('ele =', ele);
                    uniquePush(objIdList, objId);
                    if (!Page.objIDs[objId]) Page.objIDs[objId] = {};
                    if (!Page.objIDs[objId].objTypes) Page.objIDs[objId].objTypes = []; // A2O
                    if (ele._fromPopup) {
                        let popupId = ele._fromPopup;
                        if (!Page.objIDs[objId]._appearInPopup) { Page.objIDs[objId]._appearInPopup = {}; }
                        Page.objIDs[objId]._appearInPopup[popupId] = getPopupType(popupId);
                    } else {
                        Page.objIDs[objId]._appearInPage = Page.pageID;
                    }
                }
                let elements = ele.elements;
                if (elements && elements.length > 0) {
                    subFunction(elements);
                }
            }
        }
        // for (let i = 0; i < objIdList.length; i++) {
        //     let objId = objIdList[i];
        //     Page.objIDs[objId] = {};
        //     Page.objIDs[objId].objTypes = []; // A2O
        // }
        function getPopupType(popupId) {
            let popupType;
            let pageLayout = Page.pageLayout.data;
            for (let i = 0; i < pageLayout.length; i++) {
                if (pageLayout[i]._fromPopup == popupId) {
                    popupType = pageLayout[i]._popupType;
                    break;
                }
            }
            return popupType;
        }
    }
    { // ------------------------------ (A2O 之後直接用DOM上的attr:objectType) Get Object Types
        getObjType(Page.pageLayout.data);
        function getObjType(eles) {
            for (let i = 0; i < eles.length; i++) {
                // ----- Do Somthing -----
                let ele = eles[i];
                let objId = ele.id; // Wordpress ID or COPSYS ID
                if (isValidId(objId)) {
                    uniquePush(Page.objIDs[objId].objTypes, ele.widgetType);
                }
                // ----- Do Somthing -----
                let elements = eles[i].elements;
                if (elements && elements.length > 0) {
                    // flag.push(postId);
                    getObjType(elements);
                }
            }
            // flag.pop();
        }
    }
    { // ------------------------------ Read Dictionary
        await promiseAll(loadDic, objIdList);
        async function loadDic(objId) {
            Page.objIDs[objId].dictionary = await DBreadDocFromPath(`/DIC/${objId}`);
        }
    }

    { // fix_bug
        function wa_everyDomEleAddAttrObjectType(pageData, doc) { // 用PageLayout標記每個element flag
            if (!doc) { doc = document; }
            if (!pageData) { pageData = Page.pageLayout.data; }

            let flag = [];  // for query DOM element & 標記attr : inColumn
            subFunction(pageData);
            function subFunction(eles) {
                for (let i = 0; i < eles.length; i++) {
                    let ele = eles[i];
                    let id = ele.id;
                    if (ele.settings?._element_id) id = ele.settings._element_id;
                    // { // Test
                    //     if (ele.widgetType) {
                    //         logWithBG(ele.widgetType);
                    //     } else {
                    //         logWithBG(ele.elType);
                    //     }
                    //     console.log('ele =', ele);
                    // }
                    // ----- Query element
                    let thisPath = flag.concat({
                        elType: ele.elType,
                        id: id
                    });
                    for (let j = 0; j < thisPath.length; j++) {
                        if (isValidId(thisPath[j].id)) {
                            thisPath[j] = `#${thisPath[j].id}`;
                        } else {
                            thisPath[j] = `[data-id="${thisPath[j].id}"]`;
                        }
                    }
                    // console.log('thisPath =', thisPath);
                    let queryStr = thisPath.join(' ');
                    let domElement;
                    try {
                        domElement = doc.querySelector(queryStr);
                    } catch (e) {
                        continue;
                    }
                    // console.log('domElement =', domElement);
                    // ----- Add Flag
                    if (domElement) {
                        // Object Type、Field Type
                        let objectType = (ele.widgetType) ? ele.widgetType : ele.elType;
                        domElement.setAttribute('objectType', objectType);
                        if (ele.fieldType) domElement.setAttribute('fieldType', ele.fieldType);

                        // 在哪個Column裡
                        for (let j = flag.length - 1; j >= 0; j--) {
                            if (flag[j].elType == 'column') {
                                domElement.setAttribute('inColumn', flag[j].id);
                                break;
                            }
                        }

                        // elePath
                        if (ele._elePath) domElement.setAttribute('elePath', JSON.stringify(ele._elePath));

                        // Layout Flag
                        let layoutFlag = ele.layoutFlag;
                        if (layoutFlag) {
                            let keys = Object.keys(layoutFlag);
                            for (let j = 0; j < keys.length; j++) {
                                let key = keys[j];
                                if (key == 'layoutClass') {
                                    let layoutClass = layoutFlag[key] || [];
                                    for (let k = 0; k < layoutClass.length; k++) {
                                        domElement.classList.add(layoutClass[k]);
                                    }
                                } else {
                                    domElement.setAttribute(`lf-${key}`, layoutFlag[key]);
                                }
                            }
                        }
                    }

                    // ----- Loop Next
                    let elements = eles[i].elements;
                    if (elements && elements.length > 0) {
                        flag.push({
                            elType: ele.elType,
                            id: id
                        });
                        subFunction(elements);
                    }
                }
                flag.pop();
            }
        }
        // --- Assign ST-Button Object ID
        wa_assignStButtonId();
        function wa_assignStButtonId(pageData, doc) {
            if (!doc) { doc = document; }
            if (!pageData) { pageData = Page.pageLayout.data; }

            let foundStList = getAllObjects(pageData, 'title-button');
            for (let i = 0; i < foundStList.length; i++) {
                let titleObj = foundStList[i];
                let stId = titleObj.id;
                let sectionTitle = doc.getElementById(stId);
                if (sectionTitle) {
                    let buttons = sectionTitle.querySelectorAll('.p_sectionTitle_button');
                    let stBtnList = getAllObjects(titleObj.elements, 'ST-Button');
                    for (let j = 0; j < buttons.length; j++) {
                        // let iconName = buttons[j].querySelector('i').getAttribute('class');
                        // iconName = iconName.replaceAll(' ', '');
                        // iconName = iconName.replaceAll('-', '');
                        // buttons[j].setAttribute('id', `${stId}${iconName}`);

                        // New - 已在Parser給好ID
                        if (stBtnList[j] && stBtnList[j].id) {
                            buttons[j].setAttribute('id', stBtnList[j].id);
                        }
                    }
                    let subTitleList = getAllObjects(titleObj.elements, 'SectionTitle-SubTitle');
                    let subTitles = sectionTitle.querySelectorAll('.p_sectionTitle_subText');
                    for (let j = 0; j < subTitles.length; j++) {
                        if (subTitleList[j] && subTitleList[j].id) {
                            subTitles[j].setAttribute('id', subTitleList[j].id);
                        }
                    }
                }
            }
        }
    }


    let allFormField, allButtons, allTables;
    { // ------------------------------ Window Initial (Popup Layout也會處理到)
        // --- Set Language // 設定語言
        if (develop.isEditor || develop.dev) { // 編輯器、WP Preview時不用載入語言包
            System.langCode = 'zhTW';
        } else {
            // 用哪個語言? User選擇 or 瀏覽器設定
            const savedLanguage = localStorage.getItem('preferredLanguage');
            // 檢查 localStorage 是否有使用者的語言選擇
            let lang = savedLanguage ? savedLanguage : (navigator.language || 'en');
            lang = lang.startsWith('zh') ? 'zhTW' : savedLanguage;
            System.langCode = lang;

            let lenSelectId = 'COPSYS_System-System_SwitchLanguage';
            let select = document.querySelector(`#${lenSelectId} select`);
            if (select) { select.value = lang; }

            // Menu
            await setMenuLanguage(lang);
            // Page
            const translations = await loadLanguage(`${lang}_${Page.pageID}`);
            // console.log('translations =', translations);
            if (translations) { setLanguage(translations); }

            async function loadLanguage(packageName) { // 載入語言包
                try {
                    const response = await fetch(`${System.webDomain}${System.langPath}${packageName}.json`);
                    const translations = await response.json();
                    return translations;
                } catch (e) {
                    return null;
                }
            }
            async function setMenuLanguage(lang) { // 更新 UI 文字
                let menu = document.querySelector('.custom-vertical-nav');
                const translations = await loadLanguage(`${lang}_menu`);
                // console.log('menu translations =', translations);
                if (menu && translations) {
                    let allLi = menu.querySelectorAll('li');
                    for (let i = 0; i < allLi.length; i++) {
                        let li = allLi[i];
                        let a = li.querySelector('a');
                        let oriText = a.textContent;
                        let newText = translations[oriText];
                        a.textContent = newText;
                    }
                    let allButton = menu.querySelectorAll('div[data-widget_type="button.default"]');
                    for (let i = 0; i < allButton.length; i++) {
                        let button = allButton[i];
                        let span = button.querySelector('span.elementor-button-text');
                        let oriText = span.textContent;
                        let newText = translations[oriText];
                        span.textContent = newText;
                    }
                }
            }
            function setLanguage(translations) {
                let allObjId = Object.keys(translations);
                for (let i = 0; i < allObjId.length; i++) {
                    let objId = allObjId[i];
                    let ele = document.getElementById(objId);
                    if (!ele) { continue; }
                    if (ele.getAttribute('role') == 'tab') {
                        let allLayoutText = Object.keys(translations[objId]);
                        for (let j = 0; j < allLayoutText.length; j++) {
                            let layoutText = allLayoutText[j];
                            let lanText = translations[objId][layoutText];
                            let textContainer = ele.querySelector('.tab-button-title');
                            textContainer.textContent = lanText;
                        }
                    } else {
                        let outter = ele.outerHTML;
                        let allLayoutText = Object.keys(translations[objId]);
                        for (let j = 0; j < allLayoutText.length; j++) {
                            let layoutText = allLayoutText[j];
                            let lanText = translations[objId][layoutText];
                            outter = outter.replaceAll(layoutText, lanText);
                        }
                        ele.outerHTML = outter;
                    }
                }
            }
            function setLanguageOld(translations) { // 更新 UI 文字
                // ----- Page
                let allObjs = getAllObjects(Page.pageLayout.data, 'widget');
                for (let i = 0; i < allObjs.length; i++) {
                    let obj = allObjs[i];
                    let objId = obj.id;
                    let displayText = translations[objId];
                    if (!displayText) { continue; }
                    let ele = document.querySelector(`#${objId}`);
                    let textContainer;
                    switch (obj.widgetType) {
                        case 'Form Field':
                            textContainer = ele.querySelector('label.elementor-field-label');
                            textContainer.childNodes[0].nodeValue = displayText;
                            break;
                        case 'title-button':
                            textContainer = ele.querySelector('span.p_sectionTitle_text');
                            textContainer.textContent = displayText;
                            break;
                        case 'CTM Button': // -#-
                            break;
                        case 'button':
                            textContainer = ele.querySelector('span.elementor-button-text');
                            textContainer.textContent = displayText;
                            break;
                        case 'Table Header':
                            textContainer = document.querySelectorAll(`#${objId}`); // 凍結Header & 隱藏Header
                            for (let i = 0; i < textContainer.length; i++) {
                                textContainer[i].textContent = displayText;
                            }
                            break;
                        case 'heading':
                            textContainer = ele.querySelector('.elementor-heading-title');
                            textContainer.textContent = displayText;
                            break;
                        case 'Tab Button':
                            textContainer = ele.querySelector('.tab-button-title');
                            textContainer.textContent = displayText;
                            break;
                        default:
                    }
                }
            }
            jQuery('#COPSYS_System-System_SwitchLanguage select').change(async function (event) {
                const selectedLanguage = event.target.value;
                console.log('selectedLanguage =', selectedLanguage);
                /* 切換時及時改變字
                // Menu
                await setMenuLanguage(selectedLanguage);
                // Page
                const translations = await loadLanguage(`${selectedLanguage}_${Page.pageID}`);
                if (translations) {
                    setLanguage(translations); // 改Language
                    // 儲存使用者選擇的語言
                    localStorage.setItem('preferredLanguage', selectedLanguage);
                } else {
                    localStorage.setItem('preferredLanguage', 'zhTW');
                }
                */
                localStorage.setItem('preferredLanguage', selectedLanguage);
                window.location.reload();
            });
        }
        if (Page.pageID == '38385') { // --- 依據資料動態新增Tab
            let templateId = 'COPSYS_ProjeManag-ProjeManag-SeedExchaMeeti-ZZZ-DoExecu-DoExecu_tabBtnSubstitution';
            await dyObjDuplicateTab(templateId);
            removeTemplateLayout(templateId); // 刪除Template Layout
            updateTabIndex();
        }
        { // --- 重新取得Object ID List (因為畫面上多了動態產生的Object)
            objIdList = getObjIdListPL(Page.pageLayout.data);
            // console.log('objIdList =', objIdList);
        }
        { // ( 取得allFormField, allButtons, allTables供後續使用 )
            allFormField = getAllObjects(Page.pageLayout.data, 'Form Field');
            allButtons = getAllObjects(Page.pageLayout.data, 'button');
            allTables = getAllObjects(Page.pageLayout.data, 'Table');
        }

        // ---------- Component
        // TF35
        if (Page.pageID != '62452') { // 所有accordion預設全收
            jQuery('.elementor-accordion .elementor-tab-title').removeClass('elementor-active');
            jQuery('.elementor-accordion .elementor-tab-content').hide();
        }
        { // --- Calendar 顯示農曆、節氣
            let allObj = getAllObjects(Page.pageLayout.data, 'calendar');
            for (let i = 0; i < allObj.length; i++) {
                let obj = allObj[i];
                let objId = obj.id;
                if (isValidId(objId)) {
                    const calendarEle = document.getElementById(objId);
                    let options = calendarEle.calendarOptions;
                    if (options.lunar) { calendarDisplayOtherCalendar(objId, 'lunar'); }
                    if (options.terms) { calendarDisplayOtherCalendar(objId, 'terms'); }
                }
            }
        }
        { // --- 修復 Elementor Sticky Bug ( Page Title / Header ) 
            // ---------- Create a Custom Event
            const deviceModeEvent = new CustomEvent('deviceModeEvent', {
                detail: {
                    message: 'Message from Device Mode Event',
                    deviceMode: null
                }
            });

            let deviceMode = null;
            // ---------- Listen for changes to a class
            const targetNode = document.querySelector('body');
            // Create observer instance
            const observer = new MutationObserver((mutationsList, observer) => {
                for (let mutation of mutationsList) {
                    if (mutation.type === 'attributes' && mutation.attributeName === 'data-elementor-device-mode') {
                        // Attribute has changed
                        const newValue = mutation.target.getAttribute('data-elementor-device-mode');
                        if (newValue != deviceMode) {
                            // console.log(`Attribute changed to ${newValue}`);
                            deviceMode = newValue;
                            deviceModeEvent.detail.deviceMode = newValue;
                            document.dispatchEvent(deviceModeEvent);
                        }
                    }
                }
            });
            // Configure and start observer
            const config = { attributes: true, attributeFilter: ['data-elementor-device-mode'] };
            observer.observe(targetNode, config);

            document.addEventListener('deviceModeEvent', (event) => {
                // console.log(deviceModeEvent.detail.deviceMode);
                switch (deviceModeEvent.detail.deviceMode) {
                    case 'widescreen':
                        let systemHeader = document.querySelector('body section#system-header');
                        if (systemHeader) {
                            // clone node
                            let hiddenHeader = systemHeader.cloneNode(true);
                            // set class
                            systemHeader.classList.add('elementor-sticky');
                            systemHeader.classList.add('elementor-sticky--active');
                            systemHeader.classList.add('elementor-sticky__spacer');
                            systemHeader.style.position = 'fixed';
                            systemHeader.style.width = '100%';

                            hiddenHeader.classList.add('elementor-sticky');
                            hiddenHeader.classList.add('elementor-sticky--active');
                            hiddenHeader.classList.add('elementor-section--handles-inside');
                            hiddenHeader.style.visibility = 'hidden';
                            // insert node
                            let parent = systemHeader.parentNode;
                            parent.appendChild(hiddenHeader);
                        }
                        break;
                    case 'tablet':
                    case 'mobile':
                        break;
                    default:
                    // console.log('');
                }
            });
        }
        { // --- 隱藏 Form Success Message，Add Message Listener
            let allForm = document.getElementsByTagName('form');
            for (let i = 0; i < allForm.length; i++) {
                const observer = new MutationObserver((mutationsList, observer) => {
                    for (let mutation of mutationsList) {
                        if (mutation.type === "childList" && mutation.addedNodes.length > 0) {
                            // console.log("New child element added");
                            // Perform actions when a new child element is added
                            // console.log('addedNodes =', mutation.addedNodes);
                            for (let j = 0; j < mutation.addedNodes.length; j++) {
                                let newNode = mutation.addedNodes[j];
                                let newNodeClass = newNode.getAttribute('class');
                                if (newNodeClass.includes('elementor-message-success')) {
                                    newNode.remove();
                                }
                            }

                            // Stop observing once a new child element is added
                            // observer.disconnect();
                        }
                    }
                });
                observer.observe(allForm[i], { childList: true });
            }
        }
        { // --- imageUploader fileInput Listen
            let allObjs = getAllObjects(Page.pageLayout.data, 'imageUploader');
            for (const obj of allObjs) {
                const id = obj.id;
                if (!isValidId(id)) continue;

                const fileInput = document.querySelector(`#${id} #fileInput`);
                fileInput.addEventListener('change', e => {
                    const f = e.target.files?.[0];
                    if (f) loadFile(id, f);
                });
            }
            function loadFile(objId, file) {
                if (!file) return;
                let current = { file: null, url: null, natural: { w: 0, h: 0 }, mime: '', name: '' };
                // cleanupCurrentURL();
                const url = URL.createObjectURL(file);
                current = {
                    file, url, name: file.name,
                    mime: file.type || 'image/*',
                    natural: { w: 0, h: 0 }
                };
                const iu = document.querySelector(`#${objId}`);
                const qs = s => iu.querySelector(s);
                const preview = qs('#preview');
                const meta = qs('#meta');
                const info = qs('#info');
                const btnDownloadOriginal = qs('#btnDownloadOriginal');
                const btnEdit = qs('#btnEdit');

                preview.src = url;
                preview.onload = () => {
                    current.natural = { w: preview.naturalWidth, h: preview.naturalHeight };
                    meta.textContent = `已載入：${current.name}`;
                    info.textContent = `${current.mime || 'image'} · ${current.natural.w}×${current.natural.h}`;
                    btnDownloadOriginal.disabled = false;
                    btnEdit.disabled = false;
                };
            }
            function cleanupCurrentURL() { // 圖片載入完成後釋放暫時 URL
                if (current?.url) { URL.revokeObjectURL(current.url); }
            }
        }
        { // --- Column Carousel View
            const carouselView = document.querySelectorAll('.col-carousel');
            for (const cv of carouselView) {
                colCarouselViewFuction(cv);
            }
            function colCarouselViewFuction(carousel) {
                let index = 0;
                // const carousel = document.querySelector('.col-carousel');
                const inner = document.querySelector('.col-carousel-inner');
                const slides = inner.children;
                const count = slides.length;
                const dotsContainer = carousel.querySelector('.col-carousel-dots');
                const pageLabel = carousel.querySelector('.col-carousel-page-label');

                // 取得單張寬度（100%）
                function getSlideWidth() {
                    return carousel.clientWidth;
                }

                // 更新 Carousel 位置
                function updateCarousel() {
                    inner.style.transform = `translateX(-${index * getSlideWidth()}px)`;
                    updateDots();
                    updatePageLabel();
                }

                // 建立點點
                function createDots() {
                    for (let i = 0; i < count; i++) {
                        const dot = document.createElement('span');
                        dot.innerHTML = "•"; // 小圓點
                        dot.onclick = () => {
                            index = i;
                            updateCarousel();
                        };
                        dotsContainer.appendChild(dot);
                    }
                    updateDots();
                }

                // 更新點點活躍狀態
                function updateDots() {
                    const dots = dotsContainer.children;
                    for (let i = 0; i < dots.length; i++) {
                        dots[i].classList.toggle('active', i === index);
                    }
                }
                function updatePageLabel() {
                    pageLabel.textContent = `${index + 1} / ${count}`;
                }

                // 下一張
                carousel.querySelector('.col-carousel-btn.next').onclick = () => {
                    index = (index + 1) % count;
                    updateCarousel();
                };

                // 上一張
                carousel.querySelector('.col-carousel-btn.prev').onclick = () => {
                    index = (index - 1 + count) % count;
                    updateCarousel();
                };

                // RWD、resize重新對位
                window.addEventListener('resize', updateCarousel);

                // 初始化
                createDots();
                updatePageLabel();
            }
        }
        { // --- Floating Action Button
            const fabContainer = document.querySelector('.fab-container');
            if (fabContainer) {
                const fabMainBtn = fabContainer.querySelector('.fab-main');
                if (fabMainBtn) {
                    // Toggle 展開/收合
                    fabMainBtn.addEventListener('click', () => {
                        fabContainer.classList.toggle('open');
                    });
                    // window.scrollTo({ top: 0, behavior: "smooth" }); // 捲到頂端
                }
            }
        }
        // ---------- 
        { // --- (DOM) 啟用自製Tabs切換功能
            TabSwitch();
        }
        { // --- 預設收Section // -#- 之後改到Compiler
            // --- Default Hide
            let allDefaultHideBtn = document.querySelectorAll('.p_sectionTitle_item.p_sectionTitle_button i[class="fas fa-chevron-down"]');
            for (let i = 0; i < allDefaultHideBtn.length; i++) {
                let titleId = allDefaultHideBtn[i].closest('div[data-widget_type="title-button.default"').id;
                // console.log('titleId =', titleId);
                if (!isValidId(titleId)) { continue; }
                let titleObj = PLgetObjectByObjID(titleId, 'title-button');
                let titlePath = titleObj._elePath;
                let parentColumnPath = titlePath.slice(0, -1);
                let parentColumn = PLgetObjectByPath(parentColumnPath);
                queryColumn = `div[data-id="${parentColumn.id}"]`;
                jQuery(queryColumn).children().children().hide();
                jQuery(`#${titleId}`).show();
            }
        }
        { // --- 登出按鈕
            jQuery('#COPSYS_System-System_ButtonLogout a').click(async function (event) {
                // LogOut
                await signOutFirebase();
                // 跳轉回登入頁
                let pageConf;
                jQuery.ajax({
                    type: "POST",
                    url: `/config.php`,
                    async: false,
                    data: {},
                    error: function (data) {
                        console.log("Error : " + data);
                    },
                    success: function (data) {
                        // console.log("Success : " + data);
                        pageConf = JSON.parse(data);
                        console.log(pageConf);
                    }
                });
                window.open(`/${pageConf.pageSetting.homePage}.html`, '_self');
            });
        }
        { // --- (Obsolete) 預設所有Table不合併儲存格 for DataTables
            /* 因為Initial Datatable在Load Data前做，所以不需要這個了
            for (let i = 0; i < allTables.length; i++) {
                let tableID = allTables[i].id;
                if (isValidId(tableID)) {
                    Page.objIDs[tableID].setSpan = false;
                }
            }
            */
        }
        { // --- Initial Datatable
            for (let i = 0; i < allTables.length; i++) {
                let tableId = allTables[i]['id'];
                if (!isValidId(tableId)) { continue; }
                let table = document.querySelector(`#${tableId} table[id]`);
                if (!table) { continue; }
                // console.log('tableId =', tableId);
                if (!table.classList.contains('nofix')) {
                    Page.objIDs[tableId].dataTable = initialDataTable(tableId);
                } else {
                    Page.objIDs[tableId].dataTable = null;
                }
            }

        }
        { // (判斷) --- 這個畫面是不是總表? // -#-要改為用Parser判斷? 
            for (let i = 0; i < allButtons.length; i++) {
                if (allButtons[i]._fromPopup) { continue; } // 若是Popup上的按鈕 > 不列入判斷
                let buttonId = allButtons[i].id;
                let dic = getRamDic(buttonId);
                if ((buttonId && buttonId.includes('buttonConditionalSearching')) ||
                    (dic && dic.ButtonGeneralFunction && dic.ButtonGeneralFunction.value == 'ConditionalSearching')) {
                    Page.searchBtnId = buttonId;
                    Page.isSummaryPage = true;
                    Page.specific = 'SummaryPage';
                    break;
                }
            }

            if (!Page.isSummaryPage) {
                let allStBtn = getAllObjects(Page.pageLayout.data, 'ST-Button');
                for (let i = 0; i < allStBtn.length; i++) {
                    let btn = allStBtn[i];
                    // console.log('btn =', btn);
                    if (btn.settings && btn.settings.text && btn.settings.text.includes('fa-filter')) { // fas fa-filter
                        Page.searchBtnId = btn.id;
                        Page.isSummaryPage = true;
                        Page.specific = 'SummaryPage';
                    }
                }
            }

            if (Page.isSummaryPage) {
                // console.log('isSummaryPage');
                // 若這頁的Table欄位有可編輯的 > 為'可編輯式總表'
                let isEditableSummary = false;
                for (let i = 0; i < allTables.length; i++) {
                    if (allTables[i]._fromPopup) continue;
                    let foundTableID = allTables[i]['id'];
                    let headerInfo = tableGetHeaderID(foundTableID);
                    let customType = headerInfo['CustomType'];
                    // console.log('customType =', customType);
                    for (let j = 0; j < customType.length; j++) {
                        if (customType[j] != null) {
                            isEditableSummary = true;
                            break;
                        }
                    }
                    if (isEditableSummary) {
                        Page.specific = 'EditableSummaryPage';
                        console.log('isEditableSummary');
                        break;
                    }
                }
            }
        }
        // ---------- 字典類設定 ----------
        { // --- 設定Tooltip
            for (let i = 0; i < objIdList.length; i++) {
                let objId = objIdList[i];
                let objDic = Page.objIDs[objId].dictionary;
                if (!objDic || !objDic.EnableToolTip || objDic.EnableToolTip == '否') { continue; }

                let tooltipText;
                if (objDic.EnableToolTip == '同上說明') {
                    tooltipText = objDic.description;
                } else if (objDic.EnableToolTip == '自訂') {
                    let lanSetting = objDic.tableLanguage;
                    for (let j = 0; j < lanSetting.length; j++) {
                        if (lanSetting[j].Classification == 'tooltip') { // -#- 再加語言判斷
                            tooltipText = lanSetting[j].Content;
                        }
                    }
                }

                if (tooltipText && tooltipText != '') {
                    initialTooltip(objId, tooltipText);
                }
            }
        }
        { // --- Checkbox、Radio放選項
            for (let i = 0; i < allFormField.length; i++) {
                let obj = allFormField[i];
                if (['radio', 'radiobox', 'checkbox'].includes(obj.fieldType)) {
                    let objId = obj.id;
                    // Form Field Radio、Checkbox：有設定值：清空原本拉的、選項變為設定值
                    // 沒設定值：用原本美工拉的
                    if (isValidId(objId)) {
                        iniCheckboxRadio(objId, obj.fieldType);
                    }
                }
            }
            function iniCheckboxRadio(objId, fieldType) {
                let render = false;
                switch (fieldType) {
                    case 'radio':
                    case 'radiobox':
                        fieldType = 'radio';
                        render = true;
                        break;
                    case 'checkbox':
                        render = true;
                        break;
                    default:
                    // console.log('');
                }
                let dicData = Page.objIDs[objId].dictionary;
                if (render && dicData && dicData.tableCheckboxRadioVal) {
                    // 有設定值：清空原本拉的、選項變為設定值
                    let crVal = dicData.tableCheckboxRadioVal;
                    jQuery(`#${objId} div span`).remove();
                    let options = '';
                    for (let i = 0; i < crVal.length; i++) {
                        // console.log('crVal[i] =', crVal[i]);
                        let id = `F_${objId}_${i}`;
                        // 要再加語言判斷
                        // options += `<span class="elementor-field-option"><input type="${fieldType}" value="${i}" id="${id}" name="${objId}"> <label for="${id}">${crVal[i].CRvalItem}</label></span>`;
                        let checked = (crVal[i].Default) ? 'checked' : '';
                        options += `<span class="elementor-field-option"><input type="${fieldType}" value="${crVal[i].CRvalID}" id="${id}" name="${objId}" ${checked}> <label for="${id}">${crVal[i].CRvalItem}</label></span>`;
                    }
                    jQuery(`#${objId} div`).append(options);
                }
                // 沒設定值：用原本美工拉的
            }
        }
        if (!(develop.isEditor || Page.isSummaryPage)) { // --- Add Required Mark // 廢掉'Page.isSummaryPage'
            let allObj = getAllObjects(Page.pageLayout.data, 'widget');
            for (let i = 0; i < allObj.length; i++) {
                let obj = allObj[i];
                // 搜尋條件Form、顯示搜尋結果的Object不用設定
                let layoutClass = getDataFromEntry(obj, 'layoutFlag.layoutClass');
                if (layoutClass && ['searchCondition', 'summaryResultDisplay'].some(item => layoutClass.includes(item))) continue;
                let objId = obj.id;
                if (isValidId(objId)) {
                    const disabledEl = document.querySelector(`#${objId} [disabled]`);
                    if (disabledEl) continue;
                    
                    let required = getRamDicValue(objId, 'Required');
                    if (required) {
                        if (isObject(required)) required = required.value;
                        if (required == '是' || required == 'Yes') {
                            // Append '*'
                            let requiredMark = document.querySelector(`#${objId} .requiredMark`);
                            if (!requiredMark) { // 已經有的不再加
                                addRequiredMark(objId);
                            }
                        }
                    }
                }
            }
        }
        { // --- 文件狀態 > 隱藏審核、核准按鈕
            // 全新文件 > 隱藏審核、核准
            for (let i = 0; i < allButtons.length; i++) {
                let button = allButtons[i];
                let btnId = button.id;
                if (!isValidId(btnId)) { continue; }
                let generalFunction = getRamDicValue(btnId, 'ButtonGeneralFunction.value');
                switch (generalFunction) {
                    case 'Review':
                    case 'Approve':
                        let obj = document.querySelector(`#${btnId}`);
                        if (obj) {
                            let column = obj.closest('div[data-element_type="column"]');
                            column.style.setProperty('display', 'none');
                            let container = column.parentNode;
                            container.style.setProperty('justify-content', 'center');
                        }
                        break;
                    default:
                }
            }
            // 審核中 > 隱藏送審、核准
            // 審核完 > 隱藏送審、核准
        }
        { // --- 取得這頁的DB Doc ID(Key)欄位
            let docIdField = findDocIdField();
            console.log('docIdField =', docIdField);
            Page.docIdField = docIdField;
            function findDocIdField() {
                let docIdField = null;
                // 讀字典
                for (let i = 0; i < objIdList.length; i++) {
                    let objId = objIdList[i];
                    let dicVal = getRamDicValue(objId, 'FieldGeneralFunction.value');
                    if (dicVal == 'id') {
                        docIdField = objId;
                        break;
                    }
                }
                // 字典沒有的話找PageSettings
                if (!docIdField && Page.pageSetting.Key) {
                    docIdField = Page.pageSetting.Key;
                }
                return docIdField;
            }
        }
        // ---------- 
        { // --- 調整Form Field Label寬度，同最長寬度 (要在設必填之後)
            FormFieldLabelWidthDOM('#page '); // DOM
        }
        { // (判斷) --- 是否為跳出總表做選擇的狀況
            let action = sessionStorage.getItem(Page.pageID);
            Page.isSummarySelect = (action == 'select') || window.name == 'popupSummaryPageToSelect';
        }
        { // --- 跳出總表做選擇 則 隱藏Nav
            if (Page.isSummarySelect) {
                // --- 隱藏左側Menu
                let stickyVerticalMenu = document.querySelector('#StickyVerticalMenu');
                if (stickyVerticalMenu) {
                    stickyVerticalMenu.remove();
                    // my-vertical-content
                    let content = document.querySelector('.my-vertical-content');
                    content.style.setProperty('margin-left', '0');
                    content.style.setProperty('width', '100%', 'important');
                }
                // --- -#- 刪除新增、編輯等等功能
            } else { // --- 刪除 "返回選擇的值" Button
                for (let i = 0; i < allButtons.length; i++) {
                    let buttonId = allButtons[i].id;
                    let dic = getRamDic(buttonId);
                    if (dic && dic.ButtonGeneralFunction && dic.ButtonGeneralFunction.value == 'InsertItemFromSummary') {
                        let btn = document.getElementById(buttonId);
                        if (btn) { btn.remove(); }
                    }
                }
            }
        }
        { // 總表上的Tree作為Filter用(搜尋條件)
            let allConTree = document.querySelectorAll('.searchCondition[objectType="tree"]');
            for (let i = 0; i < allConTree.length; i++) {
                let treeEle = allConTree[i];
                if (!isValidId(treeEle.id)) continue;
                jQuery(treeEle).on('nodeSelected', async function (event, node) {
                    console.log('總表上的Tree nodeSelected', node);
                    // Filter
                    let resultTableId;
                    { // (一樣) ----- 取得顯示結果用的Table
                        // 取得Layout中所有表格 > 取得目前正在顯示的表格 > 把它當結果顯示表
                        let allTableId = getAllObjects(Page.pageLayout.data, 'Table');
                        // console.log('allTableId =', allTableId);
                        resultTableId = allTableId[0].id; // 預設為第一個
                        for (let i = 0; i < allTableId.length; i++) {
                            let tableId = allTableId[i].id;
                            let element = document.getElementById(tableId);
                            let isHidden = (element.offsetParent === null);
                            if (!isHidden) {
                                resultTableId = tableId;
                                break;
                            }
                        }
                        // console.log('resultTableId =', resultTableId);
                    }
                    let conditionId = [];
                    { // ----- 用TableHeader找Serach Condition Field(因為Tree上沒這資訊)
                        let headerInfo = tableGetHeaderID(resultTableId);
                        let headerIds = headerInfo.colKeys;
                        for (let i = 0; i < headerIds.length; i++) {
                            let objId = headerIds[i];
                            // 看是不是NR欄位
                            let isNrField = getRamDicValue(objId, 'ApplyNamingRuleOptions');
                            if (isNrField) {
                                conditionId.push(objId);
                            }
                        }
                        console.log('conditionId =', conditionId);
                    }
                    let searchConditionList = [];
                    { // ----- 取得 & 整理Serach Condition
                        const treeData = treeGetFullData(treeEle.id);
                        let path = [];
                        let nodePath = structuredClone(node._elePath);
                        while (nodePath.length > 0) {
                            path.push(getTreeNodeByPath(treeData, nodePath));
                            nodePath.pop();
                        }
                        path = path.reverse();
                        // console.log('path =', path);
                        for (let i = 0; i < path.length; i++) {
                            let text = path[i].text;
                            // 
                            let srcIdDbPath = ObjIDtoDbPath(conditionId[i]);
                            let srcIdFieldName = srcIdDbPath.field;
                            srcIdFieldName = srcIdFieldName.split('-').join('.');
                            searchConditionList.push({
                                key: `${srcIdFieldName}.text`, // 因為NamingRule結構是Map，所以要加.text
                                operator: '==',
                                value: text,
                            });
                        }
                        await summarySearch(Page.searchBtnId, { searchConditionList: searchConditionList });
                    }
                });
                jQuery(treeEle).on('nodeUnselected', async function (event, node) {
                    console.log('總表上的Tree nodeUnselected', node);
                    // 還有沒有被選中的節點 > 沒有則Reset Filter
                    // Reset Filter
                    await summarySearch(Page.searchBtnId);
                });
                function getTreeNodeByPath(treeData, path) {
                    let obj = treeData;
                    for (let i = 0; i < path.length; i++) {
                        obj = obj[path[i]];
                        if (i == path.length - 1) {
                            // Last Item
                        } else {
                            obj = obj.nodes;
                        }
                    }
                    return obj;
                }
            }
        }
    }

    if (develop.thisProjCode == 'FARM') {  // fix shumei nav bug
        // 配置 observer 的選項
        const config = {
            attributes: true, // 監聽屬性變化
            attributeFilter: ['style'] // 只監聽 style 屬性
        };

        // 開始監視指定的元素
        let allSubMenu = document.querySelectorAll('ul.elementor-nav-menu--dropdown');
        // console.log('allSubMenu =', allSubMenu);
        for (let i = 0; i < allSubMenu.length; i++) {
            let targetElement = allSubMenu[i];
            // 創建一個 MutationObserver 的實例
            const observer = new MutationObserver((mutationsList) => {
                for (const mutation of mutationsList) {
                    if (mutation.type === 'attributes') {
                        const displayValue = window.getComputedStyle(targetElement).display;
                        if (displayValue === 'block') {
                            // console.log('Element display changed from none to block!');
                            // 在這裡添加你希望執行的其他操作
                            // 找closest<li>
                            let li = targetElement.closest('li');
                            // li y position
                            const elementYPosition = li.getBoundingClientRect().top;
                            // console.log('elementYPosition =', elementYPosition);
                            targetElement.style.setProperty('top', `${elementYPosition + 50}px`);
                        }
                    }
                }
            });
            observer.observe(targetElement, config);
        }
    }
    { // ------------------------------ Get Entry Doc
        let session = sessionStorage.getItem('entryDoc');
        let local = localStorage.getItem('entryDoc');
        // console.log('session =', session);
        // console.log('local =', local);

        // ----- SM ver.
        let smSession = sessionStorage.getItem('smEntryPoint');
        let smLocal = localStorage.getItem('smEntryPoint');
        if (smSession) {
            Page.smEntryPoint = JSON.parse(smSession);
        } else if (smLocal) {
            Page.smEntryPoint = JSON.parse(smLocal);
            sessionStorage.setItem('smEntryPoint', smLocal);
            localStorage.removeItem('smEntryPoint');
        } else {
            Page.smEntryPoint = null;
        }
        // console.log('smEntryPoint 0 =', Page.smEntryPoint);

        // -----
        if (session) {
            // console.log('Page.entryDoc from sessionStorage');
            Page.entryDoc = session;
        } else if (local) {
            // console.log('Page.entryDoc from localStorage');
            Page.entryDoc = local;
            sessionStorage.setItem('entryDoc', local);
            localStorage.removeItem('entryDoc');
        } else {
            Page.entryDoc = null;
        }
        // console.log('entryDoc 0 =', Page.entryDoc);

        // -----
        let sumCnt = 0;
        for (let i = 0; i < Page.pagePath.length; i++) {
            if (Page.pagePath[i].isSummary == true) {
                sumCnt++;
            }
        }
        if (Page.smEntryPoint && sumCnt <= 1) {
            Page.entryDoc = Page.smEntryPoint[Page.smEntryPoint.length - 1];
            Page.smEntryPoint = null;
            sessionStorage.removeItem('smEntryPoint');
            localStorage.removeItem('smEntryPoint');
        }

        // -----
        if (Page.isWebApp) {
            for (const objId of objIdList) {
                if (objId.includes(`${System.IdPrefix}_User-`)) {
                    Page.entryDoc = User.currUserID;
                    break;
                }
            }
        }

        // -----
        let search = window.location.search;
        if (search) {
            let params = new URLSearchParams(window.location.search);
            let searchEntry = params.get('entry');
            if (searchEntry) Page.entryDoc = searchEntry;
        }

        // -----
        if (Page.isSummaryPage) Page.entryDoc = null;

        console.log('smEntryPoint =', Page.smEntryPoint);
        console.log('entryDoc =', Page.entryDoc);
    }

    initialUserInputParameter();


    // ------------------------------ Load Data ----------
    { // 讀畫面所有欄位資料from DB、寫入畫面欄位
        Page.ProgData = {};
        Page.UserData = {};
        { // Read Data - 一次讀完全部資料 (Table Header不讀)
            // 列出要讀 & 讀的路徑不重複的ID
            let readIdList = [];
            let ramPathList = [];
            for (let i = 0; i < objIdList.length; i++) {
                let objId = objIdList[i];
                // console.log('objId =', objId);
                let objTypes = Page.objIDs[objId].objTypes;
                let onlyOnHeader = (objTypes.length == 1) && (objTypes.includes('Table Header'));
                let isNoDataObj = ['title-button', 'ST-Button', 'Tab Button', 'form', 'button'].some(item => objTypes.includes(item));
                if (!isFromDynamicObj(objId) && !onlyOnHeader && !isNoDataObj & isObjectPageDepend(objId)) {
                    let objIdDataPath = ObjIDtoDbPath(objId);
                    let ramPath = `${objIdDataPath.collection}/${objIdDataPath.document}`;
                    if (!ramPathList.includes(ramPath) && !isNrListField(objId)) {
                        readIdList.push(objId);
                        ramPathList.push(ramPath);
                    }
                }
            }
            // console.log('readIdList =', readIdList);
            // console.log('ramPathList =', ramPathList);
            let loadTemp = false;
            { // 是否有暫存的資料
                let hasTemp = false;
                for (const path of ramPathList) {
                    let tempPath;
                    if (User.currUserID) {
                        tempPath = path + '/Temporary/' + User.currUserID;
                    } else { // 不登入即可使用的情況
                        tempPath = path + '/Temporary/Anonymous';
                    }
                    let readData = await DBreadDocFromPath(tempPath);
                    if (readData && readData.Status == 'Draft') {
                        hasTemp = true;
                        break;
                    }
                }
                if (hasTemp) {
                    // Popup詢問要不要載入未完暫存的檔案
                    const popupId = 2545;
                    await generalPopup(popupId, {
                        text: '有未完暫存的資料，是否要載入？', // 從sysMsg讀?
                    });
                    let popupVal = await getPopupValueReturn(popupId);
                    // console.log('popupVal=', popupVal);
                    if (popupVal) loadTemp = true;
                }
            }
            { // 表格Map讀出
                for (let i = 0; i < allTables.length; i++) {
                    let tableId = allTables[i].id;
                    if (isValidId(tableId) && isObjectPageDepend(tableId)) {
                        let objIdDataPath = ObjIDtoDbPath(tableId);
                        let idSplit = tableId.split('_');
                        idSplit[1] = `${idSplit[1]}-${objIdDataPath.field}-${objIdDataPath.field}`;
                        readIdList.push(idSplit.join('_'));
                    }
                }
            }
            // console.log('User readIdList =', readIdList);
            // console.log('User ramPathList =', ramPathList);
            { // ----- 讀
                let mode = loadTemp ? 'loadDraft' : 'normal';
                await promiseAll(getObjDataFromDBtoRAM, readIdList, Page.UserData, { mode: mode });

                if (loadTemp) { // 改變草稿Status
                    await promiseAll(changeDraftStatus, ramPathList);
                }

                async function changeDraftStatus(path) { // 載入暫存資料後就將暫存捨棄
                    let draftPath;
                    if (User.currUserID) {
                        draftPath = `${path}/Temporary/${User.currUserID}`;
                    } else { // 不登入即可使用的情況
                        draftPath = path + '/Temporary/Anonymous';
                    }
                    let readData = await DBreadDocFromPath(draftPath);
                    if (readData && readData.Status == 'Draft')
                        await DBwriteDocToPath(draftPath, { Status: 'Obsolete' });
                }
            }

            { // 整理表格Data : Map to Array , add Filter
                // 
            }
            let progReadIdList = [];
            { // ProgData Read
                let progRamPathList = [];
                for (let i = 0; i < objIdList.length; i++) {
                    let objId = objIdList[i];
                    let dic = getRamDic(objId);
                    let whichNamingRule = dic.whichNamingRule;
                    if (whichNamingRule) {
                        uniquePush(progReadIdList, `${System.IdPrefix}_NamingRule-${whichNamingRule}-List-List_NamingRule`);
                    } else if (dic.DataSource && isValidId(dic.DataSource)) {
                        let dataSourceId = dic.DataSource;
                        let objIdDataPath = ObjIDtoDbPath(dataSourceId);
                        let ramPath = `${objIdDataPath.collection}/${objIdDataPath.document}`;
                        if (!progRamPathList.includes(ramPath)) {
                            progReadIdList.push(dataSourceId);
                            progRamPathList.push(ramPath);
                        }
                    }
                }
                // console.log('progReadIdList =', progReadIdList);
                await promiseAll(getObjDataFromDBtoRAM, progReadIdList, Page.ProgData);
            }
            if (true) { // Filter Prog Data //-#-Bug
                for (let i = 0; i < progReadIdList.length; i++) {
                    let objId = progReadIdList[i];
                    let progData = getObjDataFromRam(objId, Page.ProgData);
                    // console.log('progData =', progData);

                    if (progData && progData[0] && ('Use' in progData[0])) {
                        let newProgData = [];
                        for (const data of progData) {
                            if (data.Use) {
                                newProgData.push(data);
                            }
                        }
                        // console.log('newProgData =', newProgData);
                        moveObjDataToRam(objId, newProgData, Page.ProgData)
                    }
                }
            }
        }
        { // Set Data、NR Field Listen Change
            await ReadSetNrListData();
            // await ReadSetNrListData();
            for (let i = 0; i < objIdList.length; i++) {
                let objId = objIdList[i];
                // console.log('----- Load Data objId =', objId);
                if (!isObjectPageDepend(objId)) {
                    continue;
                }
                if (isFromDynamicObj(objId) && isFromDynamicObj(objId) == 1) { // 看ObjectID上有無關鍵字
                    // (A2O)讀動態Obj下拉選單內容、填入畫面欄位
                    await ReadSetDynamicObjectData(objId);
                } else if (isNrListField(objId)) { // 代入Naming Rule資訊的欄位
                    // 1. 用ReadSetNrListData一次讀寫全部 (在上面做了)
                    // 2. Listen這些欄位Change
                    jQuery(`#${objId}`).change(async function (event) {
                        nrFieldChangeProcess(objId);
                    });
                } else if (!isFromDynamicObj(objId)) {
                    // 讀一般欄位內容、寫入畫面欄位
                    await ReadSetObjectData(objId); // 還是要await，裡面有選單內容還沒讀
                }
            }
        }
    }

    { // ------------------------------ Window Initial - 要在"Load Data"之後做
        { // --- Display Ver. Code
            let verCodeField = document.querySelectorAll('span.display-ver-code');
            for (let i = 0; i < verCodeField.length; i++) {
                let span = verCodeField[i];
                let field = span.closest(`[id^="${System.IdPrefix}_"]`);
                if (!field) { continue; }
                let fieldId = field.id;
                let objDataPath = ObjIDtoDbPath(fieldId);
                let ramEntry = `${objDataPath.collection}/${objDataPath.document}`;
                let ramData = Page.UserData[ramEntry];
                if (ramData && ramData.autoSaveVerCode) { // Old : autoSaveVersionCode (too long)
                    span.textContent = ramData.autoSaveVerCode;
                } else {
                    span.textContent = '0.0.0'; // Default
                }
            }
        }
        if (false) { // --- 放上次的操作紀錄
            let filterRec = User.PageConfig.filter;
            let keys = (filterRec) ? Object.keys(filterRec) : [];
            // console.log('keys =', keys);
            for (let i = 0; i < keys.length; i++) {
                setValueToObj(keys, filterRec[keys[i]]);
            }
        }
        if (Page.isSummaryPage) { // --- 總表Default搜尋30筆
            await summarySearch(Page.searchBtnId);
        }
        { // --- Empty Table處理
            for (let i = 0; i < allTables.length; i++) {
                let tableId = allTables[i].id;
                if (!isValidId(tableId)) { continue; }
                try { // 因為global popup layout改變 #PPPP
                    emptyTableProc(tableId);
                } catch (e) {
                }
                // 修復 Datatables Column Width Bug
                datatablesHeaderWidthBugFix(tableId);
            }
            function datatablesHeaderWidthBugFix(tableId) {
                jQuery(`#${tableId}`).on('column-sizing.dt', function (e, settings) {
                    let cssTagName = 'tableMaxWidth';
                    tableRemoveStyleTag(tableId, cssTagName);

                    const viewportWidth = window.innerWidth;
                    const maxWidth = viewportWidth * 0.6; // 最大這麼寬
                    // find th
                    let th = document.querySelectorAll(`#${tableId} .dataTables_scrollHead th`);
                    let wrapColInd = [];
                    for (let i = 0; i < th.length; i++) {
                        let width = th[i].style.width;
                        if (width) {
                            let num = parseFloat(width);
                            if (num > maxWidth) {
                                th[i].style['min-width'] = `${maxWidth}px`;
                                let index = tableGetCellIndex(th[i]);
                                wrapColInd.push(index.column);
                            } else {
                                th[i].style['min-width'] = width;
                            }
                        }
                    }

                    // appendTableMaxWidthCss
                    let cssCode = '';
                    for (let i = 0; i < wrapColInd.length; i++) {
                        cssCode += `#${tableId} table[id] td:nth-child(${wrapColInd[i] + 1}) { white-space: break-spaces; }`;
                    }
                    tableAppendStyle(tableId, cssCode, cssTagName);
                });
            }
        }
        { // --- 文字代入
            for (let i = 0; i < objIdList.length; i++) {
                let objId = objIdList[i];
                let dicInfo = Page.objIDs[objId].dictionary;
                // COPSYS_Dictionary-ZZZ_tableTextContentSubstitution
                if (dicInfo && dicInfo.tableTextContentSubstitution && dicInfo.tableTextContentSubstitution.length > 0) {
                    // console.log(objId, '須帶入');
                    let tableData = dicInfo.tableTextContentSubstitution;
                    let ele = document.querySelector(`#${objId}`);
                    let html = ele.outerHTML;
                    for (let j = 0; j < tableData.length; j++) {
                        let data = tableData[j];
                        // Replace Text
                        let replaceId = data.csId;
                        let replaceText;
                        if (objIdList.includes(replaceId)) {
                            // 畫面上有則讀畫面的來取代
                            replaceText = getObjDataFromRam(replaceId, Page.UserData);
                            if (isObject(replaceText)) {
                                replaceText = replaceText.text;
                            }
                        } else {
                            // 畫面沒有的讀資料庫(有ZZZ則用目前entryDoc)
                            await getObjDataFromDBtoRAM(replaceId, Page.ProgData);
                            replaceText = getObjDataFromRam(replaceId, Page.ProgData);
                        }
                        // console.log('replaceText =', replaceText);
                        if (!replaceText) { // 讀不到值，Default空String
                            replaceText = '';
                        } else if (isObject(replaceText)) {
                            replaceText = replaceText.text;
                        }
                        // Replace
                        html = html.replace(data.csFlag, replaceText);
                    }
                    ele.outerHTML = html;
                }
            }
        }
        if (!Page.isSummaryPage) { // --- 代入Current Date、Current User
            for (const field of allFormField) {
                let fieldId = field.id;
                // 讀字典看是不是Current User / Current Date
                let dicInfo = getRamDic(fieldId);
                if (dicInfo && dicInfo.FieldGeneralFunction) {
                    // console.log('fieldId =', fieldId);
                    let objVal = getObjValueFromScreen(fieldId);
                    // console.log('objVal =', objVal);
                    if (isValidValue(objVal) && objVal != '') { continue; } // 已經有值了不用再帶入
                    switch (dicInfo.FieldGeneralFunction.value) {
                        case 'CurrentDate':
                            // console.log('代入Current Date :', fieldId);
                            const currentDate = new Date();
                            const year = currentDate.getFullYear();
                            const month = String(currentDate.getMonth() + 1).padStart(2, '0');
                            const day = String(currentDate.getDate()).padStart(2, '0');
                            // const hours = String(currentDate.getHours()).padStart(2, '0');
                            // const minutes = String(currentDate.getMinutes()).padStart(2, '0');
                            // const seconds = String(currentDate.getSeconds()).padStart(2, '0');

                            let formattedDate;
                            switch (field.fieldType) {
                                case 'month':
                                    formattedDate = `${year}-${month}`;
                                    break;
                                default:
                                    formattedDate = `${year}-${month}-${day}`;
                            }
                            setValueToObj(fieldId, formattedDate);
                            break;
                        case 'CurrentUser':
                            // console.log('代入Current User :', fieldId);
                            // console.log('User.Name =', User.Name);
                            setValueToObj(fieldId, User.Name);
                            break;
                        default:
                    }
                }
            }
        }
        if (!Page.isSummaryPage) { // 讀表帶入編修、審核、核准人員
            for (let i = 0; i < allFormField.length; i++) {
                let obj = allFormField[i];
                let objId = obj.id;
                if (!isValidId(objId)) continue;

                let layoutClass = getDataFromEntry(obj, 'layoutFlag.layoutClass');
                if (layoutClass && layoutClass.includes('searchCondition')) continue;

                let generalFunction = getRamDicValue(objId, 'FieldGeneralFunction.value');
                switch (generalFunction) {
                    case 'editor':
                        if (!Page.entryDoc) { // 若是新增文件，編修人員帶Current User
                            setValueToObj(objId, User.Name);
                        }
                        continue;
                    case 'reviewer':
                    case 'approver':
                        let type = 'R';
                        if (generalFunction == 'approver') {
                            let type = 'A';
                        }
                        // 讀表
                        let readData;
                        if (readData) {
                            let tableData = readData.tableApprovalProjectBasicSettings;
                            for (let j = 0; j < tableData.length; j++) {
                                let data = tableData[j];
                                if (data.WorkFlow.toUpperCase() == type) {
                                    setValueToObj(objId, data.AuthorityRoleRole);
                                }
                            }
                        } else {
                            let input = document.querySelector(`#${objId} input[type="text"]`);
                            input.setAttribute('placeholder', '未(無)設定');
                        }
                        continue;
                    default:
                }
            }
        }
        { // --- 計算
            let listenAndChange = {};
            for (let i = 0; i < objIdList.length; i++) {
                let objId = objIdList[i];
                let dicInfo = Page.objIDs[objId].dictionary;
                let formula = dicInfo._formula;
                if (formula && formula != '') {
                    await calObject(objId, formula);
                }
            }
            // Listen
            let keys = Object.keys(listenAndChange);
            for (let i = 0; i < keys.length; i++) {
                let listenId = keys[i];
                let changeId = listenAndChange[listenId];
                jQuery(`#${listenId}`).change(async function (event) {
                    let dicInfo = Page.objIDs[changeId].dictionary;
                    let formula = dicInfo._formula;
                    await calObject(changeId, formula);
                });
            }

            async function calObject(objId, formula) {
                // formula = #COPSYS_Test-Test_a@+#COPSYS_Test-Test_b@
                // ----- 取所有拿來計算的欄位
                let matches = formula.match(/#(.*?)@/g);
                // Remove the # and @ symbols from the matched results
                let inputArr = matches.map(match => match.slice(1, -1));

                // ----- 取欄位值 > 取代到算式中
                for (let i = 0; i < inputArr.length; i++) {
                    let inputId = inputArr[i];
                    let inputVal;
                    if (objIdList.includes(inputId)) { // 若欄位有在畫面上 > 讀畫面上的值來計算 & Listen這欄位Change > 及時計算
                        inputVal = getObjValueFromScreen(inputId);
                        listenAndChange[inputId] = objId;
                    } else { // 如果沒在畫面上 > 讀資料庫的值來計算
                        await getObjDataFromDBtoRAM(inputId, Page.ProgData);
                        inputVal = getObjDataFromRam(inputId, Page.ProgData);
                    }
                    formula = formula.replaceAll(`#${inputId}@`, inputVal);
                }
                // ----- 計算
                try {
                    let func = new Function(`return ${formula};`);
                    let result = func();
                    // console.log('result =', result);
                    // --- 顯示到畫面
                    setValueToObj(objId, result);
                } catch (e) {
                }
            }
        }
        if (getWindowAction() == 'copyAndAdd') { // --- 從總表複製並新增
            // Load Data完後清除entryDoc、ID欄位值
            Page.entryDoc = null;
            setValueToObj(Page.docIdField, null);
        }
        { // --- 總表搜尋條件的下拉改成多選
            const searchCondForm = document.querySelectorAll('.searchCondition');
            for (const form of searchCondForm) {
                const selects = form.querySelectorAll('select');
                for (const select of selects) {
                    select.setAttribute('multiple', '');
                    jQuery(select).multiselect({
                        includeSelectAllOption: true,          // 全選按鈕
                        enableFiltering: true,                 // 搜尋
                        enableCaseInsensitiveFiltering: true,  // 不分大小寫
                        nonSelectedText: '--- All ---',
                        allSelectedText: '已全選',
                        nSelectedText: '已選擇',
                        selectAllText: '全選',
                        // buttonWidth: '260px',
                        buttonWidth: '100%',
                        maxHeight: 300,
                        numberDisplayed: 2,
                        buttonClass: 'btn btn-outline-secondary',
                        // onChange: function (option, checked) {
                        // },
                        // onSelectAll: function () {
                        // },
                        // onDeselectAll: function () {
                        // },

                        templates: {
                            ul: '<ul class="multiselect-container dropdown-menu show"></ul>',
                            // button:
                            //     '<button type="button" class="multiselect dropdown-toggle btn btn-outline-secondary" data-toggle="dropdown" title="選擇">' +
                            //     '<span class="multiselect-selected-text"></span> ' +
                            //     '<b class="caret"></b></button>'
                        }
                    });
                    jQuery(select).multiselect('deselectAll', false);
                    jQuery(select).find('#btn-select-all').on('click', function () {
                        jQuery(select).multiselect('selectAll', false);
                        jQuery(select).multiselect('updateButtonText');
                    });

                    jQuery(select).find('#btn-deselect-all').on('click', function () {
                        jQuery(select).multiselect('deselectAll', false);
                        jQuery(select).multiselect('updateButtonText');
                    });
                }
            }
        }
    }
    jQuery(document.body).resize();
    // ------------------------------ End Initialization
    System.iniDone = true; // for elementorPanel.js // 在custom-elementor.php Append

    if (false) { // 通知 // !develop.isEditor
        // 用RT共用function，支援v9
        const q = Db.firestore().collection('internalMeta/internalMeta/Message')
            .where('targetType', '==', 'user')
            .where('targetValue', '==', User.currUserID)
            .where('isRead', '==', false);

        let isFirstSnapshot = true;
        q.onSnapshot((snapshot) => { // 持續監聽某個查詢的資料變化（新增、修改、刪除
            // console.log(snapshot.data);

            // ----- Initial列出通知
            if (isFirstSnapshot) {
                console.log(' === 初始資料 === ');
                let tableData = [];
                snapshot.forEach((doc) => {
                    console.log(doc.id, '-', doc.data());
                    tableData.push(doc.data());
                });
                isFirstSnapshot = false;
                if (tableData.length > 0) {
                    const msgPopupId = 61889;
                    UserInput._popupPayload[msgPopupId] = { tableNotificationList: tableData };
                    triggerPopup(msgPopupId);
                }
                return;
            }

            // ----- 監聽通知
            snapshot.docChanges().forEach((change) => {
                console.log(change.doc.id, '-', change.type, ':', change.doc.data());
                if (change.type === 'added') { // 有doc isRead變為false / 新增了一個isRead為false的doc
                    // ERP : Popup通知
                    // APP : 推播通知
                }
                if (change.type === 'modified') { // 在監聽中的doc其中任一欄位值被改變
                }
                if (change.type === 'removed') { // isRead 變為 true
                }
            });
        });
    }

    // 若是Web APP畫面，且APP有打開 > Web畫面不能用
    if (Page.isWebApp) {
        setInterval(() => {// 每 30 秒檢查一次
            checkAppOnline(90);
        }, 30000);
    }
    return { version: version };
}

async function checkAppOnline(thresholdSec = 90) {
    let readData = await DBreadDocFromPath(`/User/${User.currUserID}`);

    const lastAppOnline = readData?._lastAppOnline;
    if (lastAppOnline) {
        const lastDate = lastAppOnline.toDate();        // 轉成 JS Date
        const now = new Date();
        const diffMs = now - lastDate;                  // 毫秒差
        const diffSec = diffMs / 1000;                  // 秒數差
        if (diffSec < thresholdSec) {
            // console.log(`✅ App 最近${thresholdSec}秒內在線`);
            await windowDisableForNativeApp(true);
        } else {
            // console.log('❌ App 已離線');
            windowDisableForNativeApp(false);
        }
    }
}
async function windowDisableForNativeApp(on) {
    if (on) {
        if (Temporary._nativeAppOnline) {
            // 已有，不再加
        } else {
            let overlay = document.createElement("div");
            // overlay.id = "loading-overlay";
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
            // overlay.style.cursor = "wait";
            document.body.appendChild(overlay); // 插入 overlay
            // 加入 APP開啟中 文字
            // let text = await getSystemMessage('');
            let text = 'APP 開啟中';
            overlay.innerHTML = `<div>${text}</div>`;
            Temporary._nativeAppOnline = overlay;
        }
    } else {
        if (Temporary._nativeAppOnline) { Temporary._nativeAppOnline.remove(); }
        Temporary._nativeAppOnline = null;
    }
}

async function loadAllScripts(urls) {
    // 1) 先探測是否存在（同網域可用 HEAD）
    const exists = url =>
        fetch(url, { method: "HEAD", cache: "no-store" }).then(r => r.ok).catch(() => false);

    // 2) 真的載入 <script>，回傳 Promise（載完才 resolve）
    const loadScriptTag = url => new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = url;
        s.async = true;
        s.onload = () => resolve(url);
        s.onerror = () => reject(new Error("Failed: " + url));
        document.head.appendChild(s);
    });

    // 3) 批量載入：先過濾掉不存在的，再全部 await
    const probed = await Promise.all(urls.map(exists)); // 平行探測
    const toLoad = urls.filter((_, i) => probed[i]); // 只載存在的
    const skipped = urls.filter((_, i) => !probed[i]); // 記錄略過
    await Promise.all(toLoad.map(loadScriptTag)); // 全部載完才回來
    return { loaded: toLoad, skipped }; // 可用來記錄
}
async function getScript(url) {
    // console.log('get script =', url);
    try {
        await jQuery.getScript(url, function () {
        }).fail(function () { });
    } catch (e) {
    }
}
function displayFirstTab() { // 固定顯示第一個Tab
    let allTabs = document.querySelectorAll('.elementor-tabs');
    // console.log('allTabs =', allTabs);
    for (let i = 0; i < allTabs.length; i++) {
        let closestSec = allTabs[i].closest('section .elementor-container .elementor-column .elementor-widget-wrap');
        let allInnerSec = closestSec.querySelectorAll(':scope>section');
        // console.log('allInnerSec =', allInnerSec);
        for (let j = 1; j < allInnerSec.length; j++) { // j Start from 1
            allInnerSec[j].style['display'] = 'none';
        }
    }
}
function TabSwitch() {
    develop.tabSwitchObserver = [];
    // ----- Add Tab Switch Listener
    let allTabTitle = document.querySelectorAll('.elementor-tab-title');
    for (let i = 0; i < allTabTitle.length; i++) {
        addClassNameListener(allTabTitle[i]);
    }
    function addClassNameListener(element) {
        const observer = new MutationObserver((mutationsList, observer) => {
            for (const mutation of mutationsList) {
                if (mutation.type === 'attributes' && mutation.attributeName === 'class') {
                    // Class name of the element has changed
                    const newClassName = element.className;
                    // console.log('Class name changed to:', newClassName);

                    if (newClassName.includes('elementor-active')) {
                        // Get Active Index
                        let activeTabInd = element.getAttribute('data-tab');
                        activeTabInd = parseInt(activeTabInd, 10) - 1;
                        // Closest Section
                        let closestSec = element.closest('section .elementor-container .elementor-column .elementor-widget-wrap');
                        // All Inner Section
                        let allInnerSec = closestSec.querySelectorAll(':scope>section');
                        let activeInnerSec;
                        for (let j = 0; j < allInnerSec.length; j++) {
                            if (j != activeTabInd) {
                                allInnerSec[j].style['display'] = 'none';
                            } else {
                                allInnerSec[j].style['display'] = '';
                                activeInnerSec = allInnerSec[j];
                                jQuery(allInnerSec[j]).resize();
                            }
                        }

                        jQuery(window).trigger('tabSwitch', [element.id, activeInnerSec.getAttribute('data-id')]); // 觸發Custom Signal供後續應用
                        window.dispatchEvent(new Event('resize')); // 還需要?
                    }
                }
            }
        });
        observer.observe(element, { attributes: true });
        // develop.tabSwitchObserver.push(observer); // 241115 deactivate, unknow purpose
    }
}
function FormFieldLabelWidthDOM(queryTarget) {
    if (!queryTarget) {
        queryTarget = '';
    }
    { // ---------- Use DOM
        /**/
        let lab_len = [], max, str;
        jQuery(`${queryTarget}.elementor-widget-form:not(.p_form_label-position-top)`).each(function (i) {
            let unSet = true;
            jQuery(this).find("form .elementor-field-label").each(function (i) {
                let labelClass = jQuery(this).attr('class');
                if (labelClass.includes('set-length-ok')) {
                    unSet = false;
                } else {
                    lab_len[i] = jQuery(this).width();
                }
            });
            // console.log('lab_len =', lab_len);

            if (unSet) {
                max = Math.max.apply(null, lab_len);
                if (max >= 0) {
                    str = max + "px";
                    jQuery(this).find("form .elementor-field-label").css("width", str);
                    jQuery(this).find("form .elementor-field-label").addClass('set-length-ok');
                }
            }
            // str = "calc(100% - " + max + "px)";
            lab_len = [];
        });
    }
    { // Use Javascript (沒比較快) (用這方法隱藏中的Form Lable寬度會變0)
        /*
        let lab_len = [], max, str;
        let forms = document.querySelectorAll(`${queryTarget}.elementor-widget-form:not(.p_form_label-position-top)`);
        for (let i = 0; i < forms.length; i++) {
            let notSetYet = true;
            lab_len = [];
            let labels = forms[i].querySelectorAll('form .elementor-field-label');
            for (let j = 0; j < labels.length; j++) {
                let label = labels[j];
                if (label.classList.contains('set-length-ok')) {
                    notSetYet = false;
                    break;
                } else {
                    lab_len.push(label.offsetWidth);
                }
            }
            // console.log('lab_len =', lab_len);
            if (notSetYet) {
                max = Math.max.apply(null, lab_len);
                if (max >= 0) {
                    str = max + "px";
                    for (let j = 0; j < labels.length; j++) {
                        let label = labels[j];
                        label.style.setProperty('width', str);
                        label.classList.add('set-length-ok');
                    }
                }
            }
        }
        */
    }
}
function delayMs(n) {
    return new Promise(function (resolve) {
        setTimeout(resolve, n);
    });
}



var develop = {};
