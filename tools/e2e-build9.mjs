/**
 * Build 9 の実ブラウザ検査（Playwright / 390×844）。
 *
 *   node tools/e2e-build9.mjs
 *   KACHI_SHOTS=/workspace/downloads/kachi-b9-shots node tools/e2e-build9.mjs
 *
 * 見るもの（実機フィードバック #62499 の2点）:
 *   1. 起動（1.0.1 (9)）・ページエラー0・日本語の声43本が読める
 *   2. タップの音がすぐ鳴る（開始の掛け合いの途中でも、古いセリフの終わりを待たない）
 *   3. 吹き出しの文字が、声が鳴り始めた瞬間に出る（文字だけ先に出ない）
 *   4. 吹き出しの文字が、鳴っている声のセリフと同じ
 *   5. 連打しても声が溜まらない（1本ずつ・待機は最新の1本）
 *   6. ポコ丸の新しい男性音声（b9セット）が使われている
 *   7. 捕まえたとき（ウサギローの勝利 → ポコ丸の捕獲）と、逃げられたときの声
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
const SYNC_MS = 300; // 吹き出しと声のズレの許容（これ以内なら「同時」）
const TAP_MS = 300; // タップしてから音が鳴るまで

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

/** 声のファイル名 → セリフ（吹き出しと同じ言葉か調べる）。
 *  Build 10: 日本語は 1.0.0 の19本も候補に入ったので、台本（voices.json）の全62本で照合する。 */
const SCRIPT = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/voices.json"), "utf8"));
const VOICE_TEXT = new Map();
for (const [who, lines] of Object.entries(SCRIPT.lines.ja)) {
  for (const [key, text] of Object.entries(lines)) VOICE_TEXT.set(`${who}-${key}.mp3`, text);
}

function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    let file = path.join(ROOT, url);
    if (url.endsWith("/")) file = path.join(file, "index.html");
    if (!file.startsWith(ROOT)) return res.writeHead(403).end("no");
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end("not found");
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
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

async function openPage(attempt = 3) {
  try {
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
  } catch (e) {
    if (attempt <= 0) throw e;
    await new Promise((r) => setTimeout(r, 900));
    return openPage(attempt - 1);
  }
}

/** 20ms ごとに「鳴った声」と「吹き出しの文字」を時刻つきで記録する */
async function watch(page) {
  await page.evaluate(() => {
    window.__log = [];
    let lastVoice = window.kachi.audio().lastVoice || null;
    let lastNote = window.kachi.note().text || null; // いま出ている吹き出しは「変化」ではない
    clearInterval(window.__timer);
    window.__timer = setInterval(() => {
      try {
        const a = window.kachi.audio();
        const now = performance.now();
        if (a.lastVoice && a.lastVoice !== lastVoice) {
          lastVoice = a.lastVoice;
          window.__log.push({ t: now, type: "voice", url: a.lastVoice });
        }
        const note = window.kachi.note().text;
        if (note && note !== lastNote) {
          lastNote = note;
          window.__log.push({ t: now, type: "note", text: note });
        }
      } catch {}
    }, 20);
  });
}
const log = (page) => page.evaluate(() => window.__log.slice());

/** 鳴り終わるまで待つ */
async function waitIdle(page, ms = 9000) {
  const until = Date.now() + ms;
  let quiet = 0;
  while (Date.now() < until) {
    const a = await page.evaluate(() => window.kachi.audio());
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
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

/* ---------------- 1. 起動・版・声 ---------------- */

{
  const { ctx, page, errors } = await openPage();
  const version = await page.evaluate(() => window.kachi.version);
  check("Build 9 以降として起動する（1.0.1）", version.marketing === "1.0.1" && version.build >= 9, JSON.stringify(version));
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
    return { total: list.length, ok, fail };
  });
  check("日本語の声62本がすべて読める", ja.total === 62 && ja.fail === 0 && ja.ok === 62, JSON.stringify(ja));
  check("起動でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 2. タップ即応（開始の掛け合いを切る） ---------------- */

{
  const { ctx, page, errors } = await openPage();
  // 掛け合いが鳴っている最中にタップする（いちばん待たされる場面）
  await page.evaluate(() => {
    window.kachi.setPro(true);
    window.kachi.openStage("s11");
  });
  await page.waitForTimeout(420); // 開始の掛け合いの1本目が鳴っている途中
  const before = await page.evaluate(() => window.kachi.audio());
  await watch(page);
  const cell = await page.evaluate(() => window.kachi.hint());
  const t0 = await page.evaluate(() => {
    const a = window.kachi.audio();
    return { starts: a.voiceStarts, at: performance.now() };
  });
  await page.evaluate((c) => window.kachi.tap(c), cell);
  await page.waitForTimeout(TAP_MS);
  const after = await page.evaluate(() => window.kachi.audio());
  const heard = await log(page);
  const firstVoice = heard.find((e) => e.type === "voice");
  const latency = firstVoice ? Math.round(firstVoice.t - t0.at) : -1;
  check(
    "開始の掛け合いの途中でも、タップの音がすぐ鳴る（前のセリフの終わりを待たない）",
    after.voiceStarts > t0.starts && latency >= 0 && latency <= TAP_MS,
    `voiceStarts ${t0.starts}→${after.voiceStarts} / タップから ${latency}ms / 直前 busy=${before.voiceBusy}`
  );
  check("タップのあとページエラーが無い", errors.length === 0, errors.join(" / "));
  await shot(page, "b9-01-tap-latency");
  await ctx.close();
}

/* ---------------- 3. 吹き出しと声の同期・セリフの一致 ---------------- */

{
  const { ctx, page, errors } = await openPage();
  await page.evaluate(() => window.kachi.openStage("s11"));
  await waitIdle(page);
  await watch(page);
  // 何手か打って、挑発・ピンチ・決着の吹き出しと声を出す
  for (let i = 0; i < 5; i++) {
    const cell = await page.evaluate(() => window.kachi.hint());
    await page.evaluate((c) => window.kachi.tap(c), cell);
    await page.waitForTimeout(1400);
  }
  const heard = await log(page);
  const notes = heard.filter((e) => e.type === "note");
  const voices = heard.filter((e) => e.type === "voice");

  // 吹き出しは、いちばん近い声の開始とほぼ同時（±SYNC_MS）
  let worst = 0;
  let missing = 0;
  for (const note of notes) {
    const near = voices.reduce((best, v) => {
      const d = Math.abs(v.t - note.t);
      return d < best ? d : best;
    }, Infinity);
    if (!Number.isFinite(near)) {
      missing++;
      continue;
    }
    worst = Math.max(worst, near);
  }
  check(
    "吹き出しは声が鳴り始めた瞬間に出る（ズレは300ms以内）",
    notes.length >= 3 && missing === 0 && worst <= SYNC_MS,
    `吹き出し${notes.length}回 / 最大のズレ ${Math.round(worst)}ms / 声の無い吹き出し ${missing}`
  );

  // 吹き出しの文字は、同じ時刻に鳴っている声のどれかのセリフと同じ
  // （掛け合いでウサギローの声が重なって聞こえることがあるので、候補のどれかが一致すればよい）
  const pairs = [];
  const wrong = [];
  for (const note of notes) {
    const near = voices.filter((v) => Math.abs(v.t - note.t) <= SYNC_MS);
    const hit = near.some((v) => VOICE_TEXT.get(v.url.split("/").pop()) === note.text);
    pairs.push({ text: note.text, voices: near.map((v) => v.url.split("/").pop()) });
    if (!hit) wrong.push({ text: note.text, voices: near.map((v) => v.url.split("/").pop()) });
  }
  check(
    "吹き出しの文字が、鳴っている声のセリフと同じ",
    pairs.length >= 3 && wrong.length === 0,
    wrong.length ? JSON.stringify(wrong.slice(0, 3)) : `${pairs.length}組すべて一致（例: ${pairs[0] ? pairs[0].text : "-"}）`
  );
  check("同期の場面でページエラーが無い", errors.length === 0, errors.join(" / "));
  await shot(page, "b9-02-note-sync");
  await ctx.close();
}

/* ---------------- 4. 連打しても溜まらない・新しいポコ丸の声 ---------------- */

{
  const { ctx, page, errors } = await openPage();
  await page.evaluate(() => window.kachi.openStage("s11"));
  await waitIdle(page);
  const queue = await page.evaluate(async () => {
    for (let i = 0; i < 5; i++) {
      const c = window.kachi.hint();
      window.kachi.tap(c);
      await new Promise((r) => setTimeout(r, 110));
    }
    await new Promise((r) => setTimeout(r, 320));
    const a = window.kachi.audio();
    return { active: (a.voices || []).length, busy: a.voiceBusy, queued: a.voiceQueued };
  });
  check("連打しても声が溜まらない（1本ずつ・待機は最新の1本）", queue.queued <= 1 && queue.active <= 1, JSON.stringify(queue));

  const b9 = await page.evaluate(() => {
    const out = [];
    for (let i = 0; i < 6; i++) out.push(window.kachi.voice("pokomaru", "taunt").url);
    for (let i = 0; i < 6; i++) out.push(window.kachi.voice("pokomaru", "panic").url);
    return out;
  });
  check(
    "ポコ丸は b9 と 1.0.0 の声の両方から選ばれる（Build 10）",
    b9.every((u) => /pokomaru-(b9)?(taunt|panic)[0-3]\.mp3$/.test(u)) && b9.some((u) => /b9/.test(u)),
    b9.slice(0, 3).join(" | ")
  );
  check("連打の場面でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 5. 捕まえた／逃げられた ---------------- */

{
  const { ctx, page, errors } = await openPage();
  await page.evaluate(() => window.kachi.openStage("s01"));
  await waitIdle(page);
  await watch(page);
  const cell = await page.evaluate(() => window.kachi.hint());
  await page.evaluate((c) => window.kachi.tap(c), cell);
  await page.waitForTimeout(3600);
  const heard = await log(page);
  const urls = heard.filter((e) => e.type === "voice").map((e) => e.url);
  check("捕まえたらウサギローの勝利の声が鳴る", urls.some((u) => /usagiro-clear[1-8]\.mp3$/.test(u)), urls.join(" | "));
  check("続けてポコ丸の捕獲の声が鳴る", urls.some((u) => /pokomaru-(b9)?caught[12]\.mp3$/.test(u)), urls.join(" | "));
  const caught = heard.filter((e) => e.type === "note").pop();
  check(
    "捕まったときの吹き出しも、鳴らしたセリフと同じ",
    caught && ["くっ、こんなはずでは……", "か、体がいうことを…", "やられたー！", "まいりましたー！"].includes(caught.text),
    caught ? caught.text : "(空)"
  );
  await shot(page, "b9-03-caught");
  check("決着の場面でページエラーが無い", errors.length === 0, errors.join(" / "));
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
