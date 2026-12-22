import { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useUpdateSettings, useWorkoutUsage } from '@/hooks/useWorkout';
import { useToast } from '@/hooks/use-toast';
import { DEFAULT_MONTHLY_MINUTES } from '@/lib/workout/usage';
import type { WorkoutTrack } from '@/lib/workout/types';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const PERMISSION_HELP: Record<string, string> = {
  user_read: 'In ElevenLabs, edit this API key and turn on Read access under "User" (permission user_read), then check again.',
};

export default function UsagePanel({ tracks, configured }: { tracks: WorkoutTrack[]; configured: boolean }) {
  const usage = useWorkoutUsage(tracks, configured);
  const save = useUpdateSettings();
  const { toast } = useToast();
  const [limit, setLimit] = useState('');
  const [plan, setPlan] = useState('');

  useEffect(() => { setLimit(String(usage.monthLimit)); }, [usage.monthLimit]);
  useEffect(() => { setPlan(usage.fallbackPlan); }, [usage.fallbackPlan]);

  const persist = (patch: Parameters<typeof save.mutate>[0], done: string) =>
    save.mutate(patch, {
      onSuccess: () => toast({ title: done }),
      onError: (error) => toast({ title: 'Could not save', description: (error as Error).message, variant: 'destructive' }),
    });

  const sub = usage.subscription.data;
  const overMonth = usage.monthMinutes > usage.monthLimit;

  return (
    <Card>
      <CardContent className="p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <span className="text-sm font-medium">ElevenLabs account</span>
          {!configured ? (
            <span className="text-sm text-muted-foreground">No key configured</span>
          ) : usage.subscription.isLoading ? (
            <span className="text-sm text-muted-foreground">Reading balance…</span>
          ) : sub?.ok ? (
            <>
              <span className="text-sm">Plan <strong>{sub.tier ?? 'unknown'}</strong></span>
              <span className="text-sm">
                <strong>{usage.remainingCredits?.toLocaleString() ?? '?'}</strong> credits left
                <span className="text-muted-foreground"> ({sub.used_credits?.toLocaleString() ?? '?'} of {sub.credit_limit?.toLocaleString() ?? '?'} used)</span>
              </span>
              {sub.reset_date && <span className="text-sm text-muted-foreground">Resets {new Date(sub.reset_date).toLocaleDateString()}</span>}
            </>
          ) : (
            <span className="text-sm text-destructive">Balance and plan could not be read</span>
          )}
          {configured && (
            <Button variant="ghost" size="sm" className="ml-auto" disabled={usage.subscription.isFetching}
              onClick={() => usage.subscription.refetch()}>
              <RefreshCw className={`h-4 w-4 mr-1 ${usage.subscription.isFetching ? 'animate-spin' : ''}`} />Check again
            </Button>
          )}
        </div>

        {configured && usage.subscription.isError && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Could not reach the workout generator</AlertTitle>
            <AlertDescription>{(usage.subscription.error as Error).message}. You can still generate; the balance check is skipped.</AlertDescription>
          </Alert>
        )}
        {sub && sub.ok === false && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>ElevenLabs would not share the plan and balance{sub.status ? ` (HTTP ${sub.status})` : ''}</AlertTitle>
            <AlertDescription className="space-y-1">
              <p className="break-words">ElevenLabs says: {sub.message}</p>
              {sub.missing_permission && (
                <p>{PERMISSION_HELP[sub.missing_permission] ?? `Add the "${sub.missing_permission}" permission to this API key in ElevenLabs, then check again.`}</p>
              )}
              <p>Tracks still generate. Their rights log uses "Plan on this account" below, and the balance check is skipped.</p>
            </AlertDescription>
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm">
              <strong className={overMonth ? 'text-destructive' : ''}>{usage.monthMinutes.toFixed(1)}</strong> of{' '}
              <strong>{usage.monthLimit}</strong> minutes generated this month
            </p>
            <div className="flex items-center gap-2">
              <Label htmlFor="wm-month-limit" className="text-xs text-muted-foreground shrink-0">Monthly limit (min)</Label>
              <Input id="wm-month-limit" type="number" inputMode="decimal" min={1} className="h-9 w-24" value={limit}
                onChange={(e) => setLimit(e.target.value)}
                onBlur={() => {
                  const value = Number(limit);
                  if (!(value > 0)) { setLimit(String(usage.monthLimit)); return; }
                  if (value !== usage.monthLimit) persist({ monthly_minute_limit: value }, 'Monthly limit saved');
                }} />
            </div>
            <p className="text-xs text-muted-foreground">ElevenLabs Creator music terms list {DEFAULT_MONTHLY_MINUTES} minutes a month</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="wm-fallback-plan" className="text-sm">Plan on this account</Label>
            <Input id="wm-fallback-plan" className="h-9" placeholder="e.g. creator" value={plan} maxLength={60}
              onChange={(e) => setPlan(e.target.value)}
              onBlur={() => { if (plan.trim() !== usage.fallbackPlan) persist({ fallback_plan: plan.trim() || null }, 'Plan saved'); }} />
            <p className="text-xs text-muted-foreground">
              Written to a new track's rights log, marked "set by hand", only when ElevenLabs does not report the plan.
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
