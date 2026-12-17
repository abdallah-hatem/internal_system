import type { ReactNode } from 'react';

/** One choice of a radio group, drawn as a card (payment method). The real radio sits over it for keyboard and screen readers. */
export function RadioCard({
  name,
  value,
  checked,
  disabled,
  onPick,
  icon,
  title,
  body,
  note,
}: {
  name: string;
  value: string;
  checked: boolean;
  disabled?: boolean;
  onPick: () => void;
  icon: ReactNode;
  title: string;
  body: string;
  note?: string | null;
}) {
  return (
    <label className="pay-opt" data-testid={`pay-${value}`}>
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={onPick} />
      <span className="pi">{icon}</span>
      <span className="tx">
        <b>{title}</b>
        <span>{body}</span>
        {note && <span className="why">{note}</span>}
      </span>
      <span className="rd" aria-hidden="true" />
    </label>
  );
}
