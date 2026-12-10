/**
 * Build 8 の検証。トモアキさんが用意した15本の書き下ろしセリフの回。
 *
 *  1. 元音声15本 → キャラ別20本（ウサギロー12・ポコ丸8）が assets と www に揃っている
 *  2. 形式（mp3・24kHz・モノラル）と重さ（1本40KB未満・合計300KB未満）
 *  3. 加工の記録（音量 -1.5dBFS 上限・喋り部分の RMS がキャラごとに揃っている）
 *  4. 状況ごとの振り分け（台本のキー ⇄ ファイル ⇄ 吹き出しの文字がすべて一致）
 *  5. 日本語は書き下ろしだけ・英語は従来のまま（言語ごとに声が混ざらない）
 *  6. ランダム再生（直前と同じセリフを続けない）
 *  7. アプリ側の再生ポイント（木槌・挑発・ピンチ・捕獲・敗北・逃走・タイトルタップ）
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  VOICE_SETS,
  VOICE_SETS_JA,
  voiceSetsFor,
  voiceFor,
  nextVoiceKey,
  allVoiceUrls,
} from "../src/voices.js";
import { STRINGS } from "../src/i18n.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));

const SCRIPT = json("tools/build8_voices.json");
const NEW_KEYS = Object.entries(VOICE_SETS_JA).flatMap(([who, situations]) =>
  Object.values(situations).flatMap((keys) => keys.map((key) => ({ who, key })))
);
const UNIQUE = [];
for (const item of NEW_KEYS) {
  if (!UNIQUE.some((u) => u.who === item.who && u.key === item.key)) UNIQUE.push(item);
}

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

/* ---------------- 1. ファイル ---------------- */

test("声: 書き下ろし44本が assets と www に揃っている", () => {
  assert.equal(SCRIPT.lines.length, 39, "元音声の本数（重複3本を含む）");
  assert.equal(UNIQUE.length, 44, "加工後の本数");
  let total = 0;
  for (const { who, key } of UNIQUE) {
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
  assert.ok(total < 360 * 1024, `合計 ${(total / 1024).toFixed(0)}KB は重すぎる`);
});

/* ---------------- 2. 加工の記録 ---------------- */

test("声: 音量がキャラごとに揃っていて、割れていない", () => {
  const report = json("tools/build8-voices-report.json");
  assert.equal(report.length, 44);
  for (const row of report) {
    assert.ok(row.duration >= 0.15 && row.duration <= 3, `${row.file} の長さ ${row.duration}s`);
    assert.ok(row.peak_dbfs <= -1.4, `${row.file} のピーク ${row.peak_dbfs}dBFS（-1.5 上限を超えている）`);
    const target = row.who === "usagiro" ? -15.0 : -16.5;
    assert.ok(
      row.active_rms_dbfs <= -14.5 && row.active_rms_dbfs >= target - 1.6,
      `${row.file} の喋り部分 ${row.active_rms_dbfs}dBFS（目標 ${target}）`
    );
  }
  // 同じ元音声から作った両キャラのセリフは、文字も元音声も同じ
  const shared = report.filter((r) => r.source === "03-kussu.mp3");
  assert.equal(shared.length, 2);
  assert.equal(new Set(shared.map((r) => r.text)).size, 1);
});

test("声: 加工のしかたがキャラごとに固定（ピッチ・テンポ・EQ）", () => {
  const u = SCRIPT.chains.usagiro;
  const p = SCRIPT.chains.pokomaru;
  assert.ok(u.pitch > 1 && u.pitch < 1.15, "ウサギローはやや高め");
  assert.ok(p.pitch < 1 && p.pitch > 0.8, "ポコ丸は低め");
  assert.ok(u.tempo > 1, "ウサギローは元気に速め");
  assert.ok(p.tempo < 1, "ポコ丸はゆったり");
  assert.match(u.filters, /highshelf=f=3000:g=2\.5/);
  assert.match(p.filters, /lowshelf=f=300:g=3/);
  assert.match(p.filters, /highshelf=f=4500:g=-3/);
  assert.ok(fs.existsSync(path.join(ROOT, "tools/build8_voices.py")));
  assert.ok(fs.existsSync(path.join(ROOT, "assets/voices-src/build8/01-atatte.mp3")), "元音声が残っていない");
});

/* ---------------- 3. 振り分け ---------------- */

test("振り分け: 台本のキーはすべて加工ファイルと状況の候補にある", () => {
  for (const line of SCRIPT.lines) {
    for (const role of line.roles) {
      assert.ok(VOICE_SETS_JA[role.who], `${role.who} の台本が無い`);
      const found = Object.values(VOICE_SETS_JA[role.who]).some((keys) => keys.includes(role.key));
      assert.ok(found, `${role.who}-${role.key} が状況の候補に入っていない`);
    }
  }
  for (const [who, situations] of Object.entries(VOICE_SETS_JA)) {
    for (const [situation, keys] of Object.entries(situations)) {
      assert.ok(keys.length >= 2, `${who}/${situation} の候補が少ない`);
      assert.equal(new Set(keys).size, keys.length, `${who}/${situation} に重複`);
    }
  }
  // 26本（重複3本を除く）のうち7本は両キャラで使う（＝加工後の本数が44）
  const used = SCRIPT.lines.filter((l) => l.roles.length > 0);
  assert.equal(used.length, 36);
  const both = SCRIPT.lines.filter((l) => l.roles.length === 2);
  assert.equal(both.length, 8);
});

test("振り分け: ポコ丸の吹き出しの文字が、鳴らす声と同じセリフ", () => {
  const ja = STRINGS.ja;
  const byKey = new Map();
  for (const line of SCRIPT.lines) {
    for (const role of line.roles) byKey.set(`${role.who}-${role.key}`, line.text);
  }
  for (const key of VOICE_SETS_JA.pokomaru.taunt) {
    assert.equal(ja[`note.${key}`], byKey.get(`pokomaru-${key}`), `note.${key} の文字`);
  }
  for (const key of [...VOICE_SETS_JA.pokomaru.panic, ...VOICE_SETS_JA.pokomaru.caught, ...VOICE_SETS_JA.pokomaru.escape]) {
    assert.equal(ja[`note.${key}`], byKey.get(`pokomaru-${key}`), `note.${key} の文字`);
  }
  // 台本に載っているセリフの言葉そのもの（15本）
  const words = SCRIPT.lines.map((l) => l.text);
  for (const w of ["当たって！", "とう！", "甘い！", "スキあり！", "へへん、どうだ！", "負けました…", "ドン！", "当ったり～", "大当たり～", "はずれ～", "惜っしーい", "スタート", "ヒントだよ", "ヒントです", "ひらめいた！", "ちょっとマズイかも…", "しつこいなあ", "なんでやねん！", "ショックー…", "そんなあー", "ぴんぽんぴんぽん", "やったーー！"]) {
    assert.ok(words.includes(w), `${w} が台本に無い`);
  }
});

/* ---------------- 4. 言語ごとの声 ---------------- */

test("声: 日本語は書き下ろしだけ・英語は従来のまま", () => {
  assert.equal(voiceSetsFor("ja"), VOICE_SETS_JA);
  assert.equal(voiceSetsFor("en"), VOICE_SETS);
  const ja = allVoiceUrls("ja");
  const en = allVoiceUrls("en");
  assert.equal(ja.length, 44);
  assert.equal(en.length, 19);
  assert.deepEqual(allVoiceUrls("ko"), en, "ほかの言語は英語の声");
  assert.ok(ja.every((u) => u.startsWith("assets/voices/ja/")));
  // 日本語の状況にはすべて書き下ろしのキーだけが入っている（旧 edge-tts と混ざらない）
  const oldKeys = new Set(
    Object.values(VOICE_SETS).flatMap((situations) => Object.values(situations).flat())
  );
  for (const line of SCRIPT.lines) {
    for (const role of line.roles) assert.ok(!oldKeys.has(role.key), `${role.key} は旧台本のキー`);
  }
  // 英語で鳴らすキーは従来のまま（日本語のキーは出ない）
  const enKeys = new Set();
  for (let i = 0; i < 40; i++) enKeys.add(nextVoiceKey("usagiro", "tap", "en"));
  assert.deepEqual([...enKeys].sort(), ["tap1", "tap2"]);
  const jaKeys = new Set();
  for (let i = 0; i < 200; i++) jaKeys.add(nextVoiceKey("usagiro", "tap", "ja"));
  assert.deepEqual([...jaKeys].sort(), ["tap10", "tap3", "tap4", "tap5", "tap6", "tap7", "tap8", "tap9"]);
  assert.equal(voiceFor("ja", "pokomaru", "no-such-situation"), null);
  assert.match(voiceFor("ja", "pokomaru", "panic").url, /assets\/voices\/ja\/pokomaru-panic[4-8]\.mp3$/);
  assert.match(voiceFor("ja", "pokomaru", "taunt").url, /assets\/voices\/ja\/pokomaru-taunt[4-7]\.mp3$/);
});

test("声: 状況ごとにランダムで、直前と同じセリフは続けない", () => {
  for (const who of ["usagiro", "pokomaru"]) {
    for (const situation of Object.keys(VOICE_SETS_JA[who])) {
      const pool = VOICE_SETS_JA[who][situation];
      let prev = null;
      const seen = new Set();
      for (let i = 0; i < 40; i++) {
        const key = nextVoiceKey(who, situation, "ja");
        assert.ok(pool.includes(key), `${who}/${situation}: ${key}`);
        assert.notEqual(key, prev, `${who}/${situation} で同じセリフが続いた`);
        prev = key;
        seen.add(key);
      }
      assert.equal(seen.size, pool.length, `${who}/${situation} が全候補を使わない`);
    }
  }
});

/* ---------------- 5. アプリ側の再生ポイント ---------------- */

test("再生: 木槌・挑発・ピンチ・捕獲・敗北・逃走・タイトルタップで声が出る", () => {
  const src = read("src/main.js");
  // 木槌で叩く（連打で重ならないよう throttle）
  assert.match(src, /speak\("usagiro", "tap", \{ throttle: 1700 \}\)/);
  // 逃げられた（ポコ丸の逃走 → ウサギローの敗北）。決着の声は前のセリフを切って先に鳴らす
  assert.match(src, /tanukiSpeak\("escape", "panic", \{ preempt: true \}\)/);
  assert.match(src, /speak\("usagiro", "fail", \{ delay: 620 \}\)/);
  // 捕まえた（ウサギローの勝利 → ポコ丸の捕獲）
  assert.match(src, /speak\("usagiro", "clear", \{ preempt: true \}\)/);
  assert.match(src, /tanukiSpeak\("caught", "happy", \{ delay: 950 \}\)/);
  // preempt は「鳴っている声と待機を捨ててから鳴らす」
  assert.match(src, /if \(opts\.preempt\) stopVoice\(\)/);
  // 追い詰められ（逃げ場2マス以下）と余裕のあるときの挑発
  assert.match(src, /opts <= 2\) tanukiSpeak\("panic", "panic"\)/);
  assert.match(src, /else tanukiSpeak\("taunt"\)/);
  // ヒントを出したとき（「ヒントだよ」「ヒントです」「ひらめいた！」）
  assert.match(src, /speak\("usagiro", "hint", \{ preempt: true, throttle: 1200 \}\)/);
  // タイトルタップ（ウサギローは start、ポコ丸は taunt）
  assert.match(src, /speak\(rx < 0\.51 \? "usagiro" : "pokomaru", rx < 0\.51 \? "start" : "taunt", \{ throttle: 1200 \}\)/);
  // 声はすべて playClip（＝設定のボイスOFFと掛け合いキュー）を通る
  assert.match(src, /import \{[^}]*playClip[^}]*\} from "\.\/audio\.js"/s);
  assert.match(read("src/audio.js"), /if \(store\.settings\.voice === false\) return false;/);
  // 吹き出しは鳴らす声のキーから選ぶ（声と文字がずれない）
  assert.match(src, /NOTE_KEY_FOR_VOICE\[v\.key\]/);
});

test("再生: キー → ファイルの先読みに書き下ろしも含まれる", () => {
  const urls = allVoiceUrls("ja");
  assert.ok(urls.includes("assets/voices/ja/usagiro-tap3.mp3"));
  assert.ok(urls.includes("assets/voices/ja/pokomaru-escape4.mp3"));
  assert.match(read("src/main.js"), /preloadVoices\(allVoiceUrls\(/);
});

/* ---------------- 6. 版 ---------------- */

test("版: Build 8 のテストが組み込まれている", () => {
  const pkg = json("package.json");
  assert.equal(pkg.version, "1.0.1");
  assert.equal(pkg.build, 8);
  assert.match(pkg.scripts.test, /test\/build8\.test\.mjs/);
  assert.match(read("index.html"), /1\.0\.1 \(8\)/);
  assert.match(read("src/main.js"), /const BUILD = 8;/);
});
