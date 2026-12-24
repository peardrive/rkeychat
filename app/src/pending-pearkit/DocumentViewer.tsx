/**
 * A shared file opened to be read, over the whole window: Markdown drawn as Markdown (PearKit's `MarkdownText`),
 * a web page as the page it is, to look at and to press (shut in its frame, `document.ts` PAGE_POLICY; "Code" shows
 * what it is written in), text, code and logs in a fixed-width face, and a plain page for a kind that has no reader. The companion of
 * PearKit's `MediaViewer` (pictures, film, sound) for everything that is words. A candidate for PearKit; written
 * with PearKit primitives only. Its rules (which files, how much of one, what a failure says) are in `document.ts`.
 *
 * It fetches the words itself from `url` (the start of a long file, which it says), so the page that opens it only
 * hands over a name and where the file is.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, View } from 'react-native';
import { vars } from 'nativewind';
// through PearKit's one queue of pop-ups (AppModal), like every pop-up in the app
import { AppModal as Modal, Button, Icon, IconButton, MarkdownText, Text, formatBytes, themeToCssVariables, useTheme } from 'pearkit';
import { DOCUMENT_MAX_BYTES, NotTextError, PAGE_MAX_BYTES, documentKindOf, pageSource, readDocument, type DocumentKind, type DocumentText } from './document';

export interface DocumentViewerItem {
  name: string;
  /** Where its bytes are fetched from. Without it there is nothing to read. */
  url?: string;
  mime?: string;
  /** Bytes. */
  size?: number;
}

export interface DocumentViewerProps {
  open: boolean;
  item: DocumentViewerItem | null;
  onClose: () => void;
  /** Hand the file out of the app (a "Save a copy" button). Left out, there is no such button. */
  onSave?: (item: DocumentViewerItem) => void;
  /** The button's words. Default "Save a copy". */
  saveLabel?: string;
  /** A link in the document was pressed. Without it, links open in a new window. */
  onLinkPress?: (url: string) => void;
  /** Told after a code block was tapped and copied (a toast, say). */
  onCopyCode?: (code: string, ok: boolean) => void;
  /** The parts of the window to keep clear of (a title bar, a phone's notch and home bar), in px. */
  insets?: { top: number; bottom: number; left: number; right: number };
  /** Its own way to get the words, in place of a fetch of `url` (a test, an app that already holds them). */
  read?: (item: DocumentViewerItem, signal: AbortSignal) => Promise<DocumentText>;
}

const MONO = Platform.select({ web: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', ios: 'Menlo', default: 'monospace' });
const KIND_WORD: Record<DocumentKind, string> = { markdown: 'Markdown', page: 'Page', text: 'Text' };

type Loaded = { for: string; doc?: DocumentText; error?: string; notText?: boolean };

export function DocumentViewer({ open, item, onClose, onSave, saveLabel = 'Save a copy', onLinkPress, onCopyCode, insets, read }: DocumentViewerProps) {
  const theme = useTheme();
  const themeVars = useMemo(() => vars(themeToCssVariables(theme)), [theme]);
  const kind = item ? documentKindOf(item) : null;
  const key = open && item ? `${item.url ?? ''}|${item.name}` : '';
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  // a page opens as the page; its code is one press away, and back
  const [asCode, setAsCode] = useState(false);
  useEffect(() => setAsCode(false), [key]);

  useEffect(() => {
    if (!key || !item || !kind) return;
    if (!item.url && !read) return void setLoaded({ for: key, error: 'It is not on this device.' });
    const stop = new AbortController();
    setLoaded(null);
    (read ? read(item, stop.signal) : readDocument(item.url!, { size: item.size, maxBytes: kind === 'page' ? PAGE_MAX_BYTES : DOCUMENT_MAX_BYTES, signal: stop.signal })).then(
      (doc) => { if (!stop.signal.aborted) setLoaded({ for: key, doc }); },
      (e: Error) => { if (!stop.signal.aborted) setLoaded({ for: key, error: e.message, notText: e instanceof NotTextError }); },
    );
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, kind, attempt]);

  // Escape closes, on the web
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !item) return null;
  const now = loaded?.for === key ? loaded : null;
  const readable = !!kind && !now?.notText;
  const under = [readable ? KIND_WORD[kind!] : null, item.size != null ? formatBytes(item.size) : null].filter(Boolean).join(' · ');
  const link = onLinkPress ?? ((url: string) => { if (Platform.OS === 'web') window.open(url, '_blank'); });
  const side = { paddingLeft: (insets?.left ?? 0) + 16, paddingRight: (insets?.right ?? 0) + 16 };

  // a page too long to be fetched whole is not drawn (half a page is a broken page): its code is
  const page = kind === 'page' && Platform.OS === 'web' && !!now?.doc && !now.doc.cut && now.doc.text.trim() !== '';
  let body: React.ReactNode;
  if (!readable) {
    body = (
      <Notice title="No preview for this kind of file" description={now?.notText ? 'It is not text, so there is nothing to read here.' : 'Pictures, film, sound, Markdown and text open here.'}>
        {onSave ? <Button size="sm" variant="primary" icon="download-solid" label={saveLabel} onPress={() => onSave(item)} /> : null}
      </Notice>
    );
  } else if (!now) {
    body = (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator />
      </View>
    );
  } else if (now.error) {
    body = (
      <Notice title="Could not open it" description={now.error}>
        <Button size="sm" variant="secondary" icon="refresh" label="Try again" onPress={() => setAttempt((n) => n + 1)} />
      </Notice>
    );
  } else if (page && !asCode) {
    body = (
      <View className="flex-1 bg-white" style={{ paddingBottom: insets?.bottom ?? 0 }} {...({ dataSet: { document: 'page' } } as object)}>
        {React.createElement('iframe', { title: item.name, srcDoc: pageSource(now.doc!.text), sandbox: 'allow-scripts', referrerPolicy: 'no-referrer', 'data-testid': 'document-page', style: { flex: 1, width: '100%', height: '100%', border: 0, background: '#fff' } })}
      </View>
    );
  } else {
    const doc = now.doc!;
    body = (
      <ScrollView className="flex-1" contentContainerStyle={{ ...side, paddingTop: 16, paddingBottom: (insets?.bottom ?? 0) + 32 }} {...({ dataSet: { document: kind } } as object)}>
        <View className="w-full self-center" style={{ maxWidth: kind === 'markdown' ? 760 : 1100 }}>
          {doc.text.trim() === '' ? (
            <Text variant="body-sm" tone="muted">This file is empty.</Text>
          ) : kind === 'markdown' ? (
            <MarkdownText text={doc.text} softBreaks onLinkPress={link} onCopyCode={onCopyCode} />
          ) : (
            <Text variant="body-sm" weight="regular" selectable style={{ fontFamily: MONO, lineHeight: 18 }}>
              {doc.text}
            </Text>
          )}
          {doc.cut ? (
            <Text variant="caption" tone="muted" className="pt-4">
              {`This is the first ${formatBytes(kind === 'page' ? PAGE_MAX_BYTES : DOCUMENT_MAX_BYTES)}${item.size != null ? ` of ${formatBytes(item.size)}` : ''}.${onSave ? ` ${saveLabel} to read the rest.` : ''}`}
            </Text>
          ) : null}
        </View>
      </ScrollView>
    );
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 bg-background" style={themeVars} accessibilityViewIsModal accessibilityLabel={`Reading ${item.name}`}>
        <View className="flex-row items-center gap-2 border-b border-overlay/[0.08] pb-2" style={{ ...side, paddingTop: (insets?.top ?? 0) + 10 }}>
          <View className="min-w-0 flex-1">
            <Text variant="body-lg" numberOfLines={1} accessibilityRole="header">
              {item.name}
            </Text>
            {under ? (
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {under}
              </Text>
            ) : null}
          </View>
          {page ? <Button size="sm" variant="secondary" label={asCode ? 'Page' : 'Code'} testID="document-page-switch" onPress={() => setAsCode((c) => !c)} /> : null}
          {onSave && readable ? <IconButton icon="download-solid" size="md" tooltip={saveLabel} accessibilityLabel={saveLabel} onPress={() => onSave(item)} /> : null}
          <IconButton icon="close" size="md" hitSlop={8} accessibilityLabel="Close" onPress={onClose} />
        </View>
        {body}
      </View>
    </Modal>
  );
}

function Notice({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }) {
  return (
    <View className="flex-1 items-center justify-center gap-2 p-6">
      <Icon name="document" size={28} tone="muted" />
      <Text variant="body-lg" className="text-center">
        {title}
      </Text>
      {description ? (
        <Text variant="body-sm" tone="muted" className="max-w-[360px] text-center">
          {description}
        </Text>
      ) : null}
      {children ? <View className="flex-row gap-2 pt-2">{children}</View> : null}
    </View>
  );
}
