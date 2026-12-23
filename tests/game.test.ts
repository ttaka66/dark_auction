import { describe, expect, it } from 'vitest'
import { act, addPlayer, advance, makeAppraisal, settle, start, totals, view, type Game } from '../src/game'
import { catalog } from '../src/catalog'
import { config } from '../src/config'
import { seeded } from '../scripts/random'

function setup(count = 4, seed = 83) {
  const random = seeded(seed)
  const game: Game = { code: 'ABC234', host: 'p0', players: [], tables: [], expires: config.retention }
  for (let i = 0; i < count; i++) addPlayer(game, '参加者' + i, 'p' + i, 'token-' + i).ready = true
  start(game, 0, random)
  return { game, random, table: game.tables[0] }
}
const bidTime = config.durations.reveal + config.durations.appraisal + config.durations.negotiate

describe('鑑定', () => {
  it('範囲が価値を包含し、再現可能で、中心が変動する', () => {
    const a = seeded(123)
    const b = seeded(123)
    const midpoints = new Set<number>()
    for (let i = 0; i < 1000; i++) {
      const value = 40 + i % 500
      const range = makeAppraisal(value, i % 5, a, 1)
      expect(range).toEqual(makeAppraisal(value, i % 5, b, 1))
      expect(range.low).toBeLessThan(value)
      expect(range.high).toBeGreaterThan(value)
      midpoints.add((range.low + range.high) / 2 - value)
    }
    expect(midpoints.size).toBeGreaterThan(100)
  })

  it('精度のローテーションで平均幅の差を抑える', () => {
    for (let seed = 0; seed < 40; seed++) {
      const { table } = setup(8, seed)
      const widths = table.players.map(id => table.lots.reduce((sum, lot) => {
        const { low, high } = lot.appraisals[id]
        return sum + high - low
      }, 0) / config.rounds)
      expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(65)
    }
  })
})

describe('入札と自動進行', () => {
  it('最高額を落札し、繰り返し決済しても資金と履歴は一度だけ更新される', () => {
    const { game, table, random } = setup()
    const lot = table.lots[0]
    lot.value = 175
    advance(game, bidTime, random)
    table.players.forEach((id, i) => act(game, id, { type: 'bid', amount: [200, 140, 0, 40][i] }, bidTime + 1, random))
    expect(table.phase).toBe('result')
    expect(lot.result?.winner).toBe(table.players[0])
    const winner = game.players.find(p => p.id === table.players[0])!
    expect(winner.cash).toBe(800)
    expect(totals(winner)).toEqual({ profit: -25, value: 175, total: 975 })
    expect(winner.purchases).toHaveLength(1)
    expect(game.players.filter(p => p !== winner).every(p => p.cash === 1000)).toBe(true)
    expect(advance(game, bidTime + 1, random)).toBe(false)
    expect(settle(game, table, random)).toBe(lot.result)
    expect(winner.cash).toBe(800)
    expect(winner.history).toEqual([975])
  })

  it('同額時に最高額の候補だけを抽選する', () => {
    for (const random of [() => 0, () => .999]) {
      const { game, table } = setup()
      const [a, b, c] = table.players
      table.lots[0].bids = { [a]: 90, [b]: 90, [c]: 80 }
      expect(settle(game, table, random).winner).toBe(random() ? b : a)
    }
  })

  it('不正フェーズ、予算超過、単位違反、二重確定、期限切れを拒否する', () => {
    const { game, table, random } = setup()
    const [id, other] = table.players
    const bid = (who: string, amount: number, now = bidTime) => act(game, who, { type: 'bid', amount }, now, random)
    expect(() => bid(id, 10, 0)).toThrow()
    advance(game, bidTime, random)
    for (const amount of [1010, -10, 11, NaN, Infinity]) expect(() => bid(id, amount)).toThrow()
    bid(id, 50)
    expect(() => bid(id, 30)).toThrow()
    expect(() => bid(other, 10, table.deadline)).toThrow()
    advance(game, table.deadline, random)
    expect(table.lots[0].result?.bids[other]).toBe(0)
    expect(totals(game.players.find(p => p.id === id)!).profit).toBe(table.lots[0].value - 50)
  })

  it('無入札で終了まで自動進行し、未落札と同順位を記録する', () => {
    const { game, table, random } = setup()
    const totalTime = Object.values(config.durations).reduce((a, b) => a + b, 0) * config.rounds
    advance(game, totalTime, random)
    expect(table.phase).toBe('finished')
    expect(table.lots.every(l => l.result?.winner === null)).toBe(true)
    expect(view(game, null).ranking.every(p => p.rank === 1 && p.total === 1000)).toBe(true)
    expect(game.players.every(p => p.history.length === config.rounds)).toBe(true)
    expect(game.expires).toBe(totalTime + config.retention)
  })

  it('リロードされた状態でも進行し、秘密は本人と結果発表時にのみ公開される', () => {
    const original = setup()
    const game = JSON.parse(JSON.stringify(original.game)) as Game
    const [, id] = game.tables[0].players
    const { random } = original
    expect(view(game, id).appraisal).toBeUndefined()
    advance(game, config.durations.reveal, random)
    expect(view(game, id).appraisal).toEqual(game.tables[0].lots[0].appraisals[id])
    expect(view(game, null).appraisal).toBeUndefined()
    advance(game, bidTime, random)
    act(game, id, { type: 'bid', amount: 110 }, bidTime, random)
    expect(view(game, id).myBid).toBe(110)
    const spectator = JSON.parse(JSON.stringify(view(game, null)))
    expect(spectator).not.toHaveProperty('myBid')
    expect(spectator).not.toHaveProperty('result')
    expect(spectator.item).not.toHaveProperty('min')
    expect(JSON.stringify(spectator)).not.toContain('token-')
    advance(game, game.tables[0].deadline, random)
    expect(view(game, null).result?.bids[id]).toBe(110)
  })

  it('4〜50人のテーブルを均等に分け、同じラウンドの品と状態を分離する', () => {
    for (let n = 4; n <= 50; n++) {
      const { game, random } = setup(n)
      expect(game.tables.every(t => t.players.length >= 4 && t.players.length <= 8)).toBe(true)
      for (let r = 0; r < config.rounds; r++) {
        expect(new Set(game.tables.map(t => t.lots[r].item.id)).size).toBe(game.tables.length)
      }
      advance(game, bidTime, random)
      const [first, ...others] = game.tables
      first.players.forEach(id => act(game, id, { type: 'bid', amount: 20 }, bidTime, random))
      expect(first.phase).toBe('result')
      expect(others.every(t => t.phase === 'bid' && !Object.keys(t.lots[0].bids).length)).toBe(true)
      expect(view(game, first.players[0]).ranking).toHaveLength(first.players.length)
    }
  })
})

describe('実在商品のルーム', () => {
  it('100万円から始まり、商品情報は結果まで隠し、千コイン単位で決済する', () => {
    expect(catalog).toHaveLength(40)
    expect(catalog.every(item => item.min >= 100_000 && item.max <= 300_000 && item.min < item.max)).toBe(true)
    const random = seeded(108)
    const game: Game = { code: 'ABC234', host: 'p0', players: [], tables: [], economy: 'products', expires: config.retention }
    for (let i = 0; i < 4; i++) addPlayer(game, '参加者' + i, 'p' + i, 'token-' + i).ready = true
    expect(game.players.every(p => p.cash === 1_000_000)).toBe(true)
    start(game, 0, random)
    advance(game, bidTime, random)
    const table = game.tables[0]
    expect(view(game, 'p0').bidStep).toBe(1000)
    expect(view(game, 'p0').item?.source).toBeUndefined()
    expect(() => act(game, 'p0', { type: 'bid', amount: 120_001 }, bidTime, random)).toThrow()
    act(game, 'p0', { type: 'bid', amount: 120_000 }, bidTime, random)
    advance(game, table.deadline, random)
    expect(game.players[0].cash).toBe(880_000)
    expect(view(game, null).item?.source?.url).toMatch(/^https:\/\//)
  })
})
