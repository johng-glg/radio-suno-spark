import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw, Upload, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { TRACKS_KEY, WORKOUT_BUCKET, uploadWorkoutFile } from '@/hooks/useWorkout';
import { useToast } from '@/hooks/use-toast';
import { analyzeAudioRaw, resolveBpm, type TempoEstimate } from '@/lib/workout/bpm';
import { CLASS_PRESETS } from '@/lib/workout/presets';
import { formatDuration } from '@/lib/workout/setBuilder';
import { SEGMENTS, SEGMENT_LABELS, type Segment, type VocalMode, type WorkoutTrack } from '@/lib/workout/types';
import {
  MAX_UPLOAD_BYTES, RIGHTS_STATEMENT, SUNO_PLANS, UPLOAD_CONCURRENCY, UPLOAD_EXTENSIONS, UPLOAD_FOLDER,
  buildUploadRow, checkFile, contentTypeFor, fileExtension, findDuplicates, guessFromFileName, runPool, sha256Hex,
  titleFromFileName, uploadProblems, type UploadDetails,
} from '@/lib/workout/upload';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import ClassTagPicker from './ClassTagPicker';

type Stage = 'idle' | 'uploading' | 'saving' | 'done' | 'failed';

interface UploadItem {
  id: string;
  file: File;
  rejected: string | null;
  /** read once, one file at a time: content fingerprint, length and tempo */
  prep: 'waiting' | 'checking' | 'done';
  hash: string | null;
  durationSeconds: number | null;
  /** undefined = the audio could not be read in the browser */
  tempo: TempoEstimate | null | undefined;
  selected: boolean;
  keepDuplicate: boolean;
  stage: Stage;
  progress: number;
  error: string | null;
  details: UploadDetails;
}

const KEEP = 'keep';
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const locked = (item: UploadItem) => item.stage === 'uploading' || item.stage === 'saving' || item.stage === 'done';

export default function UploadTab({ tracks }: { tracks: WorkoutTrack[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [items, setItems] = useState<UploadItem[]>([]);
  const itemsRef = useRef<UploadItem[]>([]);
  itemsRef.current = items;
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const preparing = useRef(false);

  const [bulk, setBulk] = useState({ classType: KEEP, segment: KEEP, vocalMode: KEEP, plan: KEEP, planOther: '', genre: '', extraClasses: [] as string[] });

  const knownGenres = useMemo(
    () => Array.from(new Set([...CLASS_PRESETS.flatMap((p) => p.genres), ...tracks.map((t) => t.genre)])),
    [tracks],
  );

  const change = (id: string, patch: Partial<UploadItem>) =>
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  const edit = (id: string, patch: Partial<UploadDetails>) =>
    setItems((current) => current.map((item) => (item.id === id ? { ...item, details: { ...item.details, ...patch } } : item)));

  const addFiles = (files: FileList | File[]) => {
    const added: UploadItem[] = Array.from(files).map((file) => {
      const guess = guessFromFileName(file.name, knownGenres);
      const rejected = checkFile(file);
      return {
        id: crypto.randomUUID(), file, rejected, prep: rejected ? 'done' : 'waiting', hash: null, durationSeconds: null, tempo: undefined,
        selected: false, keepDuplicate: false, stage: 'idle', progress: 0, error: null,
        details: {
          title: titleFromFileName(file.name), classType: CLASS_PRESETS[0].id, extraClasses: [], segment: 'main', genre: guess.genre ?? '',
          vocalMode: 'vocals', targetBpm: guess.bpm != null ? String(guess.bpm) : '', sunoLink: '', notes: '', plan: '', planOther: '',
          model: '', downloadedOn: today(),
        },
      };
    });
    if (added.length > 0) setItems((current) => [...current, ...added]);
  };

  // Read files one at a time so a phone never holds more than one decoded song in memory.
  useEffect(() => {
    if (preparing.current) return;
    const next = items.find((item) => item.prep === 'waiting');
    if (!next) return;
    preparing.current = true;
    change(next.id, { prep: 'checking' });
    (async () => {
      let hash: string | null = null;
      let durationSeconds: number | null = null;
      let tempo: TempoEstimate | null | undefined;
      try {
        const data = await next.file.arrayBuffer();
        hash = await sha256Hex(data);
        const analysed = await analyzeAudioRaw(data); // consumes the buffer
        durationSeconds = analysed.durationSeconds;
        tempo = analysed.tempo;
      } catch (error) {
        console.warn('Could not read audio for', next.file.name, error);
      }
      preparing.current = false;
      change(next.id, { prep: 'done', hash, durationSeconds, tempo });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const duplicates = useMemo(
    () => findDuplicates(items.filter((i) => !i.rejected && i.stage !== 'done').map((i) => ({ id: i.id, hash: i.hash, name: i.file.name })), tracks),
    [items, tracks],
  );

  const skipped = (item: UploadItem) => Boolean(duplicates[item.id]) && !item.keepDuplicate;
  const pending = items.filter((i) => !i.rejected && !skipped(i) && (i.stage === 'idle' || i.stage === 'failed'));
  const checking = items.filter((i) => i.prep !== 'done').length;
  const incomplete = pending.filter((i) => uploadProblems(i.details).length > 0);
  const failed = items.filter((i) => i.stage === 'failed');
  const done = items.filter((i) => i.stage === 'done');
  const selected = items.filter((i) => i.selected && !locked(i) && !i.rejected);
  const editable = items.filter((i) => !i.rejected && !locked(i));

  const uploadOne = async (id: string) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item) return;
    const path = `${UPLOAD_FOLDER}/${item.id}.${fileExtension(item.file.name)}`;
    change(id, { stage: 'uploading', progress: 0, error: null });
    try {
      try {
        await uploadWorkoutFile(path, item.file, contentTypeFor(item.file.name), (fraction) => change(id, { progress: fraction }));
      } catch (error) {
        // the file may have landed even though the reply was lost: clear it so a retry starts clean
        await supabase.storage.from(WORKOUT_BUCKET).remove([path]).catch(() => undefined);
        throw error;
      }
      // the library row is created only once its file is stored
      change(id, { stage: 'saving', progress: 1 });
      const latest = itemsRef.current.find((i) => i.id === id) ?? item;
      const row = buildUploadRow(latest.details, {
        path, fileName: item.file.name, hash: latest.hash, durationSeconds: latest.durationSeconds, tempo: latest.tempo,
      });
      const { error } = await supabase.from('workout_tracks').insert(row);
      if (error) {
        const { error: cleanup } = await supabase.storage.from(WORKOUT_BUCKET).remove([path]);
        throw new Error(`The file uploaded but could not be added to the library: ${error.message}${cleanup ? ' Its file could not be removed either.' : ' Its file was removed.'}`);
      }
      change(id, { stage: 'done', selected: false });
    } catch (error) {
      change(id, { stage: 'failed', error: error instanceof Error ? error.message : 'Upload failed' });
    }
  };

  const run = async (ids: string[]) => {
    if (ids.length === 0 || running) return;
    setRunning(true);
    await runPool(ids, UPLOAD_CONCURRENCY, uploadOne);
    setRunning(false);
    await qc.invalidateQueries({ queryKey: TRACKS_KEY });
    const after = itemsRef.current.filter((i) => ids.includes(i.id));
    const ok = after.filter((i) => i.stage === 'done').length;
    const bad = after.length - ok;
    toast({
      title: `${ok} song${ok === 1 ? '' : 's'} added to the library${bad ? `, ${bad} failed` : ''}`,
      description: bad ? 'Failed songs stay in the list with a Retry button.' : 'They are waiting for review in the Library tab.',
      variant: bad ? 'destructive' : 'default',
    });
  };

  const applyBulk = (onlySelected: boolean) => {
    const ids = new Set((onlySelected ? selected : editable).map((i) => i.id));
    setItems((current) => current.map((item) => {
      if (!ids.has(item.id)) return item;
      const d = { ...item.details };
      if (bulk.classType !== KEEP) d.classType = bulk.classType;
      if (bulk.segment !== KEEP) d.segment = bulk.segment as Segment;
      if (bulk.vocalMode !== KEEP) d.vocalMode = bulk.vocalMode as VocalMode;
      if (bulk.genre.trim()) d.genre = bulk.genre.trim();
      if (bulk.plan !== KEEP) { d.plan = bulk.plan; d.planOther = bulk.plan === 'other' ? bulk.planOther : ''; }
      if (bulk.extraClasses.length > 0) d.extraClasses = bulk.extraClasses;
      d.extraClasses = d.extraClasses.filter((c) => c !== d.classType);
      return { ...item, details: d };
    }));
  };
  const bulkEmpty = bulk.classType === KEEP && bulk.segment === KEEP && bulk.vocalMode === KEEP && bulk.plan === KEEP
    && !bulk.genre.trim() && bulk.extraClasses.length === 0;

  const canUpload = pending.length > 0 && confirmed && !running && checking === 0 && incomplete.length === 0;
  const allSelected = editable.length > 0 && editable.every((i) => i.selected);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Upload songs</CardTitle>
          <CardDescription>
            Add songs you downloaded from Suno. They stay private to Workout Music and go to the Library for review. Nothing here reaches the radio.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            data-testid="upload-dropzone"
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
            className={`rounded-lg border-2 border-dashed p-6 text-center transition-colors ${dragging ? 'border-primary bg-primary/5' : 'border-border'}`}
          >
            <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
            <p className="font-medium">Drop songs here</p>
            <p className="text-sm text-muted-foreground mb-3">
              MP3, WAV or M4A, up to {MAX_UPLOAD_BYTES / 1024 / 1024} MB each. Add as many as you like at once.
            </p>
            <Button type="button" variant="outline" onClick={() => input.current?.click()}>Choose files</Button>
            <input
              ref={input} type="file" multiple className="sr-only" aria-label="Choose songs to upload"
              accept={[...UPLOAD_EXTENSIONS.map((e) => `.${e}`), 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/x-m4a'].join(',')}
              onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
            />
          </div>
        </CardContent>
      </Card>

      {editable.length > 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Fill in many at once</CardTitle>
            <CardDescription>Choose what to set, then apply it to every song or only the ticked ones. Anything left on "No change" is kept.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <div className="space-y-1">
                <Label htmlFor="wm-bulk-class" className="text-xs text-muted-foreground">Class</Label>
                <Select value={bulk.classType} onValueChange={(v) => setBulk((b) => ({ ...b, classType: v }))}>
                  <SelectTrigger id="wm-bulk-class" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={KEEP}>No change</SelectItem>
                    {CLASS_PRESETS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="wm-bulk-segment" className="text-xs text-muted-foreground">Segment</Label>
                <Select value={bulk.segment} onValueChange={(v) => setBulk((b) => ({ ...b, segment: v }))}>
                  <SelectTrigger id="wm-bulk-segment" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={KEEP}>No change</SelectItem>
                    {SEGMENTS.map((s) => <SelectItem key={s} value={s}>{SEGMENT_LABELS[s]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="wm-bulk-genre" className="text-xs text-muted-foreground">Genre</Label>
                <Input id="wm-bulk-genre" className="h-9" placeholder="No change" value={bulk.genre} onChange={(e) => setBulk((b) => ({ ...b, genre: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="wm-bulk-vocals" className="text-xs text-muted-foreground">Vocals</Label>
                <Select value={bulk.vocalMode} onValueChange={(v) => setBulk((b) => ({ ...b, vocalMode: v }))}>
                  <SelectTrigger id="wm-bulk-vocals" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={KEEP}>No change</SelectItem>
                    <SelectItem value="vocals">Vocals</SelectItem>
                    <SelectItem value="instrumental">Instrumental</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="wm-bulk-plan" className="text-xs text-muted-foreground">Suno plan</Label>
                <Select value={bulk.plan} onValueChange={(v) => setBulk((b) => ({ ...b, plan: v }))}>
                  <SelectTrigger id="wm-bulk-plan" className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={KEEP}>No change</SelectItem>
                    {SUNO_PLANS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
                {bulk.plan === 'other' && (
                  <Input aria-label="Other Suno plan for all" className="h-9" placeholder="Plan name" maxLength={60}
                    value={bulk.planOther} onChange={(e) => setBulk((b) => ({ ...b, planOther: e.target.value }))} />
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Also suits these classes</p>
              <ClassTagPicker primary="" value={bulk.extraClasses} onChange={(next) => setBulk((b) => ({ ...b, extraClasses: next }))} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={bulkEmpty} onClick={() => applyBulk(false)}>Apply to all ({editable.length})</Button>
              <Button size="sm" variant="outline" disabled={bulkEmpty || selected.length === 0} onClick={() => applyBulk(true)}>
                Apply to selected ({selected.length})
              </Button>
              <label className="flex items-center gap-2 text-sm ml-auto">
                <Checkbox checked={allSelected}
                  onCheckedChange={(v) => setItems((current) => current.map((i) => (i.rejected || locked(i) ? i : { ...i, selected: v === true })))} />
                Select all
              </label>
            </div>
          </CardContent>
        </Card>
      )}

      {items.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>
              {items.length} file{items.length === 1 ? '' : 's'}
              {checking > 0 ? ` · checking ${checking}, one at a time…` : ''}
              {done.length > 0 ? ` · ${done.length} in the library` : ''}
            </span>
            <div className="flex gap-2">
              {done.length > 0 && !running && (
                <Button variant="ghost" size="sm" onClick={() => setItems((c) => c.filter((i) => i.stage !== 'done'))}>Clear finished</Button>
              )}
              {!running && <Button variant="ghost" size="sm" onClick={() => setItems((c) => c.filter((i) => i.stage === 'done'))}>Remove all not uploaded</Button>}
            </div>
          </div>

          {items.map((item) => {
            const d = item.details;
            const duplicate = duplicates[item.id];
            const isLocked = locked(item);
            const problems = item.rejected || skipped(item) ? [] : uploadProblems(d);
            const estimate = item.prep === 'done' && item.tempo !== undefined
              ? resolveBpm(item.tempo, d.targetBpm.trim() ? Number(d.targetBpm) : null) : null;
            return (
              <div key={item.id} data-testid="upload-row" className="rounded-lg border border-border bg-card p-3 space-y-3">
                <div className="flex items-start gap-2">
                  {!item.rejected && !isLocked && (
                    <Checkbox className="mt-1" aria-label={`Select ${item.file.name}`} checked={item.selected}
                      onCheckedChange={(v) => change(item.id, { selected: v === true })} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium break-all">{item.file.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {mb(item.file.size)}
                      {item.durationSeconds != null ? ` · ${formatDuration(item.durationSeconds)}` : ''}
                      {item.prep !== 'done' ? (item.prep === 'checking' ? ' · checking…' : ' · waiting to be checked') : ''}
                      {estimate ? ` · ${estimate.source === 'estimated' ? `about ${estimate.bpm} BPM (estimated)`
                        : estimate.source === 'low_confidence' ? 'BPM: low confidence, please tap in the Library' : 'no clear beat found'}` : ''}
                      {item.prep === 'done' && !item.rejected && item.tempo === undefined ? ' · could not read the audio here; BPM will be tried again in the Library' : ''}
                    </p>
                  </div>
                  {item.stage === 'done' && <Badge className="shrink-0 flex items-center gap-1"><CheckCircle2 className="h-3 w-3" />In library</Badge>}
                  {item.stage === 'failed' && <Badge variant="destructive" className="shrink-0">Failed</Badge>}
                  {(item.stage === 'uploading' || item.stage === 'saving') && (
                    <Badge variant="secondary" className="shrink-0 flex items-center gap-1">
                      <Loader2 className="h-3 w-3 animate-spin" />{item.stage === 'saving' ? 'Saving' : `${Math.round(item.progress * 100)}%`}
                    </Badge>
                  )}
                  {!isLocked && (
                    <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Remove ${item.file.name}`}
                      onClick={() => setItems((c) => c.filter((i) => i.id !== item.id))}><X className="h-4 w-4" /></Button>
                  )}
                </div>

                {item.rejected ? (
                  <p className="text-sm text-destructive">{item.rejected}</p>
                ) : (
                  <>
                    {duplicate && item.stage !== 'done' && (
                      <div className="rounded-md border border-amber-500/50 bg-amber-500/10 p-2 text-sm space-y-1.5">
                        <p className="flex items-start gap-1.5"><AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />Likely duplicate. {duplicate} It will be skipped.</p>
                        <label className="flex items-center gap-2">
                          <Checkbox checked={item.keepDuplicate} disabled={isLocked} onCheckedChange={(v) => change(item.id, { keepDuplicate: v === true })} />
                          Upload it anyway
                        </label>
                      </div>
                    )}

                    {(item.stage === 'uploading' || item.stage === 'saving') && (
                      <Progress value={Math.round(item.progress * 100)} aria-label={`Upload progress for ${item.file.name}`} className="h-2" />
                    )}
                    {item.stage === 'failed' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm text-destructive break-words flex-1 min-w-0">{item.error}</p>
                        <Button size="sm" variant="outline" disabled={running || !confirmed || problems.length > 0} onClick={() => run([item.id])}>
                          <RotateCcw className="h-4 w-4 mr-1" />Retry
                        </Button>
                      </div>
                    )}

                    {item.stage !== 'done' && !(skipped(item)) && (
                      <fieldset disabled={isLocked} className="space-y-3">
                        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                          <div className="space-y-1 col-span-2">
                            <Label htmlFor={`t-${item.id}`} className="text-xs text-muted-foreground">Title</Label>
                            <Input id={`t-${item.id}`} className="h-9" maxLength={200} value={d.title} onChange={(e) => edit(item.id, { title: e.target.value })} />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`c-${item.id}`} className="text-xs text-muted-foreground">Class</Label>
                            <Select value={d.classType} disabled={isLocked}
                              onValueChange={(v) => edit(item.id, { classType: v, extraClasses: d.extraClasses.filter((c) => c !== v) })}>
                              <SelectTrigger id={`c-${item.id}`} className="h-9"><SelectValue /></SelectTrigger>
                              <SelectContent>{CLASS_PRESETS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`s-${item.id}`} className="text-xs text-muted-foreground">Segment</Label>
                            <Select value={d.segment} disabled={isLocked} onValueChange={(v) => edit(item.id, { segment: v as Segment })}>
                              <SelectTrigger id={`s-${item.id}`} className="h-9"><SelectValue /></SelectTrigger>
                              <SelectContent>{SEGMENTS.map((s) => <SelectItem key={s} value={s}>{SEGMENT_LABELS[s]}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`g-${item.id}`} className="text-xs text-muted-foreground">Genre</Label>
                            <Input id={`g-${item.id}`} className="h-9" maxLength={60} placeholder="e.g. country rock" value={d.genre}
                              onChange={(e) => edit(item.id, { genre: e.target.value })} />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`v-${item.id}`} className="text-xs text-muted-foreground">Vocals</Label>
                            <Select value={d.vocalMode} disabled={isLocked} onValueChange={(v) => edit(item.id, { vocalMode: v as VocalMode })}>
                              <SelectTrigger id={`v-${item.id}`} className="h-9"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="vocals">Vocals</SelectItem>
                                <SelectItem value="instrumental">Instrumental</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`p-${item.id}`} className="text-xs text-muted-foreground">Suno plan</Label>
                            <Select value={d.plan || undefined} disabled={isLocked} onValueChange={(v) => edit(item.id, { plan: v })}>
                              <SelectTrigger id={`p-${item.id}`} className="h-9"><SelectValue placeholder="Choose…" /></SelectTrigger>
                              <SelectContent>
                                {SUNO_PLANS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                                <SelectItem value="other">Other</SelectItem>
                              </SelectContent>
                            </Select>
                            {d.plan === 'other' && (
                              <Input aria-label="Other Suno plan" className="h-9" placeholder="Plan name" maxLength={60} value={d.planOther}
                                onChange={(e) => edit(item.id, { planOther: e.target.value })} />
                            )}
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`b-${item.id}`} className="text-xs text-muted-foreground">Target BPM (optional)</Label>
                            <Input id={`b-${item.id}`} className="h-9" type="number" inputMode="numeric" min={30} max={240} value={d.targetBpm}
                              onChange={(e) => edit(item.id, { targetBpm: e.target.value })} />
                          </div>
                        </div>
                        <details className="text-sm">
                          <summary className="cursor-pointer text-muted-foreground">Suno link, model, download date, notes, other classes</summary>
                          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                            <div className="space-y-1 col-span-2">
                              <Label htmlFor={`l-${item.id}`} className="text-xs text-muted-foreground">Suno song link (optional)</Label>
                              <Input id={`l-${item.id}`} className="h-9" type="url" inputMode="url" placeholder="https://suno.com/song/…" maxLength={500}
                                value={d.sunoLink} onChange={(e) => edit(item.id, { sunoLink: e.target.value })} />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`m-${item.id}`} className="text-xs text-muted-foreground">Model, if known</Label>
                              <Input id={`m-${item.id}`} className="h-9" placeholder="e.g. v4.5" maxLength={60} value={d.model}
                                onChange={(e) => edit(item.id, { model: e.target.value })} />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`d-${item.id}`} className="text-xs text-muted-foreground">Downloaded on</Label>
                              <Input id={`d-${item.id}`} className="h-9" type="date" max={today()} value={d.downloadedOn}
                                onChange={(e) => edit(item.id, { downloadedOn: e.target.value })} />
                            </div>
                            <div className="space-y-1 col-span-2 md:col-span-4">
                              <Label htmlFor={`n-${item.id}`} className="text-xs text-muted-foreground">Notes</Label>
                              <Input id={`n-${item.id}`} className="h-9" maxLength={500} value={d.notes} onChange={(e) => edit(item.id, { notes: e.target.value })} />
                            </div>
                            <div className="space-y-1.5 col-span-2 md:col-span-4">
                              <p className="text-xs text-muted-foreground">Also suits these classes</p>
                              <ClassTagPicker primary={d.classType} value={d.extraClasses} disabled={isLocked}
                                onChange={(next) => edit(item.id, { extraClasses: next })} />
                            </div>
                          </div>
                        </details>
                        {problems.length > 0 && <p className="text-xs text-destructive">Still needed: {problems.join(', ')}.</p>}
                      </fieldset>
                    )}
                  </>
                )}
              </div>
            );
          })}

          <Card>
            <CardContent className="p-4 space-y-3">
              <label className="flex items-start gap-2 text-sm font-medium">
                <Checkbox className="mt-0.5" checked={confirmed} disabled={running} onCheckedChange={(v) => setConfirmed(v === true)} />
                <span>{RIGHTS_STATEMENT}</span>
              </label>
              <p className="text-xs text-muted-foreground">
                Saved with each song in its rights log, with your account and the time. Uploads run {UPLOAD_CONCURRENCY} at a time; keep this page open until they finish.
              </p>
              {incomplete.length > 0 && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>{incomplete.length} song{incomplete.length === 1 ? ' needs' : 's need'} details</AlertTitle>
                  <AlertDescription>Each song needs a title, a genre and a Suno plan. Use "Fill in many at once" above to set them together.</AlertDescription>
                </Alert>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button disabled={!canUpload} onClick={() => run(pending.map((i) => i.id))}>
                  {running ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
                  {running ? 'Uploading…' : failed.length > 0 && failed.length === pending.length
                    ? `Retry ${failed.length} failed`
                    : `Upload ${pending.length} song${pending.length === 1 ? '' : 's'}`}
                </Button>
                <span className="text-sm text-muted-foreground">
                  {[
                    items.filter(skipped).length > 0 ? `${items.filter(skipped).length} duplicate${items.filter(skipped).length === 1 ? '' : 's'} skipped` : '',
                    items.filter((i) => i.rejected).length > 0 ? `${items.filter((i) => i.rejected).length} not accepted` : '',
                    checking > 0 ? 'waiting for files to be checked' : '',
                    pending.length > 0 && !confirmed ? 'tick the box above to continue' : '',
                  ].filter(Boolean).join(' · ')}
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
