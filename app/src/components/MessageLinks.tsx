/**
 * The links in a conversation's messages (Guy, 2026-12-11: "if there's a link ... I want to be able to click on it,
 * tap on it, and open it in a browser. And then also, if somebody sends me a link to a space or a ... chat room ...
 * it should show up as ... a block ... And if it's a room invite link, it will ask you, do you want to join this
 * room or a space?").
 *
 * - A web address opens in the system's browser (`openOutside`).
 * - A space link (pearcore://…) is read by the daemon without being used, and drawn as a block under its message
 *   (`LinkBlocks`, `linkCard`). A press asks first; only the yes knocks, with the invitation the app already has
 *   (Join with key does the same thing with a pasted one).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { getApi } from '../api';
import { Button, Dialog, LinkBlocks, isSpaceLink, spaceLinks, useToast, type ChatMessage, type DescribeLink } from '../kit';
import { useStore } from '../store/context';
import { linkAsk, linkCard, linkPress, type LinkPress, type LinkSeen } from '../store/linkCard';
import { openOutside } from '../store/outside';
import type { LinkInfo } from '../types';

interface Asking {
  href: string;
  press: Exclude<LinkPress, null>;
  author: string;
}

export function useMessageLinks(messages: ChatMessage[], me: string | undefined) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const [infos, setInfos] = useState<Record<string, LinkInfo>>({});
  const [now, setNow] = useState(() => Date.now());
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);

  // each space link, with the first message that holds it (who posted it, when)
  const held = useMemo(() => {
    const m = new Map<string, ChatMessage>();
    for (const msg of messages) {
      if (msg.redacted || msg.system || !msg.text?.includes('://')) continue;
      for (const href of spaceLinks(msg.text)) if (!m.has(href)) m.set(href, msg);
    }
    return m;
  }, [messages]);
  const hrefs = useMemo(() => [...held.keys()].join('\n'), [held]);

  // Read each one; read them again when a knock of this device changes (waiting, let in, refused).
  const knocks = state.knocks;
  useEffect(() => {
    if (!hrefs) return;
    let gone = false;
    for (const href of hrefs.split('\n')) {
      getApi()
        .readLink(href)
        .catch((): LinkInfo => ({ kind: 'unknown' }))
        .then((info) => {
          if (!gone) setInfos((all) => ({ ...all, [href]: info }));
        });
    }
    return () => {
      gone = true;
    };
  }, [hrefs, knocks]);

  // an invitation runs out while the page is open
  useEffect(() => {
    if (!hrefs) return;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [hrefs]);

  const seenOf = useCallback((m: ChatMessage): LinkSeen => ({ author: m.author.name, mine: !!me && m.author.id === me, ts: m.ts, now }), [me, now]);

  const describe = useCallback<DescribeLink>((href, m) => linkCard(infos[href], seenOf(m)), [infos, seenOf]);

  const onLinkPress = useCallback(
    (url: string) => {
      if (!isSpaceLink(url)) return void openOutside(url);
      const m = held.get(url);
      if (!m) return;
      const seen = seenOf(m);
      const press = linkPress(infos[url], seen);
      if (press) return setAsking({ href: url, press, author: m.author.name });
      // nothing to do with it: say why, so a press on the words is never dead
      const card = linkCard(infos[url], seen);
      toast({ title: card.title, description: card.subtitle });
    },
    [held, infos, seenOf, toast],
  );

  const confirm = async () => {
    if (!asking) return;
    setBusy(true);
    try {
      const { device } = await actions.claimInvitation(asking.href);
      if (device) toast({ title: "That is a new device's code", description: 'It asks to be signed in to your account: look at it under Home (Needs you) and say yes or no.', tone: 'success' });
      else toast({ title: 'Knocking', description: 'It waits under Home until the owner lets you in, even if you close the app.', tone: 'success' });
      setAsking(null);
    } catch (e) {
      toast({ title: asking.press === 'join' ? 'Could not join' : 'Could not answer it', description: (e as Error).message, tone: 'danger' });
      setAsking(null);
    } finally {
      setBusy(false);
    }
  };

  const words = asking ? linkAsk(asking.press, asking.author) : null;
  const dialog = (
    <Dialog
      open={!!asking}
      onClose={() => (busy ? undefined : setAsking(null))}
      icon="link"
      title={words?.title ?? ''}
      description={words?.description}
      actions={
        <>
          <Button label="Cancel" variant="ghost" disabled={busy} onPress={() => setAsking(null)} />
          <Button label={words?.confirm ?? 'Join'} variant="primary" loading={busy} onPress={() => void confirm()} testID="link-ask-confirm" />
        </>
      }
    />
  );

  return { describe, onLinkPress, dialog };
}

/** Around a message list: its rows draw a block for each space link. */
export function MessageLinks({ describe, children }: { describe: DescribeLink; children: React.ReactNode }) {
  return <LinkBlocks describe={describe}>{children}</LinkBlocks>;
}
