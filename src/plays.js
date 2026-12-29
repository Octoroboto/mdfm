/* WHAT PLAYS (1.41; two tabs since 1.42): MIX's GENRES / SHOWS and INSTRUMENTS tabs, mountPlays. They show only the station on
   air, as chips you tap on and off. Before this the lists were in Settings, up to 13 phone screens down.
   It keeps no switches of its own. The checkboxes in Settings stay the truth: a chip ticks its checkbox and fires the list's
   "change", so the page's own handler tells the engine and saves it, and both places always agree.
     tap             on / off (from the next song)
     hold / right-click   ONLY this one: a genre silences the other genres, an instrument the others of its kind. A bar at
                     the top puts the rest back.
     ALL / NONE      everything in the tab at once (the tags, IDs and ads stay as they are), or one group
     HEAR IT NOW     on to a new song with what's picked, instead of waiting for this one to end
     search          finds by name
     LIST / PAD / FADERS (1.43)   the same choice three ways. FADERS: how often each genre family plays, or how much of each
                     instrument family is used (0: off, which switches its chips off too). PAD: families round a circle; the
                     middle is everything alike, and pulling toward one plays more of it and its neighbours, less of the rest.
     SAVE SET        keeps this station's genres and instruments under a name; tap the name to bring them back
   mountPlays(radio, {plays: box, inst: box}, {lists, inst}): lists = {stationId: {box: element, attr}}, inst = {box, attr}: where the checkboxes
   are and the attribute holding each one's key. Returns {paint, reset(kind)}, or null with nothing to show.
   localStorage: mdfmPlaysUI {open: {group: true}}, mdfmPlaysOnly {stationId: {label, types, inst}} (what to put back),
   mdfmSets {stationId: [{name, types, inst, gw, iw}]}, mdfmMixW {plays, inst: {family: 0..1}, pad: {plays, inst: [x, y, weights]}, had: {...}}. */
function mountPlays(radio, boxes, { lists = {}, inst = null } = {}, kit = {}) {   // kit: MIX's own parts {Fader, faderHTML, live}
  if (!boxes || !boxes.plays || !radio || typeof radio.stationTypeList !== "function") return null;
  const doc = boxes.plays.ownerDocument, win = doc.defaultView || window;
  const load = k => { try { const v = JSON.parse(localStorage.getItem(k) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const ui = { open: {}, ...load("mdfmPlaysUI") }, only = load("mdfmPlaysOnly"), sets = load("mdfmSets"); if (!ui.open || typeof ui.open !== "object") ui.open = {};
  let editing = false, naming = "", swallow = false;   // naming: the tab whose SAVE SET form is open.   // swallow: lifting the finger after a hold must not count as a tap on whatever is under it by then
  const sid = () => (radio.getStation && radio.getStation() ? radio.getStation().id : "mdfm"), HASINST = ["mdfm", "ptrn", "wstt", "cluk"];
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (cls, text, fn) => { const b = el("button", "btn " + cls, text); b.type = "button"; if (fn) b.addEventListener("click", fn); return b; };
  // ===== the switches: read from and written to the Settings checkboxes =====
  // CAT: the instrument groups' names; the engine's packs (High-end, REAL) keep a group of their own, as in Settings
  const CAT = { kit: "Drum kits", bass: "Bass", keys: "Keys and guitars", lead: "Leads", pad: "Pads", highend: "High-end pack", real: "REAL pack" };
  // rows(kind): [{k, label, group, scope, cb}] for the station on air. kind "plays" or "inst". scope: what ONLY clears with it
  // (all of PTRN's genres; one group elsewhere; an instrument's own part)
  const rows = kind => { const src = kind === "inst" ? inst : lists[sid()]; if (!src || !src.box || (kind === "inst" && !HASINST.includes(sid()))) return [];
    const meta = new Map(kind === "inst" ? radio.instrumentList().map(x => [x[0], { group: CAT[x[4]] || CAT[x[2]] || "More", scope: x[2] }]) : radio.stationTypeList(sid()).map(x => [x[0], { group: x[2] }]));
    return [...src.box.querySelectorAll(`input[${src.attr}]`)].map(cb => { const k = cb.getAttribute(src.attr), m = meta.get(k) || {}, sp = cb.closest("label") && cb.closest("label").querySelector("span"), group = m.group || (sid() === "mdfm" ? "Between songs" : "Shows and segments");
      return { k, cb, label: ((sp || cb.closest("label") || cb).textContent || k).trim(), group, scope: m.scope || (sid() === "ptrn" && group !== "Voice" ? "genres" : group) }; }).filter(r => !r.cb.disabled); };
  const read = kind => Object.fromEntries(rows(kind).map(r => [r.k, r.cb.checked]));
  // write(kind, map): set the switches in map ({key: bool}; others are left), then one "change" for the lot
  const write = (kind, map) => { const src = kind === "inst" ? inst : lists[sid()]; if (!map || !src || !src.box) return; let n = 0;
    for (const r of rows(kind)) if (r.k in map && r.cb.checked !== !!map[r.k]) { r.cb.checked = !!map[r.k]; n++; } if (n) src.box.dispatchEvent(new win.Event("change", { bubbles: true })); };
  // remember(label): keep what's on now, so the bar at the top can put it back (a second ONLY keeps the first one's list)
  const remember = label => { const s = sid(); only[s] = { ...(only[s] || { types: read("plays"), inst: read("inst") }), label }; save("mdfmPlaysOnly", only); };
  const putBack = () => { const o = only[sid()]; if (!o) return; delete only[sid()]; save("mdfmPlaysOnly", only); write("plays", o.types); write("inst", o.inst); hear(); paint(); };
  // hear(): let the change be heard now rather than after this song: on to the next one (CAR starts over from live)
  const hear = () => { try { if (radio.isOn() && radio.playFresh) radio.playFresh(); } catch (e) {} };
  const solo = (kind, r) => { remember(`Only ${r.label}`); write(kind, Object.fromEntries(rows(kind).filter(x => x.scope === r.scope).map(x => [x.k, x.k === r.k]))); try { win.navigator.vibrate && win.navigator.vibrate(12); } catch (e) {} hear(); paint(); };
  // main(kind): what the tab's own ALL / NONE and "nothing picked" are about: not the tags, IDs, callers and ads
  const main = kind => rows(kind).filter(r => kind === "inst" || !["Voice", "On the air"].includes(r.group));
  // ===== drawing =====
  // chip(kind, r, small): one switch. A press of 450 ms without moving is ONLY.
  const chip = (kind, r, small) => { const b = btn("pl-chip"); b.dataset.k = r.k; b.dataset.kind = kind; b.append(el("span", "", r.label)); if (small) b.append(el("small", "", small)); b.setAttribute("aria-pressed", String(r.cb.checked));
    b.title = "Tap: on or off. Hold (or right-click): only this one";
    let t = 0, x = 0, y = 0; const stop = () => { clearTimeout(t); t = 0; };
    b.addEventListener("pointerdown", e => { if (e.button > 0) return; x = e.clientX; y = e.clientY; stop(); const sy = win.scrollY, top = b.getBoundingClientRect().top;
      t = setTimeout(() => { t = 0; if (Math.abs(win.scrollY - sy) > 2 || Math.abs(b.getBoundingClientRect().top - top) > 2) return; swallow = true; solo(kind, r); }, 450); });   // 1.45: not while the list is being scrolled (an iPhone may not say that a swipe took the touch over)
    b.addEventListener("pointermove", e => { if (t && Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); }); for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, stop);
    b.addEventListener("contextmenu", e => { e.preventDefault(); if (swallow) return; stop(); solo(kind, r); });
    b.addEventListener("click", () => { write(kind, { [r.k]: !r.cb.checked }); sync(); });
    return b; };
  // groupEl(kind, name, L, open): a group: its name and count (tap to fold), ALL / NONE, and its chips when open
  const groupEl = (kind, name, L, open) => { const g = el("div", "pl-group"), hd = el("div", "pl-ghd"), f = btn("pl-fold"), id = kind + ":" + sid() + ":" + name;
    f.setAttribute("aria-expanded", String(open)); f.append(el("b", "", name), el("span", "pl-count")); f.addEventListener("click", () => { ui.open[id] = !open; save("mdfmPlaysUI", ui); paint(); const again = [...doc.querySelectorAll(".pl-fold")].find(x => x.dataset.id === id); if (again) again.focus({ preventScroll: true }); }); f.dataset.id = id; hd.append(f);
    if (L.length > 1) for (const [t, v] of [["ALL", true], ["NONE", false]]) { const b = btn("pl-all", t, () => { write(kind, Object.fromEntries(L.map(r => [r.k, v]))); sync(); }); b.setAttribute("aria-label", `${t === "ALL" ? "All" : "None"} of ${name}`); hd.append(b); }
    g.append(hd); g._L = L; if (open) { const c = el("div", "pl-chips"); for (const r of L) c.append(chip(kind, r)); g.append(c); } return g; };
  const count = g => { const n = g._L.filter(r => r.cb.checked).length; g.querySelector(".pl-count").textContent = `${n} of ${g._L.length}`; g.classList.toggle("off", !n); };
  // sync(): the chips' lights, the counts and the note, without rebuilding anything (so a finger or the focus stays where it is)
  const sync = () => { for (const v of views) { const by = new Map(rows(v.kind).map(r => [r.k, r])); for (const b of v.box.querySelectorAll(".pl-chip[data-k]")) { const r = by.get(b.dataset.k); if (r) b.setAttribute("aria-pressed", String(r.cb.checked)); } for (const g of v.box.querySelectorAll(".pl-group")) { g._L = g._L.map(r => by.get(r.k) || r); count(g); } v.head(); v.paintW(); } };
  // view(kind, box): one tab: the ONLY bar, ALL / NONE / HEAR IT NOW with a line saying what's picked, search, the groups, sets
  const views = [];
  // ===== 1.43: the families' weights (radio.setGenreWeights / setInstrumentWeights), for PAD and FADERS =====
  const W = { plays: null, inst: null, pad: {}, had: { plays: {}, inst: {} }, ...load("mdfmMixW") }; if (!W.pad) W.pad = {}; if (!W.had || !W.had.plays) W.had = { plays: {}, inst: {} };
  const API = { plays: ["getGenreWeights", "setGenreWeights", "genreFamilies"], inst: ["getInstrumentWeights", "setInstrumentWeights", "instrumentFamilies"] };
  // fams(kind): [[id, name, short, [keys]]] when this station has them (the genre families are PTRN's)
  const fams = kind => typeof radio[API[kind][2]] === "function" && (kind === "inst" ? HASINST.includes(sid()) : sid() === "ptrn") ? radio[API[kind][2]]() : [];
  for (const k of ["plays", "inst"]) if (W[k] && typeof radio[API[k][1]] === "function") radio[API[k][1]](W[k]);
  const saveW = () => { for (const k of ["plays", "inst"]) if (typeof radio[API[k][0]] === "function") W[k] = radio[API[k][0]](); save("mdfmMixW", W); };
  // getW(kind): what each family is at now: its weight, or 0 when all its switches are off
  const getW = kind => { const w = radio[API[kind][0]](), on = new Set(rows(kind).filter(r => r.cb.checked).map(r => r.k)); return Object.fromEntries(fams(kind).map(f => [f[0], f[3].some(k => on.has(k)) ? w[f[0]] : 0])); };
  // setW(kind, w): weights in; a family at 0 is switched off (its picks remembered in W.had), one brought up from 0 gets them back
  const setW = (kind, w) => { const sw = {}, now = read(kind), out = {}; for (const [id, , , keys] of fams(kind)) if (id in w) { const v = w[id] < .04 ? 0 : Math.min(1, w[id]), mine = keys.filter(k => k in now), on = mine.filter(k => now[k]);
      if (!v) { if (on.length) W.had[kind][id] = on; for (const k of on) sw[k] = false; } else { out[id] = v; if (!on.length) { const back = (W.had[kind][id] || []).filter(k => k in now); for (const k of back.length ? back : mine) sw[k] = true; } } }
    radio[API[kind][1]](out); if (Object.keys(sw).length) write(kind, sw); saveW(); };
  // hearSoon(): after a pad or fader has been let go for a moment: if what's on air is no longer something you'd hear much of,
  // go on to a new song, so the pad is heard as well as seen
  let hearT = 0; const hearSoon = () => { clearTimeout(hearT); hearT = setTimeout(() => { const np = radio.nowPlaying && radio.nowPlaying(), L = np && rows("plays").find(r => r.label.toLowerCase() === String(np.style).toLowerCase()); if (!L) return;
    const f = fams("plays").find(x => x[3].includes(L.k)); if (f && (getW("plays")[f[0]] < .5 || !L.cb.checked)) hear(); }, 1100); };
  const full = kind => typeof radio[API[kind][0]] === "function" ? Object.fromEntries(Object.keys(radio[API[kind][0]]()).map(k => [k, 1])) : {};
  const hue = (i, n) => `hsl(${Math.round(i * 360 / n)},72%,62%)`;
  // Pad(kind): the circle. Returns {el, paint}
  const Pad = kind => { const F = fams(kind), n = F.length, NS = "http://www.w3.org/2000/svg", RP = 62, el0 = el("div", "mx-padbox pl-pad"), svg = doc.createElementNS(NS, "svg"), puck = el("div", "mx-puck pl-puck"), txt = el("p", "pl-ptxt"), wrap = el("div", "pl-padw"), pt = (r, i) => [r * Math.sin(i * 2 * Math.PI / n), -r * Math.cos(i * 2 * Math.PI / n)];
    svg.setAttribute("viewBox", "-100 -100 200 200"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("class", "mx-padsvg"); let h = `<circle r="${RP + 4}" fill="rgba(0,0,0,.35)" stroke="rgba(255,255,255,.14)"/>`;
    F.forEach((f, i) => { const [a, b] = pt(RP, i - .5), [c, d] = pt(RP, i + .5); h += `<path data-f="${f[0]}" d="M0 0L${a.toFixed(1)} ${b.toFixed(1)}A${RP} ${RP} 0 0 1 ${c.toFixed(1)} ${d.toFixed(1)}Z" fill="${hue(i, n)}" opacity=".15" stroke="#111" stroke-width=".8"/>`; });
    svg.innerHTML = h + `<circle r="${RP * .1}" fill="#111" stroke="rgba(255,255,255,.6)" stroke-dasharray="1.5 1.2" stroke-width=".7"/>`; el0.append(svg);
    const paths = [...svg.querySelectorAll("path")], labs = F.map((f, i) => { const [x, y] = pt(82, i), b = el("button", "mx-pl", f[2]); b.type = "button"; b.style.left = 50 + x / 2 + "%"; b.style.top = 50 + y / 2 + "%"; b.style.setProperty("--dc", hue(i, n)); b.setAttribute("aria-label", `Mostly ${f[1]}`); b.addEventListener("click", () => { const [px, py] = pt(.8, i); go(px, py); hearSoon(); }); el0.append(b); return b; });
    puck.tabIndex = 0; puck.setAttribute("role", "slider"); puck.setAttribute("aria-valuemin", "0"); puck.setAttribute("aria-valuemax", "100"); puck.setAttribute("aria-label", kind === "inst" ? "Instrument pad: pull toward the sounds you want. Arrow keys move it, Home centres it" : "Genre pad: pull toward the genres you want. Arrow keys move it, Home centres it"); el0.append(puck); wrap.append(el0, txt);
    let pos = [0, 0], pid = null, box = null, last = 0, moved = false, p0 = [0, 0];
    // at(x, y): the weights for a point (radius 1). Everything else falls away with distance; the nearest family, or the two
    // the point lies between, stay up
    const at = (x, y) => { const r = Math.min(1, Math.hypot(x, y)); if (r < .1) return Object.fromEntries(F.map(f => [f[0], 1])); const base = r > .94 ? 0 : 1 - (r - .1) / .84, a = ((Math.atan2(x, -y) / (2 * Math.PI) * n) + n) % n;
      const near = F.map((f, i) => { let d = Math.abs(a - i); d = Math.min(d, n - d); return Math.max(0, 1 - d); }), top = Math.max(...near); return Object.fromEntries(F.map((f, i) => [f[0], Math.max(base, near[i] ? Math.min(1, near[i] / top) : 0)])); };
    const go = (x, y) => { const r = Math.hypot(x, y); if (r > 1) { x /= r; y /= r; } pos = [x, y]; place(); (kit.live || ((k, f) => f()))(el0, () => { const w = at(pos[0], pos[1]); setW(kind, w); W.pad[kind] = [+pos[0].toFixed(3), +pos[1].toFixed(3), JSON.stringify(getW(kind))]; saveW(); sync(); }); };
    const place = () => { puck.style.left = 50 + pos[0] * RP / 2 + "%"; puck.style.top = 50 + pos[1] * RP / 2 + "%"; };
    const toPad = e => [((e.clientX - box.left) / box.width * 200 - 100) / RP, ((e.clientY - box.top) / box.height * 200 - 100) / RP];
    el0.addEventListener("pointerdown", e => { if (pid !== null || (e.pointerType === "mouse" && e.button) || e.target.closest(".mx-pl")) return; box = el0.getBoundingClientRect(); const [x, y] = toPad(e); if (Math.hypot(x, y) > 1.12) return; e.preventDefault(); pid = e.pointerId; moved = false; p0 = [e.clientX, e.clientY]; try { el0.setPointerCapture(pid); } catch (x) {} puck.focus({ preventScroll: true });
      const now = performance.now(); if (now - last < 300) { last = 0; go(0, 0); pid = null; hearSoon(); return; } last = now; go(x, y); });
    el0.addEventListener("pointermove", e => { if (e.pointerId !== pid) return; if (Math.hypot(e.clientX - p0[0], e.clientY - p0[1]) > 4) { moved = true; last = 0; } if (moved) go(...toPad(e)); });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) el0.addEventListener(ev, e => { if (e.pointerId === pid) { pid = null; hearSoon(); } });
    puck.addEventListener("keydown", e => { const d = { ArrowLeft: [-.08, 0], ArrowRight: [.08, 0], ArrowUp: [0, -.08], ArrowDown: [0, .08] }[e.key]; if (d) go(pos[0] + d[0], pos[1] + d[1]); else if (e.key === "Home" || e.key === "Delete") go(0, 0); else return; e.preventDefault(); e.stopPropagation(); hearSoon(); });
    return { el: wrap, paint() { const w = getW(kind), sum = Object.values(w).reduce((a, b) => a + b, 0), sv = W.pad[kind], same = sv && sv[2] === JSON.stringify(w), flat = Object.values(w).every(v => v > .995);
      if (pid === null) { pos = same ? [sv[0], sv[1]] : [0, 0]; place(); } puck.classList.toggle("idle", !same && !flat);
      F.forEach((f, i) => { const v = w[f[0]]; paths[i].setAttribute("opacity", String(.06 + .6 * v)); labs[i].classList.toggle("on", v > .35 && !flat); labs[i].style.setProperty("--w", String(v)); });
      const L = F.filter(f => w[f[0]] > .001).sort((a, b) => w[b[0]] - w[a[0]]), t = flat ? (kind === "inst" ? "Every song's own instruments" : "Every genre alike") : !L.length ? "Nothing on" : L.slice(0, 3).map(f => `${f[1]} ${Math.round(w[f[0]] / sum * 100)}%`).join(" · ") + (L.length > 3 ? " · the rest less" : "");
      txt.textContent = !same && !flat ? `Set by faders or the list: ${t}` : t; puck.setAttribute("aria-valuenow", String(Math.round(Math.hypot(...pos) * 100))); puck.setAttribute("aria-valuetext", txt.textContent); } }; };
  // Faders(kind): one channel a family
  const Faders = kind => { const F = fams(kind), n = F.length, wrap = el("div", "pl-faders"); wrap.innerHTML = F.map(f => kit.faderHTML(`fam-${kind}-${f[0]}`, f[2])).join(""); const cells = [...wrap.children], X = F.map((f, i) => { const x = kit.Fader(cells[i], { def: 100, tip: `${f[1]}: ${kind === "inst" ? "how much of these sounds to use" : "how often these play"}. Double-tap: all the way up`, fmt: v => v ? v + "%" : "OFF", text: v => `${f[1]} ${v ? v + " percent" : "off"}`, onInput: v => { setW(kind, { [f[0]]: v / 100 }); sync(); hearSoon(); } }); cells[i].style.setProperty("--dc", hue(i, n)); return x; });
    return { el: wrap, paint() { const w = getW(kind); F.forEach((f, i) => { const v = Math.round(w[f[0]] * 100); X[i].set(v); cells[i].classList.toggle("moved", v < 100 && v > 0); cells[i].classList.toggle("off", !v); }); } }; };
  const view = (kind, box) => { let q = ""; const bar = el("div", "pl-only"), top = el("div", "pl-top"), note = el("p", "pl-note"), find = el("input", "pl-find"), body = el("div", "pl-body"), seg = el("div", "pl-seg"), ctl = el("div", "pl-ctl"), setRow = el("div", "pl-sets"); bar.setAttribute("role", "status");
    const all = v => { if (v && fams(kind).length) { radio[API[kind][1]](full(kind)); } write(kind, Object.fromEntries(main(kind).map(r => [r.k, v]))); if (fams(kind).length) saveW(); sync(); };   // ALL: everything on and alike
    top.append(btn("pl-allb", "ALL", () => all(true)), btn("pl-allb", "NONE", () => all(false)), btn("pl-hear", "HEAR IT NOW", hear)); top.children[0].setAttribute("aria-label", kind === "inst" ? "All instruments" : "Everything on this station"); top.children[1].setAttribute("aria-label", kind === "inst" ? "No instruments" : "Nothing on this station");
    find.type = "search"; find.placeholder = "Search"; find.setAttribute("aria-label", kind === "inst" ? "Search instruments" : "Search genres and shows"); find.autocomplete = "off"; find.spellcheck = false; find.setAttribute("enterkeyhint", "search");
    find.addEventListener("input", () => { q = find.value.trim().toLowerCase(); paintBody(); }); find.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") find.blur(); });
    box.addEventListener("pointerdown", () => { swallow = false; }, true); box.addEventListener("click", e => { if (swallow && e.detail > 0) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
    box.classList.add("pl"); box.append(bar, seg, top, note, ctl, find, body, setRow);
    // LIST / PAD / FADERS (remembered per tab); without families there is only the list
    let made = null; const mode = () => fams(kind).length && kit.Fader ? (ui["view_" + kind] || "pad") : "list";
    for (const [k, t] of [["pad", "PAD"], ["faders", "FADERS"], ["list", "LIST"]]) { const b = btn("", t, () => { ui["view_" + kind] = k; save("mdfmPlaysUI", ui); showView(); }); b.dataset.pv = k; seg.append(b); }
    const paintW = () => { if (made && !ctl.hidden) made.x.paint(); };
    const showView = () => { const m = mode(); seg.hidden = !fams(kind).length; for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.pv === m)); body.hidden = m !== "list"; find.hidden = m !== "list" || !main(kind).length; ctl.hidden = m === "list";
      if (m !== "list" && (!made || made.m !== m)) { made = { m, x: m === "pad" ? Pad(kind) : Faders(kind) }; ctl.textContent = ""; ctl.append(made.x.el); } if (m === "list") paintBody(); paintW(); };
    // head(): the line under ALL / NONE. With nothing picked the engine plays everything, so say so
    const head = () => { const L = main(kind), n = L.filter(r => r.cb.checked).length, o = only[sid()]; bar.textContent = ""; bar.hidden = !o; if (o) bar.append(el("span", "", o.label), btn("", "PUT THE REST BACK", putBack));
      top.hidden = !L.length; note.textContent = !L.length ? "This station picks its own." : n ? `${n} of ${L.length} on. Changes start with the next song.` : kind === "inst" ? "None picked, so each genre uses its own sounds. Tap the ones you want." : "None picked, so everything plays. Tap the ones you want."; };
    // sets(): SAVE SET, the saved sets, and EDIT (tap a set to delete it). A set holds both tabs' picks.
    const setsUI = () => { const s = sid(), L = Array.isArray(sets[s]) ? sets[s] : []; setRow.textContent = ""; setRow.append(el("b", "", "SETS"));
      for (const x of L) { const b = btn("pl-set" + (editing ? " del" : ""), (editing ? "✕ " : "") + x.name, () => { if (editing) { sets[s] = L.filter(y => y !== x); if (!sets[s].length) editing = false; save("mdfmSets", sets); paintSets(); return; }
          delete only[s]; save("mdfmPlaysOnly", only); write("plays", x.types); write("inst", x.inst); if (typeof radio.setGenreWeights === "function") { radio.setGenreWeights(x.gw || full("plays")); radio.setInstrumentWeights(x.iw || full("inst")); saveW(); } hear(); paint(); }); b.setAttribute("aria-label", `${editing ? "Delete" : "Play"} the set ${x.name}`); setRow.append(b); }
      if (naming === kind) { const f = el("form", "pl-name"), i = el("input", "pl-find"), ok = btn("", "SAVE"), shut = () => { naming = ""; paintSets(); }; i.maxLength = 40; i.placeholder = "Goth night"; i.setAttribute("aria-label", "Name for this set"); ok.type = "submit"; i.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Escape") shut(); });
        f.append(i, ok, btn("", "CANCEL", shut)); f.addEventListener("submit", e => { e.preventDefault(); const name = i.value.trim(); if (!name) { i.focus(); return; }
          sets[s] = [...L.filter(y => y.name.toLowerCase() !== name.toLowerCase()), { name, types: read("plays"), inst: read("inst"), ...(typeof radio.getGenreWeights === "function" ? { gw: radio.getGenreWeights(), iw: radio.getInstrumentWeights() } : {}) }].slice(-16); save("mdfmSets", sets); shut(); }); setRow.append(f); i.focus({ preventScroll: true }); }
      else { setRow.append(btn("pl-new", "+ SAVE SET", () => { naming = kind; editing = false; paintSets(); })); if (L.length) setRow.append(btn("pl-edit", editing ? "DONE" : "EDIT", () => { editing = !editing; paintSets(); })); } };
    // paintBody(): the song's own (on air now / in this song), then the groups; or the search results
    function paintBody() { body.textContent = ""; if (mode() !== "list") return; const L = rows(kind);
      if (q) { const hit = L.filter(r => (r.label + " " + r.group).toLowerCase().includes(q)), c = el("div", "pl-chips"); for (const r of hit) c.append(chip(kind, r, r.group)); body.append(hit.length ? c : el("p", "mx-hint", `Nothing called “${find.value.trim()}” here.`)); return; }
      const np = radio.nowPlaying && radio.nowPlaying(), here = np && np.station === sid();
      if (kind === "inst" && here && L.length && radio.instrumentsNow) { const now = radio.instrumentsNow(np) || []; if (now.length) { const g = el("div", "pl-now"); g.append(el("b", "", `In “${np.title}”`)); const c = el("div", "pl-chips");
          for (const x of now) { const r = x.key && L.find(y => y.k === x.key); if (r) c.append(chip("inst", r, x.role)); else { const o = el("span", "pl-own", x.label); o.append(el("small", "", `${x.role}, this genre's own`)); c.append(o); } } g.append(c); body.append(g); } }
      if (kind === "plays" && here && !np.talk && np.style) { const r = L.find(x => x.label.toLowerCase() === String(np.style).toLowerCase()); if (r) { const g = el("div", "pl-now"), c = el("div", "pl-chips"); g.append(el("b", "", "On air now")); c.append(chip("plays", r)); g.append(c); body.append(g); } }
      const few = L.length <= 24;   // a short list starts unfolded
      for (const name of new Set(L.map(r => r.group))) { const id = kind + ":" + sid() + ":" + name, open = id in ui.open ? !!ui.open[id] : few, g = groupEl(kind, name, L.filter(r => r.group === name), open); count(g); body.append(g); } }
    const v = { kind, box, head, setsUI, paintBody, paintW, showView, busy: () => !!q, clear() { q = find.value = ""; } }; views.push(v); return v; };
  const paintSets = () => { for (const v of views) v.setsUI(); };
  function paint() { for (const v of views) { v.head(); v.showView(); if (!naming) v.setsUI(); } }
  view("plays", boxes.plays); if (boxes.inst) view("inst", boxes.inst);
  // the lists can change elsewhere (Settings, a MIX file): follow them. The song's own card follows the song.
  for (const src of [...Object.values(lists), inst]) if (src && src.box) src.box.addEventListener("change", sync);
  if (radio.on) { radio.on("station", () => { for (const v of views) v.clear(); naming = ""; editing = false; paint(); }); radio.on("nowplaying", () => { for (const v of views) if (!v.busy() && v.box.offsetParent) v.paintBody(); }); }
  paint();
  // reset(kind): everything in that tab on for this station; the bar can undo it
  if (radio.on) radio.on("mixfile", e => { if (e && e.phase === "switch") setTimeout(() => { saveW(); paint(); }, 0); });
  return { paint, reset(kind) { remember("Everything is on"); if (fams(kind).length) { radio[API[kind][1]](full(kind)); saveW(); } write(kind, Object.fromEntries(rows(kind).map(r => [r.k, true]))); paint(); } };
}
