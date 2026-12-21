import type { PrismaService } from '../../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { ProductsService } from './products.service';

/**
 * The Categories tab's page of root cards (`roots=true`, v2 2026-12-17): each
 * root carries its whole branch, so a grandchild is on its root's card. With
 * only the direct children it was on no card at all.
 */

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cat = (n: number, name: string, parent: number | null) => ({
  id: id(n),
  name,
  nameAr: null,
  parentId: parent === null ? null : id(parent),
  _count: { products: 0, children: 0 },
  children: [],
});

const CATEGORIES = [
  cat(1, 'A Parent', null),
  cat(2, 'A Child', 1),
  cat(3, 'A Grandchild', 2),
  cat(4, 'A Great-grandchild', 3),
  cat(5, 'B Other', null),
  cat(6, 'B Other child', 5),
  cat(7, 'C Lonely', null),
];

function service() {
  const prisma = {
    category: {
      findMany: () => Promise.resolve(CATEGORIES.map((c) => ({ ...c }))),
    },
  } as unknown as PrismaService;
  return new ProductsService(
    prisma,
    {} as AuditService,
    {} as NotificationsService,
  );
}

interface Row {
  id: string;
  name: string;
  depth: number;
  children: Row[];
}
type Query = Parameters<ProductsService['categoryPage']>[0];
const pageOf = async (query: Query) =>
  (await service().categoryPage(query)).data as unknown as Row[];
const descendants = (row: Row): Row[] =>
  row.children.flatMap((child) => [child, ...descendants(child)]);
const names = (rows: Row[]) => rows.map((r) => r.name);

describe('Categories page, one card per root', () => {
  it('a root carries every subcategory under it, in tree order with its depth', async () => {
    const rows = await pageOf({ roots: 'true', limit: 20 });
    expect(names(rows)).toEqual(['A Parent', 'B Other', 'C Lonely']);
    expect(descendants(rows[0]).map((c) => [c.name, c.depth])).toEqual([
      ['A Child', 1],
      ['A Grandchild', 2],
      ['A Great-grandchild', 3],
    ]);
    expect(names(rows[1].children)).toEqual(['B Other child']);
    expect(rows[2].children).toEqual([]);
  });

  it('pages by roots only: a deep branch never pushes a root off its page', async () => {
    const first = await pageOf({ roots: 'true', limit: 2 });
    expect(names(first)).toEqual(['A Parent', 'B Other']);
  });

  it('a branch is never shared: no subcategory appears under two roots', async () => {
    const rows = await pageOf({ roots: 'true', limit: 20 });
    const seen = rows.flatMap((r) => descendants(r).map((c) => c.id));
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(4);
  });

  it('a collapsed parent still hides its branch from its card', async () => {
    const rows = await pageOf({ roots: 'true', limit: 20, collapsed: id(2) });
    expect(names(descendants(rows[0]))).toEqual(['A Child']);
  });

  it('without roots the list is the flat tree, as before', async () => {
    const rows = await pageOf({ limit: 20 });
    expect(names(rows)).toEqual([
      'A Parent',
      'A Child',
      'A Grandchild',
      'A Great-grandchild',
      'B Other',
      'B Other child',
      'C Lonely',
    ]);
  });
});
