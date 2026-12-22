import { S3Client } from '@aws-sdk/client-s3';
import { mediaStorage } from './r2';
import { privateMediaKey, privateStorage } from './r2-private';

const id = '023c25aa-50a2-4e41-b43e-21b171562ab9';
const proof = `shop-proofs/${id}/${id}.jpg`;
const request = `product-requests/${id}/${id}-original.webp`;
const product = `products/${id}/${id}-card.webp`;
const config = {
  R2_ACCOUNT_ID: 'a'.repeat(32),
  R2_BUCKET: 'public-media',
  R2_PRIVATE_BUCKET: 'private-files',
  R2_PRIVATE_ACCESS_KEY_ID: 'example',
  R2_PRIVATE_SECRET_ACCESS_KEY: 'example',
};
const disk = () => ({ put: jest.fn(), get: jest.fn(), delete: jest.fn() });

describe('Private file storage', () => {
  let send: jest.SpyInstance;
  type Command = { input: { Bucket: string }; constructor: { name: string } };
  const sent = () =>
    (send.mock.calls as [Command][]).map(([c]) => ({
      name: c.constructor.name,
      ...c.input,
    }));

  beforeEach(() => {
    send = jest.spyOn(S3Client.prototype, 'send');
    send.mockResolvedValue({
      Body: {
        transformToByteArray: () => Promise.resolve(new Uint8Array([1, 2])),
      },
    });
  });
  afterEach(() => send.mockRestore());

  it('takes only the keys the app itself makes', () => {
    for (const ext of ['jpg', 'png', 'webp', 'heic', 'pdf'])
      expect(privateMediaKey(`shop-proofs/${id}/${id}.${ext}`)).toBe(true);
    expect(privateMediaKey(request)).toBe(true);
    for (const key of [
      product,
      `banners/${id}.webp`,
      `shop-proofs/${id}/../${id}.jpg`,
      `shop-proofs/${id}/${id}.html`,
      `shop-proofs/${id}/${id}.jpg\n`,
      `x/shop-proofs/${id}/${id}.jpg`,
      `shop-proofs/${id}.jpg`,
      '../../etc/passwd',
      '',
    ])
      expect(privateMediaKey(key)).toBe(false);
  });

  it('puts a proof in the private bucket, uncached, and never over another', async () => {
    const local = disk();
    await privateStorage(local, config).put(proof, Buffer.from('x'));
    expect(sent()).toEqual([
      expect.objectContaining({
        name: 'PutObjectCommand',
        Bucket: 'private-files',
        Key: proof,
        ContentType: 'image/jpeg',
        CacheControl: 'private, no-store',
        IfNoneMatch: '*',
      }),
    ]);
    expect(local.put).not.toHaveBeenCalled();
  });

  it('never sends a buyer file to the public bucket, whichever way they are stacked', async () => {
    const both = mediaStorage(privateStorage(disk(), config), {
      R2_ACCOUNT_ID: config.R2_ACCOUNT_ID,
      R2_ACCESS_KEY_ID: 'example',
      R2_SECRET_ACCESS_KEY: 'example',
      R2_BUCKET: 'public-media',
      R2_PUBLIC_URL: 'https://media.example.com',
    });
    for (const key of [proof, request, product])
      await both.put(key, Buffer.from('x'));
    expect(sent().map((c) => c.Bucket)).toEqual([
      'private-files',
      'private-files',
      'public-media',
    ]);
  });

  it('reads the bytes back', async () => {
    const bytes = await privateStorage(disk(), config).get(proof);
    expect([...bytes]).toEqual([1, 2]);
  });

  it('refuses to delete a payment proof, and still deletes a request photo', async () => {
    const storage = privateStorage(disk(), config);
    await expect(storage.delete(proof)).rejects.toThrow('never deleted');
    expect(send).not.toHaveBeenCalled();
    await storage.delete(request);
    expect(sent()[0]).toMatchObject({
      name: 'DeleteObjectCommand',
      Bucket: 'private-files',
    });
  });

  it('a failed save is an error, never a quiet copy on the disk', async () => {
    const local = disk();
    send.mockRejectedValue(new Error('R2 is down'));
    await expect(
      privateStorage(local, config).put(proof, Buffer.from('x')),
    ).rejects.toThrow('R2 is down');
    expect(local.put).not.toHaveBeenCalled();
  });

  it('refuses to start on half a configuration or on the public bucket', () => {
    for (const key of [
      'R2_ACCOUNT_ID',
      'R2_PRIVATE_BUCKET',
      'R2_PRIVATE_ACCESS_KEY_ID',
      'R2_PRIVATE_SECRET_ACCESS_KEY',
    ])
      expect(() => privateStorage(disk(), { ...config, [key]: '' })).toThrow(
        'Incomplete',
      );
    expect(() =>
      privateStorage(disk(), { ...config, R2_PRIVATE_BUCKET: 'public-media' }),
    ).toThrow('must not be the public one');
  });

  it('without a private bucket everything stays where it was', () => {
    const local = disk();
    expect(privateStorage(local, { R2_ACCOUNT_ID: 'x', R2_BUCKET: 'y' })).toBe(
      local,
    );
  });
});
