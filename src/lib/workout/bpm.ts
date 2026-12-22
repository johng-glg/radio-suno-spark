// Browser-side tempo estimation. Always an estimate: a tap or a typed value overrides it.

export const BPM_TOLERANCE = 3;

const ANALYSIS_RATE = 11025; // audio is reduced to about this rate before analysis
const FRAME = 512;
const HOP = 64; // about 172 envelope frames per second
const FLUX_LAG = 3;
/** Frequency bands (Hz) whose onsets are weighed equally, so loud guitars cannot bury the kick. */
const BAND_EDGES = [0, 200, 800, 3200, Infinity];
/** Tempos are found within one octave; half and double time are settled afterwards. */
const BASE_MIN_BPM = 70;
const BASE_MAX_BPM = 140;
const WINDOW_SECONDS = 20;
const MAX_WINDOWS = 6;
const MIN_SECONDS = 8;
const NO_BEAT_STRENGTH = 0.2;
const LOW_STRENGTH = 0.4;
const MIN_AGREEMENT = 0.6;
const RIVAL_RATIO = 0.95;

export type TempoConfidence = 'high' | 'low';
export interface TempoEstimate {
  /** Within 70–140 BPM; may be half or double the felt tempo. */
  bpm: number;
  confidence: TempoConfidence;
  /** Share of analysed windows that agree with the combined answer. */
  agreement: number;
  strength: number;
  windows: number;
}

function fftMagnitudes(re: Float64Array, im: Float64Array, cos: Float64Array, sin: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * step];
        const s = sin[k * step];
        const a = start + k;
        const b = a + half;
        const tr = re[b] * c + im[b] * s;
        const ti = im[b] * c - re[b] * s;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
}

/** Averages neighbouring samples down to roughly the analysis rate. */
export function decimate(samples: Float32Array, sampleRate: number): { samples: Float32Array; rate: number } {
  const factor = Math.max(1, Math.floor(sampleRate / ANALYSIS_RATE));
  if (factor === 1) return { samples, rate: sampleRate };
  const out = new Float32Array(Math.floor(samples.length / factor));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let k = 0; k < factor; k++) sum += samples[i * factor + k];
    out[i] = sum / factor;
  }
  return { samples: out, rate: sampleRate / factor };
}

/**
 * Multi-band spectral-flux onset envelope: how much each frequency band got louder,
 * frame by frame. Unlike plain loudness it still sees drum hits under a dense mix.
 */
export function onsetEnvelope(samples: Float32Array, rate: number, from = 0, to = samples.length): { env: Float32Array; rate: number } {
  const frames = Math.max(0, Math.floor((to - from - FRAME) / HOP) + 1);
  const env = new Float32Array(frames);
  const bins = FRAME / 2;
  const hann = new Float64Array(FRAME);
  const cos = new Float64Array(bins);
  const sin = new Float64Array(bins);
  for (let i = 0; i < FRAME; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME);
  for (let i = 0; i < bins; i++) { cos[i] = Math.cos((2 * Math.PI * i) / FRAME); sin[i] = Math.sin((2 * Math.PI * i) / FRAME); }
  const bandOf = new Uint8Array(bins);
  for (let b = 0; b < bins; b++) {
    const hz = (b * rate) / FRAME;
    let band = 0;
    while (hz >= BAND_EDGES[band + 1]) band++;
    bandOf[b] = band;
  }
  const bandCount = BAND_EDGES.length - 1;
  const flux = Array.from({ length: bandCount }, () => new Float32Array(frames));
  const history = Array.from({ length: FLUX_LAG }, () => new Float32Array(bins));
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);

  for (let f = 0; f < frames; f++) {
    const start = from + f * HOP;
    for (let i = 0; i < FRAME; i++) { re[i] = samples[start + i] * hann[i]; im[i] = 0; }
    fftMagnitudes(re, im, cos, sin);
    const old = history[f % FLUX_LAG];
    for (let b = 1; b < bins; b++) {
      const level = Math.log(1 + 100 * Math.sqrt(re[b] * re[b] + im[b] * im[b]));
      if (f >= FLUX_LAG && level > old[b]) flux[bandOf[b]][f] += level - old[b];
      old[b] = level;
    }
  }
  for (const band of flux) {
    let mean = 0;
    for (let f = 0; f < frames; f++) mean += band[f];
    mean /= frames || 1;
    if (mean <= 1e-9) continue;
    for (let f = 0; f < frames; f++) env[f] += band[f] / mean;
  }
  return { env, rate: rate / HOP };
}

interface WindowScore { scores: Float32Array; best: number; strength: number }

/** Scores every beat period in the base octave by how well the envelope repeats at ½, 1, 2 and 4 beats. */
function scoreWindow(env: Float32Array, minP: number, maxP: number, step: number): WindowScore | null {
  const n = env.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += env[i];
  mean /= n;
  const x = new Float32Array(n);
  let zero = 0;
  for (let i = 0; i < n; i++) { x[i] = env[i] - mean; zero += x[i] * x[i]; }
  zero /= n;
  if (!(zero > 1e-9)) return null;

  const maxLag = Math.min(n - 1, Math.ceil(maxP * 4) + 2);
  const ac = new Float32Array(maxLag + 1);
  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < n; i++) sum += x[i] * x[i + lag];
    ac[lag] = sum / (n - lag) / zero;
  }
  const at = (lag: number) => {
    const i = Math.floor(lag);
    if (i + 1 > maxLag) return 0;
    return ac[i] + (ac[i + 1] - ac[i]) * (lag - i);
  };
  const count = Math.floor((maxP - minP) / step);
  const scores = new Float32Array(count);
  let best = 0;
  for (let k = 0; k < count; k++) {
    const p = minP + k * step;
    scores[k] = 0.5 * at(p / 2) + at(p) + at(p * 2) + 0.75 * at(p * 4);
    if (scores[k] > scores[best]) best = k;
  }
  return { scores, best, strength: scores[best] };
}

/** Distance between two periods ignoring half/double time, as a fraction of an octave. */
function octaveDistance(a: number, b: number): number {
  const d = Math.abs(Math.log2(a / b)) % 1;
  return Math.min(d, 1 - d);
}

/**
 * Tempo of a recording, or null when it has no clear beat (silence, ambient pads).
 * Several windows across the song are analysed and combined; when they disagree,
 * or the pulse is weak or ambiguous, confidence is "low" and the number should not be trusted.
 */
export function estimateTempo(input: Float32Array, sampleRate: number): TempoEstimate | null {
  const { samples, rate } = decimate(input, sampleRate);
  if (samples.length < rate * MIN_SECONDS) return null;
  const windowLen = Math.min(samples.length, Math.floor(rate * WINDOW_SECONDS));
  const windowCount = Math.max(1, Math.min(MAX_WINDOWS, Math.floor(samples.length / windowLen)));
  const envRate = rate / HOP;
  const minP = (60 / BASE_MAX_BPM) * envRate;
  const maxP = (60 / BASE_MIN_BPM) * envRate;
  const step = 0.125;

  const results: WindowScore[] = [];
  for (let w = 0; w < windowCount; w++) {
    const from = windowCount === 1 ? 0 : Math.floor(((samples.length - windowLen) * w) / (windowCount - 1));
    const { env } = onsetEnvelope(samples, rate, from, from + windowLen);
    const scored = scoreWindow(env, minP, maxP, step);
    if (scored) results.push(scored);
  }
  if (results.length === 0) return null;

  const count = results[0].scores.length;
  const combined = new Float32Array(count);
  for (const r of results) for (let k = 0; k < count; k++) combined[k] += r.scores[k] / results.length;
  let best = 0;
  for (let k = 1; k < count; k++) if (combined[k] > combined[best]) best = k;
  const strength = combined[best];
  if (strength < NO_BEAT_STRENGTH) return null;

  // parabolic interpolation around the peak for sub-step precision
  let shift = 0;
  if (best > 0 && best < count - 1) {
    const a = combined[best - 1];
    const c = combined[best + 1];
    const denom = a - 2 * strength + c;
    if (denom < 0) shift = Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom));
  }
  const period = minP + (best + shift) * step;
  const periodOf = (k: number) => minP + k * step;

  const agreeing = results.filter((r) => octaveDistance(periodOf(r.best), period) < 0.04).length;
  const agreement = agreeing / results.length;
  // a different tempo that fits almost as well makes the answer ambiguous
  let rival = -Infinity;
  for (let k = 0; k < count; k++) {
    if (octaveDistance(periodOf(k), period) > 0.09 && combined[k] > rival) rival = combined[k];
  }
  const confident = strength >= LOW_STRENGTH && agreement >= MIN_AGREEMENT && rival < strength * RIVAL_RATIO;
  return { bpm: (60 * envRate) / period, confidence: confident ? 'high' : 'low', agreement, strength, windows: results.length };
}

/** Detectors often land on half or double time: pick whichever is closest to the target. */
export function correctToTarget(bpm: number, target: number): number {
  return [bpm / 2, bpm, bpm * 2].reduce((best, c) => (Math.abs(c - target) < Math.abs(best - target) ? c : best));
}

/** A track with no target BPM is never off target. */
export function isOffTarget(measured: number | null | undefined, target: number | null | undefined): boolean {
  return measured != null && target != null && Math.abs(measured - target) > BPM_TOLERANCE;
}

export type BpmSource = 'estimated' | 'low_confidence' | 'no_beat';

/**
 * What to save from an estimate. With a target, half/double time is corrected toward it;
 * without one the raw estimate is kept. A low-confidence estimate saves no number at all.
 */
export function resolveBpm(tempo: TempoEstimate | null, target: number | null | undefined): { bpm: number | null; source: BpmSource } {
  if (!tempo) return { bpm: null, source: 'no_beat' };
  if (tempo.confidence === 'low') return { bpm: null, source: 'low_confidence' };
  const bpm = target != null ? correctToTarget(tempo.bpm, target) : tempo.bpm;
  return { bpm: Math.round(bpm * 10) / 10, source: 'estimated' };
}

/** BPM from tap timestamps (ms). Needs at least 4 taps. */
export function tapTempo(times: number[]): number | null {
  if (times.length < 4) return null;
  const span = times[times.length - 1] - times[0];
  if (span <= 0) return null;
  return Math.round((60000 * (times.length - 1)) / span * 10) / 10;
}

/** Decodes a file and returns its real duration and raw tempo estimate. Holds one decoded song in memory at a time. */
export async function analyzeAudioRaw(data: ArrayBuffer): Promise<{ durationSeconds: number; tempo: TempoEstimate | null }> {
  const Ctx = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  let ctx: OfflineAudioContext;
  // decoding at half rate halves the memory a phone needs; older Safari only accepts 44100
  try { ctx = new Ctx(1, 1, 22050); } catch { ctx = new Ctx(1, 1, 44100); }
  const buffer = await ctx.decodeAudioData(data);

  // mix to mono while reducing the rate, so no full-size copy is made
  const factor = Math.max(1, Math.floor(buffer.sampleRate / ANALYSIS_RATE));
  const mono = new Float32Array(Math.floor(buffer.length / factor));
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const channel = buffer.getChannelData(ch);
    const gain = 1 / (factor * buffer.numberOfChannels);
    for (let i = 0; i < mono.length; i++) {
      let sum = 0;
      for (let k = 0; k < factor; k++) sum += channel[i * factor + k];
      mono[i] += sum * gain;
    }
  }
  return {
    durationSeconds: Math.round(buffer.duration * 10) / 10,
    tempo: estimateTempo(mono, buffer.sampleRate / factor),
  };
}

/** Duration plus the BPM to save for a track (see resolveBpm). */
export async function analyzeAudio(data: ArrayBuffer, targetBpm: number | null): Promise<{ durationSeconds: number; bpm: number | null; source: BpmSource }> {
  const { durationSeconds, tempo } = await analyzeAudioRaw(data);
  return { durationSeconds, ...resolveBpm(tempo, targetBpm) };
}
