import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanBlocks, draftOf, endOf, leadOf, youtubeId, newsId, photosOf, noticeOf, numberPhotos, previewItem, previewOf, previewPhotos, publishedOf, editorBlocks, eventDraftOf, eventId, eventStart, safeUrl, siteBlocks, siteItem } from '../src/content.js'
import { conflictOf, descriptionOf, hiddenDescription, markOf, readDescription, seenOf, shownDescription, staleTimes } from '../src/description.js'
import { nameOf, nearby, noticeOfPlan, noticesOf, overlapsOf, placeOfEvent, planOfDraft, wrongPlace } from '../src/plans.js'
import { isMarked, movedEvent, staleIn, timeShown, titleOf } from '../src/move.js'
import { buttonOf, letterOf, planLetter, wordsOf } from '../src/letter.js'
import { readAutosave, removeAutosave, writeAutosave } from '../src/autosave.js'

const t = (text, bold) => ({ type: 'text', text, styles: bold ? { bold: true } : {} })
const link = (href, ...content) => ({ type: 'link', href, content })
const p = (...content) => ({ type: 'paragraph', content })
const li = (...content) => ({ type: 'bulletListItem', content })
const table = (...rows) => ({ type: 'table', content: { type: 'tableContent', rows: rows.map((cells) => ({ cells })) } })
const BODY = [
  p(t('はじめ'), t('太字', true), t('\n2行目'), link('https://example.com/a_(b)*?x=1&y=2', t('リンク[1]'))),
  { type: 'heading', props: { level: 1 }, content: [t('小見出し', true)] }, { type: 'heading', props: { level: 2 }, content: [t('大見出し')] },
  li(t('ひとつめ')), li(t('ふたつめ', true)), p(), li(t('別のリスト')),
  table([[t('参加費')], [t('300円'), link('https://example.com/', t('くわしく', true))]], [[], []]),
  { type: 'notice', content: [t('お休みです')] },
  { type: 'photo', props: { image: 'P'.repeat(20), caption: ' 本棚 <1> ', w: 800, h: 600 } }, { type: 'photo', props: { image: 'q'.repeat(20), caption: '', w: 0, h: 'x' } },
  { type: 'card', props: { url: 'https://example.com/a?b=1&c=2', title: '' } }, { type: 'card', props: { url: 'https://example.com/', title: 'ページ "名"' } },
  p(t('**太字ではない** a*b')), p(t('太字\n\n2段', true)), p(t('<script>alert(1)</script>')),
  { type: 'numberedListItem', props: { start: 3 }, content: [t('はじめに')] }, { type: 'numberedListItem', content: [t('つぎに', true)] }, li(t('点')),
  { type: 'quote', content: [t('引用\n2行目')] }, { type: 'divider' }, { type: 'video', props: { video: 'dQw4w9WgXcQ' } },
  { type: 'card', props: { url: 'https://example.com/c', title: '題', text: ` 説明 "1"\n${'あ'.repeat(300)}`, image: 'https://example.com/a.jpg?x=1&y=2' } }, { type: 'card', props: { url: 'https://example.com/d', title: '題', text: '', image: 'javascript:1' } },
]
const python = (code, input) => execFileSync('python3', ['-c', `import sys, json; sys.path.insert(0, '../tools'); import update_cms as u; d = json.load(sys.stdin); print(json.dumps(${code}, ensure_ascii=False))`], { input: JSON.stringify(input), encoding: 'utf8' })

test('本文：サイトの種類に変わる', () => {
  const site = siteBlocks(cleanBlocks(BODY))
  assert.deepEqual(site.map((b) => b.type), ['text', 'h', 'h', 'list', 'list', 'facts', 'note', 'image', 'image', 'card', 'card', 'text', 'text', 'text', 'steps', 'list', 'quote', 'line', 'video', 'card', 'card'])
  assert.equal(site[0].text, 'はじめ**太字**\n2行目[リンク［1］](https://example.com/a_%28b%29%2A?x=1&y=2)')
  assert.deepEqual(site[5].items, [['参加費', '300円**[くわしく](https://example.com/)**']])
})
test('仕上がりの確認（JavaScript）と書き出し（Python）が、同じ結果になる', () => {
  const clean = cleanBlocks(BODY)
  assert.deepEqual(JSON.parse(python('u.site_blocks(d)', clean)), siteBlocks(clean))
  // 記事のページ（Python）と、画面（js/post.js）の文章の形
  const window = {}
  new Function('window', readFileSync('../js/post.js', 'utf8'))(window)
  assert.equal(JSON.parse(python('u.blocks_html(d)', siteBlocks(clean))), window.TEWATASHI_POST.blocksHtml(siteBlocks(clean)))
  for (const d of ['2026-06', '2027-01-08']) assert.equal(JSON.parse(python('u.day_label(d)', d)), window.TEWATASHI_POST.day(d))
  // 記事の下のボタン。自分のサイトは同じ画面で、ほかのサイトは新しい画面で開く。あぶないアドレス・文字のないものは捨てる
  const made = [['1月22日の予定 <b>"を見る', 'https://tewatashi-lib.com/calendar.html#event-2026-01-22-eabc'], ['トップ', 'https://tewatashi-lib.com/'], ['にせもの', 'https://tewatashi-lib.com.evil.example/a'], ['ほか', 'https://example.com/?a=1&b=2'], ['インスタ', 'https://www.instagram.com/x/'], ['x', 'javascript:1'], ['', 'https://example.com/'], [5, 'https://example.com/']].map(([label, url]) => ({ type: 'button', props: { label, url } }))
  const buttons = siteBlocks(cleanBlocks(made)), markup = window.TEWATASHI_POST.blocksHtml(buttons); assert.equal(buttons.length, 5); assert.deepEqual(JSON.parse(python('u.site_blocks(d)', cleanBlocks(made))), buttons); assert.equal(JSON.parse(python('u.blocks_html(d)', buttons)), markup)
  assert.match(markup, /<a class="btn" href="calendar\.html#event-2026-01-22-eabc">/); assert.match(markup, /href="https:\/\/tewatashi-lib\.com\.evil\.example\/a" target="_blank"/); assert.doesNotMatch(markup, /<b>"/)
  const urls = ['https://example.com', 'https://example.com/あ', 'http://example.com/', 'javascript:alert(1)', 'https://a b.com/', 'https://user@example.com/', 'https://example.com/"x', '/relative', '', 'https://example.com:8080/a?b#c'].map((u) => [u, safeUrl(u)])
  for (const [, safe] of urls) if (safe) assert.equal(JSON.parse(python('u.safe_url(d)', safe)), safe)
  assert.deepEqual(urls.filter(([, safe]) => !safe).map(([u]) => u), ['http://example.com/', 'javascript:alert(1)', 'https://a b.com/', 'https://user@example.com/', '/relative', ''])
})
test('YouTubeのアドレス、表紙の大きさ、説明欄に書く形', () => {
  for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'https://youtu.be/dQw4w9WgXcQ?si=x', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ']) assert.equal(youtubeId(u), 'dQw4w9WgXcQ')
  for (const u of ['https://www.youtube.com/@channel', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'https://example.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/"><script>', 'x', '']) assert.equal(youtubeId(u), '')
  const form = { date: '2026-06', title: '題', text: '', mode: 'article', url: '', cover: 'c'.repeat(20), coverX: 20, coverY: 30 }
  assert.ok(!('coverZoom' in draftOf(form, BODY, true)) && !('coverZoom' in draftOf({ ...form, cover: 'person:map:red', coverZoom: 200 }, BODY, true)))
  const d = publishedOf(draftOf({ ...form, coverZoom: 999 }, BODY, true)); assert.equal(d.coverZoom, 300)
  const site = siteItem({ ...d, id: 'x' }); assert.deepEqual(site.image, { src: `assets/news/${'c'.repeat(20)}.jpg`, x: 20, y: 30, zoom: 300 })
  const fields = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Number.isInteger(v) ? { integerValue: String(v) } : { stringValue: v }]))
  assert.deepEqual(JSON.parse(python('u.read_news(d)', { name: 'a/x', fields })), site)
  const window = {}; new Function('window', readFileSync('../js/post.js', 'utf8'))(window)
  for (const image of [site.image, { ...site.image, zoom: 125 }, { src: 'a.jpg', x: 1, y: 2 }]) assert.ok(window.TEWATASHI_POST.articleHtml({ ...site, image }).includes(JSON.parse(python('u.cover_html(d)', image))))
  assert.equal(leadOf(site.blocks, 110), JSON.parse(python('u.lead_of(d, 110)', site.blocks)))
  const note = window.TEWATASHI_POST.writeNote(site.blocks)
  for (const part of ['1. はじめに\n2. つぎに', '引用\n2行目', '動画：https://www.youtube.com/watch?v=dQw4w9WgXcQ']) assert.ok(note.includes(part), part)
  assert.deepEqual(editorBlocks(site.blocks).slice(-7).map((b) => b.type), ['numberedListItem', 'bulletListItem', 'quote', 'divider', 'video', 'card', 'card'])
})
test('書き出しは、あぶないリンクと知らないブロックを捨てる', () => {
  const evil = [{ type: 'image', props: { url: 'x' } }, { type: 'html', content: [t('x')] }, { type: 'photo', props: { image: '../x' } }, { type: 'photo' }, { type: 'video', props: { video: '"><script>' } }, { type: 'video' }, { type: 'card', props: { url: 'javascript:1' } }, p(link('javascript:alert(1)', t('押す'))), p(link('http://example.com', t('古い'))), null, 'x', table([[t('a')], [t('b')], [t('c')]]), { type: 'table' }, { type: 'paragraph', content: 'x' }]
  assert.deepEqual(JSON.parse(python('u.site_blocks(d)', evil)), [{ type: 'text', text: '押す' }, { type: 'text', text: '古い' }])
  assert.deepEqual(siteBlocks(cleanBlocks([p(link('javascript:alert(1)', t('押す')))])), [{ type: 'text', text: '押す' }])
  assert.throws(() => cleanBlocks([table([[t('a')], [t('b')], [t('c')]])]), /2列/)
})
test('保存の前の確かめ', () => {
  const form = { date: '2026-06', title: ' 題 ', text: 'ひとこと', mode: 'link', url: 'https://example.com/a', cover: 'c'.repeat(20), coverX: 50, coverY: 12.4 }
  assert.equal(draftOf(form, BODY, true).title, '題')
  const pub = publishedOf(draftOf(form, BODY, true))
  assert.equal(pub.bodyJson, '') // 選んでいない本文は出さない
  assert.ok(!('mode' in pub))
  assert.deepEqual([pub.cover, pub.coverY], ['c'.repeat(20), 12])
  assert.deepEqual(photosOf(draftOf(form, BODY, true)), ['c', 'P', 'q'].map((c) => c.repeat(20)))
  assert.equal(draftOf({ ...form, cover: '../x' }, [], false).cover, '')
  const drawn = draftOf({ ...form, cover: 'person:tea-time:red' }, [], false)
  assert.equal(drawn.cover, 'person:tea-time:red'); assert.deepEqual(photosOf(drawn), [])
  assert.equal(draftOf({ ...form, cover: 'person:tea-time:pink' }, [], false).cover, '')
  assert.throws(() => draftOf({ ...form, date: '2026-13-01' }, [], false), /日付/)
  assert.match(newsId('2027-01-08'), /^20270108-[a-z0-9]{6}$/)
  assert.match(newsId('2026-06'), /^20260601-/)
  assert.equal(publishedOf(draftOf({ ...form, mode: 'article' }, BODY, true)).url, '')
  assert.throws(() => draftOf({ ...form, title: ' ' }, [], false), /タイトル/)
  assert.throws(() => draftOf({ ...form, url: 'http://a.com' }, [], false), /https/)
  assert.throws(() => draftOf({ ...form, url: '' }, [], true), /アドレス/)
  assert.throws(() => draftOf({ ...form, mode: 'article' }, [p()], true), /本文/)
  assert.doesNotThrow(() => draftOf({ ...form, mode: 'article', url: '', text: '' }, [], false))
})
test('書きかけの保存', () => {
  const box = new Map(), store = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) }
  assert.equal(readAutosave('a', store), null)
  assert.ok(writeAutosave('a', { form: {}, blocks: [] }, store) && readAutosave('a', store))
  removeAutosave('a', store); assert.equal(readAutosave('a', store), null)
  assert.equal(writeAutosave('a', {}, { setItem() { throw new Error('full') } }), false)
})
test('書き出し：並び順、記事のページ、写真、失敗したときに前のファイルを残す', async () => {
  const A = 'a'.repeat(20), B = 'b'.repeat(20)
  const doc = (id, date, created, extra = {}) => ({ name: `x/published/${id}`, fields: Object.fromEntries([...Object.entries({ kind: 'news', date, title: id, text: 't', url: 'https://example.com/', bodyJson: '', ...extra }).map(([k, v]) => [k, { stringValue: v }]), ['createdAt', { timestampValue: created }], ['showAt', { timestampValue: created }]]) })
  const body = JSON.stringify([p(t('はじめの"文章"', true)), { type: 'photo', props: { image: A, caption: '絵', w: 3, h: 2 } }, { type: 'photo', props: { image: B, caption: '読めない', w: 3, h: 2 } }])
  let documents = [doc('old', '2025-01', '2026-01-01T00:00:00Z', { cover: 'person:no-such:red' }), doc('first', '2026-06', '2026-01-01T00:00:00Z', { cover: 'person:tea-time:red' }), doc('bad', '2026-06', '2026-01-01T00:00:00Z', { url: 'javascript:x' }), doc('20260601-second', '2026-06-01', '2026-02-01T00:00:00Z', { title: '題<b>', url: '', bodyJson: body, cover: A })]
  const asked = []
  const server = createServer((req, res) => {
    asked.push(req.url)
    if (req.url.endsWith(':runQuery')) return req.toArray().then((body) => { const isGone = String(Buffer.concat(body)).includes('"gone"'); return res.writeHead(documents ? 200 : 500).end(JSON.stringify([...(isGone ? [{ name: 'x/gone/g', fields: { at: { timestampValue: '2026-03-01T00:00:00.5Z' } } }] : documents || []).map((document) => ({ document })), { readTime: 'x' }])) })
    const ok = req.url.endsWith(`/images/${A}`)
    return res.writeHead(ok ? 200 : 403).end(JSON.stringify(ok ? { fields: { data: { stringValue: '/9j/4AAQ' } } } : {}))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const host = `127.0.0.1:${server.address().port}`, root = mkdtempSync(join(tmpdir(), 'cms-')), out = join(root, 'js/cms-data.js'), page = join(root, 'news/20260601-second.html'), photo = join(root, `assets/news/${A}.jpg`)
  const run = (h = host, ...args) => new Promise((r) => { const c = spawn('python3', ['../tools/update_cms.py', '--root', root, ...args], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: h }, stdio: 'ignore' }); c.on('close', r) })
  const news = () => { const window = {}; new Function('window', readFileSync(out, 'utf8'))(window); return window.TEWATASHI_CMS.news }
  try {
    assert.equal(await run(), 0)
    assert.deepEqual(news().map((n) => n.id), ['20260601-second', 'first', 'old'])
    assert.deepEqual([news()[0].lead, news()[0].image, 'blocks' in news()[0]], ['はじめの"文章"', { src: `assets/news/${A}.jpg`, x: 50, y: 50 }, false])
    assert.deepEqual([news()[1].image, news()[2].image], [{ person: 'tea-time', tone: 'red' }, undefined])
    assert.match(readFileSync(out, 'utf8'), /"seen": "2026-03-01T00:00:00.5Z"/) // ここまでは書き出した、というしるし
    const html = readFileSync(page, 'utf8')
    // 公開したばかりの記事を画面で作る形（js/post.js）と、書き出したページが同じ
    const window = {}; new Function('window', readFileSync('../js/post.js', 'utf8'))(window)
    const made = window.TEWATASHI_POST.articleHtml({ id: 'x', date: '2026-06-01', title: '題<b>', image: news()[0].image, blocks: siteBlocks(JSON.parse(body).slice(0, 2)) })
    assert.ok(html.includes(made.trim()), made)
    for (const part of ['<base href="../">', '<title>題&lt;b&gt;｜', 'content="はじめの&quot;文章&quot;"', 'content="article"', '<h1>題&#60;b&#62;</h1>', '2026年6月1日', `<img src="assets/news/${A}.jpg" alt="絵" width="3" height="2">`, 'class="page-art"', 'js/news.js']) assert.ok(html.includes(part), part)
    assert.doesNotMatch(html, /読めない|news-all|題<b>/)
    // リンクを送ったときの画像。こわれた写真のときは、写真のまま。表紙が変わると、名前も変わり、前のものは消える
    const shares = () => readdirSync(join(root, 'assets/news')).filter((f) => f.startsWith('share-'))
    assert.ok(html.includes(`og:image" content="https://tewatashi-lib.com/assets/news/${A}.jpg"`)); assert.deepEqual(shares(), [])
    copyFileSync('../assets/images/photo-table.jpg', photo); assert.equal(await run(), 0)
    const [first] = shares(); assert.match(first, /^share-[0-9a-f]{16}\.jpg$/); assert.ok(readFileSync(page, 'utf8').includes(`og:image" content="https://tewatashi-lib.com/assets/news/${first}"`))
    const cover = documents[3].fields.cover; documents[3].fields.cover = { stringValue: 'person:tea-time:blue' }; assert.equal(await run(), 0)
    const drawn = shares(); assert.equal(drawn.length, 1); assert.notEqual(drawn[0], first)
    documents[3].fields.cover = cover; assert.equal(await run(), 0); assert.deepEqual(shares(), [first])
    assert.ok(existsSync(photo)); assert.ok(!asked.some((u) => /drafts|editors/.test(u)))
    const kept = [out, page].map((f) => readFileSync(f, 'utf8'))
    asked.length = 0; assert.equal(await run(), 0); assert.ok(!asked.some((u) => u.endsWith(A))) // 前に書き出した写真は、読み直さない
    const all = documents
    documents = null; assert.notEqual(await run(), 0) // サーバーの失敗
    assert.notEqual(await run('127.0.0.1:1'), 0) // つながらない
    documents = []; assert.notEqual(await run(), 0) // 急に0件
    assert.deepEqual([out, page].map((f) => readFileSync(f, 'utf8')).map((s) => s.replace(/"events": \[[^]*/, '')), kept.map((s) => s.replace(/"events": \[[^]*/, ''))); assert.ok(existsSync(photo))
    // ニュースが0件でも、イベントの紹介は更新する
    const event = { name: 'x/published/e1', fields: Object.fromEntries([...Object.entries({ kind: 'event', title: '会', base: '', tone: 'red', person: 'tea-time', bodyJson: '[]', buttonsJson: '[]', daysJson: '{}' }).map(([k, v]) => [k, { stringValue: v }]), ['names', { arrayValue: { values: [{ stringValue: '会' }] } }]]) }
    documents = [event]; assert.notEqual(await run(), 0)
    assert.equal(news().length, 3); assert.match(readFileSync(out, 'utf8'), /"names": \["会"\]/)
    documents = all.slice(0, 1); assert.equal(await run(), 0) // 公開をやめた記事は、ページも写真も消える
    assert.ok(!existsSync(page) && !existsSync(photo)); assert.deepEqual(shares(), [])
    documents = []; assert.equal(await run(host, '--allow-empty'), 0)
    assert.deepEqual(news(), [])
  } finally { server.close() }
})
test('イベント：いま出ている紹介を、エディタの形にして戻しても変わらない', () => {
  const window = {}
  new Function('window', readFileSync('../js/event-data.js', 'utf8'))(window)
  for (const e of window.TEWATASHI_EVENTS) if (e.blocks) assert.deepEqual(siteBlocks(editorBlocks(e.blocks)), e.blocks, e.match)
})
test('イベント：保存する形と、書き出し（JavaScript と Python）が同じになる', async () => {
  const start = eventStart({ name: 'お話のタネの会 第3回', heading: 'お話のタネの会', base: 'お話のタネの会', fixed: { tone: '', person: 'talking' }, dates: { '2027-01-15': { status: '満席', blocks: [{ type: 'note', text: '**テーマ**' }, { type: 'text', text: '続き' }] }, '2026-01-01': { status: '終わり' }, '2027-02-01': { time: '11時' } }, post: { written: true, blocks: [{ type: 'text', text: 'あ' }], buttons: [{ label: '主催者', url: 'https://example.com/' }] } }, (t) => t.replace(/ 第.*/, ''))
  start.form.days['2027-02-05'] = { blocks: [{ type: 'heading', props: { level: 2 }, content: [t('a*b')] }, li(t('ひとつ')), { type: 'photo', props: { image: 'D'.repeat(20), caption: '', w: 1, h: 1 } }], status: '' }
  start.form.days['2027-02-06'] = { blocks: [p()], status: '' } // 何も書いていない日
  const d = eventDraftOf(start.form, [...start.blocks, ...BODY], '2026-12-29')
  const site = siteItem({ ...d, id: 'e1' })
  assert.deepEqual(Object.keys(site.days), ['2027-01-15', '2027-02-05'])
  assert.deepEqual(site.days['2027-01-15'], { status: '満席', blocks: [{ type: 'note', text: '**テーマ**' }, { type: 'text', text: '続き' }] })
  assert.deepEqual(site.days['2027-02-05'].blocks.map((b) => [b.type, b.big]), [['h', true], ['list', undefined], ['image', undefined]])
  assert.ok(photosOf(d).includes('D'.repeat(20)))
  const fields = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Array.isArray(v) ? { arrayValue: { values: v.map((stringValue) => ({ stringValue })) } } : { stringValue: v }]))
  assert.deepEqual(JSON.parse(python('u.read_event(d)', { name: 'x/published/e1', fields })), siteItem({ ...d, id: 'e1' }))
  // 公開した時刻。Firestoreの時刻でも、文字でも、Pythonでも同じ秒になる
  const at = '2026-12-29T15:47:33.987654Z', dated = siteItem({ ...d, id: 'e1', publishedAt: at })
  assert.equal(dated.at, 1798559253); assert.deepEqual(siteItem({ ...d, id: 'e1', publishedAt: { toMillis: () => Date.parse(at) } }), dated)
  assert.deepEqual(JSON.parse(python('u.read_event(d)', { name: 'x/published/e1', fields: { ...fields, publishedAt: { timestampValue: at } } })), dated)
  assert.throws(() => eventDraftOf({ ...start.form, buttons: [{ label: '押す', url: 'http://x.com' }] }, [], '2026-01-01'), /https/)
  assert.match(await eventId('会'), /^[0-9a-f]{20}$/)
  const bad = { ...fields, person: { stringValue: 'nai' }, tone: { stringValue: 'x' }, buttonsJson: { stringValue: '[{"label":"a","url":"javascript:1"}]' }, daysJson: { stringValue: '{"x":{"status":"満席"},"2027-01-01":{"blocks":"a"}}' } }
  const read = JSON.parse(python('u.read_event(d)', { name: 'x/published/e1', fields: bad }))
  assert.deepEqual([read.person, read.tone, read.buttons, read.days], ['', '', [], {}])
})
test('サイトを開いたとき：書き出しのあとに変わった分だけを重ねる', async () => {
  globalThis.__PEOPLE__ = ['tea-time']
  const { merge } = await import('../src/merge.js')
  const old = (id, date) => ({ id, date, title: id, text: '', url: 'https://example.com/' })
  const doc = (id, date, extra = {}) => ({ id, kind: 'news', date, title: id, text: '', url: '', cover: 'person:tea-time:red', coverX: 50, coverY: 50, bodyJson: JSON.stringify(BODY), createdAt: '2027-01-01T00:00:00Z', ...extra })
  const base = { seen: 's', news: [old('c', '2026-12'), old('b', '2026-06'), old('a', '2025-01')], events: [{ id: 'e1' }] }
  const out = merge(base, [{ id: 'c' }, { id: 'b' }, { id: 'e1' }], [doc('new', '2027-01-08'), doc('b', '2026-06', { title: '直した' }), doc('bad', '2027-01-09', { bodyJson: '{' }), doc('empty', '2027-01-09', { bodyJson: '[]' })])
  assert.deepEqual(out.news.map((n) => [n.id, n.title, Boolean(n.fresh)]), [['new', 'new', true], ['b', '直した', false], ['a', 'a', false]])
  assert.deepEqual([out.removed, out.events], [['c', 'e1'], []])
  assert.equal(out.news[0].lead, JSON.parse(python('u.lead_of(d, 80)', out.news[0].blocks))); assert.equal(leadOf([{ type: 'text', text: 'あ'.repeat(90) }]).length, 81)
  assert.equal(merge({}, [], []).news, undefined) // 一度も公開していないあいだは、js/data.js のニュースを出す
  assert.deepEqual(merge(base, [], []).news, base.news)
})

test('カレンダーの説明：管理画面が書いたものを、サイトの取りこみ（Python）が同じに読む', () => {
  const window = {}
  new Function('window', readFileSync('../js/post.js', 'utf8'))(window)
  globalThis.window = window
  const post = window.TEWATASHI_POST
  const read = (text) => JSON.parse(execFileSync('python3', ['-c', "import sys, json; sys.path.insert(0, '../tools'); import update_calendar as u; d = json.load(sys.stdin); print(json.dumps(u.read_note(u.plain(d.replace(chr(92), chr(92) * 2).replace(chr(10), chr(92) + 'n'))), ensure_ascii=False))"], { input: JSON.stringify(text), encoding: 'utf8' }))
  const same = (text) => { const js = readDescription(text), py = read(text); assert.deepEqual([js.public, js.status, js.today, js.body], [py.public === true, py.status || '', py.today, py.note], text) }
  const MUSE = '公開：する\nイベント時間：11:00〜12:00\n貸出時間：10:00〜12:00\n空き：あり\n\n誰でも参加できます。お気軽にどうぞ。\n\n参加費：1,000円\n定員：15名ほど\n\n申し込みは、DMからお願いします。\n申し込み：https://www.instagram.com/x'
  const HTML = '<p>公開：する</p>空き：満席<br>この日のお知らせ：冬の&amp;本<br><br><b>■持ちもの</b><ul><li>本</li><li><a href="https://example.com/?a=1&amp;b=2">くわしく</a></li></ul>'
  for (const text of [MUSE, HTML, '', '公開: しない', '公開：OK\r\n空き:残りわずか\r\n\r\n\r\n\r\n文章', 'ただのメモ\n空き：満席だった']) if (!/だった/.test(text)) same(text)
  for (const line of ['①10:00〜10:40 ②10:50〜11:30', '10:00〜10:40、10:50〜11:30', '１回目 10時〜10時40分 ／ ２回目 10時50分〜11時30分']) {
    const twice = `公開：する\nイベント時間：${line}\n貸出時間：9:50〜11:50\n\n文章`
    same(twice); assert.deepEqual(read(twice).times, { イベント時間: [600, 690], 貸出時間: [590, 710] }); assert.match(read(twice).note, /イベント時間/)
  }
  // 「お教室：はい／いいえ」は設定の行。紹介文には出さず、管理画面で直しても残す。ほかの言葉なら、紹介文のまま
  for (const [line, lesson] of [['お教室：はい', true], ['お教室: はい', true], ['お教室：いいえ', false]]) {
    const text = `公開：する\n${line}\n\n文章`
    same(text); assert.equal(read(text).lesson, lesson); assert.equal(read(text).note, '文章')
    assert.match(descriptionOf(readDescription(text), { status: '満席', today: '', body: '直した文章' }), /^お教室[:：] ?(?:はい|いいえ)$/m)
  }
  same('お教室：はい'); assert.equal(read('お教室：はい').lesson, true)
  same('公開：する\n\nお教室：ピアノ'); assert.equal(read('お教室：ピアノ').note, 'お教室：ピアノ')
  assert.equal(readDescription(HTML).body, '■持ちもの\n\n・本\n・くわしく：https://example.com/?a=1&b=2')

  // ミューズの文章を管理画面で開いて、そのまま書いても、中身が変わらない
  const note = post.readNote(readDescription(MUSE).body)
  const again = post.writeNote(siteBlocks(editorBlocks(note.blocks)), note.buttons)
  assert.deepEqual(post.readNote(again), note)
  assert.equal(post.writeNote(post.readNote(again).blocks, note.buttons), again) // 2回目からは、1文字も変わらない
  // いろいろなブロックを書いて、読み戻す。設定の行とまちがえない。写真は入らない
  const blocks = [...siteBlocks(cleanBlocks(BODY)), { type: 'text', text: '貸出時間：1:00〜2:00\n公開：しない' }]
  const body = post.writeNote(blocks, [{ label: 'Instagramから申し込む', url: 'https://example.com/z' }, post.ASK])
  assert.doesNotMatch(body, /assets|ig\.me/); assert.match(body, /^はじめ太字$/m); assert.match(body, /※貸出時間/); assert.match(body, /※公開/)
  assert.deepEqual(post.readNote(body).buttons.at(-1), { label: 'Instagramから申し込む', url: 'https://example.com/z' })
  const now = readDescription(MUSE), next = { status: '満席', today: post.oneLine([{ type: 'note', text: '冬の\n本' }, { type: 'list', items: ['手ぶくろ'] }]), body }
  const text = descriptionOf(now, next)
  same(text); const py = read(text)
  assert.deepEqual([py.public, py.status, py.today, py.note, py.times], [true, '満席', '冬の 本 ・手ぶくろ', body, { イベント時間: [660, 720], 貸出時間: [600, 720] }])
  assert.equal(descriptionOf(readDescription(text), next), null) // 同じ内容なら、書かない
  const back = descriptionOf(readDescription(text), { status: '', today: '', body: now.body })
  assert.deepEqual(readDescription(back), now)

  // 先に直されていたら、わかる
  const seen = seenOf({ status: '', today: '', note: now.body })
  assert.equal(conflictOf(now, [seen], next), false)
  assert.equal(conflictOf({ ...now, status: '満席' }, [seen], { ...next, status: '' }), true)
  assert.equal(conflictOf({ ...now, body: '別の文章' }, [seen], next), true)
  assert.equal(conflictOf({ ...now, body: '' }, [seen], next), false)
  assert.equal(conflictOf(readDescription(text), [seen], next), false) // もう書きこめていたとき
  assert.notEqual(markOf('あ'), markOf('い'))
  const form = { title: '会', names: ['会'], base: '', tone: '', person: '', buttons: [], days: {}, seen: { day: '2099-01-01', ...seen } }
  assert.deepEqual(JSON.parse(eventDraftOf(form, [], '2027-01-01', false).daysJson), { '2099-01-01': { seen } })
  assert.equal(eventDraftOf(form, [], '2027-01-01', true).daysJson, '{}') // 公開するものには入れない
})

// ---- カレンダーで文章が直されても、写真・動画・リンクを消さない
const loadPost = () => { const window = {}; new Function('window', readFileSync('../js/post.js', 'utf8'))(window); globalThis.window = window; return window.TEWATASHI_POST }
test('取りこみ：直された段落だけが変わり、写真・動画・カード・太字・リンクは残る', () => {
  const post = loadPost()
  const img = (no, caption = '') => ({ type: 'image', no, src: `${no}.jpg`, alt: caption, caption })
  const B = [
    { type: 'text', text: 'はじめの**大事な**文です。' }, img(1, '作品'), { type: 'text', text: '[作り方のページ](https://example.com/how)を見てください。' },
    { type: 'video', id: 'dQw4w9WgXcQ' }, { type: 'card', url: 'https://example.com/a', title: '紹介の記事' }, { type: 'line' }, { type: 'h', text: '持ちもの' },
    { type: 'list', items: ['**はさみ**', 'のり'] }, { type: 'facts', items: [['参加費', '500円'], ['定員', '6名']] }, { type: 'note', text: '雨の日も、やります。' }, img(2), { type: 'text', text: '終わりの文です。' },
  ]
  const Q = [{ label: '申し込み', url: 'https://example.com/form' }]
  const base = post.writeNote(B, Q), go = (f) => post.keepMerge(B, Q, f(base)), show = (r) => r.blocks.map((b) => (b.type === 'image' ? `写真${b.no}` : b.type)).join(' '), all = show({ blocks: B })
  assert.match(base, /^［写真1：作品］$/m); assert.match(base, /^［写真2］$/m)
  assert.deepEqual(post.keepMerge(B, Q, base), { blocks: B, buttons: Q, kept: [], unknown: [] })
  assert.deepEqual(post.readNote(base).blocks.filter((b) => JSON.stringify(b).includes('写真')), []) // 目印は、文字のまま出さない
  const only = (r, i, want) => { assert.deepEqual(r.blocks.filter((_, n) => n !== i), B.filter((_, n) => n !== i)); assert.deepEqual(r.blocks[i], want); assert.deepEqual(r.buttons, Q); assert.deepEqual(r.kept, []) }
  only(go((s) => s.replace('終わりの文', 'おわりの文')), 11, { type: 'text', text: 'おわりの文です。' })
  only(go((s) => s.replace('大事な文です', '大事な、みじかい文です')), 0, { type: 'text', text: 'はじめの**大事な**、みじかい文です。' })
  only(go((s) => s.replace('を見てください', 'も見てください')), 2, { type: 'text', text: '[作り方のページ](https://example.com/how)も見てください。' })
  only(go((s) => s.replace('・のり', '・のり\n・えんぴつ')), 7, { type: 'list', items: ['**はさみ**', 'のり', 'えんぴつ'] })
  only(go((s) => s.replace('500円', '800円')), 8, { type: 'facts', items: [['参加費', '800円'], ['定員', '6名']] })
  only(go((s) => s.replace('雨の日も、やります', '雨の日も、ひらきます')), 9, { type: 'note', text: '雨の日も、ひらきます。' })
  let r = go((s) => s.replace('［写真1：作品］\n\n', '').replace('終わりの文です。', '終わりの文です。\n\n［写真1：作品］')) // 目印を動かす
  assert.match(show(r), /text 写真1$/); assert.equal(show(r).match(/写真1/g).length, 1)
  for (const [f, kept] of [[(s) => s.replace('［写真2］\n\n', ''), ['［写真2］']], [(s) => s.replace(/動画：.*\n\n/, ''), ['動画：https://www.youtube.com/watch?v=dQw4w9WgXcQ']], [(s) => s.replace(/紹介の記事：.*\n\n/, ''), ['紹介の記事：https://example.com/a']]]) {
    r = go(f); assert.equal(show(r), all); assert.deepEqual(r.kept.map(post.markOf), kept) // 消されていても、残して知らせる
  }
  r = go((s) => s.replace('［写真1：作品］', '[写真１]')); assert.equal(show(r), all); assert.deepEqual(r.kept, []) // 全角・半角のちがい
  r = go((s) => `${s}\n\n［写真1：作品］`); assert.equal(show(r).match(/写真1/g).length, 1)
  r = go((s) => `${s}\n\n［写真9］`); assert.equal(show(r), all); assert.deepEqual(r.unknown, ['［写真9］'])
  r = go((s) => s.replace('。\n\n［写真1：作品］\n\n', '。\n［写真1：作品］\n')); assert.equal(show(r), all)
  r = go(() => '目印も全部消して、書き直した話。'); assert.deepEqual(r.kept.length, 4); assert.ok(r.blocks.some((b) => b.text === '目印も全部消して、書き直した話。')); assert.deepEqual(r.buttons, [])
  r = go((s) => `${s}\n新しいボタン：https://example.com/new`); assert.deepEqual(r.buttons.map((b) => b.label), ['申し込み', '新しいボタン'])
})
test('写真の番号：会ごとに1から。消しても使い回さず、写しは別の番号になる', () => {
  const photo = (no) => ({ type: 'photo', props: { image: 'p'.repeat(20), caption: '', w: 1, h: 1, ...(no && { no }) } })
  const nos = ({ blocks, seq }) => [blocks.filter((b) => b.type === 'photo').map((b) => b.props.no), seq]
  assert.deepEqual(nos(numberPhotos([photo(), p(t('文')), photo()])), [[1, 2], 2])
  assert.deepEqual(nos(numberPhotos([photo(3), photo()], 5)), [[3, 6], 6])
  assert.deepEqual(nos(numberPhotos([photo(2), photo(2)], 2)), [[2, 3], 3])
  const form = { title: '会', names: ['会'], base: '', tone: '', person: '', buttons: [], days: {}, photoSeq: 4 }
  const draft = eventDraftOf(form, [photo()], '2027-01-01', false)
  assert.equal(draft.photoSeq, 5); assert.equal(siteItem({ ...draft, id: 'x' }).blocks[0].no, 5)
  assert.deepEqual(JSON.parse(python('u.site_blocks(d)', cleanBlocks([photo(7)]))), siteBlocks(cleanBlocks([photo(7)])))
})

// ---- 下書きに戻した会と、中止の会
test('予定に重ねる：場所をおさえたまま・あける・中止・くり返し。元のカレンダーは変えない', () => {
  const { withNotices, linkKey } = loadPost()
  const calendar = {
    '2027-01-10': { open: [660, 1020], busy: [[600, 720], [780, 900]], events: [{ title: '朝の会', time: [600, 720], uid: 'a', edited: 1 }, { title: '昼の会', time: [780, 900], uid: 'b', edited: 1 }], uses: [{ time: [600, 720], event: 0 }, { time: [780, 900], event: 1 }] },
    '2027-01-17': { events: [{ title: '昼の会', time: [780, 900], uid: 'b', edited: 1 }], busy: [[780, 900]], uses: [{ time: [780, 900], event: 0 }] },
  }
  const copy = structuredClone(calendar), D = '2027-01-10', hide = { uid: 'a', day: D, series: false, held: true, n: 0, at: 100 }
  assert.equal(withNotices(calendar, []), calendar)
  let days = withNotices(calendar, [hide])
  assert.deepEqual(days[D].events.map((e) => e.title), ['昼の会']); assert.deepEqual(days[D].uses, [{ time: [600, 720] }, { time: [780, 900], event: 0 }]); assert.deepEqual(days[D].busy, copy[D].busy)
  days = withNotices(calendar, [{ ...hide, held: false }])
  assert.deepEqual(days[D].uses, [{ time: [780, 900], event: 0 }]); assert.deepEqual(days[D].busy, [[780, 900]])
  // くり返しは、その日だけ
  days = withNotices(calendar, [{ ...hide, uid: 'b', series: true, n: 1 }]); assert.equal(days['2027-01-17'].events.length, 1); assert.equal(days[D].events.length, 1)
  days = withNotices(calendar, [{ ...hide, uid: 'b', n: 1 }]); assert.equal(days['2027-01-17'].events, undefined)
  // 中止は、元の場所に「中止」で出る。場所はあく
  const stop = { ...hide, held: false, state: 'cancelled', event: { title: '朝の会', time: [600, 720] } }
  days = withNotices(calendar, [stop])
  assert.deepEqual(days[D].events.map((e) => [e.title, e.state]), [['朝の会', 'cancelled'], ['昼の会', undefined]]); assert.deepEqual(days[D].uses, [{ time: [780, 900], event: 1 }])
  const gone = structuredClone(calendar); gone[D].events.shift(); gone[D].uses = [{ time: [780, 900], event: 0 }]
  assert.deepEqual(withNotices(gone, [stop])[D].events.map((e) => e.title), ['朝の会', '昼の会']) // 取りこみのあとも同じ
  const again = structuredClone(calendar); again[D].events[0] = { ...again[D].events[0], uid: 'new', title: '朝の会 第2回' }
  assert.deepEqual(withNotices(again, [stop])[D].events.map((e) => e.state), [undefined, undefined]) // 同じ会がまた入ったら、新しいほうだけ
  const back = structuredClone(calendar); back[D].events[0].edited = 1000
  assert.deepEqual(withNotices(back, [stop])[D].events.map((e) => e.state), [undefined, undefined]) // カレンダーで元に戻されたら、出す
  assert.deepEqual(calendar, copy); assert.match(linkKey('a'), /^e[0-9a-z]+$/); assert.notEqual(linkKey('a'), linkKey('b'))
})
test('下書きのあいだに、カレンダーのほうで変わったことに気づく', () => {
  loadPost()
  const at = 1_800_000_000, now = at * 1000, day = new Date(now + 9 * 3600e3 + 5 * 864e5).toISOString().slice(0, 10), next = new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10), past = '2020-01-01'
  const stamp = (seconds) => ({ toMillis: () => seconds * 1000 })
  const plan = (patch) => ({ id: 'p', uid: 'u', day, series: false, held: true, n: 0, state: 'draft', quiet: false, step: 'done', updatedAt: stamp(at), sourceJson: JSON.stringify({ start: { dateTime: `${day}T10:00:00+09:00` }, end: { dateTime: `${day}T12:00:00+09:00` } }), viewJson: JSON.stringify({ title: '朝の会', time: [600, 720] }), ...patch })
  const one = (patch, calendar, later = 0) => noticesOf([plan(patch)], calendar, now + later * 1000)[0]
  const kept = (d, time) => ({ [d]: { kept: [{ uid: 'u', time }] } }), shown = (edited) => ({ [day]: { events: [{ uid: 'u', title: '朝の会', time: [600, 720], edited }] } })
  let n = one({}, kept(day, [600, 720])); assert.equal(n.state, 'draft'); assert.ok(!n.moved && !n.lost)
  n = one({}, kept(next, [840, 900])); assert.match(n.moved, /14:00〜15:00/); assert.equal(n.day, next); assert.deepEqual(n.event.time, [840, 900])
  n = one({}, kept(day, [840, 900])); assert.equal(n.moved, '14:00〜15:00')
  // 名前が「貸切」のまま「公開：する」にされた。くり返しの予定の、その日だけが、ほかの日に動いた
  n = one({}, { [day]: { kept: [{ uid: 'u', time: [600, 720], asked: true }] } }); assert.ok(n.asked && n.state === 'draft' && !n.lost && !n.moved)
  n = one({ series: true }, { [next]: { kept: [{ uid: 'u', time: [840, 900], from: day }] } }, 4 * 3600); assert.match(n.moved, /14:00〜15:00/); assert.equal(n.day, next); assert.ok(!n.lost)
  assert.ok(one({ series: true }, kept(next, [840, 900]), 4 * 3600).lost) // ほかの回は、関係ない
  assert.ok(!one({}, {}, 60).lost); assert.ok(one({}, {}, 4 * 3600).lost) // 取りこみの前は、待つ
  n = one({}, shown(at + 600)); assert.ok(n.asked); assert.ok(!one({}, shown(at - 600)).asked)
  n = one({ step: 'doing' }, shown(at - 600)); assert.equal(n.stuck, 'draft'); assert.equal(n.state, '') // まだ下がっていない
  assert.equal(one({ step: 'doing' }, kept(day, [600, 720])).state, 'draft')
  assert.ok(one({ state: 'live' }, kept(day, [600, 720])).waiting); assert.equal(one({ state: 'live' }, shown(at + 1)), undefined); assert.equal(one({ state: 'live' }, {}, 4 * 3600), undefined)
  assert.equal(one({ state: 'cancelled', held: false }, {}).state, 'cancelled'); assert.equal(one({ state: 'cancelled' }, shown(at + 600)), undefined)
  assert.ok(one({ day: past }, {}).past); assert.equal(one({ day: past, state: 'cancelled' }, {}), undefined)
  // 公開の前の知らせ
  const item = (summary, from, to) => ({ summary, start: { dateTime: `${day}T${from}:00+09:00` }, end: { dateTime: `${day}T${to}:00+09:00` } }), place = { day, time: [600, 720] }
  assert.deepEqual(overlapsOf(place, [item('open day', '09:00', '17:00'), item('貸切', '12:00', '13:00'), item('不在', '10:00', '11:00')]), [])
  assert.deepEqual(overlapsOf(place, [item('貸切', '11:30', '13:00')]), ['「貸切」（11:30〜13:00）と、時間が重なっています。'])
  assert.deepEqual(overlapsOf(place, [{ summary: '図書館お休み', start: { date: day }, end: { date: next } }]), ['この日は、図書館のお休みの日です。'])
  // しるし。下書きの会は、名前を出さない
  const view = { title: '朝の会', time: [600, 720] }
  assert.deepEqual(noticeOfPlan(plan({}), view), { uid: 'u', day, series: false, held: true, n: 0, state: 'hidden', title: '', from: -1, to: -1 })
  assert.deepEqual(noticeOfPlan(plan({ state: 'cancelled', quiet: true }), view).title, '')
  assert.deepEqual(noticeOfPlan(plan({ state: 'cancelled', held: false }), view), { uid: 'u', day, series: false, held: false, n: 0, state: 'cancelled', title: '朝の会', from: 600, to: 720 })
})
test('しるし：サイトの読み方（JavaScript）と書き出し（Python）が同じになる', () => {
  const AT = '2027-01-08T09:30:00.123456Z', value = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : { integerValue: String(v) })
  const base = { uid: 'u@google.com', day: '2027-01-10', series: false, held: true, n: 1, state: 'hidden', title: '', from: -1, to: -1 }
  for (const d of [base, { ...base, state: 'cancelled', title: '朝の会', from: 600, to: 720 }, { ...base, state: 'cancelled', title: '朝の会' }, { ...base, day: 'x' }, { ...base, state: 'x' }, { ...base, uid: '' }]) {
    const fields = { ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, value(v)])), at: { timestampValue: AT } }
    assert.deepEqual(JSON.parse(python('u.read_notice(d)', { fields })), noticeOf({ ...d, at: AT }))
  }
  assert.ok(!JSON.stringify(noticeOf({ ...base, title: '出してはいけない名前', at: AT })).includes('出しては'))
})
test('下書きに戻した予定の説明：場所の予約の行だけを残し、公開すると元に戻る', () => {
  loadPost()
  const source = '公開：する\nお教室：はい\nイベント時間：11:00〜12:00\n貸出時間：10:00〜12:00\n空き：満席\n\n紹介の文章。', hidden = hiddenDescription(readDescription(source))
  assert.equal(hidden, '公開：しない\nお教室：はい\n貸出時間：10:00〜12:00'); assert.ok(readDescription(hidden).hidden); assert.ok(!readDescription('ただの文章').hidden)
  assert.equal(shownDescription(source, readDescription(hidden)), source) // 何も変わっていなければ、1文字も変えない
  const moved = readDescription(shownDescription(source, readDescription(hidden.replace('10:00〜12:00', '13:00〜15:00'))))
  assert.deepEqual([moved.public, moved.status, moved.body], [true, '満席', '紹介の文章。']); assert.ok(moved.settings.includes('貸出時間：13:00〜15:00')); assert.ok(!moved.settings.includes('貸出時間：10:00〜12:00'))
  assert.deepEqual(staleTimes(source), ['イベント時間：11:00〜12:00', '貸出時間：10:00〜12:00'])
})
test('確認用の写し：見せるものだけが入る。イベントは、その日の分だけ', () => {
  const photo = (id) => ({ type: 'photo', props: { image: id.repeat(20), caption: '', w: 0, h: 0 } })
  const data = { kind: 'event', title: '会', names: ['会'], base: 'x', tone: '', person: '', bodyJson: JSON.stringify([p(t('紹介')), photo('a')]), buttonsJson: '[{"label":"申し込む","url":"https://example.com/"}]', daysJson: JSON.stringify({ '2027-01-10': { status: '満席', blocks: [p(t('十日だけ')), photo('b')], seen: { note: 'カレンダーの控え' } }, '2027-01-17': { blocks: [p(t('十七日だけ')), photo('c')] } }), photoSeq: 3 }
  const place = { key: 'e1', day: '2027-01-10', time: '10時〜12時', title: '会', auto: 'red:tea-time' }
  const copy = previewOf(data, 'ID', place)
  assert.deepEqual(Object.keys(copy).sort(), ['auto', 'bodyJson', 'buttonsJson', 'day', 'dayJson', 'key', 'kind', 'person', 'post', 'time', 'title', 'tone'])
  assert.doesNotMatch(JSON.stringify(copy), /十七日|控え|満席/); assert.deepEqual(previewPhotos(copy), ['a'.repeat(20), 'b'.repeat(20)])
  const item = previewItem({ ...copy, updatedAt: '2027-01-02T00:00:00Z' })
  assert.deepEqual([item.tone, item.person, item.day, item.time, item.today[0].text, item.blocks[0].text, item.buttons[0].label, item.at], ['red', 'tea-time', '2027-01-10', '10時〜12時', '十日だけ', '紹介', '申し込む', 1798848000])
  assert.deepEqual([previewItem({ ...copy, tone: 'blue', person: 'map' }).tone, previewItem({ ...copy, tone: 'blue', person: 'map' }).person], ['blue', 'map'])
  assert.deepEqual(previewOf(data, 'ID', { ...place, day: '2027-01-24' }).dayJson, '[]') // お知らせのない日
  assert.equal(new Date(endOf('2027-01-10')).toISOString(), '2027-01-10T15:00:00.000Z') // 日本時間の24時
  const news = draftOf({ date: '2026-06-01', title: '題', text: '', mode: 'article', url: '', cover: '', coverX: 50, coverY: 50 }, [p(t('本文'))], true)
  assert.deepEqual(Object.keys(previewOf(news, 'ID')).sort(), ['bodyJson', 'cover', 'coverX', 'coverY', 'date', 'kind', 'post', 'text', 'title', 'url'])
  assert.equal(previewItem(previewOf(news, 'ID')).blocks[0].text, '本文')
})

test('公開する写しには、サイトに出ている日のお知らせだけを入れる', () => {
  const draft = { kind: 'event', bodyJson: '[]', daysJson: JSON.stringify({ '2027-01-10': { status: '満席' }, '2027-01-17': { blocks: [p(t('まだ言えないこと'))] } }) }
  assert.deepEqual(JSON.parse(publishedOf(draft, ['2027-01-10', '2027-01-24']).daysJson), { '2027-01-10': { status: '満席' } }); assert.equal(publishedOf(draft), draft)
})
test('会を動かす：くり返しの1回だけを別の日に動かした予定を、元の日でも見つけられる', () => {
  const event = (lines) => `BEGIN:VEVENT\r\n${lines.join('\r\n')}\r\nLAST-MODIFIED:20270101T000000Z\r\nEND:VEVENT\r\n`, at = (day, h) => `${day}T${h}0000`
  const ics = [event(['UID:open', `DTSTART;TZID=Asia/Tokyo:${at('20270105', 9)}`, `DTEND;TZID=Asia/Tokyo:${at('20270105', 20)}`, 'SUMMARY:open day', 'RRULE:FREQ=WEEKLY;COUNT=4']),
    event(['UID:c', `DTSTART;TZID=Asia/Tokyo:${at('20270107', 13)}`, `DTEND;TZID=Asia/Tokyo:${at('20270107', 15)}`, 'SUMMARY:毎週の会', 'DESCRIPTION:公開：する', 'RRULE:FREQ=WEEKLY;COUNT=3']),
    event(['UID:c', `RECURRENCE-ID;TZID=Asia/Tokyo:${at('20270114', 13)}`, `DTSTART;TZID=Asia/Tokyo:${at('20270115', 16)}`, `DTEND;TZID=Asia/Tokyo:${at('20270115', 18)}`, 'SUMMARY:毎週の会', 'DESCRIPTION:公開：する']),
    event(['UID:c', `RECURRENCE-ID;TZID=Asia/Tokyo:${at('20270121', 13)}`, `DTSTART;TZID=Asia/Tokyo:${at('20270121', 14)}`, `DTEND;TZID=Asia/Tokyo:${at('20270121', 15)}`, 'SUMMARY:毎週の会', 'DESCRIPTION:公開：する'])].join('')
  const r = spawnSync('python3', ['-c', "import sys, json, datetime; sys.path.insert(0, '../tools'); import update_calendar as u; print(json.dumps(u.build(sys.stdin.read(), datetime.date(2027, 1, 4)), ensure_ascii=False))"], { input: ics, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr)
  const days = JSON.parse(r.stdout), of = (day) => days[day]?.events?.[0]
  assert.equal(of('2027-01-14'), undefined); assert.equal(of('2027-01-15').from, '2027-01-14'); for (const day of ['2027-01-07', '2027-01-15', '2027-01-21']) assert.equal(of(day).series, true); for (const day of ['2027-01-07', '2027-01-21']) assert.equal('from' in of(day), false) // 時間だけを変えた回には、付けない
})
test('取りこみ：下書きの予定を「公開：する」だけにした・くり返しの1回だけを動かしたことを、管理画面に知らせる', () => {
  const event = (lines) => `BEGIN:VEVENT\r\n${lines.join('\r\n')}\r\nLAST-MODIFIED:20270101T000000Z\r\nEND:VEVENT\r\n`
  const ics = [
    event(['UID:open', 'DTSTART;TZID=Asia/Tokyo:20270105T090000', 'DTEND;TZID=Asia/Tokyo:20270105T200000', 'SUMMARY:open day', 'RRULE:FREQ=WEEKLY;COUNT=4']),
    event(['UID:a', 'DTSTART;TZID=Asia/Tokyo:20270105T100000', 'DTEND;TZID=Asia/Tokyo:20270105T120000', 'SUMMARY:貸切', 'DESCRIPTION:公開：する']),
    event(['UID:b', 'DTSTART;TZID=Asia/Tokyo:20270106T130000', 'DTEND;TZID=Asia/Tokyo:20270106T150000', 'SUMMARY:貸切', 'DESCRIPTION:公開：しない']),
    event(['UID:c', 'DTSTART;TZID=Asia/Tokyo:20270107T130000', 'DTEND;TZID=Asia/Tokyo:20270107T150000', 'SUMMARY:毎週の会', 'DESCRIPTION:公開：する', 'RRULE:FREQ=WEEKLY;COUNT=3']),
    event(['UID:c', 'RECURRENCE-ID;TZID=Asia/Tokyo:20270114T130000', 'DTSTART;TZID=Asia/Tokyo:20270115T160000', 'DTEND;TZID=Asia/Tokyo:20270115T180000', 'SUMMARY:貸切', 'DESCRIPTION:公開：しない']),
  ].join('')
  const code = "import sys, json, datetime; sys.path.insert(0, '../tools'); import update_calendar as u; print(json.dumps(u.build(sys.stdin.read(), datetime.date(2027, 1, 4)), ensure_ascii=False))"
  const r = spawnSync('python3', ['-c', code], { input: ics, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr)
  const days = JSON.parse(r.stdout)
  assert.deepEqual(days['2027-01-05'].kept, [{ uid: 'a', time: [600, 720], edited: 1798761600, asked: true }]); assert.equal(days['2027-01-05'].events, undefined)
  assert.deepEqual(days['2027-01-06'].kept, [{ uid: 'b', time: [780, 900], edited: 1798761600 }])
  assert.deepEqual(days['2027-01-15'].kept, [{ uid: 'c', time: [960, 1080], edited: 1798761600, from: '2027-01-14' }]); assert.equal(days['2027-01-07'].kept, undefined)
})
test('新しい会：使えない名前と日時を断る。お休み・重なりを知らせる', () => {
  const ok = { name: '大人の部活', day: '2027-01-20', from: '10:00', to: '12:00' }, no = (patch) => wrongPlace({ ...ok, ...patch }, '2027-01-10')
  assert.equal(no({}), ''); assert.equal(no({ day: '2027-01-10' }), ''); assert.equal(no({ day: '2027-05-18' }), '')
  for (const [patch, want] of [[{ name: ' ' }, /名前を入れて/], [{ day: '' }, /日にちを選んで/], [{ day: '2027-01-09' }, /過ぎた日/], [{ day: '2027-05-19' }, /4か月より先/], [{ from: '' }, /時間を入れて/], [{ to: '10:00' }, /始まりより後/], [{ name: 'あ'.repeat(61) }, /60文字/]]) assert.match(no(patch), want)
  // 名前の決まりは、サイトの読みこみ（tools/update_calendar.py）と同じ。通す名前は、そのままの形でサイトに出る
  const good = ['大人の部活', 'リラックスヨガ（大人の部活）', 'お客さんと話す会', '仮面をつくる会', '第3回 本好きたちのtea time', '貸し本の歴史', '  本の  会（） ', '午後の読書会'], bad = ['年末のお休み', 'open day', '教室開放', '貸切', '個人貸切', '貸出', '仮）読書会', '(仮)読書会', '仮予約', '個展（山田さま）', '読書会 10:00-12:00', '読書会 午後', '10-12時 読書会', '【イベント】読書会', '職員不在']
  const code = "import sys, json; sys.path.insert(0, '../tools'); import update_calendar as u; print(json.dumps([[u.public_title(n, True), bool(u.CLOSED.search(n) or u.OPEN.search(n) or u.HIDDEN.search(n) or u.HOLD.search(n))] for n in json.load(sys.stdin)], ensure_ascii=False))"
  const r = spawnSync('python3', ['-c', code], { input: JSON.stringify([...good.map(nameOf), ...bad]), encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); const read = JSON.parse(r.stdout)
  good.forEach((name, i) => { assert.equal(no({ name }), '', name); assert.deepEqual(read[i], [nameOf(name), false]) })
  bad.forEach((name, i) => { assert.notEqual(no({ name }), '', name); const [title, special] = read[good.length + i]; assert.ok(special || title !== name, name) })
  for (const name of ['13時から読書会', '10時〜12時 読書会', '１０:００〜１２:００ 読書会', '（仮）読書会']) assert.notEqual(no({ name }), '', name)
  for (const name of ['3時のおやつ会', '1時間で読む会', '神様の本の会']) assert.equal(no({ name }), '', name)
  const calendar = { '2027-01-20': { closed: true, busy: [[600, 660], [780, 840]], hold: [[700, 710]], kept: [{ uid: 'me', time: [600, 660] }] } }
  assert.deepEqual(nearby(ok, calendar), ['この日は、図書館のお休みの日です。', 'ほかの予約（10:00〜11:00）と、時間が重なっています。', '仮の予約（11:40〜11:50）と、時間が重なっています。'])
  assert.equal(nearby(ok, calendar, 'me').length, 2); assert.deepEqual(nearby({ ...ok, day: '2027-01-21' }, calendar), [])
})
test('新しい会：場所を動かしたり、あけたりした直後の、古い読みこみにまどわされない', () => {
  loadPost()
  const at = 1_800_000_000, day = new Date(at * 1000 + 9 * 3600e3 + 5 * 864e5).toISOString().slice(0, 10), before = new Date(Date.parse(day) - 864e5).toISOString().slice(0, 10)
  const form = { id: 'a'.repeat(20), name: '夏の会', day, from: '10:00', to: '12:00' }, made = planOfDraft(form)
  const plan = (patch) => ({ ...made, id: form.id, step: 'done', updatedAt: { toMillis: () => at * 1000 }, ...patch }), one = (patch, calendar, later = 0) => noticesOf([plan(patch)], calendar, (at + later) * 1000)[0]
  const kept = (d, edited) => ({ [d]: { kept: [{ uid: made.uid, time: [600, 720], edited }] } })
  let n = one({ held: true }, kept(before, at - 60)); assert.ok(!n.moved && !n.lost && n.held); assert.equal(n.day, day); assert.ok(n.made)
  n = one({ held: true }, kept(before, at + 60)); assert.ok(n.moved); assert.equal(n.day, before); assert.deepEqual(n.slot, { day: before, time: [600, 720] }) // そのあと、カレンダーで動かされた
  n = one({ held: true }, kept(day, at - 2), 9 * 3600); assert.ok(!n.moved && !n.lost) // ここで書いたもの
  assert.deepEqual(n.slot, { day, time: [600, 720] }); n = one({ held: false }, kept(day, at - 60)); assert.equal(n.held, false); assert.equal(n.slot, undefined) // ここで、あけたあと
  assert.equal(one({ held: false }, kept(day, at + 60)).held, true) // 場所をおさえたところで、画面が閉じた
  assert.ok(one({ held: true }, {}, 9 * 3600).lost); assert.ok(!one({ held: false }, {}, 9 * 3600).lost)
  const notice = noticeOfPlan({ ...made, held: true }, {}); assert.doesNotMatch(JSON.stringify(notice), /夏の会/)
  const moved = planOfDraft({ ...form, day: before, name: '秋の会' }, { ...plan({ held: true }), gid: 'g', uid: 'u' }); assert.deepEqual([moved.gid, moved.uid, moved.day, JSON.parse(moved.viewJson).title], ['g', 'u', before, '秋の会'])
})
test('会を動かす：直したあとの予定を、サイトの読みこみ（Python）が、頼んだとおりの日にち・時間・名前に読む', () => {
  loadPost()
  const at = (day, clock) => ({ dateTime: `${day}T${clock}:00+09:00`, timeZone: 'Asia/Tokyo' }), D = '2027-01-15', N = '2027-01-22'
  const timed = (a, b, day = D) => ({ start: at(day, a), end: at(day, b) }), whole = (day = D, last = '2027-01-16') => ({ start: { date: day }, end: { date: last } })
  const ev = (summary, description, when = timed('13:30', '15:30')) => ({ summary, description, ...when })
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n')
  const time = (k, t) => (t.date ? `${k};VALUE=DATE:${t.date.replaceAll('-', '')}` : `${k}:${new Date(t.dateTime).toISOString().replace(/[-:]|\.\d+/g, '')}`)
  const ics = (list) => [
    ...[D, N].map((d) => `BEGIN:VEVENT\r\nUID:open${d}\r\nDTSTART;TZID=Asia/Tokyo:${d.replaceAll('-', '')}T090000\r\nDTEND;TZID=Asia/Tokyo:${d.replaceAll('-', '')}T200000\r\nSUMMARY:open day\r\nEND:VEVENT\r\n`),
    ...list.map((e, i) => `BEGIN:VEVENT\r\nUID:${i}\r\n${time('DTSTART', e.start)}\r\n${time('DTEND', e.end)}\r\nSUMMARY:${esc(e.summary)}\r\nDESCRIPTION:${esc(e.description)}\r\nLAST-MODIFIED:20270101T000000Z\r\nEND:VEVENT\r\n`),
  ].join('')
  const code = "import sys, json, datetime; sys.path.insert(0, '../tools'); import update_calendar as u; print(json.dumps([[d, e] for d, x in u.build(sys.stdin.read(), datetime.date(2027, 1, 4), ['お話のタネの会', '読書会', 'ヨガ']).items() for e in x.get('events', [])], ensure_ascii=False))"
  const build = (list) => { const r = spawnSync('python3', ['-c', code], { input: ics(list), encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout) }
  const OPEN = '公開：する\n空き：あり', sources = [
    ev('昼の会', `${OPEN}\n\n紹介です。`),
    ev('昼の会', `${OPEN}\nイベント時間：14:00〜15:00\n\n紹介です。`),
    ev('昼の会', `${OPEN}\nイベント時間：14:00〜15:00（受付は13時30分から）\n\n紹介です。`),
    ev('昼の会', `${OPEN}\n貸出時間：12:30〜16:00\n\n紹介です。`),
    ev('昼の会', `${OPEN}\n貸出時間：12:30〜16:00\nイベント時間：14:00〜15:00\n\n紹介です。`),
    ev('昼の会', `${OPEN}\n・イベント時間　14時〜15時30分`),
    ev('昼の会 13:30-15:30', OPEN),
    ev('昼の会 14:00-15:00', OPEN),
    ev('【イベント】昼の会 14:00-15:00', '前からの紹介です。'),
    ev('【イベント】昼の会（山田さま）', '前からの紹介です。'),
    ev('お話のタネの会', ''),
    ev('お話のタネの会 第3回', ''),
    ev('昼の会', OPEN, whole()),
    ev('昼の会', `${OPEN}\n貸出時間：10:00〜12:00`, whole()),
    ev('昼の会', `${OPEN}\nイベント時間：10:00〜12:00`, whole()),
    ev('昼の会', `${OPEN}\n貸出時間：9:00〜13:00\nイベント時間：10:00〜12:00`, whole()),
    ev('【イベント】昼の会 10:00-12:00', '', whole()),
    ev('<b>昼</b>の会', '<p>公開：する</p><p>空き：満席</p><p>紹介<br>です。</p>'),
    ev('昼の会（大人の部活）', `${OPEN}\n\n紹介です。`, timed('23:00', '23:30')),
  ]
  const nexts = [{ day: N }, { time: [840, 960] }, { time: [810, 870] }, { time: [0, 60] }, { time: [1380, 1440] }, { day: N, time: [615, 700] }, { name: '夜の会' }, { name: '夜の会 第4回$&' }, { day: N, time: [600, 720], name: '朝の会（大人の部活）' }]
  const before = Object.fromEntries(build(sources).map(([day, e]) => [e.uid, { day, ...e }])), asked = [], moved = []
  sources.forEach((source, i) => nexts.forEach((next) => {
    const now = { ...readDescription(source.description), source }, managed = now.public
    assert.equal(titleOf(source.summary), before[i].title); assert.deepEqual(timeShown(source, now, managed), before[i].time, source.summary)
    const patch = movedEvent(now, managed, { ...next, open: !managed && !isMarked(source.summary) && Boolean(next.name) })
    asked.push({ day: next.day || D, title: next.name || before[i].title, time: next.time || before[i].time, status: before[i].status, note: before[i].note, source, next }); moved.push({ ...source, ...patch })
    assert.deepEqual(movedEvent({ ...readDescription(moved.at(-1).description), source: moved.at(-1) }, managed || patch.description?.startsWith('公開：する') || false, next), {}, '2回目は、変えるところがない')
  }))
  const read = Object.fromEntries(build(moved).map(([day, e]) => [e.uid, { day, ...e }]))
  asked.forEach((want, i) => {
    const got = read[i], say = JSON.stringify([want.source, want.next, moved[i], got])
    assert.ok(got, say); assert.deepEqual([got.day, got.title, got.time], [want.day, want.title, want.time], say)
    assert.equal(got.status, want.status, say); if (readDescription(want.source.description).body) assert.equal(got.note, want.note, say) // 紹介と「空き」は、そのまま
    assert.equal(readDescription(moved[i].description).settings.filter((l) => /イベント時間/.test(l)).length <= 1, true)
  })
})
test('会を動かす：準備と片づけの時間・人の名前・書き方のちがう予定', () => {
  loadPost()
  const at = (clock, day = '2027-01-15') => ({ dateTime: `${day}T${clock}:00+09:00`, timeZone: 'Asia/Tokyo' }), of = (summary, description, start, end) => ({ ...readDescription(description), source: { summary, description, start, end } })
  // 予定の枠（前後30分）と「貸出時間」も、いっしょに動く
  let p = movedEvent(of('会', '公開：する\nイベント時間：14:00〜15:00\n貸出時間：13:00〜16:00', at('13:30'), at('15:30')), true, { time: [840 + 60, 900 + 90] })
  assert.match(p.description, /イベント時間：15:00〜16:30\n貸出時間：14:00〜17:30/); assert.deepEqual([p.start.dateTime.slice(11, 16), p.end.dateTime.slice(11, 16)], ['14:30', '17:00'])
  // 日にちだけなら、時間の書き方と題名は変えない
  p = movedEvent(of('会（山田さま）', '公開：する', at('13:30'), at('15:30')), true, { day: '2027-02-01' }); assert.deepEqual(Object.keys(p), ['start', 'end']); assert.equal(p.start.dateTime.slice(0, 16), '2027-02-01T13:30')
  // 何日も続く予定は、日にちだけ動かせる
  const long = of('マルシェ', '公開：する', { date: '2027-01-15' }, { date: '2027-01-17' }); assert.deepEqual(movedEvent(long, true, { day: '2027-01-20' }), { start: { date: '2027-01-20' }, end: { date: '2027-01-22' } }); assert.throws(() => movedEvent(long, true, { time: [600, 720] }), /何日も続く/)
  const many = of('リトミック', '公開：する\n\nイベント時間：①10:00〜10:40 ②10:50〜11:30\n\n紹介', at('10:00'), at('12:00'))
  assert.throws(() => movedEvent(many, true, { time: [660, 700] }), /1日に何回か/); assert.equal(movedEvent(many, true, { name: '親子の会' }).summary, '親子の会'); assert.equal(movedEvent(many, true, { day: '2027-01-16' }).start.dateTime.slice(0, 10), '2027-01-16')
  // 説明も書きかえる（管理画面のほうが新しいとき）
  p = movedEvent(of('会', '公開：する\n空き：あり\n\n古い', at('10:00'), at('12:00')), true, { day: '2027-01-16', text: { status: '満席', today: 'きょう', body: '新しい' } }); assert.equal(p.description, '公開：する\n空き：満席\nこの日のお知らせ：きょう\n\n新しい')
  // 紹介の文章に残る、前の日にちと時間
  const S = (text, day = '2027-01-08', time = [810, 930]) => staleIn(text, { day, time })
  assert.deepEqual(S('1月8日（金）の13時30分から。申しこみは12月1日まで'), ['1月8日', '13時30分']); assert.deepEqual(S('１／８　午後1時半〜3時半'), ['1/8', '午後1時半']); assert.deepEqual(S('11月8日、1月18日、2026/1/80、113:30、3時間'), [])
  assert.deepEqual(S('13:30〜15:30', '', [810, 930]), ['13:30', '15:30']); assert.deepEqual(S('10時から', '2027-01-08', [600, 660]), ['10時']); assert.deepEqual(S('10時半から、10時間', '2027-01-08', [600, 660]), [])
})

// ---- てわたし便りで知らせる（src/letter.js）
const PLACE = { key: 'eabc123', day: '2026-01-22' }
const moveOf = (patch = {}) => ({ kind: 'move', name: '朝の会', days: [{ day: '2026-01-15', minutes: [600, 720] }], now: { day: '2026-01-22', minutes: [600, 720] }, ...patch })
// 便りを保存したことにする。edit は、あとから書き足したとき
const savedLetter = (planned, { live = false, edit } = {}) => { const words = planned.fresh, d = letterOf(words); return { id: planned.record.id, live, ...d, ...edit } }
test('便り：変えた内容だけから、文とボタンを作る', () => {
  assert.deepEqual(wordsOf(moveOf()), { title: '「朝の会」の日にちが変わりました', hint: '1月22日（木）に変わりました', text: '1月15日（木）の「朝の会」は、1月22日（木）に変わりました。\n時間は、10時〜12時で、前と同じです。\n\n予定してくださっていた方は、お気をつけください。' })
  assert.match(wordsOf(moveOf({ now: { day: '2026-01-22', minutes: [780, 900] } })).text, /時間は、13時〜15時です。前にお知らせしていた時間は、10時〜12時です。/)
  assert.match(wordsOf(moveOf({ renamed: '昼の会' })).text, /名前も、「昼の会」に変わりました。/)
  const timed = wordsOf(moveOf({ now: { day: '2026-01-15', minutes: [630, 720] } })); assert.equal(timed.title, '「朝の会」の時間が変わりました'); assert.match(timed.text, /^1月15日（木）の「朝の会」は、時間が10時30分〜12時に変わりました。/)
  const many = wordsOf(moveOf({ days: [{ day: '2026-01-15', minutes: [600, 720] }, { day: '2026-01-29', minutes: [600, 720] }], now: { day: '2026-01-15', minutes: [660, 720] } })); assert.match(many.text, /^「朝の会」の時間が、11時〜12時に変わりました。\n変わる日は、1月15日（木）、1月29日（木）です。/)
  assert.equal(wordsOf({ kind: 'cancel', name: '朝の会', days: [{ day: '2026-01-15', minutes: null }] }).text, '1月15日（木）の「朝の会」は、中止になりました。\n\n予定してくださっていた方は、申し訳ありません。')
  assert.match(wordsOf({ kind: 'back', name: '朝の会', days: [{ day: '2026-01-15', minutes: [600, 720] }], now: { day: '2026-01-15', minutes: [600, 720] } }).text, /中止とお知らせしていましたが、開催します。\n時間は、10時〜12時です。/)
  // 時間が決まっていない会・とても長い名前でも、保存できる形になる（題は60字、ひとことは80字まで）
  assert.doesNotMatch(wordsOf(moveOf({ days: [{ day: '2026-01-15', minutes: null }], now: { day: '2026-01-22', minutes: null } })).text, /時間/)
  const long = 'とても長い名前の会'.repeat(9)
  for (const kind of ['move', 'cancel', 'back']) for (const n of [1, 12]) { const days = Array.from({ length: n }, (_, i) => ({ day: `2026-01-${10 + i}`, minutes: [600, 720] })), w = wordsOf({ ...moveOf({ name: long, renamed: `${long}！`, days, now: { day: n > 1 ? '2026-01-10' : '2026-01-22', minutes: [615, 735] } }), kind }); assert.ok(w.title.length <= 60 && w.hint.length <= 80, w.title); letterOf({ ...w, button: buttonOf(PLACE), date: '2026-01-10' }, true) }
  // くり返しの会で、ほかの日から動かした回は、元の日で開く
  assert.deepEqual(buttonOf(PLACE), { label: '1月22日の予定を見る', url: 'https://tewatashi-lib.com/calendar.html#event-2026-01-22-eabc123' })
  assert.match(buttonOf({ ...PLACE, from: '2026-01-15' }).url, /#event-2026-01-15-eabc123$/); assert.equal(buttonOf({ ...PLACE, key: '' }), null)
  const d = letterOf({ ...wordsOf(moveOf()), button: buttonOf(PLACE), date: '2026-01-10' }, true); assert.equal(d.text, '1月22日（木）に変わりました'); assert.deepEqual(siteBlocks(JSON.parse(d.bodyJson)).map((b) => b.type), ['text', 'text', 'button'])
})
test('便り：前に作った便りがあるとき、書きかえる・新しく出す・消すを決める', () => {
  const plan = (change, before, items, place = PLACE) => planLetter(change, place, before, items, '2026-01-10'), one = plan(moveOf(), undefined, [])
  assert.ok(one.fresh && !one.take && !one.old && !one.drop); assert.equal(one.record.kind, 'move')
  const again = moveOf({ days: [{ day: '2026-01-22', minutes: [600, 720] }], now: { day: '2026-01-29', minutes: [600, 720] } }), back = moveOf({ days: [{ day: '2026-01-22', minutes: [600, 720] }], now: { day: '2026-01-15', minutes: [600, 720] } })
  // まだ投稿していない下書き。同じ下書きを、はじめの日からの文に直す
  let item = savedLetter(one), two = plan(again, one.record, [item]); assert.equal(two.take.id, item.id); assert.match(two.fresh.text, /^1月15日（木）の「朝の会」は、1月29日（木）に変わりました/); assert.equal(two.record.id, item.id); assert.deepEqual(two.record.days, one.record.days)
  // もとの日に戻した。お知らせは、いらない
  let r = plan(back, one.record, [item]); assert.equal(r.fresh, null); assert.equal(r.drop.id, item.id); assert.equal(r.record, null)
  // 書き足してある下書きは、勝手に変えないし、消さない
  const edited = savedLetter(one, { edit: { title: '書き足した題' } }); r = plan(again, one.record, [edited]); assert.ok(r.fresh && !r.take); assert.deepEqual([r.old.posted, r.old.edited, r.old.item.id], [false, true, item.id])
  r = plan(back, one.record, [edited]); assert.deepEqual([r.fresh, r.kept, r.drop], [null, true, undefined])
  // 消してあれば、新しく作る
  r = plan(again, one.record, []); assert.ok(r.fresh && !r.take && !r.old); assert.match(r.fresh.text, /^1月22日/)
  // もう投稿してある。書きかえるときは、前の便りの日から。新しく出すときは、いま変えた日から
  const live = savedLetter(one, { live: true }); r = plan(again, one.record, [live]); assert.deepEqual([r.old.posted, r.old.edited, r.old.item.id, r.old.record.id], [true, false, live.id, live.id]); assert.match(r.old.words.text, /^1月15日（木）の「朝の会」は、1月29日/); assert.match(r.fresh.text, /^1月22日（木）の「朝の会」は、1月29日/); assert.notEqual(r.record.id, live.id); assert.equal(r.record.prev.id, live.id)
  // 投稿したあとに元の日へ戻したら、「元に戻った」とわかる文になる
  r = plan(back, one.record, [live]); assert.match(r.fresh.text, /^1月22日（木）の「朝の会」は、1月15日（木）に変わりました/); assert.match(r.old.words.text, /^1月22日（木）の「朝の会」は、1月15日/)
  // 知らせない（下書きを消す）を2回つづけても、投稿してある便りを忘れない
  const day = (n) => ({ day: `2026-01-${n}`, minutes: [600, 720] }); r = plan(again, one.record, [live]); r = plan(moveOf({ days: [day(29)], now: day(30) }), r.record, [live]); r = plan(moveOf({ days: [day(30)], now: day(31) }), r.record, [live]); assert.equal(r.old.item.id, live.id); assert.match(r.old.words.text, /^1月15日（木）の「朝の会」は、1月31日/)
  // 下書きを上書きする前に、途中で切れた。下書きは前の文のままでも、書き足したとは言わない
  r = plan(moveOf({ days: [{ day: '2026-01-22', minutes: [600, 720] }], now: { day: '2026-02-05', minutes: [600, 720] } }), two.record, [item]); assert.equal(r.take.id, item.id); assert.match(r.fresh.text, /^1月15日（木）の「朝の会」は、2月5日/)
  // 投稿した便りのあとに作った下書きは、その下書きを直す
  const next = plan(again, one.record, [live]), mine = savedLetter(next); r = plan(moveOf({ days: [{ day: '2026-01-29', minutes: [600, 720] }], now: { day: '2026-02-05', minutes: [600, 720] } }), next.record, [live, mine]); assert.equal(r.take.id, mine.id); assert.equal(r.old.item.id, live.id); assert.match(r.fresh.text, /^1月22日（木）の「朝の会」は、2月5日/)
})
test('便り：中止にしたとき、開催に戻したとき', () => {
  const plan = (change, before, items, place = PLACE) => planLetter(change, place, before, items, '2026-01-10')
  const here = { days: [{ day: '2026-01-22', minutes: [600, 720] }] }, cancel = { kind: 'cancel', name: '朝の会', ...here }, back = { kind: 'back', name: '朝の会', ...here, now: { day: '2026-01-22', minutes: [600, 720] } }
  // はじめての中止。サイトに何も出さないなら、ボタンは付けない
  let r = plan(cancel, undefined, []); assert.ok(r.fresh.button); assert.equal(planLetter(cancel, null, undefined, [], '2026-01-10').fresh.button, null)
  // 開催に戻した。下書きは消す。中止を投稿してあれば「開催します」。知らせていなければ、何もしない
  const draft = savedLetter(r), before = r.record; let b = plan(back, before, [draft]); assert.deepEqual([b.fresh, b.drop.id], [null, draft.id])
  b = plan(back, before, [savedLetter(r, { live: true })]); assert.match(b.fresh.title, /は、開催します$/); assert.equal(b.old.posted, true)
  b = plan(back, before, []); assert.equal(b.fresh, null); assert.equal(b.drop, undefined)
  b = plan(back, before, [savedLetter(r, { edit: { title: '書き足した' } })]); assert.deepEqual([b.fresh, b.kept], [null, true])
  // 「日にちが変わりました」の下書きがあるうちに中止。前の日にちも書く。開催に戻すと、「日にちが変わりました」に戻る
  const one = plan(moveOf(), undefined, []), item = savedLetter(one); r = plan(cancel, one.record, [item]); assert.equal(r.take.id, item.id); assert.match(r.fresh.text, /^1月22日（木）の「朝の会」は、中止になりました。\n前に、1月15日（木）とお知らせしていた会です。/)
  b = plan(back, r.record, [savedLetter(r)]); assert.equal(b.take.id, item.id); assert.match(b.fresh.text, /^1月15日（木）の「朝の会」は、1月22日（木）に変わりました/)
  // 日にちの変更は投稿ずみで、中止は新しい便り
  const posted = savedLetter(one, { live: true }); r = plan(cancel, one.record, [posted]); assert.equal(r.old.posted, true); assert.match(r.old.words.text, /中止になりました/)
  // 何日分もまとめた便りを、1日分の文で上書きしない
  const many = plan({ kind: 'cancel', name: '朝の会', days: [{ day: '2026-01-22', minutes: null }, { day: '2026-01-29', minutes: null }] }, undefined, []); r = plan(cancel, many.record, [savedLetter(many)]); assert.ok(r.fresh && !r.take && !r.old)
  // 何日分もまとめた中止を投稿したあと、1日だけ開催に戻した。「開催します」をすすめる。前の便りは、ほかの日のために残す
  b = plan(back, many.record, [savedLetter(many, { live: true })]); assert.match(b.fresh.text, /^1月22日（木）の「朝の会」は、中止とお知らせしていましたが、開催します/); assert.equal(b.old, undefined)
  b = plan(back, many.record, [savedLetter(many)]); assert.deepEqual([b.fresh, b.stale], [null, true]) // まだ投稿していなければ、下書きにこの日が残っていることを知らせる
  // 中止を投稿 → 開催（知らせない）→ また中止（知らせない）→ 開催。中止の便りは、まだ出ている
  const gone = plan(cancel, undefined, []), out = savedLetter(gone, { live: true }); let p = plan(back, gone.record, [out]); p = plan(cancel, p.record, [out]); p = plan(back, p.record, [out]); assert.match(p.fresh.title, /は、開催します$/); assert.equal(p.old.item.id, out.id)
  // また中止にしたときの下書きが残っていても、消すだけにしない
  p = plan(cancel, gone.record, [out]); const left = savedLetter(p); p = plan(back, p.record, [out, left]); assert.equal(p.take.id, left.id); assert.match(p.fresh.title, /は、開催します$/)
  // 「開催します」まで投稿してあれば、もう聞かない
  p = plan(back, gone.record, [out]); const said = savedLetter(p, { live: true }); assert.equal(plan(back, p.record, [out, said]).fresh, null)
  // 中止のあと、別の日に開く
  p = plan({ ...back, now: { day: '2026-01-29', minutes: [600, 720] } }, gone.record, [out]); assert.match(p.fresh.text, /^1月22日（木）の「朝の会」は、中止とお知らせしていましたが、1月29日（木）に開催します/)
  // 公開の記録に残すものは、小さいまま（同じ会を何度直しても、ふくらまない）
  let rec, items = []; for (let i = 0; i < 12; i++) { const p = plan(moveOf({ days: [{ day: `2026-01-${10 + i}`, minutes: [600, 720] }], now: { day: `2026-01-${11 + i}`, minutes: [600, 720] } }), rec, items); rec = p.record; items = [...items, savedLetter(p, { live: true })] } assert.ok(JSON.stringify(rec).length < 900, String(JSON.stringify(rec).length))
})
