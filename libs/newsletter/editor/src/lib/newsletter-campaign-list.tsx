import { useMutation, useQuery } from '@apollo/client/react';
import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  MenuItem,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';
import {
  ArchiveNewsletterCampaignDocument,
  CreateNewsletterCampaignDocument,
  CreateNewsletterTemplateDocument,
  DuplicateNewsletterCampaignDocument,
  NewsletterCampaignsDocument,
  NewsletterCampaignStatus,
  UnarchiveNewsletterCampaignDocument,
} from '@wepublish/editor/api';
import {
  createCheckedPermissionComponent,
  DataTable,
  enqueueSnackbar,
  humanizeError,
  IconButton,
  IconButtonTooltip,
  Link,
  ListViewActions,
  ListViewContainer,
  ListViewHeader,
  PageTitle,
  PermissionControl,
  TableWrapper,
} from '@wepublish/ui/editor';
import { FormEvent, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MdAdd,
  MdArchive,
  MdBookmarkAdd,
  MdContentCopy,
  MdUnarchive,
  MdVisibility,
} from 'react-icons/md';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { issueDay } from './schedule';

// Query errors are reported editor-wide by useReportQueryErrors; mutations are not.
const toastError = (error: Error) =>
  enqueueSnackbar(humanizeError(error), {
    variant: 'error',
    autoHideDuration: 8000,
  });

/**
 * «2026-12-10 Basel Briefing»: the issue's day, then the template's name.
 * The day first, so the drafts sort by it in Mailchimp, where the title is
 * the campaign's internal name. The day is the next issue's: an issue is
 * usually made the day before.
 */
const suggestedTitle = (template: string) => `${issueDay()} ${template}`;

/**
 * A date as titles write it — «8.12.», «08.12.2026», «2026-12-08»,
 * «8. Dezember 2026» — with a weekday («Dienstag, ») or «vom»/«am» before it.
 */
const DATE =
  /(?:\b(?:vom|am)\s+)?(?:\b(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag),?\s+)?(?:\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}\.\s*(?:(?:Januar|Februar|März|Maerz|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)(?![a-zäöü])(?:\s+\d{4}\b)?|\d{1,2}\.(?:\d{2,4}\b)?))/gi;

/**
 * The name «Als Vorlage speichern» suggests: the issue's title without its
 * date, which belongs to that one day and would otherwise reach every title
 * suggested from the template (`suggestedTitle` adds the new day's). The
 * separators the date leaves behind go too; a title that was nothing but a
 * date stays as it is.
 */
const templateName = (title: string) => {
  const name = title
    .replace(DATE, ' ')
    .replace(/\(\s*\)/g, ' ')
    // «Briefing – 8.12. – Spezial» leaves two dashes: keep the first.
    .replace(/\s*([-–—|·,:/])(?:\s*[-–—|·,:/])+\s*/g, ' $1 ')
    .replace(/^[\s\-–—|·,:/]+|[\s\-–—|·,:/]+$/g, '')
    .replace(/\s+/g, ' ');

  return name || title.trim();
};

function NewsletterCampaignList() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // In the URL, so a reload or the way back from the editor keeps the view.
  const [searchParams, setSearchParams] = useSearchParams();
  const templates = searchParams.get('view') === 'templates';
  const [title, setTitle] = useState('');
  const [templateId, setTemplateId] = useState('');
  // The title last filled in from a template: replaced when another template
  // is picked, while a title the author typed is left alone.
  const [suggested, setSuggested] = useState('');
  const [templateTitle, setTemplateTitle] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  const { data, loading, refetch } = useQuery(NewsletterCampaignsDocument, {
    variables: { includeArchived, templates },
  });

  // The create form's choices: the active templates only, whatever the list
  // shows.
  const { data: templateData, refetch: refetchTemplates } = useQuery(
    NewsletterCampaignsDocument,
    { variables: { includeArchived: false, templates: true } }
  );

  const templateOptions = useMemo(
    () =>
      [...(templateData?.newsletterCampaigns ?? [])].sort((a, b) =>
        a.title.localeCompare(b.title, 'de')
      ),
    [templateData]
  );

  // An archived template drops out of the choices, but its id would stay
  // picked and still be used: derived rather than reset in an effect, so the
  // form falls back to a blank issue without a second render.
  const selectedTemplate =
    templateOptions.some(option => option.id === templateId) ? templateId : '';

  const refetchAll = () => {
    refetch();
    refetchTemplates();
  };

  const [create, { loading: creating }] = useMutation(
    CreateNewsletterCampaignDocument,
    {
      onError: toastError,
      // `fill=1` asks the editor to put in the day's content a template
      // leaves out (weather, greeting, articles) when it first opens the issue.
      onCompleted: ({ createNewsletterCampaign }, options) =>
        navigate(
          `/newsletter/edit/${createNewsletterCampaign.id}${
            options?.variables?.templateId ? '?fill=1' : ''
          }`
        ),
    }
  );

  const [createTemplate, { loading: creatingTemplate }] = useMutation(
    CreateNewsletterTemplateDocument,
    {
      onError: toastError,
      onCompleted: ({ createNewsletterTemplate }) =>
        navigate(`/newsletter/edit/${createNewsletterTemplate.id}`),
    }
  );

  const [duplicate, { loading: duplicating }] = useMutation(
    DuplicateNewsletterCampaignDocument,
    {
      onError: toastError,
      onCompleted: ({ duplicateNewsletterCampaign }) =>
        navigate(`/newsletter/edit/${duplicateNewsletterCampaign.id}`),
    }
  );

  const [archive, { loading: archiving }] = useMutation(
    ArchiveNewsletterCampaignDocument,
    { onError: toastError, onCompleted: refetchAll }
  );

  const [unarchive, { loading: unarchiving }] = useMutation(
    UnarchiveNewsletterCampaignDocument,
    { onError: toastError, onCompleted: refetchAll }
  );

  const showView = (view: 'issues' | 'templates') =>
    setSearchParams(
      params => {
        const next = new URLSearchParams(params);

        if (view === 'templates') {
          next.set('view', 'templates');
        } else {
          next.delete('view');
        }

        return next;
      },
      { replace: true }
    );

  const pickTemplate = (id: string) => {
    setTemplateId(id);

    if (title.trim() && title !== suggested) {
      return;
    }

    const template = templateOptions.find(option => option.id === id);
    const next = template ? suggestedTitle(template.title) : '';

    setTitle(next);
    setSuggested(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();

    if (title.trim()) {
      create({
        variables: { title, templateId: selectedTemplate || undefined },
      });
    }
  };

  const submitTemplate = (event: FormEvent) => {
    event.preventDefault();

    if (templateTitle.trim()) {
      createTemplate({ variables: { title: templateTitle } });
    }
  };

  return (
    <>
      <ListViewContainer>
        <ListViewHeader>
          <PageTitle>{t('newsletter.list.title')}</PageTitle>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={templates ? 'templates' : 'issues'}
            onChange={(_, view) => view && showView(view)}
            aria-label={t('newsletter.list.view')}
          >
            <ToggleButton value="issues">
              {t('newsletter.list.issues')}
            </ToggleButton>
            <ToggleButton value="templates">
              {t('newsletter.list.templates')}
            </ToggleButton>
          </ToggleButtonGroup>
        </ListViewHeader>

        <PermissionControl
          qualifyingPermissions={['CAN_CREATE_NEWSLETTER_CAMPAIGN']}
        >
          <ListViewActions>
            {templates ?
              <Box
                component="form"
                onSubmit={submitTemplate}
                sx={{ display: 'flex', gap: 1 }}
              >
                <TextField
                  size="small"
                  label={t('newsletter.template.name')}
                  value={templateTitle}
                  onChange={event => setTemplateTitle(event.target.value)}
                  placeholder={t('newsletter.template.titlePlaceholder')}
                  sx={{ width: 320, maxWidth: '100%' }}
                />
                <Button
                  type="submit"
                  variant="contained"
                  startIcon={<MdAdd />}
                  loading={creatingTemplate}
                  disabled={!templateTitle.trim()}
                >
                  {t('newsletter.template.createNew')}
                </Button>
              </Box>
            : <Box
                component="form"
                onSubmit={submit}
                sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}
              >
                <TextField
                  select
                  size="small"
                  label={t('newsletter.list.template')}
                  value={selectedTemplate}
                  onChange={event => pickTemplate(event.target.value)}
                  sx={{ width: 220, maxWidth: '100%' }}
                >
                  <MenuItem value="">
                    {t('newsletter.list.noTemplate')}
                  </MenuItem>
                  {templateOptions.map(option => (
                    <MenuItem
                      key={option.id}
                      value={option.id}
                    >
                      {option.title}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  size="small"
                  label={t('newsletter.list.issueTitle')}
                  value={title}
                  onChange={event => setTitle(event.target.value)}
                  placeholder={t('newsletter.list.titlePlaceholder')}
                  sx={{ width: 320, maxWidth: '100%' }}
                />
                <Button
                  type="submit"
                  variant="contained"
                  startIcon={<MdAdd />}
                  loading={creating}
                  disabled={!title.trim()}
                >
                  {t('newsletter.list.createNew')}
                </Button>
              </Box>
            }
          </ListViewActions>
        </PermissionControl>

        <FormControlLabel
          control={
            <Checkbox
              checked={includeArchived}
              onChange={(_, checked) => setIncludeArchived(checked)}
            />
          }
          label={t('newsletter.list.showArchived')}
        />
      </ListViewContainer>

      <TableWrapper>
        <DataTable
          // Each view keeps its own column choices; templates have no
          // Mailchimp column.
          key={templates ? 'templates' : 'issues'}
          storageKey={
            templates ? 'newsletter-templates' : 'newsletter-campaigns'
          }
          data={data?.newsletterCampaigns ?? []}
          loading={loading}
          columns={[
            {
              id: 'title',
              alwaysVisible: true,
              label: t('newsletter.list.name'),
              width: 360,
              render: campaign => (
                <>
                  <Link to={`/newsletter/edit/${campaign.id}`}>
                    {campaign.title}
                  </Link>
                  {campaign.status === NewsletterCampaignStatus.Archived && (
                    <Chip
                      size="small"
                      label={t('newsletter.list.archived')}
                      sx={{ ml: 1 }}
                    />
                  )}
                </>
              ),
            },
            {
              id: 'blocks',
              label: t('newsletter.list.blocks'),
              width: 100,
              render: campaign => campaign.blockCount,
            },
            {
              id: 'modified',
              label: t('newsletter.list.modified'),
              width: 200,
              render: campaign =>
                new Date(campaign.modifiedAt).toLocaleString(),
            },
            ...(templates ?
              []
            : [
                {
                  id: 'mailchimp',
                  label: t('newsletter.list.mailchimp'),
                  width: 180,
                  render: (campaign: { mailchimpEditUrl?: string | null }) =>
                    campaign.mailchimpEditUrl ?
                      <a
                        href={campaign.mailchimpEditUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {t('newsletter.list.openDraft')}
                      </a>
                    : '—',
                },
              ]),
            {
              id: 'actions',
              label: t('newsletter.list.actions'),
              width: templates ? 160 : 200,
              align: 'center',
              fixed: true,
              render: campaign => (
                <>
                  <IconButtonTooltip caption={t('newsletter.editor.preview')}>
                    <IconButton
                      href={`/newsletter/preview/${campaign.id}`}
                      target="_blank"
                      rel="noreferrer"
                      size="small"
                      aria-label={t('newsletter.editor.preview')}
                    >
                      <MdVisibility />
                    </IconButton>
                  </IconButtonTooltip>

                  <PermissionControl
                    qualifyingPermissions={['CAN_CREATE_NEWSLETTER_CAMPAIGN']}
                  >
                    <IconButtonTooltip caption={t('newsletter.list.duplicate')}>
                      <IconButton
                        size="small"
                        aria-label={t('newsletter.list.duplicate')}
                        disabled={duplicating}
                        onClick={() =>
                          duplicate({ variables: { id: campaign.id } })
                        }
                      >
                        <MdContentCopy />
                      </IconButton>
                    </IconButtonTooltip>

                    {!campaign.template && (
                      <IconButtonTooltip
                        caption={t('newsletter.list.saveAsTemplate')}
                      >
                        <IconButton
                          size="small"
                          aria-label={t('newsletter.list.saveAsTemplate')}
                          disabled={creatingTemplate}
                          onClick={() =>
                            createTemplate({
                              // No «(Vorlage)» suffix: templates have their own
                              // view and badge, and the name becomes the start
                              // of every issue title suggested from it.
                              variables: {
                                title: templateName(campaign.title),
                                fromId: campaign.id,
                              },
                            })
                          }
                        >
                          <MdBookmarkAdd />
                        </IconButton>
                      </IconButtonTooltip>
                    )}
                  </PermissionControl>

                  <PermissionControl
                    qualifyingPermissions={['CAN_DELETE_NEWSLETTER_CAMPAIGN']}
                  >
                    {campaign.status === NewsletterCampaignStatus.Archived ?
                      <IconButtonTooltip
                        caption={t('newsletter.list.unarchive')}
                      >
                        <IconButton
                          size="small"
                          aria-label={t('newsletter.list.unarchive')}
                          disabled={unarchiving}
                          onClick={() =>
                            unarchive({ variables: { id: campaign.id } })
                          }
                        >
                          <MdUnarchive />
                        </IconButton>
                      </IconButtonTooltip>
                    : <IconButtonTooltip caption={t('newsletter.list.archive')}>
                        <IconButton
                          size="small"
                          aria-label={t('newsletter.list.archive')}
                          disabled={archiving}
                          onClick={() =>
                            archive({ variables: { id: campaign.id } })
                          }
                        >
                          <MdArchive />
                        </IconButton>
                      </IconButtonTooltip>
                    }
                  </PermissionControl>
                </>
              ),
            },
          ]}
        />
      </TableWrapper>
    </>
  );
}

const CheckedPermissionComponent = createCheckedPermissionComponent([
  'CAN_GET_NEWSLETTER_CAMPAIGNS',
])(NewsletterCampaignList);
export { CheckedPermissionComponent as NewsletterCampaignList };
