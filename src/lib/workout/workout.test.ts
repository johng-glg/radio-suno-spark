import { describe, it, expect } from 'vitest';
import { buildDrafts, buildPrompt, spreadBpm, spreadGenres, styleWarning, estimateCost, totalMinutes } from './prompts';
import { CLASS_PRESETS, defaultBpmRange, MAX_BATCH_TRACKS, DEFAULT_COST_PER_MINUTE } from './presets';
import { correctToTarget, estimateTempo, isOffTarget, tapTempo } from './bpm';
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
  it('estimates cost at $0.15 per minute', () => {
    const drafts = buildDrafts({ ...base, quantity: 4 });
    expect(totalMinutes(drafts)).toBe(14);
    expect(estimateCost(14, DEFAULT_COST_PER_MINUTE)).toBe(2.1);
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
});

const track = (id: string, segment: string, over: Partial<WorkoutTrack> = {}): WorkoutTrack => ({
  id, batch_id: 'b', title: id, class_type: 'step', segment, genre: 'afro house', target_bpm: 120, measured_bpm: null, bpm_source: null,
  vocal_mode: 'instrumental', requested_length_seconds: 210, actual_duration_seconds: null, prompt: '', status: 'ready',
  review_status: 'approved', error: null, attempts: 1, storage_path: `${id}.mp3`, notes: null, provider: 'elevenlabs', model_id: 'music_v2_5',
  provider_plan: null, provider_request_id: 'req', generated_at: null, started_at: null, next_attempt_at: null, created_by: 'u',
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
    expect(csv.split('\n')[0]).toContain('provider,model_id,provider_plan,provider_request_id');
    expect(csv).toContain('"A, ""B"""');
    expect(csv).toContain('elevenlabs,music_v2_5');
  });
});
