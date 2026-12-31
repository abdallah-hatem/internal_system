'use client';

import { useTranslations } from 'next-intl';
import type { ShopCustomerKind } from '@/shared-contract/shop';
import { AppleLogo, GoogleLogo, Phone, User, type IconComponent } from '@/components/ui/icons';
import { cn } from '@/lib/utils';

export const KIND_ICON: Record<ShopCustomerKind, IconComponent> = {
  GOOGLE: GoogleLogo,
  APPLE: AppleLogo,
  GUEST: Phone,
  ACCOUNT: User,
};

/** How a buyer came to the store: Google, Apple, or a guest with a phone (§24, 2026-12-31). */
export function KindMark({ kind, className }: { kind: ShopCustomerKind; className?: string }) {
  const t = useTranslations('storeCustomers');
  const Icon = KIND_ICON[kind];
  return (
    <span
      data-testid="kind-mark"
      data-kind={kind}
      title={t(`kindTitle.${kind}`)}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-foreground',
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      {t(`kind.${kind}`)}
    </span>
  );
}
