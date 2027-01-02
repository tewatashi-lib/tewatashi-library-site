// ブラウザの試験（browser.mjs と plans.mjs）で、いっしょに使うもの
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

export const SHOTS = process.env.SHOTS
export const LINE_END = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'
export const root = `http://127.0.0.1:${5190 + Number(process.env.CMS_TEST)}/`, sub = `${root}tewatashi-library-site/`
export const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
export const problems = []
export const step = (name) => console.log('OK', name)
export const phone = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }
export const pc = { viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }
// 外のサービスには、つながない。リンクカードの中身（microlink）と、YouTubeのかわり
export const asked = []
export async function fake(context) {
  await context.route('https://api.microlink.io/**', (r) => {
    const url = new URL(r.request().url()).searchParams.get('url'); asked.push(url)
    return r.fulfill(url.includes('/none') ? { status: 429, json: { status: 'fail' } } : { json: { status: 'success', data: { title: '調べた名前', description: 'ページの説明です。', image: { url: 'https://img.example.com/a.jpg' } } } })
  })
  await context.route(/^https:\/\/(img\.example\.com|i\.ytimg\.com)\//, (r) => r.fulfill({ path: '../assets/images/photo-cooking.jpg' }))
  // 手元のログインの窓が使う、飾りの部品。外から読むと、遅いときに押せない
  await context.route('https://unpkg.com/**', (r) => (r.request().url().endsWith('.js') ? r.fulfill({ contentType: 'text/javascript', body: 'const any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "" : any), set: () => true, apply: () => any, construct: () => any }); window.mdc = any' }) : r.fulfill({ contentType: 'text/css', body: '' })))
  await context.route('https://www.youtube-nocookie.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'video' }))
}
export async function open(context, url) {
  const page = await context.newPage()
  page.setDefaultTimeout(Number(process.env.WAIT) || 40000) // パソコンが重いときも、時間切れにしない。試験を書いているあいだは、WAIT=15000 などで早く気づける
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('dialog', (d) => d.accept())
  if (process.env.LOUD) page.on('console', (m) => m.type() === 'error' && console.log('画面:', m.text().slice(0, 600)))
  await page.goto(url)
  return page
}
export async function login(page, email) {
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Googleでログイン' }).click()])
  await popup.getByText('Add new account').waitFor()
  const known = popup.getByText(email, { exact: true })
  if (await known.count()) for (let i = 0; i < 100 && !popup.isClosed(); i++) { await known.click({ timeout: 1000 }).catch(() => {}); await page.waitForTimeout(300) }
  else {
    // 部品を読み終わる前に押すと、何も起きない。欄が出るまで押す
    const field = popup.locator('#email-input')
    for (let i = 0; i < 10 && !(await field.isVisible()); i++) { await popup.getByText('Add new account').click(); await field.waitFor({ timeout: 1000 }).catch(() => {}) }
    await popup.locator('#email-input').fill(email)
    await popup.locator('#display-name-input').fill('Test')
    await popup.locator('#sign-in').click()
  }
}
export const button = (page, name) => page.getByRole('button', { name, exact: true })
export const said = (page, text) => page.getByText(text).first().waitFor()
export const shot = (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` })
export const fits = async (page, where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where}：横にはみ出している`)
export const field = (page) => page.locator('.art .bn-editor, .ad-field-all .bn-editor').first()
export const events = (page) => page.locator('.is-events button.ad-row')
export const theDay = (page) => page.locator('.ad-field-day .bn-editor')
export async function publish(page, name = '公開する') {
  await page.locator('.ad-bar').getByRole('button', { name }).click()
  await page.locator('.ad-dialog').getByRole('button', { name }).click()
  await said(page, name === '更新する' ? '更新しました。' : '公開しました。')
}
export async function menu(page, name, confirm = name) {
  await button(page, 'そのほかの操作').click(); await page.locator('.ad-dialog').getByRole('button', { name }).click()
  if (confirm) await page.locator('.ad-dialog').getByRole('button', { name: confirm, exact: true }).click()
}
// 下書き保存。スマホは「…」の中
export async function save(page) {
  const wide = button(page, '下書き保存')
  if (await wide.isVisible()) await wide.click(); else await menu(page, '下書き保存', '')
}
// Googleの確認画面で、ログイン中のアカウントを選ぶ。部品を読み終わる前に押すと何も起きないので、閉じるまで押す
export async function allowGoogle(page, click) {
  const [popup] = await Promise.all([page.waitForEvent('popup'), click()])
  for (let i = 0; i < 100 && !popup.isClosed(); i++) { await popup.getByText('editor@example.com', { exact: true }).click({ timeout: 1000 }).catch(() => {}); await page.waitForTimeout(300) }
}
