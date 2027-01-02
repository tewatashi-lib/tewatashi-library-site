// 手元のエミュレーターで、会を下書きに戻す・中止する・公開し直すまでを通す。本番にも、本物のカレンダーにもつながらない
// カレンダーの取りこみは、本物と同じ tools/update_calendar.py を使う。うしろに 1〜9、A〜F（23 のようにいくつでも）と書くと、その部分だけを流す（同時に流して、早く終わらせる）
import assert from 'node:assert/strict'
import { readFileSync, rmSync } from 'node:fs'
import { addEditor, addKey, exportNews, gcal, OUT, readCalendar, serve } from '../scripts/serve.mjs'
import { allowGoogle, browser, button, events, fake, field, fits, LINE_END, login, menu, open, pc, phone, problems, publish, root, save, said, shot, SHOTS, step, sub, theDay } from './tools.mjs'

const DAY = 864e5, zero = Math.floor((Date.now() + 9 * 3600e3) / DAY) * DAY
const iso = (n) => new Date(zero + n * DAY).toISOString().slice(0, 10), md = (n) => `${Number(iso(n).slice(5, 7))}/${Number(iso(n).slice(8))}`
const at = (n, from, to) => ({ day: iso(n), start: { dateTime: `${iso(n)}T${from}:00+09:00` }, end: { dateTime: `${iso(n)}T${to}:00+09:00` } })
const old = Math.floor(Date.now() / 1000) - 86400
const show = (uid, summary, n, from, to, note, more = {}) => ({ uid, summary, ...at(n, from, to), description: `公開：する\n空き：あり${note && `\n\n${note}`}`, edited: old, ...more })
const NOTE = 'はじめの文章です。\n\nつぎの文章です。\n\n申し込み：https://example.com/form'
gcal.events = [
  ...[2, 3, 5, 9, 10, 12, 16].map((n) => ({ uid: `open-${n}`, summary: 'open day', ...at(n, '09:00', '20:00'), description: '', edited: old })),
  show('asa', '朝の会', 3, '10:00', '12:00', NOTE), show('hiru', '昼の会', 3, '13:00', '15:00', '昼の紹介です。', { description: '公開：する\n貸出時間：12:30〜15:30\n空き：満席\n\n昼の紹介です。' }),
  show('asa-2', '朝の会', 10, '10:00', '12:00', ''), show('asa-3', '朝の会', 16, '10:00', '12:00', ''),
  ...[2, 9, 16].map((n) => show('kaku', '書く会', n, '16:00', '18:00', '書く会の紹介です。', { series: true })),
  { uid: 'mae', summary: '【イベント】前からの会', ...at(12, '10:00', '11:00'), description: '前からの紹介です。', edited: old },
  show('kyo', '今日の会', 0, '00:30', '23:50', '今日の紹介です。'),
]
const real = (uid, n) => gcal.events.find((e) => e.uid === uid && (n === undefined || e.day === iso(n)))
rmSync(OUT, { recursive: true, force: true })
await addEditor('editor@example.com'); await addKey(); await readCalendar()
// 本物の取りこみは、1〜2分かかる。ここでも少し待って、すぐあとの知らせを読めるようにする
const files = {} // 中身を差しかえるファイル
const late = { on: false, hold: null } // on は、カレンダーの読みこみが、まだ前のまま。hold は、読みこみを終わらせないで待つ
const server = await serve(undefined, files, async () => { await new Promise((r) => setTimeout(r, 1500)); await late.hold; await Promise.all([!late.on && readCalendar(), exportNews()]) })
const part = (n) => !process.argv[2] || process.argv[2].includes(n)
const store = `http://127.0.0.1:${8187 + Number(process.env.CMS_TEST)}/v1/projects/demo-tewatashi/databases/(default)/documents`

try {
  const wide = await browser.newContext(pc); await fake(wide)
  const mobile = await browser.newContext(phone); await fake(mobile)
  const b = await open(wide, `${root}admin/`); await login(b, 'editor@example.com')
  const list = events(b), row = (name, n) => list.filter({ hasText: name }).filter({ hasText: md(n) })
  const dialog = b.locator('.ad-dialog'), press = (name) => dialog.getByRole('button', { name, exact: true }).click()
  let granted = false // Googleの確認画面は、はじめの1回だけ出る
  const first = (name) => { if (granted) return press(name); granted = true; return allowGoogle(b, () => press(name)) }
  const goto = async (name, n) => { await row(name, n).click(); await field(b).waitFor() }
  const badge = async (name, n, label) => { await row(name, n).getByText(label, { exact: true }).waitFor(); return (await row(name, n).innerText()).replace(/\s+/g, ' ') }
  const settled = () => b.locator('button', { hasText: 'カレンダーを読みこむ' }).waitFor({ state: 'attached' }) // 「カレンダーを読みこむ」が自動で動いて、終わるまで（動いているあいだは「読みこみ中…」）
  const load = async () => { await button(b, 'カレンダーを読みこむ').click(); await settled(); await b.waitForTimeout(300) }
  const lower = async (name, n) => { await goto(name, n); await button(b, '下書きに戻す').click(); await first('下書きに戻す'); await said(b, '下書きに戻しました'); await settled(); await badge(name, n, '下書き') }
  // 中止のあとに出る、便りの窓。知らせないで、とじる
  const untold = async () => { await said(b, 'てわたし便りで、伝えなくて大丈夫ですか？'); await press('伝えなくて大丈夫'); await said(b, 'お知らせは出していません') }
  // サイトの「開館日・イベント」。hash があれば、その記事を開く
  const look = async (hash = '', context = wide, base = root) => {
    const page = await open(context, `${base}calendar.html${hash}`); await page.waitForTimeout(700)
    const rows = (await page.locator('#event-list .ev-open').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')), sheet = page.locator('dialog[open]')
    const text = await sheet.count() ? await sheet.innerText() : ''
    return { page, rows, text, url: page.url() }
  }
  const has = (rows, name) => rows.filter((t) => t.includes(name)).length
  const close = async (r) => { await r.page.close(); return r }
  // 「てわたしを借りる」の、その日の予約
  const rental = async (n) => {
    const page = await open(wide, `${root}rental.html`); await page.waitForTimeout(500)
    const text = await page.evaluate((day) => { const days = window.TEWATASHI_POST.withNotices(window.TEWATASHI_CALENDAR, window.TEWATASHI_CMS.notices); return JSON.stringify(days[day]) }, iso(n))
    await page.close(); return JSON.parse(text)
  }

  // ---- 下書きに戻す
  await button(b, 'イベント').click(); await list.first().waitFor()
  assert.equal(await list.count(), 9); await said(b, 'これから 9件')
  const links = {}; let r
  for (const [name, n] of [['朝の会', 3], ['昼の会', 3]]) { const r = await close(await look(`#event-${iso(n)}-${name === '朝の会' ? 1 : 2}`)); assert.match(r.text, new RegExp(name)); links[name] = r.url.split('#')[1]; assert.match(links[name], /-e[0-9a-z]+$/) }
  if (part(1)) {
  await goto('昼の会', 3)
  await said(b, 'この日を、サイトから下げる')
  // ボタンの説明は、いつも出ている。低い画面（800px）でも、下まで見える
  for (const [name, note] of [['下書きに戻す', /サイトからすぐ消えます。内容はこの画面に残り/], ['中止する', /その日が過ぎるまで、サイトに「中止になりました」と出ます/]]) { const text = b.locator(`[id="${await button(b, name).getAttribute('aria-describedby')}"]`), at = await text.boundingBox(); assert.match(await text.innerText(), note); assert.ok(at.y + at.height <= 800, `${name} ${at.y + at.height}`) }
  await shot(b, 'plan-1-editor')
  await button(b, '下書きに戻す').click(); await said(b, '下書きに戻しますか？'); await said(b, '「満席」の会です'); await said(b, '「てわたしを借りる」には、名前なしの「予約あり」と出ます'); await b.waitForTimeout(200); await shot(b, 'plan-2-ask')
  await press('やめておく'); await button(b, '一覧へもどる').click()
  await goto('朝の会', 3); await button(b, '下書きに戻す').click()
  assert.equal(await dialog.getByText('この日から先の全部（3日）').count(), 1)
  // 権限がないアカウント。何も変わらない
  gcal.role = 'reader'; await first('下書きに戻す'); await said(b, '図書館のGoogleカレンダーを直せません'); await button(b, 'とじる').click(); assert.equal(gcal.writes, 0); gcal.role = 'owner'
  await button(b, '下書きに戻す').click(); await press('下書きに戻す'); await said(b, '下書きに戻しました')
  // だれでも見られるカレンダーには、名前も紹介も残さない。紹介は、残る日のうち、いちばん早い日に写す
  assert.deepEqual([real('asa').summary, real('asa').description], ['貸切', '公開：しない']); assert.match(real('asa-2').description, /はじめの文章です/); assert.doesNotMatch(real('asa-3').description, /はじめの/)
  // カレンダーの取りこみを待たずに、サイトから消える
  r = await look(); assert.equal(has(r.rows, '朝の会'), 2); assert.equal(has(r.rows, '昼の会'), 1); await close(r)
  await settled(); assert.match(await badge('朝の会', 3, '下書き'), /朝の会 10時〜12時/); await said(b, '下書き 1件'); await b.waitForTimeout(200); await shot(b, 'plan-3-list')
  for (const loaded of [false, true]) {
    if (loaded) await load()
    r = await close(await look(`#event-${iso(3)}-2`)); assert.match(r.text, /昼の会/, '番号がずれた') // 前に送った番号のアドレス
    r = await close(await look(`#${links['昼の会']}`)); assert.match(r.text, /昼の会/)
    for (const hash of [links['朝の会'], `event-${iso(3)}-1`]) { r = await close(await look(`#${hash}`)); assert.match(r.text, /いま載せていません/); assert.doesNotMatch(r.text, /朝の会/) }
    const day = await rental(3); assert.deepEqual(day.busy, [[600, 720], [750, 930]]); assert.deepEqual(day.uses.map((u) => u.event), [undefined, 0])
  }
  r = await look(`#event-${iso(10)}-1`); assert.match(r.text, /はじめの文章です/); assert.doesNotMatch(r.text, new RegExp(`${Number(iso(3).slice(5, 7))}月${Number(iso(3).slice(8))}日`)); await close(r)
  const notices = await (await fetch(`${store}/notices`)).text(); assert.match(notices, /asa/); assert.doesNotMatch(notices, /朝の会|はじめの/)
  assert.equal((await fetch(`${store}/plans`)).status, 403)
  step('下書きに戻す。サイトからすぐ消え、場所はおさえたまま。名前は、どこにも残らない。ほかの会のアドレスはずれない')

  // ---- 下書きのまま直して、公開し直す
  await goto('朝の会', 3); await said(b, 'サイトには出ていません。場所はおさえてあります'); await fits(b, '下書きの会'); await shot(b, 'plan-4-draft')
  assert.match(await field(b).innerText(), /はじめの文章です。[\s\S]*つぎの文章です。/)
  await field(b).getByText('つぎの文章です。').click(); await b.keyboard.press(LINE_END); await b.keyboard.press('ControlOrMeta+b'); await b.keyboard.type('太い字。'); await b.keyboard.press('ControlOrMeta+b')
  await b.locator('.ad-tiles').getByRole('button', { name: '写真', exact: true }).click(); await b.locator('.ad-field-all').getByLabel('写真を選ぶ', { exact: true }).setInputFiles('../assets/images/photo-table.jpg'); await field(b).locator('figure img').waitFor(); await b.getByLabel('写真の説明').fill('大きな机')
  await b.locator('.ad-tiles').getByRole('button', { name: '動画', exact: true }).click(); await b.getByLabel('YouTubeのアドレス').fill('https://youtu.be/dQw4w9WgXcQ'); await button(b, '決める').click(); await field(b).locator('.ad-video').waitFor()
  await save(b); await said(b, 'サイトには、まだ出ていません'); r = await close(await look()); assert.equal(has(r.rows, '朝の会'), 2)
  // 下書きのあいだに、同じ時間に予約が入った
  gcal.events.push({ uid: 'kari', summary: '貸切', ...at(3, '11:00', '12:00'), description: '', edited: old })
  const before = gcal.writes
  await b.locator('.ad-bar').getByRole('button', { name: '公開する' }).click(); await said(b, 'サイトに公開しますか？'); await press('公開する')
  await said(b, '「貸切」（11:00〜12:00）と、時間が重なっています'); await shot(b, 'plan-5-overlap'); assert.equal(gcal.writes, before)
  await press('やめておく'); assert.equal(gcal.writes, before); gcal.events.pop()
  await publish(b); assert.equal(real('asa').summary, '朝の会'); assert.match(real('asa').description, /^公開：する\n空き：あり\n\nはじめの文章です。\n\nつぎの文章です。太い字。\n\n［写真1：大きな机］\n\n動画：https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ\n\n申し込み：https:\/\/example\.com\/form$/)
  await settled(); await badge('朝の会', 3, '紹介あり')
  r = await look(`#${links['朝の会']}`); assert.match(r.text, /太い字/); assert.equal(await r.page.locator('dialog figure img').count(), 1); assert.equal(await r.page.locator('dialog iframe').count(), 1); await close(r)
  assert.equal((await rental(3)).events.length, 2)
  step('下書きのまま直して、公開し直す。時間の重なりは知らせる。アドレスは前と同じ')

  // ---- カレンダーで文章が直されても、写真と動画は残る
  const edit = async (from, to) => { for (const e of gcal.events.filter((x) => x.summary === '朝の会')) Object.assign(e, { description: e.description.replace(from, to), edits: (e.edits || 0) + 1, edited: Math.floor(Date.now() / 1000) + 1 }); await readCalendar(); await new Promise((r) => setTimeout(r, 1500)) }
  await edit('はじめの文章です。', 'はじめの文章を、ミューズが直しました。')
  r = await look(`#${links['朝の会']}`); assert.match(r.text, /ミューズが直しました。[\s\S]*つぎの文章です。太い字。/); assert.deepEqual([await r.page.locator('dialog .post b', { hasText: '太い字' }).count(), await r.page.locator('dialog figure img').count(), await r.page.locator('dialog iframe').count()], [1, 1, 1]); assert.doesNotMatch(r.text, /写真1/); await close(r)
  await edit(/動画：.*\n\n/, '')
  r = await look(`#${links['朝の会']}`); assert.equal(await r.page.locator('dialog iframe').count(), 1); await close(r)
  await b.reload(); await button(b, 'イベント').click(); await list.first().waitFor(); await goto('朝の会', 3)
  await said(b, 'つぎの行が消されています'); assert.match(await b.locator('.ad-lost li').innerText(), /^動画：/); assert.equal(await field(b).locator('.ad-video').count(), 1); await b.locator('.ad-lost').scrollIntoViewIfNeeded(); await shot(b, 'plan-6-lost')
  await button(b, 'サイトからも消す').click(); await field(b).locator('figure img').waitFor(); assert.deepEqual([await field(b).locator('.ad-video').count(), await field(b).locator('figure').count(), await b.locator('.ad-lost').count()], [0, 1, 0])
  await b.locator('.ad-bar').getByRole('button', { name: '更新する' }).click(); await allowGoogle(b, () => press('更新する')); await said(b, 'サイトとGoogleカレンダーが、同じ内容になりました')
  // 前の内容に戻す
  await goto('朝の会', 3); await menu(b, '前の内容に戻す', ''); await dialog.locator('.ad-version').first().waitFor(); await shot(b, 'plan-7-versions'); await dialog.locator('.ad-version').first().click()
  await field(b).locator('.ad-video').waitFor(); assert.match(await field(b).innerText(), /はじめの文章です。/); await publish(b, '更新する')
  r = await look(`#${links['朝の会']}`); assert.match(r.text, /はじめの文章です。/); assert.equal(await r.page.locator('dialog iframe').count(), 1); await close(r)
  step('カレンダーで直された段落だけが変わる。消された動画は、残して聞く。前の内容に戻せる')
  }
  if (part(2)) {

  // ---- 中止。くり返しの予定は、その日だけ
  await goto('書く会', 9); await button(b, '中止する').click(); await said(b, '中止しますか？'); await shot(b, 'plan-8-cancel'); await first('中止する'); await said(b, '中止にしました'); await untold()
  assert.deepEqual([2, 9, 16].map((n) => real('kaku', n).status), [undefined, 'cancelled', undefined])
  for (const loaded of [false, true]) {
    if (loaded) await settled()
    r = await look(`#event-${iso(9)}-1`, mobile, sub); assert.match(r.text, /書く会[\s\S]*この日の会は、中止になりました/); assert.doesNotMatch(r.text, /書く会の紹介です/); assert.equal(r.rows.filter((t) => /書く会.*中止になりました/.test(t)).length, 1); await fits(r.page, '中止の記事')
    if (loaded) { await shot(r.page, 'plan-site-cancel'); await r.page.locator('#sheet-close').click(); await r.page.locator('#event-list').scrollIntoViewIfNeeded(); await shot(r.page, 'plan-site-list') }
    await close(r); assert.equal((await rental(9)).busy, undefined)
  }
  r = await close(await look(`#event-${iso(2)}-1`)); assert.match(r.text, /書く会の紹介です/); assert.doesNotMatch(r.text, /中止/)
  await badge('書く会', 9, '中止'); await b.locator('.ad-filter').getByRole('button', { name: '中止', exact: true }).click(); assert.equal(await list.count(), 1); await button(b, 'すべて').last().click()
  // 元に戻す。消した予定を戻せないときは、入れ直す
  gcal.purged = true; gcal.events.push({ uid: 'kyuka', summary: '図書館お休み', day: iso(9), start: { date: iso(9) }, end: { date: iso(10) }, description: '', edited: old })
  await goto('書く会', 9); await said(b, 'サイトに「中止になりました」と出ています'); await shot(b, 'plan-9-cancelled')
  assert.doesNotMatch(await b.getByRole('group', { name: 'この日の空き' }).innerText(), /中止/) // 中止の言葉が「空き」に入ると、開催に戻したあとも、カレンダーとサイトに残る
  await b.locator('.ad-bar').getByRole('button', { name: '開催に戻す' }).click(); await press('開催に戻す'); await said(b, '図書館のお休みの日です'); await press('このまま開催に戻す'); await said(b, '開催に戻しました')
  const made = gcal.events.find((e) => e.summary === '書く会' && e.day === iso(9) && e.status !== 'cancelled'); assert.match(made.description, /書く会の紹介です/); assert.doesNotMatch(made.description, /中止/); assert.doesNotMatch(await (await fetch(`${store}/published`, { headers: { authorization: 'Bearer owner' } })).text(), /中止になりました/); assert.equal(made.start.dateTime, `${iso(9)}T16:00:00+09:00`)
  gcal.purged = false; gcal.events = gcal.events.filter((e) => e.uid !== 'kyuka'); await settled(); await load(); await badge('書く会', 9, '紹介あり')
  r = await close(await look(`#event-${iso(9)}-1`)); assert.match(r.text, /書く会の紹介です/); assert.doesNotMatch(r.text, /中止/)
  step('中止。その日だけが「中止になりました」になり、場所があく。開催に戻す。お休みの日は知らせる')

  // ---- 下書きのあいだに、カレンダーが変わった
  await lower('昼の会', 3); assert.equal(real('hiru').description, '公開：しない\n貸出時間：12:30〜15:30')
  Object.assign(real('hiru'), at(5, '14:00', '16:00'), { edits: 9, edited: Math.floor(Date.now() / 1000) + 5 }); await load()
  assert.match(await badge('昼の会', 5, '下書き'), /カレンダーで、.*14:00〜16:00 に変わりました/); await shot(b, 'plan-10-moved')
  await goto('昼の会', 5); await b.locator('.ad-bar').getByRole('button', { name: '公開する' }).click(); await press('公開する'); await said(b, '「貸出時間：12:30〜15:30」は前のままです'); await press('このまま公開する'); await said(b, '公開しました。1〜2分で'); assert.equal(real('hiru').summary, '昼の会'); await settled()
  r = await close(await look(`#${links['昼の会']}`)); assert.match(r.text, /昼の会/); assert.match(r.text, new RegExp(`${Number(iso(5).slice(8))}日`)) // 前のアドレスで、新しい日が開く
  // ミューズが「公開：する」にした。勝手には出さない
  await lower('昼の会', 5); Object.assign(real('hiru'), { summary: '昼の会', description: '公開：する\n\nミューズの新しい紹介。', edits: 20, edited: Math.floor(Date.now() / 1000) + 120 }); await load()
  assert.match(await badge('昼の会', 5, '下書き'), /「公開：する」になりました。まだ出していません/); r = await close(await look()); assert.equal(has(r.rows, '昼の会'), 0)
  await goto('昼の会', 5); await said(b, '出してよければ、「公開する」を押してください'); await publish(b); await settled()
  r = await close(await look(`#${links['昼の会']}`)); assert.match(r.text, /昼の会/)
  // カレンダーから消された。公開すると、入れ直す
  await lower('昼の会', 5); real('hiru').status = 'cancelled'; await load(); await badge('昼の会', 5, '下書き'); await goto('昼の会', 5); await publish(b); assert.equal(real('hiru').status, 'confirmed'); assert.equal(real('hiru').summary, '昼の会'); await settled()
  step('下書きのあいだに、日時が変わった・公開された・消された')

  }
  if (part(3)) {
  // ---- うまくいかなかったとき
  const hiru = real('hiru').day === iso(3) ? 3 : 5
  gcal.broken = 'PATCH'; await goto('昼の会', hiru); await button(b, '下書きに戻す').click(); await first('下書きに戻す'); await said(b, 'カレンダーに書けていません'); await button(b, 'とじる').click()
  assert.equal(real('hiru').summary, '昼の会'); r = await close(await look()); assert.equal(has(r.rows, '昼の会'), 1)
  await button(b, '一覧へもどる').click(); await badge('昼の会', hiru, '途中で止まりました'); await goto('昼の会', hiru); await said(b, '途中で止まっています'); gcal.broken = ''
  await button(b, '下書きに戻す').click(); await press('下書きに戻す'); await said(b, '下書きに戻しました'); await settled(); await badge('昼の会', hiru, '下書き')
  await goto('昼の会', hiru); await publish(b); assert.equal(real('hiru').summary, '昼の会'); await settled()
  // Firestoreにつながらない。カレンダーを書きかえる前に止まる
  const writes = gcal.writes; await b.route('**/documents:commit*', (x) => x.abort()); await goto('昼の会', hiru); await button(b, '下書きに戻す').click(); await press('下書きに戻す'); await b.locator('.ad-bar, .ad-warn, [role=alert]').getByText(/できません|もう一度/).first().waitFor(); assert.equal(gcal.writes, writes)
  await b.unroute('**/documents:commit*'); await button(b, 'とじる').click(); await button(b, '一覧へもどる').click(); await badge('昼の会', hiru, '紹介あり')
  step('カレンダーに書けなかったときは、サイトは前のまま。もう一度押すと続きから。つながらないときは、何も変えない')

  // ---- この日から先の全部。場所もあける。前からの書き方の予定。消す
  await goto('朝の会', 10); await button(b, '下書きに戻す').click(); await press('この日から先の全部（2日）'); await press('場所もあける'); await said(b, '「てわたしを借りる」では、空きになります'); await press('下書きに戻す'); await said(b, '下書きに戻しました')
  assert.deepEqual(['asa', 'asa-2', 'asa-3'].map((uid) => real(uid).status), [undefined, 'cancelled', 'cancelled']); await settled(); await badge('朝の会', 10, '下書き'); await badge('朝の会', 16, '下書き'); assert.equal((await rental(10)).busy, undefined)
  await lower('前からの会', 12); await goto('前からの会', 12); await publish(b); assert.deepEqual([real('mae').summary, real('mae').description], ['【イベント】前からの会', '前からの紹介です。']); await settled()
  await lower('前からの会', 12); await goto('前からの会', 12); await button(b, 'この下書きを消す').click(); await said(b, 'おさえてある場所も、あきます'); await press('消す'); await said(b, '消しました'); assert.equal(real('mae').status, 'cancelled'); await settled(); await row('前からの会', 12).waitFor({ state: 'detached' })
  // ただ消す中止 → 下書きにする → 公開
  await goto('書く会', 16); await button(b, '中止する').click(); await press('何も出さない'); await said(b, 'サイトから、すぐに消えます。Googleカレンダーの予定は消えて'); await press('中止する'); await said(b, '中止にしました。サイトには出ていません'); await untold(); await settled(); await list.first().waitFor(); assert.equal(await row('書く会', 16).count(), 0)
  r = await close(await look(`#event-${iso(16)}-2`)); assert.match(r.text, /いま載せていません/, `${r.text}\n${JSON.stringify(gcal.events.filter((e) => e.summary === '書く会'))}\n${await (await fetch(`${store}/notices`)).text()}`); assert.equal(has(r.rows, '中止'), 0, r.rows.join('\n'))
  await b.locator('.ad-filter').getByRole('button', { name: '中止', exact: true }).click(); await badge('書く会', 16, '消した会'); await goto('書く会', 16); await button(b, '下書きに戻す').click(); await said(b, '下書きにしました'); await button(b, 'すべて').last().click(); await badge('書く会', 16, '下書き')
  await goto('書く会', 16); await said(b, '場所はおさえていません'); await publish(b); assert.equal(real('kaku', 16).status, 'confirmed'); await settled()
  step('先の全部をまとめて下げる。前からの書き方の予定も、元のまま戻る。消す')

  // ---- スマホ。今日の会
  const a = await open(mobile, `${sub}admin/`); await login(a, 'editor@example.com'); await button(a, 'イベント').click(); await events(a).first().waitFor(); await fits(a, 'スマホの一覧'); await shot(a, 'plan-phone-list')
  await events(a).filter({ hasText: '今日の会' }).click(); await field(a).waitFor(); await button(a, 'そのほかの操作').click(); await said(a, 'その日が過ぎるまで、サイトに「中止になりました」と出ます'); await fits(a, 'スマホの「…」'); await shot(a, 'plan-phone-menu'); await a.locator('.ad-dialog').getByRole('button', { name: '中止する', exact: true }).click(); await said(a, '今日の会です'); await fits(a, 'スマホの中止'); await shot(a, 'plan-phone-cancel')
  await allowGoogle(a, () => a.locator('.ad-dialog').getByRole('button', { name: '中止する', exact: true }).click()); await said(a, '中止にしました'); assert.equal(real('kyo').status, 'cancelled'); await said(a, '便りだけでは、間に合わないかもしれません'); await fits(a, 'スマホの中止のあとの便り'); await a.locator('.ad-dialog').getByRole('button', { name: '伝えなくて大丈夫', exact: true }).click(); await said(a, 'お知らせは出していません')
  await a.getByText('更新しました', { exact: true }).waitFor(); await events(a).filter({ hasText: '今日の会' }).click(); await said(a, '「中止になりました」と出ています'); await a.waitForTimeout(300); await fits(a, 'スマホの中止した会'); await shot(a, 'plan-phone-cancelled')
  await menu(a, 'この会を一覧から消す', '消す'); await said(a, '消しました'); r = await close(await look('', mobile, sub)); assert.equal(has(r.rows, '今日の会'), 0)
  step('スマホで中止する。今日の会は、確かめる')
  }

  // ---- 下書きをリンクで共有する。見る人は、ログインしていない
  if (part(4)) {
  await wide.grantPermissions(['clipboard-read', 'clipboard-write'])
  const stranger = await browser.newContext(phone); await fake(stranger)
  const visit = async (url, context = stranger) => { const page = await open(context, url); await page.locator('dialog[open] h2').filter({ hasNotText: '開いています' }).waitFor(); return { page, text: await page.locator('dialog[open]').innerText(), close: () => page.close() } }
  const read = async (url) => { const v = await visit(url); await v.close(); return v.text }
  const address = () => b.getByLabel('確認用のアドレス').inputValue()
  const share = () => menu(b, '下書きをリンクで共有', '')
  const shut = async () => { await press('とじる') }
  await goto('朝の会', 3); await field(b).getByText('つぎの文章です。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('共有の直し。')
  await button(b, 'プレビュー').click(); await shot(b, 'share-1-preview'); await button(b, 'リンクで共有').click(); await shot(b, 'share-2-make'); await press('リンクを作る'); await b.getByLabel('確認用のアドレス').waitFor()
  const one = await address(); assert.match(one, /\/calendar\.html\?preview=[\w-]{32}$/); await press('コピー'); await said(b, 'コピーしました'); assert.equal(await b.evaluate(() => navigator.clipboard.readText()), one); await shot(b, 'share-3-made')
  let v = await visit(one); assert.match(v.text, /確認用のページです。いまサイトに出ている内容とは、ちがう[\s\S]*\d+月\d+日 \d+時.*の内容[\s\S]*10時〜12時[\s\S]*朝の会[\s\S]*つぎの文章です。共有の直し[\s\S]*ほかの日/); for (const n of [10, 16]) assert.match(v.text, new RegExp(`${Number(iso(n).slice(5, 7))}月${Number(iso(n).slice(8))}日（.）　10時〜12時`))
  assert.equal(await v.page.locator('meta[name=robots]').getAttribute('content').then((c) => c.includes('noindex')), true); await fits(v.page, '確認用のページ'); await shot(v.page, 'share-4-phone'); await v.close()
  v = await visit(one, wide); await shot(v.page, 'share-5-pc'); await button(v.page, 'とじる').click(); assert.equal(await v.page.locator('dialog[open]').count(), 0); await v.close()
  // サイトとカレンダーは、変わらない
  r = await close(await look(`#${links['朝の会']}`)); assert.match(r.text, /つぎの文章です/); assert.doesNotMatch(r.text, /共有の直し|確認用/); assert.equal(gcal.writes, 0)
  await exportNews(); await close(await look())
  step('リンクを作る。ログインしていない人が、サイトと同じ窓で見られる。サイトは変わらない')

  // 書きかけは、新しくするまで入らない
  await shut(); await button(b, '編集に戻る').click(); await field(b).getByText('共有の直し。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('二度目。')
  await share(); await said(b, '書きかけの直しは、まだリンクに入っていません'); await shot(b, 'share-6-old'); assert.doesNotMatch(await read(one), /二度目/)
  await press('リンクの中身を新しくする'); await b.getByText('まだリンクに入っていません').waitFor({ state: 'detached' }); assert.equal(await address(), one); assert.match(await read(one), /二度目/); await shut()
  // 下書きに戻しても、見られる。サイトには出ない
  await button(b, '下書きに戻す').click(); await said(b, '確認用のリンクは、そのまま見られます'); await first('下書きに戻す'); await said(b, '下書きに戻しました'); await settled(); await badge('朝の会', 3, '下書き')
  assert.match(await read(one), /公開前の確認用のページです[\s\S]*朝の会[\s\S]*二度目/); r = await close(await look(`#${links['朝の会']}`)); assert.match(r.text, /いま載せていません/)
  step('書きかけは、新しくするまで入らない。下書きに戻した会も、リンクなら見られる')

  // ほかの日のリンクは別。共通の紹介は、両方が新しくなる
  await goto('朝の会', 10); await share(); await said(b, 'この会の、ほかの日のリンク'); await press('リンクを作る'); await b.getByLabel('確認用のアドレス').waitFor(); const two = await address(); assert.notEqual(two, one); await shot(b, 'share-7-days'); await shut()
  await field(b).getByText('二度目。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('両方の日。'); await save(b); await said(b, '下書きに保存しました')
  const day = (n) => new RegExp(`${Number(iso(n).slice(5, 7))}月${Number(iso(n).slice(8))}日（.）`)
  for (const [url, n] of [[one, 3], [two, 10]]) { const text = await read(url); assert.match(text, /両方の日/); assert.match(text, day(n)) }
  await button(b, '一覧へもどる').click()
  // カレンダーで時間が変わった。リンクは、知らせて、新しくできる
  Object.assign(real('asa'), at(3, '11:00', '13:00'), { edits: 9, edited: Math.floor(Date.now() / 1000) + 5 }); await load(); await goto('朝の会', 3); await share(); await said(b, 'カレンダーで、時間か名前が変わりました'); assert.match(await read(one), /10時〜12時/)
  await press('リンクの中身を新しくする'); await b.getByText('時間か名前が変わりました').waitFor({ state: 'detached' }); assert.match(await read(one), /11時〜13時/); await shut(); await button(b, '一覧へもどる').click()
  step('リンクは1日ごと。共通の紹介は両方が新しくなる。時間が変わったら知らせる')

  // 中止すると、その日のリンクだけが止まる。中止の会では、リンクは作れない
  await goto('朝の会', 10); await button(b, '中止する').click(); await said(b, '確認用のリンクは止まります'); await first('中止する'); await said(b, '中止にしました'); await untold(); await settled()
  assert.match(await read(two), /このリンクは、いま使えません/); assert.match(await read(one), /両方の日/)
  await goto('朝の会', 10); assert.equal(await button(b, 'リンクで共有').count(), 0); await button(b, 'プレビュー').click(); assert.equal(await button(b, 'リンクで共有').count(), 0); await button(b, '編集に戻る').click(); await button(b, '一覧へもどる').click()
  // 下書きを消しても、止まる
  await goto('朝の会', 3); await button(b, 'この下書きを消す').click(); await press('消す'); await said(b, '消しました'); await settled(); assert.match(await read(one), /いま使えません/)
  // 自分で止める
  await goto('昼の会', 3); await share(); await press('リンクを作る'); await b.getByLabel('確認用のアドレス').waitFor(); const three = await address(); assert.match(await read(three), /昼の紹介です/)
  const cut = await browser.newContext(phone); await fake(cut); await cut.route('**/documents/previews/**', (x) => x.abort()); v = await visit(three, cut); assert.match(v.text, /読みこめませんでした/); await v.close(); await cut.close()
  await press('止める'); await b.getByRole('button', { name: 'リンクを止める', exact: true }).click(); await b.getByRole('button', { name: 'リンクを作る', exact: true }).waitFor(); assert.match(await read(three), /いま使えません/); assert.match(await read(`${root}calendar.html?preview=x`), /いま使えません/)
  // 日にちが動いた会は、前の日のリンクを、新しい日に直せる
  await press('リンクを作る'); await b.getByLabel('確認用のアドレス').waitFor(); const five = await address(); await shut(); await button(b, '一覧へもどる').click()
  Object.assign(real('hiru'), at(5, '13:00', '15:00'), { edits: 9, edited: Math.floor(Date.now() / 1000) + 5 }); await load(); await goto('昼の会', 5); await share(); await said(b, `カレンダーで、日にちが変わりました。リンクは、前の${Number(iso(3).slice(5, 7))}月${Number(iso(3).slice(8))}日のままです`); await shot(b, 'share-10-moved'); assert.equal(await address(), five); assert.match(await read(five), day(3))
  await press('リンクの中身を新しくする'); await b.getByText('日にちが変わりました').waitFor({ state: 'detached' }); assert.match(await read(five), day(5)); await shut(); await button(b, '一覧へもどる').click()
  // カレンダーで直接消された会。編集画面は開けないので、一覧の下から止める
  gcal.events.splice(gcal.events.indexOf(real('hiru')), 1); await load(); assert.equal(await row('昼の会', 5).count(), 0); assert.match(await read(five), /昼の紹介です/)
  await b.getByText('共有中のリンク 1件', { exact: true }).click(); await said(b, 'この日の予定が、カレンダーにありません'); await b.locator('.ad-shared').scrollIntoViewIfNeeded(); await shot(b, 'share-11-list'); await b.locator('.ad-shared').getByRole('button', { name: /昼の会のリンクを止める/ }).click(); await press('リンクを止める'); await said(b, 'リンクを止めました'); await b.locator('.ad-shared').waitFor({ state: 'detached' }); assert.match(await read(five), /いま使えません/)
  step('日にちが動いた会のリンクを直す。カレンダーで消された会のリンクを、一覧から止める')
  step('中止・消す・止めるで、リンクが開けなくなる。つながらないときは、そう出す')
  // スマホで作る
  const a = await open(mobile, `${sub}admin/`); await login(a, 'editor@example.com'); await button(a, 'イベント').click(); await events(a).filter({ hasText: '今日の会' }).click(); await field(a).waitFor()
  await button(a, 'そのほかの操作').click(); await a.locator('.ad-dialog').getByRole('button', { name: 'プレビュー', exact: true }).count(); await a.locator('.ad-dialog').getByRole('button', { name: '下書きをリンクで共有', exact: true }).click()
  await a.locator('.ad-dialog').getByRole('button', { name: 'リンクを作る', exact: true }).click(); const four = await a.getByLabel('確認用のアドレス').inputValue(); await a.waitForTimeout(300); await fits(a, 'スマホの共有'); await shot(a, 'share-8-phone'); assert.match(await read(four), /今日の紹介です/)
  await a.locator('.ad-dialog').getByRole('button', { name: 'とじる', exact: true }).click(); await button(a, 'プレビュー').click(); await fits(a, 'スマホのプレビュー'); await shot(a, 'share-9-phone-preview')
  step('スマホでリンクを作る')
  }

  const goPublic = async (name = '公開する') => { await b.locator('.ad-bar').getByRole('button', { name }).click(); await first(name) }
  const soon = () => Math.floor(Date.now() / 1000) + 5
  const plainStore = async (path) => (await fetch(`${store}/${path}`, { headers: { authorization: 'Bearer owner' } })).text()
  // ---- 下書きのあいだに、カレンダーの予定が直された
  if (part(5)) {
  // 名前が「貸切」のまま「公開：する」になった。公開すると、元の名前と紹介に戻る
  await lower('朝の会', 3); Object.assign(real('asa'), { description: '公開：する', edits: 9, edited: soon() }); await load()
  assert.match(await badge('朝の会', 3, '下書き'), /「公開：する」になりました。まだ出していません/); r = await close(await look()); assert.equal(has(r.rows, '朝の会'), 2)
  await goto('朝の会', 3); await said(b, '出してよければ、「公開する」を押してください'); await goPublic(); await said(b, '公開しました。1〜2分で'); assert.equal(real('asa').summary, '朝の会'); assert.match(real('asa').description, /^公開：する\n空き：あり\n\nはじめの文章です。/); await settled(); await badge('朝の会', 3, '紹介あり')
  step('「貸切」のまま「公開：する」にされても、公開すると元の名前で出る')

  // 画面を開いたあとに、カレンダーで直された。見せてから下げて、新しい内容を残す
  await goto('昼の会', 3); await field(b).getByText('昼の紹介です。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('書きかけ。')
  Object.assign(real('hiru'), { description: '公開：する\n貸出時間：12:30〜15:30\n空き：残りわずか\nこの日のお知らせ：持ち物は筆記用具\n\n昼の紹介です。\n\nミューズの足した話。', edits: 30, edited: soon() })
  const before = gcal.writes; await button(b, '下書きに戻す').click(); await press('下書きに戻す'); await said(b, 'カレンダーが、先に直されています'); assert.match(await b.locator('.ad-old').inputValue(), /残りわずか[\s\S]*筆記用具[\s\S]*ミューズの足した話/); await shot(b, 'gap-1-ahead')
  await press('やめておく'); assert.equal(gcal.writes, before); assert.equal(real('hiru').summary, '昼の会')
  await button(b, '下書きに戻す').click(); await press('下書きに戻す'); await press('このまま下書きに戻す'); await said(b, '下書きに戻しました'); await settled(); await badge('昼の会', 3, '下書き')
  await goto('昼の会', 3); await said(b, 'ミューズの足した話。'); await said(b, '持ち物は筆記用具'); assert.equal(await b.getByRole('group', { name: 'この日の空き' }).getByRole('button', { name: '残りわずか' }).getAttribute('aria-pressed'), 'true')
  await goPublic(); await said(b, '公開しました。1〜2分で'); assert.match(real('hiru').description, /空き：残りわずか\n[\s\S]*この日のお知らせ：持ち物は筆記用具[\s\S]*昼の紹介です。[\s\S]*ミューズの足した話。/); await settled()
  step('下げる直前にカレンダーで直されていたら、見せてから進む。新しい内容は残る')

  // 場所の予定を、ほかの日に動かした。「空き」とお知らせも、いっしょに動く
  await lower('昼の会', 3); Object.assign(real('hiru'), at(5, '13:00', '15:00'), { edits: 40, edited: soon() }); await load(); await goto('昼の会', 5)
  assert.equal(await b.getByRole('group', { name: 'この日の空き' }).getByRole('button', { name: '残りわずか' }).getAttribute('aria-pressed'), 'true'); await said(b, '持ち物は筆記用具')
  await goPublic(); await said(b, '公開しました。1〜2分で'); assert.match(real('hiru').description, /空き：残りわずか\n[\s\S]*この日のお知らせ：持ち物は筆記用具/); await settled()
  // おさえてあった予定が、ほかの予約に変わっていた。さわらない
  await lower('昼の会', 5); Object.assign(real('hiru'), { summary: 'ほかの予約', edits: 50, edited: soon() }); const kept = gcal.writes
  await goto('昼の会', 5); await goPublic(); await said(b, 'カレンダーで別の名前に直されています'); assert.equal(gcal.writes, kept); assert.equal(real('hiru').summary, 'ほかの予約'); await button(b, 'とじる').click(); await button(b, '一覧へもどる').click()
  step('日にちを動かしても、「空き」とお知らせは残る。ほかの予約に変わった予定は、上書きしない')
  }

  // ---- 似た名前の会、下書きの日のお知らせ、前の内容、2つの画面
  if (part(6)) {
  gcal.events.push(show('yoga', 'リラックスヨガ(大人の部活)', 5, '10:00', '11:00', 'ヨガの紹介です。'), show('otona', '大人の部活', 12, '14:00', '15:00', '部活の紹介です。'), show('otona-2', '大人の部活', 16, '14:00', '15:00', ''), show('asa-x', '朝の会', 10, '13:00', '14:00', ''))
  await load()
  await goto('リラックスヨガ', 5); await button(b, '中止する').click(); await said(b, '中止しますか？'); assert.equal(await dialog.getByText(/この日から先の全部/).count(), 0); await press('やめておく'); await button(b, '一覧へもどる').click()
  await goto('大人の部活', 12); await button(b, '下書きに戻す').click(); await press('この日から先の全部（2日）'); await said(b, `が下がります`); assert.match(await dialog.innerText(), new RegExp(`${Number(iso(12).slice(5, 7))}月${Number(iso(12).slice(8))}日、${Number(iso(16).slice(5, 7))}月${Number(iso(16).slice(8))}日`)); await shot(b, 'gap-2-days'); await press('やめておく'); await button(b, '一覧へもどる').click()
  step('「この日から先の全部」は、同じ名前の会だけ。下がる日を見せる')

  // 下書きの日に書いたお知らせは、ほかの日を更新しても、外に出ない
  await lower('朝の会', 16); await goto('朝の会', 16); await theDay(b).click(); await b.keyboard.type('まだ言えないお知らせ'); await save(b); await said(b, '下書きに保存しました'); await button(b, '一覧へもどる').click()
  await goto('朝の会', 3); await theDay(b).click(); await b.keyboard.type('言えるお知らせ'); await publish(b, '更新する'); assert.match(await plainStore('published'), /言えるお知らせ/); assert.doesNotMatch(await plainStore('published'), /まだ言えない/); assert.match(await plainStore('drafts'), /まだ言えない/)
  await exportNews(); await goto('朝の会', 16); await said(b, 'まだ言えないお知らせ'); await button(b, '一覧へもどる').click()
  // 同じ日に、同じ会が2つ。1つを下げても、もう1つの紹介は残る
  for (const n of [3]) await lower('朝の会', n)
  await list.filter({ hasText: '朝の会' }).filter({ hasText: '13時' }).click(); await field(b).waitFor(); await button(b, '下書きに戻す').click(); await press('下書きに戻す'); await said(b, '下書きに戻しました'); await settled(); assert.match(await plainStore('published'), /"朝の会"/)
  step('下書きの日のお知らせは、外に出ない。同じ日の、もう1つの会の紹介は残る')

  }
  if (part(7)) {
  // サイトから下げる前の紹介も、「前の内容に戻す」に残る
  await goto('昼の会', 3); await field(b).getByText('昼の紹介です。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('出した話。'); await goPublic('更新する'); await said(b, 'サイトとGoogleカレンダーが、同じ内容になりました')
  await goto('昼の会', 3); await field(b).getByText('出した話。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('まだの話。'); await button(b, '下書きに戻す').click(); await press('下書きに戻す'); await said(b, '下書きに戻しました'); await settled()
  await goto('昼の会', 3); await field(b).getByText('まだの話。').waitFor(); await menu(b, '前の内容に戻す', ''); await dialog.locator('.ad-version').first().click(); await field(b).getByText('昼の紹介です。出した話。', { exact: true }).waitFor(); await goPublic(); await said(b, '公開しました。1〜2分で'); await settled()
  step('サイトから下げる前の紹介に、戻せる')

  // 2つの画面。先に開催に戻した会を、古い画面から下書きにできない
  await goto('昼の会', 3); await button(b, '中止する').click(); await first('中止する'); await said(b, '中止にしました'); await untold(); await settled()
  const c = await open(wide, `${root}admin/`); await login(c, 'editor@example.com'); await button(c, 'イベント').click(); await events(c).filter({ hasText: '昼の会' }).click(); await field(c).waitFor()
  await goto('昼の会', 3); await goPublic('開催に戻す'); await said(b, '開催に戻しました'); await settled()
  await button(c, '下書きに戻す').click(); await said(c, '別の画面で、この会の状態が変わっています'); await c.close(); r = await close(await look()); assert.equal(has(r.rows, '昼の会'), 1)
  // カレンダーは消えたが、しるしを書く前に画面が閉じた
  await load(); await goto('昼の会', 3); await b.route('**/documents:commit*', async (x) => (/notices/.test(x.request().postData() || '') ? x.abort() : x.continue())); await button(b, '中止する').click(); await press('中止する'); await said(b, 'サイトから下げられませんでした'); await b.unroute('**/documents:commit*')
  await readCalendar(); await b.reload(); await button(b, 'イベント').click(); await list.first().waitFor(); await badge('昼の会', 3, '途中で止まりました'); r = await close(await look()); assert.equal(has(r.rows, '昼の会'), 0)
  await goto('昼の会', 3); await shot(b, 'gap-3-stuck'); await button(b, '中止の仕事を、終わらせる').click(); await said(b, '中止にしました'); await untold(); r = await close(await look()); assert.equal(r.rows.filter((t) => /昼の会.*中止になりました/.test(t)).length, 1)
  step('古い画面からは変えられない。途中で止まった中止は、続きからできる')
  }

  // ---- 新しい会を、下書きで作る
  const fill = async ({ name, n, from, to, held }) => { if (name !== undefined) await dialog.getByLabel('会の名前').fill(name); if (n !== undefined) await dialog.getByLabel('日にち').fill(iso(n)); if (from) await dialog.getByLabel('始まり').fill(from); if (to) await dialog.getByLabel('終わり').fill(to); if (held !== undefined) await press(held ? 'おさえておく' : 'おさえない') }
  const live = () => gcal.events.filter((e) => e.status !== 'cancelled'), mine = (n) => live().filter((e) => e.uid.startsWith('t') && new Date(Date.parse(e.start.dateTime) + 9 * 3600e3).toISOString().slice(0, 10) === iso(n))
  const made = async () => { await said(b, '下書きを作りました'); await field(b).waitFor() }, fixed = async () => { await said(b, '直しました。サイトには出ていません'); await field(b).waitFor() }
  const change = async (form, go = press) => { await button(b, '日にち・時間・名前を直す').first().click(); await fill(form); await go('直す') }
  const heading = (text) => b.locator('.ad-stage h2').getByText(text, { exact: true }).waitFor()
  if (part(8)) {
  await button(b, '＋ 会を足す').click(); await press('下書きを作る'); await said(b, '会の名前を入れてください')
  await fill({ name: '貸切' }); await press('下書きを作る'); await said(b, '会の名前にできません')
  // ほかの予約と重なる時間。知らせて、もどれる
  await fill({ name: '夏の会', n: 3, from: '13:00', to: '14:00' }); await said(b, 'と、時間が重なっています'); await b.waitForTimeout(200); await shot(b, 'add-1-form')
  await first('下書きを作る'); await said(b, 'このまま進めますか？'); await said(b, '「昼の会」'); await press('もどって、直す'); assert.equal(gcal.writes, 0); assert.doesNotMatch(await plainStore('plans'), /夏の会/)
  await fill({ n: 20, from: '10:00', to: '12:00' }); await press('下書きを作る'); await made(); await heading('夏の会')
  assert.deepEqual(mine(20).map((e) => [e.summary, e.description]), [['貸切', '公開：しない']]); assert.doesNotMatch(JSON.stringify(gcal.events), /夏の会/); assert.doesNotMatch(await plainStore('notices'), /夏の会/)
  r = await close(await look()); assert.equal(has(r.rows, '夏の会'), 0)
  step('新しい会を下書きで作れる。サイトにもカレンダーにも、名前は出ない')

  // 紹介を書いて、リンクで見せる
  await field(b).click(); await b.keyboard.type('夏の紹介です。'); await theDay(b).click(); await b.keyboard.type('帽子を持ってきてください'); await b.getByRole('group', { name: 'この日の空き' }).getByRole('button', { name: '残りわずか' }).click()
  await menu(b, '下書きをリンクで共有', ''); await press('リンクを作る'); await said(b, '確認用のリンクを作りました'); const url = await dialog.getByLabel('確認用のアドレス').inputValue(); await press('とじる'); await b.waitForTimeout(200); await shot(b, 'add-2-editor')
  const guest = async () => { const context = await browser.newContext(pc); await fake(context); const page = await open(context, url); await page.locator('dialog[open] .post-date').waitFor(); const text = (await page.locator('dialog[open]').innerText()).replace(/\s+/g, ' '); await shot(page, 'add-3-guest'); await context.close(); return text }
  let text = await guest(); for (const t of ['公開前の確認用のページです', '夏の会', '夏の紹介です。', '帽子を持ってきてください', '10時〜12時']) assert.ok(text.includes(t), t)
  // 日にちと時間を直す。場所・空き・お知らせ・リンクも、いっしょに動く
  await change({ n: 21, from: '14:00', to: '15:30' }); await fixed(); assert.equal(mine(20).length, 0); assert.equal(mine(21).length, 1)
  assert.equal(await b.getByRole('group', { name: 'この日の空き' }).getByRole('button', { name: '残りわずか' }).getAttribute('aria-pressed'), 'true'); await said(b, '帽子を持ってきてください'); await said(b, '夏の紹介です。')
  text = await guest(); for (const t of [`${Number(iso(21).slice(8))}日`, '14時〜15時30分', '帽子を持ってきてください']) assert.ok(text.includes(t), t)
  await button(b, '一覧へもどる').click(); assert.doesNotMatch(await badge('夏の会', 21, '下書き'), /カレンダー/); await load(); assert.doesNotMatch(await badge('夏の会', 21, '下書き'), /カレンダー/); assert.equal(await list.filter({ hasText: '夏の会' }).count(), 1)
  // 名前を直す。もう紹介がある名前なら、先に知らせる
  await goto('夏の会', 21); await button(b, '日にち・時間・名前を直す').first().click(); await fill({ name: '秋の会' }); await said(b, 'いまの紹介も、新しい名前に写します'); await b.waitForTimeout(200); await shot(b, 'add-4-change'); await fill({ name: '朝の会' }); await said(b, 'この名前には、もう紹介があります'); await fill({ name: '秋の会' }); await press('直す'); await fixed(); await heading('秋の会'); await said(b, '夏の紹介です。'); await said(b, '帽子を持ってきてください')
  text = await guest(); assert.ok(text.includes('秋の会') && !text.includes('夏の会')); assert.doesNotMatch(JSON.stringify(gcal.events), /秋の会/)
  step('日にち・時間・名前を直すと、場所・お知らせ・リンクも、いっしょに変わる')

  await goPublic(); await said(b, '公開しました。1〜2分で'); await settled(); assert.equal(mine(21).length, 1); assert.equal(mine(21)[0].summary, '秋の会'); assert.match(mine(21)[0].description, /^公開：する\n空き：残りわずか\nこの日のお知らせ：帽子を持ってきてください\n\n夏の紹介です。/)
  r = await close(await look()); assert.equal(has(r.rows, '秋の会'), 1); assert.equal(has(r.rows, '夏の会'), 0); await badge('秋の会', 21, '紹介あり')
  await goto('秋の会', 21); await said(b, 'サイトとGoogleカレンダーの両方が、いっしょに変わります'); await button(b, '一覧へもどる').click()
  step('公開すると、名前と紹介がカレンダーに入って、サイトに出る')
  }
  if (part(9)) {
  // 場所をおさえない下書きは、カレンダーを直せない人でも作れる
  gcal.role = 'reader'; await button(b, '＋ 会を足す').click(); await fill({ name: '冬の会', n: 22, from: '10:00', to: '11:00', held: false }); await press('下書きを作る'); await made(); await said(b, '場所はおさえていません'); assert.equal(gcal.writes, 0); gcal.role = 'owner'
  // あとから、おさえる。やめると、あく
  await change({ held: true }, first); await fixed(); await said(b, '場所はおさえてあります'); assert.equal(mine(22).length, 1); await b.waitForTimeout(2500)
  await change({ held: false }); await fixed(); await said(b, '場所はおさえていません'); assert.equal(mine(22).length, 0); await b.waitForTimeout(2500)
  await button(b, '一覧へもどる').click(); assert.doesNotMatch(await badge('冬の会', 22, '下書き'), /カレンダー/)
  // おさえていない下書きと重なる時間も、知らせる
  await button(b, '＋ 会を足す').click(); await fill({ name: '春の会', n: 22, from: '10:30', to: '12:00' }); await said(b, '下書きの「冬の会」と、時間が重なっています')
  // 場所だけ、おさえられなかった。下書きは残り、もう一度押しても1つだけ
  gcal.broken = 'POST'; await press('下書きを作る'); await said(b, '下書きは作りましたが、場所をおさえられたか、確かめられませんでした'); gcal.broken = ''; await press('下書きを作る'); await made(); await settled(); assert.equal(mine(22).length, 1)
  await button(b, '一覧へもどる').click(); assert.equal(await list.filter({ hasText: '春の会' }).count(), 1)
  step('場所をおさえない下書きも作れる。途中で失敗しても、会は1つだけ')

  // 前にも開いた会の、新しい日。紹介を引きつぐ
  await button(b, '＋ 会を足す').click(); await fill({ name: '昼の会', n: 23, from: '13:00', to: '15:00' }); await said(b, 'その会の紹介を引きつぎます'); await press('下書きを作る'); await made(); await said(b, '昼の紹介です。'); await settled()
  r = await close(await look()); assert.equal(has(r.rows, '昼の会'), 1); await goPublic(); await said(b, '公開しました。1〜2分で'); await settled(); r = await close(await look()); assert.equal(has(r.rows, '昼の会'), 2); assert.match(real('hiru').description, /昼の紹介です。/)
  // ほかの日もある会の下書きは、名前を変えても、ほかの日に影響しない
  await button(b, '＋ 会を足す').click(); await fill({ name: '昼の会', n: 24, from: '13:00', to: '15:00', held: false }); await press('下書きを作る'); await made(); await change({ name: '夜の会' }); await fixed(); await heading('夜の会'); await field(b).getByText('昼の紹介です。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('夜だけの話。'); await save(b); await said(b, '下書きに保存しました'); await button(b, '一覧へもどる').click()
  await goto('昼の会', 23); await said(b, '昼の紹介です。'); assert.equal(await field(b).getByText('夜だけの話。').count(), 0); await button(b, '一覧へもどる').click()
  step('同じ名前なら紹介を引きつぐ。名前を変えても、ほかの日は変わらない')

  // 2つの画面。先に直された会は、古い画面からは変えられない
  const c = await open(wide, `${root}admin/`); await login(c, 'editor@example.com'); await button(c, 'イベント').click(); await events(c).filter({ hasText: '冬の会' }).click(); await field(c).waitFor()
  await goto('冬の会', 22); await change({ n: 25 }); await fixed(); await button(b, '一覧へもどる').click()
  await button(c, '日にち・時間・名前を直す').first().click(); await c.locator('.ad-dialog').getByLabel('終わり').fill('11:30'); await c.locator('.ad-dialog').getByRole('button', { name: '直す', exact: true }).click(); await said(c, '別の画面で、この会の状態が変わっています'); await c.close(); await badge('冬の会', 25, '下書き')
  // 消すと、おさえた場所もあく
  await goto('春の会', 22); await button(b, 'この下書きを消す').click(); await press('消す'); await said(b, '消しました'); await settled(); assert.equal(mine(22).length, 0); assert.equal(await list.filter({ hasText: '春の会' }).count(), 0)
  step('古い画面からは直せない。消すと、場所もあく')

  // スマホ
  const m = await open(mobile, `${root}admin/`); await login(m, 'editor@example.com'); await button(m, 'イベント').click(); await events(m).first().waitFor(); await fits(m, '一覧'); await shot(m, 'add-5-phone-list')
  await button(m, '＋ 会を足す').click(); const box = m.locator('.ad-dialog'); await box.getByLabel('会の名前').fill('スマホの会'); await box.getByLabel('日にち').fill(iso(26)); await box.getByLabel('始まり').fill('10:00'); await box.getByLabel('終わり').fill('11:00'); await fits(m, '会を足す'); await m.waitForTimeout(200); await shot(m, 'add-6-phone-form')
  await box.getByRole('button', { name: 'おさえない', exact: true }).click(); await box.getByRole('button', { name: '下書きを作る', exact: true }).click(); await said(m, '下書きを作りました'); await field(m).waitFor(); await fits(m, '書く画面'); await shot(m, 'add-7-phone-editor')
  step('スマホでも作れる')
  }
  const add = async (form, go = press) => { await button(b, '＋ 会を足す').click(); await fill(form); await go('下書きを作る'); await made() }, leave = () => button(b, '一覧へもどる').click()
  const write = async (text) => { await field(b).click(); await b.keyboard.type(text) }, share = async () => { await menu(b, '下書きをリンクで共有', ''); await press('リンクを作る'); await said(b, '確認用のリンクを作りました'); const url = await dialog.getByLabel('確認用のアドレス').inputValue(); await press('とじる'); return url }
  const shown = async (url) => { const page = await open(wide, url); await page.locator('dialog[open] h2').waitFor(); await page.waitForTimeout(700); const text = (await page.locator('dialog[open]').innerText()).replace(/\s+/g, ' '); await page.close(); return text }
  if (part('A')) {
  // 名前の一部が同じだけの、別の会（js/event-data.js の「大人の部活」）の紹介を、使わないし、変えない
  gcal.events.push(show('otona', '大人の部活', 12, '14:00', '15:00', '部活の紹介です。')); await load(); const otona = real('otona').description
  await add({ name: '大人の部活（書道）', n: 20, from: '10:00', to: '12:00', held: false }); assert.equal(await b.getByText('部活の紹介です。').count(), 0); await write('書道の紹介です。'); await save(b); await said(b, '下書きに保存しました'); await leave()
  await goto('大人の部活', 12); assert.equal(await b.getByText('書道の紹介です。').count(), 0); await field(b).getByText('部活の紹介です。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('直した。'); await goPublic('更新する'); await said(b, 'サイトとGoogleカレンダーが、同じ内容になりました')
  await exportNews(); assert.doesNotMatch(await plainStore('published'), /書道/); assert.doesNotMatch(await plainStore('notices'), /書道/); const after = real('otona').description; assert.notEqual(after, otona)
  await goto('大人の部活（書道）', 20); await said(b, '書道の紹介です。'); await goPublic(); await said(b, '公開しました。1〜2分で'); await settled(); assert.equal(real('otona').description, after)
  r = await close(await look()); assert.equal(has(r.rows, '大人の部活（書道）'), 1); const pages = await look(`#event-${iso(12)}-2`); assert.match(pages.text, /部活の紹介です。直した。/); assert.doesNotMatch(pages.text, /書道/); await close(pages)
  step('よく似た名前の会の紹介を、使わないし、変えない')

  // ほかの会の紹介を写しても、下書きの名前は外に出ない
  await add({ name: '写す会', n: 21, from: '10:00', to: '12:00', held: false }); await menu(b, 'ほかの会の紹介を使う', ''); await dialog.getByRole('button', { name: '大人の部活', exact: true }).click(); await said(b, '部活の紹介です。直した。'); await save(b); await said(b, '下書きに保存しました'); await leave()
  await goto('大人の部活', 12); await field(b).getByText('部活の紹介です。直した。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('もう一度。'); await goPublic('更新する'); await said(b, 'サイトとGoogleカレンダーが、同じ内容になりました'); assert.doesNotMatch(await plainStore('published'), /写す会/)
  step('紹介を写しても、下書きの会の名前は外に出ない')

  // 公開の途中で切れた。サイトには出さず、続きからできる
  await goto('写す会', 21); await b.route('**/documents:commit*', async (x) => (/published/.test(x.request().postData() || '') ? x.abort() : x.continue())); await goPublic(); await said(b, 'サイトに出せませんでした'); await b.unroute('**/documents:commit*'); await readCalendar()
  r = await close(await look()); assert.equal(has(r.rows, '写す会'), 0); await button(b, 'とじる').click(); await said(b, '公開が、途中で止まっています'); await shot(b, 'add-8-half'); await leave(); assert.match(await badge('写す会', 21, '下書き'), /公開が、途中で止まっています/)
  await goto('写す会', 21); await goPublic(); await said(b, '公開しました。1〜2分で'); await settled(); assert.equal(mine(21).length, 1); r = await close(await look()); assert.equal(has(r.rows, '写す会'), 1)
  step('公開の途中で切れても、サイトには出ない。もう一度押すと出る')
  }
  if (part('B')) {
  // おさえた場所を、だれかが動かした。古い画面のまま公開・直すと、先に知らせる
  await add({ name: '動く会', n: 22, from: '10:00', to: '12:00' }, first); await settled(); const hold = mine(22)[0]
  Object.assign(hold, at(23, '13:00', '14:00'), { edits: 20, edited: soon() }); const n = gcal.writes
  await goPublic(); await said(b, 'に動かされています'); assert.equal(gcal.writes, n); await button(b, 'とじる').click()
  await change({ name: '動いた会' }); await said(b, 'このまま進めますか？'); await said(b, 'に動かされています'); await shot(b, 'add-9-moved'); await press('もどって、直す'); await press('やめておく'); assert.equal(gcal.writes, n); await leave()
  await load(); assert.match(await badge('動く会', 23, '下書き'), /13:00〜14:00 に変わりました/); await goto('動く会', 23); await goPublic(); await said(b, '公開しました。1〜2分で'); await settled(); assert.equal(hold.summary, '動く会'); assert.equal(mine(22).length, 0)
  step('カレンダーで動かされていたら、先に知らせる')

  // おさえた場所が、ほかの予約に変わった。さわらずに、つながりを切る
  await add({ name: '取られた会', n: 24, from: '10:00', to: '12:00' }); await settled(); const taken = mine(24)[0]; Object.assign(taken, { summary: 'ほかの予約', description: '', edits: 20, edited: soon() })
  await change({ to: '11:00' }); await said(b, '新しく場所をおさえます'); await press('このまま直す'); await fixed(); await settled(); assert.equal(taken.summary, 'ほかの予約'); assert.equal(mine(24).length, 2); const next = mine(24).find((e) => e !== taken); assert.equal(next.summary, '貸切')
  Object.assign(next, { summary: 'また別の予約', edits: 20, edited: soon() }); await button(b, 'この下書きを消す').click(); await press('消す'); await said(b, 'そのまま残しました'); await settled(); assert.equal(next.summary, 'また別の予約'); assert.equal(next.status, undefined)
  step('ほかの予約に変わっていたら、さわらない。下書きは、直すことも消すこともできる')

  // 2つの画面。片方で場所をおさえたあと、もう片方からは消せない（「貸切」だけが残らないように）
  await add({ name: '二つの会', n: 25, from: '10:00', to: '12:00', held: false }); await leave(); const c = await open(wide, `${root}admin/`); await login(c, 'editor@example.com'); await button(c, 'イベント').click(); await events(c).filter({ hasText: '二つの会' }).click(); await field(c).waitFor()
  await goto('二つの会', 25); await change({ held: true }); await fixed(); await settled(); await button(c, 'この下書きを消す').click(); await c.locator('.ad-dialog').getByRole('button', { name: '消す', exact: true }).click(); await said(c, '別の画面で、この会の状態が変わっています'); await c.close(); assert.equal(mine(25).length, 1)
  step('古い画面からは消せない。「貸切」だけが残らない')

  // もう紹介がある名前に変えても、「空き」とリンクは、いっしょに移る
  await b.getByRole('group', { name: 'この日の空き' }).getByRole('button', { name: '残りわずか' }).click(); const url = await share(); await change({ name: '書く会' }); await fixed(); await said(b, '書く会の紹介です。')
  assert.equal(await b.getByRole('group', { name: 'この日の空き' }).getByRole('button', { name: '残りわずか' }).getAttribute('aria-pressed'), 'true'); let text = await shown(url); assert.ok(text.includes('書く会の紹介です。') && !text.includes('二つの会'), text); await settled()
  await button(b, 'この下書きを消す').click(); await press('消す'); await said(b, '消しました'); await settled(); assert.equal(mine(25).length, 0); text = await shown(url); assert.match(text, /このリンクは、いま使えません/)
  step('名前を変えても、「空き」とリンクは残る。消すと、リンクも止まる')
  }

  // ---- サイトに出ている会の、日にち・時間・名前を直す。便りの下書きも作る
  const GO = 'サイトとカレンダーを直す', ask = () => button(b, '日にち・時間・名前を直す').first().click(), jp = (n) => `${Number(iso(n).slice(5, 7))}月${Number(iso(n).slice(8))}日`
  const moveTo = async (form, go = press) => { await ask(); await fill(form); await go(GO) }
  const told = async () => { await said(b, 'てわたし便りで、伝えなくて大丈夫ですか？'); return [await dialog.getByLabel('題', { exact: true }).inputValue(), await dialog.getByLabel('本文', { exact: true }).inputValue()] }
  const letters = async () => { await button(b, 'てわたし便り').click(); const rows = b.locator('button.ad-row:visible'); await b.waitForTimeout(400); const all = (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')); await button(b, 'イベント').click(); await list.first().waitFor(); return all }
  const times = (e) => [e.start, e.end].map((t) => new Date(Date.parse(t.dateTime) + 9 * 3600e3).toISOString().slice(0, 16)), total = () => gcal.events.length
  const article = async () => { await exportNews(); const page = await open(wide, `${root}news.html`); await page.waitForTimeout(500); const all = await page.locator('#news-all a').evaluateAll((a) => a.map((x) => [x.innerText.replace(/\s+/g, ' '), x.href])); await page.close(); return all.filter(([, href]) => /\/news\/|news\.html\?post=/.test(href)) }
  if (part('C')) {
  const before = total(), other = JSON.stringify(real('asa-2'))
  await goto('朝の会', 3); await said(b, 'サイトとGoogleカレンダーの両方が、いっしょに変わります'); await shot(b, 'move-1-editor'); await ask()
  // 変えるまでは押せない。お休み・過ぎた日・名前なしは、先に言う
  const go = dialog.getByRole('button', { name: GO, exact: true }); assert.equal(await go.isDisabled(), true); await said(b, 'いま　')
  await fill({ name: '' }); await said(b, '会の名前を入れてください'); assert.equal(await go.isDisabled(), true); await fill({ name: '貸切' }); await said(b, '会の名前にできません'); await fill({ name: '朝の会' })
  await fill({ from: '12:30' }); assert.equal(await go.isDisabled(), true); await fill({ n: 3, from: '13:30', to: '14:30' }); await said(b, 'ほかの予約（12:30〜15:30）と、時間が重なっています'); await b.waitForTimeout(200); await shot(b, 'move-2-form')
  // ほかの会と重なる時間。Googleの予定を見て、もう一度聞く。もどると、何も変わらない
  await first(GO); await said(b, 'このまま進めますか？'); await said(b, '「昼の会」'); await shot(b, 'move-3-overlap'); await press('もどって、直す'); assert.equal(gcal.writes, 0); assert.doesNotMatch(await plainStore('plans'), /asa/)
  await fill({ n: 6, from: '13:00', to: '15:00' }); await said(b, '日にちは、この日だけ動きます'); await press(GO)
  let [title, text] = await told(); assert.equal(title, '「朝の会」の日にちと時間が変わりました'); assert.ok(text.includes(`${jp(3)}（`) && text.includes(`${jp(6)}（`) && text.includes('13時〜15時') && text.includes('10時〜12時'), text); await b.waitForTimeout(300); await shot(b, 'move-4-letter')
  // 同じ予定が、そのまま動く。新しい予定は増えない。ほかの日は変わらない
  assert.deepEqual(times(real('asa')), [`${iso(6)}T13:00`, `${iso(6)}T15:00`]); assert.deepEqual([total(), real('asa').summary, JSON.stringify(real('asa-2')) === other], [before, '朝の会', true])
  // 投稿する前に、ボタンで開く窓を見る。公開したら、その窓が開く
  await dialog.locator('.post-foot .btn').click(); const peek = b.frameLocator('.ad-peek').locator('#event-sheet'); await peek.getByRole('heading', { name: '朝の会' }).waitFor(); await peek.getByText('はじめの文章です。').waitFor(); assert.ok((await peek.innerText()).includes(jp(6))); await b.waitForTimeout(300); await shot(b, 'move-5-peek'); await button(b, '便りにもどる').click()
  assert.equal((await article()).filter(([t]) => t.includes('朝の会')).length, 0) // まだ、だれにも見えない
  await dialog.getByLabel('本文', { exact: true }).fill(`${text}\n\n書き足した文です。`); await press('てわたし便りに投稿する'); await said(b, '投稿しました。てわたし便りに出ました'); await settled()
  for (const loaded of [false, true]) {
    if (loaded) await load()
    r = await close(await look(`#${links['朝の会']}`)); assert.match(r.text, /朝の会/); assert.ok(r.text.includes(jp(6)) && r.text.includes('13時〜15時'), `前のアドレスで、新しい日が開く：${r.text}`); assert.equal(has(r.rows, '朝の会'), 3)
    assert.doesNotMatch(JSON.stringify((await rental(3))?.busy || []), /600,720/); assert.match(JSON.stringify((await rental(6)).busy), /780,900/); assert.match(await badge('朝の会', 6, '紹介あり'), /13時〜15時/)
  }
  const page = (await article()).find(([t]) => t.includes('朝の会')); assert.ok(page, 'てわたし便りに出ていない')
  const site = await open(wide, page[1]); await site.getByText('書き足した文です。').waitFor(); await shot(site, 'move-6-article'); const link = site.getByRole('link', { name: `${jp(6)}の予定を見る` }); assert.equal(await link.getAttribute('target'), null)
  await link.click(); await site.waitForURL(/calendar\.html/); await site.locator('dialog[open] h2').waitFor(); await site.waitForTimeout(500); assert.ok((await site.locator('dialog[open]').innerText()).includes(jp(6)), 'ボタンで、動いた先の予定が開かない'); assert.ok(site.url().startsWith(root)); await shot(site, 'move-7-site'); await site.close()
  const small = await open(mobile, page[1].replace(root, sub)); await small.getByText('書き足した文です。').waitFor(); await fits(small, '便りの記事'); await small.getByRole('link', { name: `${jp(6)}の予定を見る` }).click(); await small.locator('dialog[open] h2').waitFor(); assert.ok(small.url().startsWith(sub)); await small.close()
  step('日にちと時間を直す。サイト・カレンダー・借りるページが変わり、便りのボタンで、動いた先の予定が開く')

  // もう一度動かす。前の便りを書きかえるか、新しく出すかを選ぶ
  await goto('朝の会', 6); await moveTo({ n: 7 }); [title, text] = await told(); await said(b, '前の便りを書きかえる'); await said(b, 'という便りを出しています'); await b.waitForTimeout(200); await shot(b, 'move-8-again')
  await press('前の便りを書きかえる'); await said(b, '書き足したところがあります'); [, text] = await told(); assert.ok(text.includes(`${jp(3)}（`) && text.includes(`${jp(7)}（`), text); await press('てわたし便りに投稿する'); await said(b, '投稿しました'); await settled()
  let all = (await letters()).filter((t) => t.includes('朝の会')); assert.equal(all.length, 1, all.join('\n')); assert.equal((await article()).filter(([t]) => t.includes('朝の会')).length, 1)
  // さらに動かして、知らせない。下書きは残らない
  await goto('朝の会', 7); await moveTo({ from: '13:30' }); [title, text] = await told(); assert.match(title, /の時間が変わりました|の日にちと時間が変わりました/); await press('新しく出す'); [title] = await told(); assert.equal(title, '「朝の会」の時間が変わりました'); await untold(); await settled()
  all = (await letters()).filter((t) => t.includes('朝の会')); assert.equal(all.length, 1); assert.deepEqual(times(real('asa')), [`${iso(7)}T13:30`, `${iso(7)}T15:00`]); assert.equal(total(), before)
  step('もう一度動かすと、前の便りを書きかえられる。知らせないなら、下書きは残らない')

  // 便りの画面で続きを書く。ボタンは、直せて、消せる
  await goto('朝の会', 7); await moveTo({ n: 8 }); await told(); await press('新しく出す'); await dialog.getByLabel('題', { exact: true }).fill('朝の会が動きました'); await press('便りの画面で、写真なども足す')
  const write = b.locator('.art .bn-editor'); await write.waitFor(); assert.equal((await b.getByLabel('タイトルを書く').innerText()).trim(), '朝の会が動きました'); await write.locator('.ad-button .btn').waitFor(); await shot(b, 'move-9-news')
  await write.locator('.ad-button button').click(); await dialog.getByLabel('ボタンの文字').fill('新しい日を見る'); await button(b, '決める').click(); await write.getByText('新しい日を見る').waitFor(); await publish(b); await settled().catch(() => {})
  const again = (await article()).find(([t]) => t.includes('朝の会が動きました')); assert.ok(again); const late = await open(wide, again[1]); await late.getByRole('link', { name: '新しい日を見る' }).click(); await late.locator('dialog[open] h2').waitFor(); assert.ok((await late.locator('dialog[open]').innerText()).includes(jp(8))); await late.close()
  step('便りの画面で、続きを書ける。ボタンも直せる')
  }
  if (part('D')) {
  // 管理画面で直した会。「空き」・この日だけのお知らせ・写真・リンク・書きかけが、いっしょに動く
  await goto('昼の会', 3); await theDay(b).click(); await b.keyboard.type('帽子を持ってきてください'); await goPublic('更新する', first); await said(b, 'サイトとGoogleカレンダーが、同じ内容になりました'); assert.match(real('hiru').description, /お知らせ：帽子を持ってきてください/)
  await goto('昼の会', 3); const url = await share(); await field(b).getByText('昼の紹介です。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('書きかけの文。')
  await ask(); await fill({ name: 'ひるの会', n: 5, from: '14:00', to: '16:00' }); await said(b, '「満席」の会です'); await said(b, '紹介・絵・写真は、そのままついてきます'); await press(GO); await said(b, 'このまま進めますか？'); await said(b, '「満席」の会です'); assert.equal(real('hiru').summary, '昼の会'); await press('このまま直す')
  const [title, text] = await told(); assert.equal(title, '「昼の会」の日にちと時間が変わりました'); assert.match(text, /名前も、「ひるの会」に変わりました/); await said(b, '「満席」の会です'); await b.waitForTimeout(200); await shot(b, 'move-d1-letter'); await untold(); await settled()
  assert.match(real('hiru').description, /^公開：する\n貸出時間：14:00〜16:00\n空き：満席\nこの日のお知らせ：帽子を持ってきてください\n\n昼の紹介です。$/); assert.equal(real('hiru').summary, 'ひるの会')
  for (const loaded of [false, true]) {
    if (loaded) await load()
    r = await close(await look(`#${links['昼の会']}`)); assert.match(r.text, /ひるの会/); for (const t of [jp(5), '14時〜16時', '帽子を持ってきてください', '昼の紹介です。']) assert.ok(r.text.includes(t), `${t}：${r.text}`); assert.doesNotMatch(r.text, /書きかけの文/); assert.equal(has(r.rows, 'ひるの会'), 1); assert.match(r.rows.find((t) => t.includes('ひるの会')), /満席/); assert.equal(r.rows.filter((t) => t.includes('昼の会')).length, 0); assert.match(JSON.stringify((await rental(5)).busy), /840,960/)
  }
  const sent = await shown(url); for (const t of ['ひるの会', '14時〜16時', '帽子を持ってきてください']) assert.ok(sent.includes(t), `${t}：${sent}`)
  await goto('ひるの会', 5); await said(b, '昼の紹介です。書きかけの文。'); assert.equal(await b.getByRole('group', { name: 'この日の空き' }).getByRole('button', { name: '満席' }).getAttribute('aria-pressed'), 'true'); await said(b, '帽子を持ってきてください')
  await goPublic('更新する'); await said(b, 'サイトとGoogleカレンダーが、同じ内容になりました'); r = await close(await look(`#${links['昼の会']}`)); assert.match(r.text, /書きかけの文。/); await exportNews(); assert.doesNotMatch(await plainStore('published'), new RegExp(iso(3)))
  step('空き・お知らせ・リンクも、新しい日に移る。書きかけは下書きに残り、サイトには出ない')

  // この日から先の全部。時間と名前だけ。もう紹介がある名前なら、先に知らせる
  await goto('朝の会', 3); await ask(); await fill({ name: '書く会' }); await said(b, 'この名前には、もう紹介があります'); await fill({ name: '朝の会', from: '10:30', to: '12:00' }); await press('この日から先の全部（3日）'); await said(b, `${jp(3)}、${jp(10)}、${jp(16)}`); await b.waitForTimeout(200); await shot(b, 'move-d2-many')
  // 2日目で、カレンダーが止まった。続きからできる
  let count = 0; await b.route('**/gcal/**', async (x) => (x.request().method() === 'PATCH' && ++count === 2 ? x.abort() : x.continue())); await press(GO); await said(b, 'もう一度押すと、続きからできます'); await said(b, '3日のうち、1日は終わっています'); await b.unroute('**/gcal/**'); await shot(b, 'move-d3-stuck'); await press('やめておく')
  await b.reload(); await button(b, 'イベント').click(); await list.first().waitFor(); await badge('朝の会', 10, '途中で止まりました'); await goto('朝の会', 10); await said(b, '前の「日にち・時間・名前を直す」が、途中で止まっています'); assert.equal(await button(b, '中止する').count(), 0); await shot(b, 'move-d4-rest')
  await ask(); await said(b, '前に頼んだ内容を、下に入れておきました'); assert.equal(await dialog.getByLabel('始まり').inputValue(), '10:30'); await allowGoogle(b, () => press(GO)); const [many, body] = await told(); assert.equal(many, '「朝の会」の時間が変わりました'); await b.waitForTimeout(200); await shot(b, 'move-d5-letter')
  { const open = dialog.locator('.post-foot .btn'); assert.equal(await open.innerText(), `${jp(3)}の予定を見る`); await open.click(); const peek = b.frameLocator('.ad-peek').locator('#event-sheet'); await peek.locator('h2').first().waitFor(); assert.ok((await peek.innerText()).includes(jp(3)), 'ボタンの日と、開く日がちがう'); await button(b, '便りにもどる').click() }
  assert.deepEqual(['asa', 'asa-2', 'asa-3'].map((uid) => times(real(uid)).map((t) => t.slice(11)).join()), Array(3).fill('10:30,12:00')); assert.ok(body.includes('10時30分〜12時'), body); await untold(); await settled(); await load()
  for (const n of [3, 10, 16]) assert.match(await badge('朝の会', n, '紹介あり'), /10時30分〜12時/); assert.doesNotMatch((await list.allInnerTexts()).join(), /途中で止まりました/)
  step('何日分もまとめて直せる。途中で止まっても、続きからできる')

  // 名前だけなら、便りは聞かない。くり返しの会は、その回だけ
  await goto('書く会', 9); await ask(); await fill({ name: '書く会（特別）' }); assert.equal(await dialog.getByText('直したあとに、てわたし便りで').count(), 0); await press(GO); await said(b, '直しました。1〜2分で、サイトに出ます'); assert.equal(await dialog.count(), 0); await settled()
  assert.deepEqual([2, 9, 16].map((n) => real('kaku', n).summary), ['書く会', '書く会（特別）', '書く会'])
  // くり返しの会の1回を、別の日へ。ほかの回とまざらない。便りのボタンで、動いた回が開く
  await goto('書く会（特別）', 9); await ask(); await fill({ n: 16 }); await said(b, 'この日には、同じくり返しの会がもうあるので、動かせません'); await fill({ n: 11 }); await press(GO); await told(); await dialog.locator('.post-foot .btn').click(); const peek = b.frameLocator('.ad-peek').locator('#event-sheet'); await peek.locator('h2').first().waitFor(); assert.ok((await peek.innerText()).includes(jp(11)), await peek.innerText()); await button(b, '便りにもどる').click()
  await press('てわたし便りに投稿する'); await said(b, '投稿しました'); await settled(); const news = (await article()).find(([t]) => t.includes('書く会'))
  for (const loaded of [false, true]) { if (loaded) await load(); const site = await open(wide, news[1]); await site.getByRole('link', { name: `${jp(11)}の予定を見る` }).click(); await site.locator('dialog[open] h2').waitFor(); await site.waitForTimeout(600); const sheet = await site.locator('dialog[open]').innerText(); assert.ok(sheet.includes(jp(11)) && /書く会（特別）/.test(sheet), sheet); await site.close(); r = await close(await look()); assert.equal(has(r.rows, '書く会'), 3) }
  await badge('書く会', 2, '紹介あり'); await badge('書く会（特別）', 11, '紹介あり')
  step('くり返しの会は、その回だけが動く。便りのボタンも、動いた回を開く')
  // 動かしたばかりで、サイトの読みこみが前のまま。いま下げると前の日に残るので、待ってもらう
  late.on = true; await goto('書く会', 2); await ask(); await fill({ n: 5 }); await press(GO); await told(); await untold(); await settled(); await badge('書く会', 5, '紹介あり')
  const writes = gcal.writes; await goto('書く会', 5); await button(b, '下書きに戻す').click(); await press('下書きに戻す'); await said(b, '日にちを動かしたばかりで'); assert.equal(gcal.writes, writes); await leave(); late.on = false; await load()
  await lower('書く会', 5); r = await close(await look()); assert.equal(has(r.rows, '書く会'), 2)
  step('動かした会を、読みこみの前に下げない。前の日に、残らない')
  }
  if (part('E')) {
  // カレンダーを直せない人。何も変わらない
  gcal.role = 'reader'; await goto('昼の会', 3); await moveTo({ n: 5 }, async () => { await press(GO); await said(b, 'このまま進めますか？'); await allowGoogle(b, () => press('このまま直す')) }); granted = true; await said(b, '図書館のGoogleカレンダーを直せません'); assert.equal(gcal.writes, 0); gcal.role = 'owner'; assert.doesNotMatch(await plainStore('plans'), /hiru/)
  // 書きこみが断られたら、元のまま
  await press('やめておく'); await leave(); await badge('昼の会', 3, '紹介あり')
  // 画面を開いたあとに、ミューズが直した。新しい内容を見せてから進む
  await goto('朝の会', 3); Object.assign(real('asa'), { description: '公開：する\n空き：残りわずか\n\nミューズの新しい文。', edits: 5, edited: soon() }); await moveTo({ n: 6 }); await said(b, 'カレンダーが、先に直されています'); await b.waitForTimeout(200); await shot(b, 'move-e1-changed'); const n = gcal.writes; await press('もどって、直す'); assert.equal(gcal.writes, n); await press(GO); await press('このまま直す'); await told(); assert.match(real('asa').description, /^公開：する\n空き：残りわずか\n\nミューズの新しい文。$/); assert.equal(real('asa').day, iso(6))
  // とじるだけなら、下書きは残る
  await dialog.press('Escape').catch(() => {}); await b.keyboard.press('Escape'); await said(b, '便りの下書きは、「てわたし便り」の一覧に残っています'); await settled(); await load(); assert.equal((await letters()).filter((t) => /朝の会.*下書き|下書き.*朝の会/.test(t)).length, 1)
  r = await close(await look(`#${links['朝の会']}`)); assert.match(r.text, /ミューズの新しい文。/); assert.ok(r.text.includes(jp(6)))
  step('直せない人は、何も変わらない。先に直されていたら、見せてから進む。とじても、便りの下書きは残る')

  // 元の日に戻すと、いらなくなった便りの下書きは消える
  await goto('朝の会', 6); await moveTo({ n: 3 }); await said(b, '「残りわずか」の会です'); await press('このまま直す'); await said(b, '前に作ったお知らせの下書きは、いらなくなったので消しました'); await settled(); await load(); assert.equal((await letters()).filter((t) => t.includes('朝の会')).length, 0)
  // 中止。便りを投稿して、開催に戻すと「開催します」をすすめる
  await goto('朝の会', 3); await button(b, '中止する').click(); await press('中止する'); let [title, text] = await told(); assert.equal(title, '「朝の会」中止のお知らせ'); await said(b, 'サイトに「中止になりました」と出ています'); await b.waitForTimeout(200); await shot(b, 'move-e2-cancel')
  await dialog.locator('.post-foot .btn').click(); await b.frameLocator('.ad-peek').getByText('この日の会は、中止になりました').first().waitFor(); await button(b, '便りにもどる').click(); await press('てわたし便りに投稿する'); await said(b, '投稿しました'); await settled()
  await goto('朝の会', 3); await goPublic('開催に戻す'); [title, text] = await told(); assert.equal(title, '「朝の会」は、開催します'); await b.waitForTimeout(200); await shot(b, 'move-e3-back'); await press('新しく出す'); await press('てわたし便りに投稿する'); await said(b, '投稿しました'); await settled(); await load(); assert.equal((await article()).filter(([t]) => t.includes('朝の会')).length, 2); await badge('朝の会', 3, '紹介あり')
  // 中止を知らせないで、開催に戻したときは、聞かない
  await goto('書く会', 16); await button(b, '中止する').click(); await press('中止する'); await told(); await untold(); await settled(); await goto('書く会', 16); await goPublic('開催に戻す'); await said(b, '開催に戻しました'); assert.equal(await dialog.count(), 0); await settled()
  step('中止のあとも便りを聞く。開催に戻すと、知らせてあったときだけ「開催します」をすすめる')

  // 便りだけ保存できなかった。会は直っていて、文は画面に残る
  await goto('書く会', 2); await ask(); await fill({ from: '16:30' }); await b.route('**/documents:commit*', async (x) => (/"news"/.test(x.request().postData() || '') ? x.abort() : x.continue())); await press(GO); [title] = await told(); assert.equal(title, '「書く会」の時間が変わりました'); await press('てわたし便りに投稿する'); await said(b, '会は、もう直っています'); await b.unroute('**/documents:commit*'); await press('てわたし便りに投稿する'); await said(b, '投稿しました'); await settled()
  step('便りだけ失敗しても、会は直っている。もう一度押すと投稿できる')

  // スマホ。「…」から直して、便りまで
  const m = await open(mobile, `${root}admin/`); await login(m, 'editor@example.com'); await button(m, 'イベント').click(); await events(m).filter({ hasText: '昼の会' }).click(); await field(m).waitFor(); await button(m, '日にち・時間・名前を直す').first().scrollIntoViewIfNeeded(); await fits(m, '書く画面'); const box = m.locator('.ad-dialog')
  await menu(m, '日にち・時間・名前を直す', ''); await box.getByLabel('日にち').fill(iso(9)); await fits(m, '直す窓'); await m.waitForTimeout(300); await shot(m, 'move-e4-phone'); await box.getByRole('button', { name: GO }).click(); await said(m, 'このまま進めますか？'); await allowGoogle(m, () => box.getByRole('button', { name: 'このまま直す' }).click())
  await said(m, 'てわたし便りで、伝えなくて大丈夫ですか？'); await fits(m, '便りの窓'); await m.waitForTimeout(300); await shot(m, 'move-e5-phone'); await box.locator('.post-foot .btn').scrollIntoViewIfNeeded(); await box.locator('.post-foot .btn').click(); await m.frameLocator('.ad-peek').getByRole('heading', { name: '昼の会' }).waitFor(); await m.waitForTimeout(300); await shot(m, 'move-e6-phone'); await button(m, '便りにもどる').click(); await box.getByRole('button', { name: 'てわたし便りに投稿する' }).click(); await said(m, '投稿しました')
  step('スマホでも、直して、便りまで出せる')
  }

  if (part('F')) {
  const seat = (name) => b.getByRole('group', { name: 'この日の空き' }).getByRole('button', { name, exact: true }).getAttribute('aria-pressed')
  // 管理画面で紹介を出したあとに、ミューズが直した。日にちだけ動かしても、ミューズの文に戻る。前の文で上書きしない
  await goto('朝の会', 3); await field(b).getByText('つぎの文章です。').click(); await b.keyboard.press(LINE_END); await b.keyboard.type('管理画面の文。'); await b.getByRole('group', { name: 'この日の空き' }).getByRole('button', { name: '残りわずか' }).click(); await goPublic('更新する', first); await said(b, '同じ内容になりました'); assert.match(real('asa').description, /空き：残りわずか[\s\S]*管理画面の文。/)
  Object.assign(real('asa'), { description: '公開：する\n空き：あり\n\nミューズの新しい文。', edits: 9, edited: soon() }); await load()
  await goto('朝の会', 3); await said(b, 'ミューズの新しい文。'); assert.equal(await seat('残りわずか'), 'false'); await moveTo({ n: 5 }); await told(); await untold(); await settled(); await load()
  await goto('朝の会', 5); await said(b, 'ミューズの新しい文。'); assert.doesNotMatch(await field(b).innerText(), /管理画面の文/); assert.equal(await seat('出さない'), 'true'); await goPublic('更新する'); await said(b, '同じ内容になりました'); assert.match(real('asa').description, /ミューズの新しい文。/); assert.doesNotMatch(real('asa').description, /管理画面の文|残りわずか/)
  step('動かしたあとも、ミューズが直した文と空きのまま。前の文で上書きしない')

  // 下書きの会の名前にしても、その紹介は外に出ない
  await lower('書く会', 2); await goto('書く会', 9); await button(b, '下書きに戻す').click(); await press('この日から先の全部（2日）'); await press('下書きに戻す'); await said(b, '下書きに戻しました'); await settled(); await load()
  await goto('昼の会', 3); await ask(); await fill({ name: '書く会' }); assert.equal(await dialog.getByText('もう紹介があります').count(), 0); await press(GO); await said(b, '直しました'); assert.match(real('hiru').description, /昼の紹介です。/); assert.doesNotMatch(real('hiru').description, /書く会の紹介/); assert.equal(real('hiru').summary, '書く会'); await settled(); await load()
  step('下書きの会と同じ名前に直しても、下書きの紹介は、カレンダーにもサイトにも出ない')

  // 中止を投稿 → 下書きに戻す → 公開する。このときも「開催します」をすすめる
  await goto('朝の会', 10); await button(b, '中止する').click(); await press('中止する'); await told(); await press('てわたし便りに投稿する'); await said(b, '投稿しました'); await settled()
  await goto('朝の会', 10); await button(b, '下書きに戻す').click(); await said(b, '下書きにしました'); await settled(); await goto('朝の会', 10); await goPublic('公開する'); const [title] = await told(); assert.equal(title, '「朝の会」は、開催します'); await untold(); await settled(); await load(); await badge('朝の会', 10, '紹介あり')
  step('中止のお知らせを出した会は、下書きにしてから公開しても「開催します」をすすめる')

  // js/event-data.js に書いてある、この日だけのお知らせと空き。日にちを動かすと、いっしょに動く
  files['js/event-data.js'] = `${readFileSync('../js/event-data.js', 'utf8')}\nwindow.TEWATASHI_EVENTS.unshift({ match: '前からの会', blocks: [{ type: 'text', text: 'ファイルの紹介です。' }], dates: { '${iso(12)}': { status: '満席', blocks: [{ type: 'note', text: '今月のテーマは冬です。' }] } } });`
  await b.reload(); await button(b, 'イベント').click(); await list.first().waitFor(); r = await look(); assert.match(r.rows.find((t) => t.includes('前からの会')), /満席/); await r.page.locator('#event-list .ev-open', { hasText: '前からの会' }).first().click(); const first12 = new URL(r.page.url()).hash; await close(r)
  await goto('前からの会', 12); await said(b, '今月のテーマは冬です。'); await ask(); await fill({ n: 9, from: '13:00', to: '14:00' }); await allowGoogle(b, async () => { await press(GO); await press('このまま直す') }); await told(); await untold(); await settled()
  for (const loaded of [false, true]) { if (loaded) await load(); r = await close(await look(first12)); for (const t of [jp(9), '今月のテーマは冬です。', '前からの紹介です。']) assert.ok(r.text.includes(t), `${t}：${r.text}`); assert.match(r.rows.find((t) => t.includes('前からの会')), /満席/) }
  step('ファイルに書いてある、この日だけのお知らせも、新しい日に移る')

  // 何日も続く会を、カレンダーで動かした。前のアドレスで、新しい日が開く
  const days = (n) => ({ day: iso(n), start: { date: iso(n) }, end: { date: iso(n + 2) } }); gcal.events.push({ ...show('tabi', '合宿の会', 20, '10:00', '12:00', '泊まりの会です。'), ...days(20) }); await load(); r = await look(); await r.page.locator('#event-list .ev-open', { hasText: '合宿の会' }).first().click(); const was = new URL(r.page.url()).hash; await close(r); assert.match(was, new RegExp(iso(20)))
  Object.assign(real('tabi'), { ...days(25), edited: soon(), edits: 3 }); await load(); r = await close(await look(was)); assert.match(r.text, /合宿の会/); assert.ok(r.text.includes(jp(25)), r.text)
  step('何日も続く会が動いても、前のアドレスで開く')

  // 同じ窓で、続きからもう一度。先に終わった日を、ほかの人が直したとは言わない
  await goto('朝の会', 5); await ask(); await fill({ from: '10:30', to: '12:00' }); await press('この日から先の全部（3日）'); let count = 0; await b.route('**/gcal/**', async (x) => (x.request().method() === 'PATCH' && ++count === 2 ? x.abort() : x.continue())); await press(GO); await said(b, 'もう一度押すと、続きからできます'); await b.unroute('**/gcal/**')
  await press(GO); const [again, body] = await told(); assert.equal(again, '「朝の会」の時間が変わりました'); for (const n of [5, 10, 16]) assert.ok(body.includes(jp(n)), body); assert.equal((await dialog.locator('.post-foot .btn').innerText()), `${jp(5)}の予定を見る`); await untold(); await settled()
  assert.deepEqual(['asa', 'asa-2', 'asa-3'].map((uid) => times(real(uid)).map((t) => t.slice(11)).join()), Array(3).fill('10:30,12:00'))
  step('途中で止まっても、同じ窓で続きができる')

  // 投稿したときに、ちょうど自動の読みこみが終わった。「投稿しました」は、消えずに読める
  let go; late.hold = new Promise((ok) => { go = ok }); await goto('朝の会', 5); await moveTo({ from: '11:00' }); await told()
  await b.evaluate(() => { window.seen = []; setInterval(() => window.seen.push([performance.now(), document.querySelector('.ad-toast')?.innerText || '']), 50) })
  await press('てわたし便りに投稿する'); await said(b, '投稿しました'); go(); late.hold = null; await settled(); await b.getByText('更新しました', { exact: true }).waitFor()
  const told5 = (await b.evaluate(() => window.seen)).filter(([, t]) => t.startsWith('投稿しました')).map(([t]) => t); assert.ok(told5.at(-1) - told5[0] > 4000, `「投稿しました」が、すぐ消えた ${told5.at(-1) - told5[0]}`)
  step('「投稿しました」の知らせは、自動の読みこみが終わっても、読めるあいだ残る')
  }

  assert.deepEqual(problems, [])
  step('画面のエラーなし')
} catch (e) {
  if (SHOTS) for (const [i, page] of browser.contexts().flatMap((c) => c.pages()).entries()) await page.screenshot({ path: `${SHOTS}/plan-fail-${process.argv[2] || ''}-${i}.png` }).catch(() => {})
  console.log('画面のエラー:', problems)
  throw e
} finally { await browser.close(); server.close() }
