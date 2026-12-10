import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  NotFoundException,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Public } from '@wepublish/authentication/api';
import { issueDay, theme } from '@wepublish/newsletter/email';
import { renderNewsletter } from '@wepublish/newsletter/email/render';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readAd } from './newsletter-ads.service';

export const NEWSLETTER_ADS_PATH_PREFIX = 'newsletter-ads';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * One ad drawn the way the newsletter sends it, for the ad system's preview
 * page (`docs/newsletter/anzeigen-api.md`).
 *
 * The ad's design lives in `libs/newsletter/email` and nowhere else: the ad
 * system shows advertisers this answer instead of drawing the ad a second
 * time. The request carries one entry of the ad API's `anzeigen` list, and it
 * is read by the same `readAd` as a booking loaded into an issue, so what the
 * preview refuses the issue refuses too.
 *
 * The picture is shown from where the ad system has it; only an issue copies
 * it into Mailchimp. Guarded by `NEWSLETTER_ADS_TOKEN`, the secret the two
 * systems share; without one the endpoint does not exist.
 */
@Controller(NEWSLETTER_ADS_PATH_PREFIX)
export class NewsletterAdsPreviewController {
  constructor(private config: ConfigService) {}

  @Public()
  @Post('preview')
  @HttpCode(200)
  async preview(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown
  ): Promise<{ html: string; design: typeof theme.ad }> {
    const token = (
      this.config.get<string>('NEWSLETTER_ADS_TOKEN') ?? ''
    ).trim();

    if (!token) {
      throw new NotFoundException();
    }

    const given =
      authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '';

    if (!given || !timingSafeEqual(digest(given), digest(token))) {
      throw new UnauthorizedException();
    }

    const request =
      typeof body === 'object' && body !== null ?
        (body as Record<string, unknown>)
      : {};
    const day =
      typeof request.datum === 'string' && DAY.test(request.datum) ?
        request.datum
      : issueDay();

    let ad: ReturnType<typeof readAd>;

    try {
      ad = readAd(request.anzeige, 0, day);
    } catch (cause) {
      throw new BadRequestException(
        cause instanceof Error ? cause.message : String(cause)
      );
    }

    return {
      html: await renderNewsletter({
        preheader: '',
        blocks: [
          { ...ad.content, type: 'ad', imageUrl: webUrl(ad.imageSource) },
        ],
      }),
      // What the ad system needs to say how an ad is built by hand, so those
      // values are not kept in a second place either.
      design: theme.ad,
    };
  }
}

/**
 * The picture's address if a browser can load it, else no picture. `http:`
 * is let through because this page is only looked at, never mailed, and the
 * ad system runs without TLS on a developer's machine; an issue itself only
 * takes https (`importImage`).
 */
function webUrl(source: string | undefined): string | undefined {
  try {
    return source && /^https?:$/.test(new URL(source).protocol) ?
        source
      : undefined;
  } catch {
    return undefined;
  }
}
