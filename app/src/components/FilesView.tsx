/**
 * The files shared in a project, newest first: PearKit's file views (list, expanded, grid). Every shared file
 * comes down to this device on its own (the daemon's file-keep.js), so a file is here (a small tick) or it is
 * "Not downloaded"; while it comes down it shows the same "Downloading 48%" line, bar and pie as everywhere else
 * in the kit, fed by the daemon's `file-progress`.
 *
 * A touch on a file opens it: a picture, film or sound in PearKit's media viewer, Markdown and text in the
 * document viewer. A file can be taken off this device again from its menu, one at a time.
 *
 * The project's owner can also delete files for everyone (Guy, 2026-12-15: "this is my space ... I should be able to
 * select and just be like, okay, let's just get rid of all of this"): from a file's menu, or with Select, several
 * at once. They leave every device's list; a copy in somebody's own folder stays theirs.
 *
 * A file no device that is on holds says where it is (the device that is off, or no device at all) and a touch
 * says so in full instead of trying a download that cannot work; one that no device holds at all, the owner can
 * take off the list from there (Guy, 2026-12-30: "There's a ton ... that still aren't responding").
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { getApi } from '../api';
import { ShareFilesTo } from './ShareFilesTo';
import { DocumentViewer, Button, Dialog, EmptyState, FileViews, MediaViewer, Menu, Text, ViewSwitcher, copyToClipboard, formatBytes, useTheme, useToast, viewableAttachments, withAlpha, type ChatAttachment, type FileViewColors, type FileViewItem, type FileViewMode, type MenuItem } from '../kit';
import { isTouch, rkc, viewerInsets } from '../hooks';
import { PRESS_AGAIN, canSendOut, sendOut } from '../sendOut';
import { bytesHere, documentFailure, downloadFailure, fileOpens, fileStanding, fileViewItemOf, filesSummary, gridColumnsFor, heldCopy, readFilesView, removeCopy, sourcePlace, transferKey, writeFilesView, fileMenu, type FileMenuKey, type FileStanding } from '../files';
import { attachmentOf } from '../store/mapping';
import { useStore } from '../store/context';
import { useChromeRoom } from '../chromeRoom';
import { useSmallPictures } from '../smallPictures';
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
  // bars that float over the page (the proposal `layout`): the list runs behind them and leaves them room
  const chrome = useChromeRoom();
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
  // the owner's Select: the files ticked, and the files asked about in "Delete for everyone?"
  const owner = !!(state.details[topic]?.ownerDevice || state.details[topic]?.owner);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [deleting, setDeleting] = useState<FileEntry[] | null>(null);
  const [sharing, setSharing] = useState<FileEntry[] | null>(null);
  // the file whose whereabouts are shown (its hash: the list is asked again, and the newest entry is the one read)
  const [where, setWhere] = useState<string | null>(null);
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
    setSelecting(false);
    setPicked(new Set());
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
      if (!quiet) toast({ ...downloadFailure(f.name, why), tone: 'danger' });
      void load(); // where the file stands may be known now
    } finally {
      setAsked(({ [f.hash]: _done, ...rest }) => rest);
    }
  }, [topic, toast, load]);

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

  // for everyone: out of every list, by one record in the project
  const deleteForEveryone = useCallback(async (gone: FileEntry[]) => {
    setBusy(true);
    try {
      const out = await getApi().deleteFiles({ room: topic, hashes: gone.map((f) => f.hash) });
      const set = new Set(out.deleted);
      setFiles((had) => (had ? { ...had, list: had.list.filter((x) => !set.has(x.hash)) } : had));
      toast({ title: out.deleted.length === 1 ? 'File deleted' : `${out.deleted.length} files deleted`, description: 'For everyone in this project.', duration: 2500 });
      setDeleting(null);
      setSelecting(false);
      setPicked(new Set());
      void load();
    } catch (e) {
      toast({ title: 'Could not delete', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }, [topic, toast, load]);
  const toggle = (f: FileEntry) => setPicked((had) => { const next = new Set(had); if (next.has(f.hash)) next.delete(f.hash); else next.add(f.hash); return next; });

  // the same attachments the chat shows, so the viewer and its pages are the same here
  // (a file that waits for a touch has nothing to open until it is here: the viewer does not pull it down by
  // paging onto it)
  const waiting = list.map((f, i) => (f.waits && standings[i] !== 'here' ? '1' : '0')).join('');
  const attachments = useMemo(() => list.map((f, i) => attachmentOf({ hash: f.hash, kind: 'file', name: f.name, mime: f.mime, size: f.size, w: f.w, h: f.h, url: f.url }, topic, waiting[i] === '1' ? 'away' : undefined)), [list, topic, waiting]);
  const viewable = useMemo(() => new Set(viewableAttachments(attachments).map((v) => v.index)), [attachments]);
  // a tile is drawn from a small picture made once, never from the whole photograph (smallPictures.ts)
  const pictures = list.flatMap((f, i) => (standings[i] === 'here' && f.mime?.startsWith('image/') ? [{ hash: f.hash, url: f.url ?? fileUrl(f, topic), size: f.size, mime: f.mime }] : []));
  const small = useSmallPictures(pictures);
  const latest = useRef({ list, standings, attachments, viewable });
  latest.current = { list, standings, attachments, viewable };

  const open = useCallback((f: FileEntry) => {
    const now = latest.current;
    const i = now.list.findIndex((x) => x.hash === f.hash);
    const standing = now.standings[i];
    if (i < 0 || standing === 'downloading') return;
    // no device that is on holds it: say where it is (and look again: a device may have come on since)
    if ((standing === 'offline' || standing === 'gone') && now.list[i].held) { setWhere(f.hash); return void load(); }
    if (standing !== 'here') return void download(f);
    // a file that is here always opens: it is in the conversation to be looked at
    if (fileOpens(f, now.viewable.has(i)) === 'media') setViewing(i);
    else setReading(f);
  }, [download, load]);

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
      thumbnail: standings[i] === 'here' && f.mime?.startsWith('image/') ? small({ hash: f.hash, url: f.url ?? fileUrl(f, topic), size: f.size, mime: f.mime }) : null,
    }),
  ).map((item, i) => (selecting ? { ...item, selected: picked.has(list[i].hash) } : item));
  const held = bytesHere(list, standings);
  const readingAtt = reading ? attachments[list.findIndex((x) => x.hash === reading.hash)] ?? null : null;
  const asking = removing ? removeCopy(removing) : null;
  const whereFile = where ? list.find((x) => x.hash === where && !x.local && !x.fetching && x.held) ?? null : null;
  const whereCopy = whereFile ? heldCopy(whereFile, { when: shortTime(whereFile.ts), owner }) : null;

  // the phone's own list: another app, its Files, Photos (sendOut.ts)
  const sendFileOut = async (f: FileEntry) => {
    try {
      await sendOut({ url: f.url ?? fileUrl(f, topic), name: f.name, mime: f.mime });
    } catch (e) {
      const why = (e as Error).message;
      if (why === PRESS_AGAIN) toast({ title: 'It is ready', description: `Press "Save or send…" once more for ${f.name}.`, duration: 4000 });
      else toast({ title: 'It could not be sent', description: why, tone: 'danger' });
    }
  };

  // which entries, their order and their colours: `fileMenu` (files.ts, tested); here only what each one does
  const menuItems = (f: FileEntry): MenuItem[] => {
    const i = list.findIndex((x) => x.hash === f.hash);
    const att = attachments[i];
    const does: Record<FileMenuKey, Pick<Extract<MenuItem, { label: string }>, 'icon' | 'onSelect'>> = {
      open: { icon: viewable.has(i) ? 'image' : 'document', onSelect: () => open(f) },
      save: { icon: 'download-solid', onSelect: () => att && saveCopy(att) },
      send: { icon: 'export-solid' as never, onSelect: () => void sendFileOut(f) },
      forward: { icon: 'send-solid' as never, onSelect: () => setSharing([f]) },
      where: { icon: 'info-solid' as never, onSelect: () => open(f) },
      download: { icon: 'download-solid', onSelect: () => void download(f) },
      name: { icon: 'copy', onSelect: () => void copyToClipboard(f.name).then((ok) => toast({ title: ok ? 'Name copied' : 'Could not copy', description: f.name, duration: 1500 })) },
      remove: { icon: 'close', onSelect: () => setRemoving(f) },
      delete: { icon: 'trash-solid' as never, onSelect: () => setDeleting([f]) },
    };
    return fileMenu(standings[i] ?? 'offline', { owner, held: !!f.held, canSave: !!att && canSaveCopy(), canSend: canSendOut() }).map((e) => ({
      key: e.key,
      label: e.label,
      disabled: e.disabled,
      danger: e.tone === 'danger',
      iconTone: e.tone === 'caution' ? ('warning' as const) : undefined,
      ...does[e.key],
    }));
  };

  const chosen = list.filter((f) => picked.has(f.hash));
  const header = selecting ? (
    <View className={phone ? 'flex-row items-center gap-2 px-3 pb-2 pt-3' : 'flex-row items-center gap-2 px-4 pb-2 pt-3'} testID="files-selecting">
      <Text variant="caption" weight="semibold" className="min-w-0 flex-1" numberOfLines={1}>
        {chosen.length ? `${chosen.length} selected` : 'Tap files to select them'}
      </Text>
      <Button size="sm" variant="ghost" label={chosen.length === list.length ? 'None' : 'All'} testID="files-select-all" onPress={() => setPicked(chosen.length === list.length ? new Set() : new Set(list.map((f) => f.hash)))} />
      <Button size="sm" variant="danger" label="Delete" disabled={!chosen.length} testID="files-delete-selected" onPress={() => setDeleting(chosen)} />
      <Button size="sm" variant="ghost" label="Done" testID="files-select-done" onPress={() => { setSelecting(false); setPicked(new Set()); }} />
    </View>
  ) : (
    <View className={phone ? 'flex-row items-center gap-2 px-3 pb-2 pt-3' : 'flex-row items-center gap-2 px-4 pb-2 pt-3'}>
      <Text variant="caption" tone="muted" className="min-w-0 flex-1" numberOfLines={2}>
        {filesSummary(standings, held ? formatBytes(held) : null)}
      </Text>
      {owner && list.length ? <Button size="sm" variant="ghost" label="Select" testID="files-select" onPress={() => setSelecting(true)} /> : null}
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
          header={chrome ? <><View style={{ height: chrome.top }} />{header}</> : header}
          bottomRoom={chrome ? chrome.bottom + 12 : phone ? 36 : 16}
          onOpen={(item) => item.extra && (selecting ? toggle(item.extra) : open(item.extra))}
          onMore={selecting ? undefined : (item) => item.extra && setMenu(item.extra)}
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
        failureText={documentFailure}
        insets={viewerInsets()}
      />
      <ShareFilesTo open={sharing !== null} onClose={() => setSharing(null)} from={topic} files={(sharing ?? []).map((f) => ({ hash: f.hash, name: f.name }))} />
      <Dialog
        open={deleting !== null}
        onClose={() => (busy ? undefined : setDeleting(null))}
        icon="alert-circle"
        title={deleting?.length === 1 ? `Delete ${deleting[0].name}?` : `Delete ${deleting?.length ?? 0} files?`}
        description="For everyone in this project: they leave every device's list and nobody can download them again. A copy somebody keeps in their own folder stays theirs."
        actions={
          <>
            <Button label="Cancel" variant="ghost" disabled={busy} onPress={() => setDeleting(null)} testID="files-delete-no" />
            <Button label="Delete for everyone" variant="danger" loading={busy} onPress={() => deleting && void deleteForEveryone(deleting)} testID="files-delete-yes" />
          </>
        }
      />
      <Dialog
        open={whereCopy !== null}
        onClose={() => (busy ? undefined : setWhere(null))}
        icon="alert-circle"
        title={whereCopy?.title ?? ''}
        description={whereCopy?.description}
        actions={
          whereCopy?.canDelete ? (
            <>
              <Button label="Close" variant="ghost" disabled={busy} onPress={() => setWhere(null)} testID="files-where-close" />
              <Button label="Take it off the list" variant="danger" loading={busy} onPress={() => whereFile && void deleteForEveryone([whereFile]).then(() => setWhere(null))} testID="files-where-delete" />
            </>
          ) : (
            <Button label="OK" onPress={() => setWhere(null)} testID="files-where-close" />
          )
        }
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
