// Browser-side tempo estimation. Always an estimate: a tap or a typed value overrides it.

export const BPM_TOLERANCE = 3;
const ENVELOPE_RATE = 344; // onset-envelope frames per second
const MIN_CONFIDENCE = 0.1;

/** Raw tempo (50–160 BPM, possibly half or double time), or null when the audio has no clear beat. */
export function estimateTempo(samples: Float32Array, sampleRate: number): { bpm: number; confidence: number } | null {
  const hop = Math.max(1, Math.round(sampleRate / ENVELOPE_RATE));
  const frames = Math.floor(samples.length / hop);
  if (frames < ENVELOPE_RATE * 4) return null;
  const rate = sampleRate / hop;

  const onset = new Float32Array(frames);
  let prev = 0;
  let mean = 0;
  for (let f = 0; f < frames; f++) {
    let energy = 0;
    const start = f * hop;
    for (let i = start; i < start + hop; i++) energy += samples[i] * samples[i];
    const level = Math.log(1 + 1000 * (energy / hop));
    onset[f] = Math.max(0, level - prev);
    prev = level;
    mean += onset[f];
  }
  mean /= frames;
  let zero = 0;
  for (let f = 0; f < frames; f++) {
    onset[f] -= mean;
    zero += onset[f] * onset[f];
  }
  if (zero <= 1e-9) return null;
  zero /= frames;

  const ac = (lag: number) => {
    if (lag >= frames) return 0;
    let sum = 0;
    for (let i = 0; i + lag < frames; i++) sum += onset[i] * onset[i + lag];
    return sum / (frames - lag) / zero;
  };

  const minLag = Math.floor((60 / 160) * rate);
  const maxLag = Math.ceil((60 / 50) * rate);
  const score = (lag: number) => ac(lag) + 0.5 * ac(lag * 2);
  let bestLag = minLag;
  let best = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const s = score(lag);
    if (s > best) { best = s; bestLag = lag; }
  }
  const confidence = ac(bestLag);
  if (confidence < MIN_CONFIDENCE) return null;

  // parabolic interpolation around the peak for sub-frame precision
  const a = score(bestLag - 1);
  const c = score(bestLag + 1);
  const denom = a - 2 * best + c;
  const shift = denom < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
  return { bpm: (60 * rate) / (bestLag + shift), confidence };
}

/** Detectors often land on half or double time: pick whichever is closest to the target. */
export function correctToTarget(bpm: number, target: number): number {
  return [bpm / 2, bpm, bpm * 2].reduce((best, c) => (Math.abs(c - target) < Math.abs(best - target) ? c : best));
}

export function isOffTarget(measured: number | null | undefined, target: number): boolean {
  return measured != null && Math.abs(measured - target) > BPM_TOLERANCE;
}

/** BPM from tap timestamps (ms). Needs at least 4 taps. */
export function tapTempo(times: number[]): number | null {
  if (times.length < 4) return null;
  const span = times[times.length - 1] - times[0];
  if (span <= 0) return null;
  return Math.round((60000 * (times.length - 1)) / span * 10) / 10;
}

/** Decodes a file, returning its real duration and an estimated tempo (null = no clear beat). */
export async function analyzeAudio(data: ArrayBuffer, targetBpm: number): Promise<{ durationSeconds: number; bpm: number | null }> {
  const Ctx = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  const ctx: OfflineAudioContext = new Ctx(1, 1, 44100);
  const buffer = await ctx.decodeAudioData(data);

  // analyse up to 90 seconds from the middle of the track, mixed to mono
  const windowLen = Math.min(buffer.length, Math.floor(buffer.sampleRate * 90));
  const start = Math.floor((buffer.length - windowLen) / 2);
  const mono = new Float32Array(windowLen);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const channel = buffer.getChannelData(ch);
    for (let i = 0; i < windowLen; i++) mono[i] += channel[start + i] / buffer.numberOfChannels;
  }

  const tempo = estimateTempo(mono, buffer.sampleRate);
  return {
    durationSeconds: Math.round(buffer.duration * 10) / 10,
    bpm: tempo ? Math.round(correctToTarget(tempo.bpm, targetBpm) * 10) / 10 : null,
  };
}
