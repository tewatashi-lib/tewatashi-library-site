import test, { after, before, beforeEach } from 'node:test'
import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, writeBatch } from 'firebase/firestore'

setLogLevel('silent') // 断られるのを確かめる試験なので、その知らせは出さない
let env
const ID = 'a'.repeat(20), PORT = 8187 + Number(process.env.CMS_TEST)
const google = (email, extra = {}) => ({ email, email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...extra })
const as = (uid, token) => env.authenticatedContext(uid, token).firestore()
const editor = () => as('ed', google('ed@example.com'))
const anon = () => env.unauthenticatedContext().firestore()
const draft = (patch = {}) => ({ kind: 'news', date: '2026-06', title: '題', text: 'ひとこと', mode: 'link', url: 'https://example.com/a', cover: '', coverX: 50, coverY: 50, bodyJson: '[]', revision: 1, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: 'ed', ...patch })
const live = (patch = {}) => ({ kind: 'news', date: '2026-06', title: '題', text: 'ひとこと', url: 'https://example.com/a', cover: '', coverX: 50, coverY: 50, bodyJson: '', revision: 1, createdAt: serverTimestamp(), publishedAt: serverTimestamp(), showAt: serverTimestamp(), ...patch })
// ログインしていない人が、公開中のものを読む。tools/update_cms.py と同じ読み方
// （SDKは1つの接続を使い回し、ルールの request.time が接続したときのままになるので、時刻で絞る試験には使えない）
const shown = async () => {
  const where = { fieldFilter: { field: { fieldPath: 'showAt' }, op: 'LESS_THAN_OR_EQUAL', value: { timestampValue: new Date(Date.now() - 5).toISOString() } } }
  const r = await fetch(`http://127.0.0.1:${PORT}/v1/projects/demo-tewatashi/databases/(default)/documents:runQuery`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'published' }], where } }) })
  if (!r.ok) throw new Error(`公開中のものを読めない: ${await r.text()}`)
  return (await r.json()).filter((row) => row.document).length
}
const both = (db, d, p, id = ID) => { const b = writeBatch(db); b.set(doc(db, 'drafts', id), d); b.set(doc(db, 'published', id), p); return b.commit() }

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-tewatashi', firestore: { host: '127.0.0.1', port: PORT, rules: readFileSync('../firestore.rules', 'utf8') } })
})
beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'editors', 'ed@example.com'), { role: 'editor' }))
})
after(async () => { await env?.clearFirestore(); await env?.cleanup() })

test('編集者のほかは、下書きを読めず、何も書けない', async () => {
  await assertSucceeds(both(editor(), draft(), live()))
  const others = [anon(), as('no', google('no@example.com')), as('ed', google('ed@example.com', { email_verified: false })), as('ed', google('ed@example.com', { firebase: { sign_in_provider: 'password' } }))]
  for (const db of others) {
    await assertFails(getDoc(doc(db, 'drafts', ID)))
    await assertFails(getDocs(collection(db, 'drafts')))
    await assertFails(setDoc(doc(db, 'drafts', 'b'.repeat(20)), draft()))
    await assertFails(both(db, draft({ revision: 2 }), live({ revision: 2 })))
    await assertFails(deleteDoc(doc(db, 'published', ID)))
    await assertFails(deleteDoc(doc(db, 'drafts', ID)))
    await assertSucceeds(getDoc(doc(db, 'published', ID)))
    await assertFails(getDocs(collection(db, 'published')))
  }
  if (await shown() !== 1) throw new Error('公開中の記事を読めない')
})
test('編集者の登録は、本人の分だけ見える。だれも足せない', async () => {
  await assertSucceeds(getDoc(doc(editor(), 'editors', 'ed@example.com')))
  await assertFails(getDocs(collection(editor(), 'editors')))
  await assertFails(getDoc(doc(as('no', google('no@example.com')), 'editors', 'ed@example.com')))
  for (const db of [editor(), as('no', google('no@example.com'))]) await assertFails(setDoc(doc(db, 'editors', 'no@example.com'), { role: 'editor' }))
  await assertFails(deleteDoc(doc(editor(), 'editors', 'ed@example.com')))
  await assertFails(setDoc(doc(editor(), 'other', 'x'), { a: 1 }))
})
test('下書き：revision は1から1つずつ。古い画面からは上書きできない', async () => {
  const db = editor(), ref = doc(db, 'drafts', ID)
  await assertFails(setDoc(ref, draft({ revision: 2 })))
  await assertSucceeds(setDoc(ref, draft()))
  const createdAt = (await getDoc(ref)).data().createdAt
  await assertSucceeds(setDoc(ref, draft({ title: '新', revision: 2, createdAt })))
  for (const revision of [1, 2, 4]) await assertFails(setDoc(ref, draft({ title: '古', revision, createdAt })))
  await assertFails(setDoc(ref, draft({ revision: 3 }))) // 作った日時は変えられない
  await assertSucceeds(setDoc(ref, draft({ revision: 3, createdAt })))
})
test('公開：最新の下書きと同じ内容だけを出せる', async () => {
  const db = editor(), pub = doc(db, 'published', ID)
  await assertFails(setDoc(pub, live())) // 下書きがない
  await assertFails(both(db, draft(), live({ title: 'ちがう題' })))
  await assertFails(both(db, draft(), live({ url: 'https://example.com/other' })))
  await assertSucceeds(both(db, draft(), live()))
  const createdAt = (await getDoc(pub)).data().createdAt
  await assertSucceeds(setDoc(doc(db, 'drafts', ID), draft({ title: '直し中', revision: 2, createdAt })))
  await assertFails(setDoc(pub, live({ revision: 1, createdAt }))) // 古い内容での公開
  await assertFails(both(db, draft({ revision: 2, createdAt }), live({ revision: 2, createdAt })))
  if ((await getDoc(doc(anon(), 'published', ID))).data().title !== '題') throw new Error('下書きの内容が公開用に出ている')
  await assertSucceeds(both(db, draft({ title: '直した', revision: 3, createdAt }), live({ title: '直した', revision: 3, createdAt })))
})
test('公開：選んでいないほうの中身は出せない', async () => {
  const db = editor(), body = '[{"type":"paragraph","content":[]}]'
  await assertFails(both(db, draft({ bodyJson: body }), live({ bodyJson: body })))
  await assertFails(both(db, draft({ mode: 'article', bodyJson: body }), live({ bodyJson: body })))
  await assertSucceeds(both(db, draft({ mode: 'article', bodyJson: body }), live({ url: '', bodyJson: body })))
  await assertFails(both(db, draft({ url: '' }), live({ url: '' }), 'c'.repeat(20)))
})
test('決めた項目と長さのほかは、書けない', async () => {
  const db = editor()
  const bad = [{ title: '' }, { title: 'あ'.repeat(61) }, { text: 'あ'.repeat(81) }, { date: '2026-13' }, { date: '2026-6' }, { date: '2026-06-32' }, { cover: '../x' }, { cover: 'person:a:pink' }, { cover: 'person:../a:red' }, { coverX: 101 }, { coverY: 1.5 }, { coverZoom: 99 }, { coverZoom: 301 }, { coverZoom: '150' }, { url: 'http://example.com' }, { url: 'javascript:alert(1)' }, { url: 'https://a b' },
    { bodyJson: 'a'.repeat(100001) }, { bodyJson: [] }, { mode: 'x' }, { kind: 'event' }, { kind: 'page' }, { phone: '090' }, { updatedBy: 'someone' }, { revision: 1.5 }, { revision: '1' }]
  for (const patch of bad) await assertFails(setDoc(doc(db, 'drafts', ID), draft(patch)))
  await assertFails(setDoc(doc(db, 'drafts', 'short'), draft()))
  await assertFails(both(db, draft(), live({ updatedBy: 'ed' })))
  await assertFails(both(db, draft({ cover: 'c'.repeat(20) }), live()))
  await assertSucceeds(both(db, draft({ date: '2027-01-08', text: '', cover: 'c'.repeat(20) }), live({ date: '2027-01-08', text: '', cover: 'c'.repeat(20) }), '20270108-ab12cd'))
  await assertSucceeds(setDoc(doc(db, 'drafts', ID), draft({ title: 'あ'.repeat(60), text: '', url: '' })))
})
test('公開中の下書きは消せない。公開をやめたら消せる', async () => {
  const db = editor()
  await both(db, draft(), live())
  await assertFails(deleteDoc(doc(db, 'drafts', ID)))
  await assertSucceeds(deleteDoc(doc(db, 'published', ID)))
  await assertFails(getDoc(doc(anon(), 'drafts', ID)))
  await assertSucceeds(deleteDoc(doc(db, 'drafts', ID)))
})
test('イベントの紹介：決めた形だけを、最新の下書きのまま出せる', async () => {
  const db = editor()
  const base = { kind: 'event', title: '会', names: ['会'], base: '', tone: 'red', person: 'tea-time', bodyJson: '[]', buttonsJson: '[]', daysJson: '{}', revision: 1, createdAt: serverTimestamp() }
  const d = (patch = {}) => ({ ...base, updatedAt: serverTimestamp(), updatedBy: 'ed', ...patch }), p = (patch = {}) => ({ ...base, publishedAt: serverTimestamp(), showAt: serverTimestamp(), ...patch })
  await assertFails(both(as('no', google('no@example.com')), d({ updatedBy: 'no' }), p()))
  for (const patch of [{ names: [] }, { names: 'x' }, { tone: 'pink' }, { person: '../x' }, { date: '2027-01-15' }, { mode: 'link' }, { phone: '090' }, { buttonsJson: 'a'.repeat(8001) }]) await assertFails(setDoc(doc(db, 'drafts', ID), d(patch)))
  for (const patch of [{ names: ['ほか'] }, { tone: 'blue' }, { bodyJson: '[1]' }, { daysJson: 1 }, { buttonsJson: '[1]' }, { person: 'map' }]) await assertFails(both(db, d(), p(patch)))
  await assertSucceeds(both(db, d(), p()))
  const createdAt = (await getDoc(doc(db, 'drafts', ID))).data().createdAt
  await assertFails(setDoc(doc(db, 'drafts', ID), d({ createdAt }))) // 古い画面
})
test('会の日にちや名前を変える：公開中の紹介は、名前と日にちのところだけを直せる', async () => {
  const db = editor(), ref = doc(db, 'published', ID), at = (days) => JSON.stringify(days)
  const first = { kind: 'event', title: '会', names: ['会'], base: '', tone: 'red', person: 'tea-time', bodyJson: '[]', buttonsJson: '[]', daysJson: '{}', revision: 1, createdAt: serverTimestamp() }
  const put = (d, p) => { const b = writeBatch(db); if (d) b.update(doc(db, 'drafts', ID), d); if (p) b.update(ref, p); return b.commit() }
  await assertSucceeds(both(db, { ...first, updatedAt: serverTimestamp(), updatedBy: 'ed' }, { ...first, publishedAt: serverTimestamp(), showAt: serverTimestamp() }))
  const turned = { names: ['会', 'あたらしい会'], daysJson: at({ '2026-09-01': { status: '満席', blocks: [] } }), revision: 2 }
  await assertSucceeds(put({ ...turned, updatedAt: serverTimestamp(), updatedBy: 'ed' }, turned))
  // 中身・公開した時刻・番号だけを、いっしょに変えることはできない
  for (const patch of [{ title: 'ほかの題' }, { bodyJson: '[1]' }, { publishedAt: serverTimestamp() }, { showAt: serverTimestamp() }, { tone: 'blue' }, { extra: 1 }]) await assertFails(put(null, { names: turned.names, ...patch }))
  await assertFails(put(null, { revision: 3 })); await assertFails(put(null, { names: [] }))
  for (const other of [anon(), as('no', google('no@example.com'))]) await assertFails(updateDoc(doc(other, 'published', ID), { daysJson: '{}' }))
  // 記事（てわたし便り）には使えない
  const N = 'n'.repeat(20); await assertSucceeds(both(db, draft(), live(), N)); await assertFails(updateDoc(doc(db, 'published', N), { revision: 1, names: ['a'] }))
})
test('予約：その日時まで、編集者のほかはだれも読めない', async () => {
  const db = editor(), later = Timestamp.fromMillis(Date.now() + 8000) // パソコンが混んでいても、先に過ぎないように
  await assertFails(both(db, draft(), live({ showAt: Timestamp.fromMillis(Date.now() - 60e3) }))) // 前の日時にはできない
  await assertSucceeds(both(db, draft(), live({ showAt: later })))
  await assertFails(getDoc(doc(anon(), 'published', ID)))
  if (await shown()) throw new Error('予約中の記事が読めている')
  await assertSucceeds(getDocs(collection(db, 'published')))
  await new Promise((r) => setTimeout(r, Math.max(0, later.toMillis() - Date.now()) + 300))
  await assertSucceeds(getDoc(doc(anon(), 'published', ID)))
  if (await shown() !== 1) throw new Error('日時を過ぎても読めない')
})
test('写真：編集者だけが入れられて、公開するまで外からは読めない', async () => {
  const db = editor(), ref = doc(db, 'images', ID)
  const photo = (patch = {}) => ({ data: '/9j/4AAQ', open: false, createdAt: serverTimestamp(), createdBy: 'ed', ...patch })
  for (const other of [anon(), as('no', google('no@example.com'))]) await assertFails(setDoc(doc(other, 'images', ID), photo({ createdBy: 'no' })))
  for (const patch of [{ open: true }, { data: 'PHN2Zz4=' }, { data: '/9j/<' }, { data: `/9j/${'a'.repeat(950000)}` }, { name: 'x' }, { createdBy: 'x' }]) await assertFails(setDoc(ref, photo(patch)))
  await assertSucceeds(setDoc(ref, photo({ data: `/9j/${'a'.repeat(900000)}` })))
  await assertSucceeds(getDoc(ref)); await assertFails(getDoc(doc(anon(), 'images', ID)))
  await assertFails(updateDoc(ref, { data: '/9j/x' })); await assertFails(updateDoc(ref, { open: true, data: '/9j/x' }))
  await assertFails(updateDoc(doc(anon(), 'images', ID), { open: true }))
  await assertSucceeds(updateDoc(ref, { open: true }))
  await assertSucceeds(getDoc(doc(anon(), 'images', ID))); await assertFails(getDocs(collection(anon(), 'images')))
  await assertFails(updateDoc(ref, { open: false })); await assertFails(deleteDoc(ref))
})
test('表紙のイラスト。更新の鍵は、編集者だけが読めて、だれも書けない', async () => {
  const db = editor(), cover = 'person:tea-time:red'
  await assertSucceeds(both(db, draft({ cover }), live({ cover })))
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'settings', 'update'), { repo: 'a/b', token: 'x' }))
  await assertSucceeds(getDoc(doc(db, 'settings', 'update')))
  for (const other of [anon(), as('no', google('no@example.com')), as('ed', google('ed@example.com', { email_verified: false }))]) await assertFails(getDoc(doc(other, 'settings', 'update')))
  await assertFails(setDoc(doc(db, 'settings', 'update'), { repo: 'a/b', token: 'y' })); await assertFails(getDocs(collection(db, 'settings')))
})
test('表紙の大きさ：下書きと同じ数字だけを出せる', async () => {
  const db = editor()
  await assertFails(both(db, draft({ coverZoom: 150 }), live())); await assertFails(both(db, draft(), live({ coverZoom: 150 })))
  await assertSucceeds(both(db, draft({ coverZoom: 150 }), live({ coverZoom: 150 })))
})
test('確認用のリンク：番号を知っている人だけが読める。編集者だけが作れて、止められる', async () => {
  const db = editor(), token = 'aB3_-'.repeat(7).slice(0, 32), ref = (d, id = token) => doc(d, 'previews', id)
  const copy = (patch = {}) => ({ kind: 'news', post: ID, date: '2026-06', title: '題', text: '', url: '', cover: '', coverX: 50, coverY: 50, bodyJson: '[]', updatedAt: serverTimestamp(), ...patch })
  await assertFails(setDoc(ref(db), copy())) // 下書きがない
  await assertSucceeds(setDoc(doc(db, 'drafts', ID), draft()))
  for (const other of [anon(), as('no', google('no@example.com'))]) await assertFails(setDoc(ref(other), copy()))
  for (const patch of [{ title: '' }, { url: 'javascript:1' }, { updatedBy: 'ed' }, { kind: 'event' }, { cover: '../x' }, { bodyJson: 'a'.repeat(100001) }, { post: 'x' }]) await assertFails(setDoc(ref(db), copy(patch)))
  await assertFails(setDoc(ref(db, 'short'), copy()))
  await assertSucceeds(setDoc(ref(db), copy())); await assertSucceeds(setDoc(ref(db), copy({ title: '直した', coverZoom: 200 })))
  await assertSucceeds(getDoc(ref(anon()))); await assertFails(getDocs(collection(anon(), 'previews'))); await assertSucceeds(getDocs(collection(db, 'previews')))
  await assertFails(getDoc(doc(anon(), 'drafts', ID)))
  await assertFails(deleteDoc(ref(anon()))); await assertSucceeds(deleteDoc(ref(db)))
})
test('公開をやめたしるし：編集者だけが、いまの時刻で書ける', async () => {
  const ref = (db, id = ID) => doc(db, 'gone', id)
  for (const other of [anon(), as('no', google('no@example.com'))]) await assertFails(setDoc(ref(other), { at: serverTimestamp() }))
  await assertFails(setDoc(ref(editor()), { at: Timestamp.fromMillis(0) })); await assertFails(setDoc(ref(editor()), { at: serverTimestamp(), title: 'x' })); await assertFails(setDoc(ref(editor(), 'x'), { at: serverTimestamp() }))
  await assertSucceeds(setDoc(ref(editor()), { at: serverTimestamp() })); await assertSucceeds(setDoc(ref(editor()), { at: serverTimestamp() }))
  await assertSucceeds(getDocs(collection(anon(), 'gone'))); await assertFails(deleteDoc(ref(editor())))
})
test('イベントの確認用のリンク：日時と紹介だけを入れられる。ほかの項目や、おかしな値は断る', async () => {
  const db = editor(), token = 'Zz9_-'.repeat(7).slice(0, 32), ref = (d, id = token) => doc(d, 'previews', id)
  const copy = (patch = {}) => ({ kind: 'event', post: ID, key: 'e1abc', day: '2027-01-10', time: '10時〜12時', title: '会', auto: 'red:tea-time', tone: '', person: '', bodyJson: '[]', buttonsJson: '[]', dayJson: '[]', until: Timestamp.fromMillis(Date.now() + 864e5), updatedAt: serverTimestamp(), ...patch })
  await assertFails(setDoc(ref(db), copy())) // 下書きがない
  await assertSucceeds(setDoc(doc(db, 'drafts', ID), draft()))
  for (const other of [anon(), as('no', google('no@example.com'))]) await assertFails(setDoc(ref(other), copy()))
  for (const patch of [{ title: '' }, { title: 'あ'.repeat(201) }, { time: 'あ'.repeat(61) }, { day: '2027-13-01' }, { key: '<x>' }, { auto: 'green:x' }, { auto: 'red:../x' }, { tone: 'green' }, { person: '../x' }, { bodyJson: 'a'.repeat(100001) }, { dayJson: 1 }, { until: 1 }, { names: ['会'] }, { status: '満席' }, { updatedBy: 'ed' }, { updatedAt: Timestamp.fromMillis(0) }, { post: 'x' }]) await assertFails(setDoc(ref(db), copy(patch)))
  await assertSucceeds(setDoc(ref(db), copy())); await assertSucceeds(setDoc(ref(db), copy({ key: '', tone: 'blue', person: 'map', auto: 'plain:carry-books' })))
  await assertSucceeds(getDoc(ref(anon()))); await assertFails(getDocs(collection(anon(), 'previews')))
  // 会の日が終わると、読めなくなる。編集者は読めて、片づけられる
  await assertSucceeds(setDoc(ref(db), copy({ until: Timestamp.fromMillis(Date.now() - 1000) }))); await assertFails(getDoc(ref(anon()))); await assertSucceeds(getDoc(ref(db)))
  await assertFails(deleteDoc(ref(anon()))); await assertSucceeds(deleteDoc(ref(db))); await assertSucceeds(getDoc(ref(anon()))) // 止めたあとは「ない」とわかる
})
// 下書きに戻した会・中止の会（plans）と、そのしるし（notices）
const event = { kind: 'event', title: '会', names: ['会'], base: '', tone: 'red', person: 'tea-time', bodyJson: '[]', buttonsJson: '[]', daysJson: '{}', photoSeq: 2, revision: 1, createdAt: serverTimestamp() }
const place = (patch = {}) => ({ uid: 'u@google.com', day: '2027-01-10', series: false, held: true, n: 0, ...patch })
const plan = (patch = {}) => ({ ...place(), state: 'draft', quiet: false, step: 'done', gid: 'g1', sourceJson: '{}', viewJson: '{}', updatedAt: serverTimestamp(), updatedBy: 'ed', ...patch })
const notice = (patch = {}) => ({ ...place(), state: 'hidden', title: '', from: -1, to: -1, at: serverTimestamp(), ...patch })
test('下書きの会：中身は編集者だけが読める。しるしは、だれでも読めるが、名前は入れられない', async () => {
  const P = (db, id = ID) => doc(db, 'plans', id), N = (db, id = ID) => doc(db, 'notices', id)
  for (const db of [anon(), as('no', google('no@example.com'))]) {
    await assertFails(setDoc(P(db), plan({ updatedBy: 'no' }))); await assertFails(setDoc(N(db), notice()))
  }
  await assertSucceeds(setDoc(P(editor()), plan())); await assertSucceeds(setDoc(N(editor()), notice()))
  for (const db of [anon(), as('no', google('no@example.com'))]) {
    await assertFails(getDoc(P(db))); await assertFails(getDocs(collection(db, 'plans'))); await assertFails(deleteDoc(P(db))); await assertFails(deleteDoc(N(db)))
    await assertSucceeds(getDocs(collection(db, 'notices')))
  }
  await assertSucceeds(getDocs(collection(editor(), 'plans')))
  await assertFails(setDoc(N(editor()), notice({ title: '出してはいけない名前' })))
  await assertSucceeds(setDoc(N(editor()), notice({ state: 'cancelled', title: '朝の会', from: 600, to: 720 })))
  for (const bad of [{ state: 'live' }, { day: '2027-1-1' }, { uid: '' }, { n: -1 }, { from: 1.5 }, { to: 1441 }, { memo: 'x' }, { at: Timestamp.fromMillis(0) }]) await assertFails(setDoc(N(editor()), notice(bad)))
  for (const bad of [{ state: 'x' }, { step: 'x' }, { gid: '' }, { sourceJson: 1 }, { viewJson: 'x'.repeat(40001) }, { quiet: 1 }, { memo: 'x' }, { updatedBy: 'x' }]) await assertFails(setDoc(P(editor()), plan(bad)))
  await assertFails(setDoc(P(editor(), 'short'), plan())); await assertFails(setDoc(N(editor(), 'short'), notice()))
  await assertSucceeds(deleteDoc(P(editor()))); await assertSucceeds(deleteDoc(N(editor())))
})
test('前の内容：公開中のものと同じ内容だけを残せる。編集者だけが読める。写真の番号も同じものだけ', async () => {
  const d = (patch) => ({ ...event, updatedAt: serverTimestamp(), updatedBy: 'ed', ...patch }), l = (patch) => ({ ...event, publishedAt: serverTimestamp(), showAt: serverTimestamp(), ...patch })
  await assertSucceeds(both(editor(), d(), l()))
  const now = (await getDoc(doc(editor(), 'published', ID))).data(), V = (db, n = '1') => doc(db, 'drafts', ID, 'versions', n)
  await assertFails(setDoc(V(editor()), { ...now, bodyJson: '["ちがう内容"]' })); await assertFails(setDoc(V(editor(), 'x'), now)); await assertFails(setDoc(V(anon()), now))
  await assertSucceeds(setDoc(V(editor()), now)); await assertFails(setDoc(V(editor()), now)) // 書きかえられない
  await assertFails(getDoc(V(anon()))); await assertSucceeds(getDocs(collection(editor(), 'drafts', ID, 'versions'))); await assertSucceeds(deleteDoc(V(editor())))
  const next = (patch) => both(editor(), d({ revision: 2, createdAt: now.createdAt }), l({ revision: 2, createdAt: now.createdAt, ...patch }))
  await assertFails(next({ photoSeq: 3 })); await assertSucceeds(next())
  for (const photoSeq of [-1, 10000, 'x']) await assertFails(setDoc(doc(editor(), 'drafts', 'b'.repeat(20)), d({ photoSeq })))
})
