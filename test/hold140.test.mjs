// 1.40: held PERFORM pads (perfHold / perfRelease) and CAR with a native player (opts.carOut).
// On the strict fake Web Audio (test/_fakeaudio.mjs), against dist/mdfm.mjs. Run: node scripts/build.mjs, then node --test test/*.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { FakeAudioContext, installGlobals } from "./_fakeaudio.mjs";
installGlobals(); globalThis.self = globalThis;
const { createMDFM } = await import("../dist/mdfm.mjs");
// sim(): fake clock and a fresh radio on PTRN; run(sec) advances both in 10 ms steps
function sim() {
  mock.timers.reset(); mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: new Date(2026, 11, 22, 9, 0).getTime() });
  const ctx = new FakeAudioContext({ sampleRate: 48000 }), r = createMDFM({ audioContext: ctx, spots: false });
  const run = async sec => { for (let i = 0; i < Math.round(sec * 100); i++) { ctx.currentTime += .01; mock.timers.tick(10); if (i % 4 === 0) await new Promise(setImmediate); } };
  return { ctx, r, run };
}
const IDS = ["kick", "clap", "hat", "ohat", "perc", "stab", "brass", "crash", "bass", "keys", "lead", "pad"];
test("a press sounds within 5 ms; with SNAP it waits for the next 16th; nothing plays with SOUND off", async () => {
  const { ctx, r, run } = sim(); r.setStation("ptrn"); assert.equal(r.perfHold("kick"), null); r.start(); await run(3.013);
  const hits = []; r.on("pad", e => hits.push(e));
  for (const id of IDS) { const n = r.perfHold(id); assert.ok(n, id); assert.ok(hits.at(-1).t - ctx.currentTime < .0051, id); r.perfRelease(n); }
  const n = r.perfHold("kick", { snap: true }), bpm = r.nowPlaying().bpm; assert.ok(hits.at(-1).t - ctx.currentTime <= 15 / bpm + .02); r.perfRelease(n); assert.equal(r.perfHold("nope"), null); mock.timers.reset();
});
test("holding keeps playing in time; letting go stops it; several pads at once; SOUND off lets go", async () => {
  const { ctx, r, run } = sim(); r.setStation("ptrn"); r.start(); await run(3);
  const hits = []; r.on("pad", e => hits.push(e)); const h = r.perfHold("hat"), l = r.perfHold("lead"), c = r.perfHold("crash"); await run(3);
  const beat = 60 / r.nowPlaying().bpm, hat = hits.filter(x => x.id === "hat"); assert.ok(hat.length >= 3 / (beat / 4) * .8, `${hat.length} hats`);
  for (let i = 2; i < hat.length; i++) assert.ok(Math.abs(hat[i].t - hat[i - 1].t - beat / 4) < .012, "even 16ths");
  assert.ok(hits.filter(x => x.id === "lead").length > 3); assert.equal(hits.filter(x => x.id === "crash").length, 1);
  assert.equal(r.perfRelease(h), true); assert.equal(r.perfRelease(h), false); const n = hits.filter(x => x.id === "hat").length; await run(1); assert.equal(hits.filter(x => x.id === "hat").length, n);
  r.stop(); await run(.1); const m = hits.length; await run(1); assert.equal(hits.length, m); assert.equal(r.perfRelease(), false); assert.ok(c && l); mock.timers.reset();
});
test("held chords and riffs play on every station without errors", async () => {
  for (const st of ["mdfm", "cluk", "ptlk"]) { const { r, run } = sim(); r.setStation(st); r.start(); await run(2); const L = IDS.map(id => r.perfHold(id)); await run(3); assert.ok(L.every(Boolean), st); assert.equal(r.perfRelease(), true); await run(1); r.stop(); await run(1); }
  mock.timers.reset();
});
test("carOut: songs go to the native player, the reports drive it, and pads say no while it plays", async () => {
  const { r, run } = sim(), got = []; let stops = 0, clears = 0, skips = 0, vol = null;
  const buf = { duration: 11.2, sampleRate: 44100, getChannelData: () => new Float32Array(11.2 * 44100) }, was = globalThis.OfflineAudioContext;
  globalThis.OfflineAudioContext = class extends FakeAudioContext { constructor(c, n, sr) { super({ sampleRate: sr }); } startRendering() { return Promise.resolve(buf); } };
  try {
    r.setProviders({ carOut: { depth: 2, add: async s => { got.push(s); }, stop() { stops++; }, clear() { clears++; }, skip() { skips++; }, volume(v) { vol = v; } } });
    r.setStation("cluk"); r.setCar(true); r.start(); await run(4); assert.equal(got.length, 3, "one playing and two waiting"); assert.equal(got[0].left.length, 441000); assert.equal(vol > 0, true);
    assert.equal(r.perfHold("kick"), null); r.carState({ playing: got[1].id, waiting: 1, levels: [-9, -8] }); assert.equal(r.nowPlaying().title, got[1].np.title); assert.equal(r.getLevels()[0], -9);
    await run(2); assert.equal(got.length, 4); assert.equal(new Set(got.map(s => s.id)).size, 4); r.skip(); assert.equal(skips, 1);
    // 1.41: a change of instruments drops the waiting songs and makes new ones; playFresh starts over from the live station
    const n = got.length; r.carState({ playing: got.at(-3).id, waiting: 2 }); await run(5); assert.equal(got.length, n); r.setInstruments({ kit_classic: false }); await run(6); assert.equal(clears, 1); assert.equal(got.length, n + 2);
    const st = stops; assert.equal(r.playFresh(), true); assert.equal(stops, st + 1); assert.ok(r.isCar()); await run(4);
    r.setCar(false); assert.ok(stops > 0); await run(1); assert.ok(r.perfHold("kick")); r.stop(); await run(1);
  } finally { globalThis.OfflineAudioContext = was; mock.timers.reset(); }
});
