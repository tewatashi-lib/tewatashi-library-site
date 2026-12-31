import { useEffect, useState } from 'react'
import { messageOf, startShare, stopShare, watchShare } from './cms'
import Dialog from './Dialog'

export async function copy(text, say) {
  try { await navigator.clipboard.writeText(text); say('リンクをコピーしました') } catch { window.prompt('このリンクをコピーしてください', text) }
}

// 公開前の記事を、ほかの人に見てもらうためのリンク。リンクを知っている人だけが見られる
export default function Share({ doc, say }) {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ask, setAsk] = useState(false)
  const id = doc.original?.id
  useEffect(() => { if (!id) return undefined; return watchShare(id, setToken) }, [id])
  const url = token && new URL(`../news.html?preview=${token}`, window.location.href).href
  const run = async (work) => { setBusy(true); setError(''); try { await work() } catch (e) { setError(messageOf(e)) } finally { setBusy(false) } }
  const start = () => run(async () => {
    if ((doc.dirty || !doc.original) && !(await doc.save('save'))) return
    await startShare(doc.latest.current)
    say('確認用のリンクを作りました')
  })
  return <div className="ad-field ad-share" role="group" aria-label="確認用のリンク">確認用のリンク
    {token ? <>
      <input readOnly aria-label="確認用のアドレス" value={url} onFocus={(e) => e.target.select()} />
      <div className="ad-rows"><button type="button" disabled={busy} onClick={() => copy(url, say)}>コピー</button><button type="button" disabled={busy} onClick={() => setAsk(true)}>止める</button></div>
      <p className="ad-hint">リンクを知っている人は、だれでも見られます。下書き保存や公開をすると、リンクの中身も新しくなります。</p>
    </> : <>
      <button type="button" disabled={busy || doc.busy} onClick={start}>{busy ? '作っています' : 'リンクを作る'}</button>
      <p className="ad-hint">公開する前に、ほかの人に見てもらえます。いまの内容を下書きに保存して作ります。</p>
    </>}
    {error && <p className="ad-warn" role="alert">{error}</p>}
    {ask && <Dialog title="確認用のリンクを止めますか？" onCancel={() => setAsk(false)}>
      <p>送ったリンクは、すぐに開けなくなります。書いた記事は、そのまま残ります。</p>
      <button type="button" className="ad-wide ad-go" onClick={() => { setAsk(false); run(async () => { await stopShare(token); say('リンクを止めました') }) }}>リンクを止める</button>
      <button type="button" className="ad-wide ad-quiet" onClick={() => setAsk(false)}>やめておく</button>
    </Dialog>}
  </div>
}
