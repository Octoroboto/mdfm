/* WHAT PLAYS (1.41): MIX's first tab, MDFM.mountPlays. It shows only the station on air: its genres or shows, and (MDFM, PTRN
   and CLUK) the instruments, as chips you tap on and off. Before this the lists were in Settings, up to 13 phone screens down.
   It keeps no switches of its own. The checkboxes in Settings stay the truth: a chip ticks its checkbox and fires the list's
   "change", so the page's own handler tells the engine and saves it, and both places always agree.
     tap             on / off (from the next song)
     hold / right-click   ONLY this one: a genre silences the other genres, an instrument the others of its kind. A bar at
                     the top puts the rest back.
     search          finds genres, shows and instruments by name
     SAVE SET        keeps this station's genres and instruments under a name; tap the name to bring them back
   mountPlays(radio, box, {lists, inst}): lists = {stationId: {box: element, attr}}, inst = {box, attr}: where the checkboxes
   are and the attribute holding each one's key. Returns {paint, reset}, or null with nothing to show.
   localStorage: mdfmPlaysUI {tab, open: {group: true}}, mdfmPlaysOnly {stationId: {label, types, inst}} (what to put back),
   mdfmSets {stationId: [{name, types, inst}]}. */
function mountPlays(radio, box, { lists = {}, inst = null } = {}) {
  if (!box || !radio || typeof radio.stationTypeList !== "function") return null;
  const doc = box.ownerDocument, win = doc.defaultView || window;
  const load = k => { try { const v = JSON.parse(localStorage.getItem(k) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const ui = { tab: "plays", open: {}, ...load("mdfmPlaysUI") }, only = load("mdfmPlaysOnly"), sets = load("mdfmSets"); if (!ui.open || typeof ui.open !== "object") ui.open = {};
  let q = "", editing = false, naming = false, swallow = false;   // swallow: lifting the finger after a hold must not count as a tap on whatever is under it by then
  const sid = () => (radio.getStation && radio.getStation() ? radio.getStation().id : "mdfm"), HASINST = ["mdfm", "ptrn", "cluk"];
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
  // ===== drawing =====
  // chip(kind, r, small): one switch. A press of 450 ms without moving is ONLY.
  const chip = (kind, r, small) => { const b = btn("pl-chip"); b.dataset.k = r.k; b.dataset.kind = kind; b.append(el("span", "", r.label)); if (small) b.append(el("small", "", small)); b.setAttribute("aria-pressed", String(r.cb.checked));
    b.title = "Tap: on or off. Hold (or right-click): only this one";
    let t = 0, x = 0, y = 0; const stop = () => { clearTimeout(t); t = 0; };
    b.addEventListener("pointerdown", e => { if (e.button > 0) return; x = e.clientX; y = e.clientY; stop(); t = setTimeout(() => { t = 0; swallow = true; solo(kind, r); }, 450); });
    b.addEventListener("pointermove", e => { if (t && Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); }); for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, stop);
    b.addEventListener("contextmenu", e => { e.preventDefault(); if (swallow) return; stop(); solo(kind, r); });
    b.addEventListener("click", () => { write(kind, { [r.k]: !r.cb.checked }); sync(); });
    return b; };
  // groupEl(kind, name, L, open): a group: its name and count (tap to fold), ALL / NONE, and its chips when open
  const groupEl = (kind, name, L, open) => { const g = el("div", "pl-group"), hd = el("div", "pl-ghd"), f = btn("pl-fold"), id = kind + ":" + sid() + ":" + name;
    f.setAttribute("aria-expanded", String(open)); f.append(el("b", "", name), el("span", "pl-count")); f.addEventListener("click", () => { ui.open[id] = !open; save("mdfmPlaysUI", ui); paint(); const again = [...box.querySelectorAll(".pl-fold")].find(x => x.dataset.id === id); if (again) again.focus({ preventScroll: true }); }); f.dataset.id = id; hd.append(f);
    if (L.length > 1 && open) for (const [t, v] of [["ALL", true], ["NONE", false]]) { const b = btn("pl-all", t, () => { write(kind, Object.fromEntries(L.map(r => [r.k, v]))); sync(); }); b.setAttribute("aria-label", `${t === "ALL" ? "All" : "None"} of ${name}`); hd.append(b); }
    g.append(hd); g._L = L; if (open) { const c = el("div", "pl-chips"); for (const r of L) c.append(chip(kind, r)); g.append(c); } return g; };
  const count = g => { const n = g._L.filter(r => r.cb.checked).length; g.querySelector(".pl-count").textContent = `${n} of ${g._L.length}`; g.classList.toggle("off", !n); };
  // sync(): the chips' lights and the counts, without rebuilding anything (so a finger or the focus stays where it is)
  const sync = () => { const by = { plays: new Map(rows("plays").map(r => [r.k, r])), inst: new Map(rows("inst").map(r => [r.k, r])) };
    for (const b of box.querySelectorAll(".pl-chip[data-k]")) { const r = by[b.dataset.kind].get(b.dataset.k); if (r) b.setAttribute("aria-pressed", String(r.cb.checked)); } for (const g of box.querySelectorAll(".pl-group")) count(g); };
  // the fixed parts: the ONLY bar, saved sets, tabs and search; then the changing body
  const bar = el("div", "pl-only"), setRow = el("div", "pl-sets"), seg = el("div", "pl-seg"), find = el("input", "pl-find"), body = el("div", "pl-body"); bar.setAttribute("role", "status");
  find.type = "search"; find.placeholder = "Search"; find.setAttribute("aria-label", "Search genres, shows and instruments"); find.autocomplete = "off"; find.spellcheck = false; find.setAttribute("enterkeyhint", "search");
  find.addEventListener("input", () => { q = find.value.trim().toLowerCase(); paintBody(); }); find.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") find.blur(); });
  box.addEventListener("pointerdown", () => { swallow = false; }, true); box.addEventListener("click", e => { if (swallow && e.detail > 0) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  box.classList.add("pl"); box.append(bar, seg, find, body, setRow);
  // paintSets(): SAVE SET, the saved sets, and EDIT (tap a set to delete it)
  function paintSets() { const s = sid(), L = Array.isArray(sets[s]) ? sets[s] : []; setRow.textContent = ""; setRow.append(el("b", "", "SETS"));
    for (const x of L) { const b = btn("pl-set" + (editing ? " del" : ""), (editing ? "✕ " : "") + x.name, () => { if (editing) { sets[s] = L.filter(y => y !== x); if (!sets[s].length) editing = false; save("mdfmSets", sets); paintSets(); return; }
        delete only[s]; save("mdfmPlaysOnly", only); write("plays", x.types); write("inst", x.inst); hear(); paint(); }); b.setAttribute("aria-label", `${editing ? "Delete" : "Play"} the set ${x.name}`); setRow.append(b); }
    if (naming) { const f = el("form", "pl-name"), i = el("input", "pl-find"), ok = btn("", "SAVE"); i.maxLength = 40; i.placeholder = "Goth night"; i.setAttribute("aria-label", "Name for this set"); ok.type = "submit"; i.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Escape") { naming = false; paintSets(); } });
      f.append(i, ok, btn("", "CANCEL", () => { naming = false; paintSets(); })); f.addEventListener("submit", e => { e.preventDefault(); const name = i.value.trim(); if (!name) { i.focus(); return; }
        sets[s] = [...L.filter(y => y.name.toLowerCase() !== name.toLowerCase()), { name, types: read("plays"), inst: read("inst") }].slice(-16); naming = false; save("mdfmSets", sets); paintSets(); }); setRow.append(f); i.focus({ preventScroll: true }); }
    else { setRow.append(btn("pl-new", "+ SAVE SET", () => { naming = true; editing = false; paintSets(); })); if (L.length) { const e = btn("pl-edit", editing ? "DONE" : "EDIT", () => { editing = !editing; paintSets(); }); setRow.append(e); } } }
  // paintBody(): the groups (or the search results from both lists)
  function paintBody() { body.textContent = ""; const kinds = [["plays", rows("plays")], ["inst", rows("inst")]], hasI = kinds[1][1].length > 0, tab = hasI && ui.tab === "inst" ? "inst" : "plays";
    seg.hidden = !hasI; for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.pl === tab));
    if (q) { let n = 0; for (const [kind, L] of kinds) { const hit = L.filter(r => (r.label + " " + r.group).toLowerCase().includes(q)); if (!hit.length) continue; n += hit.length; const c = el("div", "pl-chips"); for (const r of hit) c.append(chip(kind, r, r.group)); body.append(c); }
      if (!n) body.append(el("p", "mx-hint", `Nothing called “${find.value.trim()}” on this station.`)); return; }
    const L = kinds[tab === "inst" ? 1 : 0][1], np = radio.nowPlaying && radio.nowPlaying();
    if (tab === "inst" && radio.instrumentsNow) { const now = radio.instrumentsNow(np) || []; if (now.length && np && np.station === sid()) { const g = el("div", "pl-now"); g.append(el("b", "", `In “${np.title}”`)); const c = el("div", "pl-chips");
        for (const x of now) { const r = x.key && L.find(y => y.k === x.key); if (r) c.append(chip("inst", r, x.role)); else { const o = el("span", "pl-own", x.label); o.append(el("small", "", `${x.role}, this genre's own`)); c.append(o); } } g.append(c); body.append(g); } }
    if (tab === "plays" && np && !np.talk && np.style && np.station === sid()) { const r = L.find(x => x.label.toLowerCase() === String(np.style).toLowerCase()); if (r) { const g = el("div", "pl-now"), c = el("div", "pl-chips"); g.append(el("b", "", "On air now")); c.append(chip("plays", r)); g.append(c); body.append(g); } }
    const names = [...new Set(L.map(r => r.group))], few = L.length <= 24;   // a short list starts unfolded
    for (const name of names) { const id = tab + ":" + sid() + ":" + name, open = id in ui.open ? !!ui.open[id] : few; const g = groupEl(tab, name, L.filter(r => r.group === name), open); count(g); body.append(g); } }
  for (const [k, t] of [["plays", "GENRES & SHOWS"], ["inst", "INSTRUMENTS"]]) { const b = btn("", t, () => { ui.tab = k; save("mdfmPlaysUI", ui); paintBody(); }); b.dataset.pl = k; seg.append(b); }
  function paint() { const o = only[sid()]; bar.textContent = ""; bar.hidden = !o; if (o) bar.append(el("span", "", o.label), btn("", "PUT THE REST BACK", putBack)); paintBody(); if (!naming) paintSets(); }
  // the lists can change elsewhere (Settings, a MIX file): follow them. The song's own card follows the song.
  for (const src of [...Object.values(lists), inst]) if (src && src.box) src.box.addEventListener("change", sync);
  if (radio.on) { radio.on("station", () => { q = find.value = ""; naming = editing = false; paint(); }); radio.on("nowplaying", () => { if (!q && box.offsetParent) paintBody(); }); }
  paint();
  // reset(): everything on for this station; the bar can undo it
  return { paint, reset() { remember("Everything is on"); const all = kind => Object.fromEntries(rows(kind).map(r => [r.k, true])); write("plays", all("plays")); write("inst", all("inst")); paint(); } };
}
