import { Component, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { login, logout, messageOf, watchAll, watchEditor } from './cms'
import { usingEmulators } from './firebase'
import { EventEditor, EventHome } from './Events'
import LetterDialog from './LetterDialog'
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
    <p>「てわたし便り」と、イベントの紹介を直せます。</p>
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
  const [waiting, setWaiting] = useState('') // 自動の読みこみの知らせ。「投稿しました」などが出ているあいだは、消えるまで待つ
  const [gate, setGate] = useState(null) // 「カレンダーを読みこむ」の鍵。入れていないときは、ボタンを出さない
  const [updating, setUpdating] = useState(false)
  const [todo, setTodo] = useState(0) // 紹介がまだのイベントの数
  const [fresh, setFresh] = useState(0) // 更新したあと、イベントのページを読み直す
  useEffect(() => { readKey().then(setGate, () => {}) }, [])
  // quiet は、カレンダーを書きかえたあとに、自動で動かすとき
  const refresh = async (quiet) => {
    const tell = quiet ? setWaiting : setToast
    setUpdating(true); if (!quiet) setToast('Googleカレンダーを取りに行っています。1〜2分かかります')
    try { await updateNow(gate); setFresh((n) => n + 1); tell(usingEmulators ? '更新しました' : '更新しました。1〜2分で、サイトに出ます') } catch (e) { tell(quiet ? `カレンダーの読みこみが終わりませんでした。1時間ごとの更新で、サイトに出ます。（${e.message}）` : e.message) } finally { setUpdating(false) }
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
  useEffect(() => { if (!toast && waiting) { setToast(waiting); setWaiting('') } }, [toast, waiting])
  // スマホのキーボードが出たとき、下の道具をその上に置く
  useEffect(() => {
    const view = window.visualViewport
    if (!view) return undefined
    const move = () => document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop))}px`)
    view.addEventListener('resize', move); view.addEventListener('scroll', move)
    return () => { view.removeEventListener('resize', move); view.removeEventListener('scroll', move) }
  }, [])
  const start = (next) => { top.current = window.scrollY; dirty.current = false; setToast(''); setOpen({ key: crypto.randomUUID(), ...next }); window.scrollTo(0, 0) }
  // want は、作ったり直したりしたばかりの会。一覧に出てきたら、そのまま開く
  const [want, setWant] = useState(null)
  const [letter, setLetter] = useState(null) // 会を直したり中止したりしたあとの、便りの窓
  const [peek, setPeek] = useState(null) // 便りのボタンで開く予定
  const back = (message = '', { reload, want: next = null, letter: told = null } = {}) => { if (reload && gate) refresh(true); dirty.current = false; setOpen(null); setLetter(told); setWant(next && { ...next, message }); setToast(message); requestAnimationFrame(() => window.scrollTo(0, top.current)) }

  const of = (kind) => ({ items: data.items.filter((d) => d.kind === kind), live: data.live.filter((d) => d.kind === kind) })
  const common = { onBack: () => back(), onDone: back, reloads: Boolean(gate), onDirty: (v) => { dirty.current = v }, say: setToast }
  let body
  if (!data) body = <main className="ad-login">{error ? <p className="ad-warn" role="alert">{error}</p> : <p role="status">内容を読んでいます。</p>}</main>
  else if (open?.kind === 'news') body = <NewsEditor key={open.key} item={open.item} live={of('news').live} {...common} />
  else if (open?.kind === 'event') {
    const { items } = of('event')
    const item = open.adopt || open.item
    body = <EventEditor key={open.key} event={open.event} sameName={open.sameName} item={item} published={of('event').live.find((d) => d.id === item?.id)} lives={of('event').live} news={of('news').items} plans={data.plans} around={open.around} adopt={Boolean(open.adopt)} others={items} onAdopt={(adopt) => start({ ...open, key: crypto.randomUUID(), adopt })} {...common} />
  }
  return <>
    {!open && <aside className="ad-side">
      <img src="../assets/images/logo-wide.png" width="640" height="145" alt="北習志野てわたし図書館" />
      <nav aria-label="直すところ">{[['news', 'てわたし便り'], ['event', 'イベント']].map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} aria-label={label} onClick={() => { setTab(key); setToast(''); window.scrollTo(0, 0) }}>{label}{key === 'event' && todo > 0 && <em title="紹介がまだのイベント">{todo}</em>}</button>)}</nav>
      <div>{usingEmulators && <p>手元で試しています</p>}<a href="../index.html" target="_blank" rel="noopener">サイトを見る</a><button type="button" onClick={() => logout()}>ログアウト</button></div>
    </aside>}
    {body}
    {data && <div hidden={Boolean(open) || tab !== 'news'}><NewsHome {...of('news')} say={setToast} onOpen={(item) => start({ kind: 'news', item })} /></div>}
    {data && <EventHome fresh={fresh} want={want} peek={peek} onPeeked={() => setPeek(null)} onMade={back} {...of('event')} plans={data.plans} say={setToast} hidden={Boolean(open) || tab !== 'event'} onCount={setTodo} refresh={gate && (() => refresh(false))} updating={updating} onOpen={(event, sameName, item, around) => { start({ kind: 'event', event, sameName, item: item || null, around }); if (want) { setWant(null); setToast(want.message) } }} />}
    {letter && !open && <LetterDialog {...letter} onPeek={setPeek} onEdit={(item) => { setLetter(null); setTab('news'); start({ kind: 'news', item }) }} onClose={(message) => { setLetter(null); setToast(message) }} />}
    {toast && <p className="ad-toast" role="status" onClick={() => setToast('')}>{toast}</p>}
  </>
}
createRoot(document.getElementById('root')).render(<Guard><App /></Guard>)
