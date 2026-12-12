'use strict';
// Make an instrument from your own sound: record yourself singing or playing a note (or a few, at different heights)
// and Lathe turns it into an instrument that plays on every key.
// Each recording is cleaned up the way a sample library would be: the silence before and after is cut, the level is
// evened out, its exact pitch is measured (so it plays in tune even if the note was a little sharp or flat), and the
// steady middle is turned into a seamless loop so a held key keeps sounding. Each key then plays the recorded note
// nearest to it, sped up or slowed down to the right pitch.
L.maker = (() => {
  const { $, esc } = L, E = L.engine;
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const name = p => NOTES[Math.round(p) % 12] + (Math.floor(Math.round(p) / 12) - 1);
  const dlg = document.createElement('dialog');
  dlg.id = 'maker'; document.body.append(dlg);
  const fileIn = Object.assign(document.createElement('input'), { type: 'file', accept: 'audio/*,video/*', multiple: true, hidden: true });
  document.body.append(fileIn);

  let forTrack = null, notes = [], title = 'My voice', hold = true, rec = null, previewSrc = null;

  // ---------- cleaning up one recording ----------
  function prepare(raw) {
    const sr = raw.sampleRate, n = raw.length;
    // one channel: a microphone is one channel anyway, and it halves the size
    const x = new Float32Array(n);
    for (let c = 0; c < raw.numberOfChannels; c++) { const d = raw.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] / raw.numberOfChannels; }
    // loudness every 10 ms, to find where the sound starts and stops
    const hop = Math.round(sr / 100), fr = [];
    for (let i = 0; i + hop <= n; i += hop) { let e = 0; for (let j = 0; j < hop; j++) e += x[i + j] * x[i + j]; fr.push(Math.sqrt(e / hop)); }
    const peak = Math.max(...fr, 0);
    if (peak < 0.003) throw new Error('that recording is silent; check the microphone and try again');
    const on = fr.findIndex(v => v > peak * 0.1), off = fr.length - 1 - [...fr].reverse().findIndex(v => v > peak * 0.04);
    const a = Math.max(0, (on - 2) * hop), z = Math.min(n, (off + 4) * hop), len = z - a;
    if (len < sr * 0.08) throw new Error('that sound is too short; hold the note for a second or two');
    const y = x.slice(a, z);
    let m = 0; for (const v of y) m = Math.max(m, Math.abs(v));
    for (let i = 0; i < len; i++) y[i] *= 0.9 / m;
    const buf = new AudioBuffer({ length: len, numberOfChannels: 1, sampleRate: sr });
    buf.copyToChannel(y, 0);

    // its pitch: the middle value of the steady part, kept as a fraction so it can be played exactly in tune
    let root = null;
    try {
      const ps = L.hum.track(buf).frames.filter(f => f.p !== null).map(f => f.p);
      if (ps.length >= 8) { const mid = ps.slice(Math.floor(ps.length * 0.2), Math.ceil(ps.length * 0.8)).sort((p, q) => p - q); root = mid[mid.length >> 1]; }
    } catch { /* no pitch found */ }

    // a loop over the steady middle, if the sound is long and steady enough, with the join crossfaded so it has no click
    let ls = null, le = null;
    const d = buf.getChannelData(0), dur = len / sr;
    if (root !== null && dur > 0.6) {
      let s = Math.round(len * 0.35), e = Math.round(len * 0.85);
      const zero = i => { while (i < len - 1 && !(d[i] <= 0 && d[i + 1] > 0)) i++; return i; };
      s = zero(s); e = zero(e);
      const xf = Math.min(Math.round(sr * 0.12), Math.floor((e - s) / 3));
      if (e - s > sr * 0.15 && s - xf > 0) {
        // the end of the loop fades into the sound just before its start, so jumping back is seamless
        for (let i = 0; i < xf; i++) { const w = i / xf, k = e - xf + i; d[k] = d[k] * (1 - w) + d[s - xf + i] * w; }
        ls = s / sr; le = e / sr;
      }
    }
    // a tiny fade at both ends
    const fi = Math.min(len, Math.round(sr * 0.003)), fo = Math.min(len, Math.round(sr * 0.03));
    for (let i = 0; i < fi; i++) d[i] *= i / fi;
    for (let i = 0; i < fo; i++) d[len - 1 - i] *= i / fo;
    return { buf, root, ls, le, dur };
  }

  function add(raw, label) {
    const z = prepare(raw);
    const id = L.addBuffer(z.buf);
    notes.push({ id, root: z.root, ls: z.ls, le: z.le, dur: z.dur, label });
    notes.sort((p, q) => (p.root ?? 60) - (q.root ?? 60));
    return z;
  }

  // ---------- recording from the microphone ----------
  async function start() {
    if (rec) return;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false } }); }
    catch { return L.toast('Lathe needs the microphone for this. Allow it in the address bar, then try again', 7000); }
    const chunks = [], mr = new MediaRecorder(stream);
    const ac = new AudioContext(), an = ac.createAnalyser(); an.fftSize = 1024;
    ac.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    rec = { mr, stream, ac, t0: performance.now(), raf: 0 };
    const meter = () => {
      an.getFloatTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v));
      const bar = dlg.querySelector('.mk-level i'); if (bar) bar.style.width = Math.min(100, m * 140) + '%';
      const t = dlg.querySelector('.mk-time'); if (t) t.textContent = ((performance.now() - rec.t0) / 1000).toFixed(1) + ' s';
      rec.raf = requestAnimationFrame(meter);
    };
    mr.ondataavailable = e => chunks.push(e.data);
    mr.onstop = async () => {
      cancelAnimationFrame(rec.raf); stream.getTracks().forEach(t => t.stop()); ac.close(); rec = null;
      try {
        const raw = await E.decode(await new Blob(chunks).arrayBuffer());
        const z = add(raw, 'Recording ' + (notes.length + 1));
        L.toast(z.root === null ? 'Got it. No clear pitch in that one, so it plays as a sound effect at middle C' : `Got ${name(z.root)}${Math.abs(z.root - Math.round(z.root)) > 0.15 ? ` (a little ${z.root > Math.round(z.root) ? 'sharp' : 'flat'}; it will be played in tune)` : ''}`, 4000);
      } catch (err) { L.toast(err.message, 6000); }
      render();
    };
    mr.start();
    render(); meter();
  }
  const stop = () => { if (rec && rec.mr.state === 'recording') rec.mr.stop(); };

  // ---------- the window ----------
  function render() {
    const recording = !!rec;
    dlg.innerHTML = `<div class="sg-head"><h2>Make an instrument from your sound</h2><button class="ib" data-a="close" aria-label="Close">×</button></div>
      <ol class="mk-how">
        <li>Press <b>Record a note</b>, then sing or play <b>one note</b> and hold it steady for about two seconds. Then press Stop.</li>
        <li>One note is enough. For a more natural sound, record two or three more: one lower and one higher.</li>
        <li>Press <b>Make the instrument</b> and play it on the keys (A to K on your keyboard).</li>
      </ol>
      <div class="mk-rec">
        <button class="mk-big${recording ? ' on' : ''}" data-a="${recording ? 'stop' : 'rec'}">${recording ? '■ Stop' : '● Record a note'}</button>
        <div class="mk-level"><i></i></div><span class="mk-time">${recording ? '0.0 s' : ''}</span>
        <button data-a="file" ${recording ? 'disabled' : ''}>${L.icon('open')} Use sound files…</button>
      </div>
      <h3>Your notes${notes.length ? ` (${notes.length})` : ''}</h3>
      ${notes.length ? `<ul class="mk-list">${notes.map((z, i) => `<li><b>${z.root === null ? 'No pitch' : name(z.root)}</b><span>${esc(z.label)} · ${z.dur.toFixed(1)} s${z.ls !== null ? ' · holds' : ''}</span><button class="ib" data-a="play" data-i="${i}" title="Hear it" aria-label="Hear it">${L.icon('play')}</button><button class="ib" data-a="del" data-i="${i}" title="Remove it" aria-label="Remove it">×</button></li>`).join('')}</ul>` : '<p class="mk-none">Nothing recorded yet.</p>'}
      <label class="mk-name"><span>Name</span><input data-a="name" value="${esc(title)}" maxlength="40" spellcheck="false"></label>
      <label class="mk-chk"><input type="checkbox" data-a="hold"${hold ? ' checked' : ''}> Keep long notes going (loops the steady middle of each note while the key is held)</label>
      <div class="fb-foot"><button data-a="close">Cancel</button><button class="strong" data-a="make" ${notes.length && !recording ? '' : 'disabled'}>Make the instrument</button></div>`;
  }

  function play(z) {
    if (previewSrc) try { previewSrc.stop(); } catch { /* done */ }
    E.ensure && E.ensure();
    const c = E.context ? E.context() : null; if (!c) return;
    previewSrc = c.createBufferSource(); previewSrc.buffer = L.buffers.get(z.id); previewSrc.connect(c.destination); previewSrc.start();
  }

  function make() {
    let t = forTrack && L.trackById(forTrack.id);
    if (!t || t.type !== 'synth') { t = L.newTrack('synth', title); L.project.tracks.push(t); }
    const zones = notes.map(z => ({ id: z.id, root: z.root ?? 60, ls: z.ls, le: z.le, label: z.label }));
    const was = t.inst || {};
    t.inst = { preset: title, smp: zones[0].id, smpName: title, zones, root: Math.round(zones[0].root), mode: 'held', loop: hold && zones.some(z => z.ls !== null), start: 0, a: 0.01, r: 0.35, gain: 1, strum: was.strum || 0 };
    if (/^(Synth|Track \d+)$/.test(t.name) || t.name === was.preset) t.name = title;
    if (!t.fx.reverb.on) Object.assign(t.fx.reverb, { on: true, size: 1.8, mix: 0.18 });
    L.sel.track = t.id; L.sel.clip = null;
    L.commit();
    dlg.close();
    const lo = Math.min(...zones.map(z => z.root)), hi = Math.max(...zones.map(z => z.root));
    L.toast(`${title} is ready on its own track. Play it on keys A to K. It sounds most natural from about ${name(lo - 7)} to ${name(hi + 7)}`, 8000);
    E.blip(t.id, Math.round(zones[0].root));
  }

  dlg.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a, i = +b.dataset.i;
    if (a === 'close') { stop(); dlg.close(); }
    else if (a === 'rec') start();
    else if (a === 'stop') stop();
    else if (a === 'file') fileIn.click();
    else if (a === 'play') play(notes[i]);
    else if (a === 'del') { notes.splice(i, 1); render(); }
    else if (a === 'make') make();
  });
  dlg.addEventListener('input', e => { if (e.target.dataset.a === 'name') title = e.target.value.trim() || 'My instrument'; });
  dlg.addEventListener('change', e => { if (e.target.dataset.a === 'hold') hold = e.target.checked; });
  dlg.addEventListener('close', stop);
  fileIn.onchange = async () => {
    const fs = [...fileIn.files]; fileIn.value = '';
    for (const f of fs) {
      try { add(await L.files.decodeAudioFile(f), f.name.replace(/\.[^.]+$/, '').slice(0, 30)); }
      catch (err) { L.toast(`${f.name}: ${err.message}`, 6000); }
    }
    render();
  };

  // t: the track to put it on (a new track when there is none, or it is not a synth track)
  function open(t) {
    forTrack = t || null; hold = true;
    const I = t && t.inst && t.inst.zones ? t.inst : null;
    notes = I ? I.zones.filter(z => L.buffers.get(z.id)).map(z => ({ ...z, dur: L.buffers.get(z.id).duration, label: z.label || name(z.root) })) : [];
    title = I ? I.smpName || I.preset : 'My voice';
    if (I) hold = !!I.loop;
    render(); dlg.showModal();
  }
  return { open, prepare };
})();
