/* MDFM for iPhone and iPad: the page's side of the app bridge (0.1.0).
   RadioView.swift injects this before dist/radio.html's own scripts. It gives the page window.mdfmApp, the same bridge the Mac
   app has (apps/radio/src/main/preload.js), with only the parts a phone needs:
     tts(spec)      speaks a line with Apple's voices as audio (Speech.swift), so it plays inside the music
     live(s)        the live station started, stopped or changed song: keeps the app awake and fills in the lock screen
     carOut         takes CAR's finished songs for the phone's own player (RadioPlayer.swift; see opts.carOut in src/engine.js)
    onCarState(f)  what the player is doing: {playing, waiting, spec, levels}
     onHeat(f)      how hot the phone is (0 fine .. 3 critical)
     onRemote(f)    lock screen, headphone and CarPlay buttons: "play" | "stop" | "toggle" | "skip"
     saveFile(b, n) opens the share sheet with the file
   Everything goes through one message handler, "mdfm", whose postMessage returns a promise with Swift's reply. */
(() => {
  const send = m => window.webkit.messageHandlers.mdfm.postMessage(m);
  let carF = null, remoteF = null, heatF = null, queued = [];
  // 1.42: the app plays the live station, exactly as the artifact does (its instruments, blends and song lengths). 0.1.0 started
  // with CAR on, which plays songs one at a time with no blends: switch that off once. After that CAR is the listener's choice.
  try { if (localStorage.getItem("mdfmPhone") !== "2") { localStorage.setItem("mdfmPhone", "2"); localStorage.setItem("mdfmCar", "0"); localStorage.setItem("mdfmStation", "ptrn"); } } catch (e) {}
  // toB64(u8) / fromB64(s): bytes <-> base64, in 32 KB pieces (fromCharCode has an argument limit). Messages can't carry raw bytes.
  const toB64 = u8 => { let s = ""; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); };
  const fromB64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
  // pcm16(l, r, a, z): frames a..z as interleaved little-endian 16-bit stereo, with a little triangular dither so quiet fades stay smooth
  const pcm16 = (l, r, a, z) => { const o = new Int16Array((z - a) * 2); for (let i = a, k = 0; i < z; i++) for (const c of [l, r]) { const v = c[i] * 32767 + Math.random() - Math.random(); o[k++] = v > 32767 ? 32767 : v < -32768 ? -32768 : Math.round(v); } return new Uint8Array(o.buffer); };
  const FRAMES = 131072;   // frames per message: half a megabyte of sound, so no single message stalls the page for long
  const carOut = {
    depth: 4,   // songs kept waiting after the one playing: about five to ten minutes if iOS stops the page while the phone is locked
    async add(s) {
      const n = s.left.length, np = s.np || {};
      await send({ op: "songBegin", id: s.id, sampleRate: s.sampleRate, frames: n, title: String(np.title || "MDFM"), artist: String(np.artist || ""), style: String(np.style || ""), station: String(np.station || "mdfm") });
      for (let a = 0; a < n; a += FRAMES) await send({ op: "songChunk", id: s.id, data: toB64(pcm16(s.left, s.right, a, Math.min(n, a + FRAMES))) });
      await send({ op: "songEnd", id: s.id });
    },
    clear() { send({ op: "clear" }); },   // the mix changed: drop the songs still waiting
    skip() { send({ op: "skip" }); },
    stop(fade) { send({ op: "stop", fade: +fade || 0 }); },
    volume(v) { send({ op: "volume", value: Math.max(0, Math.min(1, +v || 0)) }); },
  };
  window.mdfmApp = {
    phone: true, autoplay: false, carOut,
    // live({on, title, artist, station}): the live station's state, so the phone keeps the app awake while it plays, shows the
    // song on the lock screen and sends its buttons here (RadioPlayer.setLive)
    live(s) { send({ op: "live", on: !!s.on, title: String(s.title || ""), artist: String(s.artist || ""), station: String(s.station || "") }); },
    tts: async spec => fromB64(await send({ op: "tts", text: String(spec.text || ""), voice: String(spec.voice || ""), rate: +spec.rate || 1, pitch: +spec.pitch || 1 })),
    onHeat(f) { heatF = f; },
    onCarState(f) { carF = f; }, onRemote(f) { remoteF = f; for (const c of queued) f(c); queued = []; },
    async saveFile(bytes, name) { const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); await send({ op: "save", name: String(name || "MDFM.mp3"), data: toB64(u) }); return { path: String(name || "MDFM.mp3") }; },
  };
  // While a finger is on a dial, fader or pad, the phone's own scrolling is off, so the page can't slide under it.
  const GRIP = ".mx-k,.mx-ft,.mx-num .lcd,.mx-padbox,.mx-eqg,.mx-xy,.mx-pfpad,[data-roll],.rd-knob"; let grip = 0;
  addEventListener("pointerdown", e => { if (e.target.closest && e.target.closest(GRIP) && !grip++) send({ op: "grip", on: true }); }, true);
  for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, () => { if (grip) { grip = 0; send({ op: "grip", on: false }); } }, true);
  // Swift calls these three.
  window.__mdfmCar = st => { if (carF) carF(st); };
  window.__mdfmHeat = h => { if (heatF) heatF(h); };
  window.__mdfmRemote = c => { if (remoteF) remoteF(c); else queued.push(c); };
})();
