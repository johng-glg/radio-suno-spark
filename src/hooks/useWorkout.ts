import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import type { WorkoutTrack } from '@/lib/workout/types';
import { analyzeAudio } from '@/lib/workout/bpm';
import { DEFAULT_MONTHLY_MINUTES, creditsRemaining, defaultCreditsPerMinute, minutesThisMonth } from '@/lib/workout/usage';

export const TRACKS_KEY = ['workout', 'tracks'] as const;
export const CONFIG_KEY = ['workout', 'config'] as const;
export const SETTINGS_KEY = ['workout', 'settings'] as const;
export const SETS_KEY = ['workout', 'sets'] as const;
export const SUBSCRIPTION_KEY = ['workout', 'subscription'] as const;
export const WORKOUT_BUCKET = 'workout-audio';
const MAX_CONCURRENT = 2;
const PAUSE_KEY = 'workout:queue-paused';

type SettingsUpdate = Database['public']['Tables']['workout_settings']['Update'];

export type WorkoutSubscription =
  | { ok: true; tier: string | null; used_credits: number | null; credit_limit: number | null; reset_date: string | null }
  | { ok: false; status: number | null; message: string; missing_permission: string | null };

type TrackUpdate = Database['public']['Tables']['workout_tracks']['Update'];

export function useWorkoutTracks(enabled: boolean) {
  return useQuery({
    queryKey: TRACKS_KEY,
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('workout_tracks').select('*')
        .order('created_at', { ascending: false }).order('id').limit(1000);
      if (error) throw error;
      return data as WorkoutTrack[];
    },
    // poll while anything is waiting or generating
    refetchInterval: (query) =>
      (query.state.data ?? []).some((t) => t.status === 'queued' || t.status === 'generating') ? 4000 : false,
  });
}

/** Whether the ElevenLabs key is set on the backend. The key itself never reaches the browser. */
export function useWorkoutConfig(enabled: boolean) {
  return useQuery({
    queryKey: CONFIG_KEY,
    enabled,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('workout-generate-track', { body: { action: 'status' } });
      if (error) throw error;
      return { configured: Boolean(data?.configured) };
    },
  });
}

/** Shared admin settings: credits per minute, monthly minute limit and the plan set by hand. */
export function useWorkoutSettings(enabled = true) {
  return useQuery({
    queryKey: SETTINGS_KEY,
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('workout_settings').select('*').maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: SettingsUpdate) => {
      const { error } = await supabase.from('workout_settings').upsert({ id: true, ...patch });
      if (error) throw error;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: SETTINGS_KEY }),
  });
}

/** Plan and credit balance on the ElevenLabs account, read by the backend. Null when no key is set. */
export function useWorkoutSubscription(enabled: boolean) {
  return useQuery({
    queryKey: SUBSCRIPTION_KEY,
    enabled,
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('workout-generate-track', { body: { action: 'subscription' } });
      if (error) throw error;
      return (data?.subscription ?? null) as WorkoutSubscription | null;
    },
  });
}

/** Everything the cost estimate needs: rate, balance and this month's minutes. */
export function useWorkoutUsage(tracks: WorkoutTrack[] | undefined, configured: boolean) {
  const settings = useWorkoutSettings();
  const subscription = useWorkoutSubscription(configured);
  const list = tracks ?? [];
  const measured = defaultCreditsPerMinute(list);
  const saved = Number(settings.data?.credits_per_minute);
  const sub = subscription.data;
  const remaining = sub?.ok && sub.used_credits != null && sub.credit_limit != null
    ? creditsRemaining(sub.used_credits, sub.credit_limit) : null;
  return {
    settings,
    subscription,
    rate: saved > 0 ? saved : measured.rate,
    rateIsCustom: saved > 0,
    defaultRate: measured.rate,
    realSamples: measured.samples,
    remainingCredits: remaining,
    monthMinutes: minutesThisMonth(list),
    monthLimit: Number(settings.data?.monthly_minute_limit) > 0 ? Number(settings.data?.monthly_minute_limit) : DEFAULT_MONTHLY_MINUTES,
    fallbackPlan: settings.data?.fallback_plan ?? '',
  };
}

export function useUpdateTrack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: TrackUpdate }) => {
      const { error } = await supabase.from('workout_tracks').update(patch).eq('id', id);
      if (error) throw error;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: TRACKS_KEY }),
  });
}

export async function signedWorkoutUrl(path: string, downloadName?: string): Promise<string> {
  const { data, error } = await supabase.storage.from(WORKOUT_BUCKET)
    .createSignedUrl(path, 60 * 60, downloadName ? { download: downloadName } : undefined);
  if (error || !data?.signedUrl) throw error ?? new Error('Could not create a link for this file');
  return data.signedUrl;
}

/**
 * Stores one file in the private bucket under uploads/, reporting progress from 0 to 1.
 * Uses a one-time upload link, so the browser can show how far each file is.
 */
export async function uploadWorkoutFile(path: string, file: Blob, contentType: string, onProgress: (fraction: number) => void): Promise<void> {
  const { data, error } = await supabase.storage.from(WORKOUT_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) throw error ?? new Error('Could not start the upload');
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', data.signedUrl);
    xhr.setRequestHeader('content-type', contentType);
    xhr.setRequestHeader('cache-control', 'max-age=3600');
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let message = '';
      try { const body = JSON.parse(xhr.responseText); message = body.message || body.error || ''; } catch { /* not JSON */ }
      reject(new Error(message ? `${message} (${xhr.status})` : `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Network error while uploading'));
    xhr.onabort = () => reject(new Error('Upload was interrupted'));
    xhr.send(file);
  });
}

/**
 * Runs the queue while the page is open: at most two tracks generating at once
 * (the backend enforces the same limit). Paused state survives a reload, and
 * anything still queued is picked up again when the page is reopened.
 */
export function useWorkoutQueue(tracks: WorkoutTrack[] | undefined, configured: boolean) {
  const qc = useQueryClient();
  const [paused, setPausedState] = useState(() => localStorage.getItem(PAUSE_KEY) === '1');
  const tracksRef = useRef<WorkoutTrack[]>([]);
  tracksRef.current = tracks ?? [];

  const setPaused = (value: boolean) => {
    localStorage.setItem(PAUSE_KEY, value ? '1' : '0');
    setPausedState(value);
  };

  useEffect(() => {
    let busy = false;
    let lastSweep = 0;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const now = Date.now();
        const list = tracksRef.current;
        const generating = list.filter((t) => t.status === 'generating').length;
        const waiting = list.filter((t) => t.status === 'queued'
          && (!t.next_attempt_at || new Date(t.next_attempt_at).getTime() <= now)).length;

        if (!paused && configured && waiting > 0 && generating < MAX_CONCURRENT) {
          await supabase.functions.invoke('workout-generate-track', { body: { action: 'generate' } });
          await qc.refetchQueries({ queryKey: TRACKS_KEY });
        } else if (generating > 0 && now - lastSweep > 30_000) {
          // lets the backend fail anything stuck for over 10 minutes
          lastSweep = now;
          await supabase.functions.invoke('workout-generate-track', { body: { action: 'status' } });
          await qc.refetchQueries({ queryKey: TRACKS_KEY });
        }
      } catch (error) {
        console.warn('Workout queue tick failed', error);
      } finally {
        busy = false;
      }
    };
    tick();
    const timer = window.setInterval(tick, 4000);
    return () => window.clearInterval(timer);
  }, [paused, configured, qc]);

  return { paused, setPaused };
}

/**
 * After a track is generated, measures its real duration and estimates its tempo
 * in the browser, one track at a time. Never overwrites a tapped or typed BPM.
 */
export function useBpmAnalyzer(tracks: WorkoutTrack[] | undefined) {
  const qc = useQueryClient();
  const tried = useRef(new Set<string>());
  const running = useRef(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);

  const analyze = async (track: WorkoutTrack, force = false) => {
    if (!track.storage_path) return;
    setAnalyzingId(track.id);
    try {
      const url = await signedWorkoutUrl(track.storage_path);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const result = await analyzeAudio(await res.arrayBuffer(), track.target_bpm);
      let query = supabase.from('workout_tracks').update({
        actual_duration_seconds: result.durationSeconds,
        measured_bpm: result.bpm,
        bpm_source: result.source,
      }).eq('id', track.id);
      if (!force) query = query.is('bpm_source', null);
      const { error } = await query;
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: TRACKS_KEY });
    } finally {
      setAnalyzingId(null);
    }
  };

  useEffect(() => {
    if (running.current) return;
    const next = (tracks ?? []).find((t) =>
      t.status === 'ready' && t.storage_path && t.bpm_source == null && !tried.current.has(t.id));
    if (!next) return;
    tried.current.add(next.id);
    running.current = true;
    analyze(next)
      .catch((error) => console.warn('BPM estimate failed', error))
      .finally(() => { running.current = false; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks]);

  return { analyzingId, reanalyze: (track: WorkoutTrack) => analyze(track, true) };
}
