import { mediaConfig } from '../../config/media';
import {
  S3Client,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import type { StorageAdapter } from './storage';

// Only server-generated WebP derivatives may enter the public bucket.
export function publicMediaKey(key: string): boolean {
  return /^(?:products\/[a-f0-9-]{36}\/[a-f0-9-]{36}-(?:original|card|thumb)|banners\/[a-f0-9-]{36})\.webp$/.test(
    key,
  );
}

export function mediaUrl(key: string, fallback: string): string {
  const origin = mediaConfig().R2_PUBLIC_URL;
  return origin && publicMediaKey(key) ? origin + '/' + key : fallback;
}

export function mediaStorage(
  privateFiles: StorageAdapter,
  config: Partial<ReturnType<typeof mediaConfig>> = mediaConfig(),
): StorageAdapter {
  const {
    R2_ACCOUNT_ID: account,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
    R2_BUCKET: Bucket,
    R2_PUBLIC_URL: origin,
  } = config;
  if (!account && !accessKeyId && !secretAccessKey && !Bucket && !origin)
    return privateFiles;
  if (
    !account ||
    !/^[a-f0-9]{32}$/.test(account) ||
    !accessKeyId ||
    !secretAccessKey ||
    !Bucket ||
    !origin ||
    !/^https:\/\/[a-z0-9.-]+$/.test(origin)
  ) {
    throw new Error('Incomplete R2 media configuration');
  }
  const client = new S3Client({
    region: 'auto',
    endpoint: 'https://' + account + '.r2.cloudflarestorage.com',
    credentials: { accessKeyId, secretAccessKey },
  });
  return {
    async put(Key, Body) {
      if (!publicMediaKey(Key)) return privateFiles.put(Key, Body);
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key,
          Body,
          ContentType: 'image/webp',
          CacheControl: 'public, max-age=86400, s-maxage=604800, immutable',
          IfNoneMatch: '*',
        }),
      );
    },
    async get(Key) {
      if (!publicMediaKey(Key)) return privateFiles.get(Key);
      const { Body } = await client.send(new GetObjectCommand({ Bucket, Key }));
      if (!Body) throw new Error('Missing R2 image');
      return Buffer.from(await Body.transformToByteArray());
    },
    async delete(Key) {
      if (!publicMediaKey(Key)) return privateFiles.delete(Key);
      await client.send(new DeleteObjectCommand({ Bucket, Key }));
    },
  };
}
