/**
 * Build 11 の検証。トモアキさんの依頼（#65679「英語選択した場合、セリフと字幕も英語に変えれますか」／
 * #65695「作業よろしくお願いします」）の回。
 *
 *  1. 台本（tools/voices.json）の英語62本が、日本語とまったく同じキー・同じ場面構成になっている
 *  2. 英語の音声62本が assets と www に揃っていて、mp3（24kHz・モノラル）・1本40KB未満
 *  3. 声は 1.0.0 から英語で使っているAna（+30Hz/+12%）とBrian（+8Hz/+8%）のまま（キャラごとに1つ）
 *  4. 以前の19本と突き合わせて、同じ声質・音量・テンポ（相関0.99以上・長さの差0.02秒以内）
 *  5. 新しく足した43本も、以前の19本と同じ高さ・明るさ・音量に収まっている（実測）
 *  6. 吹き出し（字幕）が、鳴らす英語の声と同じセリフ（日本語以外の言語は英語でそろえる）
 *  7. 場面ごとにランダムで、62本すべてが鳴りうる（直前と同じセリフは続けない）
 *  8. 版は Build 10 のまま（main push・TestFlight 発火はまだ）
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { VOICE_SETS, VOICE_SETS_JA, voiceSetsFor, voiceFor, nextVoiceKey, allVoiceUrls, voiceUrl } from "../src/voices.js";
import { STRINGS, makeT } from "../src/i18n.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));

const SCRIPT = json("tools/voices.json");
const REPORT = json("tools/build11-en-voices-report.json");
const MAIN = read("src/main.js");
const LANGS = ["ja", "en", "zh-Hans", "zh-Hant", "ko", "es", "fr", "de", "pt", "it", "hi", "id"];
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const ALL_KEYS = ["usagiro", "pokomaru"].flatMap((who) =>
  Object.keys(SCRIPT.lines.en[who]).map((key) => ({ who, key, text: SCRIPT.lines.en[who][key] }))
);

/** ポコ丸の声のキー → 吹き出し（字幕）のキー。main.js の対応表とおなじ規則 */
const noteKeyOf = (key) => (key === "taunt0" ? "note.start" : `note.${key}`);
/** 1.0.0 から鳴っている英語19本 */
const OLD_19 = new Set([
  "start1", "start2", "tap1", "tap2", "clear1", "clear2", "fail1", "fail2",
  "taunt0", "taunt1", "taunt2", "taunt3", "panic1", "panic2", "panic3",
  "caught1", "caught2", "escape1", "escape2",
]);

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

/* ---------------- 1. 台本 ---------------- */

test("台本: 英語も日本語と同じ62本（同じキー・同じ場面構成）", () => {
  assert.equal(Object.keys(SCRIPT.lines.en.usagiro).length, 39);
  assert.equal(Object.keys(SCRIPT.lines.en.pokomaru).length, 23);
  assert.equal(ALL_KEYS.length, 62);
  assert.deepEqual(Object.keys(SCRIPT.lines.en.usagiro).sort(), Object.keys(SCRIPT.lines.ja.usagiro).sort());
  assert.deepEqual(Object.keys(SCRIPT.lines.en.pokomaru).sort(), Object.keys(SCRIPT.lines.ja.pokomaru).sort());
  // 場面の振り分けは日本語と同じ
  assert.deepEqual(SCRIPT.situations.en, SCRIPT.situations.ja);
  // 英語のセリフは日本語の丸写しではない（ちゃんと英語になっている）
  for (const { who, key, text } of ALL_KEYS) {
    assert.ok(text.trim().length > 0, `en/${who}/${key} が空`);
    assert.ok(/[A-Za-z]/.test(text), `en/${who}/${key} が英語でない: ${text}`);
    assert.notEqual(text, SCRIPT.lines.ja[who][key], `en/${who}/${key} が日本語のまま`);
  }
  // 同じ意味の掛け合い（ウサギローのセリフをポコ丸が返す）は、英語でも同じ言葉
  assert.equal(SCRIPT.lines.en.usagiro.start4, SCRIPT.lines.en.pokomaru.b9panic3);
  assert.equal(SCRIPT.lines.en.usagiro.clear3, SCRIPT.lines.en.pokomaru.b9escape1);
  assert.equal(SCRIPT.lines.en.usagiro.clear4, SCRIPT.lines.en.pokomaru.b9escape2);
  assert.equal(SCRIPT.lines.en.usagiro.fail3, SCRIPT.lines.en.pokomaru.b9caught1);
});

/* ---------------- 2. 英語の音声 ---------------- */

test("音声: 英語62本が assets と www に揃っていて、mp3（24kHz・モノラル）", () => {
  let total = 0;
  for (const { who, key } of ALL_KEYS) {
    for (const base of [ROOT, path.join(ROOT, "www")]) {
      const file = path.join(base, "assets", "voices", "en", `${who}-${key}.mp3`);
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
  assert.ok(total < 400 * 1024, `英語の合計 ${(total / 1024).toFixed(0)}KB は重すぎる`);
  const files = fs.readdirSync(path.join(ROOT, "assets/voices/en")).filter((f) => f.endsWith(".mp3"));
  assert.equal(files.length, 62, `en のファイルが ${files.length} 本ある`);
  const wwwFiles = fs.readdirSync(path.join(ROOT, "www/assets/voices/en")).filter((f) => f.endsWith(".mp3"));
  assert.equal(wwwFiles.length, 62, `www の en が ${wwwFiles.length} 本ある`);
});

test("声質: 英語もキャラごとに1つの声（Ana +30Hz/+12%・Brian +8Hz/+8%）", () => {
  const v = SCRIPT.voices.en;
  assert.deepEqual(v.usagiro, { voice: "en-US-AnaNeural", pitch: "+30Hz", rate: "+12%" });
  assert.deepEqual(v.pokomaru, { voice: "en-US-BrianNeural", pitch: "+8Hz", rate: "+8%" });
  assert.equal(REPORT.lines.length, 62);
  for (const row of REPORT.lines) {
    const cfg = v[row.who];
    assert.equal(row.voice, cfg.voice, `${row.file} の声が違う`);
    assert.equal(row.pitch, cfg.pitch, `${row.file} のピッチが違う`);
    assert.equal(row.rate, cfg.rate, `${row.file} の速度が違う`);
  }
  assert.equal(new Set(REPORT.lines.map((r) => r.voice)).size, 2, "声はキャラごとに1つずつ");
  // 生成の道も1本（edge-tts。tools/gen_voices.py の synth をそのまま使う）
  assert.match(read("tools/build11_en_voices.py"), /import gen_voices/);
  assert.match(read("tools/build11_en_voices.py"), /gen_voices\.synth\(/);
  assert.match(read("tools/build11_en_voices.py"), /tools\/voices\.json|SCRIPT = ROOT \/ "tools" \/ "voices\.json"/);
});

test("音声: 長さ・音量・ピークが破綻していない（全62本）", () => {
  for (const row of REPORT.lines) {
    assert.ok(row.duration >= 0.15 && row.duration <= 2.4, `${row.file} の長さ ${row.duration}s`);
    assert.ok(row.peak_dbfs <= -1.0, `${row.file} のピーク ${row.peak_dbfs}dBFS`);
    assert.equal(row.clipped_samples, 0, `${row.file} が割れている`);
    assert.ok(row.kb <= 40, `${row.file} が重い ${row.kb}KB`);
    assert.equal(row.situations.length >= 1, true, `${row.file} がどの場面でも鳴らない`);
  }
});

/* ---------------- 3. 以前の19本と同じ声 ---------------- */

test("声質: 以前の19本と突き合わせて、同じ声質・音量・テンポのまま", () => {
  const cmp = REPORT.previous_compare;
  assert.equal(cmp.length, 19, "以前の英語19本と突き合わせている");
  for (const c of cmp) {
    assert.ok(c.corr_vs_previous >= 0.99, `${c.file} の相関 ${c.corr_vs_previous}`);
    assert.ok(Math.abs(c.duration_delta_s) <= 0.02, `${c.file} の長さの差 ${c.duration_delta_s}s`);
    assert.ok(Math.abs(c.f0_delta_hz) <= 2, `${c.file} の高さの差 ${c.f0_delta_hz}Hz`);
    assert.ok(Math.abs(c.rms_delta_db) <= 0.5, `${c.file} の音量の差 ${c.rms_delta_db}dB`);
  }
  // 作り直した19本のうち、少なくとも台本の言葉は1.0.0 のまま（build10.test.mjs でも照合）
  assert.equal(REPORT.previous_1_0_0.per_char.usagiro.files, 8);
  assert.equal(REPORT.previous_1_0_0.per_char.pokomaru.files, 11);
});

test("声質: 新しく足した43本も、以前の19本と同じ高さ・明るさ・音量", () => {
  for (const who of ["usagiro", "pokomaru"]) {
    const g = REPORT.groups[who];
    const prev = g.previous_1_0_0_lines;
    const fresh = g.new_43_lines;
    assert.ok(prev.files === (who === "usagiro" ? 8 : 11), `${who} の以前の本数 ${prev.files}`);
    assert.ok(fresh.files === (who === "usagiro" ? 31 : 12), `${who} の新しい本数 ${fresh.files}`);
    assert.ok(
      Math.abs(fresh.f0_hz_median - prev.f0_hz_median) / prev.f0_hz_median <= 0.08,
      `${who} の高さ ${fresh.f0_hz_median}Hz / 以前 ${prev.f0_hz_median}Hz`
    );
    // 明るさ（スペクトル重心）は言葉の中身に左右される（「Wham!」「Hit it!」のような
    // 短い破裂音のセリフは数字が上がる）。同じ声かどうかは相関（19本）と高さで見て、
    // ここは「極端に明るく／暗くなっていない」の範囲で見る。
    assert.ok(
      fresh.centroid_hz_median <= prev.centroid_hz_median * 1.5 &&
        fresh.centroid_hz_median >= prev.centroid_hz_median * 0.6,
      `${who} の明るさ ${fresh.centroid_hz_median}Hz / 以前 ${prev.centroid_hz_median}Hz`
    );
    assert.ok(
      Math.abs(fresh.active_rms_dbfs_median - prev.active_rms_dbfs_median) <= 1.0,
      `${who} の音量 ${fresh.active_rms_dbfs_median}dBFS / 以前 ${prev.active_rms_dbfs_median}dBFS`
    );
    assert.ok(
      Math.abs(fresh.duration_s_median - prev.duration_s_median) <= prev.duration_s_median * 0.3,
      `${who} の長さの中央値 ${fresh.duration_s_median}s / 以前 ${prev.duration_s_median}s`
    );
  }
  // 日本語の62本と同じくらいの長さに収まっている（1.0.0 の日本語は最長1.71秒）
  const longest = Math.max(...REPORT.lines.map((r) => r.duration));
  assert.ok(longest <= 2.4, `英語の最長 ${longest}s`);
  assert.ok(median(REPORT.lines.map((r) => r.duration)) <= 1.2, "英語の長さの中央値");
});

/* ---------------- 4. 字幕（吹き出し） ---------------- */

test("字幕: 英語の吹き出しが、鳴らす声と同じセリフ（全23本）", () => {
  const start = MAIN.indexOf("const NOTE_KEY_FOR_VOICE = {");
  const block = MAIN.slice(start, MAIN.indexOf("};", start));
  const map = {};
  for (const m of block.matchAll(/([A-Za-z0-9]+):\s*"(note\.[A-Za-z0-9]+)"/g)) map[m[1]] = m[2];
  for (const [key, text] of Object.entries(SCRIPT.lines.en.pokomaru)) {
    assert.equal(map[key], noteKeyOf(key), `${key} の吹き出しの対応が無い`);
    assert.equal(STRINGS.en[noteKeyOf(key)], text, `en: ${noteKeyOf(key)} の文字が声と違う`);
  }
  // 日本語は日本語のまま（声も日本語）
  for (const [key, text] of Object.entries(SCRIPT.lines.ja.pokomaru)) {
    assert.equal(STRINGS.ja[noteKeyOf(key)], text, `ja: ${noteKeyOf(key)} の文字が声と違う`);
  }
});

test("字幕: 日本語以外の言語は、声が英語なので吹き出しも英語でそろう", () => {
  for (const code of LANGS.filter((l) => l !== "ja")) {
    for (const [key, text] of Object.entries(SCRIPT.lines.en.pokomaru)) {
      assert.equal(STRINGS[code][noteKeyOf(key)], text, `${code}: ${noteKeyOf(key)}`);
    }
    // 画面に出すときも同じ（makeT で引いても英語）
    const t = makeT(code);
    assert.equal(t("note.start"), SCRIPT.lines.en.pokomaru.taunt0, `${code} の吹き出し`);
  }
  // 日本語だけは日本語の字幕
  assert.notEqual(makeT("ja")("note.start"), SCRIPT.lines.en.pokomaru.taunt0);
  assert.equal(makeT("ja")("note.start"), SCRIPT.lines.ja.pokomaru.taunt0);
});

/* ---------------- 5. 場面の振り分けとランダム再生 ---------------- */

test("振り分け: 全言語で同じ62本。src/voices.js は台本（situations.en）と一致", () => {
  assert.equal(VOICE_SETS_JA, VOICE_SETS, "日本語と英語で台本を分けない");
  assert.deepEqual(JSON.parse(JSON.stringify(VOICE_SETS)), SCRIPT.situations.en);
  assert.deepEqual(voiceSetsFor("en"), VOICE_SETS);
  assert.deepEqual(voiceSetsFor("ja"), VOICE_SETS);
  assert.deepEqual(voiceSetsFor("es"), VOICE_SETS);
  const used = new Set();
  for (const [who, situations] of Object.entries(VOICE_SETS)) {
    for (const keys of Object.values(situations)) for (const k of keys) used.add(`${who}-${k}`);
  }
  for (const { who, key } of ALL_KEYS) assert.ok(used.has(`${who}-${key}`), `${who}-${key} がどこでも鳴らない`);
  for (const [who, situations] of Object.entries(VOICE_SETS)) {
    for (const [situation, keys] of Object.entries(situations)) {
      assert.ok(keys.length >= 2, `${who}/${situation} の候補が少ない`);
      assert.equal(new Set(keys).size, keys.length, `${who}/${situation} に重複`);
      for (const k of keys) assert.ok(SCRIPT.lines.en[who][k], `${who}/${situation} の ${k} が英語の台本に無い`);
    }
  }
});

test("再生: 英語も状況ごとにランダムで、62本すべてが使われる", () => {
  const visited = new Set();
  for (const [who, situations] of Object.entries(VOICE_SETS)) {
    for (const [situation, pool] of Object.entries(situations)) {
      let prev = null;
      const seen = new Set();
      for (let i = 0; i < 300; i++) {
        const key = nextVoiceKey(who, situation, "en");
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
  // 返るURLは英語のファイル
  assert.match(voiceFor("en", "usagiro", "tap").url, /^assets\/voices\/en\/usagiro-tap\d+\.mp3$/);
  assert.match(voiceFor("ko", "usagiro", "tap").url, /^assets\/voices\/en\/usagiro-tap\d+\.mp3$/);
  assert.match(voiceFor("ja", "usagiro", "tap").url, /^assets\/voices\/ja\/usagiro-tap\d+\.mp3$/);
  // 全言語の先読みリストは 62本（日本語だけ ja フォルダ）
  assert.equal(allVoiceUrls("en").length, 62);
  assert.deepEqual(allVoiceUrls("ko"), allVoiceUrls("en"));
  assert.deepEqual(allVoiceUrls("ja"), allVoiceUrls("en").map((u) => u.replace("/en/", "/ja/")));
  assert.equal(voiceUrl("es", "pokomaru", "b9caught1"), "assets/voices/en/pokomaru-b9caught1.mp3");
});

/* ---------------- 6. 版・同期・テスト登録 ---------------- */

test("版: まだ Build 10 のまま（main push・TestFlight 発火はしない）", () => {
  const pkg = json("package.json");
  assert.equal(pkg.version, "1.0.1");
  assert.equal(pkg.build, 10);
  assert.match(pkg.scripts.test, /test\/build11\.test\.mjs/);
  assert.match(pkg.scripts["test:e2e"], /node tools\/e2e-build11\.mjs/);
  assert.match(read("index.html"), /1\.0\.1 \(10\)/);
  assert.match(read("src/main.js"), /const BUILD = 10;/);
});

test("同期: www が src と同じで、英語の音声も www にそろっている", () => {
  for (const f of ["voices.js", "i18n.js", "main.js", "audio.js"]) {
    assert.equal(read(`www/src/${f}`), read(`src/${f}`), `www/src/${f} が古い`);
  }
  for (const { who, key } of ALL_KEYS) {
    const root = fs.readFileSync(path.join(ROOT, "assets", "voices", "en", `${who}-${key}.mp3`));
    const www = fs.readFileSync(path.join(ROOT, "www", "assets", "voices", "en", `${who}-${key}.mp3`));
    assert.ok(root.equals(www), `www の ${who}-${key}.mp3 が違う`);
  }
});

test("記録: 生成の実測（tools/build11-en-voices-report.json）が62本ぶんある", () => {
  assert.equal(REPORT.lines.length, 62);
  assert.equal(REPORT.engine.voices.usagiro.voice, "en-US-AnaNeural");
  const files = new Set(REPORT.lines.map((r) => r.file));
  for (const { who, key } of ALL_KEYS) assert.ok(files.has(`assets/voices/en/${who}-${key}.mp3`), `${who}-${key} の実測が無い`);
  // 1.0.0 の19本の言葉は、英語の台本でもそのまま
  for (const row of REPORT.lines.filter((r) => OLD_19.has(r.key))) {
    assert.equal(row.text, SCRIPT.lines.en[row.who][row.key]);
  }
});
