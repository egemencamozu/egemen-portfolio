// Called by the AWS Lambda after it has processed an upload. This is where the
// two clouds talk: AWS -> Azure, authenticated with an HMAC signature whose key
// lives in AWS Secrets Manager and Azure Key Vault.
import { app } from '@azure/functions';
import { get, upsert } from '../lib/cosmos.js';
import type { Media } from '../lib/content.js';
import { config } from '../lib/config.js';
import { verify } from '../lib/hmac.js';
import { HttpError, handle, json } from '../lib/http.js';

interface Callback {
  mediaId: string;
  status: 'ready' | 'failed';
  width?: number;
  height?: number;
  dominant?: string;
  lqip?: string;
  variants?: Media['variants'];
  error?: string;
}

app.http('internal-media-processed', {
  methods: ['POST'],
  route: 'internal/media-processed',
  authLevel: 'anonymous',
  handler: handle(async (req, ctx) => {
    const body = await req.text();
    if (!verify(config.callbackSecret, req.headers.get('x-timestamp'), body, req.headers.get('x-signature'))) {
      throw new HttpError(401, 'Bad signature.');
    }
    const cb = JSON.parse(body) as Callback;
    const m = await get<Media>('media', cb.mediaId);
    if (!m) throw new HttpError(404, 'Unknown media.');

    const updated: Media = {
      ...m,
      status: cb.status === 'ready' ? 'ready' : 'failed',
      width: cb.width,
      height: cb.height,
      dominant: typeof cb.dominant === 'string' && /^#[0-9a-f]{6}$/i.test(cb.dominant) ? cb.dominant : undefined,
      lqip: typeof cb.lqip === 'string' && cb.lqip.startsWith('data:image/webp;base64,') && cb.lqip.length < 4000 ? cb.lqip : undefined,
      variants: cb.variants,
      error: cb.error?.slice(0, 300),
    };
    await upsert(updated);

    // A newly processed CV becomes the one the site offers for download.
    if (updated.purpose === 'cv' && updated.status === 'ready') {
      await upsert({ id: 'cv', pk: 'setting', mediaId: updated.id, updatedAt: new Date().toISOString() });
    }
    ctx.log(`Media ${m.id} is ${updated.status}`);
    return json(200, { ok: true });
  }),
});
