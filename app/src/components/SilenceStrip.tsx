/**
 * Why nobody answers in this project, above the field, with the one thing to do about it (Guy, 2026-12-12: "i tried
 * typing in the house manager project and there was no response from the agent ... if the default one dies or craps
 * out, there's no fix in the app").
 *
 * The daemon says why (`RoomSnapshot.silence`); `store/silence.ts` puts it in words; this draws it and does the one
 * thing. A daemon that says nothing of it leaves the page as it was.
 */
import React, { useState } from 'react';
import { getApi } from '../api';
import { AgentMark, NoticeStrip, useToast } from '../kit';
import { useStore } from '../store/context';
import { silenceWords, type SilenceFix } from '../store/silence';
import { AddPeerFlow } from './AddPeerFlow';

export function SilenceStrip({ topic, onSetup, className }: { topic: string | null; onSetup?: () => void; className?: string }) {
  const { state } = useStore();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const room = topic ? state.rooms[topic] : null;
  const silence = topic ? state.details[topic]?.silence : null;
  const words = silenceWords(silence);

  const run = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await what();
      toast({ title: done, tone: 'success' });
    } catch (e) {
      toast({ title: 'That did not work', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  const fix = (act: SilenceFix) => {
    const agent = silence?.agent ?? '';
    if (act === 'add') return setAdding(true);
    if (act === 'sign-in') return onSetup?.();
    if (act === 'back') return void run(() => getApi().agentBack({ agent }), `@${agent} is coming back`);
    if (act === 'start' && topic) return void run(() => getApi().agentStart({ room: topic, agent }), `@${agent} started again`);
    if (act === 'allow') {
      const notice = (state.account?.agentNotices ?? []).find((n) => n.agent === agent && n.project === room?.name);
      return void run(() => getApi().agentNotice({ id: notice?.id, act: 'allow' }), `@${agent} is allowed again`);
    }
  };
  // "Sign in" needs the page that holds the sign-in: without it the words stand alone
  const action = words?.fix && !(words.fix.act === 'sign-in' && !onSetup) ? words.fix : null;

  return (
    <>
      {words ? (
        <NoticeStrip
          testID="silence"
          className={className}
          mark={<AgentMark size={26} style={{ opacity: silence?.why === 'none' ? 0.5 : 1 }} accessibilityLabel={silence?.agent ? `@${silence.agent}` : 'No agent'} />}
          title={words.title}
          detail={words.detail}
          tone={words.tone}
          action={action ? { label: action.label, onPress: () => fix(action.act), loading: busy, testID: 'silence-fix' } : undefined}
        />
      ) : null}
      <AddPeerFlow kind="agent" open={adding} project={topic} onClose={() => setAdding(false)} />
    </>
  );
}
