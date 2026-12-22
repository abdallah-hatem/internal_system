import { LocalDiskStorage } from './storage';

describe('LocalDiskStorage path safety', () => {
  it('still refuses a key that escapes the upload directory', () => {
    // The traversal guard predates this change and must survive it.
    const storage = new LocalDiskStorage();
    return expect(storage.get('../../../etc/passwd')).rejects.toThrow(
      /escapes/,
    );
  });
});
