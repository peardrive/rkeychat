/**
 * Staged here until rKeyChat moves to PearKit develop: PearKit's `Attachments` (Chat/Attachments.tsx), the same
 * props and the same drawing, with what a file that is not on this device says: "Not downloaded" (PearKit's says
 * "elsewhere") and "Downloading…" (PearKit's "fetching…"), the words the Files page uses, and a download mark in
 * place of the kind's icon, because a touch on such a chip brings the file down. A picture or a video that waits is
 * a chip too (it has nothing to show yet): `splitAttachments` already puts it there.
 */
import React from 'react';
import { Platform, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { cn } from '../../../../pearkit--projects-shell/src/utils/cn';
import { formatBytes } from '../../../../pearkit--projects-shell/src/utils/format';
import { Icon } from './Icon';
import { statusToken } from '../../../../pearkit--projects-shell/src/theme/tones';
import { Text } from '../../../../pearkit--projects-shell/src/components/Text/Text';
import { Thumbnail, fileKindMeta } from '../../../../pearkit--projects-shell/src/components/Thumbnail/Thumbnail';
import { RetryImage } from '../../../../pearkit--projects-shell/src/components/Thumbnail/RetryImage';
import { attachmentAspect, attachmentKind, galleryLayout, splitAttachments } from '../../../../pearkit--projects-shell/src/components/Chat/attachmentsLogic';
import type { IconName } from '../../../../pearkit--projects-shell/src/icons/registry';
import type { ChatAttachment } from '../../../../pearkit--projects-shell/src/components/Chat/types';

export interface AttachmentsProps {
  items: ChatAttachment[];
  /** Open one (a picture in the viewer, a file wherever the app opens files). Without it nothing is pressable. */
  onOpen?: (attachment: ChatAttachment, index: number) => void;
  /** A long press on a tile or chip: the message's actions (react, reply), for a message that is only its pictures. */
  onActions?: () => void;
  /** Under a message of mine the gallery and chips sit at the right. */
  align?: 'left' | 'right';
  /** The widest a gallery gets, in px. Default 300. */
  width?: number;
  /** Chips only, no gallery: a tight list for a sidebar or a search result. */
  compact?: boolean;
  className?: string;
  style?: StyleProp<ViewStyle>;
}

const web = Platform.OS === 'web';
/** The words of a file that is not on this device (the same as the Files page, app/src/files.ts). */
export const NOT_DOWNLOADED = 'Not downloaded';
export const DOWNLOADING = 'Downloading…';

/**
 * What a message carries, under its text: pictures and videos as a gallery (one keeps its shape, two side by
 * side, three as one over two, four or more as a grid with "+N" on the last), every other file as a small chip
 * with its kind, name and size. One press opens it. The same piece in every app's chat.
 */
export function Attachments({ items, onOpen, onActions, align = 'left', width = 300, compact = false, className, style }: AttachmentsProps) {
  const { gallery, files } = splitAttachments(compact ? [] : items);
  const chips = compact ? items.map((item, index) => ({ item, index })) : files;
  const right = align === 'right';
  const first = gallery[0]?.item;
  const layout = galleryLayout(gallery.length, { width, aspect: first ? attachmentAspect(first) : null });

  return (
    <View className={cn('gap-1.5', right ? 'items-end' : 'items-start', className)} style={style}>
      {gallery.length ? (
        <View accessibilityRole="list" accessibilityLabel={`${gallery.length} picture${gallery.length === 1 ? '' : 's'}`} style={{ width: layout.width, height: layout.height }}>
          {layout.cells.map((c, i) => {
            const { item, index } = gallery[i]!;
            const kind = attachmentKind(item);
            const last = i === layout.cells.length - 1 && layout.more > 0;
            const src = item.thumbnail || item.url;
            return (
              <Pressable
                key={`${item.name}-${index}`}
                onPress={onOpen ? () => onOpen(item, index) : undefined}
                onLongPress={onActions}
                disabled={!onOpen && !onActions}
                accessibilityRole="button"
                accessibilityLabel={last ? `Open ${item.name} and ${layout.more} more` : `Open ${item.name}`}
                accessibilityHint={onActions ? 'Hold for reactions and reply' : undefined}
                className={cn('absolute overflow-hidden rounded-control border border-overlay/[0.10] bg-inset active:border-primary/60', web && onOpen && 'cursor-pointer hover:border-overlay/[0.22]')}
                style={{ left: c.x, top: c.y, width: c.w, height: c.h }}
              >
                {src ? <RetryImage uri={src} resizeMode="cover" style={{ width: c.w, height: c.h }} accessibilityIgnoresInvertColors accessibilityLabel={item.name} /> : null}
                {kind === 'video' ? (
                  <View className="absolute inset-0 items-center justify-center">
                    <View className="h-9 w-9 items-center justify-center rounded-full bg-black/55">
                      <Icon name="play" size={18} tone="foreground" />
                    </View>
                  </View>
                ) : null}
                {last ? (
                  <View className="absolute inset-0 items-center justify-center bg-black/55">
                    <Text variant="title" weight="bold" tone="foreground">
                      +{layout.more}
                    </Text>
                  </View>
                ) : null}
                {item.state === 'fetching' ? (
                  <View className="absolute bottom-1 right-1 rounded-full bg-black/55 px-1.5 py-0.5">
                    <Text variant="micro" tone="foreground">
                      Downloading…
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {chips.length ? (
        <View className={cn('flex-row flex-wrap gap-1.5', right && 'justify-end')} style={{ maxWidth: Math.max(width, 220) }}>
          {chips.map(({ item, index }) => {
            const kind = attachmentKind(item);
            const meta = fileKindMeta[kind];
            return (
              <Pressable
                key={`${item.name}-${index}`}
                onPress={onOpen ? () => onOpen(item, index) : undefined}
                onLongPress={onActions}
                disabled={!onOpen && !onActions}
                accessibilityRole="button"
                accessibilityLabel={item.state === 'away' ? `Download ${item.name}` : `Open ${item.name}`}
                accessibilityHint={onActions ? 'Hold for reactions and reply' : undefined}
                className={cn('flex-row items-center gap-2 rounded-control border border-overlay/[0.10] bg-pane py-1.5 pl-1.5 pr-2.5 active:border-primary/60', web && onOpen && 'cursor-pointer hover:border-overlay/[0.22]')}
                style={{ maxWidth: 240 }}
              >
                {item.state === 'away' || item.state === 'fetching' ? (
                  <View className="h-7 w-7 items-center justify-center rounded-md bg-overlay/[0.06]">
                    <Icon name={'download-solid' as IconName} size={15} tone={item.state === 'fetching' ? 'primary' : 'icon-strong'} />
                  </View>
                ) : item.thumbnail ? <Thumbnail source={item.thumbnail} kind={kind} size={28} radius={6} /> : (
                  <View className="h-7 w-7 items-center justify-center rounded-md bg-overlay/[0.06]">
                    <Icon name={meta.icon} size={15} tone={statusToken[meta.tone]} />
                  </View>
                )}
                <View className="min-w-0 shrink">
                  <Text variant="micro" weight="semibold" tone="foreground" numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text variant="micro" tone="muted" numberOfLines={1}>
                    {[item.size != null ? formatBytes(item.size) : null, item.state === 'away' ? NOT_DOWNLOADED : item.state === 'fetching' ? DOWNLOADING : null].filter(Boolean).join(' · ') || meta.label}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
