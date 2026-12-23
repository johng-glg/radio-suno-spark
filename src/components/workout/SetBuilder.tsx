import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowDown, ArrowUp, Download, Loader2, Pause, Play, Save, SkipBack, SkipForward, Square, Trash2, Wand2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { CLASS_PRESETS, classLabel, getPreset } from '@/lib/workout/presets';
import { SET_MINUTES, buildSet, formatDuration, setToCsv, totalSeconds, trackSeconds, type SetItem } from '@/lib/workout/setBuilder';
import { SEGMENTS, SEGMENT_LABELS, suitsClass, type Segment, type WorkoutTrack } from '@/lib/workout/types';
import { SETS_KEY } from '@/hooks/useWorkout';
import { useWorkoutSetPlayer } from '@/hooks/useWorkoutSetPlayer';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

function downloadCsv(name: string, items: SetItem[]) {
  const url = URL.createObjectURL(new Blob([setToCsv(items)], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'workout-set'}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function SetBuilder({ tracks }: { tracks: WorkoutTrack[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [classType, setClassType] = useState(CLASS_PRESETS[0].id);
  const [minutes, setMinutes] = useState<number>(CLASS_PRESETS[0].classMinutes);
  const [items, setItems] = useState<SetItem[]>([]);
  const [missing, setMissing] = useState<Record<Segment, number> | null>(null);
  const [name, setName] = useState('');
  const [setId, setSetId] = useState<string | null>(null);
  const player = useWorkoutSetPlayer();
  const playlistName = name.trim() || `${classLabel(classType)} ${minutes} min`;

  const sets = useQuery({
    queryKey: SETS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase.from('workout_sets')
        .select('*, workout_set_tracks(track_id, position, segment)').order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const approved = tracks.filter((t) => t.status === 'ready' && t.review_status === 'approved' && suitsClass(t, classType));
  const unused = approved.filter((t) => !items.some((i) => i.track.id === t.id));
  const total = totalSeconds(items);

  const pickClass = (id: string) => {
    setClassType(id);
    const m = getPreset(id)?.classMinutes;
    if (m && (SET_MINUTES as readonly number[]).includes(m)) setMinutes(m);
    setItems([]); setMissing(null); setSetId(null);
  };

  const fill = () => {
    const result = buildSet(tracks, classType, minutes);
    setItems(result.items);
    setMissing(result.missing);
  };

  const move = (index: number, by: number) => setItems((current) => {
    const next = [...current];
    const target = index + by;
    if (target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });
  const swap = (index: number, trackId: string) => {
    const track = unused.find((t) => t.id === trackId);
    if (track) setItems((current) => current.map((item, i) => (i === index ? { ...item, track } : item)));
  };
  const add = (trackId: string) => {
    const track = unused.find((t) => t.id === trackId);
    if (track) setItems((current) => [...current, { track, segment: track.segment as Segment }]);
  };

  const save = useMutation({
    mutationFn: async () => {
      const setName = name.trim() || `${classLabel(classType)} ${minutes} min`;
      let id = setId;
      if (id) {
        const { error } = await supabase.from('workout_sets').update({ name: setName, class_type: classType, target_minutes: minutes }).eq('id', id);
        if (error) throw error;
        const { error: clearError } = await supabase.from('workout_set_tracks').delete().eq('set_id', id);
        if (clearError) throw clearError;
      } else {
        const { data, error } = await supabase.from('workout_sets')
          .insert({ name: setName, class_type: classType, target_minutes: minutes }).select().single();
        if (error) throw error;
        id = data.id;
      }
      const { error } = await supabase.from('workout_set_tracks')
        .insert(items.map((item, position) => ({ set_id: id!, track_id: item.track.id, position, segment: item.segment })));
      if (error) throw error;
      return id!;
    },
    onSuccess: (id) => {
      setSetId(id);
      qc.invalidateQueries({ queryKey: SETS_KEY });
      toast({ title: 'Set saved' });
    },
    onError: (error: Error) => toast({ title: 'Could not save the set', description: error.message, variant: 'destructive' }),
  });

  const removeSet = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('workout_sets').delete().eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      if (id === setId) setSetId(null);
      qc.invalidateQueries({ queryKey: SETS_KEY });
    },
    onError: (error: Error) => toast({ title: 'Could not delete the set', description: error.message, variant: 'destructive' }),
  });

  const itemsOf = (saved: NonNullable<typeof sets.data>[number]): SetItem[] =>
    [...saved.workout_set_tracks].sort((a, b) => a.position - b.position)
      .map((row) => ({ track: tracks.find((t) => t.id === row.track_id), segment: row.segment as Segment }))
      .filter((i): i is SetItem => Boolean(i.track));

  const open = (saved: NonNullable<typeof sets.data>[number]) => {
    setClassType(saved.class_type);
    setMinutes(saved.target_minutes);
    setName(saved.name);
    setSetId(saved.id);
    setItems(itemsOf(saved));
    setMissing(null);
  };

  const short = missing ? SEGMENTS.filter((s) => missing[s] > 0) : [];

  return (
    <div className="space-y-6">
      <section aria-label="Set playlist player" className={player.queue.length ? 'rounded-lg border border-border bg-card p-4 space-y-3' : 'hidden'}>
        <div aria-live="polite">
          <p className="font-medium break-words">{player.name}</p>
          <p className="text-sm text-muted-foreground">
            {player.finished ? 'Set finished' : `Track ${player.index + 1} of ${player.queue.length}`} · {player.queue[player.index]?.track.title}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={player.previous} disabled={player.index === 0}><SkipBack className="h-4 w-4 mr-1" />Previous</Button>
          <Button size="sm" disabled={player.loading} onClick={player.playing ? player.pause : player.resume}>
            {player.loading ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : player.playing ? <Pause className="h-4 w-4 mr-1" /> : <Play className="h-4 w-4 mr-1" />}
            {player.loading ? 'Loading track…' : player.playing ? 'Pause set' : player.finished ? 'Replay set' : 'Resume set'}
          </Button>
          <Button size="sm" variant="outline" onClick={player.next} disabled={player.index >= player.queue.length - 1}><SkipForward className="h-4 w-4 mr-1" />Next</Button>
          <Button size="sm" variant="outline" onClick={player.stop}><Square className="h-4 w-4 mr-1" />Stop set</Button>
        </div>
        <audio ref={player.audioRef} controls preload="none" aria-label="Workout set audio" className="w-full"
          onPlay={player.onPlay} onPause={player.onPause} onEnded={player.ended} onError={player.onError} />
        {player.error && <p role="alert" className="text-sm text-destructive">{player.error}</p>}
        <p className="text-xs text-muted-foreground">Plays in order and advances automatically. Changes to the set apply the next time you press Play set.</p>
      </section>
      <Card>
        <CardHeader>
          <CardTitle>Build a class set</CardTitle>
          <CardDescription>Fills warm-up, main and cooldown from approved tracks only, generated or uploaded, with no repeats.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="wm-set-class">Class type</Label>
              <Select value={classType} onValueChange={pickClass}>
                <SelectTrigger id="wm-set-class"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CLASS_PRESETS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Class length</Label>
              <div className="grid grid-cols-4 gap-2">
                {SET_MINUTES.map((m) => (
                  <Button key={m} type="button" variant={minutes === m ? 'default' : 'outline'} aria-pressed={minutes === m} onClick={() => setMinutes(m)}>
                    {m} min
                  </Button>
                ))}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={fill}><Wand2 className="h-4 w-4 mr-2" />Fill from approved tracks</Button>
            <span className="text-sm text-muted-foreground">{approved.length} approved track{approved.length === 1 ? '' : 's'} for this class</span>
          </div>

          {short.length > 0 && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Not enough approved tracks</AlertTitle>
              <AlertDescription>
                {short.map((s) => `${SEGMENT_LABELS[s]}: ${(missing![s] / 60).toFixed(1)} min missing`).join(' · ')}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {(items.length > 0 || setId) && (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center justify-between gap-2">
              <span>Set order</span>
              <span className="text-base font-normal text-muted-foreground">
                Total {formatDuration(total)} of {minutes}:00
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button onClick={() => player.play(items, playlistName)} disabled={items.length === 0}>
              <Play className="h-4 w-4 mr-2" />Play set
            </Button>
            {items.map((item, index) => (
              <div key={item.track.id} className="rounded-lg border border-border p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{index + 1}. {item.track.title}</p>
                    {player.queue[player.index]?.track.id === item.track.id && <Badge variant="outline">{player.playing ? 'Now playing' : 'Selected for playback'}</Badge>}
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      <Badge variant="outline">{SEGMENT_LABELS[item.segment]}</Badge>
                      <Badge variant="secondary">{item.track.measured_bpm ?? item.track.target_bpm ?? 'No'} BPM</Badge>
                      <Badge variant="secondary">{formatDuration(trackSeconds(item.track))}</Badge>
                    </div>
                  </div>
                  <div className="flex shrink-0">
                    <Button size="icon" variant="ghost" className="h-9 w-9" aria-label={`Play from track ${index + 1}`} onClick={() => player.play(items, playlistName, index)}><Play className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="h-9 w-9" title="Move up" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="h-9 w-9" title="Move down" disabled={index === items.length - 1} onClick={() => move(index, 1)}><ArrowDown className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="h-9 w-9" title="Remove" onClick={() => setItems((c) => c.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                </div>
                {unused.length > 0 && (
                  <Select value="" onValueChange={(id) => swap(index, id)}>
                    <SelectTrigger className="h-9" aria-label={`Swap track ${index + 1}`}><SelectValue placeholder="Swap for another approved track…" /></SelectTrigger>
                    <SelectContent>
                      {unused.map((t) => (
                        <SelectItem key={t.id} value={t.id}>{t.title} · {formatDuration(trackSeconds(t))}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            ))}
            {items.length === 0 && <p className="text-sm text-muted-foreground">This set has no tracks.</p>}

            {unused.length > 0 && (
              <Select value="" onValueChange={add}>
                <SelectTrigger aria-label="Add a track"><SelectValue placeholder="Add an approved track…" /></SelectTrigger>
                <SelectContent>
                  {unused.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{SEGMENT_LABELS[t.segment as Segment]} · {t.title} · {formatDuration(trackSeconds(t))}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-end border-t border-border pt-3">
              <div className="space-y-1 flex-1">
                <Label htmlFor="wm-set-name">Set name</Label>
                <Input id="wm-set-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={`${classLabel(classType)} ${minutes} min`} />
              </div>
              <Button onClick={() => save.mutate()} disabled={items.length === 0 || save.isPending}>
                {save.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                {setId ? 'Save changes' : 'Save set'}
              </Button>
              <Button variant="outline" disabled={items.length === 0} onClick={() => downloadCsv(name || `${classLabel(classType)} ${minutes} min`, items)}>
                <Download className="h-4 w-4 mr-2" />Export CSV
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Saved sets</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {sets.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : sets.isError ? (
            <p className="text-sm text-destructive">Could not load saved sets: {(sets.error as Error).message}</p>
          ) : sets.data!.length === 0 ? (
            <p className="text-sm text-muted-foreground">No saved sets yet.</p>
          ) : sets.data!.map((saved) => {
            const savedItems = itemsOf(saved);
            return (
              <div key={saved.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
                <div className="min-w-0">
                  <p className="font-medium break-words">{saved.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {classLabel(saved.class_type)} · {saved.target_minutes} min · {savedItems.length} tracks · {formatDuration(totalSeconds(savedItems))}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" disabled={!savedItems.length} onClick={() => { open(saved); player.play(savedItems, saved.name); }}><Play className="h-4 w-4 mr-1" />Play</Button>
                  <Button size="sm" variant="outline" onClick={() => open(saved)}>Open</Button>
                  <Button size="sm" variant="outline" onClick={() => downloadCsv(saved.name, savedItems)}>CSV</Button>
                  <Button size="icon" variant="ghost" className="h-9 w-9" title="Delete set" onClick={() => removeSet.mutate(saved.id)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
