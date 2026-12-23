import { catalog, legacyCatalog, type Item } from './catalog'
import { config } from './config'

export type Phase = 'lobby' | keyof typeof config.durations | 'finished'
export type Random = () => number
export type Appraisal = { low: number; high: number }
export type Purchase = { item: Item; price: number; value: number; round: number }
export type Player = {
  id: string; token: string; name: string; ready: boolean; cash: number
  purchases: Purchase[]; history: number[]
}
export type Result = { value: number; price: number; winner: string | null; bids: Record<string, number> }
type Lot = {
  item: Item; value: number; appraisals: Record<string, Appraisal>; bids: Record<string, number>
  result?: Result
}
export type Table = { players: string[]; phase: Phase; round: number; deadline: number; lots: Lot[] }
export type Game = { code: string; host: string; players: Player[]; tables: Table[]; expires: number; economy?: "products" }
export type Action = { type: 'ready'; ready: boolean } | { type: 'start' } | { type: 'bid'; amount: number }

export class GameError extends Error {}

export function shuffle<T>(items: readonly T[], random: Random) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const item = result[i]
    result[i] = result[j]
    result[j] = item
  }
  return result
}

export function makeAppraisal(value: number, profile: number, random: Random, scale = 300): Appraisal {
  // The profile rotates by round. Pick an asymmetric split and truncate at zero.
  const width = [140, 180, 220, 260, 300][profile % 5] * scale
  const below = Math.floor(width * (0.16 + random() * 0.68))
  return { low: Math.max(0, value - below), high: value + width - below }
}

export function addPlayer(game: Game, name: unknown, id: string, token: string) {
  if (game.tables.length) throw new GameError('ゲームは開始済みです。')
  if (game.players.length >= config.maxPlayers) throw new GameError('ルームは満員です。')
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 20) {
    throw new GameError('ニックネームを1〜20文字で入力してください。')
  }
  const player = { id, token, name: name.trim(), ready: false, cash: game.economy === "products" ? config.initialCash : 1000, purchases: [], history: [] }
  game.players.push(player)
  return player
}

export function start(game: Game, now: number, random: Random) {
  if (game.tables.length || game.players.length < config.minPlayers || !game.players.every(p => p.ready)) {
    throw new GameError('4人以上が参加し、全員が準備完了すると開始できます。')
  }
  const ids = shuffle(game.players.map(p => p.id), random)
  const count = Math.ceil(ids.length / 8)
  const deck = shuffle(game.economy === "products" ? catalog : legacyCatalog, random)
  game.tables = Array.from({ length: count }, (_, index) => {
    const players = ids.filter((_, position) => position % count === index)
    const lots = Array.from({ length: config.rounds }, (_, round) => {
      const item = deck[(round + index * 3) % deck.length]
      const value = item.min + Math.floor(random() * (item.max - item.min + 1))
      const used = new Set<string>()
      const appraisals = Object.fromEntries(players.map((id, i) => {
        const range = makeAppraisal(value, i + round, random, game.economy === "products" ? 300 : 1)
        while (used.has(range.low + ':' + range.high)) range.high++
        used.add(range.low + ':' + range.high)
        return [id, range]
      }))
      return { item, value, appraisals, bids: {} }
    })
    return { players, lots, phase: 'reveal', round: 0, deadline: now + config.durations.reveal }
  })
  game.expires = 0
}

export function totals(player: Player) {
  const value = player.purchases.reduce((sum, p) => sum + p.value, 0)
  const spent = player.purchases.reduce((sum, p) => sum + p.price, 0)
  return { value, profit: value - spent, total: value + player.cash }
}

export function settle(game: Game, table: Table, random: Random) {
  const lot = table.lots[table.round]
  if (lot.result) return lot.result
  const bids = Object.fromEntries(table.players.map(id => [id, lot.bids[id] ?? 0]))
  const price = Math.max(...Object.values(bids))
  const tied = table.players.filter(id => bids[id] === price)
  const winner = price ? tied[Math.floor(random() * tied.length)] : null
  lot.result = { value: lot.value, price, winner, bids }
  for (const player of game.players.filter(p => table.players.includes(p.id))) {
    if (player.id === winner) {
      player.cash -= price
      player.purchases.push({ item: lot.item, price, value: lot.value, round: table.round + 1 })
    }
    player.history.push(totals(player).total)
  }
  return lot.result
}

const sequence = ['reveal', 'appraisal', 'negotiate', 'bid', 'result'] as const

export function advance(game: Game, now: number, random: Random) {
  let changed = false
  for (const table of game.tables) {
    while (table.deadline && table.deadline <= now) {
      changed = true
      const next = sequence[sequence.indexOf(table.phase as typeof sequence[number]) + 1]
      if (next) {
        table.phase = next
        table.deadline += config.durations[next]
        if (next === 'result') settle(game, table, random)
      } else if (table.round + 1 < config.rounds) {
        table.round++
        table.phase = 'reveal'
        table.deadline += config.durations.reveal
      } else {
        table.phase = 'finished'
        table.deadline = 0
      }
    }
  }
  if (game.tables.length && game.tables.every(t => t.phase === 'finished') && !game.expires) {
    game.expires = now + config.retention
  }
  return changed
}

export function act(game: Game, id: string, action: Action, now: number, random: Random) {
  const player = game.players.find(p => p.id === id)
  if (!player) throw new GameError('プレイヤーが見つかりません。')
  if (action.type === 'ready' && !game.tables.length && typeof action.ready === 'boolean') {
    player.ready = action.ready
  } else if (action.type === 'start' && id === game.host) {
    start(game, now, random)
  } else if (action.type === 'bid') {
    const table = game.tables.find(t => t.players.includes(id))
    if (!table || table.phase !== 'bid' || now >= table.deadline) throw new GameError('現在は入札できません。')
    const bids = table.lots[table.round].bids
    if (Object.hasOwn(bids, id)) throw new GameError('入札は確定済みです。')
    const amount = action.amount
    const step = game.economy === "products" ? config.bidStep : 10
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > player.cash || amount % step) {
      throw new GameError(`所持金の範囲内で${step.toLocaleString('ja-JP')}コイン単位の金額を指定してください。`)
    }
    bids[id] = amount
    if (Object.keys(bids).length === table.players.length) {
      table.deadline = now
      advance(game, now, random)
    }
  } else {
    throw new GameError('現在はこの操作を実行できません。')
  }
}

function publicItem({ id, name, category, description, image, source }: Item, revealSource = false) {
  return { id, name, category, description, image, source: revealSource ? source : undefined }
}

export function view(game: Game, id: string | null, spectatorTable = 0) {
  const index = id ? game.tables.findIndex(t => t.players.includes(id)) : spectatorTable
  const table = game.tables[index]
  const phase = table?.phase ?? 'lobby'
  const lot = table?.lots[table.round]
  const players = game.players.filter(p => !table || table.players.includes(p.id))
  const standings = players.map(p => ({
    id: p.id, name: p.name, ready: p.ready, cash: p.cash,
    ...totals(p), count: p.purchases.length,
    purchases: p.purchases.map(purchase => ({ ...purchase, item: publicItem(purchase.item, true) })),
    history: p.history,
  })).sort((a, b) => b.total - a.total)
  const sales = phase === 'finished' ? table.lots.flatMap(l => l.result ? [{ ...l.result, item: publicItem(l.item, true) }] : []) : []
  return {
    code: game.code, bidStep: game.economy === "products" ? config.bidStep : 10, you: id, host: game.host, phase, tableCount: game.tables.length, tableNumber: index + 1,
    round: table ? table.round + 1 : 0, rounds: config.rounds, deadline: table?.deadline ?? 0,
    item: lot ? publicItem(lot.item, phase === 'result' || phase === 'finished') : null,
    appraisal: id && ['appraisal', 'negotiate', 'bid'].includes(phase) ? lot?.appraisals[id] : undefined,
    myBid: id && phase === 'bid' ? lot?.bids[id] : undefined,
    result: phase === 'result' ? lot?.result : undefined,
    ranking: standings.map(row => ({ ...row, rank: standings.findIndex(p => p.total === row.total) + 1 })),
    sales,
  }
}
export type View = ReturnType<typeof view>
