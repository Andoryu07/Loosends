/** The small web server paired phones talk to. It answers nothing to anyone without a key. */
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { hostname, networkInterfaces } from 'node:os'
import type { Session } from '../core/model'
import { newId, type Store } from '../core/store'
import { newKey, type Pairing, PATH, seal, type Sealed, type SyncRequest, type SyncResponse, unseal } from '../core/wire'

const PAIRING_LASTS = 10 * 60_000
const MAX_BODY = 8 * 1024 * 1024

export interface Device {
  id: string
  key: string
  name: string
  seq: number
  pairedAt: number
  seenAt: number
}

export interface PhoneServerOptions {
  store: Store
  port: number
  devices: Device[]
  sessions(): Session[]
  onDevices(devices: Device[]): void
}

export class PhoneServer {
  private server: Server
  private pending: { id: string; key: string; until: number } | null = null
  port = 0
  error = ''

  constructor(private o: PhoneServerOptions) {
    this.server = createServer((req, res) => {
      this.handle(req).then(
        ([status, body]) => {
          res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
          res.end(body ? JSON.stringify(body) : '')
        },
        () => res.writeHead(400).end(),
      )
    })
  }

  /** Use the usual port if it's free, otherwise any other one. */
  async listen(host = '0.0.0.0') {
    const attempt = (port: number) =>
      new Promise<void>((resolve, reject) => {
        this.server.once('error', reject)
        this.server.listen(port, host, () => {
          this.server.off('error', reject)
          resolve()
        })
      })
    try {
      await attempt(this.o.port).catch(() => attempt(0))
      const a = this.server.address()
      this.port = typeof a === 'object' && a ? a.port : 0
      this.server.on('error', () => {})
    } catch (e) {
      this.error = (e as Error).message
    }
  }

  close() {
    // Stop listening first. The other way round, a phone can connect again in between.
    const closed = new Promise((r) => this.server.close(r))
    this.server.closeAllConnections()
    return closed
  }

  startPairing(): Pairing {
    this.pending = { id: newId(), key: newKey(), until: Date.now() + PAIRING_LASTS }
    return { id: this.pending.id, key: this.pending.key, pc: hostname(), port: this.port, addresses: addresses() }
  }

  stopPairing() {
    this.pending = null
  }

  forget(id: string) {
    this.save(this.o.devices.filter((d) => d.id !== id))
  }

  private save(devices: Device[]) {
    this.o.devices = devices
    this.o.onDevices(devices)
  }

  private async handle(req: IncomingMessage): Promise<[number, unknown?]> {
    if (req.method !== 'POST' || req.url !== PATH) return [404]
    const sealed = JSON.parse(await body(req)) as Sealed
    if (typeof sealed?.id !== 'string') return [400]

    const known = this.o.devices.find((d) => d.id === sealed.id)
    const pending = this.pending && this.pending.until > Date.now() && this.pending.id === sealed.id ? this.pending : null
    const key = known?.key ?? pending?.key
    if (!key) return [401]

    let q: SyncRequest
    try {
      q = await unseal<SyncRequest>(sealed, key, 'ask')
    } catch {
      return [401]
    }
    // Nothing below waits for anything until the number is stored, so two copies of
    // one request can't both get through.
    if (!Number.isSafeInteger(q.seq) || !Array.isArray(q.recs)) return [400]
    const device = this.o.devices.find((d) => d.id === sealed.id)
    if (device && q.seq <= device.seq) return [409]
    if (!device && !pending) return [401]
    if (pending) this.pending = null
    const seen: Device = {
      id: sealed.id,
      key,
      name: String(q.device).slice(0, 60) || 'Phone',
      seq: q.seq,
      pairedAt: device?.pairedAt ?? Date.now(),
      seenAt: Date.now(),
    }
    this.save([...this.o.devices.filter((d) => d.id !== sealed.id), seen])

    const { store } = this.o
    store.merge(q.recs)
    const reply: SyncResponse = {
      epoch: store.epoch,
      rev: store.rev,
      recs: store.since(q.epoch === store.epoch ? q.since : 0),
      sessions: this.o.sessions(),
      addresses: addresses(),
      pc: hostname(),
    }
    return [200, await seal(sealed.id, key, `answer:${q.seq}`, reply)]
  }
}

function body(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        req.destroy()
        reject(new Error('too large'))
      } else parts.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')))
    req.on('error', reject)
  })
}

/** Every address a phone could reach this PC at, likeliest first. */
export function addresses(): string[] {
  const found: Array<{ address: string; rank: number }> = []
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const i of list ?? []) {
      if (i.family !== 'IPv4' || i.internal || i.address.startsWith('169.254.')) continue
      const virtual = /virtual|vethernet|vmware|vbox|wsl|docker|hyper-v|bluestacks/i.test(name)
      found.push({ address: i.address, rank: virtual ? 2 : i.address.startsWith('192.168.') ? 0 : 1 })
    }
  }
  const list = found.sort((a, b) => a.rank - b.rank).map((f) => f.address)
  // The name keeps working when the router hands out a new address.
  if (/^[\w-]+$/.test(hostname())) list.push(`${hostname()}.local`)
  return list
}
