/**
 * Build 7 の検証。2D キャラクター（ポコ丸・ウサギロー）の動きを増やした回。
 *
 *  1. 盤上のポコ丸: 待機の呼吸・耳揺れ、跳ね＋着地のつぶれ、焦りのプルプル、捕まったときの暴れ
 *  2. ウサギロー: 飛び出し → 振りかぶり → 木槌ドン → 余韻、捕獲成功の喜びジャンプ
 *  3. ホーム: 2人を別々に（同じ絵を clip-path で切り出し）呼吸させる・タップで弾む
 *  4. 性能の方針: 新しく足したキーフレームは transform と opacity だけ／フィルタ禁止は維持
 *  5. 版: Build 7（package.json / index.html / main.js / iOS / www）
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));

/** その @keyframes の中のプロパティ名をすべて集める */
function keyframeProps(css, name) {
  const start = css.indexOf(`@keyframes ${name}`);
  assert.ok(start >= 0, `@keyframes ${name} が無い`);
  const i = css.indexOf("{", start);
  let depth = 0;
  let end = i;
  for (; end < css.length; end++) {
    if (css[end] === "{") depth++;
    else if (css[end] === "}") {
      depth--;
      if (depth === 0) break;
    }
  }
  const props = new Set();
  const re = /([a-z-]+)\s*:/g;
  let m;
  while ((m = re.exec(css.slice(i + 1, end)))) props.add(m[1]);
  return props;
}

/* ---------------- 1. ポコ丸 ---------------- */

test("ポコ丸: 待機の呼吸と耳揺れ（.poko）がある", () => {
  const css = read("styles.css");
  const html = read("index.html");
  assert.match(html, /id="tanuki"[\s\S]*?class="poko"[\s\S]*?tanuki_token\.png/);
  const poko = css.slice(css.indexOf(".poko {"), css.indexOf("/* 待機:"));
  assert.match(poko, /animation: pokoIdle [\d.]+s ease-in-out infinite/);
  assert.match(poko, /transform-origin: 50% 90%/);
  const kf = css.slice(css.indexOf("@keyframes pokoIdle"), css.indexOf("/* 足元の影"));
  assert.match(kf, /scale\(1\.008, 1\.028\)/); // 呼吸（伸び）
  assert.match(kf, /rotate\(-1\.2deg\)/); // 耳（頭）をかしげる
});

test("ポコ丸: 跳ねるときの影と、着地のつぶれ", () => {
  const css = read("styles.css");
  const src = read("src/main.js");
  // 影は静的な塗り（フィルタを使わない）
  assert.match(css, /\.poko-shadow \{[\s\S]*?radial-gradient/);
  assert.match(css, /\.tanuki\.hop \.poko-shadow \{ animation: shadowHop/);
  assert.match(css, /\.tanuki\.land \.poko \{ animation: pokoLand/);
  // 跳ねた瞬間に .hop、着地で .land を付けて外す
  const hop = src.slice(src.indexOf("function startHop("), src.indexOf("function finishHop()"));
  assert.match(hop, /tanuki\.classList\.add\("hop"\)/);
  assert.match(hop, /tanuki\.classList\.add\("land"\)/);
  assert.match(hop, /tanuki\.classList\.remove\("land"\), 320/);
});

test("ポコ丸: 追い詰められたときの焦り（汗＋プルプル）", () => {
  const css = read("styles.css");
  const src = read("src/main.js");
  assert.match(css, /\.tanuki\.panic \.poko \{ animation: pokoPanic/);
  assert.match(css, /\.tanuki\.panic \.sweat \{ animation: sweatPulse/);
  assert.match(css, /\.tanuki\.sweating \.poko-drop\.d1 \{ animation: sweatFly/);
  // 逃げ場が2マス以下なら長めに焦る／着地で戻す
  assert.match(src, /const escapes = bits\(tanukiOptionsMask\(/);
  assert.match(src, /if \(tanuki && escapes <= 2\) \{[\s\S]{0,120}tanuki\.classList\.add\("panic"\)/);
  assert.match(src, /\}, 1300\);/);
});

test("ポコ丸: 捕まったときはアミの中で暴れる", () => {
  const css = read("styles.css");
  assert.match(css, /\.tanuki\.caught \.poko \{ animation: pokoCaught \.9s/);
  const kf = css.slice(css.indexOf("@keyframes pokoCaught"), css.indexOf("@keyframes netSway"));
  assert.match(kf, /scale\(1\.2, \.8\)/); // つぶれ
  assert.match(kf, /rotate\(-9deg\)/); // ひねり
  assert.match(kf, /rotate\(8deg\)/);
  // アミは弾んでから、ゆらゆら揺れ続ける
  assert.match(css, /\.tanuki\.caught \.net \{ animation: netSway/);
  assert.match(css, /@keyframes netDrop \{[\s\S]*?scale\(1\.14\)/);
});

/* ---------------- 2. ウサギロー ---------------- */

test("ウサギロー: 飛び出し→振りかぶり→ドン→余韻（0.52秒・transform/opacity だけ）", () => {
  const css = read("styles.css");
  const src = read("src/main.js");
  assert.match(css, /\.usagiro\.swing \{ opacity: 1; animation: usaIn \.52s/);
  const kf = css.slice(css.indexOf("@keyframes usaIn"), css.indexOf(".usa-streak {"));
  assert.match(kf, /rotate\(-30deg\)/); // 振りかぶり
  assert.match(kf, /rotate\(20deg\)/); // ドン
  assert.match(kf, /translateY\(-27%\)/);
  assert.match(kf, /translateY\(11%\)/);
  assert.match(kf, /translateY\(-4%\)/); // 余韻のバウンス
  // 木槌の当たる所（バッジの左下）に衝撃波と星
  assert.match(src, /const hitX = x \+ size \* 0\.24;/);
  assert.match(src, /shockwave\(hitX, hitY, c\.s \* 0\.82\)/);
  assert.match(src, /spawnHitStars\(hitX, hitY\)/);
  // ときどき音・バイブを合わせる（290ms）
  assert.match(src, /\}, 290\);/);
});

test("ウサギロー: 捕まえたら喜びジャンプ（星つき）", () => {
  const css = read("styles.css");
  const src = read("src/main.js");
  assert.match(css, /\.usagiro\.cheer \{ opacity: 1; animation: usaCheer 1\.05s/);
  const cheer = css.slice(css.indexOf("@keyframes usaCheer"), css.indexOf(".usa-cheer-star {"));
  assert.match(cheer, /translateY\(-22%\)/); // 1回目
  assert.match(cheer, /translateY\(-13%\)/); // 2回目
  assert.match(css, /\.usagiro\.cheer \.usa-cheer-star \{ animation: cheerStar/);
  assert.match(src, /function usagiroCheer\(/);
  // 捕獲の処理から呼ばれる（振り下ろしの余韻のあと）
  const onCaught = src.slice(src.indexOf("function onCaught("), src.indexOf("/* ---------------- ヒント"));
  assert.match(onCaught, /usagiroCheer\(cellIdx\)/);
  assert.match(onCaught, /spawnStars\(cellIdx\)/);
  assert.match(onCaught, /\}, 470\);/);
});

/* ---------------- 3. ホームの2人 ---------------- */

test("ホーム: 2人を clip-path で切り出して別々に呼吸させる", () => {
  const css = read("styles.css");
  const html = read("index.html");
  // 同じ1枚の絵を2つの層で使う（画像の追加なし）
  const hero = html.slice(html.indexOf('id="hero-stage"'), html.indexOf('class="char-name name-rabbit"'));
  assert.equal((hero.match(/src="assets\/title_hero\.png"/g) || []).length, 2);
  assert.match(hero, /id="hero-rabbit"/);
  assert.match(hero, /id="hero-tanuki"/);
  assert.match(css, /#hero-rabbit \{[\s\S]{0,160}?clip-path: inset\(0 49\.07% 0 0\)/);
  assert.match(css, /#hero-tanuki \{[\s\S]{0,160}?clip-path: inset\(0 0 0 50\.86%\)/);
  assert.match(css, /#hero-rabbit \{[\s\S]{0,200}animation: heroRabbit 4\.6s/);
  assert.match(css, /#hero-tanuki \{[\s\S]{0,200}animation: heroTanuki 5\.2s/);
  // 境目をまたいで横に動かさない（切り分けが崩れないように縦の呼吸だけ）
  for (const name of ["heroRabbit", "heroTanuki"]) {
    const from = css.indexOf(`@keyframes ${name} `);
    const next = css.indexOf("@keyframes ", from + 12);
    const kf = css.slice(from, next > 0 ? next : undefined);
    assert.ok(!/scale\(/.test(kf), `${name} が横にも伸びている`);
    assert.ok(!/rotate\(/.test(kf), `${name} が回っている`);
  }
});

test("ホーム: タップすると2人がその場で弾む", () => {
  const css = read("styles.css");
  const src = read("src/main.js");
  assert.match(css, /\.hero-half-l\.tap-bounce #hero-rabbit \{ animation: heroRabbitTap/);
  assert.match(css, /\.hero-half-r\.tap-bounce #hero-tanuki \{ animation: heroTanukiTap/);
  // 押した x の位置でどちらのキャラかを決める（絵は2層に切ってある）
  assert.match(src, /const heroStage = \$\("#hero-stage"\)/);
  assert.match(src, /rx < 0\.51 \? "\.hero-half-l" : "\.hero-half-r"/);
  // 弾みは transform だけ（画像の差し替え・レイアウト再計算をしない）
  assert.ok(!/heroRabbitTap[\s\S]{0,200}(filter|backdrop)/.test(css));
});

/* ---------------- 4. 性能の方針 ---------------- */

test("性能: Build 7 で足したキーフレームは transform と opacity だけ", () => {
  const css = read("styles.css");
  const names = [
    "pokoIdle",
    "shadowHop",
    "pokoLand",
    "pokoPanic",
    "sweatPulse",
    "sweatFly",
    "pokoCaught",
    "netSway",
    "starPop",
    "starHit",
    "usaIn",
    "streakFlick",
    "usaCheer",
    "cheerStar",
    "heroRabbit",
    "heroTanuki",
    "heroRabbitTap",
    "heroTanukiTap",
    "avBob",
  ];
  for (const name of names) {
    for (const p of keyframeProps(css, name)) {
      assert.ok(p === "transform" || p === "opacity", `${name} が ${p} を動かしている`);
    }
  }
});

test("性能: フィルタ・毎フレームの再測定を持ち込んでいない", () => {
  const css = read("styles.css");
  const src = read("src/main.js");
  // 既存の禁止事項は維持（影は画像と静的な塗りで持つ）
  assert.ok(!/backdrop-filter/.test(css));
  const tokens = css.slice(css.indexOf("/* ポコ丸 */"), css.indexOf("/* ============================ METER"));
  assert.ok(!/filter:/.test(tokens), "動くキャラにフィルタが付いている");
  const hero = css.slice(css.indexOf("/* Build 7: 1枚の絵を左右"), css.indexOf(".paw-trail {"));
  assert.ok(!/filter:/.test(hero), "ホームのキャラにフィルタが付いている");
  // アニメの関数の中では測らない（測るのはレイアウト時だけ）
  const anim = src.slice(src.indexOf("function startHop("), src.indexOf("function spawnConfetti("));
  assert.ok(!/getBoundingClientRect/.test(anim.replace(/el\.getBoundingClientRect\(\)\.width \|\| 40/g, "")), "アニメの中で毎回測っている");
});

/* ---------------- 5. 版 ---------------- */

test("版: 版番号が package.json / index.html / main.js / iOS / www で揃っている", () => {
  const pkg = json("package.json");
  const build = pkg.build;
  assert.equal(pkg.version, "1.0.1");
  assert.ok(Number.isInteger(build) && build >= 7, `build ${build}`);
  assert.match(pkg.description, new RegExp(`Build ${build}`));
  assert.match(read("index.html"), new RegExp(`1\\.0\\.1 \\(${build}\\)`));
  assert.match(read("src/main.js"), new RegExp(`const BUILD = ${build};`));
  const pbx = read("ios/App/App.xcodeproj/project.pbxproj");
  const values = [...new Set([...pbx.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((m) => m[1]))];
  assert.deepEqual(values, [String(build)]);
  // www（配布物）にも同じ版が入っている
  assert.match(read("www/src/main.js"), new RegExp(`const BUILD = ${build};`));
  assert.match(read("www/styles.css"), /@keyframes pokoIdle/);
  assert.match(read("www/index.html"), /id="hero-tanuki"/);
});

test("版: Build 7 のテストと E2E が組み込まれている", () => {
  const pkg = json("package.json");
  assert.match(pkg.scripts.test, /test\/build7\.test\.mjs/);
  assert.match(pkg.scripts["test:e2e"], /^(node tools\/e2e-build8\.mjs && )?node tools\/e2e-build7\.mjs &&/);
  assert.ok(fs.existsSync(path.join(ROOT, "tools/e2e-build7.mjs")));
});
