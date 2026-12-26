import { App } from '@capacitor/app'
import { CapacitorHttp, SystemBars, SystemBarsStyle } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'
import { seedRules } from '../core/rules'
import { newId } from '../core/store'
import { readPairingLink, type Sealed } from '../core/wire'
import { Changes, type Host, type LinkStatus, type PhoneActions } from '../ui/host'
import { PhoneLink, type Post } from './link'
import { type Disk, Memory } from './memory'
import { Phone } from './native'

const disk: Disk = {
  get: async (key) => (await Preferences.get({ key })).value,
  set: (key, value) => Preferences.set({ key, value }),
}

const post: Post = async (url, body) => {
  const res = await CapacitorHttp.post({
    url,
    headers: { 'content-type': 'application/json' },
    data: body,
    connectTimeout: 2500,
    readTimeout: 12000,
  })
  const data = typeof res.data === 'string' && res.data ? JSON.parse(res.data) : res.data
  return { status: res.status, body: res.status === 200 ? (data as Sealed) : null }
}

export async function phoneHost(): Promise<Host> {
  const [savedDevice, info, { name }] = await Promise.all([disk.get('device'), App.getInfo(), Phone.name()])
  const device = savedDevice ?? `ph${newId().slice(0, 6)}`
  if (!savedDevice) await disk.set('device', device)

  const memory = await Memory.open(disk, device)
  const { store, link: state } = memory
  seedRules(store)

  const changes = new Changes()
  store.subscribe(() => changes.bump())
  const link = new PhoneLink(store, state, post, name, () => memory.save())

  let visible = true
  let timer = 0
  let asked = false
  let allowed = true
  const sync = async (): Promise<LinkStatus> => {
    clearTimeout(timer)
    if (!state.pairing) return 'none'
    if (!asked) {
      asked = true
      allowed = (await Phone.askNetwork()).granted
    }
    const result = await link.sync()
    const status = state.pairing ? result : 'none'
    host.sessions = state.sessions
    phone.status = status
    phone.pc = state.pairing?.pc ?? ''
    phone.addresses = state.pairing?.addresses ?? []
    phone.lastSync = state.lastSync
    changes.bump()
    clearTimeout(timer)
    if (visible && status !== 'none' && status !== 'refused') {
      timer = window.setTimeout(sync, state.dirty.length && status === 'ok' ? 300 : status === 'ok' ? 3000 : 8000)
    }
    return status
  }

  const phone: PhoneActions = {
    status: state.pairing ? 'syncing' : 'none',
    pc: state.pairing?.pc ?? '',
    addresses: state.pairing?.addresses ?? [],
    lastSync: state.lastSync,
    version: info.version,
    incoming: {},
    taken() {
      phone.incoming = {}
    },
    async pair(text) {
      const p = readPairingLink(text)
      if (!p) return 'invalid'
      // Someone who said no before may have changed their mind by now.
      asked = false
      link.pair(p)
      const status = await sync()
      if (status === 'ok') return 'ok'
      phone.unpair()
      return status === 'refused' ? 'refused' : allowed ? 'offline' : 'blocked'
    },
    unpair() {
      clearTimeout(timer)
      link.unpair()
      void memory.save()
      Object.assign(phone, { status: 'none', pc: '', addresses: [], lastSync: 0 })
      host.sessions = []
      changes.bump()
    },
    sync: () => void sync(),
    addAddress(address) {
      if (!state.pairing) return
      state.pairing = { ...state.pairing, addresses: [...new Set([...state.pairing.addresses, address])] }
      phone.addresses = state.pairing.addresses
      void memory.save()
      void sync()
    },
  }

  const host: Host = {
    store,
    sessions: state.sessions,
    phone,
    get version() {
      return changes.version
    },
    subscribe: (fn) => changes.subscribe(fn),
    write(kind, id, fields) {
      link.touch(id)
      store.patch(kind, id, fields)
      if (state.pairing && phone.status !== 'refused') {
        clearTimeout(timer)
        timer = window.setTimeout(sync, 500)
      }
    },
    openUrl: (url) => void window.open(url, '_blank'),
  }

  const open = (url: string | undefined) => {
    if (!url || !readPairingLink(url) || state.pairing) return
    phone.incoming = { code: url }
    location.hash = '/settings'
    changes.bump()
  }
  const takeShared = async () => {
    const { text } = await Phone.shared()
    if (!text) return
    phone.incoming = { text }
    location.hash = '/'
    changes.bump()
  }

  // The board is green and the pages are paper, so the clock at the top has to change color.
  const bars = () => {
    const onBoard = !location.hash.slice(2)
    const dark = onBoard || matchMedia('(prefers-color-scheme: dark)').matches
    void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light })
  }
  window.addEventListener('hashchange', bars)
  bars()

  await App.addListener('appUrlOpen', ({ url }) => open(url))
  await App.addListener('backButton', () => {
    if (location.hash.slice(2)) history.back()
    else void App.minimizeApp()
  })
  await App.addListener('appStateChange', ({ isActive }) => {
    visible = isActive
    clearTimeout(timer)
    if (isActive) void sync()
    else memory.flush()
  })
  await Phone.addListener('shared', () => void takeShared())
  open((await App.getLaunchUrl())?.url)
  await takeShared()
  void sync()
  return host
}
