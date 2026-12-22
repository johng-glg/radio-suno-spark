import { describe, it, expect } from 'vitest';
import { buildDrafts, buildPrompt, spreadBpm, spreadGenres, styleWarning, totalMinutes } from './prompts';
import { CLASS_PRESETS, defaultBpmRange, MAX_BATCH_TRACKS } from './presets';
import { checkBatch, creditsRemaining, defaultCreditsPerMinute, estimateCredits, minutesThisMonth } from './usage';
import { correctToTarget, estimateTempo, isOffTarget, resolveBpm, tapTempo } from './bpm';
import { SYNTH_RATE, ambientPad, denseRock, fourOnFloor, swungHipHop } from './drumSynth';
import { RIGHTS_STATEMENT, buildUploadRow, checkFile, findDuplicates, guessFromFileName, runPool, titleFromFileName, uploadProblems, type UploadDetails } from './upload';
import { suitsClass } from './types';
import { buildSet, segmentTargets, setToCsv } from './setBuilder';
import type { WorkoutTrack } from './types';

const base = { classType: 'step', segment: 'main' as const, bpmMin: 118, bpmMax: 128, genres: ['afro house', 'electro-funk'], vocalMode: 'instrumental' as const, lengthSeconds: 210, quantity: 3 };

describe('batch drafts', () => {
  it('spreads BPM evenly across the range', () => {
    expect(spreadBpm(118, 128, 3)).toEqual([118, 123, 128]);
    expect(spreadBpm(100, 112, 1)).toEqual([106]);
  });
  it('spreads genres evenly', () => {
    expect(spreadGenres(['a', 'b', 'c'], 6)).toEqual(['a', 'b', 'c', 'a', 'b', 'c']);
  });
  it('never drafts more than 20 tracks', () => {
    expect(buildDrafts({ ...base, quantity: 50 })).toHaveLength(MAX_BATCH_TRACKS);
  });
  it('uses the preset ranges and segment defaults', () => {
    expect(CLASS_PRESETS).toHaveLength(10);
    expect(defaultBpmRange('dance cardio', 'main')).toEqual({ bpmMin: 124, bpmMax: 132 });
    expect(defaultBpmRange('dance cardio', 'warmup')).toEqual({ bpmMin: 100, bpmMax: 112 });
    expect(defaultBpmRange('gentle yoga', 'cooldown')).toEqual({ bpmMin: 60, bpmMax: 80 });
  });
});

describe('prompts', () => {
  it('names the exact BPM, constant tempo and steady downbeats', () => {
    const p = buildPrompt(base, 'afro house', 123);
    expect(p).toContain('exactly 123 BPM');
    expect(p).toContain('constant tempo');
    expect(p).toContain('clear steady downbeats');
  });
  it('adds 32-count phrasing only for step and dance', () => {
    expect(buildPrompt(base, 'afro house', 120)).toContain('even 32-count phrases, no breakdowns');
    expect(buildPrompt({ ...base, classType: 'dance cardio' }, 'disco', 126)).toContain('even 32-count phrases, no breakdowns');
    expect(buildPrompt({ ...base, classType: 'gentle yoga' }, 'ambient', 70)).not.toContain('32-count');
  });
  it('asks for a clean sung song when vocals are on, instrumental otherwise', () => {
    const v = buildPrompt({ ...base, vocalMode: 'vocals' }, 'afro house', 120);
    expect(v).toContain('sung lyrics, verses and a repeating chorus');
    expect(v).toContain('no mention of weight, body size, dieting or burning calories');
    expect(buildPrompt(base, 'afro house', 120)).toContain('Instrumental only');
  });
  it('warns about artist references', () => {
    expect(styleWarning('in the style of someone')).not.toBeNull();
    expect(styleWarning('Sounds like a hit')).not.toBeNull();
    expect(styleWarning('more cowbell')).toBeNull();
  });
  it('adds up the minutes in a batch', () => {
    expect(totalMinutes(buildDrafts({ ...base, quantity: 4 }))).toBe(14);
  });
});

describe('credits and monthly minutes', () => {
  const t = (over: Record<string, unknown> = {}) => ({ requested_length_seconds: 210, ...over });
  it('estimates 1591 credits per minute by default', () => {
    expect(defaultCreditsPerMinute([]).rate).toBe(1591);
    // three 210-second tracks = 10.5 minutes, about the 16,704 credits they really used
    expect(estimateCredits(10.5, 1591)).toBe(16706);
  });
  it('uses the average of real costs only once three exist', () => {
    expect(defaultCreditsPerMinute([t({ credits_used: 7000 }), t({ credits_used: 7000 }), t()]).rate).toBe(1591);
    expect(defaultCreditsPerMinute([t({ credits_used: 7000 }), t({ credits_used: 7000 }), t({ credits_used: 7000 })]))
      .toEqual({ rate: 2000, samples: 3 });
  });
  it('counts only tracks generated in this calendar month', () => {
    const now = new Date(2026, 11, 22);
    const tracks = [
      t({ generated_at: new Date(2026, 11, 1, 0, 5).toISOString() }),
      t({ generated_at: new Date(2026, 11, 20).toISOString(), actual_duration_seconds: 180 }),
      t({ generated_at: new Date(2026, 10, 30, 23).toISOString() }),
      t({ generated_at: new Date(2025, 11, 15).toISOString() }),
      t({ generated_at: null }),
    ];
    expect(minutesThisMonth(tracks, now)).toBe(6.5);
  });
  it('never counts uploaded songs toward the monthly minutes or the credit rate', () => {
    const now = new Date(2026, 11, 22);
    const uploaded = t({ origin: 'uploaded', requested_length_seconds: null, actual_duration_seconds: 240, generated_at: new Date(2026, 11, 21).toISOString(), credits_used: 9000 });
    expect(minutesThisMonth([uploaded], now)).toBe(0);
    expect(defaultCreditsPerMinute([uploaded, uploaded, uploaded])).toEqual({ rate: 1591, samples: 0 });
  });
  it('blocks a batch only when it is known to exceed the credits left', () => {
    const batch = { minutes: 10.5, credits: 16706, monthMinutes: 21, monthLimit: 62 };
    expect(creditsRemaining(90000, 100000)).toBe(10000);
    expect(checkBatch({ ...batch, remainingCredits: 10000 }).blocked).toBe(true);
    expect(checkBatch({ ...batch, remainingCredits: 16706 }).blocked).toBe(false);
    expect(checkBatch({ ...batch, remainingCredits: null }).blocked).toBe(false);
  });
  it('warns, without blocking, when a batch passes the monthly minutes', () => {
    const over = checkBatch({ minutes: 10.5, credits: 1, remainingCredits: 100, monthMinutes: 55, monthLimit: 62 });
    expect(over).toEqual({ blocked: false, overMonthBy: 3.5 });
    expect(checkBatch({ minutes: 7, credits: 1, remainingCredits: 100, monthMinutes: 55, monthLimit: 62 }).overMonthBy).toBe(0);
  });
});

describe('bpm', () => {
  it('corrects half and double time toward the target', () => {
    expect(correctToTarget(128, 64)).toBe(64);
    expect(correctToTarget(62, 124)).toBe(124);
    expect(correctToTarget(121, 120)).toBe(121);
  });
  it('flags only when more than 3 BPM off', () => {
    expect(isOffTarget(123, 120)).toBe(false);
    expect(isOffTarget(123.5, 120)).toBe(true);
    expect(isOffTarget(null, 120)).toBe(false);
  });
  it('computes tap tempo from at least four taps', () => {
    expect(tapTempo([0, 500, 1000])).toBeNull();
    expect(tapTempo([0, 500, 1000, 1500])).toBe(120);
  });
  it('flags nothing when a track has no target BPM', () => {
    expect(isOffTarget(140, null)).toBe(false);
  });
  it('estimates a click track tempo and reports no beat for silence', () => {
    const sr = 11025;
    const make = (bpm: number) => {
      const s = new Float32Array(sr * 20);
      const period = (60 / bpm) * sr;
      for (let b = 0; b * period < s.length - 200; b++) {
        const at = Math.round(b * period);
        for (let i = 0; i < 200; i++) s[at + i] = Math.sin(i * 0.4) * (1 - i / 200);
      }
      return s;
    };
    expect(Math.abs(correctToTarget(estimateTempo(make(120), sr)!.bpm, 120) - 120)).toBeLessThan(1.5);
    expect(Math.abs(correctToTarget(estimateTempo(make(64), sr)!.bpm, 64) - 64)).toBeLessThan(1.5);
    expect(estimateTempo(new Float32Array(sr * 20), sr)).toBeNull();
  });
  it('reads swung hip-hop with off-beat kicks at 92 BPM', () => {
    const tempo = estimateTempo(swungHipHop(92, 60), SYNTH_RATE)!;
    expect(tempo.confidence).toBe('high');
    expect(Math.abs(resolveBpm(tempo, 92).bpm! - 92)).toBeLessThan(1);
    expect(Math.abs(resolveBpm(estimateTempo(swungHipHop(86, 60), SYNTH_RATE), 86).bpm! - 86)).toBeLessThan(1);
  });
  it('reads a dense backbeat rock mix at 128 BPM', () => {
    const tempo = estimateTempo(denseRock(128, 60), SYNTH_RATE)!;
    expect(tempo.confidence).toBe('high');
    expect(tempo.windows).toBeGreaterThanOrEqual(3);
    expect(Math.abs(resolveBpm(tempo, 128).bpm! - 128)).toBeLessThan(1);
  });
  it('corrects half and double time only when there is a target', () => {
    const tempo = estimateTempo(fourOnFloor(64, 60), SYNTH_RATE);
    expect(Math.abs(resolveBpm(tempo, 64).bpm! - 64)).toBeLessThan(1);
    expect(Math.abs(resolveBpm(tempo, null).bpm! - 128)).toBeLessThan(1); // raw estimate, half/double buttons on the page
    expect(resolveBpm(tempo, null).source).toBe('estimated');
  });
  it('gives no firm number when parts of the song disagree', () => {
    const mixed = new Float32Array(SYNTH_RATE * 80);
    mixed.set(fourOnFloor(100, 40));
    mixed.set(denseRock(127, 40), SYNTH_RATE * 40);
    const tempo = estimateTempo(mixed, SYNTH_RATE)!;
    expect(tempo.confidence).toBe('low');
    expect(resolveBpm(tempo, 100)).toEqual({ bpm: null, source: 'low_confidence' });
  });
  it('reports no beat for beatless ambient material', () => {
    expect(resolveBpm(estimateTempo(ambientPad(60), SYNTH_RATE), 70)).toEqual({ bpm: null, source: 'no_beat' });
  });
});

const track = (id: string, segment: string, over: Partial<WorkoutTrack> = {}): WorkoutTrack => ({
  id, batch_id: 'b', title: id, class_type: 'step', segment, genre: 'afro house', target_bpm: 120, measured_bpm: null, bpm_source: null,
  vocal_mode: 'instrumental', requested_length_seconds: 210, actual_duration_seconds: null, prompt: '', status: 'ready',
  origin: 'generated', extra_class_types: [], review_status: 'approved', error: null, attempts: 1, storage_path: `${id}.mp3`, notes: null, provider: 'elevenlabs', model_id: 'music_v2_5',
  provider_plan: null, provider_plan_source: null, credits_used: null, provider_request_id: 'req', generated_at: null, started_at: null, next_attempt_at: null, created_by: 'u',
  created_at: '', updated_at: '', ...over,
} as WorkoutTrack);

describe('set builder', () => {
  it('splits a class into warm-up, main and cooldown', () => {
    expect(segmentTargets(15)).toEqual({ warmup: 180, main: 540, cooldown: 180 });
    expect(segmentTargets(30)).toEqual({ warmup: 300, main: 1200, cooldown: 300 });
  });
  it('uses only approved tracks of that class, without repeats', () => {
    const tracks = [
      track('w1', 'warmup'), track('m1', 'main'), track('m2', 'main'), track('m3', 'main'), track('c1', 'cooldown'),
      track('pending', 'main', { review_status: 'pending' }), track('rejected', 'main', { review_status: 'rejected' }),
      track('other', 'main', { class_type: 'gentle yoga' }),
    ];
    const { items } = buildSet(tracks, 'step', 15);
    const ids = items.map((i) => i.track.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('pending');
    expect(ids).not.toContain('rejected');
    expect(ids).not.toContain('other');
    expect(items.map((i) => i.segment)).toEqual(['warmup', 'main', 'main', 'main', 'cooldown']);
  });
  it('reports the seconds missing per segment, using actual durations', () => {
    const tracks = [track('m1', 'main', { actual_duration_seconds: 200 }), track('m2', 'main')];
    const { missing } = buildSet(tracks, 'step', 15);
    expect(missing).toEqual({ warmup: 180, main: 540 - 200 - 210, cooldown: 180 });
  });
  it('exports the rights log in the CSV', () => {
    const csv = setToCsv([{ track: track('m1', 'main', { title: 'A, "B"' }), segment: 'main' }]);
    expect(csv.split('\n')[0]).toContain('origin,provider,model_id,provider_plan,provider_request_id,provider_plan_source,credits_used');
    expect(csv).toContain('"A, ""B"""');
    expect(csv).toContain('generated,elevenlabs,music_v2_5');
  });
  it('uses a track for the extra classes it is tagged with', () => {
    const tagged = track('tagged', 'main', { class_type: 'dance cardio', extra_class_types: ['step'] });
    expect(suitsClass(tagged, 'step')).toBe(true);
    expect(suitsClass(tagged, 'gentle yoga')).toBe(false);
    expect(buildSet([tagged], 'step', 15).items.map((i) => i.track.id)).toEqual(['tagged']);
    expect(buildSet([tagged], 'dance cardio', 15).items).toHaveLength(1);
    expect(buildSet([tagged], 'gentle yoga', 15).items).toHaveLength(0);
  });
  it('fills sets from uploaded songs with no target BPM or batch', () => {
    const up = track('up', 'main', { origin: 'uploaded', batch_id: null, target_bpm: null, requested_length_seconds: null, actual_duration_seconds: 185 });
    const { items, missing } = buildSet([up], 'step', 15);
    expect(items).toHaveLength(1);
    expect(missing.main).toBe(540 - 185); // counted with its real length
  });
  it('exports the Suno rights log for uploaded songs', () => {
    const up = track('up', 'main', {
      origin: 'uploaded', provider: 'suno', provider_plan: 'Premier', model_id: 'v4.5', source_url: 'https://suno.com/song/abc',
      downloaded_on: '2026-12-22', original_filename: 'Song 120bpm.mp3', uploaded_by: 'u1', uploaded_by_email: 'a@b.c',
      uploaded_at: '2026-12-22T10:00:00Z', rights_confirmation: RIGHTS_STATEMENT, rights_confirmed_by: 'u1', rights_confirmed_at: '2026-12-22T10:00:00Z',
    });
    const [header, row] = setToCsv([{ track: up, segment: 'main' }]).split('\n');
    expect(header).toContain('source_url,downloaded_on,original_filename,uploaded_by,uploaded_by_email,uploaded_at,rights_confirmation,rights_confirmed_by,rights_confirmed_at');
    expect(row).toContain('uploaded,suno,v4.5,Premier');
    expect(row).toContain('https://suno.com/song/abc,2026-12-22,Song 120bpm.mp3,u1,a@b.c');
    expect(row).toContain(RIGHTS_STATEMENT);
  });
});

describe('uploads', () => {
  const details: UploadDetails = {
    title: ' Country Line ', classType: 'step', extraClasses: ['dance cardio', 'step'], segment: 'main', genre: 'Country Rock', vocalMode: 'vocals',
    targetBpm: '', sunoLink: '', notes: '', plan: 'Pro', planOther: '', model: '', downloadedOn: '2026-12-22',
  };
  const stored = { path: 'uploads/x.mp3', fileName: 'Country Line.mp3', hash: 'abc', durationSeconds: 201.4, tempo: null };

  it('accepts MP3, WAV and M4A and rejects other types and files over the bucket limit', () => {
    expect(checkFile({ name: 'a.MP3', size: 1000 })).toBeNull();
    expect(checkFile({ name: 'a.wav', size: 1000 })).toBeNull();
    expect(checkFile({ name: 'a.m4a', size: 50 * 1024 * 1024 })).toBeNull();
    expect(checkFile({ name: 'a.flac', size: 1000 })).toContain('.flac files are not accepted');
    expect(checkFile({ name: 'notes', size: 1000 })).toContain('not accepted');
    expect(checkFile({ name: 'a.wav', size: 50 * 1024 * 1024 + 1 })).toContain('over the 50 MB limit');
  });
  it('prefills the title, a BPM and a genre from the file name', () => {
    expect(titleFromFileName('Sunny_Day_Groove (1).mp3')).toBe('Sunny Day Groove');
    const genres = ['rock', 'country rock', 'hip-hop'];
    expect(guessFromFileName('Dusty Road - Country Rock 128bpm.mp3', genres)).toEqual({ bpm: 128, genre: 'country rock' });
    expect(guessFromFileName('boom_bap_hip_hop_92 BPM.wav', genres)).toEqual({ bpm: 92, genre: 'hip-hop' });
    expect(guessFromFileName('Track 12.mp3', genres)).toEqual({ bpm: null, genre: null });
    expect(guessFromFileName('Crockery 999bpm.mp3', genres)).toEqual({ bpm: null, genre: null });
  });
  it('flags the same file content in the library or twice in one selection', () => {
    const dupes = findDuplicates(
      [{ id: '1', hash: 'h1', name: 'a.mp3' }, { id: '2', hash: 'h2', name: 'b.mp3' }, { id: '3', hash: 'h2', name: 'c.mp3' }, { id: '4', hash: null, name: 'd.mp3' }],
      [{ content_hash: 'h1', title: 'Already here' }, { content_hash: null, title: 'Generated' }],
    );
    expect(Object.keys(dupes)).toEqual(['1', '3']);
    expect(dupes['1']).toContain('Already here');
    expect(dupes['3']).toContain('b.mp3');
  });
  it('uploads at most 3 at a time and one failure does not stop the rest', async () => {
    let active = 0;
    let peak = 0;
    const done: number[] = [];
    await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      active++; peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      if (n === 2) throw new Error('bad file');
      done.push(n);
    });
    expect(peak).toBe(3);
    expect(done.sort()).toEqual([1, 3, 4, 5, 6, 7]);
  });
  it('saves an uploaded song as ready, pending review, outside any generation batch', () => {
    const row = buildUploadRow(details, stored);
    expect(row).toMatchObject({
      origin: 'uploaded', batch_id: null, status: 'ready', review_status: 'pending', provider: 'suno', provider_plan: 'Pro',
      provider_plan_source: 'manual', title: 'Country Line', genre: 'country rock', target_bpm: null, extra_class_types: ['dance cardio'],
      storage_path: 'uploads/x.mp3', original_filename: 'Country Line.mp3', content_hash: 'abc', actual_duration_seconds: 201.4,
      rights_confirmation: RIGHTS_STATEMENT, downloaded_on: '2026-12-22', bpm_source: 'no_beat',
    });
  });
  it('keeps the raw estimate without a target and corrects toward one when given', () => {
    const tempo = { bpm: 128, confidence: 'high' as const, agreement: 1, strength: 1, windows: 6 };
    expect(buildUploadRow(details, { ...stored, tempo })).toMatchObject({ target_bpm: null, measured_bpm: 128, bpm_source: 'estimated' });
    expect(buildUploadRow({ ...details, targetBpm: '64' }, { ...stored, tempo })).toMatchObject({ target_bpm: 64, measured_bpm: 64 });
    expect(buildUploadRow(details, { ...stored, tempo: { ...tempo, confidence: 'low' } })).toMatchObject({ measured_bpm: null, bpm_source: 'low_confidence' });
    expect(buildUploadRow(details, { ...stored, tempo: undefined })).toMatchObject({ measured_bpm: null, bpm_source: null });
  });
  it('requires a Suno plan and a genre before saving', () => {
    expect(uploadProblems(details)).toEqual([]);
    expect(uploadProblems({ ...details, plan: '' })).toEqual(['Suno plan']);
    expect(uploadProblems({ ...details, plan: 'other', planOther: ' ' })).toEqual(['Suno plan']);
    expect(uploadProblems({ ...details, plan: 'other', planOther: 'Pro (annual)' })).toEqual([]);
    expect(uploadProblems({ ...details, genre: '' })).toEqual(['genre']);
    expect(uploadProblems({ ...details, targetBpm: '500' })).toHaveLength(1);
    expect(uploadProblems({ ...details, sunoLink: 'suno.com/x' })).toHaveLength(1);
  });
});
