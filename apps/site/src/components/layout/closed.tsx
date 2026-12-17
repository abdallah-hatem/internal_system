import { getTranslations } from 'next-intl/server';
import { Icon } from '@/components/ui/icons';
import { whatsappLink } from '@/lib/localise';

export async function ClosedBand() {
  const t = await getTranslations('closed');
  return (
    <div className="closed-band" role="status">
      <div className="wrap">
        <Icon name="warning" />
        {t('banner')}
      </div>
    </div>
  );
}

function Brand() {
  return (
    <span className="brand" aria-hidden="true">
      <span className="brand-bars" />
      <span className="brand-word">{'S&F'}</span>
    </span>
  );
}

export async function MaintenancePage({ whatsapp }: { whatsapp: string }) {
  const t = await getTranslations('closed');
  const tf = await getTranslations('footer');
  const wa = whatsappLink(whatsapp, '');
  return (
    <main id="main" className="wrap center-page min-h-dvh">
      <Brand />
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
