import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanBlocks, draftOf, leadOf, youtubeId, newsId, photosOf, publishedOf, editorBlocks, eventDraftOf, eventId, eventStart, safeUrl, siteBlocks, siteItem } from '../src/content.js'
import { conflictOf, descriptionOf, markOf, readDescription, seenOf } from '../src/description.js'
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
