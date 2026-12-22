import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAudioPlayer } from '@/contexts/AudioContext';
import { signedWorkoutUrl } from '@/hooks/useWorkout';
import { useToast } from '@/hooks/use-toast';
import { CLASS_PRESETS, classLabel } from '@/lib/workout/presets';
import { SEGMENTS, SEGMENT_LABELS, suitsClass, trackClasses, type WorkoutTrack } from '@/lib/workout/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import TrackCard from './TrackCard';

interface Props {
  tracks: WorkoutTrack[];
  analyzingId: string | null;
  onReanalyze: (track: WorkoutTrack) => Promise<void>;
}

const FILTERS = ['class', 'segment', 'genre', 'vocals', 'review', 'status', 'source', 'bpmMin', 'bpmMax'];

export default function TrackLibrary({ tracks, analyzingId, onReanalyze }: Props) {
  const [params, setParams] = useSearchParams();
  const { pause } = useAudioPlayer();
  const { toast } = useToast();
  const [playing, setPlaying] = useState<{ id: string; url: string } | null>(null);

  const get = (key: string) => params.get(key) ?? 'all';
  const set = (key: string, value: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (!value || value === 'all') next.delete(key); else next.set(key, value);
      return next;
    }, { replace: true });
  const clear = () =>
    setParams((prev) => { const next = new URLSearchParams(prev); FILTERS.forEach((k) => next.delete(k)); return next; }, { replace: true });

  const classes = useMemo(() => Array.from(new Set([...CLASS_PRESETS.map((p) => p.id), ...tracks.flatMap((t) => trackClasses(t))])), [tracks]);
  const genres = useMemo(() => Array.from(new Set(tracks.map((t) => t.genre))).sort(), [tracks]);

  const bpmMin = Number(params.get('bpmMin')) || null;
  const bpmMax = Number(params.get('bpmMax')) || null;
  const filtered = tracks.filter((t) => {
    const bpm = Number(t.measured_bpm ?? t.target_bpm ?? 0);
    return (get('class') === 'all' || suitsClass(t, get('class')))
      && (get('segment') === 'all' || t.segment === get('segment'))
      && (get('genre') === 'all' || t.genre === get('genre'))
      && (get('vocals') === 'all' || t.vocal_mode === get('vocals'))
      && (get('review') === 'all' || t.review_status === get('review'))
      && (get('status') === 'all' || t.status === get('status'))
      && (get('source') === 'all' || t.origin === get('source'))
      && (bpmMin == null || bpm >= bpmMin)
      && (bpmMax == null || bpm <= bpmMax);
  });
  const hasFilters = FILTERS.some((k) => params.has(k));

  const play = async (track: WorkoutTrack) => {
    if (!track.storage_path) return;
    try {
      const url = await signedWorkoutUrl(track.storage_path);
      pause(); // workout playback never overlaps the radio
      setPlaying({ id: track.id, url });
    } catch (error) {
      toast({ title: 'Could not load the track', description: (error as Error).message, variant: 'destructive' });
    }
  };

  const filter = (key: string, label: string, options: Array<[string, string]>) => (
    <div className="space-y-1">
      <Label htmlFor={`wm-f-${key}`} className="text-xs text-muted-foreground">{label}</Label>
      <Select value={get(key)} onValueChange={(v) => set(key, v)}>
        <SelectTrigger id={`wm-f-${key}`} className="h-9"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All</SelectItem>
          {options.map(([value, text]) => <SelectItem key={value} value={value}>{text}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {filter('class', 'Class', classes.map((c) => [c, classLabel(c)]))}
          {filter('segment', 'Segment', SEGMENTS.map((s) => [s, SEGMENT_LABELS[s]]))}
          {filter('genre', 'Genre', genres.map((g) => [g, g]))}
          {filter('vocals', 'Vocals', [['instrumental', 'Instrumental'], ['vocals', 'Vocals']])}
          {filter('review', 'Review', [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']])}
          {filter('status', 'Status', [['draft', 'Draft'], ['queued', 'Queued'], ['generating', 'Generating'], ['ready', 'Ready'], ['failed', 'Failed']])}
          {filter('source', 'Source', [['generated', 'Generated'], ['uploaded', 'Uploaded']])}
          <div className="space-y-1">
            <Label htmlFor="wm-f-bpm-min" className="text-xs text-muted-foreground">BPM from</Label>
            <Input id="wm-f-bpm-min" type="number" inputMode="numeric" className="h-9" value={params.get('bpmMin') ?? ''} onChange={(e) => set('bpmMin', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wm-f-bpm-max" className="text-xs text-muted-foreground">BPM to</Label>
            <Input id="wm-f-bpm-max" type="number" inputMode="numeric" className="h-9" value={params.get('bpmMax') ?? ''} onChange={(e) => set('bpmMax', e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{filtered.length} of {tracks.length} tracks</span>
        {hasFilters && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
      </div>

      {filtered.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-muted-foreground">
          {tracks.length === 0 ? 'No workout tracks yet. Create a batch in the Generate tab or add your own in Upload songs.' : 'No tracks match these filters.'}
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((track) => (
            <TrackCard
              key={track.id}
              track={track}
              playingUrl={playing?.id === track.id ? playing.url : null}
              onPlay={() => play(track)}
              onStop={() => setPlaying(null)}
              onAudioPlay={pause}
              analyzing={analyzingId === track.id}
              onReanalyze={() => onReanalyze(track)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
