/**
 * A key and everything signed under it, drawn as a tree.
 *
 * The key that holds the authority is the top row, in its own frame, with a badge that names it. What it signed is
 * indented under it on a rail; what runs on one of those is one step further in. Authority goes down only, and the
 * picture says so without a sentence: nothing on a row can reach the row beside it or the one above.
 *
 * Heard 2026-12-11, about a flat list of devices: "there's no indentation and there's no indication of which one
 * the root is ... it is a hierarchy. It is a clear root and then sub keys that are signed."
 *
 * A row is a mark (a device, an agent, a person: the caller's), a label, one line under it, a tag ("waiting",
 * "retired") and a control at the right. `faint` is for what is not in the tree now (left, retired, refused);
 * a device that is only offline is not faint. `struck` crosses the label out.
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { View } from 'react-native';
import { Icon, StatusPill, Text, useTheme, withAlpha } from 'pearkit';
import type { IconName } from 'pearkit';

type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'primary' | 'info' | 'accent';

export interface KeyTreeNode {
  id: string;
  label: string;
  caption?: string;
  mark?: React.ReactNode;
  tag?: string;
  tagTone?: Tone;
  faint?: boolean;
  struck?: boolean;
  control?: React.ReactNode;
  children?: KeyTreeNode[];
  testID?: string;
}

export interface KeyTreeProps {
  root: KeyTreeNode;
  /** The words on the top row's badge. Default "Account key". */
  badge?: string;
  badgeIcon?: IconName;
  /** The top row is drawn as a warning: the key is lost, retired, or not trusted. */
  rootTone?: 'primary' | 'danger' | 'neutral';
  className?: string;
  testID?: string;
}

const RAIL = 22; // the width a level is indented by
const ELBOW = 25; // how far down a row its branch meets it: the middle of a one-line row's mark

function Row({ node, small }: { node: KeyTreeNode; small?: boolean }) {
  return (
    <View className="min-h-[50px] flex-row items-center gap-2.5 py-2" style={{ opacity: node.faint ? 0.55 : 1 }} testID={node.testID}>
      {node.mark ? <View>{node.mark}</View> : null}
      <View className="min-w-0 flex-1">
        <View className="flex-row flex-wrap items-center gap-x-2 gap-y-0.5">
          <Text variant={small ? 'body-sm' : 'body-lg'} numberOfLines={1} style={[{ fontWeight: '600', flexShrink: 1 }, node.struck ? ({ textDecorationLine: 'line-through' } as never) : null]}>
            {node.label}
          </Text>
          {node.tag ? <StatusPill label={node.tag} tone={node.tagTone ?? 'neutral'} size="sm" dot={false} /> : null}
        </View>
        {node.caption ? (
          <Text variant="micro" tone="subtle">
            {node.caption}
          </Text>
        ) : null}
      </View>
      {node.control ? <View>{node.control}</View> : null}
    </View>
  );
}

/** The rows under one row, on a rail: a line down the left, a short branch into each. */
function Branch({ nodes, depth }: { nodes: KeyTreeNode[]; depth: number }) {
  const theme = useTheme();
  const line = withAlpha(theme.colors.overlay, 0.26);
  return (
    <View>
      {nodes.map((n, i) => {
        const last = i === nodes.length - 1;
        return (
          <View key={n.id} className="flex-row">
            <View style={{ width: RAIL }}>
              {/* the rail: all the way down past this row, or only to its branch when it is the last */}
              <View style={[{ position: 'absolute', left: 9, top: 0, width: 2, borderRadius: 1, backgroundColor: line }, last ? { height: ELBOW } : { bottom: 0 }]} />
              <View style={{ position: 'absolute', left: 9, top: ELBOW - 1, width: RAIL - 11, height: 2, borderRadius: 1, backgroundColor: line }} />
            </View>
            <View className="min-w-0 flex-1">
              <Row node={n} small={depth > 0} />
              {n.children?.length ? <Branch nodes={n.children} depth={depth + 1} /> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function KeyTree({ root, badge = 'Account key', badgeIcon = 'key-solid' as IconName, rootTone = 'primary', className, testID }: KeyTreeProps) {
  const theme = useTheme();
  const colour = rootTone === 'danger' ? theme.colors.danger : rootTone === 'neutral' ? theme.colors['icon-strong'] : theme.colors.primary;
  return (
    <View className={className} testID={testID}>
      <View
        className="rounded-card border px-3 pb-1 pt-2"
        style={{ borderColor: withAlpha(colour, rootTone === 'neutral' ? 0.35 : 0.75), backgroundColor: withAlpha(colour, rootTone === 'neutral' ? 0.05 : 0.1) }}
      >
        <View className="flex-row items-center gap-1.5 self-start rounded-full px-2 py-0.5" style={{ backgroundColor: colour }}>
          <Icon name={badgeIcon} size={12} color={rootTone === 'neutral' ? theme.colors.background : (theme.colors['primary-foreground'] ?? '#fff')} emboss={false} />
          <Text variant="micro" style={{ fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase', color: rootTone === 'neutral' ? theme.colors.background : (theme.colors['primary-foreground'] ?? '#fff') }}>
            {badge}
          </Text>
        </View>
        <Row node={root} />
      </View>
      {root.children?.length ? (
        <View style={{ paddingLeft: 12 }}>
          <Branch nodes={root.children} depth={0} />
        </View>
      ) : null}
    </View>
  );
}
