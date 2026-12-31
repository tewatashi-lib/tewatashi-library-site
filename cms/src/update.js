import { doc, getDoc } from 'firebase/firestore'
import { db, usingEmulators } from './firebase'

// 「カレンダーを読みこむ」。1時間ごとの自動更新（.github/workflows/calendar.yml）を、その場で動かす
// 動かす鍵は、Firestoreの settings/update（{ repo, token }）から読む。編集者だけが読めて、入れるのはFirebaseの管理画面からだけ
const API = usingEmulators ? new URL('../github', window.location.href).href : 'https://api.github.com'
const EVERY = usingEmulators ? 300 : 5000, WAIT = 6 * 60e3
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export const readKey = async () => {
  const { repo, token } = (await getDoc(doc(db, 'settings', 'update'))).data() || {}
  return /^[\w.-]+\/[\w.-]+$/.test(repo) && token ? { repo, token } : null
}
export async function updateNow({ repo, token }) {
  const ask = async (path, options = {}) => {
    const r = await fetch(`${API}/repos/${repo}/actions/${path}`, { ...options, cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` } })
      .catch(() => { throw new Error('通信できませんでした。もう一度押してください。') })
    if ([401, 403, 404].includes(r.status)) throw new Error('更新を始められませんでした。GitHubの鍵の期限が切れているかもしれません。1時間ごとの更新は、そのまま動きます。')
    if (!r.ok) throw new Error('更新を始められませんでした。少し待って、もう一度押してください。')
    return r
  }
  const runs = async () => (await (await ask('workflows/calendar.yml/runs?event=workflow_dispatch&per_page=5')).json()).workflow_runs
  const before = new Set((await runs()).map((r) => r.id))
  await ask('workflows/calendar.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main' }) })
  for (const end = Date.now() + WAIT; Date.now() < end;) {
    await sleep(EVERY)
    const mine = (await runs()).find((r) => !before.has(r.id))
    if (mine?.status !== 'completed') continue
    if (mine.conclusion !== 'success') throw new Error('更新の途中で失敗しました。サイトは前の内容のままです。少し待って、もう一度押してください。')
    return
  }
  throw new Error('更新に時間がかかっています。しばらくしてから、サイトを確かめてください。')
}
