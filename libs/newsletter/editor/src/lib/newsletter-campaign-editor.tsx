/**
 * The editor page: Puck, wired to the newsletter API.
 *
 * Puck owns the document while the page is open; the database owns it between
 * sessions. There is no autosave: a newsletter is written over an hour of small
 * edits and an autosave would turn every one of them into a write, a render and
 * a query and a Mailchimp sync. Saving syncs the issue into its Mailchimp
 * draft as well, so the two never hold different versions. A template is
 * edited here too, but only saved: it never becomes a Mailchimp campaign.
 */
import { useMutation } from '@apollo/client/react';
import { Puck } from '@puckeditor/core';
import type { ComponentData, Config, Data } from '@puckeditor/core';
import '@puckeditor/core/puck.css';
import {
  getApiClientV2,
  getSettings,
  NewsletterCampaignDocument,
  NewsletterCampaignQuery,
  NewsletterCampaignQueryVariables,
  NewsletterCampaignReportDocument,
  NewsletterCampaignReportQuery,
  PublishNewsletterCampaignDocument,
  PublishNewsletterCampaignMutation,
  UpdateNewsletterCampaignDocument,
} from '@wepublish/editor/api';
import {
  articleIdsIn,
  dailyIdsIn,
  NewsletterDocument,
  rubricIdsIn,
} from '@wepublish/newsletter/email';
import {
  createCheckedPermissionComponent,
  PermissionControl,
} from '@wepublish/ui/editor';
import {
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArticleChoice, loadArticles, loadArticlesByIds } from './articles';
import { loadRubricArticles } from './rubric-articles';
import { loadDailyArticles } from './daily-articles';
import { questionResultCondition } from './briefing-fields';
import { createConfig } from './config';
import type { Props } from './convert';
import { fromPuckData, toPuckData } from './convert';
import { EditorStyles } from './editor-styles';
import { Actions, EditorHeader, TemplateBadge } from './header';
import { rememberImages } from './images';
import type { ReportState } from './report';
import { EMPTY_REPORT, ReportContext } from './report';
import { SettingsContext, snapshotOf } from './settings';
import { INITIAL_PLUGIN, sidebarPlugins } from './sidebar';

/**
 * The header of a template, whose back link returns to the templates view. A
 * component of its own rather than an inline wrapper: Puck mounts an override
 * as a component, so a new function each render would remount the header.
 */
const TemplateHeader = ({ children }: { children: ReactNode }) => (
  <EditorHeader template>{children}</EditorHeader>
);

type Campaign = NewsletterCampaignQuery['newsletterCampaign'];
type DraftCampaign =
  PublishNewsletterCampaignMutation['publishNewsletterCampaign']['campaign'];

const time = () => new Date().toLocaleTimeString();

/**
 * The medium the editor runs for, as the One-Messages banner reads it: the
 * build's `APP_NAME` in development, the server's settings blob in production.
 */
const currentMedium = () =>
  (process.env.APP_NAME || getSettings().medium || '').toLowerCase();

/**
 * The Briefing blocks whose content is the day's, each with the props that
 * are the format's and stay as the template set them. An issue made from a
 * template arrives with the day's content taken out (`templateDocument`), but
 * portrait, «Das Nützliche» and the question still name the template's
 * articles, so every one of these starts again from its defaults and goes
 * through the same loading as when it is dragged in. The Gemeinde boxes and
 * the ads are not among them: the server fills them when it creates the
 * issue, and the boxes' own insert loading would reset them to the defaults.
 */
const DAY_BLOCKS: Record<string, readonly string[]> = {
  weatherLogo: ['gutter', 'condition', 'href'],
  greeting: ['gutter', 'condition'],
  portrait: ['gutter', 'condition'],
  useful: ['gutter', 'condition', 'cta'],
  question: ['gutter', 'condition', 'title', 'cta'],
  // The condition is rebuilt below: its field is the format's, its value
  // names one day's question.
  questionResult: ['gutter', 'title'],
  dailyArticles: ['gutter', 'condition', 'title'],
  shortNews: ['gutter', 'condition', 'title'],
};

/**
 * Blocks whose stored props name a stale article: if loading fails they
 * keep their defaults rather than the template's article.
 */
const STALE_ARTICLE = new Set(['portrait', 'useful', 'question']);

/**
 * The day's content loaded into every `DAY_BLOCKS` block, in parallel, by the
 * block's own insert-time `resolveData`. A block whose loading throws keeps
 * what it had (its defaults, where that was a stale article); `failed` counts
 * those and the «Frage des Tages» result Sokrates could not deliver.
 */
async function fillDay(
  config: Config,
  data: Data
): Promise<{ data: Data; failed: number }> {
  const results = await Promise.allSettled(
    data.content.map(async (item): Promise<ComponentData> => {
      const kept = DAY_BLOCKS[item.type];
      const component = config.components[item.type];

      if (!kept || !component?.resolveData) {
        return item;
      }

      const template = item.props as Props;
      const start = {
        ...component.defaultProps,
        ...Object.fromEntries(
          kept.filter(key => key in template).map(key => [key, template[key]])
        ),
        ...(item.type === 'questionResult' ?
          { condition: questionResultCondition('', template.condition) }
        : {}),
        id: item.props.id,
      };
      const resolved = await component.resolveData(
        { props: start },
        {
          trigger: 'insert',
          changed: {},
          lastData: null,
          metadata: {},
          parent: null,
          root: data.root,
        }
      );

      return {
        ...item,
        props: { ...start, ...resolved.props, id: item.props.id },
      };
    })
  );

  let failed = 0;
  const content = results.map((result, index) => {
    const item = data.content[index];

    if (result.status === 'fulfilled') {
      if (
        result.value.type === 'questionResult' &&
        (result.value.props as Props).loadError
      ) {
        failed += 1;
      }

      return result.value;
    }

    failed += 1;

    if (!STALE_ARTICLE.has(item.type)) {
      return item;
    }

    const component = config.components[item.type];

    return {
      ...item,
      props: {
        ...component?.defaultProps,
        gutter: (item.props as Props).gutter,
        condition: (item.props as Props).condition,
        id: item.props.id,
      },
    };
  });

  return { data: { ...data, content }, failed };
}

function NewsletterCampaignEditor() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  // `?fill=1`: the list just made this issue from a template, so the day's
  // content is loaded into it once (`fillDay`). Read on the first render
  // only: the parameter is removed again, and that must not reload the
  // issue. Kept with the id it was given for, should the route switch to
  // another issue without remounting.
  const [fillFor] = useState(() =>
    searchParams.get('fill') === '1' ? id : null
  );
  // Which issue has been filled. A ref, not state: React's StrictMode runs
  // the load effect twice, and only the run that commits may count.
  const filled = useRef<string | null>(null);
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [title, setTitle] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [articles, setArticles] = useState<ArticleChoice[]>([]);
  const [status, setStatus] = useState(t('newsletter.editor.loading'));
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<DraftCampaign | null>(null);
  // The issue as the database last saw it, and as Mailchimp last saw it, both as
  // `snapshotOf` — title and document. Comparing serialised documents rather
  // than Puck data is what keeps the header honest: Puck rewrites its own data
  // on selection and drag, none of which changes the issue, so a `data`
  // comparison would report everything as unsaved. `null` for `synced` means
  // not synced in this session.
  const [saved, setSaved] = useState<string | null>(null);
  const [synced, setSynced] = useState<string | null>(null);
  const [reportState, setReportState] = useState<ReportState>(EMPTY_REPORT);
  // Which measurement is the current one. A save while the previous request is
  // still in flight would otherwise let the older answer land last and be
  // labelled with the newer document.
  const measurement = useRef(0);

  const plugins = useMemo(() => sidebarPlugins(t), [t]);

  const settings = useMemo(() => ({ title, setTitle }), [title]);

  // Rebuilt from the cached article list when the language changes, without
  // touching the campaign document — `t` must not trigger the load effect below.
  const config = useMemo(
    () => createConfig(articles, t, { medium: currentMedium() }),
    [articles, t]
  );
  // What the load effect needs besides the id, read through a ref: a new
  // language, article list or URL must not reload the issue, and none of
  // them changes what is loaded. Its deps would otherwise include `t`, and
  // `setSearchParams`, which changes with the URL it is about to change.
  const latest = useRef({ config, t, setSearchParams });

  useEffect(() => {
    latest.current = { config, t, setSearchParams };
  });

  const [updateCampaign] = useMutation(UpdateNewsletterCampaignDocument);
  const [publishCampaign] = useMutation(PublishNewsletterCampaignDocument);

  /**
   * Ask the API how big the stored issue renders, and what is wrong with it.
   *
   * It measures what is stored rather than what the editor is holding: the
   * number has to be the real one, and the real one only exists once the HTML
   * has been rendered. Called after the load and after every save rather than
   * while typing, for the same reason there is no autosave.
   */
  const measure = useCallback(
    async (documentJson: string) => {
      const attempt = ++measurement.current;

      try {
        const { data } =
          await getApiClientV2().query<NewsletterCampaignReportQuery>({
            query: NewsletterCampaignReportDocument,
            variables: { id },
          });

        if (measurement.current === attempt) {
          setReportState({
            report: data!.newsletterCampaignReport,
            measured: documentJson,
            error: '',
          });
        }
      } catch (cause) {
        // The previous numbers are kept rather than blanked: a failure to
        // measure once does not make the last measurement wrong.
        if (measurement.current === attempt) {
          setReportState(state => ({
            ...state,
            error: (cause as Error).message,
          }));
        }
      }
    },
    [id]
  );

  useEffect(() => {
    // Only the latest run commits: under StrictMode the first one is
    // cleaned up while its requests are still out.
    let cancelled = false;
    const fill = fillFor === id && filled.current !== id;

    // The articles are awaited *before* the first paint, not alongside it: the
    // canvas reads the cache synchronously, so a teaser that stores only an
    // article id would render as "nicht geladen" for a frame and then correct
    // itself.
    Promise.all([
      getApiClientV2().query<
        NewsletterCampaignQuery,
        NewsletterCampaignQueryVariables
      >({ query: NewsletterCampaignDocument, variables: { id } }),
      loadArticles().catch(() => []),
    ])
      .then(async ([{ data }, loadedArticles]) => {
        const loaded = data!.newsletterCampaign;
        const document = loaded.document as NewsletterDocument;

        rememberImages(loaded.images);
        await Promise.all([
          loadArticlesByIds(articleIdsIn(document)).catch(() => undefined),
          loadRubricArticles(rubricIdsIn(document), { refresh: true }).catch(
            () => undefined
          ),
          loadDailyArticles(dailyIdsIn(document), { refresh: true }).catch(
            () => undefined
          ),
        ]);

        const stored = toPuckData(document);
        const { config, t, setSearchParams } = latest.current;
        let day: Awaited<ReturnType<typeof fillDay>> | null = null;

        // Filled before Puck is first drawn, so it starts from the filled
        // issue and nothing typed can race the loading. A template is never
        // filled: it is the format, and its day content is only a preview.
        if (fill && !loaded.template && !cancelled) {
          setStatus(t('newsletter.editor.dayFilling'));
          day = await fillDay(config, stored);
        }

        if (cancelled) {
          return;
        }

        setArticles(loadedArticles);
        setCampaign(loaded);
        setTitle(loaded.title);
        setData(day?.data ?? stored);
        // The baseline goes through `fromPuckData` like a save would, so the
        // round trip's own normalisation does not make a freshly opened issue
        // look edited. It is the stored issue even when the day was filled
        // in: the filled one counts as unsaved, and is saved deliberately —
        // a save also pushes it to Mailchimp.
        setSaved(snapshotOf(loaded.title, stored));
        setStatus(
          !day ? ''
          : day.failed ?
            t('newsletter.editor.dayFilledPartly', { count: day.failed })
          : t('newsletter.editor.dayFilled')
        );
        void measure(JSON.stringify(fromPuckData(stored)));

        if (fill) {
          filled.current = id;
          // A reload must not fill the day in again over what was checked.
          setSearchParams(
            params => {
              const next = new URLSearchParams(params);

              next.delete('fill');

              return next;
            },
            { replace: true }
          );
        }
      })
      .catch((cause: Error) => {
        if (cancelled) {
          return;
        }

        setStatus(cause.message);
        setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [fillFor, id, measure]);

  /**
   * Write the current title and document. Returns the saved snapshot so `save`
   * can chain onto it: publishing renders the *stored* issue, so what Mailchimp
   * receives is whatever this wrote, never what the editor happens to be
   * showing.
   */
  const write = useCallback(
    async (next: Data): Promise<string | null> => {
      const document = fromPuckData(next);

      setStatus(t('newsletter.editor.saving'));
      setFailed(false);

      try {
        const { data: result } = await updateCampaign({
          variables: { id, title, document },
        });
        // The server keeps the old title when given a blank one, so the stored
        // title is the one to show and to compare against.
        const stored = result?.updateNewsletterCampaign.title ?? title;
        const snapshot = snapshotOf(stored, next);

        setTitle(stored);
        setSaved(snapshot);
        setStatus(t('newsletter.editor.savedAt', { time: time() }));
        void measure(JSON.stringify(document));

        return snapshot;
      } catch (cause) {
        // The server validates the document; a rejection names what is wrong.
        setStatus((cause as Error).message);
        setFailed(true);

        return null;
      }
    },
    [id, measure, t, title, updateCampaign]
  );

  /**
   * Save, then render the stored issue into its Mailchimp draft, so the database
   * and Mailchimp never hold two versions of the issue. A clean issue is written
   * again rather than skipped: Save is also how an editor re-syncs.
   *
   * A refused sync — an article gone, a footer tag missing, no Mailchimp set up —
   * leaves the save standing, and the status says the two apart. A template
   * is only written: the API refuses to publish one.
   */
  const save = useCallback(
    async (next: Data) => {
      const document = JSON.stringify(fromPuckData(next));
      const snapshot = await write(next);

      if (snapshot === null || campaign?.template) {
        return;
      }

      setStatus(t('newsletter.editor.publishing'));
      setFailed(false);
      setDraft(null);

      try {
        const { data } = await publishCampaign({ variables: { id } });
        const result = data?.publishNewsletterCampaign;

        if (!result) {
          return;
        }

        setDraft(result.campaign);
        setSynced(snapshot);
        // The publish measured the HTML it actually uploaded, so it retires any
        // `measure` still in flight, whose answer would be the older one.
        measurement.current += 1;
        setReportState({
          report: result.report,
          measured: document,
          error: '',
        });
        setStatus(
          t(
            result.created ?
              'newsletter.editor.createdAt'
            : 'newsletter.editor.updatedAt',
            { time: time() }
          )
        );
      } catch (cause) {
        setStatus(
          t('newsletter.editor.savedNotSynced', {
            reason: (cause as Error).message,
          })
        );
        setFailed(true);
      }
    },
    [campaign?.template, id, publishCampaign, t, write]
  );

  if (!data || !campaign) {
    return (
      <EditorStyles>
        <p
          className="editor-status"
          data-kind={failed ? 'error' : 'info'}
        >
          {status}
        </p>
      </EditorStyles>
    );
  }

  const editUrl = draft?.editUrl ?? campaign.mailchimpEditUrl;
  const actions = (
    <Actions
      title={title}
      save={save}
      saved={saved}
      synced={synced}
      editUrl={editUrl}
      status={status}
      failed={failed}
      template={campaign.template}
    />
  );

  return (
    <EditorStyles>
      <ReportContext.Provider value={reportState}>
        <SettingsContext.Provider value={settings}>
          <Puck
            config={config}
            data={data}
            onPublish={save}
            headerTitle={title}
            plugins={plugins}
            ui={{ plugin: { current: INITIAL_PLUGIN } }}
            overrides={{
              header: campaign.template ? TemplateHeader : EditorHeader,
              // Puck's own «Publish» button is deliberately not rendered: saving
              // and syncing are one action, and `Actions` carries it.
              headerActions: () => (
                <>
                  <Link
                    className="editor-link"
                    to={`/newsletter/preview/${id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('newsletter.editor.preview')}
                  </Link>
                  {campaign.template && <TemplateBadge />}
                  <PermissionControl
                    qualifyingPermissions={['CAN_UPDATE_NEWSLETTER_CAMPAIGN']}
                  >
                    {/* Saving a template publishes nothing, so it needs no
                        publish permission. */}
                    {campaign.template ?
                      actions
                    : <PermissionControl
                        qualifyingPermissions={[
                          'CAN_PUBLISH_NEWSLETTER_CAMPAIGN',
                        ]}
                      >
                        {actions}
                      </PermissionControl>
                    }
                  </PermissionControl>
                </>
              ),
            }}
          />
        </SettingsContext.Provider>
      </ReportContext.Provider>
    </EditorStyles>
  );
}

const CheckedPermissionComponent = createCheckedPermissionComponent([
  'CAN_GET_NEWSLETTER_CAMPAIGNS',
])(NewsletterCampaignEditor);
export { CheckedPermissionComponent as NewsletterCampaignEditor };
