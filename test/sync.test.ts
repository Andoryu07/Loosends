import { afterEach, expect, test } from 'vitest'
import { Store } from '../src/core/store'
import { type Pairing, pairingLink, PATH, readPairingLink, seal, type Sealed, unseal } from '../src/core/wire'
import { type Device, PhoneServer } from '../src/desktop/server'
import { emptyLink, PhoneLink, type Post } from '../src/phone/link'

const open: PhoneServer[] = []
afterEach(async () => {
  for (const s of open.splice(0)) await s.close()
})

async function pc(store = new Store('pc'), devices: Device[] = []) {
  const box = { devices }
  const server = new PhoneServer({
    store,
    port: 0,
    devices,
    sessions: () => [],
    onDevices: (d) => {
      box.devices = d
    },
  })
  await server.listen('127.0.0.1')
  open.push(server)
  return { store, server, box }
}

const post: Post = async (url, body) => {
  // The PC also reports this computer's real addresses. Tests stay on the loopback one.
  if (!url.startsWith('http://127.0.0.1:')) throw new Error('unreachable')
  const res = await fetch(url, { method: 'POST', body: JSON.stringify(body) })
  return { status: res.status, body: res.status === 200 ? ((await res.json()) as Sealed) : null }
}

function phone(over: Post = post) {
  const store = new Store('phone')
  const link = new PhoneLink(store, emptyLink(), over, 'Pixel', () => {})
  const write = (id: string, f: Record<string, unknown>) => {
    store.patch('note', id, f)
    link.touch(id)
  }
  return { store, link, write }
}
const local = (p: Pairing): Pairing => ({ ...p, addresses: ['127.0.0.1'] })

test('the pairing link survives a round trip and rejects nonsense', async () => {
  const { server } = await pc()
  const p = server.startPairing()
  expect(readPairingLink(pairingLink(p))).toEqual(p)
  for (const bad of ['', 'https://example.com', 'loosends://pair?i=1', 'loosends://pair?i=aaaaaaaaaa&k=short&p=1&a=x']) {
    expect(readPairingLink(bad)).toBeNull()
  }
})

test('a new phone gets everything and gives everything', async () => {
  const { store, server, box } = await pc()
  store.patch('project', 'p', { name: 'GameKeeper' })
  const a = phone()
  a.write('n', { text: 'Written before pairing' })
  a.link.pair(local(server.startPairing()))
  expect(await a.link.sync()).toBe('ok')
  expect(store.get('n')!.f.text).toBe('Written before pairing')
  expect(a.store.get('p')!.f.name).toBe('GameKeeper')
  expect(a.link.state.dirty).toEqual([])
  expect(box.devices).toMatchObject([{ name: 'Pixel' }])
})

test('notes written while offline go over later', async () => {
  const { store, server } = await pc()
  const a = phone()
  a.link.pair(local(server.startPairing()))
  await a.link.sync()
  const { port } = server
  await server.close()
  a.write('n', { text: 'On the bus' })
  expect(await a.link.sync()).toBe('offline')
  expect(a.link.state.dirty).toEqual(['n'])

  const devices = [{ id: a.link.state.pairing!.id, key: a.link.state.pairing!.key, name: 'Pixel', seq: 0, pairedAt: 0, seenAt: 0 }]
  const again = new PhoneServer({ store, port, devices, sessions: () => [], onDevices: () => {} })
  open.push(again)
  await again.listen('127.0.0.1')
  a.link.state.pairing!.port = again.port
  expect(await a.link.sync()).toBe('ok')
  expect(store.get('n')!.f.text).toBe('On the bus')
})

test('an edit made during a sync is sent with the next one', async () => {
  const { store, server } = await pc()
  let during: (() => void) | null = null
  const a = phone(async (url, body) => {
    during?.()
    during = null
    return post(url, body)
  })
  a.link.pair(local(server.startPairing()))
  a.write('n', { text: 'one' })
  during = () => a.write('n', { text: 'two' })
  await a.link.sync()
  expect(a.link.state.dirty).toEqual(['n'])
  await a.link.sync()
  expect(store.get('n')!.f.text).toBe('two')
  expect(a.link.state.dirty).toEqual([])
})

test('the key works for one phone only and stops when it is removed', async () => {
  const { server } = await pc()
  const p = local(server.startPairing())
  const a = phone()
  a.link.pair(p)
  await a.link.sync()
  server.forget(p.id)
  expect(await a.link.sync()).toBe('refused')
})

test('a dead address does not hold up a working one', async () => {
  const { server } = await pc()
  const a = phone((url, body) => (url.includes('10.9.9.9') ? new Promise(() => {}) : post(url, body)))
  a.link.pair({ ...server.startPairing(), addresses: ['10.9.9.9', '127.0.0.1'] })
  expect(await a.link.sync()).toBe('ok')
})

test('a replayed request is refused', async () => {
  const { store, server } = await pc()
  const caught: Sealed[] = []
  const a = phone((url, body) => {
    caught.push(body)
    return post(url, body)
  })
  a.link.pair(local(server.startPairing()))
  a.write('n', { text: 'hello' })
  await a.link.sync()
  const url = `http://127.0.0.1:${server.port}${PATH}`
  expect((await post(url, caught[0])).status).toBe(409)
  const both = phone()
  both.link.pair(local(server.startPairing()))
  const p = both.link.state.pairing!
  const once = await seal(p.id, p.key, 'ask', { seq: 5, device: 'x', epoch: '', since: 0, recs: [] })
  const status = (await Promise.all([post(url, once), post(url, once)])).map((r) => r.status).sort()
  expect(status[0]).toBe(200)
  expect(status[1]).not.toBe(200)
  expect(store.all('note')).toHaveLength(1)
})

test('strangers get nothing', async () => {
  const { server } = await pc()
  const base = `http://127.0.0.1:${server.port}`
  expect((await fetch(base)).status).toBe(404)
  expect((await fetch(base + PATH, { method: 'POST', body: 'nope' })).status).toBe(400)
  const a = phone()
  const p = local(server.startPairing())
  a.link.pair({ ...p, key: 'A'.repeat(43) })
  expect(await a.link.sync()).toBe('refused')
})

test('a box only opens for its own purpose', async () => {
  const key = 'B'.repeat(43)
  const box = await seal('me', key, 'ask', { hi: 1 })
  expect(await unseal(box, key, 'ask')).toEqual({ hi: 1 })
  await expect(unseal(box, key, 'answer:1')).rejects.toThrow()
  await expect(unseal({ ...box, id: 'you' }, key, 'ask')).rejects.toThrow()
})

test('a PC that lost its data gets it back from the phone', async () => {
  const first = await pc()
  first.store.patch('project', 'p', { name: 'Spotless' })
  const a = phone()
  a.link.pair(local(first.server.startPairing()))
  await a.link.sync()
  const { id, key } = a.link.state.pairing!
  const second = await pc(new Store('pc2'), [{ id, key, name: 'Pixel', seq: 0, pairedAt: 0, seenAt: 0 }])
  a.link.state.pairing!.port = second.server.port
  await a.link.sync()
  await a.link.sync()
  expect(second.store.get('p')!.f.name).toBe('Spotless')
})
