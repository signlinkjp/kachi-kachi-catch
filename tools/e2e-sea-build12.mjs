import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { LANGS, STRINGS } from "../src/i18n.js";
import { allVoiceUrls } from "../src/voices.js";
const root=path.resolve(fileURLToPath(new URL("../",import.meta.url)));
const out=path.join(root,"sea-build12-evidence");
fs.mkdirSync(out,{recursive:true});
const types={".html":"text/html",".js":"text/javascript",".css":"text/css",".png":"image/png",".mp3":"audio/mpeg"};
const server=http.createServer((req,res)=>{
  const p=path.resolve(root,"."+new URL(req.url,"http://localhost").pathname);
  if(!p.startsWith(root+path.sep)) return res.writeHead(403).end();
  fs.readFile(p,(err,data)=>err?res.writeHead(404).end():res.writeHead(200,{"Content-Type":types[path.extname(p)]||"application/octet-stream"}).end(data));
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
let browser;
const report={screens:[],audio:[],errors:[]};
try {
  const {chromium}=await import("playwright");
  browser=await chromium.launch({args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]});
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  page.on("pageerror",e=>report.errors.push(String(e)));
  const open=async()=>{await page.goto("http://127.0.0.1:"+server.address().port+"/index.html");await page.waitForFunction(()=>window.kachi?.ready);};
  await open();
  const shot=async(code,name)=>{await page.waitForTimeout(300);await page.screenshot({path:path.join(out,code+"-"+name+".png")});report.screens.push({code,name});};
  for(const {code,label} of LANGS) {
    const t=STRINGS[code];
    await page.evaluate(c=>{kachi.setLang(c);kachi.showTitle()},code);
    assert.equal(await page.locator("html").getAttribute("lang"),code);
    assert.equal(await page.locator("#title-tagline").textContent(),t["app.tagline"]);
    await shot(code,"home");
    await page.evaluate(()=>kachi.showSettings());
    assert.equal(await page.locator("#settings-title").textContent(),t["settings.title"]);
    assert.equal(await page.locator("#set-lang").textContent(),label);
    await shot(code,"settings");
    await page.locator("#row-lang").click();
    const rows=page.locator("#lang-list .lang-row");
    assert.equal(await rows.count(),16);
    await rows.last().scrollIntoViewIfNeeded();
    assert.ok(await rows.last().isVisible());
    await shot(code,"language-bottom");
    await page.locator("#lang-close").click();
    await page.evaluate(()=>kachi.showHowto());
    assert.equal(await page.locator("#r1b").textContent(),t["howto.r1b"]);
    await shot(code,"rules");
    await page.evaluate(()=>{kachi.closeSheets();kachi.showSelect()});
    assert.ok(await page.locator("#select-list button").count()>=50);
    await shot(code,"stages");
    await page.evaluate(()=>kachi.showDaily());
    assert.equal(await page.locator("#daily-title").textContent(),t["daily.title"]);
    await shot(code,"daily");
    await page.evaluate(()=>kachi.openStage("s01"));
    assert.equal(await page.evaluate(()=>kachi.state().id),"s01");
    await shot(code,"game");
  }
  await page.evaluate(()=>{kachi.setLang("vi");kachi.showTitle()});
  await open();
  assert.equal(await page.evaluate(()=>kachi.lang()),"vi","language persistence");
  for(const lang of ["ja","en","vi"]){
    const urls=allVoiceUrls(lang);
    assert.equal(urls.length,62);
    const decoded=await page.evaluate(async urls=>{
      const ctx=new AudioContext();
      try {
        const results=[];
        for(const url of urls){
          const r=await fetch(url);if(!r.ok)throw Error(url+" HTTP "+r.status);
          const b=await ctx.decodeAudioData(await r.arrayBuffer());
          if(!Number.isFinite(b.duration)||b.duration<=0)throw Error(url+" invalid audio");
          results.push({url,seconds:b.duration,channels:b.numberOfChannels});
        }
        return results;
      } finally {await ctx.close();}
    },urls);
    report.audio.push(...decoded);
  }
  assert.equal(report.audio.length,186);
  assert.equal(report.screens.length,112);
  assert.deepEqual(report.errors,[]);
  report.pass=true;
} catch(e){report.pass=false;report.errors.push(String(e));throw e;}
finally{
  fs.writeFileSync(path.join(out,"report.json"),JSON.stringify(report,null,2));
  if(browser)await browser.close();
  await new Promise(r=>server.close(r));
}
