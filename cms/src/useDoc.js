import { useEffect, useRef, useState } from 'react'
import { autosaveKey, readAutosave, removeAutosave, writeAutosave } from './autosave'
import { checkLatest, deleteItem, messageOf, saveItem } from './cms'

// 1件を書いているあいだの、入力・書きかけ・保存。ニュースとイベントで同じものを使う
//   start    { form, blocks }  はじめの内容（保存した下書きか、いまサイトに出ている内容）
//   toData   (form, blocks, publish) => 保存する形
//   before   公開の前にする仕事（カレンダーに書く）。{ form, write, after } を返す。null なら、公開をやめる。after は、公開のあとにする仕事
//   extra    イベントで、{ place, days }。place は、いま開いている日の内容（確認用のリンクの中身）。days は、サイトに出ている日の一覧
export default function useDoc({ name, item, start, toData, id, showAt, before, touched, onDirty, extra }) {
  const key = autosaveKey(name)
  const [stored] = useState(() => readAutosave(key))
  // 書いたあとに、別の画面で保存されていたら、書きかけは使わない（上書きになるため）
  const [stale, setStale] = useState(() => Boolean(stored && stored.revision !== (item?.revision || 0)))
  const [restored] = useState(() => (stored && !stale ? stored : null))
  const [original, setOriginal] = useState(item)
  const latest = useRef(item) // 最後に保存した内容。保存のすぐあとに使う
  const [form, setForm] = useState(() => ({ ...start.form, ...restored?.form }))
  const [initial, setInitial] = useState(() => restored?.blocks || start.blocks)
  const [version, setVersion] = useState(0) // 変えると、本文の欄を作り直す
  const blocks = useRef(initial)
  const [dirty, setDirty] = useState(Boolean(restored || touched))
  const [edits, setEdits] = useState(0)
  const [kept, setKept] = useState(restored ? '前の書きかけです' : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const keep = () => writeAutosave(key, { form, blocks: blocks.current, revision: original?.revision || 0, savedAt: Date.now() })
  const touch = () => { setDirty(true); setEdits((n) => n + 1) }
  const update = (patch) => { setForm((f) => ({ ...f, ...patch })); touch() }
  useEffect(() => { onDirty(dirty) }, [dirty])
  useEffect(() => {
    if (!dirty || busy || !edits) return undefined
    const write = () => setKept(keep() ? `自動保存 ${new Date().toLocaleTimeString('ja-JP', { hour: 'numeric', minute: '2-digit' })}` : '自動保存できません')
    const timer = setTimeout(write, 600)
    window.addEventListener('pagehide', write)
    return () => { clearTimeout(timer); window.removeEventListener('pagehide', write) }
  }, [dirty, busy, edits, form])

  const deep = useRef(0) // 仕事の中で保存もするとき、全部終わるまで画面を止めておく
  const run = async (work) => {
    if (!deep.current++) { setBusy(true); setError('') }
    try { return (await work()) !== false } catch (e) { setError(messageOf(e)); return false } finally { if (!--deep.current) setBusy(false) }
  }
  return {
    form, update, blocks, initial, version, original, latest, dirty, busy, error, setError, kept, touch,
    stale: stale ? stored : null,
    dropStale: () => { removeAutosave(key); setStale(false) },
    // patch は、いっしょに変える入力。more は、extra のかわりに使うもの
    save: (action, { patch, ...more } = {}) => run(async () => {
      const publish = action === 'publish'
      let data = toData({ ...form, ...patch }, blocks.current, publish), wrote = false
      const plan = publish && before ? await before(form, blocks.current) : undefined
      if (plan === null) return false
      const newId = id && await id(form)
      if (plan) {
        data = toData(plan.form, blocks.current, true)
        await checkLatest(latest.current, newId)
        await plan.write(); wrote = true
      }
      const record = await saveItem(data, latest.current, action, newId, publish && showAt ? showAt(form) : 0, { ...extra, ...more })
        .catch((e) => { throw wrote ? new Error(`Googleカレンダーには書きこめましたが、サイトに出せませんでした。もう一度押してください。（${messageOf(e)}）`) : e })
      removeAutosave(key); latest.current = record; setOriginal(record); setDirty(false); setKept('')
      if (plan?.after) await plan.after().catch((e) => { throw new Error(`カレンダーには入りましたが、サイトに出せませんでした。もう一度押してください。（${messageOf(e)}）`) })
      return true
    }),
    run, // 保存のほかの仕事。終わるまで、画面を止める
    // 保存した内容の、番号や日にちだけが変わったとき。書いている内容は、そのまま
    take: (record, patch) => { latest.current = record; setOriginal(record); setForm((f) => ({ ...f, ...patch })) },
    // 本文を入れかえる。保存するまでは、書きかけ
    load: (next, patch) => { blocks.current = next; setInitial(next); if (patch) setForm((f) => ({ ...f, ...patch })); setVersion((n) => n + 1); touch() },
    remove: () => run(async () => { await deleteItem(original); removeAutosave(key); setDirty(false) }),
    // 書きかけを捨てて、保存した内容（なければ、いまサイトに出ている内容）に戻す
    reset: () => {
      removeAutosave(key); blocks.current = start.blocks
      setForm(start.form); setInitial(start.blocks); setVersion((n) => n + 1); setDirty(false); setKept(''); setError('')
    },
    // もどる前に、書きかけを残す。残せなかったら false
    leave: () => !dirty || !edits || keep(),
  }
}
