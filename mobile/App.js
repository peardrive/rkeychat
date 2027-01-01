// rKeyChat for iPhone/Android. The whole backend (pearcore, rooms, rKey keys)
// runs on this device in a Bare worklet; the UI is the same web UI as the
// desktop app, served by that backend on 127.0.0.1 and shown full screen.
import { useEffect, useRef, useState } from 'react'
import { AppState, KeyboardAvoidingView, Linking, Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import * as Clipboard from 'expo-clipboard'
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition'

// what the page sees as window.rkcMobile: copy and share through the app, and a web address opened in the phone's
// browser (2026-12-11: a link in a message did nothing here, because this view lets nothing replace the chat page)
// A shared file handed to the phone's own list (another app, Files, Photos): Guy, memo 2027-01-01T21-04-00, "these
// files, they're kind of not even accessible on my phone basically because I can't take them anywhere else". Only
// where the phone can take a file that way: the iPhone. (React Native's Share carries no file on Android; there the
// page is given no `shareFile` and offers nothing, until a module for it is added.) The answer comes back to the
// page as an 'rkc-share-file' event: { id } when the list was shown, { id, error } when it could not be.
const SHARE_FILE = Platform.OS === 'ios'
  ? `,
  shareFile: (f) => { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'share-file', id: String(f && f.id), url: String(f && f.url), name: String(f && f.name) })); return true }`
  : ''
const BRIDGE = `window.rkcMobile = {
  copy: (text) => { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'copy', text: String(text) })); return true },
  share: (text) => { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'share', text: String(text) })); return true },
  open: (url) => { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'open', url: String(url) })); return true },
  // the mic (2026-12-16): the phone writes the words itself, on the device; what it hears comes back to the page as
  // 'rkc-listen' events ({ kind: 'words' | 'level' | 'error' | 'end', text, level, error })
  listen: (cmd) => { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'listen', cmd })); return true }${SHARE_FILE}
}; true;`
// only a web address leaves the app: a link in a message is somebody else's words
const isWebAddress = (u) => typeof u === 'string' && /^https?:\/\/\S+$/i.test(u)
const openOutside = (u) => { if (isWebAddress(u)) Linking.openURL(u).catch(() => {}) }
import { WebView } from 'react-native-webview'
import { Worklet } from 'react-native-bare-kit'
import { Directory, File, Paths } from 'expo-file-system'
import b4a from 'b4a'
import bundle from './app.bundle.mjs'

const BG = '#09090b'
const docsDir = () => decodeURI(Paths.document.uri.replace(/^file:\/\//, '')).replace(/\/$/, '')
// The first run asks for a name before the engine starts (2026-11-24: until then the name was built in as 'guy').
// The engine makes this device's config with it; from then on the config is there and nothing is asked.
const hasConfig = () => { try { return new File(Paths.document, 'rkeychat', 'config.json').exists } catch { return false } }
const cleanName = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9_-]/g, '')
const NAME_OK = /^[a-z0-9][a-z0-9_-]{0,31}$/

let worklet = null // one backend per app process, even if the component remounts

// Talk to it (Guy, 2026-12-16: "the biggest barrier right now to me using this ... I can't talk to it"). The phone's
// own recognizer, on the device when the phone can (iPhone: Apple's on-device speech; nothing leaves the phone), with
// the project's fixed words as hints. The page asks with rkcMobile.listen({ action: 'start' | 'stop' | 'cancel' });
// everything heard goes back to it as one growing text.
function listener (tell) {
  let subs = []
  let finals = []
  let cur = ''
  const text = () => [...finals, cur].filter(Boolean).join(' ')
  const off = () => { subs.forEach((s) => s.remove()); subs = [] }
  const on = (name, fn) => subs.push(ExpoSpeechRecognitionModule.addListener(name, fn))
  return {
    async start (cmd) {
      off(); finals = []; cur = ''
      try {
        const p = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
        if (!p.granted) return tell({ kind: 'error', error: 'rKeyChat may not use the microphone and speech recognition: allow both in Settings › rKeyChat.' })
        let onDevice = false
        try { onDevice = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition() } catch {}
        on('result', (e) => {
          const t = String(e?.results?.[0]?.transcript ?? '').trim()
          const before = finals.join(' ')
          // a recognizer that hands the whole utterance again is taken whole, one that hands a new piece is added
          if (before && t.toLowerCase().startsWith(before.toLowerCase())) { finals = []; }
          if (e?.isFinal) { if (t) finals.push(t); cur = '' } else cur = t
          tell({ kind: 'words', text: text() })
        })
        on('volumechange', (e) => tell({ kind: 'level', level: Math.max(0, Math.min(1, (Number(e?.value ?? -2) + 2) / 12)) }))
        on('error', (e) => { if (e?.error !== 'aborted' && e?.error !== 'no-speech') tell({ kind: 'error', error: e?.message || String(e?.error ?? 'the phone could not write the words') }) })
        on('end', () => { off(); tell({ kind: 'end', text: text() }) })
        ExpoSpeechRecognitionModule.start({
          lang: cmd?.lang || 'en-US',
          interimResults: true,
          continuous: true,
          addsPunctuation: true,
          requiresOnDeviceRecognition: onDevice,
          contextualStrings: Array.isArray(cmd?.words) ? cmd.words.slice(0, 100).map(String) : [],
          iosTaskHint: 'dictation',
          volumeChangeEventOptions: { enabled: true, intervalMillis: 80 }
        })
      } catch (err) {
        off()
        tell({ kind: 'error', error: String(err?.message ?? err) })
      }
    },
    stop () { try { ExpoSpeechRecognitionModule.stop() } catch { off(); tell({ kind: 'end', text: text() }) } },
    cancel () { off(); try { ExpoSpeechRecognitionModule.abort() } catch {} }
  }
}

function startBackend (name, onEvent) {
  if (worklet) return worklet
  const docs = docsDir()
  worklet = new Worklet()
  worklet.start('/app.bundle', bundle, [docs, name])
  let buf = ''
  worklet.IPC.on('data', (data) => {
    buf += b4a.toString(data)
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      try { onEvent(JSON.parse(line)) } catch {}
    }
  })
  return worklet
}

// Step 1 of 2 on a phone: the name messages carry. Drawn like the shell's own setup steps (PearKit SetupStep).
function NameScreen ({ onDone }) {
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const submit = () => {
    const n = cleanName(name)
    if (!NAME_OK.test(n)) return setErr('Start with a letter or digit; lowercase letters, digits, - and _ only.')
    onDone(n)
  }
  return (
    <KeyboardAvoidingView style={styles.setup} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.setupBody}>
        <View style={styles.dots}><View style={[styles.dot, styles.dotOn]} /><View style={styles.dot} /><Text style={styles.dotsText}>Step 1 of 2</Text></View>
        <Text style={styles.h1}>Welcome to rKeyChat</Text>
        <Text style={styles.lead}>Projects, each with its own agent, between you and the people you work with. First: the name your messages carry.</Text>
        <Text style={styles.label}>Your name</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={(t) => { setName(t); setErr('') }}
          placeholder='e.g. ben'
          placeholderTextColor='#6f7482'
          autoCapitalize='none'
          autoCorrect={false}
          autoFocus
          maxLength={32}
          returnKeyType='go'
          onSubmitEditing={submit}
          accessibilityLabel='Your name'
        />
        <Text style={styles.hint}>Lowercase letters, digits, - and _. Others see it as @name.</Text>
        {err ? <Text style={styles.err}>{err}</Text> : null}
        <View style={styles.foot}>
          <Pressable style={[styles.primary, !name.trim() && styles.primaryOff]} disabled={!name.trim()} onPress={submit} accessibilityRole='button' accessibilityLabel='Continue'>
            <Text style={styles.primaryText}>Continue  ›</Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  )
}

export default function App () {
  const [url, setUrl] = useState(null)
  const [status, setStatus] = useState('Starting…')
  const [error, setError] = useState(null)
  const [strayed, setStrayed] = useState(false) // the page left the chat; offer a way back
  const [name, setName] = useState(() => (hasConfig() ? 'me' : null)) // the config holds the real name once it exists
  const web = useRef(null)
  const ears = useRef(null) // the mic: the phone's recognizer, made on the first press

  useEffect(() => {
    if (!name) return
    startBackend(name, (e) => {
      if (e.event === 'created') setStatus('Made your keys for this phone…')
      if (e.event === 'ready') setUrl(e.url)
      if (e.event === 'error') setError(e.message)
    })
    // let the backend pause and resume with the app
    const sub = AppState.addEventListener('change', (state) => Worklet.update(state))
    return () => sub.remove()
  }, [name])

  if (!name) return <View style={styles.root}><StatusBar style='light' /><NameScreen onDone={setName} /></View>

  return (
    <View style={styles.root}>
      <StatusBar style='light' />
      {url
        ? (
          <WebView
            ref={web}
            source={{ uri: url }}
            style={styles.root}
            // 'about:srcdoc' is the address of a frame the page fills itself (a shared web page, shut in its frame).
            // The web view asks this list about every frame before it asks onShouldStartLoadWithRequest below;
            // without the entry the frame is refused and stays blank white (2026-12-24).
            originWhitelist={['http://127.0.0.1*', 'about:srcdoc']}
            contentInsetAdjustmentBehavior='never'
            automaticallyAdjustContentInsets={false}
            hideKeyboardAccessoryView
            keyboardDisplayRequiresUserAction={false}
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            mediaCapturePermissionGrantType='grant'
            allowsBackForwardNavigationGestures={false}
            bounces={false}
            onContentProcessDidTerminate={() => web.current?.reload()}
            // The chat page is the app. Nothing may replace it: a file link, a download,
            // an external URL. Those are handled inside the page (or not at all) so there is
            // never a screen without a way back.
            onShouldStartLoadWithRequest={(req) => {
              if (!req.isTopFrame) return true
              if (isChatPage(req.url, url)) return true
              // a pressed link to anywhere else goes to the phone's browser; the chat page stays where it is
              // (never one of the app's own addresses: a file of the daemon is not a page for the browser)
              if (req.navigationType === 'click' && !sameOrigin(req.url, url)) openOutside(req.url)
              return false
            }}
            onNavigationStateChange={(nav) => setStrayed(!nav.loading && !isChatPage(nav.url, url))}
            onError={() => setStrayed(true)}
            // The page runs over plain http on 127.0.0.1, where WebKit gives it no clipboard. The page asks the
            // app instead: window.rkcMobile.copy(text) → a message here → the phone's clipboard. Same for the
            // share sheet.
            injectedJavaScriptBeforeContentLoaded={BRIDGE}
            onMessage={(e) => {
              let m
              try { m = JSON.parse(e.nativeEvent.data) } catch { return }
              if (m?.type === 'copy' && typeof m.text === 'string') Clipboard.setStringAsync(m.text).catch(() => {})
              if (m?.type === 'share' && typeof m.text === 'string') Share.share({ message: m.text }).catch(() => {})
              if (m?.type === 'open') openOutside(m.url)
              if (m?.type === 'share-file' && Platform.OS === 'ios') {
                const tell = (detail) => web.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent('rkc-share-file', { detail: ${JSON.stringify(detail)} })); true;`)
                shareFile(url, m).then(() => tell({ id: m.id }), (err) => tell({ id: m.id, error: String(err?.message || err).slice(0, 200) }))
              }
              if (m?.type === 'listen') {
                if (!ears.current) ears.current = listener((ev) => web.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent('rkc-listen', { detail: ${JSON.stringify(ev)} })); true;`))
                const a = m.cmd?.action
                if (a === 'start') ears.current.start(m.cmd)
                else if (a === 'stop') ears.current.stop()
                else ears.current.cancel()
              }
            }}
          />
          )
        : (
          <View style={styles.boot}>
            <Text style={styles.word}>rkeychat</Text>
            <Text style={styles.status}>{error ? 'Something went wrong starting up' : status}</Text>
            {error ? <Text style={styles.err} selectable>{error}</Text> : null}
          </View>
          )}
      {strayed && url
        ? (
          <Pressable style={styles.escape} onPress={() => { setStrayed(false); web.current?.injectJavaScript(`location.replace(${JSON.stringify(url)}); true`) }}>
            <Text style={styles.escapeText}>✕  back to chat</Text>
          </Pressable>
          )
        : null}
    </View>
  )
}

// The name a copy is given on its way out: the file's own, without anything that is a path.
function outName (name) {
  const n = String(name ?? '').replace(/[\\/:\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim().slice(-120)
  return n || 'file'
}

// A file of this app's own daemon, to the phone's list. The list wants a file with its real name, and the daemon
// keeps its files its own way, so a copy is made in the cache folder under that name (the one before it is removed
// first: at most one copy waits there, and the system may clear that folder when it likes).
async function shareFile (home, m) {
  if (typeof m.url !== 'string' || !/^http:\/\/127\.0\.0\.1[:/]/.test(m.url) || !sameOrigin(m.url, home) || !new URL(m.url).pathname.startsWith('/api/file/')) throw new Error('Only a file of this app can be sent.')
  const dir = new Directory(Paths.cache, 'send-out')
  try { if (dir.exists) dir.delete() } catch {}
  dir.create({ intermediates: true, idempotent: true })
  const copy = await File.downloadFileAsync(m.url, new File(dir, outName(m.name)), { idempotent: true })
  await Share.share({ url: copy.uri })
}

// Same origin, and the path is the page itself (the hash can be anything).
function sameOrigin (a, b) {
  try { return new URL(a).origin === new URL(b).origin } catch { return true }
}

function isChatPage (candidate, home) {
  try {
    const a = new URL(candidate); const b = new URL(home)
    // the room page at /, or the projects shell under /app/ (it routes inside that prefix)
    const shell = b.pathname.startsWith('/app')
    return a.origin === b.origin && (a.pathname === '/' || a.pathname === b.pathname || (shell && a.pathname.startsWith('/app'))) && !a.search.includes('dl=1')
  } catch { return false }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  boot: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: BG },
  word: { color: '#ececf1', fontSize: 22, fontWeight: '600', letterSpacing: 0.5, marginBottom: 10 },
  status: { color: '#8b8d98', fontSize: 14 },
  err: { color: '#f07a7a', fontSize: 11, marginTop: 16, fontFamily: 'Menlo' },
  escape: { position: 'absolute', top: 54, right: 16, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, backgroundColor: 'rgba(24,24,28,0.92)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  escapeText: { color: '#ececf1', fontSize: 14, fontWeight: '600' },
  setup: { flex: 1, justifyContent: 'center', backgroundColor: BG },
  setupBody: { paddingHorizontal: 24, gap: 10 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  dot: { height: 6, width: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.2)' },
  dotOn: { width: 20, backgroundColor: '#b7e03c' },
  dotsText: { color: '#8b8d98', fontSize: 12, marginLeft: 4 },
  h1: { color: '#ececf1', fontSize: 24, fontWeight: '700' },
  lead: { color: '#a2a7b3', fontSize: 15, lineHeight: 21, marginBottom: 10 },
  label: { color: '#a2a7b3', fontSize: 13, fontWeight: '500' },
  input: { color: '#ececf1', fontSize: 17, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.04)', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11 },
  hint: { color: '#6f7482', fontSize: 12.5 },
  err: { color: '#ff7a7a', fontSize: 12.5 },
  foot: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10 },
  primary: { backgroundColor: '#b7e03c', borderRadius: 10, paddingHorizontal: 16, height: 40, justifyContent: 'center' },
  primaryOff: { opacity: 0.5 },
  primaryText: { color: '#141608', fontSize: 15, fontWeight: '600' }
})
