// 1.44: moving a control leaves no work behind, and a piece of the signal path is faded in or out, never cut.
// On the strict fake Web Audio (test/_fakeaudio.mjs), against dist/mdfm.mjs. node --test test/*.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { FakeAudioContext, FakeParam, installGlobals } from "./_fakeaudio.mjs";
installGlobals(); globalThis.self = globalThis;
// every automation call on a param, kept on the param: {k: what, t}
for (const k of ["setValueAtTime", "linearRampToValueAtTime", "exponentialRampToValueAtTime", "setTargetAtTime"]) { const f = FakeParam.prototype[k]; FakeParam.prototype[k] = function (v, t, c) { (this.ev ||= []).push({ k, t, v }); if (k === "setTargetAtTime") hot.add(this); return f.call(this, v, t, c); }; }
{ const f = FakeParam.prototype.cancelScheduledValues; FakeParam.prototype.cancelScheduledValues = function (t) { this.ev = (this.ev || []).filter(e => e.t < t); return f.call(this, t); }; }
const hot = new Set();   // params that ever got a setTargetAtTime
const { createMDFM } = await import("../dist/mdfm.mjs");
const sim = () => { mock.timers.reset(); mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.UTC(2026, 11, 22, 15, 20) }); hot.clear();
  const ctx = new FakeAudioContext({ sampleRate: 48000 }), r = createMDFM({ audioContext: ctx, spots: false });
  return { ctx, r, run: async sec => { for (let i = 0; i < Math.round(sec * 25); i++) { ctx.currentTime += .04; mock.timers.tick(40); await new Promise(setImmediate); } } }; };

test("after a long spell of moving SOUND, EQ, FX and STYLE, every glide has ended in a plain value and no param has piled up events", async () => {
  const { r, run } = sim(); r.setStation && r.setStation("ptrn"); r.start(); await run(1); hot.clear();
  const [a, b] = r.styleMixKeys().map(k => k[0]);
  for (let i = 0; i < 300; i++) { const v = Math.abs(Math.sin(i / 9)); r.setSound({ realism: v, warmth: v, width: v, room: v, rattle: v }); r.setEq({ ls: { gain: v * 6 }, p2: { gain: v * 4, freq: 2000 + v * 900 }, lc: { on: true, freq: 40 + v * 80 } }); r.setFx({ echo: v, phaser: v, filter: v }); r.setStyleMix({ [a]: v, [b]: 1 - v }); await run(.04); }
  const L = [...hot]; assert.ok(L.length > 20, `the controls glide (${L.length} params)`);
  for (const p of L) { if (!p._to && p._to !== 0) continue;   // an instrument's own note envelope, not a control
    assert.ok(p.ev.length <= 6, `a control's param keeps only its last glide (${p.ev.length} events)`); assert.equal(p.ev.at(-1).k, "setValueAtTime"); assert.equal(p.ev.at(-1).v, p._to); }
  r.stop(); mock.timers.reset();
});

test("a param already where it should be is sent nothing", async () => {
  const { r, run } = sim(); r.start(); await run(1); r.setSound({ warmth: .5 }); r.setEq({}); await run(1);   // (the first glide of a param is always sent)
  let n = 0; const f = FakeParam.prototype.setTargetAtTime; FakeParam.prototype.setTargetAtTime = function (...a) { n++; return f.apply(this, a); };
  try { r.setSound({ warmth: .5 }); r.setEq({}); assert.equal(n, 0); } finally { FakeParam.prototype.setTargetAtTime = f; } r.stop(); mock.timers.reset();
});

test("the effects, the EQ's cuts and the style stage fade in and out: nothing is unplugged the moment a control moves", async () => {
  const { ctx, r, run } = sim(); r.setStation && r.setStation("ptrn"); r.start(); await run(1); const k = r.styleMixKeys()[0][0];
  for (const go of [() => r.setFx({ echo: .5 }), () => r.setEq({ lc: { on: true } }), () => r.setStyleMix({ [k]: .5 }), () => r.setEq({ lc: { on: false } }), () => r.resetFx()]) { const n = ctx.disconnects; go(); assert.equal(ctx.disconnects, n, String(go)); await run(1); }
  await run(4); assert.equal(r._fxState().inPath, false, "at zero the effects are out of the path again"); r.stop(); mock.timers.reset();
});

test("setAhead: the phone's page schedules further ahead with MIX closed, and STRESS adds a quarter second", () => {
  const { r } = sim(); assert.equal(r.perfStats().ahead, .25); r.setAhead(.8); assert.equal(r.perfStats().ahead, .8); r.setLite(true); assert.equal(r.perfStats().ahead, .5); r.setStress(1); assert.equal(r.perfStats().ahead, .75); mock.timers.reset();
});
