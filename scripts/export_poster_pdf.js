#!/usr/bin/env node

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const htmlPath = path.resolve(__dirname, '../.gemini/antigravity/brain/32a6688c-4451-4376-902a-10f58ffc8237/line_ai_poster.html');
const fallbackHtmlPath = '/Users/tsaisungen/.gemini/antigravity/brain/32a6688c-4451-4376-902a-10f58ffc8237/line_ai_poster.html';
const targetHtml = fs.existsSync(htmlPath) ? htmlPath : fallbackHtmlPath;
const outputPdf = '/Users/tsaisungen/.gemini/antigravity/brain/32a6688c-4451-4376-902a-10f58ffc8237/LINE_AI_Assistant_Poster.pdf';

const PORT = 9222;

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function run() {
  console.log('🚀 啟動 Headless Chrome 進行高精度單頁海報 PDF 轉換...');
  
  const chromeProcess = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    `--remote-debugging-port=${PORT}`,
    '--remote-allow-origins=*',
    'about:blank'
  ]);

  let wsUrl = null;
  for (let i = 0; i < 20; i++) {
    await sleep(300);
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      const data = await res.json();
      wsUrl = data.webSocketDebuggerUrl;
      if (wsUrl) break;
    } catch (e) {}
  }

  if (!wsUrl) {
    console.error('❌ 無法連線至 Chrome DevTools');
    chromeProcess.kill();
    process.exit(1);
  }

  // 取得或建立 Target 頁面
  const newTargetRes = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
  const newTargetData = await newTargetRes.json();
  const pageWsUrl = newTargetData.webSocketDebuggerUrl;

  const ws = new WebSocket(pageWsUrl);
  let id = 1;
  const pending = new Map();

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };

  const send = (method, params = {}) => {
    return new Promise((resolve) => {
      const msgId = id++;
      pending.set(msgId, resolve);
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  };

  await new Promise(r => ws.onopen = r);

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1200,
    height: 1800,
    deviceScaleFactor: 2,
    mobile: false
  });

  console.log('📄 正在載入海報網頁與字體資源...');
  await send('Page.navigate', { url: `file://${targetHtml}` });

  // 等待字體與 Tailwind 渲染完成
  await sleep(3000);

  // 測量實際海報高度與寬度
  const evalRes = await send('Runtime.evaluate', {
    expression: `
      (() => {
        const el = document.querySelector('.poster-container') || document.body;
        const rect = el.getBoundingClientRect();
        return {
          width: Math.max(rect.width, 900),
          height: rect.height + 60
        };
      })()
    `,
    returnByValue: true
  });

  const dims = evalRes.result?.value || { width: 950, height: 1650 };
  console.log(`📐 測量海報最佳單頁尺寸: ${dims.width}px x ${dims.height}px`);

  // 將 px 轉換為英吋 (96 DPI)
  const paperWidth = dims.width / 96;
  const paperHeight = dims.height / 96;

  console.log(`🖨️ 正在輸出完美單頁 PDF (${paperWidth.toFixed(2)}" x ${paperHeight.toFixed(2)}")...`);
  const pdfRes = await send('Page.printToPDF', {
    paperWidth,
    paperHeight,
    marginTop: 0,
    marginBottom: 0,
    marginLeft: 0,
    marginRight: 0,
    printBackground: true,
    preferCSSPageSize: false,
    generateTaggedPDF: true
  });

  if (pdfRes.result && pdfRes.result.data) {
    const buffer = Buffer.from(pdfRes.result.data, 'base64');
    fs.writeFileSync(outputPdf, buffer);
    console.log(`✅ 成功匯出高解析度單頁海報 PDF！`);
    console.log(`📁 檔案路徑: ${outputPdf}`);
    console.log(`📦 檔案大小: ${(buffer.length / 1024 / 1024).toFixed(2)} MB`);
  } else {
    console.error('❌ PDF 匯出失敗', pdfRes.error);
  }

  ws.close();
  chromeProcess.kill();
  process.exit(0);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
