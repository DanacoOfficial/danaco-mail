const { test } = require('@playwright/test')
const { openApp, state, rows, expect } = require('./helpers.cjs')

/** Prawdziwe zdarzenia dotyku przez CDP (powstają z nich zdarzenia wskaźnika typu touch). */
async function touch(page) {
  const c = await page.context().newCDPSession(page)
  const send = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  return {
    longPress: async (x, y, ms = 650) => { await send('touchStart', x, y); await page.waitForTimeout(ms); await send('touchEnd') },
    swipe: async (x1, y, x2, steps = 8) => { await send('touchStart', x1, y); for (let i = 1; i <= steps; i++) { await send('touchMove', x1 + ((x2 - x1) * i) / steps, y); await page.waitForTimeout(15) } await send('touchEnd') },
    drag: async (x, y1, y2, steps = 10) => { await send('touchStart', x, y1); for (let i = 1; i <= steps; i++) { await send('touchMove', x, y1 + ((y2 - y1) * i) / steps); await page.waitForTimeout(15) } await send('touchEnd') },
  }
}
const center = async loc => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b } }

test.describe('telefon @mobile', () => {
  test('układ jednopanelowy: bez szyny, wstążki i paska stanu, bez przewijania w poziomie', async ({ page }) => {
    await openApp(page)
    await expect(page.locator('.dm-rail')).toBeHidden()
    await expect(page.locator('.dm-tabs')).toBeHidden()
    await expect(page.locator('.dm-tool')).toBeHidden()
    await expect(page.locator('.dm-bottom')).toBeHidden()
    await expect(page.locator('.dm-fab')).toBeVisible()
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(over).toBeLessThanOrEqual(0)
    const w = (await page.locator('.dm-list').boundingBox()).width
    expect(w).toBeGreaterThanOrEqual((page.viewportSize().width) - 2)
  })

  test('szuflada: moduły i foldery, wybór folderu, przycisk wstecz zamyka', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: 'Menu i foldery' }).click()
    const drawer = page.getByRole('dialog', { name: 'Menu i foldery' })
    await expect(drawer).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'Kalendarz' })).toBeVisible()
    await drawer.locator('.dm-fl.sub', { hasText: 'Archiwum' }).first().click()
    await expect(drawer).toHaveCount(0)
    await expect(page.locator('.dm-lhead h3').first()).toHaveText('Archiwum')
    await page.getByRole('button', { name: 'Menu i foldery' }).click()
    await expect(drawer).toBeVisible()
    await page.goBack()
    await expect(drawer).toHaveCount(0)
  })

  test('wyszukiwanie z paska rozwijanego', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: 'Szukaj', exact: true }).click()
    const box = page.getByRole('searchbox', { name: 'Szukaj w poczcie' })
    await expect(box).toBeVisible()
    await box.fill('umowa'); await box.press('Enter')
    await expect(page.locator('.dm-lhead h3').first()).toContainText('Wyniki')
    await expect(rows(page).first()).toBeVisible()
  })

  test('wiadomość na całym ekranie, „Wróć” i systemowy przycisk wstecz', async ({ page }) => {
    await openApp(page)
    await rows(page).nth(2).tap()
    await expect(page.locator('.dm-rhd h2')).toBeVisible()
    const rw = await page.locator('.dm-readerwrap').boundingBox()
    expect(rw.width).toBeGreaterThanOrEqual(page.viewportSize().width - 1)
    await page.getByRole('button', { name: 'Wróć do listy' }).click()
    await expect(page.locator('.dm-rhd h2')).toHaveCount(0)
    await rows(page).nth(3).tap()
    await expect(page.locator('.dm-rhd h2')).toBeVisible()
    await page.goBack()
    await expect(page.locator('.dm-rhd h2')).toHaveCount(0)
    await expect(rows(page).first()).toBeVisible()
  })

  test('treść wiadomości jest w ramce o wysokości treści (przewijanie jednym ruchem)', async ({ page }) => {
    await openApp(page)
    await rows(page).nth(2).tap()
    await expect(page.locator('.dm-rhd h2')).toBeVisible()
    await page.waitForTimeout(600)
    const h = await page.locator('.dm-rbd iframe').evaluate(el => el.getBoundingClientRect().height)
    expect(h).toBeGreaterThan(300)
    const noInner = await page.locator('.dm-rbd iframe').evaluate(el => el.contentDocument.documentElement.scrollHeight <= el.clientHeight + 2)
    expect(noInner).toBe(true)
  })

  test('długie przytrzymanie zaznacza, stuknięcie przełącza, pasek zbiorczy i ✕', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'zdarzenia dotyku przez CDP istnieją tylko w Chromium')
    await openApp(page)
    const t = await touch(page)
    const r = await center(rows(page).nth(3))
    await t.longPress(r.x, r.y)
    await expect(page.locator('.dm-row.sel')).toHaveCount(1)
    await expect(page.locator('.dm-bulk')).toBeVisible()
    await rows(page).nth(5).tap()
    await expect(page.locator('.dm-row.sel')).toHaveCount(2)
    await rows(page).nth(5).tap()
    await expect(page.locator('.dm-row.sel')).toHaveCount(1)
    await page.getByRole('button', { name: 'Zdejmij zaznaczenie' }).tap()
    await expect(page.locator('.dm-row.sel')).toHaveCount(0)
    await expect(page.locator('.dm-fab')).toBeVisible()
  })

  test('stuknięcie w awatar zaznacza wiadomość', async ({ page }) => {
    await openApp(page)
    await rows(page).nth(1).locator('.dm-rav2').tap()
    await expect(page.locator('.dm-row.sel')).toHaveCount(1)
    await expect(page.locator('.dm-rhd h2')).toHaveCount(0)
  })

  test('przesunięcie w lewo usuwa wiadomość, w prawo zmienia stan przeczytania', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'zdarzenia dotyku przez CDP istnieją tylko w Chromium')
    await openApp(page)
    const t = await touch(page)
    const before = await rows(page).count()
    const r = await center(rows(page).nth(2))
    await t.swipe(r.b.x + r.b.width - 70, r.y, r.b.x + 30)
    await expect(rows(page)).toHaveCount(before - 1)
    const tr = await (await page.request.get('/api/mail/a1/messages?folder=Trash&limit=1')).json()
    expect(tr.total).toBe(6)
    const row = rows(page).nth(1)
    const was = (await row.getAttribute('class')).includes('unseen')
    const r2 = await center(row)
    await t.swipe(r2.b.x + 30, r2.y, r2.b.x + r2.b.width - 30)
    await expect.poll(async () => ((await row.getAttribute('class')) || '').includes('unseen')).toBe(!was)
  })

  test('przeciągnięcie listy w dół od góry odświeża skrzynkę', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'zdarzenia dotyku przez CDP istnieją tylko w Chromium')
    await openApp(page)
    const t = await touch(page)
    const n0 = (await state(page)).log.filter(l => l.startsWith('messages a1 INBOX')).length
    const b = await page.locator('.dm-scroll').boundingBox()
    await t.drag(b.x + b.width / 2, b.y + 20, b.y + 220)
    await expect.poll(async () => (await state(page)).log.filter(l => l.startsWith('messages a1 INBOX')).length).toBeGreaterThan(n0)
  })

  test('FAB otwiera pisanie na całym ekranie; wstecz zapisuje roboczą i zamyka', async ({ page }) => {
    await openApp(page)
    await page.locator('.dm-fab').tap()
    const dlg = page.getByRole('dialog', { name: 'Nowa wiadomość' })
    await expect(dlg).toBeVisible()
    const b = await dlg.boundingBox()
    expect(b.width).toBeGreaterThanOrEqual(page.viewportSize().width - 1)
    await page.locator('#dm-to').fill('ola@firma.pl'); await page.locator('#dm-to').press('Enter')
    await page.locator('#dm-subj').fill('Z telefonu')
    await page.goBack()
    await expect(dlg).toHaveCount(0)
    await expect.poll(async () => (await state(page)).drafts.length).toBe(1)
  })

  test('ustawienia na całym ekranie z poziomą nawigacją', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: 'Menu i foldery' }).click()
    await page.getByRole('dialog', { name: 'Menu i foldery' }).getByRole('button', { name: 'Ustawienia' }).click()
    const dlg = page.getByRole('dialog', { name: 'Ustawienia Danaco Mail' })
    await expect(dlg).toBeVisible()
    const b = await dlg.boundingBox()
    expect(b.width).toBeGreaterThanOrEqual(page.viewportSize().width - 1)
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(over).toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: 'Ogólne' }).click()
    await page.getByRole('tab', { name: 'Powiadomienia' }).click()
    await expect(page.getByRole('switch', { name: 'Powiadomienia o nowej poczcie' })).toBeVisible()
  })
})
