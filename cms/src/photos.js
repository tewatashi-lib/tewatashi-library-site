import { collection, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { auth, db } from './firebase'

// 写真は、小さくしてからFirestoreに入れる。公開すると、自動更新がサイトのファイル（assets/news/）に書き出す
const LONG = 1600, LIMIT = 640 * 1024
const cache = new Map()

const picture = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file), img = new Image()
  img.onload = () => resolve(img)
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('この写真は読めませんでした。JPEGかPNGの写真を選んでください。')) }
  img.src = url
})
const jpeg = (canvas, quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
const base64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})
// 描き直すので、写真に付いている撮影場所などの情報は残らない
async function shrink(file) {
  const img = await picture(file)
  for (const long of [LONG, 1200, 900]) {
    const scale = Math.min(1, long / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale); canvas.height = Math.round(img.naturalHeight * scale)
    const pen = canvas.getContext('2d')
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height); pen.drawImage(img, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.82, 0.7, 0.55]) {
      const blob = await jpeg(canvas, quality)
      if (blob && blob.size <= LIMIT) { URL.revokeObjectURL(img.src); return { data: await base64(blob), w: canvas.width, h: canvas.height } }
    }
  }
  throw new Error('この写真は大きすぎて入れられませんでした。')
}
export async function addPhoto(file) {
  const { data, w, h } = await shrink(file)
  const ref = doc(collection(db, 'images'))
  await setDoc(ref, { data, open: false, createdAt: serverTimestamp(), createdBy: auth.currentUser.uid })
  cache.set(ref.id, Promise.resolve(`data:image/jpeg;base64,${data}`))
  return { image: ref.id, w, h }
}
export function photoUrl(id) {
  if (!cache.has(id)) {
    const found = getDoc(doc(db, 'images', id)).then((s) => (s.exists() ? `data:image/jpeg;base64,${s.data().data}` : ''))
    found.catch(() => cache.delete(id))
    cache.set(id, found)
  }
  return cache.get(id)
}
export function usePhoto(id) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let on = true
    setUrl('')
    if (id) photoUrl(id).then((u) => { if (on) setUrl(u) }, () => {})
    return () => { on = false }
  }, [id])
  return url
}
// サイトの形の本文に入っている写真を、管理画面でも見られるアドレスに変える
export const withPhotos = (blocks) => Promise.all(blocks.map(async (b) => {
  const id = b.type === 'image' && /^assets\/news\/(\w{20})\.jpg$/.exec(b.src)?.[1]
  return id ? { ...b, src: await photoUrl(id) } : b
}))
