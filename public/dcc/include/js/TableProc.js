jQuery(document).on('tableAppearanceChange', function (event, tableId, srcFunction) {
    // logWithBG(`tableAppearanceChange : ${tableId}`);
    // ----- Assign Row ID
    let allTr = document.querySelectorAll(`#${tableId} table[id] tbody tr`);
    for (let i = 0; i < allTr.length; i++) {
        let tr = allTr[i];
        let rowId = tr.getAttribute('rowId');
        if (!rowId) {
            tr.setAttribute('rowId', generateTemporaryId('noPrefix'));
        }
    }
    { // 保險起見有人沒用tableResize
        let tbody = document.querySelector(`#${tableId} table[id] tbody`);
        if (isTableHasData(tableId)) { // 有值 > 若表格有dataTables_empty則刪除
            let empty = tbody.querySelector('.dataTables_empty');
            if (empty) {
                let tr = empty.closest('tr');
                tr.remove();
            }
        } else {
            let empty = tbody.querySelector('.dataTables_empty');
            if (empty) {
                // 已有，不再加
            } else {
                tableAddEmptyFlag(tableId);
            }
        }
    }
});
// ------------------------------ Span ------------------------------
function tableSetSpan(tableId) { // New ver Span // for tbody only (Use_jQuery)
    if (!isTableHasData(tableId)) { return; } // 沒資料(空表)不用合併
    tableResetSpanFloatLabel(tableId);
    // find set span row & col range
    let rowStart;
    let rowEnd;
    let colStart;
    let colEnd;

    let classList = jQuery(`#${tableId} table[id]`).prop('classList');
    classList.forEach(function (customClass) {
        if (customClass.includes('setSpanRange:')) {
            let customClassSplit = customClass.split('setSpanRange:');
            if (customClassSplit.length == 2) {
                let params = customClassSplit[1].split('-');
                if (params.length == 4) {
                    // 分離參數, 無法轉換成數字會顯示為NaN
                    rowStart = parseInt(params[0]);
                    rowEnd = parseInt(params[1]);
                    colStart = parseInt(params[2]);
                    colEnd = parseInt(params[3]);
                }
            }
        }
    });
    // console.log(rowStart, rowEnd, colStart, colEnd);
    setSpan(jQuery(`#${tableId} table[id] tbody`), colEnd);
}
function setSpan(target, colEnd, newFormat = false) { // (直向相同先Span)(未加往橫計算) // New ver Span // colEnd不填則預設全部 (Use_jQuery)
    if (User.currUserID == '002') {
        if (target.length > 0) { target = target[0]; } // 相容input為jQuery來的

        let rows = target.querySelectorAll(':scope > tr'); // :scope 只選取直接子層
        let row_cnt = rows.length;

        let cellTag = 'td';
        // let col_cnt = jQuery(rows[0]).children().length;
        let col_cnt = rows[0].querySelectorAll(`:scope > ${cellTag}`).length;
        // console.log('col_cnt=', col_cnt);
        // ---------------------
        let startRow = 0;
        let startColumn = 1; // 第0個為項次，不用合併
        let endRow = row_cnt;
        let endColumn = col_cnt;
        if (isValidValue(colEnd)) {
            endColumn = colEnd;
        }
        // ---------------------
        let isThead = false;
        let targetNodeName = target.nodeName;
        if (targetNodeName == 'THEAD') {
            isThead = true;
            cellTag = 'th';
            startColumn = 0;
        }

        for (let r = startRow; r < endRow; r++) {
            let cols = rows[r].querySelectorAll(`:scope > ${cellTag}`); // cols = jQuery(rows[r]).find('td');
            for (let c = startColumn; c < endColumn; c++) {
                // ----- 從這開始找跟cell[r,c]相同的值
                let childrenTagName = cols[c].children[0]?.tagName; // jQuery(cols[c]).children().prop("tagName")
                if ((cols[c].innerHTML == '') ||
                    (['INPUT', 'TEXTAREA', 'SELECT', 'A'].includes(childrenTagName)) ||
                    // (rows[r].getAttribute('hidden-row') == 1)
                    (rows[r].classList.contains('hidden-row')) ||
                    (cols[c].classList.contains('hidden-col'))
                ) {
                    // 不合併
                } else if (cols[c].getAttribute('willremove') == null) {
                    let start_r = r;
                    let start_c = c;
                    let end_r = r;
                    let end_c = c;
                    let string_this = cols[c].innerHTML; // original
                    let hideRowCnt = 0;
                    // ----- 比所有Row第一個 (找左下角的點)
                    for (let ri = r; ri < endRow; ri++) {
                        let nextCell = rows[ri].cells[c];
                        if (nextCell.innerHTML == '') { // 若下一個是空值 > 不用繼續比對
                            break;
                        } else { // 下一個有值
                            let leftCellRes; // 階層式合併用，依據左邊Cell決定要不要合併
                            if ((c - 1) == 0) {
                                // 項次
                                leftCellRes = true;
                            } else {
                                let leftCell = rows[ri].cells[c - 1];
                                // console.log('leftCell =', leftCell);
                                let hasRowSpan = leftCell.getAttribute('rowspan');
                                let hasColSpan = leftCell.getAttribute('colspan');
                                let willremove = leftCell.getAttribute('willremove');
                                let lastChildNodeName = (leftCell.lastChild) ? leftCell.lastChild.nodeName : null;

                                let isIgnoreType = (
                                    lastChildNodeName == 'INPUT' ||
                                    lastChildNodeName == 'SELECT' ||
                                    lastChildNodeName == 'A' ||
                                    leftCell.querySelector('.radioGroup') != null
                                );
                                leftCellRes = (
                                    (hasRowSpan > 1) ||
                                    (hasColSpan > 1) ||
                                    (willremove !== null) ||
                                    isIgnoreType
                                );
                            }

                            let string_next = nextCell.innerHTML;
                            if ((string_next == string_this) && // 下一個是相同值 > 繼續比對
                                leftCellRes) { // 若左邊有span、左邊有隱藏、左邊是特定Type > 繼續比對
                                end_r = ri;

                                if (rows[ri].classList.contains('hidden-row')) { // 計算過程中有幾Row隱藏中 // (rows[ri].getAttribute('hidden-row') == 1)
                                    hideRowCnt++;
                                }
                            } else { // 下一個是不同的值 > 不用繼續比對
                                break;
                            }
                        }
                    }

                    for (let rj = r; rj < (r + end_r - start_r + 1); rj++) {
                        // let colTemp = jQuery(rows[rj]).find('td');
                        let colTemp = jQuery(rows[rj]).children();
                        for (let cj = c; cj < (c + end_c - start_c + 1); cj++) {
                            if ((rj == r) & (cj == c)) {
                            } else {
                                colTemp[cj].setAttribute('willremove', 1);
                            }
                        }
                    }
                    let resultCol = jQuery(rows[start_r]).children();
                    let rowspan = end_r - start_r + 1 - hideRowCnt;
                    if (rowspan > 1) {
                        resultCol[start_c].setAttribute('rowspan', rowspan);
                        jQuery(resultCol[start_c]).append(`<tdfloatlabel class="tableTdForFloat">${string_this}</tdfloatlabel>`);
                    }
                    let colspan = end_c - start_c + 1;
                    if (colspan > 1) {
                        resultCol[start_c].setAttribute('colspan', colspan);
                    }
                }
            }
        }

        jQuery(target).find("[willremove='1']").each(function (index) {
            // jQuery(this).remove();
            jQuery(this).removeAttr('willremove');
            jQuery(this).css('display', 'none');
        });
    } else {
        let rows = jQuery(target).children(); // cause bugs // 可用tr.querySelectorAll('th, td');試試
        let cols = new Array();
        let row_cnt = rows.length;
        // let col_cnt = jQuery(rows[0]).find(jQuery("td")).length;
        let col_cnt = jQuery(rows[0]).children().length;
        // console.log('col_cnt=', col_cnt);
        let string_this, string_next, start_r = 0, start_c = 0, end_r = 0, end_c = 0;
        // ---------------------
        let startRow = 0;
        let startColumn = 1; // 第0個為項次，不用合併
        let endRow = row_cnt;
        let endColumn = col_cnt;
        if (isValidValue(colEnd)) {
            endColumn = colEnd;
        }
        // ---------------------
        let colTemp, resultCol;

        for (let r = startRow; r < endRow; r++) {
            // cols = jQuery(rows[r]).find('td');
            cols = jQuery(rows[r]).children();
            for (let c = startColumn; c < endColumn; c++) {
                // 從這開始找跟cell[r,c]相同的值
                if ((cols[c].innerHTML == '') ||
                    (jQuery(cols[c]).children().prop("tagName") == 'INPUT') ||
                    (jQuery(cols[c]).children().prop("tagName") == 'TEXTAREA') ||
                    (jQuery(cols[c]).children().prop("tagName") == 'SELECT') ||
                    (jQuery(cols[c]).children().prop("tagName") == 'A') ||
                    // (rows[r].getAttribute('hidden-row') == 1)
                    (rows[r].classList.contains('hidden-row'))
                ) {
                    // 不合併
                } else if (cols[c].getAttribute('willremove') == null) {
                    start_r = r;
                    start_c = c;
                    end_r = r;
                    end_c = c;
                    string_this = cols[c].innerHTML; // original
                    let hideRowCnt = 0;
                    for (let ri = r; ri < endRow; ri++) {
                        // 比所有Row第一個 (找左下角的點)
                        let nextCell = rows[ri].cells[c];
                        if (nextCell.innerHTML == '') { // 若下一個是空值 > 不用繼續比對
                            break;
                        } else { // 下一個有值
                            let leftCellRes; // 階層式合併用，依據左邊Cell決定要不要合併
                            if ((c - 1) == 0) {
                                // 項次
                                leftCellRes = true;
                            } else {
                                let leftCell = rows[ri].cells[c - 1];
                                // console.log('leftCell =', leftCell);
                                let hasRowSpan = leftCell.getAttribute('rowspan');
                                let hasColSpan = leftCell.getAttribute('colspan');
                                let willremove = leftCell.getAttribute('willremove');
                                let lastChildNodeName = (leftCell.lastChild) ? leftCell.lastChild.nodeName : null;
                                let isIgnoreType = (
                                    lastChildNodeName == 'INPUT' ||
                                    lastChildNodeName == 'SELECT' ||
                                    lastChildNodeName == 'A' ||
                                    leftCell.querySelector('.radioGroup') != null
                                );
                                leftCellRes = (
                                    (hasRowSpan > 1) ||
                                    (hasColSpan > 1) ||
                                    (willremove !== null) ||
                                    isIgnoreType
                                );
                            }

                            string_next = nextCell.innerHTML;
                            if ((string_next == string_this) && // 下一個是相同值 > 繼續比對
                                leftCellRes) { // 若左邊有span、左邊有隱藏、左邊是特定Type > 繼續比對
                                end_r = ri;

                                if (rows[ri].classList.contains('hidden-row')) { // 計算過程中有幾Row隱藏中 // (rows[ri].getAttribute('hidden-row') == 1)
                                    hideRowCnt++;
                                }
                            } else { // 下一個是不同的值 > 不用繼續比對
                                break;
                            }
                        }
                    }

                    for (let rj = r; rj < (r + end_r - start_r + 1); rj++) {
                        // colTemp = jQuery(rows[rj]).find('td');
                        colTemp = jQuery(rows[rj]).children();
                        for (let cj = c; cj < (c + end_c - start_c + 1); cj++) {
                            if ((rj == r) & (cj == c)) {
                            } else {
                                colTemp[cj].setAttribute('willremove', 1);
                            }
                        }
                    }
                    resultCol = jQuery(rows[start_r]).children();
                    let rowspan = end_r - start_r + 1 - hideRowCnt;
                    if (rowspan > 1) {
                        resultCol[start_c].setAttribute('rowspan', rowspan);
                        jQuery(resultCol[start_c]).append(`<tdfloatlabel class="tableTdForFloat">${string_this}</tdfloatlabel>`);
                    }
                    let colspan = end_c - start_c + 1;
                    if (colspan > 1) {
                        resultCol[start_c].setAttribute('colspan', colspan);
                    }

                }
            }
        }

        jQuery(target).find("[willremove='1']").each(function (index) {
            // jQuery(this).remove();
            jQuery(this).removeAttr('willremove');
            jQuery(this).css('display', 'none');
        });
    }
}
function setThSpan(target, newFormat = false) { // (橫向相同先Span) // New or Old
    let rows = jQuery(target).children(); // tr // cause bugs
    let row_cnt = rows.length;
    // let col_cnt = jQuery(rows[0]).find(jQuery("td")).length;
    let col_cnt = jQuery(rows[0]).children().length;
    // console.log('col_cnt=', col_cnt);
    let string_this, string_next, start_r = 0, start_c = 0, end_r = 0, end_c = 0;
    let flag = true; // 要不要繼續找
    // ---------------------
    let startRow = 0;
    let startColumn = 0;
    let endRow = row_cnt;
    let endColumn = col_cnt;
    // ---------------------
    let colTemp, resultCol;

    for (let r = startRow; r < endRow; r++) {
        // cols = jQuery(rows[r]).find('td');
        let cols = jQuery(rows[r]).children(); // th
        for (let c = startColumn; c < endColumn; c++) {
            if ((cols[c].innerHTML == '') ||
                (jQuery(cols[c]).children().prop('tagName') == 'INPUT')
            ) {
                // 不合併
            } else if (cols[c].getAttribute('willremove') == null) {
                start_r = r;
                start_c = c;
                string_this = cols[c].innerHTML; // original

                let hideColCnt = 0;

                for (let ri = r; ri < endRow; ri++) {
                    // colTemp = jQuery(rows[ri]).find('td');
                    colTemp = jQuery(rows[ri]).children();

                    if (flag) { // 找右上的點 (end_c)
                        for (let ci = c; ci < endColumn; ci++) {


                            if (colTemp[ci].innerHTML == '') { // 下一個為空，不繼續比對
                                flag = false;
                                break;
                            } else {
                                string_next = colTemp[ci].innerHTML;
                                if (string_next == string_this) {
                                    end_c = ci;
                                } else { // 下一個字不相同，不繼續比對
                                    flag = false;
                                    break;
                                }
                            }
                        }
                    }

                    if (colTemp[end_c].innerHTML == '') {
                        flag = true;
                        break;
                    } else {
                        string_next = colTemp[end_c].innerHTML;
                        if (string_next == string_this) {
                            end_r = ri;
                        } else {
                            flag = true;
                            break;
                        }
                    }
                }

                for (let rj = r; rj < (r + end_r - start_r + 1); rj++) {
                    // colTemp = jQuery(rows[rj]).find('td');
                    colTemp = jQuery(rows[rj]).children();
                    for (let cj = c; cj < (c + end_c - start_c + 1); cj++) {
                        if ((rj == r) & (cj == c)) {
                        } else {
                            if (colTemp[cj].classList.contains('hidden-col')) { // 計算過程中有幾Column隱藏中
                                hideColCnt++;
                            }
                            colTemp[cj].setAttribute('willremove', 1);
                        }
                    }
                }
                flag = true;
                // resultCol = jQuery(rows[start_r]).find('td');
                resultCol = jQuery(rows[start_r]).children();
                // if (hideColCnt > 0) {
                //     console.log('resultCol[start_c] =', resultCol[start_c]);
                //     console.log('hideColCnt =', hideColCnt);
                // }
                resultCol[start_c].setAttribute('rowspan', end_r - start_r + 1);
                resultCol[start_c].setAttribute('colspan', end_c - start_c + 1 - hideColCnt);
            }
        }
    }

    jQuery(target).find("[willremove='1']").each(function (index) {
        if (newFormat) {
            jQuery(this).removeAttr('willremove');
            jQuery(this).css('display', 'none');
        } else {
            jQuery(this).remove();
        }
    });
    if (newFormat) {
        target.setAttribute('set-span-ver', 'new');
    } else {
        target.setAttribute('set-span-ver', 'old');
    }
}
// Remove Span
function tableRemoveSpan(tableId, position = 'body') { // New ver Span
    tableResetSpanFloatLabel(tableId);

    let table, itemWrowspan, itemWcolspan, allCell;
    switch (position) {
        case 'head':
            table = document.querySelector(`#${tableId} table[id] thead`);
            itemWrowspan = table.querySelectorAll('th[rowspan]');
            itemWcolspan = table.querySelectorAll('th[colspan]');
            allCell = table.querySelectorAll('th');
            break;
        case 'body':
            table = document.querySelector(`#${tableId} table[id] tbody`);
            itemWrowspan = table.querySelectorAll('td[rowspan]');
            itemWcolspan = table.querySelectorAll('td[colspan]');
            allCell = table.querySelectorAll('td');
            break;
        default:
        // console.log('');
    }
    for (let i = 0; i < itemWrowspan.length; i++) {
        itemWrowspan[i].removeAttribute('rowspan');
    }
    for (let i = 0; i < itemWcolspan.length; i++) {
        itemWcolspan[i].removeAttribute('colspan');
    }
    for (let i = 0; i < allCell.length; i++) {
        allCell[i].style['display'] = '';
    }
}
function removeNewThSpan(thead) { // New ver Span
    let itemWrowspan, itemWcolspan, allCell;

    itemWrowspan = thead.querySelectorAll('th[rowspan]');
    itemWcolspan = thead.querySelectorAll('th[colspan]');
    allCell = thead.querySelectorAll('th');
    for (let i = 0; i < itemWrowspan.length; i++) {
        itemWrowspan[i].removeAttribute('rowspan');
    }
    for (let i = 0; i < itemWcolspan.length; i++) {
        itemWcolspan[i].removeAttribute('colspan');
    }
    for (let i = 0; i < allCell.length; i++) {
        allCell[i].style['display'] = '';
    }
    return thead;
}
// Cell
function tableCellSetSpan(selected) { // New ver Span
    // console.log('Set Cell Span =', selected);
    // Top-Left Item
    let topLeftItem = selected[0];

    let nodeName = topLeftItem.nodeName;
    let theadTbody;
    switch (nodeName) {
        case 'TH':
            theadTbody = 'thead';
            break;
        case 'TD':
            theadTbody = 'tbody';
            break;
        default:
        // console.log('');
    }

    let floatLabel = topLeftItem.querySelector('tdfloatlabel');
    if (floatLabel) { // 左上格原本就是合併儲存格
        floatLabel.remove();
    }
    // 以左上的字為顯示文字
    // let text = getTextWithoutChildNodes(topLeftItem);
    let text = topLeftItem.innerText;
    // console.log('text =', text);
    // Bottom-Right Item
    let bottomRightItem = selected[selected.length - 1];

    let allTr = topLeftItem.closest(theadTbody).children;

    let tlRow = topLeftItem.closest('tr');
    let tlRowInd = Array.from(allTr).indexOf(tlRow);
    let tlColInd = getColumnInd(topLeftItem);

    let brRow = bottomRightItem.closest('tr');
    let brRowInd = Array.from(allTr).indexOf(brRow);
    let brColInd = getColumnInd(bottomRightItem);

    // console.log(`[${tlRowInd},${tlColInd}] to [${brRowInd},${brColInd}]`);

    let rowSpan = brRowInd - tlRowInd + 1;
    let colSpan = brColInd - tlColInd + 1;
    if (rowSpan > 1) {
        topLeftItem.setAttribute('rowspan', rowSpan);
    }
    if (colSpan > 1) {
        topLeftItem.setAttribute('colspan', colSpan);
    }

    for (let i = 1; i < selected.length; i++) {
        // Hide項目內容設相同
        selected[i].innerHTML = selected[0].innerHTML;
        selected[i].style['display'] = 'none';
    }

     {
        let tdfloatlabel = document.createElement('tdfloatlabel');
        tdfloatlabel.setAttribute('class', 'tableTdForFloat');
        tdfloatlabel.innerHTML = text.replaceAll('\n', '<br>');
        topLeftItem.appendChild(tdfloatlabel);
        // console.log('topLeftItem =', topLeftItem);
    }

    function getColumnInd(cell) {
        let colInd = null;
        let classStr = cell.getAttribute('class');
        let class_split = classStr.split(' ');
        for (let i = 0; i < class_split.length; i++) {
            if (class_split[i].includes('column-')) {
                colInd = parseInt(class_split[i].split('-')[1], 10);
            }
        }
        return colInd - 1;
    }
}
function tableCellRemoveSpan(selected) { // New ver Span
    console.log('Remove these Cell Span =', selected);
    for (let i = 0; i < selected.length; i++) {
        let node;
        let nodeName = selected[i].nodeName;
        if (nodeName != 'TH' && nodeName != 'TD') {
            let closestTHorTD = selected[i].closest('th, td');
            nodeName = closestTHorTD.nodeName;
            node = closestTHorTD;
        } else {
            node = selected[i];
        }

        // 移除tdfloatlabel
        let tdfloatlabel = node.getElementsByTagName('tdfloatlabel')[0];
        if (tdfloatlabel) {
            tdfloatlabel.remove();
        }

        selected[i].removeAttribute('rowspan');
        selected[i].removeAttribute('colspan');
        selected[i].style['display'] = '';
    }
}
// 
function tableResetSpanFloatLabel(tableId) {
    // jQuery(`#${tableId} table[id] .tableTdForFloat`).remove();
    let elementToRemove = document.querySelectorAll(`#${tableId} table[id] .tableTdForFloat`);
    for (let i = 0; i < elementToRemove.length; i++) {
        // let parent = elementToRemove[i].parentNode;
        // parent.removeChild(elementToRemove[i]);
        elementToRemove[i].remove();
    }
}
// Old ver Span
function tableSetTheadSpan(tableId) { // Old ver
    let thead = document.querySelectorAll(`#${tableId} thead`);
    for (let i = 0; i < thead.length; i++) {
        setThSpan(thead[i]);
    }
}
function tableRemoveTheadSpan(tableId) { // Old ver
    let thead = document.querySelectorAll(`#${tableId} thead`);
    for (let i = 0; i < thead.length; i++) {
        removeThSpan(thead[i]);
    }
}
function removeThSpan(thead) { // Old ver
    split_cols(thead);
    split_rows(thead);
    return thead;
    function split_rows(thead) {
        let tr = thead.querySelectorAll('tr');
        for (let r = 0; r < tr.length; r++) {
            let currRow = tr[r];
            let th = currRow.getElementsByTagName('th');
            for (let c = 0; c < th.length; c++) {
                let rows = th[c].getAttribute('rowspan');
                if (rows >= 2) {
                    // copy the cell
                    let item2 = th[c].cloneNode(true);
                    // Remove rowspan
                    th[c].removeAttribute('rowspan');
                    if (((rows) - 1) >= 2) {
                        item2.setAttribute('rowspan', (rows) - 1);
                    } else {
                        item2.removeAttribute('rowspan');
                    }

                    // last item's index in next row
                    let nextRow = currRow.nextElementSibling;
                    let childElements = nextRow.children;
                    let lastChildElement = childElements[childElements.length - 1];
                    let indexOfLastElement = Array.from(childElements).indexOf(lastChildElement);
                    if (indexOfLastElement < c) {
                        let nextRow = currRow.nextElementSibling;
                        nextRow.appendChild(item2);
                    } else {
                        // intermediate cell insertion
                        let nextRow = currRow.nextElementSibling;
                        let childElements = nextRow.children;
                        nextRow.insertBefore(item2, childElements[c]);
                    }
                }
            }
        }
    }
    function split_cols(thead) {
        let tr = thead.querySelectorAll('tr');
        for (let r = 0; r < tr.length; r++) {
            let th = tr[r].getElementsByTagName('th');
            for (let c = 0; c < th.length; c++) {
                let cols = th[c].getAttribute('colspan');
                if (cols >= 2) {
                    // copy the cell
                    let copiedCell = th[c].cloneNode(true);
                    // Remove colspan
                    th[c].removeAttribute('colspan');
                    copiedCell.setAttribute('colspan', (cols) - 1);
                    let parent = th[c].parentNode;
                    // Insert item2 after item1
                    parent.insertBefore(copiedCell, th[c].nextSibling);
                }
            }
        }
    }
}
// ------------------------------  ------------------------------
function tableGetHeaderID(tableId) {
    // console.log('tableGetHeaderID :', tableId);
    let header = document.querySelector(`#${tableId} table[id] thead`);
    // console.log('header =', header);
    let copyTh = header.cloneNode(true);
    // let thead = removeThSpan(copyTh);
    let thead;
    if (Page.specific == 'LayoutEditor' || copyTh.getAttribute('set-span-ver') == 'new') {
        thead = removeNewThSpan(copyTh);
    } else {
        thead = removeThSpan(copyTh);
    }

    // get header
    let tHeadRow = thead.querySelectorAll('tr');
    // console.log('tHeadRow=', tHeadRow);
    tHeadRow = tHeadRow[tHeadRow.length - 1];
    // console.log('tHeadRow last=', tHeadRow);
    let tHeadCols = tHeadRow.querySelectorAll('th');
    // console.log('tHeadCols=', tHeadCols);
    let tHeadColKeys = [];
    let tHeadColCustomType = [];
    let tHeadColCustomSource = [];
    let tHeadColCustomAlignment = [];
    let tHeadColCustomSetting = [];
    let tHeadColCustomRequirement = [];
    let tHeadColGeneralFunction = [];
    let tHeadColText = [];
    for (let col = 0; col < tHeadCols.length; col++) {
        let currCol = tHeadCols[col];
        // console.log('currCol=', currCol);
        let divElements = currCol.querySelectorAll('div');
        let currColDiv = divElements[divElements.length - 1];
        // console.log('currColDiv=', currColDiv);
        if (currColDiv) {
            tHeadColKeys.push(currColDiv.getAttribute('id'));
            tHeadColCustomType.push(currColDiv.getAttribute('CustomType'));
            tHeadColCustomSource.push(currColDiv.getAttribute('customSource'));
            tHeadColCustomAlignment.push(currColDiv.getAttribute('CustomAlignment'));
            tHeadColCustomSetting.push(currColDiv.getAttribute('CustomSetting'));
            tHeadColCustomRequirement.push(currColDiv.getAttribute('isRequired'));
            tHeadColGeneralFunction.push(currColDiv.getAttribute('generalFunction'));
            tHeadColText.push(currColDiv.textContent);
        } else {
            tHeadColKeys.push(null);
            tHeadColCustomType.push(null);
            tHeadColCustomSource.push(null);
            tHeadColCustomAlignment.push(null);
            tHeadColCustomSetting.push(null);
            tHeadColCustomRequirement.push(null);
            tHeadColGeneralFunction.push(null);
            tHeadColText.push(null);
        }
    }
    let res = {
        colKeys: tHeadColKeys,
        CustomType: tHeadColCustomType,
        CustomSource: tHeadColCustomSource,
        CustomAlignment: tHeadColCustomAlignment,
        CustomSetting: tHeadColCustomSetting,
        isRequired: tHeadColCustomRequirement,
        generalFunction: tHeadColGeneralFunction,
        text: tHeadColText,
    };
    // console.log('res=', res);
    return res;
}
function cloneTableID(tableId) {
    let target = `#${tableId} table[id]`;
    let table = document.querySelectorAll(target);
    table = table[0];
    let copyTable = table.cloneNode(true);
    // console.log('copyTable =', copyTable);

    let tbody = copyTable.getElementsByTagName('tbody')[0];
    // console.log('tbody =', tbody);
    let rows = tbody.querySelectorAll('tr');
    // console.log('rows =', rows);
    for (let row = 0; row < rows.length; row++) {
        let currRow = rows[row];
        let cols = currRow.querySelectorAll('td');
        for (let col = 0; col < cols.length; col++) {
            let currCol = cols[col];
            let lastChild = currCol.lastChild;
            if (lastChild) {
                let nodeName = lastChild.nodeName;
                // console.log('nodeName=', nodeName);
                switch (nodeName) {
                    case 'SELECT':
                        let select = table.querySelectorAll(`tr:nth-child(${row + 1}) td:nth-child(${col + 1}) select`);
                        let srcVal = select[0].value;
                        // console.log('srcVal =', srcVal);
                        // console.log('lastChild =', lastChild);
                        lastChild.value = srcVal;
                        break;
                    default:
                        break;
                }
            }
        }
    }
    return copyTable;
}
function cloneTable(table) {
    // let copyTable = jQuery(target).clone();
    let copyTable = jQuery(table).clone();

    let tbody = jQuery(copyTable).find('tbody');
    let rows = jQuery(tbody).find('tr');
    for (let row = 0; row < rows.length; row++) {
        let currRow = rows[row];
        let cols = jQuery(currRow).find('td');
        for (let col = 0; col < cols.length; col++) {
            let currCol = cols[col];
            let lastChild = currCol.lastChild;
            if (lastChild) {
                let nodeName = lastChild.nodeName;
                // console.log('nodeName=', nodeName);
                switch (nodeName) {
                    case 'SELECT':
                        let srcVal = jQuery(table).find(`tr:nth-child(${row + 1}) td:nth-child(${col + 1}) select`).val();
                        jQuery(lastChild).val(srcVal);
                        break;
                    default:
                        break;
                }
            }
        }
    }
    return copyTable;
}
// ------------------------------ Empty ------------------------------
function isTableHasData(tableId) {
    let hasData = false;
    let allTr = document.querySelectorAll(`#${tableId} table[id] tbody tr`);
    for (let i = 0; i < allTr.length; i++) {
        let tr = allTr[i];
        if (tr.querySelector('.dataTables_empty')) {
            // 空表Flag，跳過
        } else {
            hasData = true;
        }
    }
    return hasData;
}
function tableAddEmptyFlag(tableId) {
    // logWithBG('tableAddEmptyFlag');
    let tbody = document.querySelector(`#${tableId} table[id] tbody`);
    let tr = document.createElement('tr');
    tr.className = 'odd';
    tr.style.setProperty('height', '50px');
    // --- td
    let td = document.createElement('td');
    td.className = 'dataTables_empty';
    td.textContent = 'No data available in table';
    let headerInfo = tableGetHeaderID(tableId);
    let colKeys = headerInfo.colKeys;
    td.setAttribute('colspan', colKeys.length);
    // td.setAttribute('valign', 'top'); // 為datatables預設，自製的話有需要?
    // --- Append
    tr.appendChild(td);
    tbody.appendChild(tr);
}
function tableRemoveEmptyFlag(tableId) {
    let dataTables_empty = document.querySelector(`#${tableId} .dataTables_empty`);
    if (dataTables_empty) {
        let tr = dataTables_empty.closest('tr');
        tr.remove();
    }
}
function emptyTableProc(tableId) {
    if (isTableHasData(tableId)) { return; }

    tableClearData(tableId);

    let table = document.querySelector(`#${tableId}`);
    if (table.classList.contains('summaryResultDisplay') ||
        table.getAttribute('lf-type') == 'summaryTable') // A2O
    // 舊判斷方式 : Page.isSummaryPage / Page.objIDs[tableId].isSummaryTable
    {
        // 沒有資料可顯示
        tableAddEmptyFlag(tableId);
    } else {
        // let dic = Page.objIDs[tableId].dictionary;
        let dic = getRamDic(tableId);
        let defaultValue = dic.DefaultValue;
        if (isValidId(defaultValue)) { // -#- 若預設資料從另一Object來
        } else if (defaultValue) { // 若有預設資料 > 放入
            tableClearData(tableId);
            defaultValue = JSON.parse(defaultValue);
            tableSetDataWithHierarchy(tableId, defaultValue);
            tableReadMode(tableId);
            tableSetSpan(tableId);
        } else {
            // get closest title
            let title = plGetClosestObj(tableId, 'title-button');
            let withPlus = isTitleWithPlus(title);
            if (withPlus) { // 若無預設資料 & 附近的Title有+ > 新增3個空Row
                tableClearData(tableId);
                tableAddRow(tableId);
                tableAddRow(tableId);
                tableAddRow(tableId);
                tableReadMode(tableId);
                let tr = table.querySelectorAll(`table[id] tbody tr`);
                for (let i = 0; i < tr.length; i++) {
                    tr[i].classList.add('defaultEmptyRow');
                }
            } else { // 附近的Title沒有+ (表格內容是流程帶出的) > 顯示Empty(不ClearData)
                tableAddEmptyFlag(tableId);
            }
        }
    }

    function isTitleWithPlus(title) {
        if (!title) { return; }
        let stBtns = getAllObjects(title.elements, 'ST-Button');
        let withPlus = false;
        for (let i = 0; i < stBtns.length; i++) {
            if (stBtns[i].settings && stBtns[i].settings.text.includes('fas fa-plus')) {
                withPlus = true;
            }
        }
        return withPlus;
    }
}
// ------------------------------ UI ------------------------------
function tableResize(tableId) {
    let allTh = document.querySelectorAll(`#${tableId} .dataTables_scrollHead th`);
    for (const th of allTh) {
        th.style.removeProperty('min-width');
    }

    jQuery(`#${tableId}`).resize();

    if (develop.isEditor) { return; }

    // 若Table無資料 > 加一 "No data available" Row
    // !!! dataTables_empty 是標在td !!!
    let tbody = document.querySelector(`#${tableId} table[id] tbody`);
    if (isTableHasData(tableId)) { // 有值 > 若表格有dataTables_empty則刪除
        let empty = tbody.querySelector('.dataTables_empty');
        if (empty) {
            let tr = empty.closest('tr');
            tr.remove();
        }
    } else {
        let empty = tbody.querySelector('.dataTables_empty');
        if (empty) {
            // 已有，不再加
        } else {
            tableAddEmptyFlag(tableId);
        }
    }
}
function resetItemNum(tableId) {
    // 第一個Index (當資料有分頁時會用到)
    let index = 1;

    let table = document.querySelector(`#${tableId} table[id] tbody`);
    // 如果第一個是 ItemNum
    let res = tableGetHeaderID(tableId);
    let colKeys = res['colKeys'];
    if (colKeys[0] == 'ItemNum') {
        let tr = table.querySelectorAll('tr:not(.sys-row)');
        for (let i = 0; i < tr.length; i++) {
            let firstTd = tr[i].querySelectorAll('td')[0];
            firstTd.lastChild.textContent = index;
            index++;
        }
    }
}
function resetHeaderNum(tableId) {
    let table = document.querySelector(`#${tableId} table[id] thead`);

    let startInd = 0; // 從第0 Column開始編號
    let index = 1; // 起始編號
    // 如果第一個是 ItemNum
    let res = tableGetHeaderID(tableId);
    let colKeys = res['colKeys'];
    if (colKeys[0] == 'ItemNum') {
        startInd = 1;
    }
    let tr = table.querySelectorAll('tr');
    for (let i = 0; i < tr.length; i++) {
        let th = tr[i].querySelectorAll('th');
        for (let j = startInd; j < th.length; j++) {
            th[j].lastChild.textContent = index;
            index++;
        }
    }
}
function tableCheckboxChanged(target) { // table裡的checkbox inline handler
    // --- 基本安全檢查
    if (!target) return;

    const type = target.type; // "checkbox" or "radio"

    // --- 自訂事件名稱
    let evtName = 'tableCheckboxChanged';
    if (type == 'radio') evtName = 'tableRadioChanged';

    // --- 建立自訂事件物件，複製原始事件資訊
    const customEvt = jQuery.Event(evtName, {
        target: target,
        // timeStamp: Date.now(), // 加上觸發時間
        bubbles: true, // 模擬冒泡 (可視情況)
        cancelable: true // 允許取消
    });

    // --- 附加資料
    let data = {
        type: type,
        checked: target.checked,               // 勾選狀態
        value: target.value || null,           // 若有 value
        id: target.id || null,                 // checkbox 的 id
        name: target.name || null,             // checkbox 的 name
        index: getRowIndex(target),            // 若在 <tr> 裡，回傳索引
        el: target,                            // 原始元素
        timeStamp: Date.now(),                 // 時間戳

        rowId: target.closest('tr').getAttribute('rowId'),
        tableId: target.closest('div[data-id]').id,
    };

    // --- 觸發全域事件
    jQuery(document).trigger(customEvt, data);
    // console.log(`[Event] ${evtName}`, data);

    // 🔸 若是 radio，可選擇再觸發同組變化
    if (false && target.type === 'radio' && target.name) {
        const radios = document.querySelectorAll(`input[type="radio"][name="${target.name}"]`);
        radios.forEach(r => {
            if (r !== target) {
                jQuery(document).trigger(customEvt, {
                    ...data,
                    checked: r.checked,
                    el: r,
                });
            }
        });
    }

    // =======================
    // ⭐ 小工具：取所在 tbody 的 tr 索引
    // =======================
    function getRowIndex(el) {
        const tr = el.closest('tr');
        if (!tr) return null;
        return Array.from(tr.parentElement.children).indexOf(tr);
    }
}
// ------------------------------ Data R/W ------------------------------
function tableGetDataWithHierarchy(tableId) {
    // console.log('tableGetDataWithHierarchy =', tableId);
    // get header
    let res = tableGetHeaderID(tableId);
    // console.log('tableGetHeaderID =', res);
    let tHeadColKeys = res.colKeys;
    if (tHeadColKeys.length == 0) { return null; } // 表示沒找到這張表
    // console.log('tHeadColKeys=', tHeadColKeys);
    let customType = res.CustomType;

    let copyTable = cloneTableID(tableId);
    // copyTable = removeSpan(copyTable); // 230527 remove，新的合併儲存格方式就不需要這
    let tbody = copyTable.getElementsByTagName('tbody')[0];
    // let rows = tbody.getElementsByTagName('tr');
    let rows = tbody.querySelectorAll('tr:not(.sys-row)');
    // console.log('rows =', rows);

    let tableData = [];
    for (let row = 0; row < rows.length; row++) {
        let currRow = rows[row];
        // console.log('currRow =', currRow);
        let dataTables_empty = currRow.querySelector(`.dataTables_empty`);
        if (dataTables_empty) continue;

        let classList = currRow.classList;
        if (classList.contains('clusterize-extra-row')) continue;

        let entry = {}; // 每Row的資料

        { // 底線開頭的資料(用程式另外存的)(如:DCC用的_targetPageId、_targetDocId、_targetShortcut)從tr的Attribute裡取出
            const attributes = currRow.attributes;
            for (let attr of attributes) {
                if (attr.name.startsWith('_')) {
                    entry[attr.name] = attr.value;
                }
            }
        }

        // ---------------------------------------------------------
        let cols = currRow.getElementsByTagName('td');
        let colsData = Object();

        // ----- 判斷從第幾col開始取資料
        let colStart = 0;
        /*
        let colStart = 1; // normal ignore header itemNum
        let summaryAction = getWindowAction();
        // console.log('cols[0] =', cols[0]);
        let lastChildNodeName = cols[0].lastChild.nodeName;
        // console.log('lastChildNodeName =', lastChildNodeName);
        if ((summaryAction == 'select') || // 若是跳出總表來選擇的狀況
            (Page.isSummaryPage == true) || // 若是總表
            lastChildNodeName == 'SPAN') { // 若項次裡藏有其他資訊 如ID
            colStart = 0;
        }
        */

        // ---------------------------------------------------------
        let dataArr = [];
        let isEmptyRow = currRow.classList.contains('defaultEmptyRow');
        for (let col = colStart; col < tHeadColKeys.length; col++) {
            let currCol = cols[col];
            colsData[tHeadColKeys[col]] = tableGetCellElementData(currCol); // 231207轉共用function
            // ---------------------------------------------------------
            let targetObjId = tHeadColKeys[col];
            let objIdValue = colsData[tHeadColKeys[col]];
            let fields = [targetObjId];
            if (isValidId(targetObjId)) {
                let objIdDataPath = ObjIDtoDbPath(targetObjId);
                fields = objIdDataPath.field.split('-');
            }
            putDataIntoEntry(entry, fields, objIdValue);
            if (isEmptyRow) {
                dataArr.push({
                    type: customType[col],
                    value: objIdValue
                });
            }
            // ---------------------------------------------------------
        }
        // console.log('entry =', structuredClone(entry));

        let hasData = true;
        if (isEmptyRow) { // 檢查是否為EmptyRow
            hasData = false;
            // 再檢查是否有被輸入Data
            for (let i = 0; i < dataArr.length; i++) {
                switch (dataArr[i].type) {
                    case 'text': // 有資料的CellWidgetType
                    case 'number':
                    case 'date':
                    case 'time':
                    case 'user':
                    case 'color':
                        // EmptyRow其中有一欄位有值則不再當EmptyRow
                        if (isValidValue(dataArr[i].value)) {
                            hasData = true;
                            break;
                        }
                        break;
                    default:
                    // 其他欄位都可能會有預設值 or 無值 > 不拿來做是不是EmptyRow的判斷
                }
            }
            if (hasData) { // 若原本為EmptyRow後來被輸入資料 > 移除EmptyRow class
                currRow.classList.remove('defaultEmptyRow');
            }

        }
        if (hasData) {
            let rowId = currRow.getAttribute('rowId');
            if (rowId) { entry._rowId = rowId; }
            tableData.push(entry);
        }
    }
    return tableData;
}
function tableRenderDataRow(tableInfo, data) {
    let headerInfo;
    if (isValidId(tableInfo)) { // input is Table ID
        headerInfo = tableGetHeaderID(tableInfo);
    } else {
        headerInfo = tableInfo;
    }
    const tHeadColKeys = headerInfo.colKeys;
    const customType = headerInfo.CustomType;
    const customAlignment = headerInfo.CustomAlignment;

    // ////////// mod trNum
    const tr = document.createElement('tr');
    // tr.setAttribute('class', mod);

    const currRowData = data;
    { // ----- 底線開頭的資料(用程式另外存的)(如:DCC用的_targetPageId、_targetDocId、_targetShortcut)放在tr的Attribute裡
        const keys = Object.keys(currRowData);
        // for (let i = 0; i < keys.length; i++) {
        for (const key of keys) {
            // let key = keys[i];
            // const isValidDataAttr = /^data-[a-z0-9\-]+$/.test(key);
            // console.log(key, '- isValidDataAttr =', isValidDataAttr);
            if (key.startsWith('_') && key != '_rowId') { // && isValidDataAttr
                tr.setAttribute(key, currRowData[key]);
            }
        }
    }

    // ----- Row ID
    let rowId = currRowData._rowId;
    if (rowId) tr.setAttribute('rowId', rowId);

    // 開始放資料
    for (let col = 0; col < tHeadColKeys.length; col++) {
        let key = tHeadColKeys[col];
        // console.log('key =', key);
        let alignment = customAlignment[col];
        switch (alignment) {
            case 'L':
                alignment = 'left';
                break;
            case 'C':
                alignment = 'center';
                break;
            case 'R':
                alignment = 'right';
                break;
            default:
                alignment = 'center';
        }

        const td = document.createElement('td');
        td.setAttribute('class', `column-${col + 1}`);

        if (key && ((key == 'ItemNum') || (key.toUpperCase() == 'ITEMNUM'))) { // 項次
            td.classList.add('item-num');
            /*
            let data = getValueIgnoreCase(currRowData, key); // 不分ItemNum Key的大小寫
            let summaryAction = getWindowAction();
            Page.summarySelect = (summaryAction == 'select') ? true : false;
            // console.log('summaryAction =', summaryAction);
            if (summaryAction == 'select') { // 跳出總表選擇 > 項次變Checkbox
                td.style.cssText = `text-align: ${alignment};`;

                let span = document.createElement('span');
                span.id = data;
                span.className = 'sumSelCheckbox';

                let checkbox = document.createElement('input');
                checkbox.setAttribute('type', 'checkbox');

                span.appendChild(checkbox);
                td.appendChild(span);
            } else if (data) { // 把Doc Name藏這
                let span = document.createElement('span');
                span.setAttribute('id', data);
                span.textContent = trNum + row + 1;
                td.appendChild(span);
            } else { // 單純加序號
                td.textContent = trNum + row + 1;
            }
            */
        } else { // 一般欄位
            let data = getObjectDataFromEntry(currRowData, key);
            td.style.cssText = `text-align: ${alignment};`;
            if (isValidValue(data)) {
                tableSetTdData(td, data, customType[col]); // 240518轉共用 
            }
        }

        tr.appendChild(td);
    }
    return tr;
}
function tableSetDataWithHierarchy(tableId, tableData) {
    // console.log('tableId =', tableId);
    // console.log('tableData =', tableData);

    let res = tableGetHeaderID(tableId);
    let tHeadColKeys = res.colKeys;
    // console.log('tHeadColKeys =', tHeadColKeys);
    let customType = res.CustomType; // column type
    let customAlignment = res.CustomAlignment;

    const table = document.getElementById(tableId);
    const tbody = table.getElementsByTagName('tbody')[0];
    let mod;

    let hasData = isTableHasData(tableId);
    let trNum;
    if (hasData)
        trNum = tbody.querySelectorAll('tr:not(.sys-row)').length;
    else
        trNum = 0;

    for (let row = 0; row < tableData.length; row++) {
        let currRowData = tableData[row];
        // console.log('currRowData =', currRowData);
        mod = (((row + trNum) % 2) == 0) ? 'even' : 'odd';

        let tr = document.createElement('tr');
        tr.setAttribute('class', mod);

        { // 底線開頭的資料(用程式另外存的)(如:DCC用的_targetPageId、_targetDocId、_targetShortcut)放在tr的Attribute裡
            let keys = Object.keys(currRowData);
            for (let i = 0; i < keys.length; i++) {
                let key = keys[i];
                // const isValidDataAttr = /^data-[a-z0-9\-]+$/.test(key);
                // console.log(key, '- isValidDataAttr =', isValidDataAttr);
                if (key.startsWith('_') && key != '_rowId') { // && isValidDataAttr
                    tr.setAttribute(key, currRowData[key]);
                }
            }
        }

        // Row ID
        let rowId = currRowData._rowId;
        if (rowId) { tr.setAttribute('rowId', rowId); }

        for (let col = 0; col < tHeadColKeys.length; col++) {
            let key = tHeadColKeys[col];
            // console.log('----- key =', key);
            let alignment = customAlignment[col];
            switch (alignment) {
                case 'L':
                    alignment = 'left';
                    break;
                case 'C':
                    alignment = 'center';
                    break;
                case 'R':
                    alignment = 'right';
                    break;
                default:
                    alignment = 'center';
            }

            let td = document.createElement('td');
            td.setAttribute('class', `column-${col + 1}`);

            if (key && ((key == 'ItemNum') || (key.toUpperCase() == 'ITEMNUM'))) { // 項次
                let data = getValueIgnoreCase(currRowData, key); // 不分ItemNum Key的大小寫
                let summaryAction = getWindowAction();
                Page.summarySelect = (summaryAction == 'select') ? true : false;
                // console.log('summaryAction =', summaryAction);
                if (summaryAction == 'select') { // 跳出總表選擇 > 項次變Checkbox
                    td.style.cssText = `text-align: ${alignment};`;

                    let span = document.createElement('span');
                    span.id = data;
                    span.className = 'sumSelCheckbox';

                    let checkbox = document.createElement('input');
                    checkbox.setAttribute('type', 'checkbox');

                    span.appendChild(checkbox);
                    td.appendChild(span);
                } else if (data) { // 把Doc Name藏這
                    let span = document.createElement('span');
                    span.setAttribute('id', data);
                    span.textContent = trNum + row + 1;
                    td.appendChild(span);
                } else { // 單純加序號
                    td.textContent = trNum + row + 1;
                }
            } else { // 一般欄位
                let data = getObjectDataFromEntry(currRowData, key);
                td.style.cssText = `text-align: ${alignment};`;
                if (isValidValue(data)) {
                    tableSetTdData(td, data, customType[col]); // 240518轉共用 
                }
            }

            tr.appendChild(td);
        }
        tbody.appendChild(tr);
    }
    jQuery(`#${tableId}`).trigger('tableAppearanceChange', [tableId, 'tableSetDataWithHierarchy']);

    function getValueIgnoreCase(obj, key) {
        // 將要查找的鍵轉換為小寫
        let searchKey = key.toLowerCase();
        // 遍歷物件的所有鍵
        for (let k in obj) {
            if (obj.hasOwnProperty(k) && k.toLowerCase() === searchKey) {
                return obj[k];
            }
        }
        return null; // 如果找不到鍵，返回 null
    }
}
function tableClearData(tableId) {
    let target = `#${tableId} table[id] tbody`;
    if (!isValidId(tableId)) {
        target = `${tableId} table[id] tbody`;
    }
    let tbody = document.querySelector(target);
    tbody.innerHTML = '';
}
// Row
function tableGetRowData(tableId, rowInd) {
    let tableData = {};
    let res = tableGetHeaderID(tableId);
    let tHeadColKeys = res.colKeys;
    let tbody = document.querySelector(`#${tableId} table[id] tbody`);

    let currRow;
    if (typeof rowInd == 'string' && rowInd.length > 5) {
        currRow = tbody.querySelector(`tr[rowId="${rowInd}"]`);
    } else {
        currRow = tbody.getElementsByTagName('tr')[rowInd];
    }

    // ---------------------------------------------------------
    let cols = currRow.getElementsByTagName('td');
    let colStart = 0;

    { // 底線開頭的資料(用程式另外存的)(如:DCC用的_targetPageId、_targetDocId、_targetShortcut)從tr的Attribute裡取出
        const attributes = currRow.attributes;
        for (let attr of attributes) {
            if (attr.name.startsWith('_')) {
                tableData[attr.name] = attr.value;
            }
        }
    }

    for (let col = colStart; col < tHeadColKeys.length; col++) {
        let currCol = cols[col];
        // ---------------------------------------------------------
        let targetObjId = tHeadColKeys[col];
        let objIdValue = tableGetCellElementData(currCol);
        let fields = [targetObjId];
        if (isValidId(targetObjId)) {
            let objIdDataPath = ObjIDtoDbPath(targetObjId);
            fields = objIdDataPath.field.split('-');
        }
        putDataIntoEntry(tableData, fields, objIdValue);
        // ---------------------------------------------------------
    }
    let rowId = currRow.getAttribute('rowId');
    if (rowId) { tableData._rowId = rowId; }

    return tableData;
}
// Table Cell
// 這個index是要填Row Index
function tableSetCellData(tableId, index, tableData) {
    tableData = stringfyObject(tableData);
    let res = tableGetHeaderID(tableId);
    let tHeadColKeys = res['colKeys'];
    let CustomType = res['CustomType'];
    let headers = [];
    for (let i = 0; i < tHeadColKeys.length; i++) {
        if (tHeadColKeys[i]) {
            let field = tHeadColKeys[i].split('_')[2];
            headers.push(field);
        }
    }

    let customAlignment = res['CustomAlignment'];

    let tbody = document.querySelector(`#${tableId} table[id] tbody`);

    let allTr = tbody.querySelectorAll('tr');
    let allTd = allTr[index].querySelectorAll('td');

    let dataKeys = Object.keys(tableData);
    // console.log('dataKeys =', dataKeys);
    for (let i = 0; i < dataKeys.length; i++) {
        let key = dataKeys[i];
        let data = tableData[key];
        let tdInd = headers.indexOf(key);

        let alignment = customAlignment[index];
        switch (alignment) {
            case 'L':
                alignment = 'left';
                break;
            case 'C':
                alignment = 'center';
                break;
            case 'R':
                alignment = 'right';
                break;
            default:
                alignment = 'center';
        }

        // if (isValidValue(data)) {
        //     let td = document.createElement('td');
        //     td.setAttribute('class', `column-${index + 1}`);
        //     td.style.cssText = `text-align: ${alignment};`;

        //     tableSetTdData(td, data, CustomType[index]); // 240518轉共用 

        //     allTd[tdInd].innerHTML = td.innerHTML;
        // }
        if (isValidValue(data)) { // 241220 改為直接對原element作用
            tableSetTdData(allTd[tdInd], data, CustomType[index]);
        }
    }
    function stringfyObject(obj) {
        let flag = [];
        let result = {};
        sub_stringfyObject(obj);
        return result;

        function sub_stringfyObject(obj) {
            let keys = Object.keys(obj);
            for (let i = 0; i < keys.length; i++) {
                let key = keys[i];
                let sub = obj[key];
                if (isObject(sub)) {
                    flag.push(key);
                    sub_stringfyObject(sub);
                } else {
                    result[flag.concat(key).join('-')] = sub;
                }
            }
            flag.pop();
        }
    }
}
function tableGetCellData(tableId, index, key) {
    // get header
    let res = tableGetHeaderID(tableId);
    // console.log('tableGetHeaderID =', res);
    let tHeadColKeys = res['colKeys'];
    if (tHeadColKeys.length == 0) { return null; } // 表示沒找到這張表
    // console.log('tableGetCellData tHeadColKeys=', tHeadColKeys);
    // remove span
    let copyTable = cloneTableID(tableId);
    let tbody = copyTable.getElementsByTagName('tbody')[0];
    let rows = tbody.getElementsByTagName('tr');

    let col = 0;
    for (let i = 0; i < tHeadColKeys.length; i++) {
        let field = tHeadColKeys[i].split('_')[2];
        if (field == key) {
            col = i;
            break;
        }
    }

    let currRow = rows[index];
    let cols = currRow.getElementsByTagName('td');
    // console.log('key =', tHeadColKeys[col]);
    let currCol = cols[col];
    // console.log('currCol =', currCol);
    let result = tableGetCellElementData(currCol); // 231207 共用function : tableGetCellElementData
    return result;
}
// DOM element
function tableGetCellElementData(currCol) {
    // console.log('currCol =', currCol);
    let resVal = null; // Default null避免undefined不能存
    let lastChild = currCol.lastChild;
    if (lastChild) { // check lastChild not empty
        let nodeName = lastChild.nodeName;
        // console.log('lastChild =', lastChild);
        // console.log('lastChild nodeName =', nodeName);
        switch (nodeName) {
            case '#text':
            case 'SUP':
            case 'SUB':
            case 'BR':
                resVal = htmlToText(currCol);
                break;
            case 'TDFLOATLABEL':
                let profile = jQuery(currCol).find('.mem_profile');
                if (profile.length > 0) {
                    resVal = jQuery(profile).attr('value');
                } else {
                    resVal = htmlToText(lastChild);
                }
                break;
            case 'INPUT':
                //console.log('lastChild INPUT=',lastChild,' nodeName=',nodeName);
                let type = lastChild.type;
                // console.log('lastChild.type=', type);
                switch (type) {
                    case 'text':
                    case 'number':
                    case 'color':
                        resVal = lastChild.value;
                        break;
                    case 'checkbox':
                    case 'radio':
                        resVal = lastChild.checked;
                        break;
                    default:
                        resVal = null;
                        break;
                }
                break;
            case 'TEXTAREA':
                resVal = lastChild.value;
                break;
            case 'SELECT':
                // resVal = lastChild.value;
                let selectedOption = lastChild.options[lastChild.selectedIndex];
                // console.log('selectedOption =', selectedOption);
                if (selectedOption && selectedOption.textContent && selectedOption.value && selectedOption.value != '_pleaseSelect') {
                    resVal = {
                        text: selectedOption.textContent,
                        value: selectedOption.value
                    };
                } else {
                    resVal = null;
                }
                break;
            case 'A':
                let lastChildClass = lastChild.getAttribute('class');
                if (lastChildClass && lastChildClass.includes('cellPopup')) {
                    // Popup不用存值
                    resVal = null;
                } else {
                    // customType=link會get不到，因為是用tableCellGoToLink()
                    // 240529 <a>改存'this_data'裡的值
                    // resVal = lastChild.getAttribute('href');
                    resVal = lastChild.getAttribute('this_data');
                }
                break;
            case 'DIV':
                resVal = null;
                let classList = lastChild.classList;
                if (classList) {
                    if (classList.contains('mem_profile')) {
                        resVal = lastChild.getAttribute('value');
                    } else if (classList.contains('radioGroup')) {
                        const radios = lastChild.querySelectorAll('input[type="radio"]');
                        radios.forEach(radio => {
                            if (radio.checked) {
                                resVal = radio.value;
                            }
                        });
                    } else if (classList.contains('checkboxGroup')) {
                        const checkboxs = lastChild.querySelectorAll('input[type="checkbox"]');
                        checkboxs.forEach(checkbox => {
                            if (checkbox.checked) {
                                if (!resVal) { resVal = []; }
                                resVal.push(checkbox.value);
                            }
                        });
                    }
                }
                break;
            case 'SPAN':
                if (lastChild.classList.contains('sumSelCheckbox')) { // 跳出總表做選擇
                    let checkbox = lastChild.querySelector('input[type="checkbox"]');
                    resVal = {
                        checked: checkbox.checked,
                        value: lastChild.id
                    };
                } else {
                    resVal = lastChild.id;
                }
                break;
            case 'BUTTON':
                resVal = null;
                break;
            default:
                break;
        }
    } else {
        resVal = null;
    }
    // console.log('resVal =', resVal);
    return resVal;
}
function htmlToText(element) {
    /*
    1. 把 <br> 換成換行符號 \n
    2. 解碼 HTML Entities（例如 &amp; → &）
    3. 移除 HTML tags，只保留純文字
    4. 保留指定tags
    */
    let tdText = element.innerHTML;
    // --- Replace <br> with \n
    tdText = tdText.replaceAll('<br>', '\n');

    // --- 將要保留的 tag 替換成 placeholder（用 Map 保留順序和內容）
    const preserveTags = ['sub', 'sup'];
    const tagMap = new Map();
    preserveTags.forEach(tag => {
        const regex = new RegExp(`<${tag}>(.*?)<\\/${tag}>`, 'gi');
        tdText = tdText.replace(regex, (_, inner) => {
            const key = `[[[${tag.toUpperCase()}_${tagMap.size}]]]`;
            tagMap.set(key, `<${tag}>${inner}</${tag}>`);
            return key;
        });
    });

    // --- Remove tags & Decode HTML Content 
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = tdText;
    let content = tempDiv.textContent || tempDiv.innerText || '';

    // --- 將 placeholder 換回原始 tag
    for (const [key, val] of tagMap.entries()) {
        content = content.replace(key, val);
    }

    return content;
    /*
    ● ----- innerHTML : 元素的HTML內容（含標籤）
        return HTML字串
        - 會保留 HTML 標籤，例如 <br> 會存在
        - 特殊字元如 < 會 encode 成 &lt;
        - 讀取速度快，適合操作 HTML 結構

    ● ----- textContent : 元素的「純文字內容」，忽略所有 HTML 標籤
        return 純文字
        - 完全不理會 <br> 等標籤
        - 不會觸發 reflow/repaint，效能最好
        - 不受 CSS 影響（例如 hidden 內容也會取出

    ● ----- innerText : 元素的「可見純文字內容」
        return 純文字
        - 考慮 CSS 樣式（例如 display: none 的元素會被忽略）
        - 會將 <br> 轉換為換行 \n
        - 會觸發 reflow/repaint，效能相對較差
        - 主要用於「呈現在頁面上的實際可見文字」
    */
}
function tableSetTdData(tdEle, data, cellWidget = null) {
    // console.log('tdEle =', tdEle);
    // console.log('data =', data);
    // console.log('cellWidget =', cellWidget);

    if (isTimestamp(data)) {
        data = timestampSecToYYYYMMDDHHMMSS(data.seconds);
    } else if (isObject(data)) {
        let keys = Object.keys(data);
        if (keys.includes('text') && keys.includes('value')) { // 同時有key : "text" & "value"
            // 再判斷是要放Key還是Value到畫面
            if (!cellWidget || cellWidget == 'none' || cellWidget == 'text') {
                data = data.text;
            } else {
                data = data.value; // 當Cell Widget為Select時要放value > 再ReadMode轉為<select>
            }
        } else if (keys.includes('value') && keys.includes('option')) { // 用於下拉選單設定動態option
            // option放到attr裡，待ReadMode時轉為選項
            tdEle.setAttribute('options', JSON.stringify(data.option));
            // 將value放到欄位
            data = data.value;
        } else if (keys.length == 1 && keys.includes('value')) { // 只有一個key值:"value"
            data = data.value;
        } else if (data.fieldType && data.fieldType == 'size') { // 串各值
            switch (data.fieldType2nd) {
                case 'inputWithUnit':
                    data = `${data.input1} ${data.select1.text}`;
                    break;
                case 'twoInput':
                    data = `${data.input1} ${data.input2}`;
                    break;
                case 'twoInputWithUnit':
                    data = `${data.input1} ${data.input2} ${data.select1.text}`;
                    break;
                case 'size2D':
                    data = `${data.input1}x${data.input2} ${data.select1.text}`;
                    break;
                case 'twoInputWith2Unit':
                    data = `${data.input1} ${data.select1.text} ; ${data.input2} ${data.select2.text}`;
                    break;
                case 'threeInputWithUnit':
                    data = `${data.input1} ${data.input2} ${data.input3} ${data.select1.text}`;
                    break;
                case 'threeInputWith2Unit':
                    data = `${data.input1} ${data.input2} ${data.select1.text} ; ${data.input3} ${data.select2.text}`;
                    break;
                case 'size3D':
                    data = `${data.input1}x${data.input2}x${data.input3} ${data.select1.text}`;
                    break;
                default:
            }
        } else {
            data = JSON.stringify(data);
        }
    }
    if (tdEle.querySelector('tdfloatlabel')) { // 241220 fix : 有合併儲存格時的處理
        setTdData(tdEle, data); // 在這會將innerHTML='' 所以要再重新Append <tdfloatlabel>
        let floatLabel = document.createElement('tdfloatlabel');
        floatLabel.setAttribute('class', 'tableTdForFloat');
        setTdData(floatLabel, data);
        tdEle.appendChild(floatLabel);
    } else {
        setTdData(tdEle, data);
    }

    function setTdData(td, data) {
        try {
            data = data.replaceAll('\n', '<br>'); // 240606
            if (data.includes('<') && data.includes('>')) {
                td.innerHTML = '';
                const container = document.createElement('div');
                container.innerHTML = data;
                // console.log('data =', data);
                // console.log('container =', container);
                // container.children
                // container.childNodes : (Including Text Nodes)
                let nodes = container.childNodes;
                for (let i = 0; i < nodes.length; i++) {
                    let node = nodes[i];
                    // console.log('node =', node);
                    let nodeName = node.nodeName;
                    switch (nodeName) {
                        case 'A': // 若這幾種Type才轉為Element，否則當純文字
                        case 'I':
                        case 'INPUT':
                        case 'SELECT':
                        case 'DIV':
                        case 'BR':
                        case 'SUP': // 上標
                        case 'SUB': // 下標
                            td.appendChild(node.cloneNode(true));
                            break;
                        case '#text':
                            td.appendChild(document.createTextNode(node.nodeValue));
                            break;
                        default: // 這怪怪?!
                            const regex = /(<\/?[^>]+>)/g;
                            const parts = data.split(regex);
                            // console.log('parts =', parts);
                            for (let j = 0; j < parts.length; j++) {
                                let part = parts[j];
                                if (part.toUpperCase().includes(nodeName)) {
                                    td.appendChild(document.createTextNode(part));
                                    break;
                                }
                            }
                    }
                }
            } else {
                td.textContent = data;
            }
        } catch (e) {
            td.textContent = data;
        }
    }
    function timestampSecToYYYYMMDDHHMMSS(timestampSec) {
        if (typeof timestampSec !== 'number' || isNaN(timestampSec)) {
            throw new Error('Input must be a number');
        }

        // Convert seconds to milliseconds
        const milliseconds = timestampSec * 1000;

        // Create a new Date object
        const date = new Date(milliseconds);

        // Format the date as "yyyy-mm-dd hh:mm:ss"
        const year = date.getFullYear();
        const month = (date.getMonth() + 1).toString().padStart(2, '0');
        const day = date.getDate().toString().padStart(2, '0');
        const hours = date.getHours().toString().padStart(2, '0');
        const minutes = date.getMinutes().toString().padStart(2, '0');
        const seconds = date.getSeconds().toString().padStart(2, '0');

        return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
    }
}
// 
function tableClearSelectedData(tableId) {
    let headerInfo = tableGetHeaderID(tableId);
    let headers = headerInfo['colKeys'];

    let selected = UserInput[tableId].selected;
    for (let i = 0; i < selected.length; i++) {
        let index = tableGetCellIndex(selected[i]);
        let objId = headers[index.column];
        if (isValidId(objId)) {
            let entry = {}
            let objIdDataPath = ObjIDtoDbPath(objId);
            let fields = objIdDataPath.field.split('-');
            putDataIntoEntry(entry, fields, '');
            tableSetCellData(tableId, index.row, entry);
        }
    }
}
// ------------------------------ Read / Edit Mode ------------------------------
function tableEditMode(tableId) {
    // get header
    let res = tableGetHeaderID(tableId);
    let colKeys = res['colKeys'];
    let CustomType = res['CustomType'];
    res.tableId = tableId;

    // table body remove span
    let target = `#${tableId} table[id]`;

    let rows = jQuery(target).find(`tbody tr`);
    //console.log('rows=', rows);
    for (let i = 0; i < rows.length; i++) {
        let cols = jQuery(rows[i]).find('td');
        //檢查TD數量與欄位ID數量符合,不符合中斷執行
        if (colKeys.length == cols.length) {
            for (let colIndex = 0; colIndex < cols.length; colIndex++) {
                let col = cols[colIndex];
                tableCellEditMode(col, res);
            }
        }
    }
    for (let colIndex = 0; colIndex < CustomType.length; colIndex++) {
        if (CustomType[colIndex] == 'radio') {
            setRadioNameByID(tableId, colKeys[colIndex], colKeys[colIndex]);
        }
    }
}
function tableReadMode(tableId) {
    // get header
    let res = tableGetHeaderID(tableId);
    let colKeys = res['colKeys'];
    let CustomType = res['CustomType']; // column type
    res.tableId = tableId;

    // table body remove span
    let rows = document.querySelectorAll(`#${tableId} tbody tr`);
    // console.log('rows=', rows);
    let colStart = (Page.summarySelect) ? 1 : 0; // 若是跳出總表選擇，第一Column(Checkbox)不變ReadMode
    for (let i = 0; i < rows.length; i++) {
        let cols = rows[i].querySelectorAll('td');
        // 檢查TD數量與欄位ID數量符合,不符合中斷執行
        if (colKeys.length == cols.length) {
            for (let colIndex = colStart; colIndex < cols.length; colIndex++) {
                let col = cols[colIndex];
                tableCellReadMode(col, res, false); // Don't Resize Here
            }
        } else {
            console.log('unmatch length');
        }
    }
    for (let colIndex = 0; colIndex < CustomType.length; colIndex++) {
        if (CustomType[colIndex] == 'radio') {
            setRadioNameByID(tableId, colKeys[colIndex], colKeys[colIndex]);
        }
    }
    // jQuery(`#${tableId}`).resize(); // 不明原因與namingPreview_classIni()衝突，造成error
    tableResize(tableId);
}
// Cell
function tableCellEditMode(cell, headerInfo) {
    // console.log('Edit this Cell =', cell);
    let tableId;
    // ----- 取得Header資訊 (tableGetHeaderID)
    let res;
    if (headerInfo) { // for整張表EditMode
        tableId = headerInfo.tableId;
        res = headerInfo;
    } else {
        tableId = cell.closest(`div[id^='${System.IdPrefix}_']`).getAttribute('id');
        res = tableGetHeaderID(tableId);
    }
    let colKeys = res['colKeys'];
    let CustomType = res['CustomType']; // column type
    let CustomSource = res['CustomSource'];
    let customAlignment = res['CustomAlignment'];

    let colInd;
    let nodeName = cell.nodeName;
    // ----- 若點到Cell Widget，找td
    if (nodeName != 'TD') {
        let closestTHorTD = cell.closest('td');
        cell = closestTHorTD;
    }
    let classStr = cell.getAttribute('class');
    let class_split = classStr.split(' ');
    for (let i = 0; i < class_split.length; i++) {
        if (class_split[i].includes('column-')) {
            colInd = parseInt(class_split[i].split('-')[1], 10);
            // console.log('colInd =', colInd);
        }
    }
    colInd = colInd - 1;
    let align = customAlignment[colInd];
    switch (align) {
        case 'L':
            align = 'left';
            break;
        case 'C':
            align = 'center';
            break;
        case 'R':
            align = 'right';
            break;
        default:
            align = 'center';
    }

    let width = null;
    if (colKeys[colInd]) {
        let style = jQuery(`#${tableId} table[id] #${colKeys[colInd]}`).closest('th').attr('style');
        if (style && style != '') {
            let style_split = style.split('; ');
            for (let j = 0; j < style_split.length; j++) {
                let str = style_split[j];
                if (str.split(':')[0] == 'width') {
                    width = str.substring(
                        str.indexOf(': ') + 2,
                        str.lastIndexOf('px')
                    );
                    width = parseInt(width, 10) - 6;
                }
            }
        }
    }

    let col = cell;
    //取得col內容
    let lastChild = col.lastChild;
    // console.log('lastChild =', lastChild);
    if (lastChild) { // check lastChild not empty
        if ((lastChild.nodeName == 'TDFLOATLABEL') && CustomType[colInd]) {
            let parentNode = lastChild.parentNode;
            parentNode.removeChild(lastChild);
            lastChild = parentNode.lastChild;
        }
        // console.log('lastChild.nodeName =', lastChild.nodeName);
        switch (lastChild.nodeName) {
            case '#text':
            case 'BR':
            case 'SUP':
            case 'SUB':
            case 'TDFLOATLABEL': // 文字 > 轉成Widget
                switch (CustomType[colInd]) {
                    case 'text':
                        {
                            let rows = countSubstringOccurrences(col.innerHTML, '<br>');
                            rows += 1;

                            let text = htmlToText(col);

                            let field = createTextArea(text, {
                                rows: rows,
                                'text-align': align,
                                width: width,
                            });

                            // 230802
                            while (col.firstChild) {
                                col.removeChild(col.firstChild);
                            }
                            jQuery(col).append(field);
                            jQuery(field).focus();
                        }
                        function countSubstringOccurrences(str, substr) {
                            let count = 0;
                            let index = str.indexOf(substr);
                            while (index !== -1) {
                                count++;
                                index = str.indexOf(substr, index + 1);
                            }
                            return count;
                        }
                        break;
                    case 'number':
                        {
                            let field = createInput(lastChild.data, {
                                type: 'number',
                                'text-align': align,
                            });
                            jQuery(lastChild).replaceWith(field);
                            jQuery(field).focus();
                        }
                        break;
                    case 'checkbox':
                        {
                            let field = jQuery('<input>').attr({
                                type: 'checkbox',
                                checked: (lastChild.data.toLowerCase() === 'true'),
                                onchange: 'tableCheckboxChanged(this)', // ✅ 直接指定 inline handler
                                // 'widget-disabled': false,
                            });
                            jQuery(lastChild).replaceWith(field);
                        }
                        break;
                    case 'radio':
                        {
                            let field = jQuery('<input>').attr({
                                type: 'radio',
                                checked: (lastChild.data.toLowerCase() === 'true'),
                                // 'widget-disabled': false,
                                name: jQuery(lastChild).closest("div[id]").prop("id")
                            });
                            jQuery(lastChild).replaceWith(field);
                        }
                        break;
                    case 'checkboxGroup':
                    case 'radioGroup':
                        {
                            let type = 'radio';
                            if (CustomType[colInd] == 'checkboxGroup') { type = 'checkbox'; }
                            let objId = colKeys[colInd];
                            let dic = getRamDic(objId);
                            let setting = dic.tableCheckboxRadioVal;
                            if (setting) {
                                let options = [];
                                for (let i = 0; i < setting.length; i++) {
                                    let data = setting[i];
                                    options.push({
                                        text: data.CRvalItem,
                                        value: data.CRvalID,
                                    });
                                }
                                let group = renderRadioChkboxGroup(options, type);
                                let inputs = group.querySelectorAll('input');
                                for (let i = 0; i < inputs.length; i++) {
                                    if (inputs[i].value == lastChild.data) {
                                        inputs[i].setAttribute('checked', 'true');
                                    }
                                }
                                col.replaceChild(group, lastChild);
                            }
                        }
                        break;
                    case 'select':
                        {
                            // 240902轉共用 : tableCellGetSelectOptions(objId, srcOnHeader)
                            // let objIdData;
                            // let source = CustomSource[colInd];
                            // let dic = Page.objIDs[colKeys[colInd]].dictionary;
                            // if (source.includes('(') && source.includes(')')) { // from a function
                            //     let functionName = source.replace('(', '');
                            //     functionName = functionName.replace(')', '');
                            //     objIdData = window[functionName]();
                            // } else if (dic && dic.tableCheckboxRadioVal) {
                            //     let setting = dic.tableCheckboxRadioVal;
                            //     objIdData = [];
                            //     for (let i = 0; i < setting.length; i++) {
                            //         let data = setting[i];
                            //         objIdData.push({
                            //             text: data.CRvalItem,
                            //             value: data.CRvalID,
                            //         });
                            //     }
                            // } else {
                            //     objIdData = getObjDataFromRam(source, Page.ProgData);
                            //     objIdData = [...new Set(objIdData)];
                            // }
                            let objIdData = tableCellGetSelectOptions(colKeys[colInd], CustomSource[colInd]);

                            let field = jQuery('<select onclick="tableSelectOnClick()">').attr({
                                style: `text-align: ${align}`,
                            });
                            for (let selInd = 0; selInd < objIdData.length; selInd++) {
                                if (isObject(objIdData[selInd])) {
                                    //含有text & value的結構
                                    // field.append(new Option(objIdData[selInd]['text'], objIdData[selInd]['value']));
                                    field.append(`<option value="${objIdData[selInd]['value']}">${objIdData[selInd]['text']}</option>`);
                                } else {
                                    //只有value的結構
                                    field.append(new Option(objIdData[selInd], objIdData[selInd]));
                                }
                            }
                            field.val(lastChild.data);
                            tableSelectInitial(field);
                            jQuery(lastChild).replaceWith(field);
                        }
                        break;
                    case 'user':
                        {
                            let field = jQuery(`<textarea></textarea>`);
                            field.attr({
                                rows: '1',
                                oninput: 'auto_grow(this)',
                                style: `text-align: ${align};width: ${width}px`,
                            });
                            field.html(lastChild.data);
                            jQuery(lastChild).replaceWith(field);
                            jQuery(field).focus();
                        }
                        break;
                    case 'date':
                    case 'time':
                        {
                            // console.log('Edit date Cell');
                            let field = jQuery('<input>').attr({
                                type: CustomType[colInd],
                                style: `text-align: ${align}`,
                                value: lastChild.data,
                            });
                            jQuery(lastChild).replaceWith(field);
                        }
                        break;
                    case 'color':
                        {
                            let field = jQuery('<input>').attr({
                                type: 'color',
                                // disabled: false,
                                value: lastChild.data,
                            });
                            jQuery(lastChild).replaceWith(field);
                        }
                        break;
                    default:
                        break;
                }
                break;
            case 'INPUT':
                let type = lastChild.type;
                switch (type) {
                    case 'checkbox':
                    case 'radio':
                    case 'color':
                        // jQuery(lastChild).attr('widget-disabled', false);
                        break;
                    default:
                        break;
                }
                break;
            case 'SELECT':
                // jQuery(lastChild).attr('widget-disabled', false);
                break;
            case 'DIV':
                let classList = lastChild.classList;
                if (classList.contains('mem_profile')) { // User Info
                    let val = jQuery(lastChild).attr('value');
                    let field = jQuery(`<textarea></textarea>`);
                    field.attr({
                        rows: '1',
                        oninput: 'auto_grow(this)',
                        style: `text-align: ${align};width: ${width}px`,
                    });
                    field.html(val);
                    jQuery(lastChild).replaceWith(field);
                } else if (classList.contains('radioGroup')) {
                    let inputs = lastChild.querySelectorAll('input');
                    let labels = lastChild.querySelectorAll('label');
                    for (let i = 0; i < inputs.length; i++) {
                        // inputs[i].setAttribute('widget-disabled', false);
                        // labels[i].setAttribute('widget-disabled', false);
                    }
                }
                break;
            default:
            // console.log('');
        }
    } else { // lastChild is empty : 產生預設值
        switch (CustomType[colInd]) {
            case 'text':
                {
                    let field = createTextArea(null, {
                        'text-align': align,
                        width: width,
                    });

                    jQuery(col).append(field);
                    jQuery(field).focus();
                }
                break;
            case 'number':
                {
                    let field = createInput(null, {
                        type: 'number',
                        'text-align': align,
                    });

                    jQuery(col).append(field);
                    jQuery(field).focus();
                }
                break;
            case 'radio':
                let field = jQuery('<input>').attr({
                    type: 'radio',
                    checked: false,
                    // 'widget-disabled': false,
                    name: jQuery(target).closest("div[id]").prop("id")
                });
                jQuery(col).append(field);
                break;
            case 'select':
                {
                    let objIdData = tableCellGetSelectOptions(colKeys[colInd], CustomSource[colInd]);

                    let field = jQuery('<select onclick="tableSelectOnClick()">').attr({
                        // 'widget-disabled': false,
                        style: `text-align: ${align}`,
                    });
                    for (let selInd = 0; selInd < objIdData.length; selInd++) {
                        if (isObject(objIdData[selInd])) {
                            //含有text & value的結構
                            // field.append(new Option(objIdData[selInd]['text'], objIdData[selInd]['value']));
                            field.append(`<option value="${objIdData[selInd]['value']}">${objIdData[selInd]['text']}</option>`);
                        } else {
                            //只有value的結構
                            field.append(new Option(objIdData[selInd], objIdData[selInd]));
                        }
                    }
                    field.val('');
                    jQuery(col).append(field);
                }
                break;
            case 'user':
                {
                    let field = jQuery('<textarea></textarea>').attr({
                        rows: '1',
                        oninput: 'auto_grow(this)',
                        style: `text-align: ${align};width: ${width}px`
                    });
                    jQuery(col).append(field);
                    jQuery(field).focus();
                }
                break;
            case 'date':
            case 'time':
                {
                    let field = jQuery('<input>').attr({
                        type: CustomType[colInd],
                        value: '',
                        style: `text-align: ${align}`
                    });
                    jQuery(col).append(field);
                }
                break;
            case 'color':
                {
                    let field = jQuery('<input>').attr({
                        type: 'color',
                        // disabled: false,
                        value: '#000000', // Default Black
                    });
                    jQuery(lastChild).replaceWith(field);
                }
                break;
            default:
                break;
        }
    }

    if (!headerInfo) { // 沒給headerInfo > 對Cell作用
        if (CustomType[colInd] == 'radio') {
            setRadioNameByID(tableId, colKeys[colInd], colKeys[colInd]);
        }
    }
    return col;

    function createTextArea(value, attr) {
        let attrDefaultVal = {
            rows: 1,
            'text-align': 'center',
        };
        // Render Element
        let ele = document.createElement('textarea');
        ele.setAttribute('rows', valOrDefault('rows', attr, attrDefaultVal));
        ele.setAttribute('oninput', 'auto_grow(this)');
        ele.style.setProperty('text-align', valOrDefault('text-align', attr, attrDefaultVal));
        ele.style.setProperty('width', valOrDefault('width', attr, attrDefaultVal));
        // Set Value
        if (isValidValue(value)) {
            ele.value = value;
        }
        return ele;
    }
    function createInput(value, attr) {
        let attrDefaultVal = {
            type: 'text',
            'text-align': 'center',
        };
        // Render Element
        let ele = document.createElement('input');
        ele.setAttribute('type', valOrDefault('type', attr, attrDefaultVal));
        ele.style.setProperty('text-align', valOrDefault('text-align', attr, attrDefaultVal));
        // Set Value
        if (isValidValue(value)) {
            ele.value = value;
        }
        return ele;
    }
    function valOrDefault(key, input, defaultVal) { // 從Input Obj中取值，若沒取到則用Default值，再沒Default值則null
        let value = input[key];
        if (!isValidValue(value)) {
            value = defaultVal[key];
        }
        if (!isValidValue(value)) {
            value = null;
        }
        return value;
    }
}
async function tableCellReadMode(cell, headerInfo, resize = true) { // = 轉cell widget
    // logWithBG(' ------------------------------ ');
    // console.log('Set this Cell Read =', cell);
    // console.log('clone =', cell.cloneNode(true));
    let tableId;
    // ----- 取得Header資訊 (tableGetHeaderID)
    let res;
    if (headerInfo) {
        tableId = headerInfo.tableId;
        res = headerInfo;
    } else {
        let closestIdObj = cell.closest(`div[id^='${System.IdPrefix}_']`);
        if (closestIdObj) {
            tableId = closestIdObj.getAttribute('id');
            res = tableGetHeaderID(tableId);
        }
    }
    if (!tableId) { return; } // 為什麼會找不到表？

    let colKeys = res['colKeys'];
    let CustomType = res['CustomType']; // column type
    let CustomSource = res['CustomSource'];
    let customAlignment = res['CustomAlignment'];
    let customSetting = res['CustomSetting'];

    // ----- Cell在第幾Column (for找出對應Header資訊)
    let index = tableGetCellIndex(cell);
    let colInd = index.column;

    // ----- Cell Alignment
    let align = customAlignment[colInd];
    switch (align) {
        case 'L':
            align = 'left';
            break;
        case 'C':
            align = 'center';
            break;
        case 'R':
            align = 'right';
            break;
        default:
            align = 'center';
    }

    // ----- 開始將Cell轉為ReadMode
    let col = cell;
    let lastChild = col.lastChild;
    // console.log('lastChild =', lastChild);
    if (lastChild) { // ----- check lastChild not empty
        // console.log('nodeName =', lastChild.nodeName);
        // console.log('CustomType =', CustomType[colInd]);
        switch (lastChild.nodeName) {
            case '#text':
            case 'TDFLOATLABEL': // 文字
                switch (CustomType[colInd]) {
                    case 'text':
                        /* // 250507 本來就是Text了，不用再Set Read?
                        // 移除tdfloatlabel
                        let tdfloatlabel = cell.getElementsByTagName('tdfloatlabel')[0];
                        if (tdfloatlabel) {
                            tdfloatlabel.remove();
                        }
                        { // 240606
                            // console.log('lastChild =', lastChild);
                            // console.log('col.innerHTML =', col.innerHTML);
                            let val = col.innerHTML.replaceAll('\r\n', '<br>');
                            val = val.replaceAll('\n', '<br>');
                            const container = document.createElement('div');
                            container.innerHTML = val;
                            // container.children
                            // container.childNodes : (Including Text Nodes)
                            col.innerHTML = '';
                            let nodes = container.childNodes;
                            for (let i = 0; i < nodes.length; i++) {
                                col.appendChild(nodes[i].cloneNode(true));
                            }
                        }
                        if (col.getAttribute('rowspan') > 1) {
                            let tdfloatlabel = document.createElement('tdfloatlabel');
                            tdfloatlabel.setAttribute('class', 'tableTdForFloat');
                            // tdfloatlabel.textContent = lastChild.value;
                            tdfloatlabel.innerHTML = col.innerHTML;
                            col.appendChild(tdfloatlabel);
                        }
                        */
                        break;
                    case 'number':
                    case 'date':
                    case 'time':
                        // bypass
                        break;
                    case 'checkbox':
                        {
                            let checked;
                            // console.log('lastChild.data =', lastChild.data);
                            if (Boolean(lastChild.data)) {
                                checked = (lastChild.data.toLowerCase() === 'true')
                            } else {
                                checked = false;
                            }

                            let field = document.createElement('input');
                            field.setAttribute('type', 'checkbox');
                            field.checked = checked;
                            field.setAttribute('onchange', 'tableCheckboxChanged(this)');
                            // field.setAttribute('widget-disabled', true);

                            col.replaceChild(field, lastChild);
                        }
                        break;
                    case 'radio':
                        {
                            let field = document.createElement('input');
                            field.setAttribute('type', 'radio');
                            // field.setAttribute('widget-disabled', true);
                            col.replaceChild(field, lastChild);
                        }
                        break;
                    case 'checkboxGroup':
                    case 'radioGroup':
                        {
                            let type = 'radio';
                            if (CustomType[colInd] == 'checkboxGroup') { type = 'checkbox'; }
                            let objId = colKeys[colInd];
                            let dic = getRamDic(objId); // Page.objIDs[objId].dictionary;
                            let setting = dic.tableCheckboxRadioVal;
                            if (setting) {
                                let options = [];
                                for (let i = 0; i < setting.length; i++) {
                                    let data = setting[i];
                                    options.push({
                                        text: data.CRvalItem,
                                        value: data.CRvalID,
                                    });
                                }
                                let group = renderRadioChkboxGroup(options, type);
                                let inputs = group.querySelectorAll('input');
                                let labels = group.querySelectorAll('label');
                                for (let i = 0; i < inputs.length; i++) {
                                    // inputs[i].setAttribute('widget-disabled', true);
                                    // labels[i].setAttribute('widget-disabled', true);
                                    if (inputs[i].value == lastChild.data) {
                                        inputs[i].setAttribute('checked', 'true');
                                    }
                                }
                                col.replaceChild(group, lastChild);
                            }
                        }
                        break;
                    case 'select':
                        {
                            let field = document.createElement('select');
                            field.setAttribute('onclick', 'tableSelectOnClick()');
                            // field.setAttribute('widget-disabled', true);
                            field.setAttribute('style', `text-align: ${align}`);
                            // ---------- 選單項目來源 ----------
                            let objIdData;
                            if (col.getAttribute('options')) { // 在tableSetData時直接指定選單項目
                                objIdData = JSON.parse(col.getAttribute('options'));
                            } else {
                                objIdData = tableCellGetSelectOptions(colKeys[colInd], CustomSource[colInd]);
                            }
                            // ---------- 已選到的值 ----------
                            let selectedVal = lastChild.data;
                            // 選項是否存在
                            const exists = objIdData.some(item => item.value === selectedVal);
                            if (!exists) { // (要用這功能??) 項目清單沒目前值 > 加到清單裡
                                objIdData.push({
                                    text: selectedVal,
                                    value: selectedVal
                                });
                            }
                            // 
                            for (let selInd = 0; selInd < objIdData.length; selInd++) {
                                if (isObject(objIdData[selInd])) {
                                    // 含有text & value的結構
                                    let option = document.createElement('option');
                                    option.innerHTML = objIdData[selInd]['text'];
                                    option.setAttribute('value', objIdData[selInd]['value']);
                                    field.appendChild(option);
                                } else {
                                    // 只有value的結構
                                    let option = document.createElement('option');
                                    option.innerHTML = objIdData[selInd];
                                    option.setAttribute('value', objIdData[selInd]);
                                    field.appendChild(option);
                                }
                            }
                            field.value = selectedVal;

                            tableSelectInitial(field);
                            col.replaceChild(field, lastChild);
                        }
                        break;
                    case 'user':
                        {
                            // console.log('user set read mode');
                            let userInfo = Page.UserInfo[lastChild.data];
                            if (userInfo) {
                                let field = document.createElement('div');
                                field.setAttribute('class', 'mem_profile');
                                field.setAttribute('value', lastChild.data);
                                let img = document.createElement('img');
                                img.setAttribute('class', 'profile_img');
                                img.setAttribute('src', userInfo.picUrl);
                                let name = document.createElement('span');
                                name.innerHTML = userInfo.name;
                                name.setAttribute('class', 'profile_name');
                                field.appendChild(img);
                                field.appendChild(name);
                                col.replaceChild(field, lastChild);
                            }
                        }
                        break;
                    case 'color':
                        {
                            let field = document.createElement('input');
                            field.setAttribute('type', 'color');
                            // field.setAttribute('widget-disabled', true);
                            field.value = lastChild.textContent;

                            col.replaceChild(field, lastChild);
                        }
                        break;
                    case 'link':
                        {
                            let linkStr = CustomSource[colInd];
                            let iconClass = customSetting[colInd];
                            let a = renderCellLink(linkStr, iconClass);
                            col.replaceChild(a, lastChild);
                        }
                        break;
                    case 'button':
                        {
                            let functionStr = CustomSource[colInd];
                            let btnContent = customSetting[colInd];
                            let button = renderCellButton(functionStr, btnContent);
                            col.replaceChild(button, lastChild);
                        }
                        break;
                    default:
                        break;
                }
                break;
            case 'INPUT':
                switch (lastChild.type) {
                    case 'text':
                    case 'number':
                    case 'date':
                    case 'time':
                        {
                            let value = document.createTextNode(lastChild.value);
                            col.replaceChild(value, lastChild);
                        }
                        break;
                    case 'checkbox':
                    case 'radio':
                    case 'color':
                        // lastChild.setAttribute('widget-disabled', true);
                        break;
                    default:
                }
                break;
            case 'TEXTAREA':
                if (develop.isEditor) { // 在Editor中輸入的皆為備註，當Text處理，不用轉為Cell Widget
                    CustomType[colInd] = 'text';
                }
                switch (CustomType[colInd]) {
                    case 'user':
                        {
                            console.log('user set read mode');
                            let field;
                            let userId = lastChild.value;
                            if (userId != '') {
                                await getUserInfo(userId);
                            }
                            let userInfo = Page.UserInfo[userId];
                            if (userInfo) {
                                field = document.createElement('div');
                                field.setAttribute('class', 'mem_profile');
                                field.setAttribute('value', userId);
                                let img = document.createElement('img');
                                img.setAttribute('class', 'profile_img');
                                img.setAttribute('src', userInfo.picUrl);
                                let name = document.createElement('span');
                                name.innerHTML = userInfo.name;
                                name.setAttribute('class', 'profile_name');
                                field.appendChild(img);
                                field.appendChild(name);
                                col.replaceChild(field, lastChild);
                                if (col.getAttribute('rowspan') > 1) {
                                    // jQuery(col).append(`<tdfloatlabel class="tableTdForFloat">${lastChild.value}</tdfloatlabel>`);
                                    let tdfloatlabel = document.createElement('tdfloatlabel');
                                    tdfloatlabel.setAttribute('class', 'tableTdForFloat');
                                    tdfloatlabel.appendChild(field.cloneNode(true));
                                    col.appendChild(tdfloatlabel);
                                }
                            } else {
                                let text = document.createTextNode(userId);
                                col.replaceChild(text, lastChild);
                            }
                        }
                        break;
                    case 'popup':
                        console.log('table Read Mode popup : PENDING');
                        break;
                    case 'link':
                        console.log('table Read Mode link/popup');
                        let iconStr = lastChild.value;
                        console.log('popupIcon =', iconStr);

                        let tempDiv = document.createElement('div');
                        tempDiv.innerHTML = iconStr;
                        let iElement = tempDiv.firstChild;
                        let iconClass = iElement.className;

                        let icon = document.createElement('i');
                        icon.setAttribute('class', iconClass);
                        col.replaceChild(icon, lastChild);
                        break;
                    default:
                        if (false) { // 230802
                            let val = lastChild.value.split('\r\n');
                            let res = [];
                            for (let i = 0; i < val.length; i++) {
                                res = res.concat(val[i].split('\n'));
                            }
                            let text = document.createTextNode(res[0]);
                            col.replaceChild(text, lastChild);
                            for (let i = 1; i < res.length; i++) {
                                let br = document.createElement('br');
                                col.appendChild(br);
                                let text = document.createTextNode(res[i]);
                                col.appendChild(text);
                            }
                        }
                        if (false) { // 240610
                            let val = lastChild.value.replaceAll('\r\n', '<br>');
                            val = val.replaceAll('\n', '<br>');
                            const container = document.createElement('div');
                            container.innerHTML = val;
                            // container.children
                            // container.childNodes : (Including Text Nodes)
                            col.innerHTML = '';
                            let nodes = container.childNodes;
                            for (let i = 0; i < nodes.length; i++) {
                                col.appendChild(nodes[i].cloneNode(true));
                            }
                        }
                        tableSetTdData(col, lastChild.value, CustomType[colInd]); // 240703轉共用 
                        if (col.getAttribute('rowspan') > 1 && !develop.isEditor) { // editor時不用tdfloatlabel
                            let tdfloatlabel = document.createElement('tdfloatlabel');
                            tdfloatlabel.setAttribute('class', 'tableTdForFloat');
                            // tdfloatlabel.textContent = lastChild.value;
                            tdfloatlabel.innerHTML = col.innerHTML;
                            col.appendChild(tdfloatlabel);
                        }
                        break;
                }
                break;
            case 'SELECT':
                // lastChild.setAttribute('widget-disabled', true);
                break;
            case 'DIV':
                let classList = lastChild.classList;
                if (classList.contains('radioGroup')) {
                    let inputs = lastChild.querySelectorAll('input');
                    let labels = lastChild.querySelectorAll('label');
                    for (let i = 0; i < inputs.length; i++) {
                        // inputs[i].setAttribute('widget-disabled', true);
                        // labels[i].setAttribute('widget-disabled', true);
                    }
                } else { // 240614
                    console.log('lastChild =', lastChild);
                    let textarea = lastChild.lastChild;
                    // console.log('textarea =', textarea);
                    let val = textarea.value.replaceAll('\r\n', '<br>');
                    val = val.replaceAll('\n', '<br>');
                    const container = document.createElement('div');
                    container.innerHTML = val;
                    // container.children
                    // container.childNodes : (Including Text Nodes)
                    lastChild.innerHTML = '';
                    let nodes = container.childNodes;
                    for (let i = 0; i < nodes.length; i++) {
                        lastChild.appendChild(nodes[i].cloneNode(true));
                    }
                }
                break;
            case 'SPAN':
                // console.log('lastChild =', lastChild);
                if (lastChild.getAttribute('class') == 'popupSource') {
                    console.log('col =', col);
                    let iconTextInput = col.querySelector('.popupIcon input');
                    let iconText = iconTextInput.value;
                    let popupIdInput = col.querySelector('.popupSource input');
                    let popupId = popupIdInput.value;
                    // console.log('iconText =', iconText);
                    // console.log('popupId =', popupId);

                    let tempDiv = document.createElement('div');
                    tempDiv.innerHTML = iconText;
                    let iconI = tempDiv.firstChild;
                    let idSpan = document.createElement('span');
                    idSpan.setAttribute('class', 'popupSourceId');
                    idSpan.textContent = popupId;

                    jQuery(iconTextInput).replaceWith(iconI);
                    jQuery(popupIdInput).replaceWith(idSpan);
                }
                break;
            case 'A':
            case 'BUTTON':
                // Bypass
                break;
            default:
                console.warn('tableCellReadMode Unknow lastChild.nodeName :', lastChild.nodeName);
                break;
        }
    } else { // ----- lastChild is empty : 產生預設值
        // console.log('lastChild is empty');
        switch (CustomType[colInd]) {
            case 'checkbox': // Default : false
                {
                    let field = createCellWidget_checkbox(false, 'read');
                    col.appendChild(field);
                }
                break;
            case 'radio':
                {
                    let field = createCellWidget_radio(false, 'read');
                    col.appendChild(field);
                }
                break;
            case 'radioGroup':
                {
                    let objId = colKeys[colInd];
                    let dic = getRamDic(objId); // Page.objIDs[objId].dictionary;
                    let setting = dic.tableCheckboxRadioVal;
                    if (setting) {
                        let options = [];
                        for (let i = 0; i < setting.length; i++) {
                            let data = setting[i];
                            options.push({
                                text: data.CRvalItem,
                                value: data.CRvalID,
                            });
                        }
                        let group = renderRadioChkboxGroup(options);
                        col.appendChild(group);
                    }
                }
                break;
            case 'color': // Default : Black
                {
                    let field = createCellWidget_radio('#000000', 'read');
                    col.appendChild(field);
                }
                break;
            case 'select':
                { // --- 產生選單內容
                    let field = document.createElement('select');
                    field.setAttribute('onclick', 'tableSelectOnClick()');
                    // field.setAttribute('widget-disabled', true);
                    field.setAttribute('style', `text-align: ${align}`);
                    // 240902
                    let objIdData = tableCellGetSelectOptions(colKeys[colInd], CustomSource[colInd]);
                    let selectedInd = 0;
                    for (let selInd = 0; selInd < objIdData.length; selInd++) {
                        if (isObject(objIdData[selInd])) {
                            // 含有text & value的結構
                            let option = document.createElement('option');
                            option.innerHTML = objIdData[selInd]['text'];
                            option.setAttribute('value', objIdData[selInd]['value']);
                            if (objIdData[selInd].default) {
                                selectedInd = selInd;
                            }
                            field.appendChild(option);
                        } else {
                            // 只有value的結構
                            let option = document.createElement('option');
                            option.innerHTML = objIdData[selInd];
                            option.setAttribute('value', objIdData[selInd]);
                            field.appendChild(option);
                        }
                    }
                    // field.value = null;
                    field.selectedIndex = selectedInd;
                    tableSelectInitial(field);
                    col.appendChild(field);
                }
                break;
            case 'popup':
                {
                    // console.log('tableReadMode popup : lastChild is empty');
                    let popupId = CustomSource[colInd];
                    let cellPopupInfo = getCellPopupInfo(tableId, popupId);
                    if (cellPopupInfo && cellPopupInfo.trigMethod == 'button') {
                        // a
                        let a = document.createElement('a');
                        a.setAttribute('href', cellPopupInfo.href);
                        a.setAttribute('class', 'cellPopup');
                        // icon
                        let i = document.createElement('i');
                        i.setAttribute('class', cellPopupInfo.icon);
                        // 
                        a.appendChild(i);
                        col.appendChild(a);
                    }
                }
                break;
            case 'link': // 用Header資訊
                {
                    let linkStr = CustomSource[colInd];
                    let iconClass = customSetting[colInd];
                    let a = renderCellLink(linkStr, iconClass);
                    col.appendChild(a);
                }
                break;
            case 'button': // 用Header資訊
                {
                    let functionStr = CustomSource[colInd];
                    let btnContent = customSetting[colInd];
                    let button = renderCellButton(functionStr, btnContent);
                    col.appendChild(button);
                }
                break;
            default:
        }
    }
    if (!headerInfo) {
        if (CustomType[colInd] == 'radio') {
            setRadioNameByID(tableId, colKeys[colInd], colKeys[colInd]);
        }

        let rowSpan = cell.getAttribute('rowspan');
        let colSpan = cell.getAttribute('colspan');
        if (rowSpan > 1) {
            rowSpan = parseInt(rowSpan, 10);
            // console.log('Has rowSpan');
            let copiedCell = cell.cloneNode(true);
            let floatLabel = copiedCell.querySelector('tdfloatlabel');
            if (floatLabel) {
                floatLabel.remove();
            }
            let innerHTML = copiedCell.innerHTML;
            // 下N個改成一樣
            let currTr = cell.closest('tr');
            for (let i = 0; i < rowSpan - 1; i++) {
                let nextTr = currTr.nextElementSibling;
                let td = nextTr.querySelector(`.column-${colInd + 1}`);
                td.innerHTML = innerHTML;
                currTr = nextTr;
            }
        }
        // 如果Cell是th且是舊版SetSpan則右邊不用改為相同(因為同內容的Cell非隱藏 是移除)
        let theadNewVer = true;
        let thead = cell.closest('thead');
        if (thead) {
            let setSpanVer = thead.getAttribute('set-span-ver');
            if (setSpanVer == 'old') { theadNewVer = false; }
        }
        if (colSpan > 1 && theadNewVer) {
            colSpan = parseInt(colSpan, 10);
            // console.log('Has colSpan');
            let copiedCell = cell.cloneNode(true);
            let floatLabel = copiedCell.querySelector('tdfloatlabel');
            if (floatLabel) {
                floatLabel.remove();
            }
            let innerHTML = copiedCell.innerHTML;
            // 下N個改成一樣
            let currTd = cell;
            for (let i = 0; i < colSpan - 1; i++) {
                let nextTd = currTd.nextElementSibling;
                nextTd.innerHTML = innerHTML;
                currTd = nextTd;
            }
        }
    }

    if (resize) {
        tableResize(tableId);
    }

    function renderCellLink(linkStr, iconClass) {
        if (!iconClass || iconClass == '') {
            iconClass = 'fas fa-external-link-alt';
        }
        // ----- Render
        let a = document.createElement('a');
        if (linkStr) {
            // a.setAttribute('href', );
            a.setAttribute('onclick', `tableCellGoToLink('${linkStr}')`);
            a.style.setProperty('cursor', 'pointer');
        } else { // 無Link
            iconClass = 'fas fa-unlink';
            a.style.setProperty('color', 'darkgray');
            a.style.setProperty('cursor', 'not-allowed');
        }
        let i = document.createElement('i');
        i.setAttribute('class', iconClass);
        a.appendChild(i);
        return a;
    }
}
// Create Cell Widget
function createCellWidget_checkbox(value = false, mode = 'edit') {
    let field = document.createElement('input');
    field.setAttribute('type', 'checkbox');
    field.setAttribute('onchange', 'tableCheckboxChanged(this)');
    // ----- Set Value
    field.checked = value;
    // ----- Read or Edit
    let disabled = false;
    if (mode == 'read') { // 唯讀模式
        disabled = true;
    }
    // field.setAttribute('widget-disabled', disabled);

    return field;
}
function createCellWidget_checkboxGroup() { }
function createCellWidget_radio(value = false, mode = 'edit') {
    let field = document.createElement('input');
    field.setAttribute('type', 'radio');
    // ----- Set Value
    field.checked = value;
    // ----- Read or Edit
    let disabled = false;
    if (mode == 'read') { // 唯讀模式
        disabled = true;
    }
    // field.setAttribute('widget-disabled', disabled);

    return field;
}
function createCellWidget_radioGroup() { }
function createCellWidget_color(value = '#000000', mode = 'edit') {
    let field = document.createElement('input');
    field.setAttribute('type', 'color');
    // ----- Set Value
    field.value = value;
    // ----- Read or Edit
    let disabled = false;
    if (mode == 'read') { // 唯讀模式
        disabled = true;
    }
    // field.setAttribute('widget-disabled', true);

    return field;
}
function createCellWidget_select() {
    let field = document.createElement('select');
    field.setAttribute('onclick', 'tableSelectOnClick()');
    // field.setAttribute('widget-disabled', true);
    field.setAttribute('style', `text-align: ${align}`);
    // 240902
    let objIdData = tableCellGetSelectOptions(colKeys[colInd], CustomSource[colInd]);
    let selectedInd = 0;
    for (let selInd = 0; selInd < objIdData.length; selInd++) {
        if (isObject(objIdData[selInd])) {
            // 含有text & value的結構
            let option = document.createElement('option');
            option.innerHTML = objIdData[selInd]['text'];
            option.setAttribute('value', objIdData[selInd]['value']);
            if (objIdData[selInd].default) {
                selectedInd = selInd;
            }
            field.appendChild(option);
        } else {
            // 只有value的結構
            let option = document.createElement('option');
            option.innerHTML = objIdData[selInd];
            option.setAttribute('value', objIdData[selInd]);
            field.appendChild(option);
        }
    }
    // field.value = null;
    field.selectedIndex = selectedInd;
    tableSelectInitial(field);
}
// subs
function auto_grow(element) { // for textarea
    element.style.height = 'auto';
    element.style.height = (element.scrollHeight) + "px";
}
function tableGetFlagValue(target, flag) { // for table customType='button'
    let rowInd = tableCellGetRowIndex(target);
    let value = tableGetCellData(UserInput.ActiveObjID, rowInd, flag);
    return value;
}
function tableCellGoToLink(linkStr) {
    // 若有代入Flag
    if (linkStr.includes('${') && linkStr.includes('}')) {
        let flag = getStringBetween(linkStr, '${', '}', 'endFollowed');
        let rowInd = tableCellGetRowIndex(event.target);
        let data = tableGetCellData(UserInput.ActiveObjID, rowInd, flag);
        // console.log('data =', data);
        linkStr = linkStr.replace('${' + flag + '}', data);
    }
    let tempA = document.createElement('a');
    tempA.setAttribute('href', linkStr);
    tempA.setAttribute('target', '_blank');
    tempA.click();
}
function tableCellGetSelectOptions(objId, srcOnHeader) {
    // -#- 要再加語言判斷
    let objIdData;
    let dic = getRamDic(objId);
    if (srcOnHeader && srcOnHeader.includes('(') && srcOnHeader.includes(')')) { // from a function (定在Header的CustomSource裡)
        let functionName = srcOnHeader.replace('(', '');
        functionName = functionName.replace(')', '');
        // console.log('functionName =', functionName);
        objIdData = window[functionName]();
        // console.log('objIdData =', objIdData);
    } else if (dic && dic.tableCheckboxRadioVal && dic.tableCheckboxRadioVal.length) { // 定在字典 - 表格
        let setting = dic.tableCheckboxRadioVal;
        objIdData = [];
        for (let i = 0; i < setting.length; i++) {
            let data = setting[i];
            objIdData.push({
                text: data.CRvalItem,
                value: data.CRvalID,
                default: data.Default,
            });
        }
    } else if (dic && dic.DataSource && isValidId(dic.DataSource)) { // 字典中定義從另一Object Value來
        objIdData = getObjDataFromRam(dic.DataSource, Page.ProgData);
    } else if (isValidId(srcOnHeader)) { // from another object value (定在Header的CustomSource裡)
        objIdData = getObjDataFromRam(srcOnHeader, Page.ProgData);
        objIdData = [...new Set(objIdData)];
    } else {
        objIdData = [];
    }
    objIdData = [{ text: ' --- ', value: '_pleaseSelect' }].concat(objIdData);
    return objIdData;
}
// Render
function renderCellButton(functionStr, btnContent) {
    if (!btnContent || btnContent == '') {
        btnContent = '<i class="fas fa-external-link-alt"></i>';
    }
    let button = document.createElement('button');
    // ----- Activity
    if (functionStr) {
        if (functionStr.startsWith('FUNOBJ_')) {
            // -#- 讀Functional Object
        }
        if (functionStr.includes('(') && functionStr.includes(')')) {
            if (functionStr.includes('${') && functionStr.includes('}')) {
                // 若有代入Flag，處理代入
                let flag = getStringBetween(functionStr, '${', '}', 'endFollowed');
                functionStr = functionStr.replace('${' + flag + '}', `tableGetFlagValue(this, '${flag}')`);
            }
            button.setAttribute('onclick', `${functionStr}`);
        } else {
            button.setAttribute('onclick', `${functionStr}(this)`);
        }
        // button.style.setProperty('cursor', 'pointer');
    } else { // 無設定Activity
        button.disabled = true;
        button.style.setProperty('cursor', 'not-allowed');
    }
    // ----- Content
    const container = document.createElement('div');
    container.innerHTML = btnContent;
    let nodes = container.childNodes; // (Including Text Nodes)
    for (let i = 0; i < nodes.length; i++) {
        button.appendChild(nodes[i].cloneNode(true));
    }
    return button;
}
function renderRadioChkboxGroup(options, type = 'radio') {
    if (!options) {
        options = [
            {
                text: '是',
                value: 'y'
            }, {
                text: '否',
                value: 'n'
            }
        ];
    }

    // Group Name必須Unique
    let groupName = `${currentDateTime('yyyyMMdd-hhmmss')}-${generateRandomCode(6)}`;

    let div = document.createElement('div');
    // div.className = 'radioChkboxGroup';
    div.className = `${type}Group`; // radioGroup / checkboxGroup

    for (let i = 0; i < options.length; i++) {
        let option = options[i];
        let id = `${groupName}-${option.value}`;
        // --- radio / checkbox
        let radio = document.createElement('input');
        radio.setAttribute('type', type);
        radio.id = id;
        radio.setAttribute('value', option.value);
        radio.setAttribute('name', groupName);
        // if (defaultVal) { // -#- 再加上Default Value
        //     radio.setAttribute('checked', 'true');
        // }
        // --- label
        let label = document.createElement('label');
        label.setAttribute('for', id);
        label.textContent = option.text;

        div.appendChild(document.createTextNode('  '));
        div.appendChild(radio);
        div.appendChild(label);
    }
    return div;
}
// ------------------------------ User ------------------------------
async function tableGetAllUser(tableId) {
    if (!Page.UserInfo) {
        Page.UserInfo = {};
    }
    let tableData = [];
    let objIdDataPath = ObjIDtoDbPath(tableId);//取得objId路徑
    if (Boolean(objIdDataPath.collection) && Boolean(objIdDataPath.field)) {
        tableData = getObjDataFromRam(tableId, Page.UserData);
        // console.log('資料 =', tableData);
    }
    if (tableData) {
        let tableHeaderInfo = tableGetHeaderID(tableId);
        let headerId = tableHeaderInfo.colKeys;
        // console.log('headerId =', headerId);
        let customType = tableHeaderInfo.CustomType;
        // console.log('customType =', customType);
        let user = [];
        for (let i = 0; i < customType.length; i++) {
            if (customType[i] == 'user') {
                let objIdDataPath = ObjIDtoDbPath(headerId[i]);
                let fieldName = objIdDataPath.field;
                // console.log('fieldName =', fieldName);
                for (let j = 0; j < tableData.length; j++) {
                    uniquePush(user, tableData[j][fieldName]);
                }
            }
        }
        // console.log('user =', user);
        for (let i = 0; i < user.length; i++) {
            if (user && user[i] && user[i] != '') {
                await getUserInfo(user[i]);
            }
        }
    }
}
async function getUserInfo(userId) {
    if (!Page.UserInfo[userId]) {
        let path = `/User/${userId}`;
        let readData = await DBreadDocFromPath(path);
        // Get Pic URL
        path = `/User/${userId}/pic`;
        let picUrl = null;
        await Db.storage().ref().child(path + '/' + readData.pic).getDownloadURL().then((url) => {
            picUrl = url;
        }).catch((error) => {
            // Handle any errors
            Page.UserInfo[userId] = null;
        });
        Page.UserInfo[userId] = {
            name: readData.name,
            picUrl: picUrl,
        };
    }
}
// ------------------------------ Copy Paste ------------------------------
function tableCopySelectedData(tableId, cut = false) {
    let table = document.getElementById(tableId);
    let tbody = document.querySelector(`#${tableId} table[id] tbody`);

    UserInput.Clipboard.type = 'Table';
    UserInput.Clipboard.type2nd = UserInput[tableId].mode;
    let selected;
    switch (UserInput.Clipboard.type2nd) {
        case 'row':
            {
                selected = [];
                let tr = tbody.querySelectorAll('tr');
                let ind = UserInput[UserInput.ActiveObjID].index;
                for (let i = 0; i < ind.length; i++) {
                    selected.push(tr[ind[i]]);
                }
                // UserInput.Clipboard.data = selected;
            }
            break;
        case 'column':
            break;
        case 'cell':
            selected = table.querySelectorAll('.selectHighlight');
            // UserInput.Clipboard.data = selected;
            break;
        default:
        // console.log('');
    }

    let res = [];
    {
        let headerInfo = tableGetHeaderID(tableId);
        let headers = headerInfo['colKeys'];
        switch (UserInput.Clipboard.type2nd) {
            case 'row':
                for (let i = 0; i < selected.length; i++) {
                    let entry = {}
                    let td = selected[i].querySelectorAll('td');
                    for (let j = 0; j < td.length; j++) {
                        let cellVal = tableGetCellElementData(td[j]);
                        let objId = headers[j];
                        if (isValidId(objId)) {
                            let objIdDataPath = ObjIDtoDbPath(objId);
                            let fields = objIdDataPath.field.split('-');
                            putDataIntoEntry(entry, fields, cellVal);
                        }
                    }
                    res.push(entry);
                }
                break;
            case 'column':
                break;
            case 'cell':
                for (let i = 0; i < selected.length; i++) {
                    let entry = {}
                    let cellVal = tableGetCellElementData(selected[i]);
                    let index = tableGetCellIndex(selected[i]);
                    let objId = headers[index.column];
                    if (isValidId(objId)) {
                        let objIdDataPath = ObjIDtoDbPath(objId);
                        let fields = objIdDataPath.field.split('-');
                        putDataIntoEntry(entry, fields, cellVal);
                    }
                    res.push(entry);
                }
                break;
            default:
            // console.log('');
        }
        UserInput.Clipboard.data = res;
    }
    // "剪下" 功能未完成
    if (cut) {
        // for (let i = 0; i < selected.length; i++) {
        //     selected[i].remove();
        // }
    }
}
function tableInsertDataFromClipboard(tableId, index) {
    if (UserInput.Clipboard.type == 'Table') {
        let copiedData = UserInput.Clipboard.data;
        let cnt = copiedData.length;
        tableInsertRow(tableId, index, cnt);
        for (let i = 0; i < copiedData.length; i++) {
            tableSetCellData(tableId, index + i, copiedData[i]);
        }
        // tableReadMode(tableId);
        let tbody = document.querySelector(`#${tableId} table[id] tbody`);
        let tr = tbody.querySelectorAll('tr');
        for (let i = 0; i < cnt; i++) {
            let td = tr[index + i].querySelectorAll('td');
            for (let j = 0; j < td.length; j++) {
                tableCellReadMode(td[j]);
            }
        }
    }

}
function tableCopy() {
    let tableData = tableGetDataWithHierarchy(UserInput.ActiveObjID);
    for (let i = 0; i < tableData.length; i++) {
        delete tableData[i].ItemNum; // for Naming Rule Random Number
    }
    UserInput.Clipboard.data = tableData;
}
function tablePaste() {
    let tableId = UserInput.ActiveObjID;
    tableSetDataWithHierarchy(tableId, UserInput.Clipboard.data);
    // tableReadMode(tableId);
    // tableResize(tableId);
}
// ------------------------------ Row ------------------------------
function tableAddRow(tableId) {
    tableRemoveEmptyFlag(tableId);

    let res = tableGetHeaderID(tableId);
    let colKeys = res['colKeys'];
    let CustomType = res['CustomType']; // column type
    res.tableId = tableId;

    let table = document.querySelector(`#${tableId} table[id]`);
    let tableRows = table.querySelectorAll('tbody tr').length;
    let newRowInd = tableRows + 1;

    let newRow = document.createElement('tr');
    if (newRowInd % 2 == 1) {
        newRow.setAttribute('class', 'odd');
    } else {
        newRow.setAttribute('class', 'even');
    }

    for (let colIndex = 0; colIndex < CustomType.length; colIndex++) {
        if (colKeys[colIndex] == 'ItemNum') {
            let td = document.createElement('td');
            td.setAttribute('class', `column-${colIndex + 1}`);
            td.textContent = newRowInd;
            newRow.appendChild(td);
        } else {
            let td = tableCreateEmptyTd(res, colIndex);
            newRow.appendChild(td);
        }
    }
    let tbody = table.querySelector('tbody');
    tbody.appendChild(newRow);

    for (let colIndex = 0; colIndex < CustomType.length; colIndex++) {
        if (CustomType[colIndex] == 'radio') {
            setRadioNameByID(tableId, colKeys[colIndex], colKeys[colIndex]);
        }
    }
    tableReadMode(tableId);
    jQuery(table).resize();

    jQuery(`#${tableId}`).trigger('tableAppearanceChange', [tableId, 'tableAddRow']); // 觸發Custom Signal供後續應用
}
function tableInsertRow(tableId, index, cnt = 1) { // 可替代tableAddRow (不給index時為加到最後)
    let res = tableGetHeaderID(tableId);
    let colKeys = res['colKeys'];
    let CustomType = res['CustomType']; // column type
    res.tableId = tableId;

    let table = document.querySelector(`#${tableId} table[id]`);

    let newRowInd;
    if (!index) {
        // 沒指定index，加到最後
        let tableRows = table.querySelectorAll('tbody tr').length;
        newRowInd = tableRows + 1;
    } else {
        newRowInd = index + 1;
    }

    let newRow = document.createElement('tr');
    if (newRowInd % 2 == 1) {
        newRow.setAttribute('class', 'odd');
    } else {
        newRow.setAttribute('class', 'even');
    }

    for (let colIndex = 0; colIndex < CustomType.length; colIndex++) {
        if (colKeys[colIndex] == 'ItemNum') {
            let td = document.createElement('td');
            td.setAttribute('class', `column-${colIndex + 1}`);
            td.textContent = newRowInd;
            newRow.appendChild(td);
        } else {
            let td = tableCreateEmptyTd(res, colIndex);
            newRow.appendChild(td);
        }
    }
    let tbody = table.querySelector('tbody');
    if (!index) {
        // 沒指定index，加到最後
        for (let i = 0; i < cnt; i++) {
            // tbody.appendChild(newRow);
            tbody.appendChild(newRow.cloneNode(true));
        }
    } else {
        tableRemoveSpan(tableId);
        for (let i = 0; i < cnt; i++) {
            // tbody.insertBefore(newRow, tbody.children[index]);
            tbody.insertBefore(newRow.cloneNode(true), tbody.children[index]);
        }
        tableSetSpan(tableId);
    }
    resetItemNum(tableId);

    for (let colIndex = 0; colIndex < CustomType.length; colIndex++) {
        if (CustomType[colIndex] == 'radio') {
            setRadioNameByID(tableId, colKeys[colIndex], colKeys[colIndex]);
        }
    }

    jQuery(table).resize();

    jQuery(`#${tableId}`).trigger('tableAppearanceChange', [tableId, 'tableInsertRow']); // 觸發Custom Signal供後續應用
}
function tableCreateEmptyTd(headerInfo, colIndex) {
    let res = headerInfo;
    let colKeys = res['colKeys'];
    let CustomType = res['CustomType']; // column type
    let CustomSource = res['CustomSource'];
    let customAlignment = res['CustomAlignment'];
    let customSetting = res['CustomSetting'];
    let generalFunction = res.generalFunction;

    let alignment = [];
    for (let i = 0; i < colKeys.length; i++) {
        let align = customAlignment[i];
        switch (align) {
            case 'L':
                align = 'left';
                break;
            case 'C':
                align = 'center';
                break;
            case 'R':
                align = 'right';
                break;
            default:
                align = 'center';
        }
        alignment.push(align);
    }

    let td = document.createElement('td');
    td.setAttribute('class', `column-${colIndex + 1}`);
    let cellGenFun = generalFunction[colIndex];
    cellGenFun = cellGenFun ? cellGenFun.toLowerCase() : null;
    switch (CustomType[colIndex]) {
        case 'text':
        case 'number':
        case 'user':
            td.setAttribute('style', `text-align: ${alignment[colIndex]}`);
            if (cellGenFun == 'currentuser' && System.iniDone) { // 用System.iniDone確認不是在ini時的預設三個空Row
                td.textContent = User.currUserID;
            }
            break;
        case 'date':
            if (cellGenFun == 'currentdate' && System.iniDone) {
                td.textContent = currentDateTime('yyyy-MM-dd');
            }
            break;
        case 'time':
            if (cellGenFun == 'currentdate' && System.iniDone) {
                td.textContent = currentDateTime('hh:mm');
            }
            break;
        case 'checkbox':
            let checkbox = document.createElement('input');
            checkbox.setAttribute('type', 'checkbox');
            checkbox.setAttribute('onchange', 'tableCheckboxChanged(this)');
            // checkbox.setAttribute('widget-disabled', true);
            td.appendChild(checkbox);
            break;
        case 'radio':
            let radio = document.createElement('input');
            radio.setAttribute('type', 'radio');
            td.appendChild(radio);
            break;
        case 'checkboxGroup':
        case 'radioGroup':
            {
                let type = 'radio';
                if (CustomType[colIndex] == 'checkboxGroup') { type = 'checkbox'; }
                let objId = colKeys[colIndex];
                let dic = getRamDic(objId); // Page.objIDs[objId].dictionary;
                let setting = dic.tableCheckboxRadioVal;
                if (setting) {
                    let options = [];
                    for (let i = 0; i < setting.length; i++) {
                        let data = setting[i];
                        options.push({
                            text: data.CRvalItem,
                            value: data.CRvalID,
                        });
                    }
                    let group = renderRadioChkboxGroup(options, type);
                    td.appendChild(group);
                }
            }
            break;
        case 'color':
            let color = document.createElement('input');
            color.setAttribute('type', 'color');
            // color.setAttribute('widget-disabled', true);
            td.appendChild(color);
            break;
        case 'select':
            let select = document.createElement('select');
            select.setAttribute('onclick', 'tableSelectOnClick()');
            select.setAttribute('style', `text-align: ${alignment[colIndex]}`);
            // select.setAttribute('widget-disabled', true);
            // if (CustomSource) {
            // let objIdData = getObjDataFromRam(CustomSource[colIndex], Page.ProgData);
            // objIdData = [...new Set(objIdData)];
            let objIdData = tableCellGetSelectOptions(colKeys[colIndex], CustomSource[colIndex]);
            let selectedInd = 0;
            for (let i = 0; i < objIdData.length; i++) {
                if (isObject(objIdData[i])) {
                    // 含有text & value的結構
                    let option = document.createElement('option');
                    option.innerHTML = objIdData[i]['text'];
                    option.setAttribute('value', objIdData[i]['value']);
                    // console.log('objIdData[i] =', objIdData[i]);
                    if (objIdData[i].default) {
                        selectedInd = i;
                    }
                    select.appendChild(option);
                } else {
                    // 只有value的結構
                    let option = document.createElement('option');
                    option.innerHTML = objIdData[i];
                    option.setAttribute('value', objIdData[i]);
                    select.appendChild(option);
                }
            }
            // console.log('selectedInd =', selectedInd);
            select.selectedIndex = selectedInd;
            // }//else if(){}
            tableSelectInitial(select);
            td.appendChild(select);
            break;
        case 'popup':
            {
                /*
                // `<a href="#elementor-action%3Aaction%3Dpopup%3Aopen%26settings%3DeyJpZCI6IjM2MTIyIiwidG9nZ2xlIjpmYWxzZX0%3D"><i class="fas fa-box-open"></i></a>`
                let popupId = CustomSource[colIndex];
                let hiddenBtn = document.querySelector(`.hiddenCellPopupButton-${popupId}`);
                if (!hiddenBtn) {
                    break;
                }
                let hiddenBtnA = hiddenBtn.querySelector('a');
                let href = hiddenBtnA.getAttribute('href');

                // a
                let a = document.createElement('a');
                a.setAttribute('href', href);
                a.setAttribute('class', 'cellPopup');
                a.setAttribute('onclick', `cellPopupProcess(this, '${popupId}')`);

                // icon
                let i = document.createElement('i');
                let icon = 'fas fa-external-link-alt';
                // 讀字典
                // let dictionary = Page.objIDs[colKeys[colIndex]].dictionary;
                // if (dictionary && dictionary.tableCellPopupIcon) {
                //     icon = dictionary.tableCellPopupIcon;
                // }
                // 讀Header
                if (customSetting[colIndex]) {
                    icon = customSetting[colIndex];
                }
                i.setAttribute('class', icon);

                a.appendChild(i);
                td.appendChild(a);
                */
            }
            {
                /* 250317 不需要這個，在ReadMode時再轉成Button就好
                console.log('EmptyTd popup');
                let popupId = CustomSource[colInd];
                let tableId = headerInfo.tableId;
                let hiddenBtn = document.querySelector(`#${tableId} .tableCellPopupButton[popup-id="${popupId}"]`);
                if (hiddenBtn.getAttribute('trig-method') == 'button') {
                    let href = hiddenBtn.getAttribute('href');
                    // a
                    let a = document.createElement('a');
                    a.setAttribute('href', href);
                    a.setAttribute('class', 'cellPopup');
                    // icon
                    let i = document.createElement('i');
                    let icon = hiddenBtn.getAttribute('popup-button-icon');
                    i.setAttribute('class', icon);
                    // 
                    a.appendChild(i);
                    col.appendChild(a);
                }
                */
            }
            break;
        case 'button':
            let functionStr = CustomSource[colIndex];
            let btnContent = customSetting[colIndex];
            let button = renderCellButton(functionStr, btnContent);
            td.appendChild(button);
            break;
        default:
            if (cellGenFun == 'id' && System.iniDone) {
                // td.textContent = generateTemporaryId();
            }
            break;
    }
    return td;
}
/* 未完成 */function tableInsertData(tableId, tableData, index) {
    // 待補
}
function tableDeleteRow(tableId) { // -#- index改為輸入、不用檢查mode
    // 再補上處理合併
    if (UserInput[tableId].mode == 'row') { // 如果選擇模式為'row'
        tableRemoveSpan(tableId);
        let table = document.querySelector(`#${tableId} table[id] tbody`);
        let index = UserInput[tableId].index;
        // Sort由大到小(從下面開始刪，否則有index問題)
        index.sort(function (a, b) {
            return b - a;
        });

        for (let i = 0; i < index.length; i++) {
            table.deleteRow(index[i]);
        }
        UserInput[tableId].index = [];
        UserInput[tableId].mode = null;
        resetItemNum(tableId);
        tableSetSpan(tableId);
        tableResize(tableId);
    }

    jQuery(`#${tableId}`).trigger('tableAppearanceChange', [tableId, 'tableDeleteRow']); // 觸發Custom Signal供後續應用
}
function tableReplaceRowData(tableId, index, tableData) {
    let res = tableGetHeaderID(tableId);
    let tHeadColKeys = res['colKeys'];
    let CustomType = res['CustomType']; // column type
    let customAlignment = res['CustomAlignment'];

    let currRowData = tableData;
    let trNum = index;

    let table = document.getElementById(tableId);
    let tbody = table.getElementsByTagName('tbody')[0];
    let oldTr = tbody.rows[trNum];
    let rowId = oldTr.getAttribute('rowId');
    let oldTd = oldTr.querySelectorAll('td');
    let mod;

    // console.log('currRowData=', currRowData);
    mod = ((trNum % 2) == 0) ? 'even' : 'odd';

    let tr = document.createElement('tr');
    if (rowId) { tr.setAttribute('rowId', rowId); }
    tr.setAttribute('class', mod);

    // let newRow = '<tr class="' + mod + '">';
    for (let col = 0; col < tHeadColKeys.length; col++) {
        let key = tHeadColKeys[col];
        // console.log('----- key =', key);
        let alignment = customAlignment[col];
        switch (alignment) {
            case 'L':
                alignment = 'left';
                break;
            case 'C':
                alignment = 'center';
                break;
            case 'R':
                alignment = 'right';
                break;
            default:
                alignment = 'center';
        }
        // let css = `style="text-align: ${alignment};"`;

        if (key && ((key == 'ItemNum') || (key.toUpperCase() == 'ITEMNUM'))) { // 項次
            let data = currRowData[key];
            // console.log('data =', data);
            let summaryAction = getWindowAction();
            // console.log('summaryAction =', summaryAction);
            if (summaryAction == 'select') {
                // 跳出總表選擇
                let td = document.createElement('td');
                td.setAttribute('class', `column-${col + 1}`);
                td.style.cssText = `text-align: ${alignment};`;
                let checkbox = document.createElement('input');
                checkbox.setAttribute('type', 'checkbox');
                td.appendChild(checkbox);

                tr.appendChild(td);
            } else if (data) {
                // 把Doc Name藏這
                let td = document.createElement('td');
                td.setAttribute('class', `column-${col + 1}`);
                let docName = document.createElement('span');
                docName.setAttribute('id', data);
                docName.textContent = trNum + 1;
                td.appendChild(docName);

                tr.appendChild(td);
            } else {
                // 單純加序號
                let td = document.createElement('td');
                td.setAttribute('class', `column-${col + 1}`);
                td.textContent = trNum + 1;
                tr.appendChild(td);
            }
        } else { // 一般欄位
            // get value
            let data = getObjectDataFromEntry(currRowData, key);
            // console.log('data =', data);
            // if (data != null && data != undefined) {
            if (isValidValue(data)) {
                let td = document.createElement('td');
                td.setAttribute('class', `column-${col + 1}`);
                td.style.cssText = `text-align: ${alignment};`;

                // 250316 改共用tableSetTdData
                tableSetTdData(td, data, CustomType[col]);
                /*
                if (isObject(data)) {
                    data = data.text;
                }
                try {
                    let node, nodeName;
                    if (data.includes('<') && data.includes('>')) {
                        // node = jQuery(data);
                        // nodeName = jQuery(data).get(0).nodeName;
                        const container = document.createElement('div');
                        container.innerHTML = data;
                        node = container.firstChild;
                        nodeName = node.nodeName;
                    } else {
                        nodeName = '#text';
                    }
                    // console.log('nodeName =', nodeName);
                    switch (nodeName) {
                        case 'A':
                        case 'INPUT':
                        case 'SELECT':
                        case 'DIV':
                            // td.append(node);
                            td.appendChild(node);
                            break;
                        default:
                            // console.log('not HTML Tag');
                            td.textContent = data;
                    }
                } catch (e) {
                    // console.log('jQuery err');
                    td.textContent = data;
                }
                */
                tr.appendChild(td);
            } else {
                // 用舊資料
                tr.appendChild(oldTd[col].cloneNode(true));
            }
        }
    }
    oldTr.replaceWith(tr);
}
// ------------------------------ Column ------------------------------
function tableChangeColumnClass(cell, action, number) {
    let classStr = cell.getAttribute('class');
    let class_split = classStr.split(' ');

    let foundInd = -1;
    for (let i = 0; i < class_split.length; i++) {
        if (class_split[i].includes('column-')) {
            foundInd = i;
            break;
        }
    }
    if (foundInd < 0) { // 原本Class裡沒有'column-n'
        class_split.push('column-0');
        foundInd = class_split.length - 1; // last item
    }
    switch (action) {
        case '+1':
            {
                let colInd = parseInt(class_split[foundInd].split('-')[1], 10);
                class_split[foundInd] = `column-${colInd + 1}`;
            }
            break;
        case '-1':
            {
                let colInd = parseInt(class_split[foundInd].split('-')[1], 10);
                class_split[foundInd] = `column-${colInd - 1}`;
            }
            break;
        case 'number':
            class_split[foundInd] = `column-${number}`;
            break;
        default:
        // console.log('');
    }
    cell.setAttribute('class', class_split.join(' '));
}
// 新增(Add)Column也用此Function，不給index : Add Column
function tableInsertColumn(tableId, index, cnt = 1) {
    let tableSettings = Page.objIDs[tableId].dataTable.settings;
    let tbodyOri = document.querySelector(`#${tableId} table[id] tbody`);
    let tbodyCopied = tbodyOri.cloneNode(true);
    tbodyOri.remove();

    let newColInd;
    if (!index) {
        // 沒指定index，加到最後
        newColInd = tbodyCopied.querySelectorAll('tr')[0].querySelectorAll('td').length;
    } else {
        newColInd = index + 1;
    }
    console.log('newColInd =', newColInd);

    // 取消凍結窗格
    jQuery(`#${tableId} table[id]`).DataTable().destroy();
    // let table = Page.objIDs[tableId].dataTable.table;
    // table.destroy();
    { // insert thead
        let thead = document.querySelector(`#${tableId} table[id] thead`);
        console.log('thead =', thead);
        const headRows = thead.getElementsByTagName('tr');
        for (let i = 0; i < headRows.length; i++) {
            const row = headRows[i];
            // Create a new cell
            const cell = document.createElement('th');
            cell.setAttribute('class', `column-${index + 1}`);
            cell.setAttribute('rowspan', '1');
            cell.setAttribute('colspan', '1');

            // Insert the cell at the specified column index
            const existingCells = row.getElementsByTagName('th');

            for (let cntInd = 0; cntInd < cnt; cntInd++) {
                const copiedCell = cell.cloneNode(true);
                copiedCell.textContent = (newColInd + cntInd);

                if (existingCells.length >= index) {
                    row.insertBefore(copiedCell, existingCells[index]);
                    for (let j = (index + 1); j < existingCells.length; j++) {
                        tableChangeColumnClass(existingCells[j], '+1');
                    }
                } else {
                    row.appendChild(copiedCell);
                }
            }
        }

        if (index) {
            resetHeaderNum(tableId);
        }
    }
    // 凍結窗格
    let tableNew = jQuery(`#${tableId} table[id]`).DataTable(tableSettings);
    // Page.objIDs[tableId].dataTable.table = tableNew;
    { // RAM中複製的tbody插入Column
        const bodyRows = tbodyCopied.getElementsByTagName('tr');
        for (let i = 0; i < bodyRows.length; i++) {
            const row = bodyRows[i];
            // Create a new cell
            const cell = document.createElement('td');
            cell.setAttribute('class', `column-${index + 1}`);
            // Insert the cell at the specified column index
            const existingCells = row.getElementsByTagName('td');

            for (let cntInd = 0; cntInd < cnt; cntInd++) {
                const copiedCell = cell.cloneNode(true);
                if (existingCells.length >= index) {
                    row.insertBefore(copiedCell, existingCells[index]);
                    for (let j = (index + 1); j < existingCells.length; j++) {
                        tableChangeColumnClass(existingCells[j], '+1');
                    }
                } else {
                    row.appendChild(copiedCell);
                }
            }
        }
    }
    { // Replace tbody
        let tbody = document.querySelector(`#${tableId} table[id] tbody`);
        tbody.replaceWith(tbodyCopied);
    }
    tableResize(tableId);
}
// ------------------------------  ------------------------------
function setRadioNameByID(tableID, colID, name) { // 設定Radio為群組
    name = `${tableID}_${colID}`;
    let colKey = tableGetHeaderID(tableID);
    colKey = colKey.colKeys;
    let index = colKey.indexOf(colID);

    let tbody = document.querySelector(`#${tableID} table[id] tbody`);
    let rows = tbody.querySelectorAll('tr');

    for (let row = 0; row < rows.length; row++) {
        let currRow = rows[row];
        let cols = currRow.querySelectorAll('td');
        let input = cols[index].querySelector('input');
        input.setAttribute('name', name);
        input.setAttribute('value', row);
        input.setAttribute('onchange', 'tableRadioChangeProcess(this)');
    }
}
function tableRadioChangeProcess(target) {
    let table = target.closest(`table[id]`);
    let div = table.closest(`div[id^="${System.IdPrefix}_"]`);
    let tableId = div.id;
    // console.log('tableId =', tableId);
    let index = tableGetCellIndex(target);
    // console.log('index =', index);
    let res = tableGetHeaderID(tableId);
    let header = res['colKeys'];
    let actHeaderId = header[index.column];
    // console.log('actHeaderId =', actHeaderId);
    // Trigger change
    try {
        pageListenTableHeader(actHeaderId);
    } catch (e) {
        console.log('dont need to ListenTableHeader');
    }
    jQuery(`#${actHeaderId}`).trigger('change', { radioValue: target.value });

    tableCheckboxChanged(target); // 新，上面的還需要?
}
function tableChkboxRadioAddOnChange() {
}
function tableSelectOnClick() {
    let select = jQuery(event.target);
    tableSelectInitial(select);
}
function tableSelectInitial(select) {
    let val = jQuery(select).val();
    switch (val) {
        case 'B1':
        case 'B2':
        case 'B3':
            jQuery(select).attr('priorityStyle', 'B');
            break;
        case 'M1':
        case 'M2':
        case 'M3':
            jQuery(select).attr('priorityStyle', 'M');
            break;
        case 'N1':
        case 'N2':
        case 'N3':
            jQuery(select).attr('priorityStyle', 'N');
            break;
        default:
        // console.log('');
    }
    switch (val) {
        case 'Idle':
        case 'Active':
        case 'Done':
        case 'Closed':
        case 'Pending':
        case 'Drop':
            jQuery(select).attr('statusStyle', val);
            break;
        default:
        // console.log('');
    }
}
function tableToggleAllCheckeState(tableId, index) {
    for (let ind = 0; ind < index.length; ind++) {
        let actIndex = index[ind];
        let res = tableGetHeaderID(tableId);
        let type = res['CustomType'][actIndex];
        if (type == 'checkbox') {
            let headerId = res['colKeys'][actIndex];
            let currCheckState = UserInput[headerId][actIndex];
            if (currCheckState) {
                UserInput[headerId][actIndex] = false;
            } else {
                UserInput[headerId][actIndex] = true;
            }
            let tbody = document.querySelector(`#${tableId} table[id] tbody`);
            let rows = tbody.querySelectorAll('tr');
            for (let i = 0; i < rows.length; i++) {
                let td = rows[i].querySelectorAll('td')[actIndex];
                let checkbox = td.querySelector('input[type="checkbox"]');
                checkbox.checked = UserInput[headerId][actIndex];
            }
        }
    }
}
// ------------------------------ Move , Visible ------------------------------
function tableMoveRow(tableId, index, action, position = 'tbody') { // index : Start from 0 // action : 'moveUp' / 'moveDown'
    // console.log('tableId =', tableId);
    let table = document.querySelector(`#${tableId} table[id] ${position}`);
    // console.log('table =', table);
    // console.log('table.rows =', table.rows);
    let selRows = [];
    for (let i = 0; i < index.length; i++) {
        let row = table.rows[index[i]];
        selRows.push(row);
    }
    // console.log('selRows =', selRows);

    tableRemoveSpan(tableId);

    switch (action) {
        case 'moveUp':
            let firstRow = selRows[0]; // 選到的第一項
            const previousRow = firstRow.previousElementSibling; // Get the previous sibling row
            if (previousRow) {
                for (let i = 0; i < selRows.length; i++) {
                    let row = selRows[i];
                    row.parentNode.insertBefore(row, previousRow); // Swap the rows
                }
            }
            break;
        case 'moveDown':
            let lastRow = selRows[selRows.length - 1]; // 選到的最後一項
            // console.log('lastRow =', lastRow);
            const nextRow = lastRow.nextElementSibling; // Get the next sibling row
            if (nextRow) {
                let row = selRows[0]; // 下一個插在第一個前
                row.parentNode.insertBefore(nextRow, row);
            }
            break;
        default:
    }

    tableSetSpan(tableId);
    resetItemNum(tableId);

    jQuery(`#${tableId}`).trigger('tableAppearanceChange', [tableId, 'tableMoveRow']); // 觸發Custom Signal供後續應用
}
function tableMoveColumn(tableId, index, action) { // index : Start from 0 // action : 'moveRight' / 'moveLeft'
    // console.log('ColumnIndex =', tableCellGetColumnIndex(UserInput.Target));
    // ----- remove all span (含隱藏Header)
    let thead = document.querySelectorAll(`#${tableId} thead`);
    for (let i = 0; i < thead.length; i++) {
        removeThSpan(thead[i]);
    }
    tableRemoveSpan(tableId);
    // ----- move
    // ----- change column class
    for (let k = 0; k < index.length; k++) {
        let ind = index[k];
        switch (action) {
            case 'moveRight':
                {
                    let tr = document.querySelectorAll(`#${tableId} tr`);
                    for (var i = 0; i < tr.length; i++) {
                        let row = tr[i];
                        let cell = row.cells[ind];
                        let nextCell = row.cells[ind + 1];
                        let next2Cell = row.cells[ind + 2];
                        if (ind + 1 < row.cells.length) {
                            row.insertBefore(cell, next2Cell);

                            tableChangeColumnClass(nextCell, 'number', ind + 1);
                            tableChangeColumnClass(cell, 'number', ind + 2);
                        }
                    }
                }
                break;
            case 'moveLeft':
                {
                    let tr = document.querySelectorAll(`#${tableId} tr`);
                    for (let i = 0; i < tr.length; i++) {
                        let row = tr[i];
                        let cell = row.cells[ind];
                        let prevCell = row.cells[ind - 1];
                        row.insertBefore(cell, prevCell);

                        tableChangeColumnClass(prevCell, 'number', ind + 1);
                        tableChangeColumnClass(cell, 'number', ind);
                    }
                }
                break;
            default:
        }
    }

    // ----- set all span
    tableSetTheadSpan(tableId);
    tableSetSpan(tableId);

    // ----- tableResize
    tableResize(tableId);
}
function tableRowVisible(tableId, index, visible) {
    // console.log('index =', index);
    let tbody = document.querySelector(`#${tableId} table[id] tbody`);
    { // --- Remove All Marked Cell Mark Attr
        let marks = tbody.querySelectorAll('td[hideRowMark]');
        for (let i = 0; i < marks.length; i++) {
            marks[i].removeAttribute('hideRowMark');
        }
    }
    if (false) { // --- 增減Row Ind to "Hide" Array
        if (!UserInput[tableId].hideRow) {
            UserInput[tableId].hideRow = [];
        }
        let actArr = UserInput[tableId].hideRow;
        if (visible) {
            let min = index[0];
            let max = index[index.length - 1];
            // Remove Item from "Hide" Array
            let hideArr = [];
            for (let i = 0; i < actArr.length; i++) {
                let ind = actArr[i];
                if (min < ind && ind < max) {
                } else {
                    hideArr.push(actArr[i]);
                }
            }
            actArr = hideArr;
        } else {
            // Add Item to "Hide" Array
            actArr = actArr.concat(index);
        }
        console.log('Hide Row Index =', actArr);
        UserInput[tableId].hideRow = actArr;
    }
    if (false) { // --- 開始隱藏 (用DataTables的隱藏功能)
        tableRemoveSpan(tableId);
        let dataTable = Page.objIDs[tableId].dataTable.table;
        jQuery.fn.dataTable.ext.search.pop();
        jQuery.fn.dataTable.ext.search.push(
            function (settings, data, dataIndex) {
                return !(UserInput[tableId].hideRow.includes(dataIndex));
            }
        );
        dataTable.draw();
        tableSetSpan(tableId);
        // tableResize(tableId);
    }
    let allTr = tbody.querySelectorAll('tr');
    // console.log('allTr =', allTr.length);
    { // --- 開始隱藏 (直接對HTML設定隱藏)
        for (let i = 0; i < index.length; i++) {
            let ind = index[i];
            let tr = allTr[ind];
            if (visible) {
                if (index.length == 1) { // 只有選1 Row取消隱藏 > 該Row的上、下Row取消隱藏
                    if ((ind - 1) >= 0) { index.push(ind - 1); }
                    if ((ind + 1) < allTr.length) { index.push(ind + 1); }
                }
                // tr.style.removeProperty('display');
                // tr.removeAttribute('hidden-row');
                tr.classList.remove('hidden-row');
            } else {
                // tr.style.setProperty('display', 'none');
                // tr.setAttribute('hidden-row', 1);
                tr.classList.add('hidden-row');
            }
        }
    }
    tableRemoveSpan(tableId);
    tableSetSpan(tableId);
    { // ----- 隱藏的標記
        // let hiddenRow = tbody.querySelectorAll('tr[hidden-row]');
        let hiddenRow = tbody.querySelectorAll('tr.hidden-row');
        for (let i = 0; i < hiddenRow.length; i++) {
            let currRow = hiddenRow[i];
            let prevRow = currRow.previousElementSibling;
            let nextRow = currRow.nextElementSibling;
            // console.log('prevRow =', prevRow);
            // console.log('nextRow =', nextRow);
            if (prevRow) {
                let td = prevRow.querySelector('td.column-1');
                td.setAttribute('hideRowMark', 'bottom');
            }
            if (nextRow) {
                let td = nextRow.querySelector('td.column-1');
                td.setAttribute('hideRowMark', 'top');
            }
        }
    }
    jQuery(`#${tableId}`).trigger('tableAppearanceChange', [tableId, 'tableRowVisible']); // 觸發Custom Signal供後續應用
}
function tableRemoveHide(tableId) {
    // let hideRow = document.querySelectorAll(`#${tableId} table[id] tbody tr[hidden-row]`);
    let hideRow = document.querySelectorAll(`#${tableId} table[id] tbody tr.hidden-row`);
    for (let i = 0; i < hideRow.length; i++) {
        // hideRow[i].style.removeProperty('display');
        // hideRow[i].removeAttribute('hidden-row');
        hideRow[i].classList.remove('hidden-row');
    }
}
function tableColumnVisible(tableId, index, visible, option = { mark: true }) {
    /*
    option = {
        mark: true, // Header要不要標記這之間有隱藏的column
    };
    */
    console.log('操作Index =', index);

    let table = document.getElementById(tableId);
    let cssTagName = 'columnVisible';
    { // --- Remove All Marked Cell Mark Attr
        let marks = table.querySelectorAll('th[hideColMark]');
        for (let i = 0; i < marks.length; i++) {
            marks[i].removeAttribute('hideColMark');
        }
        tableRemoveStyleTag(tableId, cssTagName);
    }
    tableRemoveTheadSpan(tableId); // for Old ver Span
    let hiddenCols = [];
    { // --- 取得目前隱藏中的Column
        let thead = table.querySelector('thead');
        let hiddenCell = thead.querySelectorAll('.hidden-col');
        // console.log('hiddenCell =', hiddenCell);
        for (let i = 0; i < hiddenCell.length; i++) {
            const index = tableGetCellIndex(hiddenCell[i]);
            uniquePush(hiddenCols, index.column);
        }
    }
    { // --- Append / Remove new Index
        if (visible) { // Remove Item from "Hide" Array
            for (let i = 0; i < index.length; i++) {
                let ind = hiddenCols.indexOf(index[i]);
                if (ind !== -1) {
                    hiddenCols.splice(ind, 1);
                }
            }
        } else { // Add Item to "Hide" Array
            uniquePush(hiddenCols, index);
        }

        hiddenCols.sort((a, b) => a - b); // ascending
        console.log('hiddenCols =', hiddenCols);
    }
    { // --- 開始畫面隱藏 : thead加上隱藏Flag (統一標在Header最下面的Row)
        let thead = table.querySelectorAll('thead');
        for (let i = 0; i < hiddenCols.length; i++) {
            for (let j = 0; j < thead.length; j++) {
                hideRowIndCell(thead[j], hiddenCols[i]);
            }
        }

        function hideRowIndCell(target, index) {
            let tr = target.querySelectorAll('tr');
            for (let i = 0; i < tr.length; i++) {
                let cells = tr[i].querySelectorAll('th, td');
                // cells[index].style.setProperty('display', 'none');
                cells[index].classList.add('hidden-col');
            }
        }
    }
    { // --- 開始畫面隱藏 : tbody用CSS隱藏
        let cssCode = '';
        for (let i = 0; i < hiddenCols.length; i++) {
            cssCode += `#${tableId} tbody tr td:nth-child(${hiddenCols[i] + 1}) {
                display: none;
            }`;
        }
        // console.log('cssCode =', cssCode);
        tableAppendStyle(tableId, cssCode, cssTagName);
    }
    tableSetTheadSpan(tableId);
    if (option.mark !== false) { // ----- 隱藏的標記
        for (let i = 0; i < hiddenCols.length; i++) {
            let before = document.querySelectorAll(`#${tableId} .dataTables_scrollHead thead .column-${hiddenCols[i] + 1 - 1}`); // +1 因為class上的column index從1開始
            before[before.length - 1].setAttribute('hideColMark', 'right');

            let after = document.querySelectorAll(`#${tableId} .dataTables_scrollHead thead .column-${hiddenCols[i] + 1 + 1}`);
            after[after.length - 1].setAttribute('hideColMark', 'left');
        }
    }

    tableResize(tableId);
    // UserInput[tableId].hideCol = actArr;

    jQuery(`#${tableId}`).trigger('tableAppearanceChange', [tableId, 'tableColumnVisible']); // 觸發Custom Signal供後續應用
}
function tableColumnVisibleOld(tableId, index, visible) {
    jQuery(`#${tableId} th`).removeAttr('beforeHide');
    jQuery(`#${tableId} th`).removeAttr('afterHide');
    console.log('操作Index =', index);
    let actArr = UserInput[tableId].hideCol;

    tableRemoveSpan(tableId);
    // 全部顯示
    let table = Page.objIDs[tableId].dataTable.table;
    for (let i = 0; i < actArr.length; i++) {
        table.column(index).visible(true);
    }
    { // RAM Array處理
        if (visible) { // Remove Item from "Hide" Array
            for (let i = 0; i < index.length; i++) {
                let ind = actArr.indexOf(index[i]);
                if (ind !== -1) {
                    actArr.splice(ind, 1);
                }
            }
        } else { // Add Item to "Hide" Array
            uniquePush(actArr, index);
        }
    }
    { // 開始畫面隱藏
        for (let i = 0; i < actArr.length; i++) {
            table.column(index).visible(false);
        }
        tableSetSpan(tableId);
        tableResize(tableId);
    }

    console.log('設定值 =', actArr);
    for (let i = 0; i < actArr.length; i++) {
        let before = jQuery(`#${tableId} thead .column-${actArr[i] - 1}`)[0];
        jQuery(before).attr('beforeHide', '');
        let after = jQuery(`#${tableId} thead .column-${actArr[i] + 1}`)[0];
        jQuery(after).attr('afterHide', '');
    }

    UserInput[tableId].hideCol = actArr;
}
// ------------------------------ Sorting ------------------------------ 
function tableSortAsc(tableId) {
    let tableData = tableGetDataWithHierarchy(tableId);

    let index = UserInput[UserInput.ActiveObjID].index;
    let res = tableGetHeaderID(tableId);
    let header = res['colKeys'];
    // console.log('index =', index);
    // console.log('header =', header);
    key = header[index[0]].split('_')[2]; // (已Fix)這樣寫只支援一層
    key = key.split('-');
    tableData.sort(SortByKeyDown);
    tableClearData(tableId);
    tableSetDataWithHierarchy(tableId, tableData);
    tableReadMode(tableId);
    tableSetSpan(tableId);
    tableResize(tableId);
    Page.objIDs[tableId].sortingAsc = true;
    function SortByKeyDown(a, b) {
        // aVal = isValidValue(a[key]) ? a[key] : '';
        // bVal = isValidValue(b[key]) ? b[key] : '';

        let aVal = getVal(a, key);
        let bVal = getVal(b, key);
        aVal = isValidValue(aVal) ? aVal : '';
        bVal = isValidValue(bVal) ? bVal : '';
        // console.log('--------------- Log_Divider ---------------');
        // console.log('a =', aVal);
        // console.log('b =', bVal);
        return ((aVal <= bVal) ? -1 : ((aVal > bVal) ? 1 : 0));
    }
    function getVal(obj, fieldName) {
        let val;
        let entry = JSON.parse(JSON.stringify(obj)); // deepCopy
        for (let i = 0; i < fieldName.length; i++) {
            let key = fieldName[i];
            if (i == (fieldName.length - 1)) { // 最後一個
                val = entry[key];
            } else {
                if (key in entry) {
                    entry = entry[key]; // 路徑存在,更新entry
                } else {
                    entry[key] = {}; // 路徑不存在,建立entry
                    entry = entry[key];
                }
            }
        }
        return val;
    }
}
function tableSortDes(tableId) {
    let tableData = tableGetDataWithHierarchy(tableId);

    let index = UserInput[UserInput.ActiveObjID].index;
    index = index[0];
    let res = tableGetHeaderID(tableId);
    let header = res['colKeys'];
    key = header[index].split('_')[2]; // (已Fix)這樣寫只支援一層
    key = key.split('-');
    tableData.sort(SortByKeyUp);
    tableClearData(tableId);
    tableSetDataWithHierarchy(tableId, tableData);
    tableReadMode(tableId);
    tableSetSpan(tableId);
    tableResize(tableId);

    Page.objIDs[tableId].sortingAsc = false;
    function SortByKeyUp(a, b) {
        // let aVal = isValidValue(a[key]) ? a[key] : '';
        // let bVal = isValidValue(b[key]) ? b[key] : '';
        let aVal = getVal(a, key);
        let bVal = getVal(b, key);
        aVal = isValidValue(aVal) ? aVal : '';
        bVal = isValidValue(bVal) ? bVal : '';
        return ((aVal >= bVal) ? -1 : ((aVal < bVal) ? 1 : 0));
    }
    function getVal(obj, fieldName) {
        let val;
        let entry = JSON.parse(JSON.stringify(obj)); // deepCopy
        for (let i = 0; i < fieldName.length; i++) {
            let key = fieldName[i];
            if (i == (fieldName.length - 1)) { // 最後一個
                val = entry[key];
            } else {
                if (key in entry) {
                    entry = entry[key]; // 路徑存在,更新entry
                } else {
                    entry[key] = {}; // 路徑不存在,建立entry
                    entry = entry[key];
                }
            }
        }
        return val;
    }
}
// ------------------------------ Artwork ------------------------------
function tableAppendStyle(tableId, cssContent, tag) {
    let style = document.querySelector(`style[for="${tableId}"]`);
    if (!style) {
        style = document.createElement('style');
        style.setAttribute('for', tableId);
        document.head.appendChild(style);
    }

    style.textContent = style.textContent || '';

    if (tag) {
        // 用標籤包住，方便之後移除
        cssContent = `/* tag:${tag} */\n${cssContent}\n/* endtag:${tag} */
        `;
    }

    if (style.textContent.length > 0) {
        style.textContent += `\n${cssContent}`;
    } else {
        style.textContent = cssContent;
    }
}

function tableRemoveStyleTag(tableId, tag) {
    let style = document.querySelector(`style[for="${tableId}"]`);
    if (!style) return;

    // 建正則去找特定 tag 包住的區段
    let pattern = new RegExp(`\\/\\*\\s*tag:${tag}\\s*\\*\\/[\\s\\S]*?\\/\\*\\s*endtag:${tag}\\s*\\*\\/`, 'g');
    style.textContent = style.textContent.replace(pattern, '').trim();
}
// Highlight
/*
--- Function ---

--- Inputs ---
let position = [1, 2];
let artwork = [
    {
        key: 'border',
        value: '3px solid #000000'
    },
];
*/
function tableHighlightCell(tableId, artwork) {
    for (let artInd = 0; artInd < artwork.length; artInd++) {
        for (let i = 0; i < UserInput[tableId].selected.length; i++) {
            let item = UserInput[tableId].selected[i];
            item.style[artwork[artInd].key] = artwork[artInd].value;
            item.classList.add('selectHighlight');
        }
    }
}
function tableHighlightEntireRow(tableId, artwork) {
    for (let i = 0; i < UserInput[tableId].index.length; i++) {
        let selectedInd = UserInput[tableId].index[i];
        let table = document.getElementById(tableId);
        for (let artInd = 0; artInd < artwork.length; artInd++) {
            // jQuery(`#${tableId} table[id] tbody tr:nth-child(${index + 1}) td`).css(artwork[i].key, artwork[i].value);
            let td = table.querySelectorAll(`tr:nth-child(${selectedInd + 1}) td`);
            for (let j = 0; j < td.length; j++) {
                td[j].style[artwork[artInd].key] = artwork[artInd].value;
                td[j].classList.add('selectHighlight');
            }
        }
    }
}
function tableHighlightEntireColumn(tableId, artwork) {
    // console.log(UserInput[tableId].index);
    for (let i = 0; i < UserInput[tableId].index.length; i++) {
        let selectedInd = UserInput[tableId].index[i];
        let table = document.getElementById(tableId);
        for (let artInd = 0; artInd < artwork.length; artInd++) {
            // jQuery(`#${tableId} table[id] tbody tr td:nth-child(${index + 1})`).css(artwork[i].key, artwork[i].value);
            let column = table.getElementsByClassName(`column-${selectedInd + 1}`);
            for (let j = 0; j < column.length; j++) {
                column[j].style[artwork[artInd].key] = artwork[artInd].value;
                column[j].classList.add('selectHighlight');
            }
        }
    }
}
function tableRemoveSelectHighlight(tableId) {
    let table = document.getElementById(tableId);
    let selected = table.getElementsByClassName('selectHighlight');
    for (let i = selected.length - 1; i >= 0; i--) {
        selected[i].style['background-color'] = '';
        selected[i].classList.remove('selectHighlight');
    }
}
// Animation
function removeFloatAnimation() {
    let selectFloat = document.querySelectorAll('.selectFloat');
    for (let i = 0; i < selectFloat.length; i++) {
        selectFloat[i].classList.remove('selectFloat');
        selectFloat[i].style['box-shadow'] = '';
    }
}
function tableSetFloatAnimation() { // Unused
    let mode = UserInput[UserInput.ActiveObjID].mode;
    let tableId = UserInput.ActiveObjID;
    switch (mode) {
        case 'row':
            {
                let selected = UserInput[UserInput.ActiveObjID].index;
                let lastInd = selected.length - 1;
                let tbody = document.querySelector(`#${tableId} table[id] tbody`);
                for (let i = 0; i < selected.length; i++) {
                    let selectedInd = selected[i];
                    let tr = tbody.querySelector(`tr:nth-child(${selectedInd + 1})`);
                    tr.style['box-shadow'] = '0 3px 15px 3px rgba(51, 51, 51, 0.5)';
                    tr.classList.add('selectFloat');
                }
            }
            break;
        case 'column':
            { }
            break;
        case 'cell':
            { }
            break;
        default:
        // console.log('');
    }
}
// ------------------------------ DataTable ------------------------------
function initialDataTable(selector, height = '70vh') {
    // console.log('initialDataTable =', selector);
    if (isValidId(selector)) {
        selector = `#${selector}`;
    }
    let table = document.querySelector(`${selector} table[id]`);
    if (table.classList.contains('dataTable')) {
        // 已Initial
        return;
    }
    let tableClass = table.className;
    let disableFreeze = tableClass.includes('nofix');
    let info = {
        settings: {},
        table: null
    };

    disableFreeze = false;
    if (!disableFreeze) { // -#- 暫時"nofix"先不啟用 DataTable
        let tableSettings = {
            bFilter: false,
            paging: false, // 是否建立分頁
            // pageLength: 25,
            // lengthChange: true, // 呈現選單
            // lengthMenu: [5, 10, 25, 50], // 選單值設定
            searching: true, // 搜索功能
            dom: 'lrt',

            autoWidth: true,
            scrollY: height, // 固定可以上下滑動的高度
            scrollCollapse: true,
            scrollX: true,

            ordering: false, // 開啟排序

            info: false,
            responsive: false,
            columnDefs: [{
                // "visible": false,
                // "targets": -1
                defaultContent: "-",
                targets: "_all"
            }],
        };
        // if (disableFreeze) {
        //     // -#- 固定啟用 DataTable
        //     delete tableSettings.scrollY;
        //     delete tableSettings.scrollCollapse;
        // }
        {
            let colResize = {
                isEnabled: true,
                hoverClass: 'dt-colresizable-hover',
                hasBoundCheck: true,
                minBoundClass: 'dt-colresizable-bound-min',
                maxBoundClass: 'dt-colresizable-bound-max',
                saveState: true,
                isResizable: function (column) {
                    return column.idx !== 2;
                },
                onResize: function (column) {
                    //console.log('...resizing...');
                },
                onResizeEnd: function (column, columns) {
                    console.log('I have been resized!');
                },
                stateSaveCallback: function (settings, data) {
                    let stateStorageName = window.location.pathname + "/colResizeStateData";
                    localStorage.setItem(stateStorageName, JSON.stringify(data));
                },
                stateLoadCallback: function (settings) {
                    let stateStorageName = window.location.pathname + "/colResizeStateData",
                        data = localStorage.getItem(stateStorageName);
                    return data != null ? JSON.parse(data) : null;
                }
            };
            tableSettings.colResize = colResize;
        }

        let table = jQuery(`${selector} table[id]`).DataTable(tableSettings);

        info = {
            settings: tableSettings,
            table: table
        };
    }

    return info;
}
/** 設定Table凍結窗格
 * 
 * 設定無凍結：Table Class新增"nofix"
 *
 * 變數範例
 * tableId : 'tablepress-100'
 * height : '50vh' // 不填則預設75vh
 */
function setFreezeHeader(tableId, height) {
    let tableHeight = '75vh';
    if (height) {
        tableHeight = height;
    }
    jQuery(`#${tableId} table[id]`).DataTable({
        bFilter: false,
        autoWidth: true,
        scrollY: tableHeight,   // 固定可以上下滑動的高度
        scrollCollapse: true,
        scrollX: true,
        paging: false,   // 是否建立分頁
        // "pageLength": 25,
        // lengthChange: true,   // 呈現選單
        // lengthMenu: [5, 10, 25, 50],   // 選單值設定

        ordering: false,   // 開啟排序
        info: false,
        responsive: false,
        columnDefs: [{
            // "visible": false,
            // "targets": -1
            defaultContent: "-",
            targets: "_all"
        }],
        searching: false   // 搜索功能
    });
}
function updateTableSettings(tableId, tableSettings) {
    tableRemoveSpan(tableId);
    jQuery(`#${tableId} table[id]`).DataTable().destroy();
    let table = jQuery(`#${tableId} table[id]`).DataTable(tableSettings);
    Page.objIDs[tableId].dataTable.table = table;
    tableSetSpan(tableId);
    tableResize(tableId);
    return table;
}
function tableFixedColumn(tableId, left, right = 0) {
    let tableSettings = Page.objIDs[tableId].dataTable.settings;
    tableSettings.fixedColumns = {
        left: left,
        right: right
    };
    updateTableSettings(tableId, tableSettings);
}
// ------------------------------ Get Index ------------------------------
function getSelectedIndex(tableId, e, toRam = true) {
    let startCell, target, result;
    let nodeName, theadTbody, thTd;
    switch (UserInput[UserInput.ActiveObjID].mode) {
        case 'row':
        case 'cell':
            startCell = jQuery(UserInput.Target).closest('td,th')[0];
            target = jQuery(e.target).closest('td,th')[0];
            nodeName = target.nodeName;
            // console.log('startCell =', startCell);
            // console.log('target =', target);
            switch (nodeName) {
                case 'TH':
                    theadTbody = 'thead';
                    thTd = 'th';
                    break;
                case 'TD':
                    theadTbody = 'tbody';
                    thTd = 'td';
                    break;
                default:
                // console.log('');
            }
            break;
        case 'column':
            startCell = jQuery(UserInput.Target).closest('th')[0];
            target = jQuery(e.target).closest('th')[0];
            // startCell = UserInput.Target.closest('th');
            // target = e.target.closest('th');
            theadTbody = 'thead';
            thTd = 'th';
            break;
        default:
    }

    if (toRam) {
        UserInput[tableId].selected = [];
    }
    let bounds = getBoundsForElements([startCell, target]);
    // console.log('bounds =', bounds);
    rectangleSelect(tableId, bounds);
    // console.log('selected =', UserInput[tableId].selected);
    // console.log('result =', result);
    return result;

    function getBoundsForElements(elements) {
        let x1 = elements.reduce(function (currMinX, element) {
            let elementLeft = jQuery(element).offset().left;
            return currMinX && currMinX < elementLeft ? currMinX : elementLeft;
        }, undefined);
        let x2 = elements.reduce(function (currMaxX, element) {
            let elementRight = jQuery(element).offset().left + jQuery(element).outerWidth();
            return currMaxX && currMaxX > elementRight ? currMaxX : elementRight;
        }, undefined);
        let y1 = elements.reduce(function (currMinY, element) {
            let elementTop = jQuery(element).offset().top;
            return currMinY && currMinY < elementTop ? currMinY : elementTop;
        }, undefined);
        let y2 = elements.reduce(function (currMaxY, element) {
            let elementBottom = jQuery(element).offset().top + jQuery(element).outerHeight();
            return currMaxY && currMaxY > elementBottom ? currMaxY : elementBottom;
        }, undefined);
        return {
            minX: x1,
            maxX: x2,
            minY: y1,
            maxY: y2
        };
    }
    function rectangleSelect(tableId, bounds) {
        let selected = {};
        // let tbody = document.querySelector(`#${tableId} table[id] tbody`); // ?? OK
        let tbody = document.querySelector(`#${tableId} table[id] ${theadTbody}`);
        let rows = tbody.querySelectorAll('tr');
        let startColFound = false;
        for (let row = 0; row < rows.length; row++) {
            // --- find min y index
            // let y = jQuery(rows[row]).offset().top; // 230818 jQuery > Javascript
            let y = rows[row].getBoundingClientRect().top + window.scrollY;
            // let h = eleRow.outerHeight();
            if ((y + 1) >= bounds.minY) {
                selected.startRow = row;
                // --- find min x index
                // let cols = rows[row].querySelectorAll('td'); // ?? OK
                let cols = rows[row].querySelectorAll(thTd);
                for (let col = 0; col < cols.length; col++) {
                    let eleCol = jQuery(cols[col]);
                    let x = eleCol.offset().left;
                    let w = eleCol.outerWidth();
                    if (!startColFound && (x + 1) >= bounds.minX) {
                        let colNum;
                        let classStr = eleCol.attr('class');
                        let class_split = classStr.split(' ');
                        for (let i = 0; i < class_split.length; i++) {
                            if (class_split[i].includes('column-')) {
                                colNum = parseInt(class_split[i].split('-')[1], 10);
                                // console.log('colNum =', colNum);
                            }
                        }
                        selected.startCol = colNum - 1;
                        startColFound = true;
                        // break;
                    }
                    if (startColFound && ((x + w) >= bounds.maxX)) {
                        let colNum;
                        let classStr = eleCol.attr('class');
                        let class_split = classStr.split(' ');
                        for (let i = 0; i < class_split.length; i++) {
                            if (class_split[i].includes('column-')) {
                                colNum = parseInt(class_split[i].split('-')[1], 10);
                                // console.log('colNum =', colNum);
                            }
                        }
                        let colspan = eleCol.attr('colspan');
                        if (colspan) {
                            colNum = colNum + parseInt(colspan, 10) - 1;
                        }
                        selected.endCol = colNum - 1;
                        break;
                    }
                }
                break;
            }
        }
        for (let row = selected.startRow; row < rows.length; row++) {
            // find max y index
            let currRow = jQuery(rows[row]);
            // console.log('currRow =', rows[row]);
            let y = currRow.offset().top;
            let h = currRow.outerHeight();
            if ((y + h - 1) >= bounds.maxY) {
                let endRow = row - 1;
                selected.endRow = endRow;

                // let cols = rows[endRow].querySelectorAll('td');
                // for (let col = 0; col < cols.length; col++) {
                //     let eleCol = jQuery(cols[col]);
                //     let x = eleCol.offset().left;
                //     let w = eleCol.outerWidth();
                //     if ((x + w) >= bounds.maxX) {
                //         let colNum;
                //         let classStr = eleCol.attr('class');
                //         let class_split = classStr.split(' ');
                //         for (let i = 0; i < class_split.length; i++) {
                //             if (class_split[i].includes('column-')) {
                //                 colNum = parseInt(class_split[i].split('-')[1], 10);
                //                 // console.log('colNum =', colNum);
                //             }
                //         }
                //         selected.endCol = colNum - 1;
                //         break;
                //     }
                // }

                break;
            } else if (row == (rows.length) - 1) {
                selected.endRow = row;
            }
        }
        // console.log('selected =', selected);

        switch (UserInput[tableId].mode) {
            case 'row':
                {
                    let index = [];
                    let itemNum = [];
                    for (let i = selected.startRow; i <= selected.endRow; i++) {
                        index.push(i);
                    }
                    for (let i = selected.startRow; i <= selected.endRow; i++) {
                        if (rows[i].cells[0].lastChild) { // 加這判斷，因為editor中沒有顯示項次號碼
                            let num = parseInt(rows[i].cells[0].lastChild.textContent, 10);
                            itemNum.push(num - 1);
                        }
                    }
                    // ++++++++++++++++++++++++++++++
                    if (toRam) {
                        UserInput[tableId].index = index;
                        UserInput[tableId].itemNum = itemNum;
                    } else {
                        result = index;
                    }
                    // ++++++++++++++++++++++++++++++
                }
                break;
            case 'column':
                {
                    let index = [];
                    for (let i = selected.startCol; i <= selected.endCol; i++) {
                        index.push(i);
                    }
                    // ++++++++++++++++++++++++++++++
                    if (toRam) {
                        UserInput[tableId].index = index;
                    } else {
                        result = index;
                    }
                    // ++++++++++++++++++++++++++++++
                }
                break;
            case 'cell':
                {
                    let selectedItem = [];
                    for (let row = selected.startRow; row <= selected.endRow; row++) {
                        // let cols = jQuery(rows[row]).find('td');
                        let cols = jQuery(rows[row]).find(thTd);
                        for (let col = 0; col < cols.length; col++) {
                            let eleCol = jQuery(cols[col]);
                            let colNum;
                            let classStr = jQuery(eleCol[0]).attr('class');
                            // console.log('classStr =', classStr);
                            let class_split = classStr.split(' ');
                            for (let i = 0; i < class_split.length; i++) {
                                if (class_split[i].includes('column-')) {
                                    colNum = parseInt(class_split[i].split('-')[1], 10);
                                }
                            }
                            colNum = colNum - 1; // Class column-(index) 從1開始編號
                            if (colNum >= selected.startCol && colNum <= selected.endCol) {
                                selectedItem.push(cols[col]);
                            }
                        }
                    }
                    // console.log('selectedItem =', selectedItem);
                    // ++++++++++++++++++++++++++++++
                    if (toRam) {
                        UserInput[tableId].selected = selectedItem;
                    } else {
                        result = selectedItem;
                    }
                    // ++++++++++++++++++++++++++++++
                }
                break;
            default:
            // console.log('');
        }
    }
}
function tableCellGetColumnIndex(target) {
    // console.log('target =', target);
    let index = [];

    let node;
    let nodeName = target.nodeName;
    if (nodeName != 'TH') {
        let closestTH = target.closest('th');
        node = closestTH;
    } else {
        node = target;
    }

    /*
    let divElements = node.querySelectorAll('div');
    let currColDiv = divElements[divElements.length - 1];
    // console.log('currColDiv =', currColDiv);
    // clone table header
    let header = document.querySelector(`#${UserInput.ActiveObjID} table[id] thead`);
    // console.log('header =', header);
    let copyTh = header.cloneNode(true);

    if (currColDiv) {
        // 比對ID
        let targetId = currColDiv.getAttribute('id');
        // console.log('targetId =', targetId);
        let res = tableGetHeaderID(UserInput.ActiveObjID);
        // console.log('res =', res);
        index.push(res.colKeys.indexOf(targetId));
    } else {
        // 沒ID - 比對文字
        copyTh = removeThSpan(copyTh);
        let tr = copyTh.getElementsByTagName('tr');
        for (let i = 0; i < tr.length; i++) {
            let th = tr[i].getElementsByTagName('th');
            for (let j = 0; j < th.length; j++) {
                if (th[j].lastChild.textContent == node.lastChild.textContent) {
                    index.push(j);
                    break;
                }
            }
        }
    }
    */
    index.push(getColumnInd(node));

    function getColumnInd(cell) {
        let colInd = null;
        let classStr = cell.getAttribute('class');
        let class_split = classStr.split(' ');
        for (let i = 0; i < class_split.length; i++) {
            if (class_split[i].includes('column-')) {
                colInd = parseInt(class_split[i].split('-')[1], 10);
            }
        }
        return colInd - 1;
    }

    // 看有沒有合併儲存格(Column)，有的話為選擇多欄
    let colspan = node.getAttribute('colspan');
    if (colspan >= 2) {
        let colNum = index[0];
        for (let i = 0; i < parseInt(colspan, 10) - 1; i++) {
            colNum += 1;
            index.push(colNum);
        }
    }

    // UserInput[UserInput.ActiveObjID].index = index;
    // console.log('index =', index);
    return index;
}
function tableCellGetRowIndex(target) {
    let index;
    let row = target.closest('tr');
    index = row.sectionRowIndex;

     {
        let itemNum = parseInt(row.cells[0].lastChild.textContent, 10);
        UserInput[UserInput.ActiveObjID].itemNum = [itemNum - 1];
    }
    // console.log('index =', index);
    return index;
}
function tableGetCellIndex(cell) {
    let nodeName = cell.nodeName;
    if (nodeName != 'TD' && nodeName != 'TH') { // 若點到Cell Widget，找td/th
        let closestTHorTD = UserInput.Target.closest('td, th');
        cell = closestTHorTD;
    }

    let index = {};
    let row = cell.closest('tr');
    index.row = row.sectionRowIndex;
    index.column = getColumnInd(cell);
    return index;

    function getColumnInd(cell) {
        let colInd = null;
        let classStr = cell.getAttribute('class'); // 可改用classList
        let class_split = classStr.split(' ');
        for (let i = 0; i < class_split.length; i++) {
            if (class_split[i].includes('column-')) {
                colInd = parseInt(class_split[i].split('-')[1], 10);
            }
        }
        return colInd - 1;
    }
}
// ------------------------------ Cell Popup ------------------------------
async function cellPopupProcess(target, popupId) {
    await triggerPopup(popupId);
    Page.editingCell = target;

    // 清空畫面
    let popupIdList = clearPopupScreenData(popupId);
    // console.log('popupIdList =', popupIdList);
    // 讀現有設定
    let thisData = target.getAttribute('this_data');
    if (!thisData) { return; }
    // 顯示到Popup畫面
    thisData = JSON.parse(thisData);
    for (let i = 0; i < popupIdList.length; i++) {
        let objId = popupIdList[i];
        let objData = getObjDataFromRam(objId, thisData);
        setValueToObj(objId, objData);
    }
    // (在Popup Button Click後做) 完成設定後寫到target的'this_data'

    function clearPopupScreenData(popupId) {
        let popupIdList = getPopupObjIdList(popupId);
        // console.log('popupIdList =', popupIdList);
        // 清空畫面
        for (let i = 0; i < popupIdList.length; i++) {
            let objId = popupIdList[i];
            setValueToObj(objId, null);
        }
        return popupIdList;
    }
}
function cellPopupCloseProcess(target) {
    let popupDialog = target.closest('div.newAppend.mem-popup');
    let dialogId = popupDialog.id;
    let popupId = dialogId.split('-')[1];
    console.log('popupId =', popupId);
    // --- Read Cell Popup Data
    let popupData = {};
    let oriThisData = Page.editingCell.getAttribute('this_data');
    if (oriThisData) {
        popupData = JSON.parse(oriThisData);
    }
    // --- Read Popup Data > RAM
    let popupIdList = getPopupObjIdList(popupId);
    // console.log('popupIdList =', popupIdList);
    for (let i = 0; i < popupIdList.length; i++) {
        let objId = popupIdList[i];
        let objData = getObjValueFromScreen(objId);
        if (isValidValue(objData)) {
            moveObjDataToRam(objId, objData, popupData);
        }
    }
    // --- Set Popup Data to Cell
    console.log('popupData =', popupData);
    Page.editingCell.setAttribute('this_data', JSON.stringify(popupData));
    // 
    closePopup(target);
}
function getCellPopupInfo(tableId, popupId) {
    let info = null;
    let hiddenBtn = document.querySelector(`#${tableId} .tableCellPopupButton[popup-id="${popupId}"]`);
    if (hiddenBtn) {
        info = {
            href: hiddenBtn.getAttribute('href'),
            title: hiddenBtn.getAttribute('popup-title'),
            trigMethod: hiddenBtn.getAttribute('trig-method'),
            icon: hiddenBtn.getAttribute('popup-button-icon')
        };
    }
    return info;
}
////////////////////////////////////////////////////////////////////////////////
// --- A2O
function tableGetData(tableId) {
    // get header
    let res = tableGetHeaderID(tableId);
    let tHeadColKeys = res['colKeys'];
    // console.log('tableGetData tHeadColKeys=', tHeadColKeys);
    let target = `#${tableId} table[id]`;
    // let copyTable = jQuery(target).clone(); // need "new" for totally isolated object
    let copyTable = cloneTableID(tableId);
    // copyTable = removeSpan(copyTable); // 230527 remove
    let tbody = jQuery(copyTable).find('tbody');
    let rows = jQuery(tbody).find('tr');

    let tableData = [];
    for (let row = 0; row < rows.length; row++) {
        let currRow = rows[row];
        let cols = jQuery(currRow).find('td');
        let colsData = Object();
        let colStart = 0; // normal ignore header itemNum
        if (tHeadColKeys[0] == 'itemNum' || tHeadColKeys[0] == 'itemnum') {
            colStart = 1; // ignore header itemNum
        }
        let summaryAction = getWindowAction();
        if (summaryAction == 'select') {
            colStart = 0;
        }
        for (let col = colStart; col < tHeadColKeys.length; col++) {
            let currCol = cols[col];
            colsData[tHeadColKeys[col]] = tableGetCellElementData(currCol);
        }
        //console.log('colsData=',colsData);
        tableData.push(colsData);
    }
    //console.log('tableData=', tableData);
    return tableData;
}
function tableSetData(tableId, tableData) { // 再簡化共用？
    // get header
    //let tHeadColKeys = tableGetHeaderID(tableId);
    let res = tableGetHeaderID(tableId);
    let tHeadColKeys = res['colKeys'];
    //let CustomType = res['CustomType']; // column type
    let customAlignment = res['CustomAlignment'];

    let tbody = jQuery(`#${tableId} tbody`);
    let mod; // Lipei

    let trNum = jQuery(tbody).find('tr').length;

    for (let row = 0; row < tableData.length; row++) {
        let currRowData = tableData[row];
        //console.log('currRowData=', currRowData);
        mod = ((row % 2) == 0) ? 'even' : 'odd'; // Lipei
        let newRow = '<tr class="' + mod + '">';
        // let newRow      = '<tr>';
        for (let col = 0; col < tHeadColKeys.length; col++) {
            let key = tHeadColKeys[col];
            //console.log('key=',key);
            let alignment = customAlignment[col];
            switch (alignment) {
                case 'L':
                    alignment = 'left';
                    break;
                case 'C':
                    alignment = 'center';
                    break;
                case 'R':
                    alignment = 'right';
                    break;
                default:
                    alignment = 'center';
            }
            let css = `style="text-align: ${alignment};"`;

            if (key in currRowData) {
                //修正select data 無法直接顯示在table內
                let keyData = currRowData[key]; //原始資料
                let data;
                try {
                    if (typeof keyData == 'object') {
                        if (keyData != null) {
                            data = keyData['value'];
                        }
                    } else {
                        data = keyData;
                    }
                } catch (e) {
                    console.log('tableSetData id=', tableId, ' err=', e);
                }

                if (data == null) {
                    newRow += `<td class="column-${col + 1}" ${css}></td>`;
                } else {
                    newRow += `<td class="column-${col + 1}" ${css}>${data}</td>`;
                }
            } else {
                if (key && ((key == 'ItemNum') || (key.toUpperCase() == 'ITEMNUM'))) {
                    let summaryAction = getWindowAction();
                    if (summaryAction == 'select') {
                        newRow += `<td class="column-${col + 1}"><input type="checkbox"></td>`;
                    } else {
                        // newRow += '<td>' + (row + 1) + '</td>'; //old
                        newRow += `<td class="column-${col + 1}">` + (trNum + row + 1) + '</td>'; // fix offset
                    }
                } else {
                    newRow += `<td class="column-${col + 1}" ${css}></td>`;
                }
            }
        }
        newRow += '</tr>';
        //console.log('newRow=',newRow);
        jQuery(tbody).append(newRow);
    }
    //jQuery(tableId).resize();
}
function tableGetCellInex(cell) { // 用 tableGetCellIndex
    logWithBG(`function A2O - ${arguments.callee.name}`, 'darkred');
    let nodeName = cell.nodeName;
    if (nodeName != 'TD' && nodeName != 'TH') { // 若點到Cell Widget，找td/th
        let closestTHorTD = UserInput.Target.closest('td, th');
        cell = closestTHorTD;
    }

    let index = {};
    let row = cell.closest('tr');
    index.row = row.sectionRowIndex;
    index.column = getColumnInd(cell);
    return index;

    function getColumnInd(cell) {
        let colInd = null;
        let classStr = cell.getAttribute('class');
        let class_split = classStr.split(' ');
        for (let i = 0; i < class_split.length; i++) {
            if (class_split[i].includes('column-')) {
                colInd = parseInt(class_split[i].split('-')[1], 10);
            }
        }
        return colInd - 1;
    }
}
function getTextWithoutChildNodes(node) { // 處理有<br>的狀況
    logWithBG(`function A2O - ${arguments.callee.name}`, 'darkred');
    let text = '';
    const childNodes = node.childNodes;
    for (let i = 0; i < childNodes.length; i++) {
        const childNode = childNodes[i];
        if (childNode.nodeType === Node.TEXT_NODE) {
            text += childNode.nodeValue;
        } else if (childNode.nodeName == 'BR') {
            text += '\n';
        }
    }
    return text;
}
// --- Obsolete / Old