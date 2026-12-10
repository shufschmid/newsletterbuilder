/**
 * The document a new issue starts from. Without a template it is
 * `newIssueDocument`: its title as the heading, a placeholder paragraph to
 * overwrite, and the closing block, which the editor pins and which carries
 * the legal notice Mailchimp requires (see `DEFAULT_FOOTER_LEGAL`). A medium's
 * recurring formats («Basel Briefing», «FCB-Briefing», …) are templates
 * instead — campaigns flagged as such and edited in the normal editor — and a
 * new issue copies the chosen template's blocks
 * (`NewsletterCampaignService.create`). So no tenant's masthead or rubrics are
 * baked in here.
 */
import { emptyAdPlaces, type AdSlots } from './ads';
import type { NewsletterBlock } from './blocks';
import type { NewsletterDocument } from './document';

/** The closing block with nothing filled in but the legal notice's default. */
export const BLANK_FOOTER: NewsletterBlock = {
  type: 'footer',
  title: '',
  lines: [],
};

const PLACEHOLDER =
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.';

export const newIssueDocument = (title: string): NewsletterDocument => ({
  preheader: '',
  blocks: [
    { type: 'heading', text: title },
    { type: 'text', paragraphs: [PLACEHOLDER] },
    BLANK_FOOTER,
  ],
});

/** The blocks as ad places; an emptied place keeps its gutter and condition. */
const TEMPLATE_SLOTS: AdSlots<NewsletterBlock> = {
  adOf: block => (block.type === 'ad' ? block : undefined),
  isFooter: block => block.type === 'footer',
  make: (ad, previous) => ({
    ...ad,
    type: 'ad',
    gutter: previous?.gutter,
    condition: previous?.condition,
  }),
};

/**
 * A block as part of a format: what one day put into it taken out, what the
 * author set up for every issue kept. Each result is still a block
 * `parseDocument` accepts.
 */
const templateBlock = (block: NewsletterBlock): NewsletterBlock => {
  switch (block.type) {
    // Who each box goes to and how it looks is the format; the text and the
    // Dorfkönig reports behind it are the day's.
    case 'community':
      return {
        ...block,
        boxes: block.boxes.map(box => ({
          ...box,
          text: [],
          sources: undefined,
        })),
      };

    // The picture and its alt text say the day's weather. A blank address is
    // a logo not yet picked: the renderer leaves it out until the editor
    // picks the next day's.
    case 'weatherLogo':
      return {
        ...block,
        imageUrl: '',
        alt: '',
        weather: undefined,
        day: undefined,
      };

    // Who is on duty and what they write changes with every issue.
    case 'greeting':
      return {
        ...block,
        author: '',
        imageUrl: undefined,
        authorUrl: undefined,
        text: [],
      };

    case 'shortNews':
      return { ...block, items: [] };

    case 'dailyArticles':
      return { ...block, articles: [], day: undefined };

    // Yesterday's result, and its condition names yesterday's question (`FDT
    // is <slug>`): kept, it would reach that day's voters with an old chart.
    // Without text and condition it is not sent (`questionResultShown`).
    case 'questionResult':
      return {
        ...block,
        imageUrl: undefined,
        imageWidth: undefined,
        imageHeight: undefined,
        alt: '',
        url: undefined,
        text: [],
        date: undefined,
        condition: undefined,
      };

    // Portrait, «Das Nützliche» and the question keep their article: parsing
    // refuses them without one, and the editor replaces it with the day's
    // when an issue made from the template is first opened. Every other type
    // (heading, text, image, button, panel, meta, divider, rubric, teaser,
    // footer) is the format itself. Ads are emptied below.
    default:
      return block;
  }
};

/**
 * An issue's or template's document as a template: its blocks without what
 * belongs to one day (`templateBlock`), so a new issue made from it starts
 * with that day's content rather than an old issue's. Ad blocks stay as
 * empty places where the author put them, without a day or notice — a new
 * issue fills them with that day's bookings. Applied when a template is made
 * from an issue and when an issue is made from a template, never when a
 * template is saved: its author would see the content vanish.
 */
export const templateDocument = (
  document: NewsletterDocument
): NewsletterDocument => ({
  ...document,
  blocks: emptyAdPlaces(
    document.blocks.map(templateBlock),
    TEMPLATE_SLOTS,
    // No day: a blank one is not stored (`parseDocument`).
    '',
    { insert: false }
  ),
});
