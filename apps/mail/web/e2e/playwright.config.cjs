const { defineConfig, devices } = require('@playwright/test')
const base = process.env.BASE || 'http://127.0.0.1:8200'
const mobile = (w, h) => ({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' })
module.exports = defineConfig({
  testDir: './specs',
  timeout: 45000,
  expect: { timeout: 8000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: base, locale: 'pl-PL', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'd1920', use: { viewport: { width: 1920, height: 1080 } }, grep: /^(?!.*@mobile)/ },
    { name: 'd1366', use: { viewport: { width: 1366, height: 768 } }, grep: /^(?!.*@mobile)/ },
    { name: 'm390', use: mobile(390, 844), grep: /^(?!.*@desktop)/ },
    { name: 'm360', use: mobile(360, 800), grep: /^(?!.*@desktop)/ },
    // WebKit (Safari na iPhonie): `playwright test --project=m390-webkit` (silnik WebKit z pełnego zestawu przeglądarek)
    { name: 'm390-webkit', use: { ...devices['iPhone 14'], viewport: { width: 390, height: 844 } }, grep: /^(?!.*@desktop)/ },
  ],
})
