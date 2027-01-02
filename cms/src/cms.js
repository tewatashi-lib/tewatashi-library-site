import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth'
import { collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, Timestamp, where, writeBatch } from 'firebase/firestore'
import { auth, db } from './firebase'
import { draftOf, endOf, newsId, photosOf, previewOf, previewPhotos, publishedOf } from './content'

const NOT_EDITOR = 'このアカウントでは編集できません。編集者に登録したGoogleアカウントでログインしてください。'
export function watchEditor(callback) {
  let turn = 0
  const stop = onAuthStateChanged(auth, async (user) => {
    const mine = ++turn
    if (!user) return callback((before) => ({ ready: true, user: null, error: before.error }))
    let error = ''
    try {
      if (!(await getDocFromServer(doc(db, 'editors', user.email))).exists()) error = NOT_EDITOR
    } catch (e) {
      error = e.code === 'permission-denied' ? NOT_EDITOR : 'ログインを確かめられませんでした。通信を確認して、もう一度ログインしてください。'
    }
    if (mine !== turn) return
    callback({ ready: true, user: error ? null : user, error })
    if (error) await signOut(auth)
  })
  return () => { turn++; stop() }
}
export function login() {
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  return signInWithPopup(auth, provider)
}
export const logout = () => signOut(auth)

export function messageOf(error) {
  const code = error?.code || ''
  if (code.includes('popup-closed') || code.includes('cancelled-popup')) return 'ログインをやめました。'
  if (code.includes('popup-blocked')) return 'ログインの画面が開けませんでした。ポップアップを許可して、もう一度押してください。'
  if (code.includes('unauthorized-domain')) return 'このアドレスは、Firebaseの「承認済みドメイン」に入っていません。'
  if (code.includes('operation-not-allowed')) return 'FirebaseでGoogleログインが有効になっていません。'
  if (code.includes('permission-denied')) return '保存できませんでした。ログインし直すか、一度もどって、最新の内容を開いてください。'
  if (code.includes('unavailable') || code.includes('network')) return '通信できませんでした。書いた内容は、画面に残っています。もう一度押してください。'
  return error?.message || 'うまくいきませんでした。もう一度押してください。'
}

// 下書きと公開中の写しを、変わるたびに受け取る。items は下書き（公開中かどうか付き）、live は公開中のもの、plans は下書きに戻した会と中止の会
const newest = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt?.toMillis() || Infinity) - (a.createdAt?.toMillis() || Infinity)
export function watchAll(next, fail) {
  let drafts, live, plans
  const read = (s) => s.docs.map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id })).sort(newest)
  const send = () => {
    if (!drafts || !live || !plans) return
    const found = new Map(live.map((d) => [d.id, d]))
    // showAt は、サイトに出す日時（ミリ秒）。先の日時なら予約
    next({ items: drafts.map((d) => { const l = found.get(d.id); return { ...d, live: Boolean(l), showAt: l?.showAt?.toMillis() || 0, changed: Boolean(l) && l.revision !== d.revision } }), live, plans })
  }
  const stops = [
    onSnapshot(query(collection(db, 'drafts'), limit(500)), (s) => { drafts = read(s); send() }, fail),
    onSnapshot(query(collection(db, 'published'), limit(500)), (s) => { live = read(s); send() }, fail),
    // 読めなくても、ほかの画面は使えるようにする
    onSnapshot(query(collection(db, 'plans'), limit(1000)), (s) => { plans = s.docs.map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id })); send() }, () => { plans = []; send() }),
  ]
  return () => stops.forEach((stop) => stop())
}

const STALE = '別の画面で、先に保存されています。上書きはしていません。書いた内容をコピーしてから、一度もどって、最新の内容を開いてください。'
const currentUid = () => {
  if (!auth.currentUser) throw new Error('ログインが切れています。もう一度ログインしてください。')
  return auth.currentUser.uid
}
// data は content.js の draftOf / eventDraftOf で作ったもの。id は、はじめて保存するときの番号（なければ自動）
// action は save（下書き保存）、publish（公開）、unpublish（公開をやめる）。1回の処理で、下書きと公開用をそろえて書く
// showAt は、公開を予約する日時（ミリ秒）。0なら、すぐに公開する
// ---- 公開前の確認用のリンク。下書きは編集者しか読めないので、写しを previews に置く。名前は、推測できない32文字
// 写しは、下書きを保存するたびに新しくする。止めると、写しごと消える
// イベントは、会の1日ごとに1件。place は、いま開いている日の内容（content.js の previewOf）。記事では使わない
const sharesOf = (id) => query(collection(db, 'previews'), where('post', '==', id))
export const samePlace = (a, b) => a.day === b.day && (a.key && b.key ? a.key === b.key : a.title === b.title)
const copyOf = (data, post, share, place) => previewOf(data, post, place && share && !samePlace(share, place) ? share : place || share)
const stampedCopy = (copy) => ({ ...copy, ...(copy.kind === 'event' && { until: Timestamp.fromMillis(endOf(copy.day)) }), updatedAt: serverTimestamp() })
const ended = (share) => share.kind === 'event' && endOf(share.day) <= Date.now()
const readShares = (s) => s.docs.map((d) => ({ ...d.data(), token: d.id })).filter((d) => !ended(d))
export const watchShares = (id, next) => onSnapshot(sharesOf(id), (s) => next(readShares(s)), () => next([]))
// いま使えるリンクの全部。会がカレンダーから消えて、開けなくなったリンクも、ここから止められる
export const watchAllShares = (kind, next) => onSnapshot(query(collection(db, 'previews'), where('kind', '==', kind), limit(200)), (s) => next(readShares(s)), () => next([]))
// token があれば、そのリンクの中身を新しくする。なければ、新しいリンクを作る
export async function startShare(item, place, token = '') {
  const name = token || btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replaceAll('+', '-').replaceAll('/', '_')
  const copy = previewOf(item, item.id, place)
  await runTransaction(db, async (tx) => {
    tx.set(doc(db, 'previews', name), stampedCopy(copy))
    previewPhotos(copy).forEach((photo) => tx.update(doc(db, 'images', photo), { open: true })) // 写真も、番号を知っている人は読めるようになる
  })
}
export const stopShare = (token) => runTransaction(db, async (tx) => { tx.delete(doc(db, 'previews', token)) })

// days は、イベントで、いまサイトに出ている日の一覧。ほかの日（下書きの日など）のお知らせは、公開する写しに入れない
export async function saveItem(data, original, action, id, showAt = 0, { place = null, days = null } = {}) {
  if (action === 'publish' && showAt && showAt < Date.now() + 60e3) throw new Error('公開する日時は、いまより後にしてください。')
  const uid = currentUid()
  const draftRef = original || id ? doc(db, 'drafts', original?.id || id) : doc(collection(db, 'drafts'))
  const liveRef = doc(db, 'published', draftRef.id)
  const shares = original ? (await getDocsFromServer(sharesOf(original.id))).docs.map((d) => ({ ref: d.ref, copy: copyOf(data, original.id, d.data(), place) })) : []
  const open = shares.filter(({ copy }) => !ended(copy)), over = shares.filter(({ copy }) => ended(copy)) // 日にちが過ぎたものは、片づける
  const revision = await runTransaction(db, async (tx) => {
    const snapshot = await tx.get(draftRef)
    const before = ['publish', 'unpublish'].includes(action) && data.kind === 'event' ? (await tx.get(liveRef)).data() : null
    if (original ? !snapshot.exists() || snapshot.data().revision !== original.revision : snapshot.exists()) throw new Error(STALE)
    const next = (original?.revision || 0) + 1
    const createdAt = original ? snapshot.data().createdAt : serverTimestamp()
    tx.set(draftRef, { ...data, revision: next, createdAt, updatedAt: serverTimestamp(), updatedBy: uid })
    if (action === 'publish') tx.set(liveRef, { ...publishedOf(data, days), revision: next, createdAt, publishedAt: serverTimestamp(), showAt: showAt ? Timestamp.fromMillis(showAt) : serverTimestamp() })
    open.forEach(({ ref, copy }) => tx.set(ref, stampedCopy(copy)))
    over.forEach(({ ref }) => tx.delete(ref))
    new Set([...(action === 'publish' ? photosOf(data) : []), ...open.flatMap(({ copy }) => previewPhotos(copy))]).forEach((photo) => tx.update(doc(db, 'images', photo), { open: true }))
    // 上書きの前や、サイトから下げる前の紹介を残す。「前の内容に戻す」で使う
    if (before && WRITTEN.some((k) => before[k] !== data[k])) tx.set(doc(draftRef, 'versions', String(before.revision)), before)
    if (action === 'unpublish') tx.delete(liveRef)
    // サイトに、いますぐ見えなくなったことを知らせる。予約に変えたときも、その日時までは見えない
    if (action === 'unpublish' || (action === 'publish' && showAt)) tx.set(doc(db, 'gone', draftRef.id), { at: serverTimestamp() })
    return next
  })
  return { ...data, id: draftRef.id, revision }
}
const WRITTEN = ['bodyJson', 'buttonsJson', 'tone', 'person']
// これまでに公開した紹介。新しいものから
const versionsOf = (id) => collection(db, 'drafts', id, 'versions')
export const readVersions = async (id) => (await getDocsFromServer(query(versionsOf(id), orderBy('publishedAt', 'desc'), limit(20)))).docs.map((d) => d.data())

// ---- 下書きに戻した会・中止の会。plans は編集者だけ、notices（そのしるし）はサイトが読む
// 通信が切れているとき、ふつうの書きこみは、つながるまで待ち続ける。runTransaction なら、失敗したとわかる
const stamped = (plan) => ({ ...plan, updatedAt: serverTimestamp(), updatedBy: currentUid() })
export const savePlan = (id, plan) => runTransaction(db, async (tx) => { tx.set(doc(db, 'plans', id), stamped(plan)) })
export const savePlans = (list) => runTransaction(db, async (tx) => list.forEach(([id, plan]) => tx.set(doc(db, 'plans', id), stamped(plan))))
// 2つをまとめて書く。notice がなければ、しるしを消す（サイトに出る）
export const finishPlan = (id, plan, notice) => runTransaction(db, async (tx) => {
  tx.set(doc(db, 'plans', id), stamped(plan))
  if (notice) tx.set(doc(db, 'notices', id), { ...notice, at: serverTimestamp() }); else tx.delete(doc(db, 'notices', id))
})
// 開いたあとに、別の画面で公開・中止などがされていないかを確かめる。古い画面から、いまの状態を変えないようにするため
export async function checkPlan(plan) {
  const found = await getDocFromServer(doc(db, 'plans', plan.id))
  if (!found.exists() || found.data().state !== plan.state || found.data().sourceJson !== plan.sourceJson || found.data().held !== plan.held) throw new Error('別の画面で、この会の状態が変わっています。何も変えていません。一度もどって、開き直してください。')
}
export const dropPlan = (id) => runTransaction(db, async (tx) => { tx.delete(doc(db, 'plans', id)); tx.delete(doc(db, 'notices', id)) })
// 会の日にちや名前を変える前に、紹介の「どの名前・どの日のものか」を足しておく。turn は ({ names, days }, 公開中のほうか) を受け取って、直したものを返す
// 公開中の紹介の中身は変えない。書きかけの下書きも、公開しない
export async function carryItem(item, turn) {
  const draftRef = doc(db, 'drafts', item.id), liveRef = doc(db, 'published', item.id)
  const next = (d, live) => { const { names, days } = turn({ names: d.names, days: JSON.parse(d.daysJson) }, live); return { names, daysJson: JSON.stringify(days) } }
  const moved = (d, live) => { const n = next(d, live); return n.daysJson !== d.daysJson || String(n.names) !== String(d.names) ? n : null }
  return runTransaction(db, async (tx) => {
    const [draft, live] = [await tx.get(draftRef), await tx.get(liveRef)]
    if (!draft.exists() || draft.data().revision !== item.revision) throw new Error(STALE)
    const d = draft.data(), own = moved(d, false), shown = live.exists() && moved(live.data(), true)
    if (!own && !shown) return item
    const revision = d.revision + 1
    tx.set(draftRef, { ...d, ...own, revision, updatedAt: serverTimestamp(), updatedBy: currentUid() })
    if (live.exists()) tx.update(liveRef, { ...shown, ...(live.data().revision === d.revision && { revision }) })
    return { ...item, ...own, revision }
  })
}
// 便りの記録だけを直す
export const noteLetter = (ids, letter) => runTransaction(db, async (tx) => {
  const found = []
  for (const id of ids) found.push(await tx.get(doc(db, 'plans', id)))
  found.filter((d) => d.exists()).forEach((d) => tx.set(d.ref, stamped({ ...d.data(), viewJson: JSON.stringify({ ...JSON.parse(d.data().viewJson), letter }) })))
})
// カレンダーに書く前に、別の画面で先に保存されていないかを確かめる
export async function checkLatest(original, id) {
  const found = await getDocFromServer(doc(db, 'drafts', original?.id || id))
  if ((found.data()?.revision || 0) !== (original?.revision || 0)) throw new Error(STALE)
}
// 最初の1回だけ使う。いまサイトに出ている js/data.js のニュースを、そのままの内容で公開中にする。全部まとめて書くので、途中で止まらない
export async function importNews(list) {
  const uid = currentUid()
  const batch = writeBatch(db)
  list.forEach((n) => {
    const data = draftOf({ date: n.date, title: n.title, text: n.text, mode: 'link', url: n.url }, [], true)
    const ref = doc(db, 'drafts', newsId(n.date))
    const base = { revision: 1, createdAt: serverTimestamp() }
    batch.set(ref, { ...data, ...base, updatedAt: serverTimestamp(), updatedBy: uid })
    batch.set(doc(db, 'published', ref.id), { ...publishedOf(data), ...base, publishedAt: serverTimestamp(), showAt: serverTimestamp() })
  })
  await batch.commit()
}
export async function deleteItem(original) {
  const draftRef = doc(db, 'drafts', original.id)
  const shares = [...(await getDocsFromServer(sharesOf(original.id))).docs, ...(await getDocsFromServer(versionsOf(original.id))).docs].map((d) => d.ref) // 前の内容も、いっしょに消す
  await runTransaction(db, async (tx) => {
    const [draft, live] = [await tx.get(draftRef), await tx.get(doc(db, 'published', original.id))]
    if (!draft.exists()) return
    if (draft.data().revision !== original.revision) throw new Error(STALE)
    if (live.exists()) throw new Error('公開中のものは消せません。先に公開をやめてください。')
    shares.forEach((ref) => tx.delete(ref))
    tx.delete(draftRef)
  })
}
