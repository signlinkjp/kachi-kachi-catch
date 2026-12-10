/**
 * Build 8 の記録（履歴）。トモアキさんが用意した書き下ろしセリフで、ポコ丸の声を
 * 日本語の録音に置き換えた回。Build 9 で声を作り直したため、いまのアプリの状態は
 * build9.test.mjs が見る。ここは「そのとき何を元音声にしたか」「どう加工したか」
 * という記録が消えていないことを確かめる。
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

const SCRIPT = json("tools/build8_voices.json");
const REPORT = json("tools/build8-voices-report.json");

test("記録: Build 8 の台本（39本・重複3本）と元音声が残っている", () => {
  assert.equal(SCRIPT.lines.length, 39);
  const used = SCRIPT.lines.filter((l) => l.roles.length > 0);
  assert.equal(used.length, 36);
  for (const line of SCRIPT.lines) {
    const file = path.join(ROOT, SCRIPT.source_dir, `${line.id}.mp3`);
    assert.ok(fs.existsSync(file), `元音声が無い: ${line.id}.mp3`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, "tools/build8_voices.py")));
});

test("記録: Build 8 の加工結果（44本）の音量・ピーク・長さが report に残っている", () => {
  assert.equal(REPORT.length, 44);
  for (const row of REPORT) {
    assert.ok(row.duration >= 0.15 && row.duration <= 3, `${row.file} の長さ ${row.duration}s`);
    assert.ok(row.peak_dbfs <= -1.4, `${row.file} のピーク ${row.peak_dbfs}dBFS`);
    const target = row.who === "usagiro" ? -15.0 : -16.5;
    assert.ok(row.active_rms_dbfs <= -14.5 && row.active_rms_dbfs >= target - 1.6, `${row.file} の喋り部分`);
  }
  // 同じ元音声から作った両キャラのセリフは、文字も元音声も同じ
  const shared = REPORT.filter((r) => r.source === "03-kussu.mp3");
  assert.equal(shared.length, 2);
  assert.equal(new Set(shared.map((r) => r.text)).size, 1);
});

test("記録: Build 8 の加工のしかた（キャラごとに固定のピッチ・テンポ・EQ）", () => {
  assert.match(read("tools/build8_voices.py"), /rubberband=pitch=/);
  const u = SCRIPT.chains.usagiro;
  const p = SCRIPT.chains.pokomaru;
  assert.equal(u.pitch, 1.06);
  assert.equal(p.pitch, 0.88);
});

test("記録: Build 8 のセリフは台本の言葉として残っている", () => {
  const words = SCRIPT.lines.map((l) => l.text);
  for (const w of [
    "当たって！",
    "とう！",
    "甘い！",
    "スキあり！",
    "へへん、どうだ！",
    "負けました…",
    "ドン！",
    "当ったり～",
    "大当たり～",
    "はずれ～",
    "惜っしーい",
    "スタート",
    "ヒントだよ",
    "ヒントです",
    "ひらめいた！",
    "ちょっとマズイかも…",
    "しつこいなあ",
    "なんでやねん！",
    "ショックー…",
    "そんなあー",
    "ぴんぽんぴんぽん",
    "やったーー！",
  ]) {
    assert.ok(words.includes(w), `${w} が台本に無い`);
  }
});
