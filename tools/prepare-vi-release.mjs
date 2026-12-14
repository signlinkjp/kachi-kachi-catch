// Explicit release gate. Existing CI calls npm test and make-www on separate runners.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
function run(cmd,args) {
  const r=spawnSync(cmd,args,{cwd:root,stdio:"inherit"});
  if(r.error || r.status!==0) throw new Error("Release voice preparation failed: "+cmd+" "+args.join(" "));
}
function available(cmd) {
  const r=spawnSync(cmd,["-version"],{stdio:"ignore"});
  return !r.error && r.status===0;
}
export function prepareViRelease() {
  if(!available("ffmpeg") || !available("ffprobe")) {
    if(process.env.CI!=="true") throw new Error("Install ffmpeg and ffprobe before generating audio");
    if(process.platform==="darwin") run("brew",["install","ffmpeg"]);
    else if(process.platform==="linux") {run("sudo",["apt-get","update"]);run("sudo",["apt-get","install","-y","ffmpeg"]);}
    else throw new Error("Install ffmpeg on this runner");
  }
  const script=JSON.parse(fs.readFileSync(path.join(root,"tools/voices.json"),"utf8"));
  const names=Object.entries(script.lines.vi).flatMap(([who,lines])=>Object.keys(lines).map(k=>who+"-"+k+".mp3"));
  const dir=path.join(root,"assets/voices/vi");
  const complete=names.length===62 && names.every(n=>fs.existsSync(path.join(dir,n)) && fs.statSync(path.join(dir,n)).size>800);
  if(complete) {
    run("python3",["tools/prepare_vi_voices.py","--verify-only"]);
    return;
  }
  const venv=path.join(root,".vi-voice-venv");
  const py=path.join(venv,"bin","python");
  if(!fs.existsSync(py)) run("python3",["-m","venv",venv]);
  run(py,["-m","pip","install","--disable-pip-version-check","edge-tts>=7,<8","numpy>=1.26,<3"]);
  run(py,["tools/prepare_vi_voices.py"]);
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(process.argv.includes("--required") || process.env.CI==="true") prepareViRelease();
  else console.log("Local tests: release audio generation skipped; use npm run voices:vi");
}
