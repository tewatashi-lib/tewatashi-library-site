import { Component, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { login, logout, messageOf, watchAll, watchEditor } from './cms'
import { usingEmulators } from './firebase'
import { EventEditor, EventHome, itemFor } from './Events'
import { NewsEditor, NewsHome } from './News'
import { readKey, updateNow } from './update'
import './admin.css'

class Guard extends Component {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  render() {
    return this.state.broken
      ? <main className="ad-login"><p className="ad-warn" role="alert">画面が止まりました。書きかけは、このブラウザに残っています。</p><button type="button" className="ad-go" onClick={() => window.location.reload()}>開き直す</button></main>
      : this.props.children
  }
}
function App() {
  const [auth, setAuth] = useState({ ready: false, user: null, error: '' })
  const [error, setError] = useState('')
  useEffect(() => watchEditor(setAuth), [])
  const enter = async () => { setError(''); setAuth((a) => ({ ...a, error: '' })); try { await login() } catch (e) { setError(messageOf(e)) } }
  if (!auth.ready) return <main className="ad-login"><p role="status">ログインを確かめています。</p></main>
  if (auth.user) return <Site key={auth.user.uid} />
  return <main className="ad-login">
    <img src="../assets/images/logo-wide.png" width="640" height="145" alt="北習志野てわたし図書館" />
    <p>「最近のてわたし」と、イベントの紹介を直せます。</p>
    <button type="button" className="ad-go" onClick={enter}>Googleでログイン</button>
    {(error || auth.error) && <p className="ad-warn" role="alert">{error || auth.error}</p>}
  </main>
}
function Site() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('news')
  const [open, setOpen] = useState(null) // { key, kind, item, event, sameName, adopt }
  const [toast, setToast] = useState('')
  const [gate, setGate] = useState(null) // 「いますぐ更新」の鍵。入れていないときは、ボタンを出さない
  const [updating, setUpdating] = useState(false)
  const [fresh, setFresh] = useState(0) // 更新したあと、イベントのページを読み直す
  useEffect(() => { readKey().then(setGate, () => {}) }, [])
  const refresh = async () => {
    setUpdating(true); setToast('Googleカレンダーを取りに行っています。1〜2分かかります')
    try { await updateNow(gate); setFresh((n) => n + 1); setToast(usingEmulators ? '更新しました' : '更新しました。1〜2分で、サイトに出ます') } catch (e) { setToast(e.message) } finally { setUpdating(false) }
  }
  const dirty = useRef(false)
  const top = useRef(0)
  useEffect(() => watchAll(setData, (e) => setError(messageOf(e))), [])
  useEffect(() => {
    const guard = (e) => { if (dirty.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [])
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 5000); return () => clearTimeout(t) }, [toast])
  // スマホのキーボードが出たとき、下の道具をその上に置く
  useEffect(() => {
    const view = window.visualViewport
    if (!view) return undefined
    const move = () => document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop))}px`)
    view.addEventListener('resize', move); view.addEventListener('scroll', move)
    return () => { view.removeEventListener('resize', move); view.removeEventListener('scroll', move) }
  }, [])
  const start = (next) => { top.current = window.scrollY; dirty.current = false; setToast(''); setOpen({ key: crypto.randomUUID(), ...next }); window.scrollTo(0, 0) }
  const back = (message = '') => { dirty.current = false; setOpen(null); setToast(message); requestAnimationFrame(() => window.scrollTo(0, top.current)) }

  const of = (kind) => ({ items: data.items.filter((d) => d.kind === kind), live: data.live.filter((d) => d.kind === kind) })
  const common = { onBack: () => back(), onDone: back, onDirty: (v) => { dirty.current = v }, say: setToast }
  let body
  if (!data) body = <main className="ad-login">{error ? <p className="ad-warn" role="alert">{error}</p> : <p role="status">内容を読んでいます。</p>}</main>
  else if (open?.kind === 'news') body = <NewsEditor key={open.key} item={open.item} live={of('news').live} {...common} />
  else if (open?.kind === 'event') {
    const { items } = of('event')
    const item = open.adopt || open.item
    body = <EventEditor key={open.key} event={open.event} sameName={open.sameName} item={item} published={of('event').live.find((d) => d.id === item?.id)} adopt={Boolean(open.adopt)} others={items} onAdopt={(adopt) => start({ ...open, key: crypto.randomUUID(), adopt })} {...common} />
  }
  return <>
    {!open && <aside className="ad-side">
      <img src="../assets/images/logo-wide.png" width="640" height="145" alt="北習志野てわたし図書館" />
      <nav aria-label="直すところ">{[['news', '最近のてわたし'], ['event', 'イベント']].map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => { setTab(key); setToast('') }}>{label}</button>)}
        {gate && <><button type="button" className="ad-now" disabled={updating} onClick={refresh}>{updating ? '更新中…' : 'いますぐ更新'}</button><p className="ad-hint">Googleカレンダーの予定を、1時間待たずに取りこみます。ここで書いた内容は、押さなくてもすぐ出ます。</p></>}</nav>
      <div>{usingEmulators && <p>手元で試しています</p>}<a href="../index.html" target="_blank" rel="noopener">サイトを見る</a><button type="button" onClick={() => logout()}>ログアウト</button></div>
    </aside>}
    {body}
    {/* イベントのページは、書いているあいだも残しておく。もどったときに、同じ場所から続けられる */}
    {data && <div hidden={Boolean(open) || tab !== 'news'}><NewsHome {...of('news')} say={setToast} onOpen={(item) => start({ kind: 'news', item })} /></div>}
    {data && tab === 'event' && <div className={open ? 'ad-away' : ''}><EventHome key={fresh} {...of('event')} say={setToast} onOpen={(event, sameName) => start({ kind: 'event', event, sameName, item: itemFor(of('event').items, event, sameName) || null })} /></div>}
    {toast && <p className="ad-toast" role="status" onClick={() => setToast('')}>{toast}</p>}
  </>
}
createRoot(document.getElementById('root')).render(<Guard><App /></Guard>)
