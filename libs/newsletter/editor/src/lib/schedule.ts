/**
 * The newsletter's clock lives in the email lib, so the API computes the same
 * issue day as the editor (the ads are loaded when an issue is created).
 */
export {
  SITE_TIME_ZONE,
  SCHEDULE,
  nextAt,
  lastAt,
  addDays,
  issueDay,
  previousIssueDay,
  issueMoment,
  issueWindow,
  formatDay,
  formatMoment,
  articleSlug,
} from '@wepublish/newsletter/email';
