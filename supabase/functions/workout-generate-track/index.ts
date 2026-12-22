// Admin-only. Generates ONE queued workout track per call with the ElevenLabs Music API.
// The track is claimed atomically in the database, the response returns right away and the
// generation finishes as a background task; the page polls the row.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const MUSIC_URL = 'https://api.elevenlabs.io/v1/music';
const MODEL_ID = 'music_v2_5';
const BUCKET = 'workout-audio';
const MAX_CONCURRENT = 2;
const REQUEST_TIMEOUT_MS = 380_000;

const BodySchema = z.object({
  action: z.enum(['status', 'generate', 'subscription']),
  track_id: z.string().uuid().optional(),
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const SUBSCRIPTION_URL = 'https://api.elevenlabs.io/v1/user/subscription';
// Headers ElevenLabs may use to report what a generation cost. Stored per track when present.
const CREDIT_HEADERS = ['character-cost', 'x-character-cost', 'credits-used', 'x-credits-used', 'credit-cost', 'x-credit-cost'];

type Subscription =
  | { ok: true; tier: string | null; used_credits: number | null; credit_limit: number | null; reset_date: string | null }
  | { ok: false; status: number | null; message: string; missing_permission: string | null };

/**
 * Reads the account's plan and credit balance. Never throws and never returns the key:
 * a failure comes back as the HTTP status and ElevenLabs' own message.
 */
async function readSubscription(apiKey: string): Promise<Subscription> {
  const clean = (text: string) => text.replaceAll(apiKey, '[redacted]').slice(0, 500);
  try {
    const res = await fetch(SUBSCRIPTION_URL, { headers: { 'xi-api-key': apiKey }, signal: AbortSignal.timeout(8000) });
    const text = await res.text();
    // deno-lint-ignore no-explicit-any
    let data: any = null;
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    if (!res.ok) {
      const detail = data?.detail;
      const raw = typeof detail === 'string' ? detail : detail?.message ?? data?.message ?? text ?? res.statusText;
      const message = clean(typeof raw === 'string' ? raw : JSON.stringify(raw));
      return { ok: false, status: res.status, message, missing_permission: message.match(/missing the permission (\w+)/)?.[1] ?? null };
    }
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const reset = num(data?.next_character_count_reset_unix);
    return {
      ok: true,
      tier: typeof data?.tier === 'string' ? data.tier : null,
      used_credits: num(data?.character_count),
      credit_limit: num(data?.character_limit),
      reset_date: reset ? new Date(reset * 1000).toISOString() : null,
    };
  } catch (error) {
    return { ok: false, status: null, message: clean(error instanceof Error ? error.message : String(error)), missing_permission: null };
  }
}

function creditsFromHeaders(headers: Headers): number | null {
  for (const name of CREDIT_HEADERS) {
    const value = Number(headers.get(name));
    if (headers.get(name) != null && Number.isFinite(value) && value >= 0) return Math.round(value);
  }
  return null;
}

/**
 * Plan for the rights log. Runs after the music is already made, so nothing here can fail a
 * track or cause a second billed request: an unreadable plan falls back to the plan set by hand.
 */
// deno-lint-ignore no-explicit-any
async function resolvePlan(admin: any, lookup: Promise<Subscription>): Promise<{ plan: string | null; source: 'api' | 'manual' | null }> {
  try {
    const sub = await lookup;
    if (sub.ok && sub.tier) return { plan: sub.tier, source: 'api' };
    const { data } = await admin.from('workout_settings').select('fallback_plan').maybeSingle();
    const fallback = typeof data?.fallback_plan === 'string' ? data.fallback_plan.trim() : '';
    return fallback ? { plan: fallback, source: 'manual' } : { plan: null, source: null };
  } catch {
    return { plan: null, source: null };
  }
}

async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const data = JSON.parse(text);
    const detail = data?.detail;
    const message = typeof detail === 'string' ? detail : detail?.message ?? data?.message ?? data?.error;
    if (message) return `ElevenLabs ${res.status}: ${typeof message === 'string' ? message : JSON.stringify(message)}`;
  } catch { /* not JSON */ }
  return `ElevenLabs ${res.status}: ${text.slice(0, 500) || res.statusText}`;
}

// deno-lint-ignore no-explicit-any
async function generate(admin: any, track: any, apiKey: string) {
  const fail = (error: string) =>
    admin.from('workout_tracks').update({ status: 'failed', error }).eq('id', track.id);

  try {
    // Starts alongside the music request; it never rejects and never delays or blocks the track.
    const planLookup = readSubscription(apiKey);
    const res = await fetch(MUSIC_URL, {
      method: 'POST',
      headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: track.prompt,
        music_length_ms: track.requested_length_seconds * 1000,
        model_id: MODEL_ID,
        force_instrumental: track.vocal_mode === 'instrumental',
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (res.status === 429) {
      // Rate limited: nothing was generated, so it is safe to queue again after a pause.
      const retryAfter = Number(res.headers.get('retry-after'));
      const waitSeconds = retryAfter > 0
        ? Math.min(retryAfter, 900)
        : Math.min(60 * 2 ** Math.min(Math.max(track.attempts - 1, 0), 3), 600);
      await admin.from('workout_tracks').update({
        status: 'queued',
        error: `${await readError(res)} — waiting ${waitSeconds}s before trying again.`,
        next_attempt_at: new Date(Date.now() + waitSeconds * 1000).toISOString(),
      }).eq('id', track.id);
      return;
    }

    if (!res.ok) {
      await fail(await readError(res));
      return;
    }

    const requestId = res.headers.get('request-id') ?? res.headers.get('x-request-id') ?? res.headers.get('song-id');
    const creditsUsed = creditsFromHeaders(res.headers);
    // Header names only (no values) so the cost header can be identified if ElevenLabs renames it.
    console.log('workout music response headers:', [...res.headers.keys()].join(', '));
    const contentType = res.headers.get('content-type')?.split(';')[0] || 'audio/mpeg';
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength < 1024) {
      await fail('ElevenLabs returned an empty audio file. It may still have been billed — retry manually.');
      return;
    }

    const ext = contentType.includes('wav') ? 'wav' : 'mp3';
    const path = `${track.batch_id}/${track.id}.${ext}`;
    const { error: uploadError } = await admin.storage.from(BUCKET)
      .upload(path, bytes, { contentType: contentType.startsWith('audio/') ? contentType : 'audio/mpeg', upsert: true });
    if (uploadError) {
      await fail(`The track was generated (and billed) but could not be saved: ${uploadError.message}`);
      return;
    }

    const { plan, source } = await resolvePlan(admin, planLookup);
    await admin.from('workout_tracks').update({
      status: 'ready',
      error: null,
      storage_path: path,
      provider: 'elevenlabs',
      model_id: MODEL_ID,
      provider_plan: plan,
      provider_plan_source: source,
      credits_used: creditsUsed,
      provider_request_id: requestId,
      generated_at: new Date().toISOString(),
    }).eq('id', track.id);
  } catch (error) {
    // The request may have reached the provider, so never queue it again automatically.
    const message = error instanceof Error ? error.message : String(error);
    await fail(`The request did not finish (${message}). It may still have been billed — retry manually.`);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    // 1. caller must be signed in …
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'Not signed in' }, 401);
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: userError } = await userClient.auth.getUser(authHeader.replace('Bearer ', ''));
    if (userError || !user) return json({ error: 'Not signed in' }, 401);

    // 2. … and an admin
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: role, error: roleError } = await admin.from('user_roles')
      .select('role').eq('user_id', user.id).eq('role', 'admin').maybeSingle();
    if (roleError) return json({ error: 'Could not verify admin access' }, 500);
    if (!role) return json({ error: 'Admin only' }, 403);

    const parsed = BodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
    const { action, track_id } = parsed.data;

    const apiKey = Deno.env.get('ELEVENLABS_API_KEY');
    const configured = Boolean(apiKey);

    if (action === 'status') {
      const { data: swept } = await admin.rpc('workout_sweep_stuck');
      return json({ configured, swept: swept ?? 0 });
    }

    if (action === 'subscription') {
      if (!apiKey) return json({ configured: false, subscription: null });
      // Only tier, used credits, credit limit and reset date leave this function.
      return json({ configured: true, subscription: await readSubscription(apiKey) });
    }

    if (!apiKey) return json({ configured: false, claimed: false, error: 'ElevenLabs key not configured' });

    // Atomic claim: only one caller can ever move a given track from queued to generating.
    const { data: claimed, error: claimError } = await admin.rpc('workout_claim_track', {
      p_track: track_id ?? null,
      p_max_concurrent: MAX_CONCURRENT,
    });
    if (claimError) return json({ error: claimError.message }, 500);
    const track = claimed?.[0];
    if (!track) return json({ configured: true, claimed: false });

    const job = generate(admin, track, apiKey);
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(job);
    else job.catch(console.error);

    return json({ configured: true, claimed: true, track_id: track.id }, 202);
  } catch (error) {
    console.error('workout-generate-track error:', error);
    return json({ error: error instanceof Error ? error.message : 'Unexpected error' }, 500);
  }
});
