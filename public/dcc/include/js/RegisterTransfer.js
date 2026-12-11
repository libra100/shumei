/*
_docStatus : active / deleted
table : _dataStatus : active
*/
// ------------------------------ BoF ------------------------------
async function ReadSetObjectData(objId, options = {}) {
    // console.log('ReadSetObjectData :', objId);

    let parent = rtScreenRwGetParent(options);

    let eles;
    if (objId.includes('#')) {
        eles = parent.getElementById(objId);
        eles = [eles];
    } else {
        eles = parent.querySelectorAll(`#${objId}`);
    }
    for (let i = 0; i < eles.length; i++) {
        await sub_ReadSetObjectData(eles[i]);
    }
    async function sub_ReadSetObjectData(ele) { // DB > RAM(Page.UserData 按結構存) > Screen
        /*
        Only顯示用 : Button, Section Title, Text, Tabs, Nav Menu, Card, ListTile
        有資料的 : Form Field, Table, tree, codeEditor, calendar, Toggle Switch, Range, Didgital Signature
        Data from別的Component : Tree, Image, Barcode
        */
        let objType, obj, objId;
        objId = ele.id;
        { // ----- 取得 widgetType
            // 1. 用Attribute
            // let ele = document.getElementById(objId);
            if (ele) {
                objType = ele.getAttribute('objectType');
                let elePath = ele.getAttribute('elePath');
                if (elePath) {
                    elePath = JSON.parse(elePath);
                    obj = PLgetObjectByPath(elePath);
                }
            }
            // 2. 用PageLayout
            if (!obj) obj = PLgetObjectByObjID(objId);
            if (!objType) objType = obj.widgetType;
        }
        switch (objType) {
            case 'Form Field':
                let fieldType = obj.fieldType;
                switch (fieldType) {
                    case 'select':
                    case 'datalist':
                        let objData = {};
                        objData.Source = { // 選單項目來源，94他的ID路徑，若為動態產生的Obj，則再分
                            User: objId, // 若為動態Obj，將CD替換為動態Obj CD
                            Source: objId // 最原始的ObjID
                        };
                        objData.User = objId; // User資料儲存位置，替換CD為Form CD

                        // ---------- 選單項目來源 ----------
                        let res = checkSelectSrc(objId);
                        let selectSource = res.selectSource;
                        let dicData = res.dicData;
                        let crVal = res.crVal;
                        let element = res.element;
                        switch (selectSource) {
                            case 'NamingRuleList': // Naming Rule Item List
                                {
                                    let whichNamingRule = element.getAttribute('whichNamingRule');
                                    let nrInd = element.getAttribute('nrInd');
                                    let readSetId = {
                                        // 讀資料
                                        User: `${System.IdPrefix}_NamingRule-${whichNamingRule}-List-List_NamingRule${nrInd.toString(16).toUpperCase().padStart(3, '0')}`,
                                        // 設定到
                                        Source: objId
                                    };
                                    await setObjDataFromRAMtoScreen(readSetId, Page.ProgData, { currentTarget: ele });
                                }
                                break;
                            case 'ListInDictionary': // 字典中定義選項清單
                                {
                                    let selectSrcData = [];
                                    for (let i = 0; i < crVal.length; i++) {
                                        // 要再加語言判斷
                                        let temp = {
                                            text: crVal[i].CRvalItem,
                                            value: crVal[i].CRvalID
                                        };
                                        selectSrcData.push(temp);
                                    }
                                    setValueToObj(objId, selectSrcData, { currentTarget: ele });
                                }
                                break;
                            case 'SummaryPageConditionField': // summarySearchField清單
                                let readData = await DBreadDocFromPath(`/summarySearchField/${objId}`);
                                let keys = Object.keys(readData);
                                let options = [];
                                for (let i = 0; i < keys.length; i++) {
                                    let value = readData[keys[i]];
                                    options.push(value);
                                }
                                setValueToObj(objId, options, { currentTarget: ele });
                                break;
                            case 'AnotherObjectValue': // 字典中定義從另一Object Value來
                                { // (已在Initial Read to ProgData)
                                    let readSetId = {
                                        // 讀資料
                                        User: dicData.DataSource,
                                        // 設定到
                                        Source: objId,
                                    };
                                    await setObjDataFromRAMtoScreen(readSetId, Page.ProgData, { currentTarget: ele });
                                }
                                break;
                            case 'CollectionDocList': // 來自某個coll所有文件，例如User Name
                                {
                                    let dataSrc = dicData.DataSource;
                                    let split = dataSrc.split('/');
                                    const fueldName = split.pop();
                                    const srcColl = split.join('/');
                                    let docNames = await DBgetDocListOfCollection(srcColl);
                                    let allDoc = [];
                                    await promiseAll(readDoc, docNames);
                                    let selectSrcData = [];
                                    for (const doc of allDoc) {
                                        selectSrcData.push(doc[fueldName]);
                                    }
                                    setValueToObj(objId, selectSrcData, { currentTarget: ele });
                                    async function readDoc(docId) {
                                        let readData = await DBreadDocFromPath(`${srcColl}/${docId}`);
                                        allDoc.push(readData);
                                    }
                                }
                                break;
                            default: // (A2O) 選單項目來源為自己Layout or 在ID直接指定另一Object
                                // find parent form
                                let ObjIdPath = Page.pageLayout.ObjIdPath[objId];
                                let parentObjIdPath = ObjIdPath.slice(0, ObjIdPath.length - 1);
                                let parentObj = PLgetObjectByPath(parentObjIdPath);

                                if (User.currUserID == '002') {
                                    logWithBG(`用舊方法取得selectSource : ${objId}`, 'darkred');
                                    console.log('Form ID =', parentObj.id);
                                }

                                if (!isValidId(parentObj.id)) { break; }

                                let parentObjID_split = parentObj.id.split('_');
                                // console.log('parentObjID_split =', parentObjID_split);
                                let objId_split = objId.split('_');

                                if (parentObjID_split[1] == objId_split[1]) { // 選單項目來源與儲存位置相同 (來源與選項存在同一份文件) (A2O)Layout人員拉在Editor的
                                    objData.Source.User = objId + '#Src';
                                } else { // CD不同 : 選單項目來源為指定位置 (A2O)不可直接這樣指定選單項目來源，這為兩個不同的Object
                                    objId_split[1] = parentObjID_split[1]; // Replace dbPath
                                    objData.User = objId_split.join('_');
                                }

                                // console.log('>>> ProgData =', objData.Source.User);
                                await getObjDataFromDBtoRAM(objData.Source.User, Page.ProgData);
                                await setObjDataFromRAMtoScreen(objData.Source, Page.ProgData, { currentTarget: ele });
                        }
                        // ---------- 選到的值 ----------
                        await getObjDataFromDBtoRAM(objData.User, Page.UserData);
                        await setObjDataFromRAMtoScreen(objData, Page.UserData, { currentTarget: ele }); // set時讀User Data, 放到Source ID

                        break;
                    case 'fileBrowser':
                        await getObjDataFromDBtoRAM(objId, Page.UserData);//讀取USER資料來源
                        await setObjDataFromRAMtoScreen(objId, Page.UserData, { currentTarget: ele });
                        let fileName = getObjDataFromRam(objId, Page.UserData);
                        if (fileName && fileName != '') {
                            jQuery(`#${objId} .mem-fileBrowser-buttonDownload`).css('display', 'inline');
                            jQuery(`#${objId} .mem-fileBrowser-input`).css('width', 'calc(100% - 37px)');
                        } else {
                            jQuery(`#${objId} .mem-fileBrowser-buttonDownload`).css('display', 'none');
                        }
                        break;
                    default: // text、textarea、number、toggle、checkbox、radio
                        if (Object.keys(options).length || // Popup要放資料
                            isEntryField(ele)) { // 總表不需放資料

                            if (isNrListField(objId)) { // 轉換ID : CD變為Form CD
                                let objPath = obj._elePath;
                                let parentObjPath = objPath.slice(0, -1);
                                let parentObj = PLgetObjectByPath(parentObjPath);
                                let parentObjID_split = parentObj.id.split('_');
                                let objId_split = objId.split('_');
                                objId_split[1] = parentObjID_split[1]; // replace CD with Form CD

                                let objData = {
                                    User: objId_split.join('_'), // User資料儲存位置，替換CD為Form CD
                                    Source: objId // 畫面上的Object ID
                                };
                                await getObjDataFromDBtoRAM(objData.User, Page.UserData);
                                await setObjDataFromRAMtoScreen(objData, Page.UserData, { currentTarget: ele }); // set時讀User Data, 放到Source ID
                            } else {
                                await getObjDataFromDBtoRAM(objId, Page.UserData);
                                await setObjDataFromRAMtoScreen(objId, Page.UserData, { currentTarget: ele });
                            }
                        }
                }
                function checkSelectSrc(objId) {
                    let selectSource;
                    let dicData = getRamDic(objId);
                    let crVal = dicData.tableCheckboxRadioVal;
                    let element = document.getElementById(objId);
                    if (element.classList.contains('NamingRuleListField')) {
                        selectSource = 'NamingRuleList';
                    } else if (crVal && crVal.length) {
                        selectSource = 'ListInDictionary';
                    } else if (dicData.DataSource && isValidId(dicData.DataSource)) {
                        selectSource = 'AnotherObjectValue';
                    } else if (dicData.DataSource && dicData.DataSource.startsWith('/')) {
                        selectSource = 'CollectionDocList'; // 來自某個coll所有文件，例如User Name
                    } else if (!isEntryField(ele)) { // 不是輸入型欄位 > 當作是總表欄位
                        selectSource = 'SummaryPageConditionField';
                    }
                    // console.log(objId, ':selectSource =', selectSource);
                    return {
                        selectSource: selectSource,
                        dicData: dicData,
                        crVal: crVal,
                        element: element
                    };
                }
                break;
            case 'Table':
                // ----- Read
                let tableHeaderInfo = tableGetHeaderID(objId);
                let CustomSource = tableHeaderInfo.CustomSource;
                for (let i = 0; i < CustomSource.length; i++) {
                    let sourceID = CustomSource[i];
                    if (isValidValue(sourceID) && isValidId(sourceID) && sourceID != '') {
                        await getObjDataFromDBtoRAM(sourceID, Page.ProgData);
                    }
                }
                await getObjDataFromDBtoRAM(objId, Page.UserData);
                let customType = tableHeaderInfo.CustomType;
                if (customType.includes('user')) {
                    await tableGetAllUser(objId);
                }
                // ----- Set
                await setObjDataFromRAMtoScreen(objId, Page.UserData, { currentTarget: ele });
                break;
            case 'tree':
                // ----- Read
                let dicInfo = Page.objIDs[objId].dictionary;
                // console.log('dicInfo =', dicInfo);
                if (dicInfo && dicInfo.DataSource) {
                    console.log('Tree DataSource - Another');
                    // ----- 指定Data來源
                    let objData = {};
                    // --- Tree內容來源
                    objData.Source = {};
                    // 若為動態Obj，將CD替換為動態Obj CD
                    objData.Source.User = objId;
                    // 最原始的ObjID
                    objData.Source.Source = objId;
                    // --- 資料儲存位置
                    objData.User = dicInfo.DataSource;
                    await getObjDataFromDBtoRAM(dicInfo.DataSource, Page.ProgData); // 讀取資料來源
                    await setObjDataFromRAMtoScreen(objData, Page.ProgData, { currentTarget: ele });
                } else if (dicInfo && dicInfo.DataLocation && dicInfo.DataLocation.value == 'Database') {
                    console.log('Tree DataSource - Self ID');
                    // ----- 資料存在資料庫 > 也從資料庫讀回來
                    await getObjDataFromDBtoRAM(objId, Page.UserData); // 讀取資料來源
                    await setObjDataFromRAMtoScreen(objId, Page.UserData, { currentTarget: ele });
                }
                break;
            case 'codeEditor':
            case 'heading':
                await getObjDataFromDBtoRAM(objId, Page.UserData);
                await setObjDataFromRAMtoScreen(objId, Page.UserData, { currentTarget: ele });
                break;
            case 'image':
            case 'imageUploader':
                {
                    let fileSaveTo = getRamDicValue(objId, 'DataLocation.value');
                    if (fileSaveTo == 'Google') {
                        await getObjDataFromDBtoRAM(objId, Page.UserData);
                        let fileName = getObjDataFromRam(objId, Page.UserData);
                        let objIdDataPath = ObjIDtoDbPath(objId);
                        let targetFolder = objIdDataPath.collection + '/' + objIdDataPath.document + '/' + objIdDataPath.field;
                        const fullPath = `${targetFolder}/${fileName}`;

                        let fileUrl = null;

                        if (moduleMode) {
                            // --- Firestore v9 Modular API ---
                            const { getStorage, ref, getDownloadURL } = FirebaseApp;
                            let storage = getStorage(FirebaseApp.app);
                            getDownloadURL(ref(storage, fullPath))
                                .then((url) => { fileUrl = url; })
                                .catch((e) => { console.error("取得圖片失敗:", e); });
                        } else {
                            // --- Firestore v8 Namespaced / Compat API ---
                            try {
                                fileUrl = await Db.storage().ref().child(fullPath).getDownloadURL();
                            } catch (e) {
                                console.error('取得圖片失敗:', e);
                            }
                        }

                        if (fileUrl) {
                            // 直接設定 img 的 src
                            const img = document.querySelector(`#${objId} img`);
                            img.src = fileUrl;

                            if (objType == 'imageUploader') {
                                // --- 按鈕狀態
                                const btnDownloadOriginal = document.querySelector(`#${objId} #btnDownloadOriginal`);
                                if (btnDownloadOriginal) btnDownloadOriginal.disabled = false;
                                const btnEdit = document.querySelector(`#${objId} #btnEdit`);
                                if (btnEdit) btnEdit.disabled = false;
                                // --- 圖片狀態
                                const meta = document.querySelector(`#${objId} #meta`);
                                meta.textContent = `已載入：${fileName}`;
                                // --- 圖片Info
                                const info = document.querySelector(`#${objId} #info`);
                                // 3️⃣ 等待圖片載入完成
                                await new Promise((resolve, reject) => {
                                    img.onload = resolve;
                                    img.onerror = reject;
                                });

                                // 4️⃣ 取得寬高與 mime
                                const mime = img.src.split("?")[0].split(".").pop(); // 從副檔名簡單推測
                                const natural = {
                                    w: img.naturalWidth,
                                    h: img.naturalHeight
                                };

                                // 5️⃣ 格式化輸出
                                info.textContent = `${mime || "image"} · ${natural.w}×${natural.h}`;
                            }
                        }
                    }
                }
                break;
            default:
        }
        { // ----- 放選單內容
        }
        { // ----- 放資料
            // 總表不需放資料
        }
    }
}
async function ReadSetNrListData(options = {}) {
    let allNrListFile = [];
    let progKeys = Object.keys(Page.ProgData);
    for (const key of progKeys) {
        if (key.includes('NamingRule/') && key.includes('/List/List')) {
            let nr = key.split('/')[1];
            allNrListFile.push(nr);
        }
    }
    // console.log('allNrListFile =', allNrListFile);
    for (const fileName of allNrListFile) {
        setOptions(fileName); // 放選項
        await setNrFieldData(fileName);
    }
    function setOptions(nrName) {
        let parent = rtScreenRwGetParent(options);
        let allNrField = parent.querySelectorAll(`[whichNamingrule="${nrName}"]`);
        for (const field of allNrField) {
            const fieldType = field.getAttribute('fieldType');
            if (fieldType == 'select' || fieldType == 'datalist') {
                // for (let i = 0; i < allNrField.length; i++) {
                //     let field = allNrField[i]
                let objId = field.id;
                let nrInd = field.getAttribute('nrInd');
                if (nrInd) {
                    let indStr = nrInd.toString(16).toUpperCase().padStart(3, '0');
                    // 選單內容
                    let opt = Page.ProgData[`NamingRule/${nrName}/List/List`][`NamingRule${indStr}`];
                    // console.log('opt=', opt);
                    setValueToObj(objId, opt, options);
                } else { // 沒有的話是取得ID欄位
                }
            }
        }
    }
    async function setNrFieldData(nrName) {
        let parent = rtScreenRwGetParent(options);
        let classCnt = Page.ProgData[`NamingRule/${nrName}/List/List`].exClassCnt;
        for (let i = 0; i < classCnt; i++) {
            let indStr = i.toString(16).toUpperCase().padStart(3, '0');
            let fieldClass = `NamingRule${indStr}`;
            let ele = parent.querySelector(`.${fieldClass}[whichNamingrule="${nrName}"]`);
            if (ele) {
                let objId = ele.id;
                // console.log('objId =', objId);
                // await ReadSetObjectData(objId); // 用這個的話又會重置清單
                await getObjDataFromDBtoRAM(objId, Page.UserData);
                await setObjDataFromRAMtoScreen(objId, Page.UserData, options);
                // console.log('setOK',document.querySelector(`#${objId} select`)?.value);
                // 設定後面Filter
                nrFieldChangeProcess(objId);
            }
        }
        let allNrField = parent.querySelectorAll(`[whichNamingrule="${nrName}"]`);
        for (const field of allNrField) {
            let objId = field.id;
            let nrInd = field.getAttribute('nrInd');
            if (nrInd >= classCnt) { // 特性碼
                await getObjDataFromDBtoRAM(objId, Page.UserData);
                await setObjDataFromRAMtoScreen(objId, Page.UserData, options);
            }
        }
    }
    // -#- 用字典找要帶入的欄位
    async function ReadSetNrListDataOld() {
        let allNrListFile = [];
        let progKeys = Object.keys(Page.ProgData);
        // for (let i = 0; i < progKeys.length; i++) {
        //     let key = progKeys[i];
        for (const key of progKeys) {
            if (key.includes('NamingRule/') && key.includes('/List/List')) {
                let nr = key.split('/')[1];
                allNrListFile.push(nr);
            }
        }
        // console.log('allNrListFile =', allNrListFile);
        for (const fileName of allNrListFile) {
            setOptions(fileName); // 放選項
            await setNrFieldData(fileName);
        }
        function setOptions(nrName) {
            let allNrField = document.querySelectorAll(`[whichNamingrule="${nrName}"]`);
            for (const field of allNrField) {
                // console.log('field =', field);
                let objId = field.id;
                let nrInd = field.getAttribute('nrInd');
                if (nrInd) { // 沒有的話是取得ID欄位
                    let indStr = nrInd.toString(16).toUpperCase().padStart(3, '0');
                    // 選單內容
                    let options = Page.ProgData[`NamingRule/${nrName}/List/List`][`NamingRule${indStr}`];
                    // console.log('options=', options);
                    setValueToObj(objId, options);
                }
            }
        }
        async function setNrFieldData(nrName) {
            let classCnt = Page.ProgData[`NamingRule/${nrName}/List/List`].exClassCnt;
            for (let i = 0; i < classCnt; i++) {
                let indStr = i.toString(16).toUpperCase().padStart(3, '0');
                let fieldClass = `NamingRule${indStr}`;
                let ele = document.querySelector(`.${fieldClass}[whichNamingrule="${nrName}"]`);
                // console.log('ele =', ele);
                if (ele) {
                    let objId = ele.id;
                    // console.log('objId =', objId);
                    // await ReadSetObjectData(objId); // 用這個的話又會重置清單
                    await getObjDataFromDBtoRAM(objId, Page.UserData);
                    await setObjDataFromRAMtoScreen(objId, Page.UserData);
                    // 設定後面Filter
                    nrFieldChangeProcess(objId);
                }
            }
        }
        function isFlagAtId(objId) { // A2O
            if (objId.includes(`${System.IdPrefix}_NamingRule-`) && objId.includes('-List-List_NamingRule')) {
                return true;
            }
        }
    }
}
async function ReadSetDynamicObjectData(objId) { // A2O
    // Initial內設定一定從第一個開始讀
    // 先讀動態欄位再讀一般欄位

    // 讀Naming Rule
    let namingRule = Page.pageSetting.NamingRule;
    let NRpath = `/NamingRule/${namingRule}`;
    let NRdoc = await DBreadDocFromPath(NRpath);

    // 取得分類碼資訊
    let classInfo = NRdoc.TableInitial;
    let classCnt = classInfo.length;
    // console.log('幾個分類碼 ?', classCnt);

    // // 畫面上最後一個分類碼設定欄位
    // let lastClassIdPartial = System.IdPrefix + '_fromDyObj-' + classCnt;
    // let lastClassId = jQuery(`[id^="${lastClassIdPartial}"]`).attr('id');
    // // console.log('lastClassId =', lastClassId);

    // let lastClassPath = Page.ProgData[lastClassId];
    // let lastClassDoc = await DBreadDocFromPath(lastClassPath);
    // // console.log('lastClassPath =', lastClassPath);

    // // 取得特性碼資訊
    // let NRcharPath = lastClassDoc.DynamicObjects.Children[0];
    // let NRcharDoc = await DBreadDocFromPath(NRcharPath);
    // // console.log('NRcharDoc =', NRcharDoc);

    // let charCnt = NRcharDoc.tableCharacter.length;
    // console.log('幾個特性碼 ?', charCnt);

    let objData;
    let hasData = true;
    let nextID = objId;
    while (nextID && PLgetObjectByObjID(nextID)) {
        // console.log('--------------- ReadSetDynamicObjectData ---------------');
        // console.log('act ID =', nextID);
        let fromDyObjInd = isFromDynamicObj(nextID);
        // console.log('fromDyObjInd =', fromDyObjInd);

        if (fromDyObjInd == 1) { // 他是第一個分類碼
            // console.log('// 第一個分類碼');
            initialObjData(nextID);
            let thisPageNR = Page.pageSetting.NamingRule;
            let path = `/NamingRule/${thisPageNR}`;
            let rootDoc = await DBreadDocFromPath(path);
            // 他是元祖，且是繼承，所以只會有一個孩子，先取Array中的[0]
            let keys = Object.keys(rootDoc.DynamicObjects.Children);
            let thisDyCD = rootDoc.DynamicObjects.Children[keys[0]];
            // console.log('nextID =', nextID);
            // console.log('thisDyCD =', thisDyCD);
            let thisDyID = replaceObjCDwithDyCD(nextID, thisDyCD);
            objData.Source.User = thisDyID;
            // 記錄這人動態CD
            Page.ProgData[nextID] = thisDyCD;

            await ReadSetDynamicObject(objData);
            await listenObjFromDynamic(nextID);

            nextID = getNextCondition(nextID);
            // console.log('nextID =', nextID);

        } else if (hasData) {
            // --- 取前一個人被選到的Index，取得被選到的動態CD，設定這個人的值
            // 前一個人的ID
            let previousID = getPreviousCondition(nextID);
            // 前一個人的動態CD
            let previousDyCD = Page.ProgData[previousID];
            // 前一個人的動態ID
            // let previousDyID = replaceObjCDwithDyCD(previousID, previousDyCD);
            // 從RAM拿前一個人的DyObj資訊
            let previousDyInfo = Page.ProgData[previousDyCD];
            previousDyInfo = previousDyInfo.DynamicObjects.Children;
            // 前一個人被選到哪項？
            let previousSelVal = jQuery(`#${previousID}`).find('select').val();
            // console.log('previousSelVal =', previousSelVal);
            hasData = previousSelVal && (previousSelVal != '') && (previousSelVal != '_pleaseSelect');
            // console.log('前一個被選，所以我有資料 =', hasData);

            let previousSelId;
            let table = Page.ProgData[previousDyCD].TableClassNaming;
            for (let i = 0; i < table.length; i++) {
                if (table[i].ClassNaming.value == previousSelVal) {
                    previousSelId = table[i].ItemNum;
                }
            }
            let thisDyCD = previousDyInfo[previousSelId];
            // console.log('這個人的動態CD =', thisDyCD);

            if (fromDyObjInd <= classCnt) { // 分類碼 (不包含第一個)
                // console.log('// 分類碼');
                initialObjData(nextID);

                // 如果前一個人有被選，且選的這個已經分家 有CD了
                if (hasData && thisDyCD != '') {
                    // 這個人的動態ID
                    let thisDyID = replaceObjCDwithDyCD(nextID, thisDyCD);
                    objData.Source.User = thisDyID;
                    // 記錄這人動態CD
                    Page.ProgData[nextID] = thisDyCD;

                    await ReadSetDynamicObject(objData);
                    await listenObjFromDynamic(nextID);
                } else {
                    jQuery('#' + nextID).find('select').empty();
                }

                nextID = getNextCondition(nextID);
                // console.log('nextID =', nextID);

            } else if (fromDyObjInd > classCnt) { // 特性碼
                // console.log('// 特性碼');
                if (hasData && thisDyCD && thisDyCD != '') { // 有定好特性表了 (有些只設定好特性項目，還沒定特性碼)
                    // 讀特性碼設定表
                    let charData = await DBreadDocFromPath(thisDyCD);
                    let charsCD = charData.DynamicObjects.Children;
                    let charTable = charData.tableCharacter;
                    // console.log('特性碼們 =', charsCD);
                    for (let i = 0; i < charTable.length; i++) {
                        let charKey = charTable[i].ItemNum;
                        thisDyCD = charsCD[charKey];

                        if (thisDyCD != '' && nextID && PLgetObjectByObjID(nextID)) {
                            // console.log('act ID =', nextID);
                            initialObjData(nextID);
                            // 這個人的動態ID
                            let thisDyID = replaceObjCDwithDyCD(nextID, thisDyCD);
                            objData.Source.User = thisDyID;
                            // 記錄這人動態CD
                            Page.ProgData[nextID] = thisDyCD;

                            await ReadSetDynamicObject(objData);
                            // await listenObjFromDynamic(nextID);

                            nextID = getNextCondition(nextID);
                            // console.log('nextID =', nextID);
                        } else {
                            jQuery('#' + nextID).find('select').empty();
                            break;
                        }
                    }
                } else {
                    jQuery('#' + nextID).find('select').empty();
                }
            } else if (fromDyObjInd == 'arr') {
                // 這個ObjID是在Table Header裡，一次讀全部的特性碼

                // 前一個人的ID，特性碼的前一個為：最後一個分類碼
                let previousID = jQuery(`[id^="${System.IdPrefix}_fromDyObj-${classCnt}_"]`).attr('id');

                let tableData = [];
                if (hasData && thisDyCD && thisDyCD != '') { // 有定好特性表了 (有些只設定好特性項目，還沒定特性碼)
                    // 讀特性碼設定表
                    let charData = await DBreadDocFromPath(thisDyCD);
                    let charsCD = charData['DynamicObjects']['Children'];
                    // console.log('特性碼們 =', charsCD);
                    for (let i = 0; i < charsCD.length; i++) {
                        thisDyCD = charsCD[i];

                        if (thisDyCD != '' && nextID && PLgetObjectByObjID(nextID)) {
                            // console.log('act ID =', nextID);
                            initialObjData(nextID);
                            // 這個人的動態ID
                            let thisDyID = replaceObjCDwithDyCD(nextID, thisDyCD);
                            objData.Source.User = thisDyID;
                            // 記錄這人動態CD
                            Page.ProgData[nextID] = thisDyCD;

                            let temp = {};
                            // 記錄這人動態CD
                            tableData.push(temp);

                        } else {
                            jQuery('#' + nextID).find('select').empty();
                            break;
                        }
                    }
                }
                tableSetData(tableId);
            }
        } else if (!hasData) {
            // 他沒資料了
            // console.log('set option empty');
            jQuery('#' + nextID).find('select').empty();
            nextID = getNextCondition(nextID);
            // console.log('nextID =', nextID);
        }
    }

    // ---------------------------------------------------
    function initialObjData(objId) {
        objData = {};
        // --- 選單項目來源，94他的ID路徑，若為動態產生的Obj，則再分
        objData.Source = {};
        // 若為動態Obj，將CD替換為動態Obj CD
        objData.Source.User = objId;
        // 最原始的ObjID
        objData.Source.Source = objId;
        // --- User資料儲存位置，替換CD為Form CD
        objData.User = objId;
    }
    // 目前只支援select
    async function ReadSetDynamicObject(objData) {
        // console.log('objData =', objData);
        let objId = objData.Source.Source;
        let index = isFromDynamicObj(objId);
        // let obj = PLgetObjectByObjID(objId);
        // let objType = obj['widgetType'];
        // switch (objType) {
        //     case 'Form Field':
        //         let fieldType = obj['fieldType'];
        //         switch (fieldType) {
        //             case "checkbox":
        //             case "radio":
        //                 break;
        //             case "select":
        // -------------------------------------------------------------------------------- 只支援select
        // find parent form
        let ObjIdPath = Page.pageLayout['ObjIdPath'][objId];
        let parentObjIdPath = ObjIdPath.slice(0, ObjIdPath.length - 1);
        let parentObj = PLgetObjectByPath(parentObjIdPath);
        let parentObjID_split = parentObj['id'].split("_");
        let objId_split = objId.split("_");
        objId_split[1] = parentObjID_split[1]; //replace dbPath
        objId_split[2] = objId_split[2] + '#' + index;
        objData.User = objId_split.join("_");

        await getObjDataFromDBtoRAM(objData.Source.User, Page.ProgData);//讀取選單項目來源
        await setObjDataFromRAMtoScreen(objData.Source, Page.ProgData);
        if (Page.entryDoc) {
            await getObjDataFromDBtoRAM(objData.User, Page.UserData);//讀取USER資料來源
            // set時讀User Data, 放到Source ID
            await setObjDataFromRAMtoScreen(objData, Page.UserData);
        }
        // -------------------------------------------------------------------------------- 只支援select
        //                     break;
        //                 default:// text、number
        //                     await getObjDataFromDBtoRAM(objId, Page.UserData);//讀取USER資料來源
        //                     await setObjDataFromRAMtoScreen(objId, Page.UserData);
        //             }
        //             break;
        //         default:
        //         // Other Object Type
        //     }
        // }
    }
}



// ------------------------------ General ------------------------------
function ObjIDtoDbPath(objId) {
    /*
    let objDataPath = ObjIDtoDbPath(objId);
    --- Output ---
    Object : {
        collection: "C/D/C",
        document: "D",
        field: "F-F-F"
    };
    */
    let entryDoc = Page.entryDoc;
    if (UserInput.currentEntry) entryDoc = UserInput.currentEntry;

    try {
        let err = false;

        // 0:Prefix 1:CD路徑 2:F路徑
        let fullObjID = objId.split('_');

        let dbPathSplit = fullObjID[1].split('-'); // CD
        // ---------- 帶入entryDoc & smEntryPoint
        let zzzInd = 0;
        for (let pathIndex = 0; pathIndex < dbPathSplit.length; pathIndex++) {
            if (dbPathSplit[pathIndex] == 'ZZZ') {
                if (Boolean(entryDoc)) {
                    if (Page.smEntryPoint && Page.smEntryPoint.length) {
                        dbPathSplit[pathIndex] = Page.smEntryPoint[zzzInd]; // replace docName with docId
                        zzzInd++;
                    } else {
                        dbPathSplit[pathIndex] = entryDoc; // replace docName with docId
                    }
                } else {
                    // 220628 註解掉error部分，之後確保entryDoc都有
                    // err = true;
                }
            }
        }
        // ---------- 取得Doc Name
        let docName = '';
        if (dbPathSplit.length % 2 == 0) { // CD為偶數
            docName = dbPathSplit.pop();
            if (docName == 'ZZZ') { // 這邊應該不會被執行到??
                if (Boolean(entryDoc)) {
                    if (Page.smEntryPoint && Page.smEntryPoint.length) {
                        docName = Page.smEntryPoint[Page.smEntryPoint.length - 1]; // replace docName with docId
                    } else {
                        docName = entryDoc; // replace docName with docId
                    }
                }
            }
        }
        // ---------- 處理F
        let fieldFullPath = fullObjID[2];
        // ---------- 結果
        let objDataPath = {};
        if (err) { // 目前這邊永遠不會執行到
            objDataPath.collection = '';
            objDataPath.document = '';
            objDataPath.field = '';
        } else {
            objDataPath.collection = dbPathSplit.join('/');
            objDataPath.document = docName;
            objDataPath.field = fieldFullPath;
        }
        return objDataPath;
    } catch (e) {
        // console.log('getObjIdDbPath objId=', objId, ' err=', e);
        let objDataPath = {
            collection: '',
            document: '',
            field: ''
        };
        return objDataPath;
    }
}
async function getDocumentName() { // 會直接寫到Page.entryDoc
    // let documentName = null;
    if (Page.entryDoc && Page.entryDoc != '') {
        // 從總表進入的文件名稱
        // documentName = Page.entryDoc;
    } else {
        // 沒有文件號碼時 > 讀字典找ObjID欄位 > 若ObjID欄位沒值 > 讀字典看他的值從哪來
        let objIdFieldId = Page.docIdField;
        // console.log('objIdFieldId =', objIdFieldId);
        if (objIdFieldId) { // 若這頁有DocID的欄位
            let value = getObjValueFromScreen(objIdFieldId);
            // console.log('value =', value);
            if (!value) { // 若ObjID欄位沒值 > Get Part Number
                const res = await numberGenerator();
                let docId;
                if (res == 'insufficientConditions') { // 取得ID的條件不足 (可能有分類碼/特性碼未填)
                    // 用隨機碼
                    docId = generateDocId();
                } else { // 成功取得料號
                    docId = res;
                    setValueToObj(objIdFieldId, res);
                }
                Page.entryDoc = docId;
            } else { // 有值
                if (isObject(value)) {
                    value = value.value;
                }
                Page.entryDoc = value;
            }
        } else {
            // 沒有設定ObjID欄位，用隨機碼
            Page.entryDoc = generateDocId();
        }
    }
    console.log('getDocumentName =', Page.entryDoc);
    if (Page.smEntryPoint) {
        for (let i = 0; i < Page.smEntryPoint.length; i++) {
            if (!Page.smEntryPoint[i]) {
                Page.smEntryPoint[i] = Page.entryDoc;
            }
        }
    }
    // return documentName;

    function generateDocId() {
        return 'D' + generateTemporaryId('noPrefix');
    }
}
function getElementWithId(target) { // 已有node，找ID所在的Node(因為所有attr資訊都在這)
    if (target) {
        if (target.id && isValidId(target.id)) {
            return target;
        }

        let closest = target.closest(`[id^="${System.IdPrefix}_"]`);
        if (closest && isValidId(closest.id)) {
            return closest;
        }
    }
    return null;
}



// ------------------------------ Register Transfer ------------------------------
// ----- BoF
async function getObjDataFromDBtoRAM(objId, ramEntry, options) { // R_DB W_RAM // 從資料庫讀資料存到RAM(按結構存)
    // --- Example --- await getObjDataFromDBtoRAM(objId, Page.UserData);

    // let documentName = await getDocumentName();
    // console.log('/// getObjDataFromDBtoRAM =', objId);
    let objIdDataPath = ObjIDtoDbPath(objId); // 取得objId路徑
    let ramPath;
    ramPath = `${objIdDataPath.collection}/${objIdDataPath.document}`;
    // console.log('R-f-DB W-2-RAM ramPath =', ramPath);

    if (Boolean(ramPath)) {
        if (ramPath in ramEntry) { // 路徑已存在，忽略讀取
        } else { // 路徑不存在，從資料庫讀取放到RAM
            let docPath = '';
            let docId = '';

            let pathSplit = ramPath.split('/');
            if (pathSplit.length == 1) {
                docId = Page.entryDoc;
                docPath = ramPath;
            } else {
                if (pathSplit.length % 2 == 1) {
                    docId = 'Latest_0'; // (YS)暫定! 多檔分割重組
                    docPath = ramPath;
                } else {
                    docId = pathSplit.pop();
                    docPath = pathSplit.join('/');
                }
            }

            switch (options?.mode) { // 依Mode調整路徑
                case 'loadDraft':
                    docPath = `${docPath}/${docId}/Temporary`;
                    if (User.currUserID) {
                        docId = User.currUserID;
                    } else {
                        docId = 'Anonymous';
                    }
                    break;
                case 'TempDictionary':
                    docPath = `pageSettings/${Page.pageID}/TempDictionary`;
                    break;
                default:
            }

            if (!Boolean(ramEntry[ramPath]))
                ramEntry[ramPath] = {};

            // console.log('ramPath =', ramPath);
            // console.log('docPath =', docPath);
            // console.log('docId =', docId);

            // ----- 讀取DB
            if (Boolean(docId)) {
                if (moduleMode) {
                    // --- Firestore v9 Modular API ---
                    let readDoc = await dbGetDocument(Db, docPath, docId);
                    if (readDoc)
                        ramEntry[ramPath] = readDoc.data();
                    else
                        ramEntry[ramPath] = {}; //doc unexist, create empty object
                } else {
                    // --- Firestore v8 Namespaced / Compat API ---
                    await Db.firestore().collection(docPath).doc(docId).get()
                        .then((doc) => {
                            if (doc.exists) {
                                // console.log('doc.data() =', doc.data());
                                ramEntry[ramPath] = doc.data();
                            } else {
                                ramEntry[ramPath] = {}; //doc unexist, create empty object
                            }
                        })
                        .catch(function (e) {
                            console.log('check docId=' + dbDocId + ' err=' + e);
                            return false;
                        });
                }
            } else { // 多檔案讀取
                // await Db.firestore().collection(docPath).get()
                //     .then(async function (snapshot) {
                //         snapshot.docs.forEach(function (doc) {
                //             if (doc.id.includes('Latest_')) {
                //                 let dataKeys = Object.keys(doc.data());
                //                 if (dataKeys.length > 0) {
                //                     //淺層複製
                //                     ramEntry[ramPath] = Object.assign(ramEntry[ramPath], doc.data());
                //                 }
                //             }
                //         });
                //     })
                //     .catch(function (e) {
                //         console.log('check docId=' + dbDocId + ' err=' + e);
                //         return false;
                //     });
            }
        }
    } else {
        return false;
    }
}
async function setObjDataFromRAMtoScreen(objId, ramEntry, options = {}) { // R_RAM W_Screen // 將值填到畫面，ramEntry : 要填的資料從哪來
    // --- Example --- setObjDataFromRAMtoScreen(objId, Page.UserData);

    let targetObjID = objId;
    if (isObject(objId)) {
        targetObjID = objId.Source;
        if (isObject(objId.Source)) {
            targetObjID = objId.Source.Source;
        }
        objId = objId.User;
    }
    // console.log('讀資料 :', objId); // User
    // console.log('設定到 :', targetObjID); // Source
    let objIdDataPath = ObjIDtoDbPath(objId);
    if (Boolean(objIdDataPath.collection) && Boolean(objIdDataPath.field)) {
        let objIdData = getObjDataFromRam(objId, ramEntry);
        // console.log('資料 =', objIdData);
        if (objIdData) {
            setValueToObj(targetObjID, objIdData, options);
        }
    }
}
async function saveAllObjDataToDB(saveType = 'SaveAsDraft', options = {}) { // R_RAM W_DB // 儲存所有欄位資料
    /* saveType (這些與saveBof裡的mode共用)
        RevisionHistory
        SaveDirect(直接儲存)
        SaveAsDraft(未完暫存)
        SaveForReview(儲存送審)
        oldPartNumberData(#不須指定，自動判斷)
        (未使用)givenRamEntry(直接指定一個放好資料的Pointer)
    */
    /* return structure
    {
        "success": true,
        "data": { // data 只存成功的結果
            "id": 1,
            "name": "Alice",
            "email": "alice@example.com"
        },
        "error": null
    }
    {
        "success": false,
        "data": null,
        "error": {
            "code": "NOT_FOUND",
            "message": "No matching record to delete."
        }
    }
    Error Code ex:
    INVALID_INPUT	無效的輸入資料
    NOT_FOUND	查無資料
    DUPLICATE_ENTRY	資料已存在，無法重複插入
    DB_CONNECTION_FAIL	資料庫連線失敗
    QUERY_ERROR	SQL 查詢錯誤
    TRANSACTION_FAIL	交易失敗
    */
    let entry = Page.UserData;
    if (options.specificRamEntry) entry = options.specificRamEntry;

    { // ----- Activity Before Save // 要再改，page/popup dependent
        const funcName = `activityBeforeSave`;
        if (typeof window[funcName] === 'function') {
            await window[funcName](saveType, UserInput.ActiveObjID); // 有的話執行
        } else { // function 不存在
        }
    }

    let keys = Object.keys(entry);
    try {
        if (moduleMode) {
            // --- Firestore v9 Modular API ---
            const { runTransaction } = FirebaseApp;
            await runTransaction(Db, async (t) => {
                await promiseAll(sub_saveObjDataToDB, keys, saveType);
            });
        } else {
            // --- Firestore v8 Namespaced / Compat API ---
            await Db.firestore().runTransaction(async t => {
                await promiseAll(sub_saveObjDataToDB, keys, saveType);
            });
        }
        // ----- 存File Browser檔案
        if (saveType == 'SaveDirect' || saveType == 'SaveAsDraft') {
            await uploadAllFileBrowserData(saveType);
        }
        return {
            success: true,
            data: {},
            error: null
        };
    } catch (e) {
        console.log('Transaction failure:', e);
        return {
            success: false,
            data: null,
            error: {
                code: 'TRANSACTION_FAIL',
                message: e
            }
        };
    }

    async function sub_saveObjDataToDB(docRamKey, saveType) {
        let docPath = '';
        let docId = '';
        { // ----- 解析路徑
            let pathSplit = docRamKey.split('/');
            if (pathSplit.length == 1) { // (不會有這情況?)
                docPath = docRamKey;
                docId = Page.entryDoc;
            } else if (docRamKey == 'System/usedCodes/usedCodes') {
                // 特殊處理 : 系統用的Document
                docPath = docRamKey;
                docId = null;
            } else if (pathSplit.length % 2 == 1) { // (不會有這情況?)
                docPath = docRamKey;
                docId = 'Latest_0';
            } else {
                docId = pathSplit.pop();
                docPath = pathSplit.join('/');
            }
        }
        // ----- 以下狀況不存
        if (!isValidFirebaseStoragePath(docPath, docId)) return;

        let writeData = entry[docRamKey];
        { // ----- Old Part Number Document
            if (writeData._newPartNumber) { // 若有新料號flag > 代表此為舊料號 > 存到Collection : oldPartNumberData
                saveType = 'oldPartNumberData';
            }
        }
        // console.log('saveType :', saveType, ':', docRamKey);

        switch (saveType) { // ----- 依Save Type調整DB路徑
            case 'RevisionHistory': // 存到相同CD下的RevisionHistory，DocID用版本號
                {
                    docPath = `${docPath}/${docId}/RevisionHistory`;
                    let oldVerCode = writeData.autoSaveVerCode;
                    if (!oldVerCode) { // Cover舊資料沒版本號
                        docId = '0.0.0';
                    } else {
                        docId = oldVerCode;
                    }
                }
                break;
            case 'SaveDirect': // 直接存到指定CD
                if (!writeData.Status) { // 狀態為編修中，之後要依BOP調整
                    writeData.Status = {
                        value: 'Editing'
                    };
                }
                break;
            case 'SaveForReview': // 存到相同CD下的Reviewing
                {
                    docPath = `${docPath}/${docId}/Reviewing`;
                    docId = 'Reviewing';
                }
                break;
            case 'SaveAsDraft': // 存到相同CD下的Temporary，Doc名稱為Current User ID
                // if (!writeData.Status) { // 狀態為草稿
                //     writeData.Status = 'Draft';
                // }
                writeData.Status = 'Draft';
                if (User.currUserID) {
                    writeData._author = User.currUserID; // 誰暫存這份文件
                } else { // 不登入即可使用的情況
                    writeData._author = 'Anonymous'
                }
                docPath = `${docPath}/${docId}/Temporary`;
                docId = writeData._author;
                break;
            case 'oldPartNumberData': // 存到相同Collection下的/oldPartNumberData/oldPartNumberData
                {
                    // 刪除原本位置的
                    // console.log('刪除原本位置的 =', docPath, docId);
                    await dbDeleteDocument(Db, docPath, docId);
                    // 
                    docPath = `${docPath}/oldPartNumberData/oldPartNumberData`;
                }
                break;
            default:
        }


        let objIdDocId = '';
        { // ----- 檢查doc是否存在
            if (!docId) { // 沒有Doc ID > 用.add，由firebase自動assign Doc ID
                objIdDocId = null;
            } else {
                let readDoc = await dbGetDocument(Db, docPath, docId);
                if (readDoc) { objIdDocId = readDoc.id; }
            }
        }

        // ----- 儲存時紀錄儲存日期、編修人員、文件版本號
        if (!docRamKey.includes('summarySearchField/')) { // 總表清單不用存這些資訊
            switch (saveType) {
                case 'RevisionHistory':
                    // 沿用原資料
                    break;
                case 'SaveDirect':
                case 'SaveForReview':
                    // 儲存日期
                    writeData.autoSaveSaveDateTime = new Date();
                    // 編修人員
                    writeData.autoSaveEditor = User.currUserID;
                    // 文件版本號
                    verCodeProc(writeData);
                    break;
                case 'SaveAsDraft':
                    // 儲存日期
                    writeData.autoSaveSaveDateTime = new Date();
                    // 編修人員
                    writeData.autoSaveEditor = User.currUserID;
                    break;
                case 'oldPartNumberData':
                    break;
                default:
            }
        }
        { // ----- 處理TimeStamp
            if (Object.keys(writeData).includes('_checkinDate')) {
                let checkinDate = writeData._checkinDate;
                let timestamp = new Date(checkinDate.seconds * 1000 + checkinDate.nanoseconds / 1e6);
                if (timestamp && timestamp != 'Invalid Date') {
                    writeData._checkinDate = timestamp;
                }
            }
        }
        { // ----- 處理系統用的 : usedCodes
            let relatedDocs = keys.filter(item => item !== docRamKey); // 刪除自己
            // 刪除'summarySearchField/'開頭的
            relatedDocs = relatedDocs.filter(item => !item.startsWith('summarySearchField/'));
            writeData.relatedDocs = relatedDocs;
        }
        { // ----- 開始存進資料庫
            if (objIdDocId == null) { // 使用add建立新檔
                await dbAddDocument(Db, docPath, writeData);
            } else if (objIdDocId == '') { // doc unexist，使用set建立新檔
                await dbSetDocument(Db, docPath, docId, writeData);
            } else if (Boolean(objIdDocId)) { // doc exist，使用update更新
                await dbUpdateDocument(Db, docPath, docId, writeData);
            } else {
                // console.log('objIdDocId unexist');
            }
        }
    }
    function isValidFirebaseStoragePath(docPath, docId) {
        let path = `${docPath}/${docId}`;
        let validPath = true;

        // ----- 路徑不能為空或僅為 "/"
        if (!path || path.trim() === '/' || path.trim() === '') validPath = false;

        // ----- 路徑不能以 "/" 開頭或結尾（除非是合法目錄名結構）
        if (path.startsWith('/') || path.endsWith('/')) validPath = false;

        // Firebase Storage 中禁止的字元：# [ ] * ? 等（根據官方規範）
        // const invalidChars = /[#\[\]*?]/;
        // if (invalidChars.test(path)) validPath = false;

        // ----- 有ZZZ且沒正確帶入DocID
        if (docPath.includes('/ZZZ') || docId == 'ZZZ') validPath = false;

        // console.log(`path : ${path} OK?`, validPath);
        return validPath;
    }
    function verCodeProc(writeData) {
        try {
            let verCode = writeData.autoSaveVerCode;
            if (!verCode || verCode.split('.').length !== 3) verCode = '0.0.0';
            let split = verCode.split('.');
            let indexMap = {
                Major: 0,
                Minor: 1,
                Patch: 2,
            };
            if (options.ChangeType) {
                let ind = indexMap[options.ChangeType.value];
                split[ind] = parseInt(split[ind], 10) + 1;
                for (let i = ind + 1; i < split.length; i++) {
                    split[i] = 0; // 重置後面的碼
                }
                writeData.autoSaveDescriptionOfChanges = options.DescriptionOfChanges;
            } else { // 沒彈出確認的話直接最後碼+1
                let lastInd = split.length - 1;
                split[lastInd] = parseInt(split[lastInd], 10) + 1;
            }
            verCode = split.join('.');
            writeData.autoSaveVerCode = verCode;
        } catch (e) {
            console.error(e);
            if (!writeData.autoSaveVerCnt || isNaN(writeData.autoSaveVerCnt)) {
                writeData.autoSaveVerCnt = 0;
            } else {
                writeData.autoSaveVerCnt = writeData.autoSaveVerCnt + 1;
            }
            writeData.autoSaveVerCode = `0.0.${writeData.autoSaveVerCnt}`;
        }
    }
}
// ----- Local
// RAM RW
function getObjDataFromRam(objId, ramEntry, settings) {
    if (!ramEntry) ramEntry = Page.UserData;
    let objIdDataPath = ObjIDtoDbPath(objId);
    if (Boolean(objIdDataPath.collection) && Boolean(objIdDataPath.field)) {
        // ----- Get RAM Path : C/D
        let ramPath;
        if (Boolean(objIdDataPath.document)) {
            ramPath = `${objIdDataPath.collection}/${objIdDataPath.document}`;
        } else {
            ramPath = objIdDataPath.collection;
        }
        let dataEntry = ramEntry[ramPath];
        let fields = objIdDataPath.field.split('-');
        // ----- 處理語言
        if (settings == 'full') { // 固定讀完整資料
        } else { // 看這筆資料是不是要依語言不同讀不同值出來顯示 (從RAM取的時候就挑語系)
            let dicData = getRamDic(objId);
            if (dicData && dicData.FieldGeneralFunction && dicData.FieldGeneralFunction.value == 'langData') {
                if (Page.objIDs[objId].objTypes.includes('Table')) {
                    // 看裡面Header有沒有設定"依語系"
                } else {
                    fields.push(System.langCode);
                }
            }
        }
        // ----- 開始從RAM拿資料
        let data = dataEntry;
        let dataArr = [];
        if (dataEntry) { // -#- 共用getDataFromEntry?
            let keys = Object.keys(dataEntry);
            let needTransMaptoArr = false;
            for (let i = 0; i < fields.length; i++) {
                let field = fields[i];
                if (Object.keys(data).length) {
                    // ----------------------
                    if (field in data) {
                        if (isValidValue(data[field])) {
                            data = data[field];
                        } else {
                            data = {};
                        }
                    } else if (Array.isArray(data)) { // -#- 用途?
                        // console.log('data is Array =', data);
                        for (let j = 0; j < data.length; j++) {
                            dataArr.push(data[j][field]);
                        }
                        data = dataArr;
                    } else {
                        return null;
                    }
                    // ----------------------
                } else {
                    return null;
                }
            }
        } else {
            return null;
        }
        // ----- 處理語言
        // console.log('處理語言 :', objId);
        if (settings == 'full') { // 固定讀完整資料
        } else { // 處理語系
            let newData = structuredClone(data); // 避免改到RAM裡的 (-#-要往外移至let data = dataEntry;也Clone?)
            let ele = document.getElementById(objId);
            if (Page.objIDs[objId] && ele && ele.getAttribute('objecttype') == 'Table' && data && Array.isArray(data) && data.length) {
                // 原if內條件 : Page.objIDs[objId].objTypes && Page.objIDs[objId].objTypes.includes('Table') // 動態產生的Obj沒有經過Initial，沒有"objTypes"資訊
                // console.log('它的內容要依語系 ?', objId);
                // 看裡面Header有沒有設定"依語系"
                let res = tableGetHeaderID(objId);
                let keys = res.colKeys;
                let generalFunction = res.generalFunction;
                for (let i = 0; i < generalFunction.length; i++) {
                    // console.log(keys[i], '依語系 ?', generalFunction[i]);
                    if (generalFunction[i] == 'langData') {
                        let key = keys[i]; // 這個Key值要依語系存取
                        let objIdDataPath = ObjIDtoDbPath(key);
                        let fields = objIdDataPath.field.split('-');
                        for (let j = 0; j < newData.length; j++) {
                            let rowData = newData[j];
                            // 250220 fix for Naming Rule
                            let fullData = getDataFromEntry(rowData, fields);
                            if (isObject(fullData)) { // 若Data是Map = 已存成語言格式
                                let lanData = getDataFromEntry(rowData, fields.concat(System.langCode));
                                putDataIntoEntry(rowData, fields, lanData);
                                newData[j] = rowData;
                            } else { // 不是語言格式則直接用原資料
                            }
                            // 250220 Obsolete
                            // let lanData = getDataFromEntry(rowData, fields.concat(System.langCode));
                            // if (isValidValue(lanData)) { // 沒語言資料的話直接用原資料
                            //     putDataIntoEntry(rowData, fields, lanData);
                            //     newData[j] = rowData;
                            // }
                        }
                    }
                }
            }
            data = newData;
        }

        return data;
    } else {
        return null;
    }
}
function moveObjDataToRam(objId, objIdValue, specificRamEntry) { // 用objId找到在RAM中的儲存位置並存入Data
    let targetObjId;
    try {
        let obj = PLgetObjectByObjID(objId);
        let objType = obj?.widgetType;
        let fieldType = obj?.fieldType;
        if ((objType == 'Form Field' && fieldType == 'select') || // 下拉選單 選項來源與儲存路徑不同(選單項目由其他地方讀來)
            (objType == 'Form Field' && isNrListField(objId)) // 是NR欄位(但不是下拉選單)，跟下拉一樣的處理方式
        ) {
            let objIdPath = Page.pageLayout.ObjIdPath[objId];
            let parentObjPath = objIdPath.slice(0, objIdPath.length - 1);
            let parentObj = PLgetObjectByPath(parentObjPath);
            let parentObjId = parentObj.id;
            if (isValidId(parentObjId)) {
                let parentObjID_split = parentObjId.split('_');
                let objId_split = objId.split('_');
                objId_split[1] = parentObjID_split[1]; // replace dbPath

                let index = isFromDynamicObj(objId);
                if (index > 0) {
                    objId_split[2] = objId_split[2] + '#' + index;
                }
                // 選單Source與User相同，則需存它的Source
                if (Array.isArray(objIdValue)) {
                    objId_split[2] = objId_split[2] + '#Src';
                }
                targetObjId = objId_split.join('_');
            } else {
                targetObjId = objId;
            }
        } else {
            targetObjId = objId;
        }
        /* 241106 Obsolete
        switch (objType) {
            case 'Form Field':
                switch (fieldType) {
                    case 'select':
                        // 處理畫面objId 選項來源與儲存路徑不同
                        let ObjIdPath = Page.pageLayout['ObjIdPath'][objId];
                        let parentObjIdPath = ObjIdPath.slice(0, ObjIdPath.length - 1);
                        let parentObj = PLgetObjectByPath(parentObjIdPath);
                        let parentObjID_split = parentObj['id'].split("_");
                        let objId_split = objId.split("_");
                        objId_split[1] = parentObjID_split[1]; //replace dbPath

                        let index = isFromDynamicObj(objId);
                        if (index > 0) {
                            objId_split[2] = objId_split[2] + '#' + index;
                        }

                        // 選單Source與User相同，則需存它的Source
                        if (Array.isArray(objIdValue)) {
                            objId_split[2] = objId_split[2] + '#Src';
                        }

                        targetObjId = objId_split.join("_");
                        break;
                    default: // checkbox、radio、fileBrowser
                        targetObjId = objId;
                }
                break;
            default: // Other Widget Type
                targetObjId = objId;
        }*/

        let targetEntry;
        if (specificRamEntry) {
            targetEntry = specificRamEntry;
        } else {
            targetEntry = Page.UserData;
        }

        if (targetObjId) {
            let objIdDataPath = ObjIDtoDbPath(targetObjId);
            ramPath = `${objIdDataPath.collection}/${objIdDataPath.document}`;
            if (!(ramPath in targetEntry)) {
                targetEntry[ramPath] = {};
            }
            let entry = targetEntry[ramPath];
            let fields = objIdDataPath.field.split('-');

            // ---------- 看這筆資料是不是要依語言不同存入不同值 (放到RAM時才依語系結構放)
            let dicData = getRamDic(targetObjId);
            if (objType == 'Table') {
                let res = tableGetHeaderID(objId);
                let keys = res.colKeys;
                let generalFunction = res.generalFunction;
                let oldData = getObjDataFromRam(targetObjId, Page.UserData, 'full');

                for (let i = 0; i < generalFunction.length; i++) { // 看裡面Header有沒有設定"依語系"
                    if (generalFunction[i] == 'langData') {
                        let key = keys[i]; // 這個Key值要依語系存取
                        let path = ObjIDtoDbPath(key);
                        let fields = path.field.split('-');
                        // ///// 把它改成語系格式
                        for (let j = 0; j < objIdValue.length; j++) {
                            let rowData = objIdValue[j];
                            let lanData = getDataFromEntry(rowData, fields);
                            putDataIntoEntry(rowData, fields.concat(System.langCode), lanData);
                            if (oldData) { // ///// 和舊資料比對
                                let oldDataRow = findRowInOldData(oldData, rowData); // dataPointer
                                let lanDataFull_o = getDataFromEntry(oldDataRow, fields);
                                let lanDataFull_n = getDataFromEntry(rowData, fields);
                                if (isValidValue(lanDataFull_o)) { // 沒語言資料的話直接用原資料
                                    lanDataFull_n = { ...lanDataFull_o, ...lanDataFull_n };
                                    putDataIntoEntry(rowData, fields, lanDataFull_n);
                                }
                            }
                            // 
                            objIdValue[j] = rowData;
                        }
                    }
                }
            } else {
                if (dicData.FieldGeneralFunction && dicData.FieldGeneralFunction.value == 'langData') {
                    fields.push(System.langCode);
                }
            }

            // ---------- 開始放進RAM // 250207 改共用putDataIntoEntry
            putDataIntoEntry(entry, fields, objIdValue);
            /*
            for (let index = 0; index < fields.length; index++) {
                let key = fields[index];
                if (index == (fields.length - 1)) {
                    entry[key] = objIdValue; //資料存入
                } else {
                    if (key in entry) {
                        if (!isObject(entry[key])) { entry[key] = {}; } // 250115 Add，entry必需要是Map，可能因為原本不是語言帶入欄位後來改為是，所以原本為String之類的
                        entry = entry[key];//路徑存在,更新entry
                    } else {
                        entry[key] = {};//路徑不存在,建立entry
                        entry = entry[key];
                    }
                }
            }
            */

            // Table轉格式 > 放入RAM
            if (objType == 'Table') {
                let tableDataMap = tableDataArrayToMap(objIdValue);
                // --- table data儲存位置 : 往下C:tableId, D:-#-暫時先用tableId Field Name，之後要分割成多檔案時須改
                let tableRamPath = `${objIdDataPath.collection}/${objIdDataPath.document}/${objIdDataPath.field}/${objIdDataPath.field}`;
                if (!targetEntry[tableRamPath]) { targetEntry[tableRamPath] = {}; }
                let tableEntry = targetEntry[tableRamPath];
                // --- 開始放入Table Data Entry
                // merge two objects : const merged = { ...obj1, ...obj2 }; // x from obj2 overwrites x from obj1
                targetEntry[tableRamPath] = { ...tableEntry, ...tableDataMap };
            }
        }
    } catch (e) {
        console.log('moveObjIdDataToRam err=', e);
    }

    function findRowInOldData(oldData, newDataRow) {
        let oldDataRow;
        for (let i = 0; i < oldData.length; i++) {
            if (oldData[i]._rowId == newDataRow._rowId) {
                oldDataRow = oldData[i];
                break;
            }
        }
        return oldDataRow;
    }
}
// 畫面RW
function getObjValueFromScreen(objId, options = {}) {
    // console.log('--- get Value ID =', objId);
    if (!isValidId(objId)) { return null; }
    let value = null;

    let parent = rtScreenRwGetParent(options);
    let object = parent.querySelector(`#${objId}`);
    // ----- 取得 widgetType
    let objType, objInLayoutTree;
    if (object) { // 1. 用Attribute
        objType = object.getAttribute('objectType');
        let elePath = object.getAttribute('elePath');
        if (elePath) {
            elePath = JSON.parse(elePath);
            objInLayoutTree = PLgetObjectByPath(elePath);
        }
    } else { return null; }
    // 2. 用PageLayout
    if (!objInLayoutTree) objInLayoutTree = PLgetObjectByObjID(objId);
    if (!objInLayoutTree) { return null; }

    if (!objType) objType = objInLayoutTree.widgetType;


    // console.log('objType =', objType);
    switch (objType) {
        case 'Form Field':
            let fieldType = objInLayoutTree.fieldType;
            // console.log('fieldType =', fieldType);
            switch (fieldType) {
                case 'checkbox':
                    { // 250611 pure JS
                        value = [];
                        let obj = object.querySelectorAll('input:checked');
                        for (let i = 0; i < obj.length; i++) {
                            // value.push(obj[i].value); // 25091918 原本valArr 變 objArr
                            // console.log('input =', obj[i]);
                            const input = obj[i];
                            const inputId = input.id
                            const label = object.querySelector(`label[for="${inputId}"]`); // label
                            value.push({
                                text: label.textContent.trim(),
                                value: input.value
                            });
                        }
                    }
                    break;
                case 'radio':
                case 'radiobox': // -#- 改成Object
                    {
                        let checked = object.querySelector('input[type="radio"]:checked');
                        if (!checked) { // 沒有選中的項目
                            value = null;
                        } else {
                            let optionGroup = checked.closest('.elementor-field-option');
                            let radioId = checked.id;
                            let label = optionGroup.querySelector(`label[for="${radioId}"]`);
                            let text = label.textContent;
                            let val = checked.value;
                            // -----
                            value = {
                                text: text,
                                value: val
                            };
                        }
                    }
                    break;
                case 'advRadioCheckbox':
                    {
                        let objType2nd = objInLayoutTree.fieldType2nd;
                        // console.log('objType2nd =', objType2nd);
                        if (!objType2nd) {
                            objType2nd = 'radio'; // Component Default Value
                        }
                        switch (objType2nd) {
                            case 'radio':
                                let checked = object.querySelector('input.mainFieldInput:checked');
                                if (!checked) { // 沒有選中的項目
                                    value = null;
                                } else {
                                    let radioId = checked.id;
                                    let label = object.querySelector(`label[for="${radioId}"]`);
                                    let text = label.textContent;
                                    let val = checked.value;
                                    // ----- innerField
                                    let group = checked.closest('.optionGroup');
                                    let innerField = group.querySelector('span.innerField');
                                    let innerVal = getInnerFieldVal(innerField);
                                    // -----
                                    value = {
                                        text: text,
                                        value: val,
                                        subs: innerVal,
                                    };
                                }
                                break;
                            case 'checkbox':
                                value = [];
                                let allChecked = object.querySelectorAll('input.mainFieldInput:checked');
                                for (let i = 0; i < allChecked.length; i++) {
                                    let checked = allChecked[i];
                                    let radioId = checked.id;
                                    let label = object.querySelector(`label[for="${radioId}"]`);
                                    let text = label.textContent;
                                    let val = checked.value;
                                    // ----- innerField
                                    let group = checked.closest('.optionGroup');
                                    let innerField = group.querySelector('span.innerField');
                                    let innerVal = getInnerFieldVal(innerField);
                                    // -----
                                    value.push({
                                        text: text,
                                        value: val,
                                        subs: innerVal,
                                    });
                                }
                                if (!value.length) {
                                    value = null;
                                }
                                break;
                            default:
                        }
                        function getInnerFieldVal(innerField) {
                            let value; // innerVal
                            let innerType = innerField.getAttribute('innerType');
                            switch (innerType) {
                                case 'na':
                                    value = null;
                                    break;
                                case 'radio':
                                    {
                                        let checked = innerField.querySelector(`input.innerFieldInput:checked`);
                                        if (!checked) { // 沒有選中的項目
                                            value = null;
                                        } else {
                                            let radioId = checked.id;
                                            let label = innerField.querySelector(`label[for="${radioId}"]`);
                                            let text = label.textContent;
                                            let val = checked.value;
                                            value = {
                                                text: text,
                                                value: val
                                            };
                                        }
                                    }
                                    break;
                                case 'checkbox':
                                    {
                                        value = [];
                                        let allChecked = innerField.querySelectorAll(`input.innerFieldInput:checked`);
                                        for (let i = 0; i < allChecked.length; i++) {
                                            let checked = allChecked[i];
                                            let radioId = checked.id;
                                            let label = innerField.querySelector(`label[for="${radioId}"]`);
                                            let text = label.textContent;
                                            let val = checked.value;
                                            // -----
                                            value.push({
                                                text: text,
                                                value: val
                                            });
                                        }
                                        if (!value.length) {
                                            value = null;
                                        }
                                    }
                                    break;
                                case 'text':
                                case 'month':
                                case 'date':
                                case 'time':
                                case 'datetime':
                                    {
                                        value = {};
                                        let allInput = innerField.querySelectorAll(`input.innerFieldInput`);
                                        for (let i = 0; i < allInput.length; i++) {
                                            let input = allInput[i];
                                            let inputId = input.id;
                                            let label = innerField.querySelector(`label[for="${inputId}"]`);
                                            let text = label.textContent;
                                            let val = input.value;
                                            // -----
                                            if (val && val != '') {
                                                value[text] = val;
                                            }
                                        }
                                        if (!Object.keys(value).length) {
                                            value = null;
                                        }
                                    }
                                    break;
                                default:
                                    value = null;
                            }
                            return value;
                        }
                    }
                    break;
                case 'toggle':
                    value = object.querySelector('input').checked;
                    break;
                case 'select':
                    const select = object.querySelector('select');
                    if (select.hasAttribute('multiple')) {
                        if (select.selectedOptions.length > 0) {
                            value = [];
                            for (const opt of select.options) {
                                if (opt.selected) {
                                    let selText = opt.text;
                                    let selVal = opt.value;
                                    value.push({
                                        text: selText,
                                        value: selVal
                                    });
                                }
                            }
                        } else {
                            value = null;
                        }
                    } else {
                        let obj = select.options[select.selectedIndex];
                        if (obj && obj.value != '_pleaseSelect') {
                            let selText = obj.text;
                            let selVal = obj.value;
                            if (selText && selVal && selText === selVal) { // Text & Value相同 > 沒額外定義value > 不用存成Object
                                value = selVal;
                            } else if (selText && selText != '') {
                                value = {
                                    text: selText,
                                    value: selVal
                                };
                            } else if (selVal && selVal != 'null') {
                                value = {
                                    text: selVal,
                                    value: selVal
                                };
                            } else {
                                value = null;
                            }
                        } else {
                            value = null;
                        }
                    }
                    break;
                case 'datalist':
                    {
                        // const datalist = ele.querySelector('datalist');
                        const input = object.querySelector('input[list]');
                        const groupName = input.getAttribute('list');

                        let selText = input.value;
                        let selVal = null;
                        const options = object.querySelectorAll(`#${groupName} option`);
                        for (let i = 0; i < options.length; i++) {
                            let option = options[i];
                            if (option.innerText === selText) {
                                selVal = option.getAttribute('data-value');
                                break;
                            }
                        }
                        if (selText && selText != '') { // 有輸入值
                            if (selVal) { // 有找到相應選項
                                value = {
                                    text: selText,
                                    value: selVal
                                };
                            } else { // 沒有找到相應選項(自行輸入的值) > 不用存成Object
                                value = selText;
                            }
                        } else {
                            value = null;
                        }
                    }
                    break;
                case 'number':
                case 'month':
                case 'date':
                case 'time':
                case 'datetime':
                case 'text':
                case 'textWithVer':
                case 'email':
                case 'color':
                case 'tel':
                case 'password':
                case 'hidden':
                case 'selectPopup': // -#-
                    // value = jQuery(`#${objId} input`).val();
                    value = object.querySelector('input').value;
                    break;
                case 'textarea':
                    value = object.querySelector('textarea').value;
                    break;
                case 'file':
                    // console.log('file objInLayoutTree =', objInLayoutTree);
                    // let input = jQuery(`#${objId} .mem-fileBrowser-input`).get(0);
                    let input = object.querySelector('.mem-fileBrowser-input');
                    if (input) { // 找不到input可能是因為是"download"
                        let file = input.files[0];
                        if (file) {
                            value = file.name;
                        }
                    }
                    break;
                case 'size':
                    {
                        let objType2nd = objInLayoutTree['fieldType2nd'];
                        // console.log('objType2nd =', objType2nd);
                        if (!objType2nd) {
                            objType2nd = 'inputWithUnit'; // Component Default Value
                        }

                        let input1 = object.querySelector('input[itemInd="1"]');
                        let input2 = object.querySelector('input[itemInd="2"]');
                        let input3 = object.querySelector('input[itemInd="3"]');
                        let select1 = object.querySelector('select[itemInd="1"]');
                        let select2 = object.querySelector('select[itemInd="2"]');
                        // --- Input Value
                        let input1Val = (input1) ? input1.value : null;
                        let input2Val = (input2) ? input2.value : null;
                        let input3Val = (input3) ? input3.value : null;
                        // --- Select Value
                        let selected1Val = (select1) ? select1.value : null;
                        let selected1Text = (select1) ? select1.options[select1.selectedIndex].text : null;
                        let selected2Val = (select2) ? select2.value : null;
                        let selected2Text = (select2) ? select2.options[select2.selectedIndex].text : null;

                        switch (objType2nd) {
                            case 'inputWithUnit':
                                value = {
                                    input1: input1Val,
                                    select1: {
                                        text: selected1Text,
                                        value: selected1Val
                                    },
                                };
                                break;
                            case 'twoInput':
                                value = {
                                    input1: input1Val,
                                    input2: input2Val,
                                };
                                break;
                            case 'twoInputWithUnit':
                            case 'size2D':
                                value = {
                                    input1: input1Val,
                                    input2: input2Val,
                                    select1: {
                                        text: selected1Text,
                                        value: selected1Val
                                    },
                                };
                                break;
                            case 'twoInputWith2Unit':
                                value = {
                                    input1: input1Val,
                                    input2: input2Val,
                                    select1: {
                                        text: selected1Text,
                                        value: selected1Val
                                    },
                                    select2: {
                                        text: selected2Text,
                                        value: selected2Val
                                    },
                                };
                                break;
                            case 'threeInputWithUnit':
                                value = {
                                    input1: input1Val,
                                    input2: input2Val,
                                    input3: input3Val,
                                    select1: {
                                        text: selected1Text,
                                        value: selected1Val
                                    },
                                };
                                break;
                            case 'threeInputWith2Unit':
                                value = {
                                    input1: input1Val,
                                    input2: input2Val,
                                    input3: input3Val,
                                    select1: {
                                        text: selected1Text,
                                        value: selected1Val
                                    },
                                    select2: {
                                        text: selected2Text,
                                        value: selected2Val
                                    },
                                };
                                break;
                            case 'size3D':
                                value = {
                                    input1: input1Val,
                                    input2: input2Val,
                                    input3: input3Val,
                                    select1: {
                                        text: selected1Text,
                                        value: selected1Val
                                    },
                                };
                                break;
                            default:
                            // console.log('');
                        }
                        value.fieldType = fieldType;
                        value.fieldType2nd = objType2nd;
                    }
                    break;
                // ----- A2O
                case 'fileBrowser':
                    {
                        // let file = jQuery(`#${objId} .mem-fileBrowser-input`).get(0).files[0];
                        let input = object.querySelector('.mem-fileBrowser-input');
                        let file = input.files[0];
                        if (file) {
                            value = file.name;
                        }
                    }
                    break;
                default:
            }
            break;
        case 'Table': // 一次讀整張表
            value = tableGetDataWithHierarchy(objId);
            break;
        case 'tree':
            {
                value = treeGetFullData(objId);
                // let checked = treeGetChecked(objId);
                // if (checked.length > 0) {
                //     value = checked;
                // } else {
                //     value = null;
                // }
            }
            break;
        case 'codeEditor':
            {
                let div = object.querySelector('div.codeEditor');
                let editor = ace.edit(div.id);
                value = editor.getValue();
            }
            break;
        case 'calendar':
            // -#- 待補
            break;
        case 'text-editor':
            // -#- 待補
            break;
        // 在'Table'處理
        case 'Table Header':
            break;

        case 'image':
        case 'imageUploader':
            let fileField = document.querySelector(`input[type="file"][for="${objId}"]`);
            if (!fileField) fileField = document.querySelector(`#${objId} #fileInput`);
            if (fileField) {
                let file = fileField.files[0];
                if (file) {
                    value = file.name;
                }
            }
            break;
        // 沒資料的
        case 'form':
        case 'Form Field Item':
        case 'button':
        case 'title-button':
        case 'SectionTitle-SubTitle':
        case 'ST-Button':
        case 'CTM Button':
        case 'heading':
        case 'app-text':
        case 'tree':
        case 'html':
        case 'tabs':
        case 'Tab Button':
        case 'shortcode':
        case 'NavMenuButton':
        case 'accordion':
            break;
        default: // Other Object Type
            console.log('getObjValueFromScreen unknown objType :', object, ': type =', objType);
    }
    // console.log('value =', value);
    return value;
}
function setValueToObj(objId, objIdData, options = {}) { // options有給的話會精準找到
    // console.log('set =', objId, ',', objIdData);
    // console.trace('Call stack here');

    let parent = rtScreenRwGetParent(options);
    let object = parent.querySelector(`#${objId}`);
    // let object = document.getElementById(objId); // getElementById前面只能document (不能parent)
    // console.log('parent =', parent);

    let widgetType, fieldType, objInLayoutTree;
    {
        let elePath = object.getAttribute('elePath');
        if (elePath) {
            objInLayoutTree = PLgetObjectByPath(JSON.parse(elePath));
        } else {
            objInLayoutTree = PLgetObjectByObjID(objId);
        }
        // console.log('objInLayoutTree =', objInLayoutTree);

        widgetType = object.getAttribute('objectType');
        fieldType = object.getAttribute('fieldType');

        if (!widgetType) widgetType = objInLayoutTree.widgetType;
        if (!fieldType) fieldType = objInLayoutTree.fieldType;

        // console.log('widgetType =', widgetType);
        // console.log('fieldType =', fieldType);
    }

    let obj;
    switch (widgetType) {
        case 'Form Field':
            switch (fieldType) {
                case 'checkbox': // JS OK - 240102
                    // uncheck all
                    obj = object.querySelectorAll(`input[type="${fieldType}"]`);
                    for (let i = 0; i < obj.length; i++) {
                        obj[i].checked = false;
                    }
                    // set checked
                    if (objIdData === null) {
                        // 沒有選項被選
                    } else {
                        for (let i = 0; i < objIdData.length; i++) {
                            let val = objIdData[i];
                            if (isObject(val)) val = val.value;
                            obj = object.querySelector(`input[value="${val}"]`);
                            if (obj) obj.checked = true; // 沒找到就不設定(因選項可能會變)
                        }
                    }
                    break;
                case 'radio': // JS OK - 240102
                case 'radiobox':
                    // ----- uncheck all
                    // jQuery('#' + objId).find(`input`).prop("checked", false);
                    obj = object.querySelectorAll(`input[type="${fieldType}"]`);
                    for (let i = 0; i < obj.length; i++) {
                        obj[i].checked = false;
                    }
                    // ----- set checked
                    if (isObject(objIdData)) {
                        objIdData = objIdData.value;
                    }
                    // jQuery('#' + objId).find(`input[value="${objIdData}"]`).prop("checked", true);
                    if (objIdData === null) {
                        // 沒有選項被選
                    } else {
                        obj = object.querySelector(`input[value="${objIdData}"]`);
                        if (obj) {
                            obj.checked = true;
                        } else {
                            // 畫面上沒這選項
                        }
                    }
                    break;
                case 'advRadioCheckbox':
                    {
                        let objType2nd = objInLayoutTree.fieldType2nd;
                        let mainFieldInput = object.querySelectorAll('input.mainFieldInput');
                        // ----- Reset Check State
                        for (let i = 0; i < mainFieldInput.length; i++) {
                            mainFieldInput[i].checked = false;
                        }
                        // Main Field Set Checked
                        switch (objType2nd) {
                            case 'radio':
                                let checked = object.querySelector(`input.mainFieldInput[value="${objIdData.value}"]`);
                                if (checked) {
                                    checked.checked = true;
                                    let group = checked.closest('.optionGroup');
                                    let innerField = group.querySelector('span.innerField');
                                    setInnerFieldVal(innerField, objIdData);
                                } else { // 畫面上沒這選項
                                }
                                break;
                            case 'checkbox':
                                for (let i = 0; i < objIdData.length; i++) {
                                    let data = objIdData[i];
                                    let checked = object.querySelector(`input.mainFieldInput[value="${data.value}"]`);
                                    if (checked) {
                                        checked.checked = true;
                                        let group = checked.closest('.optionGroup');
                                        let innerField = group.querySelector('span.innerField');
                                        setInnerFieldVal(innerField, data);
                                    } else { // 畫面上沒這選項
                                    }
                                }
                                break;
                            default:
                        }
                        function setInnerFieldVal(innerField, data) {
                            data = data.subs;
                            if (!data) { return; }
                            let innerType = innerField.getAttribute('innerType');
                            switch (innerType) {
                                case 'na':
                                    break;
                                case 'radio':
                                    let checked = innerField.querySelector(`input.innerFieldInput[value="${data.value}"]`);
                                    if (checked) {
                                        checked.checked = true;
                                    } else { // 畫面上沒這選項
                                    }
                                    break;
                                case 'checkbox':
                                    for (let i = 0; i < data.length; i++) {
                                        let checked = innerField.querySelector(`input.innerFieldInput[value="${data[i].value}"]`);
                                        if (checked) {
                                            checked.checked = true;
                                        } else { // 畫面上沒這選項
                                        }
                                    }
                                    break;
                                case 'text':
                                case 'month':
                                case 'date':
                                case 'time':
                                case 'datetime':
                                    {
                                        let allInput = object.querySelectorAll('input.innerFieldInput');
                                        for (let i = 0; i < allInput.length; i++) {
                                            let input = allInput[i];
                                            let inputId = input.id;
                                            let label = object.querySelector(`label[for="${inputId}"]`);
                                            let text = label.textContent;
                                            if (data[text]) {
                                                input.value = data[text];
                                            }
                                        }
                                    }
                                    break;
                                default:
                            }
                        }
                    }
                    break;
                case 'toggle':
                    // jQuery('#' + objId).find('input').prop('checked', objIdData);
                    object.querySelector('input').checked = objIdData;
                    break;
                case 'select': // JS OK - 230425
                    const select = object.querySelector('select');
                    if (!select) break;
                    if (Array.isArray(objIdData)) { // 若是Array則是設定選單內容
                        select.innerHTML = '';
                        objIdData = [...new Set(objIdData)];
                        // 若是總表 > 多一個選項All
                        if (Page.specific == 'SummaryPage' || Page.specific == 'EditableSummaryPage') {
                            // objIdData = [{ text: ' --- All --- ', value: '' }].concat(objIdData);
                        } else { // 不是總表 > 加一個隱藏且不能被選的' --- 請選擇 --- '
                            objIdData = [{ text: ' --- 請選擇 --- ', value: '_pleaseSelect' }].concat(objIdData);
                        }
                        for (let i = 0; i < objIdData.length; i++) {
                            let option = document.createElement('option');
                            if (isObject(objIdData[i])) { // 含有text & value的結構
                                option.textContent = objIdData[i].text;
                                option.value = objIdData[i].value;
                            } else { // 只有value的結構
                                option.textContent = objIdData[i];
                                option.value = objIdData[i];
                            }
                            select.appendChild(option);
                        }
                        // 預設沒被選
                        if (Page.specific == 'SummaryPage' || Page.specific == 'EditableSummaryPage') {
                            select.value = '';
                        } else { // 不是總表 > 加一個隱藏且不能被選的' --- 請選擇 --- '
                            select.value = '_pleaseSelect';
                        }
                    } else { // 設定被選到的項目
                        if (objIdData == null) { // 清除所選
                            objIdData = '_pleaseSelect';
                        }
                        let selectedOption = select.querySelector(`option[value="${objIdData["value"]}"]`);
                        if (isObject(objIdData)) { // 含有text & value的結構
                            if (selectedOption) { // 設定現有選項被選
                                select.value = objIdData.value;
                            } else {
                                let option = document.createElement('option');
                                option.textContent = objIdData.text;
                                option.value = objIdData.value;
                                select.appendChild(option);
                                select.value = objIdData.value;
                            }
                        } else { // 只有value的結構
                            // 是不是文字相符?
                            const opt = Array.from(select.options).find(opt => opt.textContent.trim() === objIdData);
                            if (opt) {
                                select.value = opt.value; // 設為目前選項
                            } else {
                                select.value = objIdData;
                            }
                        }
                        select.dispatchEvent(new Event('change'));
                    }
                    break;
                case 'datalist':
                    let datalist = object.querySelector('datalist');
                    if (Array.isArray(objIdData)) { // 若是Array則是設定選單內容
                        datalist.innerHTML = '';
                        objIdData = [...new Set(objIdData)];
                        // 若是總表 > Placeholder顯示All
                        let input = object.querySelector('input');
                        if (Page.specific == 'SummaryPage' || Page.specific == 'EditableSummaryPage') {
                            input.placeholder = ' --- All --- ';
                        } else { // 不是總表 > Placeholder顯示' --- 請選擇 --- '
                            input.placeholder = ' --- 請選擇 --- ';
                        }
                        for (let i = 0; i < objIdData.length; i++) {
                            let option = document.createElement('option');
                            if (isObject(objIdData[i])) { // 含有text & value的結構
                                option.textContent = objIdData[i].text;
                                option.setAttribute('data-value', objIdData[i].value);
                            } else { // 只有value的結構
                                option.textContent = objIdData[i];
                                option.setAttribute('data-value', objIdData[i]);
                            }
                            datalist.appendChild(option);
                        }
                        // 預設沒被選
                        input.value = '';
                    } else { // 設定被選到的項目
                        let input = object.querySelector('input[list]');
                        if (isObject(objIdData)) { // 含有text & value的結構
                            input.value = objIdData.text;
                        } else { // 只有value的結構
                            input.value = objIdData;
                        }
                        // datalist.dispatchEvent(new Event('change'));
                    }
                    break;
                case 'number': // JS OK - 230425
                    {
                        let obj = object.querySelector('input[type = "number"]');
                        if ((typeof objIdData == 'string') || (typeof objIdData == 'number')) {
                            obj.value = objIdData; // cover number + string
                        } else {
                            obj.value = 0; // default empty
                        }
                    }
                    break;
                case 'month': // JS OK - 230425
                case 'date':
                case 'time':
                case 'datetime':
                    {
                        let obj = object.querySelector('input'); // [type="date"] // 沒設HTML5的話沒有type="date"
                        if (obj.getAttribute('type') == 'date' && objIdData.includes('/')) objIdData = objIdData.replaceAll('/', '-');
                        if (objIdData && objIdData.seconds) {
                            // 轉成 JavaScript Date
                            const date = new Date(objIdData.seconds * 1000 + objIdData.nanoseconds / 1e6);
                            // 轉成 input[type=datetime-local] 可用的格式
                            // objIdData = date.toISOString().slice(0, 16); // "2025-11-16T07:34"
                            // obj.value = objIdData;
                            const localISO = date.toISOString().slice(0, 16); // ← UTC 會少 8 小時
                            // 修正成當地時間（+8）
                            const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
                                .toISOString()
                                .slice(0, 16);
                            objIdData = local;
                            obj.value = local;
                        } else if (typeof objIdData != 'string') {
                            obj.value = ''; // default empty
                        } else {
                            if (Boolean(objIdData)) {
                                obj.value = objIdData;
                            } else {
                                obj.value = ''; // default empty
                            }
                        }
                    }
                    break;
                case 'text': // JS OK - 230425
                case 'textWithVer':
                case 'email':
                case 'tel':
                case 'password':
                case 'hidden':
                    if (object) {
                        let obj = object.querySelector('input'); // [type="text"]
                        if (isObject(objIdData)) { // for Display
                            obj.value = objIdData.text;
                        } else if (isValidValue(objIdData) && typeof objIdData != 'string') {
                            // obj.value = ''; // default empty
                            obj.value = objIdData.toString();
                        } else {
                            if (Boolean(objIdData)) {
                                obj.value = objIdData;
                            } else {
                                obj.value = ''; // default empty
                            }
                        }
                    }
                    break;
                case 'textarea':
                    {
                        let obj = object.querySelector('textarea');
                        if (typeof objIdData == 'number') {
                            obj.value = objIdData.toString();
                        } else if (typeof objIdData != 'string') {
                            obj.value = ''; // default empty
                        } else {
                            if (Boolean(objIdData)) {
                                obj.value = objIdData;
                            } else {
                                obj.value = ''; // default empty
                            }
                        }
                    }
                    break;
                case 'color': // JS OK - 230425
                    obj = object.querySelector('input[type="color"]');
                    if (typeof objIdData != 'string') {
                        obj.value = '#FFFFFF'; // default black
                    } else {
                        if (Boolean(objIdData)) {
                            obj.value = objIdData;
                        } else {
                            obj.value = '#FFFFFF'; // default black
                        }
                    }
                    break;
                case 'selectPopup':
                    obj = object.querySelector('input');
                    obj.value = objIdData;
                    break;
                case 'file': // -#-
                    // 只有把檔案名稱顯示出來，此時沒有讀檔案
                    obj = object.querySelector('input[type="text"]');
                    if (typeof objIdData != 'string') {
                        obj.value = ''; // default empty
                    } else {
                        if (Boolean(objIdData)) {
                            obj.value = objIdData;
                        } else {
                            obj.value = ''; // default empty
                        }
                    }
                    break;
                case 'size':
                    if (objIdData == null) { // 清除所選
                        objIdData = {
                            input1: null,
                            input2: null,
                            input3: null,
                            select1: {
                                text: '',
                                value: ''
                            },
                            select2: {
                                text: '',
                                value: ''
                            },
                        };
                    }
                    let objType2nd = objInLayoutTree['fieldType2nd'];
                    if (!objType2nd) {
                        objType2nd = 'inputWithUnit'; // Component Default Value
                    }
                    // console.log('objType2nd =', objType2nd);
                    // console.log('objIdData =', objIdData);
                    let keys = Object.keys(objIdData);
                    for (let i = 0; i < keys.length; i++) {
                        let key = keys[i];
                        let lastChar = key.slice(-1);
                        let strWithoutLastChar = key.slice(0, -1);
                        switch (strWithoutLastChar) {
                            case 'input':
                                obj = object.querySelector(`input[itemInd="${lastChar}"]`);
                                if (obj) { obj.value = objIdData[key]; }
                                break;
                            case 'select': // 設定被選到的項目
                                obj = object.querySelector(`select[itemInd="${lastChar}"]`);
                                if (obj) {
                                    let data = objIdData[key];
                                    let selectedOption = obj.querySelector(`option[value="${data['value']}"]`);
                                    if (isObject(data)) {
                                        // 含有text & value的結構
                                        if (selectedOption) {
                                            // 設定現有選項被選
                                            obj.value = data['value'];
                                        } else {
                                            let option = document.createElement('option');
                                            option.textContent = data['text'];
                                            option.value = data['value'];
                                            obj.appendChild(option);
                                            obj.value = data['value'];
                                        }
                                    } else {
                                        // 只有value的結構
                                        obj.value = data;
                                    }
                                }
                                break;
                            default:
                            // console.log('');
                        }
                    }
                    break;
                // ----- A2O
                case 'fileBrowser':
                    // 只有把檔案名稱顯示出來，此時沒有讀檔案
                    obj = jQuery('#' + objId).find('input[type="text"]');
                    if (typeof objIdData != 'string') {
                        obj.val(''); // default empty
                    } else {
                        if (Boolean(objIdData)) {
                            obj.val(objIdData);
                        } else {
                            obj.val(''); // default empty
                        }
                    }
                    break;
                default:
            }
            break;
        case 'Table Header':
            break;
        case 'Table':
            tableClearData(objId);
            if (Boolean(objIdData) && objIdData.length > 0) {
                tableSetDataWithHierarchy(objId, objIdData);
                tableReadMode(objId);
                // Default Set Span
                tableSetSpan(objId);
            }
            if (System.iniDone) {
                tableResize(objId);
            }
            break;
        case 'tree':
            // Full Data
            setTreeData(objId, objIdData);
            break;
        case 'codeEditor':
            {
                if (!objIdData) {
                    objIdData = '';
                }
                let div = object.querySelector('div.codeEditor');
                let editor = ace.edit(div.id);
                editor.setValue(objIdData, -1);
            }
            break;

        case 'heading':
            {
                const heading = object.querySelector('.elementor-heading-title');
                heading.textContent = objIdData;
            }
            break;
        // 沒有資料的Object
        case 'button':
        case 'title-button':
        case 'html':
        case 'tabs':
        case 'Tab Button':
            break;
        default: // Other Object Type
    }
}
function rtScreenRwGetParent(options) { // 取得要從哪個點開始query object
    let parent;
    if (options.parentSelector) {
        parent = document.querySelector(options.parentSelector);
    }
    if (!parent && options.parentElement) {
        parent = options.parentElement;
    }
    if (!parent && options.currentTarget) {
        let target = getElementWithId(options.currentTarget);
        parent = target.parentNode;
    }
    if (!parent) parent = document;

    return parent;
}
// 
function clearSubScreenData(actId) { // 清空Section/Column裡所有Object畫面資料
    let obj = PLgetObjectByObjID(actId);
    // console.log('obj =', obj);
    let objIdList = getObjIdListPL(obj.elements);
    // 清空畫面
    for (let i = 0; i < objIdList.length; i++) {
        let objId = objIdList[i];
        setValueToObj(objId, null);
    }
}
function getEleValueFromScreen(ele) {
    let value = null;
    let nodeName = ele.nodeName;
    switch (nodeName) {
        case 'INPUT':
            value = getInputVal();
            break;
        case 'TEXTAREA':
            getTextAreaVal();
            break;
        case 'SELECT':
            getSelectVal();
            break;
        case 'DATALIST':
            getDataListVal();
            break;
        default:
    }
    console.log('value =', value);
    return value;

    function getInputVal() {
        let value = null;
        let type = ele.getAttribute('type');
        console.log('type =', type);
        switch (type) {
            case 'checkbox': // 是單一還是Group
            case 'radio':
                value = ele.checked;
                break;
            // ----- 沒在用
            case 'button':
            case 'reset':
            case 'submit':
            case 'file': // Obsolete
            case 'hidden':
            case 'image':
            case 'imageUploader':
            case 'search':
                break;
            // ----- 僅一個值 - 通用做法
            case 'text':
            case 'number':
            case 'range': // 待補Component
            case 'month':
            case 'week':
            case 'date':
            case 'time':
            case 'datetime': // Deprecated. Not for use in new website
            case 'datetime-local':
            case 'url':
            case 'email':
            case 'tel':
            case 'password':
            case 'color':
                value = ele.value;
            default:
        }
        return value;
    }
    function getTextAreaVal() { }
    function getSelectVal() { }
    function getDataListVal() { }
}
// entry
function getObjectDataFromEntry(ramEntry, objId) {
    // console.log('2 ----- objId =', objId);
    // console.log('Data Entry =', structuredClone(ramEntry));
    let objIdDataPath = ObjIDtoDbPath(objId); // 取得objId路徑
    let fields = objIdDataPath.field.split('-');
    let data = getDataFromEntry(ramEntry, fields);
    return data;
}
function getDataFromEntry(entry, fields) {
    /* example
    let data = getDataFromEntry(ramEntry, ['', '', '']);
    let data = getDataFromEntry(ramEntry, 'FieldGeneralFunction.value');
    */
    if (!entry || Object.keys(entry).length == 0) { return null; }

    if (typeof fields == 'string') {
        fields = fields.split('.');
    }

    let data = entry;
    for (let i = 0; i < fields.length; i++) {
        let field = fields[i];
        if (isValidValue(data) && isValidValue(data[field])) {
            data = data[field];
        } else {
            data = null;
        }
    }
    return data;
}
function putDataIntoEntry(entry, fields, data, options = {}) {
    if (typeof fields == 'string') {
        fields = fields.split('.');
    }

    for (let index = 0; index < fields.length; index++) {
        let key = fields[index];
        if (index == (fields.length - 1)) { // 末端Field，資料存入
            if (options.mode == 'pushData') {
                if (!entry[key]) entry[key] = [];
                entry[key].push(data);
            } else {
                entry[key] = data;
            }
        } else {
            if (key in entry) {
                if (!isObject(entry[key])) entry[key] = {}; // 250115 Add，entry必需要是Map，可能因為原本不是語言帶入欄位後來改為是，所以原本為String之類的
                entry = entry[key]; // 路徑存在,更新entry
            } else {
                entry[key] = {}; // 路徑不存在,建立entry
                entry = entry[key];
            }
        }
    }
}



// ------------------------------ Object RW ------------------------------
// --- Tree
// get
function treeGetFullData(treeId) {
    let allNodes = getAllNodeList(treeId);
    let treeData = [];
    // --- 僅保留 Top Item - item_parent: "0"
    for (let i = 0; i < allNodes.length; i++) {
        if (allNodes[i].parentId == undefined) {
            treeData.push(JSON.parse(JSON.stringify(allNodes[i])));
        }
    }
    // --- 重新排序
    // treeData.sort((a, b) => a.menu_order - b.menu_order);
    treeData.sort((a, b) => a.nodeId - b.nodeId);
    // --- 刪除不必要資訊 (bootstrap treeview自帶參數)
    treeDeleteNoNeedKey(treeData);
    return treeData;

    function getAllNodeList(treeId) {
        let treeViewObject = jQuery(`#${treeId} .P-element_Tree`).data('treeview'),
            allCollapsedNodes = treeViewObject.getCollapsed(),
            allExpandedNodes = treeViewObject.getExpanded(),
            allNodes = allCollapsedNodes.concat(allExpandedNodes);
        return allNodes;
    }
    function treeDeleteNoNeedKey(ele) {
        for (let i = 0; i < ele.length; i++) {
            let node = ele[i];
            let noNeed = [ // 不需要的值
                'nodeId',
                'parentId',
                'selectable',
                'state'
            ];
            // Delete Unnecessary Value
            let keys = Object.keys(node);
            for (let j = 0; j < keys.length; j++) {
                if (noNeed.includes(keys[j])) {
                    delete node[keys[j]];
                }
            }
            let childNodes = ele[i]['nodes'];
            if (childNodes && childNodes.length > 0) {
                treeDeleteNoNeedKey(childNodes);
            }
        }
    }
}
function treeGetChecked(treeId) {
    return jQuery(`#${treeId} .P-element_Tree`).treeview('getChecked');
}
function treeGetSelected(treeId) {
    return jQuery(`#${treeId} .P-element_Tree`).treeview('getSelected');
}
// set
function setTreeData(treeID, dataObj) {
    let target = `#${treeID} .P-element_Tree`;

    let tree = document.querySelector(target);
    let checkable = tree.getAttribute('itemCheckable') == 'true';
    let enableLinks = tree.getAttribute('enableLinks') == 'true';
    let height = tree.getAttribute('treeHeight');

    jQuery(target).treeview({
        // color: "#428bca",
        // collapseIcon: "glyphicon glyphicon-minus",
        // expandIcon: "glyphicon glyphicon-plus",
        // highlightSearchResults: true,
        // highlightSelected: true,
        // onhoverColor: "#f5f5f5",
        // levels: 0,
        // showBorder: true,
        // showCheckbox: checkable,
        // data: dataObj,
        // showTags: true,
        // enableLinks: enableLinks,
        onhoverColor: undefined,
        selectedColor: null,
        selectedBackColor: null,

        levels: 0,
        showCheckbox: checkable,
        data: dataObj,
        showTags: true,
        enableLinks: enableLinks,
    });
    jQuery(target).css('max-height', height);

    UserInput[treeID].data = dataObj;
    updateTreeFromScreenToProgRam(treeID);
}
// --- Select
function setSelectData(selectID, dataObj) {
    let target = `#${selectID} select`;
    jQuery.each(dataObj, function (i, item) {
        jQuery(target).append(jQuery('<option>', {
            value: item.value,
            text: item.text
        }));
    });
}
function clearSelect(selectID) {
    let target = `#${selectID} select`;
    jQuery(target)
        .find('option')
        .remove()
        .end();
}



// ------------------------------ Database RW ------------------------------
/**
 * 讀一個DB Document。
 * @param {string} path - DB路徑（例如 "/Project/FARM"）
 * @return {object} DB讀出值
 * @example
 * let readData = await DBreadDocFromPath(`/Project/${ProjectCode}`);
 */
async function DBreadDocFromPath(path) {
    let pathSplit = path.split('/');
    let dbDocId = pathSplit.pop();
    let dbAccessPath = pathSplit.join('/');
    // dbAccessPath = dbAccessPath.substring(1);
    let dbReadData = {};
    //讀取DB
    let readDoc = await dbGetDocument(Db, dbAccessPath, dbDocId);
    if (readDoc) {
        dbReadData = readDoc.data();
    }
    return dbReadData;
}
async function DBwriteDocToPath(path, writeData, enableAlert) {
    // --- Example --- await DBwriteDocToPath(`/Project/${ProjectCode}`, writeData);
    let pathSplit = path.split('/');
    let docId = pathSplit.pop();
    let docPath = pathSplit.join('/');

    // 檢查doc是否存在
    let objIdDocId = null;
    let readDoc = await dbGetDocument(Db, docPath, docId);
    if (readDoc) {
        objIdDocId = readDoc.id;
    } else {
        objIdDocId = '';
    }

    if (objIdDocId == '') {
        // doc unexist，使用set建立新檔
        await dbSetDocument(Db, docPath, docId, writeData, enableAlert);
    } else if (Boolean(objIdDocId)) {
        //doc exist，使用update更新
        await dbUpdateDocument(Db, docPath, docId, writeData, enableAlert);
    } else {
        console.log('objIdDocId unexist');
    }
}
async function DBgetDocListOfCollection(path) { // 不包含 沒有任何 field 的空 document
    // --- Example --- let docNames = await DBgetDocListOfCollection(`/Project`);
    let DocList = [];

    if (moduleMode) {
        // --- Firestore v9 Modular API ---
        try {
            const { collection, getDocs } = FirebaseApp;

            const snapshot = await getDocs(collection(Db, path));
            const Docs = snapshot.docs;
            Docs.forEach((Doc) => {
                // console.log('projStateDocs =', Doc.id);
                DocList.push(Doc.id);
            });
        } catch (e) {
            console.log('err=', e);
        }
    } else {
        // --- Firestore v8 Namespaced / Compat API ---
        await Db.firestore().collection(path).get().then(async function (snapshot) {
            const Docs = snapshot.docs;
            Docs.forEach((Doc) => {
                // console.log('projStateDocs =', Doc.id);
                DocList.push(Doc.id);
            });
        }).catch(e => {
            console.log('err=', e);
        });
    }

    return DocList;
}
// subs
async function dbGetDocument(dbRef, docPath, docId) {
    // --- Example --- let readDoc = await dbGetDocument(dbRef, docPath, docId);
    // Document Name : readDoc.id
    // Document Data : readDoc.data()
    let readDoc = null;

    if (moduleMode) {
        // --- Firestore v9 Modular API 寫法
        const { doc, getDoc } = FirebaseApp;
        try {
            const docRef = doc(dbRef, docPath, docId);
            const docSnap = await getDoc(docRef);

            if (docSnap.exists()) {
                readDoc = docSnap;          // 或用 docSnap.data() 只取內容
                // readDoc = docSnap.data();
            } else {
                // console.log('No such document:', docPath + '/' + docId);
            }
        } catch (e) {
            console.log('getDoc error:', e);
        }
    } else {
        // --- Firestore v8 Namespaced (Compat) API 寫法
        await dbRef.firestore().collection(docPath).doc(docId).get()
            .then((doc) => {
                if (doc.exists) {
                    readDoc = doc;
                }
            })
            .catch(function (e) {
                console.log('get docId=' + docId + ' err=' + e);
                return null;
            });
    }

    return readDoc;
}
async function dbAddDocument(dbRef, docPath, writeData, enableAlert = false) { // Firestore 自動產生 docId
    // --- Example --- await dbAddDocument(Db, docPath, writeData);

    try {
        let docId;
        if (moduleMode) {
            // --- Firestore v9 Modular API ---
            const { collection, addDoc } = FirebaseApp;

            const colRef = collection(dbRef, docPath);
            const docRef = await addDoc(colRef, writeData);
            docId = docRef.id;
        } else {
            // --- Firestore v8 Namespaced / Compat API ---
            const docRef = await dbRef.firestore().collection(docPath).add(writeData);
            docId = docRef.id;
        }

        if (enableAlert) {
            const msg = 'DB Add success: ' + docPath + '/' + docId;
            alert(msg);
        }
        return docId; // 回傳產生的 ID

    } catch (e) {
        console.log('err =', e);
        return null;
    }

}
async function dbSetDocument(dbRef, docPath, docId, writeData, enableAlert = false) {
    if (moduleMode) {
        // --- Firestore v9 Modular API ---
        try {
            const { doc, setDoc } = FirebaseApp;

            await setDoc(doc(dbRef, docPath, docId), writeData);

            let msg = 'DB Set success : ' + docPath + '/' + docId;
            if (enableAlert) {
                alert(msg);
            }
        } catch (e) {
            console.log('err=', e);
        }
    } else {
        // --- Firestore v8 Namespaced / Compat API ---
        await dbRef.firestore().collection(docPath).doc(docId).set(writeData)
            .then(() => {
                let msg = 'DB Set success : ' + docPath + '/' + docId;
                if (enableAlert) {
                    alert(msg);
                }
            })
            .catch(function (e) {
                console.log('err=', e);
            });
    }
}
async function dbUpdateDocument(dbRef, docPath, docId, writeData, enableAlert = false) {
    if (moduleMode) {
        // --- Firestore v9 Modular API ---
        try {
            const { doc, updateDoc } = FirebaseApp;

            await updateDoc(doc(dbRef, docPath, docId), writeData);

            let msg = 'DB Update success : ' + docPath + '/' + docId;
            if (enableAlert) {
                alert(msg);
            }
        } catch (e) {
            console.log('err=', e);
        }
    } else {
        // --- Firestore v8 Namespaced / Compat API ---
        await dbRef.firestore().collection(docPath).doc(docId).update(writeData)
            .then(() => {
                let msg = 'DB Update success : ' + docPath + '/' + docId;
                if (enableAlert) {
                    alert(msg);
                }
            })
            .catch(function (e) {
                console.log('err=', e);
            });
    }
}
async function dbDeleteDocument(dbRef, docPath, docId) {
    if (moduleMode) {
        // --- Firestore v9 Modular API ---
        try {
            const { doc, deleteDoc } = FirebaseApp;

            await deleteDoc(doc(dbRef, docPath, docId));
            console.log('DB Delete success : ' + docPath + '/' + docId);
        } catch (e) {
            console.error('Error removing document:', e);
        }
    } else {
        // --- Firestore v8 Namespaced / Compat API ---
        await dbRef.firestore().collection(docPath).doc(docId).delete()
            .then(() => {
                console.log(" : Document successfully deleted!");
            })
            .catch(function (e) {
                console.error("Error removing document: ", e);
            });
    }
}
async function dbQueryDocument(dbRef, collPath, condList) { // build search command
    // condList = [
    //     {
    //         key: srcIdFieldName,
    //         operator: '==',
    //         value: objData,
    //     }
    // ];
    let resultList = [];

    if (moduleMode) {
        // --- Firestore v9 Modular API ---
        try {
            const { collection, getDocs } = FirebaseApp;
            let collRef = collection(dbRef, collPath);

            const snapshot = await getDocs(collRef);
            let docs = snapshot.docs;

            for (const doc of docs) {
                // console.log('doc ID =', doc.id);
                const docData = doc.data();

                // 若文件已標為刪除則略過
                if (docData._docStatus === 'deleted') continue;

                docData._docId = doc.id;
                docData.ItemNum = doc.id; // DocID藏在項次裡

                resDataList.push(docData);
            }
        } catch (e) {
            console.log('e =', e);
        }
    } else {
        // --- Firestore v8 Namespaced / Compat API ---
        let collRef = await dbRef.firestore().collection(collPath);
        collRef = await dbQuery(collRef, condList);
        // 取得搜尋結果
        await collRef.get().then((snapshot) => {
            let docs = snapshot.docs;

            for (let i = 0; i < docs.length; i++) {
                let doc = docs[i];
                // console.log('doc ID =', doc.id);
                let docData = doc.data();

                // 若文件已標為刪除則略過
                if (docData._docStatus === 'deleted') continue;

                docData._docId = doc.id;
                docData.ItemNum = doc.id; // DocID藏在項次裡

                resultList.push(docData);
            }
        }).catch((e) => {
            console.log('e =', e);
        });
    }

    return resultList;

    async function dbQuery(dbRef, condList) {
        let res = dbRef;
        if (condList.length) {
            let cond = condList.pop();
            if (cond.type == 'fieldKeyword' || cond.type == 'range') {
                remainCond.push(cond);
                res = dbRef;
            } else {
                if (typeof cond["value"] === "undefined") {
                    // 無值 → 跳過，遞迴下一個條件
                    res = await dbQuery(dbRef, condList);
                } else {
                    // if (Boolean(cond["value"])) {
                    // console.log('cond =', cond);
                    let nextRef;
                    if (moduleMode) {
                        // --- Firestore v9 Modular API ---
                        const { query, where } = FirebaseApp;
                        nextRef = query(res, where(cond["key"], cond.operator, cond["value"]));
                    } else {
                        // --- Firestore v8 Namespaced / Compat API ---
                        nextRef = await dbRef.where(cond["key"], cond.operator, cond["value"]);
                    }
                    res = await dbQuery(nextRef, condList);
                    // } else {
                    //     res = await dbQuery(dbRef, condList);
                    // }
                }
            }
        } else {
            res = dbRef;
        }
        return res;
    }
}



// ------------------------------ Form Field - Date ------------------------------
function dateFieldSetVal(target, val) {
    target.value = val;
}
function dateFieldSaveValue(input) {
    // Save the current text content if not already set
    input.dataset.savedValue = input.value;
}
function dateFieldRestoreValue(input) {
    // If no date is selected, restore the saved value
    if (input.value === '') {
        input.value = input.dataset.savedValue || ''; // Restore previous value if exists
    }
}



// ------------------------------ File System ------------------------------
async function objectOnChangeProcess(target) { // 欄位值Change時要做的事
    let obj = target.closest(`div[id^="${System.IdPrefix}_"]`);
    // console.log('objectOnChangeProcess obj =', obj);
    if (!obj) { return; }
    let objId = obj.id;
    if (obj.classList.contains('requiredField')) { // 必填檢查
        if (isRequireValid(objId)) {
            obj.classList.remove('requireInvalid');
            removeFieldHighlight(objId);
        } else {
            obj.classList.add('requireInvalid');
            setFieldHighlight(objId);
        }
    }
    let formatRes, constrainRes;
    { // 格式檢查
        formatRes = checkFieldFormat(objId);
        // console.log('格式檢查 =', formatRes);
    }
    { // Constrain檢查
        constrainRes = checkFieldConstraint(objId);
        // console.log('Constrain檢查 =', constrainRes);
    }

    if (formatRes.code || constrainRes.code) {
        obj.classList.add('valueInvalid');
        setFieldHighlight(objId);
        // Message
        let msgId = [];
        msgId = msgId.concat(formatRes.messageId, constrainRes.messageId);
        let msg = [];
        await promiseAll(sub_getSystemMessage, msgId);
        { // displaySnackbar
            const rect = obj.getBoundingClientRect();
            const left = rect.left;
            const top = rect.top;
            const width = rect.width;
            const height = rect.height;
            displaySnackbar({
                x: left + width + 3,
                y: top
            }, msg.join('<br>'));
        }
        async function sub_getSystemMessage(msgId) {
            let text = await getSystemMessage(msgId);
            msg.push(text);
        }
    } else {
        obj.classList.remove('valueInvalid');
    }
}
function formFieldSelectOnchange(target) { // in form.php
    UserInput.onChangeSelect = target;
    let newVal = target.value;
    // console.log('newVal =', newVal);
    let oldVal = target.getAttribute('oldVal');

    if (newVal === '_pleaseSelect') {
        target.classList.add('isPlaceholder');
    } else {
        target.classList.remove('isPlaceholder');
    }
    // ----- 紀錄現在的值
    if (['other', 'others', '其他', '其它'].includes(newVal.toLowerCase())) { // 處理"其他"
        let selectId = target.closest(`div[id^="${System.IdPrefix}_"]`).id;
        UserInput.mainActiveObjId = selectId;
        triggerPopup(50166);
    } else if (target.closest('.mem-formFieldSize')) { // Field Type is 'size'
        let ratio = getConversionRatio(oldVal, newVal);
        if (ratio) {
            let sizeField = target.closest('.mem-formFieldSize');
            let type2nd = sizeField.getAttribute('type2nd');
            switch (type2nd) {
                case 'inputWithUnit': // 1 unit field
                case 'twoInputWithUnit':
                case 'threeInputWithUnit':
                case 'size2D':
                case 'size3D':
                    {
                        let inputs = sizeField.querySelectorAll('input');
                        for (let i = 0; i < inputs.length; i++) {
                            let input = inputs[i];
                            let inputValOld = input.value;
                            input.value = parseFloat(inputValOld) * ratio;
                        }
                    }
                    break;
                case 'twoInputWith2Unit':
                    {
                        let ind = target.getAttribute('itemInd');
                        let input = sizeField.querySelector(`input[itemInd="${ind}"]`);
                        let inputValOld = input.value;
                        input.value = parseFloat(inputValOld) * ratio;
                    }
                    break;
                case 'threeInputWith2Unit':
                    {
                        let ind = target.getAttribute('itemInd');
                        if (ind == 1) {
                            // 1
                            let input = sizeField.querySelector(`input[itemInd="1"]`);
                            let inputValOld = input.value;
                            input.value = parseFloat(inputValOld) * ratio;
                            // 2
                            input = sizeField.querySelector(`input[itemInd="2"]`);
                            inputValOld = input.value;
                            input.value = parseFloat(inputValOld) * ratio;
                        } else {
                            let input = sizeField.querySelector(`input[itemInd="3"]`);
                            let inputValOld = input.value;
                            input.value = parseFloat(inputValOld) * ratio;
                        }
                    }
                    break;
                default:
            }
        }
    }
    // ----- 紀錄現在的值
    target.setAttribute('oldVal', newVal);

    function getConversionRatio(oldVal, newVal) { // 取得單位換算值
        let oldToNewRatio = null; // 舊的值要乘多少變成新的
        let table = System.parameters.tableUnitConversionTable;
        let oldToUnit, newToUnit, category;
        // 找舊的
        for (let i = 0; i < table.length; i++) {
            let data = table[i];
            if (data.ConversionValueUnit == oldVal) {
                oldToUnit = parseFloat(data.ConvertedValue);
                category = data.Classification;
                break;
            }
        }
        // 找新的(要同一分類)
        for (let i = 0; i < table.length; i++) {
            let data = table[i];
            if (data.ConversionValueUnit == newVal &&
                data.Classification == category) {
                newToUnit = parseFloat(data.ConvertedValue);
                break;
            }
        }

        if (oldToUnit && newToUnit) {
            oldToNewRatio = newToUnit / oldToUnit;
        }
        return oldToNewRatio;
    }
}
// 
function fieldDisplaySelectedFile(target) { // in form.php
    let parent = target.closest('label.mem-fileBrowser');
    parent.querySelector('.mem-fileBrowser-fileName').value = target.files[0].name;
}
function fieldDownloadFile(target) { // in form.php
    event.stopPropagation(); // 阻止事件繼續冒泡到其父元素
    // event.stopImmediatePropagation(); // 阻止事件冒泡，還會阻止同一元素上的其他事件處理程序被觸發
    event.preventDefault(); // 阻止某些元素（例如超連結、表單提交等）的默認行為
    let container = target.closest(`[id^="${System.IdPrefix}_"]`);
    let objId = container.id;
    // 
    let field = target.closest('label.mem-fileBrowser');
    let fileNameField = field.querySelector('.mem-fileBrowser-fileName');
    let fileName = fileNameField.value;
    // 
    let dic = getRamDic(objId);
    if (dic && dic.DataLocation) {
        let fileSaveTo = dic.DataLocation.value;
        switch (fileSaveTo) {
            case 'Database':
                // 不會有此情形
                break;
            case 'NAS':
                // FTP
                downloadFileFromFtpServer(objId, fileName);
                break;
            case 'SVN':
                console.log('file save to SVN waiting coding');
                break;
            case 'Google':
                downloadFileFromDbFileSystem(objId, fileName);
                break;
            case 'None':
                break;
            default:
                console.log('未定義儲存方式');
        }
    } else {
        downloadFileFromDbFileSystem(objId, fileName);
    }
}
// 
async function uploadFileToDbFileSystem(objId) {
    // ----- DB path
    let objIdDataPath = ObjIDtoDbPath(objId);
    let targetFolder = objIdDataPath.collection + '/' + objIdDataPath.document + '/' + objIdDataPath.field;

    // ----- File
    let fileField = document.querySelector(`#${objId} input[type="file"]`);
    if (!fileField) fileField = document.querySelector(`input[type="file"][for="${objId}"]`);
    // let fileField = jQuery(`#${objId} input[type="file"]`).get(0);
    if (fileField) {
        // let files = jQuery(`#${objId} input[type="file"]`).get(0).files;
        let files = fileField.files;
        if (files) {
            let file, fileName;
            for (let i = 0; i < files.length; i++) {
                file = files[i];
                fileName = file['name'];
                // 等待上傳完成
                if (moduleMode) {
                    // --- Firestore v9 Modular API ---
                    const { getStorage, ref, uploadBytes } = FirebaseApp;
                    let storage = getStorage(FirebaseApp.app);
                    const snapshot = await uploadBytes(ref(storage, `${targetFolder}/${fileName}`), file);
                } else {
                    // --- Firestore v8 Namespaced / Compat API ---
                    const snapshot = await Db.storage().ref().child(`${targetFolder}/${fileName}`).put(file);
                    console.log('Uploaded a file!', snapshot);
                }
            }
        }
    }
}
function downloadFileFromDbFileSystem(objId, fileName) {
    // ----- DB path
    let objIdDataPath = ObjIDtoDbPath(objId);
    let targetFolder = objIdDataPath.collection + '/' + objIdDataPath.document + '/' + objIdDataPath.field;
    const fullPath = `${targetFolder}/${fileName}`;

    let fileUrl = null;
    // ----- File
    if (moduleMode) {
        // --- Firestore v9 Modular API ---
        const { getStorage, ref, getDownloadURL } = FirebaseApp;
        let storage = getStorage(FirebaseApp.app);
        getDownloadURL(ref(storage, fullPath))
            .then((url) => { fileUrl = url; })
            .catch((e) => { /* console.error(e); */ });
    } else {
        // --- Firestore v8 Namespaced / Compat API ---
        Db.storage().ref().child(fullPath).getDownloadURL()
            .then((url) => { fileUrl = url; })
            .catch((error) => { });
    }

    if (fileUrl) {
        let link = document.createElement('a');
        link.download = fileName;
        link.href = url;
        // link.target = '_blank'; // 要在新視窗開啟 才加
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }
}
function uploadFileToFtpServer(objId) {
    // ----- DB path
    let objIdDataPath = ObjIDtoDbPath(objId);
    let targetFolder = objIdDataPath.collection + '/' + objIdDataPath.document + '/' + objIdDataPath.field;

    // ----- File
    let files = jQuery(`#${objId} input[type="file"]`).get(0).files;
    if (files) {
        let formData = new FormData();

        // 只支援一個檔案
        formData.append('file', files[0]);
        formData.append('target', targetFolder);

        jQuery.ajax({
            url: `${conf.devDomain}/ERP/include/php/uploadFileToFtpServer.php`,
            type: "POST",
            data: formData,
            processData: false,
            contentType: false,
            error: function (data) {
                // console.log("Error : " + data);
            },
            success: function (data) {
                // console.log("Success : " + data);
            },
        });
    }

}
function downloadFileFromFtpServer(objId, fileName) {
    // ----- DB path
    let objIdDataPath = ObjIDtoDbPath(objId);
    let sourceFolder = objIdDataPath.collection + '/' + objIdDataPath.document + '/' + objIdDataPath.field;
    // ----- File
    jQuery.ajax({
        url: `${conf.devDomain}/ERP/include/php/downloadFileFromFtpServer.php`,
        type: "POST",
        data: {
            source: sourceFolder,
            fileName: fileName,
            userID: 'unknownUser'
        },
        error: function (data) {
            // console.log("Error : " + data);
        },
        success: function (data) {
            // console.log("Success : " + data);
            let link = document.createElement('a');
            link.download = fileName;
            link.href = data;
            link.target = '_blank';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        },
    });
}
async function uploadAllFileBrowserData() {
    let objIdList = Object.keys(Page.objIDs);
    for (let i = 0; i < objIdList.length; i++) {
        let objId = objIdList[i];
        let obj = PLgetObjectByObjID(objId);
        if (!obj) { return; } // 因為NR畫面
        let dic = getRamDic(objId);
        // console.log('objId =', objId);
        // console.log('obj =', obj);
        if ((obj.widgetType == 'Form Field' && obj.fieldType == 'file') ||
            (obj.widgetType == 'image') ||
            (obj.widgetType == 'imageUploader')) {
            let fileSaveTo;
            if (dic && dic.DataLocation) {
                fileSaveTo = dic.DataLocation.value;
            } else {
                fileSaveTo = null;
            }
            // console.log('fileSaveTo =', fileSaveTo);
            switch (fileSaveTo) {
                case 'Database':
                    // 不會有此情形
                    break;
                case 'NAS':
                    // FTP
                    uploadFileToFtpServer(objId);
                    break;
                case 'SVN':
                    console.log('file save to SVN waiting coding');
                    break;
                case 'Google':
                    await uploadFileToDbFileSystem(objId);
                    break;
                case 'None':
                    break;
                default:
                    uploadFileToDbFileSystem(objId);
                    console.log('未定義儲存方式');
            }
        }
    }
}



// ------------------------------ File Download ----------
function imageUploaderDownloadOriginal(target) {
    const wrap = target.closest('.image-uploader-wrap');
    const img = wrap.querySelector('img');
    const src = img.getAttribute('src');
    if (src) {
        const info = wrap.querySelector(`#info`);
        const name = info.textContent.split('：')[1];

        const a = document.createElement('a');
        a.href = src;
        a.download = name;
        a.target = '_blank'; // 要在新視窗開啟 才加
        a.click();
    }
}
function imageUploaderEdit() {
    console.log('imageUploaderEdit');
}



// ------------------------------ Naming Rule Field ----------
function getNrRelatedObj(namingRule, type) { // 取得跟這個Naming Rule相關的欄位ID
    // type = 'getId / classChar';
    let relatedField = {};
    let objIdList = Object.keys(Page.objIDs);
    for (const objId of objIdList) {
        let dic = getRamDic(objId);
        if (dic.whichNamingRule == namingRule) {
            switch (type) {
                case 'getId':
                    const generalFunction = getRamDicValue(objId, 'FieldGeneralFunction.value');
                    if (generalFunction == 'id')
                        relatedField[objId] = {};
                    break;
                case 'classChar':
                    const nrInd = dic.nrInd;
                    if (isValidValue(nrInd)) { // 濾掉取得ID欄位
                        let hexKey = Number(nrInd); // key → number
                        hexKey = hexKey.toString(16).toUpperCase(); // 轉16進位 & 大寫
                        hexKey = hexKey.padStart(3, '0'); // 固定三位 & 前補0

                        let val = getObjDataFromRam(objId, Page.UserData);

                        relatedField[objId] = {
                            nrInd: nrInd,
                            hexKey: hexKey,
                            value: val,
                        };
                    }
                    break;
                default:
            }
        }
    }
    return relatedField;
}
function nrFieldOptionFilter(namingRule) {
    let result = { // 濾過後的選項
        // NamingRule000: [],
        // NamingRule001: [],
    };
    const nrDoc = Page.ProgData[`NamingRule/${namingRule}/List/List`];

    // 取得畫面上跟這NamingRule有關的欄位
    let nrRelated = getNrRelatedObj(namingRule, 'classChar');
    // console.log('nrRelated =', nrRelated);
    let sorted = Object.entries(nrRelated)  // [ [key, value], ... ]
        .sort(([, objA], [, objB]) => objA.nrInd - objB.nrInd) // 比較子物件的 nrInd
        .map(([key, value]) => ({ key, ...value })); // 轉回想要的格式
    // console.log('sorted =', sorted);

    { // Filter每層的Option
        for (let i = 0; i < sorted.length; i++) {
            let fieldName = `NamingRule${sorted[i].hexKey}`;
            let options = nrDoc[fieldName];
            if (i == 0) { // 前面沒編碼可串，不用Filter
                result[fieldName] = options;
            } else {
                // ----- 串前面的編碼
                let forwardCode = [];
                for (let j = 0; j < i; j++) {
                    let forwardVal = sorted[j].value;
                    if (forwardVal) {
                        if (isObject(forwardVal)) forwardVal = forwardVal.value;
                        forwardCode.push(forwardVal);
                    }
                }
                console.log('forwardCode =', forwardCode);
                // ----- 過濾掉不符合的選項
                result[fieldName] = options.filter(item => item.parent.includes(forwardCode.join('-')));
            }
        }
    }
    return result;
}
function setNrFieldOptions(namingRule) { // filter後再設定
    let filteredOption = nrFieldOptionFilter(namingRule);
    let nrRelated = getNrRelatedObj(namingRule, 'classChar');
    // console.log('nrRelated =', nrRelated);
    let objIdList = Object.keys(nrRelated);
    for (const objId of objIdList) {
        let option = filteredOption[`NamingRule${nrRelated[objId].hexKey}`];
        // --- 放Options
        setValueToObj(objId, option);
        // --- 放Value
        let val = nrRelated[objId].value;
        if (val) setValueToObj(objId, nrRelated[objId].value);
    }
}



// ------------------------------ Trans Table Data Format ----------
{ // ----- To Do -#-
    // 加上這頁面的Filter
    // row狀態為deleted時不拿出來
    // 排序用Array
    // 刪除資料
    // Read Data From DB // 直接讀時要轉DataFormat for 程式用
}
// ---------- 畫面 > RAM -----
// tableGetData不變
// moveObjDataToRam : 在這轉格式 (OK)
// saveAllObjDataToDB不變
// ---------- RAM > DB : 不變 -----
// ---------- DB > RAM -----
// 在這需套用Filter? 可以在query DB時就直接filter?
// ---------- RAM > 畫面 -----
// 在這需套用Filter
// getObjDataFromRam : 在這轉格式 -#-
// tableSetData不變
function tableDataArrayToMap(dataArr) {
    // if (Page.pageID != '17108') { return {}; }
    let result = {
        /*
        'rowId': {
            // 程式用資訊
            _rowId: '',
            _dataStatus: 'active/deleted',
        },
        */
    };
    for (let i = 0; i < dataArr.length; i++) {
        let data = dataArr[i];
        let rowId = data._rowId;
        data._dataStatus = 'active';
        result[rowId] = data;
    }
    return result;
}
function tableDataMapToArray(dataMap) {
    // if (Page.pageID != '17108') { return []; }
    let result = [];
    let keys = Object.keys(dataMap);
    for (let i = 0; i < keys.length; i++) {
        let key = keys[i];
        let data = dataMap[key];
        if (data._rowId && data._dataStatus == 'active') { // 用data._rowId Filter出是Data的項目
            { // -#- data加上index資訊
                let rowId = data._rowId;
                let index = dataMap._indArr.indexOf(rowId);
                if (index < 0) { // 沒找到，可能為新加的Row，加到排序Array最後(index為最大)
                    index = dataMap._indArr.length;
                    dataMap._indArr.push(rowId);
                }
                data._sortInd = index;
            }
            result.push(data);
        }
    }
    // Sort
    result.sort((a, b) => a._sortInd - b._sortInd);

    return result;
}
// 未整理
async function sendEmail(input) {
    let Sender = {
        to: ['@hotmail.com'], // string or array
        cc: '', // string or array
        bcc: '', // string or array
        message: { // contains raw delivery information for the email
            subject: 'Hello from Firebase!',
            text: 'This is the plaintext section of the email body.',
            html: 'This is the <code>HTML</code> section of the email body.',
            attachments: '(message object)', // 之後需要再加
        },
    }
    await dbAddDocument(Db, 'mail', input);
}
async function getSn() {
    // await jQuery.getScript("https://www.gstatic.com/firebasejs/8.10.1/firebase-functions.js")
    // .fail(function () {
    //     console.log('Fail include XXX library.');
    // });
    const fns = firebase.app(Db.name_).functions("asia-east1");
    // 3) 呼叫 onCall 函式
    try {
        const res = await fns.httpsCallable("getNextSeq")(); // 無參數
        console.log("序號 = " + res.data.seq);
        console.log("序號 = " + String(res.data.seq).padStart(4, '0'));
        return res.data.seq;
    } catch (e) {
        console.error(e);
        console.log("呼叫失敗：" + (e.message || e));
        return null;
    }
}
////////////////////////////////////////////////////////////////////////////////
// --- A2O
async function DBsearchDocFromPath(collection, fieldName, value) { // 改過應該會更好用，queryDocInColl(collection, condition)
    /*
    * --- Function ---
    * Search DB 查詢取得 doc & FUNOBJ ID
    * --- Inputs ---
    * collection : 要搜尋的路徑
    * fieldName : 要比對的field名稱
    * value : 要比對的數值
    * --- Example ---
    * path = '/FuncObject/';
    * fieldName = 'name';
    * value = 123;
    * await DBsearchDocFromPath(path, fieldName, value);
    * 
    * --- Output ---
    * Object : dbDocData
    */
    let dbDocData = {};
    //讀取DB
    await Db.firestore().collection(collection).where(fieldName, '==', value).get().then((snapshot) => {
        docs = snapshot.docs;
        if (docs.length) {
            dbDocData = docs[0].data();
        }
    }).catch(function (e) {
        console.log('check docId=' + dbDocId + ' err=' + e);
        // return false;
    });
    return dbDocData;
}
// --- 目前沒用
async function asyncReadDocFromPath(pathList, entry) { // 平行讀這些資料，並放到RAM:Page.AsyncReadTemp
    if (!Page.AsyncReadTemp) {
        Page.AsyncReadTemp = {};
    }
    if (!entry) {
        console.log('!entry');
        entry = Page.AsyncReadTemp;
    }
    // Initial/清空 RAM
    let keys = Object.keys(entry);
    for (let i = 0; i < keys.length; i++) {
        delete entry[keys[i]];
    }

    async function sub_DBreadDocFromPath(path) {
        console.log('讀:', path);
        let readData = await DBreadDocFromPath(path);
        console.log('readData =', readData);
        entry[path] = readData;
    }
    let objIdPromise = []; // 產生平行處理的清單
    for (let i = 0; i < pathList.length; i++) {
        objIdPromise[i] = new Promise((resolve) => {
            resolve(sub_DBreadDocFromPath(pathList[i]));
        });
    }

    // 啟動平行處理
    await Promise.all(objIdPromise);
    /* ----- Ref
    Page.objIDs = getObjIdList(Page.pageLayout.ObjIdPath);
    objIdList = Object.keys(Page.objIDs);

    async function loadDic(objId) {
        let DocPath = `/DIC/${objId}`;
        let obj = PLgetObjectByObjID(objId);

        if (obj['fieldType'] == 'fileBrowser') {
            Page.objIDs[objId]['dictionary'] = await DBreadDocFromPath(DocPath);
            memDownloadFile(objId);
        } else {
            Page.objIDs[objId]['dictionary'] = await DBreadDocFromPath(DocPath);
        }
        // Form Field Radio、Checkbox：有設定值：清空原本拉的、選項變為設定值
        // 沒設定值：用原本美工拉的
        iniCheckboxRadio(objId, obj['fieldType']);
    }
    let objIdPromise = []; // 產生平行處理的清單
    for (let i = 0; i < objIdList.length; i++) {
        objIdPromise[i] = new Promise((resolve) => {
            resolve(loadDic(objIdList[i]));
        });
    }
    // 啟動平行處理
    await Promise.all(objIdPromise);
    */
}