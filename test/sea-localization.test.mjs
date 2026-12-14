import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { LANGS, STRINGS, resolveLang, makeT } from "../src/i18n.js";
import { VOICE_SETS, allVoiceUrls, voiceLangFor } from "../src/voices.js";
import { VI_VOICE_LINES } from "../src/vi-voice-lines.js";
const codes = ["vi","th","fil","ms"];
test("SEA: 16 selectable locales and device language aliases", () => {
  assert.equal(LANGS.length,16);
  for (const [tag,code] of [["vi-VN","vi"],["th-TH","th"],["fil-PH","fil"],["tl-PH","fil"],["ms-MY","ms"]]) assert.equal(resolveLang(tag),code);
});
test("SEA: all UI keys, variable placeholders and translated menu", () => {
  const slots=s=>[...s.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort();
  for (const c of codes) {
    assert.deepEqual(Object.keys(STRINGS[c]).sort(),Object.keys(STRINGS.en).sort());
    for (const k of Object.keys(STRINGS.en)) {
      assert.deepEqual(slots(STRINGS[c][k]),slots(STRINGS.en[k]),c+":"+k);
      if(k!=="stage.movesUnit") assert.ok(STRINGS[c][k]);
    }
    assert.notEqual(makeT(c)("menu.play"),makeT("en")("menu.play"));
  }
});
test("Vietnamese 62 voice lines match all situations and captions", () => {
  const script=JSON.parse(fs.readFileSync(new URL("../tools/voices.json",import.meta.url),"utf8"));
  assert.deepEqual(script.lines.vi,VI_VOICE_LINES);
  assert.equal(allVoiceUrls("vi").length,62);
  for (const [who,sets] of Object.entries(VOICE_SETS)) {
    const keys=[...new Set(Object.values(sets).flat())].sort();
    assert.deepEqual(Object.keys(VI_VOICE_LINES[who]).sort(),keys);
    if(who==="pokomaru") for(const key of keys) assert.equal(STRINGS.vi[key==="taunt0"?"note.start":"note."+key],VI_VOICE_LINES[who][key]);
  }
  for(const code of ["th","fil","ms"]) assert.equal(voiceLangFor(code),"en");
  assert.equal(voiceLangFor("vi"),"vi");
});

// Production gate: on CI every clip must be present. Local text-only development remains possible.
test("release: all 62 Vietnamese MP3 files exist when CI is enabled", () => {
  if (process.env.CI !== "true") return;
  for (const url of allVoiceUrls("vi")) {
    const b=fs.readFileSync(new URL("../"+url,import.meta.url));
    assert.ok(b.length>800 && b.length<40*1024,url);
    assert.ok(b.subarray(0,3).toString()==="ID3" || (b[0]===255 && (b[1]&224)===224),url);
  }
});
