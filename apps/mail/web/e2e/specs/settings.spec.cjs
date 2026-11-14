const { test } = require('@playwright/test')
const { openApp, isMobile, state, rows, expect } = require('./helpers.cjs')

async function openSettings(page) {
  if (isMobile(page)) {
    await page.getByRole('button', { name: 'Menu i foldery' }).click()
    await page.getByRole('dialog', { name: 'Menu i foldery' }).getByRole('button', { name: 'Ustawienia' }).click()
  } else await page.getByRole('button', { name: 'Ustawienia', exact: true }).first().click()
  await expect(page.getByRole('dialog', { name: 'Ustawienia Danaco Mail' })).toBeVisible()
}
const dlg = page => page.getByRole('dialog', { name: 'Ustawienia Danaco Mail' })
async function go(page, section, tab) {
  await dlg(page).getByRole('button', { name: section, exact: true }).click()
  if (tab) await dlg(page).getByRole('tab', { name: tab, exact: true }).click()
}
const prefs = async page => (await state(page)).prefs

test.describe('ustawienia', () => {
  test('wszystkie sekcje i podsekcje otwierają się bez błędów', async ({ page }) => {
    const errors = await openApp(page)
    await openSettings(page)
    const sections = await dlg(page).locator('.dm-set-nav button').allInnerTexts()
    expect(sections.length).toBeGreaterThanOrEqual(6)
    let n = 0
    for (const s of sections) {
      await dlg(page).locator('.dm-set-nav button', { hasText: s.trim() }).click()
      const tabs = dlg(page).locator('.dm-set-sub [role=tab]')
      const cnt = await tabs.count()
      for (let i = 0; i < cnt; i++) { await tabs.nth(i).click(); await expect(dlg(page).locator('.dm-set-cont h2')).toBeVisible(); n++ }
    }
    expect(n).toBeGreaterThan(18)
    expect(errors).toEqual([])
  })

  test('przełącznik zapisuje się na serwerze i pokazuje stan zapisu', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await go(page, 'Ogólne', 'Powiadomienia')
    await dlg(page).getByRole('switch', { name: 'Powiadomienia o nowej poczcie' }).click()
    await expect(dlg(page).getByRole('status')).toHaveText('✓ Zapisano')
    await expect.poll(async () => (await prefs(page)).notify?.mail).toBe(false)
    expect((await prefs(page)).signatures).toHaveLength(2)   // reszta ustawień nietknięta
  })

  test('zmiana zapisuje się także przy odświeżeniu karty tuż po kliknięciu', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await go(page, 'Ogólne', 'Powiadomienia')
    await dlg(page).getByRole('switch', { name: 'Powiadomienia o nowej poczcie' }).click()
    await expect(dlg(page).getByRole('status')).not.toHaveText('✓ Zapisano')   // do czasu zapisu wskaźnik nie pokazuje „Zapisano”
    await page.reload()                                                          // zapis czeka w liczniku 350 ms — musi wyjść przy opuszczaniu strony
    await expect.poll(async () => (await prefs(page)).notify?.mail).toBe(false)
  })

  test('gęstość listy, motyw, wysoki kontrast i skala działają od razu', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await go(page, 'Poczta', 'Układ')
    await dlg(page).getByRole('combobox', { name: 'Gęstość listy' }).selectOption('compact')
    await expect(page.locator('.dm')).toHaveAttribute('data-density', 'compact')
    await go(page, 'Ogólne', 'Ułatwienia dostępu')
    await dlg(page).getByRole('switch', { name: 'Wysoki kontrast' }).click()
    await expect(page.locator('.dm')).toHaveAttribute('data-contrast', 'high')
    await dlg(page).getByRole('combobox', { name: 'Skala interfejsu' }).selectOption('125')
    await expect(page.locator('.dm')).toHaveCSS('zoom', '1.25')
    await go(page, 'Ogólne', 'Wygląd')
    await dlg(page).getByRole('button', { name: 'Ciemny' }).click()
    await expect(page.locator('.dm')).toHaveAttribute('data-theme', 'dark')
  })

  test('format daty z ustawień jest stosowany na liście', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await go(page, 'Ogólne', 'Data i godzina')
    await dlg(page).getByRole('combobox', { name: 'Format daty' }).selectOption('ymd')
    await dlg(page).getByRole('button', { name: 'Zamknij ustawienia' }).click()
    const dt = page.locator('.dm-row .dt').nth(60)
    await dt.scrollIntoViewIfNeeded()
    const txt = (await dt.textContent()) || ''
    expect(txt).toMatch(/^(\d{2}-\d{2}|\d{2}:\d{2}|\d{4}-\d{2}-\d{2})$/)
  })

  test('panel czytania „Na dole” ustawia widok pionowo @desktop', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await go(page, 'Poczta', 'Układ')
    await dlg(page).getByRole('combobox', { name: 'Panel czytania' }).selectOption('bottom')
    await dlg(page).getByRole('button', { name: 'Zamknij ustawienia' }).click()
    const l = await page.locator('.dm-list').boundingBox(), r = await page.locator('.dm-readerwrap').boundingBox()
    expect(r.y).toBeGreaterThan(l.y + l.height - 2)
  })

  test('panel czytania „Ukryty” otwiera wiadomość na całym ekranie z przyciskiem Wróć @desktop', async ({ page }) => {
    await openApp(page, { mail: { readingPane: 'off' } })
    await rows(page).nth(2).click({ position: { x: 190, y: 22 } })
    const rw = await page.locator('.dm-readerwrap').boundingBox()
    expect(rw.width).toBeGreaterThan(page.viewportSize().width - 4)
    await page.getByRole('button', { name: 'Wróć do listy' }).click()
    await expect(page.locator('.dm-rhd h2')).toHaveCount(0)
  })

  test('zapis przed wczytaniem ustawień nie nadpisuje ich pustym obiektem', async ({ page }) => {
    await page.request.get('/__init')
    await page.route('**/api/mail/prefs', async route => { if (route.request().method() === 'GET') await new Promise(r => setTimeout(r, 1800)); await route.continue() })
    await page.goto('/')
    await page.waitForSelector('.dm-row')
    await openSettings(page)
    await go(page, 'Konta', 'Synchronizacja')
    await dlg(page).getByRole('combobox', { name: 'Częstotliwość pobierania poczty' }).selectOption('10')
    await expect(page.locator('.dm-toast')).toContainText('jeszcze się wczytują')
    await page.waitForTimeout(2500)
    expect((await prefs(page)).signatures).toHaveLength(2)
    expect((await state(page)).log.filter(l => l === 'PUT prefs')).toHaveLength(0)
  })

  test('błąd zapisu ustawień jest zgłoszony, kolejny zapis działa', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await go(page, 'Ogólne', 'Dźwięki')
    await page.request.post('/__fail', { data: { path: '/api/mail/prefs' } })
    await dlg(page).getByRole('switch', { name: 'Dźwięki w aplikacji' }).click()
    await expect(dlg(page).getByRole('status')).toHaveText('⚠ Błąd zapisu')
    await dlg(page).getByRole('switch', { name: 'Dźwięk nowej poczty' }).click()
    await expect(dlg(page).getByRole('status')).toHaveText('✓ Zapisano')
    await expect.poll(async () => (await prefs(page)).sound?.newMail).toBe(true)
  })

  test('podpis: edycja i zapis', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await go(page, 'Konta', 'Podpisy')
    await dlg(page).getByRole('button', { name: 'Edytuj' }).first().click()
    const ed = dlg(page).getByRole('textbox', { name: 'Treść podpisu' })
    await ed.click(); await page.keyboard.press('Control+End'); await page.keyboard.type(' — dopisek')
    await dlg(page).getByRole('button', { name: 'Zapisz podpis' }).click()
    await expect.poll(async () => JSON.stringify((await prefs(page)).signatures)).toContain('dopisek')
  })

  test('reguła: dodanie i usunięcie', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await go(page, 'Poczta', 'Reguły i filtry')
    await dlg(page).getByRole('button', { name: 'Nowa reguła' }).click()
    await page.getByLabel('Nazwa', { exact: true }).fill('Faktury')
    await page.getByLabel('zawiera').fill('faktura')
    await page.getByLabel('Folder', { exact: true }).selectOption('Archive')
    await page.getByRole('button', { name: 'Zapisz', exact: true }).click()
    await expect.poll(async () => ((await prefs(page)).rules || []).length).toBe(1)
    await dlg(page).getByRole('button', { name: 'Usuń' }).click()
    await expect.poll(async () => ((await prefs(page)).rules || []).length).toBe(0)
  })

  test('Esc zamyka ustawienia', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await page.keyboard.press('Escape')
    await expect(dlg(page)).toHaveCount(0)
  })
})

test.describe('ustawienia serwerowe', () => {
  test('odpowiedź automatyczna zapisuje się na serwerze', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await go(page, 'Poczta', 'Odpowiedź automatyczna')
    await dlg(page).getByRole('switch', { name: 'Odpowiedź automatyczna' }).click()
    await dlg(page).getByRole('button', { name: 'Zapisz na serwerze' }).click()
    await expect(page.locator('.dm-toast')).toContainText('Podaj treść')
    await dlg(page).getByLabel('Temat odpowiedzi').fill('Poza biurem')
    await dlg(page).getByLabel('Treść odpowiedzi').fill('Wracam w poniedziałek.')
    await dlg(page).getByLabel('Odpowiadaj tej samej osobie co (dni)').fill('3')
    await dlg(page).getByRole('button', { name: 'Zapisz na serwerze' }).click()
    await expect.poll(async () => (await state(page)).sieve.vacation?.enabled).toBe(true)
    const v = (await state(page)).sieve.vacation
    expect(v).toMatchObject({ subject: 'Poza biurem', body: 'Wracam w poniedziałek.', days: 3 })
    expect((await state(page)).sieve.enabled).toBe(true)   // serwer wykonuje tylko aktywny skrypt Sieve
    // wyłączenie odpowiedzi dezaktywuje skrypt, gdy nie ma reguł ani przekazywania
    await dlg(page).getByRole('switch', { name: 'Odpowiedź automatyczna' }).click()
    await dlg(page).getByRole('button', { name: 'Zapisz na serwerze' }).click()
    await expect.poll(async () => (await state(page)).sieve.vacation?.enabled).toBe(false)
    expect((await state(page)).sieve.enabled).toBe(false)
  })

  test('przekazywanie: walidacja adresu i zapis', async ({ page }) => {
    await openApp(page)
    await openSettings(page)
    await go(page, 'Poczta', 'Przekazywanie')
    await dlg(page).getByRole('switch', { name: 'Przekazywanie poczty' }).click()
    await dlg(page).getByLabel('Przekazuj na adres').fill('zly-adres')
    await dlg(page).getByRole('button', { name: 'Zapisz na serwerze' }).click()
    await expect(page.locator('.dm-toast')).toContainText('poprawny adres')
    await dlg(page).getByLabel('Przekazuj na adres').fill('szef@firma.pl')
    await dlg(page).getByRole('button', { name: 'Zapisz na serwerze' }).click()
    await expect.poll(async () => (await state(page)).sieve.forward?.address).toBe('szef@firma.pl')
    expect((await state(page)).sieve.enabled).toBe(true)   // serwer wykonuje tylko aktywny skrypt Sieve
  })
})
