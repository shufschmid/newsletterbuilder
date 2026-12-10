import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CommunityBox,
  DorfkoenigAnswer,
  NewsletterDocument,
} from '@wepublish/newsletter/email';
import {
  applySuggestions,
  crestRatio,
  DORFKOENIG_NEWSLETTER_URL,
  issueDay,
  toSuggestions,
} from '@wepublish/newsletter/email';
import { NewsletterMailchimpService } from './newsletter-mailchimp.service';
import { parseDocument } from './parse';

/**
 * The Gemeinde news put into an issue as it is created, so the author starts
 * with the Dorfkönig's texts in every box instead of pressing «Vorschläge
 * laden» first. The same merge as that button (`applySuggestions`): a
 * Gemeinde the Dorfkönig adds becomes a box with the postcodes it sends, and
 * a box without a crest gets its Gemeinde's from Mailchimp's file manager.
 *
 * The address is `DORFKOENIG_NEWSLETTER_URL`, the public default when unset;
 * set to an empty string it is off. Never cached: the desk ticks reports
 * until shortly before the issue goes out.
 */
const TIMEOUT = 10_000;
const USER_AGENT = 'wepublish-newsletter/1.0';

/**
 * The Gemeinde boxes without what a load of the Dorfkönig put in: the same
 * merge with no suggestions empties every box that has reports behind it and
 * keeps those written by hand (`applySuggestions`).
 */
const withoutLoaded = (document: NewsletterDocument): NewsletterDocument => ({
  ...document,
  blocks: document.blocks.map(block =>
    block.type === 'community' ?
      { ...block, boxes: applySuggestions(block.boxes, []) }
    : block
  ),
});

@Injectable()
export class NewsletterCommunityService {
  private logger = new Logger(NewsletterCommunityService.name);

  constructor(
    private config: ConfigService,
    private mailchimp: NewsletterMailchimpService
  ) {}

  private get url(): string {
    return (
      this.config.get<string>('DORFKOENIG_NEWSLETTER_URL') ??
      DORFKOENIG_NEWSLETTER_URL
    ).trim();
  }

  /**
   * The document with the Dorfkönig's texts for `day` in its Gemeinde boxes.
   * Texts an earlier load put in — a duplicated issue's, written for another
   * day — always come out (`withoutLoaded`); a box written by hand stays.
   * Nothing new goes in when the texts are for another issue or not written
   * yet, when the Dorfkönig is off or cannot be reached — the author can
   * still load them by hand. Unchanged without a Gemeinde block. Never
   * throws: a new issue must not fail over its Gemeinde news.
   */
  async place(
    document: NewsletterDocument,
    day: string = issueDay()
  ): Promise<NewsletterDocument> {
    if (!document.blocks.some(block => block.type === 'community')) {
      return document;
    }

    // What every fallback returns: yesterday's reports in today's issue
    // would read as news, so an empty box (not sent) is the better miss.
    const cleared = withoutLoaded(document);
    const url = this.url;

    if (!url) {
      return cleared;
    }

    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json', 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT),
      });

      if (!response.ok) {
        throw new Error(`answered ${response.status}`);
      }

      const loaded = toSuggestions((await response.json()) as DorfkoenigAnswer);

      // The Dorfkönig shows the issue already sent until the afternoon:
      // only texts written for this one go in unasked.
      if (
        loaded.issueDay !== day ||
        !loaded.productionDay ||
        !loaded.suggestions.length
      ) {
        return cleared;
      }

      const merged = document.blocks.map(block =>
        block.type === 'community' ?
          {
            ...block,
            boxes: applySuggestions(block.boxes, loaded.suggestions),
          }
        : block
      );

      // Checked like an author's input: a report's link that the parser
      // refuses leaves the boxes empty rather than failing the creation.
      return parseDocument({
        ...document,
        blocks: await this.withCrests(merged),
      });
    } catch (cause) {
      this.logger.warn(
        `Dorfkönig texts for ${day} not loaded: ${
          cause instanceof Error ? cause.message : String(cause)
        }`
      );

      return cleared;
    }
  }

  /**
   * Every box without a crest with its Gemeinde's from Mailchimp's file
   * manager, by slug or name; one not found stays without (`crests` never
   * throws).
   */
  private async withCrests(
    blocks: NewsletterDocument['blocks']
  ): Promise<NewsletterDocument['blocks']> {
    const bare = blocks.flatMap(block =>
      block.type === 'community' ? block.boxes.filter(box => !box.crestUrl) : []
    );

    if (!bare.length) {
      return blocks;
    }

    const crests = await this.mailchimp.crests(
      bare.flatMap(box => [box.gemeinde ?? '', box.label])
    );
    const crested = (box: CommunityBox): CommunityBox => {
      const crest =
        box.crestUrl ? undefined : (
          (crests.get(box.gemeinde?.trim() ?? '') ??
          crests.get(box.label.trim()))
        );

      return crest ?
          {
            ...box,
            crestUrl: crest.url,
            // The size belongs to this crest; none known is drawn by width.
            crestWidth: undefined,
            crestHeight: undefined,
            ...crestRatio(crest.width, crest.height),
          }
        : box;
    };

    return blocks.map(block =>
      block.type === 'community' ?
        { ...block, boxes: block.boxes.map(crested) }
      : block
    );
  }
}
