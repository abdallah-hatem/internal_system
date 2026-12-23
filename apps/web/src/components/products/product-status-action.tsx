'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { localName } from '@/lib/localized-name';
import { useQueryClient } from '@tanstack/react-query';
import { Power, PowerOff } from '@/components/ui/icons';

import { api } from '@/lib/api';
import { useCan } from '@/lib/can';
import { isOffered } from '@/lib/product-status';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-with-effects';

/**
 * Deactivate / Reactivate a product, after a short confirm that says what it
 * does (BUSINESS_LOGIC §3, DECIDED 2026-10-14). One definition, rendered on
 * the product page (`look="button"`) and in each row of the products list
 * (`look="icon"` on a wide screen, `look="text"` on a phone card).
 *
 * Only a core partner sees it — `PUT /products/:id/status` carries
 * @Roles('CORE_PARTNER'). The dialog portals to the body, so it never sits
 * inside a row's or a form's markup.
 */
export function ProductStatusAction({
  product,
  look,
}: {
  product: { id: string; name: string; nameAr?: string | null; status?: string | null };
  look: 'button' | 'icon' | 'text';
}) {
  const t = useTranslations('products');
  const te = useTranslations('common.effect');
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const may = useCan('product.setStatus');
  const [open, setOpen] = useState(false);

  const active = isOffered(product);
  const shownName = localName(product, useLocale());
  const next = active ? 'INACTIVE' : 'ACTIVE';
  const label = active ? t('deactivate') : t('reactivate');

  const change = async () => {
    await api.put(`/products/${product.id}/status`, { status: next });
    // Every picker reads ['products'], so a switched-off product leaves
    // them (and a reactivated one returns) without a reload.
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['products'] }),
      queryClient.invalidateQueries({ queryKey: ['product', product.id] }),
    ]);
    setOpen(false);
    toast(active ? t('deactivated', { name: shownName }) : t('reactivated', { name: shownName }), 'success');
  };

  if (!may) return null;

  const Icon = active ? PowerOff : Power;
  const trigger =
    look === 'icon' ? (
      <button
        type="button"
        data-testid="status-action"
        onClick={() => setOpen(true)}
        aria-label={label}
        title={label}
        className={`p-1.5 rounded-lg transition-colors cursor-pointer text-muted-foreground ${
          active ? 'hover:text-destructive hover:bg-destructive/10' : 'hover:text-success hover:bg-success/10'
        }`}
      >
        <Icon className="h-4 w-4" />
      </button>
    ) : look === 'text' ? (
      <button
        type="button"
        data-testid="status-action"
        onClick={() => setOpen(true)}
        className={`flex items-center gap-1 text-xs text-muted-foreground px-2 py-1 rounded cursor-pointer ${
          active ? 'hover:text-destructive' : 'hover:text-success'
        }`}
      >
        <Icon className="h-3.5 w-3.5" /> {label}
      </button>
    ) : (
      <Button
        type="button"
        variant="outline"
        data-testid="status-action"
        onClick={() => setOpen(true)}
        className={`min-h-11 sm:min-h-9 rounded-lg ${active ? 'text-destructive hover:text-destructive' : 'text-success hover:text-success'}`}
      >
        <Icon className="h-4 w-4" aria-hidden />
        {label}
      </Button>
    );

  return (
    <>
      {trigger}
      {open && (
        <ConfirmDialog
          title={active ? t('deactivateTitle', { name: shownName }) : t('reactivateTitle', { name: shownName })}
          effects={
            active
              ? [
                  { ends: true, label: te('stops'), text: t('deactivateStops') },
                  { label: te('stays'), text: t('deactivateShelf') },
                  { label: te('stays'), text: t('deactivateHistory') },
                ]
              : [{ label: te('goesBack'), text: t('reactivateBack') }]
          }
          destructive={active}
          confirmLabel={label}
          failed={t('statusChangeFailed')}
          refusalTestId="status-refusal"
          onConfirm={change}
          onClose={() => setOpen(false)}
        >
          {active && <p className="text-xs text-muted-foreground">{t('deactivateAgain')}</p>}
        </ConfirmDialog>
      )}
    </>
  );
}
