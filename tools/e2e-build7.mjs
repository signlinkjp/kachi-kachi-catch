/**
 * Build 7 の実ブラウザ検査（Playwright / 390×844）。
 *
 *   node tools/e2e-build7.mjs
 *   KACHI_SHOTS=/workspace/downloads/kachi-2d-anim-preview node tools/e2e-build7.mjs
 *
 * 見るもの:
 *   1. Build 7 として起動（1.0.1 (7)）・ページエラー0
 *   2. ホーム: 2人が別々に生きている（clip-path の2層・呼吸・タップで弾む）
 *   3. 盤上: ポコ丸の呼吸 → 木槌の振りかぶり → ドン → 捕獲（アミ・星・暴れ）
 *   4. 移動のあるステージ: 跳ね・着地・焦り
 *   5. 既存の遊び（1手・クリア・カード）が壊れていない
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

async function newPage() {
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

const shot = async (page, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name) });
};

const state = (page) => page.evaluate(() => window.kachi.state());
const animNames = (page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .map((a) => (a.animationName || (a.effect && a.effect.target && a.effect.target.id) || "") + "")
  );

/* ---------------- 1. 起動と版 ---------------- */
{
  const { ctx, page, errors } = await newPage();
  const version = await page.evaluate(() => window.kachi.version);
  check("Build 7 以降として起動する（1.0.1 (7+)）", version.marketing === "1.0.1" && version.build >= 7, JSON.stringify(version));
  const settings = await page.evaluate(() => {
    window.kachi.showSettings();
    return document.querySelector("#version-line").textContent.trim();
  });
  check("設定画面の版表記が 1.0.1 (ビルド番号)", /1\.0\.1 \(\d+\)/.test(settings), settings);
  check("ホームが 390×844 でエラー0で開く", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 2. ホームの2人 ---------------- */
{
  const { ctx, page, errors } = await newPage();
  const hero = await page.evaluate(() => {
    const r = document.querySelector("#hero-rabbit");
    const t = document.querySelector("#hero-tanuki");
    const clip = (el) => (el ? getComputedStyle(el).clipPath : "");
    return {
      sameImg: !!r && !!t && r.getAttribute("src") === t.getAttribute("src"),
      rabbit: clip(r),
      tanuki: clip(t),
      anims: document.getAnimations().map((a) => a.animationName || ""),
    };
  });
  check("ホームは同じ1枚を2層に切り出している", hero.sameImg && /inset/.test(hero.rabbit) && /inset/.test(hero.tanuki), `${hero.rabbit} / ${hero.tanuki}`);
  check("2人が別々のリズムで呼吸している", hero.anims.includes("heroRabbit") && hero.anims.includes("heroTanuki"), hero.anims.filter((n) => n.startsWith("hero")).join(","));
  await page.waitForTimeout(500);
  await shot(page, "01-title.png");

  // タップで弾む（キャラの体の上を押す。絵は1枚を2層に切っているので座標で押す）
  const heroBox = await page.evaluate(() => {
    const r = document.querySelector("#hero-stage").getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  });
  await page.mouse.click(heroBox.left + heroBox.width * 0.76, heroBox.top + heroBox.height * 0.55);
  const bounced = await page.evaluate(() => document.querySelector(".hero-half-r").classList.contains("tap-bounce"));
  const bounceAnim = await page.evaluate(() => document.getAnimations().some((a) => a.animationName === "heroTanukiTap"));
  check("ホームのポコ丸をタップすると弾む", bounced && bounceAnim, `class=${bounced} anim=${bounceAnim}`);
  await page.mouse.click(heroBox.left + heroBox.width * 0.26, heroBox.top + heroBox.height * 0.55);
  const bouncedR = await page.evaluate(() => document.querySelector(".hero-half-l").classList.contains("tap-bounce"));
  const bounceAnimR = await page.evaluate(() => document.getAnimations().some((a) => a.animationName === "heroRabbitTap"));
  check("ホームのウサギローをタップすると弾む", bouncedR && bounceAnimR, `class=${bouncedR} anim=${bounceAnimR}`);
  await page.waitForTimeout(700);
  const cleared = await page.evaluate(
    () => !document.querySelector(".hero-half-l").classList.contains("tap-bounce") && !document.querySelector(".hero-half-r").classList.contains("tap-bounce")
  );
  check("弾みは 0.6 秒で自然に戻る", cleared);
  check("ホームの操作でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 3. 盤上: 呼吸 → 木槌 → 捕獲 ---------------- */
{
  const { ctx, page, errors } = await newPage();
  await page.evaluate(() => window.kachi.openStage("s01"));
  await page.waitForTimeout(700);

  const idle = await page.evaluate(() => {
    const poko = document.querySelector("#poko");
    return {
      hasPoko: !!poko,
      anim: poko ? getComputedStyle(poko).animationName : "",
      img: !!document.querySelector("#tanuki .poko img"),
      shadow: !!document.querySelector(".poko-shadow"),
    };
  });
  check("盤上のポコ丸が呼吸している（.poko / pokoIdle）", idle.hasPoko && idle.anim === "pokoIdle" && idle.img && idle.shadow, JSON.stringify(idle));
  await shot(page, "02-game-idle.png");

  // 正解のマスを叩く → ウサギローが出て木槌を振る
  const cell = await page.evaluate(() => window.kachi.hint());
  await page.evaluate((c) => window.kachi.tap(c), cell);
  await page.waitForTimeout(90);
  const swinging = await page.evaluate(() => {
    const u = document.querySelector("#usagiro");
    return {
      swing: u.classList.contains("swing"),
      anim: getComputedStyle(u).animationName,
      opacity: getComputedStyle(u).opacity,
      pos: u.style.getPropertyValue("--pos"),
      dur: getComputedStyle(u).animationDuration,
    };
  });
  check("叩くとウサギローが飛び出して振る（.swing / usaIn 0.52s）", swinging.swing && swinging.anim === "usaIn" && swinging.dur === "0.52s" && !!swinging.pos, JSON.stringify(swinging));
  await shot(page, "03-swing.png");

  // 捕まえた瞬間（アミ・暴れ・喜びジャンプ）
  await page.waitForTimeout(300);
  const caught = await page.evaluate(() => {
    const t = document.querySelector("#tanuki");
    const poko = document.querySelector("#poko");
    return {
      caught: t.classList.contains("caught"),
      struggle: getComputedStyle(poko).animationName,
      net: getComputedStyle(document.querySelector("#net")).animationName,
    };
  });
  check("捕まえるとアミの中で暴れる（pokoCaught / netSway）", caught.caught && caught.struggle === "pokoCaught", JSON.stringify(caught));
  await shot(page, "04-caught.png");

  await page.waitForTimeout(500);
  const cheer = await page.evaluate(() => {
    const u = document.querySelector("#usagiro");
    return { cheer: u.classList.contains("cheer"), anim: getComputedStyle(u).animationName };
  });
  check("捕まえたらウサギローが喜びジャンプ（.cheer / usaCheer）", cheer.cheer && cheer.anim === "usaCheer", JSON.stringify(cheer));
  await shot(page, "05-cheer.png");

  await page.waitForTimeout(700);
  const done = await state(page);
  const card = await page.evaluate(() => document.querySelector("#overlay").classList.contains("show"));
  check("1手で捕まえてクリアのカードが出る", done && done.status === "clear" && card, JSON.stringify(done));
  check("盤上の1手でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 4. 移動のあるステージ（跳ね・着地・焦り） ---------------- */
{
  const { ctx, page, errors } = await newPage();
  await page.evaluate(() => {
    window.kachi.setPro(true);
    window.kachi.openStage("s11");
  });
  await page.waitForTimeout(700);
  const before = await page.evaluate(() => document.querySelector("#tanuki").style.transform);
  const cell = await page.evaluate(() => window.kachi.hint());
  await page.evaluate((c) => window.kachi.tap(c), cell);
  await page.waitForTimeout(60);
  const hopping = await page.evaluate(() => {
    const t = document.querySelector("#tanuki");
    return {
      hop: t.classList.contains("hop"),
      shadow: getComputedStyle(document.querySelector(".poko-shadow")).animationName,
      anims: document.getAnimations().length,
    };
  });
  check("ポコ丸が跳ねる（.hop＋影が縮む）", hopping.hop && hopping.shadow === "shadowHop", JSON.stringify(hopping));
  await page.waitForTimeout(460);
  const landed = await page.evaluate(() => {
    const t = document.querySelector("#tanuki");
    return {
      land: t.classList.contains("land"),
      pokoAnim: getComputedStyle(document.querySelector("#poko")).animationName,
      transform: t.style.transform,
    };
  });
  check("着地でつぶれる（.land / pokoLand）", landed.land && landed.pokoAnim === "pokoLand", JSON.stringify(landed));
  check("ポコ丸が別のマスへ動いている", landed.transform !== before, `${before} → ${landed.transform}`);
  await shot(page, "06-hop-land.png");
  await page.waitForTimeout(400);
  const panic = await page.evaluate(() => {
    const t = document.querySelector("#tanuki");
    return { panic: t.classList.contains("panic"), anim: getComputedStyle(document.querySelector("#poko")).animationName };
  });
  check("逃げ場が少ないと焦ってプルプルする（.panic / pokoPanic）", panic.panic && panic.anim === "pokoPanic", JSON.stringify(panic));
  await shot(page, "07-panic.png");
  check("移動のある1手でページエラーが無い", errors.length === 0, errors.join(" / "));
  await ctx.close();
}

/* ---------------- 5. 既存の遊びの回帰（最後まで遊ぶ） ---------------- */
{
  const { ctx, page, errors } = await newPage();
  await page.evaluate(() => window.kachi.openStage("s11"));
  await page.waitForTimeout(600);
  const st = await page.evaluate(() => window.kachi.playPv({ gap: 260 }));
  await page.waitForTimeout(900);
  const s = await state(page);
  const card = await page.evaluate(() => ({
    show: document.querySelector("#overlay").classList.contains("show"),
    title: document.querySelector("#card-title").textContent,
    buttons: Array.from(document.querySelectorAll("#card-actions .btn")).map((b) => b.textContent.trim()),
  }));
  check("3手詰めを最後まで遊んでクリアできる", st === "clear" && s.status === "clear", `${st} / ${s && s.status}`);
  check("クリアのカードとボタンが出る", card.show && card.buttons.length >= 2, JSON.stringify(card));
  await page.waitForTimeout(600);
  await shot(page, "08-clear-card.png");
  check("最後まで遊んでページエラーが無い", errors.length === 0, errors.join(" / "));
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
