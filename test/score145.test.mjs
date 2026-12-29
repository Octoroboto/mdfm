// 1.45: PTRN's "Score & dark synth" genres and the instruments that came with them.
// On the strict fake Web Audio (test/_fakeaudio.mjs), against dist/mdfm.mjs. node --test test/*.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { FakeAudioContext, installGlobals } from "./_fakeaudio.mjs";
installGlobals(); globalThis.self = globalThis;
const { createMDFM } = await import("../dist/mdfm.mjs");
const G = ["darkscore", "warscore", "trailer", "battle", "dksynth", "horror", "spacesynth", "cyberpunk", "berlin", "ebm"];
const I = ["pad_swell", "pad_warchoir", "keys_coldpluck", "keys_dotarp", "keys_spicc", "lead_lone", "lead_theme", "bass_cold", "bass_trailpulse", "bass_subdrone", "kit_cold", "kit_trailer", "kit_war"];
// play(setup, secs, skipEvery): PTRN live for secs seconds on a fake clock; returns the styles and instruments heard
async function play(setup, secs, every = 12) { mock.timers.reset(); mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1.8e12 }); const ctx = new FakeAudioContext({ sampleRate: 48000 }), r = createMDFM({ audioContext: ctx, spots: false }), st = new Set(), ins = new Set(); r.setStation("ptrn"); setup(r);
  r.on("nowplaying", n => { st.add(n.style); for (const x of r.instrumentsNow(n)) if (x.key) ins.add(x.key); }); r.start(); for (let i = 0; i < secs * 20; i++) { ctx.currentTime += .05; mock.timers.tick(50); if (i % (every * 20) === every * 20 - 1) r.skip(); if (i % 20 === 0) await new Promise(setImmediate); } r.stop(); mock.timers.reset(); return { st, ins, r }; }
test("the ten genres and thirteen instruments are listed, in the Score families", () => {
  const r = createMDFM({ audioContext: new FakeAudioContext({ sampleRate: 48000 }), spots: false }), g = r.genreFamilies().find(f => f[0] === "score"), i = r.instrumentFamilies().find(f => f[0] === "score");
  assert.deepEqual(g[3], G); assert.deepEqual([...i[3]].sort(), [...I].sort()); const P = r.instrumentList().map(x => x[0]); for (const k of I) assert.ok(P.includes(k), k);
});
test("each new genre plays through whole songs (every section, fill and layer) without an error, on its own instruments", async () => {
  const all = new Set(); for (const k of G) { const { st, ins } = await play(r => r.setStationTypes("ptrn", Object.fromEntries(r.stationTypeList("ptrn").map(x => [x[0], x[0] === k]))), 130, 1e6); assert.ok(st.size === 1, `${k}: ${[...st]}`); for (const x of ins) all.add(x); }
  const heard = I.filter(k => all.has(k)); assert.ok(heard.length >= 9, `heard ${heard.join(", ")}`);
});
test("the instrument pad brings the new sounds into any genre", async () => {
  const w = { club: 0, pop: 0, hiphop: 0, soul: 0, world: 0, rock: 0, dream: 0, retro: 0, score: 1 }, { ins } = await play(r => { r.setInstrumentWeights(w); r.setStationTypes("ptrn", Object.fromEntries(r.stationTypeList("ptrn").map(x => [x[0], ["house", "boombap", "rock"].includes(x[0])]))); }, 120);
  assert.ok([...ins].filter(k => I.includes(k)).length >= 4, [...ins].join(", "));
});
