/** ElevenLabs credits one generated minute costs, measured on the first real batch. Editable on the page. */
export const DEFAULT_CREDITS_PER_MINUTE = 1591;
/** ElevenLabs Creator music terms list 62 minutes a month. Editable on the page. */
export const DEFAULT_MONTHLY_MINUTES = 62;
/** Real per-track costs needed before their average replaces the default rate. */
export const MIN_REAL_SAMPLES = 3;

interface UsageTrack {
  /** Uploaded songs never count toward ElevenLabs minutes or the credit rate. */
  origin?: string | null;
  requested_length_seconds: number | null;
  actual_duration_seconds?: number | null;
  generated_at?: string | null;
  credits_used?: number | null;
}

export function estimateCredits(minutes: number, creditsPerMinute: number): number {
  return Math.round(minutes * creditsPerMinute);
}

/** Default rate: the average of real per-track costs once at least three exist, else 1591. */
export function defaultCreditsPerMinute(tracks: UsageTrack[]): { rate: number; samples: number } {
  const real = tracks.filter((t) => t.origin !== 'uploaded' && t.credits_used != null && t.credits_used > 0 && t.requested_length_seconds > 0);
  if (real.length < MIN_REAL_SAMPLES) return { rate: DEFAULT_CREDITS_PER_MINUTE, samples: real.length };
  const credits = real.reduce((sum, t) => sum + (t.credits_used ?? 0), 0);
  const minutes = real.reduce((sum, t) => sum + t.requested_length_seconds, 0) / 60;
  return { rate: Math.round(credits / minutes), samples: real.length };
}

/** Minutes of music generated in the calendar month of `now` (tracks with generated_at set). */
export function minutesThisMonth(tracks: UsageTrack[], now: Date = new Date()): number {
  const seconds = tracks.reduce((sum, t) => {
    if (!t.generated_at || t.origin === 'uploaded') return sum;
    const at = new Date(t.generated_at);
    if (at.getFullYear() !== now.getFullYear() || at.getMonth() !== now.getMonth()) return sum;
    return sum + Number(t.actual_duration_seconds ?? t.requested_length_seconds ?? 0);
  }, 0);
  return seconds / 60;
}

export function creditsRemaining(usedCredits: number, creditLimit: number): number {
  return Math.max(0, creditLimit - usedCredits);
}

/**
 * A batch is blocked only when the estimate is known to exceed the credits left.
 * An unreadable balance (null) never blocks. Passing the monthly minutes only warns.
 */
export function checkBatch(input: {
  minutes: number; credits: number; remainingCredits: number | null; monthMinutes: number; monthLimit: number;
}): { blocked: boolean; overMonthBy: number } {
  return {
    blocked: input.remainingCredits != null && input.credits > input.remainingCredits,
    overMonthBy: Math.max(0, input.monthMinutes + input.minutes - input.monthLimit),
  };
}
