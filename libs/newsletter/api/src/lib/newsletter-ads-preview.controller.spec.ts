import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { NewsletterAdsPreviewController } from './newsletter-ads-preview.controller';

const controller = (token?: string) =>
  new NewsletterAdsPreviewController({
    get: () => token,
  } as unknown as ConfigService);

const anzeige = {
  id: 'adev-2026-12',
  praesentiert_von: 'ADEV',
  bild: { url: 'https://ads.example.ch/adev.png', alt: 'ADEV' },
  titel: 'Nicht nur reden.',
  text: ['Jetzt **beteiligen**.'],
  button: { text: 'Hier mitmachen!', link: 'https://adev.ch/bajour' },
};

describe('NewsletterAdsPreviewController', () => {
  it('does not exist without a token on the server', async () => {
    await expect(
      controller().preview('Bearer x', { anzeige })
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a call without the shared token', async () => {
    await expect(
      controller('secret').preview('Bearer wrong', { anzeige })
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      controller('secret').preview(undefined, { anzeige })
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('draws the ad as the newsletter does, picture from the ad system', async () => {
    const { html, design } = await controller('secret').preview(
      'Bearer secret',
      { datum: '2026-12-10', anzeige }
    );

    expect(html).toContain('präsentiert von ADEV');
    expect(html).toContain('<strong>beteiligen</strong>');
    expect(html).toContain('https://ads.example.ch/adev.png');
    expect(html).toContain('Hier mitmachen!');
    expect(design.background).toBe('#A9EEA7');
  });

  it('refuses what an issue would refuse', async () => {
    await expect(
      controller('secret').preview('Bearer secret', {
        anzeige: { ...anzeige, titel: 'Hallo *|FNAME|*' },
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
