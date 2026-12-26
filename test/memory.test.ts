import { afterEach, expect, test, vi } from 'vitest'
import { PhoneLink } from '../src/phone/link'
import { type Disk, Memory } from '../src/phone/memory'

afterEach(() => vi.useRealTimers())

const pairing = { id: 'aaaaaaaaaa', key: 'A'.repeat(43), pc: 'PC', port: 1, addresses: ['10.0.0.1'] }

function disk() {
  const kept = new Map<string, string>()
  const d: Disk = {
    get: async (k) => kept.get(k) ?? null,
    set: async (k, v) => {
      kept.set(k, v)
    },
  }
  return { d, kept }
}

test('a note written while the phone is still trying to connect goes over after a restart', async () => {
  const { d } = disk()
  const before = await Memory.open(d, 'phone')
  before.link.pairing = pairing
  let trying!: () => void
  const started = new Promise<void>((r) => {
    trying = r
  })
  // A PC that never answers.
  const link = new PhoneLink(before.store, before.link, () => (trying(), new Promise(() => {})), 'Pixel', () => before.save())
  void link.sync()
  await started

  link.touch('n')
  before.store.patch('note', 'n', { text: 'Do not lose me' })
  void link.sync()
  await new Promise((r) => setTimeout(r, 400))

  // Android closes the app here. Nothing else gets saved.
  const after = await Memory.open(d, 'phone')
  expect(after.store.get('n')?.f.text).toBe('Do not lose me')
  expect(after.link.dirty).toContain('n')
})

test('what came from the PC is saved before we say we have it', async () => {
  const { d, kept } = disk()
  const m = await Memory.open(d, 'phone')
  m.store.patch('note', 'n', { text: 'From the PC' })
  m.link.pulled = 7
  const order: string[] = []
  const { set } = d
  d.set = async (k, v) => {
    order.push(k)
    await set(k, v)
  }
  await m.save()
  expect(order).toEqual(['notes', 'link'])
  expect(JSON.parse(kept.get('link')!).pulled).toBe(7)
})

test('damaged data does not keep the app from starting', async () => {
  const { d } = disk()
  await d.set('notes', '{"half')
  await d.set('link', '')
  const m = await Memory.open(d, 'phone')
  expect(m.store.since(0)).toEqual([])
  expect(m.link.pairing).toBeNull()
})
