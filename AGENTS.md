# Project rules

- Workout Music is a separate module (`src/lib/workout`, `src/components/workout`, `src/hooks/useWorkout.ts`, `workout_*` tables, `workout-audio` bucket, `workout-generate-track` function). It shares nothing with the radio's `songs` table, Suno functions or cron jobs. Why: workout tracks must never leak into public playback.
- Workout rules that can be computed (presets, prompts, BPM, set filling, CSV) are pure functions in `src/lib/workout` with tests in `workout.test.ts`. Why: they decide cost and what ships to a class.
- Server state in new pages goes through TanStack Query (the `QueryClientProvider` is in `src/App.tsx`). Why: polling and cache invalidation for the generation queue.
- Tests run with `bunx vitest run` (Vitest 3, because the project is on Vite 5). Why: Vitest 4 needs Vite 6+.
