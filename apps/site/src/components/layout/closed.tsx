import { getTranslations } from 'next-intl/server';
import { Icon } from '@/components/ui/icons';
import { WORDMARK } from '@/lib/drawn-words';
import { whatsappLink } from '@/lib/localise';

export async function ClosedBand({ maintenance = false }: { maintenance?: boolean }) {
  const t = await getTranslations('closed');
  return (
    <div className="closed-band" role="status">
      <div className="wrap">
        <Icon name={maintenance ? 'wrench' : 'warning'} />
        {maintenance ? t('maintenanceBand') : t('banner')}
      </div>
    </div>
  );
}

function Brand() {
  return (
    <span className="brand" aria-hidden="true">
      <span className="brand-bars" />
      <span className="brand-word">{WORDMARK}</span>
    </span>
  );
}

/** Under the minimal header: the shop's brand is already above, so this is the message and the way to reach us. */
export async function MaintenancePage({ whatsapp }: { whatsapp: string }) {
  const t = await getTranslations('closed');
  const tf = await getTranslations('footer');
  const wa = whatsappLink(whatsapp, '');
  return (
    <main id="main" className="wrap center-page under-hd">
      <span className="maint-ic" aria-hidden="true">
        <Icon name="wrench" />
      </span>
      <h1 className="disp page-h">{t('maintenanceTitle')}</h1>
      <p className="lead max-w-[44ch]">{t('maintenanceBody')}</p>
      {wa && (
        <a className="btn btn-wa" href={wa} target="_blank" rel="noopener noreferrer">
          <Icon name="whatsapp" className="text-wa" />
          {tf('contact')}
        </a>
      )}
    </main>
  );
}

export async function ShopDown() {
  const t = await getTranslations('error');
  return (
    <main id="main" className="wrap center-page min-h-dvh">
      <Brand />
      <h1 className="disp page-h">{t('title')}</h1>
      <p className="lead max-w-[44ch]">{t('body')}</p>
    </main>
  );
}
