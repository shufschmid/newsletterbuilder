import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  NewsletterCampaign,
  NewsletterCampaignStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  adShown,
  describeRequiredTag,
  isMailchimpImage,
  issueAuthor,
  missingRequiredFooterTags,
  NewsletterDocument,
  newIssueDocument,
  newsletterReport,
  nextSubject,
  SENDER_FIRST_NAME,
  senderName,
  subjectFormat,
  subjectStart,
  templateDocument,
} from '@wepublish/newsletter/email';
import { NewsletterAdsService } from './newsletter-ads.service';
import { NewsletterCommunityService } from './newsletter-community.service';
import { NewsletterMailchimpService } from './newsletter-mailchimp.service';
import { NewsletterRenderService } from './newsletter-render.service';
import { DocumentError, parseDocument } from './parse';

/**
 * Publishing refused because the issue itself is not publishable — as opposed
 * to malformed (`DocumentError`) or a Mailchimp failure (`MailchimpError`).
 */
export class PublishError extends BadRequestException {}

/** The list view's cap; the archive only ever grows. */
const LIST_LIMIT = 200;

const toCampaign = (
  row: NewsletterCampaign,
  editUrl?: (webId: number) => string
) => {
  // Re-validated on the way out, not just on the way in: a document written by
  // an older build of the editor may hold a block shape this one cannot render,
  // and failing here beats rendering a silently incomplete issue.
  const document = parseDocument(row.document);

  return {
    ...row,
    document,
    blockCount: document.blocks.length,
    mailchimpEditUrl:
      editUrl && row.mailchimpCampaignWebId != null ?
        editUrl(row.mailchimpCampaignWebId)
      : undefined,
  };
};

const asJson = (document: NewsletterDocument) =>
  document as unknown as Prisma.InputJsonValue;

@Injectable()
export class NewsletterCampaignService {
  constructor(
    private prisma: PrismaClient,
    private renderer: NewsletterRenderService,
    private mailchimp: NewsletterMailchimpService,
    private ads: NewsletterAdsService,
    private community: NewsletterCommunityService
  ) {}

  /** The issues, or with `templates` the templates — never both at once. */
  async list(includeArchived = false, templates = false) {
    const [rows, editUrl] = await Promise.all([
      this.prisma.newsletterCampaign.findMany({
        where: {
          template: templates,
          ...(includeArchived ?
            {}
          : { status: NewsletterCampaignStatus.active }),
        },
        orderBy: { modifiedAt: 'desc' },
        take: LIST_LIMIT,
      }),
      this.mailchimp.editUrls(),
    ]);

    return rows.map(row => toCampaign(row, editUrl));
  }

  private async row(id: string) {
    const row = await this.prisma.newsletterCampaign.findUnique({
      where: { id },
    });

    if (!row) {
      throw new NotFoundException('Dieser Newsletter existiert nicht (mehr).');
    }

    return row;
  }

  async get(id: string) {
    const [row, editUrl] = await Promise.all([
      this.row(id),
      this.mailchimp.editUrls(),
    ]);

    return toCampaign(row, editUrl);
  }

  /**
   * A new issue starts from the chosen template's blocks (`templateId`),
   * cleared of any day's content (`template`), or, without one, from
   * `newIssueDocument` — its title, a placeholder text and the pinned
   * closing block. Either way the day's automatic content is put in: the ads
   * into their places (`ads.place`), then the Dorfkönig's news into the
   * Gemeinde boxes (`community.place`, nothing without such a block). The
   * rest of the day — weather, greeting, articles — the editor fills when
   * the issue is first opened. A document handed in by the caller is taken
   * as it is, without fills. Every document goes through `parseDocument`
   * like any other input.
   */
  async create(title: string, document?: unknown, templateId?: string) {
    const trimmed = title.trim();

    if (!trimmed) {
      throw new DocumentError('Bitte einen Titel für die Ausgabe angeben.');
    }

    if (document !== undefined && document !== null) {
      return this.insert(trimmed, document);
    }

    const start =
      templateId ? await this.template(templateId) : newIssueDocument(trimmed);

    return this.insert(trimmed, await this.fill(await this.numbered(start)));
  }

  /**
   * The document with the subject a new issue starts with: a subject that
   * counts («Basel Briefing #1746: …») gets the number after the highest of
   * the issues so far (`nextSubject`), without the day's words after it. Any
   * other subject is the template's own text and stays.
   */
  private async numbered(
    document: NewsletterDocument
  ): Promise<NewsletterDocument> {
    const start = subjectStart(document.subject);

    if (!start) {
      return document;
    }

    // The newest issues of the format are enough: the highest number is one
    // of the last.
    const issues = await this.prisma.newsletterCampaign.findMany({
      where: {
        template: false,
        document: { path: ['subject'], string_starts_with: start.prefix },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { document: true },
    });
    const used = issues.map(({ document: stored }) => {
      const subject = (stored as { subject?: unknown } | null)?.subject;

      return typeof subject === 'string' ? subject : undefined;
    });

    return { ...document, subject: nextSubject(start, used) };
  }

  /**
   * A new template: with `fromId` the blocks of that issue or template
   * without what belongs to one day (`templateDocument`), so an issue that
   * turned out well can become the format; without, the blank start.
   */
  async createTemplate(title: string, fromId?: string) {
    const trimmed = title.trim();

    if (!trimmed) {
      throw new DocumentError('Bitte einen Titel für die Vorlage angeben.');
    }

    const source = fromId ? await this.row(fromId) : undefined;
    const cleared =
      source ?
        templateDocument(parseDocument(source.document))
      : newIssueDocument(trimmed);
    // An issue's subject is its day's: only a counting start is the format's
    // («Basel Briefing #1746: »). A template's subject is kept as written.
    const document =
      source && !source.template ?
        { ...cleared, subject: subjectFormat(cleared.subject) }
      : cleared;

    return this.insert(trimmed, document, true);
  }

  /**
   * The template's document without any day's content (`templateDocument`).
   * A template is saved as its author left it — stripping it on save would
   * make content vanish under their hands — so it may still hold the day it
   * was made from or tried out on, which must not reach a new issue. Refuses
   * an issue, which holds a day's content by design.
   */
  private async template(id: string) {
    const row = await this.row(id);

    if (!row.template) {
      throw new DocumentError(
        'Die gewählte Vorlage ist eine Ausgabe, keine Vorlage.'
      );
    }

    return templateDocument(parseDocument(row.document));
  }

  /** The day's ads, then the day's Gemeinde news. */
  private async fill(document: NewsletterDocument) {
    return this.community.place(await this.ads.place(document));
  }

  private async insert(title: string, document: unknown, template = false) {
    const row = await this.prisma.newsletterCampaign.create({
      data: { title, template, document: asJson(parseDocument(document)) },
    });

    return toCampaign(row);
  }

  /**
   * A copy of the issue's document under a new title, with the ads and
   * Gemeinde news of the day it is now being made for in place of the
   * original's: the Dorfkönig's texts of the original's day come out even
   * when today's cannot be loaded (`community.place`). A template's copy is
   * a template again and is copied as it is, without clearing or fills: it
   * is the format, and an issue made from it is cleared then. The Mailchimp
   * draft stays with the original: sharing it would let the copy overwrite a
   * draft that may already be scheduled.
   */
  async duplicate(id: string) {
    const original = await this.row(id);
    const document = parseDocument(original.document);

    return this.insert(
      `${original.title} (Kopie)`,
      original.template ? document
        // The original's subject is its day's: the copy gets the next number
        // of a counting one and none otherwise.
      : (
        await this.fill(
          await this.numbered({
            ...document,
            subject: subjectFormat(document.subject),
          })
        )
      ),
      original.template
    );
  }

  async update(id: string, title: string | undefined, document: unknown) {
    const parsed = parseDocument(document);
    const existing = await this.row(id);

    const [row, editUrl] = await Promise.all([
      this.prisma.newsletterCampaign.update({
        where: { id },
        data: {
          title: title?.trim() || existing.title,
          document: asJson(parsed),
        },
      }),
      this.mailchimp.editUrls(),
    ]);

    return toCampaign(row, editUrl);
  }

  archive(id: string) {
    return this.setStatus(id, NewsletterCampaignStatus.archived);
  }

  unarchive(id: string) {
    return this.setStatus(id, NewsletterCampaignStatus.active);
  }

  /**
   * Archiving is not an edit of the issue: `modifiedAt` is written back as it
   * was, or `@updatedAt` would move every archived or restored issue to the
   * top of the list.
   */
  private async setStatus(id: string, status: NewsletterCampaignStatus) {
    const existing = await this.row(id);

    const [row, editUrl] = await Promise.all([
      this.prisma.newsletterCampaign.update({
        where: { id },
        data: { status, modifiedAt: existing.modifiedAt },
      }),
      this.mailchimp.editUrls(),
    ]);

    return toCampaign(row, editUrl);
  }

  /**
   * Preview and report share one render: the report has to measure the very
   * HTML the preview shows. Unresolved articles are rendered as a visible note
   * rather than failing — a preview exists to show what is wrong.
   */
  async preview(id: string) {
    const { html } = await this.renderer.render(
      parseDocument((await this.row(id)).document)
    );

    return html;
  }

  async report(id: string) {
    const { html, missing } = await this.renderer.render(
      parseDocument((await this.row(id)).document)
    );

    return newsletterReport(html, missing);
  }

  /**
   * Renders the stored issue into its Mailchimp draft. Never sends or schedules
   * a campaign — sending stays a manual step in Mailchimp.
   */
  async publish(id: string) {
    const campaign = await this.row(id);

    // A template has no day: its ad places are empty and its Gemeinde boxes
    // have no text, so as a campaign it would go out half empty.
    if (campaign.template) {
      throw new PublishError(
        'Eine Vorlage wird nicht zu Mailchimp übertragen. Erstelle daraus eine Ausgabe.'
      );
    }

    const { html, document, missing } = await this.renderer.render(
      parseDocument(campaign.document)
    );

    // Publishing is the point of no return for the text, so a teaser whose
    // article has vanished stops it. The preview renders the same issue as a
    // visible note.
    if (missing.length) {
      throw new PublishError(
        `${missing.length} Artikel konnten nicht geladen werden. Bitte im Editor prüfen.`
      );
    }

    // Ad pictures go out from Mailchimp's file manager only: one typed in by
    // hand and never copied would load from the advertiser's server.
    const hotlinked = document.blocks.filter(
      block =>
        block.type === 'ad' &&
        adShown(block) &&
        block.imageUrl &&
        !isMailchimpImage(block.imageUrl)
    ).length;

    if (hotlinked) {
      throw new PublishError(
        `${hotlinked} Anzeigenbild(er) liegen nicht bei Mailchimp. Bitte im Anzeigenblock «Bild zu Mailchimp übernehmen».`
      );
    }

    // Mailchimp refuses to *send* a campaign without an unsubscribe link and a
    // postal address, but accepts the draft happily — so an issue missing them
    // would read as published here and fail at the send, in front of a deadline.
    const missingTags = missingRequiredFooterTags(html);

    if (missingTags.length) {
      throw new PublishError(
        `In der Fusszeile fehlen von Mailchimp verlangte Merge-Tags: ${missingTags
          .map(describeRequiredTag)
          .join(', ')}.`
      );
    }

    const sender = senderName(document.fromName, issueAuthor(document));

    if (sender.missingAuthor) {
      throw new PublishError(
        `Im Absender steht ${SENDER_FIRST_NAME}, aber in der Begrüssung ist noch niemand eingetragen. Wähle dort die Autorin oder den Autor, oder schreibe den Absender in den Einstellungen aus.`
      );
    }

    const pushed = await this.mailchimp.pushDraft(
      campaign.mailchimpCampaignId,
      {
        title: campaign.title,
        subject: document.subject?.trim() || campaign.title,
        previewText: document.preheader,
        ...(sender.name ? { fromName: sender.name } : {}),
      },
      html
    );

    await this.prisma.newsletterCampaign.update({
      where: { id },
      data: {
        mailchimpCampaignId: pushed.campaign.id,
        mailchimpCampaignWebId: pushed.campaign.webId,
      },
    });

    return { ...pushed, report: newsletterReport(html, missing) };
  }
}
