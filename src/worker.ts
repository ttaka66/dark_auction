import { DurableObject } from 'cloudflare:workers'
import { act, addPlayer, advance, GameError, view, type Action, type Game } from './game'
import { config } from './config'

interface Env { ROOMS: DurableObjectNamespace<AuctionRoom>; ASSETS: Fetcher }
type Connection = { id: string | null; table: number }
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store' },
})

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = Array.from({ length: 6 }, () => alphabet[Math.floor(random() * alphabet.length)]).join('')
        const response = await env.ROOMS.getByName(code).fetch(
          new Request('https://room.internal/' + code + '/create', { method: 'POST', body: request.clone().body }),
        )
        if (response.status !== 409) return response
      }
      return json({ error: 'ルームを作成できませんでした。もう一度お試しください。' }, 503)
    }
    const match = /^\/api\/rooms\/([2-9A-HJ-NP-Z]{6})\/(join|action|socket)$/.exec(url.pathname)
    if (!match) return json({ error: 'ルームが見つかりません。' }, 404)
    url.pathname = '/' + match[1] + '/' + match[2]
    return env.ROOMS.getByName(match[1]).fetch(new Request(url, { method: request.method, headers: request.headers, body: request.body }))
  },
} satisfies ExportedHandler<Env>

export class AuctionRoom extends DurableObject<Env> {
  private async save(storage: DurableObjectTransaction, game: Game) {
    const deadlines = [game.expires, ...game.tables.map(t => t.deadline)].filter(Boolean)
    await storage.put('game', game)
    if (deadlines.length) await storage.setAlarm(Math.min(...deadlines))
  }

  private async load(storage: DurableObjectTransaction, now: number) {
    const game = await storage.get<Game>('game')
    if (!game) return
    if (game.expires && game.expires <= now) {
      await storage.delete('game')
      await storage.deleteAlarm()
      return
    }
    return game
  }

  private broadcast(game: Game) {
    for (const socket of this.ctx.getWebSockets()) {
      const { id, table } = socket.deserializeAttachment() as Connection
      try {
        socket.send(JSON.stringify(view(game, id, Math.min(table, Math.max(0, game.tables.length - 1)))))
      } catch {
        socket.close(1011, 'Connection interrupted')
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const [, code, operation] = url.pathname.split('/')
    if (operation === 'socket') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'WebSocket required' }, 426)
      const protocols = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map(p => p.trim()) ?? []
      const token = protocols.find(p => p.startsWith('token.'))?.slice(6)
      const requestedTable = Number(url.searchParams.get('table') ?? 0)
      return this.ctx.blockConcurrencyWhile(async () => {
        const now = Date.now()
        const game = await this.ctx.storage.transaction(async storage => {
          const state = await this.load(storage, now)
          if (state && advance(state, now, random)) await this.save(storage, state)
          return state
        })
        if (!game) return json({ error: 'ルームが見つかりません。' }, 404)
        const player = token ? game.players.find(p => p.token === token) : undefined
        if (token && !player) return json({ error: '参加情報が無効です。' }, 401)
        const table = Number.isSafeInteger(requestedTable) ? Math.max(0, Math.min(requestedTable, game.tables.length - 1)) : 0
        const pair = new WebSocketPair()
        const id = player?.id ?? null
        this.ctx.acceptWebSocket(pair[1])
        pair[1].serializeAttachment({ id, table } satisfies Connection)
        this.broadcast(game)
        return new Response(null, { status: 101, webSocket: pair[0], headers: { 'Sec-WebSocket-Protocol': 'dark-auction' } })
      })
    }
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
    const body = await request.json<{ name?: unknown } & Action>().catch(() => null)
    if (!body || typeof body !== 'object') return json({ error: '入力内容が無効です。' }, 400)
    const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1]
    return this.ctx.blockConcurrencyWhile(async () => {
      const now = Date.now()
      const { game, response } = await this.ctx.storage.transaction(async storage => {
        let game = await this.load(storage, now)
        if (operation === 'create' && game) return { response: json({}, 409) }
        if (operation !== 'create' && !game) return { response: json({ error: 'ルームが見つかりません。' }, 404) }
        const creating = !game
        game ??= { code, host: '', players: [], tables: [], economy: 'products', expires: now + config.retention }
        const advanced = advance(game, now, random)
        try {
          if (operation === 'join' || operation === 'create') {
            const player = addPlayer(game, body.name, crypto.randomUUID(), crypto.randomUUID())
            if (creating) game.host = player.id
            await this.save(storage, game)
            return { game, response: json({ code, token: player.token }, 201) }
          }
          const player = token && game.players.find(p => p.token === token)
          if (!player) {
            if (advanced) await this.save(storage, game)
            return { game, response: json({ error: '参加情報が無効です。' }, 401) }
          }
          act(game, player.id, body, now, random)
          await this.save(storage, game)
          return { game, response: json({ ok: true }) }
        } catch (error) {
          if (!(error instanceof GameError)) throw error
          if (advanced) await this.save(storage, game)
          return { game: creating ? undefined : game, response: json({ error: error.message }, 400) }
        }
      })
      if (game) this.broadcast(game)
      return response
    })
  }

  async alarm() {
    await this.ctx.blockConcurrencyWhile(async () => {
      const now = Date.now()
      const game = await this.ctx.storage.transaction(async storage => {
        const state = await this.load(storage, now)
        if (state) {
          advance(state, now, random)
          await this.save(storage, state)
        }
        return state
      })
      if (game) this.broadcast(game)
      else for (const socket of this.ctx.getWebSockets()) socket.close(4004, 'Room expired')
    })
  }

  webSocketMessage() {
    // All mutations use the authenticated HTTP endpoint.
  }
}
