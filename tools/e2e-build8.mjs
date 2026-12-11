/**
 * Build 8 の実ブラウザ検査（Playwright / 390×844）。
 *
 *   node tools/e2e-build8.mjs
 *   KACHI_SHOTS=/workspace/downloads/kachi-voice-preview node tools/e2e-build8.mjs
 *
 * 見るもの:
 *   1. Build 8 として起動（1.0.2 (8)）・ページエラー0
 *   2. 日本語の声44本がすべて読める（英語は Build 11 から62本）
 *   3. タイトルで2人をタップ → それぞれの声が鳴る
 *   4. 木槌で叩く → ウサギローの声。状況の候補からランダム（直前と同じにならない）
 *   5. ヒントを押す → ウサギローの「ヒントだよ／ヒントです／ひらめいた！」
 *   6. 声が重ならない（連打は最新の1本だけ待つ）
 *   7. 設定のボイスOFFで鳴らない
 *   8. 捕まえたとき（ウサギローの勝利 → ポコ丸の捕獲）と、吹き出しの文字
 *   9. 逃走・敗北の声が鳴らせる
 *
 * 鳴った声は、ページ内で 40ms ごとに lastVoice を見張って全部記録する
 * （声は1本ずつしか鳴らないので、外から待つだけだと取りこぼす）。
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.KACHI_ROOT ? path.resolve(process.env.KACHI_ROOT) : path.join(HERE, "..");
const CHROMIUM = process.env.CHROMIUM_PATH || "";
const SHOTS = process.env.KACHI_SHOTS || "";
const VIEW = { width: 390, height: 844 };

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
};

function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    let file = path.join(ROOT, url);
    if (url.endsWith("/")) file = path.join(file, "index.html");
    if (!file.startsWith(ROOT)) return res.writeHead(403).end("no");
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end("not found");
      res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port })));
}

async function loadPlaywright() {
  for (const name of ["playwright", "playwright-core"]) {
    try {
      const mod = await import(name);
      if (mod.chromium) return mod.chromium;
    } catch {}
  }
  throw new Error("playwright が見つかりません（npm i -D playwright）");
}

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  — " + detail : ""}`);
}

const { server, port } = await serve();
const chromium = await loadPlaywright();
const args = ["--no-sandbox", "--autoplay-policy=no-user-gesture-required", "--mute-audio"];
const browser = await chromium.launch(CHROMIUM ? { executablePath: CHROMIUM, args } : { args });

async function newPage(attempt = 3) {
  try {
    return await openPage();
  } catch (e) {
    // ヘッドレス Chromium がときどき落ちる（Page crashed）。開き直す
    if (attempt <= 0) throw e;
    await new Promise((r) => setTimeout(r, 900));
    return newPage(attempt - 1);
  }
}

async function openPage() {
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    try {
      localStorage.clear();
    } catch {}
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e && e.message ? e.message : e)));
  await page.goto(`http://127.0.0.1:${port}/index.html`);
  await page.waitForFunction(() => window.kachi && window.kachi.ready);
  await page.evaluate(() => window.kachi.setLang("ja"));
  await page.evaluate(() => window.kachi.showTitle());
  await page.waitForTimeout(250);
  return { ctx, page, errors };
}

/** ページ内で「鳴った声」を 40ms ごとに記録する */
async function record(page) {
  await page.evaluate(() => {
    window.__vlog = [];
    clearInterval(window.__vt);
    window.__vt = setInterval(() => {
      try {
        const a = window.kachi.audio();
        if (a.lastVoice && window.__vlog[window.__vlog.length - 1] !== a.lastVoice) window.__vlog.push(a.lastVoice);
      } catch {}
    }, 40);
  });
}
const heard = (page) => page.evaluate(() => window.__vlog.slice());

/** 声の掛け合いが終わるまで待つ */
async function waitIdle(page, ms = 9000) {
  const until = Date.now() + ms;
  let quiet = 0;
  while (Date.now() < until) {
    const a = await page.evaluate(() => window.kachi.audio());
    // 1本終わって次の1本が始まるまでの 150ms の隙間を「終わった」と誤らないよう、続けて2回見る
    if (!a.voiceBusy && !a.voiceQueued) {
      if (++quiet >= 2) return true;
    } else quiet = 0;
    await page.waitForTimeout(240);
  }
  return false;
}

const shot = async (page, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name) });
};

/* ---------------- 1. 起動・版・声のファイル ---------------- */

{
  const { ctx, page, errors } = await newPage();
  const version = await page.evaluate(() => window.kachi.version);
  check("Build 8 以降として起動する（1.0.1）", version.marketing === "1.0.2" && version.build >= 8, JSON.stringify(version));

  const ja = await page.evaluate(async () => {
    const list = window.kachi.voices();
    let ok = 0;
    let fail = 0;
    for (const url of list) {
      const r = await fetch(url);
      if (!r.ok) fail++;
      else if ((await r.arrayBuffer()).byteLength > 1200) ok++;
      else fail++;
    }
    return { total: list.length, ok, fail, sample: list.slice(0, 3) };
  });
  check("日本語の声62本がすべて読める", ja.total === 62 && ja.fail === 0 && ja.ok === 62, JSON.stringify(ja));

  const en = await page.evaluate(async () => {
    window.kachi.setLang("en");
    const list = window.kachi.voices();
    let bad = 0;
    for (const url of list) {
      const r = await fetch(url);
      if (!r.ok) bad++;
    }
    window.kachi.setLang("ja");
    return { total: list.length, bad };
  });
  // Build 11: 英語も日本語と同じ62本になった（Build 8 のときは19本）
  check("英語も62本そろっていて、すべて読める", en.total === 62 && en.bad === 0, JSON.stringify(en));
  check("起動でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 2. タイトルのタップでひと声 ---------------- */

{
  const { ctx, page, errors } = await newPage();
  await record(page);
  const box = await page.evaluate(() => {
    const r = document.querySelector("#hero-stage").getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  const tapAt = (fx) => page.mouse.click(box.x + box.w * fx, box.y + box.h * 0.6);

  await tapAt(0.3); // ウサギロー
  await page.waitForTimeout(120);
  const bounceLeft = await page.evaluate(() => document.querySelector(".hero-half-l").classList.contains("tap-bounce"));
  await page.waitForTimeout(800);
  const left = await page.evaluate(() => ({
    starts: window.kachi.audio().voiceStarts,
    log: window.__vlog.slice(),
  }));
  check("タイトルでウサギローをタップすると声が鳴る", left.starts >= 1 && left.log.some((u) => /assets\/voices\/ja\/usagiro-start[1-8]\.mp3$/.test(u)), JSON.stringify(left));
  check("タップしたキャラが弾む", bounceLeft);

  await waitIdle(page);
  const mark = (await heard(page)).length;
  await tapAt(0.75); // ポコ丸
  await page.waitForTimeout(120);
  const bounceRight = await page.evaluate(() => document.querySelector(".hero-half-r").classList.contains("tap-bounce"));
  await page.waitForTimeout(800);
  const right = await page.evaluate((m) => ({
    starts: window.kachi.audio().voiceStarts,
    log: window.__vlog.slice(m),
  }), mark);
  check("ポコ丸も弾む", bounceRight);
  check("タイトルでポコ丸をタップすると声が鳴る", right.starts > 0 && right.log.some((u) => /assets\/voices\/ja\/pokomaru-(b9)?taunt[0-3]\.mp3$/.test(u)), JSON.stringify(right));
  check("タイトルタップでページエラーが無い", errors.length === 0, errors.join(" / "));
  await shot(page, "b9-01-title-tap.png");
  await ctx.close();
}

/* ---------------- 3. 木槌とランダム再生 ---------------- */

{
  const { ctx, page, errors } = await newPage();
  // 1手で終わらないステージ（叩いた声と、そのあとの反応を見る）
  await page.evaluate(() => {
    window.kachi.setPro(true);
    window.kachi.openStage("s11");
  });
  await page.waitForTimeout(500);
  const introIdle = await waitIdle(page);
  check("開始の掛け合いは1本ずつ終わる", introIdle);

  // ヒントの声が終わってから叩く（実際の遊びと同じ順番。ヒント自体もひと声鳴る）
  const cell = await page.evaluate(() => window.kachi.hint());
  await waitIdle(page);
  await record(page);
  await page.evaluate((c) => window.kachi.tap(c), cell);
  await page.waitForTimeout(1800);
  const tapLog = await heard(page);
  check("木槌で叩くとウサギローの声が鳴る", tapLog.some((u) => /usagiro-tap(?:[1-9]|10)\.mp3$/.test(u)), tapLog.join(" | "));
  await shot(page, "b9-02-tap-voice.png");

  // 状況の候補からランダム（直前と同じセリフは続けない）
  const picks = [];
  for (let i = 0; i < 12; i++) {
    const v = await page.evaluate(() => window.kachi.playVoice("usagiro", "tap"));
    picks.push(v.key);
  }
  const repeats = picks.filter((k, i) => i > 0 && k === picks[i - 1]).length;
  check("木槌のセリフが候補からランダムに選ばれる", new Set(picks).size >= 4 && repeats === 0, `${new Set(picks).size}種 / 連続${repeats}回 / ${picks.join(",")}`);

  const taunts = [];
  for (let i = 0; i < 12; i++) {
    const v = await page.evaluate(() => window.kachi.playVoice("pokomaru", "taunt"));
    taunts.push(v.key);
  }
  const tRepeats = taunts.filter((k, i) => i > 0 && k === taunts[i - 1]).length;
  check(
    "ポコ丸の挑発も候補からランダム（3種のうち2種以上）",
    new Set(taunts).size >= 2 && tRepeats === 0,
    `${new Set(taunts).size}種 / ${taunts.join(",")}`
  );

  // 連打しても溜まらない（待機は最新の1本だけ）
  const queue = await page.evaluate(async () => {
    for (let i = 0; i < 4; i++) {
      window.kachi.playVoice("usagiro", "tap");
      await new Promise((r) => setTimeout(r, 120));
    }
    await new Promise((r) => setTimeout(r, 260));
    const a = window.kachi.audio();
    return { active: (a.voices || []).length, busy: a.voiceBusy, queued: a.voiceQueued };
  });
  check("連打しても声が溜まらない（待機は最新の1本）", queue.queued <= 1 && queue.active <= 2, JSON.stringify(queue));
  check("盤面でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 4. ヒントのひと声 ---------------- */

{
  const { ctx, page, errors } = await newPage();
  await page.evaluate(() => {
    window.kachi.setPro(true);
    window.kachi.openStage("s11");
  });
  await page.waitForTimeout(500);
  await waitIdle(page);
  await record(page);
  await page.click("#btn-hint");
  await page.waitForTimeout(1000);
  const log = await heard(page);
  check(
    "ヒントを押すとウサギローがひと声（ヒントだよ／ヒントです／ひらめいた！）",
    log.some((u) => /usagiro-hint[123]\.mp3$/.test(u)),
    log.join(" | ")
  );
  const hints = [];
  for (let i = 0; i < 9; i++) {
    const v = await page.evaluate(() => window.kachi.voice("usagiro", "hint"));
    hints.push(v && v.key);
    await page.waitForTimeout(50);
  }
  const hRepeats = hints.filter((k, i) => i > 0 && k === hints[i - 1]).length;
  check("ヒントのセリフもランダム（直前と同じにならない）", new Set(hints).size >= 2 && hRepeats === 0, hints.join(","));
  check("ヒントでページエラーが無い", errors.length === 0, errors.join(" / "));
  await shot(page, "b9-03-hint.png");
  await ctx.close();
}

/* ---------------- 5. 設定のボイスOFF ---------------- */

{
  const { ctx, page, errors } = await newPage();
  const off = await page.evaluate(async () => {
    window.kachi.showSettings();
    const btn = document.querySelector("#tg-voice");
    btn.click();
    const before = window.kachi.audio().voiceStarts;
    window.kachi.playVoice("usagiro", "tap");
    await new Promise((r) => setTimeout(r, 300));
    const after = window.kachi.audio().voiceStarts;
    btn.click();
    return { before, after };
  });
  check("設定のボイスOFFでは鳴らない", off.after === off.before, JSON.stringify(off));
  check("設定の操作でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 6. 捕まえたとき（勝利・捕獲）と吹き出し ---------------- */

{
  const { ctx, page, errors } = await newPage();
  await page.evaluate(() => window.kachi.openStage("s01"));
  await page.waitForTimeout(500);
  await waitIdle(page);
  await record(page);
  const cell = await page.evaluate(() => window.kachi.hint());
  await page.evaluate((c) => window.kachi.tap(c), cell);
  await page.waitForTimeout(3200);
  const log = await heard(page);
  const text = await page.evaluate(() => window.kachi.note().text);
  check("捕まえたらウサギローの勝利の声が鳴る", log.some((u) => /usagiro-clear[1-8]\.mp3$/.test(u)), log.join(" | "));
  check("続けてポコ丸の捕獲の声が鳴る", log.some((u) => /pokomaru-(b9)?caught[12]\.mp3$/.test(u)), log.join(" | "));
  check(
    "吹き出しは鳴らしたセリフと同じ言葉",
    ["甘い！", "まだまだ！", "手加減せんかい！", "うっ！", "これは強敵だな…！", "もっと冷静になることです", "くっ、こんなはずでは……", "か、体がいうことを…", "やった！", "やるじゃないか！", "お相手しましょう", "よろしくお願いします", "やられたー！", "まいりましたー！", "つかまえてみなよー！", "へへん、まだまだー！", "そんな網じゃ捕まらないよ！", "ここは安全地帯さ！", "おっとあぶない！", "うわっ、せまい！", "なんでそこに罠が！", "バイバーイ！", "逃げ切ったぞー！"].includes(text),
    text || "(空)"
  );
  await shot(page, "b9-04-caught.png");
  check("捕獲の場面でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 7. 逃走・敗北の声 ---------------- */

{
  const { ctx, page, errors } = await newPage();
  await record(page);
  const order = [
    ["pokomaru", "escape"],
    ["usagiro", "fail"],
    ["pokomaru", "panic"],
    ["usagiro", "start"],
    ["usagiro", "clear"],
  ];
  for (const [who, situation] of order) {
    await page.evaluate(([w, s]) => window.kachi.playVoice(w, s), [who, situation]);
    await page.waitForTimeout(1800);
  }
  const log = await heard(page);
  const want = [/pokomaru-(b9)?escape[12]/, /usagiro-fail(?:[1-9]|10)/, /pokomaru-(b9)?panic[1-3]/, /usagiro-start[1-8]/, /usagiro-clear[1-8]/];
  const missing = want.filter((re) => !log.some((u) => re.test(u)));
  check("逃走・敗北・ピンチ・開始・勝利の声が鳴らせる", missing.length === 0, log.join(" | "));
  check("逃走・敗北でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

await browser.close();
server.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} ok`);
if (failed.length) {
  console.log("FAILED:");
  for (const f of failed) console.log(` - ${f.name} ${f.detail}`);
  process.exit(1);
}
