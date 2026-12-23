import { act, addPlayer, advance, start, totals, type Appraisal, type Game, type Player, type Random } from '../src/game'
import { config } from '../src/config'
import { seeded } from './random'

type Strategy = (player: Player, range: Appraisal, round: number, random: Random) => number
const strategies: Record<string, Strategy> = {
  高額: (_, { low, high }) => Math.min(320_000, (low + high) / 2 * .91),
  中央値: (_, { low, high }) => (low + high) / 2 * .69,
  慎重: (_, { low, high }) => Math.min(160_000, low + (high - low) * .32),
  温存: (_, { low, high }, round) => round < 5 ? 0 : (low + high) / 2 * .82,
  ランダム: (_, { high }, _round, random) => high * (.15 + .55 * random()),
}
const names = Object.keys(strategies)
const stats = names.map(name => ({ name, wins: 0, assets: 0, exhausted: 0, exhaustedEarly: 0 }))
const games = 2000
let unsold = 0
for (let seed = 1; seed <= games; seed++) {
  const random = seeded(seed)
  const game: Game = { code: 'SIM234', host: '0', players: [], tables: [], economy: "products", expires: 1 }
  names.forEach((name, i) => { addPlayer(game, name, String(i), String(i)).ready = true })
  start(game, 0, random)
  const table = game.tables[0]
  for (let round = 0; round < config.rounds; round++) {
    const now = table.deadline + config.durations.appraisal + config.durations.negotiate
    advance(game, now, random)
    const lot = table.lots[round]
    for (const player of game.players) {
      const recommended = strategies[player.name](player, lot.appraisals[player.id], round, random)
      const amount = Math.floor(Math.min(player.cash, recommended) / config.bidStep) * config.bidStep
      act(game, player.id, { type: 'bid', amount }, now, random)
    }
    if (lot.result?.winner === null) unsold++
    if (round === Math.floor(config.rounds / 2) - 1) game.players.forEach((p, i) => {
      if (!p.cash) stats[i].exhaustedEarly++
    })
    advance(game, table.deadline, random)
  }
  const assets = game.players.map(p => totals(p).total)
  const max = Math.max(...assets)
  const ties = assets.filter(a => a === max).length
  game.players.forEach((p, i) => {
    stats[i].assets += assets[i]
    if (assets[i] === max) stats[i].wins += 1 / ties
    if (!p.cash) stats[i].exhausted++
  })
}
console.table(stats.map(s => ({
  戦略: s.name, 勝率: (s.wins / games * 100).toFixed(1) + '%',
  平均総資産: (s.assets / games).toFixed(1), 中盤資金切れ率: (s.exhaustedEarly / games * 100).toFixed(1) + '%',
  終了時資金切れ率: (s.exhausted / games * 100).toFixed(1) + '%',
})))
console.log('未落札率', (unsold / (games * config.rounds) * 100).toFixed(2) + '%')
