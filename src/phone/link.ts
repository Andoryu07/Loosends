/** The phone's side of the connection: send what changed here, take in what changed there. */
import type { Session } from '../core/model'
import type { Rec, Store } from '../core/store'
import { type Pairing, PATH, seal, type Sealed, type SyncResponse, unseal } from '../core/wire'

export interface LinkState {
  pairing: Pairing | null
  /** The PC's copy we last synced with, and how far we got. */
  epoch: string
  pulled: number
  /** Records changed here that the PC has not confirmed. */
  dirty: string[]
  seq: number
  lastSync: number
  sessions: Session[]
}

export const emptyLink = (): LinkState => ({
  pairing: null,
  epoch: '',
  pulled: 0,
  dirty: [],
  seq: 0,
  lastSync: 0,
  sessions: [],
})

export type Post = (url: string, body: Sealed) => Promise<{ status: number; body: Sealed | null }>

export type SyncOutcome = 'ok' | 'offline' | 'refused'

export class PhoneLink {
  private going: Promise<SyncOutcome> | null = null
  private address = ''

  constructor(
    private store: Store,
    readonly state: LinkState,
    private post: Post,
    private device: string,
    private save: () => void | Promise<void>,
  ) {}

  touch(id: string) {
    if (!this.state.dirty.includes(id)) this.state.dirty.push(id)
  }

  /** A new PC knows nothing yet, so everything here has to go over once. */
  pair(p: Pairing) {
    this.address = ''
    Object.assign(this.state, { ...emptyLink(), pairing: p, seq: this.state.seq, dirty: this.everything() })
  }

  unpair() {
    this.address = ''
    Object.assign(this.state, { ...emptyLink(), seq: this.state.seq })
  }

  sync(): Promise<SyncOutcome> {
    this.going ??= this.once().finally(() => {
      this.going = null
    })
    return this.going
  }

  private async once(): Promise<SyncOutcome> {
    const { state } = this
    const pairing = state.pairing
    if (!pairing) return 'refused'

    const sending = new Map<string, string>()
    const recs: Rec[] = []
    for (const id of state.dirty) {
      const r = this.store.get(id)
      if (!r) continue
      recs.push({ id: r.id, kind: r.kind, f: r.f, t: r.t })
      sending.set(id, JSON.stringify(r.t))
    }

    // Written down before it's used, so a crash can't make us repeat a number.
    const ask = async () => {
      state.seq = Math.max(state.seq + 1, Date.now())
      const seq = state.seq
      await this.save()
      const sealed = await seal(pairing.id, pairing.key, 'ask', {
        seq,
        device: this.device,
        epoch: state.epoch,
        since: state.pulled,
        recs,
      })
      return { seq, sealed }
    }

    let refused = false
    const attempt = async (address: string): Promise<SyncResponse> => {
      const { seq, sealed } = await ask()
      const res = await this.post(`http://${address}:${pairing.port}${PATH}`, sealed)
      if (res.status === 401) refused = true
      if (res.status !== 200 || !res.body) throw new Error(`answered ${res.status}`)
      const answer = await unseal<SyncResponse>(res.body, pairing.key, `answer:${seq}`)
      this.address = address
      return answer
    }
    // Start where it worked last time. After that try the others together, because a dead
    // address takes seconds to give up on.
    const usual = this.address
    const others = pairing.addresses.filter((a) => a !== usual)
    const answer = await (usual ? attempt(usual) : Promise.reject())
      .catch(() => Promise.any(others.map(attempt)))
      .catch(() => null)
    if (state.pairing !== pairing) return 'offline'
    if (!answer) return refused ? 'refused' : 'offline'

    this.store.merge(answer.recs)
    // Anything edited again while the request was under way still has to go over.
    state.dirty = state.dirty.filter((id) => {
      const r = this.store.get(id)
      return r && sending.get(id) !== undefined ? !covered(r.t, JSON.parse(sending.get(id)!), answer.recs, id) : !!r
    })
    if (state.epoch && state.epoch !== answer.epoch) state.dirty = this.everything()
    state.epoch = answer.epoch
    state.pulled = answer.rev
    state.sessions = answer.sessions
    state.lastSync = Date.now()
    // Addresses typed in by hand stay; the ones the PC reports come and go.
    state.pairing = { ...pairing, pc: answer.pc, addresses: [...new Set([...answer.addresses, ...pairing.addresses])].slice(0, 12) }
    await this.save()
    return 'ok'
  }

  private everything() {
    return this.store.since(0).map((r) => r.id)
  }
}

/** Every stamp we hold was either in what we sent or came back from the PC. */
function covered(now: Record<string, string>, sent: Record<string, string>, back: Rec[], id: string): boolean {
  const got = back.find((r) => r.id === id)?.t ?? {}
  return Object.entries(now).every(([k, at]) => sent[k] === at || got[k] === at)
}
