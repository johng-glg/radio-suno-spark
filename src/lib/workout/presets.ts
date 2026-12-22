import type { Segment } from './types';

/** Estimated provider price per generated minute, in dollars. Editable on the page. */
export const DEFAULT_COST_PER_MINUTE = 0.15;
/** Hard cap per batch — also enforced in the database. */
export const MAX_BATCH_TRACKS = 20;
export const DEFAULT_LENGTH_SECONDS = 210;
export const DEFAULT_QUANTITY = 3;

export interface ClassPreset {
  id: string;
  label: string;
  bpmMin: number;
  bpmMax: number;
  genres: string[];
  classMinutes: number;
  /** step and dance classes need even 32-count phrasing */
  phrased?: boolean;
  mood: string;
}

export const CLASS_PRESETS: ClassPreset[] = [
  { id: 'total-body strength', label: 'Total-body strength', bpmMin: 92, bpmMax: 128, genres: ['boom-bap hip-hop', 'alternative rock', 'country rock', 'blues rock'], classMinutes: 30, mood: 'driving, confident and powerful' },
  { id: 'band strength', label: 'Band strength', bpmMin: 92, bpmMax: 115, genres: ['hip-hop', 'funk', 'country rock'], classMinutes: 25, mood: 'steady, confident and gritty' },
  { id: 'chair strength', label: 'Chair strength', bpmMin: 90, bpmMax: 110, genres: ['retro soul', 'funk', 'country pop'], classMinutes: 20, mood: 'warm, encouraging and feel-good' },
  { id: 'strength circuit', label: 'Strength circuit', bpmMin: 110, bpmMax: 130, genres: ['rock', 'house', 'electro-funk'], classMinutes: 30, mood: 'high-energy, punchy and motivating' },
  { id: 'low-impact cardio', label: 'Low-impact cardio', bpmMin: 106, bpmMax: 118, genres: ['retro soul pop', 'nu-disco', 'afrobeats', 'country pop'], classMinutes: 25, mood: 'bright, joyful and easygoing' },
  { id: 'dance cardio', label: 'Dance cardio', bpmMin: 124, bpmMax: 132, genres: ['disco', 'dance-pop', 'latin house', 'merengue pop'], classMinutes: 30, phrased: true, mood: 'euphoric, fun and party-ready' },
  { id: 'step', label: 'Step', bpmMin: 118, bpmMax: 128, genres: ['upbeat hip-hop dance', 'afro house', 'electro-funk', '90s-style dance'], classMinutes: 30, phrased: true, mood: 'bouncy, energetic and fun' },
  { id: 'gentle yoga', label: 'Gentle yoga', bpmMin: 60, bpmMax: 84, genres: ['ambient', 'organic downtempo', 'acoustic'], classMinutes: 30, mood: 'calm, warm and spacious' },
  { id: 'core and balance', label: 'Core and balance', bpmMin: 84, bpmMax: 100, genres: ['chill electronica', 'lo-fi soul'], classMinutes: 20, mood: 'focused, smooth and steady' },
  { id: 'mobility and stretch', label: 'Mobility and stretch', bpmMin: 60, bpmMax: 92, genres: ['chill electronica', 'ambient', 'lo-fi soul'], classMinutes: 15, mood: 'relaxed, gentle and open' },
];

export const SEGMENT_BPM: Record<Exclude<Segment, 'main'>, { bpmMin: number; bpmMax: number }> = {
  warmup: { bpmMin: 100, bpmMax: 112 },
  cooldown: { bpmMin: 60, bpmMax: 80 },
};

export function getPreset(classType: string): ClassPreset | undefined {
  return CLASS_PRESETS.find((p) => p.id === classType);
}

export function classLabel(classType: string): string {
  return getPreset(classType)?.label ?? classType;
}

/** BPM range a class + segment starts from. */
export function defaultBpmRange(classType: string, segment: Segment): { bpmMin: number; bpmMax: number } {
  if (segment !== 'main') return SEGMENT_BPM[segment];
  const preset = getPreset(classType);
  return preset ? { bpmMin: preset.bpmMin, bpmMax: preset.bpmMax } : { bpmMin: 100, bpmMax: 120 };
}
