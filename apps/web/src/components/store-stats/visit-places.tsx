'use client';

import { EmptyState } from '@/components/ui/empty-state';
import { Globe } from '@/components/ui/icons';
import { LatinText } from '@/components/ui/latin-text';
import type { ShopStats } from '@/shared-contract/shop-stats';
import { dotsOf, EGYPT, LABEL_SIZE, MAP_HEIGHT, MAP_WIDTH, NILE } from './egypt-map';
import { Block, CountShare, RankTable } from './parts';
import type { StatWords } from './words';

/** Where visits were (§25, owner 2027-01-02): a map of Egypt, the same cities as a list, and the countries. */
export function VisitPlaces({ stats, words }: { stats: ShopStats; words: StatWords }) {
  const { t, count, share } = words;
  const known = stats.countries.some((c) => c.country);
  const of = (part: number, whole: number) => <CountShare count={count(part)} share={share(part, whole)} />;
  return (
    <Block id="store-places" testId="stats-places" title={t('places.title')} hint={t('places.hint')}>
      {!known ? (
        <EmptyState size="compact" icon={Globe} title={t('places.none')} description={t('places.noneHint')} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-6">
          <div className="min-w-0">
            <EgyptMap stats={stats} words={words} />
            <ul aria-label={t('places.countries')} className="mt-3 flex flex-wrap gap-2 text-sm text-card-foreground">
              {stats.countries.map((c) => (
                <li key={c.country ?? ''} className="rounded-lg bg-muted px-2.5 py-1">
                  {words.country(c.country)} <span className="font-bold tabular-nums">{count(c.visits)}</span>
                </li>
              ))}
            </ul>
          </div>
          <RankTable
            testId="stats-cities"
            label={t('places.cities')}
            nameHeader={t('places.city')}
            icon={Globe}
            empty={t('places.citiesNone')}
            rows={stats.cities}
            rowKey={(r) => r.city ?? ''}
            name={(r) => <LatinText>{words.city(r.city)}</LatinText>}
            weight={(r) => r.visits}
            columns={[
              { key: 'visits', header: t('places.visits'), cell: (r) => of(r.visits, stats.now.visits) },
              { key: 'carts', header: t('places.carts'), cell: (r) => of(r.carts, r.visits) },
              { key: 'ordered', header: t('places.ordered'), cell: (r) => of(r.ordered, r.visits) },
            ]}
          />
        </div>
      )}
    </Block>
  );
}

function EgyptMap({ stats, words }: { stats: ShopStats; words: StatWords }) {
  const dots = dotsOf(stats.cities, (city, visits) => `${words.city(city)} ${words.count(visits)}`);
  return (
    // Left is west in every language.
    <svg
      data-testid="egypt-map"
      role="img"
      aria-label={words.t('places.map')}
      viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
      direction="ltr"
      className="block h-auto w-full rounded-[10px] bg-muted"
    >
      <polygon points={EGYPT} className="fill-card stroke-muted-foreground/50" strokeWidth={1.2} strokeLinejoin="round" />
      {NILE.map((points) => (
        <polyline key={points} points={points} className="fill-none stroke-info/50" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {dots.map((d) => (
        <circle key={d.city} data-testid="map-dot" cx={d.x} cy={d.y} r={d.r} className="fill-primary/30 stroke-primary" strokeWidth={1.5}>
          <title>{`${words.city(d.city)}: ${words.count(d.visits)}`}</title>
        </circle>
      ))}
      {dots.map(
        ({ city, label }) =>
          label && (
            <text
              key={city}
              data-testid="map-label"
              x={label.x}
              y={label.y}
              textAnchor={label.anchor}
              fontSize={LABEL_SIZE}
              paintOrder="stroke"
              strokeWidth={4}
              strokeLinejoin="round"
              className="fill-foreground stroke-card font-semibold"
            >
              {label.text}
            </text>
          ),
      )}
    </svg>
  );
}
