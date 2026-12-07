import React, { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button, EmptyState, Icon, Text, cn } from 'pearkit';

/**
 * Staged here from PearKit develop (src/components/tools/QRScanner, unchanged but for the imports) until rKeyChat
 * moves from feat/chat-shell to develop; then kit.ts takes PearKit's own and this file goes.
 *
 * The camera, as a QR reader, with the frame around it: the counterpart of `QRCode`. A phone app shows one to
 * join what another device shows as a code (a Space, a project, a login).
 *
 * The camera module is the app's own, handed in through `renderCamera` (the way `MediaViewer` takes `renderMedia`
 * for its engine): `expo-camera` on a phone, a fake in a story, nothing on the web. Pearkit never imports it, so
 * the module stays optional for the apps that do not scan, and the screen around the camera is the same screen
 * everywhere. Without `renderCamera` the frame says there is no camera and offers the paste alternative.
 */
export interface QRCameraProps {
  /** The camera to use. */
  facing: 'back' | 'front';
  /** Scan while true: the app's camera must not report a code while false. */
  active: boolean;
  /** A code was read. The scanner accepts and de-duplicates it (`accept`, one code per `active` run) first. */
  onScan: (data: string) => void;
}

/** The camera's permission, from the app's own module. */
export interface QRCameraPermission {
  granted: boolean;
  /** False when the person refused for good: only Settings can change it now. */
  canAskAgain?: boolean;
  /** Ask again ("Allow the camera"). */
  ask: () => void | Promise<unknown>;
}

export interface QRScannerProps {
  /** Called with the code's text once `accept` says it is one of ours. Scanning pauses until `active` goes false and true again, or the key changes. */
  onScan: (data: string) => void;
  /** Which codes count. Default: any. A code that is refused keeps the scanner open. */
  accept?: (data: string) => boolean;
  /** Scan while true. Default true. */
  active?: boolean;
  /** What to tell the person. */
  title?: string;
  description?: string;
  /** The paste alternative under the frame; absent, no paste button. */
  onPaste?: () => void;
  pasteLabel?: string;
  /** A close button in the corner of the frame. */
  onClose?: () => void;
  /** The camera to use. Default `back`. */
  facing?: 'back' | 'front';
  /** Width : height of the frame. Default 1 (square). */
  aspectRatio?: number;
  /** The camera itself, drawn inside the frame. Absent: "No camera here" and the paste button. */
  renderCamera?: (camera: QRCameraProps) => ReactNode;
  /** The camera's permission. Absent: no permission gate (the app asked already). */
  permission?: QRCameraPermission;
  className?: string;
  style?: StyleProp<ViewStyle>;
}

export function QRScanner({
  onScan,
  accept,
  active = true,
  title,
  description,
  onPaste,
  pasteLabel,
  onClose,
  facing = 'back',
  aspectRatio,
  renderCamera,
  permission,
  className,
  style,
}: QRScannerProps) {
  // One code per run: `active` going false and true again (the person came back) starts a new run.
  const taken = useRef(false);
  useEffect(() => {
    taken.current = false;
  }, [active]);
  const onBarcode = useCallback(
    (data: string) => {
      if (!active || taken.current) return;
      const code = String(data ?? '');
      if (accept && !accept(code)) return;
      taken.current = true;
      onScan(code);
    },
    [active, accept, onScan],
  );

  const under = { title, description, onPaste, pasteLabel };
  if (!renderCamera)
    return <NoCamera {...under} onClose={onClose} aspectRatio={aspectRatio} className={className} style={style} />;
  if (permission && !permission.granted) {
    return (
      <View className={className} style={style}>
        <Frame aspectRatio={aspectRatio} onClose={onClose}>
          <View className="flex-1 items-center justify-center px-6">
            <EmptyState
              icon="scan-barcode"
              title="The camera is off for this app"
              description={
                permission.canAskAgain === false
                  ? 'Allow the camera in Settings to scan a code.'
                  : 'Allow the camera to scan a code.'
              }
              actions={
                permission.canAskAgain === false ? undefined : (
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Allow the camera"
                    onPress={() => void permission.ask()}
                  />
                )
              }
            />
          </View>
        </Frame>
        <Caption {...under} />
      </View>
    );
  }
  return (
    <View className={className} style={style}>
      <Frame aspectRatio={aspectRatio} onClose={onClose}>
        {renderCamera({ facing, active, onScan: onBarcode })}
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
          <View className="h-[62%] w-[62%] rounded-2xl border-2 border-white/70" />
        </View>
      </Frame>
      <Caption {...under} />
    </View>
  );
}

function Frame({
  aspectRatio = 1,
  className,
  style,
  onClose,
  children,
}: Pick<QRScannerProps, 'aspectRatio' | 'className' | 'style' | 'onClose'> & { children: React.ReactNode }) {
  return (
    <View className={cn('overflow-hidden rounded-2xl bg-inset', className)} style={[{ aspectRatio }, style]}>
      {children}
      {onClose ? (
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close the scanner"
          className="absolute right-3 top-3 h-9 w-9 items-center justify-center rounded-full bg-black/50"
        >
          <Icon name="close" size={18} color="#ffffff" />
        </Pressable>
      ) : null}
    </View>
  );
}

function Caption({
  title,
  description,
  onPaste,
  pasteLabel = 'Paste a code instead',
}: Pick<QRScannerProps, 'title' | 'description' | 'onPaste' | 'pasteLabel'>) {
  if (!title && !description && !onPaste) return null;
  return (
    <View className="items-center gap-2 pt-3">
      {title ? (
        <Text variant="body" weight="semibold">
          {title}
        </Text>
      ) : null}
      {description ? (
        <Text variant="caption" tone="muted" className="text-center">
          {description}
        </Text>
      ) : null}
      {onPaste ? <Button variant="subtle" size="sm" label={pasteLabel} onPress={onPaste} /> : null}
    </View>
  );
}

function NoCamera({
  title,
  description,
  onPaste,
  pasteLabel = 'Paste a code',
  onClose,
  aspectRatio,
  className,
  style,
}: Pick<
  QRScannerProps,
  'title' | 'description' | 'onPaste' | 'pasteLabel' | 'onClose' | 'aspectRatio' | 'className' | 'style'
>) {
  return (
    <View className={className} style={style}>
      <Frame aspectRatio={aspectRatio} onClose={onClose}>
        <View className="flex-1 items-center justify-center px-6">
          <EmptyState
            icon="scan-barcode"
            title="No camera here"
            description="Scanning needs a phone. Paste the code instead."
            actions={
              onPaste ? <Button variant="secondary" size="sm" label={pasteLabel} onPress={onPaste} /> : undefined
            }
          />
        </View>
      </Frame>
      <Caption title={title} description={description} />
    </View>
  );
}
