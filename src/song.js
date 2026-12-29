/* SONG (1.46): MIX's tab for the structure and the chords of the song on air, on PTRN and WSTT (see SONG in src/engine.js).
     the form       every section of the song as a block, as wide as it is long; the one playing fills up. Tap one to go there
     SECTIONS       twelve scenes; a tap plays that one from the next bar line, then the song goes on. HOLD repeats what is playing.
                    LENGTH: how many bars a tapped section runs (AUTO: its own)
     CHORDS         the row of the verses and of the choruses: pick a slot, then a chord. Rows to start from, a dice, bars per
                    chord, and KEY up or down
     LAYERS         parts switched off in every section; a lamp shows which are sounding now
     SECTION FX     how much of each section's own effects, filter and room is used
   mountSong(radio, box, {store}): fills box and wires it; store {get, set}: where the settings are kept (default localStorage
   "mdfmSong", {stationId: settings}; HOLD is never kept). Returns {paint, reset, moved}. It asks the engine what is playing six times a
   second, and only while the tab can be seen. */
function mountSong(radio, box, { store = null } = {}) {
  const doc = box.ownerDocument, KEY = "mdfmSong", esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const st = store || { get() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }, set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} } };
  const saved = (v => v && typeof v === "object" && !Array.isArray(v) ? v : {})(st.get()), sid = () => radio.getStation && radio.getStation() ? radio.getStation().id : "mdfm", ids = ["ptrn", "wstt"];
  for (const id of ids) if (saved[id] && typeof saved[id] === "object") { const { hold, ...v } = saved[id]; radio.setSong(v, id); }
  const SC = radio.songScenes(), LY = radio.songLayers(), RW = radio.songRows();
  let scope = "cv", slot = 0;   // which row is being edited, and which slot of it
  box.innerHTML = `<p class="sg-off" hidden>These controls work on PTRN 101.1 and WSTT 104.1.</p><div class="sg-in">` +
    `<div class="mx-card sg-now"><div class="sg-line"><b data-g="name">–</b><span data-g="bar"></span><span class="sg-next" data-g="next"></span></div><div class="sg-form" data-g="form" role="group" aria-label="The song's sections. Tap one to go there"></div></div>` +
    `<div class="mx-card"><div class="mx-ch"><h4>SECTIONS</h4><button type="button" class="btn mx-tg sg-hold" data-g="hold" aria-pressed="false" title="Repeat the section that is playing until you tap this again">HOLD</button></div>` +
    `<div class="sg-scenes">${SC.map(([k, n, t]) => `<button type="button" class="btn" data-sc="${k}" title="${esc(t)}">${esc(n)}</button>`).join("")}</div>` +
    `<div class="sg-row"><span id="sg-len">LENGTH</span><div class="sg-seg" role="group" aria-labelledby="sg-len">${[[0, "AUTO"], [2, "2"], [4, "4"], [8, "8"], [16, "16 bars"]].map(([v, l]) => `<button type="button" class="btn" data-len="${v}" aria-pressed="false">${l}</button>`).join("")}</div></div></div>` +
    `<div class="mx-card"><div class="mx-ch"><h4>CHORDS</h4><div class="sg-seg sg-scope" role="group" aria-label="Which sections">${[["cv", "VERSES"], ["cc", "CHORUSES"]].map(([v, l]) => `<button type="button" class="btn" data-scope="${v}" aria-pressed="false">${l}</button>`).join("")}</div></div>` +
    `<div class="sg-slots" data-g="slots" role="group" aria-label="The chords, in order. Pick one to change it"></div>` +
    `<div class="sg-pal" data-g="pal" role="group" aria-label="Chords to put in"></div>` +
    `<div class="sg-tools"><select class="sg-sel" data-g="row" aria-label="Chord rows to start from"><option value="">Start from…</option>${RW.map(([n], i) => `<option value="${i}">${esc(n)}</option>`).join("")}</select><button type="button" class="btn" data-g="dice" title="A new row by chance">ROLL</button><button type="button" class="btn" data-g="own" title="Back to the chords the song was written with">SONG'S</button></div>` +
    `<div class="sg-row"><span id="sg-cpb">BARS A CHORD</span><div class="sg-seg" role="group" aria-labelledby="sg-cpb">${[[0, "SONG"], [1, "1"], [2, "2"], [4, "4"]].map(([v, l]) => `<button type="button" class="btn" data-cpb="${v}" aria-pressed="false">${l}</button>`).join("")}</div></div>` +
    `<div class="sg-row"><span>KEY</span><div class="sg-step"><button type="button" class="btn" data-lift="-1" aria-label="Key down a half step">−</button><output data-g="lift" aria-live="polite">0</output><button type="button" class="btn" data-lift="1" aria-label="Key up a half step">+</button></div></div></div>` +
    `<div class="mx-card"><h4>LAYERS</h4><div class="sg-layers">${LY.map(([k, l]) => `<button type="button" class="btn" data-ly="${k}" aria-pressed="true" title="${esc(l)}: tap to switch this part off or on in every section"><i aria-hidden="true"></i>${esc(l)}</button>`).join("")}</div></div>` +
    `<div class="mx-card"><h4>SECTION FX</h4><label class="mx-morph sg-fx"><span>AMOUNT</span><input type="range" min="0" max="100" step="1" data-g="fx" aria-label="How much of each section's own effects"><output data-g="fxv"></output></label><div class="sg-stack" data-g="stack"></div></div></div>`;
  const g = k => box.querySelector(`[data-g="${k}"]`), all = q => [...box.querySelectorAll(q)], txt = (e, t) => { if (e.textContent !== t) e.textContent = t; }, on = (e, v) => { v = String(!!v); if (e.getAttribute("aria-pressed") !== v) e.setAttribute("aria-pressed", v); };
  const keep = () => { for (const id of ids) { const { hold, ...v } = radio.getSong(id); saved[id] = v; } st.set(saved); };
  const set = v => { radio.setSong(v); keep(); paint(); };
  // the form strip and the chord row are only rebuilt when they change; a key says what is drawn
  let formKey = "", slotKey = "", palKey = "", info = null;
  const rowNow = () => { const s = radio.getSong(); return s[scope] ? [...s[scope]] : info && info.rows ? info.rows[scope].slice(0, 8).map(c => c.tok) : [0, 5, 3, 4]; };
  const ABBR = { "BUILD UP": "BUILD", "CHORUS +": "CH +", CHORUS: "CH", "BEAT DROP": "DROP", "HALF TIME": "HALF", "LAYER UP": "LAYER", "STRIP DOWN": "STRIP", "FADE OUT": "FADE", BRIDGE: "BRDG" };
  function paint() { const id = sid(), ok = radio.songOk(id); box.querySelector(".sg-off").hidden = ok; box.querySelector(".sg-in").hidden = !ok; if (!ok) return;
    const i = info = radio.songInfo(), live = i.on;
    txt(g("name"), live ? i.name : radio.isOn && radio.isOn() ? "Starting…" : "SOUND is off"); txt(g("bar"), live ? `bar ${i.bar} of ${i.bars}` : ""); txt(g("next"), live ? i.hold && !i.next ? "HOLD" : i.coming ? "next: " + i.coming : "next: a new song" : "");
    g("next").classList.toggle("due", !!i.next);
    const f = live ? i.form : [], fk = f.map(x => x.name + x.bars + x.held).join("|"), F = g("form");
    if (fk !== formKey) { formKey = fk; F.innerHTML = f.map((x, k) => `<button type="button" data-k="${k}" style="flex-grow:${x.held ? Math.min(8, x.bars) : x.bars}" title="${esc(x.name)}${x.held ? ", held" : ""}, ${x.bars} bars"${x.held ? ' class="held"' : ""}><span>${esc(ABBR[x.name] || x.name)}</span><i></i></button>`).join(""); }
    [...F.children].forEach((b, k) => { const p = k < i.at ? 1 : k > i.at ? 0 : (i.bar - 1) / Math.max(1, i.bars); b.classList.toggle("at", k === i.at); const v = p.toFixed(2); if (b.style.getPropertyValue("--p") !== v) b.style.setProperty("--p", v); });
    for (const b of all("[data-sc]")) { b.classList.toggle("at", live && b.dataset.sc === i.arc); b.classList.toggle("due", i.next === b.textContent); }
    on(g("hold"), i.hold); for (const b of all("[data-len]")) on(b, +b.dataset.len === i.len); for (const b of all("[data-cpb]")) on(b, +b.dataset.cpb === i.cpb); for (const b of all("[data-scope]")) on(b, b.dataset.scope === scope);
    // the chords: the row being edited, with their names in the key you hear; the one sounding is lit when this row is on
    const own = radio.getSong()[scope], row = rowNow(); slot = Math.min(slot, row.length - 1); const P = i.palette || null, nm = t => { const c = P && P.find(x => x.tok === t); return c || { name: "", rn: ["i", "ii", "III", "iv", "v", "VI", "VII"][t] || (t === 11 ? "♭II" : "V") }; };
    const sk = scope + row.join() + slot + !!own + (P ? P[0].name : ""), S = g("slots");
    if (sk !== slotKey) { slotKey = sk; S.innerHTML = row.map((t, k) => { const c = nm(t); return `<button type="button" class="btn" data-slot="${k}" aria-pressed="${k === slot}" aria-label="Chord ${k + 1}: ${esc(c.name || c.rn)}"><b>${esc(c.name || c.rn)}</b><small>${esc(c.rn)}</small></button>`; }).join("") + `<span class="sg-pmx">${row.length > 1 ? `<button type="button" class="btn sg-pm" data-more="-1" aria-label="One chord fewer">−</button>` : ""}${row.length < 8 ? `<button type="button" class="btn sg-pm" data-more="1" aria-label="One more chord">+</button>` : ""}</span>`; }
    const lit = live && i.scope === scope && (own || i.chords.length === row.length) ? i.chord : -1; for (const b of S.querySelectorAll("[data-slot]")) b.classList.toggle("at", +b.dataset.slot === lit);
    const pk = P ? P.map(c => c.name).join() : "-"; if (pk !== palKey) { palKey = pk; g("pal").innerHTML = (P || [0, 1, 2, 3, 4, 5, 6, 11, 14].map(t => ({ tok: t, ...nm(t) }))).map(c => `<button type="button" class="btn" data-tok="${c.tok}"><b>${esc(c.name || c.rn)}</b><small>${esc(c.rn)}</small></button>`).join(""); }
    for (const b of g("pal").children) b.classList.toggle("sel", +b.dataset.tok === row[slot]);
    on(g("own"), !own); txt(g("lift"), (i.lift > 0 ? "+" : i.lift < 0 ? "−" : "") + Math.abs(i.lift));
    for (const b of all("[data-ly]")) { on(b, !i.mute[b.dataset.ly]); b.classList.toggle("lit", live && !!i.layers[b.dataset.ly]); }
    const v = Math.round(i.fx * 100), R = g("fx"); if (+R.value !== v && doc.activeElement !== R) R.value = String(v); txt(g("fxv"), v + "%");
    const k = Object.entries(i.stack || {}); txt(g("stack"), !live ? "" : k.length ? k.map(([a, x]) => `${a} ${Math.round(x * 100)}`).join(" · ") : i.arc ? "nothing extra in this section" : "this section plays as the song was written"); }
  // taps
  box.addEventListener("click", e => { const b = e.target.closest("button"); if (!b || !box.contains(b)) return; const d = b.dataset;
    if (d.sc) { if (!radio.songGo(d.sc)) txt(g("next"), "turn SOUND on first"); else paint(); }
    else if (d.k != null) { radio.songSeek(+d.k); paint(); }
    else if (d.g === "hold") { radio.setSong({ hold: !radio.getSong().hold }); paint(); }
    else if (d.len != null) set({ len: +d.len });
    else if (d.cpb != null) set({ cpb: +d.cpb });
    else if (d.scope) { scope = d.scope; slot = 0; paint(); }
    else if (d.slot != null) { slot = +d.slot; paint(); }
    else if (d.tok != null) { const r = rowNow(); r[slot] = +d.tok; slot = (slot + 1) % r.length; set({ [scope]: r }); }
    else if (d.more) { const r = rowNow(); if (+d.more > 0) { r.push(r[0]); slot = r.length - 1; } else r.pop(); set({ [scope]: r }); }
    else if (d.g === "dice") { const L = [0, 2, 3, 4, 5, 6, 11, 14], n = [4, 4, 4, 8][Math.floor(Math.random() * 4)], r = [Math.random() < .75 ? 0 : 5]; while (r.length < n) { const t = L[Math.floor(Math.random() * L.length)]; if (t !== r[r.length - 1]) r.push(t); } if (Math.random() < .5) r[n - 1] = 14; slot = 0; set({ [scope]: r }); }
    else if (d.g === "own") { slot = 0; set({ [scope]: null }); }
    else if (d.lift) set({ lift: radio.getSong().lift + +d.lift });
    else if (d.ly) { const m = radio.getSong().mute; if (m[d.ly]) delete m[d.ly]; else m[d.ly] = true; set({ mute: m }); } });
  g("row").addEventListener("change", e => { const r = RW[+e.target.value]; if (e.target.value !== "" && r) { slot = 0; set({ [scope]: r[1] }); } e.target.value = ""; });
  g("fx").addEventListener("input", e => { radio.setSong({ fx: +e.target.value / 100 }); txt(g("fxv"), e.target.value + "%"); }); g("fx").addEventListener("change", () => { keep(); g("fx").blur(); paint(); });
  if (radio.on) { radio.on("station", () => { formKey = slotKey = palKey = ""; paint(); }); radio.on("mixfile", e => { if (e && e.phase === "done") { keep(); paint(); } }); }
  setInterval(() => { if (doc.hidden || !box.offsetParent) return; paint(); }, 160);
  const DEF = JSON.stringify({ len: 0, mute: {}, cv: null, cc: null, cpb: 0, lift: 0, fx: .7 });
  return { paint, reset() { radio.resetSong(); keep(); paint(); }, moved() { if (!radio.songOk()) return false; const { hold, ...v } = radio.getSong(); return JSON.stringify(v) !== DEF; } };
}
