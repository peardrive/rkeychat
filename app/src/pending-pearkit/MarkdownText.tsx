/**
 * PearKit's MarkdownText with one addition, staged here until PearKit takes it: `renderText`, the plain words drawn by
 * the app, so a name in a message is a button in the middle of formatted words (the mentions, Guy 2026-12-15).
 * Everything else is PearKit's own, unchanged (pearkit--projects-shell/src/components/MarkdownText).
 */
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { cn } from '../../../../pearkit--projects-shell/src/utils/cn';
import { copyToClipboard } from '../../../../pearkit--projects-shell/src/utils/clipboard';
import { Icon } from '../../../../pearkit--projects-shell/src/icons/Icon';
import type { ColorToken } from '../../../../pearkit--projects-shell/src/theme/tokens';
import { Text, type TextVariant } from '../../../../pearkit--projects-shell/src/components/Text/Text';
import { parseMarkdown, type Block, type Inline } from '../../../../pearkit--projects-shell/src/components/MarkdownText/markdown';

export * from '../../../../pearkit--projects-shell/src/components/MarkdownText/markdown';

export type MarkdownVariant = 'body' | 'body-sm';

export interface MarkdownTextProps {
  text: string;
  /** The size of the running text. Headings, code and lists scale with it. Default `body`. */
  variant?: MarkdownVariant;
  /** A link was pressed. Without it the link opens with `Linking.openURL`. */
  onLinkPress?: (url: string) => void;
  /** The colour of the running text. Default `foreground`. */
  tone?: ColorToken;
  /** Let the words be selected. Default true. */
  selectable?: boolean;
  /**
   * Told after a code block was tapped and copied, with the code and whether it reached the clipboard (a toast, say).
   * Tapping a code block always copies its exact text, the lines between the fences, never what the screen shows.
   */
  onCopyCode?: (code: string, ok: boolean) => void;
  /**
   * Read a line end inside a paragraph as a space, as a Markdown document wrapped at a column is meant to be read
   * (a file being shown, not a message someone typed). Off by default.
   */
  softBreaks?: boolean;
  /**
   * The plain words between the marks, drawn by the app (names as buttons, say). Return the words themselves, or a
   * mix of words and inline pieces. Not called inside code.
   */
  renderText?: (text: string) => React.ReactNode;
  className?: string;
  style?: StyleProp<ViewStyle>;
}

const MONO = Platform.select({ web: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', ios: 'Menlo', default: 'monospace' });

const scale: Record<MarkdownVariant, { text: TextVariant; line: number; code: TextVariant; codeLine: number; h: [TextVariant, TextVariant, TextVariant] }> = {
  body: { text: 'body', line: 19, code: 'body-sm', codeLine: 18, h: ['title', 'body-lg', 'body'] },
  'body-sm': { text: 'body-sm', line: 18, code: 'label', codeLine: 17, h: ['body-lg', 'body', 'body-sm'] },
};

/**
 * Markdown as nested `Text` and `View`, with no dependency: paragraphs, headings, bold, italic, inline code, fenced
 * code, lists, quotes, links and rules — what a chat message or an agent's answer needs. The reading rules live in
 * `markdown.ts` (`parseMarkdown`, `parseInline`, `plainText`).
 */
export function MarkdownText({ text, variant = 'body', onLinkPress, tone = 'foreground', selectable = true, onCopyCode, softBreaks = false, renderText, className, style }: MarkdownTextProps) {
  const blocks = useMemo(() => parseMarkdown(text, { softBreaks }), [text, softBreaks]);
  const s = scale[variant];
  const open = (href: string) => {
    if (onLinkPress) onLinkPress(href);
    else void Linking.openURL(href).catch(() => {});
  };
  return (
    <RenderText.Provider value={renderText ?? null}>
    <View className={cn('gap-2', className)} style={style}>
      {blocks.map((b, i) => (
        <BlockView key={i} block={b} s={s} tone={tone} selectable={selectable} open={open} onCopyCode={onCopyCode} />
      ))}
    </View>
    </RenderText.Provider>
  );
}

type Scale = (typeof scale)[MarkdownVariant];

function BlockView({ block: b, s, tone, selectable, open, onCopyCode }: { block: Block; s: Scale; tone: ColorToken; selectable: boolean; open: (href: string) => void; onCopyCode?: (code: string, ok: boolean) => void }) {
  switch (b.type) {
    case 'paragraph':
      return (
        <Text variant={s.text} tone={tone} selectable={selectable} style={{ lineHeight: s.line }}>
          <Spans nodes={b.children} s={s} tone={tone} open={open} />
        </Text>
      );
    case 'heading': {
      const v = s.h[b.level - 1]!;
      return (
        <Text variant={v} weight={b.level === 1 ? 'bold' : 'semibold'} tone={tone} selectable={selectable} accessibilityRole="header" className={b.level === 1 ? 'pt-1' : undefined}>
          <Spans nodes={b.children} s={s} tone={tone} open={open} />
        </Text>
      );
    }
    case 'code':
      return <CodeBlock code={b.text} lang={b.lang} s={s} tone={tone} selectable={selectable} onCopy={onCopyCode} />;
    case 'list':
      return (
        <View className="gap-1" accessibilityRole="list">
          {b.items.map((item, i) => (
            <View key={i} className="flex-row gap-2 pl-1">
              <Text variant={s.text} tone={b.ordered ? 'muted' : tone} style={{ lineHeight: s.line, minWidth: b.ordered ? 18 : 10, textAlign: b.ordered ? 'right' : 'center' }}>
                {b.ordered ? `${b.start + i}.` : '•'}
              </Text>
              <Text variant={s.text} tone={tone} selectable={selectable} className="min-w-0 flex-1" style={{ lineHeight: s.line }}>
                <Spans nodes={item} s={s} tone={tone} open={open} />
              </Text>
            </View>
          ))}
        </View>
      );
    case 'quote':
      return (
        <View className="gap-2 border-l-2 border-overlay/20 pl-3">
          {b.children.map((c, i) => (
            <BlockView key={i} block={c} s={s} tone="muted" selectable={selectable} open={open} onCopyCode={onCopyCode} />
          ))}
        </View>
      );
    case 'hr':
      return <View className="my-1 h-px bg-overlay/10" accessibilityRole="none" />;
  }
}

/** How long the copy mark stays after a touch, a hover ending, or a copy. */
const SHOW_MS = 1800;

/**
 * A fenced code block (Guy, 2026-11-30: "simply clicking tapping on this block right here should copy it ... It should
 * never ever copy anything other than the explicit full code"). Every line is shown, wrapped, never cut. A tap copies
 * `code` exactly; the copy mark sits at its top right, shown for a moment whenever the block is touched or hovered
 * (like the hidden arrows of a scrolling row), and turns into a tick once the code is on the clipboard.
 */
function CodeBlock({ code, lang, s, tone, selectable, onCopy }: { code: string; lang?: string; s: Scale; tone: ColorToken; selectable: boolean; onCopy?: (code: string, ok: boolean) => void }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const showFor = (ms: number) => {
    setShown(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { setShown(false); setCopied(false); }, ms);
  };
  const copy = async () => {
    const ok = await copyToClipboard(code);
    onCopy?.(code, ok);
    setCopied(ok);
    showFor(SHOW_MS);
  };
  const what = lang ? `${lang} code` : 'code';
  return (
    <Pressable
      onPress={copy}
      onPressIn={() => showFor(SHOW_MS)}
      onHoverIn={() => { setShown(true); if (timer.current) clearTimeout(timer.current); }}
      onHoverOut={() => showFor(600)}
      // a finger that lands on the block to scroll still shows the mark, though the press is cancelled
      {...({ onTouchStart: () => showFor(SHOW_MS) } as object)}
      // On the web a "button" role draws a <button>, and the message around it is one already: a button inside a button
      // is invalid HTML. The web keeps the label (and the tap); a phone's native view keeps the role.
      accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
      accessibilityLabel={`${what}. Tap to copy`}
      accessibilityHint={copied ? 'Copied' : undefined}
      className="relative rounded-md border border-overlay/[0.06] bg-inset py-2 pl-3 pr-9"
    >
      <Text variant={s.code} weight="regular" tone={tone} selectable={selectable} style={{ fontFamily: MONO, lineHeight: s.codeLine } as TextStyle}>
        {code}
      </Text>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className={cn('absolute right-1.5 top-1.5 rounded-sm bg-overlay/10 p-1', shown || copied ? 'opacity-100' : 'opacity-0')}
        style={Platform.OS === 'web' ? ({ transition: 'opacity 150ms' } as ViewStyle) : undefined}
      >
        <Icon name={copied ? 'tick' : 'copy'} size={14} tone={copied ? 'primary-text' : 'muted'} />
      </View>
    </Pressable>
  );
}

const RenderText = createContext<((text: string) => React.ReactNode) | null>(null);
function Words({ text }: { text: string }) {
  const render = useContext(RenderText);
  return <>{render ? render(text) : text}</>;
}

function Spans({ nodes, s, tone, open, bold, italic }: { nodes: Inline[]; s: Scale; tone: ColorToken; open: (href: string) => void; bold?: boolean; italic?: boolean }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.type) {
          case 'text':
            return <Words key={i} text={n.text} />;
          case 'bold':
            return (
              <Text key={i} variant={s.text} weight="bold" tone={tone} style={italic ? { fontStyle: 'italic' } : undefined}>
                <Spans nodes={n.children} s={s} tone={tone} open={open} bold italic={italic} />
              </Text>
            );
          case 'italic':
            return (
              <Text key={i} variant={s.text} weight={bold ? 'bold' : undefined} tone={tone} style={{ fontStyle: 'italic' }}>
                <Spans nodes={n.children} s={s} tone={tone} open={open} bold italic />
              </Text>
            );
          case 'code':
            return (
              <Text key={i} variant={s.code} weight="regular" tone={tone} className="rounded-xs bg-overlay/[0.08] px-1" style={{ fontFamily: MONO } as TextStyle}>
                {n.text}
              </Text>
            );
          case 'link':
            return (
              <Text
                key={i}
                variant={s.text}
                weight={bold ? 'bold' : 'medium'}
                tone="primary-text"
                className="underline"
                accessibilityRole="link"
                onPress={() => open(n.href)}
                style={italic ? { fontStyle: 'italic' } : undefined}
              >
                <Spans nodes={n.children} s={s} tone="primary-text" open={open} bold={bold} italic={italic} />
              </Text>
            );
        }
      })}
    </>
  );
}
