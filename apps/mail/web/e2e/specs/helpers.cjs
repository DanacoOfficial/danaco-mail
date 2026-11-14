const { expect } = require('@playwright/test')

/** Odtwarza stan makiety i otwiera aplikację z gotową listą. */
async function openApp(page, prefs) {
  await page.request.get('/__init')
  if (prefs) await page.request.post('/__prefs', { data: prefs })
  const errors = []
  page.on('pageerror', e => errors.push('PAGEERR ' + e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('CONSOLE ' + m.text()) })
  await page.goto('/')
  await page.waitForSelector('.dm-row', { timeout: 15000 })
  return errors
}
const isMobile = page => (page.viewportSize()?.width || 0) <= 820
const state = async page => (await page.request.get('/__state')).json()
const rows = page => page.locator('.dm-row')
async function openFolder(page, name) {
  if (isMobile(page)) { await page.getByRole('button', { name: 'Menu i foldery' }).click() }
  await page.locator('.dm-fpane .dm-fl.sub .nm', { hasText: name }).first().click()
}
module.exports = { openApp, isMobile, state, rows, openFolder, expect }
