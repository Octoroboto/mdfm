// Pictures of every MIX tab on the phone page as an iPhone 13 Pro shows it, WITH its notch (47 px) and home bar (34 px), which a
// desktop browser reports as 0 (that hid a bug until 1.44). Also lists text that is cut off or off the screen.
// Fails if anything covers the buttons above the tabs. Run: node scripts/build.mjs, then OUT=folder node test/shots.mjs
import { chromium } from "playwright";
import fs from "fs";
// the phone page at iPhone 13 Pro size WITH its notch (47 px) and home bar (34 px), and a wide iPhone-like font
const src=fs.readFileSync(process.env.PG||"dist/phone.html","utf8").replace(/env\(safe-area-inset-top(,\s*0px)?\)/g,"47px").replace(/env\(safe-area-inset-bottom(,\s*0px)?\)/g,"34px"); fs.writeFileSync("/tmp/pn.html",src);
const b=await chromium.launch({args:["--autoplay-policy=no-user-gesture-required"]}), c=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true}), p=await c.newPage();
p.on("pageerror",e=>console.log("ERR",e.message)); await p.route(/fonts\.g/,r=>r.abort()); await p.goto("file:///tmp/pn.html"); await p.waitForTimeout(700);
await p.evaluate(()=>{document.querySelector("#sndOn").click();document.querySelector("#tuneOn").click();}); await p.waitForTimeout(1500);
const O=process.env.OUT||"/tmp/sh"; fs.mkdirSync(O,{recursive:true});
const secs=await p.evaluate(()=>[...document.querySelectorAll(".mx-tabs [data-tab]")].map(t=>t.dataset.tab));
await p.evaluate(()=>{const h=document.querySelector(".mx-head");scrollTo(0,h.getBoundingClientRect().top+scrollY-120)}); await p.waitForTimeout(200); await p.screenshot({path:O+"/0head.png"});
const hid=await p.evaluate(()=>[...document.querySelectorAll(".mx-head button")].filter(b=>{ if(!b.checkVisibility()) return false; const r=b.getBoundingClientRect(), e=document.elementFromPoint(r.left+r.width/2,r.bottom-6); return !b.contains(e); }).map(b=>b.textContent)); if(hid.length){ console.log("COVERED",hid.join()); process.exitCode=1; }
for(const k of secs){ await p.evaluate(k=>document.querySelector(`.mx-tabs [data-tab="${k}"]`).click(),k); await p.waitForTimeout(350);
  const bad=await p.evaluate(k=>{ const s=document.querySelector(`.mx-sec[data-sec="${k}"]`), out=[]; for(const e of s.querySelectorAll("button,h4,h5,small,output,label,summary,select,.mx-v")){ if(!e.checkVisibility()||!e.offsetWidth) continue; const r=e.getBoundingClientRect(); if(r.right>391||r.left<-1) out.push(["OFFSCREEN",e.textContent.trim().slice(0,30),Math.round(r.left),Math.round(r.right)]); else if(e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=="inline"&&e.clientWidth) out.push(["CLIPPED",e.tagName,e.className.slice(0,20),e.textContent.trim().slice(0,30),e.scrollWidth-e.clientWidth]); if(e.matches("button")&&(r.height<36||r.width<36)) out.push(["SMALL",e.textContent.trim().slice(0,20)||e.getAttribute("aria-label"),Math.round(r.width),Math.round(r.height)]); } return [s.scrollHeight,document.documentElement.scrollWidth,...out.slice(0,14).map(x=>x.join(" | "))]; },k);
  console.log(k,JSON.stringify(bad)); await p.evaluate(()=>{const h=document.querySelector(".mx-head");scrollTo(0,h.getBoundingClientRect().top+scrollY-60)}); await p.waitForTimeout(150); await p.screenshot({path:`${O}/${k}1.png`}); await p.evaluate(()=>scrollBy(0,600)); await p.waitForTimeout(200); await p.screenshot({path:`${O}/${k}2.png`}); }
await b.close();
