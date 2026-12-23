import { config } from '../src/config'

// Used only by the Playwright development server.
Object.assign(config.durations, { reveal: 400, appraisal: 650, negotiate: 650, bid: 4400, result: 950 })

export { default, AuctionRoom } from '../src/worker'
