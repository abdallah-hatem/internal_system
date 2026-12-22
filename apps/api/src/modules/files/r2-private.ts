import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { privateMediaConfig } from '../../config/media';
import type { StorageAdapter } from './storage';

/**
 * Buyers' payment screenshots and shops' request photos, in a bucket with no
 * public address (owner, 2026-12-22). They are read only through the API's own
 * guarded routes, never by a link: a screenshot can show a name, a phone and a
 * bank account.
 */
const UUID = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const PROOF = new RegExp(
  `^shop-proofs/${UUID}/${UUID}\\.(jpg|png|webp|heic|pdf)$`,
);
const REQUEST = new RegExp(
  `^product-requests/${UUID}/${UUID}-(?:original|card|thumb)\\.webp$`,
);
const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  pdf: 'application/pdf',
};

export function privateMediaKey(key: string): boolean {
  return PROOF.test(key) || REQUEST.test(key);
}

export function privateStorage(
  fallback: StorageAdapter,
  config: Partial<ReturnType<typeof privateMediaConfig>> = privateMediaConfig(),
): StorageAdapter {
  const {
    R2_ACCOUNT_ID: account,
    R2_PRIVATE_BUCKET: Bucket,
    R2_PRIVATE_ACCESS_KEY_ID: accessKeyId,
    R2_PRIVATE_SECRET_ACCESS_KEY: secretAccessKey,
  } = config;
  if (!Bucket && !accessKeyId && !secretAccessKey) return fallback;
  if (
    !account ||
    !/^[a-f0-9]{32}$/.test(account) ||
    !Bucket ||
    !accessKeyId ||
    !secretAccessKey
  ) {
    throw new Error('Incomplete private R2 configuration');
  }
  // Everything in the public bucket opens for anyone with the link.
  if (Bucket === config.R2_BUCKET) {
    throw new Error('The private R2 bucket must not be the public one');
  }
  const client = new S3Client({
    region: 'auto',
    endpoint: 'https://' + account + '.r2.cloudflarestorage.com',
    credentials: { accessKeyId, secretAccessKey },
  });
  return {
    async put(Key, Body) {
      if (!privateMediaKey(Key)) return fallback.put(Key, Body);
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key,
          Body,
          ContentType: TYPES[Key.slice(Key.lastIndexOf('.') + 1)],
          CacheControl: 'private, no-store',
          // A second upload is a new file; it never replaces an earlier one.
          IfNoneMatch: '*',
        }),
      );
    },
    async get(Key) {
      if (!privateMediaKey(Key)) return fallback.get(Key);
      const { Body } = await client.send(new GetObjectCommand({ Bucket, Key }));
      if (!Body) throw new Error('Missing private R2 file');
      return Buffer.from(await Body.transformToByteArray());
    },
    async delete(Key) {
      if (!privateMediaKey(Key)) return fallback.delete(Key);
      // Evidence of a payment. Nothing in the app removes one.
      if (PROOF.test(Key)) throw new Error('A payment proof is never deleted');
      await client.send(new DeleteObjectCommand({ Bucket, Key }));
    },
  };
}
