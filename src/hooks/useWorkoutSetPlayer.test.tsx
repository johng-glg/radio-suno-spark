import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { useWorkoutSetPlayer } from './useWorkoutSetPlayer';
import { signedWorkoutUrl } from './useWorkout';
import type { SetItem } from '@/lib/workout/setBuilder';

vi.mock('@/contexts/AudioContext', () => ({ useAudioPlayer: () => ({ pause: vi.fn() }) }));
vi.mock('./useWorkout', () => ({ signedWorkoutUrl: vi.fn() }));

const items = ['first', 'second', 'third'].map((id) => ({
  segment: 'main', track: { id, title: id, storage_path: `uploads/${id}.mp3`, origin: 'uploaded' },
})) as SetItem[];

function setup() {
  const hook = renderHook(useWorkoutSetPlayer);
  const audio = document.createElement('audio');
  document.body.appendChild(audio);
  Object.assign(hook.result.current.audioRef, { current: audio });
  return { ...hook, audio };
}

beforeEach(() => {
  vi.mocked(signedWorkoutUrl).mockReset().mockImplementation(async (path) => `https://example.test/${path}`);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); document.querySelectorAll('audio').forEach((audio) => audio.remove()); });

describe('workout set playlist', () => {
  it('plays the displayed order, advances automatically, and stops at the last track without looping', async () => {
    const { result, audio } = setup();
    act(() => result.current.play(items, 'Class set'));
    await waitFor(() => expect(audio.src).toContain('/first.mp3'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.ended());
    await waitFor(() => expect(audio.src).toContain('/second.mp3'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.ended());
    await waitFor(() => expect(audio.src).toContain('/third.mp3'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.ended());
    expect(result.current.finished).toBe(true);
    expect(signedWorkoutUrl).toHaveBeenCalledTimes(3);
  });

  it('supports starting at a track, previous, next, pause and resume', async () => {
    const { result, audio } = setup();
    act(() => result.current.play(items, 'Class set', 1));
    await waitFor(() => expect(audio.src).toContain('/second.mp3'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.previous());
    await waitFor(() => expect(audio.src).toContain('/first.mp3'));
    act(() => result.current.next());
    await waitFor(() => expect(audio.src).toContain('/second.mp3'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.mocked(audio.pause).mockClear();
    act(() => result.current.pause());
    expect(audio.pause).toHaveBeenCalledOnce();
    vi.mocked(audio.play).mockClear();
    act(() => result.current.resume());
    expect(audio.play).toHaveBeenCalledOnce();
  });

  it('uses a snapshot so later set edits do not change the playing order', async () => {
    const { result, audio } = setup();
    const editable = [...items];
    act(() => result.current.play(editable, 'Class set'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    editable.reverse();
    act(() => result.current.ended());
    await waitFor(() => expect(audio.src).toContain('/second.mp3'));
    expect(result.current.queue[0].track.id).toBe('first');
  });

  it('ignores a late signed URL after Stop or a newer playback request', async () => {
    let resolve: (value: string) => void;
    vi.mocked(signedWorkoutUrl).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const { result, audio } = setup();
    act(() => result.current.play(items, 'Class set'));
    act(() => result.current.stop());
    await act(async () => resolve('https://example.test/stale.mp3'));
    expect(audio.hasAttribute('src')).toBe(false);
    expect(result.current.queue).toEqual([]);
    vi.mocked(signedWorkoutUrl).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    act(() => result.current.play(items, 'Class set'));
    act(() => result.current.next());
    await waitFor(() => expect(audio.src).toContain('/second.mp3'));
    await act(async () => resolve('https://example.test/stale.mp3'));
    expect(audio.src).toContain('/second.mp3');
  });

  it('shows a load failure without silently skipping, and lets Next continue', async () => {
    vi.mocked(signedWorkoutUrl).mockRejectedValueOnce(new Error('File unavailable'));
    const { result, audio } = setup();
    act(() => result.current.play(items, 'Class set'));
    await waitFor(() => expect(result.current.error).toContain('File unavailable'));
    expect(result.current.index).toBe(0);
    act(() => result.current.next());
    await waitFor(() => expect(audio.src).toContain('/second.mp3'));
    expect(result.current.error).toBe('');
  });
});