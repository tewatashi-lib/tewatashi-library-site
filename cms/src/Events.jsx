import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { allow, prepare } from './calendar'
import { carryItem, messageOf, noteLetter, readVersions, samePlace, saveItem, startShare, stopShare } from './cms'
import { cleanBlocks, editorBlocks, EVENT_MAX, eventDraftOf, eventId, eventStart, leadOf, numberPhotos, parseBody, photoFile, safeUrl, secondsOf, siteBlocks, siteItem } from './content'
import { isSeen, savedOf, seenOf } from './description'
import Dialog from './Dialog'
import { keepLetter } from './LetterDialog'
import { planLetter, span } from './letter'
import MoveDialog from './MoveDialog'
import { Act, Badge, EditBar, OldText, PersonPicker, Preview, useSmall, Zone } from './parts'
import PlaceDialog from './PlaceDialog'
import { minutesOf, noticesOf, placeOfEvent, timeOf } from './plans'
import { forget, letterOfPlan, lower, move, raising, resume, same, setDraft, toDraft } from './stage'
import Share, { SharedLinks, useShares } from './Share'
import useDoc from './useDoc'

const BlockEditor = lazy(() => import('./BlockEditor'))
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
export const itemFor = (items, e, sameName) => items.find((i) => i.names.includes(sameName(e.name))) || items.find((i) => e.base && i.base === e.base)

// 会の状態。サイトに出ていない会は、それを先に知らせる。出ている会は、紹介の下書きや未公開の直しを先に
const stateOf = (e, item) => {
  if (e.notice?.stuck) return 'stuck'
  if (e.state) return e.state === 'draft' ? 'plan' : e.notice.quiet ? 'gone' : 'cancelled'
  return item?.changed ? 'changed' : item && !item.live ? 'draft' : e.post.written ? 'done' : 'todo'
}
const STATES = {
  plan: ['下書き', 'draft'], cancelled: ['中止', 'off'], gone: ['消した会', 'off'], stuck: ['途中で止まりました', 'todo'],
  changed: ['直しが未公開', 'draft'], draft: ['紹介に下書き', 'draft'], done: ['紹介あり', 'live'], todo: ['紹介がまだ', 'todo'],
}
const FILTERS = [['', 'すべて', (s) => s !== 'gone'], ['todo', '紹介がまだ', (s) => s === 'todo'], ['draft', '下書き', (s) => ['plan', 'changed', 'draft'].includes(s)], ['off', '中止', (s) => ['cancelled', 'gone'].includes(s)]]
// 下書きのあいだに、カレンダーのほうで変わったこと
const newsOf = (n) => (n?.moved ? `カレンダーで、${n.moved} に変わりました` : n?.half ? '公開が、途中で止まっています' : n?.lost ? 'カレンダーで見つかりません。消されたか、直されています' : n?.asked ? 'カレンダーで「公開：する」になりました。まだ出していません' : n?.waiting ? 'カレンダーの読みこみを待っています' : n?.past ? '日にちが過ぎています' : '')

// これからのイベントの一覧。サイトの「開館日・イベント」のページを裏で開き、いま出ている内容をそのまま聞く
// fresh は、カレンダーを読みこんだ回数。want は、作ったり直したりしたばかりの会で、一覧に出てきたら開く
// peek は、便りのボタンで開く予定 { key, day, from }。サイトで開くのと同じ窓を、いまの内容で見せる
export function EventHome({ items, live, plans, hidden, onOpen, onCount, refresh, updating, say, fresh, want, onMade, peek, onPeeked }) {
  const frame = useRef(null)
  const [page, setPage] = useState('')
  const [error, setError] = useState('')
  const [events, setEvents] = useState(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [calendar, setCalendar] = useState({})
  const [turn, setTurn] = useState(0) // 変えると、裏のページを読み直す
  const [adding, setAdding] = useState(false)
  const nameKey = useRef((name) => name) // 同じ会かどうかを比べる名前（js/home.js の sameName）
  useEffect(() => {
    const get = (path) => fetch(path, { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : Promise.reject()))
    Promise.all([get('../calendar.html'), get('../js/calendar-data.js')]).then(([html, text]) => { setCalendar(JSON.parse(text.match(/=\s*(\{[\s\S]*\})/)[1])); setPage(html); setTurn(fresh) }).catch(() => setError('「開館日・イベント」のページを読めませんでした。通信を確認して、開き直してください。'))
  }, [fresh])
  // 下書きに戻した会と、中止の会も並べる
  const notices = useMemo(() => noticesOf(plans, calendar, Date.now()), [plans, calendar])
  const data = JSON.stringify({ events: live.map(siteItem), notices }).replace(/</g, '\\u003c')
  const html = useMemo(() => page && page
    .replace('<head>', `<head><base href="${new URL('../', window.location.href).href.replace(/"/g, '%22')}">`)
    .replace(/<script src="js\/live\.js"[^>]*><\/script>/, '') // 内容は、下で直接わたす
    .replace(/<script src="js\/cms-data\.js"[^>]*><\/script>/, () => `<script>window.TEWATASHI_CMS=${data}</script>`), [page, data])
  const read = () => {
    const win = frame.current?.contentWindow, site = win?.TEWATASHI_PAGE
    if (!site) return setError('予定を読めませんでした。開き直してください。')
    nameKey.current = site.sameName
    const eventOf = (x, n) => ({ ...site.eventOf(x, n), sameName: site.sameName, baseOf: site.baseOf })
    const found = [...win.document.querySelectorAll('#event-list .ev-open')].map((b) => eventOf(Number(b.dataset.day), Number(b.dataset.n)))
    // 日にちが過ぎた下書きと、ずっと先の下書き
    const rest = notices.filter((n) => !found.some((e) => e.notice?.id === n.id)).map((n) => site.placeOfNotice(n.id)).filter(Boolean).map(({ x, n }) => eventOf(x, n))
    return setEvents([...found, ...rest.filter((e) => !e.notice.past), ...rest.filter((e) => e.notice.past)])
  }
  const ready = () => { read(); frame.current.contentWindow.TEWATASHI_CALENDAR_LIVE?.then((changed) => changed && read()) }

  const rows = (events || []).map((e) => { const item = itemFor(items, e, e.sameName); return { e, item, state: stateOf(e, item) } })
  const around = { calendar, rows: rows.map(({ e }) => ({ id: e.notice?.id, uid: e.uid, day: e.day, name: e.name, heading: e.heading, minutes: e.minutes, state: e.state, held: e.notice?.held, note: e.calendar.note })) }
  const open = (e, item) => onOpen(e, e.sameName, item, around)
  // 作ったばかりの会を開く。紹介の保存が、まだ届いていなければ待つ
  useEffect(() => {
    if (!want || adding || (want.item && !(items.find((i) => i.id === want.item.id)?.revision >= want.item.revision))) return
    const made = rows.find(({ e }) => e.notice?.id === want.id && e.day === want.day && e.name === want.name && String(e.minutes) === want.minutes && Boolean(e.notice.held) === want.held)
    if (made) open(made.e, made.item)
  }, [want, events, items, adding])
  // 前からある名前なら、その紹介を引きつぐ
  const named = (name, day) => around.rows.filter((r) => nameKey.current(r.name) === nameKey.current(name) && (!day || r.day === day))
  const hintOf = (name, day) => (day && named(name, day).some((r) => r.state !== 'cancelled') ? 'この日には、同じ名前の会が、もうあります。' : named(name).length || items.some((i) => i.names.includes(nameKey.current(name))) ? '前にも使った名前です。その会の紹介を引きつぎます。' : '')
  const add = async (form, agree) => {
    const made = await setDraft(null, { ...form, note: named(form.name).find((r) => r.note)?.note || '' }, agree)
    if (!made) return
    setAdding(false); setSearch(''); setFilter('')
    onMade('下書きを作りました。サイトには出ていません', { reload: made.touched, want: wantOf(made.id, form) })
  }
  const todo = rows.filter((r) => r.state === 'todo').length
  useEffect(() => { onCount(todo) }, [todo])
  const ahead = rows.filter((r) => !r.e.state).length, drafts = rows.filter((r) => r.state === 'plan').length
  const shown = rows.filter((r) => r.e.heading.includes(search.trim()) && FILTERS.find(([key]) => key === filter)[2](r.state))
  const month = (e) => (e.notice?.past ? '日にちが過ぎた下書き' : `${Number(e.day.slice(0, 4))}年${Number(e.day.slice(5, 7))}月`)
  return <>
    {html && <iframe ref={frame} key={turn} className="ad-source" title="予定の読みこみ" aria-hidden="true" tabIndex={-1} srcDoc={html} onLoad={ready} />}
    <main className="ad-work" hidden={hidden}>
      <div className="ad-head"><div><h1>イベント</h1>{events && <p><span className="nb">これから {ahead}件</span><span className="nb">紹介がまだ {todo}件</span>{drafts > 0 && <span className="nb">下書き {drafts}件</span>}</p>}</div>
        <div className="ad-heads">{refresh && <button type="button" disabled={updating} onClick={refresh}>{updating ? '読みこみ中…' : 'カレンダーを読みこむ'}</button>}<button type="button" className="ad-go" disabled={!events} onClick={() => setAdding(true)}>＋ 会を足す</button></div></div>
      <div className="ad-filter"><input type="search" aria-label="会の名前で検索" placeholder="会の名前で検索" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="ad-seg" role="group" aria-label="会の状態">{FILTERS.map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div></div>
      <p className="ad-hint is-lead">新しい会は「＋ 会を足す」で、先に下書きを作れます。<span className="nb">サイトに出ている会は、</span><span className="nb">開くと「日にち・時間・名前を直す」</span><span className="nb">「下書きに戻す」「中止する」を押せます。</span></p>
      {error && <p className="ad-warn" role="alert">{error}</p>}
      {!events && !error && <p role="status">予定を読んでいます。</p>}
      {shown.length > 0 && <ul className="ad-list is-events">
        <li className="ad-row is-head" aria-hidden="true"><span>日にち</span><span>会の名前</span><span>空き</span><span>状態</span></li>
        {shown.map(({ e, item, state }, i) => <Fragment key={`${e.day}-${e.n}`}>
          {(!i || month(shown[i - 1].e) !== month(e)) && <li className="ad-month">{month(e)}</li>}
          <li><button type="button" className="ad-row" onClick={() => open(e, item)}>
            <span className="ad-when">{Number(e.day.slice(5, 7))}/{Number(e.day.slice(8))}<small>{e.date.match(/（(.)）/)?.[1]}</small></span>
            <strong>{e.heading}<small>{e.time}</small>{newsOf(e.notice) && <small className="ad-alert">{newsOf(e.notice)}</small>}</strong>
            <span className="ad-seats">{e.dates[e.day]?.status && <i className="ad-badge is-seats">{e.dates[e.day].status}</i>}</span>
            <Badge status={STATES[state][1]} label={STATES[state][0]} />
          </button></li>
        </Fragment>)}
      </ul>}
      {events && !shown.length && <p className="ad-hint">{rows.length ? 'あてはまるイベントはありません。' : 'これからのイベントはありません。「＋ 会を足す」で作るか、Googleカレンダーに予定を入れると出ます。'}</p>}
      {events && <SharedLinks kind="event" say={say} known={(s) => rows.some(({ e }) => samePlace(s, { key: e.key, day: e.day, title: e.heading }))} />}
    </main>
    {peek && html && <Dialog title="ボタンを押すと、開く窓です" wide onCancel={onPeeked}>
      <iframe className="ad-peek" title="予定の窓" srcDoc={html} onLoad={(e) => { const win = e.currentTarget.contentWindow; win.TEWATASHI_PAGE?.open(peek.from || peek.day, peek.key); win.document.getElementById('event-sheet')?.addEventListener('close', onPeeked) }} />
      <button type="button" className="ad-wide ad-go" onClick={onPeeked}>便りにもどる</button>
    </Dialog>}
    {adding && <PlaceDialog around={around} names={[...new Set(rows.map(({ e }) => e.name))]} hintOf={hintOf} onSave={add} onCancel={() => setAdding(false)} />}
  </>
}

// イベントはカレンダーからもう出ているので、「公開」ではなく「更新」
const WORDS = { go: '更新する', ask: 'サイトの紹介を更新しますか？', stop: '紹介だけを、カレンダーの内容に戻す', stopNote: 'サイトの紹介が、ここで書く前の内容に戻ります。会は、サイトに出たままです。', drop: '紹介の下書きを消す' }
// 「公開：する」の予定は、カレンダーの説明も同じ内容に書きかえる
const BOTH = { ...WORDS, ask: 'サイトとGoogleカレンダーを更新しますか？', askNote: 'Googleの確認画面が出たら、いまログインしているアカウントを選んで、許可してください。', done: '更新しました。サイトとGoogleカレンダーが、同じ内容になりました', stopNote: 'ここで選んだ絵・色・写真が、サイトから消えます。文章は、カレンダーの内容のままです。' }
const ONLY = '絵・色・太字・写真は、サイトにだけ出ます。'
// 下書きの会と、中止の会。公開すると、Googleカレンダーの予定も元に戻る
const stageWords = (stage, reloads) => {
  const soon = reloads ? '1〜2分で、サイトに出ます' : '1時間ほどで、サイトに出ます'
  const same = { when: `Googleカレンダーに入り、${soon}。`, askNote: BOTH.askNote, stop: '', drop: '', saved: '下書きに保存しました。サイトには、まだ出ていません', reload: true }
  return stage === 'draft' ? { ...same, go: '公開する', ask: 'サイトに公開しますか？', done: `公開しました。${soon}` } : { ...same, go: '開催に戻す', ask: '中止をやめて、開催に戻しますか？', done: `開催に戻しました。${soon}` }
}
const dayOf = (date) => date.split('（')[0]
const CANCELLED = ['中止にしました。サイトに「中止になりました」と出ています', '中止にしました。サイトには出ていません']
const LEFT = '（カレンダーで直されていた予定は、そのまま残しました）'
// 作ったり直したりした会を、一覧から見つけるためのもの
const wantOf = (id, form, item) => ({ id, day: form.day, name: form.name, minutes: String([minutesOf(form.from), minutesOf(form.to)]), held: form.held, item })

// サイトから下げる前の確認。kind は 'draft'（下書きに戻す）か 'cancelled'（中止する）
function LowerDialog({ event, kind, dirty, linked, later, onGo, onCancel }) {
  const [all, setAll] = useState(false), [free, setFree] = useState(false), [quiet, setQuiet] = useState(false)
  const draft = kind === 'draft', seats = event.dates[event.day]?.status
  const pick = (label, value, set, names) => <div className="ad-field"><span>{label}</span><div className="ad-seg" role="group" aria-label={label}>{names.map((name, i) => <button key={name} type="button" aria-pressed={value === Boolean(i)} onClick={() => set(Boolean(i))}>{name}</button>)}</div></div>
  const name = draft ? '下書きに戻す' : '中止する'
  return <Dialog title={draft ? '下書きに戻しますか？' : '中止しますか？'} onCancel={onCancel}>
    <p><b>{event.date}　{event.heading}</b></p>
    {event.day === today() && <p className="ad-warn">今日の会です。もう、向かっている人がいるかもしれません。</p>}
    {draft && seats && <p className="ad-warn">「{seats}」の会です。申し込んだ人がいるなら、「中止する」のほうが伝わります。</p>}
    {later.length > 0 && pick('どの日', all, setAll, ['この日だけ', `この日から先の全部（${later.length + 1}日）`])}
    {all && <p className="ad-hint"><b>{[event, ...later].map((o) => dayOf(o.date)).join('、')}</b> が下がります。{later.some((o) => o.uid === event.uid) ? '4か月より先の日と、' : ''}これよりあとにカレンダーへ入れた日は、下がりません。</p>}
    {draft ? pick('場所', free, setFree, ['おさえたまま', '場所もあける']) : pick('サイトでの出し方', quiet, setQuiet, ['「中止」と出す', '何も出さない'])}
    <p className="ad-after">{draft ? `サイトから、すぐに消えます。${free ? '「てわたしを借りる」では、空きになります。' : '「てわたしを借りる」には、名前なしの「予約あり」と出ます。'}内容はここに全部残り、いつでも公開できます。` : `${quiet ? 'サイトから、すぐに消えます。' : 'その日が過ぎるまで、サイトに「中止になりました」と出ます。'}Googleカレンダーの予定は消えて、場所があきます。まちがえても、「開催に戻す」で戻せます。`}{dirty && '書きかけは、下書きに保存します。'}{linked && (draft ? '確認用のリンクは、そのまま見られます。' : '確認用のリンクは止まります。')}</p>
    <p className="ad-hint">まちがえて出したお客さんの名前などは、これだけでは消えません。サイトの記録に残ります。</p>
    <p className="ad-hint">{BOTH.askNote}</p>
    <button type="button" className={`ad-wide ${draft ? 'ad-go' : 'ad-danger'}`} onClick={() => onGo({ state: kind, held: draft && !free, quiet: !draft && quiet }, all)}>{name}</button>
    <button type="button" className="ad-wide ad-quiet" onClick={onCancel}>やめておく</button>
  </Dialog>
}

export function EventEditor({ event, sameName, item, published, lives, news, plans, around, adopt, others, reloads, onAdopt, onBack, onDone, onDirty, say }) {
  const both = event.managed, post = window.TEWATASHI_POST
  const stage = event.state // '' はサイトに出ている会。'draft' は下書き、'cancelled' は中止
  const [plan, setPlan] = useState(() => (event.notice ? plans.find((p) => p.id === event.notice.id) : null))
  const [tried, setTried] = useState(null) // この画面で、日にち・時間・名前を直す途中で止まった仕事 { asked, plans }
  const records = tried ? [...tried.plans, ...plans.filter((p) => !tried.plans.some((t) => t.id === p.id))] : plans
  const half = stage === 'draft' && Boolean(plan) && Boolean(JSON.parse(plan.viewJson).half) // 公開の途中で止まった会
  const made = stage === 'draft' && Boolean(event.notice.made) && !event.notice.asked && !half // 管理画面で作って、まだ一度も出していない会
  // おさえてあると思っている日時。おさえていなければ undefined
  const slotOf = ({ start, end }) => placeOfEvent(start, end), slot = (stage === 'draft' && (event.notice.slot || (plan.held && slotOf(JSON.parse(plan.sourceJson))))) || undefined
  const words = stage ? stageWords(stage, reloads) : both ? BOTH : WORDS
  const [start] = useState(() => {
    const first = startOf()
    // 下書きのあいだに日にちが動いた会は、前の日の「空き」とお知らせを、新しい日に移す
    if (stage && plan && plan.day !== event.day && !first.form.days[event.day]) {
      const { [plan.day]: mine, ...rest } = first.form.days, { seen, ...moved } = mine || eventStart(event, sameName).form.days[event.day] || {}
      first.form.days = { ...(event.others.some((o) => o.day === plan.day) ? first.form.days : rest), ...(Object.keys(moved).length && { [event.day]: moved }) }
    }
    // 開いたときに見ていた、カレンダーの内容。下書きから続けるときは、その下書きを書いたときのもの
    if (both) first.form.seen = { day: event.day, ...(!first.fresh && item?.changed !== false && first.form.days[event.day]?.seen || seenOf(event.calendar)) }
    return first
  })
  function startOf() {
    if (!item) return eventStart(event, sameName)
    const names = [...new Set([...item.names, sameName(event.name)])]
    // カレンダーのほうがあとに直されていたら、いまサイトに出ているその内容から始める
    const days = JSON.parse(item.daysJson), seen = days[event.day]?.seen
    // 下げるときに、カレンダーのほうが新しかったもの。書きかけを残したあとの時刻では、くらべられない
    const newer = stage === 'draft' && plan && JSON.parse(plan.viewJson).ahead && seen && !isSeen({ ...event.calendar, body: event.calendar.note }, seen)
    // 出していない直しがなければ、公開した時刻でくらべる。日にちを動かしたときに、下書きの時刻だけが新しくなるため
    const plain = item.live && !item.changed && secondsOf(published?.publishedAt) <= event.edited
    if (event.first && (newer || plain || secondsOf(item.updatedAt) <= event.edited)) {
      const { note } = seenOf(event.calendar)
      // 文章は前のままで、空きだけが変わったときや、ほかの日を下げて説明を写したときは、まだ出していない下書きの紹介を残す
      const mine = (!item.live || item.changed) && (event.post.own || Object.values(days).some((d) => d.seen?.note === note))
      // サイトに出ていない紹介は、下書きの写真・動画・太字を残して、直された段落だけを取りこむ
      const draft = siteBlocks(parseBody(item.bodyJson)), taken = !mine && !event.post.own && event.calendar.note && draft.length ? window.TEWATASHI_POST.keepMerge(draft, JSON.parse(item.buttonsJson), event.calendar.note) : null
      const post = taken ? { ...event.post, ...taken, written: true } : event.post, now = eventStart({ ...event, post }, sameName)
      return { ...now, post, fresh: true, ...(mine && { blocks: parseBody(item.bodyJson) }), form: { ...now.form, ...(mine && { buttons: JSON.parse(item.buttonsJson) }), names, base: item.base, tone: item.tone, person: item.person, photoSeq: item.photoSeq, days: daysNow(days, now.form.days) } }
    }
    return { form: { title: item.title, names, base: item.base, tone: item.tone, person: item.person, buttons: JSON.parse(item.buttonsJson), days, photoSeq: item.photoSeq }, blocks: parseBody(item.bodyJson) }
  }
  // この日だけの「空き」とお知らせ。カレンダーが直されていない日は、下書きのまま。直された日は、カレンダーのほう（写真は残す）
  function daysNow(mine, now) {
    const out = { ...mine }
    ;[event, ...event.others].filter((e) => e.first).forEach(({ day, calendar: c }) => {
      const d = mine[day]
      if (d?.seen && isSeen({ ...c, body: c.note }, d.seen)) return
      if (now[day]) out[day] = now[day]; else if (d) out[day] = { status: '', blocks: (d.blocks || []).filter((b) => b.type === 'photo') }
    })
    return { ...now, ...out }
  }
  // 確認用のリンクに入れる、この日の内容
  const place = { key: event.key, day: event.day, time: event.time.slice(0, 60), title: event.heading.slice(0, 200), auto: `${event.tone}:${event.person}` }
  // 日にちが動いた会の、前の日のリンク。くり返しの会の、ほかの日（下書きの日も）のリンクとは分ける
  const movedFrom = (s) => Boolean(s.key) && s.key === event.key && s.day !== event.day && !event.others.some((o) => o.key === s.key && o.day === s.day) && !plans.some((p) => p.id !== plan?.id && p.uid === event.uid && p.day === s.day)
  const [firstRevision] = useState(() => item?.revision || 0)
  // 中止した日と、消した日のリンクは止める。止められなくても、ほかの仕事は終わっている
  const stopLinks = async (days, moved) => { try { for (const s of shares.filter((s) => days.some((d) => samePlace(s, d)) || (moved && movedFrom(s)))) await stopShare(s.token); return '' } catch { return '（確認用のリンクは、止められていません）' } }
  const key = item?.base || item?.names[0] || start.form.base || start.form.names[0]
  const doc = useDoc({ name: `event:${item?.id || key}`, item, start, touched: adopt, onDirty, toData: (form, blocks, publish) => eventDraftOf(form, blocks, today(), publish), id: () => eventId(key), before: both || stage ? toCalendar : null, extra: { place, days: [event.day, ...event.others.map((o) => o.day)] } })
  const shares = useShares(doc.original?.id)
  const unsaved = Boolean(start.fresh) && (doc.original?.revision || 0) === firstRevision // カレンダーのほうが新しく、下書きにはまだ入っていない
  const [conflict, setConflict] = useState(null) // ここで見ていた内容と、カレンダーがちがう予定
  const raised = useRef(null) // 開催に戻したときの記録
  const [warnings, setWarnings] = useState(null) // 公開する日の、お休みや時間の重なり
  const force = useRef(new Set()) // わかったうえで進めると決めたもの
  // カレンダーに書く準備。ミューズなどが先に直していたら、上書きせずに見せる
  const live = published && siteItem(published), known = (day, seen) => [seen, ...(live ? [seenOf(savedOf(live, day))] : [])]
  async function toCalendar(form, blocks) {
    const check = same(stage ? plan : null)
    const theDay = form.days[event.day] || {}
    const next = { status: (theDay.status || '').trim(), today: post.oneLine(siteBlocks(cleanBlocks(theDay.blocks))), body: post.writeNote(siteBlocks(numberPhotos(cleanBlocks(blocks), form.photoSeq).blocks), form.buttons.map((b) => ({ label: b.label.trim(), url: safeUrl(b.url) }))) }
    // 前からの書き方の予定は、カレンダーの説明を変えない
    const ready = await prepare({ ...event, known: both ? known(event.day, form.seen) : [], next: both ? next : null }, event.others.filter((o) => both && o.managed).map((o) => ({ ...o, known: known(o.day, seenOf(o.calendar)) })), stage ? { ...plan, slot } : null)
    await check
    if (ready.warnings.length && !force.current.has('warnings')) { setWarnings(ready.warnings); return null }
    if (both && ready.conflicts.length && !force.current.has('conflict')) { setConflict(ready.conflicts); return null }
    const up = stage && raising(plan, both ? { status: next.status, today: next.today, note: next.body || event.calendar.note } : {}, setPlan)
    raised.current = up || null
    // ほかの日の「空き」とお知らせは、カレンダーのいまの内容に合わせる
    const days = { ...form.days }
    ready.live.forEach(({ day, status, today }) => {
      const mine = days[day]?.blocks || []
      days[day] = { status, blocks: post.oneLine(siteBlocks(cleanBlocks(mine))) === today ? mine : [...(today ? [{ type: 'notice', content: [{ type: 'text', text: today, styles: {} }] }] : []), ...mine.filter((b) => b.type === 'photo')] }
    })
    return { form: { ...form, days }, write: () => ready.write(up?.put), after: up?.done }
  }
  const goOn = async (kind) => {
    setConflict(null); setWarnings(null); force.current.add(kind)
    if (await doc.save('publish')) finish(words.done, { reload: words.reload })
  }
  const stopHere = () => { setConflict(null); setWarnings(null); force.current.clear() }
  // ---- サイトから下げる
  const [asking, setAsking] = useState('') // '' | draft | cancelled | forget
  // 「この日から先の全部」は、同じ名前の会だけ。紹介がいっしょでも、名前のちがう会は下げない
  const later = event.others.filter((o) => o.day > event.day && sameName(o.name) === sameName(event.name))
  const [ahead, setAhead] = useState(null) // { how, all, list } 下げる前に見せる、先に直されていたカレンダー
  // くり返しの会の1回だけを動かして、サイトの読みこみが、まだ前の日のまま
  const unread = (t) => Object.entries(around.calendar).some(([day, d]) => day !== t.day && (d.events || []).some((e) => t.uid && e.uid === t.uid && e.series && (e.from || day) === (t.from || t.day)))
  const goDown = (how, all, sure) => doc.run(async () => {
    setAsking(''); setAhead(null)
    const targets = [event, ...(all ? later : [])], rest = event.others.filter((o) => !targets.includes(o))
    if (targets.some(unread)) throw new Error('日にちを動かしたばかりで、サイトの読みこみが、まだ終わっていません。いま下げると、前の日にこの会が残ってしまいます。まだ何も変えていません。1〜2分待ってから、一覧の「カレンダーを読みこむ」を押して、開き直してください。')
    const seen = targets.map((t) => ({ ...t, known: [...known(t.day, seenOf(t.calendar)), ...(t === event && doc.form.seen ? [doc.form.seen] : [])] }))
    const agree = (list) => { if (!sure) setAhead({ how, all, list }); return sure }
    const told = how.state === 'cancelled' ? tell('cancel', targets, { place: how.quiet ? null : { key: event.key, day: event.day } }) : null
    const ids = await lower(seen, rest, how, plans, async () => !doc.dirty || doc.save('save'), agree, told?.planned.record)
    if (!ids) return false
    if (told) told.ids = ids
    // ほかの日が出ていなければ、紹介もサイトから下げる。書いた内容は、下書きに残る
    const clean = rest.length || event.twin || !item?.live || await doc.save('unpublish')
    const links = how.state === 'cancelled' ? await stopLinks(targets.map((t) => ({ key: t.key, day: t.day, title: t.heading || t.name }))) : ''
    await over(`${how.state === 'draft' ? '下書きに戻しました。サイトには出ていません' : how.quiet ? CANCELLED[1] : CANCELLED[0]}${clean ? '' : '（紹介の片づけは、終わっていません）'}${links}`, { reload: true }, told)
    return true
  })
  // ---- てわたし便りで知らせる（letter.js）。会を直す前に文を決めて、うまくいったあとに下書きを作る。直せなかったときは、作らない
  //   kind    'move' | 'cancel' | 'back'。targets は、変わる日。more は { place, now, renamed, days }
  const tell = (kind, targets, { place: to, days, ...more }) => ({
    kind, place: to,
    planned: planLetter({ kind, name: event.heading, days: days || targets.map((t) => ({ day: t.day, minutes: t.minutes })), ...more }, to, letterOfPlan(records, event), news, today()),
    ids: [], // 記録を残した plans の番号。あとから入れる
  })
  // 仕事が終わって、一覧へもどる。便りのことがあれば、下書きを作ってから、窓を出す
  const over = async (message, more, told, warnings = []) => {
    if (!told) return onDone(message, more)
    const { item: saved, told: said, unsaved } = await keepLetter(told.planned)
    if (!told.planned.fresh) return onDone(message + said, more)
    const seats = event.dates[event.day]?.status
    const ids = told.ids.length ? told.ids : plans.filter((p) => p.uid === event.uid && (!p.series || p.day === event.day)).map((p) => p.id)
    return onDone('', { ...more, letter: { ...told, ids, item: saved, unsaved, done: message, warnings: [...warnings, ...(seats ? [`「${seats}」の会です。申し込んだ人には、便りとは別に、直接の連絡もお願いします。`] : []), ...(event.day === today() ? ['今日の会です。便りだけでは、間に合わないかもしれません。申し込んだ人には、直接の連絡もお願いします。'] : [])] } })
  }
  // 公開できたあと。中止のお知らせを出していた会なら、開催することも知らせるかを聞く。中止から下書きにして、公開したときも同じ
  const finish = async (message, more) => {
    const up = raised.current?.now()
    if (!stage || !up) return onDone(message, more)
    const told = tell('back', [event], { place: { key: post.linkKey(up.uid), day: event.day }, days: [{ day: plan.day, minutes: event.minutes }], now: { day: event.day, minutes: event.minutes } }), { fresh, drop, kept } = told.planned
    return fresh || drop || kept ? over(message, more, await noted({ ...told, ids: [plan.id] })) : onDone(message, more)
  }
  const noted = async (told) => { await noteLetter(told.ids, told.planned.record).catch(() => {}); return told }
  // early は、先にしておくGoogleの確認。押した直後でないと、止められる。told は、便りのこと
  const settle = (work, message, reload, early, told) => { const pass = early?.(); pass?.catch(() => {}); return doc.run(async () => { setAsking(''); await pass; if (doc.dirty && !(await doc.save('save'))) return false; const more = await work(); await over(message + (more || ''), { reload }, told && await noted(told())); return true }) }
  // ---- サイトに出ている会の、日にち・時間・名前を直す。サイトとGoogleカレンダーの両方が変わる
  const asked = tried?.asked || (event.notice?.stuck === 'live' ? JSON.parse(plan.viewJson).move : null) // 前に、途中で止まった仕事
  const canMove = !stage && (!event.notice?.stuck || Boolean(asked))
  const mineToo = (name) => sameName(name) === sameName(event.name) || Boolean(doc.original?.names.includes(sameName(name)))
  // 直した先の名前に、もうある紹介。なければ undefined
  const takenBy = (name) => {
    if (mineToo(name)) return undefined
    const target = nextItem(name), shown = lives.find((l) => l.id === target?.id)
    // 下書きや中止の会の紹介は、外に出さない
    const note = around.rows.find((r) => !r.state && r.note && sameName(r.name) === sameName(name))?.note || (shown ? savedOf(siteItem(shown), event.day).note : '')
    return target || note ? { item: target, note, hidden: !shown && !note } : undefined
  }
  const moveHint = (name) => (takenBy(name)?.hidden ? 'この名前には、まだ出していない紹介の下書きがあります。サイトには、いまの文章がそのまま出ます。絵・色・写真は、自動のものになります。'
    : takenBy(name) ? 'この名前には、もう紹介があります。直すと、そちらが出ます。いまの紹介は、前の名前のまま残ります。'
    : `紹介・絵・写真は、そのままついてきます。紹介の文章の中に書いた名前は、変わりません。${doc.original && !published && event.base && event.baseOf(name) !== event.base ? '絵と色は、紹介の下書きを公開するまで、自動で決まったものになります。' : ''}`)
  // いまサイトに出ている文。カレンダーの説明が空のときや、管理画面のほうが新しいときも、直したあとに同じ文が出るようにする
  const shownOf = (t) => {
    // カレンダーのほうが新しい日は、いまのカレンダーの内容。inherit は、説明が空のときに引きついで出ている紹介
    if (t.first) return { inherit: t.calendar.note }
    const d = live?.days[t.day] || event.dates[t.day] || {}
    return { status: ['満席', '残りわずか'].includes(d.status) ? d.status : '', today: post.oneLine(d.blocks || []), body: live ? savedOf(live, t.day).note : event.post.written ? post.writeNote(event.post.blocks, event.post.buttons) : t.calendar.note }
  }
  // js/event-data.js に書いてある、この日だけの「空き」やお知らせがある会
  const onlyHere = !both && Boolean(event.base) && !published && Boolean(event.dates[event.day]?.status || event.dates[event.day]?.blocks?.length)
  const setMove = async (next, { all, timed, left: stale }, agree) => {
    const targets = (asked && asked.days.length > 1 ? [event, ...event.others.filter((o) => asked.days.some((day, i) => day === o.day && asked.uids[i] === o.uid))] : all ? [event, ...later] : [event]).sort((a, b) => a.day.localeCompare(b.day)), rest = event.others.filter((o) => !targets.includes(o))
    const renamed = Boolean(next.name) && sameName(next.name) !== sameName(event.name), taken = renamed ? takenBy(next.name) : undefined, name = renamed && !taken && sameName(next.name)
    const dayFor = (t) => (t === event && next.day) || t.day
    // この日だけの「空き」・お知らせ・写真と、見ていたカレンダーの内容（seen）を、新しい日に写す。ほかの会の紹介（from）へ写すときは、seen はいらない
    const copied = (days, from) => targets.reduce((out, t) => { const { seen, ...d } = (from || days)[t.day] || {}, to = dayFor(t), put = from || !seen ? d : { ...d, seen }; return Object.keys(put).length && !out[to] ? { ...out, [to]: put } : out }, days)
    const fileDay = next.day && next.day !== event.day && onlyHere // js/event-data.js に書いてある、この日だけのお知らせ
    let own = null // 直したあと、この会に出る紹介
    const keep = async () => {
      if (doc.dirty && !(await doc.save('save'))) throw new Error('書きかけを、下書きに保存できませんでした。まだ何も変えていません。もう一度押してください。')
      try {
        const now = doc.latest.current, take = (record) => { doc.take(record, { names: record.names, days: copied(doc.form.days) }); return record }
        if (taken) own = taken.item && await carryItem(taken.item, ({ names, days }, isLive) => ({ names, days: copied(days, isLive ? JSON.parse(published?.daysJson || '{}') : doc.form.days) }))
        else if (now) own = take(await carryItem(now, ({ names, days }) => ({ names: name && !names.includes(name) ? [...names, name] : names, days: copied(days) })))
        else if (name ? event.base && event.baseOf(next.name) !== event.base : fileDay) {
          // js/event-data.js の紹介は、名前と日にちで見つけている。同じ内容を、管理画面の紹介にしておく
          const { form, blocks } = eventStart(event, sameName)
          own = take(await saveItem(eventDraftOf({ ...form, names: name ? [...form.names, name] : form.names, days: copied(form.days) }, blocks, today()), null, 'publish', await eventId(key), 0, { days: [dayFor(event), event.day, ...event.others.map((o) => o.day)] }))
        }
      } catch (e) { throw new Error(`紹介を、新しい日にちや名前につなげられませんでした。まだ何も変えていません。もう一度押してください。（${messageOf(e)}）`) }
      return true
    }
    let told = null
    const letter = (ready) => {
      if (!next.day && !next.time) return undefined
      const [{ now, place: to, key }] = ready, before = letterOfPlan(records, event)
      // 続きのときは、はじめに押したときの日時と名前を使う
      const was = (asked?.day || asked?.time) && before?.kind === 'move' ? before : null
      told = tell('move', targets, { days: was?.days, ...(was && { name: was.name }), renamed: next.name, now: { day: to.day, minutes: to.minutes }, place: { key, day: to.day, from: now.origin && now.origin !== to.day ? now.origin : '' } })
      return told.planned.record
    }
    const done = await move(targets.map((t) => ({ ...t, name: t.name, known: [...known(t.day, seenOf(t.calendar)), ...(t === event && doc.form.seen ? [doc.form.seen] : [])], text: !t.managed || !t.first || renamed ? shownOf(t) : null })), rest, { ...next, ...(taken?.note && { body: taken.note }) }, records, { keep, agree, letter }).catch((e) => { if (e.plans) setTried({ asked: e.asked, plans: e.plans }); throw e })
    if (!done) return
    // ---- ここからは、会はもう直っている。片づけができなくても、先へ進む
    let left = ''
    try {
      // 前の日の分を、下書きから消す。公開中のほうは、サイトの読みこみが終わるまで前の日にも出るので、つぎに公開するときに消える
      // カレンダーのほうが新しいときは、さわらない。下書きのほうがあとに直したように見えて、前の文章にもどってしまう
      if (next.day && next.day !== event.day && own && !taken && !event.twin && !start.fresh) own = await carryItem(own, ({ names, days }, isLive) => { const { [event.day]: old, ...others } = days; return { names, days: isLive ? days : others } })
      if (own || doc.latest.current) for (const [i, t] of targets.entries()) {
        for (const s of shares.filter((s) => samePlace(s, { key: t.key, day: t.day, title: t.heading || t.name }) || (t === event && movedFrom(s)))) await startShare(own || doc.latest.current, { ...s, day: done[i].day, ...(timed && done[i].minutes && { time: span(done[i].minutes) }), ...(next.name && { title: next.name }) }, s.token)
      }
    } catch { left = '（確認用のリンクか、前の日のお知らせは、前のままです）' }
    if (told) told.ids = done.map((d) => d.id)
    await over(`直しました。${reloads ? '1〜2分で、サイトに出ます' : '1時間ほどで、サイトに出ます'}${left}`, { reload: true }, told, stale.length ? [`紹介の文章の中に「${stale.join('」「')}」が残っています。紹介も直してください。`] : [])
  }
  // ---- まだ一度も出していない会の、日にち・時間・名前を直す。名前を変えたら、紹介は新しい名前へ写す。前の名前の紹介（ほかの日で使っている）は、変えない
  const nextItem = (name) => (sameName(name) === sameName(event.name) ? null : others.find((i) => i.names.includes(sameName(name))))
  const nextNote = (name) => around.rows.find((r) => r.note && sameName(r.name) === sameName(name))?.note
  const hintOf = (name) => (sameName(name) === sameName(event.name) ? '' : nextItem(name) || nextNote(name) ? 'この名前には、もう紹介があります。公開すると、そちらが出ます。いまの紹介は、前の名前のまま残ります。' : `いまの紹介も、新しい名前に写します。${event.others.length ? 'ほかの日の会は、変わりません。' : ''}`)
  const setPlace = async (form, agree) => {
    const renamed = sameName(form.name) !== sameName(event.name), target = nextItem(form.name), taken = renamed && (target || nextNote(form.name))
    const now = await setDraft(plan, { ...form, slot, note: (renamed && nextNote(form.name)) || event.calendar.note }, agree)
    if (!now) return
    const here = { ...place, key: window.TEWATASHI_POST.linkKey(now.uid), day: form.day, time: timeOf(form), title: form.name === event.name ? event.heading : form.name }
    const { [event.day]: mine, ...rest } = doc.form.days, seen = doc.form.seen && { ...doc.form.seen, day: form.day }, links = shares.filter((s) => samePlace(s, place) || movedFrom(s))
    const key = sameName(form.name), told = mine && (mine.status || siteBlocks(cleanBlocks(mine.blocks)).length > 0), theDay = mine ? { [form.day]: mine } : {}
    const stays = around.rows.some((r) => r.id !== plan.id && r.day === event.day && sameName(r.name) === sameName(event.name)) // 同じ日に、同じ会がもう1つある
    const store = async (own, blocks, before) => saveItem(eventDraftOf(own, blocks, today(), false), before, 'save', await eventId(key))
    let saved = target || null, left = ''
    try {
      if (taken) {
        if (doc.dirty && !(await doc.save('save'))) throw new Error()
        // 「空き」とお知らせは、この日のものなので、いっしょに移す
        if (target && told) {
          const days = JSON.parse(target.daysJson)
          saved = await store({ title: target.title, names: target.names, base: target.base, tone: target.tone, person: target.person, buttons: JSON.parse(target.buttonsJson), photoSeq: target.photoSeq, days: { ...days, [form.day]: days[form.day] || mine } }, parseBody(target.bodyJson), target)
        } else if (!target && (told || links.length)) {
          const note = window.TEWATASHI_POST.readNote(nextNote(form.name))
          saved = await store({ title: form.name, names: [key], base: '', tone: '', person: '', buttons: note.buttons, days: theDay, seen }, editorBlocks(note.blocks), null)
        }
      } else if (renamed) {
        if (doc.original || doc.dirty || event.post.written) saved = await store({ ...doc.form, title: form.name, names: [key], base: '', days: theDay, seen }, doc.blocks.current, null)
        doc.reset()
      } else if (doc.dirty || links.length || (doc.original && mine && form.day !== event.day)) {
        if (!(await doc.save('save', { patch: { days: form.day === event.day ? doc.form.days : { ...(stays ? doc.form.days : rest), ...(mine && { [form.day]: rest[form.day] || mine }) }, seen }, place: here }))) throw new Error()
        saved = doc.latest.current
      }
      if (saved) for (const s of links) await startShare(saved, here, s.token)
    } catch { left = '（紹介の書きかけか、確認用のリンクは、前のままです）' }
    onDone(`直しました。サイトには出ていません${now.left ? LEFT : ''}${left}`, { reload: now.touched, want: wantOf(now.id, form, !left && saved ? { id: saved.id, revision: saved.revision } : null) })
  }
  // [ボタンの文字, 仕事, 説明, 赤くするか]
  const gone = '元に戻せません。会の紹介は残ります。'
  const left = stage && event.notice.stuck ? [[stage === 'draft' ? '下書きに戻す仕事を、終わらせる' : '中止の仕事を、終わらせる', () => settle(() => resume(plan), stage === 'draft' ? '下書きに戻しました。サイトには出ていません' : CANCELLED[event.notice.quiet ? 1 : 0], false, null, stage === 'cancelled' && (() => ({ ...tell('cancel', [event], { place: event.notice.quiet ? null : { key: event.key, day: event.day } }), ids: [plan.id] }))), stage === 'draft' || event.notice.quiet ? 'カレンダーは、もう書きかえてあります。残りを片づけます。' : 'カレンダーは、もう書きかえてあります。サイトに「中止になりました」と出します。']] : []
  const change = made ? ['日にち・時間・名前を直す', () => setAsking('place'), event.notice.held ? 'おさえてある場所も、いっしょに動きます。' : '場所をおさえることもできます。']
    : canMove && ['日にち・時間・名前を直す', () => setAsking('move'), 'サイトとGoogleカレンダーの両方が、いっしょに変わります。']
  const downs = half ? [['下書きに戻す', () => setAsking('draft'), 'カレンダーに入った予定を、下書きに戻します。内容はこの画面に残ります。']] : stage === 'draft' ? [...left, ...(made ? [change] : []), ['この下書きを消す', () => setAsking('forget'), `この日の予定を、一覧から消します。${gone}`, true]]
    : stage === 'cancelled' ? [...left, ['下書きに戻す', () => settle(() => toDraft(plan), '下書きにしました。サイトには出ていません'), `${event.notice.quiet ? '' : 'サイトの中止の表示が消えます。'}内容はこの画面に残り、場所はあいたままです。`],
      ['この会を一覧から消す', () => setAsking('forget'), `${event.notice.quiet ? '' : 'サイトの中止の表示も消えます。'}${gone}`, true]]
      : asked ? [] : [['下書きに戻す', () => setAsking('draft'), 'サイトからすぐ消えます。内容はこの画面に残り、いつでも公開し直せます。'],
        ['中止する', () => setAsking('cancelled'), 'その日が過ぎるまで、サイトに「中止になりました」と出ます。あとで、開催に戻せます。', true]]
  const standing = event.notice?.stuck || tried ? `前の「${asked ? '日にち・時間・名前を直す' : event.notice.stuck === 'draft' ? '下書きに戻す' : '中止する'}」が、途中で止まっています。${stage ? 'サイトには出ていません。' : asked ? 'もう一度押すと、続きからできます。' : 'もう一度押してください。'}`
    : half ? '公開が、途中で止まっています。サイトには出ていません。もう一度「公開する」を押してください。' : stage === 'draft' ? `サイトには出ていません。${event.notice.lost ? '' : event.notice.held ? '場所はおさえてあります。' : '場所はおさえていません。'}`
      : stage === 'cancelled' ? (event.notice.quiet ? 'サイトには出ていません。場所はあいています。' : 'サイトに「中止になりました」と出ています。場所はあいています。') : ''
  const state = tried ? 'stuck' : stateOf(event, item)
  const changedBy = half ? '' : newsOf(event.notice)
  // ---- カレンダーで消されていた写真・動画・カード。サイトには残してある
  const [lost, setLost] = useState(() => (start.fresh && !doc.kept && start.post.kept) || [])
  const isLost = (b) => lost.some((k) => (k.type === 'image' ? b.type === 'photo' && photoFile(b.props.image) === k.src : k.type === 'video' ? b.type === 'video' && b.props.video === k.id : b.type === 'card' && b.props.url === k.url))
  const unknown = (start.fresh && start.post.unknown) || []
  // ---- 前の内容
  const [versions, setVersions] = useState(null)
  const showVersions = () => doc.run(async () => setVersions(await readVersions(doc.original.id)))
  const takeVersion = (v) => { setVersions(null); setLost([]); doc.load(parseBody(v.bodyJson), { buttons: JSON.parse(v.buttonsJson), tone: v.tone, person: v.person }); say(`前の内容を読みこみました。「${words.go}」を押すと、サイトに出ます`) }
  const { form, update, busy } = doc
  const [picking, setPicking] = useState(false)
  const [button, setButton] = useState(null) // { index, label, url }
  const [choosing, setChoosing] = useState(false)
  const day = form.days[event.day] || {}
  const days = useRef(form.days); days.current = form.days
  const setDay = (patch) => { days.current = { ...days.current, [event.day]: { ...days.current[event.day], ...patch } }; update({ days: days.current }) }
  const editor = (name, props) => <div hidden={Boolean(preview)} className={`ad-write ad-field-${name}`} onFocus={() => setActive(name)} onPointerDown={() => setActive(name)}><Suspense fallback={<p role="status">本文の欄を開いています。</p>}>
    <BlockEditor key={doc.version} editable={!busy} host={active === name ? host : null} small={small} hidden={Boolean(preview) || active !== name} {...props} /></Suspense></div>
  const statuses = [...new Set(['', '残りわずか', '満席', day.status || ''])]
  const tone = form.tone || event.tone, person = form.person || event.person
  const saveButton = (e) => {
    e.preventDefault()
    const next = [...form.buttons]
    next[button.index] = { label: button.label, url: button.url }
    update({ buttons: next }); setButton(null)
  }
  const small = useSmall()
  const [host, setHost] = useState(null)
  const [active, setActive] = useState('all') // 右の道具が、どちらの欄に足すか
  const [preview, setPreview] = useState(null)
  const dayName = `${dayOf(event.date)}だけ`
  const extra = [...(stage && !(stage === 'cancelled' && !event.notice.quiet) ? [] : [['サイトでこの会を開く ↗', () => window.open(`../calendar.html#event-${event.day}-${event.key || event.n + 1}`, '_blank', 'noopener')]]), ...(small ? [...(change && !made ? [change] : []), ...downs] : []), ...(doc.original ? [['前の内容に戻す', showVersions, '前に公開した紹介から選びます。選んだだけでは、サイトは変わりません。']] : []), ...(!doc.original && others.length ? [['ほかの会の紹介を使う', () => setChoosing(true)]] : [])]
  const many = event.others.length > 0
  const other = both ? event.others.filter((o) => o.managed && o.calendar.note && o.calendar.note !== event.calendar.note) : [], differ = other.map((o) => o.date)
  return <>
    <div className="ad-stage"><div className={`sheet tone-${tone}`}>
      <div className="post-cover"><img className="person" src={`../assets/images/person-${person}.webp`} alt="" />{!preview && <button type="button" className="ad-pick" disabled={busy} onClick={() => setPicking(true)}>絵と色を変える</button>}</div>
      <article className="post">
        {(standing || changedBy) && !preview && <div className="ad-stand" role="status"><Badge status={STATES[state][1]} label={STATES[state][0]} /><p>{standing}{changedBy && <b>{changedBy}。{event.notice.asked && '出してよければ、「公開する」を押してください。'}{event.notice.past && (made ? '「日にち・時間・名前を直す」で、新しい日にすると、公開できます。' : event.notice.held ? 'Googleカレンダーで新しい日に動かすと、公開できます。' : 'もう一度開くときは、一覧の「＋ 会を足す」で、同じ名前の会を作ってください。紹介は引きつがれます。')}</b>}</p></div>}
        <Zone name="fixed" title={change ? '日にち・時間・名前' : 'カレンダーから自動'} note={change ? '下のボタンで直せます' : 'ここでは直せません'} off={Boolean(preview)}>
          <p className="post-date">{event.date}　<span className="nb">{event.time}</span></p>
          <h2>{event.heading}</h2>
          <div dangerouslySetInnerHTML={{ __html: event.hall }} />
          {!preview && change && <button type="button" className="ad-add" disabled={busy} onClick={change[1]}>{change[0]}</button>}
          {!preview && change && !made && <p className="ad-hint ad-fix-note">{change[2]}</p>}
          {!preview && !change && <a className="ad-calendar" href="https://calendar.google.com/" target="_blank" rel="noopener">日にち・時間・名前は、Googleカレンダーで直す</a>}
        </Zone>
        {preview ? <Preview blocks={preview.day} /> : <Zone name="day" title={dayName} note="ほかの日には出ません">
          <div className="ad-status"><b>空き</b><div className="ad-seg" role="group" aria-label="この日の空き">{statuses.map((s) => <button key={s} type="button" disabled={busy} aria-pressed={(day.status || '') === s} onClick={() => setDay({ status: s })}>{s || '出さない'}</button>)}</div></div>
          {editor('day', { placeholder: 'この日だけのお知らせを書く（今月のテーマ、持ち物、写真など）', initialContent: day.blocks, onChange: (blocks) => setDay({ blocks: structuredClone(blocks) }) })}
        </Zone>}
        <Zone name="all" title="この会の紹介" note={many ? '毎回おなじ文です。ほかの日にも出ます' : '次に開くときも、同じ文が出ます'} off={Boolean(preview)}>
          {preview && <Preview blocks={preview.all} />}
          {!preview && lost.length > 0 && <div className="ad-lost"><p>カレンダーで、つぎの行が消されています。サイトには、まだ出ています。</p><ul>{lost.map((b) => <li key={window.TEWATASHI_POST.markOf(b)}>{window.TEWATASHI_POST.markOf(b)}</li>)}</ul>
            <div><button type="button" disabled={busy} onClick={() => { doc.load(doc.blocks.current.filter((b) => !isLost(b))); setLost([]) }}>サイトからも消す</button><button type="button" disabled={busy} onClick={() => setLost([])}>残す</button></div></div>}
          {!preview && unknown.length > 0 && <div className="ad-lost"><p>カレンダーの {unknown.join('、')} は、どの写真かわからないので、サイトには出していません。</p></div>}
          {editor('all', { initialContent: doc.initial, onChange: (v) => { doc.blocks.current = v; doc.touch() } })}
          <div className="post-foot">
            {form.buttons.map((b, index) => <button key={index} type="button" className="btn" disabled={busy || Boolean(preview)} onClick={() => setButton({ index, ...b })}>{b.label || '（文字なし）'}</button>)}
            {!preview && form.buttons.length < EVENT_MAX.buttons && <button type="button" className="ad-add" disabled={busy} onClick={() => setButton({ index: form.buttons.length, label: '', url: '' })}>＋ ボタンを足す</button>}
          </div>
        </Zone>
        {many && <><h3>ほかの日</h3><ul className="post-days">{event.others.map((o) => <li key={o.date + o.time}><b>{o.date}</b>　{o.time}</li>)}</ul></>}
      </article>
    </div></div>
    {!small && <aside className="ad-side-right"><section><h2>「{active === 'day' ? dayName : 'この会の紹介'}」に足す</h2><div ref={setHost} /></section>
      <section><h2>{words.go.replace(/する$|す$/, '')}{words.go.endsWith('する') ? 'すると' : 'すと'}</h2><p className="ad-hint">{words.when || 'サイトにすぐ出ます。'}{both && `Googleカレンダーの説明も、同じ文章に変わります。${ONLY}`}</p></section>
      {change && !made && <section className="ad-fix"><h2>この日を直す</h2><div className="ad-downs"><Act label={change[0]} note={change[2]} disabled={busy} onClick={change[1]} /></div></section>}
      {downs.length > 0 && <section><h2>{stage ? 'この会を、どうするか' : 'この日を、サイトから下げる'}</h2><div className="ad-downs">{downs.map(([label, act, note, danger]) => <Act key={label} label={label} note={note} className={danger ? 'ad-danger' : ''} disabled={busy} onClick={act} />)}</div></section>}</aside>}
    <EditBar share={stage !== 'cancelled' && !event.notice?.past && <Share doc={doc} say={say} place={place} unsaved={unsaved} movedFrom={movedFrom} />} doc={doc} item={item} words={{ ...words, badge: STATES[state][0] }} say={say} extra={extra} small={small} preview={Boolean(preview)} onPreview={() => setPreview(preview ? null : { all: siteBlocks(cleanBlocks(doc.blocks.current)), day: siteBlocks(cleanBlocks(day.blocks)) })} onBack={onBack} onDone={finish}
      publishNote={(both ? ONLY : '') + (many ? `本文・絵・ボタンは、この会のほかの日（${event.others.length}日）にも出ます。` : '') + (differ.length ? `${differ.join('、')}は、いまカレンダーに別の紹介が入っていますが、同じ文章に変わります。残したいところは、下からコピーしてください。` : '')}
      publishMore={other.map((o) => <OldText key={o.date + o.time} date={o.date} now={{ ...o.calendar, body: o.calendar.note }} />)} />
    {['draft', 'cancelled'].includes(asking) && <LowerDialog event={event} kind={asking} dirty={doc.dirty} linked={shares.some((s) => samePlace(s, place))} later={later} onGo={goDown} onCancel={() => setAsking('')} />}
    {asking === 'place' && <PlaceDialog event={event} around={around} names={[]} hintOf={hintOf} onSave={setPlace} onCancel={() => setAsking('')} />}
    {asking === 'move' && <MoveDialog event={event} later={later} asked={asked} around={around} text={[post.writeNote(siteBlocks(cleanBlocks(doc.blocks.current))), post.oneLine(siteBlocks(cleanBlocks(day.blocks)))].join('\n')} hintOf={moveHint} loses={onlyHere && Boolean(doc.original)} onSave={setMove} onCancel={() => setAsking('')} />}
    {asking === 'forget' && <Dialog title={stage === 'draft' ? 'この下書きを消しますか？' : 'この会を一覧から消しますか？'} onCancel={() => setAsking('')}>
      <p><b>{event.date}　{event.heading}</b></p>
      <p>{stage === 'draft' ? `この日の予定が、一覧から消えます。元に戻せません。${event.notice.held && !event.notice.past ? 'おさえてある場所も、あきます。' : ''}` : `「中止になりました」の表示と、この日の予定が消えます。元に戻せません。`}会の紹介は残るので、同じ名前の会を入れると、また使えます。</p>
      <button type="button" className="ad-wide ad-danger" onClick={() => { const free = Boolean(slot) && !event.notice.past; settle(async () => { const done = await forget(plan, free); return (done ? '' : LEFT) + await stopLinks([place], true) }, '消しました', free, free ? allow : null) }}>消す</button>
      <button type="button" className="ad-wide ad-quiet" onClick={() => setAsking('')}>やめておく</button>
    </Dialog>}
    {warnings && <Dialog title="このまま進めますか？" onCancel={stopHere}>
      {warnings.map((w) => <p key={w} className="ad-warn">{w}</p>)}
      <p>まだ何も変えていません。わかっていれば、このまま進められます。</p>
      <button type="button" className="ad-wide" onClick={stopHere}>やめておく</button>
      <button type="button" className="ad-wide ad-go" onClick={() => goOn('warnings')}>このまま{words.go}</button>
    </Dialog>}
    {versions && <Dialog title="前の内容に戻す" onCancel={() => setVersions(null)}>
      <p>{versions.length ? 'これまでに公開した紹介です。選ぶと、書く欄に読みこみます。サイトは、まだ変わりません。' : '前の内容は、まだありません。つぎに更新したときから、残ります。'}</p>
      {versions.map((v) => <button key={v.revision} type="button" className="ad-wide ad-version" onClick={() => takeVersion(v)}><b>{v.publishedAt.toDate().toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })} に公開した内容</b><span>{leadOf(siteBlocks(parseBody(v.bodyJson)), 60) || '（文章なし）'}</span></button>)}
      <button type="button" className="ad-wide ad-quiet" onClick={() => setVersions(null)}>とじる</button>
    </Dialog>}
    {conflict && <Dialog title="カレンダーが、先に直されています" onCancel={stopHere}>
      <p>ここを開いたあとに、ミューズかカレンダーで直されたようです。まだ何も変えていません。</p>
      {conflict.map(({ day, date, now }) => <OldText key={day} date={date} now={now} />)}
      <button type="button" className="ad-wide" onClick={stopHere}>もどって、書き直す</button>
      <button type="button" className="ad-wide ad-danger" onClick={() => goOn('conflict')}>ここで書いた内容に変える</button>
    </Dialog>}
    {ahead && <Dialog title="カレンダーが、先に直されています" onCancel={() => setAhead(null)}>
      <p>ここを開いたあとに、ミューズかカレンダーで直されたようです。まだ何も変えていません。進めると、この新しい内容を下書きに残します。</p>
      {ahead.list.map((t) => <OldText key={t.day} date={t.date} now={t.now} />)}
      <button type="button" className="ad-wide" onClick={() => setAhead(null)}>やめておく</button>
      <button type="button" className="ad-wide ad-danger" onClick={() => goDown(ahead.how, ahead.all, true)}>このまま{ahead.how.state === 'draft' ? '下書きに戻す' : '中止する'}</button>
    </Dialog>}
    {picking && <PersonPicker title="絵と色" auto person={form.person} tone={form.tone} shown={tone} onPick={update} onClose={() => setPicking(false)} />}
    {button && <Dialog title="ボタン" onCancel={() => setButton(null)}><form onSubmit={saveButton}>
      <label className="ad-field">ボタンの文字<input value={button.label} maxLength={EVENT_MAX.label} required placeholder="申し込む" onChange={(e) => setButton({ ...button, label: e.target.value })} /></label>
      <label className="ad-field">押すと開くアドレス<input type="url" inputMode="url" required pattern="https://.+" title="https:// から始まるアドレス" placeholder="https://" value={button.url} onChange={(e) => setButton({ ...button, url: e.target.value })} /></label>
      <button className="ad-wide ad-go">決める</button>
      {form.buttons[button.index] && <button type="button" className="ad-wide ad-danger" onClick={() => { update({ buttons: form.buttons.filter((_, i) => i !== button.index) }); setButton(null) }}>このボタンを消す</button>}
      <button type="button" className="ad-wide ad-quiet" onClick={() => setButton(null)}>やめる</button>
    </form></Dialog>}
    {choosing && <Dialog title="どの会の紹介を使いますか？" onCancel={() => setChoosing(false)}>
      <p>{made ? 'えらんだ会の紹介を、この会に写します。元の会は変わりません。' : 'カレンダーの名前を変えたときなど、同じ会の紹介をつなげます。'}</p>
      {others.map((o) => <button key={o.id} type="button" className="ad-wide" onClick={() => { if (!made) return onAdopt(o); setChoosing(false); doc.load(parseBody(o.bodyJson), { buttons: JSON.parse(o.buttonsJson), tone: o.tone, person: o.person, photoSeq: o.photoSeq }); return say('紹介を写しました。元の会は変わりません') }}>{o.title}</button>)}
      <button type="button" className="ad-wide ad-quiet" onClick={() => setChoosing(false)}>やめる</button>
    </Dialog>}
  </>
}
