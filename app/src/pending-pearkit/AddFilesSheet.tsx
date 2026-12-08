/**
 * Staged here until it moves into PearKit: PearDrive's add window as a component (Guy, 2026-12-08: "adding a file
 * should literally be the exact same as it is on PearDrive, because we already have that modal, we already have the
 * how to add the files and even how to create or download from a link"). PearDrive draws it in its own page
 * (src/ui/index.html, the Adder); this is the same shape for every app:
 *
 *  - the files picked or dropped, as tiles (a picture shows itself, anything else its kind), each with an X;
 *  - after them, the two add items: "Add files" (the only thing that opens the file picker) and "Download from link"
 *    (a blank item with its own field; several of each, as wanted);
 *  - a line of words to go with them, and one button that adds them all.
 *
 * The whole window takes a drop. What adding means is the app's (`onAdd`); the window only gathers.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, Pressable, View } from 'react-native';
import { Button, Icon, Text, TextField, cn } from 'pearkit';
import { KeyboardSheet } from './KeyboardSheet';

export type AddItem = { file?: File; name?: string; url?: string };

export interface AddFilesSheetProps {
  open: boolean;
  onClose: () => void;
  /** Files to start with (dropped before the window opened). */
  initial?: File[];
  /** Add them; resolve when done (the window closes), throw to keep it open. */
  onAdd: (items: AddItem[], text: string) => Promise<void>;
  title?: string;
  /** Where they go, under the title ("To PearDrive · General"). */
  where?: string;
  testID?: string;
}

const kindIcon = (type: string) => (type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video' : type.startsWith('audio/') ? 'music' : 'document');

function Tile({ file, onRemove }: { file: File; onRemove: () => void }) {
  const url = useMemo(() => (file.type.startsWith('image/') && typeof URL !== 'undefined' ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return (
    <View className="relative overflow-hidden rounded-xl border border-overlay/10 bg-overlay/[0.04]" style={{ width: 96, height: 96 }} accessibilityLabel={file.name}>
      {url ? <Image source={{ uri: url }} style={{ width: 96, height: 72 }} resizeMode="cover" /> : (
        <View className="items-center justify-center" style={{ width: 96, height: 72 }}>
          <Icon name={kindIcon(file.type) as never} size={28} tone="icon" />
        </View>
      )}
      <Text variant="micro" numberOfLines={1} className="px-1.5 pt-0.5">
        {file.name}
      </Text>
      <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`} className="absolute right-1 top-1 h-6 w-6 items-center justify-center rounded-full bg-black/60">
        <Icon name="close" size={12} color="#fff" emboss={false} />
      </Pressable>
    </View>
  );
}

function AddItemTile({ icon, label, onPress, testID }: { icon: string; label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID} className="items-center justify-center gap-1.5 rounded-xl border border-dashed border-overlay/20 active:bg-overlay/[0.06]" style={{ width: 96, height: 96 }}>
      <View className="h-9 w-9 items-center justify-center rounded-full bg-overlay/[0.08]">
        <Icon name={icon as never} size={18} tone="foreground" />
      </View>
      <Text variant="micro" weight="semibold" tone="muted" className="text-center">
        {label}
      </Text>
    </Pressable>
  );
}

export function AddFilesSheet({ open, onClose, initial, onAdd, title = 'Add files', where, testID = 'add-files' }: AddFilesSheetProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [links, setLinks] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement | null>(null);
  // a new window starts with what was dropped and nothing else
  useEffect(() => {
    if (!open) return;
    setFiles(initial ?? []);
    setLinks([]);
    setText('');
    setBusy(false);
  }, [open, initial]);

  const pick = () => picker.current?.click();
  const take = (list: FileList | File[] | null) => {
    const more = Array.from(list ?? []);
    if (more.length) setFiles((f) => [...f, ...more]);
  };
  // the whole window takes a drop (web: the sheet's own element)
  const zone = useRef<unknown>(null);
  useEffect(() => {
    const el = zone.current as HTMLElement | null;
    if (!open || Platform.OS !== 'web' || !el?.addEventListener) return;
    const over = (e: DragEvent) => { e.preventDefault(); };
    const drop = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); take(e.dataTransfer?.files ?? null); };
    el.addEventListener('dragover', over);
    el.addEventListener('drop', drop);
    return () => { el.removeEventListener('dragover', over); el.removeEventListener('drop', drop); };
  }, [open]);

  const goodLinks = links.map((l) => l.trim()).filter((l) => /^https?:\/\/\S+$/i.test(l));
  const count = files.length + goodLinks.length;
  const add = async () => {
    setBusy(true);
    try {
      await onAdd([...files.map((file) => ({ file, name: file.name })), ...goodLinks.map((url) => ({ url }))], text.trim());
      onClose();
    } catch {
      // the app said why; the window stays with what was gathered
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardSheet open={open} onClose={onClose} title={title} testID={testID} width={560}>
      <View ref={zone as never} style={{ gap: 12 }}>
        {where ? (
          <Text variant="caption" tone="subtle" className="px-1">
            {where}
          </Text>
        ) : null}
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          {files.map((f, i) => (
            <Tile key={`${f.name}-${i}`} file={f} onRemove={() => setFiles(files.filter((_, j) => j !== i))} />
          ))}
          <AddItemTile icon="add" label="Add files" onPress={pick} testID="add-files-pick" />
          <AddItemTile icon="link" label="Download from link" onPress={() => setLinks([...links, ''])} testID="add-files-link" />
        </View>
        {links.map((l, i) => (
          <View key={i} className="flex-row items-center" style={{ gap: 8 }}>
            <View className="min-w-0 flex-1">
              <TextField value={l} onChangeText={(v) => setLinks(links.map((x, j) => (j === i ? v : x)))} placeholder="Paste a link" autoFocus testID={`add-files-link-${i}`} />
            </View>
            <Pressable onPress={() => setLinks(links.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel="Remove this link" className="h-8 w-8 items-center justify-center rounded-full bg-overlay/[0.08]">
              <Icon name="close" size={12} tone="icon" />
            </Pressable>
          </View>
        ))}
        <TextField value={text} onChangeText={setText} placeholder="Say something about them (optional)" testID="add-files-text" />
        <Button label={count ? `Add ${count} ${count === 1 ? 'file' : 'files'}` : 'Add files'} variant="primary" size="lg" disabled={!count} loading={busy} onPress={() => void add()} className={cn('self-stretch')} testID="add-files-done" />
        {Platform.OS === 'web' ? (
          // the browser's own picker, out of sight; "Add files" opens it
          <input ref={picker} type="file" multiple style={{ display: 'none' }} onChange={(e) => { take(e.currentTarget.files); e.currentTarget.value = ''; }} data-testid="add-files-input" />
        ) : null}
      </View>
    </KeyboardSheet>
  );
}
