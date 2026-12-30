/**
 * Inviting and joining, both sides of the same coin (Guy, 2026-12-04: "we have a way to invite them from the
 * settings, but we actually have no way to join"; docs/invite-and-join-plan.md, part 1).
 *
 * - JoinDialog: "Join with key". On the phone the camera opens to scan the invitation's QR code (PearKit QRScanner),
 *   with "Paste a code instead"; on a computer, paste the invitation (a pearcore:// link). This device knocks.
 * - WaitingKnocks: what this device knocked on, as it stands: waiting (until the owner answers, across restarts),
 *   refused (with the owner's words), or in. "Stop asking" / "Dismiss" take it off the list.
 * - KnockCard: on the owner's side, "Jeff is knocking" with Reject, Let in, and Let in with the agents. The same card
 *   in the conversation the invitation was made from, in the project's settings, and (as an approval) in Activity.
 * - InviteButton: "+ Invite", the one way to make an invitation, wherever it is offered. The invitation opens as its
 *   QR code and link (PearKit ShareLinkCard), to scan from a phone or copy (Guy, 2026-12-07 debug note).
 */
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, useWindowDimensions, View } from 'react-native';
import { getApi } from '../api';
import { Button, Dialog, LinkField, QRScanner, ShareLinkCard, Text, TextField, hasWebCamera, useToast, useWebQRCamera } from '../kit';
import { useStore } from '../store/context';
import { invitationLine, isInvitationLink, readInvitation } from '../store/invitation';
import { knockAskLine, knockLine, knockWhere } from '../store/knocks';
import type { Invitation, Knock, LoginAsk } from '../types';

/** The phone app (its web view hands the page `rkcMobile`): where a camera is to hand and scanning is the way in. */
const onPhone = () => typeof window !== 'undefined' && !!window.rkcMobile;

export function JoinDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { actions } = useStore();
  const { toast } = useToast();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState(false);
  useEffect(() => {
    if (open) {
      setCode('');
      setError(null);
      setBusy(false);
      setScan(onPhone() && hasWebCamera());
    }
  }, [open]);
  // the camera is open only while the scanner shows
  const camera = useWebQRCamera('back', open && scan);
  const join = async (given?: string) => {
    const c = (given ?? code).trim();
    if (!isInvitationLink(c)) return setError('Paste the whole invitation: it starts with pearcore://');
    setBusy(true);
    setError(null);
    try {
      const { device } = await actions.claimInvitation(c);
      // a new device's sign-in code, pasted or scanned here: this device answered it (docs/how-a-device-signs-in.md)
      if (device) toast({ title: "That is a new device's code", description: 'It asks to be signed in to your account: look at it under Home (Needs you) and say yes or no.', tone: 'success' });
      else toast({ title: 'Knocking', description: 'It waits under Home until the owner lets you in, even if you close the app.', tone: 'success' });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setCode(c);
      setScan(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      icon={scan ? 'scan-barcode' : 'link'}
      title="Join with key"
      description={
        scan
          ? 'Point the camera at the invitation\'s QR code. Its owner is asked to let you in; you can close the app meanwhile.'
          : 'Paste the invitation someone sent you. Its owner is asked to let you in; you can close the app meanwhile.'
      }
      actions={
        scan ? (
          <Button label="Cancel" variant="ghost" onPress={onClose} />
        ) : (
          <>
            <Button label="Cancel" variant="ghost" onPress={onClose} />
            <Button label="Join" variant="primary" loading={busy} disabled={!code.trim()} onPress={() => void join()} testID="join-submit" />
          </>
        )
      }
    >
      {scan ? (
        <View testID="join-scanner">
          <QRScanner
            active={open && !busy}
            accept={isInvitationLink}
            onScan={(data) => void join(data)}
            renderCamera={camera.renderCamera}
            permission={camera.permission}
            onPaste={() => setScan(false)}
            pasteLabel="Paste a code instead"
          />
        </View>
      ) : (
        <View className="gap-2">
          <TextField value={code} onChangeText={setCode} placeholder="pearcore://…" mono autoFocus accessibilityLabel="Invitation" onSubmitEditing={() => void join()} testID="join-code" />
          {error ? (
            <Text variant="caption" tone="danger">
              {error}
            </Text>
          ) : null}
          {onPhone() && hasWebCamera() ? (
            <Button label="Scan a QR code" icon="scan-barcode" variant="subtle" size="sm" onPress={() => { setError(null); setScan(true); }} testID="join-scan" />
          ) : null}
        </View>
      )}
    </Dialog>
  );
}

/** The knocks this device made, newest first. Nothing when there are none. */
export function WaitingKnocks({ onOpen }: { onOpen?: (roomName: string) => void }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const knocks = [...state.knocks].sort((a, b) => b.at - a.at);
  if (!knocks.length) return null;
  const stop = (k: Knock) => actions.stopKnock(k.topic).catch((e) => toast({ title: 'Could not stop', description: (e as Error).message, tone: 'danger' }));
  return (
    <View className="w-full gap-1.5" testID="knocks">
      {knocks.map((k) => (
        <View key={k.topic} className="gap-1 rounded-card border border-overlay/10 bg-overlay/5 px-3 py-2" testID={`knock-${k.status}`}>
          <Text variant="body-sm" numberOfLines={2} style={{ fontWeight: '600' }}>
            {knockWhere(k)}
          </Text>
          <Text variant="micro" tone={k.status === 'refused' ? 'danger' : 'subtle'} numberOfLines={3}>
            {knockLine(k)}
          </Text>
          <View className="flex-row justify-end" style={{ gap: 6 }}>
            {k.status === 'joined' && onOpen && k.joined[0] ? <Button label="Open" size="sm" variant="secondary" onPress={() => { onOpen(k.joined[0]!); void stop(k); }} /> : null}
            <Button label={k.status === 'waiting' ? 'Stop asking' : 'Dismiss'} size="sm" variant="ghost" onPress={() => void stop(k)} testID="knock-stop" />
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * "Jeff is knocking": the owner lets them in (with or without the agents) or says no. Answering here answers it
 * everywhere: the card goes from the conversation, the settings and Activity together.
 */
export function KnockCard({ ask }: { ask: LoginAsk }) {
  const { actions } = useStore();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const who = ask.names?.map((n) => n.name).join(', ') || 'Somebody';
  const run = async (what: 'in' | 'agents' | 'no') => {
    setBusy(what);
    try {
      if (what === 'no') await actions.loginDeny(ask.topic);
      else {
        await actions.loginGrant(ask.topic, what === 'agents');
        toast({ title: `${who} is in`, description: what === 'agents' ? 'They can wake the agents here.' : 'They can talk here; the agents answer them once you let them (Members).', tone: 'success' });
      }
    } catch (e) {
      toast({ title: 'Could not answer', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };
  return (
    <View className="w-full gap-2 rounded-card border border-overlay/20 bg-overlay/5 px-3 py-2.5" testID="knock-card">
      <View>
        <Text variant="body-sm" style={{ fontWeight: '600' }}>
          {who} is knocking
        </Text>
        <Text variant="micro" tone="subtle">
          {knockAskLine(ask)}
        </Text>
      </View>
      <View className="flex-row flex-wrap" style={{ gap: 6 }}>
        <Button label="Reject" size="sm" variant="ghost" loading={busy === 'no'} onPress={() => void run('no')} testID="knock-reject" />
        <Button label="Let in" size="sm" variant="secondary" loading={busy === 'in'} onPress={() => void run('in')} testID="knock-let-in" />
        <Button label="Let in, with the agents" size="sm" variant="primary" loading={busy === 'agents'} onPress={() => void run('agents')} testID="knock-let-in-agents" />
      </View>
    </View>
  );
}

/** The knocks at one project (or one conversation of it), for the cards in its conversation and settings. */
export function KnocksAt({ topic, conv }: { topic: string | null | undefined; conv?: string | null }) {
  const { state } = useStore();
  // in a conversation: the knocks for it (an invitation made from the settings is for the General conversation)
  const here = state.asking.filter((a) => a.action === 'room' && a.roomTopic === topic && (conv === undefined || (a.conv ?? 'main') === conv));
  if (!topic || !here.length) return null;
  return (
    <View className="w-full gap-2">
      {here.map((a) => (
        <KnockCard key={a.topic} ask={a} />
      ))}
    </View>
  );
}

/**
 * The code to join one project, shown at once: opened, it makes a single-use invitation and shows its QR and link
 * (Guy, 2026-12-27: "just present a QR code for someone to join ... exactly this ... project"). Used by the plus of the
 * `layout` proposal. Closing it leaves the invitation good for its hour: whoever scanned it still knocks.
 */
export function JoinCodeDialog({ topic, conv, open, title = 'Join this project', onClose }: { topic: string; /** From a conversation: the invitation names it. */ conv?: string | null; open: boolean; title?: string; onClose: () => void }) {
  const { state } = useStore();
  const { toast } = useToast();
  const { width } = useWindowDimensions();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    let gone = false;
    setInvitation(null);
    getApi()
      .offerInvitation(topic, conv ?? null)
      .then((raw) => {
        const made = readInvitation(raw);
        if (!made) throw new Error('rKeyChat did not answer with an invitation link');
        if (!gone) setInvitation(made);
      })
      .catch((e) => {
        if (gone) return;
        toast({ title: 'Could not make an invitation', description: (e as Error).message, tone: 'danger' });
        closeRef.current();
      });
    return () => {
      gone = true;
    };
  }, [open, topic, conv, toast]);
  const knocking = !!invitation && state.asking.some((a) => a.topic === invitation.topic);
  const copied = (_v: string, ok: boolean) => toast({ title: ok ? 'Invitation copied' : 'Could not copy; long-press the link', duration: 1500 });
  const share = window.rkcMobile?.share;
  return (
    <Dialog open={open && !knocking} onClose={onClose} width={width < 640 ? undefined : 520}>
      <View testID="join-code" style={{ minHeight: 120, justifyContent: 'center' }}>
        {invitation ? (
          <ShareLinkCard
            link={invitation.code}
            title={title}
            description={invitationLine(invitation, { knocking })}
            layout={width < 640 ? 'vertical' : 'horizontal'}
            qrSize={width < 640 ? 200 : 148}
            onCopy={copied}
            secondaryAction={share ? { label: 'Share', icon: 'share', onPress: () => share(invitation.code) } : null}
          />
        ) : (
          <ActivityIndicator />
        )}
      </View>
    </Dialog>
  );
}

/**
 * "+ Invite": makes an invitation to the project (from a conversation, it names that conversation), and shows the link
 * to copy, with how long it is good for and a way to cancel it. Owner only; the caller decides where it shows.
 */
export function InviteButton({ topic, conv, label = 'Invite', hint = true, title = 'Invitation', render }: { topic: string; conv?: string | null; label?: string; hint?: boolean; /** The QR's heading. */ title?: string; /** Draw the button yourself (a line in a list). */ render?: (invite: () => void, making: boolean) => React.ReactNode }) {
  const { state } = useStore();
  const { toast } = useToast();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [inviting, setInviting] = useState<'making' | 'cancelling' | null>(null);
  const [, tick] = useState(0);
  const [showQr, setShowQr] = useState(false);
  const { width } = useWindowDimensions();
  // an invitation belongs to the project it was made for
  useEffect(() => setInvitation(null), [topic]);
  // the minutes under the link count down, and the link goes when its hour is over
  useEffect(() => {
    if (!invitation) return;
    const left = invitation.expires - Date.now();
    if (left <= 0) return setInvitation(null);
    const t = setTimeout(() => tick((n) => n + 1), Math.min(left, 30_000));
    return () => clearTimeout(t);
  });
  // a device used it: the knock card takes over. Once that is answered the invitation is finished, so the link goes.
  const knocking = !!invitation && state.asking.some((a) => a.topic === invitation.topic);
  const knocked = useRef(false);
  useEffect(() => {
    if (knocking) knocked.current = true;
    else if (knocked.current) {
      knocked.current = false;
      setInvitation(null);
    }
  }, [knocking]);
  const invite = async () => {
    if (inviting) return;
    setInviting('making');
    try {
      const made = readInvitation(await getApi().offerInvitation(topic, conv ?? null));
      if (!made) throw new Error('rKeyChat did not answer with an invitation link');
      setInvitation(made);
      setShowQr(true);
    } catch (e) {
      toast({ title: 'Could not make an invitation', description: (e as Error).message, tone: 'danger' });
    } finally {
      setInviting(null);
    }
  };
  const cancel = async () => {
    if (!invitation || inviting) return;
    setInviting('cancelling');
    try {
      await getApi().cancelInvitation(invitation.topic);
    } catch {
      // already used, cancelled or run out: it is gone either way
    } finally {
      setInvitation(null);
      setShowQr(false);
      setInviting(null);
    }
  };
  const copied = (_v: string, ok: boolean) => toast({ title: ok ? 'Invitation copied' : 'Could not copy; long-press the link', duration: 1500 });
  const share = window.rkcMobile?.share;
  if (invitation) {
    return (
      <View className="w-full pt-2" testID="project-invitation">
        <LinkField value={invitation.code} onCopy={copied} />
        <View className="flex-row items-start pt-1" style={{ gap: 8 }}>
          <Text variant="micro" tone="subtle" className="min-w-0 flex-1">
            {invitationLine(invitation, { knocking })}
          </Text>
          <Button label="QR code" icon="scan-barcode" variant="ghost" size="sm" onPress={() => setShowQr(true)} testID="invitation-show-qr" />
          <Button label="Cancel it" variant="ghost" size="sm" loading={inviting === 'cancelling'} onPress={() => void cancel()} />
        </View>
        <Dialog open={showQr && !knocking} onClose={() => setShowQr(false)} width={width < 640 ? undefined : 520}>
          <View testID="invitation-qr">
            <ShareLinkCard
              link={invitation.code}
              title={title}
              description={invitationLine(invitation, { knocking })}
              layout={width < 640 ? 'vertical' : 'horizontal'}
              qrSize={width < 640 ? 200 : 148}
              onCopy={copied}
              secondaryAction={share ? { label: 'Share', icon: 'share', onPress: () => share(invitation.code) } : null}
            />
          </View>
        </Dialog>
      </View>
    );
  }
  if (render) return <>{render(() => void invite(), inviting === 'making')}</>;
  return (
    <View className="flex-row items-center pt-2" style={{ gap: 8 }}>
      <Button label={label} icon="add" variant="secondary" size="sm" loading={inviting === 'making'} onPress={() => void invite()} testID="project-invite" />
      {hint ? (
        <Text variant="micro" tone="subtle" className="min-w-0 flex-1">
          A link, good once. You let them in when they knock.
        </Text>
      ) : null}
    </View>
  );
}
