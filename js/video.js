'use strict';
// Video scoring: one video sits above the tracks, follows the playhead frame for frame,
// and can be exported together with the music.
L.video = (() => {
  const { $, esc, clamp } = L, E = L.engine;
  const mon = $('#monitor'), row = $('#vid-row');
  let file = null, el = null, url = '', node = null, gain = null, thumbs = [], thumbStep = 1, token = 0, exporting = false, lastPos = -1;
  let finding = null; // { my, pct } while looking for cuts

  const meta = () => L.project.video || null;
  const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  // ---------- element ----------
  function detach() {
    token++;
    if (el) { el.pause(); el.remove(); }
    if (node) { node.disconnect(); gain.disconnect(); }
    if (url) URL.revokeObjectURL(url);
    el = node = gain = null; url = ''; thumbs = [];
  }
  function attach() {
    detach();
    url = URL.createObjectURL(file);
    el = document.createElement('video');
    el.src = url; el.playsInline = true; el.preload = 'auto';
    // film sound goes through the mixer's master, so it is metered and ends up in the video export
    try { const G = E.graph(); node = G.ctx.createMediaElementSource(el); gain = G.ctx.createGain(); node.connect(gain).connect(G.master); } catch { node = gain = null; }
    const my = token;
    el.addEventListener('loadedmetadata', () => {
      if (my !== token) return;
      const m = meta();
      if (m && Math.abs(m.dur - el.duration) > 0.05) { m.dur = el.duration; L.arr.render(); }
      render(); makeThumbs(my).then(() => { const m2 = meta(); if (my === token && m2 && !m2.cuts) findCuts(); });
    });
    render();
  }

  async function makeThumbs(my) {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.src = url;
    await new Promise(r => { v.onloadeddata = r; v.onerror = r; });
    if (my !== token || !v.videoWidth) return;
    const n = clamp(Math.ceil(v.duration / 2), 4, 60), h = 46, w = Math.round(h * v.videoWidth / v.videoHeight);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    thumbStep = v.duration / n; thumbs = [];
    for (let k = 0; k < n; k++) {
      await new Promise(r => { const t = setTimeout(r, 1500); v.onseeked = () => { clearTimeout(t); r(); }; v.currentTime = Math.min(v.duration - 0.05, k * thumbStep + 0.05); });
      if (my !== token) return;
      x.drawImage(v, 0, 0, w, h);
      thumbs.push(cv.toDataURL('image/jpeg', 0.6));
      if (k % 5 === 4 || k === n - 1) lane();
    }
  }

  // ---------- cuts: where the picture jumps to a new shot ----------
  // Each frame is shrunk to a few pixels and compared with the one before: its brightness, pixel by pixel, and
  // its mix of colours. A cut is a jump far bigger than the frames around it (camera moves change a little every frame).
  const FW = 48, FH = 27;
  function feature(x2d) {
    const d = x2d.getImageData(0, 0, FW, FH).data, luma = new Float32Array(FW * FH), hist = new Float32Array(64);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      luma[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      hist[(d[i] >> 6) * 16 + (d[i + 1] >> 6) * 4 + (d[i + 2] >> 6)] += 1 / (FW * FH);
    }
    return { luma, hist };
  }
  function change(a, b) {
    let dl = 0, dh = 0;
    for (let i = 0; i < a.luma.length; i++) dl += Math.abs(a.luma[i] - b.luma[i]);
    for (let i = 0; i < 64; i++) dh += Math.abs(a.hist[i] - b.hist[i]);
    return 0.5 * dl / a.luma.length / 255 + 0.25 * dh;
  }
  function pickCuts(diffs) {
    const cuts = [];
    for (let i = 0; i < diffs.length; i++) {
      const [t, d] = diffs[i];
      if (d < 0.14) continue;
      const near = [];
      for (let j = Math.max(0, i - 8); j <= Math.min(diffs.length - 1, i + 8); j++) if (j !== i) near.push(diffs[j][1]);
      near.sort((x, y) => x - y);
      const med = near[near.length >> 1] || 0;
      if (d < med * 3 + 0.06) continue;
      // the biggest jump within a third of a second is the cut (a flash or a fast pan can spread one over a few frames)
      if (cuts.length && t - cuts[cuts.length - 1].t < 0.35) { if (d > cuts[cuts.length - 1].d) cuts[cuts.length - 1] = { t, d }; continue; }
      cuts.push({ t, d });
    }
    return cuts.map(c => +c.t.toFixed(3));
  }
  // with Mediabunny: decodes every frame (fast, uses the graphics chip)
  async function framesFast(my, report) {
    const M = await L.exporter.lib();
    const input = new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('cannot decode');
    const dur = await input.computeDuration(), sink = new M.CanvasSink(track, { width: FW, height: FH, fit: 'fill', poolSize: 1 });
    const diffs = [];
    let prev = null, shown = 0;
    for await (const { canvas, timestamp } of sink.canvases()) {
      if (my !== token) return null;
      const f = feature(canvas.getContext('2d', { willReadFrequently: true }));
      if (prev) diffs.push([timestamp, change(prev, f)]);
      prev = f;
      if (timestamp - shown > 2) { shown = timestamp; report(timestamp / dur); }
    }
    return diffs;
  }
  // without it: seeks a hidden copy of the video five times a second (slower)
  async function framesSlow(my, report) {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.src = url;
    await new Promise(r => { v.onloadeddata = r; v.onerror = r; });
    if (!v.videoWidth) return null;
    const cv = document.createElement('canvas'); cv.width = FW; cv.height = FH;
    const x = cv.getContext('2d', { willReadFrequently: true }), diffs = [];
    let prev = null;
    for (let t = 0; t < v.duration; t += 0.2) {
      if (my !== token) return null;
      await new Promise(r => { const k = setTimeout(r, 1500); v.onseeked = () => { clearTimeout(k); r(); }; v.currentTime = t; });
      x.drawImage(v, 0, 0, FW, FH);
      const f = feature(x);
      if (prev) diffs.push([t, change(prev, f)]);
      prev = f;
      if (Math.round(t * 5) % 25 === 0) report(t / v.duration);
    }
    return diffs;
  }
  async function findCuts() {
    const my = token;
    if (!file || (finding && finding.my === my)) return;
    finding = { my, pct: 0 };
    const report = f => { finding.pct = Math.round(clamp(f, 0, 1) * 100); lane(); };
    lane();
    let diffs = null;
    try { diffs = await framesFast(my, report); } catch { diffs = null; }
    if (!diffs && my === token) try { diffs = await framesSlow(my, report); } catch { diffs = null; }
    if (finding && finding.my === my) finding = null;
    const m = meta();
    if (my !== token || !m) return;
    if (!diffs) { lane(); return L.toast('Could not look through this video for cuts', 5000); }
    m.cuts = pickCuts(diffs);
    L.commit();
    L.toast(m.cuts.length ? `Found ${m.cuts.length} cut${m.cuts.length > 1 ? 's' : ''} in the video. Clips, the playhead and the loop snap to them (hold Shift to stop that)` : 'No cuts found: the video looks like one continuous shot', 6000);
  }
  // Where a dragged position should stick: the nearest cut or marker within a few pixels, in beats, or null.
  function magnet(beat) {
    const m = meta(); if (!m) return null;
    const reach = 8 / L.view.ppb;
    let best = null;
    for (const t of [...(m.cuts || []), ...m.markers.map(k => k.t)]) {
      const b = L.s2b(t + m.offset);
      if (Math.abs(b - beat) <= reach && (best === null || Math.abs(b - beat) < Math.abs(best - beat))) best = b;
    }
    return best;
  }

  // ---------- adding, removing, restoring ----------
  async function add(f) {
    if (!f) return;
    file = f;
    L.idbPut('vid', 'cur', { blob: f, name: f.name }).catch(() => {});
    attach();
    const my = token;
    await new Promise(r => { if (el.readyState >= 1) r(); else { el.addEventListener('loadedmetadata', r, { once: true }); el.addEventListener('error', r, { once: true }); } });
    if (my !== token) return;
    if (!el.duration || !isFinite(el.duration)) {
      detach(); file = null; render();
      // the browser cannot play it directly (MKV, some MOV/MPEG-TS): convert it to MP4 once and use that
      if (!f.converted) {
        try {
          L.toast('Converting ' + f.name + ' so the browser can play it…', 0);
          const M = await L.exporter.lib();
          const input = new M.Input({ source: new M.BlobSource(f), formats: M.ALL_FORMATS });
          const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
          const conv = await M.Conversion.init({ input, output });
          conv.onProgress = pr => L.toast(`Converting ${f.name}… ${Math.round(pr * 100)}%`, 0);
          await conv.execute();
          const mp4 = new File([output.target.buffer], f.name.replace(/\.[^.]+$/, '') + '.mp4', { type: 'video/mp4' });
          mp4.converted = true;
          return add(mp4);
        } catch (err) { return L.toast('This browser cannot play or convert that video file (' + err.message + ')', 8000); }
      }
      return L.toast('This browser cannot play that video file', 6000);
    }
    const old = meta();
    // key: where the file is kept in an account
    const same = old && old.name === f.name;
    L.project.video = { name: f.name, key: L.uid(), dur: el.duration, offset: old ? old.offset : 0, vol: old ? old.vol : 0.7, markers: same ? old.markers : [], ...(same && old.cuts ? { cuts: old.cuts } : {}) };
    L.commit();
    if (!L.project.video.cuts) findCuts();
    L.toast(`${f.name} added (${fmt(el.duration)}). Press play: the picture follows the playhead`, 5000);
  }
  function remove() {
    delete L.project.video; file = null;
    L.idbDel('vid', 'cur').catch(() => {});
    L.commit();
  }
  // Called before a song opens: picks up its video from this browser, or else from the account it was saved to.
  async function restore(p) {
    if (!p.video) return;
    let f = null;
    try { const rec = await L.idbGet('vid', 'cur'); if (rec && rec.name === p.video.name) f = rec.blob; } catch { /* no stored video */ }
    if (!f && p.video.key && L.cloud && L.cloud.user()) {
      L.toast('Downloading the video for ' + (p.name || 'this song') + '…', 0);
      f = await L.cloud.fetchVideo(p.video.key, p.id);
      L.toast(f ? '' : 'The video for this song is not in your account; add the file again from this computer', f ? 0 : 7000);
      if (f) L.idbPut('vid', 'cur', { blob: f, name: p.video.name }).catch(() => {});
    }
    // a different song's video may be on screen: swap it
    if (f !== file) { detach(); file = f; }
  }
  function sync() {
    const m = meta();
    if (m && !el && file) attach();
    else if (!m && el) detach();
    if (m && gain) gain.gain.value = m.vol; else if (m && el) el.volume = clamp(m.vol, 0, 1);
    render();
  }

  // ---------- monitor (above the track panel) ----------
  function render() {
    const m = meta();
    mon.hidden = !m;
    if (!m) return;
    if (!mon.firstChild) {
      mon.innerHTML = `<div class="mon-v"><div class="mon-pic"></div>
          <div class="mon-fs"><button data-v="pp" aria-label="Play or pause"></button><button data-v="restart" title="From the start of the video" aria-label="From the start">${L.icon('back')}</button><span class="mon-time"></span><small>Space plays and pauses. Esc comes back</small><button data-v="exit" title="Leave full screen" aria-label="Leave full screen">${L.icon('full')}</button></div></div>
        <div class="mon-bar"><b></b><button class="ib" data-v="full" title="Watch full screen with your music (Esc to come back)" aria-label="Watch full screen">${L.icon('full')}</button><button class="ib" data-v="mark" title="Drop a marker at the playhead, to line music up with a moment" aria-label="Add marker">${L.icon('flag')}</button><button class="ib" data-v="del" title="Remove the video" aria-label="Remove video">${L.icon('trash')}</button></div>
        <label class="prm"><span>Film sound</span><input type="range" data-v="vol" min="0" max="1.5" step="0.01"><output></output></label>
        <label class="prm"><span>Starts at</span><input type="number" data-v="offset" step="0.1"><output>sec</output></label>
        <button class="mon-miss" data-v="find" hidden>Find the video file again</button>`;
    }
    const box = mon.querySelector('.mon-pic');
    if (el && el.parentElement !== box) box.replaceChildren(el);
    if (!el) box.replaceChildren();
    mon.querySelector('.mon-bar b').textContent = m.name;
    mon.querySelector('.mon-miss').hidden = !!el;
    const vol = mon.querySelector('[data-v="vol"]'), off = mon.querySelector('[data-v="offset"]');
    if (document.activeElement !== vol) vol.value = m.vol;
    vol.nextElementSibling.textContent = Math.round(m.vol * 100) + '%';
    if (document.activeElement !== off) off.value = +m.offset.toFixed(2);
  }
  mon.addEventListener('input', e => {
    const m = meta(); if (!m || e.target.dataset.v !== 'vol') return;
    m.vol = +e.target.value; e.target.nextElementSibling.textContent = Math.round(m.vol * 100) + '%';
    if (gain) gain.gain.value = m.vol; else if (el) el.volume = clamp(m.vol, 0, 1);
  });
  mon.addEventListener('change', e => {
    const m = meta(), k = e.target.dataset.v; if (!m) return;
    if (k === 'offset') m.offset = +e.target.value || 0;
    if (k === 'vol' || k === 'offset') L.commit();
  });
  mon.addEventListener('click', e => {
    const b = e.target.closest('button[data-v]'), m = meta(); if (!b || !m) return;
    if (b.dataset.v === 'del') remove();
    else if (b.dataset.v === 'full') full(true);
    else if (b.dataset.v === 'exit') full(false);
    else if (b.dataset.v === 'pp') E.toggle();
    else if (b.dataset.v === 'restart') E.seek(L.s2b(Math.max(0, m.offset)));
    else if (b.dataset.v === 'find') $('#f-video').click();
    else if (b.dataset.v === 'mark') {
      const t = L.b2s(L.pos) - m.offset;
      if (t < 0 || t > m.dur) return L.toast('Move the playhead onto the video first');
      m.markers.push({ t, name: 'Hit ' + (m.markers.length + 1) });
      m.markers.sort((a, z) => a.t - z.t);
      L.commit();
    }
  });

  // ---------- full screen: just the picture and the music ----------
  let fsUI = null, idle = 0, fsPlaying = null;
  const isFull = () => !!fsUI && fsUI.classList.contains('full');
  function full(on) {
    const m = meta(); fsUI = mon.querySelector('.mon-v');
    if (on) {
      if (!m || !el) return L.toast('The video file is missing; find it again first');
      // start from the top of the video unless the playhead is already inside it
      const want = L.b2s(L.pos) - m.offset;
      if (want < 0 || want >= m.dur - 0.1) E.seek(L.s2b(Math.max(0, m.offset)));
      fsUI.classList.add('full');
      if (fsUI.requestFullscreen) fsUI.requestFullscreen().catch(() => {});
      fsPlaying = null; wake();
      if (!E.playing) E.play();
    } else {
      if (!fsUI || !isFull()) return;
      fsUI.classList.remove('full');
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      if (E.playing) E.stop();
    }
  }
  // the controls fade away while watching and come back when the mouse moves
  function wake() {
    if (!isFull()) return;
    fsUI.classList.remove('idle'); clearTimeout(idle);
    idle = setTimeout(() => { if (E.playing) fsUI.classList.add('idle'); }, 2500);
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) full(false); });
  mon.addEventListener('pointermove', wake);
  addEventListener('keydown', e => { if (e.key === 'Escape' && isFull()) full(false); else if (isFull()) wake(); });
  function fsTick(want) {
    const m = meta();
    if (E.playing !== fsPlaying) { fsPlaying = E.playing; fsUI.querySelector('[data-v="pp"]').innerHTML = L.icon(fsPlaying ? 'pause' : 'play'); if (!fsPlaying) wake(); }
    fsUI.querySelector('.mon-time').textContent = fmt(clamp(want, 0, m.dur)) + ' / ' + fmt(m.dur);
    if (E.playing && want > m.dur + 0.3) E.stop(); // the film is over
  }

  // ---------- lane in the timeline ----------
  function lane() {
    const m = meta();
    row.hidden = !m;
    if (!m) return;
    // seconds into the video to pixels from its left edge (tempo changes stretch the song's grid, not the film)
    const ppb = L.view.ppb, x0 = L.s2b(m.offset) * ppb, X = t => L.s2b(m.offset + t) * ppb - x0;
    const cuts = m.cuts || [], status = finding && finding.my === token ? `finding cuts ${finding.pct}%` : cuts.length ? cuts.length + ' cut' + (cuts.length > 1 ? 's' : '') : '';
    row.innerHTML = `<div class="thead vhead"><div class="t-no">${L.icon('film')}</div><div class="t-main"><div class="t-name">${esc(m.name)}</div><div class="t-kind">Video / ${fmt(m.dur)}${status ? ' / ' + status : ''}${m.markers.length ? ' / ' + m.markers.length + ' marker' + (m.markers.length > 1 ? 's' : '') : ''}</div></div></div>
      <div class="lane vlane"><div class="vclip" style="left:${x0}px;width:${X(m.dur)}px" title="Drag to move the video in time">
        ${thumbs.map((src, i) => `<img src="${src}" style="left:${X(i * thumbStep)}px" draggable="false" alt="">`).join('')}
        ${cuts.map((t, i) => `<i class="cut" data-cut="${i}" style="left:${X(t)}px" title="Cut at ${fmt(t)}.${String(Math.floor(t * 10) % 10)}: click to jump here, right-click to forget it"></i>`).join('')}
        ${m.markers.map((mk, i) => `<i class="mk" data-mk="${i}" style="left:${X(mk.t)}px" title="${esc(mk.name)}: click to jump, double-click to rename, right-click to remove"><b>${esc(mk.name)}</b></i>`).join('')}
      </div></div>`;
  }
  row.addEventListener('contextmenu', e => { if (e.target.closest('.mk, .cut')) e.preventDefault(); });
  row.addEventListener('pointerdown', e => {
    const m = meta(), mk = e.target.closest('.mk'), clip = e.target.closest('.vclip'), cut = e.target.closest('.cut'); if (!m) return;
    if (cut) {
      const i = +cut.dataset.cut;
      if (e.button === 2) { m.cuts.splice(i, 1); return L.commit(); }
      return E.seek(L.s2b(m.cuts[i] + m.offset));
    }
    if (mk) {
      const i = +mk.dataset.mk;
      if (e.button === 2) { m.markers.splice(i, 1); return L.commit(); }
      if (L.dbl('mk' + i)) { L.askText('Marker name', m.markers[i].name, 'Rename').then(n => { if (n && m.markers[i]) { m.markers[i].name = n.slice(0, 24); L.commit(); } }); return; }
      return E.seek(L.s2b(m.markers[i].t + m.offset));
    }
    if (!clip || e.button !== 0) return;
    const b0 = L.s2b(m.offset), snap = L.view.snap;
    let moved = false;
    L.drag(e, (dx, dy, ev) => {
      let b = b0 + dx / L.view.ppb;
      if (snap && !ev.shiftKey) b = Math.round(b / snap) * snap;
      m.offset = L.b2s(b); moved = true; clip.style.left = b * L.view.ppb + 'px';
    }, () => { if (moved) L.commit(); });
  });

  // ---------- per frame: keep the picture on the playhead ----------
  function tick(pos) {
    const m = meta(); if (!m || !el || !el.duration) return;
    const want = L.b2s(pos) - m.offset, inside = want >= 0 && want < el.duration - 0.02;
    if (E.playing && inside) {
      // sound starts a moment after Play is pressed; wait until the playhead is really moving so the picture does not run ahead
      if (el.paused) { if (pos !== lastPos) { el.currentTime = want; el.play().catch(() => {}); } }
      else if (Math.abs(el.currentTime - want) > 0.18) el.currentTime = want;
    } else {
      if (!el.paused) el.pause();
      if (inside && !el.seeking && Math.abs(el.currentTime - want) > 0.04) el.currentTime = want;
    }
    el.style.opacity = inside ? 1 : 0.12;
    if (isFull()) fsTick(want);
    lastPos = pos;
  }

  // ---------- export: plays the film once and records picture + mix ----------
  async function exportVideo() {
    const m = meta();
    if (!m || !el) return L.toast('Add a video first (File, Add video)');
    if (exporting) return;
    const cap = el.captureStream || el.mozCaptureStream;
    if (!cap || !window.MediaRecorder) return L.toast('This browser cannot record video. Export the WAV and join it to the film in a video editor', 7000);
    exporting = true;
    const G = E.graph(), dest = G.ctx.createMediaStreamDestination(), loopWas = L.project.loop.on;
    try {
      await L.lib.ready(L.project);
      E.stop(); L.project.loop.on = false;
      const from = L.s2b(Math.max(0, m.offset)), to = L.s2b(m.offset + m.dur);
      E.seek(from);
      await new Promise(r => setTimeout(r, 400)); // let the picture settle on the first frame
      G.an.connect(dest);
      const stream = new MediaStream([...cap.call(el).getVideoTracks(), ...dest.stream.getAudioTracks()]);
      const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
      const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 }), chunks = [];
      mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      const done = new Promise(r => { mr.onstop = r; });
      mr.start(500); E.play();
      await new Promise(r => {
        const iv = setInterval(() => {
          const b = E.currentBeat();
          L.toast(`Recording the film with your music: ${Math.round(clamp((b - from) / (to - from), 0, 1) * 100)}% (Space stops early)`, 0);
          if (!E.playing || b >= to) { clearInterval(iv); r(); }
        }, 200);
      });
      E.stop(); mr.stop(); await done;
      const name = (L.project.name.replace(/[^\w\- ]+/g, '').trim() || 'project') + (mime.includes('mp4') ? '.mp4' : '.webm');
      L.download(new Blob(chunks, { type: mime.split(';')[0] }), name);
      L.toast('Exported ' + name);
    } catch (err) { L.toast('Video export failed: ' + err.message, 7000); }
    finally { try { G.an.disconnect(dest); } catch { /* never connected */ } L.project.loop.on = loopWas; exporting = false; }
  }

  $('#b-video').onclick = () => $('#f-video').click();
  $('#f-video').onchange = e => { const f = e.target.files[0]; e.target.value = ''; add(f); };
  L.on('change', sync);

  return { add, restore, lane, tick, exportVideo, magnet, findCuts, has: () => !!meta(), file: () => file };
})();
