import type { Segment, WorkoutTrack } from './types';
import { SEGMENTS, suitsClass } from './types';

export const SET_MINUTES = [15, 20, 25, 30] as const;

export interface SetItem {
  track: WorkoutTrack;
  segment: Segment;
}

/** Seconds given to warm-up, main and cooldown for a class length. */
export function segmentTargets(minutes: number): Record<Segment, number> {
  const edge = minutes >= 25 ? 5 : 3;
  return { warmup: edge * 60, main: (minutes - edge * 2) * 60, cooldown: edge * 60 };
}

/** Real duration when it has been measured, otherwise the requested length (uploaded songs have none). */
export function trackSeconds(t: Pick<WorkoutTrack, 'actual_duration_seconds' | 'requested_length_seconds'>): number {
  return Number(t.actual_duration_seconds ?? t.requested_length_seconds ?? 0);
}

export function totalSeconds(items: SetItem[]): number {
  return items.reduce((sum, i) => sum + trackSeconds(i.track), 0);
}

function fillSegment(pool: WorkoutTrack[], target: number): { picked: WorkoutTrack[]; missing: number } {
  const left = [...pool];
  const picked: WorkoutTrack[] = [];
  let remaining = target;
  while (remaining > 0 && left.length > 0) {
    // best fit for what is left to fill
    let idx = 0;
    for (let i = 1; i < left.length; i++) {
      if (Math.abs(trackSeconds(left[i]) - remaining) < Math.abs(trackSeconds(left[idx]) - remaining)) idx = i;
    }
    const seconds = trackSeconds(left[idx]);
    if (seconds >= remaining * 2) break; // adding it would overshoot by more than it fills
    picked.push(left[idx]);
    left.splice(idx, 1);
    remaining -= seconds;
  }
  return { picked, missing: left.length === 0 && remaining > 0 ? remaining : 0 };
}

/**
 * Fills a class from approved, ready tracks that suit it (primary or extra class) — warm-up, main, cooldown —
 * with no track used twice. `missing` is the seconds each segment is short.
 */
export function buildSet(tracks: WorkoutTrack[], classType: string, minutes: number): { items: SetItem[]; missing: Record<Segment, number> } {
  const targets = segmentTargets(minutes);
  const used = new Set<string>();
  const items: SetItem[] = [];
  const missing: Record<Segment, number> = { warmup: 0, main: 0, cooldown: 0 };

  for (const segment of SEGMENTS) {
    const pool = tracks.filter((t) =>
      t.review_status === 'approved' && t.status === 'ready' && suitsClass(t, classType) && t.segment === segment && !used.has(t.id));
    const result = fillSegment(pool, targets[segment]);
    missing[segment] = result.missing;
    const bpm = (t: WorkoutTrack) => Number(t.measured_bpm ?? t.target_bpm ?? 0);
    result.picked.sort((a, b) => (segment === 'cooldown' ? bpm(b) - bpm(a) : bpm(a) - bpm(b)));
    for (const track of result.picked) {
      used.add(track.id);
      items.push({ track, segment });
    }
  }
  return { items, missing };
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per track, in order, with the rights-log fields for generated and uploaded tracks. */
export function setToCsv(items: SetItem[]): string {
  const header = ['position', 'segment', 'track', 'class_type', 'extra_class_types', 'genre', 'vocals', 'target_bpm', 'measured_bpm', 'bpm_source',
    'duration_seconds', 'origin', 'provider', 'model_id', 'provider_plan', 'provider_request_id', 'provider_plan_source', 'credits_used', 'generated_at',
    'source_url', 'downloaded_on', 'original_filename', 'uploaded_by', 'uploaded_by_email', 'uploaded_at',
    'rights_confirmation', 'rights_confirmed_by', 'rights_confirmed_at', 'track_id'];
  const rows = items.map((i, idx) => {
    const t = i.track;
    return [
      idx + 1, i.segment, t.title, t.class_type, (t.extra_class_types ?? []).join('; '), t.genre, t.vocal_mode, t.target_bpm, t.measured_bpm, t.bpm_source,
      trackSeconds(t), t.origin, t.provider, t.model_id, t.provider_plan, t.provider_request_id, t.provider_plan_source, t.credits_used, t.generated_at,
      t.source_url, t.downloaded_on, t.original_filename, t.uploaded_by, t.uploaded_by_email, t.uploaded_at,
      t.rights_confirmation, t.rights_confirmed_by, t.rights_confirmed_at, t.id,
    ];
  });
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
}
