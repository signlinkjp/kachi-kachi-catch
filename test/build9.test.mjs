/**
 * Build 9 の検証。実機フィードバック（#62499）と新しいポコ丸の男性音声（#62573）の回。
 *
 *  1. 台本（tools/build9_voices.json）と、加工後の声43本（ウサギロー31・ポコ丸12）が一致している
 *  2. 形式（mp3・24kHz・モノラル）と重さ（1本40KB未満・合計360KB未満）
 *  3. 加工の記録（音量 -1.5dBFS 上限・喋り部分の RMS・クリッピングゼロ）
 *  4. 1.0.0（配信中）の声と同じ高さ・明るさに寄っている（実測F0・スペクトル重心）
 *  5. ピッチ・テンポがキャラごとに決まっていて、1本ごとに高さをそろえている
 *  6. 状況ごとの振り分け（台本のキー ⇄ ファイル ⇄ 吹き出しの文字がすべて一致・12言語）
 *  7. 再生ポイント（タップ即応・決着の割り込み・吹き出しは鳴り始めに合わせる）
 *  8. 版（1.0.2 (9)）
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { VOICE_SETS, VOICE_SETS_JA, voiceSetsFor, voiceFor, nextVoiceKey, allVoiceUrls } from "../src/voices.js";
import { STRINGS } from "../src/i18n.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));

const SCRIPT = json("tools/build9_voices.json");
const REPORT = json("tools/build9-voices-report.json");
const LANGS = ["ja", "en", "zh-Hans", "zh-Hant", "ko", "es", "fr", "de", "pt", "it", "hi", "id"];
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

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

test("声: 台本の43本（ウサギロー31・ポコ丸12）が assets と www に揃っている", () => {
  assert.equal(SCRIPT.usagiro.lines.length, 31);
  assert.equal(SCRIPT.pokomaru.lines.length, 12);
  let total = 0;
  for (const who of ["usagiro", "pokomaru"]) {
    for (const line of SCRIPT[who].lines) {
      for (const base of [ROOT, path.join(ROOT, "www")]) {
        const file = path.join(base, "assets", "voices", "ja", `${who}-${line.key}.mp3`);
        assert.ok(fs.existsSync(file), `無い: ${path.relative(ROOT, file)}`);
        const buf = fs.readFileSync(file);
        assert.ok(buf.length > 1200, `${who}-${line.key} が小さすぎる`);
        assert.ok(buf.length < 40 * 1024, `${who}-${line.key} が大きすぎる`);
        const info = mp3Info(buf);
        assert.equal(info.versionBits, 2, `${who}-${line.key} が MPEG2 ではない`);
        assert.equal(info.layerBits, 1, `${who}-${line.key} が Layer III ではない`);
        assert.equal(info.sampleRate, 24000, `${who}-${line.key} のサンプルレート`);
        assert.equal(info.mono, true, `${who}-${line.key} がモノラルではない`);
        if (base === ROOT) total += buf.length;
      }
    }
  }
  assert.ok(total < 360 * 1024, `合計 ${(total / 1024).toFixed(0)}KB は重すぎる`);
});

test("声: 差し替え前のポコ丸（Build 8）のファイルは残っていない", () => {
  for (const key of ["taunt4", "taunt5", "taunt6", "taunt7", "panic4", "panic6", "caught3", "escape3"]) {
    assert.ok(!fs.existsSync(path.join(ROOT, "assets/voices/ja", `pokomaru-${key}.mp3`)), `pokomaru-${key} が残っている`);
  }
});

/* ---------------- 2. 加工の記録 ---------------- */

test("声: 音量がキャラごとに揃っていて、割れていない（クリッピングゼロ）", () => {
  assert.equal(REPORT.lines.length, 43);
  for (const row of REPORT.lines) {
    assert.ok(row.duration >= 0.14 && row.duration <= 3, `${row.file} の長さ ${row.duration}s`);
    assert.ok(row.peak_dbfs <= -1.4, `${row.file} のピーク ${row.peak_dbfs}dBFS（-1.5 上限を超えている）`);
    const target = row.who === "usagiro" ? -15.0 : -16.5;
    assert.ok(
      row.active_rms_dbfs <= -14.5 && row.active_rms_dbfs >= target - 1.6,
      `${row.file} の喋り部分 ${row.active_rms_dbfs}dBFS（目標 ${target}）`
    );
    assert.equal(row.clipped_samples, 0, `${row.file} が割れている`);
  }
});

test("声: 無音の頭は15msまで・語尾の余韻は40msだけ残す", () => {
  const py = read("tools/build9_voices.py");
  assert.match(py, /start_silence=0\.015/);
  assert.match(py, /start_silence=0\.04/);
  // 1.0.0 の短いセリフ（0.6〜1.1秒）に近づいている
  const durations = REPORT.lines.map((r) => r.duration);
  assert.ok(median(durations) <= 1.1, `中央値 ${median(durations)}s が長い`);
});

/* ---------------- 3. 1.0.0 の声との一致 ---------------- */

test("声: 高さが配信中 1.0.0 の声と一致している（実測）", () => {
  const ref = REPORT.reference;
  assert.equal(ref.usagiro.files, 8);
  assert.equal(ref.pokomaru.files, 11);
  // 1.0.0 の実測（ウサギロー約318Hz・ポコ丸約153Hz）
  assert.ok(ref.usagiro.f0_hz > 290 && ref.usagiro.f0_hz < 360, `基準ウサギロー ${ref.usagiro.f0_hz}Hz`);
  assert.ok(ref.pokomaru.f0_hz > 120 && ref.pokomaru.f0_hz < 185, `基準ポコ丸 ${ref.pokomaru.f0_hz}Hz`);

  for (const who of ["usagiro", "pokomaru"]) {
    const rows = REPORT.lines.filter((r) => r.who === who);
    const med = median(rows.map((r) => r.f0_hz));
    assert.ok(
      Math.abs(med - ref[who].f0_hz) / ref[who].f0_hz <= 0.12,
      `${who} の F0 中央値 ${med}Hz が基準 ${ref[who].f0_hz}Hz から離れている`
    );
  }
  // ポコ丸は1本ごとのばらつきも 1.0.0 の範囲（107〜182Hz）に収める
  const p = REPORT.lines.filter((r) => r.who === "pokomaru").map((r) => r.f0_hz);
  assert.ok(Math.max(...p) <= 200, `ポコ丸の最高 ${Math.max(...p)}Hz が高すぎる`);
  assert.ok(Math.min(...p) >= 110, `ポコ丸の最低 ${Math.min(...p)}Hz が低すぎる`);
});

test("声: 明るさ（スペクトル重心）も 1.0.0 に近い", () => {
  const ref = REPORT.reference;
  for (const who of ["usagiro", "pokomaru"]) {
    const rows = REPORT.lines.filter((r) => r.who === who);
    const med = median(rows.map((r) => r.centroid_hz));
    assert.ok(
      med <= ref[who].centroid_hz * 1.5,
      `${who} の重心 ${med}Hz が基準 ${ref[who].centroid_hz}Hz より明るすぎる`
    );
  }
});

test("声: ピッチ・テンポはキャラごとに決まっていて、1本ごとに高さをそろえている", () => {
  const u = SCRIPT.chains.usagiro;
  const p = SCRIPT.chains.pokomaru;
  assert.ok(u.tempo >= 1.15 && u.tempo <= 1.22, "ウサギローのテンポ");
  assert.ok(p.tempo >= 1.15 && p.tempo <= 1.22, "ポコ丸のテンポ");
  assert.ok(u.target_f0 >= 300 && u.target_f0 <= 330, "ウサギローの目標の高さ");
  assert.ok(p.target_f0 >= 130 && p.target_f0 <= 165, "ポコ丸の目標の高さ");
  assert.ok(p.pitch_min <= 0.45 && p.pitch_max <= 1.0);
  // 元音声の高さがばらばらなので、固定倍率ではなく1本ごとに合わせている
  const pitches = new Set(REPORT.lines.filter((r) => r.who === "pokomaru").map((r) => r.pitch));
  assert.ok(pitches.size >= 5, `ポコ丸のピッチが ${pitches.size} 種類しかない`);
  for (const row of REPORT.lines) {
    const cfg = SCRIPT.chains[row.who];
    assert.ok(row.pitch >= cfg.pitch_min - 1e-6 && row.pitch <= cfg.pitch_max + 1e-6, `${row.file} のピッチ ${row.pitch}`);
  }
  // 加工は音を割らない（ノーマライズでピークを上げすぎない）
  assert.match(read("tools/build9_voices.py"), /PEAK_CEILING_DB = -1\.5/);
});

/* ---------------- 4. 振り分けと吹き出し ---------------- */

test("振り分け: 台本のキーはすべて状況の候補に入っていて、候補は2本以上", () => {
  for (const who of ["usagiro", "pokomaru"]) {
    for (const line of SCRIPT[who].lines) {
      const found = Object.values(VOICE_SETS_JA[who]).some((keys) => keys.includes(line.key));
      assert.ok(found, `${who}-${line.key} が状況の候補に入っていない`);
    }
  }
  for (const [who, situations] of Object.entries(VOICE_SETS_JA)) {
    for (const [situation, keys] of Object.entries(situations)) {
      assert.ok(keys.length >= 2, `${who}/${situation} の候補が少ない`);
      assert.equal(new Set(keys).size, keys.length, `${who}/${situation} に重複`);
    }
  }
  // 台本にあるセリフの言葉そのもの
  const words = SCRIPT.pokomaru.lines.map((l) => l.text);
  for (const w of [
    "お相手しましょう",
    "よろしくお願いします",
    "甘い！",
    "まだまだ！",
    "手加減せんかい！",
    "うっ！",
    "これは強敵だな…！",
    "もっと冷静になることです",
    "くっ、こんなはずでは……",
    "か、体がいうことを…",
    "やった！",
    "やるじゃないか！",
  ]) {
    assert.ok(words.includes(w), `${w} が台本に無い`);
  }
});

test("振り分け: ポコ丸の吹き出しの文字が、鳴らす声と同じセリフ（12言語そろっている）", () => {
  // Build 10 で 1.0.0 の声（taunt0〜escape2）も候補に入ったので、ここでは Build 9 の12本を見る
  // （1.0.0 の11本は test/build10.test.mjs で同じように照合している）
  for (const situation of Object.keys(VOICE_SETS_JA.pokomaru)) {
    for (const key of VOICE_SETS_JA.pokomaru[situation]) {
      const line = SCRIPT.pokomaru.lines.find((l) => l.key === key);
      if (!line) continue; // 1.0.0 のキー（Build 10）
      assert.equal(STRINGS.ja[`note.${key}`], line.text, `note.${key} の文字`);
      for (const code of LANGS) {
        const value = STRINGS[code][`note.${key}`];
        assert.ok(value && value.trim().length > 0, `${code}: note.${key} が空`);
      }
    }
  }
  // 声のキー → 吹き出しのキーが全部つながっている
  const main = read("src/main.js");
  for (const key of SCRIPT.pokomaru.lines.map((l) => l.key)) {
    assert.match(main, new RegExp(`${key}: "note\\.${key}"`), `${key} の吹き出しが無い`);
  }
});

test("声: 日本語も英語も書き下ろし＋1.0.0 の共62本", () => {
  assert.equal(voiceSetsFor("ja"), VOICE_SETS_JA);
  assert.equal(voiceSetsFor("en"), VOICE_SETS);
  const ja = allVoiceUrls("ja");
  const en = allVoiceUrls("en");
  // Build 10: 1.0.0 の19本も同じ声質で作り直し、候補に加えた（43 → 62）
  // Build 11: 英語も同じ62本（場面の振り分けは日本語と同一）
  assert.equal(ja.length, 62);
  assert.equal(en.length, 62);
  assert.deepEqual(allVoiceUrls("ko"), en, "ほかの言語は英語の声");
  assert.ok(ja.every((u) => u.startsWith("assets/voices/ja/")));
  assert.match(voiceFor("ja", "pokomaru", "panic").url, /assets\/voices\/ja\/pokomaru-(b9)?panic[1-3]\.mp3$/);
  assert.match(voiceFor("ja", "pokomaru", "taunt").url, /assets\/voices\/ja\/pokomaru-(b9)?taunt[0-3]\.mp3$/);
  assert.equal(voiceFor("ja", "pokomaru", "no-such-situation"), null);
  // 英語で鳴らすキーは日本語と同じ62本（日本語のファイルは出ない）
  const enKeys = new Set();
  for (let i = 0; i < 200; i++) enKeys.add(nextVoiceKey("usagiro", "tap", "en"));
  assert.deepEqual([...enKeys].sort(), ["tap1", "tap10", "tap2", "tap3", "tap4", "tap5", "tap6", "tap7", "tap8", "tap9"]);
});

test("声: 状況ごとにランダムで、直前と同じセリフは続けない", () => {
  for (const who of ["usagiro", "pokomaru"]) {
    for (const situation of Object.keys(VOICE_SETS_JA[who])) {
      const pool = VOICE_SETS_JA[who][situation];
      let prev = null;
      const seen = new Set();
      for (let i = 0; i < 200; i++) {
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

/* ---------------- 5. 再生ポイント（タップ即応・吹き出しの同期） ---------------- */

test("再生: タップは前のセリフを切ってすぐ鳴らし、反応はそのあとに続ける", () => {
  const main = read("src/main.js");
  // 木槌の声はタップと同時（前のセリフの終わりを待たない）
  assert.match(main, /speak\("usagiro", "tap", \{ throttle: 1700, preempt: true \}\)/);
  // 木槌の声を鳴らせたときは反応を続け、見送ったときは反応をすぐ鳴らす
  assert.match(main, /reactNote\(game, \{ immediate: !swung \}\)/);
  assert.match(main, /tanukiSpeak\("panic", "panic", \{ preempt: !!reactionOpts\.immediate \}\)/);
  // 決着（逃げられた・捕まった・ヒント）は割り込む
  assert.match(main, /tanukiSpeak\("escape", "panic", \{ preempt: true \}\)/);
  assert.match(main, /speak\("usagiro", "clear", \{ preempt: true \}\)/);
  assert.match(main, /speak\("usagiro", "hint", \{ preempt: true, throttle: 1200 \}\)/);
  // 決着のときは反応のセリフをはさまず、すぐ決着の声
  assert.match(main, /if \(result\.outOfMoves\) \{[\s\S]{0,400}tanukiSpeak\("escape", "panic", \{ preempt: true \}\)/);
});

test("再生: 吹き出しは声が実際に鳴り始めた瞬間に出す（文字だけ先に出ない）", () => {
  const main = read("src/main.js");
  const audio = read("src/audio.js");
  // tanukiSpeak は onStart で吹き出しを出す（先に setNote しない）
  const fn = main.slice(main.indexOf("function tanukiSpeak"), main.indexOf("function reactNote"));
  assert.match(fn, /onStart: \(\) => setNote\(noteKey, mood\)/);
  assert.ok(!/^\s*setNote\(noteKey, mood\);/m.test(fn.replace(/onStart: \(\) => setNote\(noteKey, mood\),/, "")), "先に吹き出しを書き換えている");
  // playClip は preempt と onStart を受け取ってキューに渡す
  assert.match(audio, /const pass = \{ preempt: !!opts\.preempt, onStart: opts\.onStart \};/);
  assert.match(audio, /function enqueueVoice\(url, who, volume, opts = \{\}\) \{\n  if \(opts\.preempt\) stopVoice\(\);/);
  assert.match(audio, /pendingVoice = \{ url, who, volume, onStart: opts\.onStart \}/);
  // 鳴らす直前に onStart（＝吹き出し）
  const pump = audio.slice(audio.indexOf("function pumpVoice()"), audio.indexOf("function scheduleNextVoice"));
  assert.match(pump, /if \(typeof item\.onStart === "function"\)[\s\S]{0,120}item\.onStart\(\)/);
  assert.ok(pump.indexOf("item.onStart()") < pump.indexOf("playOneVoice"), "鳴らす前に呼んでいない");
  // 割り込むときは、前の声と待機を捨ててから
  assert.match(audio, /export function stopVoice\(who\) \{\n  voiceEpoch \+= 1;\n  clearTimeout\(voiceTimer\);\n  voiceTimer = null;\n  voiceBusy = false;\n  pendingVoice = null;/);
});

test("再生: 音が鳴っている間だけ BGM を下げる・声は1本ずつ（既存の作りのまま）", () => {
  const audio = read("src/audio.js");
  assert.match(audio, /const VOICE_GAP_MS = 150;/);
  assert.match(audio, /function duckBgm\(ms\)/);
  assert.match(audio, /if \(store\.settings\.voice === false\) return false;/);
  // 声はすべて playClip（＝設定のボイスOFFと掛け合いキュー）を通る
  assert.match(read("src/main.js"), /import \{[^}]*playClip[^}]*\} from "\.\/audio\.js"/s);
  assert.match(read("src/main.js"), /preloadVoices\(allVoiceUrls\(/);
});

/* ---------------- 6. 版 ---------------- */

test("版: Build 9 の実装が残っていて、版は Build 10 に進んでいる", () => {
  const pkg = json("package.json");
  assert.equal(pkg.version, "1.0.2");
  assert.equal(pkg.build >= 9, true);
  assert.match(pkg.scripts.test, /test\/build9\.test\.mjs/);
  assert.match(pkg.scripts["test:e2e"], /node tools\/e2e-build9\.mjs &&/);
  // 版の数字そのもの（10 以降）は test/build10.test.mjs が見る
  assert.match(read("index.html"), new RegExp(`1\\.0\\.2 \\(${pkg.build}\\)`));
  assert.match(read("src/main.js"), new RegExp(`const BUILD = ${pkg.build};`));
  const pbx = read("ios/App/App.xcodeproj/project.pbxproj");
  const values = [...new Set([...pbx.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((m) => m[1]))];
  assert.deepEqual(values, [String(pkg.build)]);
  assert.match(pbx, /MARKETING_VERSION = 1\.0\.2;/);
  // ワークフローの MARKETING_VERSION はトモアキさんが Safari で貼り替える（テストでは値を固定しない）
  assert.match(read(".github/workflows/ios-testflight-build1.yml"), /MARKETING_VERSION: "/);
});
