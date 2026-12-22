import { getPreset, classLabel, MAX_BATCH_TRACKS } from './presets';
import type { Segment, VocalMode } from './types';
import { SEGMENT_LABELS } from './types';

export interface BatchSettings {
  classType: string;
  segment: Segment;
  bpmMin: number;
  bpmMax: number;
  genres: string[];
  vocalMode: VocalMode;
  lengthSeconds: number;
  quantity: number;
  extraDirection?: string;
}

export interface DraftTrack {
  title: string;
  class_type: string;
  segment: Segment;
  genre: string;
  target_bpm: number;
  vocal_mode: VocalMode;
  requested_length_seconds: number;
  prompt: string;
}

/** n tempos spread evenly from min to max (a single track gets the midpoint). */
export function spreadBpm(min: number, max: number, n: number): number[] {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (n <= 0) return [];
  if (n === 1) return [Math.round((lo + hi) / 2)];
  return Array.from({ length: n }, (_, i) => Math.round(lo + ((hi - lo) * i) / (n - 1)));
}

/** n genres taken in turn so each is used as equally as possible. */
export function spreadGenres(genres: string[], n: number): string[] {
  if (genres.length === 0) return [];
  return Array.from({ length: n }, (_, i) => genres[i % genres.length]);
}

const INSTRUMENTATION: Array<[RegExp, string]> = [
  [/boom-bap/, 'punchy boom-bap drums, deep bass, chopped soul keys'],
  [/hip-hop/, 'tight drums, heavy bass, bright synth stabs'],
  [/blues rock/, 'overdriven guitar riffs, bass guitar, live drum kit, organ'],
  [/country rock/, 'twangy electric guitars, bass guitar, driving live drums'],
  [/country pop/, 'acoustic and electric guitars, handclaps, crisp drums'],
  [/rock/, 'crunchy electric guitars, bass guitar, powerful live drums'],
  [/electro-funk/, 'synth bass, talkbox-style synth leads, drum machine, claps'],
  [/funk/, 'slap bass, rhythm guitar, horn stabs, tight drums'],
  [/soul/, 'warm electric piano, bass guitar, horns, tambourine, live drums'],
  [/nu-disco|disco/, 'four-on-the-floor kick, octave bass, strings, rhythm guitar'],
  [/afro house|afrobeats/, 'layered percussion, log drums, warm bass, plucked melodies'],
  [/latin house|merengue/, 'congas, timbales, brass stabs, piano montuno, four-on-the-floor kick'],
  [/house|dance/, 'four-on-the-floor kick, offbeat hi-hats, synth bass, piano chords'],
  [/ambient/, 'soft synth pads, gentle piano, airy textures'],
  [/downtempo/, 'hand percussion, soft bass, acoustic guitar, warm pads'],
  [/acoustic/, 'fingerpicked acoustic guitar, soft piano, light percussion'],
  [/lo-fi/, 'dusty drums, mellow electric piano, round bass'],
  [/electronica/, 'soft synth arpeggios, sub bass, light electronic drums'],
];

function instrumentationFor(genre: string): string {
  const g = genre.toLowerCase();
  return INSTRUMENTATION.find(([re]) => re.test(g))?.[1] ?? 'full band arrangement with a strong rhythm section';
}

function moodFor(classType: string, segment: Segment): string {
  if (segment === 'warmup') return 'light, welcoming, gently building energy';
  if (segment === 'cooldown') return 'relaxed, soothing and unwinding';
  return getPreset(classType)?.mood ?? 'energetic and motivating';
}

export function buildPrompt(
  s: Pick<BatchSettings, 'classType' | 'segment' | 'vocalMode' | 'extraDirection'>,
  genre: string,
  bpm: number,
): string {
  const parts = [
    `${genre} track for a ${classLabel(s.classType).toLowerCase()} fitness class (${SEGMENT_LABELS[s.segment].toLowerCase()})`,
    `exactly ${bpm} BPM`,
    'constant tempo from start to finish',
    instrumentationFor(genre),
    moodFor(s.classType, s.segment),
    'clear steady downbeats',
  ];
  if (getPreset(s.classType)?.phrased) parts.push('even 32-count phrases, no breakdowns');

  let prompt = parts.join(', ') + '. ';
  prompt += s.vocalMode === 'vocals'
    ? 'Full song with sung lyrics, verses and a repeating chorus. Clean lyrics about showing up, feeling strong or having fun, with no mention of weight, body size, dieting or burning calories.'
    : 'Instrumental only, no vocals.';
  const extra = s.extraDirection?.trim();
  if (extra) prompt += ` ${extra}`;
  return prompt;
}

/** Turns the batch form into one editable draft per track. Never more than the batch cap. */
export function buildDrafts(s: BatchSettings): DraftTrack[] {
  const n = Math.max(0, Math.min(MAX_BATCH_TRACKS, Math.floor(s.quantity)));
  const bpms = spreadBpm(s.bpmMin, s.bpmMax, n);
  const genres = spreadGenres(s.genres, n);
  return genres.map((genre, i) => ({
    title: `${classLabel(s.classType)} · ${SEGMENT_LABELS[s.segment]} · ${genre} ${bpms[i]}`,
    class_type: s.classType,
    segment: s.segment,
    genre,
    target_bpm: bpms[i],
    vocal_mode: s.vocalMode,
    requested_length_seconds: s.lengthSeconds,
    prompt: buildPrompt(s, genre, bpms[i]),
  }));
}

/** Prompts must not lean on real artists, songs or labels. */
export function styleWarning(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = text.match(/in the style of|sounds?\s+like/i);
  return m ? `"${m[0]}" usually points at a real artist or song — describe the sound itself instead.` : null;
}

export function totalMinutes(tracks: Array<{ requested_length_seconds: number }>): number {
  return tracks.reduce((sum, t) => sum + t.requested_length_seconds, 0) / 60;
}

export function estimateCost(minutes: number, costPerMinute: number): number {
  return Math.round(minutes * costPerMinute * 100) / 100;
}
