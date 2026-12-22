import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Loader2, Plus, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { TRACKS_KEY } from '@/hooks/useWorkout';
import { useToast } from '@/hooks/use-toast';
import {
  CLASS_PRESETS, DEFAULT_COST_PER_MINUTE, DEFAULT_LENGTH_SECONDS, DEFAULT_QUANTITY, MAX_BATCH_TRACKS,
  classLabel, defaultBpmRange, getPreset,
} from '@/lib/workout/presets';
import { buildDrafts, estimateCost, styleWarning, totalMinutes, type DraftTrack } from '@/lib/workout/prompts';
import { SEGMENTS, SEGMENT_LABELS, type Segment, type VocalMode } from '@/lib/workout/types';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

const RATE_KEY = 'workout:cost-per-minute';
const first = CLASS_PRESETS[0];

export default function BatchForm({ configured }: { configured: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [classType, setClassType] = useState(first.id);
  const [segment, setSegment] = useState<Segment>('main');
  const [bpmMin, setBpmMin] = useState(first.bpmMin);
  const [bpmMax, setBpmMax] = useState(first.bpmMax);
  const [genreOptions, setGenreOptions] = useState<string[]>(first.genres);
  const [genres, setGenres] = useState<string[]>(first.genres);
  const [customGenre, setCustomGenre] = useState('');
  const [vocalMode, setVocalMode] = useState<VocalMode>('instrumental');
  const [lengthSeconds, setLengthSeconds] = useState(DEFAULT_LENGTH_SECONDS);
  const [quantity, setQuantity] = useState(DEFAULT_QUANTITY);
  const [extra, setExtra] = useState('');
  const [drafts, setDrafts] = useState<DraftTrack[] | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [rate, setRate] = useState(() => {
    const saved = Number(localStorage.getItem(RATE_KEY));
    return saved > 0 ? saved : DEFAULT_COST_PER_MINUTE;
  });

  // drafts describe the settings they were built from — any change needs a fresh preview
  useEffect(() => { setDrafts(null); }, [classType, segment, bpmMin, bpmMax, genres, vocalMode, lengthSeconds, quantity, extra]);

  const pickClass = (id: string) => {
    setClassType(id);
    const preset = getPreset(id);
    const range = defaultBpmRange(id, segment);
    setBpmMin(range.bpmMin);
    setBpmMax(range.bpmMax);
    if (preset) { setGenreOptions(preset.genres); setGenres(preset.genres); }
  };

  const pickSegment = (value: Segment) => {
    setSegment(value);
    const range = defaultBpmRange(classType, value);
    setBpmMin(range.bpmMin);
    setBpmMax(range.bpmMax);
  };

  const toggleGenre = (genre: string) =>
    setGenres((current) => (current.includes(genre) ? current.filter((g) => g !== genre) : [...current, genre]));

  const addCustomGenre = () => {
    const genre = customGenre.trim().toLowerCase();
    if (!genre) return;
    if (!genreOptions.includes(genre)) setGenreOptions((o) => [...o, genre]);
    if (!genres.includes(genre)) setGenres((g) => [...g, genre]);
    setCustomGenre('');
  };

  const problems = useMemo(() => {
    const list: string[] = [];
    if (!(bpmMin >= 30 && bpmMax <= 240)) list.push('BPM must be between 30 and 240.');
    if (bpmMin > bpmMax) list.push('BPM min cannot be higher than BPM max.');
    if (genres.length === 0) list.push('Pick at least one genre.');
    if (!(lengthSeconds >= 10 && lengthSeconds <= 600)) list.push('Song length must be 10–600 seconds.');
    if (!(quantity >= 1 && quantity <= MAX_BATCH_TRACKS)) list.push(`Quantity must be 1–${MAX_BATCH_TRACKS}.`);
    return list;
  }, [bpmMin, bpmMax, genres, lengthSeconds, quantity]);

  const warnings = useMemo(() => {
    const texts = [extra, ...genres, ...(drafts ?? []).map((d) => d.prompt)];
    return Array.from(new Set(texts.map(styleWarning).filter(Boolean) as string[]));
  }, [extra, genres, drafts]);

  const preview = () =>
    setDrafts(buildDrafts({ classType, segment, bpmMin, bpmMax, genres, vocalMode, lengthSeconds, quantity, extraDirection: extra }));

  const minutes = drafts ? totalMinutes(drafts) : (quantity * lengthSeconds) / 60;
  const cost = estimateCost(minutes, rate);

  const create = useMutation({
    mutationFn: async (status: 'queued' | 'draft') => {
      if (!drafts?.length) throw new Error('Preview the prompts first');
      const { data: batch, error } = await supabase.from('workout_batches').insert({
        name: name.trim() || `${classLabel(classType)} ${SEGMENT_LABELS[segment].toLowerCase()} — ${new Date().toLocaleDateString()}`,
        class_type: classType,
        segment,
        bpm_min: bpmMin,
        bpm_max: bpmMax,
        genres,
        vocal_mode: vocalMode,
        length_seconds: lengthSeconds,
        quantity: drafts.length,
        extra_direction: extra.trim() || null,
      }).select().single();
      if (error) throw error;
      const { error: trackError } = await supabase.from('workout_tracks')
        .insert(drafts.map((d) => ({ ...d, batch_id: batch.id, status })));
      if (trackError) {
        await supabase.from('workout_batches').delete().eq('id', batch.id);
        throw trackError;
      }
      return { status, count: drafts.length };
    },
    onSuccess: ({ status, count }) => {
      qc.invalidateQueries({ queryKey: TRACKS_KEY });
      setDrafts(null);
      setName('');
      toast({
        title: status === 'queued' ? `${count} track${count === 1 ? '' : 's'} queued` : `${count} draft${count === 1 ? '' : 's'} saved`,
        description: status === 'queued' ? 'Keep this page open while they generate.' : 'Queue them from the library when you are ready.',
      });
    },
    onError: (error: Error) => toast({ title: 'Could not create the batch', description: error.message, variant: 'destructive' }),
  });

  const num = (setter: (n: number) => void) => (e: React.ChangeEvent<HTMLInputElement>) => setter(Number(e.target.value));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>New batch</CardTitle>
          <CardDescription>Choosing a class type fills in its tempo range and genres. Up to {MAX_BATCH_TRACKS} tracks per batch.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="wm-class">Class type</Label>
              <Select value={classType} onValueChange={pickClass}>
                <SelectTrigger id="wm-class"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CLASS_PRESETS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.label} · {p.bpmMin}–{p.bpmMax} BPM · {p.classMinutes} min</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="wm-segment">Segment</Label>
              <Select value={segment} onValueChange={(v) => pickSegment(v as Segment)}>
                <SelectTrigger id="wm-segment"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SEGMENTS.map((s) => <SelectItem key={s} value={s}>{SEGMENT_LABELS[s]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="wm-bpm-min">BPM min</Label>
              <Input id="wm-bpm-min" type="number" inputMode="numeric" min={30} max={240} value={bpmMin || ''} onChange={num(setBpmMin)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wm-bpm-max">BPM max</Label>
              <Input id="wm-bpm-max" type="number" inputMode="numeric" min={30} max={240} value={bpmMax || ''} onChange={num(setBpmMax)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wm-length">Song length (sec)</Label>
              <Input id="wm-length" type="number" inputMode="numeric" min={10} max={600} value={lengthSeconds || ''} onChange={num(setLengthSeconds)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wm-quantity">Quantity</Label>
              <Input id="wm-quantity" type="number" inputMode="numeric" min={1} max={MAX_BATCH_TRACKS} value={quantity || ''} onChange={num(setQuantity)} />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Genres</Label>
            <div className="flex flex-wrap gap-2">
              {genreOptions.map((genre) => (
                <button key={genre} type="button" onClick={() => toggleGenre(genre)} aria-pressed={genres.includes(genre)}>
                  <Badge variant={genres.includes(genre) ? 'default' : 'outline'} className="cursor-pointer py-1">{genre}</Badge>
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                aria-label="Custom genre" placeholder="Add a custom genre" value={customGenre}
                onChange={(e) => setCustomGenre(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomGenre(); } }}
              />
              <Button type="button" variant="outline" onClick={addCustomGenre} className="shrink-0"><Plus className="h-4 w-4 mr-1" />Add</Button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="wm-vocals">Vocals</Label>
              <Select value={vocalMode} onValueChange={(v) => setVocalMode(v as VocalMode)}>
                <SelectTrigger id="wm-vocals"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="instrumental">Instrumental</SelectItem>
                  <SelectItem value="vocals">Vocals (sung lyrics)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="wm-name">Batch name (optional)</Label>
              <Input id="wm-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={`${classLabel(classType)} ${SEGMENT_LABELS[segment].toLowerCase()}`} />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="wm-extra">Extra direction (optional)</Label>
            <Textarea id="wm-extra" rows={2} value={extra} onChange={(e) => setExtra(e.target.value)}
              placeholder="e.g. big hand claps on the chorus, bright and sunny" />
            <p className="text-xs text-muted-foreground">Describe the sound. Don't name real artists, songs or labels.</p>
          </div>

          {problems.length > 0 && (
            <Alert variant="destructive"><AlertDescription>{problems.join(' ')}</AlertDescription></Alert>
          )}
          {warnings.map((w) => (
            <Alert key={w}><AlertTriangle className="h-4 w-4" /><AlertDescription>{w}</AlertDescription></Alert>
          ))}

          <Button onClick={preview} disabled={problems.length > 0} variant={drafts ? 'outline' : 'default'} className="w-full sm:w-auto">
            <Sparkles className="h-4 w-4 mr-2" />
            {drafts ? 'Rebuild prompts' : 'Preview prompts'}
          </Button>
        </CardContent>
      </Card>

      {drafts && (
        <Card>
          <CardHeader>
            <CardTitle>Draft prompts</CardTitle>
            <CardDescription>Edit any prompt before confirming. Nothing is generated until you confirm.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {drafts.map((draft, i) => (
              <div key={i} className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{i + 1}.</span>
                  <Badge variant="secondary">{draft.genre}</Badge>
                  <Badge variant="outline">{draft.target_bpm} BPM</Badge>
                </div>
                <Textarea
                  aria-label={`Prompt ${i + 1}`} rows={4} value={draft.prompt}
                  onChange={(e) => setDrafts((current) => current!.map((d, idx) => (idx === i ? { ...d, prompt: e.target.value } : d)))}
                />
              </div>
            ))}

            <div className="rounded-lg border border-border p-4 space-y-3">
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <p className="text-xs text-muted-foreground">Total music</p>
                  <p className="text-lg font-semibold">{minutes.toFixed(1)} min</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Estimated cost</p>
                  <p className="text-lg font-semibold">${cost.toFixed(2)}</p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wm-rate" className="text-xs text-muted-foreground">$ per minute</Label>
                  <Input id="wm-rate" type="number" inputMode="decimal" step="0.01" min={0} className="w-24 h-9" value={rate}
                    onChange={(e) => { const v = Number(e.target.value); setRate(v); if (v > 0) localStorage.setItem(RATE_KEY, String(v)); }} />
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button onClick={() => setConfirmOpen(true)} disabled={!configured || create.isPending || drafts.some((d) => !d.prompt.trim())}>
                  {create.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Generate {drafts.length} track{drafts.length === 1 ? '' : 's'}
                </Button>
                <Button variant="outline" onClick={() => create.mutate('draft')} disabled={create.isPending || drafts.some((d) => !d.prompt.trim())}>
                  Save as drafts
                </Button>
              </div>
              {!configured && <p className="text-xs text-destructive">ElevenLabs key not configured — Generate is off. You can still save drafts.</p>}
            </div>
          </CardContent>
        </Card>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Generate {drafts?.length ?? 0} track{drafts?.length === 1 ? '' : 's'}?</AlertDialogTitle>
            <AlertDialogDescription>
              {minutes.toFixed(1)} minutes of music, about ${cost.toFixed(2)} at ${rate.toFixed(2)} per minute. This is an estimate — ElevenLabs bills your account for each track it makes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not yet</AlertDialogCancel>
            <AlertDialogAction onClick={() => create.mutate('queued')}>Confirm and generate</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
