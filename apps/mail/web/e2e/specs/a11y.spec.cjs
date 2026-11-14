const { test } = require('@playwright/test')
const fs = require('fs')
const { openApp, isMobile, rows, expect } = require('./helpers.cjs')

const AXE = fs.readFileSync(process.env.AXE_PATH || require.resolve('axe-core/axe.min.js'), 'utf8')   // AXE_PATH wskazuje axe.min.js, gdy axe-core nie jest zainstalowany lokalnie
async function violations(page, include) {
  await page.addScriptTag({ content: AXE })
  return page.evaluate(async inc => {
    const r = await window.axe.run(inc ? document.querySelector(inc) : document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] }, iframes: false })
    return r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, t: v.nodes.slice(0, 10).map(n => n.target.join(' ') + ' :: ' + (n.any[0]?.message || n.all[0]?.message || n.none[0]?.message || '').slice(0, 90)) }))
  }, include)
}

test.describe('dostępność (axe WCAG 2 A/AA)', () => {
  test('lista wiadomości, jasny motyw', async ({ page }) => {
    await openApp(page)
    expect(await violations(page)).toEqual([])
  })
  test('lista wiadomości, ciemny motyw', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('danaco-theme', 'dark'))
    await openApp(page)
    expect(await violations(page)).toEqual([])
  })
  test('czytanie wiadomości', async ({ page }) => {
    await openApp(page)
    if (isMobile(page)) await rows(page).nth(2).tap(); else await rows(page).nth(2).click({ position: { x: 190, y: 22 } })
    await expect(page.locator('.dm-rhd h2')).toBeVisible()
    expect(await violations(page)).toEqual([])
  })
  test('okno pisania', async ({ page }) => {
    await openApp(page)
    if (isMobile(page)) await page.locator('.dm-fab').click(); else await page.getByRole('button', { name: 'Nowa wiadomość' }).first().click()
    await expect(page.getByRole('dialog', { name: 'Nowa wiadomość' })).toBeVisible()
    expect(await violations(page)).toEqual([])
  })
  test('ustawienia', async ({ page }) => {
    await openApp(page)
    if (isMobile(page)) { await page.getByRole('button', { name: 'Menu i foldery' }).click(); await page.getByRole('dialog', { name: 'Menu i foldery' }).getByRole('button', { name: 'Ustawienia' }).click() }
    else await page.getByRole('button', { name: 'Ustawienia', exact: true }).first().click()
    await expect(page.getByRole('dialog', { name: 'Ustawienia Danaco Mail' })).toBeVisible()
    expect(await violations(page)).toEqual([])
  })
  test('szuflada menu @mobile', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: 'Menu i foldery' }).click()
    await expect(page.getByRole('dialog', { name: 'Menu i foldery' })).toBeVisible()
    expect(await violations(page)).toEqual([])
  })
  test('nawigacja klawiaturą: Tab dociera do listy i pól wyszukiwania @desktop', async ({ page }) => {
    await openApp(page)
    const seen = new Set()
    for (let i = 0; i < 150; i++) { await page.keyboard.press('Tab'); seen.add(await page.evaluate(() => document.activeElement?.getAttribute('role') || document.activeElement?.tagName)) }
    expect(seen.has('grid')).toBe(true)
    expect(seen.has('INPUT') || seen.has('searchbox')).toBe(true)
  })
})
