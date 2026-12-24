'use client';

import * as SelectPrimitive from '@radix-ui/react-select';
import { useLocale } from 'next-intl';
import type { ReactNode } from 'react';
import { Icon } from './icons';

interface SelectProps {
  id: string;
  name?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: ReactNode;
  className?: string;
  invalid?: boolean;
  required?: boolean;
  'aria-describedby'?: string;
}

export function Select({ id, name, value, onValueChange, options, placeholder, className, invalid, required, 'aria-describedby': describedBy }: SelectProps) {
  const dir = useLocale() === 'ar' ? 'rtl' : 'ltr';
  return (
    <SelectPrimitive.Root dir={dir} name={name} value={value} onValueChange={onValueChange} required={required} disabled={!options.length}>
      <SelectPrimitive.Trigger
        id={id}
        className={`in shop-select${invalid ? ' bad' : ''}${className ? ` ${className}` : ''}`}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon asChild>
          <Icon name="caretDown" weight="bold" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content data-trigger={id} className="shop-options" position="popper" align="start" sideOffset={6} collisionPadding={12}>
          <SelectPrimitive.Viewport className="shop-options-list scrollbar-clean">
            {options.map((option) => (
              <SelectPrimitive.Item className="shop-option" key={option.value} value={option.value}>
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator>
                  <Icon name="check" weight="bold" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
