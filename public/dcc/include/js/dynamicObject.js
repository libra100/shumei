/*
 * --- Function ---
 *
 * --- Inputs ---
 * parent : 從RAM Page.objIDs.objID.dynamicObj.root 來
 * --- Example ---
 * let newDynamicObjCD = await DOcreateObjCD('COPSYS_Test-Test');
 * --- Output ---
 * String : newDynamicObjCD C/D/C/D
 */
async function DOcreateObjCD(parent) {
    let parentCD = getCDfromObjID(parent);
    let cnt = await DOgetObjCnt(parent);
    cnt++;
    cnt = cnt.toString(16).toUpperCase().padStart(8, '0'); //轉換成string;

    // 元祖CD路徑 + '-DynamicObj-' + (目前編到幾碼+1) + '_' + 原本定義的欄位結構
    // let newDynamicObjID = parent + '-DynamicObj-' + cnt + '_' + node_split[2];

    // 元祖CD路徑 + '-DynamicObj-' + (目前編到幾碼+1)
    let newDynamicObjCD = parentCD + '/DynamicObj/' + cnt;

    return newDynamicObjCD;
}

/*
 * --- Function ---
 * 找目前編到幾碼
 * 找DB、找RAM
 * --- Inputs ---
 * 
 * --- Example ---
 * 
 * --- Output ---
 * Number : 
 */
async function DOgetObjCnt(parent) {
    // let collection = parent.split('_')[1].split('-');
    let collection = getCDfromObjID(parent);
    collection = collection + '/DynamicObj';
    // --- 找DB
    let DBcnt = 0;
    let dbRef = Db.firestore().collection(collection);
    // 排序
    dbRef = dbRef.orderBy(firebase.firestore.FieldPath.documentId());
    await dbRef.get()
        .then((snapshot) => {
            let docs = snapshot.docs;
            for (let i = 0; i < docs.length; i++) {
                let doc = docs[i]; //取出一份文件
                if (doc.id.length == 8) {//檢查docId是否為8碼
                    let dbSeqNum = parseInt(doc.id, 16);//from hex string
                    if (dbSeqNum > DBcnt) { //新的號碼比較大
                        DBcnt = dbSeqNum;//紀錄最大號碼
                    }
                }
            }
        }).catch(e => {
            console.log("Search DB last DynamicObj doc fail. err=", e);
        });
    // console.log('DB max =', DBcnt);

    // --- 找RAM
    let RAMcnt = 0;
    let userDataKeys = Object.keys(Page.UserData); //取得Page.UserData存有的資料路徑
    for (let i = 0; i < userDataKeys.length; i++) {
        let userDataKey = userDataKeys[i]; //取得一個entry key

        //待判斷的key去除docId
        let userDataKeySplit = userDataKey.split("/");
        let userDataDocId = userDataKeySplit.pop();//去除&保留docId
        let userDataKeyForCheck = userDataKeySplit.join("/");//重組C-D-C

        //判斷是否符合ramRefPath，不符合表示是其他資料路徑
        if (collection == userDataKeyForCheck) {
            //符合路徑的pattern
            let ramSeqNum = parseInt(userDataDocId, 16);
            if (ramSeqNum > RAMcnt) { //新的號碼比較大
                RAMcnt = ramSeqNum;//紀錄最大號碼
            }
        } else {
            continue;//繼續檢測下一個
        }
    }
    // console.log('RAM max =', RAMcnt);

    let cnt = (RAMcnt > DBcnt) ? RAMcnt : DBcnt;
    return cnt;
}

/*
 * --- Function ---
 * 分家
 * --- Inputs ---
 * 
 * --- Example ---
 * await DOcreateDynamicObj(parent);
 * --- Output ---
 * String : 
 */
// async function DOcreateDynamicObj(parent, item) {
//     // --- 孩子的資料
//     let newDynamicObjCD = await DOcreateObjCD(parent);
//     let newObjData = {};
//     // 孩子紀錄爸爸CD ( 可能多個 )
//     newObjData.parents = [getCDfromObjID(parent)];
//     Page.UserData[newDynamicObjCD] = newObjData;

//     // --- 爸爸的資料
//     let parentData = Page.UserData[getCDfromObjID(parent)];
//     console.log('parentData =', parentData);
//     // 爸爸紀錄孩子CD
//     // -#- 找到被Trigger的值，給他ID
//     parentData.DynamicObjCD = newDynamicObjCD;
// }

/*
 * --- Function ---
 * 
 * --- Inputs ---
 * 
 * --- Example ---
 * getCDfromObjID(parent);
 * --- Output ---
 * String : C/D/C/D
 */
function getCDfromObjID(parent) {
    // let ObjIdCD = ObjID.split("_")[1].split("-").join("/");
    let objDataPath = ObjIDtoDbPath(parent);
    let ObjIdCD = objDataPath.collection + '/' + objDataPath.document;
    return ObjIdCD;
}
function getZCDfromObjID(parent) {
    let ObjIdCD = parent.split("_")[1].split("-").join("/");
    return ObjIdCD;
}

/*
 * --- Function ---
 * 
 * --- Inputs ---
 * 
 * --- Example ---
 * let newObjID = DOtransToDynamicObjID(parent, childObjID);
 * --- Output ---
 * String : C/D/C/D
 */
function DOtransToDynamicObjID(CD, ObjID) {
    let newObjID = null;
    // Prefix + parent CD + own field path
    newObjID = System.IdPrefix + '_' + CD.split('/').join('-') + '_' + ObjID.split('_')[2];
    return newObjID;
}

/*
 * --- Function ---
 * 
 * --- Inputs ---
 * 
 * --- Example ---
 * 
 * --- Output ---
 * 
 */
function isDynamicObj(objId) {
    let isDynamicObj = false;
    isDynamicObj = objId.includes('-DynamicObj-')
    return isDynamicObj;
}

/*
 * --- Function ---
 * 取得動態產生的Object其元祖
 * --- Inputs ---
 * 
 * --- Example ---
 * let root = DOgetRoot(closestID);
 * --- Output ---
 * 
 */
function DOgetRoot(parent) {
    let parentCD = getCDfromObjID(parent);
    let root = Page.UserData[parentCD]['DynamicObjects']['Root'];
    // let rootCD = getCDfromObjID(root);
    return root;
}

function DOisParentsInRAM(refCD) {
    let checkOK = false;

    // check refCD RAM entry exist
    if (Page.UserData[refCD]) {
        checkOK = true;
    }

    // check 'DynamicObjects' RAM entry exist
    if (checkOK) {
        if (!Page.UserData[refCD]['DynamicObjects']) {
            checkOK = false;
            Page.UserData[refCD]['DynamicObjects'] = {};
        }
    }

    // check 'Parents' RAM entry exist
    if (checkOK) {
        if (!Page.UserData[refCD]['DynamicObjects']['Parents']) {
            checkOK = false;
            Page.UserData[refCD]['DynamicObjects']['Parents'] = [];
        }
    }

    // get 'Parents' array
    if (checkOK) {
        if (Page.UserData[refCD]['DynamicObjects']['Parents'].length > 0) {
            checkOK = Page.UserData[refCD]['DynamicObjects']['Parents'];
        } else {
            checkOK = false;
        }
    }
    return checkOK;
}

function DOisChildrenInRAM(refCD) {
    let checkOK = false;

    // check refCD RAM entry exist
    if (Page.UserData[refCD]) {
        checkOK = true;
    }

    // check 'DynamicObjects' RAM entry exist
    if (checkOK) {
        if (!Page.UserData[refCD]['DynamicObjects']) {
            checkOK = false;
            Page.UserData[refCD]['DynamicObjects'] = {};
        }
    }

    // check 'Children' RAM entry exist
    if (checkOK) {
        if (!Page.UserData[refCD]['DynamicObjects']['Children']) {
            checkOK = false;
            Page.UserData[refCD]['DynamicObjects']['Children'] = [];
        }
    }

    // get 'Children' array
    if (checkOK) {
        if (Page.UserData[refCD]['DynamicObjects']['Children'].length > 0) {
            checkOK = Page.UserData[refCD]['DynamicObjects']['Children'];
        } else {
            checkOK = false;
        }
    }
    return checkOK;
}

function DOisParentsObjInRAM(refCD) {
    let checkOK = false;

    // check refCD RAM entry exist
    if (Page.UserData[refCD]) {
        checkOK = true;
    }

    // check 'DynamicObjects' RAM entry exist
    if (checkOK) {
        if (!Page.UserData[refCD]['DynamicObjects']) {
            checkOK = false;
            Page.UserData[refCD]['DynamicObjects'] = {};
        }
    }

    // check 'Parents' RAM entry exist
    if (checkOK) {
        if (!Page.UserData[refCD]['DynamicObjects']['Parents']) {
            checkOK = false;
            Page.UserData[refCD]['DynamicObjects']['Parents'] = {};
        }
    }

    // get 'Parents' object
    if (checkOK) {
        if (Object.keys(Page.UserData[refCD]['DynamicObjects']['Parents']).length > 0) {
            checkOK = Page.UserData[refCD]['DynamicObjects']['Parents'];
        } else {
            checkOK = false;
        }
    }
    return checkOK;
}

function DOisChildrenObjInRAM(refCD) {
    let checkOK = false;

    // check refCD RAM entry exist
    if (Page.UserData[refCD]) {
        checkOK = true;
    }

    // check 'DynamicObjects' RAM entry exist
    if (checkOK) {
        if (!Page.UserData[refCD]['DynamicObjects']) {
            checkOK = false;
            Page.UserData[refCD]['DynamicObjects'] = {};
        }
    }

    // check 'Children' RAM entry exist
    if (checkOK) {
        if (!Page.UserData[refCD]['DynamicObjects']['Children']) {
            checkOK = false;
            Page.UserData[refCD]['DynamicObjects']['Children'] = {};
        }
    }

    // get 'Children' object
    if (checkOK) {
        checkOK = Page.UserData[refCD]['DynamicObjects']['Children'];
    }
    return checkOK;
}

/**
 * 轉換為Replace HTML ID用的CD (因Obj ID 要按照規則，所以不能把ZZZ直接換為Doc ID)
 * @param 
 * @return 
 * @example
 * let replaceID = transToReplaceDynamicObjCD(dynamicObjCD);
 */
function transToReplaceDynamicObjCD(root, dynamicObjCD) {
    let arrDynamicObjCD = dynamicObjCD.split('/');
    let arrRootCD = root.split('_')[1].split('-');
    Array.prototype.splice.apply(arrDynamicObjCD, [0, arrRootCD.length].concat(arrRootCD));
    let res = arrDynamicObjCD.join('/');
    return res;
}

// ------------------------------ 代入用 ------------------------------
function isFromDynamicObj(objId) {
    let isFromDynamicObj = null;
    if (objId.includes('_fromDyObj-')) {
        isFromDynamicObj = objId.split('_')[1].split('-')[1];
    }
    return isFromDynamicObj;
}
function getPreviousCondition(objId) {
    let previousCondition = null;
    // CD
    let objId_split = objId.split('_');
    let CD_split = objId_split[1].split('-');
    CD_split[1] = parseInt(CD_split[1], 10) - 1;
    if (CD_split[1] > 0) {
        objId_split[1] = CD_split.join('-');
        // previousCondition = objId_split.join('_');
        previousCondition = objId_split[0] + '_' + objId_split[1];
        previousCondition = jQuery(`[id^="${previousCondition}"]`).attr('id');
    }
    return previousCondition;
}

/*
 * --- Function ---
 *
 * --- Inputs ---
 * objId : 
 * --- Example ---
 * COPSYS_fromDyObj-1_F >>> COPSYS_fromDyObj-2_F
 * 
 * --- Output ---
 * String : 
 */
function getNextCondition(objId) {
    // -#- 改從字典
    let nextCondition = null;
    // CD
    let objId_split = objId.split('_');
    let CD_split = objId_split[1].split('-');
    CD_split[1] = parseInt(CD_split[1], 10) + 1;
    objId_split[1] = CD_split.join('-');
    // nextCondition = objId_split.join('_');
    nextCondition = objId_split[0] + '_' + objId_split[1];
    nextCondition = jQuery(`[id^="${nextCondition}"]`).attr('id');
    if (!nextCondition) {
        nextCondition = jQuery(`[id^="${objId_split[0] + '_' + CD_split[0] + '-arr'}"]`).attr('id');
    }
    return nextCondition;
}

async function listenObjFromDynamic(objId) {
    // 當這個Obj Change時讀這個值的動態ID，填這個值的孩子們到下個下拉
    jQuery(`#${objId}`).off();//清除舊listen
    jQuery(`#${objId}`).change(async function () {
        console.log('--------------- 動態 change ---------------');
        let nextID = getNextCondition(objId);
        await ReadSetDynamicObjectData(nextID);
    });
}

/*
 * --- Function ---
 *
 * --- Inputs ---
 * objId : COPSYS_C-D_F
 * DyCD : C/D/C/D
 * --- Example ---
 * 
 * --- Output ---
 * 
 */
function replaceObjCDwithDyCD(objId, DyCD) {
    let objID_split = objId.split('_');
    objID_split[1] = DyCD.split('/').join('-');
    let DyID = objID_split.join('_');
    return DyID;
}

// ------------------------------ Layout用 ------------------------------
async function dyObjDuplicateTab(tabBtnId, index, tabInfo) { // tabBtnId : 要拿來複製的Template tab ID
    let tabTemplate = document.getElementById(tabBtnId);
    let sectionTemplate;
    let tabs = tabTemplate.closest('div[data-widget_type="tabs.default"]');
    const allTabs = tabs.querySelectorAll('div[role="tab"]');
    // -----
    let idMapping = {
        // 原ID: 新ID(動態Object ID)
        // 原WP ID: 新ID(WP ID + RandomCode)
    };
    // ----- 前處理
    let tabCnt = getTabBtnCnt();
    if (!index) { index = tabCnt; } // 預設加在最後
    if (!tabInfo) { tabInfo = {}; }
    if (!tabInfo.tabTitle) {
        let tabObj = PLgetObjectByObjID(tabBtnId, 'Tab Button');
        let oriText = tabObj.settings.text;
        // console.log('oriText =', oriText);
        tabInfo.tabTitle = `copy of ${oriText}`;
    }
    // ----- 開始複製
    // 複製Tab Button
    let newTabButton = duplicateTab();
    // 複製Inner Section
    let newInnerSection = duplicateInnerSection();
    // updateTabIndex(tabBtnId);
    // Tab Button behavior
    newTabButton.addEventListener('click', function () {
        allTabs.forEach(tab => deactivateTab(tab));
        activeTab(newTabButton)
    });
    for (let i = 0; i < allTabs.length; i++) {
        allTabs[i].addEventListener('click', function () {
            deactivateTab(newTabButton);
        });
    }
    await updateDynamicObjectId();
    // RAM
    updataPageLayout();
    updateObjIdPath();
    updateObjectIdList();

    // ---------------
    // Layout
    function duplicateTab() { // 複製Tab Button Layout, Insert to 指定Index
        let tabList = tabTemplate.closest('div[role="tablist"]');
        let copied = tabTemplate.cloneNode(true);
        // ----- Tab Title
        let title = copied.querySelector('.tab-button-title');
        title.textContent = tabInfo.tabTitle;
        // ----- Set Unselected
        copied.setAttribute('tabindex', '-1');
        // ----- Append Tab
        if (index == tabCnt) { // 加到最後
            tabList.appendChild(copied);
        } else {
            let referenceElement = tabList.querySelectorAll('div[role="tab"]')[index];
            tabList.insertBefore(copied, referenceElement);
        }
        return copied;
    }
    function duplicateInnerSection() { // 複製Inner Section Layout, Insert to 指定Index
        let parent = tabs.parentNode;
        let allInnerSec = parent.querySelectorAll(':scope>section');
        // let templateInd = tabTemplate.getAttribute('data-tab'); // -#-1115
        // templateInd = parseInt(templateInd, 10) - 1;
        // console.log('templateInd =', templateInd);
        // sectionTemplate = allInnerSec[templateInd]; // -#-1115
        sectionTemplate = getTabInnerSection(tabBtnId);
        let copied = sectionTemplate.cloneNode(true);
        // ----- Append Inner Section
        if (index == tabCnt) { // 加到最後
            parent.appendChild(copied);
        } else {
            parent.insertBefore(copied, allInnerSec[index]);
        }
        return copied;
    }
    // Dynamic Object ID
    async function updateDynamicObjectId() { // 複製後的Layout裡面所有ID改為動態ID
        // Tab
        let newCd = await DOcreateObjCD(newTabButton.id);
        let newId = DOtransToDynamicObjID(newCd, newTabButton.id);
        idMapping[newTabButton.id] = newId;
        newTabButton.id = newId;
        // Section
        let allIdElement = newInnerSection.querySelectorAll(`[id^="${System.IdPrefix}_"]`);
        for (let i = 0; i < allIdElement.length; i++) {
            let element = allIdElement[i];
            let oriId = element.id;
            let newCd = await DOcreateObjCD(oriId);
            let newId = DOtransToDynamicObjID(newCd, oriId);
            idMapping[element.id] = newId;
            element.id = newId;
        }
    }
    // RAM
    function updataPageLayout() { // 更新 Page.pageLayout.data
        let oriTabBtn = PLgetObjectByObjID(tabBtnId, 'Tab Button');
        let secitonId = sectionTemplate.getAttribute('data-id');
        let oriSection = PLgetObjectByObjID(secitonId);
        let newTabBtnObj = structuredClone(oriTabBtn);
        newTabBtnObj.remark = 'copied'; // forTest
        let newSectionObj = structuredClone(oriSection);
        newSectionObj.remark = 'copied'; // forTest
        // console.log('before =', structuredClone(Page.pageLayout.data));
        // ----- 改ID
        { // Tabs
            newTabBtnObj.id = idMapping[oriTabBtn.id];
        }
        { // Section
            subFunction(newSectionObj.elements);
            function subFunction(eles) {
                for (let i = 0; i < eles.length; i++) {
                    let ele = eles[i];
                    // ----- Do Somthing -----
                    if (isVaildID(ele.id)) {
                        ele.id = idMapping[ele.id];
                    } else {
                        let newId = ele.id + generateRandomCode(7);
                        ele.id = newId;
                        idMapping[ele.id] = newId;
                    }
                    // ----- Do Somthing -----
                    let elements = eles[i].elements;
                    if (elements && elements.length > 0) {
                        subFunction(elements);
                    }
                }
            }
        }
        // ----- Insert Into elements array
        let tabsObj, columnObj;
        { // Tabs
            let tabsPath = oriTabBtn._elePath.slice(0, -1);
            tabsObj = PLgetObjectByPath(tabsPath);
            tabsObj.elements.splice(index, 0, newTabBtnObj); // Insert the item at the specified index
        }
        { // Section
            let columnPath = oriSection._elePath.slice(0, -1);
            columnObj = PLgetObjectByPath(columnPath);
            let elements = columnObj.elements;
            // 第一個Innser Section的Index
            let firstInnerSecInd;
            for (let i = 0; i < elements.length; i++) {
                if (elements[i].elType == 'section') {
                    firstInnerSecInd = i;
                    break;
                }
            }
            columnObj.elements.splice(firstInnerSecInd + index, 0, newSectionObj); // Insert the item at the specified index
        }
        // ----- Update _elePath Index
        { // Tabs
            let elements = tabsObj.elements;
            for (let i = 0; i < elements.length; i++) {
                let elePath = elements[i]._elePath;
                elePath[elePath.length - 1] = i;
            }
        }
        { // Section
            let elements = columnObj.elements;
            for (let i = 0; i < elements.length; i++) {
                let elePath = elements[i]._elePath;
                elePath[elePath.length - 1] = i;
            }
        }
        // console.log('after =', structuredClone(Page.pageLayout.data));
    }
    function updateObjIdPath() { // 更新 Page.pageLayout.ObjIdPath
        subFunction(Page.pageLayout.data);
        function subFunction(eles) {
            for (let i = 0; i < eles.length; i++) {
                let ele = eles[i];
                // ----- Do Somthing -----
                Page.pageLayout.ObjIdPath[ele.id] = ele._elePath;
                // ----- Do Somthing -----
                let elements = eles[i].elements;
                if (elements && elements.length > 0) {
                    subFunction(elements);
                }
            }
        }
    }
    function updateObjectIdList() { // 更新 Page.objIDs (複製字典等等資訊)
        let keys = Object.keys(idMapping);
        for (let i = 0; i < keys.length; i++) {
            let oriId = keys[i];
            let newId = idMapping[oriId];

            let oriRamData = Page.objIDs[oriId];
            Page.objIDs[newId] = structuredClone(oriRamData);
        }
    }
    // subs
    function activeTab(tabButton) {
        tabButton.classList.add('elementor-active');
        tabButton.setAttribute('tabindex', '0');
        tabButton.setAttribute('aria-selected', 'true');
        tabButton.setAttribute('aria-expanded', 'true');
    }
    function deactivateTab(tabButton) {
        tabButton.classList.remove('elementor-active');
        tabButton.setAttribute('tabindex', '-1');
        tabButton.setAttribute('aria-selected', 'false');
        tabButton.setAttribute('aria-expanded', 'false');
    }
    function getTabBtnCnt() {
        let allTabBtn = tabs.querySelectorAll('div[role="tab"]');
        return allTabBtn.length;
    }
    // 
    function getTabInnerSection(tabBtnId) {
        let tabButton = document.getElementById(tabBtnId);
        let tabs = tabButton.closest('div[data-widget_type="tabs.default"]');
        let tabBtnInd = getTabButtonIndex(tabBtnId);
        // 
        let parent = tabs.parentNode;
        let allInnerSec = parent.querySelectorAll(':scope>section');
        return allInnerSec[tabBtnInd];
    }
}
function getTabButtonIndex(tabBtnId) {
    let tabButton = document.getElementById(tabBtnId);
    let tabBtnInd = tabButton.getAttribute('data-tab');
    tabBtnInd = parseInt(tabBtnInd, 10) - 1;
    return tabBtnInd;
}
function removeTemplateLayout(templateId) {
    // ---------- DOM
    let templateObj = PLgetObjectByObjID(templateId);
    let widgetType = templateObj.widgetType;
    switch (widgetType) {
        case 'Tab Button': // 移除相對應的Inner Section
            // Get Index
            let tabButton = document.getElementById(templateId);
            let tabInd = getTabButtonIndex(templateId);
            // Remove Inner Section
            let tabs = tabButton.closest('div[data-widget_type="tabs.default"]');
            let parent = tabs.parentNode;
            let allInnerSec = parent.querySelectorAll(':scope>section');

            tabButton.remove();
            allInnerSec[tabInd].remove();
            break;
        default:
    }
    // ---------- RAM
    removePageLayout();

    // subs
    function removePageLayout() { // 刪除 Page.pageLayout.data
        switch (widgetType) {
            case 'Tab Button':
                // Inner Section
                let tabBtnObj = PLgetObjectByObjID(templateId);
                let tabsPath = structuredClone(tabBtnObj._elePath);
                // 待刪除的Object在Parent elements的第幾Index (之後需要用別的方法?)
                let tabBtnIndex = tabsPath.pop();
                let tabsObj = PLgetObjectByPath(tabsPath);
                let columnPath = tabsObj._elePath.slice(0, -1);
                let columnObj = PLgetObjectByPath(columnPath);
                let children = columnObj.elements;
                let firstInnerSecInd;
                for (let i = 0; i < children.length; i++) {
                    if (children[i].elType == 'section') {
                        firstInnerSecInd = i;
                        break;
                    }
                }
                let innerSecInd = firstInnerSecInd + tabBtnIndex;
                removeObjectFromRamPageLayout(children[innerSecInd].id);
                break;
            default:
        }
        removeObjectFromRamPageLayout(templateId);
    }
}
function updateTabIndex(tabId) { // 更新DOM TabButton Index (attribute:data-tab)
    if (tabId) {
        let tabButton = document.getElementById(tabId);
        let tabs = tabButton.closest('div[data-widget_type="tabs.default"]');
        let tabBtns = tabs.querySelectorAll('div[role="tab"]');
        for (let i = 0; i < tabBtns.length; i++) {
            tabBtns[i].setAttribute('data-tab', (i + 1).toString());
        }
    }
}
// PageLayout、ObjIdPath、ObjectIdList in RAM
function removeObjectFromRamPageLayout(objId) {
    // console.log('removeObjectFromRamPageLayout :', objId);
    let toBeRemovedIdList = []; // 待從RAM中移除的ID清單
    let parentObj;
    { // ----- PageLayout
        let toBeRemovedObj = PLgetObjectByObjID(objId);
        // console.log('toBeRemovedObj =', toBeRemovedObj);
        // --- 紀錄裡面所有的Object ID
        getAllIdInLayout([toBeRemovedObj]);
        // --- 開始移除Object
        let objPath = structuredClone(toBeRemovedObj._elePath);
        // 待刪除的Object在Parent elements的第幾Index (之後需要用別的方法?)
        let objIndex = objPath.pop(); // pop完，餘下的是Parent Path
        parentObj = PLgetObjectByPath(objPath);
        // console.log('parentObj before =', structuredClone(parentObj));
        parentObj.elements.splice(objIndex, 1); // remove item from array
        // console.log('parentObj after =', structuredClone(parentObj));
    }
    // console.log('toBeRemovedIdList =', toBeRemovedIdList);
    { // ----- Update _elePath Index
        let elements = parentObj.elements;
        for (let i = 0; i < elements.length; i++) {
            let elePath = elements[i]._elePath;
            elePath[elePath.length - 1] = i; // 更新最後一個值
        }
    }
    { // ----- ObjIdPath
        for (let i = 0; i < toBeRemovedIdList.length; i++) {
            let id = toBeRemovedIdList[i];
            delete Page.pageLayout.ObjIdPath[id];
        }
    }
    // 先不刪，因為Table Header ID有重複
    if (false) { // ----- ObjectIdList
        for (let i = 0; i < toBeRemovedIdList.length; i++) {
            let id = toBeRemovedIdList[i];
            delete Page.objIDs[id];
        }
    }

    function getAllIdInLayout(eles) {
        for (let i = 0; i < eles.length; i++) {
            let ele = eles[i];
            // ----- Do Somthing -----
            let toBeRemovedId = ele.id;
            toBeRemovedIdList.push(toBeRemovedId);
            // ----- Do Somthing -----
            let elements = eles[i].elements;
            if (elements && elements.length > 0) {
                getAllIdInLayout(elements);
            }
        }
    }
}