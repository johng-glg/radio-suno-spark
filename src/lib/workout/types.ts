import type { Database } from '@/integrations/supabase/types';

export type WorkoutTrack = Database['public']['Tables']['workout_tracks']['Row'];
export type WorkoutBatch = Database['public']['Tables']['workout_batches']['Row'];
export type WorkoutSet = Database['public']['Tables']['workout_sets']['Row'];
export type WorkoutSetTrack = Database['public']['Tables']['workout_set_tracks']['Row'];

export type Segment = 'warmup' | 'main' | 'cooldown';
export type VocalMode = 'instrumental' | 'vocals';

export const SEGMENTS: Segment[] = ['warmup', 'main', 'cooldown'];
export const SEGMENT_LABELS: Record<Segment, string> = {
  warmup: 'Warm-up',
  main: 'Main',
  cooldown: 'Cooldown',
};

export type TrackOrigin = 'generated' | 'uploaded';

/** Every class a track suits: its primary class first, then the extra ones it was tagged with. */
export function trackClasses(t: Pick<WorkoutTrack, 'class_type' | 'extra_class_types'>): string[] {
  return Array.from(new Set([t.class_type, ...(t.extra_class_types ?? [])]));
}

export function suitsClass(t: Pick<WorkoutTrack, 'class_type' | 'extra_class_types'>, classType: string): boolean {
  return t.class_type === classType || (t.extra_class_types ?? []).includes(classType);
}
