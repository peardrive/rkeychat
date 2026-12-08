/**
 * Staged here until rKeyChat moves to PearKit develop: PearKit's agent picture with the filled robot (Guy,
 * 2026-12-08, a dev-page note: "let's go ahead and change the agent icon everywhere ... I actually really like the
 * new one that we have in that Agents list"). The same props as PearKit's AgentMark, and vite.config.ts puts it in
 * place of PearKit's own wherever PearKit draws an agent (chat messages, asks, profiles, Home's Online), so an agent
 * looks the same on every page. On develop the change goes into AgentMark itself.
 */
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { cn } from 'pearkit';
import { Glyph } from './DockGlyphs';

export interface AgentMarkProps {
  size?: number;
  className?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function AgentMark({ size = 24, className, style, accessibilityLabel = 'AI' }: AgentMarkProps) {
  return (
    <View accessible accessibilityLabel={accessibilityLabel} className={cn('items-center justify-center rounded-full border border-primary/40 bg-primary/[0.16]', className)} style={[{ width: size, height: size }, style]}>
      <Glyph name="robot-solid" size={Math.round(size * 0.6)} tone="primary" />
    </View>
  );
}
