import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import type { CSSProperties } from 'react';
import { Suspense } from 'react';
import { SearchBox } from '@/components/layout/header-search';
import { Forward } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { HeroMotion } from './hero-motion';
import { Tach } from './tach';

const STREAKS = [-170, -150, -128, -100, -62, -35, -14, 12, 30, 152, 168, 190, 205];

/**
 * The dashboard at night: sky, road grid, speed streaks, brand watermark, and
 * a static hero headset visual framed by the rev counter.
 */
export async function Hero({ title, lead }: { title: string; lead: string }) {
  const t = await getTranslations();
  return (
    <section className="hero-band relative overflow-hidden" aria-labelledby="hero-title">
      <HeroMotion>
        <div className="h-sky" aria-hidden="true" />
        <div className="h-road" aria-hidden="true">
          <i />
        </div>
        <div className="h-streaks" aria-hidden="true">
          {STREAKS.map((a, i) => (
            <span key={a} style={{ transform: `rotate(${a}deg)`, '--d': `${1.4 + (i % 4) * 0.35}s`, '--dl': `-${(i * 0.37).toFixed(2)}s` } as CSSProperties} />
          ))}
        </div>
        <div className="h-ghost" aria-hidden="true">
          {'S&F'}
        </div>
        <div className="h-txt">
          <span className="moto-label only-ph" dir="ltr">{'S&F MOTO'}</span>
          <h1 id="hero-title" className="disp">
            {title}
          </h1>
          <p>{lead}</p>
        </div>
        <div className="h-dash" data-dash>
          <Tach rest={3.4} unit={t('home.tachUnit')} />
          <div className="h-art">
            <Image src="/images/hero-headset.png" alt={t('home.heroImageAlt')} fill sizes="(min-width: 900px) 360px, 210px" priority />
          </div>
          <div className="callout c2" aria-hidden="true">
            <b>{t('home.calloutOriginal')}</b>
          </div>
        </div>
        <div className="h-buy">
          <Link href="/products" className="btn btn-red">
            <span className="only-desk">{t('home.browseCta')}</span>
            <span className="only-ph">{t('nav.shopNow')}</span>
            <Forward />
          </Link>
          <Link href="/track" className="btn btn-ghost only-desk">
            {t('nav.track')}
          </Link>
        </div>
        <Suspense fallback={null}>
          <SearchBox variant="hero" />
        </Suspense>
      </HeroMotion>
    </section>
  );
}
