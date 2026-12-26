import QRCode from 'qrcode'
import { useEffect, useRef, useState } from 'react'
import { projects, settings, SETTINGS_ID } from '../core/model'
import { ago, count, go, say, Sure, Switch } from './bits'
import { type DesktopActions, type PhoneActions, useHost } from './host'
import { Back } from './project'
import { scan } from './scan'

const HOME = 'https://github.com/Andoryu07/Loosends'

export function SettingsPage() {
  const h = useHost()
  const { email } = settings(h.store)
  const archived = projects(h.store).filter((p) => p.archived)
  const version = h.desktop?.info.version ?? h.phone?.version ?? ''
  return (
    <main className="paper">
      <header className="title">
        <Back />
        <h2>Settings</h2>
      </header>
      {h.phone && <PcLink phone={h.phone} />}
      <section className="edit">
        <h3>Commits</h3>
        <label>
          Email for commits
          <input id="email" type="email" value={email} placeholder="you@users.noreply.github.com" onChange={(e) => h.write('settings', SETTINGS_ID, { email: e.target.value.trim() })} />
        </label>
        <p className="hint">Used by the commit email rule. GitHub gives you a private address under Settings, Emails.</p>
      </section>
      {h.desktop && <DesktopSettings d={h.desktop} />}
      {archived.length > 0 && (
        <section>
          <h3>Archived projects</h3>
          <ul className="toggles">
            {archived.map((p) => (
              <li key={p.id}>
                <span>{p.name}</span>
                <button type="button" className="quiet" onClick={() => h.write('project', p.id, { archived: false })}>
                  Bring back
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="hint">
        Loosends {version}{' '}
        <button type="button" className="link" onClick={() => h.openUrl(`${HOME}/releases`)}>
          Look for a newer version
        </button>
      </p>
    </main>
  )
}

function DesktopSettings({ d }: { d: DesktopActions }) {
  const [keys, setKeys] = useState(d.info.shortcut)
  return (
    <>
      <section className="edit">
        <h3>This PC</h3>
        <div className="line">
          <span>
            Start with Windows
            <small>Keeps Loosends in the tray, so your phone can always reach it.</small>
          </span>
          <Switch label="Start with Windows" on={d.info.autostart} set={(v) => d.setAutostart(v)} />
        </div>
        <label>
          Shortcut for a quick note
          <input
            value={keys}
            readOnly
            onKeyDown={async (e) => {
              const k = accelerator(e)
              if (!k) return
              e.preventDefault()
              setKeys(k)
              if (!(await d.setShortcut(k))) say('Another program already uses that shortcut')
            }}
          />
        </label>
        <p className="hint">Click the field and press the keys you want. {!d.info.shortcutWorks && <b>This one is taken by another program.</b>}</p>
        <p className={d.info.claude ? 'hint' : 'error'}>
          {d.info.claude ? `Claude Code found at ${d.info.claude}` : 'Claude Code was not found. Install it and sign in to send messages in the background.'}
        </p>
      </section>
      <section>
        <h3>Backup</h3>
        <div className="buttons">
          <button type="button" className="second" onClick={async () => (await d.backup()) && say('Backup saved')}>
            Save a backup
          </button>
          <button
            type="button"
            className="quiet"
            onClick={async () => {
              const n = await d.restore()
              if (n >= 0) say(n ? `${count(n, 'item')} restored` : 'Everything in that backup is already here')
            }}
          >
            Restore from a backup
          </button>
        </div>
      </section>
    </>
  )
}

function accelerator(e: React.KeyboardEvent): string {
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean)
  const key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : /^F\d+$/.test(e.code) ? e.code : e.code === 'Space' ? 'Space' : ''
  return key && mods.some((m) => m !== 'Shift') ? [...mods, key].join('+') : ''
}

/** On the PC: connect a phone. */
export function PhonesPage() {
  const h = useHost()
  const d = h.desktop
  const [link, setLink] = useState('')
  const [qr, setQr] = useState('')
  const known = d?.info.devices.length ?? 0
  const before = useRef(known)

  useEffect(() => {
    if (!d) return
    let gone = false
    const start = async () => {
      const l = await d.startPairing()
      const svg = await QRCode.toString(l, { type: 'svg', margin: 0, errorCorrectionLevel: 'L' })
      if (gone) return
      setLink(l)
      setQr(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`)
    }
    void start()
    // A code lasts ten minutes.
    const t = setInterval(start, 9 * 60_000)
    return () => {
      gone = true
      clearInterval(t)
      d.stopPairing()
    }
    // A code works for one phone, so make another after it's used.
    // biome-ignore lint: only when a phone was added
  }, [known > before.current])

  useEffect(() => {
    if (known > before.current) say('Phone connected')
    before.current = known
  }, [known])

  if (!d) return null
  return (
    <main className="paper">
      <header className="title">
        <Back />
        <h2>Phones</h2>
      </header>
      {d.info.serverError ? (
        <p className="error">Loosends can't listen for phones: {d.info.serverError}</p>
      ) : (
        <section className="pairing">
          {qr && <img src={qr} alt="Code to connect a phone" />}
          <div>
            <h3>Connect a phone</h3>
            <ol>
              <li>
                Install the Loosends APK from the{' '}
                <button type="button" className="link" onClick={() => h.openUrl(`${HOME}/releases/latest`)}>
                  releases page
                </button>
                .
              </li>
              <li>Put the phone on the same Wi-Fi as this PC.</li>
              <li>In the app, tap "Not connected to a PC yet", then scan this code.</li>
            </ol>
            <p className="hint">If Windows asks about network access, allow it. Notes travel encrypted, straight between the two.</p>
            <button
              type="button"
              className="quiet"
              onClick={() => {
                void navigator.clipboard.writeText(link)
                say('Copied. Paste it in the app on your phone.')
              }}
            >
              Copy the code as text
            </button>
          </div>
        </section>
      )}
      {known > 0 && (
        <section>
          <h3>Connected phones</h3>
          <ul className="toggles">
            {d.info.devices.map((x) => (
              <li key={x.id}>
                <span>
                  {x.name}
                  <small>Last seen {ago(x.seenAt)}</small>
                </span>
                <Sure sure="Disconnect it?" act={() => d.forget(x.id)}>
                  Disconnect
                </Sure>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}

/** On the phone: connect to the PC. */
function PcLink({ phone }: { phone: PhoneActions }) {
  // A code opened from outside is only filled in. Connecting stays a decision made here.
  const [code, setCode] = useState(phone.incoming.code ?? '')
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState('')
  const video = useRef<HTMLVideoElement>(null)

  const connect = async (link: string) => {
    setBusy(true)
    setError('')
    const r = await phone.pair(link)
    setBusy(false)
    if (r === 'ok') {
      say('Connected')
      go('')
    } else {
      setError(
        r === 'invalid'
          ? "That isn't a Loosends code."
          : r === 'refused'
            ? 'That code was already used or is too old. Open Phones on the PC again for a new one.'
            : r === 'blocked'
              ? "Android doesn't let Loosends reach other devices. Allow Nearby devices for it in Android's settings, then try again."
              : "Couldn't reach the PC. Check that both are on the same Wi-Fi and that Windows Firewall allows Loosends.",
      )
    }
  }

  // biome-ignore lint: runs once for every scan
  useEffect(() => {
    if (!scanning || !video.current) return
    const stop = scan(
      video.current,
      (text) => {
        setScanning(false)
        void connect(text)
      },
      () => {
        setScanning(false)
        setError('The camera is not available. Allow it for Loosends in Android settings, or paste the code below.')
      },
    )
    return stop
  }, [scanning])

  if (phone.status !== 'none') {
    return (
      <section>
        <h3>{phone.pc}</h3>
        <p>
          {phone.status === 'ok' && 'Connected.'}
          {phone.status === 'syncing' && 'Connecting.'}
          {phone.status === 'offline' && "Out of reach. Everything you write is kept here and goes over when it's back."}
          {phone.status === 'refused' && 'This PC no longer knows this phone. Disconnect, then scan a new code.'}
          {phone.lastSync > 0 && <span className="hint"> Last synced {ago(phone.lastSync)}.</span>}
        </p>
        <details className="more">
          <summary>Reach it from elsewhere</summary>
          <p className="hint">
            Away from home you can use a private network such as Tailscale. Add the PC's address there. Loosends also tries: {phone.addresses.join(', ')}
          </p>
          <form
            className="with-button"
            onSubmit={(e) => {
              e.preventDefault()
              if (!/^[\w.-]+$/.test(address.trim())) return
              phone.addAddress(address.trim())
              setAddress('')
              say('Address added')
            }}
          >
            <input aria-label="Address of the PC" placeholder="100.64.0.1" value={address} onChange={(e) => setAddress(e.target.value)} autoCapitalize="none" />
            <button type="submit" className="second">
              Add
            </button>
          </form>
        </details>
        <div className="buttons">
          <button type="button" className="second" onClick={() => phone.sync()}>
            Sync now
          </button>
          <Sure sure="Disconnect from this PC?" act={() => phone.unpair()}>
            Disconnect
          </Sure>
        </div>
      </section>
    )
  }

  return (
    <section>
      <h3>Connect to your PC</h3>
      <p>On the PC, open Loosends and choose Phones at the top. Then scan the code it shows.</p>
      {scanning ? (
        <div className="scanner">
          <video ref={video} muted playsInline />
          <button type="button" className="second" onClick={() => setScanning(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className="primary" disabled={busy} onClick={() => setScanning(true)}>
          {busy ? 'Connecting' : 'Scan the code'}
        </button>
      )}
      {error && <p className="error">{error}</p>}
      <details className="more" open={!!code || undefined}>
        <summary>Paste the code instead</summary>
        <form
          className="with-button"
          onSubmit={(e) => {
            e.preventDefault()
            void connect(code)
          }}
        >
          <input id="pair-code" aria-label="Code from the PC" value={code} placeholder="loosends://pair?" onChange={(e) => setCode(e.target.value)} autoCapitalize="none" />
          <button type="submit" className="second" disabled={!code.trim() || busy}>
            Connect
          </button>
        </form>
      </details>
    </section>
  )
}
