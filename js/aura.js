'use strict';
// Aura: a smart mix that shapes every note the way a real player would.
// The mix has three levels, each on top of the one before:
//   1. the track's volume (its fader),
//   2. your own automation lines,
//   3. Aura, note by note.
// Aura is off until you press its button. It then gives the chosen notes their own small changes, stored on each
// note as n.a = { v: volume (a multiplier), pan: -1..1, muf: 0..1 (how muffled), t: seconds early or late }.
// Each one can be dragged in the Editor's lane, and a track's Aura can be switched off without losing it.
L.aura = (() => {
  const { $, esc, clamp } = L;
  const KINDS = [
    ['v', 'Volume', 'Higher notes a little louder, lower ones softer; strong beats lean in, in-between notes step back; phrases swell towards their peak; the tune in a chord sings over the inner notes'],
    ['pan', 'Pan', 'Spreads notes across the stereo picture by pitch, low to the left and high to the right, like sitting in front of a piano or an ensemble'],
    ['muf', 'Tone', 'Softer and lower notes are a little darker, louder and higher ones brighter, as on a real instrument'],
    ['t', 'Timing', 'A human feel: off-beats sit slightly back, chords roll a few milliseconds from the bottom up'],
  ];

  // a steady "random" number for each note, so applying twice gives the same result
  const noise = (seed) => { let h = 2166136261; for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619); return ((h >>> 0) / 4294967296) * 2 - 1; };
  const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 60; };

  // ---------- the rules ----------
  // notes: the clip's notes; song beat of a note = c.start + n.s; only notes passing keep() are changed
  function shape(t, c, opts, keep) {
    const drums = t.type === 'drums', amt = opts.amount;
    const notes = c.notes.filter(n => keep(c.start + n.s)).sort((a, b) => a.s - b.s || a.p - b.p);
    if (!notes.length) return 0;
    const centre = median(t.clips.flatMap(k => k.notes.map(n => n.p)));
    // chords: notes that start together
    const group = new Map();
    for (const n of notes) { const k = Math.round(n.s * 50); if (!group.has(k)) group.set(k, []); group.get(k).push(n); }
    // phrases: runs of notes with less than a beat of rest between them; each swells towards its highest note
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
      // how strong this moment of the bar is
      let metre = on(0) ? (Math.abs(inBar) < 0.02 ? 1.6 : Math.abs(inBar - 2) < 0.02 ? 0.8 : 0) : on(0.5) ? -1 : on(0.25) || on(0.75) ? -1.8 : -0.6;
      let db = 0;
      if (drums) {
        const lane = ((n.p - 36) % 9 + 9) % 9; // kick, snare, clap, hat, open hat, tom, rim, crash, cowbell
        if (lane === 3 || lane === 4) db += metre * 1.2;            // hats carry the groove's accents
        else if (lane === 0) db += Math.abs(inBar) < 0.02 ? 1 : metre * 0.4;
        else if (lane === 1 || lane === 2) db += on(0) && (Math.abs(inBar - 1) < 0.02 || Math.abs(inBar - 3) < 0.02) ? 1 : -0.5;
        else db += metre * 0.5;
        if (n.v < 0.4) db -= 1; // ghost notes stay ghostly
      } else {
        db += clamp((n.p - centre) * 0.25, -3, 3);                  // higher louder, lower softer
        db += metre * 0.8;
        db += arc.get(n) || 0;                                       // phrases swell towards their peak
        if (last.has(n) && n.l < 2) db -= 1;                         // and settle at the end
        if (n.l >= 2) db += 0.8; else if (n.l <= 0.25) db -= 0.8;    // long notes bloom, quick ones are lighter
        const ch = group.get(Math.round(n.s * 50));
        if (ch.length > 1) {                                         // the tune in a chord sings over the inner notes
          const ps = ch.map(x => x.p), hi = Math.max(...ps), lo = Math.min(...ps);
          db += n.p === hi ? 1.2 : n.p === lo ? 0.4 : -1.5;
        }
        rep = prev && prev.p === n.p ? rep + 1 : 0;                  // a repeated note is never played twice the same
        if (rep % 2 === 1) db -= 0.7;
      }
      db += noise(seed) * 0.6;
      const a = n.a ? { ...n.a } : {};
      if (opts.v) a.v = +(10 ** (db * amt / 20)).toFixed(3);
      if (opts.pan && !drums) {
        const ch = group.get(Math.round(n.s * 50)), wide = ch.length > 1 ? 1.25 : 1;
        a.pan = +clamp(((n.p - centre) / 24 * 0.45 * wide + noise(seed + 'p') * 0.04) * amt, -0.6, 0.6).toFixed(3);
      }
      if (opts.muf) a.muf = +clamp((0.1 - db * 0.035 + (centre - n.p) / 48 * 0.15 + (drums ? 0 : 0.02)) * amt, 0, 0.35).toFixed(3);
      if (opts.t) {
        let s = on(0.5) ? 0.008 : on(0.25) || on(0.75) ? 0.004 : 0;
        const ch = group.get(Math.round(n.s * 50));
        if (!drums && ch.length > 1) { const sorted = ch.map(x => x.p).sort((x, y) => x - y); s += sorted.indexOf(n.p) * 0.005; }
        s += noise(seed + 't') * 0.004;
        a.t = +clamp(s * amt, -0.025, 0.03).toFixed(4);
      }
      n.a = a;
      prev = n;
    });
    return notes.length;
  }

  // ---------- which notes ----------
  function targets(scope, onlyLoop) {
    const p = L.project, lp = onlyLoop && p.loop.on ? [p.loop.start, p.loop.end] : null;
    const keep = b => !lp || (b >= lp[0] - 1e-6 && b < lp[1] - 1e-6);
    let pairs = [];
    if (scope === 'clips') pairs = L.selClips().filter(r => r.track.type !== 'audio').map(r => [r.track, r.clip]);
    else if (scope === 'track') { const t = L.trackById(L.sel.track); if (t && t.type !== 'audio') pairs = t.clips.map(c => [t, c]); }
    else pairs = p.tracks.filter(t => t.type !== 'audio').flatMap(t => t.clips.map(c => [t, c]));
    if (lp) pairs = pairs.filter(([, c]) => c.start < lp[1] && c.start + c.len > lp[0]);
    return { pairs, keep };
  }

  // ---------- the panel ----------
  const dlg = document.createElement('dialog');
  dlg.id = 'aura'; document.body.append(dlg);
  const prefs = () => L.project.auraPrefs || (L.project.auraPrefs = { v: true, pan: true, muf: true, t: false, amount: 0.6 });
  const bars = lp => { const a = Math.floor(lp.start / 4) + 1, b = Math.max(a, Math.ceil(lp.end / 4)); return a === b ? `bar ${a}` : `bars ${a} to ${b}`; };
  function render() {
    const P = prefs(), p = L.project, clips = L.selClips().filter(r => r.track.type !== 'audio'), t = L.trackById(L.sel.track);
    const scope = dlg.dataset.scope || (clips.length ? 'clips' : t && t.type !== 'audio' ? 'track' : 'all');
    dlg.dataset.scope = scope;
    const opt = (v, label, ok) => `<label class="au-opt${ok ? '' : ' off'}"><input type="radio" name="au-scope" value="${v}"${scope === v ? ' checked' : ''}${ok ? '' : ' disabled'}><span>${label}</span></label>`;
    const offs = p.tracks.filter(x => x.auraOff && x.clips.some(c => c.notes && c.notes.some(n => n.a)));
    dlg.innerHTML = `<div class="au-orb" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="au-head"><h2>Aura</h2><button class="ib" data-a="close" aria-label="Close">×</button></div>
      <p class="au-sub">Makes the mix breathe like real players, note by note. It sits on top of your track volume and your automation, and every change it makes can be dragged in the Editor.</p>
      <div class="au-levels"><span><b>1</b>Track volume</span><span><b>2</b>Your automation</span><span class="me"><b>3</b>Aura, note by note</span></div>
      <h3>Shape</h3>
      <div class="au-kinds">${KINDS.map(([k, name, how]) => `<button class="au-kind${P[k] ? ' on' : ''}" data-k="${k}" title="${esc(how)}"><i></i>${name}</button>`).join('')}</div>
      <p class="au-how">${KINDS.filter(([k]) => P[k]).map(([, n, h]) => `<b>${n}:</b> ${h}.`).join(' ') || 'Pick at least one thing to shape.'}</p>
      <h3>Strength <output>${Math.round(P.amount * 100)}%</output></h3>
      <input type="range" class="au-amt" min="0.1" max="1" step="0.05" value="${P.amount}">
      <h3>Apply to</h3>
      <div class="au-scope">
        ${opt('clips', `Selected clip${clips.length === 1 ? '' : 's'}${clips.length ? ` (${clips.length})` : ''}`, clips.length)}
        ${opt('track', t && t.type !== 'audio' ? `The track ${esc(t.name)}` : 'The selected track', t && t.type !== 'audio')}
        ${opt('all', 'Every track', true)}
      </div>
      ${p.loop.on ? `<label class="au-loop"><input type="checkbox" class="au-only"${dlg.dataset.only === '1' ? ' checked' : ''}> Only the section between the loop markers (${bars(p.loop)})</label>` : '<p class="au-tip">To shape just one section, set the loop markers around it (drag along the top of the ruler).</p>'}
      ${offs.length ? `<p class="au-tip">Aura is switched off on ${offs.map(x => esc(x.name)).join(', ')}. <button class="au-link" data-a="wake">Switch it back on</button></p>` : ''}
      <div class="au-foot"><button data-a="clear">Remove Aura</button><button class="au-go" data-a="go"${KINDS.some(([k]) => P[k]) ? '' : ' disabled'}><span>✦ Apply Aura</span></button></div>`;
  }
  function run(clear) {
    const P = prefs(), { pairs, keep } = targets(dlg.dataset.scope, dlg.dataset.only === '1');
    if (!pairs.length) return L.toast('Nothing to shape there: pick clips or a track with notes in it');
    let n = 0;
    for (const [t, c] of pairs) {
      if (clear) for (const x of c.notes) { if (keep(c.start + x.s) && x.a) { delete x.a; n++; } }
      else { n += shape(t, c, P, keep); t.auraOff = false; }
    }
    L.commit();
    dlg.close();
    if (!clear) sweep(pairs.map(([, c]) => c.id));
    const tracks = new Set(pairs.map(([t]) => t.id)).size;
    L.toast(clear ? `Aura removed from ${n} note${n === 1 ? '' : 's'}` : `Aura shaped ${n} note${n === 1 ? '' : 's'} on ${tracks} track${tracks === 1 ? '' : 's'}. Open a clip in the Editor and pick an Aura lane under the notes to see and drag each change`, 7000);
  }
  // the shaped clips shimmer for a moment
  function sweep(ids) {
    requestAnimationFrame(() => ids.forEach(id => {
      const el = document.querySelector(`.clip[data-clip="${id}"]`); if (!el) return;
      el.classList.remove('aura-sweep'); void el.offsetWidth; el.classList.add('aura-sweep');
      setTimeout(() => el.classList.remove('aura-sweep'), 1600);
    }));
    const b = $('#b-aura'); if (b) { b.classList.remove('burst'); void b.offsetWidth; b.classList.add('burst'); }
  }
  dlg.addEventListener('click', e => {
    const k = e.target.closest('[data-k]'), a = e.target.closest('[data-a]')?.dataset.a;
    if (k) { const P = prefs(); P[k.dataset.k] = !P[k.dataset.k]; render(); }
    else if (a === 'close') dlg.close();
    else if (a === 'go') run(false);
    else if (a === 'clear') run(true);
    else if (a === 'wake') { L.project.tracks.forEach(t => { t.auraOff = false; }); L.commit(); render(); }
  });
  dlg.addEventListener('input', e => {
    if (e.target.classList.contains('au-amt')) { prefs().amount = +e.target.value; dlg.querySelector('h3 output').textContent = Math.round(prefs().amount * 100) + '%'; }
  });
  dlg.addEventListener('change', e => {
    if (e.target.name === 'au-scope') dlg.dataset.scope = e.target.value;
    if (e.target.classList.contains('au-only')) dlg.dataset.only = e.target.checked ? '1' : '';
  });
  function open() { delete dlg.dataset.scope; render(); dlg.showModal(); }
  $('#b-aura').onclick = open;

  // ---------- what the engine and the Editor ask ----------
  // the change Aura makes to one note, or null (switched off on this track, or none)
  const of = (t, n) => (!t.auraOff && n.a) || null;
  return { open, of, KINDS, has: c => !!(c.notes && c.notes.some(n => n.a)) };
})();
