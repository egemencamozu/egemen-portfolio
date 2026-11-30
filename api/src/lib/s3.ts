import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from './config.js';

let client: S3Client | undefined;

// Credentials come from AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY app settings,
// which are Key Vault references resolved by the platform.
const s3 = () => (client ??= new S3Client({ region: config.region }));

export const presignUpload = (key: string, contentType: string, contentLength: number) =>
  getSignedUrl(
    s3(),
    new PutObjectCommand({ Bucket: config.bucket, Key: key, ContentType: contentType, ContentLength: contentLength }),
    { expiresIn: 600, signableHeaders: new Set(['content-type', 'content-length']) },
  );

export const presignDownload = (key: string, expiresIn = 3600, downloadName?: string) =>
  getSignedUrl(
    s3(),
    new GetObjectCommand({
      Bucket: config.bucket,
      Key: key,
      ...(downloadName ? { ResponseContentDisposition: `attachment; filename="${downloadName}"` } : {}),
    }),
    { expiresIn },
  );
