const { test } = require('@playwright/test')
const { openApp, isMobile, state, rows, expect } = require('./helpers.cjs')

async function startCompose(page) {
  if (isMobile(page)) await page.locator('.dm-fab').click()
  else await page.getByRole('button', { name: 'Nowa wiadomość' }).first().click()
  await expect(page.getByRole('dialog', { name: 'Nowa wiadomość' })).toBeVisible()
}
const to = page => page.locator('#dm-to')
const body = page => page.getByRole('textbox', { name: 'Treść wiadomości' })
async function fillBasic(page, addr = 'ola@firma.pl', subject = 'Temat próby', text = 'Treść próby') {
  await to(page).fill(addr); await to(page).press('Enter')
  await page.locator('#dm-subj').fill(subject)
  await body(page).click(); await page.keyboard.type(text)
}
const send = page => page.getByRole('button', { name: 'Wyślij', exact: true }).last()

test.describe('pisanie i wysyłanie', () => {
  test('wysyła wiadomość z podpisem i zamyka okno', async ({ page }) => {
    await openApp(page, { compose: { undoSend: 0 } })
    await startCompose(page)
    await fillBasic(page)
    await send(page).click()
    await expect(page.getByRole('dialog', { name: 'Nowa wiadomość' })).toHaveCount(0)
    await expect(page.locator('.dm-toast')).toContainText('Wiadomość wysłana')
    const s = await state(page)
    expect(s.outbox).toHaveLength(1)
    expect(s.outbox[0]).toMatchObject({ aid: 'a1', to: ['ola@firma.pl'], subject: 'Temat próby' })
    expect(s.outbox[0].html).toContain('Treść próby')
    expect(s.outbox[0].html).toContain('Jan Tester')
    expect(s.outbox[0].html).not.toContain('data-dm-sig')
  })

  test('adresaci: „Imię <adres>”, średnik, duplikaty i usuwanie klawiszem Backspace', async ({ page }) => {
    await openApp(page)
    await startCompose(page)
    await to(page).fill('Jan Kowalski <jan@x.pl>, ola@y.pl; JAN@x.pl,')
    await expect(page.locator('.dm-addrchip')).toHaveCount(2)
    await expect(page.locator('.dm-addrchip').first()).toContainText('jan@x.pl')
    await to(page).press('Backspace')
    await expect(page.locator('.dm-addrchip')).toHaveCount(1)
  })

  test('podpowiedzi adresów z książki kontaktów', async ({ page }) => {
    await openApp(page)
    await startCompose(page)
    await to(page).fill('ada')
    await expect(page.getByRole('option', { name: /Adam Nowicki/ })).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(page.locator('.dm-addrchip')).toContainText('adam@nowicki.pl')
  })

  test('nieprawidłowy adres i brak odbiorcy blokują wysyłkę z komunikatem', async ({ page }) => {
    await openApp(page, { compose: { undoSend: 0 } })
    await startCompose(page)
    await send(page).click()
    await expect(page.getByRole('alert')).toContainText('co najmniej jednego odbiorcę')
    await to(page).fill('bzdura'); await to(page).press('Enter')
    await expect(page.locator('.dm-addrchip.bad')).toHaveCount(1)
    await send(page).click()
    await expect(page.getByRole('alert')).toContainText('nieprawidłowy adres: bzdura')
    expect((await state(page)).outbox).toHaveLength(0)
  })

  test('brak tematu: pytanie, odmowa nie wysyła, zgoda wysyła', async ({ page }) => {
    await openApp(page, { compose: { undoSend: 0 } })
    await startCompose(page)
    await fillBasic(page, 'ola@firma.pl', '', 'Treść')
    await send(page).click()
    await expect(page.getByRole('alertdialog')).toContainText('nie ma tematu')
    await page.getByRole('button', { name: 'Anuluj' }).click()
    expect((await state(page)).outbox).toHaveLength(0)
    await send(page).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Wyślij' }).click()
    await expect.poll(async () => (await state(page)).outbox.length).toBe(1)
  })

  test('ostrzeżenie o brakującym załączniku', async ({ page }) => {
    await openApp(page, { compose: { undoSend: 0 } })
    await startCompose(page)
    await fillBasic(page, 'ola@firma.pl', 'Umowa', 'W załączniku przesyłam umowę.')
    await send(page).click()
    await expect(page.getByRole('alertdialog')).toContainText('załączniku')
    await page.getByRole('button', { name: 'Anuluj' }).click()
    expect((await state(page)).outbox).toHaveLength(0)
  })

  test('cofnięcie wysyłki w trakcie odliczania', async ({ page }) => {
    await openApp(page, { compose: { undoSend: 3 } })
    await startCompose(page)
    await fillBasic(page)
    await send(page).click()
    await expect(page.getByRole('status').filter({ hasText: 'Wysyłanie za' })).toBeVisible()
    await page.locator('.err.pend').getByRole('button', { name: 'Cofnij' }).click()
    await page.waitForTimeout(3500)
    expect((await state(page)).outbox).toHaveLength(0)
    await expect(page.getByRole('dialog', { name: 'Nowa wiadomość' })).toBeVisible()
  })

  test('zamknięcie z treścią pyta; kliknięcie w tło nie zamyka okna', async ({ page }) => {
    await openApp(page)
    await startCompose(page)
    await fillBasic(page)
    await page.mouse.click(3, 3)
    await expect(page.getByRole('dialog', { name: 'Nowa wiadomość' })).toBeVisible()
    await page.getByRole('button', { name: 'Zamknij okno wiadomości' }).click()
    await expect(page.getByRole('alertdialog')).toContainText('Niezapisana treść przepadnie')
    await page.getByRole('button', { name: 'Anuluj' }).click()
    await body(page).click(); await page.keyboard.press('Escape')
    await expect(page.getByRole('alertdialog')).toBeVisible()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Zamknij' }).click()
    await expect(page.getByRole('dialog', { name: 'Nowa wiadomość' })).toHaveCount(0)
  })

  test('Ctrl+Enter wysyła, Ctrl+S zapisuje roboczą @desktop', async ({ page }) => {
    await openApp(page, { compose: { undoSend: 0 } })
    await startCompose(page)
    await fillBasic(page)
    await page.keyboard.press('Control+s')
    await expect.poll(async () => (await state(page)).drafts.length).toBe(1)
    await expect(page.getByText('Zapisano w Roboczych.')).toBeVisible()   // koniec zapisu — dopiero wtedy wysyłka
    await page.keyboard.press('Control+Enter')
    await expect.poll(async () => (await state(page)).outbox.length).toBe(1)
  })

  test('zmiana konta „Od” podmienia podpis', async ({ page }) => {
    await openApp(page)
    await startCompose(page)
    await expect(body(page)).toContainText('Jan Tester')
    await page.locator('#dm-from').selectOption('a2')
    await expect(body(page)).toContainText('Biuro Danaco')
    await expect(body(page)).not.toContainText('Jan Tester')
  })

  test('autozapis roboczej tylko po zmianie treści', async ({ page }) => {
    await page.clock.install()
    await openApp(page)
    await startCompose(page)
    await fillBasic(page)
    await page.clock.runFor(31000)
    await expect.poll(async () => (await state(page)).drafts.length).toBe(1)
    await page.clock.runFor(31000)
    await page.waitForTimeout(300)
    expect((await state(page)).drafts).toHaveLength(1)
    await body(page).click(); await page.keyboard.type(' dopisek')
    await page.clock.runFor(31000)
    await expect.poll(async () => (await state(page)).drafts.length).toBe(2)
  })

  test('załączniki: dodanie, wysyłka i limit rozmiaru', async ({ page }) => {
    await openApp(page, { compose: { undoSend: 0 } })
    await startCompose(page)
    await fillBasic(page)
    await page.getByLabel('Dodaj załącznik').setInputFiles({ name: 'umowa.txt', mimeType: 'text/plain', buffer: Buffer.from('Treść umowy') })
    await expect(page.locator('.dm-chip')).toContainText('umowa.txt')
    await page.getByLabel('Dodaj załącznik').setInputFiles({ name: 'duzy.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(19 * 1024 * 1024) })
    await expect(page.getByRole('alert')).toContainText('przekracza limit')
    await expect(page.locator('.dm-chip')).toHaveCount(1)
    await send(page).click()
    await expect.poll(async () => (await state(page)).outbox.length).toBe(1)
    const s = await state(page)
    expect(s.outbox[0].attachments).toHaveLength(1)
    expect(Buffer.from(s.outbox[0].attachments[0].contentBase64, 'base64').toString()).toBe('Treść umowy')
  })

  test('upuszczenie pliku na okno dodaje załącznik @desktop', async ({ page }) => {
    await openApp(page)
    await startCompose(page)
    await page.evaluate(() => {
      const dt = new DataTransfer(); dt.items.add(new File(['abc'], 'upuszczony.txt', { type: 'text/plain' }))
      document.querySelector('.dm-cmp').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    })
    await expect(page.locator('.dm-chip')).toContainText('upuszczony.txt')
  })

  test('odpowiedź i przekazanie przygotowują adresata, temat i cytat', async ({ page }) => {
    await openApp(page)
    await rows(page).first().click({ position: { x: 190, y: 22 } })
    await expect(page.locator('.dm-rhd h2')).toBeVisible()
    await page.locator('.dm-rreply').getByRole('button', { name: 'Odpowiedz', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Odpowiedź' })).toBeVisible()
    await expect(page.locator('#dm-subj')).toHaveValue(/^Re: /)
    await expect(page.locator('.dm-addrchip')).toHaveCount(1)
    await expect(body(page)).toContainText('napisał(a)')
    await page.getByRole('button', { name: 'Zamknij okno wiadomości' }).click()   // bez zmian treści zamyka się bez pytania
    await expect(page.getByRole('dialog', { name: 'Odpowiedź' })).toHaveCount(0)
    await page.getByRole('button', { name: /Prześlij/ }).first().click()
    await expect(page.getByRole('dialog', { name: 'Przekazywanie wiadomości' })).toBeVisible()
    await expect(page.locator('#dm-subj')).toHaveValue(/^Fwd: /)
  })

  test('planowanie wysyłki', async ({ page }) => {
    await openApp(page)
    await startCompose(page)
    await fillBasic(page)
    await page.getByRole('button', { name: /Wyślij później/ }).click()
    const d = new Date(Date.now() + 3600e3 * 24); const pad = n => String(n).padStart(2, '0')
    await page.getByLabel('Termin wysyłki').fill(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`)
    await page.getByRole('button', { name: 'Zaplanuj' }).click()
    await expect(page.locator('.dm-toast')).toContainText('Zaplanowano wysyłkę')
    expect((await state(page)).log).toContain('schedule')
  })

  test('błąd serwera przy wysyłce jest pokazany czytelnie, a treść zostaje', async ({ page }) => {
    await openApp(page, { compose: { undoSend: 0 } })
    await startCompose(page)
    await fillBasic(page)
    await page.request.post('/__fail', { data: { path: '/api/mail/a1/send' } })
    await send(page).click()
    await expect(page.getByRole('alert')).toContainText('Nie udało się wysłać: Błąd testowy serwera')
    await expect(body(page)).toContainText('Treść próby')
  })
})

test.describe('komunikaty błędów serwera poczty', () => {
  test('kod rate_limited jest opisany po polsku', async ({ page }) => {
    await openApp(page, { compose: { undoSend: 0 } })
    await startCompose(page)
    await fillBasic(page)
    await page.request.post('/__fail', { data: { path: '/api/mail/a1/send', code: 'rate_limited' } })
    await send(page).click()
    await expect(page.getByRole('alert')).toContainText('ogranicza liczbę wiadomości')
  })
})
