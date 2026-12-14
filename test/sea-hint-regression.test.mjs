import test from "node:test";
import assert from "node:assert/strict";
import { Game } from "../src/game.js";
import { STAGES } from "../src/stages.js";
import { DAILY } from "../src/daily.js";
test("all 170 puzzles: cached optimal hints complete within the par", () => {
  for (const stage of [...STAGES,...DAILY]) {
    const g=new Game(stage);
    while(g.status==="playing" && g.remaining>0) {
      const hint=g.hint();
      assert.notEqual(hint,null,stage.id);
      assert.ok(g.play(hint),stage.id);
    }
    assert.equal(g.status,"clear",stage.id);
    assert.equal(g.movesUsed,stage.par,stage.id);
  }
});
