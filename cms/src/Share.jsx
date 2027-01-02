import { useEffect, useState } from 'react'
import { messageOf, samePlace, startShare, stopShare, watchAllShares, watchShares } from './cms'
import Dialog from './Dialog'

export async function copy(text, say) {
  try { await navigator.clipboard.writeText(text); say('リンクをコピーしました') } catch { window.prompt('このリンクをコピーしてください', text) }
}
// いま使えるリンクの一覧。id は、下書きの番号
export function useShares(id) {
  const [shares, setShares] = useState([])
  useEffect(() => { if (!id) return undefined; return watchShares(id, setShares) }, [id])
  return shares
}
const dayName = (day) => `${Number(day.slice(5, 7))}月${Number(day.slice(8))}日`

// 公開前の内容を、ほかの人に見てもらうためのリンク。リンクを知っている人だけが見られる
//   place   イベントで、いま開いている日の内容（content.js の previewOf）。記事では渡さない
//   movedFrom イベントで、日にちが変わる前のリンクかどうか
//   unsaved いま見えている内容が、まだ下書きに入っていない（カレンダーのほうが新しいとき）
export default function Share({ doc, say, place, unsaved, movedFrom = () => false }) {
  const shares = useShares(doc.original?.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ask, setAsk] = useState(null) // 止めるか聞いているリンク
  const [copied, setCopied] = useState(false)
  useEffect(() => { if (!copied) return undefined; const t = setTimeout(() => setCopied(false), 2500); return () => clearTimeout(t) }, [copied])
  const share = place ? shares.find((s) => samePlace(s, place)) || shares.find(movedFrom) : shares[0], token = share?.token || ''
  const rest = place ? shares.filter((s) => s !== share).sort((a, b) => a.day.localeCompare(b.day)) : []
  const url = token && new URL(`../${place ? 'calendar' : 'news'}.html?preview=${token}`, window.location.href).href
  const old = Boolean(place && share && (share.day !== place.day || share.time !== place.time || share.title !== place.title))
  const run = async (work) => { setBusy(true); setError(''); try { await work() } catch (e) { setError(messageOf(e)) } finally { setBusy(false) } }
  // リンクを作る。もうあれば、中身を新しくする
  const start = () => run(async () => {
    if ((doc.dirty || unsaved || !doc.original) && !(await doc.save('save'))) throw new Error('下書きに保存できなかったので、リンクはそのままです。')
    await startShare(doc.latest.current, place, token)
    say(token ? 'リンクの中身を新しくしました' : '確認用のリンクを作りました')
  })
  return <div className="ad-field ad-share" role="group" aria-label="確認用のリンク">確認用のリンク
    {token ? <>
      <input readOnly aria-label="確認用のアドレス" value={url} onFocus={(e) => e.target.select()} />
      <div className="ad-rows"><button type="button" disabled={busy} onClick={() => copy(url, (text) => { setCopied(true); say(text) })}>{copied ? 'コピーしました' : 'コピー'}</button><button type="button" disabled={busy} onClick={() => setAsk(share)}>止める</button></div>
      {(doc.dirty || unsaved || old) && <><p className="ad-warn">{old ? `カレンダーで、${share.day !== place.day ? '日にち' : '時間か名前'}が変わりました。リンクは、前の${share.day !== place.day ? `${dayName(share.day)}の` : ''}ままです。` : '書きかけの直しは、まだリンクに入っていません。'}</p>
        <button type="button" disabled={busy || doc.busy} onClick={start}>{busy ? '新しくしています' : 'リンクの中身を新しくする'}</button></>}
      <p className="ad-hint">リンクを知っている人は、だれでも見られます。下書き保存や{place ? '更新' : '公開'}をすると、リンクの中身も新しくなります。{place && '会の日が終わると、自動で止まります。'}</p>
    </> : <>
      <button type="button" disabled={busy || doc.busy} onClick={start}>{busy ? '作っています' : 'リンクを作る'}</button>
      <p className="ad-hint">公開する前に、ほかの人に見てもらえます。{place && '見る人は、ログインしなくて大丈夫です。'}いまの内容を下書きに保存して作ります。{place && 'サイトは変わりません。'}</p>
    </>}
    {rest.length > 0 && <div className="ad-links"><b>この会の、ほかの日のリンク</b><ul>{rest.map((s) => <li key={s.token}>{dayName(s.day)}<button type="button" disabled={busy} aria-label={`${dayName(s.day)}のリンクを止める`} onClick={() => setAsk(s)}>止める</button></li>)}</ul></div>}
    {error && <p className="ad-warn" role="alert">{error}{doc.error}</p>}
    {ask && <Dialog title="確認用のリンクを止めますか？" onCancel={() => setAsk(null)}>
      <p>{place && `${dayName(ask.day)}の、`}送ったリンクは、すぐに開けなくなります。書いた{place ? '紹介' : '記事'}は、そのまま残ります。</p>
      <button type="button" className="ad-wide ad-go" onClick={() => { setAsk(null); run(async () => { await stopShare(ask.token); say('リンクを止めました') }) }}>リンクを止める</button>
      <button type="button" className="ad-wide ad-quiet" onClick={() => setAsk(null)}>やめておく</button>
    </Dialog>}
  </div>
}

// 一覧の下に出す、いま使えるリンクの全部。known は、その日の会がいまの一覧にあるか（イベントだけ）
export function SharedLinks({ kind, say, known }) {
  const [shares, setShares] = useState([])
  const [ask, setAsk] = useState(null)
  useEffect(() => watchAllShares(kind, setShares), [kind])
  if (!shares.length) return null
  const nameOf = (s) => `${s.day ? `${dayName(s.day)}　` : ''}${s.title}`
  const stop = async () => { const { token } = ask; setAsk(null); try { await stopShare(token); say('リンクを止めました') } catch (e) { say(messageOf(e)) } }
  return <details className="ad-shared"><summary>共有中のリンク {shares.length}件</summary>
    <p className="ad-hint">公開前の内容を、リンクを知っている人が見られます。見てもらい終わったら、止めてください。</p>
    <ul>{[...shares].sort((a, b) => (a.day || a.date).localeCompare(b.day || b.date)).map((s) => <li key={s.token}><span>{nameOf(s)}{known && !known(s) && <small>この日の予定が、カレンダーにありません</small>}</span>
      <button type="button" aria-label={`${nameOf(s)}のリンクを止める`} onClick={() => setAsk(s)}>止める</button></li>)}</ul>
    {ask && <Dialog title="確認用のリンクを止めますか？" onCancel={() => setAsk(null)}>
      <p><b>{nameOf(ask)}</b></p><p>送ったリンクは、すぐに開けなくなります。書いた内容は、そのまま残ります。</p>
      <button type="button" className="ad-wide ad-go" onClick={stop}>リンクを止める</button>
      <button type="button" className="ad-wide ad-quiet" onClick={() => setAsk(null)}>やめておく</button>
    </Dialog>}
  </details>
}
