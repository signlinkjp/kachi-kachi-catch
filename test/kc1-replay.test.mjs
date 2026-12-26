import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stageById } from "../src/stages.js";
import { DAILY } from "../src/daily.js";

/**
 * KC-1: デイリー（今日の1問）の結果カードの「もういちど」「ヒントを見る」が
 * 無反応になる不具合の回帰テスト。
 *
 * 原因: openStage に stage.id（"d001" など）を文字列で渡していたが、
 * daily の id は STAGES に無いため stageById が undefined を返し、冒頭の `if (!stage) return;`
 * で何も起きなかった。openStage はステージオブジェクトも受け取れるので、そのまま渡す。
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const main = await readFile(join(ROOT, "src/main.js"), "utf8");

test("KC-1: デイリーの id は STAGES に無い（openStage に文字列を渡すと引けない）", () => {
  for (const d of DAILY.slice(0, 5)) assert.equal(stageById(d.id), undefined, d.id);
});

test("KC-1: showClear の「もういちど」はステージそのものを openStage に渡す", () => {
  const clear = main.slice(main.indexOf("function showClear("), main.indexOf("function showFail("));
  assert.ok(clear.length > 0);
  assert.doesNotMatch(clear, /openStage\(\s*stage\.id\b/, "クリアカードが stage.id を渡している（デイリーで無反応になる）");
  assert.match(clear, /cardButton\(t\("game\.again"\)[^\n]*openStage\(stage,\s*\{ mode: s\.mode, dailyKey: s\.dailyKey \}\)/);
});

test("KC-1: showFail の「もういちど」「ヒントを見る」はステージそのものを渡す", () => {
  const fail = main.slice(main.indexOf("function showFail("), main.indexOf("/* ---------------- タイムアタック"));
  assert.ok(fail.length > 0);
  assert.doesNotMatch(fail, /openStage\(\s*game\.stage\.id\b/, "失敗カードが game.stage.id を渡している（デイリーで無反応になる）");
  const again = fail.slice(fail.indexOf('t("game.again")'), fail.indexOf('t("game.hintSee")'));
  assert.match(again, /openStage\(game\.stage,\s*\{ mode: s\.mode, dailyKey: s\.dailyKey \}\)/);
  const hint = fail.slice(fail.indexOf('t("game.hintSee")'));
  assert.match(hint, /openStage\(game\.stage,\s*\{ mode: s\.mode, dailyKey: s\.dailyKey \}\)/);
});
