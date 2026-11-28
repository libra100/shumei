#!/usr/bin/env node

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DIR = path.resolve(__dirname, '../public');
const OUTPUT_DIR = '/Users/tsaisungen/Movies/AntigravityVideos';
const VIDEO_PATH = path.join(OUTPUT_DIR, 'line-all-scenarios-showcase.mp4');
const THUMB_PATH = path.join(OUTPUT_DIR, 'line-all-scenarios-showcase-thumbnail.png');

const ARTIFACT_DIR = '/Users/tsaisungen/.gemini/antigravity/brain/32a6688c-4451-4376-902a-10f58ffc8237';
const ARTIFACT_MP4 = path.join(ARTIFACT_DIR, 'LINE_All_Scenarios_Showcase.mp4');
const ARTIFACT_THUMB = path.join(ARTIFACT_DIR, 'LINE_All_Scenarios_Showcase_thumb.png');

const PLAYWRIGHT_MJS = '/Users/tsaisungen/.npm/_npx/3971a810e332be0e/node_modules/playwright/index.mjs';
const FFMPEG_BIN = '/opt/homebrew/bin/ffmpeg';

const FPS = 30;
const DURATION_SEC = 48;
const TOTAL_FRAMES = FPS * DURATION_SEC; // 1440 frames

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

function startStaticServer(rootDir, preferredPort = 8912) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      const filePath = path.join(rootDir, safePath === '/' ? 'line-scenarios.html' : safePath);

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });

    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE' && preferredPort !== 0) {
        server.listen(0, '127.0.0.1');
      } else {
        reject(err);
      }
    });

    server.listen(preferredPort, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function main() {
  const { chromium } = await import(PLAYWRIGHT_MJS);
  const { server, port } = await startStaticServer(PUBLIC_DIR, 8912);
  const targetUrl = `http://127.0.0.1:${port}/line-scenarios.html`;
  console.log(`🎬 本地展示伺服器已啟動: ${targetUrl}`);

  const framesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'line-mobile-frames-'));
  let browser;
  const t0 = Date.now();

  try {
    browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--hide-scrollbars',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 540, height: 960 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();

    console.log('📱 正在載入 9:16 手機直式介面 (1080×1920 Retina)...');
    await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 30000 }).catch(async () => {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    });

    await page.evaluate(async () => {
      window.__MANUAL_RENDER__ = true;
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
    });
    await page.waitForTimeout(400);

    // 確保輸出目錄存在
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

    // 擷取高畫質封面縮圖 (t = 8.5s: 情境02 入信願書拍照 OCR 建檔完成瞬間)
    await page.evaluate(() => window.setSimTime(8.5));
    await page.screenshot({ path: THUMB_PATH, type: 'png' });
    fs.copyFileSync(THUMB_PATH, ARTIFACT_THUMB);
    console.log(`🖼️ 封面縮圖已儲存: ${ARTIFACT_THUMB}`);

    // 決定論逐幀擷取 1440 幀 (48 秒 @ 30fps)
    console.log(`🎞️ 開始逐幀擷取 ${TOTAL_FRAMES} 幀 (1080×1920, ${FPS}fps)...`);
    for (let frame = 0; frame < TOTAL_FRAMES; frame++) {
      const simT = frame / FPS;
      await page.evaluate((t) => window.setSimTime(t), simT);
      const framePath = path.join(framesDir, `frame_${String(frame).padStart(6, '0')}.jpg`);
      await page.screenshot({ path: framePath, type: 'jpeg', quality: 92 });

      if ((frame + 1) % 150 === 0 || frame + 1 === TOTAL_FRAMES) {
        const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`   進度: ${frame + 1}/${TOTAL_FRAMES} 幀 (${((frame + 1) / FPS).toFixed(1)}s / ${DURATION_SEC}s) · 已耗時 ${elapsed}s`);
      }
    }

    await context.close();
    await browser.close();
    browser = undefined;

    console.log('⚙️ 正在使用 ffmpeg 編碼為 H.264 1080×1920 MP4...');
    const inputPattern = path.join(framesDir, 'frame_%06d.jpg');
    execFileSync(FFMPEG_BIN, [
      '-y',
      '-framerate', String(FPS),
      '-i', inputPattern,
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      VIDEO_PATH,
    ], { stdio: 'inherit' });

    fs.copyFileSync(VIDEO_PATH, ARTIFACT_MP4);
    const sizeMB = (fs.statSync(ARTIFACT_MP4).size / (1024 * 1024)).toFixed(2);
    console.log(`✅ 手機直式影片錄製完成！檔案大小: ${sizeMB} MB · 輸出: ${ARTIFACT_MP4}`);
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    fs.rmSync(framesDir, { recursive: true, force: true });
    await new Promise((res) => server.close(res));
    console.log('🧹 已清理暫存影格與關閉本地伺服器');
  }
}

main().catch((err) => {
  console.error('❌ 錄製失敗:', err);
  process.exit(1);
});
