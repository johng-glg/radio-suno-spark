// Synthetic drum patterns for the tempo tests. Deterministic: the noise comes from a seeded generator.

export const SYNTH_RATE = 11025;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; };
}

interface Hit { beat: number; drum: 'kick' | 'snare' | 'hat'; level?: number }

function render(bpm: number, seconds: number, bar: Hit[], beatsPerBar: number, seed: number): Float32Array {
  const sr = SYNTH_RATE;
  const out = new Float32Array(Math.floor(sr * seconds));
  const noise = rng(seed);
  const beat = (60 / bpm) * sr;
  const bars = Math.ceil(out.length / (beat * beatsPerBar));
  for (let b = 0; b < bars; b++) {
    for (const hit of bar) {
      const at = Math.round((b * beatsPerBar + hit.beat) * beat);
      const level = (hit.level ?? 1) * (1 + 0.2 * noise());
      const len = hit.drum === 'hat' ? Math.floor(sr * 0.03) : Math.floor(sr * 0.14);
      let prev = 0;
      for (let i = 0; i < len && at + i < out.length; i++) {
        const t = i / sr;
        if (hit.drum === 'kick') {
          out[at + i] += level * Math.sin(2 * Math.PI * (45 * t + 60 * (1 - Math.exp(-t * 30)) / 30)) * Math.exp(-t * 22);
        } else if (hit.drum === 'snare') {
          out[at + i] += level * 0.7 * (noise() * 2 * Math.exp(-t * 28) + 0.5 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 40));
        } else {
          const n = noise() * 2; // crude high-pass
          out[at + i] += level * 0.35 * (n - prev) * Math.exp(-t * 120);
          prev = n;
        }
      }
    }
  }
  return out;
}

/** Swung boom-bap: lazy triplet-feel hats, backbeat snares and off-beat kicks, with a sub bass under the kicks. */
export function swungHipHop(bpm: number, seconds: number): Float32Array {
  const swing = 2 / 3;
  const bar: Hit[] = [
    { beat: 0, drum: 'kick' }, { beat: 1 + swing, drum: 'kick', level: 0.9 }, { beat: 2 + swing, drum: 'kick', level: 0.8 },
    { beat: 3 + swing, drum: 'kick', level: 0.6 },
    { beat: 1, drum: 'snare' }, { beat: 3, drum: 'snare' }, { beat: 2 + swing / 2, drum: 'snare', level: 0.25 },
  ];
  for (let b = 0; b < 4; b++) {
    bar.push({ beat: b, drum: 'hat' }, { beat: b + swing, drum: 'hat', level: 0.7 });
  }
  const out = render(bpm, seconds, bar, 4, 7);
  const beat = (60 / bpm) * SYNTH_RATE;
  for (let i = 0; i < out.length; i++) {
    const pos = (i / beat) % 4;
    const env = pos < 1.6 ? 1 : pos < 1 + swing ? 0 : 0.8;
    out[i] += 0.25 * env * Math.sin(2 * Math.PI * (pos < 2 ? 55 : 49) * (i / SYNTH_RATE));
  }
  return out;
}

/** Dense backbeat rock: drums under loud sustained distorted guitars, strummed eighths and noise. */
export function denseRock(bpm: number, seconds: number): Float32Array {
  const bar: Hit[] = [
    { beat: 0, drum: 'kick' }, { beat: 2, drum: 'kick' }, { beat: 2.5, drum: 'kick', level: 0.8 }, { beat: 3.5, drum: 'kick', level: 0.5 },
    { beat: 1, drum: 'snare' }, { beat: 3, drum: 'snare' },
  ];
  for (let e = 0; e < 8; e++) bar.push({ beat: e / 2, drum: 'hat', level: e % 2 ? 0.6 : 1 });
  const out = render(bpm, seconds, bar, 4, 11);
  const noise = rng(23);
  const beat = (60 / bpm) * SYNTH_RATE;
  const chords = [[82.4, 123.5, 164.8], [110, 164.8, 220], [98, 146.8, 196], [73.4, 110, 146.8]];
  for (let i = 0; i < out.length; i++) {
    const t = i / SYNTH_RATE;
    const chord = chords[Math.floor(i / (beat * 4)) % chords.length];
    let g = 0;
    for (const hz of chord) g += ((t * hz) % 1) * 2 - 1; // sawtooth power chord
    const strum = 0.85 + 0.15 * Math.exp(-(((i / beat) * 2) % 1) * 4); // eighth-note strumming
    out[i] = out[i] * 0.6 + Math.tanh(g * 2) * 0.55 * strum + noise() * 0.25;
  }
  return out;
}

/** Straight four-on-the-floor with sixteenth hats. */
export function fourOnFloor(bpm: number, seconds: number): Float32Array {
  const bar: Hit[] = [];
  for (let b = 0; b < 4; b++) {
    bar.push({ beat: b, drum: 'kick' });
    if (b % 2) bar.push({ beat: b, drum: 'snare', level: 0.8 });
    for (let s = 0; s < 4; s++) bar.push({ beat: b + s / 4, drum: 'hat', level: s === 2 ? 1 : 0.5 });
  }
  return render(bpm, seconds, bar, 4, 3);
}

/** Beatless material: slow pads with a little hiss. */
export function ambientPad(seconds: number): Float32Array {
  const out = new Float32Array(Math.floor(SYNTH_RATE * seconds));
  const noise = rng(5);
  for (let i = 0; i < out.length; i++) {
    const t = i / SYNTH_RATE;
    out[i] = 0.3 * Math.sin(2 * Math.PI * 110 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.07 * t))
      + 0.2 * Math.sin(2 * Math.PI * 164.8 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.045 * t + 1))
      + 0.02 * noise();
  }
  return out;
}
