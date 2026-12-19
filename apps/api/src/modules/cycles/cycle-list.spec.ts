import { fakeDb } from '../../common/investor-scope-fake-spec';
import { CyclesService } from './cycles.service';
import { ACTIVE_CYCLE_WHERE } from '../analytics/analytics.service';

function service() {
  const db = fakeDb({
    importCycle: [
      { id: 'p', code: 'CYC-1', kind: 'MAIN', status: 'CLOSED' },
      { id: 'old', parentCycleId: 'p', kind: 'REMAINDER', status: 'CANCELLED' },
      { id: 'r', parentCycleId: 'p', kind: 'REMAINDER', status: 'SELLING' },
      { id: 'q', kind: 'MAIN', status: 'SELLING' },
      { id: 's', parentCycleId: 'q', kind: 'REMAINDER', status: 'CLOSED' },
    ],
    cycleParticipant: [
      { cycleId: 'p', investorUserId: 'i' },
      { cycleId: 'r', investorUserId: 'i' },
      { cycleId: 'r', investorUserId: 'j' },
    ],
  });
  return new CyclesService(db as never, {} as never, {} as never);
}

describe('Cycle list and linked remainders', () => {
  it('keeps pickers main-only, but shows open and settled children in the office, never undone ones', async () => {
    const svc = service();
    for (const includeRemainders of [undefined, 'false']) {
      const { data } = await svc.findAll({ includeRemainders });
      expect(data.map((r) => r.id)).toEqual(['p', 'q']);
    }
    const { data } = await svc.findAll({ includeRemainders: 'true' });
    expect(data.map((r) => r.id)).toEqual(['p', 'r', 'q', 's']);
    expect(data[0].remainder?.id).toBe('r');
    expect(data[1]).toMatchObject({ parent: { id: 'p', code: 'CYC-1' } });
    expect(ACTIVE_CYCLE_WHERE).not.toHaveProperty('kind');
  });
  it('filters by own status within the viewer’s cycles and hides other participant rows', async () => {
    const { data } = await service().findAll(
      { includeRemainders: 'true', status: 'SELLING' },
      { id: 'i', role: 'TEMP_INVESTOR' },
    );
    expect(data.map((r) => r.id)).toEqual(['r']);
    expect(data[0].participants).toHaveLength(1);
  });
  it('refuses unrecognized values', async () => {
    await expect(
      service().findAll({ includeRemainders: 'yes' }),
    ).rejects.toMatchObject({ response: { code: 'LIST_FILTER_INVALID' } });
  });
});
