import { useEffect, useRef, useState } from 'react';
import { useAudioPlayer } from '@/contexts/AudioContext';
import { signedWorkoutUrl } from '@/hooks/useWorkout';
import type { SetItem } from '@/lib/workout/setBuilder';

const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

/** Private workout playback only: never uses the radio queue or its play-count RPC. */
export function useWorkoutSetPlayer() {
  const { pause: pauseRadio } = useAudioPlayer();
  const audioRef = useRef<HTMLAudioElement>(null);
  const queueRef = useRef<SetItem[]>([]);
  const indexRef = useRef(0);
  const requestRef = useRef(0);
  const readyRef = useRef(false);
  const [queue, setQueue] = useState<SetItem[]>([]);
  const [index, setIndex] = useState(0);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState('');

  const silenceOthers = () => {
    pauseRadio();
    document.querySelectorAll('audio').forEach((audio) => {
      if (audio !== audioRef.current) audio.pause();
    });
  };

  useEffect(() => {
    // Keep a library preview from overlapping a set, including during URL loading.
    const onOtherPlay = (event: Event) => {
      if (event.target instanceof HTMLAudioElement && event.target !== audioRef.current) {
        requestRef.current += 1;
        audioRef.current?.pause();
        setLoading(false);
      }
    };
    document.addEventListener('play', onOtherPlay, true);
    return () => {
      requestRef.current += 1;
      document.removeEventListener('play', onOtherPlay, true);
    };
  }, []);

  const loadTrack = async (at: number) => {
    const item = queueRef.current[at];
    const audio = audioRef.current;
    if (!item || !audio) return;
    const request = ++requestRef.current;
    readyRef.current = false;
    if (audio.src !== SILENCE) audio.pause();
    indexRef.current = at;
    setIndex(at);
    setLoading(true);
    setPlaying(false);
    setFinished(false);
    setError('');
    try {
      if (!item.track.storage_path) throw new Error('This track has no stored audio. Choose Next to skip it.');
      const url = await signedWorkoutUrl(item.track.storage_path);
      if (request !== requestRef.current) return;
      audio.src = url;
      audio.load();
      readyRef.current = true;
      await audio.play();
    } catch (cause) {
      if (request === requestRef.current) {
        setError((cause as Error).name === 'NotAllowedError'
          ? 'Your browser needs another tap. Press Resume set to continue.'
          : `Could not play this track: ${(cause as Error).message}`);
      }
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  };

  const play = (items: SetItem[], playlistName: string, at = 0) => {
    if (!items.length) return;
    silenceOthers();
    // Grant this same element playback permission within the initiating tap.
    const audio = audioRef.current;
    if (audio && !audio.src) {
      audio.src = SILENCE;
      void audio.play().catch(() => {});
    }
    queueRef.current = [...items];
    setQueue([...items]);
    setName(playlistName);
    void loadTrack(at);
  };

  const stop = () => {
    requestRef.current += 1;
    readyRef.current = false;
    audioRef.current?.pause();
    if (audioRef.current) {
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    queueRef.current = [];
    setQueue([]);
    setLoading(false);
    setPlaying(false);
    setError('');
    setFinished(false);
  };

  const resume = () => {
    silenceOthers();
    if (finished) { void loadTrack(0); return; }
    if (!readyRef.current) { void loadTrack(indexRef.current); return; }
    setError('');
    void audioRef.current?.play().catch(() => setError('Could not resume. Press Play set to try again.'));
  };

  const ended = () => {
    if (!readyRef.current) return;
    if (indexRef.current + 1 < queueRef.current.length) void loadTrack(indexRef.current + 1);
    else { setPlaying(false); setFinished(true); }
  };

  return {
    audioRef, queue, index, name, loading, playing, finished, error,
    play, stop, resume, ended, silenceOthers,
    pause: () => audioRef.current?.pause(),
    previous: () => { if (indexRef.current > 0) void loadTrack(indexRef.current - 1); },
    next: () => { if (indexRef.current + 1 < queueRef.current.length) void loadTrack(indexRef.current + 1); },
    onPlay: () => { if (readyRef.current) { silenceOthers(); setPlaying(true); } },
    onPause: () => setPlaying(false),
    onError: () => {
      if (readyRef.current) {
        setLoading(false);
        setPlaying(false);
        setError('Could not play this audio file. Press Next to skip it or Play set to try again.');
      }
    },
  };
}