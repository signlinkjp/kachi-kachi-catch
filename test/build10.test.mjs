/**
 * Build 10 の検証。トモアキさんの指示（#63337「昨日zipにまとめてくれたセリフ全て同じ声質になるよう
 * 振り分け、状況に合わせてランダムで発動するようにしてください」）の回。
 *
 *  1. 台本（tools/voices.json）の日本語62本（1.0.0 の19本＋書き下ろし43本）が assets と www に揃っている
 *  2. 形式（mp3・24kHz・モノラル）と重さ（1本40KB未満・合計400KB未満）
 *  3. 声質: 全62本が 1.0.0 とまったく同じ edge-tts の設定（キャラごとに同一の voice/pitch/rate）
 *  4. 1.0.0 の19本は、配信中の音と突き合わせて同じ声（相関・長さ・F0・重心）
 *  5. 場面ごとの振り分け（台本の situations ⇄ src/voices.js が一致・全62本がどこかで鳴る）
 *  6. 吹き出しの文字が、鳴らす声と同じセリフ（12言語そろっている）
 *  7. 状況ごとにランダムで、直前と同じセリフは続けない
 *  8. 英語は従来のまま（同じ設定で作り直せることを確認済み）
 *  9. 版（Build 11 で 1.0.2 (11)・実装はそのまま）
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { VOICE_SETS_JA, voiceSetsFor, voiceFor, nextVoiceKey, allVoiceUrls } from "../src/voices.js";
import { STRINGS } from "../src/i18n.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));

const SCRIPT = json("tools/voices.json");
const REPORT = json("tools/build10-voices-report.json");
const MAIN = read("src/main.js");
const LANGS = ["ja", "en", "zh-Hans", "zh-Hant", "ko", "es", "fr", "de", "pt", "it", "hi", "id"];
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** 台本（tools/voices.json）の全キー */
const ALL_KEYS = ["usagiro", "pokomaru"].flatMap((who) =>
  Object.keys(SCRIPT.lines.ja[who]).map((key) => ({ who, key, text: SCRIPT.lines.ja[who][key] }))
);

/** mp3 の最初のフレームヘッダから、形式（MPEG2 Layer III / 24kHz / モノラル）を読む */
function mp3Info(buf) {
  let i = 0;
  if (buf.subarray(0, 3).toString("latin1") === "ID3") {
    const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    i = 10 + size;
  }
  for (; i < buf.length - 4; i++) {
    if (buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0) break;
  }
  const b1 = buf[i + 1];
  const b2 = buf[i + 2];
  const b3 = buf[i + 3];
  const versionBits = (b1 >> 3) & 3; // 3=MPEG1, 2=MPEG2, 0=MPEG2.5
  const layerBits = (b1 >> 1) & 3; // 1=Layer III
  const srIdx = (b2 >> 2) & 3;
  const rate = versionBits === 3 ? [44100, 48000, 32000] : versionBits === 2 ? [22050, 24000, 16000] : [11025, 12000, 8000];
  return { versionBits, layerBits, sampleRate: rate[srIdx], mono: ((b3 >> 6) & 3) === 3 };
}

/* ---------------- 1. 台本とファイル ---------------- */

test("台本: 日本語は62本（1.0.0 の19本＋書き下ろし43本）", () => {
  assert.equal(Object.keys(SCRIPT.lines.ja.usagiro).length, 39);
  assert.equal(Object.keys(SCRIPT.lines.ja.pokomaru).length, 23);
  assert.equal(ALL_KEYS.length, 62);
  assert.equal(new Set(ALL_KEYS.map((l) => `${l.who}-${l.key}`)).size, 62, "キーが重複している");
  // 1.0.0 のセリフ（19本）がそのまま残っている
  assert.deepEqual(SCRIPT.reference_1_0_0.usagiro.keys, ["start1", "start2", "tap1", "tap2", "clear1", "clear2", "fail1", "fail2"]);
  assert.equal(SCRIPT.reference_1_0_0.pokomaru.keys.length, 11);
});

test("音声: 62本が assets と www に揃っていて、mp3（24kHz・モノラル）", () => {
  let total = 0;
  for (const { who, key } of ALL_KEYS) {
    for (const base of [ROOT, path.join(ROOT, "www")]) {
      const file = path.join(base, "assets", "voices", "ja", `${who}-${key}.mp3`);
      assert.ok(fs.existsSync(file), `無い: ${path.relative(ROOT, file)}`);
      const buf = fs.readFileSync(file);
      assert.ok(buf.length > 1200, `${who}-${key} が小さすぎる`);
      assert.ok(buf.length < 40 * 1024, `${who}-${key} が大きすぎる`);
      const info = mp3Info(buf);
      assert.equal(info.versionBits, 2, `${who}-${key} が MPEG2 ではない`);
      assert.equal(info.layerBits, 1, `${who}-${key} が Layer III ではない`);
      assert.equal(info.sampleRate, 24000, `${who}-${key} のサンプルレート`);
      assert.equal(info.mono, true, `${who}-${key} がモノラルではない`);
      if (base === ROOT) total += buf.length;
    }
  }
  assert.ok(total < 400 * 1024, `合計 ${(total / 1024).toFixed(0)}KB は重すぎる`);
  // 台本に無い古い声は残っていない（Build 8/9 の加工前のものは assets/voices-src にだけ残す）
  const files = fs.readdirSync(path.join(ROOT, "assets/voices/ja")).filter((f) => f.endsWith(".mp3"));
  assert.equal(files.length, 62, `ja のファイルが ${files.length} 本ある`);
});

/* ---------------- 2. 同じ声質（1.0.0 と同じ設定） ---------------- */

test("声質: 62本すべてが 1.0.0 と同じ edge-tts の設定（キャラごとに同じ声）", () => {
  const v = SCRIPT.voices.ja;
  assert.deepEqual(v.usagiro, { voice: "ja-JP-NanamiNeural", pitch: "+30Hz", rate: "+12%" });
  assert.deepEqual(v.pokomaru, { voice: "ja-JP-KeitaNeural", pitch: "+8Hz", rate: "+8%" });
  // 1本ごとに声・ピッチ・速度が違う、ということが無い（Build 8/9 の加工のやり方に戻っていない）
  assert.equal(REPORT.lines.length, 62);
  for (const row of REPORT.lines) {
    const cfg = v[row.who];
    assert.equal(row.voice, cfg.voice, `${row.file} の声が違う`);
    assert.equal(row.pitch, cfg.pitch, `${row.file} のピッチが違う`);
    assert.equal(row.rate, cfg.rate, `${row.file} の速度が違う`);
  }
  assert.equal(new Set(REPORT.lines.map((r) => r.voice)).size, 2, "声はキャラごとに1つずつ");
  // 生成の道も1本（edge-tts。ffmpeg のピッチ加工は使わない）
  assert.match(read("tools/gen_voices.py"), /edge_tts\.Communicate/);
  const b10 = read("tools/build10_voices.py");
  assert.match(b10, /import gen_voices/);
  assert.match(b10, /gen_voices\.synth/);
  assert.ok(!/rubberband/.test(b10), "ビルド10でピッチ加工をしていない");
  assert.match(read("tools/build9_voices.py"), /Build 10/, "Build 9 のスクリプトに履歴の注記");
});

test("声質: 1.0.0 の19本は、配信中の音と同じ声で作り直せている（実測）", () => {
  const cmp = REPORT.reference_compare;
  assert.equal(cmp.length, 19, "1.0.0 の19本と突き合わせている");
  for (const c of cmp) {
    assert.ok(c.corr_vs_1_0_0 >= 0.99, `${c.file} の相関 ${c.corr_vs_1_0_0}`);
    assert.ok(Math.abs(c.duration_delta_s) <= 0.02, `${c.file} の長さの差 ${c.duration_delta_s}s`);
    assert.ok(Math.abs(c.f0_delta_hz) <= 12, `${c.file} の高さの差 ${c.f0_delta_hz}Hz`);
  }
  // キャラごとの高さの中央値が、配信中 1.0.0 の実測とほぼ同じ
  for (const who of ["usagiro", "pokomaru"]) {
    const ref = SCRIPT.reference_1_0_0[who];
    const rows = REPORT.lines.filter((r) => r.who === who && ref.keys.includes(r.key));
    const med = median(rows.map((r) => r.f0_hz));
    assert.ok(Math.abs(med - ref.f0_hz) / ref.f0_hz <= 0.06, `${who} の F0 中央値 ${med}Hz / 1.0.0 ${ref.f0_hz}Hz`);
    const bright = median(rows.map((r) => r.centroid_hz));
    assert.ok(Math.abs(bright - ref.centroid_hz) / ref.centroid_hz <= 0.2, `${who} の重心 ${bright}Hz / 1.0.0 ${ref.centroid_hz}Hz`);
  }
});

test("音声: 長さ・音量・ピークが破綻していない", () => {
  for (const row of REPORT.lines) {
    assert.ok(row.duration >= 0.15 && row.duration <= 3, `${row.file} の長さ ${row.duration}s`);
    assert.ok(row.peak_dbfs <= -1.0, `${row.file} のピーク ${row.peak_dbfs}dBFS`);
    assert.equal(row.clipped_samples, 0, `${row.file} が割れている`);
    assert.ok(row.kb <= 40, `${row.file} が重い ${row.kb}KB`);
  }
  const longest = Math.max(...REPORT.lines.map((r) => r.duration));
  assert.ok(longest <= 2, `最長 ${longest}s は長すぎる`);
});

/* ---------------- 3. 場面ごとの振り分け ---------------- */

test("振り分け: src/voices.js の場面分けが台本（voices.json）と完全に一致", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(VOICE_SETS_JA)), SCRIPT.situations.ja);
  // 62本すべてが、どこかの場面の候補に入っている
  const used = new Set();
  for (const [who, situations] of Object.entries(VOICE_SETS_JA)) {
    for (const keys of Object.values(situations)) for (const k of keys) used.add(`${who}-${k}`);
  }
  for (const { who, key } of ALL_KEYS) assert.ok(used.has(`${who}-${key}`), `${who}-${key} がどこでも鳴らない`);
  // 場面ごとに候補は2本以上・重複なし（1本だけだと「ランダム」にならない）
  for (const [who, situations] of Object.entries(VOICE_SETS_JA)) {
    for (const [situation, keys] of Object.entries(situations)) {
      assert.ok(keys.length >= 2, `${who}/${situation} の候補が少ない`);
      assert.equal(new Set(keys).size, keys.length, `${who}/${situation} に重複`);
      for (const k of keys) assert.ok(SCRIPT.lines.ja[who][k], `${who}/${situation} の ${k} が台本に無い`);
    }
  }
});

test("振り分け: 開始・タップ・正解・失敗・ヒント・挑発・ピンチ・捕獲・逃走に散らばっている", () => {
  const counts = Object.fromEntries(
    Object.entries(VOICE_SETS_JA).map(([who, s]) => [who, Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.length]))])
  );
  assert.deepEqual(counts.usagiro, { start: 8, tap: 10, hint: 3, clear: 8, fail: 10 });
  assert.deepEqual(counts.pokomaru, { start: 3, taunt: 7, panic: 6, caught: 4, escape: 4 });
  // 1.0.0 と書き下ろしが、同じ場面で混ざって候補になっている
  assert.ok(VOICE_SETS_JA.usagiro.start.includes("start1") && VOICE_SETS_JA.usagiro.start.includes("start3"));
  assert.ok(VOICE_SETS_JA.pokomaru.panic.includes("panic1") && VOICE_SETS_JA.pokomaru.panic.includes("b9panic1"));
  assert.ok(VOICE_SETS_JA.pokomaru.caught.includes("caught1") && VOICE_SETS_JA.pokomaru.caught.includes("b9caught1"));
});

/* ---------------- 4. 吹き出しの文字 ---------------- */

test("吹き出し: ポコ丸の全23本に、声と同じセリフの吹き出しがある（12言語）", () => {
  const start = MAIN.indexOf("const NOTE_KEY_FOR_VOICE = {");
  const block = MAIN.slice(start, MAIN.indexOf("};", start));
  const map = {};
  for (const m of block.matchAll(/([A-Za-z0-9]+):\s*"(note\.[A-Za-z0-9]+)"/g)) map[m[1]] = m[2];
  for (const key of Object.keys(SCRIPT.lines.ja.pokomaru)) {
    const noteKey = map[key];
    assert.ok(noteKey, `${key} の吹き出しが無い`);
    assert.equal(STRINGS.ja[noteKey], SCRIPT.lines.ja.pokomaru[key], `ja: ${noteKey} の文字が声と違う`);
    for (const code of LANGS) {
      const value = STRINGS[code][noteKey];
      assert.ok(value && value.trim().length > 0, `${code}: ${noteKey} が空`);
    }
  }
  // ウサギローの声は吹き出しを出さない（ポコ丸のセリフだけ）
  const usa = MAIN.slice(MAIN.indexOf("function speak("), MAIN.indexOf("function speak(") + 900);
  assert.ok(!/setNote\(/.test(usa), "ウサギローの声で吹き出しを出している");
});

/* ---------------- 5. ランダム再生 ---------------- */

test("再生: 状況ごとにランダムで、直前と同じセリフは続けない（全62本が使われる）", () => {
  const visited = new Set();
  for (const [who, situations] of Object.entries(VOICE_SETS_JA)) {
    for (const [situation, pool] of Object.entries(situations)) {
      let prev = null;
      const seen = new Set();
      for (let i = 0; i < 300; i++) {
        const key = nextVoiceKey(who, situation, "ja");
        assert.ok(pool.includes(key), `${who}/${situation}: ${key}`);
        assert.notEqual(key, prev, `${who}/${situation} で同じセリフが続いた`);
        prev = key;
        seen.add(key);
      }
      assert.equal(seen.size, pool.length, `${who}/${situation} が全候補を使わない`);
      for (const k of seen) visited.add(`${who}-${k}`);
    }
  }
  assert.equal(visited.size, 62, `鳴るセリフが ${visited.size} 本しかない`);
  // 場面に合った声（キー）が返る
  assert.match(voiceFor("ja", "usagiro", "hint").url, /assets\/voices\/ja\/usagiro-hint[1-3]\.mp3$/);
  assert.match(voiceFor("ja", "pokomaru", "escape").url, /assets\/voices\/ja\/pokomaru-(b9)?escape[12]\.mp3$/);
  assert.equal(voiceFor("ja", "pokomaru", "no-such-situation"), null);
});

/* ---------------- 6. 英語 ---------------- */

test("英語: 1.0.0 の19本はそのまま、Build 11 で日本語と同じ62本になった", () => {
  // Build 11: 場面の振り分けは日本語と同一（英語も start8・tap10・hint3・clear8・fail10 …）
  assert.deepEqual(voiceSetsFor("en"), VOICE_SETS_JA);
  assert.equal(voiceSetsFor("en").usagiro.tap.length, 10);
  const en = allVoiceUrls("en");
  assert.equal(en.length, 62);
  assert.ok(en.every((u) => u.startsWith("assets/voices/en/")));
  // Build 10 のときに、英語19本は同じ設定で作り直せること（実測）を確かめている
  assert.equal(REPORT.en_check.files, 19, "英語19本を突き合わせている");
  assert.ok(REPORT.en_check.worst_corr >= 0.98, `英語の最低の相関 ${REPORT.en_check.worst_corr}`);
  // 1.0.0 から鳴っている英語19本のセリフは書き換えていない（Build 11 の増築の土台）
  const EN_1_0_0 = {
    usagiro: {
      start1: "Here we go!",
      start2: "You're not getting away!",
      tap1: "There you are!",
      tap2: "How about this!",
      clear1: "Caught you!",
      clear2: "We did it!",
      fail1: "He got away!",
      fail2: "One more time!",
    },
    pokomaru: {
      taunt0: "Try and catch me!",
      taunt1: "Heh, still not even close!",
      taunt2: "That net won't catch me!",
      taunt3: "This is my safe spot!",
      panic1: "Whoa, that was close!",
      panic2: "Yikes, it's getting cramped!",
      panic3: "Why is there a trap there!",
      caught1: "You got me!",
      caught2: "I surrender!",
      escape1: "Bye-bye!",
      escape2: "I got away!",
    },
  };
  for (const [who, lines] of Object.entries(EN_1_0_0)) {
    for (const [key, text] of Object.entries(lines)) assert.equal(SCRIPT.lines.en[who][key], text, `en/${who}/${key}`);
  }
  // 日本語で鳴らすキーは ja の62本だけ（英語のキーは混ざらない）
  const jaKeys = new Set();
  for (let i = 0; i < 400; i++) jaKeys.add(nextVoiceKey("usagiro", "tap", "ja"));
  assert.deepEqual([...jaKeys].sort(), VOICE_SETS_JA.usagiro.tap.slice().sort());
});

/* ---------------- 7. 生成スクリプト・版 ---------------- */

test("生成: 再生成は tools/build10_voices.py と tools/gen_voices.py（台本は voices.json 1本）", () => {
  const gen = read("tools/gen_voices.py");
  assert.match(gen, /ROOT \/ "tools" \/ "voices\.json"/);
  const b10 = read("tools/build10_voices.py");
  assert.match(b10, /SCRIPT = ROOT \/ "tools" \/ "voices\.json"/);
  assert.match(b10, /REPORT = ROOT \/ "tools" \/ "build10-voices-report\.json"/);
  assert.match(b10, /situations_for/);
  assert.match(read("README.md"), /Build 10/);
});

test("版: 1.0.1 系のまま Build 11 に進んでいる", () => {
  // Build 10 の実装はそのまま残し、版だけ Build 11（TestFlight 配信）へ進めた
  const pkg = json("package.json");
  assert.equal(pkg.version, "1.0.4");
  assert.ok(pkg.build >= 11);
  assert.match(pkg.scripts.test, /test\/build10\.test\.mjs/);
  assert.ok(read("index.html").includes(`1.0.4 (${pkg.build})`));
  assert.ok(read("src/main.js").includes(`const BUILD = ${pkg.build};`));
  assert.equal(read("www/src/voices.js"), read("src/voices.js"), "www が古い");
  assert.equal(read("www/src/main.js"), read("src/main.js"), "www が古い");
  const pbx = read("ios/App/App.xcodeproj/project.pbxproj");
  const values = [...new Set([...pbx.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((m) => m[1]))];
  assert.deepEqual(values, [String(pkg.build)]);
  assert.match(pbx, /MARKETING_VERSION = 1\.0\.4;/);
  // ワークフローの MARKETING_VERSION はトモアキさんが Safari で貼り替える（テストでは値を固定しない）
  assert.match(read(".github/workflows/ios-testflight-build1.yml"), /MARKETING_VERSION: "/);
});
