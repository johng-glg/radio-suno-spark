import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Download, Hand, Loader2, Play, RefreshCw, RotateCcw, Square, Trash2, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { SETS_KEY, TRACKS_KEY, signedWorkoutUrl, useUpdateTrack, useWorkoutSettings } from '@/hooks/useWorkout';
import { useToast } from '@/hooks/use-toast';
import { BPM_TOLERANCE, isOffTarget, tapTempo } from '@/lib/workout/bpm';
import { classLabel } from '@/lib/workout/presets';
import { formatDuration, trackSeconds } from '@/lib/workout/setBuilder';
import { SEGMENT_LABELS, type Segment, type WorkoutTrack } from '@/lib/workout/types';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import ClassTagPicker from './ClassTagPicker';

interface Props {
  track: WorkoutTrack;
  playingUrl: string | null;
  onPlay: () => void;
  onStop: () => void;
  onAudioPlay: () => void;
  analyzing: boolean;
  onReanalyze: () => Promise<void>;
}

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  draft: 'outline', queued: 'secondary', generating: 'secondary', ready: 'default', failed: 'destructive',
};
const PLAN_SOURCE: Record<string, string> = { api: 'from ElevenLabs', manual: 'set by hand' };
const BPM_SOURCE: Record<string, string> = { estimated: 'estimated', tap: 'tapped', manual: 'set by hand' };

export default function TrackCard({ track, playingUrl, onPlay, onStop, onAudioPlay, analyzing, onReanalyze }: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const update = useUpdateTrack();
  const [notes, setNotes] = useState(track.notes ?? '');
  const [manualBpm, setManualBpm] = useState('');
  const settings = useWorkoutSettings();
  // null = not typed yet, so the box starts from "Plan on this account"
  const [planText, setPlanText] = useState<string | null>(null);
  const planValue = planText ?? settings.data?.fallback_plan ?? '';
  const [tapped, setTapped] = useState<number | null>(null);
  const [tapCount, setTapCount] = useState(0);
  const taps = useRef<number[]>([]);

  const patch = (changes: Parameters<typeof update.mutate>[0]['patch'], done?: string) =>
    update.mutate({ id: track.id, patch: changes }, {
      onSuccess: () => { if (done) toast({ title: done }); },
      onError: (error) => toast({ title: 'Could not save', description: (error as Error).message, variant: 'destructive' }),
    });

  const uploaded = track.origin === 'uploaded';
  const [confirmDelete, setConfirmDelete] = useState(false);
  // saved sets that use this track, looked up only when the delete dialog opens
  const usedIn = useQuery({
    queryKey: ['workout', 'track-sets', track.id],
    enabled: confirmDelete,
    queryFn: async () => {
      const { data, error } = await supabase.from('workout_set_tracks').select('set_id, workout_sets(name)').eq('track_id', track.id);
      if (error) throw error;
      return data.map((row) => (row.workout_sets as { name: string } | null)?.name ?? 'Unnamed set');
    },
  });

  const remove = useMutation({
    mutationFn: async () => {
      if (uploaded) {
        // row first: a library entry must never point at a file that is gone
        const { error } = await supabase.from('workout_tracks').delete().eq('id', track.id);
        if (error) throw error;
        if (track.storage_path) {
          const { error: fileError } = await supabase.storage.from('workout-audio').remove([track.storage_path]);
          if (fileError) throw new Error(`The song was removed from the library, but its file could not be deleted: ${fileError.message}`);
        }
        return;
      }
      if (track.storage_path) await supabase.storage.from('workout-audio').remove([track.storage_path]);
      const { error } = await supabase.from('workout_tracks').delete().eq('id', track.id);
      if (error) throw error;
    },
    onSuccess: () => { if (uploaded) toast({ title: 'Song deleted' }); },
    onSettled: () => {
      setConfirmDelete(false);
      qc.invalidateQueries({ queryKey: TRACKS_KEY });
      qc.invalidateQueries({ queryKey: SETS_KEY });
    },
    onError: (error: Error) => toast({ title: 'Could not delete', description: error.message, variant: 'destructive' }),
  });

  const download = async () => {
    if (!track.storage_path) return;
    try {
      const ext = track.storage_path.split('.').pop() ?? 'mp3';
      const name = `${track.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || track.id}.${ext}`;
      const url = await signedWorkoutUrl(track.storage_path, name);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (error) {
      toast({ title: 'Download failed', description: (error as Error).message, variant: 'destructive' });
    }
  };

  const tap = () => {
    const now = performance.now();
    const last = taps.current[taps.current.length - 1];
    if (last && now - last > 3000) taps.current = [];
    taps.current.push(now);
    setTapCount(taps.current.length);
    setTapped(tapTempo(taps.current));
  };
  const resetTap = () => { taps.current = []; setTapCount(0); setTapped(null); };

  const measured = track.measured_bpm == null ? null : Number(track.measured_bpm);
  const hasTarget = track.target_bpm != null;
  const off = isOffTarget(measured, track.target_bpm);
  const extras = (track.extra_class_types ?? []).filter((c) => c !== track.class_type);
  const ready = track.status === 'ready';
  const retryAt = track.status === 'queued' && track.next_attempt_at ? new Date(track.next_attempt_at) : null;

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold break-words">{track.title}</p>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              <Badge variant={STATUS_VARIANT[track.status] ?? 'outline'} className="flex items-center gap-1">
                {track.status === 'generating' && <Loader2 className="h-3 w-3 animate-spin" />}
                {track.status}
              </Badge>
              {ready && (
                <Badge variant={track.review_status === 'approved' ? 'default' : track.review_status === 'rejected' ? 'destructive' : 'outline'}>
                  {track.review_status}
                </Badge>
              )}
              {uploaded && <Badge variant="outline">uploaded</Badge>}
              <Badge variant="secondary">{classLabel(track.class_type)}</Badge>
              {extras.map((c) => <Badge key={c} variant="outline">also {classLabel(c)}</Badge>)}
              <Badge variant="secondary">{SEGMENT_LABELS[track.segment as Segment] ?? track.segment}</Badge>
              <Badge variant="secondary">{track.genre}</Badge>
              <Badge variant="secondary">{track.vocal_mode}</Badge>
            </div>
          </div>
          <span className="text-sm text-muted-foreground shrink-0">
            {track.actual_duration_seconds == null && track.requested_length_seconds == null
              ? 'Length not measured yet'
              : `${formatDuration(trackSeconds(track))}${track.actual_duration_seconds == null ? ' requested' : ''}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {hasTarget ? <span>Target <strong>{track.target_bpm}</strong> BPM</span> : <span className="text-muted-foreground">No target BPM</span>}
          {ready && (
            analyzing ? (
              <span className="text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> estimating BPM…</span>
            ) : track.bpm_source === 'no_beat' ? (
              <span className="text-muted-foreground">No clear beat found (normal for ambient tracks)</span>
            ) : track.bpm_source === 'low_confidence' ? (
              <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1"><AlertTriangle className="h-3 w-3" />Low confidence, please tap</span>
            ) : measured != null ? (
              <span className="flex flex-wrap items-center gap-1.5">
                <span><strong>{measured}</strong> BPM <span className="text-muted-foreground">{BPM_SOURCE[track.bpm_source ?? ''] ?? ''}</span></span>
                {!hasTarget && (
                  <>
                    <Button size="sm" variant="outline" className="h-7 px-2" aria-label="Halve BPM" disabled={measured / 2 < 30}
                      onClick={() => patch({ measured_bpm: Math.round(measured * 5) / 10 }, 'BPM halved')}>½×</Button>
                    <Button size="sm" variant="outline" className="h-7 px-2" aria-label="Double BPM" disabled={measured * 2 > 240}
                      onClick={() => patch({ measured_bpm: Math.round(measured * 20) / 10 }, 'BPM doubled')}>2×</Button>
                  </>
                )}
              </span>
            ) : (
              <span className="text-muted-foreground">BPM not measured yet</span>
            )
          )}
          {off && (
            <Badge variant="destructive" className="flex items-center gap-1">
              <AlertTriangle className="h-3 w-3" />
              {Math.abs(measured! - track.target_bpm!).toFixed(1)} BPM off target (over {BPM_TOLERANCE})
            </Badge>
          )}
        </div>

        {track.error && (
          <p className={`text-sm break-words ${track.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}>
            {track.error}{retryAt ? ` Next try after ${retryAt.toLocaleTimeString()}.` : ''}
          </p>
        )}

        {playingUrl && (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <audio controls autoPlay src={playingUrl} onPlay={onAudioPlay} className="w-full" />
        )}

        <div className="flex flex-wrap gap-2">
          {ready && (
            <>
              <Button size="sm" variant="outline" onClick={playingUrl ? onStop : onPlay}>
                {playingUrl ? <Square className="h-4 w-4 mr-1" /> : <Play className="h-4 w-4 mr-1" />}
                {playingUrl ? 'Close player' : 'Play'}
              </Button>
              <Button size="sm" variant={track.review_status === 'approved' ? 'default' : 'outline'}
                onClick={() => patch({ review_status: track.review_status === 'approved' ? 'pending' : 'approved' })}>
                <Check className="h-4 w-4 mr-1" />{track.review_status === 'approved' ? 'Approved' : 'Approve'}
              </Button>
              <Button size="sm" variant={track.review_status === 'rejected' ? 'destructive' : 'outline'}
                onClick={() => patch({ review_status: track.review_status === 'rejected' ? 'pending' : 'rejected' })}>
                <X className="h-4 w-4 mr-1" />{track.review_status === 'rejected' ? 'Rejected' : 'Reject'}
              </Button>
              <Button size="sm" variant="outline" onClick={download}><Download className="h-4 w-4 mr-1" />Download</Button>
            </>
          )}
          {track.status === 'draft' && (
            <Button size="sm" onClick={() => patch({ status: 'queued', error: null, next_attempt_at: null }, 'Track queued')}>Queue</Button>
          )}
          {track.status === 'failed' && (
            <Button size="sm" variant="outline" title="Sends a new request — the provider may bill again"
              onClick={() => patch({ status: 'queued', error: null, next_attempt_at: null }, 'Track queued again')}>
              <RotateCcw className="h-4 w-4 mr-1" />Retry
            </Button>
          )}
          {!uploaded && (track.status === 'draft' || track.status === 'failed') && (
            <Button size="sm" variant="ghost" onClick={() => remove.mutate()} disabled={remove.isPending}>
              <Trash2 className="h-4 w-4 mr-1" />Delete
            </Button>
          )}
          {uploaded && (
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)} disabled={remove.isPending}>
              <Trash2 className="h-4 w-4 mr-1" />Delete
            </Button>
          )}
        </div>

        {ready && (
          <div className="space-y-3 border-t border-border pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={tap}><Hand className="h-4 w-4 mr-1" />Tap tempo</Button>
              {tapCount > 0 && (
                <span className="text-sm text-muted-foreground">
                  {tapped == null ? `${tapCount} tap${tapCount === 1 ? '' : 's'} — keep going` : `${tapped} BPM`}
                </span>
              )}
              {tapped != null && (
                <>
                  <Button size="sm" onClick={() => { patch({ measured_bpm: tapped, bpm_source: 'tap' }, 'Tapped BPM saved'); resetTap(); }}>Use {tapped}</Button>
                  <Button size="sm" variant="ghost" onClick={resetTap}>Reset</Button>
                </>
              )}
              <div className="flex items-center gap-2">
                <Input aria-label="Set BPM by hand" type="number" inputMode="decimal" placeholder="Set BPM" className="h-9 w-24"
                  value={manualBpm} onChange={(e) => setManualBpm(e.target.value)} />
                <Button size="sm" variant="outline" disabled={!(Number(manualBpm) >= 30 && Number(manualBpm) <= 240)}
                  onClick={() => { patch({ measured_bpm: Number(manualBpm), bpm_source: 'manual' }, 'BPM saved'); setManualBpm(''); }}>
                  Save
                </Button>
              </div>
              <Button size="sm" variant="ghost" disabled={analyzing}
                onClick={() => onReanalyze().catch((error) => toast({ title: 'Could not estimate BPM', description: error.message, variant: 'destructive' }))}>
                <RefreshCw className="h-4 w-4 mr-1" />Re-estimate
              </Button>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Also suits (main class: {classLabel(track.class_type)})</p>
              <ClassTagPicker primary={track.class_type} value={extras} disabled={update.isPending}
                onChange={(next) => patch({ extra_class_types: next })} />
            </div>
            <Textarea aria-label="Notes" rows={2} placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)}
              onBlur={() => { if (notes !== (track.notes ?? '')) patch({ notes: notes.trim() || null }, 'Notes saved'); }} />
          </div>
        )}

        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">{uploaded ? 'Rights log' : `Prompt${ready ? ' and rights log' : ''}`}</summary>
          {uploaded ? (
            <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-xs text-muted-foreground break-words">
              <dt>Provider</dt><dd>{track.provider}</dd>
              <dt>Suno plan</dt><dd>{track.provider_plan}</dd>
              <dt>Model</dt><dd>{track.model_id ?? 'not recorded'}</dd>
              <dt>Suno link</dt>
              <dd>{track.source_url ? <a className="underline break-all" href={track.source_url} target="_blank" rel="noopener noreferrer">{track.source_url}</a> : 'not recorded'}</dd>
              <dt>Downloaded</dt><dd>{track.downloaded_on ?? 'not recorded'}</dd>
              <dt>Original file</dt><dd>{track.original_filename}</dd>
              <dt>Uploaded</dt>
              <dd>{track.uploaded_by_email ?? track.uploaded_by}{track.uploaded_at ? ` · ${new Date(track.uploaded_at).toLocaleString()}` : ''}</dd>
              <dt>Confirmed</dt>
              <dd>"{track.rights_confirmation}"{track.rights_confirmed_at ? ` · ${new Date(track.rights_confirmed_at).toLocaleString()}` : ''}</dd>
            </dl>
          ) : (
            <>
              <p className="mt-2 whitespace-pre-wrap break-words">{track.prompt}</p>
              {ready && (
                <>
                  <p className="mt-2 text-xs text-muted-foreground break-words">
                    {track.provider} · {track.model_id} · plan: {track.provider_plan
                      ? `${track.provider_plan}${track.provider_plan_source ? ` (${PLAN_SOURCE[track.provider_plan_source] ?? track.provider_plan_source})` : ''}`
                      : 'not recorded'} · credits: {track.credits_used != null ? track.credits_used.toLocaleString() : 'not reported'} · request: {track.provider_request_id ?? 'not returned'}
                    {track.generated_at ? ` · ${new Date(track.generated_at).toLocaleString()}` : ''} · attempts: {track.attempts}
                  </p>
                  {!track.provider_plan && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Input aria-label="ElevenLabs plan for this track" placeholder="Plan when generated, e.g. creator" className="h-9 w-56 max-w-full"
                        maxLength={60} value={planValue} onChange={(e) => setPlanText(e.target.value)} />
                      <Button size="sm" variant="outline" disabled={!planValue.trim()}
                        onClick={() => patch({ provider_plan: planValue.trim(), provider_plan_source: 'manual' }, 'Plan saved to the rights log')}>
                        Save plan
                      </Button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </details>

        <AlertDialog open={confirmDelete} onOpenChange={(open) => { if (!remove.isPending) setConfirmDelete(open); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete "{track.title}"?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2 text-sm text-muted-foreground">
                  <p>This removes the song and its audio file for good, along with its rights log.</p>
                  {usedIn.isLoading ? (
                    <p>Checking saved sets…</p>
                  ) : usedIn.isError ? (
                    <p className="text-destructive">Could not check whether a saved set uses this song.</p>
                  ) : usedIn.data && usedIn.data.length > 0 ? (
                    <p className="text-destructive font-medium">
                      Used in {usedIn.data.length} saved set{usedIn.data.length === 1 ? '' : 's'}: {usedIn.data.join(', ')}. Deleting it removes it from {usedIn.data.length === 1 ? 'that set' : 'those sets'}.
                    </p>
                  ) : (
                    <p>It is not used in any saved set.</p>
                  )}
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={remove.isPending}>Keep song</AlertDialogCancel>
              <AlertDialogAction disabled={remove.isPending || usedIn.isLoading}
                onClick={(event) => { event.preventDefault(); remove.mutate(); }}>
                {remove.isPending ? 'Deleting…' : 'Delete song'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
