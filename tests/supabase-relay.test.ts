import { describe, expect, it, vi } from 'vitest';
import {
  ackBackgroundJob,
  DEFAULT_SUPABASE_RELAY_URL,
  DEFAULT_VAPID_PUBLIC_KEY,
  enqueueBackgroundJob,
  getBackgroundJobStatus,
  getRelayConfig,
  listBackgroundJobs,
  pingRelay,
  urlBase64ToUint8Array,
} from '../src/lib/relay/supabaseRelay';

function mockFetch(status: number, body: unknown) {
  return vi.fn(async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  ) as unknown as typeof fetch;
}

describe('supabaseRelay', () => {
  it('convertit une clé publique VAPID base64url en Uint8Array valide', () => {
    // "Hello" en base64url = "SGVsbG8"
    const bytes = urlBase64ToUint8Array('SGVsbG8');
    expect(Array.from(bytes)).toEqual([72, 101, 108, 108, 111]);
  });

  it('envoie Authorization Bearer et gère ping / enqueue / list / ack', async () => {
    const fPing = mockFetch(200, { ok: true, authMode: 'firebase', configured: { firebase: true, gemini: false, push: true } });
    const ping = await pingRelay('https://demo.supabase.co/functions/v1/background-cours/', 'secret-tok', fPing);
    expect(ping).toEqual({ ok: true, authMode: 'firebase', configured: { firebase: true, gemini: false, push: true } });
    expect(fPing).toHaveBeenCalledWith(
      'https://demo.supabase.co/functions/v1/background-cours',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer secret-tok' }),
      }),
    );

    const fEnq = mockFetch(202, { id: '11111111-1111-4111-8111-111111111111', status: 'running' });
    const enq = await enqueueBackgroundJob(
      'https://demo.supabase.co/functions/v1/background-cours',
      'secret-tok',
      { ownerId: 'user-ami', geminiApiKey: 'AIza-ami', title: 'Cristaux', fromPage: 1, toPage: 5, model: 'gemini-2.5-flash', prompt: 'Transcris ce lot' },
      fEnq,
    );
    expect(enq.status).toBe('running');
    expect(fEnq).toHaveBeenCalledWith(
      'https://demo.supabase.co/functions/v1/background-cours',
      expect.objectContaining({
        body: expect.stringContaining('"geminiApiKey":"AIza-ami"'),
      }),
    );

    const fList = mockFetch(200, {
      jobs: [{ id: enq.id, title: 'Cristaux', from_page: 1, to_page: 5, model: 'gemini-2.5-flash', status: 'done', result_md: '# OK', error: null, created_at: '', updated_at: '' }],
    });
    const jobs = await listBackgroundJobs('https://demo.supabase.co/functions/v1/background-cours', 'secret-tok', fList, 'user-ami');
    expect(jobs).toHaveLength(1);
    expect(jobs[0].result_md).toBe('# OK');
    expect(fList).toHaveBeenCalledWith(
      'https://demo.supabase.co/functions/v1/background-cours',
      expect.objectContaining({
        body: expect.stringContaining('"ownerId":"user-ami"'),
      }),
    );

    const fStatus = mockFetch(200, {
      job: { id: enq.id, title: 'Cristaux', from_page: 1, to_page: 5, model: 'gemini-2.5-flash', status: 'done', result_md: '# OK', error: null, created_at: '', updated_at: '' },
    });
    const statusJob = await getBackgroundJobStatus('https://demo.supabase.co/functions/v1/background-cours', 'secret-tok', enq.id, fStatus);
    expect(statusJob?.status).toBe('done');
    expect(statusJob?.result_md).toBe('# OK');

    const fAck = mockFetch(200, { ok: true });
    expect(await ackBackgroundJob('https://demo.supabase.co/functions/v1/background-cours', 'secret-tok', enq.id, fAck, 'user-ami')).toBe(true);
  });

  it('retourne l’URL Supabase et la clé publique VAPID par défaut et respecte les surcharges de réglages', () => {
    const def = getRelayConfig();
    expect(def.url).toBe(DEFAULT_SUPABASE_RELAY_URL);
    expect(def.vapidPublicKey).toBe(DEFAULT_VAPID_PUBLIC_KEY);
    expect(urlBase64ToUint8Array(def.vapidPublicKey).byteLength).toBe(65);
    expect(getRelayConfig({ url: 'https://custom.supabase.co/functions/v1/bg/', vapidPublicKey: '  pub123  ' })).toEqual({
      url: 'https://custom.supabase.co/functions/v1/bg',
      vapidPublicKey: 'pub123',
    });
  });

  it('refuse les appels sans URL ou sans jeton et remonte les erreurs HTTP du relais', async () => {
    await expect(pingRelay('', 'tok')).rejects.toThrow(/URL/);
    await expect(pingRelay('https://demo.supabase.co/fn', '')).rejects.toThrow(/Jeton/);
    const fErr = mockFetch(401, { error: 'Non autorisé' });
    await expect(pingRelay('https://demo.supabase.co/fn', 'bad', fErr)).rejects.toThrow('Non autorisé');
  });
});
