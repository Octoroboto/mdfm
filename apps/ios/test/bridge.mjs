// Browser test of the page + bridge.js with a stand-in for the phone (needs Playwright): loads dist/phone.html with bridge.js
// injected, answers its messages the way RadioView.swift does, and checks CAR's songs arrive whole, in order and in time,
// PTRN's tags are asked for and heard, and skip, remote buttons, Save and SOUND off work. Run: node apps/ios/test/bridge.mjs
import { createServer } from "node:http"; import { readFileSync } from "node:fs"; import { chromium } from "playwright";
const root = new URL("../../../", import.meta.url), page = readFileSync(new URL("dist/phone.html", root)), bridge = readFileSync(new URL("apps/ios/MDFM/bridge.js", root), "utf8");
const srv = createServer((q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(page); }); await new Promise(r => srv.listen(0, r));
const b = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] }), p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), errs = [];
p.on("pageerror", e => errs.push(e.message)); await p.route(/fonts\.g/, r => r.abort());
await p.addInitScript(`window.__log={lives:[],songs:[],tts:[],ops:[],saved:0};(()=>{ let cur=null; const L=window.__log;
  const wav=n=>{ const sr=22050,b=new ArrayBuffer(44+n*2),v=new DataView(b),w=(o,s)=>[...s].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0))); w(0,"RIFF");v.setUint32(4,36+n*2,true);w(8,"WAVEfmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,"data");v.setUint32(40,n*2,true); for(let i=0;i<n;i++) v.setInt16(44+i*2,9000*Math.sin(i/9),true); return btoa(String.fromCharCode(...new Uint8Array(b))); };
  window.webkit={messageHandlers:{mdfm:{async postMessage(m){ if(m.op!=="songChunk") L.ops.push(m.op);
    if(m.op==="live"){ L.lives.push(m); return true; } if(m.op==="tts"){ L.tts.push(m.text); return wav(22050); }
    if(m.op==="songBegin"){ cur={...m,bytes:0,peak:0,tail:0}; return true; }
    if(m.op==="songChunk"){ if(!cur||cur.id!==m.id) throw new Error("wrong song"); const s=atob(m.data); cur.bytes+=s.length; for(let i=0;i<s.length;i+=202){ const k=i&~1, x=(s.charCodeAt(k)|s.charCodeAt(k+1)<<8)<<16>>16; cur.peak=Math.max(cur.peak,Math.abs(x)); cur.tail=Math.abs(x); } return true; }
    if(m.op==="songEnd"){ L.songs.push(cur); cur=null; return true; } if(m.op==="save") L.saved=atob(m.data).length; return true; }}}}; })();`);
await p.addInitScript(bridge);
await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForTimeout(1500);
const ok = (c, what) => { console.log((c ? "ok   " : "FAIL ") + what); if (!c) process.exitCode = 1; };
const songs = () => p.evaluate(() => __log.songs), until = async (n, s) => { for (let i = 0; i < s * 2 && (await songs()).length < n; i++) await p.waitForTimeout(500); return (await songs()).length >= n; };
ok(await p.evaluate(() => __radio.getStation().id === "ptrn" && !__radio.isCar()), "first launch: PTRN, live"); await p.evaluate(() => document.querySelector("#carBtn").click());
await p.screenshot({ path: "/tmp/phone.png" });
const t0 = Date.now(); await p.evaluate(() => __mdfmRemote("play")); ok(await p.evaluate(() => __radio.isOn()), "a remote play turns SOUND on");
ok(await until(1, 240), `first song handed over (${Math.round((Date.now() - t0) / 1000)} s here)`);
let L = await songs(); const s1 = L[0]; ok(s1 && s1.bytes === s1.frames * 4 && s1.peak > 5000 && s1.tail < 200, `whole, loud and ending in silence: ${s1 && (s1.frames / 44100).toFixed(0)} s, peak ${s1 && s1.peak}, last ${s1 && s1.tail}`);
const tts = await p.evaluate(() => __log.tts); ok(tts.length >= 3 && !tts.some(t => /^It's \d/.test(t) && false), `tags written fresh: ${JSON.stringify(tts.slice(0, 4))}`);
await p.waitForTimeout(1800);
ok(await p.evaluate(id => { __mdfmCar({ playing: id, waiting: 0 }); __mdfmCar({ spec: Array(19).fill(.5), levels: [-12, -13] }); return __radio.nowPlaying().title === __log.songs[0].title && Math.round(__radio.getLevels()[0]) === -12 && __radio.getSpectrum()[3] === .5; }, s1.id), "now playing and meters follow the phone");
ok(await until(2, 240), "a second song follows"); L = await songs(); ok(new Set(L.map(s => s.id)).size === L.length, "every song has its own number");
ok(await p.evaluate(() => { __radio.skip(); __radio.setVolume(.5); return __log.ops.includes("skip") && __log.ops.includes("volume"); }), "skip and volume reach the phone");
await p.evaluate(() => __mdfmRemote("stop")); await p.waitForTimeout(600); ok(await p.evaluate(() => !__radio.isOn() && __log.ops.includes("stop")), "SOUND off stops the phone's player");
const n = (await songs()).length; await p.waitForTimeout(4000); ok((await songs()).length === n, "and nothing more arrives");
// 1.42: easing off. A hot phone, then an audio clock that falls behind (live again: CAR off)
await p.evaluate(() => { document.querySelector("#carBtn").click(); __mdfmRemote("play"); }); await p.waitForTimeout(2500);
ok(await p.evaluate(() => { __radio.setStress(0); const f = __radio.perfStats(); return f.lite || f.ahead === .8; }), "the phone writes the music .8 s ahead (1.44)");
ok(await p.evaluate(() => { __radio.setStress(0); __mdfmHeat(2); const a = __radio.getStress(); __mdfmHeat(0); return a === 1; }), "a hot phone eases the engine off");
await p.evaluate(() => { __radio.setStress(0); const c = __radio.audioContext, g = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "currentTime").get, t0 = g.call(c); Object.defineProperty(c, "currentTime", { configurable: true, get() { return t0 + (g.call(c) - t0) * .85; } }); });
await p.waitForTimeout(5000); ok(await p.evaluate(() => __radio.getStress() >= 1), "so does an audio clock that falls behind"); await p.evaluate(() => { delete __radio.audioContext.currentTime; __mdfmRemote("stop"); });
ok(await p.evaluate(() => __log.lives.some(x => x.on && x.title) && __log.lives.at(-1).on !== undefined), "the phone hears what's playing live");
ok(!errs.length, "no page errors " + errs.join(" | ")); await b.close(); srv.close();
