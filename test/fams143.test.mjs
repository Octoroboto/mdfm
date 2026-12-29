// 1.43: the genre and instrument families, their weights, and the new genres.
// On the strict fake Web Audio (test/_fakeaudio.mjs), against dist/mdfm.mjs. Run: node scripts/build.mjs, then node --test test/*.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { FakeAudioContext, installGlobals } from "./_fakeaudio.mjs";
installGlobals(); globalThis.self = globalThis;
const { createMDFM } = await import("../dist/mdfm.mjs");
const mk = () => createMDFM({ audioContext: new FakeAudioContext({ sampleRate: 48000 }), spots: false });
const NEW = ["hyperpop", "dancepop", "kpop", "futurebass", "deephouse", "proghouse", "hardstyle", "jersey"];
test("every PTRN genre is in exactly one family, and every instrument too; the REAL pack is in neither list", () => {
  const r = mk(), G = r.genreFamilies().flatMap(f => f[3]), L = r.stationTypeList("ptrn").map(x => x[0]); assert.equal(new Set(G).size, G.length); assert.deepEqual([...G].sort(), L.filter(k => k !== "tags").sort()); assert.equal(L.at(-1), "tags"); for (const k of NEW) assert.ok(L.includes(k), k);
  const I = r.instrumentFamilies().flatMap(f => f[3]), P = r.instrumentList().map(x => x[0]); assert.equal(new Set(I).size, I.length); assert.deepEqual([...I].sort(), [...P].sort()); assert.ok(!P.some(k => /grand|rockgtr|finger|studio/.test(k)));
});
// tally(r, n): the families of n PTRN tracks in a row (skipping through the live station)
async function tally(setup, secs = 200) { mock.timers.reset(); mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1.8e12 }); const ctx = new FakeAudioContext({ sampleRate: 48000 }), r = createMDFM({ audioContext: ctx, spots: false }), by = {}, inst = {}; setup(r); r.setStation("ptrn");
  const F = r.genreFamilies(), key = Object.fromEntries(r.stationTypeList("ptrn").map(x => [x[1], x[0]])), IF = r.instrumentFamilies(); r.on("nowplaying", n => { const f = F.find(f => f[3].includes(key[n.style])); by[f ? f[0] : "?"] = (by[f ? f[0] : "?"] || 0) + 1; for (const x of r.instrumentsNow(n)) if (x.key) { const g = IF.find(g => g[3].includes(x.key)); if (g) inst[g[0]] = (inst[g[0]] || 0) + 1; } });
  r.start(); for (let i = 0; i < secs * 20; i++) { ctx.currentTime += .05; mock.timers.tick(50); if (i % 60 === 59) r.skip(); if (i % 20 === 0) await new Promise(setImmediate); } r.stop(); mock.timers.reset(); return { by, inst }; }
test("the weights steer what plays: a family at 0 never comes up, one turned up comes up most", async () => {
  const { by } = await tally(r => r.setGenreWeights({ house: 0, rave: .1, bass: .1, pop: 1, hiphop: .1, chill: 0, soul: 0, latin: 0, rock: 0, goth: 0, score: 0 })), n = Object.values(by).reduce((a, b) => a + b, 0); assert.ok(n > 12, `${n} tracks`); assert.ok(by.pop / n > .5, JSON.stringify(by)); for (const k of ["house", "chill", "soul", "latin", "rock", "goth"]) assert.ok(!by[k], k);
});
test("the instrument weights steer the sounds", async () => {
  const w = { club: 0, pop: 0, hiphop: 0, soul: 0, world: 0, rock: 0, dream: 1, retro: 0, score: 0 }, a = await tally(() => {}), b = await tally(r => r.setInstrumentWeights(w)), share = x => (x.inst.dream || 0) / Object.values(x.inst).reduce((p, q) => p + q, 0);
  assert.ok(share(b) > share(a) + .2, `${share(a).toFixed(2)} -> ${share(b).toFixed(2)}`);
});
test("the new genres play live for a while without errors, and weights are clamped and kept in a MIX file", async () => {
  await tally(r => r.setStationTypes("ptrn", Object.fromEntries(r.stationTypeList("ptrn").map(x => [x[0], NEW.includes(x[0])]))), 100); const r = mk(); assert.equal(r.setGenreWeights({ goth: 7, nope: 1 }).goth, 1); r.setGenreWeights({ goth: .25 }); assert.equal(r.getSettings().genreMix.goth, .25);
});
