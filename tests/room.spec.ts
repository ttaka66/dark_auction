import { expect, test } from '@playwright/test'

test('4人が別ブラウザセッションで参加し、再接続後に入札して10ラウンドを完走する', async ({ browser, context, page, baseURL }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'ルールを見る' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: '閉じる' }).click()
  await page.getByLabel('ニックネーム').fill('幹事')
  await page.getByRole('button', { name: 'ルームを作成する' }).click()
  await expect(page.getByRole('heading', { name: '待機ロビー' })).toBeVisible()
  await expect(page.getByRole('img', { name: '参加リンクのQRコード' })).toBeVisible()
  const joinURL = page.url()
  const guests = await Promise.all(['葵', '桜', '光'].map(async name => {
    const guestContext = await browser.newContext({ ...contextOptions, baseURL })
    const guest = await guestContext.newPage()
    await guest.goto(joinURL)
    await guest.getByLabel('ニックネーム').fill(name)
    await guest.getByRole('button', { name: 'ルームに参加する' }).click()
    await guest.getByRole('button', { name: '準備完了', exact: true }).click()
    return guest
  }))
  const spectatorContext = await browser.newContext({ ...contextOptions, baseURL })
  const spectator = await spectatorContext.newPage()
  await spectator.goto(joinURL + '&watch=1')
  await expect(spectator.getByRole('heading', { name: '待機ロビー' })).toBeVisible()
  await expect(spectator.getByRole('button', { name: '準備完了', exact: true })).toHaveCount(0)

  await guests[0].reload()
  await expect(guests[0].getByRole('button', { name: '準備を取り消す' })).toBeVisible()
  await page.getByRole('button', { name: '準備完了', exact: true }).click()
  await page.getByRole('button', { name: 'ゲームを開始' }).click()
  await Promise.all([page, ...guests].map(p => expect(p.getByText('秘密の鑑定書')).toBeVisible()))
  await expect(spectator.getByText('秘密の鑑定書')).toHaveCount(0)
  await Promise.all([page, ...guests].map(async (p, index) => {
    await p.getByLabel('入札額（コイン）').fill(index === 0 ? '120000' : '10000')
    await p.getByRole('button', { name: '入札内容を確認' }).click()
    await p.getByRole('button', { name: '入札を確定' }).click()
  }))
  await expect(spectator.getByRole('heading', { name: '幹事 が落札' })).toBeVisible()
  await expect(spectator.getByText('120,000 コイン').first()).toBeVisible()
  await page.close()

  await expect(spectator.getByRole('heading', { name: '最終ランキング' })).toBeVisible({ timeout: 85_000 })
  await expect(guests[0].getByRole('heading', { name: '最終ランキング' })).toBeVisible()
  await expect(guests[0].getByRole('heading', { name: 'コレクションと総資産の推移' })).toBeVisible()
  const restoredHost = await context.newPage()
  await restoredHost.goto(joinURL)
  await expect(restoredHost.getByRole('heading', { name: '最終ランキング' })).toBeVisible()
  await expect(restoredHost.locator('.cash strong')).toHaveText('880,000')
})

const contextOptions = { viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true }
