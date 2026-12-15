import { Injectable, Logger } from '@nestjs/common';
import type { InterestCategory, MergeTag } from '@wepublish/newsletter/email';
import { crestIndex, gemeindeKey } from '@wepublish/newsletter/email';
import { SyncProviderSettingsService } from '@wepublish/settings/api';
import {
  CampaignFields,
  createdCampaign,
  CreatedCampaign,
  createDraftCampaign,
  editUrlFor,
  ensureFileFolder,
  fetchAudience,
  fetchInterestCategories,
  fetchMergeFields,
  findReusableDraft,
  findStoredFile,
  ListedFile,
  listImageFiles,
  MailchimpError,
  setCampaignHtml,
  StoredFile,
  updateDraftCampaign,
  uploadFile,
} from './mailchimp';

/** Where the ads' pictures go in Mailchimp's file manager. */
export const AD_IMAGE_FOLDER = 'Newsletter-Anzeigen';

/**
 * How long the file manager's crests are kept in memory: a crest Bajour
 * uploads for a new Gemeinde is found at the latest this much later.
 */
const CREST_TTL = 10 * 60 * 1000;

interface MailchimpConfig {
  apiKey: string;
  audienceId: string;
}

export interface MergeFields {
  fields: MergeTag[];
  interests: InterestCategory[];
  error?: string;
}

/**
 * The Mailchimp side of a newsletter. The API key and the audience are those of
 * the Mailchimp integration (Settings → Integrations), the first enabled one
 * that has both.
 */
@Injectable()
export class NewsletterMailchimpService {
  private logger = new Logger(NewsletterMailchimpService.name);

  constructor(private syncSettings: SyncProviderSettingsService) {}

  private async config(): Promise<MailchimpConfig | undefined> {
    const configs = await this.syncSettings.getEnabledSyncConfigs();
    const config = configs.find(
      ({ type, decryptedApiKey, mailchimp_listId }) =>
        type === 'MAILCHIMP' && decryptedApiKey && mailchimp_listId
    );

    return config ?
        {
          apiKey: config.decryptedApiKey as string,
          audienceId: config.mailchimp_listId as string,
        }
      : undefined;
  }

  private async requireConfig(): Promise<MailchimpConfig> {
    const config = await this.config();

    if (!config) {
      throw new MailchimpError(
        'Keine aktive Mailchimp-Integration mit API-Key und Publikum gefunden. Bitte unter Einstellungen → Integrationen einrichten.',
        500
      );
    }

    return config;
  }

  /**
   * Links to a draft in the Mailchimp admin. The datacenter lives in the API
   * key, so the link is built here, where the key is in scope; only the finished
   * URL leaves this service.
   */
  async editUrls(): Promise<((webId: number) => string) | undefined> {
    const config = await this.config();

    return config ? webId => editUrlFor(config.apiKey, webId) : undefined;
  }

  /**
   * One draft per issue, not one per click. The first push creates the draft;
   * later ones patch the remembered draft and re-upload the HTML. A remembered
   * campaign that was deleted, or already sent, is not reused — a new draft is
   * created rather than rewriting the archive of an issue subscribers already
   * received.
   */
  async pushDraft(
    rememberedId: string | null | undefined,
    fields: CampaignFields,
    html: string
  ): Promise<{ campaign: CreatedCampaign; created: boolean }> {
    const { apiKey, audienceId } = await this.requireConfig();
    const existing =
      rememberedId ? await findReusableDraft(apiKey, rememberedId) : null;
    // Asked for an existing draft too: its sender falls back to the audience's.
    const audience = await fetchAudience(apiKey, audienceId);

    let campaign: CreatedCampaign;

    if (existing) {
      // Settings first, HTML second — a settings patch re-renders the campaign
      // and would discard HTML uploaded before it.
      await updateDraftCampaign(apiKey, existing.id, audience, fields);
      campaign = createdCampaign(
        apiKey,
        existing.id,
        existing.webId,
        fields.title
      );
    } else {
      campaign = await createDraftCampaign(apiKey, audience, fields);
    }

    await setCampaignHtml(apiKey, campaign.id, html);

    return { campaign, created: !existing };
  }

  /**
   * The audience's merge fields and groups, for the prose fields' tag picker and
   * the dynamic-content row.
   *
   * A failure is reported *in* the answer rather than thrown: the picker still
   * has every system tag and only needs to say why the contact fields are
   * absent. Groups are faulted on their own, so a key without the scope for them
   * does not cost the contact fields as well.
   */
  async mergeFields(): Promise<MergeFields> {
    const config = await this.config();

    if (!config) {
      return {
        fields: [],
        interests: [],
        error:
          'Ohne Mailchimp-Integration stehen nur die System-Merge-Tags zur Verfügung.',
      };
    }

    try {
      const [fields, groups] = await Promise.all([
        fetchMergeFields(config.apiKey, config.audienceId),
        fetchInterestCategories(config.apiKey, config.audienceId).then(
          interests => ({ interests, error: undefined as string | undefined }),
          (cause: unknown) => {
            this.logger.error('Failed to load interest categories', cause);

            return {
              interests: [] as InterestCategory[],
              error: 'Die Interessengruppen konnten nicht geladen werden.',
            };
          }
        ),
      ]);

      return { fields, interests: groups.interests, error: groups.error };
    } catch (cause) {
      this.logger.error('Failed to load merge fields', cause);

      return {
        fields: [],
        interests: [],
        error: cause instanceof Error ? cause.message : String(cause),
      };
    }
  }

  private crestFiles?: {
    apiKey: string;
    at: number;
    index: Promise<Map<string, ListedFile>>;
  };

  /**
   * The file manager's pictures by the Gemeinde they are the crest of
   * (`crestIndex`), read once per key and `CREST_TTL`. A failed read is
   * asked again next time.
   */
  private crestsOf(apiKey: string): Promise<Map<string, ListedFile>> {
    const held = this.crestFiles;

    if (held?.apiKey === apiKey && Date.now() - held.at < CREST_TTL) {
      return held.index;
    }

    const index = listImageFiles(apiKey).then(({ files, capped }) => {
      if (capped) {
        this.logger.warn(
          `Mailchimp's file manager has more than the ${files.length} pictures read; crests among the rest are not found`
        );
      }

      return crestIndex(files);
    });
    const entry = { apiKey, at: Date.now(), index };

    this.crestFiles = entry;
    index.catch(() => {
      if (this.crestFiles === entry) {
        this.crestFiles = undefined;
      }
    });

    return index;
  }

  /**
   * The Gemeinden's crests in Mailchimp's file manager, by the name or slug
   * asked for; one not found is left out. Bajour uploads a crest there,
   * named after its Gemeinde, for every Gemeinde it reports on, so a
   * Gemeinde new to the Dorfkönig finds its crest without anybody adding it
   * (`crestKey` says how names are matched). Empty without a Mailchimp
   * integration or when Mailchimp fails: the crest is only missing then,
   * which the editor points out, so this never throws.
   */
  async crests(names: string[]): Promise<Map<string, StoredFile>> {
    const found = new Map<string, StoredFile>();
    const asked = [...new Set(names.map(name => name.trim()))].filter(
      name => gemeindeKey(name) !== ''
    );

    if (!asked.length) {
      return found;
    }

    try {
      const config = await this.config();

      if (!config) {
        return found;
      }

      const index = await this.crestsOf(config.apiKey);

      for (const name of asked) {
        const file = index.get(gemeindeKey(name));

        // The crest goes into the mail as an <img>, which wants https.
        if (file?.url.startsWith('https://')) {
          found.set(name, {
            name: file.name,
            url: file.url,
            width: file.width,
            height: file.height,
          });
        }
      }
    } catch (cause) {
      this.logger.warn(
        `Crests not looked up in Mailchimp: ${
          cause instanceof Error ? cause.message : String(cause)
        }`
      );
    }

    return found;
  }

  /** One Gemeinde's crest, by name or slug (`crests`). */
  async findCrest(gemeinde: string): Promise<StoredFile | undefined> {
    return (await this.crests([gemeinde])).get(gemeinde.trim());
  }

  private folder?: { apiKey: string; id: Promise<number> };

  /** The folder's id, looked up (or made) once per key and process. */
  private adFolder(apiKey: string): Promise<number> {
    if (this.folder?.apiKey !== apiKey) {
      const id = ensureFileFolder(apiKey, AD_IMAGE_FOLDER);

      this.folder = { apiKey, id };
      // A failed lookup is asked again next time.
      id.catch(() => {
        if (this.folder?.id === id) {
          this.folder = undefined;
        }
      });
    }

    return this.folder.id;
  }

  /**
   * A picture stored in Mailchimp's file manager, in `AD_IMAGE_FOLDER`. A
   * file of the same name already there is reused: names are derived from
   * the picture's bytes, so loading the ads again uploads nothing new.
   */
  async storeImage(name: string, bytes: Buffer): Promise<StoredFile> {
    const { apiKey } = await this.requireConfig();
    const folderId = await this.adFolder(apiKey);
    const existing = await findStoredFile(apiKey, folderId, name);

    return (
      existing ??
      (await uploadFile(apiKey, folderId, name, bytes.toString('base64')))
    );
  }
}
