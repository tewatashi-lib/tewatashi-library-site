import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth'
import { collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, limit, onSnapshot, query, runTransaction, serverTimestamp, Timestamp, where, writeBatch } from 'firebase/firestore'
import { auth, db } from './firebase'
import { draftOf, newsId, photosOf, publishedOf } from './content'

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

// 下書きと公開中の写しを、変わるたびに受け取る。items は下書き（公開中かどうか付き）、live は公開中のもの
const newest = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt?.toMillis() || Infinity) - (a.createdAt?.toMillis() || Infinity)
export function watchAll(next, fail) {
  let drafts, live
  const read = (s) => s.docs.map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id })).sort(newest)
  const send = () => {
    if (!drafts || !live) return
    const found = new Map(live.map((d) => [d.id, d]))
    // showAt は、サイトに出す日時（ミリ秒）。先の日時なら予約
    next({ items: drafts.map((d) => { const l = found.get(d.id); return { ...d, live: Boolean(l), showAt: l?.showAt?.toMillis() || 0, changed: Boolean(l) && l.revision !== d.revision } }), live })
  }
  const stops = [
    onSnapshot(query(collection(db, 'drafts'), limit(500)), (s) => { drafts = read(s); send() }, fail),
    onSnapshot(query(collection(db, 'published'), limit(500)), (s) => { live = read(s); send() }, fail),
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
const sharesOf = (id) => query(collection(db, 'previews'), where('post', '==', id))
function shareOf(data, post) {
  const { kind, date, title, text, url, cover, coverX, coverY, coverZoom, bodyJson } = publishedOf(data)
  return { kind, post, date, title, text, url, cover, coverX, coverY, ...(coverZoom && { coverZoom }), bodyJson, updatedAt: serverTimestamp() }
}
export const watchShare = (id, next) => onSnapshot(sharesOf(id), (s) => next(s.docs[0]?.id || ''), () => next(''))
export async function startShare(item) {
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replaceAll('+', '-').replaceAll('/', '_')
  const batch = writeBatch(db)
  batch.set(doc(db, 'previews', token), shareOf(item, item.id))
  photosOf(item).forEach((photo) => batch.update(doc(db, 'images', photo), { open: true })) // 写真も、番号を知っている人は読めるようになる
  await batch.commit()
}
export const stopShare = (token) => deleteDoc(doc(db, 'previews', token))

export async function saveItem(data, original, action, id, showAt = 0) {
  if (action === 'publish' && showAt && showAt < Date.now() + 60e3) throw new Error('公開する日時は、いまより後にしてください。')
  const uid = currentUid()
  const draftRef = original || id ? doc(db, 'drafts', original?.id || id) : doc(collection(db, 'drafts'))
  const liveRef = doc(db, 'published', draftRef.id)
  const shares = data.kind === 'news' && original ? (await getDocsFromServer(sharesOf(original.id))).docs.map((d) => d.ref) : []
  const revision = await runTransaction(db, async (tx) => {
    const snapshot = await tx.get(draftRef)
    if (original ? !snapshot.exists() || snapshot.data().revision !== original.revision : snapshot.exists()) throw new Error(STALE)
    const next = (original?.revision || 0) + 1
    const createdAt = original ? snapshot.data().createdAt : serverTimestamp()
    tx.set(draftRef, { ...data, revision: next, createdAt, updatedAt: serverTimestamp(), updatedBy: uid })
    if (action === 'publish') tx.set(liveRef, { ...publishedOf(data), revision: next, createdAt, publishedAt: serverTimestamp(), showAt: showAt ? Timestamp.fromMillis(showAt) : serverTimestamp() })
    shares.forEach((ref) => tx.set(ref, shareOf(data, draftRef.id)))
    if (action === 'publish' || shares.length) photosOf(data).forEach((photo) => tx.update(doc(db, 'images', photo), { open: true }))
    if (action === 'unpublish') tx.delete(liveRef)
    // サイトに、いますぐ見えなくなったことを知らせる。予約に変えたときも、その日時までは見えない
    if (action === 'unpublish' || (action === 'publish' && showAt)) tx.set(doc(db, 'gone', draftRef.id), { at: serverTimestamp() })
    return next
  })
  return { ...data, id: draftRef.id, revision }
}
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
  const shares = (await getDocsFromServer(sharesOf(original.id))).docs.map((d) => d.ref)
  await runTransaction(db, async (tx) => {
    const [draft, live] = [await tx.get(draftRef), await tx.get(doc(db, 'published', original.id))]
    if (!draft.exists()) return
    if (draft.data().revision !== original.revision) throw new Error(STALE)
    if (live.exists()) throw new Error('公開中のものは消せません。先に公開をやめてください。')
    shares.forEach((ref) => tx.delete(ref))
    tx.delete(draftRef)
  })
}
