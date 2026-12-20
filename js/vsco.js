'use strict';
// Real orchestral recordings from VSCO 2 Community Edition (Versilian Studios, CC0 public domain), in samples/vsco.
// Each was tuned, trimmed, levelled and compressed for the web. File names are <MIDI note>-<strength>, 0 the softest,
// with b for a second take of the same note. gain: brings each to the level of Lathe's other
// instruments. held: bowed and blown sounds, which loop for as long as the note lasts.
L.VSCO = {
  upright_piano: { gain: 0.55, label: 'Upright piano', tag: 'recorded', prog: 0, r: 0.5, held: false, layers: 3, files: '21-0 21-1 21-2 25-0 25-1 25-2 29-0 29-1 29-2 33-0 33-1 33-2 37-0 37-1 37-2 41-0 41-1 41-2 45-0 45-1 45-2 49-0 49-1 49-2 53-0 53-1 53-2 57-0 57-1 57-2 61-0 61-1 61-2 65-0 65-1 65-2 69-0 69-1 69-2 73-0 73-1 73-2 77-0 77-1 77-2 81-0 81-1 81-2 85-0 85-1 85-2 89-0 89-1 89-2 93-0 93-1 93-2 97-0 97-1 97-2 101-0 101-1 101-2' },
  solo_violin: { gain: 1.4, label: 'Solo violin', tag: 'bowed', prog: 40, r: 0.25, held: true, layers: 2, files: '55-0 55-1 57-0 57-1 60-0 60-1 64-0 64-1 67-0 67-1 69-0 69-1 72-0 72-1 76-0 76-1 79-0 79-1 81-0 81-1 84-0 84-1 88-0 88-1 91-0 91-1 93-0 93-1 96-0 96-1' },
  cello_section: { gain: 1, label: 'Cello section', tag: 'bowed', prog: 42, r: 0.35, held: true, layers: 2, files: '36-0 36-1 40-0 40-1 43-0 43-1 47-0 47-1 50-0 50-1 53-0 53-1 57-0 57-1 60-0 60-1 64-0 64-1 67-0 67-1 71-0 71-1 74-0 74-1 77-0 77-1' },
  solo_contrabass: { gain: 0.75, label: 'Solo contrabass', tag: 'bowed', prog: 43, r: 0.3, held: true, layers: 2, files: '30-0 30-1 31-0 31-1 34-0 34-1 36-0 36-1 38-0 38-1 40-0 40-1 42-0 42-1 44-0 44-1 45-0 45-1 49-0 49-1 52-0 52-1 56-0 56-1 59-0 59-1' },
  pizzicato_contrabass: { gain: 0.7, label: 'Pizzicato contrabass', tag: 'plucked', prog: 32, r: 0.3, held: false, layers: 2, files: '28-0 28-0b 28-1 28-1b 30-0 30-0b 30-1 30-1b 31-0 31-0b 31-1 31-1b 34-0 34-0b 34-1 34-1b 36-0 36-0b 36-1 36-1b 38-0 38-0b 40-0 40-0b 40-1 40-1b 42-0 42-0b 44-0 44-0b 45-0 45-0b 49-0 49-0b 52-0 52-0b 56-0 56-0b 59-0 59-0b' },
  harp: { gain: 0.75, label: 'Concert harp', tag: 'plucked', prog: 46, r: 1.2, held: false, layers: 1, files: '28-0 31-0 35-0 38-0 41-0 45-0 48-0 52-0 55-0 59-0 62-0 65-0 69-0 72-0 76-0 79-0 83-0 86-0 89-0 93-0 95-0 98-0 101-0' },
  clarinet: { gain: 1.15, label: 'Solo clarinet', tag: 'recorded', prog: 71, r: 0.18, held: true, layers: 2, files: '50-0 50-1 53-0 53-1 58-0 58-1 62-0 62-1 65-0 65-1 70-0 70-1 74-0 74-1 77-0 77-1 82-0 82-1 86-0 86-1 89-0 89-1' },
  flute: { gain: 1.4, label: 'Solo flute', tag: 'recorded', prog: 73, r: 0.2, held: true, layers: 1, files: '60-0 64-0 69-0 72-0 76-0 81-0 84-0 88-0 93-0 96-0' },
};
