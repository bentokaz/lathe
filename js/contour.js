'use strict';
// Contour: the smart mix. It shapes every note the way a real player would.
// The mix has three levels, each on top of the one before:
//   1. the track's volume (its fader), 2. your own automation lines, 3. Contour, note by note.
// Applied changes live on each note as n.a = { v: volume multiplier, pan: -1..1, muf: 0..1 (how muffled), t: seconds
// early or late }, editable in the Editor's lane; a track's Contour can be switched off (t.auraOff) without losing it.
// Contour is a tab in the bottom panel, so the timeline stays in view. While the tab is open you hear and see a preview
// (playback and the clips use it) that is kept apart from the notes, so nothing is saved until you press Apply.
// The field shows the music as a landscape: time runs left to right with the bars marked, pitch bottom to top,
// loudness is height. It moves only when you change something or the song plays.
L.contour = (() => {
  const { $, esc, clamp } = L;
  const KINDS = [
    { k: 'v', name: 'Volume', hint: 'High notes lift, strong beats lean in', tip: 'Higher notes a little louder and lower ones softer. Strong beats lean in and in-between notes step back. Phrases build to their peak and settle at the end. The tune in a chord sits over the inner notes. A repeated note is never played twice the same. Drums get accents that suit each drum.' },
    { k: 'pan', name: 'Pan', hint: 'Low left, high right', tip: 'Spreads notes across the stereo picture by pitch, low to the left and high to the right, like sitting in front of a piano or an ensemble. Chords spread a little wider.' },
    { k: 'muf', name: 'Tone', hint: 'Soft and low notes darker', tip: 'Softer and lower notes are a little darker, louder and higher ones brighter, as on a real instrument.' },
    { k: 't', name: 'Timing', hint: 'Off-beats lay back, chords roll', tip: 'A human feel: off-beats sit a few milliseconds late and chords roll up from the bottom note.' },
  ];
  const DEF = () => ({ v: true, pan: true, muf: true, t: false, amount: 0.6, amt: { v: 1, pan: 1, muf: 1, t: 1 } });
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const noise = (seed) => { let h = 2166136261; for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619); return ((h >>> 0) / 4294967296) * 2 - 1; };
  const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 60; };

  // ---------- the rules: work out each note's changes into out (note -> changes, or null for none) ----------
  function shape(t, c, opts, keep, out) {
    const drums = t.type === 'drums', A = k => opts.amount * ((opts.amt && opts.amt[k]) ?? 1);
    const notes = c.notes.filter(n => keep(c.start + n.s)).sort((a, b) => a.s - b.s || a.p - b.p);
    if (!notes.length) return 0;
    const centre = median(t.clips.flatMap(k => (k.notes || []).map(n => n.p)));
    const group = new Map();
    for (const n of notes) { const k = Math.round(n.s * 50); if (!group.has(k)) group.set(k, []); group.get(k).push(n); }
    const phrases = []; let cur = [], end = -Infinity;
    for (const n of notes) { if (n.s - end >= 1 && cur.length) { phrases.push(cur); cur = []; } cur.push(n); end = Math.max(end, n.s + n.l); }
    if (cur.length) phrases.push(cur);
    const arc = new Map(), last = new Set();
    for (const ph of phrases) {
      const a = ph[0].s, b = ph[ph.length - 1].s, span = Math.max(b - a, 1e-6);
      const top = ph.reduce((m, n) => n.p > m.p ? n : m, ph[0]), peak = ph.length > 2 ? (top.s - a) / span : 0.6;
      for (const n of ph) { const x = (n.s - a) / span, d = x <= peak ? (peak ? x / peak : 1) : (1 - peak ? (1 - x) / (1 - peak) : 1); arc.set(n, ph.length > 2 ? d * 1.6 - 0.8 : 0); }
      if (ph.length > 2) for (const n of group.get(Math.round(ph[ph.length - 1].s * 50))) last.add(n);
    }
    let prev = null, rep = 0;
    notes.forEach((n, i) => {
      const beat = c.start + n.s, inBar = ((beat % 4) + 4) % 4, frac = inBar % 1, seed = c.id + ':' + i + ':' + n.p + ':' + n.s;
      const on = x => Math.abs(frac - x) < 0.02;
      const metre = on(0) ? (Math.abs(inBar) < 0.02 ? 1.6 : Math.abs(inBar - 2) < 0.02 ? 0.8 : 0) : on(0.5) ? -1 : on(0.25) || on(0.75) ? -1.8 : -0.6;
      let db = 0;
      if (drums) {
        const lane = ((n.p - 36) % 9 + 9) % 9; // kick, snare, clap, hat, open hat, tom, rim, crash, cowbell
        if (lane === 3 || lane === 4) db += metre * 1.2;
        else if (lane === 0) db += Math.abs(inBar) < 0.02 ? 1 : metre * 0.4;
        else if (lane === 1 || lane === 2) db += on(0) && (Math.abs(inBar - 1) < 0.02 || Math.abs(inBar - 3) < 0.02) ? 1 : -0.5;
        else db += metre * 0.5;
        if (n.v < 0.4) db -= 1;
      } else {
        db += clamp((n.p - centre) * 0.25, -3, 3);
        db += metre * 0.8;
        db += arc.get(n) || 0;
        if (last.has(n) && n.l < 2) db -= 1;
        if (n.l >= 2) db += 0.8; else if (n.l <= 0.25) db -= 0.8;
        const ch = group.get(Math.round(n.s * 50));
        if (ch.length > 1) { const ps = ch.map(x => x.p), hi = Math.max(...ps), lo = Math.min(...ps); db += n.p === hi ? 1.2 : n.p === lo ? 0.4 : -1.5; }
        rep = prev && prev.p === n.p ? rep + 1 : 0;
        if (rep % 2 === 1) db -= 0.7;
      }
      db += noise(seed) * 0.6;
      const a = n.a ? { ...n.a } : {};
      if (opts.v) a.v = +(10 ** (db * A('v') / 20)).toFixed(3); else delete a.v;
      if (opts.pan && !drums) {
        const ch = group.get(Math.round(n.s * 50)), wide = ch.length > 1 ? 1.25 : 1;
        a.pan = +clamp(((n.p - centre) / 24 * 0.45 * wide + noise(seed + 'p') * 0.04) * A('pan'), -0.6, 0.6).toFixed(3);
      } else delete a.pan;
      if (opts.muf) a.muf = +clamp((0.1 - db * 0.035 + (centre - n.p) / 48 * 0.15 + (drums ? 0 : 0.02)) * A('muf'), 0, 0.35).toFixed(3); else delete a.muf;
      if (opts.t) {
        let s = on(0.5) ? 0.008 : on(0.25) || on(0.75) ? 0.004 : 0;
        const ch = group.get(Math.round(n.s * 50));
        if (!drums && ch.length > 1) { const sorted = ch.map(x => x.p).sort((x, y) => x - y); s += sorted.indexOf(n.p) * 0.005; }
        s += noise(seed + 't') * 0.004;
        a.t = +clamp(s * A('t'), -0.025, 0.03).toFixed(4);
      } else delete a.t;
      out.set(n, Object.keys(a).length ? a : null);
      prev = n;
    });
    return notes.length;
  }

  // ---------- state ----------
  const S = { scope: 'clips', only: false, bypass: false, hold: false, live: true, visible: false, preview: new Map(), drawn: new Set() };
  const p = () => L.project;
  const selTrack = () => S.scope === 'clips' ? (L.selClips()[0] || {}).track : S.scope === 'track' ? L.trackById(L.sel.track) : null;
  function prefs() {
    const t = selTrack(), P = t && t.type !== 'audio' ? (t.auraPrefs ||= JSON.parse(JSON.stringify(p().auraPrefs || DEF()))) : (p().auraPrefs ||= DEF());
    P.amt ||= { v: 1, pan: 1, muf: 1, t: 1 };
    return P;
  }
  const kindsOn = P => KINDS.some(({ k }) => P[k]);
  function targets() {
    const lp = S.only && p().loop.on ? [p().loop.start, p().loop.end] : null;
    const keep = b => !lp || (b >= lp[0] - 1e-6 && b < lp[1] - 1e-6);
    let pairs = [];
    if (S.scope === 'clips') pairs = L.selClips().filter(r => r.track.type !== 'audio').map(r => [r.track, r.clip]);
    else if (S.scope === 'track') { const t = L.trackById(L.sel.track); if (t && t.type !== 'audio') pairs = t.clips.map(c => [t, c]); }
    else pairs = p().tracks.filter(t => t.type !== 'audio').flatMap(t => t.clips.map(c => [t, c]));
    if (lp) pairs = pairs.filter(([, c]) => c.start < lp[1] && c.start + c.len > lp[0]);
    const count = pairs.reduce((s, [, c]) => s + (c.notes || []).filter(n => keep(c.start + n.s)).length, 0);
    return { pairs, keep, count };
  }
  const saved = (t, n) => (!t.auraOff && n.a) || null;
  const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
  // what Apply would do, kept apart from the notes
  function compute() {
    S.preview = new Map();
    if (!S.visible || !S.live || !p()) return;
    const P = prefs(); if (!kindsOn(P)) return;
    const { pairs, keep } = targets();
    for (const [t, c] of pairs) shape(t, c, P, keep, S.preview);
  }
  // true when the preview differs from what is saved
  function pending() {
    for (const [t, c] of targets().pairs) for (const n of c.notes || []) if (S.preview.has(n) && !same(S.preview.get(n), saved(t, n))) return true;
    return false;
  }

  // ---------- the tab ----------
  const host = $('#contour');
  host.innerHTML = `
    <div class="ct-bar">
      <h2>Contour</h2>
      <span class="ct-tag" aria-live="polite"></span>
      <span class="ct-seg ct-ab" role="group" aria-label="Compare with the original" title="Compare with the original. With the Contour tab focused, hold Space to hear the original">
        <button data-a="a" aria-pressed="true">A · Contour</button><button data-a="b" aria-pressed="false">B · Original</button>
      </span>
      <button class="ct-play" data-a="play" aria-label="Play">${L.icon('play')}<span>Play</span></button>
      <span class="ct-gap"></span>
      <span class="lbl" id="ct-to">Apply to</span>
      <span class="ct-seg" role="radiogroup" aria-labelledby="ct-to">
        <button role="radio" data-s="clips">Clip</button><button role="radio" data-s="track">Track</button><button role="radio" data-s="all">All tracks</button>
      </span>
      <label class="ct-only"><input type="checkbox"><span></span></label>
      <button class="ct-link" data-a="remove">Remove…</button>
      <button class="ct-link" data-a="undo" hidden>Undo</button>
      <button class="ct-go" data-a="go">Contour this clip</button>
    </div>
    <div class="ct-field">
      <canvas role="img" aria-label="The notes as a landscape: time left to right, pitch bottom to top, loudness as height"></canvas>
      <div class="ct-empty" hidden></div>
      <div class="ct-count" hidden><b></b><span>notes shaped</span></div>
    </div>
    <div class="ct-side">
      ${KINDS.map(K => `
      <div class="ct-row" title="${esc(K.tip)}">
        <button class="ct-sw" data-k="${K.k}" role="switch" aria-checked="false" aria-label="${K.name}"><i class="ct-led"></i><span class="ct-trk"><b></b></span></button>
        <div class="ct-name"><b>${K.name}</b><small>${K.hint}</small></div>
        <canvas class="ct-mini" data-m="${K.k}" aria-hidden="true"></canvas>
      </div>`).join('')}
      <div class="ct-str">
        <label class="lbl" for="ct-amt">Strength</label>
        <output class="ct-big" for="ct-amt"><span>60</span>%</output>
        <input type="range" id="ct-amt" min="0" max="100" step="1" title="Double-click to reset to 60%">
      </div>
      <details class="ct-adv"><summary class="lbl">Amount per shape</summary>
        <div class="ct-advs">${KINDS.map(K => `<label><span>${K.name}</span><input type="range" min="0" max="150" step="5" data-amt="${K.k}"><output></output></label>`).join('')}</div>
      </details>
      <div class="ct-levels" title="The three levels of the mix, each on top of the one before">
        ${['Track volume', 'Automation', 'Contour'].map((n, i) => `<div class="ct-layer${i === 2 ? ' me' : ''}"><span>${n}</span><i><b></b></i></div>`).join('')}
      </div>
      <div class="ct-meters">
        <div class="ct-meter"><span>Level</span><i><b></b></i></div>
        <div class="ct-meter"><span>Width</span><i><b></b></i></div>
        <p class="ct-rest">Level and stereo width show while the song plays</p>
      </div>
    </div>`;
  const q = s => host.querySelector(s), qa = s => [...host.querySelectorAll(s)];
  const field = q('.ct-field canvas'), fx = field.getContext('2d');

  function goLabel() {
    if (S.scope === 'clips') { const n = L.selClips().length; return n > 1 ? `Contour ${n} clips` : 'Contour this clip'; }
    if (S.scope === 'track') { const t = L.trackById(L.sel.track); return `Contour ${t ? t.name : 'this track'}`; }
    return 'Contour all tracks';
  }
  function sync() {
    if (!p()) return;
    const P = prefs(), T = targets(), clips = L.selClips().filter(r => r.track.type !== 'audio'), t = L.trackById(L.sel.track);
    const ok = { clips: clips.length > 0, track: !!t && t.type !== 'audio', all: true };
    qa('[data-s]').forEach(b => {
      const s = b.dataset.s; b.classList.toggle('on', S.scope === s); b.setAttribute('aria-checked', String(S.scope === s)); b.disabled = !ok[s];
      b.title = s === 'clips' && !ok.clips ? 'Select a clip on the timeline first' : s === 'track' && !ok.track ? (t ? 'Audio tracks have no notes to shape' : 'Select a track first') : '';
    });
    const lp = p().loop, only = q('.ct-only');
    only.hidden = !lp.on;
    if (lp.on) { const a = Math.floor(lp.start / 4) + 1, b = Math.max(a, Math.ceil(lp.end / 4)); only.querySelector('span').textContent = a === b ? `Only bar ${a}` : `Only bars ${a}–${b}`; only.title = 'Only the section between the loop markers'; only.querySelector('input').checked = S.only; }
    qa('.ct-sw').forEach(b => { const on = !!P[b.dataset.k]; b.setAttribute('aria-checked', String(on)); b.closest('.ct-row').classList.toggle('on', on); });
    const pct = Math.round(P.amount * 100);
    q('#ct-amt').value = pct; q('.ct-big span').textContent = pct;
    qa('[data-amt]').forEach(r => { const v = Math.round((P.amt[r.dataset.amt] ?? 1) * 100); r.value = v; r.nextElementSibling.textContent = v + '%'; r.disabled = !P[r.dataset.amt]; });
    const tracks = [...new Set(T.pairs.map(([x]) => x))], avg = tracks.length ? tracks.reduce((s, x) => s + x.vol, 0) / tracks.length : 0;
    const autoF = tracks.length ? tracks.filter(x => x.auto && Object.values(x.auto).some(a => Array.isArray(a) && a.length)).length / tracks.length : 0;
    const lv = [clamp(avg, 0, 1), autoF, S.bypass || !kindsOn(P) || !S.live ? 0 : P.amount];
    qa('.ct-layer b').forEach((b, i) => { b.style.width = Math.round(lv[i] * 100) + '%'; });
    q('[data-a="a"]').classList.toggle('on', !S.bypass); q('[data-a="a"]').setAttribute('aria-pressed', String(!S.bypass));
    q('[data-a="b"]').classList.toggle('on', S.bypass); q('[data-a="b"]').setAttribute('aria-pressed', String(S.bypass));
    const empty = q('.ct-empty');
    empty.hidden = T.count > 0;
    empty.textContent = S.scope === 'clips' && !clips.length ? 'Select a clip on the timeline, or choose Track or All tracks' : S.only ? 'No notes inside the loop: move the loop markers over a section with notes' : 'Nothing to shape here: these clips have no notes';
    const diff = T.count > 0 && kindsOn(P) && S.live && pending();
    const go = q('[data-a="go"]');
    go.textContent = diff || !T.count ? goLabel() : 'Applied';
    go.disabled = !diff;
    go.title = !kindsOn(P) ? 'Turn on at least one shape' : '';
    q('.ct-tag').textContent = S.bypass ? 'Playing the original' : diff ? 'Preview: not kept until you apply it' : '';
    q('[data-a="remove"]').disabled = !T.pairs.some(([, c]) => (c.notes || []).some(n => T.keep(c.start + n.s) && n.a));
    const pl = L.engine.playing; q('.ct-play span').textContent = pl ? 'Stop' : 'Play'; q('.ct-play').classList.toggle('on', pl);
  }
  // the clips on the timeline show the preview: note brightness follows each note's level
  function redrawClips(pulse) {
    const ids = new Set(S.visible ? targets().pairs.map(([, c]) => c.id) : []);
    const all = new Set([...ids, ...S.drawn]); S.drawn = ids;
    if (L.arr.redraw) L.arr.redraw([...all]);
    if (pulse && !reduced()) for (const id of ids) { const el = document.querySelector(`.clip[data-clip="${id}"]`); if (el) { el.classList.remove('ct-pulse'); void el.offsetWidth; el.classList.add('ct-pulse'); } }
  }
  function refresh(pulse) {
    if (!S.visible || !p()) return;
    compute(); terrain(); minis(); sync(); redrawClips(pulse); kick();
  }
  const changed = () => { S.live = true; hideCount(); q('[data-a="undo"]').hidden = true; refresh(true); };

  // ---------- the landscape ----------
  const COLS = 64, ROWS = 28, K = 10, HOT = 0.8;
  const plane = new Float32Array(COLS * ROWS);
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) plane[j * COLS + i] = 1 - j / (ROWS - 1);
  const Tcur = new Float32Array(plane), Ttgt = new Float32Array(plane), H = new Float32Array(COLS * ROWS);
  let sCur = 0, pts = [], span = { t0: 0, t1: 4, lo: 48, hi: 72 }, ripples = [], sweep = null, warm = 0;
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1); return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1; };
  const pitchOf = n => n.drums ? span.lo + (((n.p - 36) % 9 + 9) % 9) / 8 * (span.hi - span.lo) : n.p;
  function terrain() {
    const P = prefs(), { pairs, keep } = targets();
    pts = [];
    for (const [t, c] of pairs) for (const n of c.notes || []) { const b = c.start + n.s; if (keep(b)) pts.push({ b, l: n.l, p: n.p, v: n.v, a: S.preview.has(n) ? S.preview.get(n) : saved(t, n), drums: t.type === 'drums' }); }
    if (!pts.length) { Ttgt.set(plane); return; }
    const pitched = pts.filter(x => !x.drums).map(x => x.p);
    let lo = pitched.length ? Math.min(...pitched) - 4 : 36, hi = pitched.length ? Math.max(...pitched) + 5 : 84;
    if (hi - lo < 14) { const m = (hi + lo) / 2; lo = m - 7; hi = m + 7; }
    const t0 = Math.floor(Math.min(...pts.map(x => x.b)) / 4) * 4, t1 = Math.max(t0 + 4, Math.ceil(Math.max(...pts.map(x => x.b + Math.min(x.l, 4))) / 4) * 4);
    span = { t0, t1, lo, hi };
    const tl = t1 - t0, spread = P.pan ? 1 + 0.35 * (P.amt.pan ?? 1) : 1, loose = P.t ? 0.08 * (P.amt.t ?? 1) : 0;
    const bump = new Float32Array(COLS * ROWS), step = Math.ceil(pts.length / 600);
    for (let k = 0; k < pts.length; k += step) {
      const n = pts[k], len = Math.min(n.l, 2), y0 = (hi - pitchOf(n)) / (hi - lo);
      const cx = (n.b + len * 0.35 - t0) / tl * (COLS - 1), cy = y0 * (ROWS - 1);
      const gain = P.v && n.a && n.a.v ? n.a.v ** 1.6 : 1, amp = n.v * gain * step, rx = clamp(len / tl * (COLS - 1) * 0.6, 0.8, 5), ry = 1.3 * spread;
      for (let j = Math.max(0, Math.floor(cy - ry * 2.5)); j <= Math.min(ROWS - 1, Math.ceil(cy + ry * 2.5)); j++)
        for (let i = Math.max(0, Math.floor(cx - rx * 2.5)); i <= Math.min(COLS - 1, Math.ceil(cx + rx * 2.5)); i++)
          bump[j * COLS + i] += amp * Math.exp(-((i - cx) ** 2) / (2 * rx * rx) - ((j - cy) ** 2) / (2 * ry * ry));
    }
    let mx = 0; for (const b of bump) mx = Math.max(mx, b);
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
      const k = j * COLS + i;
      Ttgt[k] = clamp(0.84 * (mx ? (bump[k] / mx) ** 0.65 : 0) + 0.03 + vnoise(i * 0.16, j * 0.22) * 0.012 + (loose ? vnoise(i * 0.7 + 9, j * 0.9) * loose : 0), 0, 1);
    }
  }
  // colours come from the theme, so the field fits every theme
  let tok = null;
  const rgb = c => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = '#000'; x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  function tokens() {
    const cs = getComputedStyle(q('.ct-field')), g = v => cs.getPropertyValue(v).trim();
    tok = { well: g('--ink') || '#1c1b19', line: rgb(g('--paper') || '#d8d3c7'), sig: rgb(g('--sig') || '#e4572e'), ink: g('--ink') || '#1c1b19' };
  }
  const off = document.createElement('canvas'), ox = off.getContext('2d');
  function draw() {
    const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(field.clientWidth * dpr), Hh = Math.round(field.clientHeight * dpr);
    if (!W || !Hh) return;
    if (field.width !== W || field.height !== Hh) { field.width = W; field.height = Hh; }
    if (!tok) tokens();
    const [lr, lg, lb] = tok.line, [sr, sg, sb] = tok.sig;
    for (let k = 0; k < H.length; k++) H[k] = plane[k] + (Tcur[k] - plane[k]) * sCur;
    fx.fillStyle = tok.well; fx.fillRect(0, 0, W, Hh);
    const tl = span.t1 - span.t0, X = b => (b - span.t0) / tl * W, Y = pch => (span.hi - pch) / (span.hi - span.lo) * Hh;
    // bars and beats, with the bar numbers along the top
    fx.font = `600 ${10 * dpr}px ${getComputedStyle(document.body).fontFamily}`; fx.textBaseline = 'top';
    for (let b = span.t0; b <= span.t1; b++) {
      const x = Math.round(X(b)), bar = (b % 4) === 0;
      fx.fillStyle = `rgba(${lr},${lg},${lb},${bar ? 0.18 : 0.06})`; fx.fillRect(x, 0, Math.max(1, Math.round(dpr)), Hh);
      if (bar && b < span.t1) { fx.fillStyle = `rgba(${lr},${lg},${lb},.6)`; fx.fillText(String(b / 4 + 1), x + 4 * dpr, 4 * dpr); }
    }
    // only the peaks are filled, in the one hot colour
    const w2 = Math.max(2, W >> 2), h2 = Math.max(2, Hh >> 2);
    if (off.width !== w2 || off.height !== h2) { off.width = w2; off.height = h2; }
    const img = ox.createImageData(w2, h2), d = img.data, fa = Math.round(255 * (0.18 + warm * 0.3));
    if (sCur > 0.02) for (let y = 0; y < h2; y++) {
      const gy = y / (h2 - 1) * (ROWS - 1), j = Math.min(ROWS - 2, Math.floor(gy)), fy = gy - j;
      for (let x = 0; x < w2; x++) {
        const gx = x / (w2 - 1) * (COLS - 1), i = Math.min(COLS - 2, Math.floor(gx)), f = gx - i, k = j * COLS + i;
        const h = (H[k] * (1 - f) + H[k + 1] * f) * (1 - fy) + (H[k + COLS] * (1 - f) + H[k + COLS + 1] * f) * fy;
        if (h > HOT) { const o = (y * w2 + x) * 4; d[o] = sr; d[o + 1] = sg; d[o + 2] = sb; d[o + 3] = fa; }
      }
    }
    ox.putImageData(img, 0, 0);
    fx.imageSmoothingEnabled = true; fx.drawImage(off, 0, 0, W, Hh);
    // thin, even contour lines (marching squares)
    const sx = W / (COLS - 1), sy = Hh / (ROWS - 1);
    fx.lineWidth = Math.max(1, dpr); fx.lineJoin = 'round';
    for (let b = 1; b < K; b++) {
      const lv = b / K, hot = lv >= HOT && sCur > 0.02;
      fx.strokeStyle = hot ? `rgb(${sr},${sg},${sb})` : `rgba(${lr},${lg},${lb},${b % 5 === 0 ? 0.4 : 0.22})`;
      fx.beginPath();
      for (let j = 0; j < ROWS - 1; j++) for (let i = 0; i < COLS - 1; i++) {
        const k = j * COLS + i, a = H[k], bb = H[k + 1], c = H[k + COLS + 1], e = H[k + COLS];
        const idx = (a > lv ? 8 : 0) | (bb > lv ? 4 : 0) | (c > lv ? 2 : 0) | (e > lv ? 1 : 0);
        if (!idx || idx === 15) continue;
        const t = (u, v) => (lv - u) / (v - u || 1e-6);
        const T = [(i + t(a, bb)) * sx, j * sy], R = [(i + 1) * sx, (j + t(bb, c)) * sy], B = [(i + t(e, c)) * sx, (j + 1) * sy], Lf = [i * sx, (j + t(a, e)) * sy];
        const seg = (u, v) => { fx.moveTo(u[0], u[1]); fx.lineTo(v[0], v[1]); };
        switch (idx) {
          case 1: case 14: seg(Lf, B); break;
          case 2: case 13: seg(B, R); break;
          case 3: case 12: seg(Lf, R); break;
          case 4: case 11: seg(T, R); break;
          case 5: seg(Lf, T); seg(B, R); break;
          case 6: case 9: seg(T, B); break;
          case 7: case 8: seg(Lf, T); break;
          case 10: seg(T, R); seg(Lf, B); break;
        }
      }
      fx.stroke();
    }
    // the notes themselves, faintly, so the peaks visibly come from them
    fx.fillStyle = `rgba(${lr},${lg},${lb},.5)`;
    const nh = Math.max(1.5 * dpr, Hh / (span.hi - span.lo) * 0.35);
    for (const n of pts) fx.fillRect(X(n.b), Y(pitchOf(n)) - nh / 2, Math.max(2 * dpr, Math.min(n.l, 4) / tl * W - dpr), nh);
    // the playhead and the notes sounding now
    if (L.engine.playing && pts.length) {
      const x = X(L.engine.currentBeat());
      if (x >= 0 && x <= W) { fx.fillStyle = `rgb(${sr},${sg},${sb})`; fx.fillRect(x, 0, 1.5 * dpr, Hh); }
    }
    for (const r of ripples) {
      const k = r.age / 700;
      fx.strokeStyle = `rgba(${sr},${sg},${sb},${(1 - k) * 0.9})`; fx.lineWidth = 1.5 * dpr;
      fx.beginPath(); fx.arc(r.x * W, r.y * Hh, (4 + k * 34) * dpr, 0, Math.PI * 2); fx.stroke();
    }
    if (sweep) {
      const x = sweep.age / 600 * W;
      fx.fillStyle = `rgba(${sr},${sg},${sb},.12)`; fx.fillRect(0, 0, x, Hh);
      fx.fillStyle = `rgb(${sr},${sg},${sb})`; fx.fillRect(x, 0, 2 * dpr, Hh);
    }
  }
  const ripple = n => { if (reduced()) return; ripples.push({ x: (n.b - span.t0) / (span.t1 - span.t0), y: (span.hi - pitchOf(n)) / (span.hi - span.lo), age: 0 }); if (ripples.length > 48) ripples.shift(); };

  // ---------- meters: level and stereo width of the whole mix ----------
  let tap = null, lvl = 0, wid = 0;
  function openTap() {
    try {
      const G = L.engine.graph(), c = G.ctx, split = c.createChannelSplitter(2), aL = c.createAnalyser(), aR = c.createAnalyser();
      aL.fftSize = aR.fftSize = 1024; G.limiter.connect(split); split.connect(aL, 0); split.connect(aR, 1);
      tap = { G, split, aL, aR, bl: new Float32Array(1024), br: new Float32Array(1024) };
    } catch { tap = null; }
  }
  function closeTap() { if (tap) try { tap.G.limiter.disconnect(tap.split); } catch { /* gone */ } tap = null; }
  function meters() {
    const pl = L.engine.playing;
    host.classList.toggle('ct-playing', pl);
    let L2 = 0, W2 = 0;
    if (pl && (!tap || tap.G !== L.engine.graph())) { closeTap(); openTap(); } // the engine may have rebuilt its graph
    if (tap && pl) {
      tap.aL.getFloatTimeDomainData(tap.bl); tap.aR.getFloatTimeDomainData(tap.br);
      let pk = 0, m = 0, s = 0;
      for (let i = 0; i < 1024; i++) { const l = tap.bl[i], r = tap.br[i]; pk = Math.max(pk, Math.abs(l), Math.abs(r)); m += ((l + r) / 2) ** 2; s += ((l - r) / 2) ** 2; }
      L2 = pk > 1e-5 ? clamp((20 * Math.log10(pk) + 48) / 48, 0, 1) : 0; W2 = m > 1e-9 ? clamp(Math.sqrt(s / m), 0, 1) : 0;
    }
    lvl += (L2 - lvl) * 0.35; wid += (W2 - wid) * 0.2;
    if (lvl < 0.004) lvl = 0; if (wid < 0.004) wid = 0;
    const [a, b] = qa('.ct-meter b'); a.style.width = (lvl * 100).toFixed(1) + '%'; b.style.width = (wid * 100).toFixed(1) + '%';
    return lvl > 0 || wid > 0;
  }

  // ---------- the loop: runs only while something is moving ----------
  let raf = 0, last = 0, lastBeat = null, wasPlaying = false;
  const kick = () => { if (!raf && S.visible) raf = requestAnimationFrame(tick); };
  function tick(now) {
    raf = 0;
    if (!S.visible) { closeTap(); return; }
    const dt = Math.min(64, last ? now - last : 16); last = now;
    let busy = false;
    const k = reduced() ? 1 : 1 - Math.exp(-dt / 60), P = prefs();
    const sTgt = S.bypass || !S.live || !kindsOn(P) ? 0 : Math.max(P.amount, 0.0001) ** 0.7;
    if (Math.abs(sTgt - sCur) > 0.002) { sCur += (sTgt - sCur) * k; busy = true; } else sCur = sTgt;
    const wT = S.bypass || !S.live || !P.muf ? 0 : P.amount * (P.amt.muf ?? 1);
    if (Math.abs(wT - warm) > 0.002) { warm += (wT - warm) * k; busy = true; } else warm = wT;
    for (let i = 0; i < Tcur.length; i++) { const d = Ttgt[i] - Tcur[i]; if (Math.abs(d) > 0.002) { Tcur[i] += d * k; busy = true; } else Tcur[i] = Ttgt[i]; }
    const pl = L.engine.playing;
    if (pl) {
      busy = true;
      const beat = L.engine.currentBeat();
      if (lastBeat !== null && beat > lastBeat && beat - lastBeat < 2) for (const n of pts) if (n.b > lastBeat && n.b <= beat) ripple(n);
      lastBeat = beat;
    } else lastBeat = null;
    if (pl !== wasPlaying) { wasPlaying = pl; sync(); }
    ripples.forEach(r => { r.age += dt; }); ripples = ripples.filter(r => r.age < 700); if (ripples.length) busy = true;
    if (sweep) { sweep.age += dt; if (sweep.age >= 600) sweep = null; else busy = true; }
    draw();
    if (meters()) busy = true;
    if (busy) raf = requestAnimationFrame(tick); else last = 0;
  }

  // ---------- previews beside each shape, drawn from the notes as shaped ----------
  function minis() {
    if (!tok) tokens();
    const P = prefs(), tl = span.t1 - span.t0, list = pts.length > 96 ? pts.filter((_, i) => i % Math.ceil(pts.length / 96) === 0) : pts;
    const [sr, sg, sb] = tok.sig, sig = `rgb(${sr},${sg},${sb})`, ink = getComputedStyle(host).getPropertyValue('--ink').trim() || '#000';
    qa('.ct-mini').forEach(cv => {
      const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
      if (!w || !h) return;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const m = cv.dataset.m, c = cv.getContext('2d'), on = P[m] && S.live && !S.bypass;
      c.clearRect(0, 0, w, h);
      c.globalAlpha = 0.3; c.fillStyle = ink; c.fillRect(0, Math.round(h / 2), w, dpr); c.globalAlpha = 1;
      if (!on || !list.length) return;
      const X = n => 3 * dpr + (n.b - span.t0) / tl * (w - 6 * dpr);
      c.fillStyle = sig;
      for (const n of list) {
        const a = n.a || {};
        if (m === 'v' && a.v) { const db = 20 * Math.log10(a.v), y = h / 2 - db / 4 * (h / 2 - 2 * dpr); c.fillRect(X(n) - dpr, Math.min(y, h / 2), 2 * dpr, Math.abs(y - h / 2) || dpr); }
        if (m === 'pan' && a.pan !== undefined) { c.beginPath(); c.arc(X(n), h / 2 - a.pan / 0.6 * (h / 2 - 3 * dpr), 2 * dpr, 0, 7); c.fill(); }
        if (m === 'muf' && a.muf !== undefined) { c.globalAlpha = clamp(1 - a.muf * 2.6, 0.12, 1); c.fillRect(X(n) - dpr, 3 * dpr, 2 * dpr, h - 6 * dpr); c.globalAlpha = 1; }
        if (m === 't' && a.t !== undefined) { const dx = a.t * 600 * dpr; c.globalAlpha = 0.35; c.fillStyle = ink; c.fillRect(X(n) - dpr / 2, 3 * dpr, dpr, h / 2 - 3 * dpr); c.globalAlpha = 1; c.fillStyle = sig; c.fillRect(X(n) + dx - dpr, h / 2, 2 * dpr, h / 2 - 3 * dpr); }
      }
    });
  }

  // ---------- applying ----------
  function showCount() { const el = q('.ct-count'); el.hidden = false; void el.offsetWidth; el.classList.add('in'); }
  function hideCount() { const el = q('.ct-count'); el.classList.remove('in'); el.hidden = true; }
  function apply() {
    const P = prefs(), T = targets();
    if (!T.count || !kindsOn(P)) return;
    compute();
    let n = 0;
    for (const [note, a] of S.preview) { if (a) note.a = { ...a }; else delete note.a; n++; }
    const tracks = new Set(T.pairs.map(([t]) => t));
    tracks.forEach(t => { t.auraOff = false; t.auraPrefs = JSON.parse(JSON.stringify(P)); });
    p().auraPrefs = JSON.parse(JSON.stringify(P));
    L.commit();
    q('.ct-count b').textContent = n.toLocaleString(); hideCount();
    const ids = T.pairs.map(([, c]) => c.id);
    requestAnimationFrame(() => ids.forEach(id => { const el = document.querySelector(`.clip[data-clip="${id}"]`); if (el) { el.classList.remove('ct-sweep'); void el.offsetWidth; el.classList.add('ct-sweep'); setTimeout(() => el.classList.remove('ct-sweep'), 900); } }));
    if (!reduced()) { sweep = { age: 0 }; kick(); }
    setTimeout(showCount, reduced() ? 0 : 620);
    q('[data-a="undo"]').hidden = false;
    L.toast(`Contour shaped ${n} note${n === 1 ? '' : 's'} on ${tracks.size} track${tracks.size === 1 ? '' : 's'}`, 8000, { label: 'Undo', fn: undo });
    sync();
  }
  function undo() { L.undo(); S.live = false; hideCount(); q('[data-a="undo"]').hidden = true; refresh(false); }
  async function remove() {
    const T = targets(), where = S.scope === 'clips' ? (L.selClips().length > 1 ? 'the selected clips' : 'this clip') : S.scope === 'track' ? (L.trackById(L.sel.track) || {}).name : 'every track';
    if (!await L.ask(`Remove Contour from ${esc(where)}${S.only ? ' inside the loop' : ''}? The notes go back to how you played them.`, 'Remove', 'Keep it')) return;
    let n = 0;
    for (const [, c] of T.pairs) for (const x of c.notes || []) if (T.keep(c.start + x.s) && x.a) { delete x.a; n++; }
    S.live = false; hideCount();
    L.commit(); refresh(false); // the land flattens back
    L.toast(`Contour removed from ${n} note${n === 1 ? '' : 's'}`, 6000, { label: 'Undo', fn: undo });
  }
  function setBypass(on) { S.bypass = on; L.contour.bypass = on; minis(); sync(); redrawClips(false); kick(); }
  function play() {
    // start where the shaped notes are, so the ripples begin straight away
    if (!L.engine.playing && pts.length && (L.pos < span.t0 || L.pos >= span.t1)) L.pos = span.t0;
    L.engine.toggle(); sync(); kick();
  }

  // ---------- events ----------
  host.addEventListener('click', e => {
    const sw = e.target.closest('.ct-sw'), seg = e.target.closest('[data-s]'), a = e.target.closest('[data-a]')?.dataset.a;
    if (sw) { const P = prefs(); P[sw.dataset.k] = !P[sw.dataset.k]; if (pts.length) ripple(pts[Math.floor(pts.length / 2)]); changed(); return; }
    if (seg && !seg.disabled) { S.scope = seg.dataset.s; changed(); return; }
    if (a === 'go') apply();
    else if (a === 'remove') remove();
    else if (a === 'undo') undo();
    else if (a === 'a') setBypass(false);
    else if (a === 'b') setBypass(true);
    else if (a === 'play') play();
  });
  host.addEventListener('input', e => {
    if (e.target.id === 'ct-amt') { prefs().amount = +e.target.value / 100; changed(); }
    else if (e.target.dataset.amt) { prefs().amt[e.target.dataset.amt] = +e.target.value / 100; changed(); }
  });
  q('#ct-amt').addEventListener('dblclick', () => { prefs().amount = 0.6; changed(); });
  q('.ct-only input').addEventListener('change', e => { S.only = e.target.checked; changed(); });
  const go = q('[data-a="go"]');
  go.addEventListener('pointerenter', () => targets().pairs.forEach(([, c]) => document.querySelector(`.clip[data-clip="${c.id}"]`)?.classList.add('ct-target')));
  go.addEventListener('pointerleave', () => document.querySelectorAll('.clip.ct-target').forEach(el => el.classList.remove('ct-target')));
  // with the tab focused, holding Space plays the original instead of starting the transport
  const typing = el => el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['range', 'checkbox'].includes(el.type)));
  host.addEventListener('keydown', e => { if (e.code === 'Space' && !typing(e.target)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) { S.hold = true; setBypass(true); } } });
  host.addEventListener('keyup', e => { if (e.code === 'Space' && S.hold) { e.preventDefault(); e.stopPropagation(); S.hold = false; setBypass(false); } });
  new ResizeObserver(() => { if (S.visible) { draw(); minis(); } }).observe(q('.ct-field'));
  // playback started from anywhere wakes the field, so the playhead and ripples run
  setInterval(() => { if (S.visible && L.engine.playing && !raf) kick(); }, 250);

  // shown and hidden with its tab
  function visible(on) {
    if (on === S.visible) return;
    S.visible = on;
    if (on) {
      const clips = L.selClips().filter(r => r.track.type !== 'audio'), t = L.trackById(L.sel.track);
      S.scope = clips.length ? 'clips' : t && t.type !== 'audio' ? 'track' : 'all';
      S.live = true; tok = null; sCur = 0; Tcur.set(plane); ripples = []; sweep = null;
      openTap(); refresh(false); // the land rises from flat to the shaped music
    } else {
      S.preview = new Map(); S.bypass = false; L.contour.bypass = false; closeTap(); hideCount();
      document.querySelectorAll('.clip.ct-target').forEach(el => el.classList.remove('ct-target'));
      redrawClips(false);
    }
  }
  L.on('change', () => { if (S.visible) refresh(false); });
  L.on('sel', () => {
    if (!S.visible) return;
    if (S.scope === 'clips' && !L.selClips().length) { const t = L.trackById(L.sel.track); if (t && t.type !== 'audio') S.scope = 'track'; }
    refresh(false);
  });
  new MutationObserver(() => { tok = null; if (S.visible) { draw(); minis(); } }).observe(document.documentElement, { attributes: true });

  const btn = $('#b-contour');
  btn.onclick = () => L.showTab('contour');
  const has = c => !!(c.notes && c.notes.some(n => n.a));
  L.on('change', () => { btn.classList.toggle('has', !!(p() && p().tracks.some(t => !t.auraOff && t.clips.some(has)))); });

  // what the engine and the clips ask: the change Contour makes to one note, or null.
  // An export (an offline render) always uses what is saved, never the preview.
  function of(t, n, g) {
    if (g && typeof OfflineAudioContext !== 'undefined' && g.ctx instanceof OfflineAudioContext) return saved(t, n);
    if (L.contour.bypass) return null;
    if (S.visible && S.preview.has(n)) return S.preview.get(n);
    return saved(t, n);
  }
  return { of, has, visible, bypass: false, KINDS };
})();
