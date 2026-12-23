import { writeFile } from 'node:fs/promises'
import type { Product } from '../src/catalog'

const queries = {
  カメラ: 'ミラーレス一眼 カメラ ボディ',
  'パソコン・タブレット': 'ノートパソコン 新品',
  '家電・AV': '4K プロジェクター',
  '時計・楽器': 'セイコー 腕時計',
}
const appId = process.env.YAHOO_SHOPPING_APP_ID
if (!appId) throw new Error('YAHOO_SHOPPING_APP_ID を環境変数に設定してください。')

const selected: Product[] = []
const seen = new Set<string>()
for (const [category, query] of Object.entries(queries)) {
  const url = new URL('https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch')
  url.search = new URLSearchParams({
    appid: appId, query, price_from: '100000', price_to: '300000', condition: 'new',
    in_stock: 'true', results: '50',
  }).toString()

  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => {
    throw new Error(`${category}の商品取得に失敗しました。接続設定を確認してください。`)
  })
  if (!response.ok) throw new Error(`${category}の商品取得に失敗しました（HTTP ${response.status}）。`)

  const { hits } = await response.json() as { hits?: { name?: string; price?: number; url?: string }[] }
  const start = selected.length
  for (const hit of hits ?? []) {
    const address = typeof hit.url === 'string' && URL.canParse(hit.url) ? new URL(hit.url) : undefined
    if (!address || address.protocol !== 'https:' || address.username || address.password ||
        !['store.shopping.yahoo.co.jp', 'shopping.yahoo.co.jp'].includes(address.hostname)) continue
    const price = hit.price
    const name = hit.name?.trim()
    if (!name || seen.has(address.pathname) || seen.has(name) ||
        typeof price !== 'number' || !Number.isSafeInteger(price) || price < 100_000 || price > 300_000) continue
    seen.add(address.pathname)
    seen.add(name)
    selected.push({ name, category, referencePrice: price, url: address.origin + address.pathname })
    if (selected.length - start === 10) break
  }
  if (selected.length - start < 10) throw new Error(`${category}で条件に合う商品が10件に達しませんでした。`)
}
await writeFile(new URL('../src/products-imported.json', import.meta.url), JSON.stringify(selected, null, 2) + '\n')
console.log(`${selected.length}件の商品を更新しました。`)
