import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, AlertTriangle, Dumbbell, Loader2, Pause, Play, XCircle } from 'lucide-react';
import { useAdmin } from '@/hooks/useAdmin';
import { supabase } from '@/integrations/supabase/client';
import { TRACKS_KEY, useBpmAnalyzer, useWorkoutConfig, useWorkoutQueue, useWorkoutTracks } from '@/hooks/useWorkout';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import BatchForm from '@/components/workout/BatchForm';
import TrackLibrary from '@/components/workout/TrackLibrary';
import SetBuilder from '@/components/workout/SetBuilder';
import UsagePanel from '@/components/workout/UsagePanel';
import UploadTab from '@/components/workout/UploadTab';

const TABS = ['generate', 'upload', 'library', 'sets'];

export default function WorkoutMusicPage() {
  const { isAdmin, loading } = useAdmin();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const { toast } = useToast();
  const tab = TABS.includes(params.get('tab') ?? '') ? params.get('tab')! : 'generate';

  const tracksQuery = useWorkoutTracks(isAdmin);
  const config = useWorkoutConfig(isAdmin);
  const configured = config.data?.configured === true;
  const queue = useWorkoutQueue(tracksQuery.data, isAdmin && configured);
  const analyzer = useBpmAnalyzer(isAdmin ? tracksQuery.data : undefined);

  const cancelQueued = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.from('workout_tracks')
        .update({ status: 'draft', next_attempt_at: null }).eq('status', 'queued').select('id');
      if (error) throw error;
      return data.length;
    },
    onSuccess: (count) => {
      qc.invalidateQueries({ queryKey: TRACKS_KEY });
      toast({ title: `Cancelled ${count} queued track${count === 1 ? '' : 's'}`, description: 'They are kept as drafts in the library.' });
    },
    onError: (error: Error) => toast({ title: 'Could not cancel', description: error.message, variant: 'destructive' }),
  });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto mb-4"></div>
          <p>Checking admin access...</p>
        </div>
      </div>
    );
  }
  if (!isAdmin) return <Navigate to="/" replace />;

  const tracks = tracksQuery.data ?? [];
  const count = (status: string) => tracks.filter((t) => t.status === status).length;
  const queued = count('queued');
  const generating = count('generating');
  const failed = count('failed');

  return (
    <div className="min-h-screen bg-background p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground mb-1 flex items-center gap-2">
              <Dumbbell className="h-6 w-6 sm:h-7 sm:w-7 text-primary shrink-0" />
              Workout Music
            </h1>
            <p className="text-muted-foreground text-sm sm:text-base">
              Private tracks for recorded fitness classes. Nothing here appears on the radio.
            </p>
          </div>
          <Button variant="outline" size="sm" asChild className="shrink-0">
            <Link to="/admin" className="flex items-center gap-2">
              <ArrowLeft className="h-4 w-4" />
              Admin
            </Link>
          </Button>
        </div>

        {config.isError ? (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Could not reach the workout generator</AlertTitle>
            <AlertDescription>
              Generate is off until it responds ({(config.error as Error).message}). The library and set builder still work.
            </AlertDescription>
          </Alert>
        ) : config.isSuccess && !configured ? (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>ElevenLabs key not configured</AlertTitle>
            <AlertDescription>
              Add a secret named ELEVENLABS_API_KEY to turn on Generate. The library and set builder still work.
            </AlertDescription>
          </Alert>
        ) : null}

        <Card>
          <CardContent className="p-4 flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-2 mr-auto">
              <span className="text-sm font-medium">Queue</span>
              <Badge variant="secondary">{queued} queued</Badge>
              <Badge variant="secondary" className="flex items-center gap-1">
                {generating > 0 && <Loader2 className="h-3 w-3 animate-spin" />}
                {generating} generating
              </Badge>
              {failed > 0 && <Badge variant="destructive">{failed} failed</Badge>}
              {queue.paused && <Badge variant="outline">Paused</Badge>}
            </div>
            <Button variant="outline" size="sm" onClick={() => queue.setPaused(!queue.paused)} className="flex items-center gap-2">
              {queue.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              {queue.paused ? 'Resume queue' : 'Pause queue'}
            </Button>
            <Button variant="outline" size="sm" disabled={queued === 0 || cancelQueued.isPending}
              onClick={() => cancelQueued.mutate()} className="flex items-center gap-2">
              <XCircle className="h-4 w-4" />
              Cancel queued
            </Button>
            <p className="basis-full text-xs text-muted-foreground">
              Runs up to 2 tracks at a time while this page is open. Pausing lets tracks already generating finish.
            </p>
          </CardContent>
        </Card>

        <UsagePanel tracks={tracks} configured={configured} />

        <Tabs
          value={tab}
          onValueChange={(value) => setParams((prev) => { const next = new URLSearchParams(prev); next.set('tab', value); return next; }, { replace: true })}
          className="space-y-6"
        >
          <TabsList className="grid h-auto w-full grid-cols-2 sm:w-auto sm:inline-grid sm:grid-cols-4">
            <TabsTrigger value="generate">Generate</TabsTrigger>
            <TabsTrigger value="upload">Upload songs</TabsTrigger>
            <TabsTrigger value="library">Library ({tracks.length})</TabsTrigger>
            <TabsTrigger value="sets">Set builder</TabsTrigger>
          </TabsList>

          <TabsContent value="generate"><BatchForm configured={configured} tracks={tracks} /></TabsContent>
          {/* kept mounted so switching tabs never interrupts an upload in progress */}
          <TabsContent value="upload" forceMount className="data-[state=inactive]:hidden"><UploadTab tracks={tracks} /></TabsContent>
          <TabsContent value="library">
            {tracksQuery.isLoading ? (
              <p className="text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading tracks…</p>
            ) : tracksQuery.isError ? (
              <Alert variant="destructive"><AlertDescription>Could not load tracks: {(tracksQuery.error as Error).message}</AlertDescription></Alert>
            ) : (
              <TrackLibrary tracks={tracks} analyzingId={analyzer.analyzingId} onReanalyze={analyzer.reanalyze} />
            )}
          </TabsContent>
          {/* Keep the set player alive when switching workout tabs. */}
          <TabsContent value="sets" forceMount className="data-[state=inactive]:hidden"><SetBuilder tracks={tracks} /></TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
