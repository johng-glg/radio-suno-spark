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
