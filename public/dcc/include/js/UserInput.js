let UserInput = { // initial
    Clipboard: {
        type: null,
        type2nd: null,
        data: null,
    },
    Mouse: {
        isMouseDown: false, // Mouse Down Flag
        isLongPress: false, // Long Press Flag
        isDragging: false, // Dragging Flag
        selected: null, // Mouse Down 時的 Cell
        key: null, // Mouse Down 時 Which
    },
    Keyboard: {
        isKeyDown: false, // Key Down Flag
        keyCode: null,
        event: null, // Key Down 時 event
    },
    // ----- Page Data Change
    objectValueChange: {
        // objectId: { 還不知道要紀錄什麼 }
    },
    // -----
    Status: 'Idle', // Initial State
    Target: null,
    Event: null,
    // ----- 紀錄正在作用的Object
    ActiveObjID: null, // 會隨操作一直被改變
    mainActiveObjId: null, // 主要在動作的Obj(這變數是主動暫放用)
    /* mainActiveObjId用途
    - Calendar Popup DatePicker會用於放Calendar ID
    - Select-Popup Button Cilcked時紀錄ID，用於PopupPage Return時Set Value to Obj
    - Select onChange時紀錄ID，用於選到"其他"時的Popup Return
    */
    tableCellEditing: null, // 正在編輯的Cell
    // onChangeSelectId: null, // (Obsolete) trigger onChange的Form Field Select Object ID
    currentEntry: null, // 同一頁面要用多個entry時，把目前因操作流程要用的entry放在這
    // ----- Long Press
    longPressTime: 1000, // (ms)，mouseDown後多久算長按，之後要可給User自行調整
    longPressTimeout: null, // 計算LongPress用
    // ----- Drag
    dragTime: 500, // (ms)，delay before considering it dragging
    dragTimeout: null, // 計算Dragging用
    dragTimeFlag: false, // dragTime時間到的Flag，若mousemove則可判斷為Dragging
    draggingItems: null, // 正在拖曳的Object
    // 
    _popupPayload: {}, // 放要丟給Popup的資料
    // DefaultValue
    calendarDefault: {
        eventColor: '#3788d8',
        eventTextColor: '#ffffff',
        // eventIcon: '',
    },
    _isSilentEventUpdate: false,
};
/*
let exampleUserInput = {
    ex_ObjectID_Table: {
        selected: [],
        index: [0, 2, 3, 6], // when row, column // 選到的Index
        itemNum: [0, 2, 3, 6],// from 0 // when row, column // 選到的項次
        mode: 'row / column / cell',
        sortingAsc: true,
    },
};
*/
function initialUserInputParameter() {
    let objIdList = Object.keys(Page.objIDs);
    for (let i = 0; i < objIdList.length; i++) {
        let objId = objIdList[i];
        initialObjectUserInput(objId);
    }

    // --- Tree nodeSelected Event
    let treeList = getAllObjects(Page.pageLayout.data, 'tree');
    for (let i = 0; i < treeList.length; i++) {
        let obj = treeList[i];
        jQuery(`#${obj.id}`).on('nodeSelected', async function (event, node) {
            // let pageID = node['postID'];
            // let pageName = node['text'];
            UserInput[obj.id].Event = event;
            UserInput[obj.id].Node = node;
        });
    }
}
function initialObjectUserInput(objId) {
    UserInput[objId] = {
        // --- Table用
        selected: [], // mode:cell時，紀錄選到的cell (無排序)
        index: [], // mode:row/col，紀錄選到的index (無排序)
        hideCol: [], // 紀錄目前隱藏哪些column
    };
}





// function isHidden(target) {
//     return (target.offsetParent === null);
// }
// window.addEventListener('elementor/frontend/init', () => {
//     elementorProFrontend.modules.popup.showPopup({ id: 57703 }); // 只開，不切換
// });
// -------------------------------------------------- Special Event ----------
function popupWindowProcessing() { // Popup出現時做前處理
    window.jQuery(document).on('elementor/popup/show', async function (event, popupId, instance) {
        loadingOverlaySwitch(true);

        let popup = document.querySelector(`#popupWindow-${popupId}`);
        // let popup = document.querySelector(`#elementor-popup-modal-${popupId}:not([style*="display: none" i])`); // TF35

        let popupType;
        // ----- Get Popup Type
        popupType = popup.getAttribute('popupType');
        console.log(`${popupId} popup show Processing, popupType = ${popupType}`);

        if (specificPopupProcess(popupId)) { // ----- Specific Popup，專用功能
        } else if (popupType == 'customAction') { // 不做任何General處理
        } else { // ------------------------------ 開始Process ------------------------------
            let srcId = UserInput.ActiveObjID;
            let objIdList = [];
            let trigSrcInfo, popupEntry;
            { // ----- 特殊表格給Header ID
                switch (getRamDicValue(srcId, 'TableGeneralFunction.value')) {
                    case 'timingDiagram':
                        console.log('timingDiagram表格Header給ID');
                        tdAssignDynamicHeaderId();
                        break;
                    case 'stateMachine':
                        console.log('stateMachine表格Header給ID');
                        smAssignDynamicHeaderId(srcId);
                        break;
                    case 'connDot':
                        break;
                    default:
                }
            }
            { // ----- 整理Trigger Source Info
                /* trigSrcInfo 內容 
                trigSrcInfo = {
                    triggerSrc: srcId,
                    srcObjectType: '', // Table, Form Field ... etc.
                    // srcObjectType : Table時還會有以下資訊
                    rowInd: 0,
                    colInd: 0,
                    rowId: '', // 
                    colName: '', // Column ID的FieldName
                };*/
                let ele = document.getElementById(srcId);
                let widgetType = ele.getAttribute('objecttype');
                trigSrcInfo = {
                    triggerSrc: srcId,
                    srcObjectType: widgetType,
                };
                switch (widgetType) {
                    case 'Table':
                        let index = tableGetCellIndex(UserInput.Target);
                        trigSrcInfo.rowInd = index.row;
                        trigSrcInfo.colInd = index.column;
                        let res = tableGetHeaderID(srcId);
                        let headerId = res.colKeys[trigSrcInfo.colInd];
                        let objIdDataPath = ObjIDtoDbPath(headerId);
                        trigSrcInfo.colName = objIdDataPath.field;
                        let tr = UserInput.Target.closest('tr');
                        if (tr) { trigSrcInfo.rowId = tr.getAttribute('rowid'); }
                        break;
                    default:
                }
                // Source Entry
                let obj = PLgetObjectByObjID(srcId);
                if (obj._fromPopup) {
                    let popup = document.querySelector(`#popupWindow-${obj._fromPopup}`);
                    trigSrcInfo.srcEntryDoc = popup.getAttribute('popupentry');
                } else {
                    trigSrcInfo.srcEntryDoc = Page.entryDoc;
                }
                // console.log('trigSrcInfo =', trigSrcInfo);
            }
            if (!popupType) { // ----- Get Popup Type
                let pageLayout = Page.pageLayout.data;
                // console.log('pageLayout =', pageLayout);
                for (let i = 0; i < pageLayout.length; i++) {
                    if (pageLayout[i]._fromPopup == popupId) {
                        popupType = pageLayout[i]._popupType;
                        break;
                    }
                }
                console.log('popupType =', popupType);
            }
            { // ----- Get Popup Data Entry Point(doc)
                if (popupType == 'selectForReturn') { // 代入指定Entry內容
                    // (目前只寫這個Scenario，用在TD Pop選擇Register)
                    // 要代入資料的EntryDoc在項次裡，Popup的ObjectID與原畫面相同
                    let tableData = tableGetDataWithHierarchy(trigSrcInfo.triggerSrc);
                    let rowData = tableData[trigSrcInfo.rowInd];
                    popupEntry = rowData.ItemNum;
                } else if (popupType == 'detail') {
                    // popupEntry = UserInput.currentEntry || generateTemporaryId();
                    popupEntry = UserInput.currentEntry || ('D' + generateTemporaryId('noPrefix'));
                } else {
                    popupEntry = trigSrcInfo.srcEntryDoc + '@';
                    let table = document.getElementById(trigSrcInfo.triggerSrc);
                    if (table.classList.contains('summaryResultDisplay') || (table.getAttribute('lf-type') == 'summaryTable')) { // 總表 // lf-type : A2O
                        popupEntry = UserInput.currentEntry;
                        delete UserInput.currentEntry; // 用完刪除，後面還會用到這個變數
                    } else if (UserInput.currentEntry) { // 已直接指定好Entry
                        popupEntry += UserInput.currentEntry; // 真正的Entry是還要再串上層entry
                        delete UserInput.currentEntry; // 用完刪除，後面還會用到這個變數
                    } else if (getRamDicValue(srcId, 'TableGeneralFunction.value') == 'timingDiagram') {
                        // Timing Diagram的資料
                        let scrollHeadTh = document.querySelector(`#${srcId} .dataTables_scrollHead table thead`);
                        let copyTh = scrollHeadTh.cloneNode(true);
                        let thead = removeThSpan(copyTh);
                        let tr = thead.querySelectorAll('tr');
                        tr = tr[tr.length - 1];
                        let th = tr.querySelectorAll('th');
                        let colUniqueId = th[trigSrcInfo.colInd].getAttribute('unique-id');
                        popupEntry += `${trigSrcInfo.triggerSrc}#${trigSrcInfo.rowId}-${colUniqueId}`;
                    } else {
                        switch (trigSrcInfo.srcObjectType) {
                            case 'Table': // Table彈出的用 "rowId-colName" or "rowId"
                                popupEntry += `${trigSrcInfo.triggerSrc}#${trigSrcInfo.rowId}-${trigSrcInfo.colName}`;
                                break;
                            case 'ST-Button': // Title彈出的是要將資料放回它下面的Table，所以用"rowId"
                                popupEntry += generateTemporaryId('noPrefix');
                                break;
                            case 'Form Field':
                                let objIdDataPath = ObjIDtoDbPath(trigSrcInfo.triggerSrc);
                                popupEntry += objIdDataPath.field;
                                break;
                            default:
                        }
                    }
                }
                console.log('popupEntry =', popupEntry);
                Temporary.popupEntry = popupEntry;
            }
            try {
                { // ----- 清空所有內容
                    objIdList = getPopupObjIdList(popupId);
                    // console.log('objIdList =', objIdList);
                    for (const objId of objIdList) {
                        setValueToObj(objId, null, { parentElement: popup });
                    }
                }
                { // ----- Load Data
                    switch (popupType) {
                        case 'summary':
                            // ----- Query DB
                            // ----- Parse裡面的Button要Return
                            // ----- Set Value to Object
                            break;
                        case 'detail':
                            let withNrField = false;
                            for (const objId of objIdList) {
                                if (isNrListField(objId)) {
                                    withNrField = true;
                                    break;
                                }
                            }
                            if (withNrField) await ReadSetNrListData({ parentElement: popup });

                            if (UserInput.currentEntry) { // 為總表雙擊檢視
                                // Read DB > Set Data
                                UserInput.currentEntry = popupEntry;
                                // for (let i = 0; i < objIdList.length; i++) {
                                //     let objId = objIdList[i];
                                for (const objId of objIdList) {
                                    if (!isNrListField(objId)) {
                                        // console.log('objId =', objId);
                                        await ReadSetObjectData(objId, { parentElement: popup });
                                    }
                                }
                            } else { // 新增一筆資料
                                if (trigSrcInfo.srcObjectType == 'button') { // 帶入鄰近表單資料
                                    let closestForm = plGetClosestObj(UserInput.Target, 'form');
                                    // console.log('closestForm =', closestForm);
                                    // console.log('objIdList =', objIdList);
                                    if (!closestForm) { break; }
                                    let fields = closestForm.elements;
                                    for (let i = 0; i < fields.length; i++) {
                                        let fieldId = fields[i].id;
                                        if (objIdList.includes(fieldId)) { // Popup上有原畫面的資料 > 顯示一樣的值
                                            let value = getObjValueFromScreen(fieldId, { parentSelector: `div[data-id="${closestForm.id}"]` }); // 從原畫面拿
                                            // console.log('value =', value);
                                            setValueToObj(fieldId, value, { parentElement: popup }); // 放到Popup上的Object
                                        }
                                    }
                                } else { // Title右邊按鈕/右鍵 彈出的 > 當作全為Key-in
                                }
                                // ----- 將傳給Popup的資料放到畫面
                                if (UserInput._popupPayload[popupId]) {
                                    for (let i = 0; i < objIdList.length; i++) {
                                        let objId = objIdList[i];
                                        let objData = getObjDataFromRam(objId, UserInput._popupPayload[popupId]);
                                        // console.log(objId, '=', objData);
                                        if (objData) setValueToObj(objId, objData, { parentElement: popup });
                                    }
                                }
                            }
                            break;
                        case 'selectForReturn': // 代入指定Entry內容
                        case 'dataEntry':
                        default: // 不做動作?
                            // Read DB > Set Data
                            UserInput.currentEntry = popupEntry;
                            for (let i = 0; i < objIdList.length; i++) {
                                let objId = objIdList[i];
                                await ReadSetObjectData(objId, { parentElement: popup });
                            }
                    }
                }
                // ----- Reset Entry
                delete UserInput.currentEntry;
                { // ----- 填入Current User、Current Date
                    for (let i = 0; i < objIdList.length; i++) {
                        let fieldId = objIdList[i];
                        const val = getObjValueFromScreen(fieldId, { parentElement: popup });
                        if (val) continue;
                        // 讀字典看是不是Current User / Current Date
                        let fieldGf = getRamDicValue(fieldId, 'FieldGeneralFunction.value');
                        if (fieldGf == 'CurrentDate') {
                            const currentDate = new Date();

                            const year = currentDate.getFullYear();
                            const month = String(currentDate.getMonth() + 1).padStart(2, '0');
                            const day = String(currentDate.getDate()).padStart(2, '0');
                            // const hours = String(currentDate.getHours()).padStart(2, '0');
                            // const minutes = String(currentDate.getMinutes()).padStart(2, '0');
                            // const seconds = String(currentDate.getSeconds()).padStart(2, '0');

                            const formattedDate = `${year}-${month}-${day}`;
                            setValueToObj(fieldId, formattedDate, { parentElement: popup });
                        } else if (fieldGf == 'CurrentUser') {
                            // console.log('User.Name =', User.Name);
                            setValueToObj(fieldId, User.Name, { parentElement: popup });
                        }
                        /*
                        let dicInfo = Page.objIDs[fieldId];
                        if (dicInfo) {
                            dicInfo = dicInfo['dictionary'];
                        }
                        if (dicInfo && dicInfo.FieldGeneralFunction) {
                            if (dicInfo.FieldGeneralFunction.value == 'CurrentDate') {
                                const currentDate = new Date();

                                const year = currentDate.getFullYear();
                                const month = String(currentDate.getMonth() + 1).padStart(2, '0');
                                const day = String(currentDate.getDate()).padStart(2, '0');
                                // const hours = String(currentDate.getHours()).padStart(2, '0');
                                // const minutes = String(currentDate.getMinutes()).padStart(2, '0');
                                // const seconds = String(currentDate.getSeconds()).padStart(2, '0');

                                const formattedDate = `${year}-${month}-${day}`;
                                setValueToObj(fieldId, formattedDate);
                            } else if (dicInfo.FieldGeneralFunction.value == 'CurrentUser') {
                                console.log('User.Name =', User.Name);
                                setValueToObj(fieldId, User.Name);
                            }
                        }
                        */
                    }
                }
                // ----- Table Resize
                jQuery(this).resize();
            } catch (e) {
                console.error('popupWindowProcessing Err', e);
            }
            // ----- 紀錄EntryDoc
            popup.setAttribute('popupEntry', popupEntry); // for 寫資料
            // ----- 紀錄Trigger Source
            popup.setAttribute('trigSrcInfo', JSON.stringify(trigSrcInfo));
            // ----- 觸發Custom Signal供後續應用
            jQuery(popup).trigger('popupShow', [trigSrcInfo]);
        }

        loadingOverlaySwitch(false);
        // ----- Table Resize -#-沒用
        jQuery(popup).resize();

        // window.jQuery(`#elementor-popup-modal-${popupId}`).click(async function (event) {
        //     console.log('PopupAreaClicked-', popupId);
        //     event.preventDefault();
        // });
    });
    window.jQuery(document).on('elementor/popup/hide', async function (event, popupId, instance) {
        // let popup = document.querySelector(`#popupWindow-${popupId}`);
        // let popupType;
        // // ----- Get Popup Type
        // popupType = popup.getAttribute('popupType');
        // console.log(`${popupId} popup hide Processing, popupType = ${popupType}`);
        // { // ----- 看是否有未儲存的資料
        //     let valChange = UserInput[`objectValueChange@${popupId}`];
        //     if (valChange && Object.keys(valChange).length > 0) {
        //         console.log('popup有未儲存的資料');
        //         event.preventDefault();
        //     }
        // }

        // ----- 刪除RAM中要傳給此Popup的Data
        delete UserInput._popupPayload[popupId];
    });
}
function specificPopupProcess(popupId) { // ----- 流程Popup，專用功能
    let data = UserInput._popupPayload[popupId];
    let popup = document.querySelector(`#popupWindow-${popupId}`);
    const popupHandlers = {
        // ----- 系統流程
        // 2528: () => { }, // Message
        // 50166: () => { }, // "others"
        // 31438: () => { }, // Review Status
        // 58126: () => { }, // Version Code Proc
        57782: () => { // Review Form
            // 讀表，讀出Editror所填的Review Form
        },
        21333: () => { // Review Req
            // 讀設定值
        },
        65980: () => { // Export Excel
            exportSnExcel();
        },
        // Review Action
        // ----- Compiler
        // 57082: () => { }, // DRC
        // ----- @Layout Editor
        57700: () => { // Dictionary
            editor_popupDevDicShow();
        },
        44305: () => { // Progress
            // 顯示進度條
        },
        // ----- Global Popup
        40682: () => { // 選擇人員
            // 先列全部的人
        },
        // ----- @Section Title
        31733: () => { }, // Spreadsheet-DocListToSelect
        29125: () => { }, // Data Import
        2572: () => { }, // Revision History
        // ----- 
        47169: () => { }, // Dictionary - Select Item
        47147: () => { }, // Dictionary - Highlight
        52769: () => { }, // Calendar - Date Picker
        59538: () => { // Calendar - Event Detail
            // console.log('Event Detail =', data);
            // ----- 顯示詳細資料
            if (data.title) {
                let title = setHeadingText('COPSYS_Popup-Popup-59538-ZZZ_headingEventTitle', data.title);
                title.style.setProperty('background-color', `#e4eaf0`);
                title.style.setProperty('border-left', `6px solid ${data.backgroundColor}`);
                title.style.setProperty('padding', '12px 16px');
                title.style.setProperty('border-radius', '8px');
                title.style.setProperty('margin', '8px 0');
            }

            let dateStr = formatEventDateString(data);
            let date = setHeadingText('COPSYS_Popup-Popup-59538-ZZZ_textEventDate', dateStr);

            if (data.location) {
                let location = setHeadingText('COPSYS_Popup-Popup-59538-ZZZ_textEventLocation', data.location);
                location.textContent = data.location;
                setSectionVisible(location, true);
            } else {
                let location = setHeadingText('COPSYS_Popup-Popup-59538-ZZZ_textEventLocation', null);
                setSectionVisible(location, false);
            }

            if (data.note) {
                let note = setHeadingText('COPSYS_Popup-Popup-59538-ZZZ_textNote', data.note);
                setSectionVisible(note, true);
            } else {
                let note = setHeadingText('COPSYS_Popup-Popup-59538-ZZZ_textNote', null);
                setSectionVisible(note, false);
            }
            // ----- 調整位置
            let clientX = UserInput.Event.clientX;
            let clientY = UserInput.Event.clientY;
            const windowWidth = window.innerWidth;
            const windowHeight = window.innerHeight;
            let dialog = popup.closest('.dialog-widget-content');
            const popupWidth = popup.offsetWidth + 30; // + 30 因為有padding
            const popupHeight = popup.offsetHeight + 20;
            // Adjust Popup Position
            if ((clientX + popupWidth) > windowWidth) {
                clientX = windowWidth - popupWidth;
            }
            if ((clientY + popupHeight) > windowHeight) {
                clientY = clientY - popupHeight;
            }
            dialog.style.setProperty('left', clientX + 'px');
            dialog.style.setProperty('top', clientY + 'px');
        },

        61889: () => { // msg List
            clearPopup(popupId);
            let popup = document.querySelector(`#popupWindow-${popupId}`);
            let objIdList = getPopupObjIdList(popupId);
            for (let i = 0; i < objIdList.length; i++) {
                let objId = objIdList[i];
                let objData = getObjDataFromRam(objId, UserInput._popupPayload[popupId]);
                console.log(objId, '=', objData);
                if (objData) setValueToObj(objId, objData, { parentElement: popup });
            }
            // tableResize();
        },

        62859: () => { // 訪客基本資料
            clearPopup(popupId);
        },
    };
    const handler = popupHandlers[popupId];
    if (handler) {
        handler(); // 執行對應的函式
        return true;
    }
    return false;

    function formatEventDateString(data) {
        let formatStr = data.allDay ? 'yyyy/MM/dd' : 'yyyy/MM/dd hh:mm'; // allDay的話不會有時間
        let dateStr = timestampMsToFormat(data.start, formatStr);
        if (data.end) {
            let end = timestampMsToFormat(data.end, formatStr);
            let endSplit = end.split(' ');
            if (dateStr.split(' ')[0] == endSplit[0]) {
                // 開始日與結束日一樣，僅顯示時間
                end = endSplit[1];
            }
            dateStr += ' - ';
            dateStr += end;
        }
        return dateStr;
    }
    function setSectionVisible(element, visible) {
        let section = element.closest('section');
        if (visible) {
            section.style.removeProperty('display');
        } else {
            section.style.setProperty('display', 'none');
        }
    }
    function setHeadingText(objId, text) {
        let element = document.querySelector(`#${objId} .elementor-heading-title`);
        if (text) {
            element.textContent = text;
        }
        return element;
    }
}
window.addEventListener('beforeunload', function (event) { // TF35
    // if (Object.keys(UserInput.objectValueChange).length > 0) {
    //     /* 當使用者關閉頁面、重新整理、跳轉到其他網站時，會跳出預設的確認視窗 (總表不用提示)
    //     - Chrome/Firefox/Safari：顯示「此頁面可能無法儲存變更」
    //     - Edge：顯示「確定要離開嗎？」
    //     */
    //     // 這頁有 儲存/儲存送審 按鈕
    //     let withSaveBtn = false;
    //     { // 這頁有儲存按鈕?
    //         const objIdList = Object.keys(Page.objIDs);
    //         for (const objId of objIdList) {
    //             const obj = PLgetObjectByObjID(objId);
    //             if (obj._fromPopup) continue;

    //             const gf = getRamDicValue(objId, 'ButtonGeneralFunction.value');
    //             if (gf && ['SaveAll', 'SaveAsDraft', 'SaveForReview'].includes(gf)) {
    //                 withSaveBtn = true;
    //                 break;
    //             }
    //         }
    //     }
    //     // console.log('withSaveBtn ?', withSaveBtn);
    //     if (withSaveBtn) {
    //         event.preventDefault();  // 阻止關閉（部分瀏覽器需要）
    //         event.returnValue = '確定要離開此頁面嗎？'; // 這個訊息大多數瀏覽器不顯示
    //     }
    // }
});
jQuery(window).on('change', async function (event) {
    if (develop.isEditor) return;
    // logWithBG('window on change', 'darksalmon');
    let target = event.target;
    // console.log(target);
    await objectOnChangeProcess(target);
    { // --- 紀錄哪個Object Change for 離開頁面時沒儲存的檢查、儲存時只重新取得有改變的值(速度)
        let idObj = getElementWithId(target);
        if (idObj && isEntryField(target)) {
            let objId = idObj.id;
            let key = 'objectValueChange';
            let popup = target.closest('.mem-popup');
            if (popup) {
                let popupId = popup.id.split('-')[1];
                key += `@${popupId}`;
            }
            if (!UserInput[key]) UserInput[key] = {};
            UserInput[key][objId] = {
                // newValue: '', // -#-要取得新值放在這?
            };
        }
    }
    { // tableCellWidgetChange
        let closestTable = target.closest('div[objecttype="Table"]');
        if (closestTable) {
            let tableId = closestTable.id;
            let res = tableGetHeaderID(tableId);
            let index = tableGetCellIndex(target);
            let headerId = res.colKeys[index.column];
            let objIdDataPath = ObjIDtoDbPath(headerId);
            let info = {
                tableId: tableId,
                rowInd: index.row,
                colInd: index.column,
                colName: objIdDataPath.field
            }
            jQuery(`#${tableId}`).trigger('tableCellWidgetChange', [info]);
        }
    }
    if (false) { // --- 在總表時紀錄使用者Filter的選擇，供下次打開時套用
        /* UserConfig Collection內容
        { 1. 總表Filter
            Doc ID : filter_${Page.pageID}
            Data : {
                fieldID : value // 欄位ID : 上次選到的值
            }
        }
        { 2. Table Config
            Doc ID : table_${Page.pageID} // 要與PageID相依嗎?
            Data : {
                '@table Id': { // 這個Table的Config
                    hiddenCol: ['@col Field ID'], // 隱藏的欄位
                    order: [], // Header順序
                }
            }
        }
        { 3. Tab Config
            Doc ID : tab_${Page.pageID} // 要與PageID相依嗎?
            Data : {
                '@tab Id': { // 這個Tab的Config
                    order: [], // Tab順序
                }
            }
        }
        */
        let objId = UserInput.ActiveObjID;
        let value = getObjValueFromScreen(objId);
        // console.log('value =', value);
        let dbPath = `/User/${currUserID}/UserConfig/filter_${Page.pageID}`;
        let writeData = {};
        writeData[objId] = value;
        // 及時存進資料庫
        await DBwriteDocToPath(dbPath, writeData);
    }
});
jQuery(window).on('tabSwitch', async function (event, tabBtnId, contentSecId) {
    // logWithBG('tabSwitch', 'darksalmon');
    if (Page.isSummaryPage) await summarySearch(Page.searchBtnId);
});
// -------------------------------------------------- Mouse ( 處理RAM中Flag ) ----------
jQuery(window).click(async function (event) { // 一定要左鍵才會fiered
    // console.log(event.which, 'click =', event.target);
    UserInput.Status = 'Mousedown';
    UserInput.Mouse.key = 1; // 左鍵

    // ----- 關右鍵
    closeContextMenu();

    // ----- 紀錄mainActiveObjId
    let obj = PLgetObjectByObjID(UserInput.ActiveObjID);
    // console.log('obj =', obj);
    if (obj && obj.settings && obj.settings.link) {
        UserInput.mainActiveObjId = obj.id;
    }

    // ----- 若是a > 檢查儲存後再跳頁
    /* 目前用"beforeunload"處理
    if (event.target.nodeName == 'A') {
        let node = event.target;
        let nodeTarget = node.getAttribute('target');
        let url = node.href;
        let href = node.getAttribute('href'); // 直接取得設定值，可能取到相對位置
        if (url && isValidURL(url) && href != '#' && !nodeTarget) {
            // 沒Target > 即本頁跳頁 > 檢查是否需要儲存
            logWithBG('阻止立即跳轉');
            // event.preventDefault(); // 阻止立即跳轉
            // 檢查有沒有要存的
            // window.location.href = url; // 跳轉
        }

        function isValidURL(url) {
            try {
                new URL(url);
                return true;
            } catch (e) {
                return false;
            }
        }
    }
    */
});
jQuery(window).dblclick(async function (event) { // 一定要左鍵才會fiered
    // console.log(event.which, 'dblclick =', event);
    UserInput.Status = 'DoubleClick';
    UserInput.Mouse.key = 1; // 左鍵
    UserInput.Target = event.target;
    UserInput.Event = event;

    UserInput.Mouse.isMouseDown = false; // 有觸發這個Event代表已經點完，mouseup了
    UserInput.Mouse.selected = event.target;
    await componentUserInputProcess(event);
});
jQuery(window).mousedown(async function (event) {
    // console.log(event.which, 'mousedown =', event);
    switch (event.which) {
        case 1: // 左鍵
        case 3: // 右鍵
            if (UserInput.Keyboard.isKeyDown) {
                UserInput.Status = 'KeyDown+Mousedown';
            } else {
                UserInput.Status = 'Mousedown';
            }
            UserInput.RealEvent = event; // Layout人員拉的右鍵點到時，會以點到的Icon判斷是什麼功能，需要當下實際Event

            // 關右鍵 // 若左鍵Mousedown就關，會無法Call Back右鍵Funciton
            if (event.which == 1 && event.target.getAttribute('customCtmBtn') == 'true') {
            } else {
                UserInput.Mouse.key = event.which;
                UserInput.Target = event.target;
                UserInput.Event = event;
                closeContextMenu();

                UserInput.Mouse.isMouseDown = true;
                UserInput.Mouse.selected = event.target;
                // await componentUserInputProcess(event); // 改在mouseup做，因為要支援Long Press
            }

            UserInput.longPressTimeout = setTimeout(async function () {
                console.log('Long press event triggered');
                UserInput.Mouse.isLongPress = true;
                UserInput.Status = 'LongPress';
                await componentUserInputProcess(event);
            }, UserInput.longPressTime);

            UserInput.dragTimeout = setTimeout(async function () {
                console.log('considering it dragging');
                UserInput.dragTimeFlag = true;
            }, UserInput.dragTime);
            break;
        case 2: // 中鍵
            // 特殊用途 - State Machine選擇Trigger Source
            // in Development.js
            break;
        default:
    }
});
jQuery(window).mousemove(async function (event) {
    // ----- 即時顯示滑鼠游標位置
    let xPositionElement = document.querySelector('.bottomLeftCornerInfo .xPosition');
    if (xPositionElement) {
        xPositionElement.innerHTML = event.clientX;
    }
    let yPositionElement = document.querySelector('.bottomLeftCornerInfo .yPosition');
    if (yPositionElement) {
        yPositionElement.innerHTML = event.clientY;
    }

    // ----- 辨識 Dragging
    let activeTarget;
    try {
        activeTarget = getActiveTarget(event);
    } catch (e) {
        activeTarget = { class: null };
    }
    let dragTimeFlag;
    if (activeTarget.class == 'Table') { // 若是表格 > 不用等Timeout 直接判斷為Drag
        dragTimeFlag = true;
    } else {
        dragTimeFlag = UserInput.dragTimeFlag;
    }
    if (UserInput.Mouse.isLongPress && dragTimeFlag) {
        UserInput.Status = 'LongPress+Dragging';
        UserInput.Mouse.isDragging = true;
    } else if (UserInput.Mouse.isMouseDown && event.which == 1 && dragTimeFlag) {
        // 滑鼠已點 + Mouse Move = Dragging
        UserInput.Status = 'Dragging';
        UserInput.Mouse.isDragging = true;
    }

    // ----- 讓拖曳項目跟隨滑鼠，目前只做Table
    if (UserInput.draggingItems) {
        let offsetY = 0;
        for (let i = 0; i < UserInput.draggingItems.length; i++) {
            let item = UserInput.draggingItems[i];
            item.style.position = 'fixed';
            item.style.top = event.clientY + offsetY + 3 + 'px'; // 往下一點才能看到要Insert到誰之前
            offsetY += item.offsetHeight;
        }
    }
});
jQuery(window).mouseleave(async function (event) {
    // console.log('mouseleave');
    if (!UserInput.Mouse.isLongPress) {
        // 已進入Long Press的話不用清除
        UserInput.Mouse.isLongPress = false;
        clearTimeout(UserInput.longPressTimeout);
        removeFloatAnimation();
    }
});
function getFunctionCaller() { // 取得目前執行的這個funciton是被誰呼叫的
    /*
    const stack = [
        "Error",
        "    at checkWpObjLink (<anonymous>:2189:23)",
        "    at subFunction (<anonymous>:1209:40)",
        "    at subFunction (<anonymous>:1263:17)",
        "    at subFunction (<anonymous>:1263:17)",
        "    at parsePage (<anonymous>:1139:9)",
        "    at parsePageWithTemplate (<anonymous>:2290:22)",
        "    at pageChk_isSummaryPage (<anonymous>:2489:20)",
        "    at checkWpObjLink (<anonymous>:2195:34)",
        "    at subFunction (<anonymous>:1220:40)",
        "    at subFunction (<anonymous>:1263:17)"
    ]
    */
    let callerList = [];
    const stack = new Error().stack.split('\n');
    // console.log('stack =', stack);
    for (let i = 1; i < stack.length; i++) {
        callerList.push(stack[i].trim().split(' ')[1] || 'Unknown');
    }
    return callerList;

    const caller = stack[2].trim().split(' ')[1] || 'Unknown'; // 取得第二行資訊
    console.log(`I'm called by: ${caller}`);
}
jQuery(window).mouseup(async function (event) {
    // console.log('mouseup =', event);
    // console.log('mouseup =', UserInput.Event.target);
    clearTimeout(UserInput.longPressTimeout);
    clearTimeout(UserInput.dragTimeout);
    UserInput.dragTimeFlag = false;

    UserInput.RealEvent = event; // 當Long Press & Drag時，mouseup後會移動Table Row，需要當下實際Event
    await componentUserInputProcess(UserInput.Event);

    UserInput.Status = 'Idle';
    UserInput.Mouse.key = null;

    UserInput.Mouse.isMouseDown = false;
    // ----- Long Press Dragging
    UserInput.Mouse.isLongPress = false;
    removeFloatAnimation();
    if (UserInput.draggingItems) {
        for (let i = 0; i < UserInput.draggingItems.length; i++) {
            let item = UserInput.draggingItems[i];
            item.style.position = '';
            // item.style.left = '';
            item.style.top = '';
        }
        UserInput.draggingItems = null;
        jQuery(`#${UserInput.ActiveObjID}`).trigger('tableAppearanceChange'); // 觸發Custom Signal供後續應用
    }
    // ------------------------------
    UserInput.Mouse.isDragging = false;
    UserInput.Mouse.selected = null;
});
jQuery(window).mouseenter(async function (event) {
    // console.log('mouseenter =', event);
    let ctmDisplay = false;
    let ctm = document.querySelectorAll('.p_contex_menu');
    for (let i = 0; i < ctm.length; i++) {
        if (ctm[i].style.getPropertyValue('display') == 'block') {
            ctmDisplay = true;
            break;
        }
    }
    if (// event.target.getAttribute('class') == 'p_contex_menu' ||
        // event.target.getAttribute('class') == 'dynamicCtm' ||
        event.target.classList.contains('p_contex_menu') ||
        event.target.classList.contains('dynamicCtm') ||
        event.target.getAttribute('customCtmBtn') == 'true' ||
        event.target.nodeName == 'I') {
        // 若經過的是右鍵選單 > 不記錄
    } else if (ctmDisplay) {
        // 若現在右鍵有顯示的情況下 > 不記錄
    } else {
        UserInput.Event = event;
    }

    if (!UserInput.Mouse.isDragging) {
        return;
    }
    // console.log('----- isDragging mouseenter');
    await componentUserInputProcess(event); // 230818 event > UserInput.RealEvent
});
// -------------------------------------------------- Keyboard Priority : Keydown > Keypress ----------
jQuery(window).keydown(async function (event) {
    // console.log('keydown =', event);
    UserInput.Keyboard.event = event;
    UserInput.Keyboard.keyCode = event.keyCode;
    UserInput.Keyboard.isKeyDown = true;
    // UserInput.Status = 'KeyDown';
    userKeyboardInputProcess(event);

    // ---------- 特殊狀況
    // Ctrl + F 會觸發瀏覽器搜尋框 > jQuery(window).keyup會無效 > 手動將Flag false
    if (event.ctrlKey && event.keyCode === 70) { // "Ctrl + F" 
        UserInput.Keyboard.isKeyDown = false;
    }

    // ---------- 單獨鍵盤輸入時會觸發指定動作
    switch (event.keyCode) {
        case 38: // ArrowUp
        case 40: // ArrowDown
            UserInput.Status = 'KeyboardInput';
            UserInput.Keyboard.keyCode = event.keyCode;
            await componentUserInputProcess(UserInput.Event); // 用上一次存的Event作用
            break;
        default:
        // triggerKeyboardUI = false;
    }
});
// jQuery(window).keypress(async function (event) {
//     // console.log('keypress =', event);
//     // is used to handle "characters" which are being typed
//     // ignores keys such as delete, arrows, page up, page down, home, end, ctrl, alt, shift, esc, etc.
// });
jQuery(window).keyup(async function (event) {
    // console.log('keyup =', event);
    // UserInput.Status = null;
    UserInput.Keyboard.isKeyDown = false;
    UserInput.Keyboard.event = null;
    UserInput.Keyboard.keyCode = null;
});
// -------------------------------------------------- 通用 ----------
function setElementText(element, text) { // 會依Component設計而不同
    // console.log('setElementText:', element, text);
    let widgetType = element.getAttribute('objectType');
    let textEle;
    switch (widgetType) {
        case 'text-editor':
            textEle = element.querySelector('p');
            textEle.textContent = text;
            break;
        case 'button':
            textEle = element.querySelector('.elementor-button-text');
            textEle.textContent = text;
            break;
        default:
    }
}
// -------------------------------------------------- 呼叫對應UI程式 (Activity) ----------
function getActiveTarget(event) { // 取得作用對象一、二階
    let activeTarget = {};
    // console.log('target =', event.target);
    let target = event.target;
    let nodeName = target.nodeName;
    let queryObj = event.target.closest(`[id^="${System.IdPrefix}_"]`);
    let widgetType = null;
    if (queryObj) {
        UserInput.ActiveObjID = queryObj.id;
        widgetType = queryObj.getAttribute('objectType');
    }
    if (!widgetType) {
        obj = PLgetObjectByObjID(UserInput.ActiveObjID);
        widgetType = obj.widgetType;
    }

    // { // ------------------------ Test
    //     let testLog = false;
    //     let caller = getFunctionCaller();
    //     for (let i = 0; i < caller.length; i++) {
    //         if (caller[i].includes(':689')) {
    //             testLog = true;
    //             break;
    //         }
    //     }
    //     if (testLog) {
    //         console.log('target =', target);
    //         console.log('widgetType =', widgetType);
    //     }
    // }

    switch (widgetType) {
        case 'Table':
            {
                if (nodeName == 'DIV' && target.classList.contains('dataTables_scrollBody')) {
                    // 點到Scrollbar
                    nodeName = 'Scrollbar';
                } else if (nodeName != 'TH' && nodeName != 'TD') {
                    let closestTHorTD = target.closest('th, td');
                    nodeName = closestTHorTD.nodeName;
                    target = closestTHorTD;
                }
                let subClass;
                let tr = target.parentNode;
                switch (nodeName) {
                    case 'TH':
                        let parent = tr.parentNode;
                        subClass = 'Header';
                        if (parent.nodeName == 'TFOOT') {
                            subClass = 'Footer';
                        }
                        break;
                    case 'TD':
                        let index = Array.prototype.indexOf.call(tr.children, target);
                        // console.log('index =', index);
                        if (index == 0) {
                            subClass = 'ItemNum';
                        } else {
                            subClass = 'Cell';
                        }
                        break;
                    case 'Scrollbar':
                        subClass = 'Scrollbar';
                        break;
                    default:
                }

                activeTarget.class = widgetType;
                activeTarget.subClass = subClass;
            }
            break;
        case 'Table Header':
            {
                activeTarget.class = 'Table';
                activeTarget.subClass = 'Header';
                let queryObj = target.parentNode.closest(`[id^="${System.IdPrefix}_"]`); // find table
                UserInput.ActiveObjID = queryObj.id; // table ID
            }
            break;
        case 'tree':
            {
                activeTarget.class = 'Tree';

                let nodeClass = target.getAttribute('class');
                if (nodeClass.includes('icon')) {
                    activeTarget.subClass = 'Icon';
                } else {
                    activeTarget.subClass = 'Tree';
                }
            }
            break;
        case 'Tab Button':
            {
                activeTarget.class = 'Tab';
                activeTarget.subClass = 'Tab Button'; // Content
            }
            break;
        case 'title-button':
            {
                activeTarget.class = 'Section Title';

                let nodeClass = target.getAttribute('class');
                // console.log('nodeClass =', nodeClass);
                switch (nodeClass) {
                    case 'p_sectionTitle_holder': // Title本體
                        activeTarget.subClass = 'Title';
                        break;
                    case 'p_sectionTitle_text': // 文字
                        activeTarget.subClass = 'Text';
                        break;
                    case 'p_sectionTitle_item p_sectionTitle_button': // 右側Button
                        activeTarget.subClass = 'Button';
                        break;
                    case 'p_sectionTitle_item p_sectionTitle_color': // Color
                        activeTarget.subClass = 'Color';
                        break;
                    default:
                        if (nodeName == 'I') { // 右側Button 判斷Method 2
                            activeTarget.subClass = 'Button';
                        }
                }
            }
            break;
        case 'ST-Button':
            activeTarget.class = 'Section Title';
            activeTarget.subClass = 'Button';
            break;
        case 'button':
            {
                if (nodeName == 'A' ||
                    nodeName == 'SPAN' ||
                    nodeName == 'I') { // 點到<a> / 文字 / Icon 才算點到按鈕 ( 跟Component設計有關 )
                    activeTarget.class = 'Button';
                    activeTarget.subClass = 'Button';
                }
            }
            break;
        case 'calendar':
            {
                activeTarget.class = 'Calendar';

                const classList = target.classList;

                if (classList.contains('fc-event') || classList.contains('fc-event-main')) {
                    let functionalArea = target.closest('.external-events');
                    if (functionalArea) {
                        activeTarget.subClass = 'External Events';
                    } else {
                        activeTarget.subClass = 'Event';
                    }
                } else if (classList.contains('fc-button') ||
                    (classList.contains('fc-icon') && target.parentNode.nodeName == 'BUTTON')) {
                    activeTarget.subClass = 'Button';
                } else if (classList.contains('external-events')) {
                    activeTarget.subClass = 'Functional Area';
                } else {
                    activeTarget.subClass = 'Calendar';
                }
            }
            break;
        case 'form':
            {
                activeTarget.class = 'Form';

                switch (nodeName) {
                    case 'LABEL':
                        activeTarget.subClass = 'Label';
                        break;
                    case 'INPUT':
                        let type = target.getAttribute('type');
                        switch (type) {
                            case 'text':
                                activeTarget.subClass = 'Text';
                                break;
                            case 'email':
                                activeTarget.subClass = 'Email';
                                break;
                            case 'url':
                                activeTarget.subClass = 'URL';
                                break;
                            case 'tel':
                                activeTarget.subClass = 'Tel';
                                break;
                            case 'date':
                                activeTarget.subClass = 'Date';
                                break;
                            case 'time':
                                activeTarget.subClass = 'Time';
                                break;
                            case 'checkbox':
                                activeTarget.subClass = 'Checkbox';
                                break;
                            case 'radio':
                                activeTarget.subClass = 'Radio';
                                break;
                            case 'color':
                                activeTarget.subClass = 'Color';
                                break;
                            case 'number':
                                activeTarget.subClass = 'Number';
                                break;
                            case 'file':
                                activeTarget.subClass = 'File Browser';
                                break;
                            case 'password':
                                activeTarget.subClass = 'Password';
                                break;
                            default:
                        }
                        break;
                    case 'SELECT':
                        activeTarget.subClass = 'Select';
                        break;
                    case 'TEXTAREA':
                        activeTarget.subClass = 'Textarea';
                        break;
                    case 'DIV':
                        break;
                    default:
                        activeTarget.subClass = 'Form';
                }
            }
            break;
        case 'Form Field':
            {
                activeTarget.class = 'Form';

                switch (nodeName) {
                    case 'LABEL':
                        activeTarget.subClass = 'Label';
                        break;
                    case 'INPUT':
                        let type = target.getAttribute('type');
                        switch (type) {
                            case 'text':
                                activeTarget.subClass = 'Text';
                                break;
                            case 'email':
                                activeTarget.subClass = 'Email';
                                break;
                            case 'url':
                                activeTarget.subClass = 'URL';
                                break;
                            case 'tel':
                                activeTarget.subClass = 'Tel';
                                break;
                            case 'month':
                                activeTarget.subClass = 'Month';
                                break;
                            case 'date':
                                activeTarget.subClass = 'Date';
                                break;
                            case 'time':
                                activeTarget.subClass = 'Time';
                            case 'datetime-local':
                                activeTarget.subClass = 'DateTime';
                                break;
                            case 'checkbox':
                                activeTarget.subClass = 'Checkbox';
                                break;
                            case 'radio':
                                activeTarget.subClass = 'Radio';
                                break;
                            case 'color':
                                activeTarget.subClass = 'Color';
                                break;
                            case 'number':
                                activeTarget.subClass = 'Number';
                                break;
                            case 'file':
                                activeTarget.subClass = 'File Browser';
                                break;
                            case 'password':
                                activeTarget.subClass = 'Password';
                                break;
                            default:
                            // console.log('');
                        }
                        break;
                    case 'SELECT':
                        activeTarget.subClass = 'Select';
                        break;
                    case 'TEXTAREA':
                        activeTarget.subClass = 'Textarea';
                        break;
                    case 'A':
                    case 'I':
                    case 'BUTTON':
                        // let fieldType = getElementorFieldTypeByClassList(queryObj[0].classList); // 250429
                        let fieldType = getElementorFieldTypeByClassList(queryObj.classList);
                        activeTarget.subClass = fieldType;
                        break;
                    default:
                }
            }
            break;
        case 'tabs': // 目前這個沒設ID，不會有這Case
            break;
        // ---------- 未完成
        case 'card':
            activeTarget.class = 'Card';
            activeTarget.subClass = 'Card';
            activeTarget.subClass = 'Image';
            activeTarget.subClass = 'Text';
            break;
        case 'text':
            activeTarget.class = 'Text';
            activeTarget.subClass = 'Text';
            break;
        case 'image':
            activeTarget.class = 'Image';
            activeTarget.subClass = 'Image';
            break;
        case 'video':
            activeTarget.class = 'Video';
            activeTarget.subClass = 'Video';
            break;
        default:
    }
    return activeTarget;

    function getElementorFieldTypeByClassList(classList) {
        let fieldType = null;
        for (let i = 0; i < classList.length; i++) {
            if (classList[i].includes('elementor-field-type-')) {
                let class_split = classList[i].split('-');
                fieldType = class_split.pop();
                break;
            }
        }
        return fieldType;
    }
}
async function componentUserInputProcess(event) {
    let activeTarget;
    try {
        activeTarget = getActiveTarget(event);
    } catch (e) {
        console.error(e);
        activeTarget = {
            class: null
        };
    }
    console.log('---------- Active =', activeTarget);
    switch (activeTarget.class) {
        case 'Table':
            ui_table();
            switch (activeTarget.subClass) {
                case 'Header':
                    if (develop.isEditor) {
                        UserInput[UserInput.ActiveObjID].mode = 'cell';
                        await ui_tableCell();
                        ctm_tableHeader();
                    } else {
                        UserInput[UserInput.ActiveObjID].mode = 'column';
                        ui_tableHeader();
                        ctm_tableHeader();
                    }
                    break;
                case 'Footer':
                    ui_tableFooter();
                    ctm_tableFooter();
                    break;
                case 'ItemNum':
                    UserInput[UserInput.ActiveObjID].mode = 'row';
                    ui_tableItemNum();
                    ctm_tableItemNum();
                    break;
                case 'Cell':
                    if (!UserInput[UserInput.ActiveObjID]) { // for 動態產生的Obj，因動態產生的關係 RAM中沒這個Pointer
                        UserInput[UserInput.ActiveObjID] = {};
                    }
                    UserInput[UserInput.ActiveObjID].mode = 'cell';
                    await ui_tableCell();
                    ctm_tableCell();
                    break;
                default:
            }
            break;
        case 'Tree':
            ctm_tree();
            switch (activeTarget.subClass) {
                case 'Icon':
                    break;
                case 'Tree':
                    break;
                default:
            }
            break;
        case 'Tab':
            switch (activeTarget.subClass) {
                case 'Tab Button':
                    ctm_tabButton();
                    break;
                default:
            }
            break;
        case 'Section Title':
            if (Page.specific == 'LayoutEditor') { return; } // Layout Editor中不套用按下後的功能
            switch (activeTarget.subClass) {
                case 'Title':
                    break;
                case 'Text':
                    break;
                case 'Button':
                    ui_sectionTitleButton();
                    break;
                case 'Color':
                    break;
                default:
                // console.log('');
            }
            break;
        case 'Button':
            if (Page.specific == 'LayoutEditor') { return; } // Layout Editor中不套用按下後的功能
            await ui_button();
            break;
        case 'Card':
            ctm_card();
            switch (activeTarget.subClass) {
                case 'Card':
                    break;
                case 'Image':
                    break;
                case 'Text':
                    break;
                default:
            }
            break;
        case 'Form':
            ctm_form(activeTarget.subClass);
            switch (activeTarget.subClass) {
                case 'selectPopup':
                    ui_form_selectPopup();
                    break;
                default:
                // console.log('');
            }
            break;
        case 'Calendar':
            switch (activeTarget.subClass) {
                case 'Calendar':
                    ctm_calendar();
                    break;
                case 'Button':
                    break;
                case 'Event':
                    break;
                case 'External Events':
                    break;
                case 'Functional Area':
                    ctm_calendar_functionalArea();
                    break;
                default:
                // console.log('');
            }
            break;
        // ----- No CTM, No Activity
        case 'Text':
        case 'Image':
        case 'Video':
            break;
        default:
    }
}
// ---------- Table
function ui_table() {
    switch (UserInput.Status) {
        case 'Idle':
            break;
        case 'Mousedown':
            break;
        case 'DoubleClick':
            break; // 統一在ui_tableCell處理
            // console.log('table DoubleClick');
            let tableId = UserInput.ActiveObjID;
            const index = tableGetCellIndex(UserInput.Target);
            const headerInfo = tableGetHeaderID(tableId);
            const cellType = headerInfo.CustomType[index.column];
            if (cellType == 'popup') { // ----- 檢查是否有Cell Popup // 可與ui_tableCell裡的共用
                const popupId = headerInfo.CustomSource[index.column];
                let cellPopupInfo = getCellPopupInfo(tableId, popupId);
                if (cellPopupInfo && cellPopupInfo.trigMethod == 'dblClick') {
                    if (true) { // 總表用
                        UserInput.currentEntry = Page.ProgData.selectedDocId;
                    } else {
                        // Get Entry
                        let tableData = tableGetDataWithHierarchy(tableId);
                        UserInput.currentEntry = tableData[index.row]._rowId;
                    }
                    triggerPopup(popupId);
                    break;
                }
            } else if (cellType) { // 有Cell Widget > dblClick為編輯
                break;
            } else { // ----- 若附近的ST-Button有Popup > 當成它的詳細資料 > Pop & 設定Entry為Row ID
                let closestTitle = plGetClosestObj(tableId, 'title-button');
                // console.log('closestTitle =', closestTitle);
                if (closestTitle) {
                    let resvBtn = [ // 遇到這些按鈕，雖然有Popup但不是要拿來dblClick Popup的
                        'fas fa-history',
                        'fas fa-file-import',
                        'fas fa-table',
                    ];
                    let stBtns = getAllObjects(closestTitle.elements, 'ST-Button');
                    stBtns = stBtns.reverse(); // 從最左邊的Button開始看(不然會先看到RH)
                    for (let i = 0; i < stBtns.length; i++) {
                        let btn = stBtns[i];
                        // console.log('btn =', btn);
                        let icon = btn.settings.text;
                        let link = btn.settings.link;
                        if (icon && !isStringIncludes(icon, resvBtn) &&
                            link && link.linkType == 'popupTemplate') {
                            // Get Entry
                            let tableData = tableGetDataWithHierarchy(tableId);
                            // console.log('tableData =', tableData);
                            UserInput.currentEntry = tableData[index.row]._rowId;
                            // Popup
                            triggerPopup(link.settings.popup);
                            break;
                        }
                    }
                }
            }
            break;
        case 'Dragging':
            break;
        case 'ctmClicked':
            break;
        default:
        // console.log('');
    }
    function isStringIncludes(str, substrings, caseSensitive = false) { // 字串是否有包含指定文字 (OR)
        if (typeof str != 'string') { return false; }
        if (!caseSensitive) { // 不區分大小寫
            // 全部轉為小寫來比較
            str = str.toLowerCase();
            substrings = substrings.map(element => {
                return element.toLowerCase();
            });
        }
        let res = false;
        for (let i = 0; i < substrings.length; i++) {
            res = res || (str.includes(substrings[i]));
            if (res) { break; }
        }
        return res;
    }
}
function ui_tableHeader() {
    switch (UserInput.Status) {
        case 'Idle':
            break;
        case 'Mousedown':
            // ----- Highlight Entire Column
            let artwork = [
                {
                    key: 'background-color',
                    value: '#c6c6c6'
                }
            ];

            // 若是點選右鍵，且上次是多選，且點在選擇的上面 > 不重置選擇
            let th = UserInput.Target.closest('th');
            let targetClass = th.getAttribute('class');
            if (UserInput.Mouse.key == 3 &&
                UserInput[UserInput.ActiveObjID].index.length > 1 &&
                targetClass.includes('selectHighlight')) {
                // 
            } else {
                // Remove Table Highlight
                tableRemoveSelectHighlight(UserInput.ActiveObjID);
                // 取得點選到的Index
                let index = tableCellGetColumnIndex(UserInput.Target);
                UserInput[UserInput.ActiveObjID].index = index;
                // Highlight
                tableHighlightEntireColumn(UserInput.ActiveObjID, artwork);
            }

            break;
        case 'DoubleClick':
            // ----- Highlight Entire Column
            // 取得點選到的Index
            let index = tableCellGetColumnIndex(UserInput.Target);
            UserInput[UserInput.ActiveObjID].index = index;
            { // ----- Sorting (不再支援雙擊Header排序，雙擊用於編輯Header文字)
                // // Asc / Des / 支援多層排序
                // let isAsc = UserInput[UserInput.ActiveObjID].sortingAsc;
                // if (isAsc) {
                //     // Last : Asc
                //     tableSortDes(UserInput.ActiveObjID);
                //     UserInput[UserInput.ActiveObjID].sortingAsc = false;
                // } else {
                //     // Last : Des
                //     tableSortAsc(UserInput.ActiveObjID);
                //     UserInput[UserInput.ActiveObjID].sortingAsc = true;
                // }
            }
            break;
        case 'Dragging':
            {
                // ----- Highlight Entire Columns
                let artwork = [
                    {
                        key: 'background-color',
                        value: '#c6c6c6'
                    }
                ];
                // Remove Table Highlight
                tableRemoveSelectHighlight(UserInput.ActiveObjID);
                // 取得滑過的Index
                getSelectedIndex(UserInput.ActiveObjID, UserInput.Event); // 230818 Event > RealEvent
                // Highlight
                tableHighlightEntireColumn(UserInput.ActiveObjID, artwork);
            }
            break;
        case 'KeyDown+Mousedown':
            {
                let keyString = getControlKeyString(UserInput.Keyboard.event);
                // ----- Highlight Entire Row
                let artwork = [
                    {
                        key: 'background-color',
                        value: '#c6c6c6'
                    }
                ];
                switch (keyString) {
                    case 'XCXX': // ctrl
                        // 取得點選到的Index
                        // UserInput[UserInput.ActiveObjID].index.push(tableCellGetColumnIndex(UserInput.Target));
                        UserInput[UserInput.ActiveObjID].index = UserInput[UserInput.ActiveObjID].index.concat(tableCellGetColumnIndex(UserInput.Target));
                        break;
                    case 'XXXS': // shift
                        // 取得點選到的Index，並選擇其之間的所有項目
                        let currInd = UserInput[UserInput.ActiveObjID].index[0];
                        let newInd = tableCellGetColumnIndex(UserInput.Target);
                        newInd = newInd[newInd.length - 1];
                        let min, max;
                        if (currInd < newInd) {
                            min = currInd;
                            max = newInd;
                        } else {
                            min = newInd;
                            max = currInd;
                        }
                        let selected = [];
                        for (let i = min; i <= max; i++) {
                            selected.push(i);
                        }
                        UserInput[UserInput.ActiveObjID].index = selected;
                        break;
                    default:
                    // console.log('');
                }
                // console.log('Selected =', UserInput[UserInput.ActiveObjID].index);
                // Highlight
                tableHighlightEntireColumn(UserInput.ActiveObjID, artwork);
            }
            break;
        default:
        // console.log('');
    }
}
function ui_tableFooter() { }
function ui_tableItemNum() {
    switch (UserInput.Status) {
        case 'Idle':
            break;
        case 'Mousedown':
            // ----- Highlight Entire Row
            let artwork = [
                {
                    key: 'background-color',
                    value: '#c6c6c6'
                }
            ];
            let nodeName = UserInput.Target.nodeName;
            let cell;
            if (nodeName != 'TD' ||
                nodeName != 'TH') { // 若點到Cell Widget，找td
                let closestTHorTD = UserInput.Target.closest('td,th');
                cell = closestTHorTD;
            } else {
                cell = UserInput.Target;
            }

            // 若是點選右鍵，且上次是多選，且點在選擇的上面 > 不重置選擇
            let targetClass = cell.getAttribute('class');
            if (UserInput.Mouse.key == 3 &&
                UserInput[UserInput.ActiveObjID].index.length > 1 &&
                targetClass.includes('selectHighlight')) {
                // 
            } else if (UserInput.RealEvent.target.classList.contains('p_contex_menu') ||
                UserInput.RealEvent.target.classList.contains('dynamicCtm')) { // 點在右鍵按鈕上 > 不重置選擇
                // 
            } else {
                // Remove Table Highlight
                tableRemoveSelectHighlight(UserInput.ActiveObjID);
                // 取得點選到的Index
                let index = tableCellGetRowIndex(UserInput.Target);
                UserInput[UserInput.ActiveObjID].index = [index];
                // Highlight
                tableHighlightEntireRow(UserInput.ActiveObjID, artwork);
            }

            // 將選到的Doc ID放入SS
            let tr = UserInput.Target.closest('tr');
            let firstTd = tr.getElementsByTagName('td')[0];
            // console.log('firstTd =', firstTd);
            let span = firstTd.getElementsByTagName('span')[0];
            if (span) {
                let docId = span.getAttribute('id');
                Page.ProgData.selectedDocId = docId;
                console.log('selectedDocId =', docId);
            }
            break;
        case 'DoubleClick':
            break;
        case 'Dragging':
            {
                // ----- Highlight Entire Row
                let artwork = [
                    {
                        key: 'background-color',
                        value: '#c6c6c6'
                    }
                ];
                // Remove Table Highlight
                tableRemoveSelectHighlight(UserInput.ActiveObjID);
                // 取得滑過的Index
                getSelectedIndex(UserInput.ActiveObjID, UserInput.Event); // 230818 Event > RealEvent
                // Highlight
                tableHighlightEntireRow(UserInput.ActiveObjID, artwork);
            }
            break;
        case 'LongPress':
            {
                console.log('Float Selected Row');
                // ----- Float Selected Row
                let selected = UserInput[UserInput.ActiveObjID].index;
                let tableId = UserInput.ActiveObjID;
                let tbody = document.querySelector(`#${tableId} table[id] tbody`);
                let selectedEle = [];
                for (let i = 0; i < selected.length; i++) {
                    let selectedInd = selected[i];
                    let tr = tbody.querySelector(`tr:nth-child(${selectedInd + 1})`);
                    tr.style['box-shadow'] = '0 3px 15px 3px rgba(51, 51, 51, 0.5)';
                    tr.classList.add('selectFloat');
                    selectedEle.push(tr);
                }
                UserInput.draggingItems = selectedEle;
                // console.log('draggingItems =', UserInput.draggingItems);
            }
            break;
        case 'LongPress+Dragging':
            {
                // ----- Move Rows
                let tableId = UserInput.ActiveObjID;
                let moveInd = UserInput[tableId].index;
                // 取得滑過的Index
                let newInd = UserInput.Event.target.closest('tr').sectionRowIndex; // 230818 Event > RealEvent
                let newSelInd = [];
                switch (UserInput.RealEvent.type) {
                    case 'mouseup':
                        // Move
                        let tbody = document.querySelector(`#${tableId} table[id] tbody`);
                        let allTr = tbody.querySelectorAll('tr');
                        for (let i = 0; i < moveInd.length; i++) {
                            let ind = moveInd[i];
                            tbody.insertBefore(allTr[ind], allTr[newInd]);
                            newSelInd.push(newInd + i);
                        }
                        UserInput[tableId].index = newSelInd;
                        resetItemNum(tableId);
                        tableRemoveSpan(tableId);
                        tableSetSpan(tableId);
                        break;
                    default:
                    // console.log('');
                }
            }
            break;
        case 'KeyDown+Mousedown':
            {
                let keyString = getControlKeyString(UserInput.Keyboard.event);
                // ----- Highlight Entire Row
                let artwork = [
                    {
                        key: 'background-color',
                        value: '#c6c6c6'
                    }
                ];
                switch (keyString) {
                    case 'XCXX': // ctrl
                        // 取得點選到的Index
                        UserInput[UserInput.ActiveObjID].index.push(tableCellGetRowIndex(UserInput.Target));
                        break;
                    case 'XXXS': // shift
                        // 取得點選到的Index，並選擇其之間的所有項目
                        let currInd = UserInput[UserInput.ActiveObjID].index[0];
                        let newInd = tableCellGetRowIndex(UserInput.Target);
                        let min, max;
                        if (currInd < newInd) {
                            min = currInd;
                            max = newInd;
                        } else {
                            min = newInd;
                            max = currInd;
                        }
                        let selected = [];
                        for (let i = min; i <= max; i++) {
                            selected.push(i);
                        }
                        UserInput[UserInput.ActiveObjID].index = selected;
                        break;
                    default:
                    // console.log('');
                }
                // console.log('Selected =', UserInput[UserInput.ActiveObjID].index);
                // Highlight
                tableHighlightEntireRow(UserInput.ActiveObjID, artwork);
            }
            break;
        default:
        // console.log('');
    }
}
async function ui_tableCell() {
    let tableId = UserInput.ActiveObjID;
    let table = document.getElementById(tableId);
    let isSummaryTable = table.classList.contains('summaryResultDisplay') || (table.getAttribute('lf-type') == 'summaryTable'); // lf-type : A2O
    switch (UserInput.Status) {
        case 'Idle':
            break;
        case 'Mousedown':
            {
                let nodeName = UserInput.Target.nodeName;
                let cell;
                if (nodeName != 'TD' ||
                    nodeName != 'TH') { // 若點到Cell Widget，找td
                    let closestTHorTD = UserInput.Target.closest('td,th');
                    cell = closestTHorTD;
                } else {
                    cell = UserInput.Target;
                }

                // ----- 目前EditMode的改為ReadMode
                if (UserInput.tableCellEditing && // 上個操作是編輯Cell
                    cell != UserInput.tableCellEditing) { // 上次編輯跟這次點到的不一樣
                    await tableCellReadMode(UserInput.tableCellEditing);
                    jQuery(`#${UserInput.ActiveObjID}`).trigger('editDone'); // 觸發Custom Signal供後續應用
                    // 若是編輯式總表，存進資料庫
                    // 之後要再加權限檢查&簽核流程
                    if (Page.specific == 'EditableSummaryPage') {
                        // 操作的表
                        let target = UserInput.ActiveObjID;
                        // 取得上一個編輯欄位的值
                        console.log('tableCellEditing =', UserInput.tableCellEditing);
                        let index = tableGetCellIndex(UserInput.tableCellEditing);
                        let res = tableGetHeaderID(target);
                        let tHeadColKeys = res['colKeys'];
                        let customType = res['CustomType'];
                        let customSource = res['CustomSource'];
                        let key = tHeadColKeys[index.column].split('_')[2];
                        let cellData = tableGetCellData(target, index.row, key);
                        if (customType[index.column] == 'select') {
                            let sourceId = customSource[index.column];
                            let objIdDataPath = ObjIDtoDbPath(sourceId);
                            let ramPath = `${objIdDataPath.collection}/${objIdDataPath.document}`;
                            let text = '';
                            let selList = Page.ProgData[ramPath][key];
                            for (let i = 0; i < selList.length; i++) {
                                if (selList[i].value == cellData) {
                                    text = selList[i].text;
                                    break;
                                }
                            }
                            cellData = {
                                text: text,
                                value: cellData
                            };
                        }
                        console.log('cellData =', cellData);
                        // Put Data Into Entry
                        let writeData = {};
                        putDataIntoEntry(writeData, key.split('-'), cellData);
                        console.log('writeData =', writeData);
                        // 馬上存進資料庫
                        let tableData = tableGetDataWithHierarchy(target);
                        let dacName = tableData[index.row].ItemNum;
                        target = target.replace('-ZZZ', `-${dacName}`);
                        let objIdDataPath = ObjIDtoDbPath(target);
                        console.log('objIdDataPath =', objIdDataPath);
                        await DBwriteDocToPath(`${objIdDataPath.collection}/${objIdDataPath.document}`, writeData);
                    }
                    UserInput.tableCellEditing = null;
                }
                // ----- Highlight Selected Cells
                let artwork = [
                    {
                        key: 'background-color',
                        value: '#c6c6c6'
                    }
                ];
                let targetClass = cell.getAttribute('class');
                if (UserInput.Mouse.key == 3 &&
                    UserInput[UserInput.ActiveObjID].selected.length > 1 &&
                    targetClass.includes('selectHighlight')) { // 若是點選右鍵，且上次是多選，且點在選擇的上面 > 不重置選擇
                    // 
                } else if (UserInput.RealEvent.target.classList.contains('p_contex_menu') ||
                    UserInput.RealEvent.target.classList.contains('dynamicCtm')) { // 點在右鍵按鈕上 > 不重置選擇
                    // 
                } else if (isSummaryTable) {
                    // 若是總表：Highlight Entire Row
                    // Remove Table Highlight
                    tableRemoveSelectHighlight(UserInput.ActiveObjID);
                    // 取得點選到的Index
                    let index = tableCellGetRowIndex(UserInput.Target);
                    UserInput[UserInput.ActiveObjID].index = [index];
                    // Highlight
                    tableHighlightEntireRow(UserInput.ActiveObjID, artwork);

                    // 將選到的Doc ID放入RAM
                    let tr = UserInput.Target.closest('tr');
                    let firstTd = tr.getElementsByTagName('td')[0];
                    // console.log('firstTd =', firstTd);
                    if (firstTd) {
                        let span = firstTd.getElementsByTagName('span')[0];
                        if (span) {
                            let docId = span.getAttribute('id');
                            Page.ProgData['selectedDocId'] = docId;
                            console.log('selectedDocId =', docId);
                        }
                    }
                } else {
                    // Remove Table Highlight
                    tableRemoveSelectHighlight(UserInput.ActiveObjID);
                    // 取得點選到的Index
                    getSelectedIndex(UserInput.ActiveObjID, UserInput.Event);
                    // Highlight
                    tableHighlightCell(UserInput.ActiveObjID, artwork);
                }
            }
            break;
        case 'DoubleClick':
            if (isSummaryTable) { // 若是總表：顯示詳細資料
                let objId = UserInput.ActiveObjID;
                let selectedInd = UserInput[objId].index; // array
                // let selectedData = Page.ProgData.docDataListForDisplay[selectedInd[0]];
                let selectedData = tableGetRowData(objId, selectedInd);
                // console.log('selectedData =', selectedData);
                let hyperlinkPageId = selectedData._targetPageId;

                const index = tableGetCellIndex(UserInput.Target);
                const headerInfo = tableGetHeaderID(UserInput.ActiveObjID);
                const cellType = headerInfo.CustomType[index.column];

                if (hyperlinkPageId) { // 連結到指定頁面 - 程式指定，用於同一張表不同連結 (DCC - 檢視文件 > 跳到該文件畫面)
                    Page.ProgData.selectedDocId = selectedData._targetDocId;
                    // for共用layoutContextMenuProcess function > create假右鍵
                    let fakeA = document.createElement('a');
                    let fakeI = document.createElement('i');
                    fakeI.className = 'far fa-eye';
                    fakeA.appendChild(fakeI);
                    layoutContextMenuProcess(fakeA);
                    // 打開詳細資料頁
                    let pageName = Page.pageName[hyperlinkPageId];
                    let url = `${System.webDomain}/${pageName}`;
                    if (develop.dev) {
                        url = `${System.webDomain}/?p=${hyperlinkPageId}`;
                    }
                    sessionStorage.setItem('dccShortcut', selectedData._targetShortcut);
                    let handle = window.open(url, '_blank');
                } else if (cellType == 'popup') { // 這個Cell要彈出指定Popup (例如種子分裝)
                    // 可與ui_table裡的共用
                    // 直接指定Entry
                    UserInput.currentEntry = Page.ProgData.selectedDocId;
                    const popupId = headerInfo.CustomSource[index.column];
                    await triggerPopup(popupId);
                } else { // 檢視詳細資料(詳細資料頁設定在右鍵)
                    let tablePath = Page.pageLayout.ObjIdPath[objId];
                    let parentColumnPath = tablePath.slice(0, tablePath.length - 1);
                    let parentColumn = PLgetObjectByPath(parentColumnPath); // Column
                    queryColumn = `div[data-id="${parentColumn['id']}"]`;

                    let eye = document.querySelector(`${queryColumn} .p_contex_menu i[class="far fa-eye"]`);
                    let eyeA = eye.closest('a');
                    // console.log('eyeA =', eyeA);
                    if (eyeA.getAttribute('href').includes('action%3Aaction%3Dpopup')) { // 詳細資料頁為Popup
                        // 直接指定Entry
                        UserInput.currentEntry = Page.ProgData.selectedDocId;
                    } else {
                        layoutContextMenuProcess(eyeA);
                        // console.log('eyeA =', eyeA);
                    }
                    jQuery(eyeA)[0].click();
                }
            } else {
                // ( 依權限 ) Edit Cell
                let nodeName = UserInput.Target.nodeName;
                let cell;
                // 若點到Cell Widget，找td
                if (nodeName != 'TD') {
                    let closestTHorTD = UserInput.Target.closest('td');
                    cell = closestTHorTD;
                } else {
                    cell = UserInput.Target;
                }
                // ----- 目前EditMode的改為ReadMode // -#- 待改成共用
                if (UserInput.tableCellEditing && // 上個操作是編輯Cell
                    cell != UserInput.tableCellEditing) { // 上次編輯跟這次點到的不一樣
                    await tableCellReadMode(UserInput.tableCellEditing);
                    jQuery(`#${UserInput.ActiveObjID}`).trigger('editDone'); // 觸發Custom Signal供後續應用
                    // 若是編輯式總表，存進資料庫
                    // 之後要再加權限檢查&簽核流程
                    if (Page.specific == 'EditableSummaryPage') {
                        // 操作的表
                        let target = UserInput.ActiveObjID;
                        // 取得上一個編輯欄位的值
                        console.log('tableCellEditing =', UserInput.tableCellEditing);
                        let index = tableGetCellIndex(UserInput.tableCellEditing);
                        let res = tableGetHeaderID(target);
                        let tHeadColKeys = res['colKeys'];
                        let customType = res['CustomType'];
                        let customSource = res['CustomSource'];
                        let key = tHeadColKeys[index.column].split('_')[2];
                        let cellData = tableGetCellData(target, index.row, key);
                        if (customType[index.column] == 'select') {
                            let sourceId = customSource[index.column];
                            let objIdDataPath = ObjIDtoDbPath(sourceId);
                            let ramPath = `${objIdDataPath.collection}/${objIdDataPath.document}`;
                            let text = '';
                            let selList = Page.ProgData[ramPath][key];
                            for (let i = 0; i < selList.length; i++) {
                                if (selList[i].value == cellData) {
                                    text = selList[i].text;
                                    break;
                                }
                            }
                            cellData = {
                                text: text,
                                value: cellData
                            };
                        }
                        console.log('cellData =', cellData);
                        // Put Data Into Entry
                        let writeData = {};
                        putDataIntoEntry(writeData, key.split('-'), cellData);
                        console.log('writeData =', writeData);
                        // 馬上存進資料庫
                        let tableData = tableGetDataWithHierarchy(target);
                        let dacName = tableData[index.row].ItemNum;
                        target = target.replace('-ZZZ', `-${dacName}`);
                        let objIdDataPath = ObjIDtoDbPath(target);
                        console.log('objIdDataPath =', objIdDataPath);
                        await DBwriteDocToPath(`${objIdDataPath.collection}/${objIdDataPath.document}`, writeData);
                    }
                    UserInput.tableCellEditing = null;
                }

                if (develop.isEditor) {
                    UserInput.tableCellEditing = editor_tableCellEditMode(UserInput.Target);
                } else {
                    let headerInfo = tableGetHeaderID(UserInput.ActiveObjID);
                    let customType = headerInfo.CustomType;
                    let index = tableGetCellIndex(cell);
                    if (customType[index.column]) { // 
                        UserInput.tableCellEditing = tableCellEditMode(cell);
                    }
                }
                // console.log('tableCellEditing =', UserInput.tableCellEditing);
            }
            break;
        case 'Dragging':
            {
                // ----- Highlight Selected Cells
                let artwork = [
                    {
                        key: 'background-color',
                        value: '#c6c6c6'
                    }
                ];
                if (isSummaryTable) {
                    // Remove Table Highlight
                    tableRemoveSelectHighlight(UserInput.ActiveObjID);
                    // 取得滑過的Index
                    getSelectedIndex(UserInput.ActiveObjID, UserInput.Event); // 230818 Event > RealEvent
                    // Highlight
                    tableHighlightEntireRow(UserInput.ActiveObjID, artwork);
                } else {
                    // Remove Table Highlight
                    tableRemoveSelectHighlight(UserInput.ActiveObjID);
                    // 取得滑過的Index
                    getSelectedIndex(UserInput.ActiveObjID, UserInput.Event); // 230818 Event > RealEvent
                    // Highlight
                    tableHighlightCell(UserInput.ActiveObjID, artwork);
                }
            }
            break;
        case 'LongPress+Dragging':
            {
                // ----- Move Rows
                let tableId = UserInput.ActiveObjID;
                let moveInd = UserInput[tableId].index;
                // 取得滑過的Index
                let newInd = UserInput.Event.target.closest('tr').sectionRowIndex; // 230818 Event > RealEvent
                let newSelInd = [];
                switch (UserInput.RealEvent.type) {
                    case 'mouseup':
                        // Move
                        let tbody = document.querySelector(`#${tableId} table[id] tbody`);
                        let allTr = tbody.querySelectorAll('tr');
                        for (let i = 0; i < moveInd.length; i++) {
                            let ind = moveInd[i];
                            tbody.insertBefore(allTr[ind], allTr[newInd]);
                            newSelInd.push(newInd + i);
                        }
                        UserInput[tableId].index = newSelInd;
                        resetItemNum(tableId);
                        tableRemoveSpan(tableId);
                        tableSetSpan(tableId);
                        break;
                    default:
                    // console.log('');
                }
            }
            break;
        case 'KeyDown+Mousedown':
            {
                let keyString = getControlKeyString(UserInput.Keyboard.event);
                // ----- Highlight Entire Row
                let artwork = [
                    {
                        key: 'background-color',
                        value: '#c6c6c6'
                    }
                ];
                switch (keyString) {
                    case 'XCXX': // ctrl
                        // 取得點選到的Index
                        UserInput[UserInput.ActiveObjID].selected = UserInput[UserInput.ActiveObjID].selected.concat(getSelectedIndex(UserInput.ActiveObjID, UserInput.Event, false));
                        break;
                    case 'XXXS': // shift
                        // Remove Table Highlight
                        tableRemoveSelectHighlight(UserInput.ActiveObjID);
                        // 找已選到的最左上角項目，並選擇 與新選到的項目 其之間的所有項目
                        let topLeft = UserInput.Event; // 初始化為最近選的
                        let minRow;
                        let minCol;
                        for (let i = 0; i < UserInput[UserInput.ActiveObjID].selected.length; i++) {
                            let cell = UserInput[UserInput.ActiveObjID].selected[i];
                            let rowInd = tableCellGetRowIndex(cell, false);
                            let colInd = null;
                            let classStr = cell.getAttribute('class');
                            let class_split = classStr.split(' ');
                            for (let i = 0; i < class_split.length; i++) {
                                if (class_split[i].includes('column-')) {
                                    colInd = parseInt(class_split[i].split('-')[1], 10);
                                }
                            }
                            // Initial
                            if (!minRow && !minCol) {
                                minRow = rowInd;
                                minCol = colInd;
                                topLeft = cell;
                            }
                            // 比對
                            if ((rowInd <= minRow) && (colInd <= minCol)) {
                                minRow = rowInd;
                                minCol = colInd
                                topLeft = cell;
                            }
                        }
                        UserInput.Target = topLeft;

                        getSelectedIndex(UserInput.ActiveObjID, UserInput.Event);
                        break;
                    default:
                    // console.log('');
                }
                // console.log('Selected =', UserInput[UserInput.ActiveObjID].selected);
                // Highlight
                tableHighlightCell(UserInput.ActiveObjID, artwork);
            }
            break;
        case 'KeyboardInput':
            let artwork = [
                {
                    key: 'background-color',
                    value: '#c6c6c6'
                }
            ];
            switch (UserInput.Keyboard.keyCode) {
                case 38: // ArrowUp
                    if (isSummaryTable) { // ----- Highlight 上一個 Row
                        // Remove Table Highlight
                        tableRemoveSelectHighlight(tableId);
                        let currentRow = UserInput[tableId].index[0];
                        let newRow = ((currentRow - 1) < 0) ? currentRow : (currentRow - 1);
                        UserInput[tableId].index = [newRow];
                        // Highlight
                        tableHighlightEntireRow(tableId, artwork);
                    }
                    break;
                case 40: // ArrowDown
                    if (isSummaryTable) { // ----- Highlight 下一個 Row
                        // Remove Table Highlight
                        tableRemoveSelectHighlight(tableId);
                        let currentRow = UserInput[tableId].index[0];
                        let tr = document.querySelectorAll(`#${tableId} table[id] tbody tr`);
                        let newRow = ((currentRow + 1) > (tr.length - 1)) ? currentRow : (currentRow + 1);
                        UserInput[tableId].index = [newRow];
                        // Highlight
                        tableHighlightEntireRow(tableId, artwork);
                    }
                    break;
                default:
                // console.log('');
            }


            break;
        default:
    }
}
// ----------
async function ui_button() {
    // console.log('UserInput.Status =', UserInput.Status);
    switch (UserInput.Status) {
        case 'Idle':
            break;
        case 'Mousedown':
            let btnGeneralFunction = checkButtonGeneralFunction(UserInput.ActiveObjID);
            // console.log('UserInput.ActiveObjID =', UserInput.ActiveObjID);
            // console.log('btnGeneralFunction =', btnGeneralFunction);
            switch (btnGeneralFunction) {
                case 'SaveAll': // SaveDirect 直接儲存
                    loadingOverlaySwitch(true);
                    let obj = getObjectFromLayoutData();
                    const popupId = obj._fromPopup;
                    if (popupId) { // 是Popup上的按鈕 > Return Value To Trigger Source
                        // console.log('是Popup上的Save按鈕');
                        let popup = document.querySelector(`#popupWindow-${popupId}`);
                        let popupType = popup.getAttribute('popupType');
                        switch (popupType) {
                            case 'None':
                            case 'summary':
                            case 'selectForReturn':
                            case 'pageDataEntry':
                            case 'customAction':
                                // 不存到RAM
                                break;
                            case 'detail': // 若有entry則為修改資料，若無entry為Create資料
                                {
                                    // ----- get Doc ID
                                    let popupEntry = popup.getAttribute('popupentry');
                                    UserInput.currentEntry = popupEntry; // for 'ObjIDtoDbPath' replace ZZZ
                                    // ----- get Popup Val
                                    Temporary.popupDetail = {}; // 暫存空間for共用'SaveDirect'只存這邊的資料到DB
                                    let popupVal = getPopupData(popupId, Temporary.popupDetail);
                                    // console.log('RAM =', structuredClone(Temporary.popupDetail));
                                    // ----- Save to Db
                                    let saveRes = await saveAllObjDataToDB('SaveDirect', { specificRamEntry: Temporary.popupDetail });
                                    Page.UserData = { ...Page.UserData, ...Temporary.popupDetail };
                                    delete Temporary.popupDetail;
                                    if (saveRes.success) await callSystemMessage('MSG_ERUSRDRW0001');
                                    // ----- trigger 'search' button
                                    // ----- 
                                    delete UserInput.currentEntry;
                                }
                                break;
                            default: // dataEntry
                                let popupEntry = popup.getAttribute('popupentry');
                                console.log('SaveAll:popupEntry =', popupEntry);
                                let popupVal = {};
                                try { // ----- Move To RAM
                                    UserInput.currentEntry = popupEntry; // for 'ObjIDtoDbPath' replace ZZZ
                                    popupVal = getPopupData(popupId, Page.UserData); // 250613改共用
                                    /*
                                    for (let i = 0; i < popupIdList.length; i++) {
                                        let objId = popupIdList[i];
                                        let objValue = getObjValueFromScreen(objId, { parentElement: popup });
                                        // console.log('thisObjValue =', thisObjValue);
                                        if (isValidValue(objValue)) {
                                            moveObjDataToRam(objId, objValue);
                                            // 
                                            let objIdDataPath = ObjIDtoDbPath(objId);
                                            let fields = objIdDataPath.field.split('-');
                                            putDataIntoEntry(popupVal, fields, objValue);
                                        }
                                    }
                                    */
                                    delete UserInput.currentEntry;
                                } catch (e) {
                                    if (develop.dev) {
                                        alert('Popup Data to RAM 失敗');
                                        logWithBG(' 看一下下面Error的原因，如果無法處理就問隔壁的 ', 'red');
                                        console.log(e);
                                    }
                                }
                                popupVal._popupEntry = popupEntry; // 紀錄Popup Entry for tableSetData
                                { // ----- Set Value to Trigger Source
                                    // console.log('popupVal =', popupVal);
                                    let trigSrcInfo = popup.getAttribute('trigSrcInfo');
                                    trigSrcInfo = JSON.parse(trigSrcInfo);
                                    let mainActiveObjId = trigSrcInfo.triggerSrc;
                                    let obj = PLgetObjectByObjID(mainActiveObjId);
                                    switch (obj.widgetType) {
                                        case 'ST-Button':
                                            // 找Table
                                            let tableId = getTableBelowTitle(mainActiveObjId);
                                            // setVal
                                            let entrySplit = popupVal._popupEntry.split('@');
                                            popupVal._rowId = entrySplit[entrySplit.length - 1]; // 此entry是在按下ST-Btn時產生，要在這直接指定回Table
                                            tableSetDataWithHierarchy(tableId, [popupVal]);
                                            tableReadMode(tableId);
                                            tableSetSpan(tableId);
                                            tableResize(tableId);
                                            break;
                                        case 'Table': // Table彈出的為編輯詳細資料 > 要更新Row內容
                                            {
                                                let entrySplit = popupVal._popupEntry.split('@');
                                                let rowId = entrySplit[entrySplit.length - 1];
                                                let tableData = tableGetDataWithHierarchy(mainActiveObjId);
                                                // 找是哪個Row Pop出來編輯的
                                                let rowInd;
                                                for (let i = 0; i < tableData.length; i++) {
                                                    if (tableData[i]._rowId == rowId) {
                                                        rowInd = i;
                                                    }
                                                }
                                                if (isValidValue(rowInd)) {
                                                    tableReplaceRowData(mainActiveObjId, rowInd, popupVal);
                                                    tableReadMode(mainActiveObjId);
                                                    tableSetSpan(mainActiveObjId);
                                                    tableResize(mainActiveObjId);
                                                }
                                            }
                                            break;
                                        case 'Form Field':
                                            let ele = document.getElementById(mainActiveObjId);
                                            ele.setAttribute('this_data', JSON.stringify(popupVal));
                                            break;
                                        default:
                                    }
                                }
                        }
                    } else {
                        await SaveDirect();
                    }
                    loadingOverlaySwitch(false);
                    break;
                case 'SaveAsDraft': // 未完暫存:暫時跟直接儲存相同動作
                    loadingOverlaySwitch(true);
                    await saveAsDraft();
                    loadingOverlaySwitch(false);
                    break;
                case 'SaveForReview':
                    loadingOverlaySwitch(true);
                    await saveForReview();
                    loadingOverlaySwitch(false);
                    break;
                case 'Review':
                case 'Approve':
                    await reviewAction();
                    break;
                case 'ConditionalSearching':
                    await summarySearch(UserInput.ActiveObjID);
                    break;
                case 'tableFilter':
                    break;
                case 'InsertItemFromSummary': // returnSelectedItemFromSummary
                    await sumSelBackToOpener(UserInput.ActiveObjID);
                    break;
                case 'CopyAndAddNew':
                    let href = window.location.href;
                    console.log('copyAndAddNew :', href);
                    setWindowAction(href, 'copyAndAdd');
                    setEntryDoc(Page.entryDoc);
                    window.open(href);
                    break;
                case 'BackToSummaryPage': // 從詳細資料頁返回總表，並套用原先User選擇的Filter
                    break;
                case 'PreviewSubmissionForm': // 送出前的表單檢視
                    {
                        await delayMs(500);
                        let popupId;
                        const a = UserInput.Target.closest('a');
                        const href = a.getAttribute('href');
                        if (href && href != '') {
                            // 已連結指定Popup
                            popupId = '64241'; // -#-先寫死，之後改Parse
                        } else {
                            popupId = '2528';
                            await triggerPopup(popupId);
                        }
                        // 有資料的Component : Form、Table
                        let data = [];
                        let allFormField = getAllObjects(Page.pageLayout.data, 'Form Field');
                        for (const field of allFormField) {
                            if (field._fromPopup) continue;
                            let id = field.id;
                            if (!isValidId(id)) continue;
                            let element = document.getElementById(id);
                            let isHidden = (element.offsetParent === null);
                            // console.log('isHidden =', isHidden);
                            if (isHidden) continue;
                            let objVal = getObjValueFromScreen(id);
                            if (!isValidValue(objVal) || objVal == '') continue;
                            if (isObject(objVal) && objVal.value == '') continue;

                            if (Array.isArray(objVal)) {
                            } else {
                                objVal = [objVal];
                            }
                            // console.log('objVal =', objVal);

                            let displayArr = [];
                            for (const val of objVal) {
                                if (isObject(val)) {
                                    displayArr.push(val.text);
                                } else {
                                    displayArr.push(val);
                                }
                            }
                            const display = displayArr.join(' , ');
                            // console.log('display =', display);

                            let label = getFieldLabel(id);
                            if (!display || display.length == 0 || !label) continue;
                            data.push({ label: label, value: display });
                        }
                        // Append to 畫面
                        renderPairs(data);

                        let allTable = getAllObjects(Page.pageLayout.data, 'Table');
                        for (const table of allTable) {
                            if (table._fromPopup) continue;
                            let id = table.id;
                            if (!isValidId(id)) continue;
                            let objVal = getObjValueFromScreen(id);
                            // console.log(id, 'data =', objVal);
                            if (!objVal || objVal.length == 0) continue;
                            // Append to 畫面
                            const tableEle = document.querySelector(`#${id}[objectType="Table"]`).cloneNode(true);
                            const root = document.querySelector(`#COPSYS_Popup-Popup-${popupId}-${popupId}_text span`);
                            root.appendChild(tableEle);
                        }

                        function renderPairs(pairs) {
                            const root = document.querySelector(`#COPSYS_Popup-Popup-${popupId}-${popupId}_text span`);
                            const table = document.createElement('table');
                            table.className = 'kv';

                            // === header ===
                            const thead = document.createElement('thead');
                            const headRow = document.createElement('tr');

                            const thLabel = document.createElement('th');
                            thLabel.textContent = '欄位名稱';

                            const thValue = document.createElement('th');
                            thValue.textContent = '值';

                            headRow.append(thLabel, thValue);
                            thead.appendChild(headRow);

                            // === body ===
                            const tbody = document.createElement('tbody');
                            for (const { label, value } of pairs) {
                                const tr = document.createElement('tr');

                                const tdLabel = document.createElement('td');
                                tdLabel.className = 'label';
                                tdLabel.textContent = label;

                                const tdValue = document.createElement('td');
                                tdValue.className = 'value';
                                tdValue.textContent = value;

                                tr.append(tdLabel, tdValue);
                                tbody.appendChild(tr);
                            }

                            table.append(thead, tbody);
                            root.replaceChildren(table); // 取代舊內容
                        }
                    }
                    break;
                case 'QueryCurrentPageDocument': // 查詢目前頁面對應的文件資料
                    {
                        let condFields = [];
                        let objIdList = getObjIdListPL(Page.pageLayout.data);
                        for (const objId of objIdList) {
                            if (getRamDicValue(objId, 'FieldGeneralFunction.value') == 'QueryDocumentsByThisField') {
                                condFields.push(objId);
                            }
                        }
                        let condList = [];
                        let objDataPath; // 所有Path必須一樣
                        for (const objId of condFields) {
                            let objVal = getObjValueFromScreen(objId);
                            if (objVal) {
                                objDataPath = ObjIDtoDbPath(objId);
                                condList.push({
                                    key: objDataPath.field,
                                    operator: '==',
                                    value: objVal,
                                });
                            }
                        }
                        // console.log('condList =', condList);
                        let resultList = await dbQueryDocument(Db, objDataPath.collection, condList);
                        // console.log('resultList =', resultList);
                        if (resultList.length == 1) {
                            Page.entryDoc = resultList[0]._docId;
                            // 畫面所有欄位重讀
                            for (const objId of objIdList) {
                                await getObjDataFromDBtoRAM(objId, Page.UserData);
                                await setObjDataFromRAMtoScreen(objId, Page.UserData);
                            }
                        } else {
                            // err msg
                            alert('無 or 多個 符合條件的文件');
                        }
                    }
                    break;
                case 'windowClose':
                    window.close();
                    break;
                case 'deleteCurrentDoc':
                    // -#- 需再加權限
                    { // 刪除後的畫面處理
                        // 導航到總表頁
                        // 畫面反白不給按
                    }
                    break;
                default: // -#- 待刪
                    let objDictionary;
                    { // 若是'暫存'
                        let objId = UserInput.ActiveObjID;
                        objDictionary = Page.objIDs[objId].dictionary;
                        if (objId.includes('buttonSaveAll') || (objDictionary && objDictionary.ButtonGeneralFunction && objDictionary.ButtonGeneralFunction.value == 'SaveAll')) {
                            await saveAsDraft();
                        }
                    }
                    { // 若是總表上的'搜尋'
                        let objId = UserInput.ActiveObjID;
                        if (objId.includes('buttonConditionalSearching') || (objDictionary && objDictionary.ButtonGeneralFunction && objDictionary.ButtonGeneralFunction.value == 'ConditionalSearching')) {
                            // console.log('總表搜尋 Page.specific =', Page.specific);
                            switch (Page.specific) {
                                case 'SummaryPage':
                                case 'EditableSummaryPage':
                                    await summarySearch(objId);
                                    break;
                                default:
                                // console.log('');
                            }
                        }
                    }
            }
            break;
        case 'DoubleClick':
            break;
        case 'Dragging':
            break;
        case 'ctmClicked':
            break;
        default:
    }
    function checkButtonGeneralFunction(objId) {
        let generalFunction = null;
        // ----- 看字典有沒有定義
        let dic = Page.objIDs[objId].dictionary;
        if (dic && dic.ButtonGeneralFunction) {
            generalFunction = dic.ButtonGeneralFunction.value;
        }
        if (!generalFunction) { // (A2O) ----- 直接看ID有沒有特殊字
            if (objId.includes('buttonSaveAll')) {
                generalFunction = 'SaveAll';
            } else if (objId.includes('buttonSaveAndSubmitForReview')) {
                generalFunction = 'SaveForReview';
            } else if (objId.includes('buttonConditionalSearching')) {
                generalFunction = 'ConditionalSearching';
            }
        }
        { // ----- -#- 重複確認狀態
            switch (generalFunction) {
                case 'summarySearch': // 確認Page.specific
                    switch (Page.specific) {
                        case 'SummaryPage':
                        case 'EditableSummaryPage':
                            break;
                        default:
                            // 目前頁面不是總表 > 重置按鈕功能
                            generalFunction = null;
                    }
                    break;
                case 'review': // 確認這份文件在待審核狀態
                    if (true) {
                    } else {
                        generalFunction = null;
                    }
                    break;
                case 'approve': // 確認這份文件在待核准狀態
                    if (true) {
                    } else {
                        generalFunction = null;
                    }
                    break;
                default:
            }
        }
        return generalFunction;
    }

    function getFieldLabel(objId) {
        let label = document.querySelector(`#${objId}[objectType="Form Field"] label.elementor-field-label`);
        // let label = document.querySelector(`#${objId} label.elementor-field-label`); // TF35
        if (label)
            return label.textContent.trim();
        else
            return null;
    }
}
async function ui_sectionTitleButton() {
    switch (UserInput.Status) {
        case 'Idle':
            break;
        case 'Mousedown':
            let titleBtnID = UserInput.ActiveObjID;
            // console.log('titleBtnID =', titleBtnID);
            let nodeName = UserInput.Target.nodeName;
            let iconNode;
            // 若點到<a>，找<i>
            if (nodeName != 'I') {
                iconNode = UserInput.Target.getElementsByTagName('i')[0];
            } else {
                iconNode = UserInput.Target;
            }
            let icon = iconNode.getAttribute('class');

            switch (icon) {
                case 'fas fa-plus': // Table Add New Row / 總表>按右鍵"plus"
                    {
                        let tableId = getTableBelowTitle(UserInput.Target);
                        // console.log('tableId =', tableId);
                        let table = document.getElementById(tableId);
                        let isSummaryTable = table.classList.contains('summaryResultDisplay') || (table.getAttribute('lf-type') == 'summaryTable'); // lf-type : A2O
                        if (isSummaryTable) {
                            let title = UserInput.Target.closest('div[data-widget_type="title-button.default"]');
                            let allI = title.querySelectorAll('.p_contex_menu i');
                            // console.log('allI =', allI);
                            for (let i = 0; i < allI.length; i++) {
                                if (allI[i].className == icon) {
                                    let a = allI[i].closest('a');
                                    const href = a.href;
                                    const popupId = decodeHrefPopupId(href);
                                    if (popupId) {
                                        await triggerPopup(popupId);
                                    } else {
                                        a.click();
                                    }
                                    break;
                                }
                            }
                        } else {
                            tableAddRow(tableId);
                            tableResize(tableId);
                        }
                    }
                    break;
                case 'fas fa-history': // Revision History Popup
                    {
                        let object = getElementWithId(UserInput.Target);
                        let elePath = object.getAttribute('elePath');
                        if (elePath) {
                            elePath = JSON.parse(elePath);
                        } else {
                            break;
                        }
                        let columnId = object.getAttribute('inColumn');
                        let column = PLgetObjectByObjID(columnId, 'column');
                        // Get All Object ID in this Section(Column)
                        let foundList = getAllObjects(column.elements, 'widget');
                        // Get All Coll-Doc
                        let allCD = [];
                        for (let i = 0; i < foundList.length; i++) {
                            let item = foundList[i]
                            if (isValidId(item.id)) {
                                let objIdDataPath = ObjIDtoDbPath(item.id);
                                let ramPath = `${objIdDataPath.collection}/${objIdDataPath.document}`;
                                uniquePush(allCD, ramPath);
                            }
                        }
                        console.log('allCD =', allCD);
                        let allVer = [];
                        // 取得所有RH Path
                        let tempPath = []; // 用來讀儲存時間 & 儲存人員
                        for (let i = 0; i < allCD.length; i++) {
                            let docNames = await DBgetDocListOfCollection(`${allCD[i]}/RevisionHistory`);
                            for (let j = 0; j < docNames.length; j++) {
                                if (!allVer.includes(docNames[j])) {
                                    tempPath.push(`${allCD[i]}/RevisionHistory/${docNames[j]}`);
                                }
                            }
                            uniquePush(allVer, docNames);
                        }
                        console.log('tempPath =', tempPath);
                        // Read RH List
                        let rhData = {};
                        await promiseAll(readRh, tempPath);
                        console.log('rhData =', rhData);
                        // Display on Table
                        let tableData = [];
                        for (let i = 0; i < tempPath.length; i++) {
                            let path = tempPath[i];
                            let data = rhData[path];
                            let verCode = path.split('/').pop();
                            let temp = {
                                ItemNum: verCode,
                                Date: '',
                                Personnel: data.autoSaveEditor,
                                VersionNumber: data.autoSaveVerCode
                            };
                            let timeData = data.autoSaveSaveDateTime;
                            if (timeData) {
                                let timeStr = timestampSecToFormat(timeData.seconds, 'yyyy-MM-dd hh:mm:ss');
                                temp.Date = timeStr;
                            }
                            tableData.push(temp);
                        }
                        let rhTableId = 'COPSYS_Popup-Popup-RevisionHistory-RevisionHistory_tableRevisionHistoryList';
                        tableClearData(rhTableId);
                        tableSetDataWithHierarchy(rhTableId, tableData);
                        tableResize(rhTableId);
                        async function readRh(path) {
                            rhData[path] = await DBreadDocFromPath(path);
                        }
                    }
                    break;
                case 'fas fa-filter': // 總表搜尋
                    await summarySearch(titleBtnID);
                    break;

                // ----- Show / Hide
                case 'fas fa-chevron-down': // Click to Show
                    sectionShowHide('Show');
                    iconNode.setAttribute('class', 'fas fa-chevron-up');
                    break;
                case 'fas fa-chevron-up': // Click to Hide
                    sectionShowHide('Hide');
                    iconNode.setAttribute('class', 'fas fa-chevron-down');
                    break;
                case 'fas fa-chevron-right': // Click to Show
                    sectionShowHideLeft('Show');
                    iconNode.setAttribute('class', 'fas fa-chevron-left');
                    break;
                case 'fas fa-chevron-left': // Click to Hide
                    sectionShowHideLeft('Hide');
                    iconNode.setAttribute('class', 'fas fa-chevron-right');
                    break;

                // ----- 待確認
                case 'fas fa-file-import': // Import Popup
                    let closestObj = plGetClosestObj(titleBtnID, 'Table');
                    // console.log('closestObj =', closestObj);
                    let tableId = closestObj.id;
                    // console.log('tableId =', tableId);
                    Temporary.currImportTable = tableId;
                    let res = tableGetHeaderID(tableId);
                    let text = res['text'];
                    let headerId = res['colKeys'];
                    let tableData = [];
                    for (let i = 0; i < text.length; i++) {
                        if (headerId[i] != null && !headerId[i].toLowerCase().includes('itemnum')) {
                            let temp = {
                                ItemNum: headerId[i],
                                targetField: text[i]
                            };
                            tableData.push(temp);
                        }
                    }
                    targetTableId = 'COPSYS_Popup-Popup-dataImport-dataImport_tableTargetField';
                    tableClearData(targetTableId);
                    tableSetDataWithHierarchy(targetTableId, tableData);
                    tableReadMode(targetTableId);
                    tableResize(targetTableId);
                    break;
                case 'fas fa-table': // 開啟試算表 (New Page)
                    /*
                    // 記錄存的人
                    // Popup曾經試算過的紀錄
                    // Spreadsheet Doc Name
                    let spreadsheetDocEx = {
                        authorId: '',
                        pageId: '',
                        srcTableId: '',
                        createDate: '',
                        title: '',
                        status: '',
                        lastModified: '',
                        lastModifiedDate: '',
                        // Data
                    };
                    let srcTableId = plGetClosestObj(titleBtnID, 'Table');
                    srcTableId = srcTableId.id;
                    console.log('srcTableId =', srcTableId);
                    // 搜索條件組合成搜索指令
                    let searchConditionList = [
                        {
                            key: 'authorId',
                            value: User.currUserID,
                        }, {
                            key: 'pageId',
                            value: Page.pageID,
                        }, {
                            key: 'srcTableId',
                            value: srcTableId,
                        }
                    ];
                    let dbRef = await Db.firestore().collection('Spreadsheet');
                    searchConditionList.reverse();
                    dbRef = await dbQuery(dbRef, searchConditionList);

                    await dbRef.get().then((snapshot) => {
                        let tableData = [];

                        for (let docIndex = 0; docIndex < snapshot.docs.length; docIndex++) {
                            let doc = snapshot.docs[docIndex];
                            let docData = doc.data();
                            docData.ItemNum = doc.id;
                            docData.select = false;
                            tableData.push(docData);
                            // console.log('doc ID =', doc.id);
                        }
                        let resultTableId = 'COPSYS_Spreadsheet-ZZZ_tableSelectDoc';
                        tableClearData(resultTableId);
                        tableSetDataWithHierarchy(resultTableId, tableData);
                        tableEditMode(resultTableId);
                        tableSetSpan(resultTableId);
                        tableResize(resultTableId);
                        // SS 31733
                    }).catch((e) => {
                        console.log("e=", e);
                    });

                    async function dbQuery(dbRef, condList) {
                        let res;
                        if (condList.length) {
                            let cond = condList.pop();
                            if (typeof cond["value"] === "undefined") {
                                res = await dbQuery(dbRef, condList); //call next
                            } else {
                                if (Boolean(cond["value"])) {
                                    //build condition and call next
                                    let nextRef = await dbRef.where(cond["key"], "==", cond["value"]);
                                    res = await dbQuery(nextRef, condList);
                                } else {
                                    res = await dbQuery(dbRef, condList); //call next
                                }
                            }
                        } else {
                            res = dbRef;
                        }
                        return res;
                    }
                    */
                    break;
                case 'fas fa-sync-alt': // 讀取、顯示該Row ID的資料
                    { // customType為代入(bringin)者
                        // --- 找下面的Table
                        let tableId = getTableBelowTitle(UserInput.Target);
                        // console.log('tableId =', tableId);
                        // --- 找ID
                        // ID index
                        let idInd = -1;
                        let idKeyName = null;
                        let tableData = tableGetDataWithHierarchy(tableId);
                        for (let i = 0; i < tableData.length; i++) {
                            let row = tableData[i];
                            let keys = Object.keys(row);
                            for (let j = 0; j < keys.length; j++) {
                                if (isValidId(row[keys[j]])) {
                                    idInd = j;
                                    idKeyName = keys[j];
                                    break;
                                }
                            }
                            if (idInd >= 0) {
                                break;
                            }
                        }
                        // console.log('idInd =', idInd);
                        // console.log('idKeyName =', idKeyName);
                        // --- 找須代入者
                        let headerInfo = tableGetHeaderID(tableId);
                        let headerId = headerInfo.colKeys;
                        let customType = headerInfo.CustomType;
                        let bringInInfo = [];
                        for (let i = 0; i < customType.length; i++) {
                            if (customType[i] == 'bringin') {
                                let fullObjID = headerId[i].split('_');
                                // let prefix = fullObjID[0];
                                let cdPathStr = fullObjID[1];
                                let fieldFullPath = fullObjID[2];
                                let cdPathSplit = cdPathStr.split('-');
                                let cdPath = cdPathSplit.join('/');

                                let objIdDataPath = ObjIDtoDbPath(headerId[i]); // 要讀的路徑
                                // 若裡面有ZZZ則替換成這個Row的ID
                                bringInInfo.push(
                                    {
                                        cdPath: cdPath,
                                        fieldPathArr: fieldFullPath.split('-'),
                                        index: i,
                                    }
                                );
                            }
                        }
                        // console.log('bringInInfo =', bringInInfo);
                        // --- 讀取、代入
                        for (let i = 0; i < tableData.length; i++) {
                            let id = tableData[i][idKeyName];
                            let tableRowData = {};
                            for (let j = 0; j < bringInInfo.length; j++) {
                                let readCd = bringInInfo[j].cdPath;
                                if (readCd.includes('/ZZZ')) {
                                    readCd = readCd.replace('/ZZZ', `/${id}`);
                                }
                                // console.log('readCd =', readCd);
                                let readData = await DBreadDocFromPath(`${readCd}`);
                                // console.log('readData =', readData);
                                // get data from entry
                                let data = readData;
                                let fields = bringInInfo[j].fieldPathArr;
                                for (let i = 0; i < fields.length; i++) {
                                    let field = fields[i];
                                    if (Object.keys(data).length) {
                                        // ----------------------
                                        if (field in data) {
                                            // if (data[field] != null && data[field] != undefined) {
                                            if (isValidValue(data[field])) {
                                                data = data[field];
                                            } else {
                                                // data = {};
                                                data = null;
                                            }
                                        } else {
                                            return null;
                                        }
                                        // ----------------------
                                    } else {
                                        return null;
                                    }
                                }
                                putDataIntoEntry(tableRowData, fields, data);
                            }
                            // console.log('tableRowData =', tableRowData);
                            tableSetCellData(tableId, i, tableRowData);
                        }
                        tableResize(tableId);
                    }
                    break;

                // ----- Obsolete
                case 'fas fa-pencil-alt':
                    // tableId = getTableBelowTitle(titleBtnID);
                    // tableResize(tableId);
                    break;
                default:
            }
            break;
        case 'DoubleClick':
            break;
        case 'Dragging':
            break;
        case 'ctmClicked':
            break;
        default:
        // console.log('');
    }
    function sectionShowHide(action) {
        let target = UserInput.Target;
        // console.log('target =', target);
        let column = target.closest('div[data-element_type="column"]');
        // console.log('column =', column);
        let title = target.closest('div[objectType="title-button"]');
        switch (action) {
            // column > widget-wrap > element
            case 'Hide':
                jQuery(column).children().children().hide();
                jQuery(title).show();
                break;
            case 'Show':
                jQuery(column).children().children().show();
                jQuery(column).resize();
                break;
            default:
            // Other action
        }
    }
    function sectionShowHideLeft(action) {
        let target = UserInput.Target;
        // console.log('target =', target);
        let column = target.closest('div[data-element_type="column"]');
        let section = target.closest('section[data-element_type="section"]');
        let allCol = section.querySelectorAll('.elementor-container>div[data-element_type="column"]');
        // console.log('allCol =', allCol);
        let title = target.closest('div[objectType="title-button"]');

        let secWidth = section.offsetWidth;
        let percentage36px = (36 / secWidth) * 100; // 36px佔幾% ?
        percentage36px += 2;

        switch (action) {
            case 'Hide':
                // --- 設定向左隱藏
                column.style['width'] = '36px';
                column.setAttribute('customLeftHide', true);
                title.querySelector('.p_sectionTitle_holder').style['background'] = 'transparent';
                title.querySelector('.p_sectionTitle_text').style['display'] = 'none';
                // 其他ST Button > display: none
                let buttons = title.querySelectorAll('.p_sectionTitle_button');
                for (let i = 0; i < buttons.length; i++) {
                    let buttonId = buttons[i].getAttribute('id');
                    if (!buttonId.includes('fasfachevronleft')) {
                        buttons[i].style['display'] = 'none';
                    }
                }

                // --- Column內容Scroll
                column.style['overflow-x'] = 'auto';
                // --- 同Section其他Column資訊
                let oriColInfo = []; // 紀錄每個Column資訊
                let allWidth = 0;
                let hideColCnt = 0;
                for (let i = 0; i < allCol.length; i++) {
                    if (allCol[i].getAttribute('customLeftHide') == 'true') { // 不是要縮小的Column
                        hideColCnt += 1;
                    } else {
                        let col = {};
                        col.ele = allCol[i];
                        col.id = allCol[i].getAttribute('data-id');
                        col.width = allCol[i].offsetWidth;
                        allWidth += col.width;
                        oriColInfo.push(col);
                    }
                }
                // --- 計算&設定寬度
                for (let i = 0; i < oriColInfo.length; i++) {
                    let col = oriColInfo[i];
                    let ratio = col.width / allWidth; // 這個Column比例為？
                    // 減少掉的px依比例分配給有顯示的Column
                    let width = (100 - (percentage36px * hideColCnt)) * ratio;
                    col.ele.style['width'] = width + '%';
                    // console.log('width Str =', width + '%');
                }
                break;
            case 'Show':
                for (let i = 0; i < allCol.length; i++) {
                    column.setAttribute('customLeftHide', false);
                    if (allCol[i].getAttribute('customLeftHide') == 'true') { // 不是要縮小的Column
                    } else {
                        allCol[i].style.width = '';
                    }
                }
                { // Hidden Object
                    title.querySelector('.p_sectionTitle_holder').style['background'] = '';
                    title.querySelector('.p_sectionTitle_text').style['display'] = '';
                    // 其他ST Button > display
                    let buttons = title.querySelectorAll('.p_sectionTitle_button');
                    for (let i = 0; i < buttons.length; i++) {
                        buttons[i].style['display'] = '';
                    }
                }

                // --- Column內容Scroll
                column.style['overflow-x'] = '';
                {
                    // --- 同Section其他Column資訊
                    let oriColInfo = []; // 紀錄每個Column資訊
                    let allWidth = 0;
                    let hideColCnt = 0;
                    for (let i = 0; i < allCol.length; i++) {
                        if (allCol[i].getAttribute('customLeftHide') == 'true') { // 不是要縮小的Column
                            hideColCnt += 1;
                        } else {
                            let col = {};
                            col.ele = allCol[i];
                            col.id = allCol[i].getAttribute('data-id');
                            col.width = allCol[i].offsetWidth;
                            allWidth += col.width;
                            oriColInfo.push(col);
                        }
                    }
                    // --- 計算&設定寬度
                    for (let i = 0; i < oriColInfo.length; i++) {
                        let col = oriColInfo[i];
                        let ratio = col.width / allWidth; // 這個Column比例為？
                        // 減少掉的px依比例分配給有顯示的Column
                        let width = (100 - (percentage36px * hideColCnt)) * ratio;
                        col.ele.style['width'] = width + '%';
                        // console.log('width Str =', width + '%');
                    }
                }
                break;
            default:
        }
        jQuery('body').resize();
    }
}
// ---------- Form
async function ui_form_selectPopup() {
    switch (UserInput.Status) {
        case 'Idle':
            break;
        case 'Mousedown':
            // console.log('selectPopupProcess');
            UserInput.mainActiveObjId = UserInput.ActiveObjID; // for return Data時知道要放在哪裡 (因為UserInput.ActiveObjID在操作過程中會被改變)

            let objId = UserInput.ActiveObjID;
            let linkFunction; // 這連結是什麼用途
            let popupId;
            let generalFunction;
            { // ---------- Check Link Type
                // ----- 取得DOM element
                let obj = document.getElementById(objId);
                // console.log('obj =', obj);

                // ----- 取得href
                let a = obj.querySelector('a');
                let href = a.getAttribute('href');

                // ----- 取得Layout Info
                // let ele = PLgetObjectByObjID(UserInput.ActiveObjID, 'Form Field');
                let ele = getObjectFromLayoutData();
                console.log('ele =', ele);

                // ----- 取得Layout flag
                // let plLinkType = obj.getAttribute('lf-linktype'); // attr Obsolete
                // let plPopupType = obj.getAttribute('lf-popuptype'); // attr Obsolete
                let plLinkType = getDataFromEntry(ele, 'settings.link.linkType');
                let plPopupType = getDataFromEntry(ele, 'settings.link.pageType');
                generalFunction = getRamDicValue(objId, 'FieldGeneralFunction.value');
                if (generalFunction == 'id') {
                    // 若欄位是ID欄位 > 按鈕為Get PN用
                    linkFunction = 'getPartNumber';
                } else if (generalFunction == 'documentNumber') {
                    linkFunction = 'getDocumentNumber';
                } else if (generalFunction && generalFunction != '') {
                    linkFunction = 'generalFunction';
                } else if (false) { // 呼叫指定function (在SM設定 or 直接Layout指定)
                    linkFunction = 'callFunction';
                } else if (false) { // 直接為一個檔案 : 用對應Tool打開該檔案
                    linkFunction = 'file';
                } else if (plLinkType == 'url') {
                    linkFunction = 'hyperlink';
                    popupId = ele.settings.link.pageId;
                    if (plPopupType == 'summaryToSelect') {
                        linkFunction = 'popupPageSummary';
                    }
                } else if (plLinkType == 'popupTemplate' ||
                    (href && href.includes('action%3Aaction%3Dpopup'))) { // A2O，應統一用plLinkType判斷
                    linkFunction = 'popupTemplate';
                } else {
                    linkFunction = 'hyperlink';
                }
                console.log('linkFunction =', linkFunction, ', popupId =', popupId);
            }
            // ---------- 依據不同Link Type動作
            switch (linkFunction) {
                case 'hyperlink': // OK
                    // 另一頁面 : 設定Entry Doc相同
                    setEntryDoc(Page.entryDoc);
                    // -#- input上要顯示什麼??
                    break;
                case 'getPartNumber': // -#- A2O // OK
                    let oldVal = getObjValueFromScreen(objId, { currentTarget: UserInput.Target });
                    // console.log('oldVal =', oldVal);
                    if (!oldVal || oldVal.toLowerCase().startsWith('temp_')) {
                        // 無料號 或 為暫時料號 > 取得料號
                        let res = await numberGenerator();
                        if (res == 'insufficientConditions') {
                            // 取得ID的條件不足 (可能有分類碼/特性碼未填)
                            await delayMs(500);
                            closePopup();
                            await callSystemMessage('MSG_GEUSRREQ0002'); // 有欄位未填，無法取得ID
                        } else { // 成功取得料號 > 啟動新舊料號流程
                            await partNumberUpdateProcess(res);
                        }
                    } else {
                        await callSystemMessage('MSG_GEUSRPRO0001'); // 已有料號，請勿重複取得
                    }
                    break;
                case 'getDocumentNumber': // -#- A2O // OK
                    {
                        let oldVal = getObjValueFromScreen(objId, { currentTarget: UserInput.Target });
                        if (!oldVal) { // 無編號 > 取得編號
                            let res = await numberGeneratorDocument();
                        }
                    }
                    break;
                case 'popupPageSummary': // OK
                    // -#- 要把Pop的Page隱藏Nav、用小視窗Pop? (現在這樣會在另一Tab，可能不直觀?)
                    // ----- 設定PageAction
                    setWindowAction(popupId, 'select');
                    // ----- Query DB (通用Initial已做)
                    // ----- Summary Page裡面要Return Selected Data的那顆的Button已Add onclick event
                    // ----- Set Value to Object(已在那顆Button的Activity Callback)
                    break;
                case 'popupTemplate': // 已在elementor/popup/show處理
                    break;
                case 'generalFunction':
                    await selectPopupGeneralFunction(generalFunction);
                    break;
                default:
            }
            break;
        case 'DoubleClick':
            break;
        case 'Dragging':
            break;
        case 'ctmClicked':
            break;
        default:
    }
}
async function selectPopupGeneralFunction(gFunction) {
    let objId = UserInput.ActiveObjID;
    switch (gFunction) {
        case 'id': // getPartNumber
            {
                let oldVal = getObjValueFromScreen(objId, { currentTarget: UserInput.Target });
                // console.log('oldVal =', oldVal);
                if (!oldVal || oldVal.toLowerCase().startsWith('temp_')) {
                    // 無料號 或 為暫時料號 > 取得料號
                    let res = await numberGenerator();
                    if (res == 'insufficientConditions') {
                        // 取得ID的條件不足 (可能有分類碼/特性碼未填)
                        await delayMs(500);
                        closePopup();
                        await callSystemMessage('MSG_GEUSRREQ0002'); // 有欄位未填，無法取得ID
                    } else { // 成功取得料號 > 啟動新舊料號流程
                        await partNumberUpdateProcess(res);
                    }
                } else {
                    await callSystemMessage('MSG_GEUSRPRO0001'); // 已有料號，請勿重複取得
                }
            }
            break;
        case 'documentNumber': // getDocumentNumber
            {
                let oldVal = getObjValueFromScreen(objId, { currentTarget: UserInput.Target });
                if (!oldVal) { // 無編號 > 取得編號
                    let res = await numberGeneratorDocument();
                }
            }
            break;
        case 'checkValueExistInDB':
            {
                const rect = UserInput.Target.getBoundingClientRect();
                // 提示顯示按鈕下方
                const pos = { x: rect.left, y: rect.bottom };
                // 從字典取得Source
                let srcObjId = getRamDicValue(objId, 'DataSource');
                // 檢查欄位值存不存在
                let objVal = getObjValueFromScreen(objId);
                if (objVal) {
                    let objDataPath = ObjIDtoDbPath(srcObjId);
                    let condList = [{
                        key: objDataPath.field,
                        operator: '==',
                        value: objVal,
                    }];
                    let resultList = await dbQueryDocument(Db, objDataPath.collection, condList);
                    console.log('resultList =', resultList);
                    if (resultList.length > 0) {
                        // 顯示檢查OK
                        displaySnackbar(pos, '檢查OK');
                    } else {
                        // 顯示檢查不通過
                        displaySnackbar(pos, '檢查不通過');
                    }
                } else {
                    displaySnackbar(pos, '請輸入文字');
                }
            }
            break;
        default:
    }
}
// 
function getTableBelowTitle(title) {
    let titleEle;
    if (typeof title == 'string' && isValidId(title)) { // input is objectId
        titleEle = document.querySelector(`#${title}`);
    } else {
        titleEle = title; // input is event target
    }
    let closestColumn = titleEle.closest('div[data-element_type="column"]');
    let table = closestColumn.querySelector('table[id]');
    let firstTableID = table.closest(`[id^="${System.IdPrefix}_"]`).id;
    // console.log('firstTableID =', firstTableID);
    return firstTableID;
}
async function partNumberUpdateProcess(newPN) {
    /*
    Page.entryDoc改為新料號(session)
    舊料號資料加上Field:_newPartNumber
    新資料加上Field : _oldPartNumber , _oldPartNumberObsoleteDate
    >>> 按下儲存後
    舊料號資料存到Collection : oldPartNumberData
    刪除舊料號Document
    */
    let oldPN = Page.entryDoc;
    // ----- Page.entryDoc改為新料號(session)
    sessionStorage.setItem('entryDoc', newPN);
    Page.entryDoc = newPN;
    // ----- 
    let keys = Object.keys(Page.UserData);
    for (let i = 0; i < keys.length; i++) {
        let key = keys[i];
        if (key.includes(oldPN)) {
            let newKey = key.replaceAll(oldPN, newPN);
            // ----- 複製舊料號資料
            Page.UserData[newKey] = structuredClone(Page.UserData[key]);

            // ----- 新資料加上Field : _oldPartNumber , _oldPartNumberObsoleteDate
            Page.UserData[newKey]._oldPartNumber = oldPN;
            Page.UserData[newKey]._oldPartNumberObsoleteDate = Date.now();

            // ----- 舊料號資料加上Field:_newPartNumber
            Page.UserData[key]._newPartNumber = newPN;
        }
    }
}
async function getNamingRuleTree(selectPath) { // 讀第n階
    selectPath = [] // -#- input
    let namingRule = 'FunctionObj'; // -#- input


    let n = selectPath.length;

    let step = 0;
    // 若要讀第一層
    let NRpath = `/NamingRule/${namingRule}`;
    let NRdoc = await DBreadDocFromPath(NRpath); // NRdoc = RootDoc

    // 取得分類碼資訊
    let classInfo = NRdoc.TableInitial;
    let classCnt = classInfo.length;
    console.log('幾個分類碼 ?', classCnt);

    let targetNRdoc;
    while (step <= n) {
        console.log(`/////////////////// Step : ${step}`);

        // 他是元祖，且是繼承，所以只會有一個孩子，先取Array中的[0]
        let thisDyCD = NRdoc.DynamicObjects.Children[0];
        console.log('thisDyCD =', thisDyCD);
        targetNRdoc = await DBreadDocFromPath(thisDyCD);
        console.log('targetNRdoc =', targetNRdoc);

        if ((step + 1) <= classCnt) { // 是分類碼
        } else { // 是特性碼
        }

        // 被選到第幾個?
        // for (let i = 0; i < para.length; i++) { }

        step++;
    }

    // 取得下拉選單項目
    let items = [];
    if (n <= classCnt) { // 是分類碼
        for (let i = 0; i < targetNRdoc.TableClassNaming.length; i++) {
            let content = targetNRdoc.TableClassNaming[i].ClassNaming;
            items.push(
                {
                    text: content.text,
                    value: content.value
                }
            );
        }
    } else { // 是特性碼
    }
    console.log('items =', items);
    return items;
}





//  -------------------------------------------------- Context Menu ----------
function getOrCreateContextMenu() {
    let context;
    // 有Layout人員拉的？ (在Layout Editor中不用顯示Layout人員拉的，僅顯示Layout時要用到的客製功能)
    switch (Page.specific) {
        case 'LayoutEditor':
            break;
        default:
            let objId = UserInput.ActiveObjID;
            let object = PLgetObjectByObjID(objId);
            // let objectPath = Page.pageLayout.ObjIdPath[objId];
            let objectPath = object._elePath;
            let parentColumnPath = objectPath.slice(0, -1);
            let parentColumn = PLgetObjectByPath(parentColumnPath); // Column
            // let tempcontext = jQuery(`div[data-id="${parentColumn['id']}"]`).find('.p_contex_menu');
            context = document.querySelector(`div[data-id="${parentColumn['id']}"] .p_contex_menu`);
        // console.log('Layout人員 context =', context);
    }

    if (context) {
        let allA = context.querySelectorAll('a');
        for (let i = 0; i < allA.length; i++) {
            allA[i].setAttribute('customCtmBtn', true);
            let oriOnclick = allA[i].getAttribute('onclick');
            let generalCtmFunction = 'layoutContextMenuProcess(UserInput.RealEvent.target);';
            if (!oriOnclick) {
                oriOnclick = generalCtmFunction
            } else if (!oriOnclick.includes(generalCtmFunction)) {
                oriOnclick += generalCtmFunction;
            }
            allA[i].setAttribute('onclick', oriOnclick);
        }
        context.appendChild(renderCtmButton('<hr>'));
    } else {
        // Layout人員沒拉右鍵選單，Create動態右鍵選單( 依Component不同 )
        // context = jQuery('<div class="p_contex_menu tableGeneralCtm"></div>').appendTo('body');
        context = document.createElement('div');
        context.setAttribute('class', 'p_contex_menu dynamicCtm');
        let popupWindow = UserInput.Target.closest('.elementor-popup-modal');
        // console.log('popupWindow =', popupWindow);
        if (popupWindow) {
            popupWindow.appendChild(context);
        } else {
            document.body.appendChild(context);
        }
    }
    return context;
}
function displayContextMenu(context) {
    if (context.childNodes.length == 0) { return; }

    jQuery(context).show(); // 先show再調整CSS，否則Hidden狀態下得到的width皆為0
    let clientX = UserInput.Event.clientX;
    let clientY = UserInput.Event.clientY;
    // --- Reset Context CSS
    context.style['height'] = '';
    context.style['overflow-y'] = '';
    context.style['width'] = '';
    // --- Context Button Width
    let allBtn = context.querySelectorAll('a');
    let allWidth = [];
    for (let i = 0; i < allBtn.length; i++) {
        allBtn[i].style['width'] = 'fit-content';
        allWidth.push(allBtn[i].offsetWidth);
        allBtn[i].style['width'] = '100%';
    }
    let maxWidth = Math.max(...allWidth);
    maxWidth += 15; // 因為Context Menu padding: 2px 5px;
    // --- Context Menu Height
    const windowWidth = window.innerWidth;
    const windowHeight = window.innerHeight;
    const rate = 0.5;
    let contextHeight = context.offsetHeight;
    let isTooHigh = contextHeight > (windowHeight * rate);
    if (isTooHigh) {
        context.style['height'] = (windowHeight * rate) + 'px';
        context.style['overflow-y'] = 'auto';
        contextHeight = windowHeight * rate;
        maxWidth += 15; // 因為 Scrollbar width: 10px;
    }
    // --- Adjust Context Menu Position
    if ((clientX + maxWidth) > windowWidth) {
        clientX = windowWidth - maxWidth;
    }
    if ((clientY + contextHeight) > windowHeight) {
        clientY = clientY - contextHeight;
    }
    // --- Set Context Menu CSS
    context.style['left'] = clientX + 'px';
    context.style['top'] = clientY + 'px';
    context.style['display'] = 'block';
    context.style['position'] = 'fixed';
    context.style['width'] = maxWidth + 'px';
    context.style['z-index'] = 999;
}
function closeContextMenu() {
    // ----- 移除動態CTM
    let dynamicContext = document.querySelectorAll('.dynamicCtm');
    if (dynamicContext) {
        // dynamicContext.parentNode.removeChild(dynamicContext);
        for (let i = 0; i < dynamicContext.length; i++) {
            dynamicContext[i].remove();
        }
    }
    // ----- 關美工CTM
    let context = document.querySelectorAll('.p_contex_menu');
    if (context) {
        for (let i = 0; i < context.length; i++) {
            context[i].style.display = 'none';
        }
    }
}
function renderCtmButton(text, icon, callback) {
    let ctmButton;
    switch (text) {
        case '<hr>':
            ctmButton = document.createElement('hr');
            ctmButton.setAttribute('class', 'dynamicCtm');
            break;
        case '<br>':
            ctmButton = document.createElement('br');
            ctmButton.setAttribute('class', 'dynamicCtm');
            break;
        default:
            ctmButton = document.createElement('a');
            ctmButton.setAttribute('class', 'dynamicCtm');
            ctmButton.setAttribute('customCtmBtn', true);
            ctmButton.style.display = 'inline-block';
            // --- Callback
            if (callback) {
                if (callback.sourceCode) {
                    ctmButton.setAttribute('onclick', callback.sourceCode);
                } else {
                    let input = '';
                    if (callback.input) {
                        input = callback.input.join(',');
                    }
                    let callbackStr = callback.function + '(' + input + ')';
                    ctmButton.setAttribute('onclick', callbackStr);
                }
            }
            // --- Icon
            if (icon) {
                let i = document.createElement('i');
                i.setAttribute('class', icon);
                i.setAttribute('customCtmBtn', true);
                ctmButton.appendChild(i);
                // Icon & Text 間的空白
                // let space = document.createTextNode('　');
                // ctmButton.appendChild(space);
            }
            // --- Text
            if (text) {
                // ctmButton.textContent = text;
                let textNode = document.createTextNode(text);
                ctmButton.appendChild(textNode);
            }
            // --- Add Class
            if (icon && icon.includes('trash')) {
                ctmButton.classList.add('delete');
            }
    }

    return ctmButton;
}
function drawCtmDivider(context) {
    // console.log('context =', context);
    // 如果有Layout人員拉的，畫分隔線區分
    let classList = Array.from(context.classList);
    if (!(classList.indexOf('dynamicCtm') >= 0)) {
        context.appendChild(renderCtmButton('<hr>'));
    }
}
function layoutContextMenuProcess(trigSrc) { // Layout人員拉的右鍵功能，一個Icon對應一個功能
    // console.log('trigSrc =', trigSrc);
    let href = jQuery(trigSrc).prop('href');
    let next = Page.ProgData.selectedDocId;
    switch (jQuery(trigSrc).find('i').prop('className')) {
        case 'fas fa-plus': // Create
            setWindowAction(href, 'create');
            pushPageSmEntryPoint(next); // SM版本
            break;
        case 'far fa-eye': // Read
            setWindowAction(href, 'read');
            setEntryDoc(next);
            pushPageSmEntryPoint(next); // SM版本
            break;
        case 'fas fa-pencil-alt': // Update
            setWindowAction(href, 'update');
            setEntryDoc(next);
            pushPageSmEntryPoint(next); // SM版本
            break;
        case 'far fa-copy': // Copy
            setWindowAction(href, 'copy');
            setEntryDoc(next);
            pushPageSmEntryPoint(next); // SM版本
            break;
        case 'far fa-trash-alt': // Delete
            setWindowAction(href, 'delete');
            setEntryDoc(next);
            pushPageSmEntryPoint(next); // SM版本
            break;
        default:
    }
    function pushPageSmEntryPoint(currState) {
        if (Page.entryDoc) {
            let smEntry = [Page.entryDoc].concat(currState);
            console.log('smEntry =', smEntry);
            localStorage.setItem('smEntryPoint', JSON.stringify(smEntry));
        }
    }
}
// ---------- Table
function ctm_table() {
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();
        context.appendChild(renderCtmButton('Highlight'));
        displayContextMenu(context);
    }
}
function ctm_tableHeader() {
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();

        switch (Page.specific) {
            case 'LayoutEditor':
                context = editor_renderCtmHeader();
                break;
            default:
                let tableType = getTableType(UserInput.ActiveObjID);
                // console.log('tableType =', tableType);
                switch (tableType) {
                    case 'timingDiagram':
                        context = tdRenderCtmHeader();
                        break;
                    case 'connDot':
                        break;
                    // case 'stateMachine':
                    //     break;
                    default:
                        // default CTM
                        context.appendChild(renderCtmButton('新增', 'fas fa-plus', { function: 'tableAddRow', input: ['UserInput.ActiveObjID'] }));
                        context.appendChild(renderCtmButton('升序排列', 'fas fa-sort-alpha-down', { function: 'tableSortAsc', input: ['UserInput.ActiveObjID'] }));
                        context.appendChild(renderCtmButton('降序排列', 'fas fa-sort-alpha-down-alt', { function: 'tableSortDes', input: ['UserInput.ActiveObjID'] }));
                        // context.appendChild(renderCtmButton('篩選 (未完成)', 'fas fa-filter'));
                        if (User.currUserID == '002') {
                        /* (Bug) */context.appendChild(renderCtmButton('隱藏 (未完成)', 'fas fa-eye-slash', { function: 'tableColumnVisible', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index', 'false'] }));
                        }
                        // /* (Bug) */context.appendChild(renderCtmButton('取消隱藏 (未完成)', 'fas fa-eye', { function: 'tableColumnVisible', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index', 'true'] }));
                        context.appendChild(renderCtmButton('左移', 'fas fa-arrow-left', { function: 'tableMoveColumn', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index', '"moveLeft"'] }));
                        context.appendChild(renderCtmButton('右移', 'fas fa-arrow-right', { function: 'tableMoveColumn', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index', '"moveRight"'] }));
                        // context.appendChild(renderCtmButton('凍結欄 (未完成)', 'fas fa-snowflake', { function: 'tableFixedColumn', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index'] }));
                        // context.appendChild(renderCtmButton('自動換列 (未完成)', 'fas fa-snowflake'));
                        context.appendChild(renderCtmButton('<hr>'));
                        // context.appendChild(renderCtmButton('建立試算表 (未完成)', 'fas fa-table', { function: 'spreadsheetcreateSpreadsheet', input: [] }));
                        // 若Cell Widget是Checkbox
                        context.appendChild(renderCtmButton('全選項目', 'fas fa-check-square', { function: 'tableToggleAllCheckeState', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index'] }));
                }
        }

        displayContextMenu(context);
    }
}
function ctm_tableFooter() {
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();

        switch (Page.specific) {
            case 'LayoutEditor':
                break;
            default:
                let tableType = getTableType(UserInput.ActiveObjID);
                // console.log('tableType =', tableType);
                switch (tableType) {
                    case 'timingDiagram':
                        context = tdRenderCtmFooter();
                        break;
                    case 'connDot':
                        break;
                    // case 'stateMachine':
                    //     break;
                    default:
                }
        }

        displayContextMenu(context);
    }
}
function ctm_tableItemNum() {
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();

        switch (Page.specific) {
            case 'LayoutEditor':
                context = editor_renderCtmItemNum();
                break;
            case 'SummaryPage':
            case 'EditableSummaryPage':
                // 用Layout人員拉的，他們要指定連結
                context.appendChild(renderCtmButton('複製並新增', 'fas fa-copy', { function: 'summaryCopyAndAdd', input: [] }));
                break;
            default:
                let tableType = getTableType(UserInput.ActiveObjID);
                // console.log('tableType =', tableType);
                switch (tableType) {
                    case 'timingDiagram':
                        context = tdRenderCtmItemNum();
                        break;
                    case 'connDot':
                        break;
                    // case 'stateMachine':
                    //     break;
                    default:
                        // context.appendChild(renderCtmButton('查看詳細資料 (未完成)'));
                        // context.appendChild(renderCtmButton('<hr>'));
                        context.appendChild(renderCtmButton('隱藏', 'fas fa-eye-slash', { function: 'tableRowVisible', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index', 'false'] }));
                        context.appendChild(renderCtmButton('取消隱藏', 'fas fa-eye', { function: 'tableRowVisible', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index', 'true'] }));
                        context.appendChild(renderCtmButton('上移', null, { function: 'tableMoveRow', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index', '"moveUp"'] }));
                        context.appendChild(renderCtmButton('下移', null, { function: 'tableMoveRow', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index', '"moveDown"'] }));
                        // context.appendChild(renderCtmButton('凍結列 (未完成)', 'fas fa-snowflake'));
                        context.appendChild(renderCtmButton('插入', 'fas fa-sign-in-alt', { function: 'tableInsertRow', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index[0]', 'UserInput[UserInput.ActiveObjID].index.length'] }));
                        context.appendChild(renderCtmButton('複製', 'fas fa-copy', { function: 'tableCopySelectedData', input: ['UserInput.ActiveObjID'] }));
                        context.appendChild(renderCtmButton('插入複製的項目', 'fas fa-sign-in-alt', { function: 'tableInsertDataFromClipboard', input: ['UserInput.ActiveObjID', 'UserInput[UserInput.ActiveObjID].index[0]'] }));
                        context.appendChild(renderCtmButton('刪除', 'fas fa-trash-alt', { function: 'tableDeleteRow', input: ['UserInput.ActiveObjID'] }));
                    // context.appendChild(renderCtmButton('自動換列 (未完成)', 'fas fa-exchange-alt'));
                    // context.appendChild(renderCtmButton('建立試算表 (未完成)', 'fas fa-table', { function: 'spreadsheetcreateSpreadsheet', input: [] }));
                }
        }
        displayContextMenu(context);
    }
}
function ctm_tableCell() {
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();

        switch (Page.specific) {
            case 'LayoutEditor':
                context = editor_renderCtmCell();
                break;
            case 'SummaryPage':
                break;
            default:
                let tableType = getTableType(UserInput.ActiveObjID);
                // console.log('tableType =', tableType);
                switch (tableType) {
                    case 'timingDiagram':
                        context = tdRenderCtmCell();
                        break;
                    case 'connDot':
                        connDotRenderCtmCell(context);
                        break;
                    // case 'stateMachine':
                    //     break;
                    default:
                        context.appendChild(renderCtmButton('新增', 'fas fa-plus', { function: 'tableAddRow', input: ['UserInput.ActiveObjID'] }));
                        // context.appendChild(renderCtmButton('查看詳細資料 (未完成)', 'fas fa-eye'));
                        context.appendChild(renderCtmButton('<hr>'));
                        context.appendChild(renderCtmButton('複製', 'fas fa-copy', { function: 'tableCopySelectedData', input: ['UserInput.ActiveObjID'] }));
                        context.appendChild(renderCtmButton('清除', 'fas fa-eraser', { function: 'tableClearSelectedData', input: ['UserInput.ActiveObjID'] }));
                        // context.appendChild(renderCtmButton('新增註解 (未完成)', 'fas fa-quote-right'));
                        // context.appendChild(renderCtmButton('建立試算表 (未完成)', 'fas fa-table'));
                        // context.appendChild(renderCtmButton('列印 (未完成)', 'fas fa-print'));
                        // context.appendChild(renderCtmButton('自動換列 (未完成)', 'fas fa-long-arrow-alt-down'));
                        context.appendChild(renderCtmButton('<hr>'));
                        context.appendChild(renderCtmButton('合併儲存格', 'fas fa-expand-alt', { function: 'tableCellSetSpan', input: ['UserInput[UserInput.ActiveObjID].selected'] }));
                        context.appendChild(renderCtmButton('取消合併儲存格', 'fas fa-compress-alt', { function: 'tableCellRemoveSpan', input: ['UserInput[UserInput.ActiveObjID].selected'] }));
                        context.appendChild(renderCtmButton('取消合併儲存格 (All)', 'fas fa-bomb', { function: 'tableRemoveSpan', input: ['UserInput.ActiveObjID'] }));
                }
        }

        displayContextMenu(context);
    }
}
function getTableType(tableId) { // 取得Table類型 : default, timingDiagram, connDot, stateMachine
    let tableType = 'default';
    let dic = getRamDic(tableId);
    if (dic && dic.TableGeneralFunction && dic.TableGeneralFunction.value != 'None') {
        tableType = dic.TableGeneralFunction.value;
    }
    return tableType;
}
// ----------
function ctm_tree() {
    // renderCtmButton('插入Column', '', { function: '', input: [''] })
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();
        context.appendChild(renderCtmButton('Check All Node', 'far fa-check-square', { function: 'treeCheckAllNode', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('Uncheck All Node', 'far fa-square', { function: 'treeUncheckAllNode', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('<hr>'));
        context.appendChild(renderCtmButton('新增節點', 'fas fa-plus', { function: 'treeAddNode', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('複製節點', 'far fa-copy', { function: 'treeCopyNode', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('編輯節點', 'fas fa-pencil-alt', { function: 'treeEditNode', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('插入複製的項目', 'fas fa-indent', { function: 'treeInsertNodeAbove', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('新增子節點', 'fas fa-plus-circle', { function: 'treeAddChildNode', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('刪除節點', 'fas fa-trash-alt', { function: 'treeDeleteNode', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('<hr>'));
        context.appendChild(renderCtmButton('提升階層', 'fas fa-level-up-alt', { function: 'treeNodeMoveForward', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('降低階層', 'fas fa-level-down-alt', { function: 'treeNodeMoveBack', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('上移', 'fas fa-long-arrow-alt-up', { function: 'treeNodeMoveUp', input: ['UserInput.ActiveObjID'] }));
        context.appendChild(renderCtmButton('下移', 'fas fa-long-arrow-alt-down', { function: 'treeNodeMoveDown', input: ['UserInput.ActiveObjID'] }));
        displayContextMenu(context);
    }
}
function ctm_tabButton() {
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();
        context.appendChild(renderCtmButton('隱藏', 'fas fa-eye-slash'));
        context.appendChild(renderCtmButton('取消隱藏', 'fas fa-eye'));
        displayContextMenu(context);
    }
}
function ctm_card() {
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();
        let cardId = UserInput.ActiveObjID;
        let card = document.getElementById(cardId);
        let isSummaryCard = card.classList.contains('summaryResultDisplay');
        if (isSummaryCard) {
            context.appendChild(renderCtmButton('新增'));
            context.appendChild(renderCtmButton('檢視'));
            context.appendChild(renderCtmButton('複製'));
            context.appendChild(renderCtmButton('編輯'));
            context.appendChild(renderCtmButton('刪除'));
        } else {
        }
        displayContextMenu(context);
    }
}
function ctm_form(subCategory) {
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();

        switch (Page.specific) {
            case 'LayoutEditor':
                break;
            default:
                switch (subCategory) {
                    case 'Month':
                    case 'Date':
                    case 'Time':
                    case 'DateTime':
                        context.appendChild(renderCtmButton('Reset', 'fas fa-sync-alt', { function: 'dateFieldSetVal', input: ['UserInput.Event.target', "''"] }));
                        context.appendChild(renderCtmButton('Set TBD', 'fas fa-thumbtack', { function: 'dateFieldSetVal', input: ['UserInput.Event.target', "'TBD'"] }));
                        break;
                    default:
                }
        }

        displayContextMenu(context);
    }
}
function ctm_calendar() {
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();
        switch (Page.specific) {
            case 'LayoutEditor':
                break;
            default:
                let objId = UserInput.ActiveObjID;
                let generalFunction = getRamDicValue(objId, 'CalendarGeneralFunction.value');
                if (generalFunction == 'scheduling') {
                } else {
                    context.appendChild(renderCtmButton('新增Event', 'far fa-calendar-plus'));
                }
        }
        displayContextMenu(context);
    }
}
function ctm_calendar_functionalArea() {
    if (UserInput.Mouse.key == 3) {
        let context = getOrCreateContextMenu();
        switch (Page.specific) {
            case 'LayoutEditor':
                break;
            default:
                let objId = UserInput.ActiveObjID;
                let generalFunction = getRamDicValue(objId, 'CalendarGeneralFunction.value');
                if (generalFunction == 'scheduling') {
                    context.appendChild(renderCtmButton('新增人員', 'fas fa-user-plus', { sourceCode: 'calendarAddDraggableEvent(UserInput.ActiveObjID, {title:"AAA"});/*triggerPopup(40682);*/' }));
                } else {
                }

        }
        displayContextMenu(context);
    }
}
// functions
function summaryCopyAndAdd() {
    let objId = UserInput.ActiveObjID;
    let tablePath = Page.pageLayout.ObjIdPath[objId];
    let parentColumnPath = tablePath.slice(0, tablePath.length - 1);
    let parentColumn = PLgetObjectByPath(parentColumnPath); // Column
    queryColumn = `div[data-id="${parentColumn['id']}"]`;

    let eye = document.querySelector(`${queryColumn} .p_contex_menu i[class="far fa-eye"]`);
    let eyeA = eye.closest('a');
    layoutContextMenuProcess(eyeA);

    let href = jQuery(eyeA).prop('href');
    setWindowAction(href, 'copyAndAdd');

    let aTarget = eyeA.getAttribute('target');
    if (aTarget && aTarget != '' && aTarget != '_blank') {
        logWithBG(`Link有設Target，需刪除 = ${aTarget}`, 'blue');
    }
    jQuery(eyeA)[0].click();
}





// -------------------------------------------------- Keyboard ----------
function userKeyboardInputProcess(event) { // Key Down & 組合鍵 Process
    let keyString; // ( alt / ctrl / meta / shift )
    switch (event.keyCode) {
        case 67: // c
            keyString = getControlKeyString(event);
            switch (keyString) {
                case 'XCXX':
                    tableCopySelectedData(UserInput.ActiveObjID);
                    break;
                default:
            }
            break;
        case 86: // v
            keyString = getControlKeyString(event);
            switch (keyString) {
                case 'XCXX':
                    break;
                default:
            }
            break;
        case 90: // z
            break;
        default:
        // console.log('');
    }
}
function getControlKeyString(event) { // ( alt / ctrl / meta / shift )
    let keyString = '';

    let controlKey = [
        {
            key: 'altKey',
            code: 'A'
        }, {
            key: 'ctrlKey',
            code: 'C'
        }, {
            key: 'metaKey',
            code: 'M'
        }, {
            key: 'shiftKey',
            code: 'S'
        },
    ];
    for (let i = 0; i < controlKey.length; i++) {
        let key = controlKey[i].key;
        let code = controlKey[i].code;
        if (event[key]) {
            keyString += code;
        } else {
            keyString += 'X';
        }
    }
    // console.log('keyString =', keyString);
    return keyString;
}





// -------------------------------------------------- for Component ----------
// ---------- Button
function checkButtonConditionalNavigation(target) { // call by button.php
    console.log('checkButtonConditionalNavigation =', target);
    let resIndex = 1; // 哪個條件通過?

    // ----- 執行對應Link
    let parent = target.parentNode;
    let resA = parent.querySelector(`a[activity-ind="${resIndex}"]`);
    resA.click();
}
// ---------- Calendar
/*
    eventData = {
        id: '', // required
        title: 'TTT2', // required
        start: '2025-04-20T14:00:00', // required
        end: '2025-04-26T16:00:00', // required
        color: 'yellow',
        textColor: 'black',
        icon: '',
        allDay: true,
    };
*/
// event
function calendarAddDraggableEvent(calendarId, eventData) {
    let eventList = document.querySelector(`#${calendarId} .event-list`);
    // ----- Event
    let div = document.createElement('div');
    div.className = 'fc-event fc-h-event fc-daygrid-event fc-daygrid-block-event';
    div.setAttribute('data-event', JSON.stringify(eventData));
    div.textContent = eventData.title;
    div.style.backgroundColor = eventData.color || UserInput.calendarDefault.eventColor;
    div.style.color = eventData.textColor || UserInput.calendarDefault.eventTextColor;
    // ----- Append
    eventList.appendChild(div);
    // ----- 清除之前的 draggable（手動解除綁定）
    if (eventList._draggableInstance) {
        eventList._draggableInstance.destroy(); // FullCalendar 有提供 destroy()
    }
    // ----- 重新建立 draggable
    eventList._draggableInstance = new FullCalendar.Draggable(eventList, {
        itemSelector: '.fc-event',
        eventData: function (eventEl) {
            return JSON.parse(eventEl.getAttribute('data-event'));
        }
    });
}
function calendarAddEvent(calendarId, eventData, eventType) {
    // -#- 以下讀設定檔
    switch (eventType) {
        case 'holiday': // 國定假日
            eventData.color = 'darkgreen';
            eventData.textColor = 'white';
            eventData.icon = 'fas fa-wind';
            break;
        case 'personalTask': // Personal Task
            break;
        case 'departmentTask': // Department Task
            break;
        default:
        // console.log('');
    }
    const calendarEle = document.getElementById(calendarId);
    const calendar = calendarEle.fullCalendar;
    calendar.addEvent(eventData);
}
function calendarRemoveEvent(calendarId, eventId) {
    const calendarEle = document.getElementById(calendarId);
    const calendar = calendarEle.fullCalendar;

    // 找出符合 ID 的事件（可能有多個）
    const events = calendar.getEvents().filter(event => event.id === eventId);

    if (events.length === 0) {
        console.warn(`No event found with id: ${eventId} in calendar: ${calendarId}`);
        return;
    }

    // 移除所有符合的事件
    events.forEach(event => event.remove());
}
// Register Transfer
function calendarGetEventsFromDb(objId, dataRange) {
    if (!dataRange) { // 沒指定日期則載入近一年 (前後半年)
        const today = new Date();
        const start = new Date(today);
        const end = new Date(today);
        start.setMonth(start.getMonth() - 6);
        end.setMonth(end.getMonth() + 6);

        dataRange = {
            start,
            end
        };
    }
    let objDataPath = ObjIDtoDbPath(objId);
}
function calendarGetEventsFromScreen(calendarId) {
    const calendarEle = document.getElementById(calendarId);
    const calendar = calendarEle.fullCalendar;
    // return calendar.getEvents(); // array of EventApi
    return calendar.getEvents().map(evt => ({
        id: evt.id,
        title: evt.title,
        start: evt.start?.toISOString(),
        end: evt.end?.toISOString(),
        allDay: evt.allDay,
        ...evt.extendedProps // 自定義的欄位也會被保留
    }));
}
function calendarEventFormatting(eventApi) { }
// functions
function calendarSilentlyUpdateEvent(event, props) {
    UserInput._isSilentEventUpdate = true;

    for (const key in props) {
        if (key === 'start' || key === 'end') {
            event.setDates(
                props.start || event.start,
                props.end || event.end,
                { maintainDuration: true }
            );
        } else {
            event.setProp(key, props[key]);
        }
    }

    UserInput._isSilentEventUpdate = false;
}
function calendarChangeView(calendarId, viewName, dateOrRange) {
    // dayGridMonth: Month view with day cells in a grid format.
    // timeGridWeek: Week view with time slots displayed in a grid format.
    // timeGridDay: Day view with time slots displayed in a grid format.
    // listMonth: Month view with events listed in a vertical list format.
    // listWeek: Week view with events listed in a vertical list format.
    // listDay: Day view with events listed in a vertical list format.
    // resourceTimelineDay: Day view with resources displayed in a timeline format.
    // resourceTimelineWeek: Week view with resources displayed in a timeline format.
    // resourceTimelineMonth: Month view with resources displayed in a timeline format.
    const calendarEle = document.getElementById(calendarId);
    const calendar = calendarEle.fullCalendar;
    if (dateOrRange) {
        calendar.changeView(viewName, dateOrRange);
    } else {
        calendar.changeView(viewName);
    }
}
function calendarGetVisibleRange(calendarId) {
    const calendarEle = document.getElementById(calendarId);
    const calendar = calendarEle.fullCalendar;

    const startDate = calendar.view.activeStart;
    const endDate = new Date(calendar.view.activeEnd);
    endDate.setDate(endDate.getDate() - 1); // exclusive 改 inclusive

    return {
        type: calendar.view.type,

        start: startDate, // Timestamp
        end: endDate, // Timestamp
        startISO: startDate.toISOString(),
        endISO: endDate.toISOString(),
        /*
        start: {
            year: startDate.getFullYear(),
            month: startDate.getMonth() + 1,
            day: startDate.getDate()
        },
        end: {
            year: endDate.getFullYear(),
            month: endDate.getMonth() + 1,
            day: endDate.getDate()
        }
        */
    };
}
// Lunar , Holiday
function calendarDisplayOtherCalendar(calendarId, type) { // type = lunar/terms (in widget.php)
    let calendarEle;
    if (isValidId(calendarId)) {
        calendarEle = document.getElementById(calendarId);
    } else { // for widget.php
        calendarEle = document.querySelector(`div[data-id="${calendarId}"]`);
    }
    { // ----- Remove All Span
        let allSpan = calendarEle.querySelectorAll(`.${type}`);
        for (let i = 0; i < allSpan.length; i++) {
            allSpan[i].remove();
        }
    }

    const calendar = calendarEle.fullCalendar;
    const currentView = calendar.view.type;
    // console.log('currentView =', currentView);

    let allDays;
    switch (currentView) {
        case 'dayGridMonth':
            allDays = document.querySelectorAll('tbody .fc-day');
            break;
        case 'timeGridWeek':
        case 'timeGridDay':
            allDays = document.querySelectorAll('th[role="columnheader"]');
            break;
        case 'listMonth':
            allDays = document.querySelectorAll('tr.fc-list-day');
            break;
        default:
    }
    // console.log('allDays =', allDays);
    for (let i = 0; i < allDays.length; i++) { // ----- 放到畫面
        let dayCell = allDays[i];
        let date = dayCell.getAttribute('data-date');
        let text = (type == 'lunar') ? getLunarDay(date) : getSolarTerm(date);
        if (!text) { continue; }
        // 
        let span = document.createElement('span');
        span.className = type;
        span.textContent = text;
        span.style.setProperty('color', '#AAA');
        span.style.setProperty('font-size', '12px');
        let dayText;
        switch (currentView) {
            case 'dayGridMonth':
                dayText = dayCell.querySelector('.fc-daygrid-day-top a');
                span.style.setProperty('margin-left', '3px');
                break;
            case 'timeGridWeek':
            case 'timeGridDay':
                dayText = dayCell.querySelector('a');
                span.style.setProperty('display', 'block');
                break;
            case 'listMonth':
                dayText = dayCell.querySelector('a.fc-list-day-text');
                break;
            default:
        }
        // console.log('dayText =', dayText);
        dayText.appendChild(span);
    }

    function getLunarDay(dateStr) {
        let dateSplit = dateStr.split('-');
        let lunar = LunarCalendar.solarToLunar(dateSplit[0], dateSplit[1], dateSplit[2]);
        // console.log('lunar =', lunar);
        let text = (lunar.lunarDayName == '初一') ? `(${lunar.lunarMonthName})` : `(${lunar.lunarDayName})`;
        return text;
    }
    function getSolarTerm(dateStr) {
        let dateSplit = dateStr.split('-');
        let lunar = LunarCalendar.solarToLunar(dateSplit[0], dateSplit[1], dateSplit[2]);
        // console.log('lunar =', lunar);
        if (lunar.term) {
            let text = `(${lunar.term})`;
            return text;
        }
    }
}
// 排班專用
// function 讀取個人設定自動加入排班() {
//     // 讀人設定
//     // 讀班別定義
// }
// Old 未檢查
function calendarSetOption(calendarId, option, value) {
    const calendarEle = document.getElementById(calendarId);
    const calendar = calendarEle.fullCalendar;
    calendar.setOption(option, value);
}
function importHolidayCalendar() {
    let calendarInDb
    for (let i = 0; i < calendarInDb.length; i++) {
        let data = calendarInDb[i];
        let text = data['備註'];
        if (text && text != '') {
            // Trans Date Format
            let dateString = data['西元日期'];
            let year = dateString.substring(0, 4);
            let month = dateString.substring(4, 6);
            let day = dateString.substring(6, 8);

            // Combine with hyphens
            let date = `${year}-${month}-${day}`;
            let event = {
                title: text,
                start: date,
                end: date,
                // color: 'yellow',
                // textColor: 'black',
                allDay: true,
            };
            calendarAddEvent(calendarId, event, 'holiday');
        }
    }
}
// ---------- Tree
function treeAddTopNode(treeId) { // 新增最上層節點 ( 在最下面 )
    let treeData = UserInput[treeId].data;

    let newTopNode = {
        text: 'New Node',
        isCustomNode: true,
    };
    treeData.push(newTopNode);
    setTreeData(treeId, treeData);
    updateTreeFromScreenToProgRam(treeId);
}
function treeAddNode(treeId) { //  新增同階層節點 ( 在最下面 ) ( 所選的節點由Mouse Event來 )
    let parentId = UserInput[treeId].Node.parentId;
    let nodeArr;
    if (isValidValue(parentId)) {
        let parentNode = getTreeNodeByKeyValue(treeId, 'nodeId', parentId);
        nodeArr = parentNode.nodes;
    } else { // parentId undefined > 是Top Node
        nodeArr = UserInput[treeId].data;
    }
    let newNode = {
        text: 'New Node',
        isCustomNode: true,
    };
    nodeArr.push(newNode);
    let treeData = UserInput[treeId].data;
    setTreeData(treeId, treeData);
    updateTreeFromScreenToProgRam(treeId);
}
function treeEditNode(treeId, node, mapping) { // OK
    console.log('node =', node);
    // Popup編輯畫面，因畫面可依需求客製(多種設定畫面)，需先在RAM : UserInput[treeId].editMapping 中指定Popup欄位對應要修改Node哪個Key
    let mapping_ex = {
        '@ObjectID': 'NodeKey',
    };

    let treeData = UserInput[treeId].data;
    let foundNode = getTreeNodeByKeyValue(treeId, 'nodeId', node.nodeId);

    // let mapping = UserInput[treeId].editMapping;
    let keys = Object.keys(mapping);
    for (let i = 0; i < keys.length; i++) {
        let objId = keys[i];
        let nodeKey = mapping[objId];
        let value = getObjValueFromScreen(objId);
        // Update Value
        foundNode[nodeKey] = value;
    }
    // Update Tree
    setTreeData(treeId, treeData);
    updateTreeFromScreenToProgRam(treeId);
}
function treeCopyNode(treeId) { // 複製節點到剪貼簿 ( 所選的節點由Mouse Event來 )
    if (UserInput[treeId].Node) { // 有選到節點的話
        UserInput.Clipboard.type = 'Tree';
        let node = UserInput[treeId].Node;
        node.state.selected = false;
        UserInput.Clipboard.data = node;
    }
}
function treePasteNode(treeId) { // OK 將剪貼簿中節點貼到同階層 ( 在最下面 ) ( 所選的節點由Mouse Event來 )
    if (UserInput.Clipboard.type == 'Tree') {
        let newNode = UserInput.Clipboard.data;

        let parentId = UserInput[treeId].Node.parentId;
        let nodeArr;
        if (isValidValue(parentId)) {
            let parentNode = getTreeNodeByKeyValue(treeId, 'nodeId', parentId);
            nodeArr = parentNode.nodes;
        } else { // parentId undefined > 是Top Node
            nodeArr = UserInput[treeId].data;
        }
        nodeArr.push(newNode);
        let treeData = UserInput[treeId].data;
        setTreeData(treeId, treeData);
        updateTreeFromScreenToProgRam(treeId);
    }
}
function treeInsertNodeAbove(treeId) { // OK 將剪貼簿中節點插入到所選節點上方 ( 同階層 ) ( 所選的節點由Mouse Event來 )
    if (UserInput.Clipboard.type == 'Tree') {
        let newNode = UserInput.Clipboard.data;

        let parentId = UserInput[treeId].Node.parentId;
        let nodeArr;
        if (isValidValue(parentId)) {
            let parentNode = getTreeNodeByKeyValue(treeId, 'nodeId', parentId);
            nodeArr = parentNode.nodes;
        } else { // parentId undefined > 是Top Node
            nodeArr = UserInput[treeId].data;
        }

        let selectededNodeId = UserInput[treeId].Node.nodeId;
        let index = nodeArr.findIndex(function (obj) {
            return obj.nodeId == selectededNodeId;
        });

        nodeArr.splice(index, 0, newNode);

        let treeData = UserInput[treeId].data;
        setTreeData(treeId, treeData);
        updateTreeFromScreenToProgRam(treeId);
    }
}
function treeAddChildNode(treeId) { // OK 新增一子節點到所選擇的節點 ( 所選的節點由Mouse Event來 )
    // console.log('treeId =', treeId);
    // console.log('Node =', UserInput[treeId].Node);
    let clickedNodeId = UserInput[treeId].Node.nodeId;
    // console.log('clickedNodeId =', clickedNodeId);
    let node = getTreeNodeByKeyValue(treeId, 'nodeId', clickedNodeId); // RAM中Pointer

    let newNode = {
        text: 'New Node',
        isCustomNode: true,
    };

    let childNode = node.nodes;
    if (childNode) {
        childNode.push(newNode);
    } else {
        node.nodes = [newNode];
    }
    let treeData = UserInput[treeId].data;
    setTreeData(treeId, treeData);
    updateTreeFromScreenToProgRam(treeId);
}
function treeDeleteNode(treeId) { // OK 刪除所選節點 ( 所選的節點由Mouse Event來 )
    let selectededNodeId = UserInput[treeId].Node.nodeId;
    let parentId = UserInput[treeId].Node.parentId;
    let nodeArr;
    if (isValidValue(parentId)) {
        let parentNode = getTreeNodeByKeyValue(treeId, 'nodeId', parentId);
        nodeArr = parentNode.nodes;
    } else { // parentId undefined > 是Top Node
        nodeArr = UserInput[treeId].data;
    }

    let index = nodeArr.findIndex(function (obj) {
        return obj.nodeId == selectededNodeId;
    });
    // delete from array
    nodeArr.splice(index, 1);

    let treeData = UserInput[treeId].data;
    setTreeData(treeId, treeData);
    updateTreeFromScreenToProgRam(treeId);
}
function treeNodeMoveForward(treeId) {
    let node = UserInput[treeId].Node;

    // ----- insert
    {
        let selectededNodeId = UserInput[treeId].Node.parentId;
        let selected = getTreeNodeByKeyValue(treeId, 'nodeId', selectededNodeId);
        let parentId = selected.parentId;
        let nodeArr;
        if (isValidValue(parentId)) {
            let parentNode = getTreeNodeByKeyValue(treeId, 'nodeId', parentId);
            nodeArr = parentNode.nodes;
        } else { // parentId undefined > 是Top Node
            nodeArr = UserInput[treeId].data;
        }

        let index = nodeArr.findIndex(function (obj) {
            return obj.nodeId == selectededNodeId;
        });
        nodeArr.splice(index, 0, node);
    }
    // ----- delete
    {
        let selectededNodeId = UserInput[treeId].Node.nodeId;
        let parentId = UserInput[treeId].Node.parentId;
        let nodeArr;
        if (isValidValue(parentId)) {
            let parentNode = getTreeNodeByKeyValue(treeId, 'nodeId', parentId);
            nodeArr = parentNode.nodes;
        } else { // parentId undefined > 是Top Node
            nodeArr = UserInput[treeId].data;
        }

        let index = nodeArr.findIndex(function (obj) {
            return obj.nodeId == selectededNodeId;
        });
        // delete from array
        nodeArr.splice(index, 1);
    }
    let treeData = UserInput[treeId].data;
    setTreeData(treeId, treeData);
    updateTreeFromScreenToProgRam(treeId);
}
function treeNodeMoveBack(treeId) {
    let node = UserInput[treeId].Node;

    // ----- insert
    {
        let selectededNodeId = UserInput[treeId].Node.nodeId;
        let parentId = UserInput[treeId].Node.parentId;
        let nodeArr;
        if (isValidValue(parentId)) {
            let parentNode = getTreeNodeByKeyValue(treeId, 'nodeId', parentId);
            nodeArr = parentNode.nodes;
        } else { // parentId undefined > 是Top Node
            nodeArr = UserInput[treeId].data;
        }

        let index = nodeArr.findIndex(function (obj) {
            return obj.nodeId == selectededNodeId;
        });

        let lastNode = nodeArr[index - 1];
        let nodes = lastNode.nodes;
        if (nodes) {
            nodes.push(node);
        } else {
            lastNode.nodes = [node];
        }
    }
    // ----- delete
    {
        let selectededNodeId = UserInput[treeId].Node.nodeId;
        let parentId = UserInput[treeId].Node.parentId;
        let nodeArr;
        if (isValidValue(parentId)) {
            let parentNode = getTreeNodeByKeyValue(treeId, 'nodeId', parentId);
            nodeArr = parentNode.nodes;
        } else { // parentId undefined > 是Top Node
            nodeArr = UserInput[treeId].data;
        }

        let index = nodeArr.findIndex(function (obj) {
            return obj.nodeId == selectededNodeId;
        });
        // delete from array
        nodeArr.splice(index, 1);
    }
    let treeData = UserInput[treeId].data;
    setTreeData(treeId, treeData);
    updateTreeFromScreenToProgRam(treeId);
}
function treeNodeMoveUp(treeId) { // OK 節點上移( 所選的節點由Mouse Event來 )
    let selectededNodeId = UserInput[treeId].Node.nodeId;
    // console.log('--------------- selectededNodeId =', selectededNodeId);
    let parentId = UserInput[treeId].Node.parentId;
    let nodeArr;
    if (isValidValue(parentId)) {
        let parentNode = getTreeNodeByKeyValue(treeId, 'nodeId', parentId);
        nodeArr = parentNode.nodes;
    } else { // parentId undefined > 是Top Node
        nodeArr = UserInput[treeId].data;
    }
    // console.log('nodeArr =', nodeArr);

    let index = nodeArr.findIndex(function (obj) {
        return obj.nodeId == selectededNodeId;
    });
    // console.log('index =', index);

    if (nodeArr.length > 1 && index > 0) {
        let temp = nodeArr[index - 1];
        nodeArr[index - 1] = nodeArr[index];
        nodeArr[index] = temp;
    }
    let treeData = UserInput[treeId].data;
    setTreeData(treeId, treeData);
    updateTreeFromScreenToProgRam(treeId);
    // 更新UserInput中被點到的變數
    UserInput[treeId].Node = jQuery(`#${treeId} .P-element_Tree`).treeview('getSelected')[0];
}
function treeNodeMoveDown(treeId) { // OK 節點下移 ( 所選的節點由Mouse Event來 )
    let selectededNodeId = UserInput[treeId].Node.nodeId;
    // console.log('selectededNodeId =', selectededNodeId);
    let parentId = UserInput[treeId].Node.parentId;
    let nodeArr;
    if (isValidValue(parentId)) {
        let parentNode = getTreeNodeByKeyValue(treeId, 'nodeId', parentId);
        nodeArr = parentNode.nodes;
    } else { // parentId undefined > 是Top Node
        nodeArr = UserInput[treeId].data;
    }

    let index = nodeArr.findIndex(function (obj) {
        return obj.nodeId == selectededNodeId;
    });
    // console.log('index =', index);

    if (nodeArr.length > 1 && index < nodeArr.length - 1) {
        let temp = nodeArr[index + 1];
        nodeArr[index + 1] = nodeArr[index];
        nodeArr[index] = temp;
    }
    let treeData = UserInput[treeId].data;
    setTreeData(treeId, treeData);
    updateTreeFromScreenToProgRam(treeId);
    // 更新UserInput中被點到的變數
    UserInput[treeId].Node = jQuery(`#${treeId} .P-element_Tree`).treeview('getSelected')[0];
}
function treeCheckAllNode(treeId) { // 設定所有節點Checked
    jQuery(`#${treeId} .P-element_Tree`).treeview('checkAll', { silent: true });
}
function treeUncheckAllNode(treeId) { // 設定所有節點Checked
    jQuery(`#${treeId} .P-element_Tree`).treeview('uncheckAll', { silent: true });
}
function updateTreeFromScreenToProgRam(treeID) { // 更新Tree資訊進RAM ( 含：Node ID、展開狀態、勾選狀態 等 )
    let ele = UserInput[treeID].data;
    // nodeId 從 0 開始
    // menu_order 從 1 開始
    let index = 0;
    sub_updateTree(treeID, ele);

    function sub_updateTree(treeID, ele) {
        for (let i = 0; i < ele.length; i++) {
            // console.log('----- ele[i] =', ele[i]);
            let nodeId = ele[i]['nodeId'];
            // console.log('index =', index);
            let nodeInfo = jQuery(`#${treeID} .P-element_Tree`).treeview('getNode', index);
            // console.log('nodeInfo =', nodeInfo);
            ele[i] = nodeInfo;
            index += 1;

            let childNodes = ele[i]['nodes'];
            if (childNodes && childNodes.length > 0) {
                sub_updateTree(treeID, childNodes);
            }
        }
    }
}
function getTreeNodeByKeyValue(treeId, key, value) { //  取得RAM中Node Pointer，output:Node (Object)
    let ele = UserInput[treeId].data; // Tree Data
    let node = null; // Buffer

    let foundNode = sub_getNode(ele, key, value);
    return foundNode;

    function sub_getNode(ele, key, value) {
        if (!node) {
            for (let i = 0; i < ele.length; i++) {
                if (ele[i][key] == value) {
                    node = ele[i];
                    break;
                }
                let childNodes = ele[i]['nodes'];
                if (childNodes && childNodes.length > 0) {
                    sub_getNode(childNodes, key, value);
                }
            }
            console.log('node =', node);
        }
        return node;
    }
}
// ---------- NR Field Change
function nrFieldChangeProcess(objId) { // -#- 加上重置選項
    let objDataPath, ramPath;
    if (isFlagAtId(objId)) {
        objDataPath = ObjIDtoDbPath(objId);
        ramPath = `${objDataPath.collection}/${objDataPath.document}`;
    } else {
        let ele = document.getElementById(objId);
        let whichNamingRule = ele.getAttribute('whichNamingRule');
        ramPath = `NamingRule/${whichNamingRule}/List/List`;
    }
    // console.log('ramPath =', ramPath);

    setForward(objId);
    setBackward(objId); // 後面的也套Filter，但不用Set Current Value

    function getInd(objId) {
        let res = {};
        if (isFlagAtId(objId)) {
            let objId_split = objId.split('_');
            res.fieldName = objId_split.pop();
            let indStr = res.fieldName.slice(-3);
            res.ind = parseInt(indStr, 10);
            res.indStr = indStr;
            res.whichNamingRule = objId_split[1].split('-')[1];
        } else {
            let ele = document.getElementById(objId);
            res.ind = parseInt(ele.getAttribute('nrInd'), 10);
            let indStr = res.ind.toString(16).toUpperCase().padStart(3, '0');
            res.indStr = indStr;
            res.fieldName = `NamingRule${indStr}`;
            res.whichNamingRule = ele.getAttribute('whichNamingRule');
        }
        return res;
    }
    // Forward
    function getPrevObjet(objId, indInfo) {
        let res = {};
        if (isFlagAtId(objId)) {
            let objId_split = objId.split('_');
            objId_split.pop();
            let prevIndStr = (indInfo.ind - 1).toString(16).padStart(3, '0');
            res.prevFieldName = `NamingRule${prevIndStr}`;
            objId_split.push(res.prevFieldName);
            res.prevId = objId_split.join('_');
        } else {
            let whichNamingRule = indInfo.whichNamingRule;
            let prevInd = indInfo.ind - 1;
            let prevIndStr = (prevInd).toString(16).padStart(3, '0');
            let prevObj = document.querySelector(`[whichNamingRule="${whichNamingRule}"][nrInd="${prevInd}"]`);
            // console.log('prevObj =', prevObj);
            if (prevObj) { res.prevId = prevObj.id; } // 在總表不會全部NR欄位都在畫面上
            res.prevFieldName = `NamingRule${prevIndStr}`;
            // console.log('prevId =', prevId);
        }
        return res;
    }
    function setForward(objId) {
        // console.log(' ///// setForward :', objId);
        let obj = PLgetObjectByObjID(objId);
        if (obj.fieldType != 'select' && obj.fieldType != 'datalist') {
            // change的欄位若不是下拉、Datalist > 是用在輸入特性 > 不用往前找
            return;
        }
        // let objId_split = objId.split('_');
        // let fieldName = objId_split.pop();
        // let indStr = fieldName.slice(-3);
        // let ind = parseInt(indStr, 10);
        let res = getInd(objId);
        let fieldName = res.fieldName;
        let ind = res.ind;
        // console.log('ind =', ind);
        if (ind > 0) { // 不是第一個 > 往前找
            // let newVal = document.querySelector(`#${objId} select`).value;
            let newVal = getObjValueFromScreen(objId);
            let thisArr = Page.ProgData[ramPath][fieldName];
            let parentArr;
            if (newVal) { // 有已選到的項目
                newVal = newVal.value;
                // console.log('newVal =', newVal);
                parentArr = findParent(thisArr, newVal);
            } else { // 沒有選中的項目 > 讀所有Option的Parent
                parentArr = [];
                let options = document.querySelectorAll(`#${objId} select option`);
                for (let i = 0; i < options.length; i++) {
                    // console.log('newVal =', options[i].value);
                    let parent = findParent(thisArr, options[i].value);
                    parentArr = parentArr.concat(parent);
                }
            }
            // console.log('parentArr =', parentArr);

            // let prevIndStr = (ind - 1).toString(16).padStart(3, '0');
            // let prevFieldName = `NamingRule${prevIndStr}`;
            // objId_split.push(prevFieldName);
            // let prevId = objId_split.join('_');
            let prevRes = getPrevObjet(objId, res);
            let prevId = prevRes.prevId;
            if (prevId) { // 在總表不會全部NR欄位都在畫面上
                let prevFieldName = prevRes.prevFieldName;

                let prevVal = getObjValueFromScreen(prevId);
                if (isValidValue(prevVal)) {
                    // 若前一個有值了 > 不做動作
                } else {
                    let selectArr = filterSelectVal(prevFieldName, parentArr);
                    setValueToObj(prevId, selectArr);
                    if (selectArr.length == 1) {
                        setValueToObj(prevId, selectArr[0]);
                    }
                }

                // -#- parent已有全部路徑，可以一次Set完(之後再改)
                if ((ind - 1) > 0) { // 前一個也不是第一個 > 繼續往前找
                    setForward(prevId);
                }
            }
        }
    }
    function findParent(arr, code) { // 現在這個值前一階有哪些
        let parentArr = [];
        for (let i = 0; i < arr.length; i++) {
            if (arr[i].value == code) {
                parentArr = parentArr.concat(arr[i].parent);
                break;
            }
        }
        return parentArr;
    }
    function filterSelectVal(fieldName, needVal) {
        // console.log('fieldName =', fieldName);
        // console.log('needVal =', needVal);
        let allSelArr = Page.ProgData[ramPath][fieldName];
        if (!needVal || needVal.length == 0 || needVal.some(item => item.includes('*'))) { // 任一值有*即可，之後要改成相對應的index==*才可
            return allSelArr;
        }
        // console.log('allSelArr =', allSelArr);
        let fieldInd = parseInt(fieldName.slice(-3), 10);
        let thisNeed = [];
        for (let i = 0; i < needVal.length; i++) {
            uniquePush(thisNeed, needVal[i].split('-')[fieldInd]);
        }
        let filteredArr = [];
        for (let i = 0; i < allSelArr.length; i++) {
            let selData = allSelArr[i];
            if (thisNeed.includes(selData.value)) {
                filteredArr.push(selData);
            }
        }
        return filteredArr;
    }
    // Backward
    function getIndObj(ind, indInfo) {
        let res = {};
        if (isFlagAtId(objId)) {
            let indStr = ind.toString(16).padStart(3, '0');
            res.getObjId = `${System.IdPrefix}_NamingRule-${indInfo.whichNamingRule}-List-List_NamingRule${indStr}`;
        } else {
            let obj = document.querySelector(`[whichNamingRule="${indInfo.whichNamingRule}"][nrInd="${ind}"]`);
            if (obj) {
                res.getObjId = obj.id;
            } else {
                res.getObjId = null;
            }
        }
        return res;
    }
    function setBackward(objId) {
        // console.log('setBackward :', objId);

        // let objId_split = objId.split('_');
        // let fieldName = objId_split.pop();
        // let currInd = fieldName.slice(-3);
        // let nrName = objId_split[1].split('-')[1];
        // console.log('nrName =', nrName);
        let res = getInd(objId);
        // console.log('getInd res =', res);
        let currInd = res.indStr;
        let nrName = res.whichNamingRule;

        let ind = 0;
        // ----- 取得往前各個碼 & 自己的碼
        let forwardCodes = [];
        let continueGet = true;
        while (continueGet) {
            let indStr = ind.toString(16).padStart(3, '0').toUpperCase();
            // let getObjId = `${System.IdPrefix}_NamingRule-${nrName}-List-List_NamingRule${indStr}`;
            let indObj = getIndObj(ind, res);
            let getObjId = indObj.getObjId;
            let getVal = getObjValueFromScreen(getObjId);
            if (isObject(getVal)) { getVal = getVal.value; }
            forwardCodes.push(getVal);
            ind++;
            if (indStr == currInd) { continueGet = false; }
        }
        // console.log('forwardCodes =', forwardCodes);
        // ----- 往後的欄位依各個碼Filter
        continueGet = true;
        while (continueGet) {
            let indStr = ind.toString(16).padStart(3, '0').toUpperCase();
            // let getObjId = `${System.IdPrefix}_NamingRule-${nrName}-List-List_NamingRule${indStr}`;
            let indObj = getIndObj(ind, res);
            let getObjId = indObj.getObjId;
            // console.log('getObjId =', getObjId);
            // console.log('getObjId in Page.objIDs ?', getObjId in Page.objIDs);
            if (getObjId in Page.objIDs) { // 這ID是否有在畫面上?
                let obj = PLgetObjectByObjID(getObjId);
                if (obj.fieldType == 'select' || obj.fieldType == 'datalist') {
                    // 這欄位是下拉 > 做處理
                    let currVal = getObjValueFromScreen(getObjId);
                    let selectArr = filterSelectVal_backward(`NamingRule${indStr}`, forwardCodes);
                    // console.log('filteredArr =', selectArr);
                    setValueToObj(getObjId, selectArr);
                    if (selectArr.length == 1) { // 如果濾出來只有一個則選它
                        setValueToObj(getObjId, selectArr[0]);
                    } else if (currVal) { // 若原本就有選 且 選的有在濾出來的清單裡 > 繼續選它
                        if (isObject(currVal)) { currVal = currVal.value; }
                        for (let i = 0; i < selectArr.length; i++) {
                            if (selectArr[i].value == currVal) {
                                setValueToObj(getObjId, selectArr[i]);
                                break;
                            }
                        }
                    }
                } else {
                    // 為輸入特性的欄位 > 不用改變它的值
                }
                ind++;
            } else {
                continueGet = false;
            }
        }
    }
    function filterSelectVal_backward(fieldName, forwardCodes) {
        let filteredArr = [];
        // console.log('fieldName =', fieldName);
        // console.log('forwardCodes =', forwardCodes);
        let allSelArr = Page.ProgData[ramPath][fieldName];
        // console.log('allSelArr =', allSelArr);
        for (let i = 0; i < allSelArr.length; i++) {
            let option = allSelArr[i];
            let parentArr = option.parent;
            let match = false;
            for (let j = 0; j < parentArr.length; j++) {
                let parent = parentArr[j];
                if (parent == '*') { // 這個選項適用所有
                    match = true;
                } else if (parent == 'na') { // 這個選項不適用所有
                    match = false;
                } else {
                    let parent_split = parent.split('-');
                    let allMatchArr = [];

                    // 只比到較短的那個長度 (有時篩選到特性碼，可是特性碼不會在parent array裡)
                    let lengthA = forwardCodes.length;
                    let lengthB = parent_split.length;
                    let compareLength = (lengthA > lengthB) ? lengthB : lengthA;
                    for (let k = 0; k < compareLength; k++) {
                        if (parent_split[k] == '*') {
                            // 所有皆適用
                        } else if (forwardCodes[k]) {
                            allMatchArr.push(parent_split[k] == forwardCodes[k]);
                        } else {
                            // 若Forward Code == null > Don't Care
                        }
                    }
                    match = allMatchArr.every(item => item == true);
                    // console.log('match =', match);
                    if (match) { // 有一個Match就好了
                        break;
                    }
                }
            }
            if (match) {
                filteredArr.push(option);
            }
        }
        return filteredArr;
    }
    // subs
    function isFlagAtId(objId) { // A2O
        if (objId.includes(`${System.IdPrefix}_NamingRule-`) && objId.includes('-List-List_NamingRule')) {
            return true;
        }
    }
}
function nrFieldChangeProcessOld(objId) {
    let objDataPath, ramPath;
    if (isFlagAtId(objId)) {
        objDataPath = ObjIDtoDbPath(objId);
        ramPath = `${objDataPath.collection}/${objDataPath.document}`;
    } else {
        let ele = document.getElementById(objId);
        let whichNamingRule = ele.getAttribute('whichNamingRule');
        let nrInd = ele.getAttribute('nrInd');
        ramPath = `NamingRule/${whichNamingRule}/List/List`;
    }
    // console.log('ramPath =', ramPath);

    setForward(objId);
    setBackward(objId); // 後面的也套Filter，但不用Set Current Value

    function getInd() { }
    // Forward
    function setForward(objId) {
        let obj = PLgetObjectByObjID(objId);
        if (obj.fieldType != 'select') {
            // change的欄位若不是下拉 > 是用在輸入特性 > 不用往前找
            return;
        }
        let objId_split = objId.split('_');
        let fieldName = objId_split.pop();
        let indStr = fieldName.slice(-3);
        let ind = parseInt(indStr, 10);
        // console.log('ind =', ind);
        if (ind > 0) { // 不是第一個 > 往前找
            // let newVal = document.querySelector(`#${objId} select`).value;
            let newVal = getObjValueFromScreen(objId);
            let thisArr = Page.ProgData[ramPath][fieldName];
            let parentArr;
            if (newVal) { // 有已選到的項目
                newVal = newVal.value;
                // console.log('newVal =', newVal);
                parentArr = findParent(thisArr, newVal);
            } else { // 沒有選中的項目 > 讀所有Option的Parent
                parentArr = [];
                let options = document.querySelectorAll(`#${objId} select option`);
                for (let i = 0; i < options.length; i++) {
                    // console.log('newVal =', options[i].value);
                    let parent = findParent(thisArr, options[i].value);
                    parentArr = parentArr.concat(parent);
                }
            }
            // console.log('parentArr =', parentArr);

            let prevIndStr = (ind - 1).toString(16).padStart(3, '0');
            let prevFieldName = `NamingRule${prevIndStr}`;
            objId_split.push(prevFieldName);
            let prevId = objId_split.join('_');

            let prevVal = getObjValueFromScreen(prevId);
            if (isValidValue(prevVal)) {
                // 若前一個有值了 > 不做動作
            } else {
                let selectArr = filterSelectVal(prevFieldName, parentArr);
                setValueToObj(prevId, selectArr);
                if (selectArr.length == 1) {
                    setValueToObj(prevId, selectArr[0]);
                }
            }

            // -#- parent已有全部路徑，可以一次Set完(之後再改)
            if ((ind - 1) > 0) { // 前一個也不是第一個 > 繼續往前找
                setForward(prevId);
            }
        }
    }
    function findParent(arr, code) { // 現在這個值前一階有哪些
        let parentArr = [];
        for (let i = 0; i < arr.length; i++) {
            if (arr[i].value == code) {
                parentArr = parentArr.concat(arr[i].parent);
                break;
            }
        }
        return parentArr;
    }
    function filterSelectVal(fieldName, needVal) {
        // console.log('fieldName =', fieldName);
        // console.log('needVal =', needVal);
        let allSelArr = Page.ProgData[ramPath][fieldName];
        let fieldInd = parseInt(fieldName.slice(-3), 10);
        let thisNeed = [];
        for (let i = 0; i < needVal.length; i++) {
            uniquePush(thisNeed, needVal[i].split('-')[fieldInd]);
        }
        let filteredArr = [];
        for (let i = 0; i < allSelArr.length; i++) {
            let selData = allSelArr[i];
            if (thisNeed.includes(selData.value)) {
                filteredArr.push(selData);
            }
        }
        return filteredArr;
    }
    // Backward
    function setBackward(objId) {
        let objId_split = objId.split('_');
        let fieldName = objId_split.pop();
        let currInd = fieldName.slice(-3);
        let nrName = objId_split[1].split('-')[1];
        // console.log('nrName =', nrName);
        let ind = 0;
        // ----- 取得往前各個碼 & 自己的碼
        let forwardCodes = [];
        let continueGet = true;
        while (continueGet) {
            let indStr = ind.toString(16).padStart(3, '0');
            let getObjId = `${System.IdPrefix}_NamingRule-${nrName}-List-List_NamingRule${indStr}`;
            let getVal = getObjValueFromScreen(getObjId);
            if (isObject(getVal)) { getVal = getVal.value; }
            forwardCodes.push(getVal);
            ind++;
            if (indStr == currInd) { continueGet = false; }
        }
        // console.log('forwardCodes =', forwardCodes);
        // ----- 往後的欄位依各個碼Filter
        continueGet = true;
        while (continueGet) {
            let indStr = ind.toString(16).padStart(3, '0');
            let getObjId = `${System.IdPrefix}_NamingRule-${nrName}-List-List_NamingRule${indStr}`;
            if (getObjId in Page.objIDs) { // 這ID是否有在畫面上?
                let obj = PLgetObjectByObjID(getObjId);
                if (obj.fieldType == 'select') {
                    // 這欄位是下拉 > 做處理
                    let currVal = getObjValueFromScreen(getObjId);
                    let selectArr = filterSelectVal_backward(`NamingRule${indStr}`, forwardCodes);
                    // console.log('filteredArr =', selectArr);
                    setValueToObj(getObjId, selectArr);
                    if (selectArr.length == 1) { // 如果濾出來只有一個則選它
                        setValueToObj(getObjId, selectArr[0]);
                    } else if (currVal) { // 若原本就有選 且 選的有在濾出來的清單裡 > 繼續選它
                        if (isObject(currVal)) { currVal = currVal.value; }
                        for (let i = 0; i < selectArr.length; i++) {
                            if (selectArr[i].value == currVal) {
                                setValueToObj(getObjId, selectArr[i]);
                                break;
                            }
                        }
                    }
                } else {
                    // 為輸入特性的欄位 > 不用改變它的值
                }
                ind++;
            } else {
                continueGet = false;
            }
        }
    }
    function filterSelectVal_backward(fieldName, forwardCodes) {
        let filteredArr = [];
        // console.log('fieldName =', fieldName);
        // console.log('forwardCodes =', forwardCodes);
        let allSelArr = Page.ProgData[ramPath][fieldName];
        // console.log('allSelArr =', allSelArr);
        for (let i = 0; i < allSelArr.length; i++) {
            let option = allSelArr[i];
            let parentArr = option.parent;
            let match = false;
            for (let j = 0; j < parentArr.length; j++) {
                let parent = parentArr[j];
                let parent_split = parent.split('-');
                let allMatchArr = [];

                // 只比到較短的那個長度 (有時篩選到特性碼，可是特性碼不會在parent array裡)
                let lengthA = forwardCodes.length;
                let lengthB = parent_split.length;
                let compareLength = (lengthA > lengthB) ? lengthB : lengthA;
                for (let k = 0; k < compareLength; k++) {
                    if (forwardCodes[k]) {
                        allMatchArr.push(parent_split[k] == forwardCodes[k]);
                    } else {
                        // 若Forward Code == null > Don't Care
                    }
                }
                match = allMatchArr.every(item => item == true);
                // console.log('match =', match);
                if (match) { // 有一個Match就好了
                    break;
                }
            }
            if (match) {
                filteredArr.push(option);
            }
        }
        return filteredArr;
    }
    // subs
    function isFlagAtId(objId) { // A2O
        if (objId.includes(`${System.IdPrefix}_NamingRule-`) && objId.includes('-List-List_NamingRule')) {
            return true;
        }
    }
}
// ---------- Spreadsheet
function spreadsheetcreateSpreadsheet() {
    console.log('createSpreadsheet');
    let contentEx = {
        thead: [
            ['row 1 th'],
            ['row 2 th']
        ],
        tbody: [
            ['row 1 td'],
            ['row 2 td']
        ]
    };
    let tableId = UserInput.ActiveObjID;
    let content = {
        thead: [],
        tbody: []
    };
    // ----- Create Spreadsheet ID、寫到SS
    let spreadsheetId;
    // ----- 把表格內容寫到SS
    let thead = document.querySelector(`#${tableId} thead`);
    let tbody = document.querySelector(`#${tableId} table[id] tbody`);
    switch (UserInput[tableId].mode) {
        case 'cell': // 取得Header、內容
            // selected = UserInput[tableId].selected;
            break;
        case 'row':
            {
                // Get All Header (th)
                let headTr = thead.querySelectorAll('tr');
                for (let i = 0; i < headTr.length; i++) {
                    let newRow = [];
                    let headTh = headTr[i].querySelectorAll('th');
                    for (let j = 0; j < headTh.length; j++) {
                        newRow.push(headTh[j].innerHTML);
                    }
                    content.thead.push(newRow);
                }
                // Selected Row Content (td)
                let index = UserInput[tableId].index;
                let bodyTr = tbody.querySelectorAll('tr');
                for (let i = 0; i < index.length; i++) {
                    let newRow = [];
                    let bodyTd = bodyTr[index[i]].querySelectorAll('td');
                    for (let j = 0; j < bodyTd.length; j++) {
                        newRow.push(bodyTd[j].innerHTML);
                    }
                    content.tbody.push(newRow);
                }
                // console.log('content =', content);
            }
            break;
        case 'column':
            {
                let index = UserInput[tableId].index;
                // Get Selected Header (th)
                let headTr = thead.querySelectorAll('tr');
                for (let i = 0; i < headTr.length; i++) {
                    let newRow = [];
                    let headTh = headTr[i].querySelectorAll('th');
                    for (let j = 0; j < index.length; j++) {
                        newRow.push(headTh[index[j]].innerHTML);
                    }
                    content.thead.push(newRow);
                }
                // Selected Column Content (td)
                let bodyTr = tbody.querySelectorAll('tr');
                for (let i = 0; i < bodyTr.length; i++) {
                    let newRow = [];
                    let bodyTd = bodyTr[i].querySelectorAll('td');
                    for (let j = 0; j < index.length; j++) {
                        newRow.push(bodyTd[index[j]].innerHTML);
                    }
                    content.tbody.push(newRow);
                }
                console.log('content =', content);
            }
            break;
        default:
        // console.log('');
    }
    sessionStorage.setItem('spreadsheetData', JSON.stringify(content));
    // ----- Popup Spread Sheet
    // openDiffEntryUrlInNewTab(spreadsheetId, `${System.webDomain}/spreadsheet`, 'createSpreadsheet');
    function openDiffEntryUrlInNewTab(anotherEntry, href, windowName) {
        sessionStorage.setItem('entryDocBackup', Page.entryDoc);
        sessionStorage.setItem('entryDoc', anotherEntry);
        if (href && href != '') {
            window.open(href, windowName);
        }
    }
}



// -------------------------------------------------- Custom function (條件式畫面用) ----------
//display
function cf_display(ele, onOff) {
}
// -------------------------------------------------- Message ----------
/*
欄位名稱	資料型別	說明
id	BIGINT / UUID	通知主鍵 ID（唯一值）
title	VARCHAR	通知標題（簡短）
message / body	TEXT	通知內容（詳細說明）
type	ENUM / VARCHAR	通知類型（例如：system, task, message, warning）
severity	ENUM	嚴重程度（如 info, warning, error）
        target_user_id	BIGINT / NULL	接收使用者 ID（可為 NULL 表示全域通知）
        target_role	VARCHAR / JSON	指定角色接收者（若為群體通知，可用 JSON 陣列或 role_id）
        resource_type	VARCHAR / ENUM	通知關聯的資源類型（如 project, task, file）
        resource_id	BIGINT	通知關聯的資源 ID
isRead	BOOLEAN	是否已讀
readAt	DATETIME	讀取時間（可為 NULL）
createdAt	DATETIME	建立時間
        updated_at	DATETIME	更新時間（可選）
expiresAt	DATETIME	通知過期時間（如null則永久保留）
action_url	VARCHAR	點擊通知後導向的 URL（如 /project/123）
meta	JSON	補充資料（例如觸發者名稱、摘要、附件 ID 等
snoozeUntil 不再顯示到某個時間
targetType ENUM('user', 'role', 'global', 'group', 'project', 'team')
targetValue
*/
async function createMessage(data) { // 建立一個Message(通知)，Add至/internalMeta/internalMeta/Message/
    data.isRead = false;
    await dbAddDocument(Db, docPath, writeData);
}



// -------------------------------------------------- A2O ----------
function renderField(fieldType, settings) {
    // 只Render Field部分(不用Label)
    let settings_ex = {
        // ----- checkbox、radio
        options: [
            {
                text: '',
                value: ''
            },
        ],
        inline: true,
    };
    switch (fieldType) {
        case 'text':
        case 'number':
            break;
        case 'textarea':
            break;
        case 'select':
            break;
        case 'radio':
            let div = document.createElement('div');
            div.setAttribute('class', 'elementor-field-subgroup elementor-subgroup-inline');

            for (let i = 0; i < settings.options.length; i++) {
                let span = document.createElement('span');
                span.setAttribute('class', 'elementor-field-option');
                let input = document.createElement('input');
                input.setAttribute('type', fieldType);
                let label = document.createElement('label');

                let setting = settings.options[i];
                if (isObject(setting)) {
                    // text & value 結構
                } else {
                    // only text結構
                }
            }
            break;
        case 'radiobox':
            break;
        case 'checkbox':
            break;
        case 'email':
            break;
        case 'url':
            break;
        case 'password':
            break;
        case 'color':
            break;
        case 'date':
            break;
        case 'datetime':
            break;
        case 'toggle':
            break;
        default:
        // console.log('');
    }
}
function getTextFromRawLayoutTree_A2O(ele) {
    let text = undefined;
    switch (ele.widgetType) {
        // 不會有字
        case 'tabs':
        case 'nav-menu':
        case 'ST-Button':
        case 'form':
        case 'shortcode':
        case 'tree':
        case 'Table':
            text = null;
            break;
        case 'title-button':
        case 'button':
        case 'Form Field':
        case 'Tab Button':
        case 'CTM Button':
            text = ele.settings.text;
            // 
            break;
        default:
        // Other Element
    }
    return text;
}
function getActiveTargetOld(event) { // 取得作用對象一、二階
    let activeTarget = {};
    // console.log('target =', event.target);
    let queryObj = jQuery(event.target).closest(`[id^="${System.IdPrefix}_"]`);
    let queryObjClassList = queryObj[0].classList;
    let obj;
    if (queryObj.length > 0) {
        let objId = queryObj[0].getAttribute('id');
        UserInput.ActiveObjID = objId;
        // console.log('objId =', objId);
        obj = PLgetObjectByObjID(objId);
        // console.log('widgetType =', obj.widgetType);
    } else {
        obj = {};
        obj.widgetType = null;
    }

    { // ------------------------ Test
        let testLog = false;
        let caller = getFunctionCaller();
        for (let i = 0; i < caller.length; i++) {
            if (caller[i].includes(':689')) {
                testLog = true;
                break;
            }
        }
        if (testLog) {
            console.log('widgetType =', obj.widgetType);
        }
    }

    switch (obj.widgetType) {
        case 'Table':
            {
                let node = event.target;
                let nodeName = node.nodeName;
                // console.log('nodeName =', nodeName);
                if (nodeName == 'DIV' && node.getAttribute('class') == 'dataTables_scrollBody') {
                    // 點到Scrollbar
                    nodeName = 'Scrollbar';
                } else if (nodeName != 'TH' && nodeName != 'TD') {
                    let closestTHorTD = node.closest('th, td');
                    // console.log('closestTHorTD =', closestTHorTD);
                    nodeName = closestTHorTD.nodeName;
                    node = closestTHorTD;
                }
                let subClass;
                let tr = node.parentNode;
                switch (nodeName) {
                    case 'TH':
                        let parent = tr.parentNode;
                        subClass = 'Header';
                        if (parent.nodeName == 'TFOOT') {
                            subClass = 'Footer';
                        }
                        break;
                    case 'TD':
                        let index = Array.prototype.indexOf.call(tr.children, node);
                        // console.log('index =', index);
                        if (index == 0) {
                            subClass = 'ItemNum';
                        } else {
                            subClass = 'Cell';
                        }
                        break;
                    case 'Scrollbar':
                        subClass = 'Scrollbar';
                        break;
                    default:
                    // console.log('');
                }

                activeTarget.class = obj.widgetType;
                activeTarget.subClass = subClass;
            }
            break;
        case 'Table Header':
            {
                activeTarget.class = 'Table';
                activeTarget.subClass = 'Header';
                let parent = UserInput.Target.parentNode;
                let queryObj = jQuery(parent).closest(`[id^="${System.IdPrefix}_"]`); // find table
                let objId = queryObj[0].getAttribute('id'); // table ID
                UserInput.ActiveObjID = objId;
            }
            break;
        case 'tree':
            {
                activeTarget.class = 'Tree';

                let node = event.target;
                let nodeClass = node.getAttribute('class');
                let nodeName = node.nodeName;
                if (nodeClass.includes('icon')) {
                    activeTarget.subClass = 'Icon';
                } else {
                    activeTarget.subClass = 'Tree';
                }
            }
            break;
        case 'Tab Button':
            {
                activeTarget.class = 'Tab';
                activeTarget.subClass = 'Tab Button'; // Content
            }
            break;
        case 'title-button':
            {
                activeTarget.class = 'Section Title';

                let node = event.target;
                let nodeClass = node.getAttribute('class');
                let nodeName = node.nodeName;
                // console.log('nodeClass =', nodeClass);
                switch (nodeClass) {
                    case 'p_sectionTitle_holder': // Title本體
                        activeTarget.subClass = 'Title';
                        break;
                    case 'p_sectionTitle_text': // 文字
                        activeTarget.subClass = 'Text';
                        break;
                    case 'p_sectionTitle_item p_sectionTitle_button': // 右側Button
                        activeTarget.subClass = 'Button';
                        break;
                    case 'p_sectionTitle_item p_sectionTitle_color': // Color
                        activeTarget.subClass = 'Color';
                        break;
                    default:
                        if (nodeName == 'I') { // 右側Button 判斷Method 2
                            activeTarget.subClass = 'Button';
                        }
                }
            }
            break;
        case 'ST-Button':
            activeTarget.class = 'Section Title';
            activeTarget.subClass = 'Button';
            break;
        case 'button':
            {
                let node = event.target;
                let nodeName = node.nodeName;
                if (nodeName == 'A' ||
                    nodeName == 'SPAN' ||
                    nodeName == 'I') { // 點到<a> / 文字 / Icon 才算點到按鈕 ( 跟Component設計有關 )
                    activeTarget.class = 'Button';
                    activeTarget.subClass = 'Button';
                }
            }
            break;
        case 'calendar':
            {
                activeTarget.class = 'Calendar';

                let node = event.target;
                // if (UserInput.Status == 'Mousedown') { console.log('node =', node); }
                const classList = node.classList;

                if (classList.contains('fc-event') || classList.contains('fc-event-main')) {
                    let functionalArea = node.closest('.external-events');
                    if (functionalArea) {
                        activeTarget.subClass = 'External Events';
                    } else {
                        activeTarget.subClass = 'Event';
                    }
                } else if (classList.contains('fc-button') ||
                    (classList.contains('fc-icon') && node.parentNode.nodeName == 'BUTTON')) {
                    activeTarget.subClass = 'Button';
                } else if (classList.contains('external-events')) {
                    activeTarget.subClass = 'Functional Area';
                } else {
                    activeTarget.subClass = 'Calendar';
                }
            }
            break;
        case 'form':
            {
                activeTarget.class = 'Form';

                let node = event.target;
                // console.log('form node =', node);
                let nodeName = node.nodeName;
                // console.log('nodeName =', nodeName);
                switch (nodeName) {
                    case 'LABEL':
                        activeTarget.subClass = 'Label';
                        break;
                    case 'INPUT':
                        let type = node.getAttribute('type');
                        switch (type) {
                            case 'text':
                                activeTarget.subClass = 'Text';
                                break;
                            case 'email':
                                activeTarget.subClass = 'Email';
                                break;
                            case 'url':
                                activeTarget.subClass = 'URL';
                                break;
                            case 'tel':
                                activeTarget.subClass = 'Tel';
                                break;
                            case 'date':
                                activeTarget.subClass = 'Date';
                                break;
                            case 'time':
                                activeTarget.subClass = 'Time';
                                break;
                            case 'checkbox':
                                activeTarget.subClass = 'Checkbox';
                                break;
                            case 'radio':
                                activeTarget.subClass = 'Radio';
                                break;
                            case 'color':
                                activeTarget.subClass = 'Color';
                                break;
                            case 'number':
                                activeTarget.subClass = 'Number';
                                break;
                            case 'file':
                                activeTarget.subClass = 'File Browser';
                                break;
                            case 'password':
                                activeTarget.subClass = 'Password';
                                break;
                            default:
                            // console.log('');
                        }
                        break;
                    case 'SELECT':
                        activeTarget.subClass = 'Select';
                        break;
                    case 'TEXTAREA':
                        activeTarget.subClass = 'Textarea';
                        break;
                    case 'DIV':
                        break;
                    default:
                        activeTarget.subClass = 'Form';
                }
            }
            break;
        case 'Form Field':
            {
                activeTarget.class = 'Form';

                let node = event.target;
                // console.log('Form Field node =', node);
                let nodeName = node.nodeName;
                switch (nodeName) {
                    case 'LABEL':
                        activeTarget.subClass = 'Label';
                        break;
                    case 'INPUT':
                        let type = node.getAttribute('type');
                        switch (type) {
                            case 'text':
                                activeTarget.subClass = 'Text';
                                break;
                            case 'email':
                                activeTarget.subClass = 'Email';
                                break;
                            case 'url':
                                activeTarget.subClass = 'URL';
                                break;
                            case 'tel':
                                activeTarget.subClass = 'Tel';
                                break;
                            case 'month':
                                activeTarget.subClass = 'Month';
                                break;
                            case 'date':
                                activeTarget.subClass = 'Date';
                                break;
                            case 'time':
                                activeTarget.subClass = 'Time';
                            case 'datetime-local':
                                activeTarget.subClass = 'DateTime';
                                break;
                            case 'checkbox':
                                activeTarget.subClass = 'Checkbox';
                                break;
                            case 'radio':
                                activeTarget.subClass = 'Radio';
                                break;
                            case 'color':
                                activeTarget.subClass = 'Color';
                                break;
                            case 'number':
                                activeTarget.subClass = 'Number';
                                break;
                            case 'file':
                                activeTarget.subClass = 'File Browser';
                                break;
                            case 'password':
                                activeTarget.subClass = 'Password';
                                break;
                            default:
                            // console.log('');
                        }
                        break;
                    case 'SELECT':
                        activeTarget.subClass = 'Select';
                        break;
                    case 'TEXTAREA':
                        activeTarget.subClass = 'Textarea';
                        break;
                    case 'A':
                    case 'I':
                    case 'BUTTON':
                        let fieldType = getElementorFieldTypeByClassList(queryObjClassList);
                        activeTarget.subClass = fieldType;
                        break;
                    default:
                    // console.log('');
                }
                // activeTarget.subClass = 'Toggle';
                // activeTarget.subClass = 'Divider';
            }
            break;

        case 'tabs': // 目前這個沒設ID，不會有這Case
            break;
        // ---------- 未完成
        case 'card':
            {
                let node = event.target;
                let nodeName = node.nodeName;
                // console.log('nodeName =', nodeName);

                activeTarget.class = 'Card';
                activeTarget.subClass = 'Card';
                activeTarget.subClass = 'Image';
                activeTarget.subClass = 'Text';
            }
            break;
        case 'text':
            {
                let node = event.target;
                let nodeName = node.nodeName;
                // console.log('nodeName =', nodeName);

                activeTarget.class = 'Text';
                activeTarget.subClass = 'Text';
            }
            break;
        case 'image':
            {
                let node = event.target;
                let nodeName = node.nodeName;
                // console.log('nodeName =', nodeName);

                activeTarget.class = 'Image';
                activeTarget.subClass = 'Image';
            }
            break;
        case 'video':
            {
                let node = event.target;
                let nodeName = node.nodeName;
                // console.log('nodeName =', nodeName);

                activeTarget.class = 'Video';
                activeTarget.subClass = 'Video';
            }
            break;
        default:
    }
    return activeTarget;

    function getElementorFieldTypeByClassList(classList) {
        let fieldType = null;
        for (let i = 0; i < classList.length; i++) {
            if (classList[i].includes('elementor-field-type-')) {
                let class_split = classList[i].split('-');
                fieldType = class_split.pop();
                break;
            }
        }
        return fieldType;
    }
}