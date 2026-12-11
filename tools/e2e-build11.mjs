/**
 * Build 11 の実ブラウザ検査（Playwright / 390×844）。
 *
 *   node tools/e2e-build11.mjs
 *   KACHI_SHOTS=/workspace/downloads/kachi-b11-shots node tools/e2e-build11.mjs
 *
 * 見るもの（指示 #65679 / #65695 = 英語を選んでも日本語と同じ全62本のセリフと字幕）:
 *   1. 英語にすると、声のファイルが assets/voices/en/ の62本に切り替わる
 *   2. 場面ごとにランダム（開始・タップ・ヒント・クリア・失敗・挑発・ピンチ・捕獲・逃走）
 *   3. 日本語と同じ「場面 → セリフ」の振り分けで、英語の声が鳴る
 *   4. ポコ丸の吹き出し（字幕）が、鳴っている英語の声と同じセリフ（日本語の字幕は出ない）
 *   5. 日本語以外の言語（スペイン語・韓国語など）でも、声は英語・字幕も英語でそろう
 *   6. 捕まえたときの英語（ウサギローの勝利 → ポコ丸の捕獲）と、その吹き出し
 *   7. どの場面でもページエラーが無い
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

/** 声のファイル名 → セリフ（英語）。台本は tools/voices.json 1本 */
const SCRIPT = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/voices.json"), "utf8"));
const EN_TEXT = new Map();
const JA_TEXT = new Map();
for (const [key, text] of Object.entries(SCRIPT.lines.en.pokomaru)) EN_TEXT.set(`pokomaru-${key}.mp3`, text);
for (const [key, text] of Object.entries(SCRIPT.lines.ja.pokomaru)) JA_TEXT.set(`pokomaru-${key}.mp3`, text);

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

async function openPage(lang = "en", attempt = 3) {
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
    await page.evaluate((l) => window.kachi.setLang(l), lang);
    await page.evaluate(() => window.kachi.showTitle());
    await page.waitForTimeout(250);
    return { ctx, page, errors };
  } catch (e) {
    if (attempt <= 0) throw e;
    await new Promise((r) => setTimeout(r, 900));
    return openPage(lang, attempt - 1);
  }
}

/** 20ms ごとに「鳴った声」と「吹き出しの文字」を時刻つきで記録する */
async function watch(page) {
  await page.evaluate(() => {
    window.__log = [];
    let lastVoice = window.kachi.audio().lastVoice || null;
    let lastNote = window.kachi.note().text || null;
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

const fileOf = (url) => String(url).split("/").pop();
const keyOf = (url) => fileOf(url).replace(/^pokomaru-|^usagiro-/, "").replace(/\.mp3$/, "");

/* ---------------- 1. 英語の声62本 ---------------- */

{
  const { ctx, page, errors } = await openPage("en");
  const en = await page.evaluate(async () => {
    const list = window.kachi.voices();
    let ok = 0;
    let fail = 0;
    for (const url of list) {
      const r = await fetch(url);
      if (!r.ok) fail++;
      else if ((await r.arrayBuffer()).byteLength > 1200) ok++;
      else fail++;
    }
    return { total: list.length, ok, fail, distinct: new Set(list).size, sample: list.slice(0, 3) };
  });
  check(
    "英語にすると声は assets/voices/en/ の62本（すべて読める・重複なし）",
    en.total === 62 && en.distinct === 62 && en.fail === 0 && en.ok === 62 && en.sample.every((u) => u.includes("assets/voices/en/")),
    JSON.stringify({ total: en.total, ok: en.ok, fail: en.fail, distinct: en.distinct, sample: en.sample })
  );
  check("英語の起動でページエラーが無い", errors.length === 0, errors.join(" / "));
  await shot(page, "b11-01-title-en");
  await ctx.close();
}

/* ---------------- 2. 場面ごとのランダム（日本語と同じ振り分け） ---------------- */

{
  const { ctx, page, errors } = await openPage("en");
  const draws = await page.evaluate(() => {
    const out = {};
    for (const [who, situation, n] of [
      ["usagiro", "start", 60],
      ["usagiro", "tap", 60],
      ["usagiro", "hint", 40],
      ["usagiro", "clear", 60],
      ["usagiro", "fail", 60],
      ["pokomaru", "start", 40],
      ["pokomaru", "taunt", 60],
      ["pokomaru", "panic", 60],
      ["pokomaru", "caught", 40],
      ["pokomaru", "escape", 40],
    ]) {
      const keys = [];
      let repeats = 0;
      let wrongDir = 0;
      for (let i = 0; i < n; i++) {
        const url = window.kachi.voice(who, situation).url;
        if (!url.includes("assets/voices/en/")) wrongDir++;
        const key = url.split("/").pop().replace(/^pokomaru-|^usagiro-/, "").replace(/\.mp3$/, "");
        if (keys.length && keys[keys.length - 1] === key) repeats++;
        keys.push(key);
      }
      out[`${who}/${situation}`] = { keys, distinct: new Set(keys).size, repeats, wrongDir };
    }
    return out;
  });
  const expected = {
    "usagiro/start": 8,
    "usagiro/tap": 10,
    "usagiro/hint": 3,
    "usagiro/clear": 8,
    "usagiro/fail": 10,
    "pokomaru/start": 3,
    "pokomaru/taunt": 7,
    "pokomaru/panic": 6,
    "pokomaru/caught": 4,
    "pokomaru/escape": 4,
  };
  const detail = [];
  let bad = 0;
  for (const [name, n] of Object.entries(expected)) {
    const d = draws[name];
    if (d.distinct !== n || d.repeats !== 0 || d.wrongDir !== 0) bad++;
    detail.push(`${name}: ${d.distinct}種${d.repeats ? `（${d.repeats}回続いた）` : ""}${d.wrongDir ? `（en以外${d.wrongDir}）` : ""}`);
  }
  check(
    "英語も日本語と同じ場面の振り分けで、候補を全部使い・同じセリフが続かない",
    bad === 0,
    detail.join(" / ")
  );
  // 英語のキーは ja の62本と同じ（b9 も含めて混ざる）
  const mixed = draws["pokomaru/taunt"].keys.some((k) => k.startsWith("b9")) && draws["pokomaru/taunt"].keys.some((k) => !k.startsWith("b9"));
  const usaMixed = draws["usagiro/fail"].keys.some((k) => ["fail1", "fail2"].includes(k)) && draws["usagiro/fail"].keys.some((k) => !["fail1", "fail2"].includes(k));
  check("1.0.0 の声と書き下ろし（b9）が、英語でも同じ場面で混ざって鳴る", mixed && usaMixed, JSON.stringify({ pokomaru: mixed, usagiro: usaMixed }));
  check("振り分けの場面でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 3. 英語の吹き出しが、鳴っている英語の声と同じ ---------------- */

{
  const { ctx, page, errors } = await openPage("en");
  await page.evaluate(() => window.kachi.openStage("s11"));
  await waitIdle(page);
  await watch(page);
  for (let i = 0; i < 8; i++) {
    const cell = await page.evaluate(() => window.kachi.hint());
    await page.evaluate((c) => window.kachi.tap(c), cell);
    await page.waitForTimeout(1300);
  }
  const heard = await log(page);
  const notes = heard.filter((e) => e.type === "note");
  const voices = heard.filter((e) => e.type === "voice");

  const wrong = [];
  let jaShown = 0;
  for (const note of notes) {
    if ([...JA_TEXT.values()].includes(note.text)) jaShown++;
    const near = voices.filter((v) => v.t >= note.t - SYNC_MS && v.t <= note.t + 1200);
    const hit = near.some((v) => EN_TEXT.get(fileOf(v.url)) === note.text);
    if (!hit) wrong.push({ text: note.text, voices: near.map((v) => fileOf(v.url)) });
  }
  check(
    "英語の吹き出しが、鳴っている英語の声のセリフと同じ",
    notes.length >= 3 && wrong.length === 0,
    wrong.length ? JSON.stringify(wrong.slice(0, 3)) : `${notes.length}組すべて一致（例: ${notes[0] ? notes[0].text : "-"}）`
  );
  check("英語では日本語の吹き出しが出ない", jaShown === 0, `日本語の字幕 ${jaShown}回`);
  const texts = new Set(notes.map((n) => n.text));
  check("同じ場面でも英語のセリフが毎回同じにならない", texts.size >= 2, [...texts].join(" / "));
  check("英語の同期の場面でページエラーが無い", errors.length === 0, errors.join(" / "));
  await shot(page, "b11-02-note-en");
  await ctx.close();
}

/* ---------------- 4. 日本語以外の言語も、声は英語・字幕も英語 ---------------- */

{
  const { ctx, page, errors } = await openPage("es");
  const voiceDir = await page.evaluate(() => window.kachi.voice("usagiro", "tap").url);
  await page.evaluate(() => window.kachi.openStage("s11"));
  await waitIdle(page);
  await watch(page);
  for (let i = 0; i < 5; i++) {
    const cell = await page.evaluate(() => window.kachi.hint());
    await page.evaluate((c) => window.kachi.tap(c), cell);
    await page.waitForTimeout(1300);
  }
  const notes = (await log(page)).filter((e) => e.type === "note");
  const english = notes.filter((n) => [...EN_TEXT.values()].includes(n.text)).length;
  check("英語以外の言語でも声は英語（assets/voices/en/）", voiceDir.includes("assets/voices/en/"), voiceDir);
  check(
    "英語以外の言語でも、吹き出しは声と同じ英語のセリフ",
    notes.length >= 2 && english === notes.length,
    `${english}/${notes.length} が英語（例: ${notes[0] ? notes[0].text : "-"}）`
  );
  check("スペイン語の場面でページエラーが無い", errors.length === 0, errors.join(" / "));
  await shot(page, "b11-03-note-es");
  await ctx.close();
}

/* ---------------- 5. 捕まえた／逃げられた（英語） ---------------- */

{
  const { ctx, page, errors } = await openPage("en");
  await page.evaluate(() => window.kachi.openStage("s01"));
  await waitIdle(page);
  await watch(page);
  const cell = await page.evaluate(() => window.kachi.hint());
  await page.evaluate((c) => window.kachi.tap(c), cell);
  await page.waitForTimeout(3600);
  const heard = await log(page);
  const urls = heard.filter((e) => e.type === "voice").map((e) => e.url);
  check("捕まえたら英語でウサギローの勝利の声が鳴る", urls.some((u) => /usagiro-clear[1-8]\.mp3$/.test(u) && u.includes("assets/voices/en/")), urls.join(" | "));
  check(
    "続けて英語でポコ丸の捕獲の声が鳴る",
    urls.some((u) => /pokomaru-(b9)?caught[12]\.mp3$/.test(u) && u.includes("assets/voices/en/")),
    urls.join(" | ")
  );
  const caught = heard.filter((e) => e.type === "note").pop();
  const caughtWords = ["You got me!", "I surrender!", "Ugh... this can't be happening...", "My... my body won't move..."];
  check("捕まったときの英語の吹き出しも、鳴らしたセリフと同じ", caught && caughtWords.includes(caught.text), caught ? caught.text : "(空)");
  await shot(page, "b11-04-caught-en");
  check("英語の決着の場面でページエラーが無い", errors.length === 0, errors.join(" / "));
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
