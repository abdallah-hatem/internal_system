import { getLocale, getTranslations } from 'next-intl/server';
import { available } from '@/lib/shop-auth';
import { Icon } from '@/components/ui/icons';

export async function SignIn({ checkout = false }: { checkout?: boolean }) {
  const locale = await getLocale();
  const t = await getTranslations('account');
  const configured = available('google') || available('apple');
  return (
    <div className="grid gap-3">
      {(['google', 'apple'] as const).map((provider) => (
        <form key={provider} method="post" action={'/api/account/start?provider=' + provider + '&locale=' + locale + (checkout ? '&next=checkout' : '')}>
          <button data-stat={'sign_in_' + provider} disabled={!available(provider)}
            className={'provider ' + provider}>
            <Icon name={provider} weight="fill" />{t(provider)}
          </button>
        </form>
      ))}
      {!configured && <p className="text-center text-sm text-mut">{t('unavailable')}</p>}
    </div>
  );
}
