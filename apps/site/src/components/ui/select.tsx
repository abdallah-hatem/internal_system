import type { SelectHTMLAttributes } from 'react';
import { Icon } from './icons';

/**
 * The shop's select: the platform picker (best on a phone) inside a field
 * drawn by the design — solid surface, 54px, label kept outside.
 */
export function Select({
  options,
  placeholder,
  className,
  invalid,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string; invalid?: boolean }) {
  return (
    <div className={`in${invalid ? ' bad' : ''}${className ? ` ${className}` : ''}`}>
      <select {...props} aria-invalid={invalid || undefined}>
        {placeholder !== undefined && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="caretDown" weight="bold" />
    </div>
  );
}
