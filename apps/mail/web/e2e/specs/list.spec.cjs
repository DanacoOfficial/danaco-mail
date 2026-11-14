const { test } = require('@playwright/test')
const { openApp, state, rows, expect } = require('./helpers.cjs')

const at = { x: 190, y: 22 }
const sel = page => page.locator('.dm-row.sel')

test.describe('lista i zaznaczanie @desktop', () => {
  test('lista ładuje się, tytuł karty ma licznik, brak błędów w konsoli', async ({ page }) => {
    const errors = await openApp(page)
    expect(await rows(page).count()).toBeGreaterThan(100)
    await expect(page.locator('.dm-lhead h3').first()).toHaveText('Odebrane')
    await expect.poll(() => page.title()).toMatch(/^\(\d+\) Danaco Mail$/)
    expect(errors).toEqual([])
  })

  test('kliknięcie otwiera wiadomość i oznacza ją jako przeczytaną', async ({ page }) => {
    await openApp(page)
    const unseen = page.locator('.dm-row.unseen').first()
    const uid = await unseen.getAttribute('data-uid')
    await unseen.click({ position: at })
    await expect(page.locator('.dm-rhd h2')).toBeVisible()
    await expect(page.locator(`.dm-row[data-uid="${uid}"]`)).not.toHaveClass(/unseen/)
    await expect(page.locator(`.dm-row[data-uid="${uid}"]`)).toHaveClass(/active/)
  })

  test('Ctrl+klik i Shift+klik tworzą zakres i dobierają pozycje', async ({ page }) => {
    await openApp(page)
    await rows(page).nth(1).click({ position: at })
    await rows(page).nth(5).click({ position: at, modifiers: ['Shift'] })
    await expect(sel(page)).toHaveCount(5)
    await rows(page).nth(8).click({ position: at, modifiers: ['Control'] })
    await expect(sel(page)).toHaveCount(6)
    await rows(page).nth(3).click({ position: at, modifiers: ['Shift'] })   // zakres od ostatnio klikniętego (8) do 3, plus wcześniejsze
    await expect(sel(page)).toHaveCount(8)
    await expect(page.locator('.dm-bulk .n')).toContainText('zazn.')
  })

  test('„zaznacz wszystko”: pole w nagłówku i Ctrl+A', async ({ page }) => {
    await openApp(page)
    const total = await rows(page).count()
    const box = page.getByRole('checkbox', { name: 'Zaznacz wszystkie wiadomości' })
    await box.click()
    await expect(sel(page)).toHaveCount(total)
    await expect(box).toHaveAttribute('aria-checked', 'true')
    await box.click()
    await expect(sel(page)).toHaveCount(0)
    await rows(page).nth(2).click({ position: at })
    await page.keyboard.press('Control+a')
    await expect(sel(page)).toHaveCount(total)
    await page.keyboard.press('Escape')
    await expect(sel(page)).toHaveCount(0)
  })

  test('klawiatura: strzałki otwierają, Shift+strzałki rozszerzają, Spacja przełącza', async ({ page }) => {
    await openApp(page)
    await rows(page).nth(0).click({ position: at })
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown')
    await expect(rows(page).nth(2)).toHaveClass(/active/)
    await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('Shift+ArrowDown')
    await expect(sel(page)).toHaveCount(3)
    await page.keyboard.press('Space')
    await expect(sel(page)).toHaveCount(2)
    await page.keyboard.press('Escape')
    await expect(sel(page)).toHaveCount(0)
  })

  test('zaznaczanie prostokątem zaznacza pozycje pod kursorem', async ({ page }) => {
    await openApp(page)
    const r0 = await rows(page).nth(1).boundingBox()
    await page.mouse.move(r0.x + 190, r0.y + 30)
    await page.mouse.down()
    await page.mouse.move(r0.x + 200, r0.y + 120, { steps: 6 })
    await page.mouse.move(r0.x + 210, r0.y + 230, { steps: 6 })
    await page.mouse.up()
    expect(await sel(page).count()).toBeGreaterThanOrEqual(3)
  })

  test('usuwanie zaznaczonych pyta o zgodę i przenosi do kosza', async ({ page }) => {
    await openApp(page)
    const before = await rows(page).count()
    await rows(page).nth(1).click({ position: at, modifiers: ['Control'] })
    await rows(page).nth(2).click({ position: at, modifiers: ['Control'] })
    await rows(page).nth(3).click({ position: at, modifiers: ['Control'] })
    await page.locator('.dm-bulk').getByRole('button', { name: 'Usuń zaznaczone' }).click()
    await expect(page.getByRole('alertdialog')).toContainText('Przenieść 3 wiadomości do kosza?')
    await page.getByRole('button', { name: 'Anuluj' }).click()
    await expect(sel(page)).toHaveCount(3)
    await page.locator('.dm-bulk').getByRole('button', { name: 'Usuń zaznaczone' }).click()
    await page.getByRole('button', { name: 'Przenieś do kosza' }).click()
    await expect(rows(page)).toHaveCount(before - 3)
    const r = await (await page.request.get('/api/mail/a1/messages?folder=Trash&limit=1')).json()
    expect(r.total).toBe(8)
  })

  test('menu kontekstowe: pojedynczy wiersz i całe zaznaczenie', async ({ page }) => {
    await openApp(page)
    await rows(page).nth(4).click({ button: 'right', position: at })
    await expect(page.getByRole('menu')).toBeVisible()
    await page.getByRole('menuitem', { name: /Oflaguj|Usuń flagę/ }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await rows(page).nth(1).click({ position: at, modifiers: ['Control'] })
    await rows(page).nth(2).click({ position: at, modifiers: ['Control'] })
    await rows(page).nth(2).click({ button: 'right', position: at })
    await expect(page.getByRole('menuitem', { name: /Archiwizuj \(2\)/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toHaveCount(0)
  })

  test('przeciągnięcie zaznaczonych wiadomości na folder przenosi je wszystkie', async ({ page }) => {
    await openApp(page)
    const before = await rows(page).count()
    await rows(page).nth(1).click({ position: at, modifiers: ['Control'] })
    await rows(page).nth(2).click({ position: at, modifiers: ['Control'] })
    await rows(page).nth(1).dragTo(page.locator('.dm-fpane .dm-fl.sub', { hasText: 'Archiwum' }).first(), { sourcePosition: at })
    await expect(rows(page)).toHaveCount(before - 2)
    const r = await (await page.request.get('/api/mail/a1/messages?folder=Archive&limit=1')).json()
    expect(r.total).toBe(14)
  })

  test('starsze wiadomości doczytują się przy przewijaniu, porcje nie przekraczają 200', async ({ page }) => {
    await openApp(page)
    const lb = page.locator('.dm-scroll')
    for (let i = 0; i < 4; i++) { await lb.evaluate(el => { el.scrollTop = el.scrollHeight }); await page.waitForTimeout(500) }
    expect(await rows(page).count()).toBeGreaterThan(150)
    const log = (await state(page)).log.filter(l => l.startsWith('messages a1 INBOX'))
    expect(log.every(l => Number(/limit=(\d+)/.exec(l)[1]) <= 200)).toBe(true)
    expect(log.some(l => /offset=150/.test(l))).toBe(true)
  })

  test('ciche odświeżanie zostawia przewinięcie i zaznaczenie', async ({ page }) => {
    await openApp(page)
    const lb = page.locator('.dm-scroll')
    await lb.evaluate(el => { el.scrollTop = 1500 })
    await page.waitForTimeout(400)
    await page.locator('.dm-row').nth(30).click({ position: at, modifiers: ['Control'] })
    await page.waitForTimeout(300)
    const top = await lb.evaluate(el => el.scrollTop)   // po kliknięciu: kliknięcie może dosunąć wiersz do widoku
    await page.getByRole('button', { name: 'Odśwież listę' }).click()
    await page.waitForTimeout(800)
    expect(Math.abs((await lb.evaluate(el => el.scrollTop)) - top)).toBeLessThan(80)
    await expect(sel(page)).toHaveCount(1)
  })

  test('widok wątków grupuje wiadomości', async ({ page }) => {
    await openApp(page)
    await page.locator('.dm-pill').getByRole('button', { name: 'Wątki' }).click()
    await expect(page.locator('.dm-thr', { hasText: '4' }).first()).toBeVisible()
    await page.locator('.dm-pill').getByRole('button', { name: 'Płasko' }).click()
    await expect(rows(page).first()).toBeVisible()
  })

  test('wyszukiwanie i wyczyszczenie', async ({ page }) => {
    await openApp(page)
    const box = page.getByRole('searchbox', { name: 'Szukaj w poczcie' })
    await box.fill('faktura'); await box.press('Enter')
    await expect(page.locator('.dm-lhead h3').first()).toContainText('Wyniki')
    await expect(rows(page).first()).toBeVisible()
    await page.getByRole('button', { name: 'Wyczyść wyszukiwanie' }).click()
    await expect(page.locator('.dm-lhead h3').first()).toHaveText('Odebrane')
    await box.fill('abc'); await box.fill('')
    await expect(page.locator('.dm-lhead h3').first()).toHaveText('Odebrane')
  })

  test('filtr „Nieprzeczytane” zostawia tylko nieprzeczytane', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: 'Filtruj listę' }).click()
    await page.getByRole('menuitem', { name: 'Nieprzeczytane' }).click()
    const n = await rows(page).count()
    expect(await page.locator('.dm-row.unseen').count()).toBe(n)
  })
})

test.describe('cofanie przeniesienia @desktop', () => {
  test('po usunięciu wiadomości przycisk „Cofnij” przywraca ją z kosza', async ({ page }) => {
    await openApp(page)
    const before = await rows(page).count()
    await rows(page).nth(3).click({ position: at })
    await page.keyboard.press('Delete')
    await expect(page.locator('.dm-toast')).toContainText('Przeniesiono do kosza')
    await expect(rows(page)).toHaveCount(before - 1)
    await page.locator('.dm-toast .act').click()
    await expect(page.locator('.dm-toast')).toContainText('Przywrócono')
    await expect(rows(page)).toHaveCount(before)
    const r = await (await page.request.get('/api/mail/a1/messages?folder=Trash&limit=1')).json()
    expect(r.total).toBe(5)
  })

  test('po archiwizacji kilku wiadomości można je cofnąć', async ({ page }) => {
    await openApp(page)
    const before = await rows(page).count()
    await rows(page).nth(1).click({ position: at, modifiers: ['Control'] })
    await rows(page).nth(2).click({ position: at, modifiers: ['Control'] })
    await page.locator('.dm-bulk').getByRole('button', { name: 'Archiwizuj' }).click()
    await expect(rows(page)).toHaveCount(before - 2)
    await page.locator('.dm-toast .act').click()
    await expect(rows(page)).toHaveCount(before)
  })
})
