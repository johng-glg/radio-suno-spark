import type { Database } from '@/integrations/supabase/types';
import { resolveBpm, type TempoEstimate } from './bpm';
import type { Segment, VocalMode } from './types';

export const UPLOAD_EXTENSIONS = ['mp3', 'wav', 'm4a'] as const;
/** Size limit of the private workout-audio bucket. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const UPLOAD_CONCURRENCY = 3;
export const UPLOAD_FOLDER = 'uploads';
export const SUNO_PLANS = ['Pro', 'Premier'] as const;
export const RIGHTS_STATEMENT = 'I downloaded these from Suno using its own download button while on a paid plan.';

const CONTENT_TYPES: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4' };

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function contentTypeFor(name: string): string {
  return CONTENT_TYPES[fileExtension(name)] ?? 'application/octet-stream';
}

/** Why a file cannot be uploaded, or null when it can. */
export function checkFile(file: { name: string; size: number }): string | null {
  const ext = fileExtension(file.name);
  if (!(UPLOAD_EXTENSIONS as readonly string[]).includes(ext)) {
    return `Not uploaded: ${ext ? `.${ext} files are` : 'this file type is'} not accepted. Use MP3, WAV or M4A.`;
  }
  if (file.size === 0) return 'Not uploaded: the file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) {
    return `Not uploaded: ${(file.size / 1024 / 1024).toFixed(1)} MB is over the ${MAX_UPLOAD_BYTES / 1024 / 1024} MB limit.`;
  }
  return null;
}

export function titleFromFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  const title = (dot > 0 ? name.slice(0, dot) : name).replace(/[_]+/g, ' ').replace(/\s*\(\d+\)\s*$/, '').replace(/\s+/g, ' ').trim();
  return title || 'Untitled';
}

const plain = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** Prefills from a file name: a number followed by "BPM", and the longest known genre it contains. */
export function guessFromFileName(name: string, knownGenres: string[]): { bpm: number | null; genre: string | null } {
  const match = name.match(/(?:^|[^0-9])(\d{2,3})\s*[-_ ]?bpm/i);
  const value = match ? Number(match[1]) : null;
  const haystack = plain(titleFromFileName(name));
  const genre = [...knownGenres].sort((a, b) => b.length - a.length).find((g) => plain(g).trim() && haystack.includes(plain(g))) ?? null;
  return { bpm: value != null && value >= 30 && value <= 240 ? value : null, genre };
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Likely duplicates by file content: a file already in the library, or the same file earlier in this selection.
 * Returns, per item id, what it duplicates.
 */
export function findDuplicates(
  items: Array<{ id: string; hash: string | null; name: string }>,
  library: Array<{ content_hash: string | null; title: string }>,
): Record<string, string> {
  const inLibrary = new Map<string, string>();
  for (const t of library) if (t.content_hash && !inLibrary.has(t.content_hash)) inLibrary.set(t.content_hash, t.title);
  const seen = new Map<string, string>();
  const out: Record<string, string> = {};
  for (const item of items) {
    if (!item.hash) continue;
    if (inLibrary.has(item.hash)) out[item.id] = `Same file as "${inLibrary.get(item.hash)}", already in the library.`;
    else if (seen.has(item.hash)) out[item.id] = `Same file as "${seen.get(item.hash)}" in this list.`;
    else seen.set(item.hash, item.name);
  }
  return out;
}

/** Runs the worker over every item, at most `limit` at a time. One failure never stops the rest. */
export async function runPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const item = items[next++];
      try { await worker(item); } catch { /* the worker reports its own failure */ }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
}

export interface UploadDetails {
  title: string;
  classType: string;
  extraClasses: string[];
  segment: Segment;
  genre: string;
  vocalMode: VocalMode;
  /** empty = no target */
  targetBpm: string;
  sunoLink: string;
  notes: string;
  /** 'Pro', 'Premier', 'other' or '' when not chosen yet */
  plan: string;
  planOther: string;
  model: string;
  downloadedOn: string;
}

export function planName(d: Pick<UploadDetails, 'plan' | 'planOther'>): string {
  return d.plan === 'other' ? d.planOther.trim() : d.plan;
}

/** What still has to be filled in before a song can be saved. */
export function uploadProblems(d: UploadDetails): string[] {
  const problems: string[] = [];
  if (!d.title.trim()) problems.push('title');
  if (!d.genre.trim()) problems.push('genre');
  if (!planName(d)) problems.push('Suno plan');
  if (d.targetBpm.trim() && !(Number(d.targetBpm) >= 30 && Number(d.targetBpm) <= 240)) problems.push('target BPM between 30 and 240');
  if (d.sunoLink.trim() && !/^https:\/\/\S+$/i.test(d.sunoLink.trim())) problems.push('Suno link starting with https://');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.downloadedOn)) problems.push('download date');
  return problems;
}

type TrackInsert = Database['public']['Tables']['workout_tracks']['Insert'];

/**
 * The library row for an uploaded song. It is ready and waiting for review from the start,
 * has no generation batch, and can never be queued. The database stamps who uploaded and confirmed.
 */
export function buildUploadRow(d: UploadDetails, file: {
  path: string; fileName: string; hash: string | null; durationSeconds: number | null;
  /** undefined = the audio could not be analysed in the browser */
  tempo: TempoEstimate | null | undefined;
}): TrackInsert {
  const target = d.targetBpm.trim() ? Math.round(Number(d.targetBpm)) : null;
  const bpm = file.tempo === undefined ? { bpm: null, source: null } : resolveBpm(file.tempo, target);
  return {
    origin: 'uploaded',
    batch_id: null,
    status: 'ready',
    review_status: 'pending',
    title: d.title.trim(),
    class_type: d.classType,
    extra_class_types: d.extraClasses.filter((c) => c !== d.classType),
    segment: d.segment,
    genre: d.genre.trim().toLowerCase(),
    vocal_mode: d.vocalMode,
    target_bpm: target,
    measured_bpm: bpm.bpm,
    bpm_source: bpm.source,
    requested_length_seconds: null,
    actual_duration_seconds: file.durationSeconds,
    prompt: '',
    notes: d.notes.trim() || null,
    storage_path: file.path,
    provider: 'suno',
    provider_plan: planName(d),
    provider_plan_source: 'manual',
    model_id: d.model.trim() || null,
    source_url: d.sunoLink.trim() || null,
    downloaded_on: d.downloadedOn,
    original_filename: file.fileName,
    content_hash: file.hash,
    rights_confirmation: RIGHTS_STATEMENT,
  };
}
