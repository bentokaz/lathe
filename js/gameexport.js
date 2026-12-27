'use strict';
// Export for a game: one folder per song, laid out the way a game project wants it.
//   <Song>/<Song>.wav          the finished mix, 48 kHz, 24-bit (or 16-bit), with a little silence at the end
//   <Song>/Stems/<Track>.wav   one file per track, all the same length and all starting at bar 1
//   <Song>/<Song>.mid          one MIDI track per instrument, named like the stems
//   <Song>/Notes.txt           tempo, key, what each track is, where the song plays and where it loops
//   <Song>/<Song>.lathe.json   the project file, to open in Lathe again
// In Chrome and Edge the folder is written straight into a folder you pick; other browsers download it as a ZIP.
L.gameExport = (() => {
  const { $, esc } = L, E = L.engine;
  const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const SR = 48000, TAIL = 3; // seconds of room after the last note, for reverb and echoes to die away
  const dlg = document.createElement('dialog');
  dlg.id = 'game'; document.body.append(dlg);
  let busy = false, cancelled = false;

  // "main theme!" -> "MainTheme"; file and folder names that work on every computer
  const camel = s => (s.normalize('NFKD').replace(/[^\w\s-]/g, ' ').trim().split(/[\s_-]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('') || 'Song').slice(0, 60);
  const safe = s => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Track';
  const bars = () => Math.max(1, Math.ceil(L.projectEnd() / 4));
  const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

  // the tracks that get a stem: ones with something in them that are not muted, each with a name no other stem has
  function stems() {
    const used = new Map();
    return L.project.tracks.filter(t => t.clips.length && !t.mute).map(t => {
      const base = safe(t.name), n = (used.get(base.toLowerCase()) || 0) + 1;
      used.set(base.toLowerCase(), n);
      return { t, name: n > 1 ? `${base} ${n}` : base };
    });
  }

  // ---------- Notes.txt ----------
  function soundOf(t) {
    const I = t.inst || {};
    if (t.type === 'audio') return 'recorded audio';
    if (t.type === 'drums') return `drum kit "${I.preset || 'Standard'}"`;
    if (I.zones) return `"${I.smpName || I.preset}", an instrument made from ${I.zones.length} recorded note${I.zones.length > 1 ? 's' : ''}`;
    if (I.smp) return `sampler playing "${I.smpName || 'a recording'}"`;
    if (I.pluck) return `modelled plucked string "${I.preset}"`;
    if (L.lib.isNyckel(I.sf)) return 'nyckelharpa (Swedish keyed fiddle, made from violin recordings)';
    if (I.sf) return `sampled instrument "${I.preset}"`;
    return `built-in synth "${I.preset}"`;
  }
  const pct = v => Math.round(v * 100) + '%';
  const FXT = {
    eq: f => `EQ (low ${f.low} dB, mid ${f.mid} dB, high ${f.high} dB)`,
    dist: f => `distortion (${f.mode}, ${pct(f.amt)})`,
    muffle: f => `muffle (${pct(f.amt)})`,
    comp: f => `compressor (threshold ${f.thr} dB, ratio ${f.ratio}:1)`,
    duck: f => `ducking under ${(L.trackById(f.src) || {}).name || 'another track'} (${pct(f.amt)})`,
    chorus: f => `chorus (rate ${f.rate} Hz, depth ${pct(f.depth)}, mix ${pct(f.mix)})`,
    delay: f => `delay (${f.time} beat, feedback ${pct(f.fb)}, mix ${pct(f.mix)})`,
    reverb: f => `reverb (${f.size} s, mix ${pct(f.mix)})`,
  };
  function notes(folder, list, g, files) {
    const p = L.project, k = p.songKey, end = L.projectEnd(), lines = [];
    lines.push(`Song: ${p.name}`, `Folder: ${folder}`, '');
    lines.push(`Tempo: ${p.bpm} BPM, 4/4`);
    for (const [b, v] of (p.tempo || []).filter(([b]) => b > 0)) lines.push(`  changes to ${v} BPM at bar ${Math.floor(b / 4) + 1}${b % 4 ? `, beat ${b % 4 + 1}` : ''}`);
    lines.push(`Key: ${k ? `${NOTE[k.key]} ${k.scale.toLowerCase()}` : 'not set'}`);
    lines.push(`Length: ${bars()} bars (${mmss(L.b2s(end))}), plus ${TAIL} seconds of silence at the end for the reverb to die away`);
    lines.push(`Loop: ${g.loop ? `yes, from the start of bar ${g.a} to the end of bar ${g.b} (${mmss(L.b2s((g.a - 1) * 4))} to ${mmss(L.b2s(g.b * 4))})` : 'no, it plays once'}`);
    lines.push(`Where it plays: ${g.where.trim() || '(not filled in yet)'}`, '');
    lines.push('Tracks (stem file, MIDI track, Lathe sound, effects, level):');
    for (const { t, name } of list) {
      const fx = Object.entries(t.fx).filter(([key, f]) => f.on && FXT[key]).map(([key, f]) => FXT[key](f));
      lines.push(`- ${name}: Stems/${name}.wav${t.type !== 'audio' ? `, MIDI track "${name}"` : ' (audio, not in the MIDI)'}`);
      lines.push(`    sound: ${soundOf(t)}`);
      lines.push(`    effects: ${fx.length ? fx.join('; ') : 'none'}`);
      lines.push(`    level ${L.db(L.gain(t.vol))} dB, ${Math.abs(t.pan) < 0.01 ? 'centre' : `${Math.round(Math.abs(t.pan) * 100)}% ${t.pan < 0 ? 'left' : 'right'}`}`);
    }
    lines.push('', `Contour used: ${L.contour.note() ? 'yes. ' + L.contour.note() : 'no'}`);
    lines.push('', 'Files:', ...files.map(f => '  ' + f), '', `Made in Lathe, ${new Date().toISOString().slice(0, 10)}.`);
    return lines.join('\r\n') + '\r\n';
  }

  // ---------- a ZIP for browsers that cannot write into a folder (stored, not compressed: WAVs barely shrink) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = u => { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  async function zip(entries) {
    const parts = [], central = [];
    let off = 0;
    for (const { path, blob } of entries) {
      const data = new Uint8Array(await blob.arrayBuffer()), name = new TextEncoder().encode(path), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(h.buffer, name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(c.buffer, name);
      off += 30 + name.length + data.length;
    }
    const size = central.reduce((n, b) => n + b.byteLength, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
  }

  // ---------- the window ----------
  function settings() {
    const p = L.project, g = p.game || {}, n = bars();
    return {
      folder: g.folder || camel(p.name), where: g.where || '', bits: g.bits || 24,
      loop: g.loop ?? !!p.loop.on, a: g.a || (p.loop.on ? Math.floor(p.loop.start / 4) + 1 : 1), b: g.b || (p.loop.on ? Math.max(1, Math.ceil(p.loop.end / 4)) : n),
      stems: g.stems ?? true, midi: g.midi ?? true, proj: g.proj ?? true,
    };
  }
  function render() {
    const s = settings(), list = stems(), folderPick = !!window.showDirectoryPicker;
    dlg.innerHTML = `<div class="sg-head"><h2>Export for a game</h2><button class="ib" data-a="close" aria-label="Close">×</button></div>
      <p class="fb-how">Makes one folder with everything a game needs: the mix, a stem for each track, a MIDI file and a Notes.txt. ${folderPick ? 'You choose where the folder goes, for example your game\'s Music folder.' : 'It downloads as a ZIP; unzip it into your game\'s Music folder.'}</p>
      ${L.contour.usedOn().length ? `<p class="fb-how ge-ct">Contour is on for ${esc(L.contour.usedOn().map(t => t.name).join(', '))}: its shaping is in the mix and the stems, its volume changes are in the MIDI velocities, and Notes.txt says it was used.</p>` : ''}
      <label class="ge-row"><span>Folder name</span><input data-k="folder" value="${esc(s.folder)}" spellcheck="false"></label>
      <label class="ge-row ge-top"><span>Where it plays</span><textarea data-k="where" rows="2" placeholder="For example: forest region, at night, once the land is healed. Or an event, like the finale">${esc(s.where)}</textarea></label>
      <div class="ge-row"><span>Loop</span><label class="ge-chk"><input type="checkbox" data-k="loop"${s.loop ? ' checked' : ''}> It loops, from bar <input type="number" data-k="a" min="1" max="${bars()}" value="${s.a}"> to the end of bar <input type="number" data-k="b" min="1" max="${bars() + 8}" value="${s.b}"></label></div>
      <div class="ge-row"><span>Mix</span><select data-k="bits"><option value="24"${s.bits === 24 ? ' selected' : ''}>WAV, 48 kHz, 24-bit</option><option value="16"${s.bits === 16 ? ' selected' : ''}>WAV, 48 kHz, 16-bit (smaller)</option></select></div>
      <div class="ge-row ge-top"><span>Also</span><div>
        <label class="ge-chk"><input type="checkbox" data-k="stems"${s.stems ? ' checked' : ''}> Stems: one WAV per track (${list.length}: ${esc(list.map(x => x.name).join(', ')) || 'none'})</label>
        <label class="ge-chk"><input type="checkbox" data-k="midi"${s.midi ? ' checked' : ''}> MIDI, one track per instrument, named like the stems</label>
        <label class="ge-chk"><input type="checkbox" data-k="proj"${s.proj ? ' checked' : ''}> The Lathe project file</label>
        <label class="ge-chk ge-on"><input type="checkbox" checked disabled> Notes.txt with the tempo, key, sounds, effects, where it plays and the loop</label>
      </div></div>
      <p class="ge-small">Muted tracks are left out. Every stem is the full length of the song and starts at bar 1, so they line up when played together.</p>
      <div class="ge-prog" hidden><div><i></i></div><span></span></div>
      <div class="fb-foot"><button data-a="close">Cancel</button><button class="strong" data-a="go">${folderPick ? 'Choose a folder and export' : 'Export as a ZIP'}</button></div>`;
  }
  const read = () => {
    const v = k => dlg.querySelector(`[data-k="${k}"]`), n = bars();
    const a = Math.max(1, Math.round(+v('a').value) || 1);
    return {
      folder: safe(v('folder').value),
      where: v('where').value, bits: +v('bits').value, loop: v('loop').checked,
      a, b: Math.max(a, Math.round(+v('b').value) || n), stems: v('stems').checked, midi: v('midi').checked, proj: v('proj').checked,
    };
  };
  const show = (f, msg) => {
    const box = dlg.querySelector('.ge-prog'); box.hidden = false;
    box.querySelector('i').style.width = Math.round(f * 100) + '%'; box.querySelector('span').textContent = msg;
  };

  async function go() {
    if (busy) return;
    if (!L.projectEnd()) return L.toast('The song is empty');
    const g = read();
    if (!g.folder) return L.toast('Give the folder a name');
    L.project.game = g; L.commit();
    // the folder has to be chosen straight away, while the click still counts as the person asking
    let root = null;
    if (window.showDirectoryPicker) {
      try { root = await window.showDirectoryPicker({ id: 'lathe-game', mode: 'readwrite', startIn: 'documents' }); }
      catch (err) { if (err.name === 'AbortError') return; root = null; }
    }
    busy = true; cancelled = false;
    dlg.querySelector('[data-a="go"]').disabled = true;
    dlg.querySelector('.fb-foot [data-a="close"]').textContent = 'Stop';
    E.stop();
    const list = g.stems ? stems() : [], zipped = [], written = [];
    let dir = null;
    const write = async (path, blob) => {
      written.push(path);
      if (!dir) { zipped.push({ path: `${g.folder}/${path}`, blob }); return; }
      let d = dir; const parts = path.split('/'), file = parts.pop();
      for (const part of parts) d = await d.getDirectoryHandle(part, { create: true });
      const w = await (await d.getFileHandle(file, { create: true })).createWritable();
      await w.write(blob); await w.close();
    };
    const p = L.project, keep = p.tracks.map(t => [t, t.solo, t.mute]);
    try {
      if (root) dir = await root.getDirectoryHandle(g.folder, { create: true });
      const dur = L.b2s(L.projectEnd()) + TAIL, steps = 1 + list.length, wav = buf => new Blob([L.wav(buf, g.bits, L.contour.note())], { type: 'audio/wav' });
      const render = (i, label) => E.renderBuffer({ from: 0, dur, sampleRate: SR, progress: f => show((i + f) / (steps + 0.3), label), cancelled: () => cancelled });
      // the mix, as it sounds now (muted tracks stay muted, soloed ones stay soloed)
      await write(`${g.folder}.wav`, wav(await render(0, 'Rendering the mix…')));
      // each stem on its own: only that track playing, everything else as silent as a solo makes it
      for (let i = 0; i < list.length; i++) {
        p.tracks.forEach(t => { t.solo = t === list[i].t; t.mute = false; });
        const buf = await render(i + 1, `Rendering stem ${i + 1} of ${list.length}: ${list[i].name}…`);
        keep.forEach(([t, s, m]) => { t.solo = s; t.mute = m; });
        await write(`Stems/${list[i].name}.wav`, wav(buf));
      }
      show(steps / (steps + 0.3), 'Writing MIDI and notes…');
      if (g.midi) {
        const names = new Map(stems().map(x => [x.t, x.name]));
        const m = L.files.midiBytes(t => names.get(t) || safe(t.name), list.length ? list.map(x => x.t) : null);
        if (m) await write(`${g.folder}.mid`, new Blob([m.bytes], { type: 'audio/midi' }));
      }
      if (g.proj) await write(`${g.folder}.lathe.json`, L.projectBlob());
      await write('Notes.txt', new Blob([notes(g.folder, list.length ? list : stems(), g, [...written, 'Notes.txt'])], { type: 'text/plain' }));
      if (!dir) { show(1, 'Packing the ZIP…'); L.download(await zip(zipped), `${g.folder}.zip`); }
      show(1, 'Done');
      dlg.close();
      L.toast(dir ? `Exported the folder ${g.folder} (${written.length} files) into ${root.name}` : `Downloaded ${g.folder}.zip (${written.length} files). Unzip it into your game's Music folder`, 9000);
    } catch (err) {
      if (err.message === 'cancelled') L.toast('Export stopped');
      else { console.error(err); L.toast('Export failed: ' + err.message, 8000); }
    } finally {
      keep.forEach(([t, s, m]) => { t.solo = s; t.mute = m; });
      busy = false;
      if (dlg.open) render();
    }
  }

  dlg.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') { if (busy) cancelled = true; else dlg.close(); }
    else if (a === 'go') go();
  });
  dlg.addEventListener('cancel', e => { if (busy) { e.preventDefault(); cancelled = true; } });
  function open() {
    if (!L.projectEnd()) return L.toast('Add something to the song first');
    render(); dlg.showModal();
  }
  $('#b-game').onclick = open;
  return { open, camel };
})();
