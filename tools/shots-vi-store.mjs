/**
 * App Store 用スクリーンショット（ベトナム語 UI）を実寸で撮る。
 *   iPhone 6.1/6.5" 402x874 @3 = 1206x2622
 *   iPad Pro 13"    1032x1376 @2 = 2064x2752
 * 既存の ja 4枚（IMG_4247 / IMG_4296 / IMG_4295 / IMG_4294）と同じ画面・同じ役割。
 * 使い方: node tools/shots-vi-store.mjs   （repo root で http://127.0.0.1:8123 を配信しておく）
 */
import pw from "/workspace/work/kachi-kachi-catch/node_modules/playwright/index.js";
const { chromium } = pw;

const BASE = process.env.KACHI_BASE || "http://127.0.0.1:8123/index.html?dev=1";
const OUT = process.env.KACHI_OUT || "/workspace/downloads/kachi-vi-screenshots";
const ONLY = process.argv[2] || "all";

const browser = await chromium.launch();

/** 撮影環境（Linux に system-ui が無い）用のフォント当て。iOS の SF に近い Inter を使う */
const FONT_CSS = `
@font-face { font-family: "Inter"; src: url("/tmp/Inter-vi-shot.ttf") format("truetype"); font-weight: 100 900; font-style: normal; font-display: block; }
html, body { font-family: "Inter", "Noto Sans JP", sans-serif !important; }
.char-name .name-text { font-family: "Inter", "Noto Sans JP", sans-serif !important; }
`;

/** 画面ごとに「動き続ける要素」だけ止めて、姿勢を決まった状態にする */
const FREEZE_HERO = "#hero-rabbit, #hero-tanuki { animation: none !important; }";
const FREEZE_TOKEN = "#board .tanuki .poko, #board .tanuki img { animation: none !important; }";

async function makeCtx(vp, dsf) {
  const context = await browser.newContext({
    viewport: vp,
    deviceScaleFactor: dsf,
    locale: "vi-VN",
    timezoneId: "Asia/Tokyo",
    colorScheme: "light",
    reducedMotion: "no-preference",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("console: " + m.text());
  });
  await page.goto(BASE, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => window.kachi && window.kachi.ready, null, { timeout: 60000 });
  await page.addStyleTag({ content: FONT_CSS });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.evaluate(() => window.kachi.setLang("vi"));
  // オープニング（約2秒）を待ってタイトルへ
  await page.evaluate(() => window.kachi.showTitle());
  await page.waitForTimeout(1200);
  return { context, page, errors };
}

async function addStyle(page, css) {
  await page.addStyleTag({ content: css });
}

async function shot(page, file) {
  await page.screenshot({ path: `${OUT}/${file}`, animations: "disabled" });
  const box = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, lang: window.kachi.lang(), screen: window.kachi.screen() }));
  console.log("shot", file, JSON.stringify(box));
}

const results = [];

// ---------- iPhone 6.1" : 1206x2622 ----------
if (ONLY === "all" || ONLY === "iphone") {
  const { context, page, errors } = await makeCtx({ width: 402, height: 874 }, 3);
  await page.evaluate(() => window.kachi.showTitle());
  await addStyle(page, FREEZE_HERO);
  await page.waitForTimeout(700);
  await shot(page, "iphone-61-1-vi.png");
  results.push({ device: "iphone", errors });
  await context.close();
}

// ---------- iPad Pro 13" : 2064x2752 ----------
if (ONLY === "all" || ONLY === "ipad") {
  const { context, page, errors } = await makeCtx({ width: 1032, height: 1376 }, 2);

  // 1) STAGE 5 の盤面（ja の IMG_4295 と同じ初期局面）
  await page.evaluate(() => window.kachi.openStage("s05"));
  await page.waitForTimeout(900);
  await addStyle(page, FREEZE_TOKEN);
  await page.waitForTimeout(600);
  await shot(page, "ipad-13-2-vi.png");

  // 2) 同じ盤面の上に PRO シート（ja の IMG_4296）
  await page.evaluate(() => window.kachi.openPro());
  await page.waitForTimeout(700);
  await shot(page, "ipad-13-1-vi.png");
  await page.evaluate(() => window.kachi.closeSheets());
  await page.waitForTimeout(400);

  // 3) タイトル（ja の IMG_4294）
  await page.evaluate(() => window.kachi.showTitle());
  await addStyle(page, FREEZE_HERO);
  await page.waitForTimeout(800);
  await shot(page, "ipad-13-3-vi.png");

  results.push({ device: "ipad", errors });
  await context.close();
}

console.log("RESULT", JSON.stringify(results));
await browser.close();
