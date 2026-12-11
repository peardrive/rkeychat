/**
 * The files shared in a project, newest first: PearKit's file views (list, expanded, grid). Every shared file
 * comes down to this device on its own (the daemon's file-keep.js), so a file is here (a small tick) or it is
 * "Not downloaded"; while it comes down it shows the same "Downloading 48%" line, bar and pie as everywhere else
 * in the kit, fed by the daemon's `file-progress`.
 *
 * A touch on a file opens it: a picture, film or sound in PearKit's media viewer, Markdown and text in the
 * document viewer. A file can be taken off this device again from its menu, one at a time.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { getApi } from '../api';
import { Button, Dialog, EmptyState, FileViews, MediaViewer, Menu, Text, ViewSwitcher, copyToClipboard, formatBytes, useTheme, useToast, viewableAttachments, withAlpha, type ChatAttachment, type FileViewColors, type FileViewItem, type FileViewMode, type MenuItem } from '../kit';
import { DocumentViewer } from '../pending-pearkit/DocumentViewer';
import { isTouch, rkc, viewerInsets } from '../hooks';
import { bytesHere, fileOpens, fileStanding, fileViewItemOf, filesSummary, gridColumnsFor, readFilesView, removeCopy, sourcePlace, transferKey, writeFilesView, type FileStanding } from '../files';
import { attachmentOf } from '../store/mapping';
import { useStore } from '../store/context';
import { shortTime } from '../time';
import { openOutside } from '../store/outside';
import type { FileEntry } from '../types';

export function fileUrl(f: Pick<FileEntry, 'hash' | 'name'>, topic?: string | null) {
  return `/api/file/${f.hash.slice(0, 16)}/${encodeURIComponent(f.name)}${topic ? `?room=${encodeURIComponent(topic)}` : ''}`;
}

/**
 * Can a file be handed out of the app here? On a computer, yes: a download in the system browser. On a phone
 * there is no way yet (the link that was copied there was of no use to anybody), so nothing offers it.
 */
export function canSaveCopy(): boolean {
  return !!rkc()?.desktop || !isTouch();
}

/** Save a copy of a file outside the app (a computer only: `canSaveCopy`). */
export function saveCopy(a: Pick<ChatAttachment, 'url'>) {
  if (!a.url || !canSaveCopy()) return;
  window.open(`${a.url}${a.url.includes('?') ? '&' : '?'}dl=1`, '_blank');
}

/** While a download shows, the list is asked again this often: a download the daemon gave up on leaves the page. */
const RECHECK_MS = 20_000;

export function FilesView({ topic, phone }: { topic: string; phone?: boolean }) {
  const { state, dispatch } = useStore();
  const { toast } = useToast();
  const theme = useTheme();
  const [files, setFiles] = useState<{ list: FileEntry[]; at: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [viewing, setViewing] = useState<number | null>(null);
  const [reading, setReading] = useState<FileEntry | null>(null);
  const [removing, setRemoving] = useState<FileEntry | null>(null);
  const [busy, setBusy] = useState(false);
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

  // A new file in a message, or one saved in the project's sources folder (the daemon says so): refresh.
  const thread = state.threads[`${topic}/${state.selected.conv ?? 'main'}`];
  const fileCount = thread?.items.reduce((n, r) => n + (r.att?.filter((a) => a.kind === 'file').length ?? 0), 0) ?? 0;
  const loaded = files !== null;
  useEffect(() => {
    if (loaded) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileCount, state.filesChanged[topic]]);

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

  // off this device: the room's copy goes, the others keep theirs, and it is not brought back on its own
  const remove = useCallback(async (f: FileEntry) => {
    setBusy(true);
    try {
      const out = await getApi().removeFile({ room: topic, hash: f.hash });
      dispatch({ type: 'fileRemoved', topic, hash: f.hash });
      setFiles((had) => (had ? { ...had, list: had.list.map((x) => (x.hash === f.hash ? { ...x, local: false, fetching: false, providers: Math.max(0, x.providers - 1) } : x)) } : had));
      toast({ title: 'Removed from this device', description: out.kept ? `${f.name}. The original stays where it was shared from.` : f.name, duration: 2500 });
      setRemoving(null);
      void load();
    } catch (e) {
      toast({ title: `Could not remove ${f.name}`, description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }, [topic, toast, dispatch, load]);

  // the same attachments the chat shows, so the viewer and its pages are the same here
  // (a file that waits for a touch has nothing to open until it is here: the viewer does not pull it down by
  // paging onto it)
  const waiting = list.map((f, i) => (f.waits && standings[i] !== 'here' ? '1' : '0')).join('');
  const attachments = useMemo(() => list.map((f, i) => attachmentOf({ hash: f.hash, kind: 'file', name: f.name, mime: f.mime, size: f.size, w: f.w, h: f.h, url: f.url }, topic, waiting[i] === '1' ? 'away' : undefined)), [list, topic, waiting]);
  const viewable = useMemo(() => new Set(viewableAttachments(attachments).map((v) => v.index)), [attachments]);
  const latest = useRef({ list, standings, attachments, viewable });
  latest.current = { list, standings, attachments, viewable };

  const open = useCallback((f: FileEntry) => {
    const now = latest.current;
    const i = now.list.findIndex((x) => x.hash === f.hash);
    const standing = now.standings[i];
    if (i < 0 || standing === 'downloading') return;
    if (standing !== 'here') return void download(f);
    // a file that is here always opens: it is in the conversation to be looked at
    if (fileOpens(f, now.viewable.has(i)) === 'media') setViewing(i);
    else setReading(f);
  }, [download]);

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
      detail: [f.size != null ? formatBytes(f.size) : null, sourcePlace(f), f.by, shortTime(f.ts)].filter(Boolean).join(' · '),
      // a picture that is here; one that is not would be downloaded by asking for it
      thumbnail: standings[i] === 'here' && f.mime?.startsWith('image/') ? f.url ?? fileUrl(f, topic) : null,
    }),
  );
  const held = bytesHere(list, standings);
  const readingAtt = reading ? attachments[list.findIndex((x) => x.hash === reading.hash)] ?? null : null;
  const asking = removing ? removeCopy(removing) : null;

  const menuItems = (f: FileEntry): MenuItem[] => {
    const i = list.findIndex((x) => x.hash === f.hash);
    const standing = standings[i];
    const att = attachments[i];
    const out: MenuItem[] = [];
    if (standing === 'here') {
      out.push({ key: 'open', label: 'Open', icon: viewable.has(i) ? 'image' : 'document', onSelect: () => open(f) });
      if (att && canSaveCopy()) out.push({ key: 'save', label: 'Save a copy', icon: 'download-solid', onSelect: () => saveCopy(att) });
      out.push({ key: 'remove', label: 'Remove from this device', icon: 'close', danger: true, onSelect: () => setRemoving(f) });
    } else if (standing !== 'downloading') {
      out.push({ key: 'download', label: standing === 'failed' ? 'Try again' : 'Download to this device', icon: 'download-solid', disabled: standing === 'offline', onSelect: () => void download(f) });
    }
    out.push({ key: 'name', label: 'Copy its name', icon: 'copy', onSelect: () => void copyToClipboard(f.name).then((ok) => toast({ title: ok ? 'Name copied' : 'Could not copy', description: f.name, duration: 1500 })) });
    return out;
  };

  const header = (
    <View className={phone ? 'flex-row items-center gap-2 px-3 pb-2 pt-3' : 'flex-row items-center gap-2 px-4 pb-2 pt-3'}>
      <Text variant="caption" tone="muted" className="min-w-0 flex-1" numberOfLines={2}>
        {filesSummary(standings, held ? formatBytes(held) : null)}
      </Text>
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
      <MediaViewer open={viewing !== null} items={attachments} index={viewing ?? 0} onIndexChange={setViewing} onClose={() => setViewing(null)} onShare={canSaveCopy() ? saveCopy : undefined} shareLabel="Save a copy" insets={viewerInsets()} />
      <DocumentViewer
        open={reading !== null}
        item={readingAtt}
        onClose={() => setReading(null)}
        onSave={canSaveCopy() ? saveCopy : undefined}
        onCopyCode={(_code, ok) => toast({ title: ok ? 'Copied' : 'Could not copy', duration: 1200 })}
        onLinkPress={(url) => void openOutside(url)}
        insets={viewerInsets()}
      />
      <Dialog
        open={removing !== null}
        onClose={() => (busy ? undefined : setRemoving(null))}
        icon="alert-circle"
        title={asking?.title ?? ''}
        description={asking?.description}
        actions={
          <>
            <Button label="Cancel" variant="ghost" disabled={busy} onPress={() => setRemoving(null)} />
            <Button label={asking?.confirm ?? 'Remove'} variant="danger" loading={busy} onPress={() => removing && void remove(removing)} />
          </>
        }
      />
    </View>
  );
}
