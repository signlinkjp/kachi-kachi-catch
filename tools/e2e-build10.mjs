/**
 * Build 10 の実ブラウザ検査（Playwright / 390×844）。
 *
 *   node tools/e2e-build10.mjs
 *   KACHI_SHOTS=/workspace/downloads/kachi-b10-shots node tools/e2e-build10.mjs
 *
 * 見るもの（指示 #63337 = 全セリフを同じ声質にして、状況に合わせてランダムで発動）:
 *   1. 起動（1.0.1 (10)）・ページエラー0・日本語の声62本が読める
 *   2. 場面ごとにランダム（タップ・開始・失敗などで、毎回同じセリフにならない）
 *   3. 1.0.0 のセリフと書き下ろし（b9）が、同じ場面の候補として混ざって鳴る
 *   4. タップの音がすぐ鳴る（開始の掛け合いの途中でも、前のセリフの終わりを待たない）
 *   5. 吹き出しの文字が、声が鳴り始めた瞬間に出る（文字だけ先に出ない）
 *   6. 吹き出しの文字が、鳴っている声のセリフと同じ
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

/** 声のファイル名 → セリフ（吹き出しと同じ言葉か調べる）。台本は tools/voices.json 1本 */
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
  check("Build 10 として起動する（1.0.1 (10)）", version.marketing === "1.0.1" && version.build === 10, JSON.stringify(version));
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
    return { total: list.length, ok, fail, distinct: new Set(list).size };
  });
  check(
    "日本語の声62本がすべて読める（重複なし）",
    ja.total === 62 && ja.distinct === 62 && ja.fail === 0 && ja.ok === 62,
    JSON.stringify(ja)
  );
  check("起動でページエラーが無い", errors.length === 0, errors.join(" / "));
  await shot(page, "b10-01-title");
  await ctx.close();
}

/* ---------------- 2. 状況ごとのランダム・1.0.0 と書き下ろしが混ざる ---------------- */

{
  const { ctx, page, errors } = await openPage();
  const draws = await page.evaluate(() => {
    const out = {};
    for (const [who, situation, n] of [
      ["usagiro", "start", 60],
      ["usagiro", "tap", 60],
      ["usagiro", "clear", 60],
      ["usagiro", "fail", 60],
      ["usagiro", "hint", 40],
      ["pokomaru", "taunt", 60],
      ["pokomaru", "panic", 60],
      ["pokomaru", "caught", 40],
      ["pokomaru", "escape", 40],
    ]) {
      const keys = [];
      let repeats = 0;
      for (let i = 0; i < n; i++) {
        const url = window.kachi.voice(who, situation).url;
        const key = url.split("/").pop().replace(/^pokomaru-|^usagiro-/, "").replace(/\.mp3$/, "");
        if (keys.length && keys[keys.length - 1] === key) repeats++;
        keys.push(key);
      }
      out[`${who}/${situation}`] = { keys, distinct: new Set(keys).size, repeats };
    }
    return out;
  });
  let worstRepeats = 0;
  let detail = [];
  for (const [name, d] of Object.entries(draws)) {
    worstRepeats = Math.max(worstRepeats, d.repeats);
    detail.push(`${name}: ${d.distinct}種${d.repeats ? `（${d.repeats}回続いた）` : ""}`);
  }
  check(
    "状況ごとにランダム（同じセリフが続かない・候補を全部使う）",
    worstRepeats === 0 &&
      draws["usagiro/tap"].distinct === 10 &&
      draws["usagiro/start"].distinct === 8 &&
      draws["usagiro/clear"].distinct === 8 &&
      draws["usagiro/fail"].distinct === 10 &&
      draws["usagiro/hint"].distinct === 3 &&
      draws["pokomaru/taunt"].distinct === 7 &&
      draws["pokomaru/panic"].distinct === 6 &&
      draws["pokomaru/caught"].distinct === 4 &&
      draws["pokomaru/escape"].distinct === 4,
    detail.join(" / ")
  );
  const mix = (keys) => ({ old: keys.some((k) => !k.startsWith("b9")), fresh: keys.some((k) => k.startsWith("b9")) });
  const pm = mix(draws["pokomaru/panic"].keys);
  const pt = mix(draws["pokomaru/taunt"].keys);
  check("ポコ丸は 1.0.0 の声と書き下ろし（b9）が同じ場面で混ざって鳴る", pm.old && pm.fresh && pt.old && pt.fresh, JSON.stringify({ panic: pm, taunt: pt }));
  const usaOld = draws["usagiro/start"].keys.some((k) => ["start1", "start2"].includes(k));
  const usaNew = draws["usagiro/start"].keys.some((k) => !["start1", "start2"].includes(k));
  check("ウサギローも 1.0.0 の声と書き下ろしが混ざって鳴る", usaOld && usaNew, draws["usagiro/start"].keys.join(","));
  check("ランダムの場面でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 3. タップ即応（開始の掛け合いを切る） ---------------- */

{
  const { ctx, page, errors } = await openPage();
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
  await shot(page, "b10-02-tap-latency");
  await ctx.close();
}

/* ---------------- 4. 吹き出しと声の同期・セリフの一致 ---------------- */

{
  const { ctx, page, errors } = await openPage();
  await page.evaluate(() => window.kachi.openStage("s11"));
  await waitIdle(page);
  await watch(page);
  for (let i = 0; i < 6; i++) {
    const cell = await page.evaluate(() => window.kachi.hint());
    await page.evaluate((c) => window.kachi.tap(c), cell);
    await page.waitForTimeout(1400);
  }
  const heard = await log(page);
  const notes = heard.filter((e) => e.type === "note");
  const voices = heard.filter((e) => e.type === "voice");

  let worst = 0;
  let missing = 0;
  for (const note of notes) {
    const near = voices.reduce((best, v) => Math.min(best, Math.abs(v.t - note.t)), Infinity);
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

  const wrong = [];
  for (const note of notes) {
    // 吹き出しは「鳴らす直前」に出すので、その声が読み込み・デコードで少し遅れて
    // 鳴り始めることがある（実測で0〜600ms）。後ろは1.2秒まで見て、どの声のセリフか照合する。
    const near = voices.filter((v) => v.t >= note.t - SYNC_MS && v.t <= note.t + 1200);
    const hit = near.some((v) => VOICE_TEXT.get(v.url.split("/").pop()) === note.text);
    if (!hit) wrong.push({ text: note.text, voices: near.map((v) => v.url.split("/").pop()) });
  }
  check(
    "吹き出しの文字が、鳴っている声のセリフと同じ（62本の台本と照合）",
    notes.length >= 3 && wrong.length === 0,
    wrong.length ? JSON.stringify(wrong.slice(0, 3)) : `${notes.length}組すべて一致（例: ${notes[0] ? notes[0].text : "-"}）`
  );
  // 同じ場面でも、毎回同じ吹き出しにはならない
  const texts = new Set(notes.map((n) => n.text));
  check("同じ場面でも吹き出しのセリフが毎回同じにならない", texts.size >= 2, [...texts].join(" / "));
  check("同期の場面でページエラーが無い", errors.length === 0, errors.join(" / "));
  await shot(page, "b10-03-note-sync");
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
  check(
    "続けてポコ丸の捕獲の声が鳴る（1.0.0 と b9 のどちらでも）",
    urls.some((u) => /pokomaru-(b9)?caught[12]\.mp3$/.test(u)),
    urls.join(" | ")
  );
  const caught = heard.filter((e) => e.type === "note").pop();
  const caughtWords = ["やられたー！", "まいりましたー！", "くっ、こんなはずでは……", "か、体がいうことを…"];
  check(
    "捕まったときの吹き出しも、鳴らしたセリフと同じ",
    caught && caughtWords.includes(caught.text),
    caught ? caught.text : "(空)"
  );
  await shot(page, "b10-04-caught");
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
