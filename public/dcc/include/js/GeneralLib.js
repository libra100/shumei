function deepCopy(src) {
    return JSON.parse(JSON.stringify(src));
}
function deepEqualObject(obj1, obj2) {
    if (obj1 === obj2) {
        return true;
    }
    // Null and type checks
    if (typeof obj1 !== 'object' || typeof obj2 !== 'object' || obj1 == null || obj2 == null) {
        return false;
    }
    // Property length
    let keysA = Object.keys(obj1);
    let keysB = Object.keys(obj2);
    if (keysA.length !== keysB.length) {
        return false;
    }
    // Recursive comparison
    for (let key of keysA) {
        if (!keysB.includes(key) || !deepEqualObject(obj1[key], obj2[key])) {
            return false;
        }
    }
    return true;
}
function uniquePush(arr, val) {
    if (Array.isArray(val)) {
    } else {
        val = [val];
    }
    for (let i = 0; i < val.length; i++) {
        let item = val[i];
        if (!arr.includes(item)) {
            arr.push(item);
        }
    }
}
function timestampSecToFormat(timestampMs, formatStr = 'yyyy-MM-dd hh:mm:ss') {
    if (typeof timestampMs !== 'number' || isNaN(timestampMs)) {
        throw new Error('Input must be a number');
    }
    // Convert seconds to milliseconds
    // const timestampMs = timestampSec * 1000;
    // Create a new Date object
    const date = new Date(timestampMs);

    // Format the date
    const year = date.getFullYear().toString();
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    const seconds = date.getSeconds().toString().padStart(2, '0');
    const milliseconds = date.getMilliseconds().toString().padStart(3, '0');
    // console.log('milliseconds =', milliseconds);

    const strYear = getLastNChars(year, countingOccurrences(formatStr, 'y'));
    const strMonth = getLastNChars(month, countingOccurrences(formatStr, 'M'));
    const strDay = getLastNChars(day, countingOccurrences(formatStr, 'd'));
    const strHours = getLastNChars(hours, countingOccurrences(formatStr, 'h'));
    const strMinutes = getLastNChars(minutes, countingOccurrences(formatStr, 'm'));
    const strSeconds = getLastNChars(seconds, countingOccurrences(formatStr, 's'));
    const strMilliseconds = getLastNChars(milliseconds, countingOccurrences(formatStr, '(ms)'));

    formatStr = findAndReplaceAll(formatStr, '(ms)', strMilliseconds); // ms要先，不然會被下面m、s影響
    formatStr = findAndReplaceAll(formatStr, 'y', strYear);
    formatStr = findAndReplaceAll(formatStr, 'M', strMonth);
    formatStr = findAndReplaceAll(formatStr, 'd', strDay);
    formatStr = findAndReplaceAll(formatStr, 'h', strHours);
    formatStr = findAndReplaceAll(formatStr, 'm', strMinutes);
    formatStr = findAndReplaceAll(formatStr, 's', strSeconds);

    // return `${strYear}-${strMonth}-${strDay} ${strHours}:${strMinutes}:${strSeconds}`;
    return formatStr;

    function countingOccurrences(str, char) {
        // let count = 0;
        // for (let i = 0; i < str.length; i++) {
        //     if (str[i] === char) {
        //         count++;
        //     }
        // }
        // return count;
        // Use a regular expression to count occurrences
        const regex = new RegExp(char, 'g');
        const matches = str.match(regex);
        return matches ? matches.length : 0;
    }
    function getLastNChars(str, n) {
        return str.slice(-n);
    }
    function findAndReplaceAll(str, findChar, replaceStr) {
        let ind = str.indexOf(findChar);
        str = str.replaceAll(findChar, '');
        str = insertChar(str, replaceStr, ind);
        return str;
    }
    function insertChar(originalString, charToInsert, position) {
        // Ensure the position is valid
        if (position < 0 || position > originalString.length) {
            return originalString; // Or handle the error as needed
        }
        // Insert the character
        return originalString.slice(0, position) + charToInsert + originalString.slice(position);
    }
}
function timestampMsToFormat(timestampMs, formatStr = 'yyyy-MM-dd hh:mm:ss') { // 不限ms，純timestamp也可用
    if (typeof timestampMs !== 'number' || isNaN(timestampMs)) {
        // throw new Error('Input must be a number');
    }
    // Convert seconds to milliseconds
    // const timestampMs = timestampSec * 1000;
    // Create a new Date object
    const date = new Date(timestampMs);

    // Format the date
    const year = date.getFullYear().toString();
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    const seconds = date.getSeconds().toString().padStart(2, '0');
    const milliseconds = date.getMilliseconds().toString().padStart(3, '0');
    // console.log('milliseconds =', milliseconds);

    const strYear = getLastNChars(year, countingOccurrences(formatStr, 'y'));
    const strMonth = getLastNChars(month, countingOccurrences(formatStr, 'M'));
    const strDay = getLastNChars(day, countingOccurrences(formatStr, 'd'));
    const strHours = getLastNChars(hours, countingOccurrences(formatStr, 'h'));
    const strMinutes = getLastNChars(minutes, countingOccurrences(formatStr, 'm'));
    const strSeconds = getLastNChars(seconds, countingOccurrences(formatStr, 's'));
    const strMilliseconds = getLastNChars(milliseconds, countingOccurrences(formatStr, '(ms)'));

    formatStr = findAndReplaceAll(formatStr, '(ms)', strMilliseconds); // ms要先，不然會被下面m、s影響
    formatStr = findAndReplaceAll(formatStr, 'y', strYear);
    formatStr = findAndReplaceAll(formatStr, 'M', strMonth);
    formatStr = findAndReplaceAll(formatStr, 'd', strDay);
    formatStr = findAndReplaceAll(formatStr, 'h', strHours);
    formatStr = findAndReplaceAll(formatStr, 'm', strMinutes);
    formatStr = findAndReplaceAll(formatStr, 's', strSeconds);

    // return `${strYear}-${strMonth}-${strDay} ${strHours}:${strMinutes}:${strSeconds}`;
    return formatStr;

    function countingOccurrences(str, char) {
        // let count = 0;
        // for (let i = 0; i < str.length; i++) {
        //     if (str[i] === char) {
        //         count++;
        //     }
        // }
        // return count;
        // Use a regular expression to count occurrences
        const regex = new RegExp(char, 'g');
        const matches = str.match(regex);
        return matches ? matches.length : 0;
    }
    function getLastNChars(str, n) {
        return str.slice(-n);
    }
    function findAndReplaceAll(str, findChar, replaceStr) {
        let ind = str.indexOf(findChar);
        str = str.replaceAll(findChar, '');
        str = insertChar(str, replaceStr, ind);
        return str;
    }
    function insertChar(originalString, charToInsert, position) {
        // Ensure the position is valid
        if (position < 0 || position > originalString.length) {
            return originalString; // Or handle the error as needed
        }
        // Insert the character
        return originalString.slice(0, position) + charToInsert + originalString.slice(position);
    }
}
function currentDateTime(formatStr) {
    const currentDate = new Date();
    // let seconds = currentDate / 1000;
    let ms = Math.floor(currentDate.getTime());
    let currentDateTime = timestampSecToFormat(ms, formatStr);
    return currentDateTime;
}
function generateRandomCode(length) { // 產生長度n、0~z的隨機碼
    const characters = '0123456789abcdefghijklmnopqrstuvwxyz';
    let randomCode = '';
    for (let i = 0; i < length; i++) {
        const randomIndex = Math.floor(Math.random() * characters.length);
        randomCode += characters.charAt(randomIndex);
    }
    return randomCode;
}
function getStringBetween(text, start, end, mode = 'endFromLast') {
    const startIndex = text.indexOf(start);
    if (startIndex === -1) {
        return null;  // Start string not found
    }

    // Start from the character after the start string
    const startOfSubstring = startIndex + start.length;
    let endIndex;
    switch (mode) {
        case 'endFollowed':
            endIndex = text.indexOf(end, startOfSubstring);
            break;
        case 'endFromLast':
            endIndex = text.lastIndexOf(end);
            break;
        default: // 'endFromLast'
            endIndex = text.lastIndexOf(end);
    }
    if (endIndex === -1) {
        return null;  // End string not found
    }

    // Extract the substring from startOfSubstring to endIndex
    return text.substring(startOfSubstring, endIndex);
}
async function promiseAll(callback, actList) {
    /* example - Read Dictionary
    let dicAll = {};
    await promiseAll(loadDic, objIdList, input1, input2);
    console.log('dicAll =', dicAll);

    async function loadDic(objId, input1, input2) {
        // console.log('loadDic arguments =', arguments);
        // console.log('objId =', objId);
        let docPath = `/DIC/${objId}`;
        dicAll[objId] = await DBreadDocFromPath(docPath);
    }
    */
    // console.log('arguments =', arguments);
    // Convert arguments object to an array to manipulate it easily
    let args = Array.prototype.slice.call(arguments);
    // Remove the first element(callback)
    args.splice(0, 1);
    // console.log('args =', args);

    let promiseList = []; // 產生平行處理的清單
    for (let i = 0; i < actList.length; i++) {
        promiseList[i] = new Promise((resolve) => {
            args[0] = actList[i];
            resolve(callback.apply(this, args));
        });
    }
    await Promise.all(promiseList); // 啟動平行處理
}
// ------------------------------ System Message ------------------------------
async function callSystemMessage(msgId) {
    await triggerPopup(2528);
    let text;
    if (msgId.startsWith('MSG_')) {
        text = await getSystemMessage(msgId);
    } else {
        text = msgId;
    }
    document.querySelector('#COPSYS_Popup-Popup-2528-2528_text span').textContent = text;
}
async function getSystemMessage(msgId) { // return err msg string
    let path = `/System/System/SysMsg/${msgId}`;
    let readData = await DBreadDocFromPath(path);
    // -#- 之後再套語言
    let text = readData.tableMessageContent[0].DisplayContent;
    return text;
}
function displaySnackbar(pos, content) {
    let snackbar = document.getElementById('snackbar');
    snackbar.innerHTML = content;

    let x = pos.x;
    let y = pos.y;
    snackbar.style.setProperty('left', `${x}px`);
    snackbar.style.setProperty('top', `${y}px`);
    appendFadeCss();

    // append css
    snackbar.className = 'show';
    // After 3 seconds, remove the show class from DIV
    setTimeout(function () {
        snackbar.className = snackbar.className.replace('show', '');
    }, 3000);

    function appendFadeCss() {
        removeFadeCss();
        const styleSheet = document.createElement('style');
        styleSheet.id = 'snackbarStyle';
        styleSheet.innerHTML = `
@-webkit-keyframes fadein {
    from {top: ${y + 30}px; opacity: 0;}
    to {top: ${y}px; opacity: 1;}
}

@keyframes fadein {
    from {top: ${y + 30}px; opacity: 0;}
    to {top: ${y}px; opacity: 1;}
}

@-webkit-keyframes fadeout {
    from {top: ${y}px; opacity: 1;}
    to {top: ${y + 30}px; opacity: 0;}
}

@keyframes fadeout {
    from {top: ${y}px; opacity: 1;}
    to {top: ${y + 30}px; opacity: 0;}
}
`;
        document.head.appendChild(styleSheet);
    }
    function removeFadeCss() {
        let snackbarStyle = document.getElementById('snackbarStyle');
        if (snackbarStyle) {
            snackbarStyle.remove();
        }
    }
}
// ------------------------------ Dictionary ------------------------------
function getRamDic(objId) {
    if (Page.objIDs[objId]) {
        return Page.objIDs[objId].dictionary;
    } else {
        return {};
    }
}
function getRamDicValue(objId, valuePathStr) { // 取得Dic Value // Array length = 0 -> return null
    // RegisterTransfer有類似function : getDataFromEntry(){}
    /*
    valuePathStr : TableGeneralFunction.value
    */
    let entry = getRamDic(objId);
    let value = getDataFromEntry(entry, valuePathStr);
    if (value && Array.isArray(value) && value.length == 0) {
        value = null;
    }

    return value;
}
// ------------------------------ BoF ------------------------------
function getSearchingCondition(resultTableId, objId) {
    let conditionEleList = [];
    { // 用Trigger Source來取得最近的Form
        let table = document.getElementById(resultTableId);
        let conditionFormId = table.getAttribute('lf-conditionformid');
        if (conditionFormId) { // 用Layout Flag找Form
            let formIdList = conditionFormId.split(',');
            for (let formId of formIdList) {
                let form = document.querySelector(`[objecttype="form"][data-id="${formId}"]`);
                // console.log('form =', form);
                if (isValidId(form.id)) formId = form.id;
                let formObj = PLgetObjectByObjID(formId, 'form');
                let fields = getAllObjects(formObj.elements, 'Form Field');
                for (const field of fields) {
                    field.formId = formObj.id;
                }
                conditionEleList = conditionEleList.concat(fields);
            }
        } else if (objId) {
            let formObj = plGetClosestObj(objId, 'form');
            if (formObj) {
                // 列出所有Form Field
                let fields = getAllObjects(formObj.elements, 'Form Field');
                for (const field of fields) {
                    field.formId = formObj.id;
                }
                conditionEleList = fields;
            } else { // 沒有搜尋條件的總表
            }
        } else { // 同上面
            let formIdList = conditionFormId.split(',');
            for (let formId of formIdList) {
                let form = document.querySelector(`[objecttype="form"][data-id="${formId}"]`);
                // console.log('form =', form);
                if (isValidId(form.id)) formId = form.id;
                let formObj = PLgetObjectByObjID(formId, 'form');
                let fields = getAllObjects(formObj.elements, 'Form Field');
                for (const field of fields) {
                    field.formId = formObj.id;
                }
                conditionEleList = conditionEleList.concat(fields);
            }
        }
    }
    // console.log('conditionEleList =', conditionEleList);

    // ----- 取得Search Condition值
    let searchConditionList = [];
    {
        for (const field of conditionEleList) {
            let srcId = field.id;
            const srcIdDbPath = ObjIDtoDbPath(srcId);
            let srcIdFieldName = srcIdDbPath.field;
            srcIdFieldName = srcIdFieldName.split('-').join('.');

            let index = isFromDynamicObj(srcId); // A2O
            if (index > 0) srcIdFieldName = srcIdFieldName + '#' + index;

            let objData = getObjValueFromScreen(srcId, { parentSelector: `div[data-id="${field.formId}"]` });
            // console.log('objData =', objData);
            if (!isValidValue(objData) || objData == '' || objData?.value == '') continue;

            let combineCond;
            switch (field.fieldType) {
                case 'text': // 支援關鍵字搜尋
                    if (objData) {
                        // combineCond = {
                        //     type: 'fieldKeyword',
                        //     fieldId: srcId,
                        //     key: srcIdFieldName,
                        //     value: objData,
                        //     collection: srcIdDbPath.collection
                        // };
                        // -#-關鍵字搜尋再想別的辦法
                        combineCond = {
                            key: ignoreUndefined(srcIdFieldName),
                            operator: '==',
                            value: ignoreUndefined(objData),
                            collection: srcIdDbPath.collection
                        };
                    }
                    break;
                case 'size': // 先預設都是日期區間
                    if (isAllKeyHasValue(objData)) {
                        combineCond = {
                            type: 'range',
                            fieldId: srcId,
                            key: srcIdFieldName,
                            value: objData,
                            collection: srcIdDbPath.collection
                        };
                    }
                    break;
                case 'select':
                    if (isObject(objData) ||
                        (Array.isArray(objData) && objData.length == 1 && isObject(objData[0]))) {
                        if (Array.isArray(objData)) objData = objData[0];
                        // console.log('condition is Object');
                        combineCond = {
                            key: `${ignoreUndefined(srcIdFieldName)}.value`,
                            operator: '==',
                            value: ignoreUndefined(objData.value),
                            collection: srcIdDbPath.collection
                        };
                    } else if (Array.isArray(objData) && objData.length > 1) {
                        let condVal = [];
                        for (const data of objData) {
                            condVal.push(data.value);
                        }
                        combineCond = {
                            key: `${ignoreUndefined(srcIdFieldName)}.value`,
                            operator: 'in',
                            value: condVal,
                            collection: srcIdDbPath.collection
                        };
                    } else {
                        // console.log('condition is NOT Object');
                        combineCond = {
                            key: ignoreUndefined(srcIdFieldName),
                            operator: '==',
                            value: ignoreUndefined(objData),
                            collection: srcIdDbPath.collection
                        };
                    }
                    break;
                default:
                    combineCond = {
                        key: ignoreUndefined(srcIdFieldName),
                        operator: '==',
                        value: ignoreUndefined(objData),
                        collection: srcIdDbPath.collection
                    };
            }
            // console.log('search condition =', combineCond);
            if (combineCond) {
                searchConditionList.push(combineCond);
            }
        }
        searchConditionList.reverse();
    }
    return searchConditionList;

    function ignoreUndefined(val) {
        if (val == undefined || val == null) {
            val = '';
        }
        return val;
    }
    function isAllKeyHasValue(data) {
        if (!data) return false;
        let hasVal = [];
        let keys = Object.keys(data);
        for (let i = 0; i < keys.length; i++) {
            let val = data[keys[i]];
            hasVal.push(val && val != '');
        }
        return hasVal.every(item => item === true);
    }
}
async function summarySearch(objId, options = {}) {
    // options.searchConditionList為暫用
    /*
    options = {
        reverse: false, // 搜尋結果反過來放
    };
    */
    let fq, fwhere;
    if (moduleMode) {
        // --- Firestore v9 Modular API ---
        fq = FirebaseApp.query;
        fwhere = FirebaseApp.where;
    }

    let resultTableId;
    { // ----- 取得顯示結果用的Table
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

    let searchConditionList = [];
    { // ----- 取得Search Condition (key operator value 結構)
        if (options?.searchConditionList) {
            searchConditionList = options.searchConditionList;
        } else {
            searchConditionList = getSearchingCondition(resultTableId, objId);
        }
        console.log('search Condition List =', structuredClone(searchConditionList));
    }

    // ----- 資料庫位置
    let dbLocId = []; // 要搜尋的DB位置(存成ID，等等才能用ObjIDtoDbPath(objId)去帶入entryDoc for 兩層或以上總表)
    let headerInfo = tableGetHeaderID(resultTableId);
    {
        const headerIds = headerInfo.colKeys;
        let dbLocColl = []; // 要搜尋的DB位置(供判斷位置是否重複)
        for (const headerId of headerIds) {
            if (!isValidId(headerId)) { continue; } // for ItemNum
            let idSplit = headerId.split('_');
            let cd = idSplit[1];
            if (!dbLocColl.includes(cd)) {
                dbLocColl.push(cd);
                dbLocId.push(headerId);
            }
        }
        // console.log('dbLocColl =', dbLocColl);
        // console.log('dbLocId =', dbLocId);
    }

    let dbRefInfo = {};
    let mainCollName; // 以哪個搜尋出的 DB Ref 結果來顯示
    { // ----- 已設定的Main Search Coll ( -#- 先設在Table的字典，之後看要不要改在Dev Panel設定)
        const searchCollSet = getRamDicValue(resultTableId, 'searchColl');
        if (searchCollSet == 'myId') {
            const dbSearchPath = ObjIDtoDbPath(resultTableId);
            mainCollName = dbSearchPath.collection;
        } else if (isValidId(searchCollSet)) {
            const dbSearchPath = ObjIDtoDbPath(searchCollSet);
            mainCollName = dbSearchPath.collection;
        }
    }
    { // ----- 取得CollRef、決定Main Search Coll
        for (const dbLoc of dbLocId) {
            // ----- 指定Collection
            const dbSearchPath = ObjIDtoDbPath(dbLoc);
            const searchColl = dbSearchPath.collection;
            // console.log('dbSearch collection =', searchColl);
            let dbRef;
            if (moduleMode) {
                // --- Firestore v9 Modular API ---
                const { collection } = FirebaseApp;
                dbRef = collection(Db, searchColl);
            } else {
                // --- Firestore v8 Namespaced / Compat API ---
                dbRef = Db.firestore().collection(searchColl);
            }

            let searchCond = structuredClone(searchConditionList);
            // ----- 移除不是這個Collection用的搜尋條件
            for (let i = searchCond.length - 1; i >= 0; i--) {
                const condSearchColl = searchCond[i].collection;
                if (condSearchColl == 'fromDyObj') continue; // 保留條件，fromDyObj A2O

                if (condSearchColl != searchColl)
                    searchCond.splice(i, 1);
            }
            dbRefInfo[searchColl] = {
                conds: searchCond,
                searchCondLen: searchCond.length,
                remainConds: [],
                ref: dbRef,
            };

            // ----- 如果他有套用Filter則拿來當main
            if (dbRefInfo[searchColl].searchCondLen > 0 && !mainCollName)
                mainCollName = searchColl;

            // ----- 如果已有main，其他搜尋條件不再套'in'的，因 cannot use more than one 'in' filter.
            if (false && mainCollName) {
                let removedConds = [];
                const keptOne = (mainCollName == searchColl);

                if (keptOne) { // 只留一個'in'、'array-contains-any'的條件
                    let hasIn = false;
                    const keptConds = [];

                    for (const item of searchCond) {
                        const isInType = ['in', 'array-contains-any'].includes(item.operator);
                        if (isInType) {
                            if (hasIn) {
                                removedConds.push(item); // 移除後收集
                                continue; // 不保留
                            }
                            hasIn = true; // 第一次遇到 in 類條件
                        }
                        keptConds.push(item); // 保留
                    }
                    searchCond = keptConds;        // 替換為保留後的結果
                } else { // 移除所有'in'、'array-contains-any'的條件
                    // 全移除這兩種條件
                    removedConds = searchCond.filter(item =>
                        ['in', 'array-contains-any'].includes(item.operator)
                    );

                    searchCond = searchCond.filter(item =>
                        !['in', 'array-contains-any'].includes(item.operator)
                    );
                }

                dbRefInfo[searchColl].remainConds = removedConds;
            }

            // ----- 套用Filter
            // dbRef = await dbQuery(dbRef, searchCond);

            // ----- 濾掉已刪除文件 // 要全部Doc都有這欄位
            // await dbRef.where("_docStatus", "!=", "deleted");

            // dbRefInfo[searchColl].ref = dbRef;
        }
    }
    let searchColls = Object.keys(dbRefInfo);
    if (!mainCollName) mainCollName = searchColls[0];
    { // ----- 開始搜尋資料庫
        for (const coll of searchColls) {
            let searchCond = dbRefInfo[coll].conds;
            { // ----- 非main的不再套'in'的，因 cannot use more than one 'in' filter.
                let removedConds = [];
                const keptOne = (mainCollName == coll);

                if (keptOne) { // 只留一個'in'、'array-contains-any'的條件
                    let hasIn = false;
                    const keptConds = [];

                    for (const item of searchCond) {
                        const isInType = ['in', 'array-contains-any'].includes(item.operator);
                        if (isInType) {
                            if (hasIn) {
                                removedConds.push(item); // 移除後收集
                                continue; // 不保留
                            }
                            hasIn = true; // 第一次遇到 in 類條件
                        }
                        keptConds.push(item); // 保留
                    }
                    searchCond = keptConds; // 替換為保留後的結果
                } else { // 移除所有'in'、'array-contains-any'的條件
                    // 全移除這兩種條件
                    removedConds = searchCond.filter(item =>
                        ['in', 'array-contains-any'].includes(item.operator)
                    );

                    searchCond = searchCond.filter(item =>
                        !['in', 'array-contains-any'].includes(item.operator)
                    );
                }

                dbRefInfo[coll].remainConds = removedConds;
            }
            { // ----- 套用Filter
                let dbRef = dbRefInfo[coll].ref;
                // console.log('>>>',coll);
                dbRef = await dbQuery(dbRef, searchCond, dbRefInfo[coll]);
                if(coll == 'SeedExchange/SeedExchange/Receive') {
                	dbRef = dbRef.orderBy("ReceiveDate", "desc");
            	} else {
                	dbRef = dbRef.orderBy("autoSaveSaveDateTime", "desc");
        		}
                dbRefInfo[coll].ref = dbRef;
            }
        }
    }

    // console.log('dbRefInfo =', dbRefInfo);
    if (false) { // 用搜尋出較少的當mainCollName
        let minKey = null;
        let minValue = null;

        for (const [key, obj] of Object.entries(dbRefInfo)) {
            if (obj.docCnt === -1) continue;
            if (!minValue || obj.docCnt < minValue.docCnt) {
                minKey = key;
                minValue = obj;
            }
        }
        mainCollName = minKey;
    }
    // if (!mainCollName) mainCollName = searchColls[0];
    // console.log('000 mainCollName =', mainCollName);

    await newClusterize(dbRefInfo, mainCollName, resultTableId);

    async function dbQuery(dbRef, condList, info) {
        let res = dbRef;
        if (condList.length) {
            let cond = condList.pop();

            if (cond.type == 'fieldKeyword' || cond.type == 'range') {
                if (info) {
                    if (!info.otherCond) info.otherCond = [];
                    info.otherCond.push(cond);
                }
                res = dbRef;

            } else {
                if (typeof cond["value"] === "undefined") {
                    // 無值 → 跳過，遞迴下一個條件
                    res = await dbQuery(dbRef, condList);
                } else {
                    let nextRef;
                    if (moduleMode) {
                        // --- Firestore v9 Modular API ---
                        nextRef = fq(res, fwhere(cond["key"], cond.operator, cond["value"]));
                    } else {
                        // --- Firestore v8 Namespaced / Compat API ---
                        nextRef = res.where(cond["key"], cond.operator, cond["value"]); // 不需要 await
                    }
                    res = await dbQuery(nextRef, condList);
                }
            }
        } else {
            res = dbRef;
        }
        return res;
    }
}
async function newClusterize(dbRefInfo, mainCollName, tableId) {
    // console.log('--- newClusterize ---');

    // --- 集合與分頁設定 ---
    const PAGE_SIZE = 50; // 每批筆數（20~100 之間看體驗調整）

    // --- DOM 物件 ---
    const $scrollArea = document.querySelector(`#${tableId} .dataTables_scrollBody`);
    const $contentArea = document.querySelector(`#${tableId} .dataTables_scrollBody tbody`);
    const $hint = document.getElementById("hint");

    const headerInfo = tableGetHeaderID(tableId);
    const colSpanLen = headerInfo.colKeys.length;

    // --- Clusterize 初始化 ---
    const clusterize = new Clusterize({
        scrollElem: $scrollArea,
        contentElem: $contentArea,
        rows: [],
        tag: 'tr',
    });

    // --- 內部狀態 ---
    // let lastDoc = null;        // Firestore 游標（上一批最後一筆）
    // let loading = false;       // 是否正在抓取
    // let ended = false;       // 是否已到資料尾端
    // let seenIds = new Set();   // 去重（避免重覆）
    // let rowsState = [];         // ⭐ 目前畫面上的所有 <tr>（字串）快取
    UserInput[tableId].Clusterize = {
        lastDoc: null,        // Firestore 游標（上一批最後一筆）
        loading: false,       // 是否正在抓取
        ended: false,       // 是否已到資料尾端
        seenIds: new Set(),   // 去重（避免重覆）
        rowsState: [],         // ⭐ 目前畫面上的所有 <tr>（字串）快取

        dbRefInfo: dbRefInfo,
        mainCollName: mainCollName
    };

    // --- 顯示提示訊息（右上角） ---
    function setHint(text) {
        // $hint.textContent = text || "";
        // if (text && text != '') console.log('Clusterize Hint :', text);
    }

    // --- 時間格式化 ---
    function fmtTS(ts) {
        if (!ts) return '';
        const d = ts.toDate ? ts.toDate() : new Date(ts);
        const Y = d.getFullYear();
        const M = String(d.getMonth() + 1).padStart(2, '0');
        const D = String(d.getDate()).padStart(2, '0');
        const h = String(d.getHours()).padStart(2, '0');
        const m = String(d.getMinutes()).padStart(2, '0');
        const s = String(d.getSeconds()).padStart(2, '0');
        return `${Y}-${M}-${D} ${h}:${m}:${s}`;
    }

    // --- 建一列 <tr> HTML（依你的欄位調整）---
    function rowHtml_ex(d) {
        return `
        <tr class="row-fixed">
            <td>${d.Name ?? ''}</td>
            <td>${d.ContactInformationEmail ?? ''}</td>
            <td>${d.AcademicMembershipCategoryAcademicNonmembershipCategory ?? ''}</td>
        </tr>
    `.trim();
    }
    function rowHtml(docData, itemNum) {
        const dataTr = tableRenderDataRow(headerInfo, docData);
        // 把Doc Name藏項次
        let span = document.createElement('span');
        span.setAttribute('id', docData._docId);
        // 項次
        span.textContent = itemNum;
        const td = dataTr.querySelector('td.item-num');
        td.appendChild(span);
        // mod
        const mod = ((itemNum % 2) == 0) ? 'even' : 'odd';
        dataTr.setAttribute('class', mod);
        return dataTr;
    }

    // =======================
    // ⭐ Rows 管理小工具
    // =======================
    function resetRows() {
        const innerState = UserInput[tableId].Clusterize;

        innerState.rowsState = [];
        clusterize.update(innerState.rowsState);
    }
    function appendRows(htmlRows) { // 先更新快取，再讓 Clusterize 追加（最小重排）
        const innerState = UserInput[tableId].Clusterize;

        innerState.rowsState.push(...htmlRows);
        // clusterize.append(htmlRows);
        clusterize.update(innerState.rowsState);
    }
    function stripTrailingSysRow() { // 如果最後一列是系統提示（載入中/已到底），把它移除後用 update 同步
        const innerState = UserInput[tableId].Clusterize;
        const rowsState = innerState.rowsState;

        if (rowsState.length && rowsState[rowsState.length - 1].includes('class="sys-row"')) {
            innerState.rowsState.pop();
            clusterize.update(innerState.rowsState);
        }
    }
    // 已顯示的資料列數（排除 sys-row）
    function currentDataRowCount() {
        const innerState = UserInput[tableId].Clusterize;
        return innerState.rowsState.reduce((n, html) => n + (html.includes('class="sys-row"') ? 0 : 1), 0);
    }

    // --- 載入一批資料，並 append 到 Clusterize ---
    async function loadNextBatch() {
        $contentArea.style.cursor = 'progress';

        const innerState = UserInput[tableId].Clusterize;
        if (innerState.loading || innerState.ended) return;
        innerState.loading = true;

        console.log('> loadNextBatch...');
        // 顯示「載入中…」系統列
        appendRows([`<tr class="sys-row"><td colspan="${colSpanLen}">載入中…</td></tr>`]);

        try {
            /*
            const collRef = collection(db, COLL_PATH);

            // 若 createdAt 可能為 null（serverTimestamp 首次寫入未回填），可先排除避免亂序
            // 若後台保證每筆都有 createdAt，可把 where 拿掉
            const baseQ = query(
                collRef,
                where(ORDER_FIELD, "!=", null),  // 可選
                orderBy(ORDER_FIELD, "desc"),
                limit(PAGE_SIZE)
            );
            
            const q = lastDoc
                ? query(collRef, where(ORDER_FIELD, "!=", null), orderBy(ORDER_FIELD, "desc"), startAfter(lastDoc), limit(PAGE_SIZE))
                : baseQ;
            */
            // ✅ 使用你傳進來的 dbRef（外部已 where() + orderBy()
            let snap;
            let dbRefInfo = innerState.dbRefInfo;
            let mainCollName = innerState.mainCollName;
            let dbRef = dbRefInfo[mainCollName].ref;
            if (moduleMode) {
                // getFirestore, collection, query, orderBy, limit, startAfter, where, getDocs
                const { query, limit, startAfter, getDocs } = FirebaseApp;
                let q = !innerState.lastDoc
                    ? query(dbRef, limit(PAGE_SIZE))
                    : query(dbRef, startAfter(innerState.lastDoc), limit(PAGE_SIZE));

                snap = await getDocs(q);
            } else {
                let q = !innerState.lastDoc
                    ? dbRef.limit(PAGE_SIZE)
                    : dbRef.startAfter(innerState.lastDoc).limit(PAGE_SIZE);

                snap = await q.get();
            }

            // 移除「載入中…」
            stripTrailingSysRow();

            if (snap.empty) {
                innerState.ended = true;
                appendRows([`<tr class="sys-row"><td colspan="${colSpanLen}">— 以下空白 —</td></tr>`]);
                setHint("已載到最後");
                return;
            }

            // 轉成 <tr> 字串陣列，並去重
            let resDataList = [];
            snap.forEach(doc => {
                const docId = doc.id;
                if (innerState.seenIds.has(docId)) return;

                const docData = doc.data();

                // --- 已刪除的Data不顯示
                if (docData._docStatus == 'deleted') return; // 跳過這一筆（forEach 裡用 return 相當於 continue） // -#-之後要在上面濾

                innerState.seenIds.add(docId);
                docData._docId = docId;
                resDataList.push(docData);

                // const dataTr = rowHtml(docData);
                // rows.push(dataTr.outerHTML);
            });

            { // --- 套其他in的條件
                const conditions = dbRefInfo[mainCollName].remainConds || []; // 條件（可含多個 in）
                if (conditions.length > 0) {
                    // console.log('conditions =', conditions);
                    // const filtered = filterDocsByConds(resDataList, conditions);
                    const filtered = new Set();
                    for (const data of resDataList) {
                        // if (matchAll(data, conditions)) filtered.add(data._docId);
                        if (matchAll(data, conditions)) filtered.add(data);
                    }
                    // console.log('filtered =', filtered);
                    resDataList.length = 0;
                    resDataList.push(...filtered);
                    // const filteredList = resDataList.filter((item) => filtered.includes(item._docId));
                    // resDataList = filteredList;
                }

                { // 濾掉 keyword / range 的
                    const otherCond = dbRefInfo[mainCollName].otherCond || [];
                    // console.log('otherCond =', otherCond);
                    let filtered = resDataList.filter(item => {
                        for (let c of otherCond) {
                            if (c.type === "range") {
                                let key = c.key;
                                let d = new Date(item[key]);
                                let d1 = new Date(c.value.input1);
                                let d2 = new Date(c.value.input2);

                                if (isNaN(d)) return false;           // 這筆沒有日期
                                if (d < d1 || d > d2) return false;   // 不在區間內
                            }
                        }
                        return true;
                    });
                    resDataList = filtered;
                }
            }

            { // --- 濾掉別的(有filter)collection沒有的
                const finalIds = await intersectDocIdsAcrossCollections(resDataList, dbRefInfo, mainCollName);
                // finalIds 就是「同時存在於所有需要檢查之集合」的文件 ID 交集
                // console.log('交集 docIds:', finalIds);
                const filteredList = resDataList.filter((item) => finalIds.includes(item._docId));
                resDataList = filteredList;
            }

            { // ----- 補別的Collection的欄位資料
                let searchColls = Object.keys(dbRefInfo);
                for (const searchColl of searchColls) {
                    if (searchColl == mainCollName) continue;

                    const ref = getRamDicValue(tableId, 'ref');
                    const referTo = ref?.filter(item => item.collection === searchColl);

                    let allData = {};
                    await promiseAll(appendOtherData, resDataList);

                    for (let i = 0; i < resDataList.length; i++) {
                        resDataList[i] = { ...resDataList[i], ...allData[resDataList[i]._docId] };
                    }

                    async function appendOtherData(data) {
                        let readDocId;
                        if(referTo){
                            const referToId = referTo[0].referTo;
                            let objIdDataPath = ObjIDtoDbPath(referToId);
                            readDocId = data[objIdDataPath.field];
                        }else{
                            readDocId = data._docId;
                        }
                        let readData = await DBreadDocFromPath(`/${searchColl}/${readDocId}`);
                        allData[data._docId] = readData;
                    }
                }
            }

            { // ----- 放到畫面上
                const rows = [];
                const base = currentDataRowCount(); // 當前已經有幾筆資料列（1-based 會 +1）
                let batchCount = 0;
                for (const docData of resDataList) {
                    const itemNum = base + (++batchCount); // 1-based 顯示
                    const dataTr = rowHtml(docData, itemNum);
                    rows.push(dataTr.outerHTML);
                }
                if (rows.length) {
                    appendRows(rows);
                    // tableSetSpan(tableId); // 目前有Bug，span的欄位沒隱藏
                    tableResize(tableId);
                }
            }


            innerState.lastDoc = snap.docs[snap.docs.length - 1] || innerState.lastDoc;

            if (snap.size < PAGE_SIZE) {
                innerState.ended = true;
                appendRows([`<tr class="sys-row"><td colspan="${colSpanLen}">— 以下空白 —</td></tr>`]);
                setHint("已載到最後");
            } else {
                setHint(`已載入：${innerState.seenIds.size} 筆`);
            }
            tableReadMode(tableId);

        } catch (err) {
            console.error("loadNextBatch error:", err);
            // 出錯也把「載入中…」拿掉
            stripTrailingSysRow();
            appendRows([`<tr class="sys-row"><td colspan="${colSpanLen}">載入失敗，請重試</td></tr>`]);
        } finally {
            innerState.loading = false;
        }

        $contentArea.style.cursor = 'default';
    }

    // --- 近底自動續載 ---
    const THRESHOLD_PX = 300; // 離底 300px 開始預抓
    $scrollArea.addEventListener("scroll", () => {
        const nearBottom = ($scrollArea.scrollTop + $scrollArea.clientHeight) >= ($scrollArea.scrollHeight - THRESHOLD_PX);
        if (nearBottom) loadNextBatch();
    });

    // --- 重新載入（清空狀態與畫面）---
    function resetAndReload() {
        const innerState = UserInput[tableId].Clusterize;
        innerState.lastDoc = null;
        innerState.loading = false;
        innerState.ended = false;
        innerState.seenIds.clear();
        resetRows(); // ⭐ 清空 Clusterize rows
        loadNextBatch();
    }
    // $reloadBtn.addEventListener("click", resetAndReload);

    // --- 首次載入 ---
    resetAndReload();

    // =====================================================
    // 工具: 將陣列分段（Firestore where(..., 'in', [...]) 一次最多 10 個）
    // =====================================================
    function chunk(arr, size = 10) {
        const out = [];
        for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
        return out;
    }

    // =====================================================
    // 工具: 查詢某個集合中「存在於 ids 的 docId」集合（用 in 分段做）
    // 回傳 Set<string>（該集合中實際存在的 ID）
    // =====================================================
    async function fetchExistingIdsByDocIdIn(ref, ids) {
        if (!ids || ids.length === 0) return new Set();
        const chunks = chunk(ids, 10); // v8: 'in' 最多 10 個值
        const found = new Set();
        for (const part of chunks) {
            const snap = await ref
                .where(firebase.firestore.FieldPath.documentId(), "in", part)
                .get();
            snap.forEach(doc => found.add(doc.id));
        }
        return found;
    }
    // ref：你已經套好其他（非 in）條件後的 Query 物件
    // candidateIds：目前交集的 docId 候選清單
    async function fetchDocsByDocIdIn(ref, candidateIds, inChunkSize = 10) {
        if (!candidateIds || candidateIds.length === 0) return [];
        const docs = [];
        for (const part of chunk(candidateIds, inChunkSize)) {
            const snap = await ref
                .where(firebase.firestore.FieldPath.documentId(), 'in', part)
                .get();
            snap.forEach(d => docs.push({ id: d.id, data: d.data() }));
        }
        return docs;
    }

    // 讀取巢狀路徑 "a.b.c"
    function getByPath(obj, path) {
        if (!obj || !path) return undefined;
        return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
    }

    // 支援 ==, !=, >, >=, <, <=, in, not-in, array-contains, array-contains-any
    function matchOne(val, op, target) {
        switch (op) {
            case '==': return val === target;
            case '!=': return val !== target;
            case '>': return val > target;
            case '>=': return val >= target;
            case '<': return val < target;
            case '<=': return val <= target;
            case 'in': {
                if (!Array.isArray(target) || target.length === 0) return false;
                return target.includes(val);
            }
            case 'not-in': {
                if (!Array.isArray(target) || target.length === 0) return true;
                return !target.includes(val);
            }
            case 'array-contains': {
                if (!Array.isArray(val)) return false;
                return val.includes(target);
            }
            case 'array-contains-any': {
                if (!Array.isArray(val) || !Array.isArray(target) || target.length === 0) return false;
                return val.some(v => target.includes(v));
            }
            default: return false;
        }
    }

    // 多條件 AND
    function matchAll(data, conds = []) {
        for (const { key, operator, value } of conds) {
            const v = getByPath(data, key);
            if (!matchOne(v, operator, value)) return false;
        }
        return true;
    }

    // conditions：你提供的格式（可能含多個 in）
    function filterDocsByConds(docs, conditions) {
        const matched = new Set();
        for (const { id, data } of docs) {
            if (matchAll(data, conditions)) matched.add(id);
        }
        return matched; // Set<string>
    }

    // =====================================================
    // 主程式: 多個 collection 的 docId 交集
    // - resDataList: 初始主要查詢結果（含 _docId）
    // - dbRefInfo: 你的結構 { [collName]: { ref, searchCondLen, ... } }
    // - mainCollName: 主集合名稱（跳過）
    // 回傳: 交集 docId 的陣列（依需要也可回傳 Set）
    // =====================================================
    async function intersectDocIdsAcrossCollections(resDataList, dbRefInfo, mainCollName) {
        // Step 1: 初始 ID 集合（去重）
        let currentIds = new Set(
            resDataList.map(x => x && x._docId).filter(Boolean).map(String)
        );
        if (currentIds.size === 0) return [];

        // Step 2: 逐一對其他集合取交集
        const searchColls = Object.keys(dbRefInfo);
        for (const collName of searchColls) {
            if (collName === mainCollName) continue;

            const info = dbRefInfo[collName];
            if (!info || info.searchCondLen === 0) continue; // 沒有條件就略過

            const ref = info.ref; // 假設這裡已是 collection 參考 (非 query)，已套好非 in 條件
            const conditions = info.remainConds || []; // 條件（可含多個 in）

            // // --- 取出目前候選 ID 的存在集合
            // const foundSet = await fetchExistingIdsByDocIdIn(ref, Array.from(currentIds));

            // --- 只用 documentId in 拉回候選文件 → 前端套 conditions
            const docs = await fetchDocsByDocIdIn(ref, Array.from(currentIds), 10);
            console.log('docs =', docs);

            // 先濾掉 Firestore 層可做的（filterDocsByConds）
            const foundSet = filterDocsByConds(docs, conditions);

            // --- 再濾掉日期 / 其他 range 類型條件
            if (info.otherCond && info.otherCond.length > 0) {
                    const rangeFiltered = filterDocsByRangeConds(docs, info.otherCond);

                    // 兩者交集：Firestore結果 ∩ 日期結果
                    const combined = new Set();
                    for (const id of foundSet) {
                        if (rangeFiltered.has(id)) combined.add(id);
                    }
                    // 更新 foundSet
                    foundSet.clear();
                    for (const id of combined) foundSet.add(id);
            }

            // --- 交集：只保留同時存在於該集合的 ID
            const nextIds = new Set();
            for (const id of currentIds) {
                if (foundSet.has(id)) nextIds.add(id);
            }

            currentIds = nextIds;

            // 若交集已空，提早結束
            if (currentIds.size === 0) break;
        }

        // --- 輸出 finalIds，並縮減 resDataList 只留交集
        const finalIds = Array.from(currentIds);
        const filteredList = resDataList.filter(item => finalIds.includes(String(item._docId)));
        resDataList.length = 0;                // 保留原參考，原地覆寫
        resDataList.push(...filteredList);

        return Array.from(currentIds);
    }
    function filterDocsByRangeConds(docs, conds) {
        const out = new Set();

        docs.forEach(doc => {
            let ok = true;

            for (let c of conds) {
                if (c.type === "range") {
                    let key = c.key;
                    const data = doc.data;

                    let d = new Date(data[key]);
                    let d1 = new Date(c.value.input1);
                    let d2 = new Date(c.value.input2);

                    if (isNaN(d)) { ok = false; break; }
                    if (d < d1 || d > d2) { ok = false; break; }
                }
            }

            const docId = doc.id;
            if (ok) out.add(String(docId));
        });

        return out;
    }
}
async function numberGenerator(method) {
    let partNumber, pnWoSn, serialCode; // ( pnWoSn = Part Number without Serial Number )
    let result = {
        // baseCode: '',
        // serial: '',
        // status: '' // 待確認：pending、已確認OK：confirmed、重覆：duplicate、處理中：inProgress
    };
    try {
        let localNumber = '';
        let NRdoc, NRcharDoc;
        let activeObj;
        let activeId = UserInput.ActiveObjID;
        if (!method) { // ----- 判斷用哪種方法
            /*
            old : ID - fromDynamicObj
            new : ID - COPSYS_NamingRule-XXX-List-List_NamingRule007
            attr : Naming Ind @ class & NamingRule @ attribute 
            temporary : 暫時編號
            */
            let activeEle = document.getElementById(activeId);
            let whichNamingRule = activeEle.getAttribute('whichNamingRule');
            if (whichNamingRule) {
                method = 'attr';
                activeObj = PLgetObjectByObjID(activeId);
            }
            if (!method) { // 上面沒結果 > 繼續判斷
                let objectIdList = Object.keys(Page.objIDs);
                for (let i = 0; i < objectIdList.length; i++) {
                    if (isFromDynamicObj(objectIdList[i])) {
                        method = 'old';
                        break;
                    }
                }
            }
            if (!method) { // 上面沒結果 > 繼續判斷
                activeObj = PLgetObjectByObjID(activeId);
                let activeEle;
                // console.log('activeObj =', activeObj);
                if (activeObj.widgetType == 'Form Field' && activeObj.fieldType == 'selectPopup') {
                } else { // 目前用於點到Button儲存，自動Get ID
                    activeObj = PLgetObjectByObjID(Page.docIdField);
                    activeEle = document.getElementById(Page.docIdField);
                }
                if (activeEle && activeEle.getAttribute('whichNamingRule')) {
                    method = 'attr';
                } else if (activeObj.whichNamingRule) {
                    method = 'new';
                } else {
                    method = 'temporary';
                }
            }
            console.log('method =', method);
        }
        switch (method) { // ----- 開始取得編碼
            case 'old': // 舊方法 (COPSYS_fromDyObj-)
                {
                    // 讀Naming Rule
                    let namingRule = Page.pageSetting.NamingRule;
                    let NRpath = `/NamingRule/${namingRule}`;
                    NRdoc = await DBreadDocFromPath(NRpath);

                    let PNnumber = '';

                    // -------------------- 分類碼 --------------------
                    // 取得分類碼資訊
                    let classInfo = NRdoc.TableInitial;
                    let classCnt = classInfo.length;
                    console.log('幾個分類碼 ?', classCnt);

                    // 畫面上最後一個分類碼設定欄位
                    let lastClassIdPartial = System.IdPrefix + '_fromDyObj-' + classCnt;
                    let lastClassId = jQuery(`[id^="${lastClassIdPartial}"]`).attr('id');
                    console.log('lastClassId =', lastClassId);

                    let itemId;
                    let selVal;
                    // 取得畫面上分類碼設定值
                    for (let i = 0; i < classCnt; i++) {
                        let DyObjID = System.IdPrefix + '_fromDyObj-' + (i + 1);
                        // console.log('DyObjID =', DyObjID);
                        itemId = jQuery(`[id^="${DyObjID}"]`).attr('id');
                        // console.log('itemId =', itemId);
                        let value = getObjValueFromScreen(itemId);
                        selVal = jQuery(`#${itemId}`).find('select').val();
                        if (isObject(value)) {
                            value = value.value;
                        }
                        PNnumber += value;
                        // console.log('value =', value);
                    }

                    let lastClassPath = Page.ProgData[lastClassId];
                    console.log('lastClassPath =', lastClassPath);
                    let lastClassDoc = await DBreadDocFromPath(lastClassPath);

                    let selId;
                    let table = lastClassDoc.TableClassNaming;
                    for (let i = 0; i < table.length; i++) {
                        if (table[i].ClassNaming.value == selVal) {
                            selId = table[i].ItemNum;
                        }
                    }

                    // -------------------- 特性碼 --------------------
                    // 取得特性碼資訊
                    // let NRcharPath = lastClassDoc.DynamicObjects.Children[0];
                    let NRcharPath = lastClassDoc.DynamicObjects.Children[selId];
                    NRcharDoc = await DBreadDocFromPath(NRcharPath);
                    console.log('NRcharDoc =', NRcharDoc);

                    let charCnt = NRcharDoc.tableCharacter.length;
                    console.log('幾個特性碼 ?', charCnt);

                    // 取得畫面上特性碼設定值
                    // -#- 之後可能會是值
                    for (let i = classCnt; i < classCnt + charCnt; i++) {
                        let DyObjID = System.IdPrefix + '_fromDyObj-' + (i + 1);
                        // console.log('DyObjID =', DyObjID);
                        itemId = jQuery(`[id^="${DyObjID}"]`).attr('id');
                        // console.log('itemId =', itemId);
                        let value;
                        if (itemId) {
                            value = getObjValueFromScreen(itemId);
                            if (value) {
                                let item = PLgetObjectByObjID(itemId);
                                switch (item.widgetType) {
                                    case 'Form Field':
                                        switch (item.fieldType) {
                                            case 'select':
                                                if (isObject(value)) {
                                                    value = value.value;
                                                }
                                                break;
                                            case 'month':
                                                // 第幾個特性碼 : i - classCnt
                                                let charDefInfo = NRcharDoc.tableCharacter[i - classCnt];
                                                let charRandomId = charDefInfo.ItemNum;
                                                let charDyId = NRcharDoc.DynamicObjects.Children[charRandomId];
                                                let charNamingTable = Page.ProgData[charDyId].tableChaNamingStart;
                                                let format = charNamingTable[0].ChaNaming.value;
                                                // console.log('format =', format);
                                                value = fieldMonthToFormat(value, format);
                                                // console.log('value =', value);
                                                break;
                                            default:
                                        }
                                        break;
                                    default:
                                }
                            }
                        } else {
                            value = 'ZZ';
                        }
                        PNnumber += value;
                        console.log('PNnumber =', PNnumber);
                    }

                    let DyObj = System.IdPrefix + '_fromDyObj-' + 1;
                    DyObj = jQuery(`[id^="${DyObj}"]`).attr('id');
                    // console.log('DyObj =', DyObj);
                    let parentObjID = PLgetObjectParentID(DyObj);
                    let objDataPath = ObjIDtoDbPath(parentObjID);
                    let collectionPath = objDataPath.collection;
                    // console.log('collectionPath =', collectionPath);

                    // Get Serial Number
                    let PNprefix = NRdoc.Prefix;
                    if (PNprefix) {
                        partNumber = PNprefix + '_' + PNnumber;
                    } else {
                        partNumber = PNnumber;
                    }

                    // console.log('partNumber =', partNumber);
                    pnWoSn = partNumber;
                    serialCode = await getSerialNumber(partNumber, collectionPath);
                    Temporary.pn = partNumber; // 240330
                    Temporary.sn = serialCode; // 240330
                    partNumber = partNumber + serialCode;
                    console.log('Part Number =', partNumber);

                    if (Page.pageID == '17127') {
                        setValueToObj('COPSYS_FuncObject-ZZZ_ID', partNumber);
                    }

                    let pnField = findPnField();
                    console.log('pnField =', pnField);
                    if (pnField) {
                        jQuery(`#${pnField} input`).val(partNumber);
                    }
                }
                break;
            case 'new': // 新方法 (COPSYS_NamingRule-${namingRule}-List-List_NamingRule00N)
                {
                    // console.log('activeObj =', activeObj);
                    let namingRule = activeObj.whichNamingRule;
                    let nrInfo = Page.ProgData[`NamingRule/${namingRule}/List/List`];
                    // console.log('nrInfo =', nrInfo);

                    let ind = 0;
                    // ----- 分類碼
                    let classCode = '';
                    for (let i = 0; i < nrInfo.exClassCnt; i++) {
                        let val = getObjValueFromScreen(`${System.IdPrefix}_NamingRule-${namingRule}-List-List_NamingRule${ind.toString(16).toUpperCase().padStart(3, '0')}`);
                        // console.log('val =', val);
                        if (val) {
                            if (isObject(val)) { val = val.value; }
                            classCode += val;
                        } else {
                            return 'insufficientConditions';
                        }
                        ind++;
                    }
                    // console.log('classCode =', classCode);
                    // ----- 特性碼
                    let charCode = '';
                    let charCnt = nrInfo.exCharCnt[classCode];
                    for (let i = 0; i < charCnt; i++) {
                        // 取得畫面上特性碼設定值
                        let fieldName = `NamingRule${ind.toString(16).toUpperCase().padStart(3, '0')}`;
                        let charFieldId = `${System.IdPrefix}_NamingRule-${namingRule}-List-List_${fieldName}`;
                        let val = getObjValueFromScreen(charFieldId);
                        // console.log('val =', val);
                        if (val) {
                            let item = PLgetObjectByObjID(charFieldId);
                            switch (item.widgetType) {
                                case 'Form Field':
                                    switch (item.fieldType) {
                                        case 'select':
                                            if (isObject(val)) {
                                                val = val.value;
                                            }
                                            break;
                                        case 'month':
                                            // 第幾個特性碼 : ind
                                            let charDefInfo = nrInfo[fieldName];
                                            let format = charDefInfo[0].value;
                                            // console.log('format =', format);
                                            val = fieldMonthToFormat(val, format);
                                            // console.log('val =', val);
                                            break;
                                        default:
                                    }
                                    break;
                                default:
                            }
                            charCode += val;
                        } else {
                            return 'insufficientConditions'; // -#- Popup
                        }
                        ind++;
                    }
                    // console.log('charCode =', charCode);
                    // ----- 流水碼
                    let prefix = nrInfo.prefix;
                    if (prefix) {
                        pnWoSn = `${prefix}_${classCode}${charCode}`;
                    } else {
                        pnWoSn = `${classCode}${charCode}`;
                    }
                    // console.log('pnWoSn =', pnWoSn);
                    let objDataPath = ObjIDtoDbPath(activeId);
                    let collectionPath = objDataPath.collection;
                    let charLength = nrInfo.exCharLength[classCode];
                    let snLength = nrInfo.exLength - nrInfo.exClassLength - charLength;
                    serialCode = await getSerialNumber(pnWoSn, collectionPath, snLength);
                    partNumber = `${pnWoSn}${serialCode}`;
                    // console.log('partNumber =', partNumber);
                }
                break;
            case 'attr': // 
                {
                    // console.log('activeObj =', activeObj);
                    let activeId = activeObj.id;
                    let activeEle = document.getElementById(activeId);
                    let namingRule = activeEle.getAttribute('whichNamingRule');
                    let nrInfo = Page.ProgData[`NamingRule/${namingRule}/List/List`];
                    console.log('nrInfo =', nrInfo);

                    let ind = 0;
                    // ---------- 分類碼 ----------
                    let classCodeArr = [];
                    let classCodeLocal = '';
                    for (let i = 0; i < nrInfo.exClassCnt; i++) {
                        let classStr = `NamingRule${ind.toString(16).toUpperCase().padStart(3, '0')}`;
                        let targetEle = document.querySelector(`.${classStr}`);
                        let targetId = targetEle.id;
                        let val = getObjValueFromScreen(targetId, { currentTarget: targetEle });
                        // console.log('val =', val);
                        if (val) {
                            if (isObject(val)) { val = val.value; }
                            classCodeArr.push(val);
                            // classCode += val;
                        } else {
                            return 'insufficientConditions';
                        }
                        // 本土編號
                        let codeTable = nrInfo[classStr];
                        for (let j = 0; j < codeTable.length; j++) {
                            let found = false;
                            if (!found) {
                                let data = codeTable[j];
                                let parentCodes = data.parent;
                                if (!parentCodes) { // 第一個沒parent
                                    if (data.value == classCodeArr.join('')) {
                                        classCodeLocal += data['zh-TW'];
                                        found = true;
                                        break;
                                    }
                                } else {
                                    for (let k = 0; k < parentCodes.length; k++) {
                                        let parentCode = parentCodes[k];
                                        parentCode = parentCode.replaceAll('-', '');
                                        if (`${parentCode}${data.value}` == classCodeArr.join('')) {
                                            classCodeLocal += data['zh-TW'];
                                            found = true;
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                        ind++;
                    }
                    let classCode = classCodeArr.join('');
                    console.log('classCode =', classCode);

                    // ---------- 特性碼 ----------
                    let charCodeArr = [];
                    let charCodeLocal = '';
                    if (document.querySelector('.namingRuleCharacterTable')) { // 特性是寫在表上
                        // 取得特性碼定義表
                        let readData = await DBreadDocFromPath(`/NamingRule/${namingRule}/List/CharacterList`);
                        let charList = readData[classCodeArr.join('-')];
                        console.log('charList =', charList);
                        // 
                        let tableId = document.querySelector(`.namingRuleCharacterTable[whichNamingrule="${namingRule}"]`).id;
                        console.log('tableId =', tableId);
                        let tableData = tableGetDataWithHierarchy(tableId);
                        console.log('tableData =', tableData);

                        for (let i = 0; i < charList.length; i++) {
                            // 找符合特性名稱的
                            let def = charList[i];
                            let charDefName, cat1 = def.Character.Category1, cat2 = def.Character.Category2;
                            if (cat1 && cat2) {
                                charDefName = `${cat1}-${cat2}`;
                            } else {
                                charDefName = cat1 || cat2 || '';
                            }
                            const charItem = tableData.find(item => item.SpecDescription === charDefName);
                            // 轉成碼
                            let val = charValToCode(def, charItem);
                            charCodeArr.push(val);
                        }
                    } else {
                        let charCnt = nrInfo.exCharCnt[classCode];
                        if (!charCnt) { charCnt = nrInfo.exCharCnt.default; }
                        for (let i = 0; i < charCnt; i++) {
                            // 取得畫面上特性碼設定值
                            let classStr = `NamingRule${ind.toString(16).toUpperCase().padStart(3, '0')}`;
                            let charField = document.querySelector(`.${classStr}`);
                            let charFieldId = charField.id;
                            let val = getObjValueFromScreen(charFieldId, { currentTarget: charField });
                            // console.log('val =', val);
                            if (val) {
                                let item = PLgetObjectByObjID(charFieldId);
                                switch (item.widgetType) {
                                    case 'Form Field':
                                        switch (item.fieldType) {
                                            case 'select':
                                            case 'datalist':
                                                if (isObject(val)) {
                                                    val = val.value;
                                                }
                                                // 本土編號
                                                let codeTable = nrInfo[classStr];
                                                // console.log('codeTable =', codeTable);
                                                for (let j = 0; j < codeTable.length; j++) {
                                                    let data = codeTable[j];
                                                    if (data.value == val) {
                                                        charCodeLocal += data['zh-TW'];
                                                        break;
                                                    }
                                                }
                                                break;
                                            case 'month':
                                                // 第幾個特性碼 : ind
                                                let charDefInfo = nrInfo[classStr];
                                                let format = charDefInfo[0].value;
                                                // console.log('format =', format);
                                                val = fieldMonthToFormat(val, format);
                                                // console.log('val =', val);
                                                charCodeLocal += val;
                                                break;
                                            default:
                                        }
                                        break;
                                    default:
                                }
                                charCodeArr.push(val);
                                // charCode += val;
                            } else {
                                return 'insufficientConditions'; // -#- Popup
                            }
                            ind++;
                        }
                    }
                    let charCode = charCodeArr.join('');
                    console.log('charCode =', charCode);

                    // ---------- 無流水碼的編號 ----------
                    let prefix = nrInfo.prefix;
                    if (prefix) {
                        pnWoSn = `${prefix}_${classCode}${charCode}`;
                    } else {
                        pnWoSn = `${classCode}${charCode}`;
                    }

                    // ---------- 流水碼 ---------- // -#- 之後還需加用Query方式取得流水碼
                    // console.log('pnWoSn =', pnWoSn);
                    let collectionPath = objDataPath.collection;
                    let charLength = nrInfo.exCharLength[classCode];
                    if (!charLength) { charLength = nrInfo.exCharLength.default; } // For Shumei 共用特性碼
                    if (!charLength) { charLength = 0; }
                    let snLength = nrInfo.exLength - nrInfo.exClassLength - charLength;
                    serialCode = await getSerialNumber(pnWoSn, collectionPath, snLength);
                    console.log('serialCode =', serialCode);
                    partNumber = `${pnWoSn}${serialCode}`;
                    // console.log('partNumber =', partNumber);

                    if (Page.pageID == '34322') { // "-"要在Naming Rule中定義
                        if (prefix) {
                            partNumber = `${prefix}_${classCode}-${charCode}-${serialCode}`;
                        } else {
                            partNumber = `${classCode}-${charCode}-${serialCode}`;
                        }
                        localNumber = `${classCodeLocal}-${charCodeLocal}-${serialCode}`;
                        setValueToObj('COPSYS_SeedStore-ZZZ_ManagementInformationLocalNumber', localNumber);
                    }
                }
                break;
            case 'temporary': // 沒定義NR > 取得暫時ID
                { // 暫時以日期 + Random Code編碼
                    partNumber = generateTemporaryId();
                }
                break;
            default:
        }
        switch (method) { // ----- 取得本土編碼，放入RAM
            case 'old':
                break;
            case 'new':
                break;
            case 'attr':
                break;
            case 'temporary':
                break;
            default:
        }
        if (method != 'old') {
            setValueToObj(activeId, partNumber);
        }

        { // ----- 相似的ID檢查 > Popup顯示
            if (Page.pageID == '17127') {
                await triggerPopup(10790);
            } else {
            }
            // 比對
            if (method != 'temporary') {
                let objDataPath = ObjIDtoDbPath(activeId);
                let list = await similarIdCheck(pnWoSn, objDataPath.collection);
                // --- display on popup table
                if (Page.pageID == '17127') {
                    await funObjIdCheck(list);
                } else {
                }
            }
        }

        { // ----- 紀錄，將前面的碼記錄起來，for找相似ID用
            // result.baseCode = pnWoSn;
            // result.serial = serialCode;
            // console.log('result =', result);
            // Page.UserData['System/usedCodes/usedCodes'] = result;

            let objDataPath = ObjIDtoDbPath(activeId);
            let idSplit = activeId.split('_');
            // baseCode
            idSplit[2] = `baseCode${objDataPath.field}`;
            moveObjDataToRam(idSplit.join('_'), pnWoSn);
            // serial
            idSplit[2] = `serial${objDataPath.field}`;
            moveObjDataToRam(idSplit.join('_'), serialCode);
        }

        async function getSerialNumber(PNwoSN, collectionPath, SNlength) { // -#- 之後用cloud function取得 /internalMeta/internalMeta/SerialNumber/objectId
            // PNwoSN = 'FUNOBJ_PWWIWIACJZZ';
            // collectionPath = 'FunctionLib';

            // ( PNwoSN = Part Number without Serial Number )
            // let SNlength = NRdoc.charSerialCntEx;
            // 流水碼碼數 = 預定總碼數 - 分類碼碼數 - 特性碼碼數
            if (!isValidValue(SNlength)) {
                let classSum = 0;
                for (let i = 0; i < NRdoc.TableInitial.length; i++) {
                    classSum = classSum + parseInt(NRdoc.TableInitial[i]['ExCnt'], 10);
                }
                let charSum = 0;
                for (let i = 0; i < NRcharDoc.tableCharacter.length; i++) {
                    charSum = charSum + parseInt(NRcharDoc.tableCharacter[i]['Character']['ExCnt'], 10);
                }
                // console.log('classSum =', classSum);
                // console.log('charSum =', charSum);
                SNlength = NRdoc.iniExpCntEx - classSum - charSum;
            }
            let PNwoSNlength = PNwoSN.length;

            let DBserialNumMax = 0;
            // 列清單
            let docNames = await DBgetDocListOfCollection(collectionPath);
            // console.log('docNames =', docNames);
            for (let i = 0; i < docNames.length; i++) {
                let docName = docNames[i];
                if (docName.substring(0, PNwoSNlength) == PNwoSN) {
                    // 取得最大流水碼
                    // console.log('docName =', docName);
                    let DBserialNum = docName.substring(PNwoSNlength);
                    let dbSeqNumInt = parseInt(DBserialNum, 16);//from hex string
                    // console.log('dbSeqNumInt =', dbSeqNumInt);
                    if (dbSeqNumInt > DBserialNumMax) { //新的號碼比較大
                        DBserialNumMax = dbSeqNumInt;//紀錄最大號碼
                    }
                }
            }

            // 新的流水碼為最大流水碼+1
            DBserialNumMax++;
            // console.log('--- DBserialNumMax =', DBserialNumMax);

            let serialNumber = DBserialNumMax.toString(16).toUpperCase().padStart(SNlength, '0');
            // console.log('--- serialNumber =', serialNumber);
            return serialNumber;
        }
        function findPnField() {
            let pnField = null;
            let objIdList = Object.keys(Page.objIDs);
            for (let i = 0; i < objIdList.length; i++) {
                let objId = objIdList[i];
                let dicInfo = Page.objIDs[objId].dictionary;
                if (dicInfo && dicInfo.FieldGeneralFunction && dicInfo.FieldGeneralFunction.value == 'id') {
                    pnField = objId;
                    break;
                }
            }
            return pnField;
        }
        async function similarIdCheck(PNwoSN, collectionPath) {
            // console.log('PNwoSN =', PNwoSN);
            // console.log('collectionPath =', collectionPath);
            let PNwoSNlength = PNwoSN.length;
            // 列清單
            let docNames = await DBgetDocListOfCollection(collectionPath);
            // console.log('docNames =', docNames);
            let similarFunObj = [];
            for (let i = 0; i < docNames.length; i++) {
                let docName = docNames[i];
                if (docName.substring(0, PNwoSNlength) == PNwoSN) {
                    similarFunObj.push(docName);
                }
            }
            return similarFunObj;
        }
        // ----- 不是下拉 > Data轉格式
        function fieldMonthToFormat(dateString, format) { // dateString input : '2024-07'
            // Create a Date object, assuming the first day of the month (2024-07-01)
            const date = new Date(dateString + '-01');
            // Convert to timestamp in ms
            const timestampMs = Math.floor(date.getTime());
            let res = timestampSecToFormat(timestampMs, format);
            return res;
        }
        function charValToCode(def, charItem) {
            let codeTable = def.code;
            // console.log('codeTable =', codeTable);
            // --- 看用哪種方式取得編碼
            let method = getCodingMethod(codeTable);
            // console.log('method =', method);

            let val = charItem.SpecValue; // -#-(待修) value的key name每個table會不同
            let unit = charItem.SpecUnit;
            // --- 開始取得編碼
            let code;
            switch (method) {
                case 'convertValueToCode':
                    code = convertValToExpCode(parseFloat(val), codeTable); // 這是指數，可能要再更多種編碼方式
                    break;
                case 'inRangeToCode':
                    code = inRangeToCode(val, codeTable);
                    break;
                case 'select':
                    code = selectToCode(val, codeTable);
                    break;
                default:
            }
            return code;

            // --- Subs
            function getCodingMethod(codeTable) { // 選項中其中一個(下拉選單) / 
                for (let i = 0; i < codeTable.length; i++) {
                    let codeDef = codeTable[i];
                    if (codeDef.ChaNaming.value.includes('-')) {
                        return 'convertValueToCode'; // 值轉為指定編碼方式
                    }
                }
                for (let i = 0; i < codeTable.length; i++) {
                    let codeDef = codeTable[i];
                    if (codeDef.ChaNaming.text.includes('~')) {
                        return 'inRangeToCode'; // 值介於某個範圍 > 有其邊碼
                    }
                }
                return 'select'; // 編碼內容中其中一項 / 多選一 / 在畫面為下拉選單
            }
            // 取得編碼
            function convertValToExpCode(val, codeList) { // 數值轉為指數邊碼，編碼表由NR來
                // 取得尾碼應該幾位數（統一的 - 數量）
                const dashCount = (codeList[1].ChaNaming.value.match(/-/g) || []).length;
                const digitLen = dashCount;

                // 建立：位數 digitLength -> exponent -> code 對照表
                const suffixMap = {};
                for (const item of codeList) {
                    const { text, value } = item.ChaNaming;
                    const match = text.match(/10<sup>(-?\d+)<\/sup>/);
                    if (!match) continue;

                    const exponent = parseInt(match[1]);
                    suffixMap[exponent] = value;
                }
                // console.log('suffixMap =', suffixMap);

                let exp = 0;
                let base = val;
                // 調整 base 變成 digitLen 位整數（像是 12, 1, 123）
                while (base < Math.pow(10, digitLen - 1)) {
                    base *= 10;
                    exp -= 1;
                }
                while (base >= Math.pow(10, digitLen)) {
                    base /= 10;
                    exp += 1;
                }
                const front = Math.round(base);
                const code = suffixMap[exp];
                if (code) {
                    const suffix = code.slice(-1); // 取最後一碼
                    return `${front}${suffix}`;
                }

                const codeLength = codeList[0].ChaNaming.value.length;
                return '?'.repeat(codeLength);
            }
            function inRangeToCode(val, codeList) {
                for (const item of codeList) {
                    const text = item.ChaNaming.text;

                    // 特殊處理 "<x" 的情況
                    const lessThanMatch = text.match(/^<\s*(\d+(\.\d+)?)/);
                    if (lessThanMatch) {
                        const upper = parseFloat(lessThanMatch[1]);
                        if (val < upper) return item.ChaNaming.value;
                        continue;
                    }

                    // 處理 "a~b" 的情況
                    const rangeMatch = text.match(/^(\d+(\.\d+)?)\s*~\s*(\d+(\.\d+)?)/);
                    if (rangeMatch) {
                        const lower = parseFloat(rangeMatch[1]);
                        const upper = parseFloat(rangeMatch[3]);
                        if (val >= lower && val <= upper) return item.ChaNaming.value;
                    }
                }

                const codeLength = codeList[0].ChaNaming.value.length;
                return '?'.repeat(codeLength); // 沒有符合範圍
            }
            function selectToCode(val, codeList) {
                for (const item of codeList) {
                    if (item.ChaNaming.text === val) {
                        return item.ChaNaming.value;
                    }
                }
                const codeLength = codeList[0].ChaNaming.value.length;
                return '?'.repeat(codeLength);
            }
        }
    } catch (e) {
        console.error(e);
        partNumber = generateTemporaryId();
    }
    return partNumber;

}
async function numberGeneratorDocument() { // 取得文件編碼
    let dicNumber = generateTemporaryId();
    setValueToObj(UserInput.ActiveObjID, dicNumber, { currentTarget: UserInput.Target });
    return dicNumber;
}
function generateTemporaryId(type) {
    // let partNumber = `${currentDateTime('yyMMddhhmmss')}${generateRandomCode(3).toUpperCase()}`;

    const date = new Date();
    // Format the date
    const year = date.getFullYear().toString();
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    const seconds = date.getSeconds().toString().padStart(2, '0');
    const milliseconds = date.getMilliseconds().toString().padStart(3, '0');

    let prefix = 'Temp';
    if (type == 'noPrefix') { prefix = ''; }
    let partNumber = `${prefix}${year.slice(-2)}${getNumCode(month)}${getNumCode(day)}${getNumCode(hours)}${minutes}${seconds}${generateRandomCode(3).toUpperCase()}`;

    return partNumber;
    function getNumCode(str) {
        let res;
        let num = parseInt(str, 10);
        if (num >= 1 && num <= 15) { // 1~16 转换为十六进制
            res = num.toString(16).toUpperCase(); // 转为大写十六进制字符
        } else if (num >= 16 && num <= 35) { // 17~35 从 "G" 开始依次递增
            res = String.fromCharCode('G'.charCodeAt(0) + (num - 16));
        } else { // 超出范围
            res = 'Z';
        }
        return res;
    }
}
async function sumSelBackToOpener(objId) { // 按鈕 : "插入所選的項目" 的Activity (此按鈕會在總表) // 已Check-in : FUNOBJ_EFMESBSWJZZ003
    // ----- 取得顯示結果用的Table ID // -#- 轉共用 (與summarySearch同)
    let resultTableId;
    {
        let allTable = getAllObjects(Page.pageLayout.data, 'Table');
        // console.log('allTable =', allTable);
        resultTableId = allTable[0].id; // 預設為第一個
        for (let i = 0; i < allTable.length; i++) {
            let tableId = allTable[i].id;
            let element = document.getElementById(tableId);
            let isHidden = (element.offsetParent === null);
            if (!isHidden) {
                resultTableId = tableId;
                break;
            }
        }
        console.log('resultTableId =', resultTableId);
    }

    // ----- 取得資料來源 (這些資料是讀資料庫的哪個位置)
    let dbLocId = []; // 要搜尋的DB位置(存成ID，等等才能用ObjIDtoDbPath(objId)去帶入entryDoc for 兩層或以上總表)
    let dbLocList = []; // 要搜尋的DB位置(供判斷位置是否重複)
    {
        let headerInfo = tableGetHeaderID(resultTableId);
        let headerIds = headerInfo.colKeys;
        // console.log('headerIds =', headerIds);
        for (let i = 0; i < headerIds.length; i++) {
            let headerId = headerIds[i];
            if (!isValidId(headerId)) { continue; } // for ItemNum
            let objIdDataPath = ObjIDtoDbPath(headerId);
            let dbPath = `${objIdDataPath.collection}/${objIdDataPath.document}`;
            // let idSplit = headerId.split('_');
            // let cd = idSplit[1];
            if (!dbLocList.includes(dbPath)) {
                dbLocList.push(dbPath);
                dbLocId.push(headerId);
            }
        }
        // console.log('dbLocList =', dbLocList);
        // console.log('dbLocId =', dbLocId);
    }

    // ----- 取得資料
    let selectedData = [];
    {
        let tableData = tableGetDataWithHierarchy(resultTableId);
        // console.log('tableData =', tableData);
        for (let i = 0; i < tableData.length; i++) {
            let item = tableData[i];
            if (item.ItemNum.checked == true) {
                let copiedData = structuredClone(tableData[i]);
                copiedData.ItemNum = item.ItemNum.value;
                selectedData.push(copiedData);
            }
        }
        // console.log('selectedData =', selectedData);
    }

    // ----- Data Stringfy
    let dbLocListStr = JSON.stringify(dbLocList);
    let selectedDataStr = JSON.stringify(selectedData);

    // ----- 資料放入opener sessionStorage (可以不放，以防萬一callback沒有放input)
    // window.opener.sessionStorage.setItem('selectedItems', selectedDataStr);

    // ----- Callback : set Selected Value to Object
    let ele = PLgetObjectByObjID(objId, 'button');
    // console.log('ele =', ele);

    // ----- 
    let summaryType = 'page'; // popup / page
    if (ele._fromPopup) { summaryType = 'popup'; }

    let eventName = 'dataReturnFromSummary';
    switch (summaryType) {
        case 'popup': // Popup總表的狀況 (要set value的object在 同 一頁面上)
            // 1. 通用Callback : Set value to Object
            await sumSelCallback(dbLocListStr, selectedDataStr);
            // 2. 客製Callback
            // jQuery(document).trigger(eventName);
            let event = new Event(eventName);
            document.dispatchEvent(event);
            // 3. 關閉頁面
            // closePopup(target);
            break;
        case 'page': // Pop頁面總表的狀況 (要set value的object在 另 一頁面上)
            if (window.opener) {
                // 1. 通用Callback : Set value to Object
                window.opener.location = `javascript:sumSelCallback('${dbLocListStr}', '${selectedDataStr}');`;
                // 2. 客製Callback : trigger"dataReturnFromSummary"供寫function的人用
                // jQuery(window.opener).trigger(eventName);
                let event = new Event(eventName);
                window.opener.dispatchEvent(event);
                let callbackName = sessionStorage.getItem('callbackName'); // -#- 改?
                if (callbackName) {
                    window.opener.location = `javascript:${callbackName}('${selectedDataStr}');`;
                }
            }
            // 3. 關閉頁面
            close();
            break;
        default:
    }
}
async function sumSelCallback(dbLocList, selectedData) { // 將總表返回的項目填入畫面
    // console.log = function() {}; // 跳過所有 console.log

    dbLocList = JSON.parse(dbLocList);
    selectedData = JSON.parse(selectedData);
    // console.log('dbLocList =', dbLocList);
    // console.log('selectedData =', selectedData);

    let fullData = [];
    { // 重讀DB
        for (let i = 0; i < selectedData.length; i++) {
            let docId = selectedData[i].ItemNum;
            console.log('docId =', docId);
            let rowData = {};
            for (let j = 0; j < dbLocList.length; j++) { // -#- 之後改成promiseAll
                let dbLoc = dbLocList[j];
                dbLoc = dbLoc.replaceAll('/ZZZ', `/${docId}`);
                console.log('dbLoc =', dbLoc);
                let readData = await DBreadDocFromPath(dbLoc);
                rowData = { ...rowData, ...readData }; // merge 2 object
            }
            rowData._dicId = docId;
            fullData.push(rowData); // 裡面還是用Field Name，因為要帶入的欄位ID不一定與來源ID相同
        }
        console.log('fullData =', fullData);
    }
    // UserInput.mainActiveObjId = 'COPSYS_TestPage-TestPage_BasicInfo-projectName'
    { // select-popup value
        let selectPopupId = UserInput.mainActiveObjId;
        if (selectPopupId && fullData.length >= 1) { // 選擇一項/多項
            let data = findDisplayField(fullData, selectPopupId);
            console.log('data =', data);
            let obj = document.getElementById(selectPopupId);
            obj.setAttribute('this_data', JSON.stringify(data));
            const textArray = data.map(item => item.text);
            setValueToObj(selectPopupId, textArray.join(', '));
        } else { // 沒選，不做任何動作 or 不是由SelectPopup彈出的總表
        }
    }
    { // 群組value - 用DOM element
        // let relatedEle = document.querySelectorAll();
    }
    { // 讀字典其他欄位算式為A=A'，A'也是這些DocPath的則帶入
    }

    function findDisplayField(selectedData, objId) { // Return回來的Data Key有很多，要拿哪個來顯示
        let displayKey;
        let firstRow = selectedData[0];
        let keys = flattenKeys(firstRow);
        console.log('keys =', keys);
        { // 1. 用Object ID : Field Name一樣的話，顯示對應的值
            let objIdDataPath = ObjIDtoDbPath(objId);
            console.log('objIdDataPath.field =', objIdDataPath.field);
            for (let i = 0; i < keys.length; i++) {
                let key = keys[i];
                if (key == objIdDataPath.field) {
                    displayKey = key;
                    break;
                }
            }
        }
        if (!displayKey) { // 2. 讀字典 : 算式裡設定A=A'，則找A'的值顯示
            let dic = getRamDic(objId);
            let formula = dic.calculateFormula;
            if (formula && formula != '' && formula.includes('=')) {
                let srcId = formula.split('=')[1].trim();
                let objIdDataPath = ObjIDtoDbPath(srcId);
                for (let i = 0; i < keys.length; i++) {
                    let key = keys[i];
                    if (key == objIdDataPath.field) {
                        displayKey = key;
                        break;
                    }
                }
            }
        }
        let result = [];
        { // 開始整理Data成result
            console.log('displayKey =', displayKey);
            for (let i = 0; i < selectedData.length; i++) {
                let data = selectedData[i];
                let value = data._dicId;
                let text = displayKey ? getDataFromEntry(data, displayKey.split('-')) : value;
                result.push({
                    text: text,
                    value: value
                });
            }
        }
        return result;

        function flattenKeys(object) {
            // console.log('object =', object);
            let flattened = [];

            let flag = [];
            subFunction(object);
            return flattened;

            function subFunction(map) {
                let keys = Object.keys(map);
                for (let i = 0; i < keys.length; i++) {
                    // ----- Do Somthing -----
                    let key = keys[i];
                    let value = map[key];
                    // ----- Do Somthing -----
                    if (isObject(value)) {
                        // console.log('目前路徑 :', flag);
                        flag.push(key);
                        subFunction(value);
                    } else {
                        let path = flag.concat(key);
                        flattened.push(path.join('-'));
                        // logWithBG(`push : ${path.join('-')}`, 'darkcyan');
                    }
                }
                flag.pop();
            }
        }
    }
}
// --- 儲存、送審、審核
async function saveBof(mode) { // 儲存通用流程
    /*
    檢查必填、取得文件名稱、改版資訊、Data>RAM
    依Mode：存RH
    */
    let nextHref;
    { // ----- 阻止跳頁
        const div = UserInput.Target.closest('div'); // widget container
        const a = div.querySelector('a[href]');
        if (a) {
            nextHref = a.href;
            console.log('nextHref =', nextHref);
            UserInput.Event.preventDefault();
        }
    }

    if (develop.dev && !System.iniDone) { alert('initial未完成，無法儲存'); }

    switch (mode) { // ----- 檢查必填欄位
        case 'SaveAsDraft': // 暫存時不用檢查
            break;
        default:
            let reqRes = checkAllFieldRequired();
            if (reqRes.code != 0) {
                await callSystemMessage(reqRes.code);
                return {};
            }
        // if (!isAllObjValValid()) {
        //     await callSystemMessage('MSG_GEFORSTR0008');
        //     return {};
        // }
    }

    // ----- 取得儲存的文件名稱
    await getDocumentName();
    // console.log('docName =', Page.entryDoc);

    // ----- Popup取得改版資訊
    let versionInfo = {};
    switch (mode) {
        case 'SaveAsDraft': // 暫存時不用Popup取得改版資訊
            break;
        default:
            if (develop.dev) {
                let popupId = 58126;
                await triggerPopup(popupId);
                let popupVal = await getPopupValueReturn(popupId);
                if (!popupVal) { return {}; } // 任何原因取不到Data
                versionInfo = popupVal;
            } else {
                versionInfo = {
                    "ChangeType": {
                        "text": "小修正（Patch）- 修正錯字、格式調整",
                        "value": "Patch"
                    },
                    "DescriptionOfChanges": ""
                };
            }
    }

    // ----- Save Revision History
    switch (mode) {
        case 'SaveDirect':
            let rhRes = await saveAllObjDataToDB('RevisionHistory');
            if (rhRes.success) {
            } else {
                logWithBG('Revision History Transaction failure', 'red', 'black');
            }
            break;
        default:
    }

    // ----- Current Data > RAM
    let objIdList = Object.keys(Page.objIDs);
    for (let i = 0; i < objIdList.length; i++) {
        let thisId = objIdList[i];
        // console.log('thisId =', thisId);

        // ----- 需要搬到RAM?
        if (!isObjectPageDepend(thisId)) continue;

        // ----- 唯讀欄位不用搬
        // const readonly = document.querySelector(`#${thisId} [readonly]`);
        // if (readonly) continue;

        // ----- Screen Value to RAM
        let thisObjValue = getObjValueFromScreen(thisId);
        // console.log('thisObjValue =', thisObjValue);
        if (isValidValue(thisObjValue)) {
            moveObjDataToRam(thisId, thisObjValue);
        }

        // ----- 若這欄位有放在總表 > 值寫入清單供後續搜尋
        let dic = Page.objIDs[thisId].dictionary;
        /* 清單有兩種
        在總表是'select' : 清單存值，在總表時就可以列出所有選項
        在總表是'輸入' : 清單key為值，value為DocID，總表搜尋時即可用關鍵字找符合的Doc
        */
        if (isValidValue(thisObjValue) && dic && dic._isSummarySearchField) {
            // initial entry
            if (!Page.UserData[`summarySearchField/${thisId}`]) {
                Page.UserData[`summarySearchField/${thisId}`] = {};
            }
            let key = thisObjValue;
            if (isObject(thisObjValue)) {
                key = thisObjValue.value;
            }
            if (key && key != '' && isValidDbFieldKey(key)) {
                if (dic._isSummarySearchField == 'select') {
                    putDataIntoEntry(Page.UserData[`summarySearchField/${thisId}`], [key], thisObjValue);
                } else {
                    putDataIntoEntry(Page.UserData[`summarySearchField/${thisId}`], [key], Page.entryDoc);
                }
            }
        }

        let thisObj = PLgetObjectByObjID(thisId);
        // ----- (A2O)如果這Object是Select，且Source與User相同，則需存它的Source
        // 路徑Field為：原Field + '#Src'
        // 若項目來源為字典 > 不需要存Option
        if (thisObj && thisObj.widgetType == 'Form Field' && thisObj.fieldType == 'select' &&
            dic && dic.SelectSource && dic.SelectSource.value != 'Dictionary') {
            let thisParentObjID = PLgetObjectParentID(thisId);
            // console.log('thisId =', thisId);
            // console.log('thisParentObjID =', thisParentObjID);
            let parentObjID_split = thisParentObjID.split('_');
            let objId_split = thisId.split('_');
            let srcObjValue = [];
            if (parentObjID_split[1] == objId_split[1]) {
                // console.log('--------------- 選單Source與User相同');
                let options = jQuery(`#${thisId} select option`);
                let value;
                for (let j = 0; j < options.length; j++) {
                    let option = jQuery(options[j]);
                    if (Boolean(option.val())) {
                        value = {
                            text: option.html(),
                            value: option.val()
                        };
                    } else {
                        value = {
                            text: option.html(),
                            value: option.html()
                        };
                    }
                    // console.log('value =', value);
                    srcObjValue.push(value);
                }
                moveObjDataToRam(thisId, srcObjValue);
            }
        }

        // ----- 存特殊功能的表資訊 (ex:連連看、StateMachine、TimingDiagram)
        if (thisObj && thisObj.widgetType == 'Table' && dic && dic.TableGeneralFunction) {
            // specialTableContentToRam(dic.TableGeneralFunction);
            switch (dic.TableGeneralFunction.value) {
                case 'timingDiagram':
                    await saveDataTimingDiagram(thisId);
                    break;
                case 'stateMachine':
                    await saveDataStateMachine(thisId);
                    break;
                case 'connDot':
                    await saveDataConnDot(thisId);
                    break;
                default:
            }
        }
    }

    // ----- 開始存進資料庫 (依Mode改路經)
    let saveRes = await saveAllObjDataToDB(mode, versionInfo);

    { // ----- Show System Message
        if (saveRes.success) {
            switch (mode) {
                case 'SaveAsDraft':
                    await callSystemMessage('暫存完成');
                    break;
                case 'SaveForReview':
                    await callSystemMessage('已將資料送審');
                    break;
                default:
                    await callSystemMessage('MSG_ERUSRDRW0001');
            }
        } else {
            alert(`⚠⚠⚠ 儲存失敗 ⚠⚠⚠\n\n${saveRes.error.message}`);
        }
    }
    // ----- 觸發Custom Signal供後續應用
    if (saveRes.success) jQuery(document).trigger('saveSuccess', []);

    // ----- 儲存完成後Reset ValueChange紀錄
    if (saveRes.success) UserInput.objectValueChange = {};

    if (nextHref) { // ----- 儲存完成後跳頁
        window.location.href = nextHref;
    }

    return saveRes;

    function isValidDbFieldKey(str) {
        /*
        isValidDbFieldKey("hello"); // true
        isValidDbFieldKey("he*llo"); // false
        */
        let invalidSymbol = ['~', '*', '/', '[', ']'];
        return !invalidSymbol.some(symbol => str.includes(symbol));
    }
}
async function SaveDirect() { // 直接儲存，不經審核流程
    if (develop.dev && !System.iniDone) { alert('initial未完成，無法儲存'); }
    await saveBof('SaveDirect');
}
async function saveAsDraft() { // 未完暫存
    if (develop.dev && !System.iniDone) { alert('initial未完成，無法儲存'); }
    await saveBof('SaveAsDraft');
}
async function saveForReview() { // 儲存送審
    // 完成後刪除
    if (User.currUserID !== '002') {
        await saveBof('SaveAsDraft');
        return;
    }

    { // ----- 是否已有文件在審核中
    }

    if (false) { // ----- Popup Review Form
        // --- Review Form各頁面去定義，先略過
        const popupId = '57782';
        await triggerPopup(popupId);
        let popupVal = await getPopupValueReturn(popupId);
        // console.log('popupVal =', popupVal);
        if (!popupVal) { return; } // 任何原因取不到Review Form的Data
        // --- 儲存Review Form
    }
    let reviewData;
    { // ----- Popup送審資料
        const popupId = '21333';
        await triggerPopup(popupId);
        let popupVal = await getPopupValueReturn(popupId);
        // console.log('popupVal =', popupVal);
        if (!popupVal) { return; } // 任何原因取不到Data
        reviewData = popupVal;
    }
    // ----- 存Data到Reviewing Collection
    await saveBof('SaveForReview');

    { // ----- 紀錄文件審核狀態for後續追蹤 (to /internalMeta/Approval)
        let doc = { // 以下可在"簽核項目追蹤"畫面裡看到
            // --- 文件
            Category: '', // 
            Description: '', // 
            Status: '', // 審核人員${}審核中
            // --- 人
            Officer: '', // 承辦人員
            HandlingDate: '', // 承辦日期
            Reviewer: '', // 審查人員
            ReviewDate: '', // 審查日期
            Approver: '', // 核准人員
            ApproverDate: '', // 核准日期
            Duration: '', // 流程天數

            // --- 複製目前的審核表供更新用
        };
    }

    { // ----- 送出送審通知 (to /internalMeta/Message)
        // 讀審核表
    }

    if (false) { // ----- Review過了後 > 同步所有
        let needUpdate = {
            // needUpdateId: { // 要被改的欄位
            //     // 這畫面的欄位 : 新的值
            //     input: newVal
            // }
        }
        let objIdList = Object.keys(Page.objIDs);
        for (let i = 0; i < objIdList.length; i++) {
            let objId = objIdList[i];
            let dic = Page.objIDs[objId].dictionary;
            let dependent = dic._dependentVariables; // objId值改的話會影響到誰? ("誰"有拿objId值來計算)
            if (dependent) {
                let newVal = getObjValueFromScreen(objId);
                for (let j = 0; j < dependent.length; j++) {
                    let depId = dependent[j];
                    if (!needUpdate[depId]) { needUpdate[depId] = {}; }
                    needUpdate[depId][objId] = newVal;
                }
            }
        }
        // console.log('needUpdate =', needUpdate);
        let needUpdateId = Object.keys(needUpdate); // 要在背景更新的Object ID
        // await promiseAll(calcAllNeedUpdate, needUpdateId); // 有拿這個欄位值來計算的話，要更新哪些
    }

    async function calcAllNeedUpdate(objId) { // 這個Object算式裡的值有被改動
        /* objId 有以下情境
        1. COPSYS_Test-Test_table : 這是global設定，只存在一個地方，不用管input有無Z
        2. COPSYS_Test-ZZZ_table
            2-1 裡面的input全部有Z : input都是指定Doc的，改同份Doc
            2-2 裡面的input其中一個沒Z : input含global，要改collection裡所有
        */
        let readData = await DBreadDocFromPath(`/DIC/${objId}`);
        let formula = readData._formula; // #COPSYS_Test-Test_a@+#COPSYS_Test-Test_b@*#COPSYS_Test-Test_b@
        if (formula) {
            // ----- 取所有拿來計算的欄位
            let matches = formula.match(/#(.*?)@/g);
            // Remove the # and @ symbols from the matched results
            let inputArr = matches.map(match => match.slice(1, -1));

            if (objId.split('_')[1].includes('-ZZZ')) { // 情境二
                let hasZ = [];
                for (let i = 0; i < inputArr.length; i++) {
                    hasZ.push(inputArr[i].split('_')[1].includes('-ZZZ'));
                }
                if (hasZ.every(value => value)) { // (同情境一) 所有都有Z > 沒global值
                    console.log(`${objId} 裡面的input全部有Z : input都是指定Doc的，改同份Doc`);
                    // ----- 取欄位值 > 取代到算式中
                    for (let i = 0; i < inputArr.length; i++) {
                        let inputId = inputArr[i];
                        if (objIdList.includes(inputId)) { // 若欄位有在畫面上 > 讀畫面上的值來計算
                            inputVal = needUpdate[objId][inputId]; // 在上面已取好值放在needUpdate
                        } else { // 如果沒在畫面上 > 讀資料庫的值來計算
                            inputVal = await getObjValFromDB(inputId)
                        }
                        formula = formula.replaceAll(`#${inputId}@`, inputVal);
                    }
                    // ----- 計算
                    let func = new Function(`return ${formula};`);
                    let result = func();
                    // console.log('result =', result);
                    // ----- 更新DB
                    let objDataPath = ObjIDtoDbPath(objId); // 這邊會把ZZZ帶entryDoc
                    let entry = {};
                    putDataIntoEntry(entry, objDataPath.field.split('-'), result);
                    await DBwriteDocToPath(`/${objDataPath.collection}/${objDataPath.document}`, entry);
                } else { // 有global值 (-#-補)
                    console.log(`${objId} 裡面的input其中一個沒Z : input含global，要改collection裡所有`);
                    // global 取值
                    // Z取值
                    for (let i = 0; i < inputArr.length; i++) {
                        let inputId = inputArr[i];
                    }
                }
            } else { // 情境一
                console.log(`${objId} 是global設定，只存在一個地方`);
                // ----- 取欄位值 > 取代到算式中
                for (let i = 0; i < inputArr.length; i++) {
                    let inputId = inputArr[i];
                    if (objIdList.includes(inputId)) { // 若欄位有在畫面上 > 讀畫面上的值來計算
                        inputVal = needUpdate[objId][inputId]; // 在上面已取好值放在needUpdate
                    } else { // 如果沒在畫面上 > 讀資料庫的值來計算
                        inputVal = await getObjValFromDB(inputId)
                    }
                    formula = formula.replaceAll(`#${inputId}@`, inputVal);
                }
                // ----- 計算
                let func = new Function(`return ${formula};`);
                let result = func();
                // console.log('result =', result);
                // ----- 更新DB
                let objDataPath = ObjIDtoDbPath(objId);
                let entry = {};
                putDataIntoEntry(entry, objDataPath.field.split('-'), result);
                await DBwriteDocToPath(`/${objDataPath.collection}/${objDataPath.document}`, entry);
            }
        }
    }
    async function getObjValFromDB(objId) {
        await getObjDataFromDBtoRAM(objId, Page.ProgData);
        return getObjDataFromRam(objId, Page.ProgData);
    }
}
async function reviewAction() {
    console.log('reviewAction');
    await triggerPopup(31438);
    let popupVal = await getPopupValueReturn(popupId);

    // let readData = await DBreadDocFromPath(`/${System.reviewCollection}/${Page.entryDoc}`);
    // let status = readData.status;
    // if ((status == 'underReview') &&
    //     objDictionary && objDictionary.ButtonGeneralFunction && objDictionary.ButtonGeneralFunction.value == 'Review') {
    //     // -#- --- 隱藏送審、核准按鈕
    // }
}
// --- 必填、格式、Constraint
function addRequiredMark(objId) {
    // let objId = ele.id;
    // console.log('addRequiredMark =', objId);
    let obj = document.querySelector(`#${objId}`);
    // console.log('obj =', obj);
    if (!obj) { return; }
    const ele = PLgetObjectByObjID(objId);
    // --- Required Class
    obj.classList.add('requiredField');
    // --- Required Mark
    let requiredMark = document.createElement('span');
    requiredMark.className = 'requiredMark';
    requiredMark.textContent = '*';

    let label;
    let widgetType = ele.widgetType;
    switch (widgetType) {
        case 'Form Field':
            label = obj.querySelector('label.elementor-field-label');
            let labelWidth = label ? label.style.getPropertyValue('width') : null;
            let isHidden = (label.offsetParent === null);
            let offsetWidth = label.offsetWidth;
            // console.log('labelWidth =', labelWidth);
            if (label && !isHidden && (offsetWidth > 0)) { // && labelWidth && labelWidth != '0px'
                // ----- Mark在字後
                // label.appendChild(requiredMark);
                // ----- Mark在字前
                label.innerHTML = requiredMark.outerHTML + label.innerHTML;
                // ----- 重新設定Label Width
                // let mark = obj.querySelector('.requiredMark');
                // const markWidth = mark.offsetWidth;
                // const newWidth = `${parseFloat(labelWidth) + markWidth}px`;
                // label.style.setProperty('width', newWidth);
            } else { // 沒有Label or Label Width=0，Mark加在欄位前面
                if (obj.classList.contains('elementor-field-type-advRadioCheckbox')) {
                    const subGroup = obj.querySelector('.elementor-field-subgroup');
                    // parent.insertBefore(newNode, referenceNode);
                    obj.insertBefore(requiredMark, subGroup);
                } else {
                    let field = obj.querySelector('.elementor-field');
                    if (!field) field = obj.querySelector('.elementor-field-subgroup');
                    let parent = field.parentNode;
                    parent.insertBefore(requiredMark, field);
                }
            }
            break;
        case 'image':
            let img = obj.querySelector('img');
            if (img) {
                let parent = img.parentNode;
                parent.insertBefore(requiredMark, img);
            }
            break;
        default:
    }
}
function checkAllFieldRequired() {
    // remove all field highlight
    removeFieldHighlight('all');
    let allRequiredField = document.querySelectorAll('.requiredField');
    let res = {
        code: 0,
        messageId: [],
        message: null
    };
    for (let i = 0; i < allRequiredField.length; i++) {
        let objId = allRequiredField[i].id;
        if (!isRequireValid(objId)) {
            let msgId = 'MSG_GEUSRREQ0001';
            res.code = msgId;
            res.messageId.push(msgId);
            // Highlight Field
            setFieldHighlight(objId); // 沒用
            // Append Invalid Flag
            let obj = document.querySelector(`#${objId}`);
            obj.classList.add('requireInvalid');
            // Error Msg
            if (!res.message) {
                res.message = getSystemMessage(msgId);
            }
        }
    }
    return res;
}
function isRequireValid(objId) { // 檢查欄位必填 // return T/F
    // ----- 隱藏的欄位不用檢查必填
    let element = document.getElementById(objId);
    let isHidden = (element.offsetParent === null);
    // console.log('isHidden =', isHidden);
    if (isHidden) return true;

    // ----- Bypass, Popup上的要在點OK/Save時檢查
    let obj = PLgetObjectByObjID(objId);
    if (obj._fromPopup) return true;

    let objVal = getObjValueFromScreen(objId);
    let res = true; // true:檢查OK，必填欄位有填
    switch (obj.widgetType) {
        case 'Form Field':
            if (!objVal) {
                res = false;
            }
            if (obj.fieldType == 'checkbox') {
                if (objVal && objVal.length == 0)
                    res = false;
            }
            break;
        case 'image':
            const img = document.querySelector(`#${objId} img`);
            const src = img.getAttribute('src');
            if (!src || src == '' || src.includes('/placeholder.png')) {
                res = false;
            }
            break;
        default:
    }
    return res;
}
function checkFieldConstraint(objId) {
    let res = {
        code: 0,
        messageId: [],
        message: []
    };
    let dic = Page.objIDs[objId].dictionary;
    let value = getObjValueFromScreen(objId);
    let dataType;
    if (dic && dic.DataType) { dataType = dic.DataType.value; }
    switch (dataType) {
        case 'number':
            let range = dic.NumericRange;
            if (range) { // 數值範圍 NumericRange
                let min = parseFloat(range.input1);
                let max = parseFloat(range.input2);
                if (value >= min &&
                    value <= max) {
                    // 符合規範
                } else {
                    // -#- ERR MSG
                    res.messageId.push('MSG_GECONNUM0001');
                    res.message.push(getSystemMessage('MSG_GECONNUM0001'));
                }
            }
            break;
        case 'string': // 無
            break;
        case 'date': // 無
            break;
        case 'time': // 無
            break;
        case 'dateTime': // 無
            break;
        case 'file': // 無
            break;
        default:
    }
    if (res.messageId.length > 0) {
        res.code = 1; // -#- 待改
    }
    return res;
}
function checkFieldFormat(objId) {
    let res = {
        code: 0,
        messageId: [],
        message: []
    };
    let dic = Page.objIDs[objId].dictionary;
    let value = getObjValueFromScreen(objId);
    let dataType;
    if (dic && dic.DataType) { dataType = dic.DataType.value; }
    switch (dataType) {
        case 'number':
            { // 小數位數 DecimalPlaces
                let decimalPlaces = dic.DecimalPlaces;
                if (decimalPlaces) {
                    const numStr = value.toString();
                    if (numStr.includes('.')) { // 檢查是否包含小數點
                        let cnt = numStr.split('.')[1].length;
                        if (cnt != decimalPlaces) {
                            res.messageId.push('MSG_GEFORNUM0001');
                            res.message.push(getSystemMessage('MSG_GEFORNUM0001'));
                        }
                    } else { // 沒有小數位數
                    }
                }
            }
            { // 負號 Negative
                let negative = dic.Negative;
                if (negative) {
                    switch (negative.value) {
                        case 'dontCare':
                            break;
                        case 'canNot':
                            if (value < 0) {
                                res.messageId.push('MSG_GEFORNUM0002');
                                res.message.push(getSystemMessage('MSG_GEFORNUM0002'));
                            }
                            break;
                        default:
                    }
                }
            }
            break;
        case 'string': // OK
            { // 允許數字 AllowNumbers
                let allowNumbers = dic.AllowNumbers;
                if (allowNumbers && allowNumbers.value == 'No') {
                    const hasNumber = /\d/.test(value);
                    if (hasNumber) {
                        res.messageId.push('MSG_GEFORSTR0001');
                        res.message.push(getSystemMessage('MSG_GEFORSTR0001'));
                    }
                }
            }
            { // 長度限制 LengthLimit
                let lengthLimit = dic.LengthLimit;
                console.log('lengthLimit =', lengthLimit);
                if (lengthLimit &&
                    lengthLimit.input1 && lengthLimit.input1 != '' &&
                    lengthLimit.input2 && lengthLimit.input2 != ''
                ) {
                    let min = parseInt(lengthLimit.input1, 10);
                    let max = parseInt(lengthLimit.input2, 10);
                    if (value.length >= min &&
                        value.length <= max) {
                        // 符合規範
                    } else {
                        res.messageId.push('MSG_GEFORSTR0002');
                        res.message.push(getSystemMessage('MSG_GEFORSTR0002'));
                    }
                }
            }
            { // 不允許符號 SymbolsNotAllowed
                let symbolsNotAllowed = dic.SymbolsNotAllowed;
                if (symbolsNotAllowed) {
                    // let notAllowedList = [];
                    for (let i = 0; i < symbolsNotAllowed.length; i++) {
                        let char = symbolsNotAllowed[i];
                        if (value.includes(char)) {
                            res.messageId.push('MSG_GEFORSTR0003');
                            res.message.push(getSystemMessage('MSG_GEFORSTR0003'));
                        }
                    }

                }
            }
            { // Case
                let stringCase = dic.Case;
                if (stringCase) {
                    switch (stringCase.value) {
                        case 'lowercaseOnly': // 純小寫
                            if (value === value.toLowerCase()) {
                                // 符合規範
                            } else {
                                res.messageId.push('MSG_GEFORSTR0004');
                                res.message.push(getSystemMessage('MSG_GEFORSTR0004'));
                            }
                            break;
                        case 'uppercaseOnly': // 純大寫
                            if (value === value.toUpperCase()) {
                                // 符合規範
                            } else {
                                res.messageId.push('MSG_GEFORSTR0005');
                                res.message.push(getSystemMessage('MSG_GEFORSTR0005'));
                            }
                            break;
                        case 'capitalizeTheFirstLetter': // 首字大寫
                            if (value.charAt(0) === value.charAt(0).toUpperCase()) {
                                // 符合規範
                            } else {
                                res.messageId.push('MSG_GEFORSTR0006');
                                res.message.push(getSystemMessage('MSG_GEFORSTR0006'));
                            }
                            break;
                        case 'mixed': // 混合
                            if (/[A-Z]/.test(value) && /[a-z]/.test(value)) {
                                // 符合規範
                            } else {
                                res.messageId.push('MSG_GEFORSTR0007');
                                res.message.push(getSystemMessage('MSG_GEFORSTR0007'));
                            }
                            break;
                        default:
                    }
                }
            }
            { // 檢查規則 VCheckRules
                let checkRules = dic.VCheckRules;
                if (dic.tableConstraintString) {
                    let tableData = dic.tableConstraintString;
                    let value = getObjValueFromScreen(objId);
                    // Check Constraint
                    for (let j = 0; j < tableData.length; j++) {
                        let data = tableData[j];
                        let content = data.constraintCategory;
                        let value = data.constraintValue;
                        switch (data.constraintCategory) {
                            case 'length': // 長度
                                // 最大 最小
                                break;
                            case 'upperCase': // 大寫
                                // 允許 必含
                                break;
                            case 'lowerCase': // 小寫
                                // 允許 必含
                                break;
                            case 'specialChar': // 特殊符號
                                // 允許 必含
                                break;
                            case 'number': // 數字
                                // 允許 必含
                                break;
                            case 'textChar': // 文字符號
                                // 允許 必含 只能英文
                                break;
                            default:
                            // console.log('');
                        }
                    }
                }
            }
            break;
        case 'date': // 無
            break;
        case 'time': // 無
            break;
        case 'dateTime': // 無
            break;
        case 'file': // 無
            break;
        default:
    }
    if (res.messageId.length > 0) {
        res.code = 1; // -#- 待改
    }
    return res;
}
function isAllObjValValid() {
    let invalidObjVal = document.querySelectorAll('.valueInvalid');
    let invalidObjValReq = document.querySelectorAll('.requireInvalid');
    if (invalidObjVal.length == 0 && invalidObjValReq.length == 0) {
        return true;
    } else {
        return false;
    }
}
// Highlight // 未使用，因set & remove時機不確定
/*未使用*/function setFieldHighlight(objId, type = 'field') { // type = field/value
    // // ----- Ditionary
    // let dic = Page.objIDs[objId].dictionary;
    // let highlight = dic.Highlight;
    // let hlItem = dic.HighlightItems;
    // let hlConditions = dic.HighlightConditions;
    // let hlColor = (dic.Color == '#000000') ? 'red' : dic.Color;
    // let hlStyle = dic.Style;

    // let style = document.createElement('style');
    // style.setAttribute('highlightFor', objId);
    // let cssCode = '';
    // switch (type) {
    //     case 'field':
    //         cssCode = `
    //         #${objId} input,
    //         #${objId} textarea,
    //         #${objId} select,
    //         #${objId} datalist {
    //             border: 1.5px solid ${hlColor};
    //             background-color: #FFE6E6;
    //         }
    //         `;
    //         break;
    //     case 'value':
    //         cssCode = `
    //         #${objId} input,
    //         #${objId} textarea,
    //         #${objId} select,
    //         #${objId} datalist {
    //             color: ${hlColor};
    //         }
    //         `;
    //         break;
    //     default:
    // }
    // style.textContent = cssCode;
    // document.head.appendChild(style);
}
/*未使用*/function removeFieldHighlight(objId) { // objId = objId or all
    // if (objId == 'all') {
    //     let style = document.querySelectorAll(`style[highlightFor]`);
    //     for (let i = 0; i < style.length; i++) {
    //         style[i].remove();
    //     }
    // } else {
    //     let style = document.querySelector(`style[highlightFor="${objId}"]`);
    //     if (style) {
    //         style.remove();
    //     }
    // }
}
// --- Permission
function setWidgetPermission(objId) {
    let ele = document.getElementById(objId);
    let objType = ele.getAttribute('objectType');
}
// ------------------------------ Page ------------------------------
function setEntryDoc(docName) {
    localStorage.setItem('entryDoc', docName);
    // SM ver.
}
/*有用?*/function goToNextPage(pageId) {
    sessionStorage.setItem('previousPage', Page.pageID);

    let pageName = Page.pageName[pageId];
    let URL = `${System.webDomain}/${pageName}`;
    window.open(URL, '_self');;
}
function getWindowAction() { // 其中有用於跳出總表做選擇
    let action;
    let windowURL = window.location.href;
    { // key為Prefix + Page ID
        let key = `windowAction-${Page.pageID}`;
        if (localStorage.getItem(key)) {
            // localStorage值寫到sessionStorage
            action = localStorage.getItem(key);
            localStorage.removeItem(key);
            sessionStorage.setItem(key, action);
        } else {
            action = sessionStorage.getItem(key);
        }
    }
    if (!action) { // key為Prefix + Page URL
        let key = `windowAction-${windowURL}`;
        if (localStorage.getItem(key)) {
            // localStorage值寫到sessionStorage
            action = localStorage.getItem(key);
            localStorage.removeItem(key);
            sessionStorage.setItem(key, action);
        } else {
            action = sessionStorage.getItem(key);
        }
    }
    if (!action) { // key為Page URL
        action = sessionStorage.getItem(windowURL);
    }
    return action;
}
function setWindowAction(target, actionName) { // target:element or pageId
    let href = target; // 要再補其他case
    sessionStorage.setItem(href, actionName);

    // ----- New Ver : 有用在跳出總表做選擇
    // sessionStorage.setItem(`windowAction-${target}`, actionName);
    // 用Local，否則若PopupPage先被打開，session不會被複製到
    localStorage.setItem(`windowAction-${target}`, actionName);
}
// ------------------------------ Check ------------------------------
function isValidId(objId) {
    if (typeof objId !== 'string') return false;

    let checkOK = false;
    // check ID is valid
    if (objId) {
        checkOK = true;
    }
    // check Prefix
    if (checkOK) {
        // checkOK = objId.includes('COPSYS_');
        checkOK = objId.includes(System.IdPrefix);
    }
    // check Format
    if (checkOK) {
        let ObjId_split = objId.split('_');
        checkOK = ObjId_split.length == 3;
    }
    return checkOK;
}
function isValidValue(val) {
    let vaild = true;
    if (val == null) {
        vaild = false;
    } else if (val == undefined) {
        vaild = false;
    }
    return vaild;
}
function isObject(variable) {
    let result = (typeof variable === 'object' &&
        !Array.isArray(variable) &&
        variable !== null);
    return result;
}
function isTimestamp(value) {
    let result = false;
    if (isObject(value)) {
        let keys = Object.keys(value);
        if (keys.includes('seconds') && keys.includes('nanoseconds')) {
            result = true;
        }
    }
    return result;
}
function isNrListField(objId) {
    // 1. COPSYS_NamingRule-Component-List-List_NamingRule002
    // 2. class : NamingRuleListField NamingRule00X attr"whichNamingRule"="XXX"
    if (objId.includes(`${System.IdPrefix}_NamingRule-`) && objId.includes('-List-List_NamingRule')) {
        return true;
    }
    let ele = document.getElementById(objId);
    if (ele && ele.classList.contains('NamingRuleListField')) {
        let nrInd = ele.getAttribute('nrInd');
        nrInd = parseInt(nrInd, 10);
        nrInd += 1; // Start from 1
        return nrInd;
    }
    return false;
}
function isEntryField(input) {
    let target;
    if (typeof input == 'string') {
        if (isValidId(input)) {
            target = document.querySelector(`#${input}`);
        }
    } else {
        target = getElementWithId(input);
    }

    if (!target) return null;

    let isEntryField = true;
    if (target.classList.contains('summaryResultDisplay')) {
        isEntryField = false;
    } else if (target.getAttribute('objectType') == 'Form Field') {
        let form = target.closest(`div[objectType="form"]`);
        if (form.classList.contains('searchCondition')) {
            isEntryField = false;
        }
    }
    return isEntryField;
}
function isDataWidget(widget) {
    // console.log('isDataWidget ?', widgetType);
    let dataWidget = ['Form Field', 'Table Header'];
    let notDataField = ['divider'];

    let checkOk = dataWidget.includes(widget.widgetType);
    if (widget.widgetType == 'Form Field') {
        const fieldOK = !notDataField.includes(widget.fieldType);
        checkOk = checkOk && fieldOK;
    }

    return checkOk;
}
// 從連結取得Popup ID，不是Popup則return null
function decodeHrefPopupId(href) {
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
// ------------------------------ Object ID List (Valid ID) ------------------------------
function getObjIdList(PageLayout) { // From Page Layout ObjIdPath List // return object
    // --- Example --- Page.objIDs = getObjIdList(Page.pageLayout.ObjIdPath);

    let ObjIdList = {};
    let keys = Object.keys(PageLayout);
    for (let i = 0; i < keys.length; i++) {
        let objId = keys[i];
        if (isValidId(objId)) {
            ObjIdList[objId] = {};
        }
    }
    return ObjIdList;
}
function getObjIdListPL(pageLayout, options) { // return array
    // when mode = 'dev', get ID from settings._element_id
    let objIdList = [];
    subFunction(pageLayout);
    return objIdList;

    function subFunction(ele) {
        for (let i = 0; i < ele.length; i++) {
            let objId = ele[i].id; // Wordpress ID or COPSYS ID
            if (options == 'dev' || options?.mode == 'dev') {
                objId = ele[i].settings._element_id;
            }

            // --- Filter
            let needPush = true;
            if (options?.filter) {
                if (options.filter.includes('noPopup')) {
                    const popupId = ele[i]._fromPopup;
                    if (popupId) { // 在Popup上
                        if (options.postId == popupId) {
                            // Push
                        } else {
                            // 沒給Post ID 或 有給但不是在該Post上
                            // 寫這case for 詳細資料頁如果是個Popup，但我不要Popup上的Popup
                            needPush = false;
                        }
                    } else {
                        // 不在Popup上 > Push
                    }
                }
                if (options.filter.includes('dataFiledOnly')) {
                    if (!isDataWidget(ele[i])) needPush = false;
                }
            }

            if (isValidId(objId) && needPush) {
                uniquePush(objIdList, objId);
            }

            let elements = ele[i].elements;
            if (elements && elements.length > 0) {
                subFunction(elements);
            }
        }
    }
}
function getPopupObjIdList(popupId, pageLayout) { // return array
    // --- Example --- let popupIdList = getPopupObjIdList(popupId);
    if (!pageLayout) pageLayout = Page.pageLayout.data;

    let objIdList = [];
    subFunction(pageLayout);
    return objIdList;
    function subFunction(ele) {
        for (let i = 0; i < ele.length; i++) {
            let objId = ele[i].id; // Wordpress ID or COPSYS ID
            if (ele[i]._fromPopup == popupId && isValidId(objId)) {
                uniquePush(objIdList, objId);
            }
            let elements = ele[i].elements;
            if (elements && elements.length > 0) {
                subFunction(elements);
            }
        }
    }
}
// ------------------------------ Page Layout ------------------------------
function getObjectFromLayoutData(input) {
    let object;
    let layoutData = Page.pageLayout.data;
    { // 用element上的elePath找
        let target = UserInput.Target;
        target = getElementWithId(target);
        if (target && target.getAttribute('elePath')) {
            let elePath = JSON.parse(target.getAttribute('elePath'));
            object = PLgetObjectByPath(elePath, layoutData);
        }
    }
    if (!object) {
        object = PLgetObjectByObjID(UserInput.ActiveObjID);
    }
    return object;
}
// Parent Objext : let parentElePath = obj['_elePath'].slice(0, -1);
function getAllObjects(pageInfo, type = '*') { // 可完全替代PLgetObjectsByType
    // --- Example --- let allObjs = getAllObjects(pageInfo, '*');
    // type : * / container / widget / section / column / (Specific Type)
    let isPageData = Array.isArray(pageInfo);
    let pageData = [];
    if (isPageData) {
        pageData = pageInfo;
    } else if (pageInfo) {
        console.log('getAllObjects pageInfo =', pageInfo);
        // pageInfo is page ID
        // work w/ ParseWP.js
        pageData = parsePage(pageInfo);
    }

    let pageDataList = [];
    subFunction(pageData);
    return pageDataList;

    function subFunction(pageData) {
        for (let i = 0; i < pageData.length; i++) {
            let ele = pageData[i];
            let elType = ele.elType;
            let widgetType = ele.widgetType;
            switch (type) {
                case '*': // All element
                    pageDataList.push(ele);
                    break;
                case 'container': // all section & column
                    if (elType == 'section' || elType == 'column') {
                        pageDataList.push(ele);
                    }
                    break;
                case 'widget': // all widget
                    if (elType != 'section' && elType != 'column') {
                        pageDataList.push(ele);
                    }
                    break;
                case 'section':
                case 'column':
                    if (elType == type) {
                        pageDataList.push(ele);
                    }
                    break;
                default: // specific widgetType
                    if (widgetType == type) {
                        pageDataList.push(ele);
                    }
            }
            let elements = ele.elements;
            if (elements && elements.length > 0) {
                subFunction(elements);
            }
        }
    }
}
function PLgetObjectByPath(objIdPath, pageLayout) {
    // --- Example --- let obj = PLgetObjectByPath(objIdPath, pageLayout);

    if (!pageLayout) { pageLayout = Page.pageLayout.data; }
    let obj = pageLayout;
    for (let i = 0; i < objIdPath.length; i++) {
        obj = obj[objIdPath[i]];
        if (i == objIdPath.length - 1) {
            // Last Item
        } else {
            obj = obj['elements'];
        }
    }
    return obj;
}
function PLgetObjectByObjID(ObjId, type = '*', pageData, options) { // Layout上可能有兩個相同ID，是要哪個? 目前這樣寫只會找第一個出現的 // 先用指定Type解
    // --- Example --- let obj = PLgetObjectByObjID(objId, 'Table', pageData);
    /*
    options = {
        mode: 'dev', // dev:用ele.settings._element_id , default:用ele.id
    };
    */

    if (!type) { type = '*' }
    if (!pageData) { pageData = Page.pageLayout.data; }

    let obj = null;
    subFunction(pageData);
    function subFunction(pageLayout) {
        if (obj == null) {
            for (let i = 0; i < pageLayout.length; i++) {
                let ele = pageLayout[i];
                // ----- 檢查是不是指定的Component Type (有指定Type則檢查
                let checkType = true;
                if (type != '*') {
                    if (type == 'section' || type == 'column') {
                        checkType = ele.elType == type;
                    } else {
                        checkType = ele.widgetType == type;
                    }
                }
                // ----- 取得Object ID
                let eleId = ele.id;
                if (options && options.mode == 'dev') {
                    eleId = ele.settings._element_id;
                }
                // ----- 
                if (checkType && (eleId == ObjId)) {
                    obj = ele;
                    break;
                } else {
                    let elements = pageLayout[i].elements;
                    if (elements && elements.length > 0) {
                        subFunction(elements);
                    }
                }
            }
        }
    }
    return obj;
}
function plGetClosestObj(currObj, findType, pageLayout) {
    if (!pageLayout) { pageLayout = Page.pageLayout.data; }

    let foundItem = null;

    if (typeof currObj == 'string') { // input is ObjId //  && isValidId(currObj)
        // 新，必須要有'_elePath'
        let obj = PLgetObjectByObjID(currObj, null, pageLayout);
        if (obj._elePath) {
            let parentPath = obj._elePath.slice(0, -1);
            subFindClosest(parentPath);
        } else { // Old function
            foundItem = PLgetClosestObjectWithType(currObj, findType);
        }
    } else { // input is DOM element
        let element = getElementWithId(currObj);
        let elePath = element.getAttribute('elePath');
        if (elePath) {
            elePath = JSON.parse(elePath);
            let parentPath = elePath.slice(0, -1);
            subFindClosest(parentPath);
        }
    }

    return foundItem;

    function subFindClosest(path) {
        if (path.length == 0) { return; }
        let obj = PLgetObjectByPath(path, pageLayout);
        let allObjs = getAllObjects(obj.elements, findType);
        if (allObjs.length) {
            foundItem = allObjs[0];
        } else {
            let parentPath = obj._elePath.slice(0, -1);
            subFindClosest(parentPath);
        }
    }
}
function PLgetClosestObjectWithType(currObjID, findType) { // Old
    let ObjIdPath, parentObjIdPath, parentObj, parentObjID;
    let eleType, widgetType;
    let found = false;
    let obj = {};

    // console.log('--------------- 先找同一層 ---------------');
    ObjIdPath = Page.pageLayout['ObjIdPath'][currObjID];
    parentObjIdPath = ObjIdPath.slice(0, ObjIdPath.length - 1);
    parentObj = PLgetObjectByPath(parentObjIdPath);
    let foundList = PLgetObjectsByType([parentObj], '*');
    for (let i = 0; i < foundList.length; i++) {
        // let foundObj = foundList[i][0]; // Old Function
        let foundObj = foundList[i];
        let res = matchType(foundObj, findType);
        if (res.found) {
            found = true;
            obj = res.obj;
            break;
        }
    }

    while (!found) {
        // console.log('--------------- 再往上找 ---------------');
        ObjIdPath = Page.pageLayout['ObjIdPath'][currObjID];
        parentObjIdPath = ObjIdPath.slice(0, ObjIdPath.length - 1);
        parentObj = PLgetObjectByPath(parentObjIdPath);
        if (parentObj) { // 有找到東西
            parentObjID = parentObj['id'];
            let foundList = PLgetObjectsByType([parentObj], '*');
            for (let i = 0; i < foundList.length; i++) {
                let foundObj = foundList[i];
                let res = matchType(foundObj, findType);
                if (res.found) {
                    found = true;
                    obj = res.obj;
                    break;
                }
            }
            // let res = matchType(parentObj, findType);
            // if (res.found) {
            //     found = true;
            //     obj = res.obj;
            //     break;
            // }
            currObjID = parentObjID;
        }
    }

    function matchType(obj, type) {
        let result = {};
        result.found = false;
        result.obj = {};

        eleType = obj['elType'];
        switch (type) {
            case 'section':
            case 'column':
                if (eleType == type) {
                    result.found = true;
                    result.obj = obj;
                }
                break;
            default:
                switch (eleType) {
                    case 'section':
                    case 'column':
                        break;
                    case 'widget':
                    case 'widget-sub':
                        widgetType = obj['widgetType'];
                        if (widgetType == type) {
                            result.found = true;
                            result.obj = obj;
                        }
                        break;
                    default:
                    // Other Element
                }
        }
        return result;
    }

    return obj;
}
// 未檢查用處
/*
 * --- Function ---
 * 
 * --- Inputs ---
 * ele : Page Layout
 * findObjID : Obj you want to find
 * foundList : ( left undefined )
 * 
 * --- Example ---
 * ( !!! ele must be Array !!!)
 * let obj = PLgetChildObjByItsID([PLcolObj], findObjID);
 * 
 * --- Output ---
 * Object : 
 */
function PLgetChildObjByItsID(ele, findObjID, foundObj) {
    if (!foundObj) {
        foundObj = [];
    }
    let obj, eleID, elements;
    for (let i = 0; i < ele.length; i++) {
        obj = ele[i];
        eleID = obj['id']; // Wordpress ID or COPSYS ID
        if (eleID == findObjID) {
            foundObj.push([obj]);
            break;
        }
        elements = obj['elements'];
        if (elements.length > 0) {
            PLgetChildObjByItsID(elements, findObjID, foundObj);
        }
    }
    if (!foundObj[0]) {
        return [];
    } else {
        return foundObj[0][0];
    }
}
/*
 * --- Function ---
 * 
 * --- Inputs ---
 * objId : 
 * --- Example ---
 * let parentObjID = PLgetObjectParentID(objId);
 * --- Output ---
 * String : 
 */
function PLgetObjectParentID(objId) {
    let ObjIdPath = Page.pageLayout['ObjIdPath'][objId];
    let parentObjIdPath = ObjIdPath.slice(0, ObjIdPath.length - 1);
    let parentObj = PLgetObjectByPath(parentObjIdPath);
    let parentObjID = parentObj['id'];
    return parentObjID;
}
function PLoverWriteChildren(ObjID, data) {
    let obj = PLgetObjectByObjID(ObjID);
    obj.elements = data;
}
// ------------------------------ Popup ------------------------------
async function triggerPopup(popupId) {
    // console.log('triggerPopup :', popupId);
    // 取得 popup DOM
    const popupEl = document.querySelector(
        `.elementor-popup-modal[data-elementor-popup-id="${popupId}"]`
    );

    // 若已打開(含 elementor-active)
    if (popupEl && popupEl.classList.contains('elementor-active')) {
        // console.log('Popup already open, skip:', popupId);
        return Promise.resolve();
    }

    // 否則執行原本的開啟
    return new Promise((resolve) => {
        setTimeout(function () {
            elementorProFrontend.modules.popup.showPopup({ id: popupId });
            resolve();
        }, 100);
    });

    // return new Promise((resolve) => {
    //     setTimeout(function () {
    //         elementorProFrontend.modules.popup.showPopup({ id: popupId });
    //         resolve(); // Resolve the promise once the popup is shown
    //     }, 100);
    // });
}
function popupPage(pageId, windowName) { // 用這個sessionStorage會被複製到新頁面
    let pageName = Page.pageName[pageId];
    let url = `${System.webDomain}/${pageName}`;
    if (develop.dev) { // for Dev // 用Page ID打開頁面
        url = `${System.webDomain}/?p=${pageId}`;
    }
    const screenWidth = window.screen.width;
    const screenHeight = window.screen.height;
    const width = screenWidth * 7 / 10;
    const height = screenHeight * 7 / 10;
    const left = (screenWidth - width) / 2;
    const top = (screenHeight - height) / 2;

    let config = `
    width=${width},
    height=${height},
    left=${left},
    top=${top},
    `;

    if (!windowName) {
        windowName = '_blank';
    }

    let handle = window.open(url, windowName, config);
    // window.open(url, windowName);
    return handle;

    function isNumeric(str) { // check if a string contains only digits (0-9)
        return /^[0-9]+$/.test(str);
    }
}
function closePopup(target) {
    // elementorProFrontend.modules.popup.closePopup({}, event);
    // jQuery(this).closest('.elementor-popup-modal').prop('style', 'display: none');
    if (target) {
        target.closest('.elementor-popup-modal').style['display'] = 'none';
    } else { // 沒給Target > 全關
        let allPopup = document.querySelectorAll('.elementor-popup-modal');
        for (let i = 0; i < allPopup.length; i++) {
            allPopup[i].style['display'] = 'none';
        }
    }
}
function popupPageAndSetEntry(pageId, entryDoc) {
    setEntryDoc(entryDoc);
    let handle = popupPage(pageId);
    handle.sessionStorage.removeItem('entryDoc'); // 刪除被複製的entryDoc
    return handle;
}
async function getPopupValueReturn(popupId) {
    // 目前Popup是否顯示中
    // Popup關掉則結束這個function
    // Parse Popup上的按鈕，若為儲存則在這function一直等到按鈕按下才return
    let returnBtnId;
    let popupIdList = getPopupObjIdList(popupId);
    for (let i = 0; i < popupIdList.length; i++) {
        let objId = popupIdList[i];
        if (getRamDicValue(objId, 'ButtonGeneralFunction.value') == 'SaveAll') {
            returnBtnId = objId;
        }
    }
    // console.log('returnBtnId =', returnBtnId);
    if (!returnBtnId) { return null; }

    return new Promise((resolve) => {
        // const popup = document.getElementById(`elementor-popup-modal-${popupId}`);
        const popup = document.querySelector(`div[data-elementor-id="${popupId}"][data-elementor-type="popup"]`);
        const modal = popup.closest('.elementor-popup-modal');
        const button = popup.querySelector(`#${returnBtnId} a`);

        if (!popup || !button) {
            // console.error('Popup 或按鈕未找到');
            resolve(null);
            return;
        }

        // 檢查 Popup 是否關閉的函數
        const isPopupHidden = () => getComputedStyle(modal).display === 'none';

        // 監聽 Popup 被關閉
        const observer = new MutationObserver(handlePopupClose);
        observer.observe(modal, { attributes: true, attributeFilter: ['style'] });

        // 監聽按鈕點擊
        button.addEventListener('click', handleButtonClick);

        // 如果 popup 一開始就關閉，直接返回 null
        if (isPopupHidden()) {
            // console.log('Popup 一開始就是關閉的');
            cleanup();
            resolve(null);
        }

        function handleButtonClick() {
            cleanup(); // 清理監聽器
            // console.log('按鈕被點擊，return Popup All Obj Value');
            let popupVal = getPopupData(popupId);
            resolve(popupVal);
        }
        function handlePopupClose() {
            if (isPopupHidden()) {
                // console.log('Popup 被關閉，返回 null');
                cleanup(); // 清理監聽器
                resolve(null);
            }
        }
        function cleanup() {
            observer.disconnect(); // 停止監聽 Popup
            button.removeEventListener('click', handleButtonClick); // 移除按鈕點擊事件
        }
    });
}
function getPopupData(popupId, ramEntry) { // 取得Popup上的Data並return(Object)，可依ID放入ramEntry
    let popupVal = {};
    let popup = document.querySelector(`#popupWindow-${popupId}`);
    const popupIdList = getPopupObjIdList(popupId);
    for (const objId of popupIdList) {
        let objValue = getObjValueFromScreen(objId, { parentElement: popup });
        // console.log(objId, ':Value=', objValue);
        if (isValidValue(objValue)) {
            if (ramEntry) {
                moveObjDataToRam(objId, objValue, ramEntry);
            }
            let objIdDataPath = ObjIDtoDbPath(objId);
            let fields = objIdDataPath.field.split('-');
            putDataIntoEntry(popupVal, fields, objValue);
        }
    }
    // console.log('popupVal =', popupVal);
    return popupVal;
}
function clearPopup(popupId) {
    let popup = document.querySelector(`#popupWindow-${popupId}`);
    let objIdList = getPopupObjIdList(popupId);
    // console.log('objIdList =', objIdList);
    for (let i = 0; i < objIdList.length; i++) {
        let objId = objIdList[i];
        setValueToObj(objId, null, { parentElement: popup });
    }
}
function isObjectPageDepend(objId) { // Object是這個畫面(同entry)的資料嗎
    // ----- 有出現在Popup?
    let inPopup = Page.objIDs[objId]._appearInPopup;
    // ----- 是pageDataEntry?
    let isPageDataEntry = false;
    if (inPopup) {
        let popupIds = Object.keys(Page.objIDs[objId]._appearInPopup);
        for (let i = 0; i < popupIds.length; i++) {
            if (Page.objIDs[objId]._appearInPopup[popupIds[i]] == 'pageDataEntry') {
                isPageDataEntry = true;
                break;
            }
        }
    }
    // ----- 有出現在Page?
    let inPage = Page.objIDs[objId]._appearInPage;

    // ----- 開始判斷
    let res = true;
    if (inPage && !inPopup) { // 只有出現在Page > 要Load
        // console.log('只有出現在Page :', objId);
        res = true;
    } else if (inPage && inPopup) { // 同時出現在Page & Popup > 要Load
        // console.log('同時出現在Page & Popup :', objId);
        res = true;
    } else if (inPopup && !inPage) { // 只有出現在Popup > 
        if (isPageDataEntry) { // PopupType是pageDataEntry > 要Load
            // console.log('只有出現在Popup 搬 :', objId);
            res = true;
        } else { // 不Load
            // console.log('只有出現在Popup 不搬 :', objId);
            res = false;
        }
    }
    return res;
}
async function generalPopup(popupId, inputs = {}) {
    await triggerPopup(popupId);
    let popup = document.querySelector(`div[data-elementor-id="${popupId}"][data-elementor-type="popup"]`);
    if (!popup) return;
    let keys = Object.keys(inputs);
    for (const key of keys) {
        let element = popup.querySelector(`[id$="${key}"]`);
        element = getElementWithId(element);
        if (element) {
            setElementText(element, inputs[key]);
        }
    }
}
// ------------------------------ Tooltip ------------------------------
function addEleTooltip(target, text, placement = 'top') {
    if (!target) { return; }

    let options = {
        title: text,
        placement: placement, // auto | top | bottom | left | right
        delay: { 'show': 500, 'hide': 100 },
        // selector: '',
        // customClass: '',
        // trigger:'hover focus', // click | hover | focus | manual
        // template: '<div class="tooltip" role="tooltip"><div class="tooltip-arrow"></div><div class="tooltip-inner"></div></div>',
    };
    let tooltip = new bootstrap.Tooltip(target, options);
}
function initialTooltip(objId, text) {
    let obj = PLgetObjectByObjID(objId);
    // console.log('obj =', obj);
    let widgetType = obj.widgetType;
    let queryStr;
    switch (widgetType) {
        case 'button':
            queryStr = `#${objId} a`;
            break;
        default:
            queryStr = `#${objId}`;
    }

    let target = document.querySelector(queryStr);
    addEleTooltip(target, text);
}

// ------------------------------ Listen To User Input ------------------------------
function listenToUserInput(objId) { // A2O
    let ID = {};
    let isDynamicObj = objId.includes('-DynamicObj-');
    let root;
    if (isDynamicObj) {
        let ObjCD = getCDfromObjID(objId);
        root = Page.UserData[ObjCD]['DynamicObjects']['Root'];
        ID.id = objId;
        ID.set = removeDynamicObjStr(objId, root);
    } else {
        ID.id = objId;
        ID.set = objId;
    }
    function removeDynamicObjStr(objId, refId) {//replaceIdCD
        let result = objId;
        if (isValidId(objId) && refId) {
            let pathCD = refId.split('_')[1];
            objId = objId.split('_');
            objId.splice(1, 1, pathCD);
            result = objId.join('_');
        }
        return result;
    }

    let obj = PLgetObjectByObjID(ID.id);
    let objType = obj['widgetType'];
    switch (objType) {
        case 'Form Field':
            let fieldType = obj['fieldType'];
            switch (fieldType) {
                case 'Table': // -#- 待確認
                    jQuery(`#${ID.id}`).find('table[id] input,textarea').off();//清除舊listen
                    // ----- 需要listen to User Input ?
                    // console.log('ID.set =', ID.set);
                    let startListen = false;
                    if (Page.pageLayout.TableListenToUserInput) {
                        startListen = true;
                    }
                    if (startListen) {
                        if (!Page.pageLayout.TableListenToUserInput[ID.set]) {
                            startListen = false;
                        }
                    }
                    // if (Page.pageLayout.TableListenToUserInput[ID.set]) { // 多判斷條件?
                    if (startListen) {
                        // 取得Header ID
                        let res = tableGetHeaderID(ID.id);
                        let colKeys = res['colKeys'];
                        // DO
                        for (let i = 0; i < colKeys.length; i++) {
                            colKeys[i] = removeDynamicObjStr(colKeys[i], root);
                        }
                        // 由SM來 - 要Listen 的 Table 設定
                        let listenInfo = Page.pageLayout.TableListenToUserInput[ID.set];
                        // Table中要listen的Obj
                        let keys = Object.keys(listenInfo);

                        let target = `#${ID.id} table[id]`;
                        let rows = jQuery(target).find('tbody tr');
                        for (let row = 0; row < rows.length; row++) {
                            let currRow = rows[row];
                            let cols = jQuery(currRow).find('td');

                            for (let i = 0; i < keys.length; i++) {
                                let listenHeaderID = keys[i];
                                // console.log('listenHeaderID =', listenHeaderID);
                                let listenInfoHeaderInfo = listenInfo[listenHeaderID];
                                let listenIndex = colKeys.indexOf(listenHeaderID);
                                let currCol = cols[listenIndex];

                                let lastChild = currCol.lastChild;
                                jQuery(lastChild).change(function () {
                                    // window[listenInfoHeaderInfo.function].apply(this, listenInfoHeaderInfo.inputs);
                                    window[listenInfoHeaderInfo.function].apply(this, toStrAll(listenInfoHeaderInfo.inputs));
                                });
                            }
                        }
                    }
                    break;
                default:
                // Other Object Type
            }
            break;
        default:
    }
    function toStr(str) {
        let indexOf = str.indexOf('"');
        let lastIndexOf = str.lastIndexOf('"');
        let subString = str;

        if (indexOf >= 0 && lastIndexOf >= 0) {
            subString = str.substring(
                indexOf + 1,
                lastIndexOf
            );
        }

        return subString;
    }
    function toStrAll(arr) {
        let res = [];
        for (let i = 0; i < arr.length; i++) {
            let str = toStr(arr[i]);
            res.push(str);
        }
        return res;
    }
}
////////////////////////////////////////////////////////////////////////////////
// --- Test
function logWithBG(content, bgColor = 'black', textColor = 'white') {
    console.log(`%c ${content} `, `background: ${bgColor}; color: ${textColor}; line-height: 20px;`);
}
// --- A2O
async function waitPopup() { // 等Popup跳出完成
    logWithBG(`function A2O - ${arguments.callee.name}`, 'darkred');
    return new Promise(function (resolve, reject) {
        jQuery(document).on('elementor/popup/show', (event, id, instance) => {
            // console.log('Popup OK');
            resolve(id);
        });
    });
}
/**
 * @deprecated 此函式已棄用，請改用 `currentDateTime()`
 */
function currentDateTimeToFormat(formatStr) { // 同currentDateTime，僅改Function名
    logWithBG(`function A2O - ${arguments.callee.name}`, 'darkred');
    const currentDate = new Date();
    let seconds = currentDate / 1000;
    let currentDateTime = timestampSecToFormat(currentDate, formatStr);
    return currentDateTime;
}
/**
 * @deprecated 此函式已棄用，請改用 `isValidId(objId)`
 */
function isVaildID(objID) {
    logWithBG(`改用新的:isValidId`, 'darkred');
    return isValidId(objID);
}
/**
 * @deprecated 此函式已棄用，請改用 `isValidValue(val)`
 */
function isVaildValue(val) {
    logWithBG(`改用新的:isValidValue`, 'darkred');
    return isValidValue(val);
}