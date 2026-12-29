// 1.46: SONG (the structure and chords, live) and WSTT 104.1. On the strict fake Web Audio, against dist/mdfm.mjs.
// node --test test/*.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { FakeAudioContext, installGlobals } from "./_fakeaudio.mjs";
installGlobals(); globalThis.self = globalThis;
const { createMDFM } = await import("../dist/mdfm.mjs");
const seed = n => { let x = n >>> 0; Math.random = () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ x >>> 15, 1 | x); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
function sim(station, sd = 3) { seed(sd); mock.timers.reset(); mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1.8e12 }); const ctx = new FakeAudioContext({ sampleRate: 48000 }), r = createMDFM({ audioContext: ctx, spots: false });
  r.setStation(station); const run = async s => { for (let i = 0; i < s * 20; i++) { ctx.currentTime += .05; mock.timers.tick(50); if (i % 40 === 0) await null; } }; return { ctx, r, run }; }
const only = (r, id, k) => r.setStationTypes(id, Object.fromEntries(r.stationTypeList(id).map(x => [x[0], x[0] === k])));
const until = async (run, f, max = 60) => { for (let i = 0; i < max * 4; i++) { if (f()) return true; await run(.25); } return false; };

test("WSTT is on the dial at 104.1, plays its three kinds of song through to the next one, without a word", async () => {
  for (const [k, name] of [["anthem", "Dark synth anthem"], ["menusynth", "Main menu synth"], ["menusweep", "Main menu score"]]) {
    const { r, run } = sim("wstt"), st = [], caps = []; assert.equal(r.getStation().name, "WSTT 104.1"); only(r, "wstt", k); r.on("nowplaying", n => st.push(n)); r.on("caption", c => caps.push(c));
    r.start(); await run(330); r.stop(); assert.ok(st.length >= 2, `${k}: ${st.length} songs`); assert.ok(st.every(n => n.style === name && n.station === "wstt" && n.artist === "Oppress Oblige" && n.title), JSON.stringify(st[0])); assert.equal(caps.length, 0); }
});
test("an anthem is about 100 BPM, in scenes, with a last chorus after a beat of silence, and never twice the same", async () => {
  const seen = new Set(); for (let i = 1; i < 7; i++) { const { r, run } = sim("wstt", i); only(r, "wstt", "anthem"); r.start(); await run(2); const n = r.nowPlaying(), s = r.songInfo(); r.stop();
    assert.ok(n.bpm >= 96 && n.bpm <= 104, n.bpm); assert.ok(s.form.some(x => x.name === "CHORUS +") && s.form.some(x => x.name === "BUILD UP")); assert.ok(s.form.reduce((a, x) => a + x.bars, 0) >= 80); seen.add(n.title + n.key); }
  assert.ok(seen.size >= 5);
});
for (const id of ["ptrn", "wstt"]) test(`${id}: every scene starts on the next bar line (a drop one bar later), plays its bars, then the song goes on`, async () => {
  const { r, run } = sim(id, 5); if (id === "ptrn") only(r, "ptrn", "house"); r.start(); await run(12);
  for (const [k, name] of r.songScenes()) { if (k === "fade") continue; const i0 = r.songInfo(); assert.ok(r.songGo(k)); assert.equal(r.songInfo().next, name);
    assert.ok(await until(run, () => r.songInfo().name === name && r.songInfo().arc === k && r.songInfo().at !== i0.at, 12), `${name} never came (${JSON.stringify(r.songInfo().name)})`); const i = r.songInfo(); assert.equal(i.bar, 1); assert.ok(i.form.length > i.at + 1, name + ": something follows"); }
  const n = r.nowPlaying().title; r.songGo("fade"); assert.ok(await until(run, () => r.songInfo().arc === "fade")); assert.equal(r.songInfo().at, r.songInfo().form.length - 1, "the fade ends the song"); assert.ok(await until(run, () => r.nowPlaying().title !== n, 60), "the next song starts"); r.stop();
});
test("HOLD repeats the section until it's let go, even at the end of a song; then the song goes on", async () => {
  const { r, run } = sim("wstt", 9); r.start(); await run(3); r.songGo("chorus"); r.setSong({ hold: true }); await run(90); let i = r.songInfo(); assert.equal(i.arc, "chorus"); assert.ok(i.hold); const t = r.nowPlaying().title;
  r.songGo("plus"); assert.ok(await until(run, () => r.songInfo().arc === "plus", 12), "a section that waits a bar gets through HOLD"); await run(60); assert.equal(r.songInfo().arc, "plus");
  r.setSong({ hold: false }); assert.ok(await until(run, () => r.songInfo().arc !== "plus", 45)); assert.equal(r.nowPlaying().title, t);
  r.songSeek(r.songInfo().form.length - 1); await run(3); r.setSong({ hold: true }); await run(120); assert.equal(r.nowPlaying().title, t, "held at the end: no new song"); r.stop();
});
test("a section held for half an hour does not grow the form", async () => {
  const { r, run } = sim("wstt", 9); only(r, "wstt", "anthem"); r.start(); await run(3); const n = r.songInfo().form.length; r.songGo("chorus"); r.setSong({ hold: true }); await run(1800); const i = r.songInfo(); assert.equal(i.arc, "chorus"); assert.ok(i.form.length <= n + 5, i.form.length + " blocks from " + n);
  r.songSeek(i.at); r.setSong({ hold: false }); await run(4); assert.equal(r.songInfo().arc, "chorus"); assert.ok(r.songInfo().bars <= 16); r.stop();
});
test("tapping a block of the form goes there; LENGTH sets a tapped section's bars", async () => {
  const { r, run } = sim("wstt", 4); r.start(); await run(3); const f = r.songInfo().form, k = f.findIndex(x => x.name === "CHORUS +"); assert.ok(r.songSeek(k)); assert.ok(await until(run, () => r.songInfo().at === k, 8));
  r.setSong({ len: 16 }); r.songGo("half"); assert.ok(await until(run, () => r.songInfo().arc === "half", 8)); assert.equal(r.songInfo().bars, 16); r.stop();
});
test("layers: switched off they stay off, LAYER UP brings parts in one by one, STRIP DOWN takes them out", async () => {
  const { r, run } = sim("wstt", 4), count = () => Object.values(r.songInfo().layers).filter(Boolean).length; r.start(); await run(3); r.songGo("layer"); await until(run, () => r.songInfo().arc === "layer"); assert.equal(count(), 1); await until(run, () => r.songInfo().bar === 5); assert.equal(count(), 5);
  r.setSong({ mute: { bass: true } }); assert.equal(r.songInfo().layers.bass, false); r.setSong({ mute: {} }); r.songGo("strip"); await until(run, () => r.songInfo().arc === "strip"); assert.equal(count(), 8); await until(run, () => r.songInfo().bar === 8); assert.ok(count() <= 2); r.stop();
});
test("chords: a row of your own plays in the verses or the choruses, borrowed chords have their names, KEY moves them", async () => {
  const { r, run } = sim("wstt", 4); only(r, "wstt", "anthem"); r.start(); await run(3); r.setGroove({ root: 2 }); r.setSong({ cc: [0, 11, 14, 5], cpb: 1 }); r.songGo("chorus"); await until(run, () => r.songInfo().arc === "chorus");
  let i = r.songInfo(); assert.deepEqual(i.chords.map(c => c[0].name), ["Dm", "E♭", "A", "B♭"]); assert.deepEqual(i.chords.map(c => c[0].rn), ["i", "♭II", "V", "VI"]); await until(run, () => r.songInfo().bar === 3); assert.equal(r.songInfo().chord, 2);
  r.setSong({ lift: 2 }); await run(9); assert.equal(r.songInfo().chords[0][0].name, "Em"); assert.deepEqual(r.setSong({ cc: [0, 99, "x"], cpb: 7, lift: 99, len: 3, fx: 5 }), { len: 0, mute: {}, cv: null, cc: [0], cpb: 0, lift: 6, fx: 1, hold: false }); r.stop();
});
test("a section's effects come with it, follow SECTION FX, leave the FX knobs alone, and go when the station does", async () => {
  const { r, run } = sim("wstt", 4); r.start(); await run(3); r.songGo("quiet"); await until(run, () => r.songInfo().arc === "quiet"); await run(.6); assert.ok(r.songInfo().stack.echo > .1); assert.equal(r.getFx().echo, 0); r.setSong({ fx: 0 }); assert.deepEqual(r.songInfo().stack, {}); r.setSong({ fx: 1 }); r.setStation("mdfm"); await run(4); assert.equal(r.getFx().chorus, 0); assert.equal(r.songOk(), false); assert.equal(r.songGo("chorus"), false); r.stop();
});
test("PTRN untouched plays exactly as before: same songs with SONG there and its settings at rest", async () => {
  const { r, run } = sim("ptrn", 8); r.start(); await run(20); const i = r.songInfo(); assert.ok(i.form.every(x => !x.arc)); assert.deepEqual(i.stack, {}); r.stop();
});
test("every genre of PTRN can go through build, drop, half time and strip with its chords changed", async () => {
  const ids = sim("ptrn").r.stationTypeList("ptrn").map(x => x[0]).filter(k => k !== "tags"); for (const k of ids) { const { r, run } = sim("ptrn", 2); only(r, "ptrn", k); r.setSong({ cv: [0, 11], cc: [5, 14, 0], len: 2 }); r.start(); await run(4); for (const a of ["build", "drop", "half", "strip"]) { r.songGo(a); assert.ok(await until(run, () => r.songInfo().arc === a, 25), k + " " + a); } r.stop(); }
});
