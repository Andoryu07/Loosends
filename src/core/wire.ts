/**
 * How a phone and the PC talk. The PC shows a QR code holding a fresh 256-bit key. Every message
 * after that is sealed with it (AES-GCM), so nobody else on the network can read the notes or
 * make the PC run anything. Each request carries a number that only goes up, which stops an old
 * request from being replayed.
 */
import type { Session } from './model'
import type { Rec } from './store'

export const DEFAULT_PORT = 47615
export const PATH = '/loosends/1'

export interface SyncRequest {
  seq: number
  device: string
  epoch: string
  since: number
  recs: Rec[]
}

export interface SyncResponse {
  epoch: string
  rev: number
  recs: Rec[]
  sessions: Session[]
  addresses: string[]
  pc: string
}

export interface Sealed {
  id: string
  iv: string
  box: string
}

export interface Pairing {
  id: string
  key: string
  pc: string
  port: number
  addresses: string[]
}

export function toBase64(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
}

export const newKey = () => toBase64(crypto.getRandomValues(new Uint8Array(32)))

const importKey = (key: string) => crypto.subtle.importKey('raw', fromBase64(key), 'AES-GCM', false, ['encrypt', 'decrypt'])

/** `purpose` ties a box to where it belongs, so a reply can't be passed off as a request. */
export async function seal(id: string, key: string, purpose: string, data: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const box = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`${id}:${purpose}`) },
    await importKey(key),
    new TextEncoder().encode(JSON.stringify(data)),
  )
  return { id, iv: toBase64(iv), box: toBase64(new Uint8Array(box)) }
}

export async function unseal<T>(sealed: Sealed, key: string, purpose: string): Promise<T> {
  const plain = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: fromBase64(sealed.iv),
      additionalData: new TextEncoder().encode(`${sealed.id}:${purpose}`),
    },
    await importKey(key),
    fromBase64(sealed.box),
  )
  return JSON.parse(new TextDecoder().decode(plain)) as T
}

export function pairingLink(p: Pairing): string {
  const q = new URLSearchParams({ i: p.id, k: p.key, n: p.pc, p: String(p.port), a: p.addresses.join(',') })
  return `loosends://pair?${q}`
}

export function readPairingLink(link: string): Pairing | null {
  const m = /^loosends:\/\/pair\/?\?(.+)$/s.exec(link.trim())
  if (!m) return null
  const q = new URLSearchParams(m[1])
  const id = q.get('i') ?? ''
  const key = q.get('k') ?? ''
  const port = Number(q.get('p'))
  const addresses = (q.get('a') ?? '').split(',').filter((a) => /^[\w.-]+$/.test(a))
  if (!/^\w{8,64}$/.test(id) || !/^[\w-]{43}$/.test(key) || !addresses.length) return null
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  return { id, key, port, addresses, pc: q.get('n') || 'PC' }
}
