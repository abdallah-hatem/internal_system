import { useCallback } from 'react';
import { useTranslations } from 'next-intl';

/**
 * The families of codes the API sends that a reader should see in words.
 * Each one is a sub-object of the `codes` namespace in en.json / ar.json, keyed
 * by the code exactly as the API sends it (`PARTIALLY_PAID`, `CORE_PARTNER`…).
 *
 * Sources: `apps/api/prisma/schema.prisma` enums (OrderStatus, CycleStatus,
 * UserRole, ShippingCostBasis, CustomerType), plus the string columns whose
 * values the services set — Payment.status (RECORDED/REVERSED), ShipmentLeg.status
 * (PENDING/IN_TRANSIT/PARTLY_ARRIVED/ARRIVED), Payment.method and SaleOrder.channel.
 */
export type CodeKind =
  | 'orderStatus'
  | 'paymentStatus'
  | 'cycleStatus'
  | 'legStatus'
  | 'role'
  | 'paymentMethod'
  | 'costBasis'
  | 'customerType'
  | 'channel'
  // Added by U5's sweep — codes that were still printed raw somewhere.
  | 'poStatus' // PurchaseOrder.status (a string column)
  | 'settlementStatus' // SettlementStatus
  | 'originType' // CycleOriginType
  | 'verificationStatus' // VerificationStatus, and a customer's UNVERIFIED
  | 'movementType' // InventoryMovementType
  | 'movementShort' // the same codes, as the one word a movement ledger's row shows
  | 'referenceType' // InventoryMovement.referenceType
  | 'auditAction' // AuditLog.action
  | 'entityType' // AuditLog.entityType
  // R1b — codes a refusal carries in its params (lib/api-error.ts PARAM_KINDS).
  | 'dateField' // the date assertNotFuture refused (api common/dates.ts DATE_FIELDS)
  // L6 — a manual ledger entry (api common/manual-ledger-categories.ts).
  | 'ledgerCategory'
  | 'ledgerKind'
  | 'ledgerDirection'
  // Why a cycle's funding is locked (api common/funding-lock.ts, 2026-10-18).
  | 'fundingLock'
  // Why a cycle's profit taken can no longer change (api profit-draws, 2026-11-08).
  | 'profitDrawLock'
  // What has happened on a cycle's remainder (api common/cycle-remainder.ts, 2026-12-01).
  | 'remainderActivity'
  // A rider's order on the public shop (packages/shared/src/shop.ts, 2026-12-17).
  | 'shopOrderStatus'
  | 'shopPaymentMethod';

/**
 * Translate an API code for display.
 *
 *   const codeLabel = useCodeLabel();
 *   codeLabel('orderStatus', order.status)     // "Partially paid" / "مدفوع جزئياً"
 *
 * Lookup is exact first, then upper-cased (older payments stored `bank_transfer`).
 * A code with no translation comes back as the code itself — never an empty
 * string — so a new value shows something readable while its key is added.
 * `null`/`undefined`/`''` returns `'—'`.
 */
export function useCodeLabel(): (kind: CodeKind, code: string | null | undefined) => string {
  const t = useTranslations('codes');
  return useCallback(
    (kind: CodeKind, code: string | null | undefined) => {
      if (!code) return '—';
      for (const candidate of [code, code.toUpperCase()]) {
        const key = `${kind}.${candidate}`;
        if (t.has(key)) return t(key);
      }
      return code;
    },
    [t],
  );
}
