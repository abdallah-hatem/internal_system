'use client';

import * as SelectPrimitive from '@radix-ui/react-select';
import { useLocale } from 'next-intl';
import { type ReactNode, useEffect, useRef, useState } from 'react';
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
  const [open, setOpen] = useState(false);
  // A finger's press closes the open list as it lands, and its click then arrives on the button, which would open the
  // list again. So each press notes whether the list was open when it began, and such a click opens nothing.
  const beganOpen = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Closing gives the button its focus back, which a browser may show as the keyboard's. `data-pressed` says it is not.
    const began = () => { beganOpen.current = open; button.current?.setAttribute('data-pressed', ''); };
    const typed = () => button.current?.removeAttribute('data-pressed');
    document.addEventListener('pointerdown', began, true);
    document.addEventListener('keydown', typed, true);
    return () => {
      document.removeEventListener('pointerdown', began, true);
      document.removeEventListener('keydown', typed, true);
    };
  }, [open]);
  // The library closes an open list when the window changes size. On a phone that is the browser's own bar growing or
  // shrinking for a moment after a scroll, so a list opened just then shut by itself. It follows its button anyway.
  const change = (next: boolean) => {
    if (next || window.event?.type !== 'resize') setOpen(next);
  };
  return (
    <SelectPrimitive.Root open={open} onOpenChange={change} dir={dir} name={name} value={value} onValueChange={onValueChange} required={required} disabled={!options.length}>
      <SelectPrimitive.Trigger
        ref={button}
        id={id}
        className={`in shop-select${invalid ? ' bad' : ''}${className ? ` ${className}` : ''}`}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={(e) => {
          if (beganOpen.current) e.preventDefault();
          beganOpen.current = false;
        }}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon asChild>
          <Icon name="caretDown" weight="bold" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content data-trigger={id} className="shop-options" position="popper" align="start" sideOffset={6} collisionPadding={18}>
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
