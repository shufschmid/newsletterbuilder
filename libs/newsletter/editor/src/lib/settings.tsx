/**
 * The «Einstellungen» plugin in the left sidebar: what belongs to the issue
 * rather than to one of its blocks — the title, the subject line, the
 * sender's name and the preview text.
 *
 * They live in two places. The title is not part of the document — it is a
 * column of its own and never rendered into the mail — so it is held by the
 * editor page next to the document rather than in Puck's data, and reaches
 * this panel through a context the way the report does. Subject, sender and
 * preview text *are* part of the document, Puck's root props, so they are read
 * and written through Puck, which keeps them in undo and in the
 * unsaved-changes check. All are saved by the same button.
 */
import { usePuck } from '@puckeditor/core';
import type { Data } from '@puckeditor/core';
import { createContext, useContext, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { SENDER_FIRST_NAME, senderName } from '@wepublish/newsletter/email';
import { fromPuckData } from './convert';

export interface SettingsState {
  title: string;
  setTitle: (title: string) => void;
}

export const SettingsContext = createContext<SettingsState>({
  title: '',
  setTitle: () => undefined,
});

/**
 * What the save and push states compare: the title together with the document,
 * so a renamed issue counts as unsaved — and, because the title names the
 * Mailchimp draft and is its subject when the issue has none of its own, as
 * not yet pushed. Trimmed as the server trims it.
 */
export const snapshotOf = (title: string, data: Data) =>
  JSON.stringify([title.trim(), fromPuckData(data)]);

/** What of the document is edited here: Puck's root props. */
type RootProp = 'preheader' | 'subject' | 'fromName';

export function SettingsSection() {
  const { t } = useTranslation();
  const { title, setTitle } = useContext(SettingsContext);
  const { appState, dispatch } = usePuck();
  const root = appState.data.root;
  const id = useId();
  // Puck types root props as its own default (`title`) only; ours are
  // `{ preheader, subject, fromName }`, as `createConfig` declares them.
  const rootProps = (root.props ?? {}) as Record<string, unknown>;
  const setRootProp = (name: RootProp, value: string) =>
    dispatch({
      type: 'replaceRoot',
      root: { ...root, props: { ...rootProps, [name]: value } },
    });
  // Who the greeting names: the sender's {Vorname} is theirs.
  const greeting = appState.data.content.find(item => item.type === 'greeting');
  const author = String(
    (greeting?.props as Record<string, unknown> | undefined)?.author ?? ''
  );
  const sender = senderName(String(rootProps.fromName ?? ''), author);

  return (
    <div className="settings-panel">
      <div className="report-heading">
        <h2>{t('newsletter.settings.heading')}</h2>
      </div>

      <label
        className="settings-label"
        htmlFor={id}
      >
        {t('newsletter.settings.title')}
      </label>
      <input
        id={id}
        className="settings-input"
        value={title}
        onChange={event => setTitle(event.target.value)}
      />
      <p className="settings-hint">{t('newsletter.settings.titleHint')}</p>

      <label
        className="settings-label"
        htmlFor={`${id}-subject`}
      >
        {t('newsletter.settings.subject')}
      </label>
      <input
        id={`${id}-subject`}
        className="settings-input"
        maxLength={150}
        placeholder={title}
        value={String(rootProps.subject ?? '')}
        onChange={event => setRootProp('subject', event.target.value)}
      />
      <p className="settings-hint">{t('newsletter.settings.subjectHint')}</p>

      <label
        className="settings-label"
        htmlFor={`${id}-from-name`}
      >
        {t('newsletter.settings.fromName')}
      </label>
      <input
        id={`${id}-from-name`}
        className="settings-input"
        maxLength={100}
        value={String(rootProps.fromName ?? '')}
        onChange={event => setRootProp('fromName', event.target.value)}
      />
      <p className="settings-hint">
        {t('newsletter.settings.fromNameHint', {
          placeholder: SENDER_FIRST_NAME,
        })}
      </p>
      {sender.missingAuthor ?
        <p className="settings-hint">
          {t('newsletter.settings.fromNameNoAuthor', {
            placeholder: SENDER_FIRST_NAME,
          })}
        </p>
      : sender.name ?
        <p className="settings-hint">
          {t('newsletter.settings.fromNameResolved', { name: sender.name })}
        </p>
      : null}

      <label
        className="settings-label"
        htmlFor={`${id}-preheader`}
      >
        {t('newsletter.blocks.preheader')}
      </label>
      <input
        id={`${id}-preheader`}
        className="settings-input"
        value={String(rootProps.preheader ?? '')}
        onChange={event => setRootProp('preheader', event.target.value)}
      />
    </div>
  );
}
