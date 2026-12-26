import { afterEach, describe, expect, it, vi } from 'vitest';
import { pairedStore, storeAddress } from './paired-store';

const at = (hostname: string) => vi.stubGlobal('window', { location: { hostname } });
afterEach(() => vi.unstubAllGlobals());

describe('the store an office belongs to', () => {
  it.each([
    ['admin.sfmotostore.com', 'https://sfmotostore.com', 'https://sfmotostore.com'],
    // The practice store shows no page in the live editor's frame, but its own devices are stopped by its own link.
    ['practice-admin.sfmotostore.com', null, 'https://practice.sfmotostore.com'],
    ['localhost', 'http://localhost:3002', 'http://localhost:3002'],
    ['admin.sfmotostore.com.example.net', null, null],
    ['somewhere.example', null, null],
  ])('%s', (host, framed, address) => {
    at(host);
    expect(pairedStore()).toBe(framed);
    expect(storeAddress()).toBe(address);
  });
});
