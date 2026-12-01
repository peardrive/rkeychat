/**
 * The files shared in a project, newest first: PearKit's file views (list, expanded, grid), each file with where
 * it stands on this device. A file that is elsewhere downloads on a touch, and shows the same "Downloading 48%"
 * line, bar and pie as everywhere else in the kit, fed by the daemon's `file-progress`.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { getApi } from '../api';
import { Button, EmptyState, FileViews, MediaViewer, Menu, Text, ViewSwitcher, copyToClipboard, formatBytes, useTheme, useToast, viewableAttachments, withAlpha, type ChatAttachment, type FileViewColors, type FileViewItem, type FileViewMode, type MenuItem } from '../kit';
import { rkc, viewerInsets } from '../hooks';
import { failureNote, fileStanding, fileViewItemOf, filesSummary, gridColumnsFor, readFilesView, transferKey, writeFilesView, type FileStanding } from '../files';
import { attachmentOf } from '../store/mapping';
import { useStore } from '../store/context';
import { shortTime } from '../time';
import type { FileEntry } from '../types';

export function fileUrl(f: Pick<FileEntry, 'hash' | 'name'>, topic?: string | null) {
  return `/api/file/${f.hash.slice(0, 16)}/${encodeURIComponent(f.name)}${topic ? `?room=${encodeURIComponent(topic)}` : ''}`;
}

/** Hand a file out of the app: the desktop opens a download in the system browser; a phone copies its link. */
export function shareAttachment(a: ChatAttachment, toast: (o: { title: string; description?: string; duration?: number }) => void) {
  if (!a.url) return;
  const dl = `${a.url}${a.url.includes('?') ? '&' : '?'}dl=1`;
  if (rkc()?.desktop || (typeof window !== 'undefined' && !('ontouchstart' in window))) window.open(dl, '_blank');
  else void copyToClipboard(dl).then((ok) => toast({ title: ok ? 'Link copied' : 'Could not copy', description: a.name, duration: 1500 }));
}

/** While a download shows, the list is asked again this often: a download the daemon gave up on leaves the page. */
const RECHECK_MS = 20_000;

export function FilesView({ topic, phone }: { topic: string; phone?: boolean }) {
  const { state } = useStore();
  const { toast } = useToast();
  const theme = useTheme();
  const [files, setFiles] = useState<{ list: FileEntry[]; at: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [viewing, setViewing] = useState<number | null>(null);
  const [menu, setMenu] = useState<FileEntry | null>(null);
  const [mode, setMode] = useState<FileViewMode>(() => readFilesView());
  const [width, setWidth] = useState(0);

  const load = useCallback(async () => {
    const at = Date.now();
    try {
      const list = await getApi().files(topic);
      setFiles({ list: list.sort((a, b) => b.ts - a.ts), at });
      setError(null);
    } catch (e) {
      setError((e as Error).message);
      setFiles((had) => had ?? { list: [], at });
    }
  }, [topic]);

  useEffect(() => {
    setFiles(null);
    setAsked({});
    setFailed({});
    void load();
  }, [load]);

  // A new file in a message: refresh.
  const thread = state.threads[`${topic}/${state.selected.conv ?? 'main'}`];
  const fileCount = thread?.items.reduce((n, r) => n + (r.att?.filter((a) => a.kind === 'file').length ?? 0), 0) ?? 0;
  const loaded = files !== null;
  useEffect(() => {
    if (loaded) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileCount]);

  const colors = useMemo<FileViewColors>(() => {
    const c = theme.colors;
    return { text: c.foreground, muted: c.muted, good: c.success, busy: c.warning, bad: c.danger, tile: withAlpha(c.overlay, 0.09), glyph: c['icon-strong'], line: withAlpha(c.overlay, 0.08), stripe: withAlpha(c.overlay, 0.045), accent: c.primary, onAccent: c['primary-foreground'] };
  }, [theme]);

  const list = files?.list ?? [];
  const situationOf = (f: FileEntry) => ({ transfer: state.transfers[transferKey(topic, f.hash)], listAt: files?.at ?? 0, asked: !!asked[f.hash], failed: failed[f.hash] ?? null });
  const standings: FileStanding[] = list.map((f) => fileStanding(f, situationOf(f)));
  const downloading = standings.some((s) => s === 'downloading');
  const arrived = list.filter((f) => !f.local && state.transfers[transferKey(topic, f.hash)]?.done).length;

  // a file arrived: the list says so from now on (and its picture can be drawn)
  useEffect(() => {
    if (arrived) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrived]);

  // while something is coming down, ask again now and then: a download that was given up on says nothing more
  useEffect(() => {
    if (!downloading) return;
    const t = setInterval(() => void load(), RECHECK_MS);
    return () => clearInterval(t);
  }, [downloading, load]);

  const download = useCallback(async (f: FileEntry, quiet?: boolean) => {
    setAsked((b) => ({ ...b, [f.hash]: true }));
    setFailed(({ [f.hash]: _gone, ...rest }) => rest);
    try {
      await getApi().fetchFile({ room: topic, hash: f.hash });
      setFiles((had) => (had ? { ...had, list: had.list.map((x) => (x.hash === f.hash ? { ...x, local: true, fetching: false } : x)) } : had));
    } catch (e) {
      const why = (e as Error).message;
      setFailed((x) => ({ ...x, [f.hash]: why }));
      if (!quiet) toast({ title: `Could not download ${f.name}`, description: why, tone: 'danger' });
    } finally {
      setAsked(({ [f.hash]: _done, ...rest }) => rest);
    }
  }, [topic, toast]);

  // the same attachments the chat shows, so the viewer and its pages are the same here
  const attachments = useMemo(() => list.map((f) => attachmentOf({ hash: f.hash, kind: 'file', name: f.name, mime: f.mime, size: f.size, w: f.w, h: f.h, url: f.url }, topic)), [list, topic]);
  const viewable = useMemo(() => new Set(viewableAttachments(attachments).map((v) => v.index)), [attachments]);
  const latest = useRef({ list, standings, attachments, viewable });
  latest.current = { list, standings, attachments, viewable };

  const open = useCallback((f: FileEntry) => {
    const now = latest.current;
    const i = now.list.findIndex((x) => x.hash === f.hash);
    const standing = now.standings[i];
    if (i < 0 || standing === 'downloading') return;
    if (standing !== 'here') return void download(f);
    if (now.viewable.has(i)) setViewing(i);
    else shareAttachment(now.attachments[i]!, toast);
  }, [download, toast]);

  if (!files) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator />
      </View>
    );
  }

  const items: FileViewItem<FileEntry>[] = list.map((f, i) =>
    fileViewItemOf(f, {
      ...situationOf(f),
      detail: [f.size != null ? formatBytes(f.size) : null, f.by, shortTime(f.ts)].filter(Boolean).join(' · '),
      // a picture that is here; one that is not would be downloaded by asking for it
      thumbnail: standings[i] === 'here' && f.mime?.startsWith('image/') ? f.url ?? fileUrl(f, topic) : null,
    }),
  );
  const waiting = list.filter((_, i) => standings[i] === 'away' || standings[i] === 'failed');

  const menuItems = (f: FileEntry): MenuItem[] => {
    const i = list.findIndex((x) => x.hash === f.hash);
    const standing = standings[i];
    const att = attachments[i];
    const out: MenuItem[] = [];
    if (standing === 'here') {
      if (viewable.has(i)) out.push({ key: 'open', label: 'Open', icon: 'image', onSelect: () => setViewing(i) });
      if (att) out.push({ key: 'save', label: rkc()?.desktop ? 'Save a copy' : 'Copy its link', icon: 'download-solid', onSelect: () => shareAttachment(att, toast) });
    } else if (standing !== 'downloading') {
      out.push({ key: 'download', label: standing === 'failed' ? 'Try again' : 'Download to this device', icon: 'download-solid', disabled: standing === 'offline', onSelect: () => void download(f) });
    }
    out.push({ key: 'name', label: 'Copy its name', icon: 'copy', onSelect: () => void copyToClipboard(f.name).then((ok) => toast({ title: ok ? 'Name copied' : 'Could not copy', description: f.name, duration: 1500 })) });
    return out;
  };

  const header = (
    <View className={phone ? 'flex-row items-center gap-2 px-3 pb-2 pt-3' : 'flex-row items-center gap-2 px-4 pb-2 pt-3'}>
      <Text variant="caption" tone="muted" className="min-w-0 flex-1" numberOfLines={1}>
        {filesSummary(standings)}
      </Text>
      {waiting.length > 1 ? <Button size="sm" variant="subtle" icon="download-solid" label="Download all" onPress={() => waiting.forEach((f) => void download(f, true))} /> : null}
      <ViewSwitcher value={mode} onChange={(m) => { setMode(m); writeFilesView(m); }} size={28} color={theme.colors.muted} accent={theme.colors.primary} onAccent={theme.colors['primary-foreground']} track={withAlpha(theme.colors.overlay, 0.08)} />
    </View>
  );

  return (
    // its own key: react-native-web starts watching a view's size only when the view is first drawn, and without
    // the key this one would be the waiting spinner's view carried on, so onLayout would never be called
    <View key="files" className="min-h-0 flex-1" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...({ dataSet: { filesView: mode } } as object)}>
      {error ? (
        <View className="items-center gap-2 py-4">
          <Text variant="caption" tone="danger">
            {error}
          </Text>
          <Button size="sm" label="Retry" onPress={load} />
        </View>
      ) : null}
      {list.length === 0 ? (
        error ? null : <EmptyState icon="files-solid" title="No files yet" description="Files shared in this project show here, with where each one is." />
      ) : (
        <FileViews<FileEntry>
          items={items}
          mode={mode}
          colors={colors}
          columns={gridColumnsFor(width)}
          header={header}
          bottomRoom={phone ? 36 : 16}
          onOpen={(item) => item.extra && open(item.extra)}
          onMore={(item) => item.extra && setMenu(item.extra)}
        />
      )}
      <Menu open={menu !== null} onClose={() => setMenu(null)} items={menu ? menuItems(menu) : []} />
      <MediaViewer open={viewing !== null} items={attachments} index={viewing ?? 0} onIndexChange={setViewing} onClose={() => setViewing(null)} onShare={(a) => shareAttachment(a, toast)} insets={viewerInsets()} />
    </View>
  );
}
