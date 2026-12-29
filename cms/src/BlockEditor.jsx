import { useEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { BlockNoteSchema, createHeadingBlockSpec, defaultBlockSpecs, defaultStyleSpecs } from '@blocknote/core'
import { ja } from '@blocknote/core/locales'
import { BlockNoteView } from '@blocknote/mantine'
import { createReactBlockSpec, DragHandleMenu, FormattingToolbarController, RemoveBlockItem, SideMenu, SideMenuController, SuggestionMenuController, useCreateBlockNote, useEditorState } from '@blocknote/react'
import { messageOf } from './cms'
import { safeUrl } from './content'
import Dialog from './Dialog'
import { addPhoto, usePhoto } from './photos'
import '@blocknote/mantine/style.css'

// サイトで表示できる7種類だけ：文章・小見出し・リスト・写真・表・囲み・リンクカード
const notice = createReactBlockSpec({ type: 'notice', propSchema: {}, content: 'inline' }, {
  render: ({ contentRef }) => <p className="post-note" ref={contentRef} />,
})
function PhotoBlock({ block, editor }) {
  const { image, caption, w, h } = block.props
  const url = usePhoto(image)
  return <figure className="ad-photo" contentEditable={false}>
    {url ? <img src={url} alt={caption} /> : <span className="ad-photo-wait" style={{ aspectRatio: w && h ? `${w} / ${h}` : '3 / 2' }} />}
    <input aria-label="写真の説明" placeholder="写真の説明（なくても大丈夫です）" maxLength={200} disabled={!editor.isEditable} defaultValue={caption}
      onKeyDown={(e) => e.stopPropagation()} onChange={(e) => editor.updateBlock(block.id, { props: { caption: e.target.value } })} />
  </figure>
}
const photo = createReactBlockSpec({ type: 'photo', propSchema: { image: { default: '' }, caption: { default: '' }, w: { default: 0 }, h: { default: 0 } }, content: 'none' }, { render: PhotoBlock })
const editCard = new WeakMap() // エディタごとの、リンクカードの窓
const card = createReactBlockSpec({ type: 'card', propSchema: { url: { default: '' }, title: { default: '' } }, content: 'none' }, {
  render: ({ block, editor }) => {
    const { url, title } = block.props
    let host = ''
    try { host = new URL(url).hostname } catch { /* まだ入っていない */ }
    return <div className="post-card ad-card" contentEditable={false}><b>{title || host}</b><small>{host}</small><button type="button" onClick={() => editCard.get(editor)?.(block)}>直す</button></div>
  },
})
const schema = BlockNoteSchema.create({
  blockSpecs: {
    paragraph: defaultBlockSpecs.paragraph,
    heading: createHeadingBlockSpec({ levels: [2, 3], defaultLevel: 3, allowToggleHeadings: false }),
    bulletListItem: defaultBlockSpecs.bulletListItem,
    table: defaultBlockSpecs.table,
    notice: notice(),
    photo: photo(),
    card: card(),
  },
  styleSpecs: { bold: defaultStyleSpecs.bold },
})
const dictionary = { ...ja, placeholders: { ...ja.placeholders, default: 'ここに続きを書く', emptyDocument: 'ここに本文を書く', heading: '小見出し', bulletListItem: 'リスト' } }
const emptyRow = () => ({ cells: [[], []] })
const icon = (d) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const KINDS = [
  ['paragraph', '文章', 'M4 6h16M4 11h16M4 16h10'],
  ['big', '大見出し', 'M5 5v14M15 5v14M5 12h10M19 9v10'],
  ['heading', '小見出し', 'M6 5v14M18 5v14M6 12h12'],
  ['bulletListItem', 'リスト', 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01'],
  ['photo', '写真', 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM21 15l-5-4-8 8M8.5 9.5h.01'],
  ['table', '表', 'M3 5h18v14H3zM3 12h18M10 5v14'],
  ['notice', '囲み', 'M3 6h18v12H3zM7 12h10'],
  ['card', 'リンクカード', 'M3 6h18v12H3zM15 6v12M6 10h6M6 14h4'],
]
const isBlank = (block) => block.type === 'paragraph' && !block.content.length

const DragMenu = () => <DragHandleMenu><RemoveBlockItem>消す</RemoveBlockItem></DragHandleMenu>
const Side = (props) => <SideMenu {...props} dragHandleMenu={DragMenu} />

// host は、「本文に足す」のボタンを出す場所（右の欄）。small のときは、画面の下の帯に出す
export default function BlockEditor({ placeholder, initialContent, onChange, editable, host, small, hidden }) {
  const editor = useCreateBlockNote({ schema, dictionary: placeholder ? { ...dictionary, placeholders: { ...dictionary.placeholders, emptyDocument: placeholder } } : dictionary, initialContent: initialContent?.length ? initialContent : undefined })
  const last = useRef(JSON.stringify(editor.document))
  const picker = useRef(null)
  const target = useRef(null) // 写真とリンクカードを入れる場所
  const [link, setLink] = useState(null) // { text, url, fixed }
  const [cardForm, setCardForm] = useState(null) // { id, title, url }
  const [adding, setAdding] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const now = useEditorState({ editor, selector: ({ editor: e }) => ({ type: e.getTextCursorPosition().block.type, big: e.getTextCursorPosition().block.props.level === 2, bold: Boolean(e.getActiveStyles().bold) }) })
  useEffect(() => { editCard.set(editor, (block) => setCardForm({ id: block.id, title: block.props.title, url: block.props.url })) }, [editor])

  // いまの行の下に足す。いまの行が空なら、そこを使う。書いてある文章は変えない
  const place = (block, at) => {
    const here = editor.getBlock(at) || editor.document.at(-1)
    if (isBlank(here) && block.type !== 'table' && block.type !== 'photo' && block.type !== 'card') return editor.updateBlock(here, block)
    const [added] = editor.insertBlocks([block], here, 'after')
    if (isBlank(here)) editor.removeBlocks([here])
    return added
  }
  // 写真・表・カードの下にも、続きを書けるようにする
  const roomAfter = (block) => { if (editor.document.at(-1).id === block.id) editor.insertBlocks([{ type: 'paragraph' }], block, 'after') }
  // つぎに足すものが、いま入れた写真やカードの下に来るようにする
  const goAfter = (block) => {
    roomAfter(block)
    const next = editor.getNextBlock(block)
    editor.setTextCursorPosition(next && isBlank(next) ? next : block)
  }
  const add = (kind) => {
    flushSync(() => setAdding(false)) // 窓が開いたままだと、本文にカーソルを戻せない
    const at = editor.getTextCursorPosition().block.id
    target.current = at
    if (kind === 'photo') return picker.current.click()
    if (kind === 'card') return setCardForm({ title: '', url: '' })
    editor.focus()
    const added = place(kind === 'table' ? { type: 'table', content: { type: 'tableContent', rows: [emptyRow(), emptyRow()] } } : kind === 'heading' || kind === 'big' ? { type: 'heading', props: { level: kind === 'big' ? 2 : 3 } } : { type: kind }, at)
    if (kind === 'table') roomAfter(added)
    editor.setTextCursorPosition(added, 'start')
    requestAnimationFrame(() => editor.domElement?.querySelector(`[data-id="${added.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }
  const upload = async (e) => {
    const files = [...e.target.files]
    e.target.value = ''
    setUploading(true); setError('')
    try {
      for (const file of files) {
        const added = place({ type: 'photo', props: await addPhoto(file) }, target.current)
        target.current = added.id; goAfter(added)
      }
    } catch (err) { setError(messageOf(err)) } finally { setUploading(false) }
  }
  const saveCard = (e) => {
    e.preventDefault()
    const url = safeUrl(cardForm.url)
    if (!url) return setCardForm({ ...cardForm, error: 'https:// から始まるアドレスを入れてください。' })
    const props = { url, title: cardForm.title.trim() }
    if (cardForm.id) editor.updateBlock(cardForm.id, { props })
    else goAfter(place({ type: 'card', props }, target.current))
    setCardForm(null)
  }
  const openLink = () => { const text = editor.getSelectedText(); setLink({ text, url: editor.getSelectedLinkUrl() || '', fixed: Boolean(text) }) }
  const addLink = (e) => {
    e.preventDefault()
    const url = safeUrl(link.url)
    if (!url) return setLink({ ...link, error: 'https:// から始まるアドレスを入れてください。' })
    flushSync(() => setLink(null)); editor.focus()
    if (link.fixed) editor.createLink(url)
    else editor.insertInlineContent([{ type: 'link', href: url, content: link.text.trim() || url }, ' '])
  }
  const act = (run) => ({
    type: 'button', disabled: !editable,
    onPointerDown: (e) => e.preventDefault(), // 書いている場所を見失わないようにする
    onClick: () => { editor.focus(); run(editor.getTextCursorPosition().block) },
  })
  const setRows = (block, rows) => editor.updateBlock(block, { type: 'table', content: { type: 'tableContent', rows } })
  const rowButtons = now.type === 'table' && <>
    <button {...act((b) => setRows(b, [...b.content.rows, emptyRow()]))}>行を足す</button>
    <button {...act((b) => b.content.rows.length > 1 && setRows(b, b.content.rows.slice(0, -1)))}>最後の行を消す</button>
  </>
  const remove = (block) => { if (editor.document.length === 1) editor.updateBlock(block, { type: 'paragraph', content: [] }); else editor.removeBlocks([block]) }
  const tiles = <div className="ad-tiles">{KINDS.map(([kind, label, d]) => <button key={kind} type="button" disabled={!editable || uploading} onPointerDown={(e) => e.preventDefault()} onClick={() => add(kind)}>{icon(d)}{kind === 'photo' && uploading ? '入れています' : label}</button>)}</div>
  const Pop = () => <div className="ad-pop" role="toolbar" aria-label="選んだ文字">
    <button {...act(() => editor.toggleStyles({ bold: true }))} aria-pressed={now.bold}>太字</button>
    <button {...act(openLink)}>リンク</button>
    {['paragraph', 'heading'].includes(now.type) && [[2, '大見出し'], [3, '小見出し']].map(([level, label]) => {
      const on = now.type === 'heading' && now.big === (level === 2)
      return <button key={level} {...act((b) => editor.updateBlock(b, on ? { type: 'paragraph' } : { type: 'heading', props: { level } }))} aria-pressed={on}>{label}</button>
    })}
  </div>
  // 道具の部品が毎回作り直されて消えないように、中身だけを入れかえる
  const pop = useRef(null); pop.current = Pop
  const [Toolbar] = useState(() => () => pop.current())

  return <>
    {host && !small && createPortal(<>{tiles}{rowButtons ? <div className="ad-rows">{rowButtons}</div> : <p className="ad-hint">いま書いている行の下に入ります。文字を選ぶと、太字とリンクのボタンが出ます。</p>}</>, host)}
    {error && <p className="ad-warn" role="alert">{error}</p>}
    <BlockNoteView editor={editor} theme="light" editable={editable} formattingToolbar={false} slashMenu={false} sideMenu={false} tableHandles={false} onChange={() => {
      // 保存中に編集を止めたときも呼ばれるので、中身が変わったときだけ知らせる
      const next = JSON.stringify(editor.document)
      if (next === last.current) return
      last.current = next
      onChange(editor.document)
    }}>
      {!small && <><SideMenuController sideMenu={Side} /><FormattingToolbarController formattingToolbar={Toolbar} /></>}
      <SuggestionMenuController triggerCharacter="/" getItems={async (query) => KINDS.filter(([, label]) => label.includes(query)).map(([kind, label, d]) => ({ title: label, icon: icon(d), onItemClick: () => add(kind) }))} />
    </BlockNoteView>
    <input ref={picker} type="file" accept="image/*" multiple hidden aria-label="写真を選ぶ" onChange={upload} />
    {small && !hidden && <div className="ad-tools" role="toolbar" aria-label="本文の道具">
      <button type="button" className="is-main" disabled={!editable || uploading} onPointerDown={(e) => e.preventDefault()} onClick={() => setAdding(true)}>{uploading ? '写真を入れています' : '＋ 足す'}</button>
      {rowButtons}
      <button {...act(() => editor.toggleStyles({ bold: true }))} aria-pressed={now.bold}>太字</button>
      <button {...act(openLink)}>リンク</button>
      <i />
      <button {...act(() => editor.moveBlocksUp())} aria-label="このまとまりを上へ">↑</button>
      <button {...act(() => editor.moveBlocksDown())} aria-label="このまとまりを下へ">↓</button>
      <button {...act(remove)} aria-label="このまとまりを消す">消す</button>
    </div>}
    {adding && <Dialog title="本文に足す" onCancel={() => setAdding(false)}>{tiles}<button type="button" className="ad-wide ad-quiet" onClick={() => setAdding(false)}>やめる</button></Dialog>}
    {link && <Dialog title="リンクを付ける" onCancel={() => setLink(null)}><form onSubmit={addLink}>
      {link.fixed ? <p>「{link.text}」を押すと開くページです。</p> : <label className="ad-field">押す文字<input value={link.text} onChange={(e) => setLink({ ...link, text: e.target.value })} /></label>}
      <label className="ad-field">アドレス<input type="url" inputMode="url" placeholder="https://" autoFocus value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value, error: '' })} /></label>
      {link.error && <p className="ad-warn" role="alert">{link.error}</p>}
      <button className="ad-wide ad-go">リンクを付ける</button><button type="button" className="ad-wide ad-quiet" onClick={() => setLink(null)}>やめる</button>
    </form></Dialog>}
    {cardForm && <Dialog title="リンクカード" onCancel={() => setCardForm(null)}><form onSubmit={saveCard}>
      <label className="ad-field">ページの名前<input value={cardForm.title} maxLength={200} onChange={(e) => setCardForm({ ...cardForm, title: e.target.value })} /></label>
      <label className="ad-field">アドレス<input type="url" inputMode="url" placeholder="https://" value={cardForm.url} onChange={(e) => setCardForm({ ...cardForm, url: e.target.value, error: '' })} /></label>
      {cardForm.error && <p className="ad-warn" role="alert">{cardForm.error}</p>}
      <button className="ad-wide ad-go">決める</button><button type="button" className="ad-wide ad-quiet" onClick={() => setCardForm(null)}>やめる</button>
    </form></Dialog>}
  </>
}
