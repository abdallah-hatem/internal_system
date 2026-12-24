import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderIntl } from '@/test/render';
import { ContactLinks, SocialLinks } from './contact';

const all = { whatsappNumber: '+20 100 000 0000', phoneNumber: '0100 000 0000', contactEmail: 'shop@example.com' };

describe('how to reach the shop', () => {
  it('opens the dialler and the mail app with what the office typed', () => {
    renderIntl(<ContactLinks config={all} />, 'en');
    expect(screen.getByRole('link', { name: 'Call 0100 000 0000' })).toHaveAttribute('href', 'tel:01000000000');
    expect(screen.getByRole('link', { name: 'Email shop@example.com' })).toHaveAttribute('href', 'mailto:shop@example.com');
    expect(screen.getByRole('link', { name: 'WhatsApp us' }).getAttribute('href')).toContain('wa.me/201000000000');
  });
  it('shows no link for what is not set, not an empty one', () => {
    renderIntl(<ContactLinks config={{ whatsappNumber: '', phoneNumber: '  ', contactEmail: '' }} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('an API from before the email existed shows the rest', () => {
    renderIntl(<ContactLinks config={{ whatsappNumber: '', phoneNumber: '01000000000' }} />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
  it('lists only the social pages that are set, each with a name to read out', () => {
    renderIntl(<SocialLinks social={[{ network: 'tiktok', url: 'https://www.tiktok.com/@shop' }]} />);
    expect(screen.getByRole('link', { name: 'S&F على تيك توك' })).toHaveAttribute('href', 'https://www.tiktok.com/@shop');
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
  it('is nothing at all when none is set', () => {
    renderIntl(<SocialLinks social={[]} />);
    expect(screen.queryByRole('list')).toBeNull();
  });
});
