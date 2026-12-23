import { describe, expect, it } from 'vitest';
import { mailHref, telHref, whatsappHref } from './reach';

describe('calling', () => {
  it.each([
    ['+86 571 1234 5678', 'tel:+8657112345678'],
    ['010-1234 5678', 'tel:01012345678'],
    ['(02) 25501000', 'tel:0225501000'],
  ])('%s', (typed, href) => expect(telHref(typed)).toBe(href));

  it.each(['', '   ', null, undefined, 'ask Leo', '12'])('%s is not a number to call', (typed) =>
    expect(telHref(typed)).toBeNull());
});

describe('WhatsApp', () => {
  it.each([
    ['+971 50 123 4567', 'https://wa.me/971501234567'],
    ['00971501234567', 'https://wa.me/971501234567'],
    ['8613800138000', 'https://wa.me/8613800138000'],
    // Written the way everybody here writes it.
    ['01012345678', 'https://wa.me/201012345678'],
    ['010 1234 5678', 'https://wa.me/201012345678'],
  ])('%s', (typed, href) => expect(whatsappHref(typed)).toBe(href));

  // Without a country it could be anybody's number: a stranger would get the message.
  it.each(['050 123 4567', '5012345', '0225501000', '13800138000', '+97', '', null, 'leo_chen'])('%s opens nobody', (typed) =>
    expect(whatsappHref(typed)).toBeNull());
});

describe('email', () => {
  it('takes an address and nothing else', () => {
    expect(mailHref(' sales@example.com ')).toBe('mailto:sales@example.com');
    for (const typed of ['', 'sales', 'a@', '@b.com', 'a b@c.com', null]) expect(mailHref(typed)).toBeNull();
  });
});
