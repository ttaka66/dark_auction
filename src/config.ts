export const config = {
  initialCash: 1000,
  rounds: 10,
  minPlayers: 4,
  maxPlayers: 50,
  bidStep: 10,
  durations: { reveal: 5000, appraisal: 10000, negotiate: 30000, bid: 15000, result: 15000 },
  retention: 24 * 60 * 60 * 1000,
}
