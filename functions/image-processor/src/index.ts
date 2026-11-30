// Triggered by S3 ObjectCreated events under uploads/.
// Images: resized to WebP variants, plus a dominant colour and a tiny blurred
// placeholder the site shows while the real image loads.
// PDFs (the CV): checked to really be a PDF, nothing else to do.
// Either way the result is reported to the Azure API with a signed callback.
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import type { S3Event } from 'aws-lambda';
import { createHmac } from 'node:crypto';
import sharp from 'sharp';

const s3 = new S3Client({});
const sm = new SecretsManagerClient({});
const { BUCKET, CALLBACK_URL, SECRET_ARN } = process.env as Record<string, string>;

const VARIANTS = [
  { name: 'large', width: 1800, quality: 80 },
  { name: 'medium', width: 960, quality: 78 },
  { name: 'thumb', width: 480, quality: 72 },
] as const;

let secret: string | undefined;
const getSecret = async () =>
  (secret ??= (await sm.send(new GetSecretValueCommand({ SecretId: SECRET_ARN }))).SecretString ?? '');

async function report(payload: Record<string, unknown>) {
  const body = JSON.stringify(payload);
  const ts = String(Date.now());
  const sig = createHmac('sha256', await getSecret()).update(`${ts}.${body}`).digest('hex');
  for (let attempt = 1; attempt <= 3; attempt++) {
    // Flex Consumption may be scaled to zero; the first call can be slow.
    const res = await fetch(CALLBACK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Timestamp': ts, 'X-Signature': sig },
      body,
      signal: AbortSignal.timeout(8000),
    }).catch((e: unknown) => ({ ok: false, status: 0, text: async () => String(e) }));
    if (res.ok) return;
    console.warn(JSON.stringify({ msg: 'callback failed', attempt, status: res.status, detail: (await res.text()).slice(0, 200) }));
    await new Promise((r) => setTimeout(r, attempt * 1000));
  }
  throw new Error('Could not report result to the API');
}

const hex = (n: number) => n.toString(16).padStart(2, '0');

async function processImage(mediaId: string, input: Buffer) {
  const base = sharp(input, { failOn: 'error' }).rotate(); // honour EXIF orientation
  const meta = await base.metadata();
  const variants: Record<string, { key: string; width: number; height: number }> = {};

  for (const v of VARIANTS) {
    const { data, info } = await base
      .clone()
      .resize({ width: v.width, withoutEnlargement: true })
      .webp({ quality: v.quality })
      .toBuffer({ resolveWithObject: true });
    const key = `media/${mediaId}/${v.name}.webp`;
    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: key,
        Body: data,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    variants[v.name] = { key, width: info.width, height: info.height };
  }

  const { dominant } = await base.clone().stats();
  const tiny = await base.clone().resize(24).blur(1.2).webp({ quality: 40 }).toBuffer();

  return {
    width: variants.large.width,
    height: variants.large.height,
    dominant: `#${hex(dominant.r)}${hex(dominant.g)}${hex(dominant.b)}`,
    lqip: `data:image/webp;base64,${tiny.toString('base64')}`,
    variants,
    format: meta.format,
  };
}

export const handler = async (event: S3Event) => {
  for (const record of event.Records) {
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, ' '));
    const [, mediaId] = key.split('/'); // uploads/<mediaId>/<filename>
    if (!mediaId) continue;
    const started = Date.now();

    try {
      const obj = await s3.send(new GetObjectCommand({ Bucket: record.s3.bucket.name, Key: key }));
      const input = Buffer.from(await obj.Body!.transformToByteArray());
      const isPdf = obj.ContentType === 'application/pdf';

      if (isPdf) {
        if (input.subarray(0, 5).toString() !== '%PDF-') throw new Error('Not a valid PDF');
        await report({ mediaId, status: 'ready' });
      } else {
        await report({ mediaId, status: 'ready', ...(await processImage(mediaId, input)) });
      }
      console.log(JSON.stringify({ msg: 'processed', mediaId, key, bytes: input.length, ms: Date.now() - started }));
    } catch (err) {
      console.error(JSON.stringify({ msg: 'processing failed', mediaId, key, error: String(err) }));
      await report({ mediaId, status: 'failed', error: String(err).slice(0, 300) }).catch(() => undefined);
    }
  }
};
