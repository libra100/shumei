/**
 * import_dcc_page.js
 * 將從瀏覽器另存的 Shumei 後台（DCC / ERP）完整網頁轉換為乾淨、可共用的本地多頁檔案。
 *
 * 使用方式：
 *   node scripts/import_dcc_page.js <inputHtmlPath> [outputFilename]
 *
 * 範例：
 *   node scripts/import_dcc_page.js public/dcc/Shumei_back_dcc.html shumei-back-dcc.html
 *   node scripts/import_dcc_page.js ~/Downloads/Shumei_back_dcc_naming.html shumei-back-dcc-naming.html
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const DCC_DIR = path.resolve(__dirname, '../public/dcc');
const ASSETS_DIR = path.join(DCC_DIR, 'assets');
const PAGE_JS_DIR = path.join(DCC_DIR, 'include/js/page');

const DYNAMIC_OR_BROKEN_SCRIPT_RE = /^(GeneralLib|TableProc|UserInput|RegisterTransfer|dynamicObject|funcLib\d+|page\d+|firebase(\(\d+\))?)\.js(\?.*)?$/i;

const INCLUDE_ASSET_MAP = {
  'ERP.css': './include/css/ERP.css',
  'ERP2.css': './include/css/ERP2.css',
  'main.js': './include/js/main.js',
  'bootstrap.bundle.min.js': './include/library/Bootstrap/bootstrap.bundle.min.js',
  'popper.min.js': './include/library/Bootstrap/popper.min.js',
  'bootstrap.min.css': './include/library/Bootstrap/bootstrap.min.css',
  'index.global.min.js': './include/library/fullcalendar/index.global.min.js',
  'clusterize.min.js': './include/library/Clusterize/clusterize.min.js',
};

function downloadIf200(url, destPath) {
  return new Promise((resolve) => {
    if (fs.existsSync(destPath)) {
      return resolve({ url, status: 'cached', ok: true });
    }
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    https.get(url, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return resolve({ url, status: res.statusCode, ok: false });
      }
      const stream = fs.createWriteStream(destPath);
      res.pipe(stream);
      stream.on('finish', () => {
        stream.close();
        resolve({ url, status: 200, ok: true });
      });
    }).on('error', (err) => {
      resolve({ url, status: err.message, ok: false });
    });
  });
}

function copySiblingAssets(inputPath) {
  const inputDir = path.dirname(inputPath);
  const baseName = path.basename(inputPath, path.extname(inputPath));
  const candidateFilesDir = path.join(inputDir, `${baseName}_files`);
  if (!fs.existsSync(candidateFilesDir) || !fs.statSync(candidateFilesDir).isDirectory()) {
    return 0;
  }
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  let copied = 0;
  for (const entry of fs.readdirSync(candidateFilesDir)) {
    const src = path.join(candidateFilesDir, entry);
    if (!fs.statSync(src).isFile()) continue;
    if (DYNAMIC_OR_BROKEN_SCRIPT_RE.test(entry) || entry in INCLUDE_ASSET_MAP) continue;
    const dest = path.join(ASSETS_DIR, entry);
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(src, dest);
      copied++;
    }
  }
  return copied;
}

function normalizePageFilename(rawUrl) {
  let clean = rawUrl.replace(/^https?:\/\/(www\.)?shumei\.com\.tw\//i, '').split(/[?#]/)[0];
  clean = clean.replace(/\.html\.html$/i, '.html').replace(/\/+$/, '');
  if (!clean) return 'index.html';
  if (!clean.endsWith('.html')) clean += '.html';
  return path.basename(clean);
}

function activateLinksInExistingPages(newlyAddedFilename) {
  const targetUrl = `https://www.shumei.com.tw/${newlyAddedFilename}`;
  let updatedFiles = 0;
  for (const file of fs.readdirSync(DCC_DIR)) {
    if (!file.endsWith('.html') || file === newlyAddedFilename) continue;
    const fullPath = path.join(DCC_DIR, file);
    const content = fs.readFileSync(fullPath, 'utf8');
    const escaped = targetUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`href=["']javascript:void\\(0\\)["']\\s+data-unimported-url=["']${escaped}["'](?:\\s+title=["'][^"']*["'])?`, 'gi');
    if (re.test(content)) {
      const next = content.replace(re, `href="./${newlyAddedFilename}"`);
      fs.writeFileSync(fullPath, next, 'utf8');
      updatedFiles++;
    }
  }
  return updatedFiles;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length < 1) {
    console.error('用法: node scripts/import_dcc_page.js <inputHtmlPath> [outputFilename]');
    process.exit(1);
  }

  const inputPath = path.resolve(process.cwd(), args[0]);
  if (!fs.existsSync(inputPath)) {
    console.error(`找不到輸入檔案：${inputPath}`);
    process.exit(1);
  }

  let outputFilename = args[1] || path.basename(inputPath);
  outputFilename = outputFilename.replace(/\.html\.html$/i, '.html');
  if (!outputFilename.endsWith('.html')) outputFilename += '.html';
  const outputPath = path.join(DCC_DIR, outputFilename);

  const copiedAssets = copySiblingAssets(inputPath);
  let html = fs.readFileSync(inputPath, 'utf8');

  // 1. 移除 Chrome 快照中重複注入的動態腳本與失效 WP firebase.js 外掛腳本
  let strippedScripts = 0;
  html = html.replace(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/gi, (match, src) => {
    const base = path.basename(src.split(/[?#]/)[0]);
    if (DYNAMIC_OR_BROKEN_SCRIPT_RE.test(base)) {
      strippedScripts++;
      return '';
    }
    return match;
  });

  // 2. 移除 Chrome 存檔時殘留的 #loading-overlay 與瀏覽器擴充功能 #bottomBar
  html = html.replace(/<div\s+id=["']loading-overlay["'][^>]*>\s*<div[^>]*>\s*<\/div>\s*<\/div>/gi, '');
  html = html.replace(/<a\s+id=["']bottomBar["'][\s\S]*?<\/a>/gi, '');

  // 3. 改寫 CSS / JS / Icon 資源路徑至共用 ./include/ 與 ./assets/
  html = html.replace(/(\b(?:src|href)=["'])([^"']+)(["'])/gi, (match, prefix, val, suffix) => {
    if (val.startsWith('data:') || val.startsWith('mailto:') || val.startsWith('tel:') || val.startsWith('javascript:')) {
      return match;
    }

    const cleanNoQuery = val.split(/[?#]/)[0];
    const base = path.basename(cleanNoQuery);

    if (cleanNoQuery.endsWith('tabIcon.ico')) {
      return `${prefix}./tabIcon.ico${suffix}`;
    }

    if (base in INCLUDE_ASSET_MAP && (val.includes('_files/') || val.includes('/include/'))) {
      return `${prefix}${INCLUDE_ASSET_MAP[base]}${suffix}`;
    }

    if (/^(?:\.\/)?[^"'/]+_files\//i.test(val) || /^https?:\/\/(www\.)?shumei\.com\.tw\/[^"'/]+_files\//i.test(val)) {
      return `${prefix}./assets/${base}${suffix}`;
    }

    return match;
  });

  // 4. 確保有引入 clusterize.min.js
  if (!html.includes('clusterize.min.js')) {
    html = html.replace(/<\/head>/i, `<script src="./include/library/Clusterize/clusterize.min.js"></script></head>`);
  }

  // 5. 改寫站內 <a> 連結（已匯入連往本地 ./<page>.html，未匯入則攔截提示）
  let localLinks = 0;
  let unimportedLinks = 0;
  html = html.replace(/(<a\b[^>]*?)\bhref=(["'])(https?:\/\/(?:www\.)?shumei\.com\.tw\/[^"']*)\2([^>]*>)/gi, (match, before, quote, url, after) => {
    const hashIdx = url.indexOf('#elementor-action');
    if (hashIdx !== -1) {
      return `${before}href=${quote}${url.slice(hashIdx)}${quote}${after}`;
    }
    if (url.includes('#') && /shumei-back-dcc\.html#/i.test(url)) {
      return `${before}href=${quote}#${quote}${after}`;
    }
    const targetName = normalizePageFilename(url);
    const existsLocally = targetName === outputFilename || fs.existsSync(path.join(DCC_DIR, targetName));
    if (existsLocally) {
      localLinks++;
      return `${before}href=${quote}./${targetName}${quote}${after}`;
    }
    unimportedLinks++;
    const cleanAfter = after.replace(/\s+data-unimported-url=["'][^"']*["']/gi, '').replace(/\s+title=["']尚未匯入本地：[^"']*["']/gi, '');
    return `${before}href=${quote}javascript:void(0)${quote} data-unimported-url=${quote}https://www.shumei.com.tw/${targetName}${quote} title=${quote}尚未匯入本地：${targetName}${quote}${cleanAfter}`;
  });

  // 6. 偵測 page-id-XXXXX 並自動抓取對應的 page / funcLib 腳本
  const pageIds = [...new Set([...html.matchAll(/(?:page-id-|postid-)(\d+)/g)].map(m => m[1]))];
  const downloadResults = [];
  for (const id of pageIds) {
    for (const prefix of ['page', 'funcLib']) {
      const filename = `${prefix}${id}.js`;
      const url = `https://www.shumei.com.tw/include/js/page/${filename}`;
      const dest = path.join(PAGE_JS_DIR, filename);
      downloadResults.push(await downloadIf200(url, dest));
    }
  }

  fs.writeFileSync(outputPath, html, 'utf8');
  const updatedSiblings = activateLinksInExistingPages(outputFilename);

  console.log(`✅ 已成功匯入：${outputPath}`);
  console.log(`   - 複製新資源至 assets/：${copiedAssets} 個`);
  console.log(`   - 移除重複/失效 <script>：${strippedScripts} 個`);
  console.log(`   - 站內連結：${localLinks} 個已連本地，${unimportedLinks} 個標記待匯入`);
  console.log(`   - 偵測 Page IDs：${pageIds.join(', ') || '無'}`);
  console.log(`   - 同步更新既有頁面連結：${updatedSiblings} 個檔案`);
  for (const res of downloadResults) {
    console.log(`   - [${res.status}] ${res.url}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
