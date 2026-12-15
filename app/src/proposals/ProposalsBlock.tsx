/** Account › Proposals, on the live dev page only (docs/PROPOSALS.md): open one, and the bar appears over the app. */
import React from 'react';
import { View } from 'react-native';
import { ChoiceCard, SettingsBlock } from '../kit';
import { PROPOSALS, openProposalPage, useProposal } from './registry';

export function ProposalsBlock() {
  const open = useProposal();
  return (
    <SettingsBlock icon="star" title="Proposals" description="options to try, on the fake daemon">
      <View className="gap-2 px-1 pb-3 pt-1" testID="proposals">
        {PROPOSALS.map((p) => (
          <ChoiceCard key={p.id} title={p.title} description={`${p.options.length} options · ${p.where}`} selected={open?.id === p.id} onPress={() => openProposalPage(open?.id === p.id ? null : p.id)} />
        ))}
      </View>
    </SettingsBlock>
  );
}
