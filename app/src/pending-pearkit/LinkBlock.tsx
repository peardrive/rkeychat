/**
 * A link to a space, drawn as a block under the message that holds it (heard 2026-12-11: "if somebody sends me a
 * link to a space or a ... chat room ... it should show up as ... a block, where you actually pull the information
 * from it to show like what it is in the chat ... And then you can tap on it").
 *
 * The block is only the picture: an icon, what the link is, one line about it, and the word for what a press does.
 * What a link is, is the app's to say (it asks its own engine): the app hands the message list a `describe` through
 * `LinkBlocks`, and the row draws one block for each space link in the words. No describe, no blocks.
 *
 * Staged here until it moves into PearKit. There `describeLink` becomes a prop of MessageList beside `onLinkPress`;
 * the context is the way in while PearKit's own MessageList cannot be given a new prop.
 */
import React, { createContext, useContext } from 'react';
import { Platform, Pressable, View } from 'react-native';
import type { ChatMessage } from '../../../../pearkit--projects-shell/src/components/Chat/types';
import type { IconName } from '../../../../pearkit--projects-shell/src/icons/registry';
import { Text } from '../../../../pearkit--projects-shell/src/components/Text/Text';
import { cn } from '../../../../pearkit--projects-shell/src/utils/cn';
import { Icon } from './Icon';

export interface LinkCard {
  icon: IconName;
  /** What the link is: "Invitation to a project". */
  title: string;
  /** One line about it: who it is from, how long it is good for, how a knock stands. */
  subtitle?: string;
  /** The word for what a press does ("Join"). Without it the block is not pressed: it only says what the link is. */
  action?: string;
}

/** What the app says a link is, for one message. null: draw no block for it. */
export type DescribeLink = (href: string, message: ChatMessage) => LinkCard | null;

const Describe = createContext<DescribeLink | null>(null);

/** Around a message list: how its rows learn what the space links in their words are. */
export function LinkBlocks({ describe, children }: { describe: DescribeLink; children: React.ReactNode }) {
  return <Describe.Provider value={describe}>{children}</Describe.Provider>;
}
export const useDescribeLink = () => useContext(Describe);

export function LinkBlock({ card, onPress, testID }: { card: LinkCard; onPress?: () => void; testID?: string }) {
  const web = Platform.OS === 'web';
  const live = !!card.action && !!onPress;
  return (
    <Pressable
      onPress={live ? onPress : undefined}
      disabled={!live}
      accessibilityRole={live ? 'button' : 'text'}
      accessibilityLabel={[card.title, card.subtitle, live ? card.action : ''].filter(Boolean).join('. ')}
      testID={testID}
      className={cn(
        'flex-row items-center gap-2.5 rounded-control border border-overlay/[0.10] bg-pane py-2 pl-2 pr-3',
        live && 'active:border-primary/60',
        live && web && 'cursor-pointer hover:border-overlay/[0.22]',
      )}
      style={{ maxWidth: 340 }}
    >
      <View className="h-9 w-9 items-center justify-center rounded-md bg-overlay/[0.06]">
        <Icon name={card.icon} size={18} tone={live ? 'primary' : 'icon'} />
      </View>
      <View className="min-w-0 shrink">
        <Text variant="body-sm" tone={live ? 'foreground' : 'muted'} className="font-semibold" numberOfLines={1}>
          {card.title}
        </Text>
        {card.subtitle ? (
          <Text variant="micro" tone="muted" numberOfLines={3}>
            {card.subtitle}
          </Text>
        ) : null}
      </View>
      {live ? (
        <View className="ml-1 rounded-full bg-primary/15 px-2.5 py-1">
          <Text variant="micro" tone="primary" className="font-semibold">
            {card.action}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
