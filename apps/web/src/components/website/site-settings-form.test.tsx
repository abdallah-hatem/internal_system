import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import en from '@/i18n/locales/en.json';
import { ToastBridge, ToastProvider } from '@/components/ui/toast';
import { SITE_SECTIONS, SiteSettingsForm, type SiteSettings } from './site-settings-form';

/** Site settings as sections: a required field in a hidden one must never stop a save in silence. */

const put = vi.fn();
vi.mock('@/lib/api', () => ({
  api: {
    put: (url: string, body: unknown) => {
      put(url, body);
      return Promise.resolve({ data: { data: body } });
    },
  },
}));

const SAVED: SiteSettings = {
  id: 'default',
  brandNameEn: 'S&F', brandNameAr: 'إس آند إف', taglineEn: '', taglineAr: '',
  heroTitleEn: 'Ride', heroTitleAr: 'انطلق', heroSubtitleEn: '', heroSubtitleAr: '', heroImageUrl: null,
  whatsappNumber: '201000000000', phoneNumber: '', contactEmail: '',
  facebookUrl: '', instagramUrl: '', tiktokUrl: '', youtubeUrl: '', addressEn: '', addressAr: '',
  showPricesGlobally: true, maintenanceMode: false,
};

function Page() {
  const [draft, setDraft] = useState<SiteSettings | null>(null);
  const [section, setSection] = useState<string | undefined>('not-a-section');
  return <SiteSettingsForm saved={SAVED} draft={draft} onDraft={setDraft} section={section} onSection={setSection} />;
}

const field = (label: string) => screen.getByLabelText(new RegExp(`^${label.replace(/[()]/g, '\\$&')}`));
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const shown = () => SITE_SECTIONS.filter((k) => !screen.getByTestId(`section-${k}`).hidden);
const mark = (k: string) => screen.getByTestId(`tab-${k}`).querySelector('.sr-only')?.textContent;
const save = () => fireEvent.click(screen.getByRole('button', { name: en.website.site.save }));

beforeEach(() => {
  put.mockReset();
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Africa/Cairo">
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <ToastBridge />
          <Page />
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
});
afterEach(cleanup);

describe('the site settings form', () => {
  it('a section that does not exist opens the first', () => expect(shown()).toEqual(['brand']));

  it('sends the whole record, the hidden wholesale-price setting unchanged', async () => {
    type(en.website.site.facebook, 'facebook.com/sf');
    fireEvent.click(screen.getByTestId('tab-hero'));
    expect(mark('contact')).toBe(en.website.sections.edited);
    save();
    await waitFor(() => expect(put).toHaveBeenCalledWith('/website/settings', { ...SAVED, facebookUrl: 'facebook.com/sf' }));
    await waitFor(() => expect(mark('contact')).toBeUndefined());
  });

  it('an empty required field in a hidden section is opened, marked and focused; nothing is sent', async () => {
    type(en.website.site.whatsapp, '');
    save();
    await new Promise((r) => setTimeout(r, 10));
    expect(put).not.toHaveBeenCalled();
    expect(shown()).toEqual(['contact']);
    expect(mark('contact')).toBe(en.website.sections.fix);
    expect(document.activeElement).toBe(field(en.website.site.whatsapp));
    expect(screen.getByTestId('site-settings-error')).toBeTruthy();
    type(en.website.site.whatsapp, '201111111111');
    expect(screen.queryByTestId('site-settings-error')).toBeNull();
    save();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  });
});
