'use client';

import { Fragment } from 'react';
import { SHOP_LEFT_STEPS, type ShopLeftStep, type ShopStats } from '@/shared-contract/shop-stats';
import { Bar, Block } from './parts';
import type { StatWords } from './words';

/**
 * From visit to order: the six steps in the order a buyer meets them, each as long as the visits that got that far.
 * The pale part of a bar is who was still there one step before, so the largest loss is the widest pale piece.
 */
export function PathToOrder({ stats, words, onSeeLeft }: { stats: ShopStats; words: StatWords; onSeeLeft: (step: ShopLeftStep) => void }) {
  const { t, count } = words;
  const all = stats.steps[0]?.reached ?? 0;
  const listed = (step: string): step is ShopLeftStep => (SHOP_LEFT_STEPS as readonly string[]).includes(step);
  return (
    <Block id="path-to-order" testId="path-to-order" title={t('path.title')} hint={t('path.hint')}>
      <ol className="@container">
        {stats.steps.map(({ step, reached, left }, i) => (
          <li
            key={step}
            data-testid={`step-${step}`}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-b border-border py-2.5 last:border-b-0 @min-[44rem]:grid-cols-[13rem_minmax(0,1fr)_7rem_10rem]"
          >
            <span className="min-w-0 text-sm font-semibold text-card-foreground">{t(`step.${step}`)}</span>
            <Bar
              part={reached}
              whole={all}
              ghost={stats.steps[i - 1]?.reached}
              className="col-span-full row-start-2 h-3 @min-[44rem]:col-span-1 @min-[44rem]:col-start-2 @min-[44rem]:row-start-1 @min-[44rem]:h-4"
            />
            <span className="text-end tabular-nums @min-[44rem]:col-start-3 @min-[44rem]:row-start-1">
              <span className="font-display text-xl font-extrabold leading-none text-card-foreground">{count(reached)}</span>{' '}
              <span className="text-xs text-muted-foreground">{words.share(reached, all)}</span>
            </span>
            <span className="col-span-full text-sm text-muted-foreground @min-[44rem]:col-span-1 @min-[44rem]:col-start-4 @min-[44rem]:row-start-1 @min-[44rem]:text-end">
              {step !== 'ordered' && left > 0 && (
                <Fragment>
                  {listed(step) ? (
                    <button
                      type="button"
                      onClick={() => onSeeLeft(step)}
                      aria-label={t('path.seeLeft', { count: left })}
                      className="-mx-2 min-h-11 cursor-pointer rounded-lg px-2 font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring @min-[44rem]:min-h-0"
                    >
                      {t('path.left', { count: count(left) })}
                    </button>
                  ) : (
                    t('path.left', { count: count(left) })
                  )}
                </Fragment>
              )}
            </span>
          </li>
        ))}
      </ol>
      {stats.here > 0 && <p className="mt-3 text-sm text-muted-foreground">{t('path.here', { count: stats.here })}</p>}
    </Block>
  );
}
