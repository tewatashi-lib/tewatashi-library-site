import { useEffect, useId, useRef, useState } from 'react'
import { TONES } from './content'
import Dialog from './Dialog'
import { withPhotos } from './photos'

// サイトの文字を、その場で書きかえる。view は、書いていないあいだの見せ方（縦書きの数字を立てるなど）
export function Inline({ as: Tag = 'span', value, onChange, view, label, ...props }) {
  const ref = useRef(null)
  const show = () => { ref.current.innerHTML = ''; if (value) { if (view) ref.current.innerHTML = view(value); else ref.current.textContent = value } }
  useEffect(() => { if (document.activeElement !== ref.current) show() }, [value])
  const focus = () => requestAnimationFrame(() => {
    const el = ref.current
    if (!el?.firstElementChild) return
    // 数字の飾りを外してから書く。カーソルは、押した場所のままにする
    const selection = window.getSelection()
    let at = el.textContent.length
    if (selection.rangeCount && el.contains(selection.anchorNode)) {
      const range = document.createRange()
      range.setStart(el, 0); range.setEnd(selection.anchorNode, selection.anchorOffset)
      at = range.toString().length
    }
    el.textContent = value
    if (el.firstChild) selection.collapse(el.firstChild, Math.min(at, el.firstChild.length))
  })
  return <Tag ref={ref} {...props} contentEditable="plaintext-only" suppressContentEditableWarning role="textbox" aria-label={label} tabIndex={0} spellCheck={false} data-ph={label}
    onFocus={focus} onBlur={show}
    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur() } }}
    onInput={(e) => { const text = e.currentTarget.textContent.replace(/\n/g, ''); if (!text) e.currentTarget.innerHTML = ''; onChange(text) }} />
}

// 書く画面の、ひとまとまり。何の欄で、どこに出るかを、いつも横（せまい画面では上）に出す。off は、プレビューのとき
export const Zone = ({ name, title, note, off, children }) => <section className={off ? undefined : `ad-zone is-${name}`}>
  {!off && <div className="ad-label"><div><b>{title}</b><span>{note}</span></div></div>}{children}
</section>

// 画面がせまいとき（スマホなど）。右の欄を出さず、道具を下に置く
export function useSmall() {
  const [query] = useState(() => window.matchMedia('(max-width: 999px)'))
  const [small, setSmall] = useState(query.matches)
  useEffect(() => { const on = () => setSmall(query.matches); query.addEventListener('change', on); return () => query.removeEventListener('change', on) }, [query])
  return small
}
const clock = (ms) => new Date(ms).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })
export const STATUS = { live: '公開中', booked: '予約', draft: '下書き' }
export const statusOf = (item) => (!item?.live ? 'draft' : item.showAt > Date.now() ? 'booked' : 'live')
export const Badge = ({ status, label }) => <i className={`ad-badge is-${status}`}>{label || STATUS[status]}</i>

// 切り絵のイラストと色を選ぶ窓。イベントと、記事の表紙で使う。auto は、イベントの「自動」
export function PersonPicker({ title, person, tone, shown, auto, onPick, onClose }) {
  return <Dialog title={title} wide onCancel={onClose}>
    <div className="ad-tones" role="group" aria-label="色">{[...(auto ? [['', '自動']] : []), ...TONES].map(([value, label]) => <button key={value} type="button" className={value && `tone-${value}`} aria-pressed={tone === value} onClick={() => onPick({ tone: value })}>{label}</button>)}</div>
    <div className={`ad-people tone-${shown || tone}`} role="group" aria-label="絵">{auto && <button type="button" aria-pressed={!person} onClick={() => onPick({ person: '' })}>自動</button>}
      {__PEOPLE__.map((name) => <button key={name} type="button" aria-label={name} aria-pressed={person === name} onClick={() => onPick({ person: name })}><img loading="lazy" src={`../assets/images/person-${name}.webp`} alt="" /></button>)}</div>
    <button type="button" className="ad-wide ad-go" onClick={onClose}>決める</button>
  </Dialog>
}

// サイトで見える形。js/post.js で作るので、サイトと同じになる
export function Preview({ blocks }) {
  const [html, setHtml] = useState('')
  useEffect(() => { let on = true; withPhotos(blocks).then((b) => { if (on) setHtml(window.TEWATASHI_POST.blocksHtml(b)) }); return () => { on = false } }, [blocks])
  return <div className="ad-preview" onClickCapture={(e) => { if (e.target.closest('a')) e.preventDefault() }} dangerouslySetInnerHTML={{ __html: html }} />
}

// カレンダーにいま入っている内容。コピーできるように見せる
export const OldText = ({ date, now }) => <div><p><b>{date}の、いまのカレンダー</b></p><textarea className="ad-old" readOnly aria-label={`${date}のカレンダー`} value={[`空き：${now.status || 'あり'}`, now.today && `この日のお知らせ：${now.today}`, now.body && `\n${now.body}`].filter(Boolean).join('\n')} onFocus={(e) => e.target.select()} /></div>

// 押すとどうなるかを、ボタンのすぐ下にいつも出しておく
export function Act({ label, note, className = '', disabled, onClick }) {
  const id = useId()
  return <div className="ad-act"><button type="button" className={className} disabled={disabled} aria-describedby={note ? id : undefined} onClick={onClick}>{label}</button>{note && <p id={id} className="ad-hint">{note}</p>}</div>
}

// 書いているあいだ、いつも下にある帯。保存と公開はここだけに置く。booking は、予約する日時（ミリ秒）
// share は「下書きをリンクで共有」の中身。使えないときは渡さない。publishMore は、公開の確認に足すもの
export function EditBar({ doc, item, onBack, onDone, publishNote, words, extra = [], say, booking = 0, preview, onPreview, onSettings, small, share, publishMore }) {
  const [ask, setAsk] = useState('') // '' | menu | share | publish | unpublish | remove | reset | leave
  const status = statusOf(item), live = status !== 'draft'
  const go = words.go || (booking ? '予約する' : status === 'live' ? '更新する' : '公開する')
  const close = () => setAsk('')
  const finish = async (work, message, more) => { close(); if (await work()) onDone(message, more) }
  const keep = async () => { if (await doc.save('save')) say(words.saved || (live || words.go ? '下書きに保存しました。サイトの内容は、まだ変わりません' : '下書きに保存しました')) }
  // [ボタンの文字, 仕事, 説明]
  const menu = [
    small && ['下書き保存', keep, 'ここに保存するだけです。サイトは変わりません。'],
    small && onSettings && ['プレビュー', onPreview, 'サイトでの見え方を確かめます。'],
    share && ['下書きをリンクで共有', () => setAsk('share'), '公開する前に、ほかの人に見てもらえます。'],
    ...extra,
    doc.dirty && ['書きかけを消して、元に戻す', () => setAsk('reset'), '最後に保存した内容に戻ります。サイトは変わりません。'],
    live && words.stop !== '' && [status === 'booked' ? '予約を取り消す' : words.stop, () => setAsk('unpublish'), `${status === 'live' ? words.stopNote : ''}書いた内容は、下書きとして残ります。`],
    doc.original && !live && words.drop !== '' && [words.drop, () => setAsk('remove'), '元に戻せません。'],
  ].filter(Boolean)
  const back = () => { if (doc.leave()) onBack(); else setAsk('leave') }
  const state = doc.busy ? '保存しています' : doc.dirty && doc.kept ? doc.kept : status === 'booked' ? `${clock(item.showAt)} に公開` : item?.changed ? '直しは、まだ出ていません' : doc.original && !doc.dirty ? '保存済み' : ''
  return <>
    <footer className="ad-bar">
      {preview ? <><p className="ad-state">サイトでの見え方です</p>{share && <button type="button" disabled={doc.busy} onClick={() => setAsk('share')}>リンクで共有</button>}<button type="button" className="ad-go" onClick={onPreview}>編集に戻る</button></> : <>
        <button type="button" className="ad-quiet" aria-label="一覧へもどる" onClick={back}>←<span className="ad-pc"> 一覧</span></button>
        <div className="ad-where"><Badge status={status} label={words.badge} /><p className="ad-state" role="status">{state}</p></div>
        {onSettings && small ? <button type="button" className="ad-quiet" onClick={onSettings}>設定</button> : <button type="button" className={small ? 'ad-quiet' : ''} onClick={onPreview}>プレビュー</button>}
        {!small && <button type="button" disabled={doc.busy} onClick={keep}>下書き保存</button>}
        <button type="button" className="ad-go" disabled={doc.busy} onClick={() => setAsk('publish')}>{go}</button>
        {menu.length > 0 && <button type="button" className="ad-quiet" aria-label="そのほかの操作" disabled={doc.busy} onClick={() => setAsk('menu')}>…</button>}
      </>}
    </footer>
    {doc.error && <div className="ad-error" role="alert"><p>{doc.error}</p><button type="button" className="ad-quiet" onClick={() => doc.setError('')}>とじる</button></div>}
    {ask === 'menu' && <Dialog title="そのほかの操作" onCancel={close}>{menu.map(([label, act, note]) => <Act key={label} label={label} note={note} className="ad-wide" onClick={() => { close(); act() }} />)}<button type="button" className="ad-wide ad-quiet" onClick={close}>とじる</button></Dialog>}
    {ask === 'share' && <Dialog title="下書きをリンクで共有" onCancel={close}>{share}<button type="button" className="ad-wide ad-quiet" onClick={close}>とじる</button></Dialog>}
    {ask === 'publish' && <Dialog title={words.ask || (booking ? '公開を予約しますか？' : status === 'live' ? 'サイトの内容を更新しますか？' : 'サイトに公開しますか？')} onCancel={close}>
      <p>{booking ? `${clock(booking)} になると、サイトに出ます。${status === 'live' ? 'いま出ている記事は、それまで見えなくなります。' : ''}` : words.when || 'すぐに、サイトに出ます。'}{publishNote}</p>
      {publishMore}
      {words.askNote && <p>{words.askNote}</p>}
      <button type="button" className="ad-wide ad-go" onClick={() => finish(() => doc.save('publish'), booking ? `予約しました。${clock(booking)} に出ます` : words.done || `${words.go || status === 'live' ? '更新' : '公開'}しました。サイトを開き直すと出ます`, { reload: words.reload })}>{go}</button>
      <button type="button" className="ad-wide ad-quiet" onClick={close}>まだしない</button>
    </Dialog>}
    {ask === 'unpublish' && <Dialog title={`${status === 'booked' ? '予約を取り消す' : words.stop}？`} onCancel={close}>
      <p>{status === 'live' && words.stopNote}書いた内容は、下書きとして残ります。</p>
      <button type="button" className="ad-wide ad-go" onClick={() => finish(() => doc.save('unpublish'), status === 'booked' ? '予約を取り消しました' : 'サイトに反映しました')}>{status === 'booked' ? '予約を取り消す' : words.stop}</button>
      <button type="button" className="ad-wide ad-quiet" onClick={close}>やめておく</button>
    </Dialog>}
    {ask === 'remove' && <Dialog title={`${words.drop}？`} onCancel={close}>
      <p>「{doc.original.title}」を消します。元に戻せません。</p>
      <button type="button" className="ad-wide ad-danger" onClick={() => finish(doc.remove, '消しました')}>消す</button>
      <button type="button" className="ad-wide ad-quiet" onClick={close}>やめておく</button>
    </Dialog>}
    {ask === 'reset' && <Dialog title="書きかけを消しますか？" onCancel={close}>
      <p>最後に保存したときの内容に戻します。書きかけは、元に戻せません。</p>
      <button type="button" className="ad-wide ad-danger" onClick={() => { close(); doc.reset() }}>書きかけを消す</button>
      <button type="button" className="ad-wide ad-quiet" onClick={close}>やめておく</button>
    </Dialog>}
    {ask === 'leave' && <Dialog title="書きかけを、このブラウザに残せませんでした" onCancel={close}>
      <p>もどると、書いた内容が消えます。先に「下書き保存」を押してください。</p>
      <button type="button" className="ad-wide" onClick={close}>書き続ける</button>
      <button type="button" className="ad-wide ad-danger" onClick={onBack}>消してもどる</button>
    </Dialog>}
    {doc.stale && <Dialog title="別の画面で、先に保存されています" onCancel={onBack}>
      <p>このブラウザに残っている書きかけは、その前のものです。最新の内容を開きます。書きかけの文章が必要なら、先にコピーしてください。</p>
      <textarea className="ad-old" readOnly aria-label="書きかけの文章" value={plainText(doc.stale)} onFocus={(e) => e.target.select()} />
      <button type="button" className="ad-wide ad-go" onClick={doc.dropStale}>書きかけを消して、最新を開く</button>
      <button type="button" className="ad-wide ad-quiet" onClick={onBack}>もどる</button>
    </Dialog>}
  </>
}
function plainText({ form, blocks }) {
  const text = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(text).join('') : v?.text || text(v?.content ?? []))
  const line = (b) => (b.type === 'table' ? (b.content?.rows || []).map((r) => r.cells.map(text).join('：')).join('\n') : text(b.content))
  return [form.title, form.text, ...blocks.map(line), ...Object.values(form.days || {}).flatMap((d) => (d.blocks || []).map(line))].filter(Boolean).join('\n')
}
