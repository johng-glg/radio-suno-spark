import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Loader2, Plus, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { TRACKS_KEY, useUpdateSettings, useWorkoutUsage } from '@/hooks/useWorkout';
import { useToast } from '@/hooks/use-toast';
import {
  CLASS_PRESETS, DEFAULT_LENGTH_SECONDS, DEFAULT_QUANTITY, MAX_BATCH_TRACKS,
  classLabel, defaultBpmRange, getPreset,
} from '@/lib/workout/presets';
import { buildDrafts, styleWarning, totalMinutes, type DraftTrack } from '@/lib/workout/prompts';
import { checkBatch, estimateCredits } from '@/lib/workout/usage';
import { SEGMENTS, SEGMENT_LABELS, type Segment, type VocalMode, type WorkoutTrack } from '@/lib/workout/types';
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

const first = CLASS_PRESETS[0];

export default function BatchForm({ configured, tracks }: { configured: boolean; tracks: WorkoutTrack[] }) {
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
  const usage = useWorkoutUsage(tracks, configured);
  const saveSettings = useUpdateSettings();
  // what is being typed in the rate box; null means "show the saved or default rate"
  const [rateDraft, setRateDraft] = useState<string | null>(null);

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
  const rate = Number(rateDraft) > 0 ? Number(rateDraft) : usage.rate;
  const credits = estimateCredits(minutes, rate);
  const balance = usage.subscription;
  const balanceUnread = configured && !balance.isFetching && usage.remainingCredits == null;
  const { blocked, overMonthBy } = checkBatch({
    minutes, credits, remainingCredits: usage.remainingCredits, monthMinutes: usage.monthMinutes, monthLimit: usage.monthLimit,
  });
  const saveRate = (value: number | null) =>
    saveSettings.mutate({ credits_per_minute: value }, {
      onSuccess: () => setRateDraft(null),
      onError: (error) => toast({ title: 'Could not save the rate', description: (error as Error).message, variant: 'destructive' }),
    });
  const openConfirm = () => { balance.refetch(); setConfirmOpen(true); };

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
                  <p className="text-xs text-muted-foreground">Estimated credits</p>
                  <p className="text-lg font-semibold">{credits.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Credits left</p>
                  <p className="text-lg font-semibold">
                    {usage.remainingCredits != null ? usage.remainingCredits.toLocaleString() : balance.isFetching ? '…' : 'unknown'}
                  </p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wm-rate" className="text-xs text-muted-foreground">Credits per minute</Label>
                  <Input id="wm-rate" type="number" inputMode="numeric" step="1" min={1} className="w-28 h-9"
                    value={rateDraft ?? String(usage.rate)}
                    onChange={(e) => setRateDraft(e.target.value)}
                    onBlur={() => {
                      const value = Number(rateDraft);
                      if (rateDraft == null) return;
                      if (value > 0 && value !== usage.rate) saveRate(value); else setRateDraft(null);
                    }} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {usage.rateIsCustom
                  ? <>Using your rate. <button type="button" className="underline" onClick={() => saveRate(null)}>Reset to {usage.defaultRate.toLocaleString()}</button></>
                  : usage.realSamples >= 3
                    ? `Rate is the average real cost of ${usage.realSamples} generated tracks.`
                    : 'Rate is from the first three tracks (16,704 credits for 10.5 minutes). It switches to the average real cost once ElevenLabs has reported it for 3 tracks.'}
              </p>
              {blocked && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>
                    Not enough credits: this batch needs about {credits.toLocaleString()} and the account has {usage.remainingCredits!.toLocaleString()} left. Generate is off — lower the quantity or song length, or save as drafts.
                  </AlertDescription>
                </Alert>
              )}
              {balanceUnread && (
                <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription>The credit balance could not be read, so this batch is not checked against it. You can still generate.</AlertDescription></Alert>
              )}
              {overMonthBy > 0 && (
                <Alert>
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription>
                    This batch would bring the month to {(usage.monthMinutes + minutes).toFixed(1)} minutes, {overMonthBy.toFixed(1)} over your {usage.monthLimit}-minute limit. You can still generate.
                  </AlertDescription>
                </Alert>
              )}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button onClick={openConfirm} disabled={!configured || blocked || create.isPending || drafts.some((d) => !d.prompt.trim())}>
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
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>Total music: <strong className="text-foreground">{minutes.toFixed(1)} minutes</strong></p>
                <p>Estimated credits: <strong className="text-foreground">{credits.toLocaleString()}</strong> (at {rate.toLocaleString()} per minute)</p>
                <p>
                  Credits remaining:{' '}
                  <strong className="text-foreground">
                    {balance.isFetching ? 'checking…' : usage.remainingCredits != null ? usage.remainingCredits.toLocaleString() : 'could not be read'}
                  </strong>
                </p>
                {!balance.isFetching && blocked && (
                  <p className="text-destructive">The estimate is more than the credits remaining, so this batch cannot be generated.</p>
                )}
                {balanceUnread && <p>The balance could not be read from ElevenLabs. You can still generate, without that check.</p>}
                {overMonthBy > 0 && (
                  <p>This passes your {usage.monthLimit}-minute monthly limit by {overMonthBy.toFixed(1)} minutes.</p>
                )}
                <p>This is an estimate — ElevenLabs charges your account for each track it makes.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not yet</AlertDialogCancel>
            <AlertDialogAction disabled={blocked || balance.isFetching} onClick={() => create.mutate('queued')}>Confirm and generate</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
