/**
 * Design tokens for the generated newsletter.
 *
 * Every value here was read off the sent issue "Die Unterschätzten –
 * ee-news.ch Newsletter 13.8.26" (Mailchimp campaign 6e2162b16f), not invented.
 * That issue is the layout this renderer reproduces.
 *
 * This is the only place a colour, font or measurement may be written down.
 * A value inlined in a block is a value nobody will find again when the design
 * changes — which is the whole reason the design moved out of Mailchimp.
 */
export const theme = {
  font: {
    /** The template's house font; the fallback is what most clients actually use. */
    body: '"DM Sans", Helvetica, Arial, sans-serif',
  },
  color: {
    /** Warm cream behind the 660px column. */
    page: '#f8f5ee',
    body: '#ffffff',
    text: '#000000',
    /** Brand blue — kickers, teaser headlines, the ee-news wordmark. */
    brand: '#195a7d',
    /** Pale blue — rubric bars and the frame around big-teaser images. */
    tint: '#f0faff',
    /** Pale green — the "Gewusst?" style highlight panel. */
    highlight: '#f8fff5',
    /** Body links: near-black and underlined, per `.mceText a`. */
    link: '#252525',
    rule: '#d0d0d0',
  },
  size: {
    /** `.mceText p` — 15px/1.5 is the body setting for the whole issue. */
    body: '15px',
    /** `.mceText h4` — rubric bars and big-teaser headlines. */
    heading: '20px',
  },
  lineHeight: {
    body: '1.5',
    heading: '1.25',
  },
  space: {
    /** Standard block inset. Text blocks in the issue use 24px sides. */
    gutter: '24px',
    /** The intro region sits further in than the article region does. */
    introGutter: '48px',
    /** No inset at all — the block runs edge to edge, as the masthead does. */
    noGutter: '0px',
    tight: '3px',
    block: '12px',
    section: '24px',
  },
  bigTeaser: {
    /** 33.33% of 660 − 20px inset − 2×10px frame = 180px. */
    imageWidth: 180,
    frameWidth: 10,
    /** The template's 12-column grid, split 4/8. */
    imageColumnPercent: '33.333333%',
    textColumnPercent: '66.666667%',
  },
  /**
   * The «Basler*in des Tages» card, read off the regular Bajour Basel Briefing
   * (#1741, `mcnImageCardBlock`). It keeps its own serif look on purpose: it is
   * the one block that has to look like the Basel Briefing rather than like the
   * rest of the issue.
   */
  portrait: {
    /** The only medium (`APP_NAME`) whose editor offers the block. */
    medium: 'bajour',
    /** The rubric the block shows and the tag it is filled from. */
    tag: 'Basler*in des Tages',
    background: '#FEDDD2',
    text: '#222222',
    link: '#ff0d63',
    font: 'Georgia, Times, "Times New Roman", serif',
    captionFont: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
    size: { body: '18px', heading: '21px', caption: '14px' },
    lineHeight: '125%',
    /** Inset of the image and the text inside the tinted card. */
    inset: 18,
    textPadding: '9px 18px',
    /** Between credit, headline, paragraphs and «gefällt mir». */
    gap: '9px',
    imageRadius: '9%',
    /** The two small hearts either side of «gefällt mir», 20×16. */
    heart: {
      src: 'https://mcusercontent.com/c30add995be4a0a845d9e933a/images/4e8a9c93-8e3a-74f5-f72f-a2ba670eeecf.gif',
      width: 20,
      height: 16,
    },
  },
  /**
   * The plain text sections of the Bajour Basel Briefing (#1741, `mcnTextBlock`
   * and friends): «Die Kurz-News», «PS: Das Nützliche zum Schluss», the
   * «Frage des Tages» and the Gemeinde boxes. Georgia 20px on white, pink
   * links, Mailchimp's 9px/18px block padding and its 2px grey rules.
   */
  briefing: {
    font: 'Georgia, Times, "Times New Roman", serif',
    captionFont: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
    text: '#202020',
    link: '#ff0d63',
    size: { body: '20px', heading: '20px', caption: '14px' },
    lineHeight: '125%',
    /** Above and below every text block of the template. */
    gap: '9px',
    /** `mcnDividerBlock`: a 2px rule. */
    rule: '2px solid #EAEAEA',
    /** The list indent the template's `<ul>` got from the client. */
    indent: '24px',
    /** `mcnButtonBlock`: pink, square-ish, label only as wide as it needs. */
    button: {
      background: '#FF0D63',
      color: '#FFFFFF',
      radius: '4px',
      padding: '18px',
      font: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
      size: '16px',
    },
  },
  /** «Die Kurz-News»: the heading and the tag the articles carry. */
  shortNews: {
    heading: 'Die Kurz-News',
    tag: 'Kurz-News',
  },
  /** «PS: Das Nützliche zum Schluss». */
  useful: {
    heading: 'PS: Das Nützliche zum Schluss',
    tag: 'Das Nützliche zum Schluss',
    cta: 'Zum Artikel',
  },
  /** «Frage des Tages»: answers as one-click buttons onto the poll. */
  question: {
    heading: 'Frage des Tages',
    /** Bajour has tagged it both ways over the years. */
    tags: ['Frage des Tages', 'frage-des-tages'],
    cta: 'Mitreden',
    answer: {
      border: '2px solid #FF0D63',
      color: '#FF0D63',
      radius: '4px',
      padding: '12px 18px',
    },
  },
  /**
   * The Gemeinde boxes, one per Gemeinde as Mailchimp dynamic content, laid
   * out like Bajour's Gemeinde news (campaign bcd24a48d9) without its grey
   * rule: «News aus …» in the Gemeinde's colour with its crest floated
   * right, one bullet per report, and a closing line of overlines and three
   * small crests.
   */
  community: {
    /** Above every box; that issue had none. */
    heading: '',
    /** The audience's merge field that holds the subscriber's postcode. */
    field: 'PLZ',
    /** The heading's colour when a box names none. */
    color: '#202020',
    /** The Gemeinde's tag page, the name appended: what the crest links to. */
    tagUrl: 'https://bajour.ch/a/tag/',
    /**
     * Above «News aus …», in px: keeps a box apart from the one before, now
     * that no rule separates them.
     */
    spacing: 27,
    headingSize: '22px',
    crest: {
      /** Floated right of the heading, this wide… */
      heading: 100,
      /** …unless that makes it taller than Muttenz's, the tallest so far. */
      maxHeight: 127,
      /** Each of the three in the closing line. */
      closing: 25,
      /** Left and below, so the heading and the bullets keep their distance. */
      margin: '0 0 5px 5px',
    },
    /** Either side of the closing line's crests. */
    overline: '‾‾‾‾',
  },
  /**
   * The result of yesterday's «Frage des Tages» (Sokrates' «Rückführung»):
   * its chart above its paragraph. Its condition is preset to `field` is the
   * question article's slug, which reaches those who took part.
   */
  questionResult: {
    heading: '',
    field: 'FDT',
    /** Sokrates draws the chart 1000px wide, for 500px on the page. */
    imageWidth: 500,
  },
  /**
   * The masthead: the logo with the day's weather above the «j», linked to
   * the forecast (`mcnImageBlock`, 180px, centred).
   */
  weatherLogo: {
    width: 180,
    href: 'https://www.meteoblue.com/de/wetter/aktuell/basel_schweiz_2661604',
  },
  /**
   * The greeting of the author on duty: «Guten Morgen» and the reader's first
   * name as the h1, the author's photo floated right of it and linked to their
   * page, the intro below (`mcnTextBlock`).
   */
  greeting: {
    salutation: 'Guten Morgen',
    /** Mailchimp fills in the subscriber's first name. */
    nameTag: '*|FNAME|*',
    heading: '26px',
    photo: { width: 120, height: 167 },
  },
  /**
   * «Bajour-Artikel des Tages»: the articles since the last issue as cards,
   * two a row (`mcnImageGroupBlock`), stacked on a phone.
   */
  dailyArticles: {
    heading: 'Bajour-Artikel des Tages',
    cta: 'Weiterlesen',
    /** Between the two cards of a row, and above every row. */
    gap: 18,
    size: { kicker: '15px', title: '19px', lead: '16px' },
    /** The pink «Weiterlesen» button, smaller than a section's in half a column. */
    buttonPadding: '12px 18px',
  },
  /**
   * An ad, as the Basel Briefing has run them (#1741: ADEV, BAIUSHKI): three
   * tinted boxes in Mailchimp's 9px/18px padding — the label with «präsentiert
   * von …», the image card (linked picture, credit, bold title, text, the
   * «👉» link), and the line asking for the next advertiser. Helvetica 18px,
   * unlike the Georgia of the editorial sections around it.
   */
  ad: {
    /** What the top box says when the booking names nothing else. */
    label: 'Anzeige',
    /** «- präsentiert von ADEV Energiegenossenschaft -». */
    sponsorPrefix: 'präsentiert von',
    /** The tint of all three boxes, unless the booking sets its own. */
    background: '#A9EEA7',
    font: 'Helvetica, Arial, sans-serif',
    text: '#020202',
    link: '#ff0d63',
    size: { body: '18px', caption: '14px' },
    lineHeight: '125%',
    /** Inside each box. */
    inset: 18,
    /** Between the boxes, and above and below the ad. */
    gap: 9,
    /** Before the call to action, as in every ad so far. */
    ctaPrefix: '👉 ',
    /** The box under every ad. */
    sales: {
      text: 'Deine Anzeige bei uns im Basel Briefing?',
      label: 'Mehr erfahren',
      href: 'mailto:sales@bajour.ch?subject=Anzeige%20im%20Basel%20Briefing&body=Ich%20m%C3%B6chte%20mehr%20erfahren.',
    },
  },
  /** `.mceWidthContainer` — the issue is 660px wide, not the usual 600. */
  contentWidth: 660,
  /** The template stacks columns below this, and so do we. */
  mobileBreakpoint: 480,
} as const;
