import { expect, test } from 'vitest'
import { Clock, Store } from '../src/core/store'

const plain = (s: Store) => s.since(0).map((r) => ({ ...r })).sort((a, b) => (a.id < b.id ? -1 : 1))

test('stamps keep going up when the clock stands still or jumps back', () => {
  let t = 1000
  const c = new Clock('a', () => t)
  const a = c.next()
  const b = c.next()
  t = 500
  const d = c.next()
  expect(a < b && b < d).toBe(true)
})

test('edits to different fields of one note both survive', () => {
  const pc = new Store('pc')
  const phone = new Store('phone')
  pc.patch('note', 'n', { text: 'Old', status: 'open' })
  phone.merge(pc.since(0))
  pc.patch('note', 'n', { status: 'sent' })
  phone.patch('note', 'n', { text: 'New' })
  phone.merge(pc.since(0))
  pc.merge(phone.since(0))
  expect(pc.get('n')!.f).toEqual({ text: 'New', status: 'sent' })
  expect(phone.get('n')!.f).toEqual({ text: 'New', status: 'sent' })
})

test('the later write wins, whichever way round it arrives', () => {
  let t = 1
  const a = new Store('a', () => t)
  const b = new Store('b', () => t)
  a.patch('note', 'n', { text: 'first' })
  t = 2
  b.patch('note', 'n', { text: 'second' })
  a.merge(b.since(0))
  b.merge(a.since(0))
  expect(a.get('n')!.f.text).toBe('second')
  expect(b.get('n')!.f.text).toBe('second')
})

test('an edit made after seeing another device is newer, even with a slow clock', () => {
  const fast = new Store('fast', () => 9000)
  const slow = new Store('slow', () => 10)
  fast.patch('note', 'n', { text: 'from fast' })
  slow.merge(fast.since(0))
  slow.patch('note', 'n', { text: 'from slow' })
  fast.merge(slow.since(0))
  expect(fast.get('n')!.f.text).toBe('from slow')
})

test('three devices end up the same whatever order they sync in', () => {
  for (let seed = 1; seed <= 40; seed++) {
    let x = seed
    const rnd = (n: number) => {
      x = (x * 48271) % 2147483647
      return x % n
    }
    const all = ['a', 'b', 'c'].map((d) => new Store(d, () => 1000 + rnd(50)))
    for (let i = 0; i < 60; i++) {
      const s = all[rnd(3)]
      if (rnd(3)) s.patch('note', `n${rnd(4)}`, { [`f${rnd(3)}`]: i })
      else all[rnd(3)].merge(s.since(0))
    }
    for (let i = 0; i < 2; i++) for (const s of all) for (const o of all) s.merge(o.since(0))
    expect(plain(all[1])).toEqual(plain(all[0]))
    expect(plain(all[2])).toEqual(plain(all[0]))
  }
})

test('merging the same thing twice changes nothing', () => {
  const a = new Store('a')
  const b = new Store('b')
  a.patch('project', 'p', { name: 'GameKeeper' })
  expect(b.merge(a.since(0))).toHaveLength(1)
  const { rev } = b
  expect(b.merge(a.since(0))).toHaveLength(0)
  expect(b.rev).toBe(rev)
})

test('junk from outside is ignored', () => {
  const a = new Store('a')
  const junk = [null, 5, { id: 'x' }, { id: 'x', kind: 'virus', f: {}, t: {} }, { id: '', kind: 'note', f: {}, t: {} }]
  expect(a.merge(junk as never)).toHaveLength(0)
})
