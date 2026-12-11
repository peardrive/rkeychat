/**
 * Signing a device in to an account (Guy, 2026-12-09: "the linux should give a key that i can scan, which gives me
 * their public key and connection space, which i sign and then return in a handshake inside that temporary space";
 * docs/how-a-device-signs-in.md). Until then the account's device made the code and it was pasted on the new one.
 *
 * - ShowCodeDialog, on the NEW device: its own code, as a QR and a link, with this device's name and the start of
 *   its key, and where the code stands (waiting, answered by a device of the account, signed in, or why not).
 *   When a device answers, THIS device's person is asked first (Guy, the same day: "a simple confirm ... check the
 *   details before signing the opposite side of the handshake. Don't trust, verify"): the account's name and key and
 *   the answering device and its key, with Yes and No. Nothing is signed or sent before the yes.
 * - AddDeviceDialog, on a device that HOLDS THE ACCOUNT: scan that code (a camera) or paste it; while the new
 *   device's person looks, it shows its own account key and device key (what the new device is showing); then the
 *   new device's name, key and names come back, to compare with the new device's screen; then yes or no. A yes
 *   gives the new device every project the account owns.
 * - DeviceCodeWatcher, once in the app: a device answered while the code waited in the background, so the question
 *   opens by itself.
 *
 * The same dialogs on a phone and a desktop. The words are in store/deviceCode.ts.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { getApi } from '../api';
import { Avatar, Button, DeviceMark, Dialog, QRScanner, ShareLinkCard, StatusDot, Text, TextField, deviceKind, hasWebCamera, useToast, useWebQRCamera } from '../kit';
import { ComesBackSwitch } from './LeaveAccount';
import { useStore } from '../store/context';
import { addDeviceLine, deviceCodeAsksHere, deviceCodeLine, deviceCodeOver, keyStart, looksLikeCode } from '../store/deviceCode';
import type { AddDeviceAnswer, DeviceCode, LoginAsk } from '../types';

/** The phone app (its web view hands the page `rkcMobile`), or a page opened on a touch device: a camera to point. */
const handheld = () => typeof window !== 'undefined' && (!!window.rkcMobile || !!window.matchMedia?.('(pointer: coarse)').matches);

/** A device, as both screens show it: its mark, its name, the start of its key. */
function DeviceLine({ name, deviceRef, testID }: { name: string; deviceRef: string; testID?: string }) {
  return (
    <View className="flex-row items-center gap-3 rounded-card border border-overlay/10 bg-overlay/5 px-3 py-2.5" testID={testID}>
      <DeviceMark kind={deviceKind(name)} online={null} size={34} />
      <View className="min-w-0 flex-1">
        <Text variant="body-sm" numberOfLines={1} style={{ fontWeight: '600' }}>
          {name}
        </Text>
        <Text variant="micro" tone="subtle" numberOfLines={1} style={{ fontFamily: 'ui-monospace, Menlo, monospace' }}>
          key {keyStart(deviceRef)}
        </Text>
      </View>
    </View>
  );
}

/** An account, as both screens show it: its person's name and the start of the account key. */
function AccountLine({ name, accountKey, testID }: { name: string; accountKey: string; testID?: string }) {
  return (
    <View className="flex-row items-center gap-3 rounded-card border border-overlay/10 bg-overlay/5 px-3 py-2.5" testID={testID}>
      <Avatar seed={name} size={34} label={name.slice(0, 1).toUpperCase()} />
      <View className="min-w-0 flex-1">
        <Text variant="body-sm" numberOfLines={1} style={{ fontWeight: '600' }}>
          @{name}
        </Text>
        <Text variant="micro" tone="subtle" numberOfLines={1} style={{ fontFamily: 'ui-monospace, Menlo, monospace' }}>
          account key {keyStart(accountKey)}
        </Text>
      </View>
    </View>
  );
}

/** How many ShowCodeDialogs are open (Account, the first run): the watcher opens its own only when none is. */
let codeDialogsOpen = 0;

/** On the new device: show this device's code until a device of the account answers it. */
export function ShowCodeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const { width } = useWindowDimensions();
  const [shown, setShown] = useState<DeviceCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saying, setSaying] = useState<'yes' | 'no' | null>(null);
  const reloaded = useRef(false);
  useEffect(() => {
    if (!open) return;
    codeDialogsOpen += 1;
    return () => {
      codeDialogsOpen -= 1;
    };
  }, [open]);

  const show = async () => {
    setBusy(true);
    setError(null);
    try {
      setShown(await getApi().showDeviceCode());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!open) return;
    reloaded.current = false;
    setShown(null);
    setSaying(null);
    void show();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // where it stands: what the daemon pushed (it never pushes the code), over what it answered when asked
  const pushed = state.deviceCode && shown && state.deviceCode.topic === shown.topic ? state.deviceCode : null;
  const now: DeviceCode | null = shown ? { ...shown, ...(pushed ?? {}), code: shown.code } : null;
  const over = deviceCodeOver(now);
  // and it is asked again while the dialog is open, in case the push went to a stream that died
  useEffect(() => {
    if (!open || !shown || over) return;
    const t = setInterval(() => {
      getApi()
        .deviceCode()
        .then((c) => setShown((was) => (was && c.topic === was.topic ? { ...was, ...c, code: was.code } : was)))
        .catch(() => {});
    }, 2500);
    return () => clearInterval(t);
  }, [open, shown, over]);
  // signed in: this device has the account's name and its projects now
  const joined = now?.status === 'joined';
  useEffect(() => {
    if (!joined || reloaded.current) return;
    reloaded.current = true;
    void actions.reload().then(() => actions.loadDevices().catch(() => {}));
  }, [joined, actions]);

  const takeAway = async () => {
    await getApi()
      .cancelDeviceCode()
      .catch(() => {});
    onClose();
  };
  // a device answered: this device's person says whether that is their account and their device
  const say = async (yes: boolean) => {
    setSaying(yes ? 'yes' : 'no');
    setError(null);
    try {
      const c = yes ? await getApi().confirmDeviceCode() : await getApi().refuseDeviceCode();
      setShown((was) => (was && (!c.topic || c.topic === was.topic) ? { ...was, ...c, code: was.code } : was));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaying(null);
    }
  };
  const status = now?.status ?? 'none';
  const asksHere = deviceCodeAsksHere(now);
  const tone = status === 'joined' ? 'success' : status === 'failed' ? 'danger' : status === 'confirm' || status === 'asked' || status === 'joining' ? 'warning' : 'neutral';
  const narrow = width < 640;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={narrow ? undefined : 560}
      icon={joined ? 'tick' : asksHere ? 'alert-circle' : 'scan-barcode'}
      title={joined ? 'This device is signed in' : asksHere ? 'Is this your account?' : 'Sign this device in'}
      description={
        status === 'waiting' || status === 'none'
          ? 'On a device that is already signed in: Account, Add a device, then scan this code or paste its link. Nothing is typed here.'
          : asksHere
            ? 'A device read the code. Nothing is signed yet: a yes signs this device in to that account, a no ends the code.'
            : status === 'asked' || status === 'joining'
              ? 'This device waits for the yes on the other one.'
              : undefined
      }
      actions={
        joined ? (
          <Button label="Done" variant="primary" onPress={onClose} testID="device-code-done" />
        ) : asksHere ? (
          <>
            <Button label={narrow ? 'No' : 'No, not mine'} variant="danger" loading={saying === 'no'} disabled={saying === 'yes'} onPress={() => void say(false)} testID="device-code-no" />
            <Button label={narrow ? 'Yes, sign in' : `Yes, sign in to @${now?.account ?? 'it'}`} variant="primary" loading={saying === 'yes'} disabled={saying === 'no'} onPress={() => void say(true)} testID="device-code-yes" />
          </>
        ) : status === 'failed' || error ? (
          <>
            <Button label="Close" variant="ghost" onPress={onClose} />
            <Button label="Show a new code" variant="primary" loading={busy} onPress={() => void show()} testID="device-code-again" />
          </>
        ) : (
          <>
            <Button label={narrow ? 'Take it away' : 'Take the code away'} variant="ghost" onPress={() => void takeAway()} testID="device-code-cancel" />
            <Button label={narrow ? 'Keep waiting' : 'Keep waiting in the background'} variant="secondary" onPress={onClose} />
          </>
        )
      }
    >
      <View className="gap-3" testID="device-code" {...({ dataSet: { status } } as object)}>
        {now?.code && (status === 'waiting' || status === 'none') ? (
          <View testID="device-code-qr">
            <ShareLinkCard
              link={now.code}
              title="This device's code"
              description="Good once, for an hour."
              layout={narrow ? 'vertical' : 'horizontal'}
              qrSize={narrow ? 200 : 148}
              onCopy={(_v, ok) => toast({ title: ok ? 'Code copied' : 'Could not copy; long-press the link', duration: 1500 })}
              secondaryAction={window.rkcMobile?.share ? { label: 'Share', icon: 'share', onPress: () => window.rkcMobile?.share?.(now.code!) } : null}
            />
          </View>
        ) : null}
        {now?.code && (status === 'waiting' || status === 'none') ? (
          <Text variant="caption" tone="muted">
            Show it only to your own device: whoever scans it can sign this device in to their account.
          </Text>
        ) : null}
        {asksHere && now ? (
          <View className="gap-2" testID="device-code-who">
            <Text variant="micro" tone="subtle">
              THE ACCOUNT
            </Text>
            <AccountLine name={now.account ?? 'an account'} accountKey={now.accountKey ?? ''} testID="device-code-account" />
            <Text variant="micro" tone="subtle">
              ANSWERED FROM
            </Text>
            <DeviceLine name={now.by ?? 'a device'} deviceRef={now.byKey ?? ''} testID="device-code-by" />
            <Text variant="caption" tone="muted">
              That device shows the same two keys while it waits. The names are only what it says; the keys are what it proved.
            </Text>
          </View>
        ) : null}
        {now?.device && !asksHere ? <DeviceLine name={now.device.name} deviceRef={now.device.ref} testID="device-code-self" /> : null}
        {now ? (
          <View className="flex-row items-start gap-2">
            <View className="pt-1.5">
              <StatusDot tone={tone} size={8} pulse={status === 'waiting' || status === 'confirm' || status === 'asked' || status === 'joining'} />
            </View>
            <Text variant="body-sm" tone={status === 'failed' ? 'danger' : undefined} className="min-w-0 flex-1" testID="device-code-line">
              {deviceCodeLine(now)}
            </Text>
          </View>
        ) : null}
        {joined && now?.joined?.length ? (
          <Text variant="caption" tone="muted" numberOfLines={4}>
            {now.joined.join(' · ')}
          </Text>
        ) : null}
        {error ? (
          <Text variant="caption" tone="danger">
            {error}
          </Text>
        ) : null}
        {!now && !error ? (
          <Text variant="caption" tone="subtle">
            Making the code…
          </Text>
        ) : null}
      </View>
    </Dialog>
  );
}

/** On a device that holds the account: answer a new device's code, look at who it is, say yes or no. */
export function AddDeviceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const [code, setCode] = useState('');
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // the new device's space, once its code was answered; and its request, as the answer carried it
  const [topic, setTopic] = useState<string | null>(null);
  const [given, setGiven] = useState<LoginAsk | null>(null);
  // a device that signs in again: the agents that were locked out with it come back with it, unless this says no
  const [back, setBack] = useState(true);
  // the new device heard the answer and asks its own person; and what it shows them about this device
  const [heard, setHeard] = useState<Pick<AddDeviceAnswer, 'seen' | 'self'> | null>(null);
  const [saying, setSaying] = useState<'yes' | 'no' | null>(null);
  const canScan = hasWebCamera();
  useEffect(() => {
    if (!open) return;
    setCode('');
    setError(null);
    setBusy(false);
    setTopic(null);
    setGiven(null);
    setBack(true);
    setHeard(null);
    setSaying(null);
    setScan(canScan && handheld());
  }, [open, canScan]);
  const camera = useWebQRCamera('back', open && scan && !topic);
  // the request: from the answer, or as it arrives later (a new device that took its time)
  const ask = topic ? state.asking.find((a) => a.topic === topic) ?? given : null;

  const answer = async (givenCode?: string) => {
    const c = (givenCode ?? code).trim();
    if (!looksLikeCode(c)) return setError("Paste the whole code from the new device: it starts with pearcore://");
    setBusy(true);
    setError(null);
    try {
      const r = await getApi().addDevice(c);
      if (r.added) {
        toast({ title: `"${r.added}" is already signed in`, tone: 'success' });
        actions.loadDevices().catch(() => {});
        return onClose();
      }
      setGiven(r.ask ?? null);
      setHeard({ seen: r.seen, self: r.self });
      setTopic(r.topic);
    } catch (e) {
      setError((e as Error).message);
      setCode(c);
      setScan(false);
    } finally {
      setBusy(false);
    }
  };
  const say = async (yes: boolean) => {
    if (!topic || !ask) return;
    setSaying(yes ? 'yes' : 'no');
    try {
      if (yes) {
        const r = await actions.loginGrant(topic, false, false, back);
        const n = typeof r?.rooms === 'number' ? r.rooms : null;
        toast({ title: `"${ask.deviceName}" is signed in`, description: n === null ? 'It is in every project you own.' : `${n} ${n === 1 ? 'project' : 'projects'} handed over. New ones reach it by themselves.`, tone: 'success' });
        actions.loadDevices().catch(() => {});
      } else {
        await actions.loginDeny(topic);
        toast({ title: `"${ask.deviceName}" was not signed in`, duration: 2500 });
      }
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaying(null);
    }
  };

  if (topic) {
    return (
      <Dialog
        open={open}
        onClose={onClose}
        icon={ask ? 'alert-circle' : 'scan-barcode'}
        title={ask ? `Sign "${ask.deviceName}" in to your account?` : heard?.seen ? 'Say yes on the new device first' : 'Waiting for the new device'}
        description={
          ask
            ? 'Compare the name and the key with the new device\'s screen. A yes gives it every project you own, and each new one.'
            : heard?.seen
              ? 'It heard this device and asks its own person before it signs anything. It should be showing exactly this:'
              : 'It has not answered yet. Keep its code open; its request shows here and under Home when it comes.'
        }
        actions={
          ask ? (
            <>
              <Button label="No" variant="danger" loading={saying === 'no'} onPress={() => void say(false)} testID="add-device-no" />
              <Button label="Yes, sign it in" variant="primary" loading={saying === 'yes'} onPress={() => void say(true)} testID="add-device-yes" />
            </>
          ) : (
            <Button label="Close" variant="ghost" onPress={onClose} />
          )
        }
      >
        {ask ? (
          <View className="gap-2" testID="add-device-ask">
            <DeviceLine name={ask.deviceName} deviceRef={ask.device} testID="add-device-who" />
            <Text variant="caption" tone="muted" accessibilityLabel={addDeviceLine(ask)}>
              {ask.names?.length ? `Signs in with: ${ask.names.map((n) => `${n.name} (${n.role})`).join(', ')}` : 'It names nobody yet.'}
            </Text>
            <ComesBackSwitch names={ask.comesBack ?? []} value={back} onValueChange={setBack} />
            {error ? (
              <Text variant="caption" tone="danger">
                {error}
              </Text>
            ) : null}
          </View>
        ) : (
          <View className="gap-2" testID="add-device-waiting" {...({ dataSet: { seen: heard?.seen ? 'yes' : 'no' } } as object)}>
            {heard?.self ? (
              <>
                <AccountLine name={heard.self.account} accountKey={heard.self.accountKey} testID="add-device-self-account" />
                <DeviceLine name={heard.self.device} deviceRef={heard.self.deviceKey} testID="add-device-self-device" />
              </>
            ) : null}
            <View className="flex-row items-center gap-2">
              <StatusDot tone="warning" size={8} pulse />
              <Text variant="body-sm" className="min-w-0 flex-1">
                {heard?.seen ? 'Waiting for the yes on the new device. Its request shows here next.' : 'Looking for the new device…'}
              </Text>
            </View>
          </View>
        )}
      </Dialog>
    );
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      icon={scan ? 'scan-barcode' : 'link'}
      title="Add a device"
      description={
        scan
          ? 'On the new device: Account, Sign this device in. Point this camera at the code it shows.'
          : 'On the new device: Account, Sign this device in (in a terminal: rkeychat login). Paste the code it shows.'
      }
      actions={
        scan ? (
          <Button label="Cancel" variant="ghost" onPress={onClose} />
        ) : (
          <>
            <Button label="Cancel" variant="ghost" onPress={onClose} />
            <Button label="Next" variant="primary" loading={busy} disabled={!code.trim()} onPress={() => void answer()} testID="add-device-submit" />
          </>
        )
      }
    >
      {scan ? (
        <View testID="add-device-scanner">
          <QRScanner active={open && !busy} accept={looksLikeCode} onScan={(data) => void answer(data)} renderCamera={camera.renderCamera} permission={camera.permission} onPaste={() => setScan(false)} pasteLabel="Paste the code instead" />
        </View>
      ) : (
        <View className="gap-2">
          <TextField value={code} onChangeText={setCode} placeholder="pearcore://…" mono autoFocus accessibilityLabel="The new device's code" onSubmitEditing={() => void answer()} testID="add-device-code" />
          {error ? (
            <Text variant="caption" tone="danger" testID="add-device-error">
              {error}
            </Text>
          ) : null}
          {canScan ? <Button label={handheld() ? 'Scan the code' : "Scan with this computer's camera"} icon="scan-barcode" variant="subtle" size="sm" onPress={() => { setError(null); setScan(true); }} testID="add-device-scan" /> : null}
        </View>
      )}
    </Dialog>
  );
}

/**
 * Once in the app. A device answered this device's code while its dialog was closed ("Keep waiting in the
 * background"): the question is this person's to answer, so it opens by itself, on whatever page they are.
 */
export function DeviceCodeWatcher() {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const topic = deviceCodeAsksHere(state.deviceCode) ? state.deviceCode?.topic ?? null : null;
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!topic || asked.current === topic) return;
    asked.current = topic;
    if (codeDialogsOpen === 0) setOpen(true);
  }, [topic]);
  return <ShowCodeDialog open={open} onClose={() => setOpen(false)} />;
}
