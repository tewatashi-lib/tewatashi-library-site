// 手元のエミュレーターで、ログインから公開、サイトの表示までを通す。本番にはつながらない（npm test の前半で作る .try/test/admin を使う）
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { addEditor, addKey, DATA, exportNews, gcal, OUT, serve } from '../scripts/serve.mjs'

const SHOTS = process.env.SHOTS
const LINE_END = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'
const root = 'http://127.0.0.1:5191/', sub = `${root}tewatashi-library-site/`
// 本物のカレンダーは毎時変わるので、試験用の予定を使う
const DAY = 864e5, start = Math.floor((Date.now() + 9 * 3600e3) / DAY) * DAY
const dayOnly = (n) => `${Number(iso(n).slice(5, 7))}月${Number(iso(n).slice(8))}日だけ`
const iso = (n) => new Date(start + n * DAY).toISOString().slice(0, 10)
const talk = { title: 'お話のタネの会', time: [810, 930] }
const calendar = { [iso(0)]: {}, [iso(2)]: { open: [660, 1020], events: [talk] }, [iso(5)]: { open: [660, 1020], events: [{ title: '新しい会', time: null }, { title: '大人の部活(ヨガ)', time: [600, 720] }] }, [iso(9)]: { open: [660, 1020] }, [iso(20)]: { open: [660, 1020], events: [talk] } }
rmSync(OUT, { recursive: true, force: true })
await addEditor('editor@example.com')
const calendarFile = () => `window.TEWATASHI_CALENDAR = ${JSON.stringify(calendar)}`
const files = { 'js/calendar-data.js': calendarFile() }
let failing = false
// 「いますぐ更新」：カレンダーに足した予定が、ここで初めてサイトのファイルに入る
const server = await serve(undefined, files, async () => { await new Promise((r) => setTimeout(r, 500)); if (failing) throw new Error('試験の失敗'); files['js/calendar-data.js'] = calendarFile() })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' })
const problems = []
const step = (name) => console.log('OK', name)
const phone = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }
const pc = { viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }
// 外のサービスには、つながない。リンクカードの中身（microlink）と、YouTubeのかわり
const asked = []
async function fake(context) {
  await context.route('https://api.microlink.io/**', (r) => {
    const url = new URL(r.request().url()).searchParams.get('url'); asked.push(url)
    return r.fulfill(url.includes('/none') ? { status: 429, json: { status: 'fail' } } : { json: { status: 'success', data: { title: '調べた名前', description: 'ページの説明です。', image: { url: 'https://img.example.com/a.jpg' } } } })
  })
  await context.route(/^https:\/\/(img\.example\.com|i\.ytimg\.com)\//, (r) => r.fulfill({ path: '../assets/images/photo-cooking.jpg' }))
  // 手元のログインの窓が使う、飾りの部品。外から読むと、遅いときに押せない
  await context.route('https://unpkg.com/**', (r) => (r.request().url().endsWith('.js') ? r.fulfill({ contentType: 'text/javascript', body: 'const any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "" : any), set: () => true, apply: () => any, construct: () => any }); window.mdc = any' }) : r.fulfill({ contentType: 'text/css', body: '' })))
  await context.route('https://www.youtube-nocookie.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'video' }))
}
async function open(context, url) {
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('dialog', (d) => d.accept())
  if (process.env.LOUD) page.on('console', (m) => m.type() === 'error' && console.log('画面:', m.text().slice(0, 600)))
  await page.goto(url)
  return page
}
async function login(page, email) {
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
const button = (page, name) => page.getByRole('button', { name, exact: true })
const said = (page, text) => page.getByText(text).first().waitFor()
const shot = (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` })
const fits = async (page, where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where}：横にはみ出している`)
const saved = () => (existsSync(DATA) ? readFileSync(DATA, 'utf8') : '')
const title = (page) => page.locator('.art h1')
const rows = (page) => page.locator('.ad-list:not(.is-events) button strong')
const PHOTO = '../assets/images/photo-table.jpg'
const field = (page) => page.locator('.art .bn-editor, .ad-field-all .bn-editor').first()
const events = (page) => page.locator('.is-events button.ad-row')
const theDay = (page) => page.locator('.ad-field-day .bn-editor')
// 「本文に足す」。スマホは、下の帯から開く
async function add(page, name) {
  const small = page.locator('.ad-tools .is-main')
  if (await small.isVisible()) await small.click()
  await page.locator('.ad-tiles').getByRole('button', { name, exact: true }).click()
}
async function publish(page, name = '公開する') {
  await page.locator('.ad-bar').getByRole('button', { name }).click()
  await page.locator('.ad-dialog').getByRole('button', { name }).click()
  await said(page, name === '更新する' ? '更新しました。' : '公開しました。')
}
async function menu(page, name, confirm = name) {
  await button(page, 'そのほかの操作').click(); await page.locator('.ad-dialog').getByRole('button', { name }).click()
  if (confirm) await page.locator('.ad-dialog').getByRole('button', { name: confirm, exact: true }).click()
}
// 下書き保存。スマホは「…」の中
async function save(page) {
  const wide = button(page, '下書き保存')
  if (await wide.isVisible()) await wide.click(); else await menu(page, '下書き保存', '')
}
const gaps = (rows) => rows.map((r) => [r[0] - rows[0][0], ...r.slice(1)])
// 記事の中の、文字の位置と大きさ。書く画面とサイトで比べる
const layout = (post, texts) => post.evaluate((el, list) => {
  const top = el.querySelector('h1, h2').getBoundingClientRect()
  return list.map((t) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let node
    while ((node = walk.nextNode())) if (node.data.includes(t)) { const r = document.createRange(); r.selectNodeContents(node); const b = r.getBoundingClientRect(); return [Math.round(b.top - top.top), Math.round(b.left - top.left), getComputedStyle(node.parentElement).fontSize, getComputedStyle(node.parentElement).fontWeight] }
    return t
  })
}, texts)
const near = (a, b, where) => a.forEach((v, i) => assert.ok(Math.abs(v[0] - b[i][0]) <= 3 && Math.abs(v[1] - b[i][1]) <= 3 && v[2] === b[i][2] && v[3] === b[i][3], `${where}：書く画面とサイトで位置がちがう ${JSON.stringify(a)}\n${JSON.stringify(b)}`))

try {
  // ---- スマホの幅、サブフォルダの下
  const mobile = await browser.newContext(phone); await fake(mobile)
  const a = await open(mobile, `${sub}admin/`)
  assert.equal(await a.locator('meta[name=robots]').getAttribute('content'), 'noindex, nofollow')
  await login(a, 'other@example.com')
  await said(a, 'このアカウントでは編集できません')
  assert.equal(await a.locator('.ad-side').count(), 0)
  await login(a, 'editor@example.com')
  await button(a, 'はじめる').waitFor(); await fits(a, 'はじめ')
  await exportNews(); assert.equal(saved(), '')
  step('編集者のほかは入れない')
  const before = await a.locator('.ad-list:not(.is-events) strong').allInnerTexts()
  await button(a, 'はじめる').click(); await button(a, '＋ 記事を書く').waitFor()
  assert.deepEqual(await rows(a).allInnerTexts(), before)
  for (let i = 0; i < 20 && !saved(); i++) { await a.waitForTimeout(100); await exportNews() } // 画面は、保存が終わる前に切りかわる
  assert.match(saved(), /みそづくり/)
  await shot(a, 'phone-1-list'); await fits(a, '一覧')
  step('いまのニュースを、そのまま直せるようにする')

  await button(a, '＋ 記事を書く').click()
  await title(a).click()
  // 日本語の変換と同じ入れ方（変換中の文字を出してから、決める）
  const ime = await mobile.newCDPSession(a)
  for (const text of ['と', 'としょ', '図書館で、']) await ime.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
  await ime.send('Input.insertText', { text: '図書館で、' })
  await a.keyboard.type('書いた記事2。')
  assert.equal(await title(a).innerText(), '図書館で、書いた記事2。')
  await a.getByLabel('カバー写真を選ぶ').setInputFiles('../assets/images/photo-cooking.jpg')
  await a.locator('.art-cover img').waitFor()
  await field(a).click()
  await a.keyboard.type('はじめの文章です。')
  await button(a, '太字').click(); await a.keyboard.type('ここは太字'); await button(a, '太字').click()
  await a.keyboard.press('Enter'); await a.keyboard.type('つぎの文章です。')
  await add(a, '小見出し'); await a.keyboard.type('この日のこと')
  assert.equal(await field(a).locator('[data-content-type=heading]').innerText(), 'この日のこと')
  assert.equal(await field(a).getByText('つぎの文章です。', { exact: true }).count(), 1) // 足しても、書いた文章は変わらない
  await add(a, 'リスト'); await a.keyboard.type('本を読む'); await a.keyboard.press('Enter'); await a.keyboard.type('お茶を飲む')
  await add(a, '囲み'); await a.keyboard.type('持ち物はいりません')
  await add(a, '写真'); await a.getByLabel('写真を選ぶ', { exact: true }).setInputFiles(PHOTO)
  await field(a).locator('figure img').waitFor(); await a.getByLabel('写真の説明').fill('大きな机')
  await add(a, 'リンクカード'); await a.getByLabel('ページの名前').fill('くわしいページ'); await a.getByLabel('アドレス').fill('http://x.com'); await button(a, '決める').click(); await said(a, 'https:// から始まる')
  await a.getByLabel('アドレス').fill('https://example.com/a'); await button(a, '決める').click()
  await field(a).locator('.post-card').waitFor()
  await field(a).locator('[data-content-type=paragraph]').last().click(); await a.keyboard.type('おわりの文章。')
  await add(a, '表'); await a.keyboard.type('参加費'); await a.keyboard.press('Tab'); await a.keyboard.type('無料')
  await button(a, '行を足す').click(); assert.equal(await field(a).locator('tr').count(), 3); await button(a, '最後の行を消す').click()
  await fits(a, '記事を書く'); await a.evaluate(() => { document.activeElement.blur(); window.scrollTo(0, 0) }); await a.waitForTimeout(200); await shot(a, 'phone-2-write')
  const WORDS = ['はじめの文章', 'つぎの文章', 'この日のこと', '本を読む', 'お茶を飲む', '持ち物は', 'くわしいページ', 'おわりの文章']
  const drawn = await layout(a.locator('.art'), WORDS)
  await button(a, '設定').click(); await a.getByLabel('目次に出すひとこと').fill('てわたしの1日を読む'); await a.waitForTimeout(100); await fits(a, '設定'); await shot(a, 'phone-3-settings'); await button(a, '決める').click()
  await menu(a, 'プレビュー', ''); await a.locator('.ad-preview figcaption').waitFor(); assert.equal(await a.locator('.ad-preview dt').innerText(), '参加費'); await button(a, '編集に戻る').click()
  await save(a); await said(a, '下書きに保存しました')
  await exportNews(); assert.doesNotMatch(saved(), /書いた記事/); assert.ok(!existsSync(`${OUT}/news`))
  await publish(a)
  await exportNews(); assert.match(saved(), /図書館で、書いた記事2/); assert.doesNotMatch(saved(), /editor@/)
  assert.equal(readdirSync(`${OUT}/assets/news`).length, 2)
  step('スマホの幅で、写真の入った記事を書いて公開する（日本語の変換も）')

  // ---- サイト。サブフォルダとドメイン直下
  const wide = await browser.newContext(pc); await fake(wide)
  for (const [context, base] of [[mobile, sub], [wide, root]]) {
    const site = await open(context, `${base}news.html`)
    await site.locator('#news-all b').first().waitFor(); assert.equal((await site.locator('#news-all b').allInnerTexts())[0], '図書館で、書いた記事2。'); await fits(site, 'サイトの一覧')
    await site.locator('#news-all img').first().waitFor(); await shot(site, base === sub ? 'site-list-phone' : 'site-list-pc')
    for (const name of ['calendar.html', 'index.html']) {
      await site.goto(base + name)
      assert.equal((await site.locator('#news-list .toc-title').allInnerTexts())[0], '図書館で、書いた記事2。')
      assert.equal(await site.locator('.toc-all a').getAttribute('href'), 'news.html')
    }
    await site.locator('#news').scrollIntoViewIfNeeded(); await shot(site, base === sub ? 'site-top-phone' : 'site-top-pc')
    await site.locator('#news-list a').first().click(); await site.waitForURL(/\/news\/20\d{6}-[a-z0-9]{6}\.html$/)
    assert.ok(site.url().startsWith(`${base}news/`))
    const post = site.locator('.art .post')
    assert.deepEqual([await post.locator('p b').innerText(), await post.locator('li').allInnerTexts(), await post.locator('dt').innerText(), await post.locator('dd').innerText(), await post.locator('.post-note').innerText(), await post.locator('.post-card').getAttribute('href'), await post.locator('figcaption').innerText()], ['ここは太字', ['本を読む', 'お茶を飲む'], '参加費', '無料', '持ち物はいりません', 'https://example.com/a', '大きな机'])
    for (const img of await site.locator('.art img').all()) { await img.scrollIntoViewIfNeeded(); assert.ok(await img.evaluate(async (e) => { await e.decode(); return e.naturalWidth > 0 })) }
    await fits(site, '記事のページ')
    assert.equal(await site.locator('#news-more li').count(), 3)
    if (base === sub) near(gaps(drawn), gaps(await layout(site.locator('.art'), WORDS)), 'スマホの記事')
    await site.evaluate(() => window.scrollTo(0, 0)); await shot(site, base === sub ? 'site-article-phone' : 'site-article-pc')
    assert.equal(await site.title(), '図書館で、書いた記事2。｜北習志野てわたし図書館')
    await site.locator('.header a[href="guide.html"]').first().evaluate((e) => e.click()); await site.waitForURL(`${base}guide.html`)
    await site.close()
  }
  step('記事のページと一覧に出る。書く画面とサイトで、文字の位置と大きさが同じ')

  // ---- 2つの画面で同じ記事。もう片方は、ドメイン直下のパソコンの幅
  assert.equal(await button(a, 'カレンダーを読みこむ').count(), 0) // 鍵を入れるまでは出ない
  await addKey()
  const b = await open(wide, `${root}admin/`)
  await login(b, 'editor@example.com')
  await button(b, '＋ 記事を書く').waitFor(); await b.locator('.ad-thumb img').first().waitFor(); await shot(b, 'pc-1-list')
  for (const page of [a, b]) await rows(page).first().click()
  await title(b).fill('新しいほうのタイトル'); await said(b, 'つぎの文章')
  // 右の道具は、いまの文章を変えずに、下に足す
  await field(b).getByText('つぎの文章です。').click(); await add(b, '囲み'); await b.keyboard.type('あとから足した囲み')
  assert.deepEqual([await field(b).getByText('つぎの文章です。').count(), await field(b).locator('.post-note').count()], [1, 2])
  await field(b).getByText('つぎの文章です。').dblclick(); await b.locator('.ad-pop').waitFor(); await b.waitForTimeout(400); await shot(b, 'pc-2-select')
  await b.locator('.ad-pop').getByRole('button', { name: '太字' }).click(); assert.ok(await field(b).locator('strong').count() > 1)
  await b.keyboard.press('ArrowRight'); await b.locator('.ad-pop').waitFor({ state: 'hidden' }); await b.waitForTimeout(300); await field(b).getByText('はじめの文章です。').hover(); await b.locator('.bn-side-menu').waitFor(); await b.waitForTimeout(300)
  await b.locator('.bn-side-menu button').first().click(); await b.locator('.bn-suggestion-menu').getByText('小見出し').waitFor(); await b.waitForTimeout(400); await shot(b, 'pc-3-plus'); await b.keyboard.press('Escape')
  await b.evaluate(() => window.scrollTo(0, 0)); await b.waitForTimeout(200); await shot(b, 'pc-4-write')
  for (const width of [1000, 1239, 1240, 1500, 1280]) {
    await b.setViewportSize({ width, height: 800 }); await fits(b, `記事 ${width}`)
    const right = await b.locator('.ad-side-right').boundingBox(), art = await b.locator('.art').boundingBox()
    assert.ok(right.x >= art.x + art.width, `右の欄が重なっている ${width}`)
  }
  await button(b, '表紙を変える').click(); await button(b, '写真の位置と大きさを直す').click(); const cover = await b.locator('.art-cover img').boundingBox()
  await b.mouse.move(cover.x + 200, cover.y + 100); await b.mouse.down(); await b.mouse.move(cover.x + 200, cover.y + 60); await b.mouse.up()
  assert.notEqual(await b.locator('.art-cover img').evaluate((e) => e.style.objectPosition), '50% 50%'); await button(b, '決める').click()
  await save(b); await said(b, 'サイトの内容は、まだ変わりません')
  await exportNews(); assert.doesNotMatch(saved(), /新しいほう/)
  await title(a).fill('古いほうのタイトル')
  await save(a); await said(a, '別の画面で、先に保存されています'); await button(a, 'とじる').click()
  await a.locator('.ad-bar').getByRole('button', { name: '更新する' }).click(); await a.locator('.ad-dialog').getByRole('button', { name: '更新する' }).click(); await said(a, '別の画面で、先に保存されています'); await button(a, 'とじる').click()
  await menu(a, '公開をやめる'); await said(a, '別の画面で、先に保存されています'); await button(a, 'とじる').click()
  await exportNews(); assert.match(saved(), /書いた記事2/); assert.doesNotMatch(saved(), /古いほう|新しいほう/)
  await button(a, '一覧へもどる').click(); await said(a, '直しが未公開')
  await rows(a).first().click(); await said(a, 'このブラウザに残っている書きかけは')
  assert.match(await a.getByLabel('書きかけの文章').inputValue(), /古いほうのタイトル/)
  await button(a, '書きかけを消して、最新を開く').click(); assert.equal(await title(a).innerText(), '新しいほうのタイトル')
  await button(a, '一覧へもどる').click()
  step('パソコンの道具。古い画面からは、保存も公開もできない')

  // 書きかけは、開き直しても残る。予約。ほかのサイトの記事
  await button(a, '＋ 記事を書く').click(); await title(a).fill('予約の記事'); await said(a, /^自動保存 \d/)
  await a.reload(); await button(a, '＋ 記事を書く').click(); assert.equal(await title(a).innerText(), '予約の記事')
  await field(a).click(); await a.keyboard.type('予約した文章。')
  await button(a, '設定').click(); await button(a, '日時を決める').click(); assert.match(await a.getByLabel('公開する日時').inputValue(), /T09:00$/); await button(a, '決める').click()
  await a.locator('.ad-bar').getByRole('button', { name: '予約する' }).click(); await a.locator('.ad-dialog').getByRole('button', { name: '予約する' }).click(); await said(a, '予約しました')
  await exportNews(); assert.doesNotMatch(saved(), /予約の記事/); await said(a, '公開予定')
  await button(a, '予約').click(); assert.deepEqual(await rows(a).allInnerTexts(), ['予約の記事']); await rows(a).first().click()
  await menu(a, '予約を取り消す'); await said(a, '予約を取り消しました'); await button(a, 'すべて').click()
  await a.getByLabel('タイトルで検索').fill('予約の'); await rows(a).first().click(); await menu(a, 'この下書きを消す', '消す'); await said(a, '消しました'); await a.getByLabel('タイトルで検索').fill('')
  await button(a, '＋ 記事を書く').click(); await title(a).fill('よその記事'); await button(a, '＋ イラストを選ぶ').click(); await button(a, '赤').click(); await button(a, 'tea-time').click(); await a.waitForTimeout(300); await shot(a, 'phone-6-pick'); await button(a, '決める').click(); await a.locator('.art-cover.tone-red img[src*=tea-time]').waitFor(); await fits(a, 'イラストの表紙'); await shot(a, 'phone-7-illust'); await button(a, '設定').click(); await button(a, 'ほかのサイト').click(); await button(a, '決める').click()
  await a.locator('.ad-bar').getByRole('button', { name: '公開する' }).click(); await a.locator('.ad-dialog').getByRole('button', { name: '公開する' }).click(); await said(a, '記事のアドレスを入れてください'); await button(a, 'とじる').click()
  await a.getByLabel('押すと開くページのアドレス').fill('https://example.com/b'); await publish(a)
  await exportNews(); assert.match(saved(), /よその記事/); assert.match(saved(), /"image": \{"person": "tea-time", "tone": "red"\}/)
  for (const [context, name] of [[mobile, 'phone'], [wide, 'pc']]) {
    const site = await open(context, `${sub}news.html`); const drawn = site.locator('#news-all .arts-person.tone-red img'); await drawn.scrollIntoViewIfNeeded()
    assert.ok(await drawn.evaluate(async (e) => { await e.decode(); return e.naturalWidth > 0 })); await fits(site, 'イラストの一覧'); await shot(site, `site-illust-${name}`); await site.close()
  }
  await a.locator('.ad-thumb.tone-red').waitFor(); await rows(a).filter({ hasText: 'よその記事' }).click(); await menu(a, '公開をやめる'); await said(a, 'サイトに反映しました')
  await exportNews(); assert.doesNotMatch(saved(), /よその記事/)
  step('書きかけは残る。予約、取り消し、検索、ほかのサイトの記事、下書きを消す')

  // ---- 足した機能：番号リスト・引用・区切り線・動画、貼り付け、表紙の大きさ、LINEでの見え方、確認用のリンク、公開中のページ
  await wide.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: root.slice(0, -1) })
  const c = await open(wide, `${root}admin/`)
  await login(c, 'editor@example.com')
  await button(c, '＋ 記事を書く').click(); await title(c).fill('新しい道具の記事'); await field(c).click(); await c.keyboard.type('道具のはじめの文章。')
  // ブラウザに、貼り付けや引っぱりと同じ知らせを送る
  const give = (target, kind, { text, photo }) => target.evaluate(async (el, [k, t, p]) => {
    const data = new DataTransfer(); if (t) data.setData('text/plain', t)
    if (p) data.items.add(new File([await (await fetch(p)).blob()], 'a.jpg', { type: 'image/jpeg' }))
    el.dispatchEvent(k === 'paste' ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  }, [kind, text, photo])
  const paste = (what) => give(field(c), 'paste', what), JPG = `${root}assets/images/photo-table.jpg`
  await add(c, '番号リスト'); await c.keyboard.type('手を洗う'); await c.keyboard.press('Enter'); await c.keyboard.type('本を選ぶ')
  await add(c, '引用'); await c.keyboard.type('本は、手から手へ。')
  await add(c, '区切り線'); await c.keyboard.type('線の下の文章。'); await c.keyboard.press('Enter')
  await paste({ text: 'https://example.com/page' }); await field(c).locator('.post-card').getByText('調べた名前').waitFor(); await field(c).locator('.post-card img').waitFor()
  await paste({ text: 'https://youtu.be/dQw4w9WgXcQ' }); await field(c).locator('.ad-video img').waitFor()
  await paste({ photo: JPG }); await field(c).locator('figure img').waitFor()
  await give(field(c).getByText('線の下の文章。'), 'drop', { photo: JPG }); await field(c).locator('figure img').nth(1).waitFor()
  assert.deepEqual(await field(c).locator('[data-content-type]').evaluateAll((all) => all.map((e) => e.dataset.contentType)), ['paragraph', 'numberedListItem', 'numberedListItem', 'quote', 'divider', 'paragraph', 'photo', 'card', 'video', 'photo', 'paragraph'])
  // 読めないページは、アドレスだけのカードにして、知らせる。文章の途中に貼ったアドレスは、カードにしない
  await field(c).locator('[data-content-type=paragraph]').last().click(); await paste({ text: 'https://example.com/none' }); await said(c, 'ページの名前を読めませんでした')
  const last = field(c).locator('.post-card').last(); await last.getByRole('button', { name: '直す' }).click(); await c.getByLabel('ページの名前').fill('手で書いた名前'); await button(c, '決める').click(); await last.getByText('手で書いた名前').waitFor()
  await field(c).getByText('線の下の文章。').click(); await c.keyboard.press(LINE_END); await paste({ text: 'https://example.com/inline' }); await c.waitForTimeout(200); assert.equal(await field(c).locator('.post-card').count(), 2)
  assert.ok(!asked.includes('https://example.com/inline'))
  await field(c).locator('.post-card').first().getByRole('button', { name: '直す' }).click(); await c.waitForTimeout(200); await shot(c, 'pc-14-card'); await button(c, 'やめる').click()
  await add(c, '動画'); await c.getByLabel('YouTubeのアドレス').fill('https://example.com/x'); await button(c, '決める').click(); await said(c, 'YouTubeの動画のアドレスを'); await button(c, 'やめる').click()
  // 表紙を大きくする
  await c.getByLabel('カバー写真を選ぶ').setInputFiles('../assets/images/photo-cooking.jpg'); await c.locator('.art-cover img').waitFor()
  await button(c, '表紙を変える').click(); await button(c, '写真の位置と大きさを直す').click(); await c.getByLabel('大きさ').fill('200'); await c.getByLabel('写真の位置').press('ArrowRight'); await shot(c, 'pc-15-zoom'); await button(c, '決める').click()
  assert.equal(await c.locator('.art-cover img').evaluate((e) => e.style.transform + e.style.objectPosition), 'scale(2)55% 50%')
  const look = c.getByLabel('LINEなどで送ったときの見え方'); assert.match(await look.innerText(), /新しい道具の記事｜北習志野てわたし図書館[\s\S]*道具のはじめの文章。/); await look.scrollIntoViewIfNeeded(); await shot(c, 'pc-16-look')
  // 確認用のリンク。ログインしていない人も見られる。保存すると新しくなり、止めると見られない
  await button(c, 'リンクを作る').click(); const secret = await c.getByLabel('確認用のアドレス').inputValue(); assert.match(secret, /\/news\.html\?preview=[\w-]{32}$/)
  await button(c, 'コピー').click(); await said(c, 'リンクをコピーしました'); assert.equal(await c.evaluate(() => navigator.clipboard.readText()), secret)
  await c.waitForTimeout(200); await shot(c, 'pc-17-share')
  const guestContext = await browser.newContext(phone); await fake(guestContext)
  const guest = await open(guestContext, secret); await said(guest, '公開前の確認用のページです'); assert.equal(await guest.locator('.art h1').innerText(), '新しい道具の記事')
  for (const img of await guest.locator('.art img').all()) { await img.scrollIntoViewIfNeeded(); await img.evaluate(async (e) => { for (let i = 0; i < 50 && !(e.complete && e.naturalWidth); i++) await new Promise((r) => setTimeout(r, 100)); if (!e.naturalWidth) throw new Error(`写真が出ない ${e.src}`) }) }
  await fits(guest, '確認用のページ'); await guest.evaluate(() => window.scrollTo(0, 0)); await shot(guest, 'site-share-phone')
  await exportNews(); assert.doesNotMatch(saved(), /新しい道具/); assert.doesNotMatch(saved(), new RegExp(secret.split('=')[1]))
  // リンクの上にカーソルを置いたまま保存しても、もどっても、画面が止まらない
  await field(c).locator('a[href*=inline]').click(); await c.waitForTimeout(200); await save(c); await said(c, '下書きに保存しました'); await field(c).locator('a[href*=inline]').click(); await c.waitForTimeout(200)
  await button(c, '一覧へもどる').click(); await rows(c).filter({ hasText: '新しい道具の記事' }).click(); await field(c).waitFor()
  await title(c).fill('直した道具の記事'); await save(c); await said(c, '下書きに保存しました'); await guest.reload(); await guest.locator('.art h1').getByText('直した道具の記事').waitFor()
  for (const i of [0, 1]) await c.getByLabel('写真の説明').nth(i).fill('写真の説明')
  await publish(c)
  // 公開中のページを開く。ページができる前も、できたあとも開ける
  await rows(c).filter({ hasText: '直した道具の記事' }).click(); await field(c).waitFor()
  const [opened] = await Promise.all([wide.waitForEvent('page'), menu(c, '公開中のページを開く', '')]); await opened.locator('.art h1').getByText('直した道具の記事').waitFor()
  await opened.close(); await exportNews()
  await c.reload(); await rows(c).filter({ hasText: '直した道具の記事' }).click(); await field(c).locator('.ad-video').waitFor(); await c.waitForTimeout(500)
  const TOOLS = ['道具のはじめ', '手を洗う', '本を選ぶ', '本は、手から', '線の下', '調べた名前', 'ページの説明', '手で書いた名前']
  const drawnTools = await layout(c.locator('.art'), TOOLS)
  await menu(c, '公開中のページのリンクをコピー', ''); await said(c, 'リンクをコピーしました'); const real = await c.evaluate(() => navigator.clipboard.readText()); assert.match(real, /\/news\/20\d{6}-[a-z0-9]{6}\.html$/)
  const made = await open(wide, real); const body = made.locator('.art .post')
  assert.deepEqual([await body.locator('ol li').allInnerTexts(), await body.locator('blockquote').innerText(), await body.locator('hr').count(), await body.locator('iframe').getAttribute('src'), await body.locator('figure').count(), await body.locator('.post-card img').count()], [['手を洗う', '本を選ぶ'], '本は、手から手へ。', 1, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 2, 1])
  for (const img of await made.locator('.art img').all()) await img.evaluate(async (e) => { e.loading = 'eager'; await e.decode() })
  near(gaps(drawnTools), gaps(await layout(made.locator('.art'), TOOLS)), '足した道具の記事'); await fits(made, '足した道具の記事')
  assert.equal(await made.locator('.art-cover img').evaluate((e) => e.style.transform), 'scale(2)'); const sent = await made.locator('meta[property="og:image"]').getAttribute('content'); assert.match(sent, /assets\/news\/share-\w{16}\.jpg$/)
  assert.deepEqual(await made.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); return [i.naturalWidth, i.naturalHeight] }, `${root}${sent.split('.com/')[1]}`), [1200, 630]); if (SHOTS) copyFileSync(join(OUT, sent.split('.com/')[1]), `${SHOTS}/share.jpg`)
  if (SHOTS) await made.screenshot({ path: `${SHOTS}/site-tools-pc.png`, fullPage: true })
  await made.setViewportSize({ width: 375, height: 812 }); await fits(made, '足した道具の記事 スマホ'); await made.goto(`${root}news.html`); await made.locator('.arts-zoom img').first().waitFor(); await fits(made, '大きくした表紙の一覧'); await shot(made, 'site-zoom-list-phone'); await made.close()
  await button(c, '止める').click(); await button(c, 'リンクを止める').click(); await said(c, 'リンクを止めました'); await guest.reload(); await said(guest, 'このリンクは、いま使えません'); await guestContext.close()
  await menu(c, '公開をやめる'); await said(c, 'サイトに反映しました'); await rows(c).filter({ hasText: '直した道具の記事' }).click(); await menu(c, 'この下書きを消す', '消す'); await said(c, '消しました'); await c.close(); await exportNews()
  step('番号リスト・引用・区切り線・動画、貼り付けと引っぱり、表紙の大きさ、LINEでの見え方、確認用のリンク、公開中のページ')

  // ---- イベント
  await button(b, '一覧へもどる').click()
  for (const [page, name] of [[b, 'pc'], [a, 'phone']]) {
    await button(page, 'イベント').click()
    await events(page).first().waitFor()
    assert.deepEqual(await events(page).allInnerTexts().then((all) => all.map((t) => t.replace(/\s+/g, ' ')).map((t) => [/お話のタネ|新しい会|ヨガ/.exec(t)?.[0], /紹介がまだ|紹介あり/.exec(t)?.[0]])), [['お話のタネ', '紹介あり'], ['新しい会', '紹介がまだ'], ['ヨガ', '紹介あり'], ['お話のタネ', '紹介あり']])
    assert.equal(await page.locator('.ad-side em').innerText(), '1'); await fits(page, 'イベントの一覧')
    await page.waitForTimeout(300); await shot(page, `${name}-4-events`)
  }
  await button(b, '紹介がまだ').click(); assert.equal(await events(b).count(), 1); await events(b).filter({ hasText: '新しい会' }).waitFor()
  await button(b, 'すべて').last().click(); await b.getByLabel('会の名前で検索').fill('ヨガ'); assert.equal(await events(b).count(), 1); await b.getByLabel('会の名前で検索').fill('')
  const list = events(b)
  await list.filter({ hasText: 'お話のタネ' }).first().click()
  await field(b).locator('h3').first().waitFor()
  assert.ok(await b.locator('.sheet').isVisible())
  assert.equal(await b.locator('.ad-stage .post-days li').count(), 1)
  // いま出ている紹介と同じ内容から始まり、位置もサイトと同じ
  const EVENT = ['学校に行きづらさを感じているお子さんがいる', '毎回ひとつの', '参加するには', '申し込みがなくても']
  const site = await open(wide, `${root}calendar.html#event-${iso(2)}-1`)
  await site.locator('dialog[open] .post h3').first().waitFor()
  near(gaps(await layout(b.locator('.ad-stage .post'), EVENT)), gaps(await layout(site.locator('dialog .post'), EVENT)), 'パソコンのイベント')
  await site.close()
  assert.equal(await b.locator('.ad-bar .ad-badge').innerText(), '紹介あり'); assert.equal(await b.locator('.ad-bar').getByText('公開').count(), 0)
  for (const width of [1000, 1239, 1240, 1280]) { await b.setViewportSize({ width, height: 800 }); await fits(b, `イベント ${width}`); if (width >= 1240) assert.ok((await b.locator('.ad-stage .sheet').boundingBox()).x >= 196, `左の説明が切れる ${width}`) }
  await b.waitForTimeout(200); await shot(b, 'pc-6-event')
  // 下へ送っても、書いている欄の案内が見えている
  assert.deepEqual(await b.locator('.ad-label b').allInnerTexts(), ['カレンダーから自動', dayOnly(2), 'この会の紹介'])
  await b.locator('.ad-stage').evaluate((e) => { const zone = e.querySelector('.is-all').getBoundingClientRect(); e.scrollTop += zone.top + 60 }); await b.waitForTimeout(100)
  const guide = await b.locator('.is-all .ad-label > div').boundingBox(); assert.ok(guide.y >= 0 && guide.y < 60, `案内が見えない ${guide.y}`); await shot(b, 'pc-13-scroll')
  // この日だけのお知らせも、本文と同じ道具で書ける
  await theDay(b).click(); await b.keyboard.type('今月のテーマは「冬」'); await said(b, `「${dayOnly(2)}」に足す`)
  await add(b, '大見出し'); await b.keyboard.type('冬の本'); await add(b, 'リスト'); await b.keyboard.type('手ぶくろ'); await b.keyboard.press('Enter'); await b.keyboard.type('マフラー')
  await button(b, '満席').click()
  await theDay(b).getByText('マフラー').click(); await add(b, '写真'); await b.locator('.ad-field-day').getByLabel('写真を選ぶ', { exact: true }).setInputFiles(PHOTO); await theDay(b).locator('figure img').waitFor()
  assert.deepEqual([await theDay(b).locator('h2').innerText(), await theDay(b).locator('[data-content-type=bulletListItem]').count(), await field(b).locator('figure').count(), await button(b, '満席').getAttribute('aria-pressed')], ['冬の本', 2, 0, 'true'])
  await theDay(b).scrollIntoViewIfNeeded(); await b.waitForTimeout(300); await shot(b, 'pc-9-day')
  await button(b, 'プレビュー').click(); await b.locator('.ad-preview h3.post-big').waitFor(); await b.locator('.ad-preview figure img').waitFor(); await button(b, '編集に戻る').click()
  await field(b).locator('p').first().click(); await said(b, '「この会の紹介」に足す'); await b.keyboard.press('End'); await b.keyboard.type('書き足しました。')
  await button(b, '絵と色を変える').click(); await button(b, '赤').click(); await button(b, 'tea-time').click(); await b.waitForTimeout(400); await shot(b, 'pc-5-pick'); await button(b, '決める').click()
  await button(b, '主催者のInstagram').click(); await b.getByLabel('ボタンの文字').fill('申し込む'); await button(b, '決める').click()
  await b.waitForTimeout(200); await shot(b, 'pc-7-event')
  await save(b); await said(b, '下書きに保存しました')
  await exportNews(); assert.doesNotMatch(saved(), /書き足しました/)
  await publish(b, '更新する')
  await exportNews(); assert.match(saved(), /書き足しました/)
  await list.filter({ hasText: '満席' }).waitFor(); assert.equal(await list.filter({ hasText: '満席' }).count(), 1)
  for (const [n, today] of [[2, true], [20, false]]) {
    const page = await open(mobile, `${sub}calendar.html#event-${iso(n)}-1`)
    const post = page.locator('dialog[open] .post'); await post.locator('h3').first().waitFor()
    const text = await post.innerText()
    assert.match(text, /書き足しました/); assert.match(text, /13時30分〜15時30分/); assert.equal(/今月のテーマは「冬」/.test(text), today)
    assert.equal(await post.locator('.post-foot .btn:not(.sp-only)').innerText(), '申し込む')
    assert.equal(await post.locator('h3.post-big').count(), today ? 1 : 0)
    if (today) { const img = post.locator('figure img'); await img.scrollIntoViewIfNeeded(); assert.ok(await img.evaluate(async (e) => { await e.decode(); return e.naturalWidth > 0 })); await fits(page, 'この日のお知らせ'); await shot(page, 'site-day-phone') }
    assert.match(await page.locator('dialog[open] .person').getAttribute('src'), /tea-time/); assert.match(await page.locator('dialog[open]').getAttribute('class'), /tone-red/)
    await page.locator('#sheet-close').click(); assert.equal(await page.locator('#event-list .ev-open em').count(), 1)
    if (today) await shot(page, 'site-event-phone')
    await page.close()
  }
  step('イベントの紹介を、サイトの画面で書きかえる。日にちと時間はカレンダーのまま')

  // スマホで、紹介がまだのイベントに書く。ほかの会の紹介につなぐ
  await events(a).filter({ hasText: '新しい会' }).click()
  await field(a).click(); await a.keyboard.type('スマホで書いた紹介。'); await fits(a, 'イベントを書く'); await shot(a, 'phone-5-event')
  await publish(a, '更新する'); await exportNews(); assert.match(saved(), /スマホで書いた紹介/)
  await events(a).filter({ hasText: 'ヨガ' }).click()
  await menu(a, 'ほかの会の紹介を使う', '新しい会'); await said(a, 'スマホで書いた紹介')
  await publish(a, '更新する'); await exportNews(); assert.match(saved(), /"大人の部活\(ヨガ\)"/)
  await list.filter({ hasText: '新しい会' }).click(); await menu(b, 'カレンダーの内容に戻す'); await said(b, 'サイトに反映しました')
  await exportNews(); assert.doesNotMatch(saved(), /スマホで書いた紹介/); assert.match(saved(), /書き足しました/)
  step('スマホで新しい紹介を書く。ほかの会とつなぐ。カレンダーの内容に戻す')

  // 書き出しを止めたままでも、公開した内容はすぐサイトに出る
  await exportNews(); files['js/cms-data.js'] = saved()
  await button(b, '最近のてわたし').click(); await button(b, '＋ 記事を書く').click(); await title(b).fill('できたての記事')
  await b.getByLabel('カバー写真を選ぶ').setInputFiles('../assets/images/photo-cooking.jpg'); await b.locator('.art-cover img').waitFor()
  await field(b).click(); await b.keyboard.type('すぐに読める文章。'); await publish(b)
  assert.doesNotMatch(files['js/cms-data.js'], /できたて/)
  for (const [context, base] of [[mobile, sub], [wide, root]]) {
    const site = await open(context, `${base}index.html`)
    await site.locator('#news-list .toc-title', { hasText: 'できたての記事' }).waitFor()
    await site.locator('#news-list a').first().click(); await site.waitForURL(/news\.html\?post=20\d{6}-/)
    await site.getByText('すぐに読める文章。').waitFor(); assert.match(await site.title(), /^できたての記事/); assert.equal(await site.locator('#news-more li').count(), 3)
    const cover = site.locator('img.art-cover'); await site.waitForFunction(() => document.querySelector('img.art-cover').naturalWidth > 0); assert.match(await cover.getAttribute('src'), /^data:image/) // 書き出す前の写真
    await fits(site, 'できたての記事'); await shot(site, base === sub ? 'site-fresh-phone' : 'site-fresh-pc'); await site.close()
  }
  // 書き出しずみの記事を直す。公開をやめる
  const fixed = readdirSync(`${OUT}/news`).find((f) => readFileSync(`${OUT}/news/${f}`, 'utf8').includes('書いた記事2')); files[`news/${fixed}`] = readFileSync(`${OUT}/news/${fixed}`)
  await rows(b).filter({ hasText: '新しいほうのタイトル' }).click(); await publish(b, '更新する')
  const page = await open(wide, `${root}news/${fixed}`)
  await page.locator('.art h1', { hasText: '新しいほうのタイトル' }).waitFor()
  await rows(b).filter({ hasText: '新しいほうのタイトル' }).click(); await menu(b, '公開をやめる'); await said(b, 'サイトに反映しました')
  await page.reload(); await said(page, 'この記事は、いま出ていません')
  await page.goto(`${root}news.html`); await page.locator('#news-all b', { hasText: 'できたて' }).waitFor(); assert.equal(await page.locator('#news-all').getByText('新しいほう').count(), 0)
  // Firebaseにつながらないときは、書き出しずみの内容を出す
  await page.route('**/documents:runQuery', (r) => r.abort()); await page.reload(); await page.locator('#news-all b', { hasText: '書いた記事2' }).waitFor(); assert.equal(await page.locator('#news-all').getByText('できたて').count(), 0)
  await page.goto(`${root}calendar.html`); await page.locator('#event-list .ev-open').first().waitFor(); await page.close()
  // 1時間ごとの書き出しのあとは、ふつうの記事のページになる
  delete files['js/cms-data.js']; delete files[`news/${fixed}`]; await exportNews()
  const after = await open(wide, `${root}index.html`); assert.match(await after.locator('#news-list a').first().getAttribute('href'), /^news\/20\d{6}-/); await after.close()
  await button(b, 'イベント').click(); await list.first().waitFor()
  step('公開した内容は、書き出しを待たずにすぐ出る。直す、やめる、つながらないときも')

  // カレンダーに予定を足して、いますぐ更新
  Object.values(calendar).find((d) => d.events?.some((e) => e.title === '新しい会')).events.push({ ...Object.values(calendar).flatMap((d) => d.events || []).find((e) => e.title === '新しい会'), title: 'きょう足した会' })
  assert.equal(await list.filter({ hasText: 'きょう足した会' }).count(), 0)
  await button(b, 'カレンダーを読みこむ').click(); await button(b, '読みこみ中…').waitFor(); await b.getByText('更新しました', { exact: true }).waitFor()
  await list.filter({ hasText: 'きょう足した会' }).first().waitFor(); await b.waitForTimeout(300); await shot(b, 'pc-8-now')
  failing = true; await button(b, 'カレンダーを読みこむ').click(); await said(b, '更新の途中で失敗しました'); failing = false
  await addKey('old'); await a.reload(); await button(a, 'イベント').click(); await button(a, 'カレンダーを読みこむ').click(); await said(a, '鍵の期限が切れている'); await fits(a, '更新のボタン'); await shot(a, 'phone-8-now')
  step('いますぐ更新。カレンダーに足した予定が出る。失敗したときは、わけを出す')

  // ミューズがカレンダーに書いた予定。管理画面で直すと、カレンダーの説明も同じ文章になる
  const now = () => Math.floor(Date.now() / 1000)
  const muse = { title: '新年会', time: [660, 720], managed: true, uid: 'muse-1', edited: now() - 60, status: '残りわずか', today: 'カレンダーのお知らせ', note: 'カレンダーの文章。' }
  const other = { ...muse, uid: 'muse-2', today: '', status: '満席' }
  calendar[iso(3)] = { events: [muse] }; calendar[iso(12)] = { events: [other] }; files['js/calendar-data.js'] = calendarFile()
  gcal.events = [
    { uid: 'muse-1', day: iso(3), description: '公開：する\nイベント時間：11:00〜12:00\n貸出時間：10:00〜12:00\n空き：残りわずか\nこの日のお知らせ：カレンダーのお知らせ\n\nカレンダーの文章。' },
    { uid: 'muse-2', day: iso(12), description: '公開：する\n空き：満席\n\nカレンダーの文章。' },
  ]
  // サイトの取りこみ（tools/update_calendar.py）のかわり
  const take = (e, day, more = {}) => {
    const text = gcal.events.find((g) => g.uid === e.uid).description, [head, ...body] = text.split('\n\n')
    const line = (name) => new RegExp(`^${name}：(.*)$`, 'm').exec(head)?.[1] || ''
    Object.assign(e, { status: line('空き').replace('あり', ''), today: line('この日のお知らせ'), note: body.join('\n\n'), edited: now(), ...more }); files['js/calendar-data.js'] = calendarFile()
  }
  const openParty = async () => { await b.reload(); await button(b, 'イベント').click(); await list.filter({ hasText: '新年会' }).first().click(); await field(b).waitFor() }
  // Googleの確認画面で、ログイン中のアカウントを選ぶ
  const send = async (confirm = true) => {
    await b.locator('.ad-bar').getByRole('button', { name: '更新する' }).click(); await said(b, 'サイトとGoogleカレンダーを更新しますか'); await shot(b, 'pc-10-both')
    const go = b.locator('.ad-dialog').getByRole('button', { name: '更新する' })
    if (!confirm) return go.click()
    const [popup] = await Promise.all([b.waitForEvent('popup'), go.click()])
    // 部品を読み終わる前に押すと、何も起きない。閉じるまで押す
    for (let i = 0; i < 100 && !popup.isClosed(); i++) { await popup.getByText('editor@example.com', { exact: true }).click({ timeout: 1000 }).catch(() => {}); await b.waitForTimeout(300) }
  }
  await openParty()
  assert.equal(await field(b).innerText(), 'カレンダーの文章。'); assert.match(await theDay(b).innerText(), /カレンダーのお知らせ/); assert.equal(await button(b, '残りわずか').getAttribute('aria-pressed'), 'true')
  await shot(b, 'pc-11-managed')
  await field(b).getByText('カレンダーの文章。').click(); await b.keyboard.press(LINE_END); await b.keyboard.press('ControlOrMeta+b'); await b.keyboard.type('管理画面で足した。'); await button(b, '満席').click()
  // 直す権限のないアカウント。サイトもカレンダーも変わらない
  gcal.role = 'reader'; const live = async () => { await exportNews(); return saved() }
  await send(); await said(b, '図書館のGoogleカレンダーを直せません'); assert.equal(gcal.writes, 0); assert.doesNotMatch(await live(), /管理画面で足した/); await button(b, 'とじる').click(); gcal.role = 'owner'
  // 2回目は、確認画面が出ない。ほかの日の「空き」は、カレンダーのいまの内容のまま
  gcal.events[1].description = '公開：する\n空き：残りわずか\n\nミューズが先に直した文章。'; await send(false)
  await said(b, 'カレンダーが、先に直されています'); assert.match(await b.locator('.ad-dialog textarea').inputValue(), /空き：残りわずか[\s\S]*先に直した/); await fits(b, '先に直されています'); await shot(b, 'pc-12-conflict'); assert.equal(gcal.writes, 0)
  await button(b, 'ここで書いた内容に変える').click(); await said(b, 'サイトとGoogleカレンダーが、同じ内容になりました')
  assert.deepEqual(gcal.events.map((e) => e.description), ['公開：する\nイベント時間：11:00〜12:00\n貸出時間：10:00〜12:00\n空き：満席\nこの日のお知らせ：カレンダーのお知らせ\n\nカレンダーの文章。管理画面で足した。', '公開：する\n空き：残りわずか\n\nカレンダーの文章。管理画面で足した。'])
  const party = async (n) => { const s = await open(mobile, `${sub}calendar.html#event-${iso(n)}-1`); await s.waitForTimeout(500); const post = s.locator('dialog[open] .post'), text = await post.innerText(), row = await s.locator('#event-list .ev-open').filter({ hasText: '新年会' }).allInnerTexts(); const count = [await post.locator('b', { hasText: '管理画面で足した' }).count(), await post.locator('figure').count()]; await s.close(); return [text, row.join('|'), ...count] }
  let [text, row, strong] = await party(3)
  assert.match(text, /管理画面で足した/); assert.match(text, /カレンダーのお知らせ/); assert.equal(strong, 1); assert.match(row, /満席.*\|.*残りわずか/s)
  assert.match((await party(12))[0], /管理画面で足した/)
  step('管理画面で直すと、Googleカレンダーの説明も変わる。権限がないとき、先に直されたときは止まる')

  // カレンダーがまだ古いままのページから、もう一度直せる。写真を足す
  gcal.events[1].description = gcal.events[1].description.replace('残りわずか', '満席'); await openParty(); await add(b, '写真'); await b.locator('.ad-field-all').getByLabel('写真を選ぶ', { exact: true }).setInputFiles(PHOTO); await field(b).locator('figure img').waitFor()
  await send(); await said(b, 'サイトとGoogleカレンダーが、同じ内容になりました'); assert.equal(gcal.writes, 2) // 文章は同じなので、書かない。ほかの日の「空き」だけが変わっても、止まらない
  // 取りこみのあと、ミューズが時間だけを直しても、太字と写真は残る
  take(muse, 3, { edited: now() + 60, time: [780, 840] }); take(other, 12)
  ;[text, row, strong] = await party(3); assert.match(text, /13時〜14時/); assert.equal(strong, 1); assert.equal((await party(3))[3], 1)
  // ミューズが文章を直したら、その文章が出る。写真は残る
  gcal.events[0].description = '公開：する\n空き：あり\n\nミューズが直した文章。'; take(muse, 3, { edited: now() + 60 })
  let photos; [text, row, , photos] = await party(3)
  assert.match(text, /ミューズが直した文章/); assert.doesNotMatch(text, /管理画面で足した|お知らせ/); assert.equal(photos, 1); assert.doesNotMatch(row.split('|')[0], /満席/)
  await openParty(); assert.match(await field(b).innerText(), /ミューズが直した文章。/); assert.equal(await field(b).locator('figure').count(), 1)
  // 下書きのあとにカレンダーが直されたら、つぎに開いて更新するときに、気づく
  await field(b).getByText('ミューズが直した文章。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('下書き。'); await save(b); await said(b, '下書きに保存しました')
  gcal.events[0].description += 'あとから。'; take(muse, 3, { edited: now() - 60 }); await openParty(); assert.match(await field(b).innerText(), /下書き。/)
  await send(); await said(b, 'カレンダーが、先に直されています'); await button(b, 'もどって、書き直す').click(); assert.equal(gcal.writes, 2)
  // カレンダーから消えた予定
  const [gone] = gcal.events.splice(0, 1); await send(false); await said(b, 'この予定が見つかりません'); await button(b, 'とじる').click(); gcal.events.unshift(gone)
  await button(b, '一覧へもどる').click()
  step('太字と写真は、時間だけの変更では消えない。文章はカレンダーの新しいほう。下書きの間の変更にも気づく')

  // ブラウザが前のカレンダーを覚えていても、開けば最新になる
  const old = JSON.stringify({ [iso(0)]: {}, [iso(2)]: { open: [600, 900], events: [{ title: '前の予定', time: null }] } })
  for (const name of ['calendar.html', 'index.html', 'guide.html', 'rental.html']) {
    const page = await wide.newPage(); page.on('pageerror', (e) => problems.push(e.message))
    await page.route('**/js/calendar-data.js', (r) => (r.request().resourceType() === 'script' ? r.fulfill({ contentType: 'text/javascript', body: `window.TEWATASHI_CALENDAR = ${old}` }) : r.continue()))
    await page.goto(root + name); await page.waitForTimeout(600)
    const seen = await page.evaluate(() => document.body.innerText)
    assert.doesNotMatch(seen, /前の予定|10時〜15時/, name); if (name === 'calendar.html') assert.match(seen, /新年会/)
    if (name === 'rental.html') assert.ok(await page.locator('#round-now').innerText())
    await page.close()
  }
  step('カレンダーは、開くたびに最新になる')

  const kept = saved()
  await assert.rejects(exportNews('127.0.0.1:1')); assert.equal(saved(), kept)
  step('つながらないときは、前の内容が残る')
  await button(b, 'ログアウト').click(); await button(b, 'Googleでログイン').waitFor(); await b.waitForTimeout(300); await shot(b, 'pc-0-login')
  assert.deepEqual(problems, [])
  step('ログアウト。画面のエラーなし')
} catch (e) {
  if (SHOTS) for (const [i, page] of browser.contexts().flatMap((c) => c.pages()).entries()) await page.screenshot({ path: `${SHOTS}/fail-${i}.png` }).catch(() => {})
  console.log('画面のエラー:', problems)
  throw e
} finally { await browser.close(); server.close() }
