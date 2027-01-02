import { allow, prepareHold, prepareLower, prepareMove, release } from './calendar'
import { checkPlan, dropPlan, finishPlan, messageOf, savePlan, savePlans } from './cms'
import { eventId } from './content'
import { isSeen } from './description'
import { MADE, newId, noticeOfPlan, planOfDraft } from './plans'

// 会を、サイトから下げる（下書きに戻す・中止する）。元の予定の内容は、そのまま plans に残す
// くり返しの予定は、日ごとに1件。そうでない予定は、日にちを動かしても同じ1件のまま
const planId = (uid, day, series) => eventId(series ? `plan:${uid}|${day}` : `plan:${uid}`)
const planOf = (plans, e) => plans.find((p) => p.id === e.notice?.id) || plans.find((p) => p.uid === e.uid && (!p.series || p.day === e.day))
// この会について、前に作った便りの記録（letter.js の planLetter）
export const letterOfPlan = (plans, e) => { const plan = planOf(plans, e); return plan && JSON.parse(plan.viewJson).letter }
const fieldsOf = ({ uid, day, series, state, quiet, held, step, gid, n, sourceJson, viewJson }) => ({ uid, day, series, state, quiet, held, step, gid, n, sourceJson, viewJson })
const withoutLetter = (plan) => { const { letter, ...view } = JSON.parse(plan.viewJson); return view }
// 便りの記録を引きつぐ。letter が undefined なら、前のまま。null なら、消す
const lettered = (plan, letter) => { const note = letter === undefined && plan ? JSON.parse(plan.viewJson).letter : letter; return note ? { letter: note } : {} }

/*
 *   targets  下げる日（js/home.js の eventOf の形）。known は、ここで見ていた内容の一覧。rest は、残る日
 *   how      { state: 'draft' | 'cancelled', quiet, held }
 *   letter   いっしょに作る便りの記録
 *   keep     カレンダーを書きかえる前に、書きかけを残す仕事。残せなかったら false
 *   agree    画面を開いたあとにカレンダーで直されていた日を見せて、進めてよいかを聞く仕事。まだなら false
 * 返すもの：記録の番号の一覧。進めないときは false
 */
export async function lower(targets, rest, how, plans, keep, agree, letter) {
  const ready = await prepareLower(targets.map((e) => ({ ...e, plan: planOf(plans, e) })), rest)
  const changed = ready.targets.filter((t) => t.now && t.managed && !t.known.some((k) => isSeen(t.now, k)))
  if (changed.length && !agree(changed)) return false
  if (!(await keep())) return false
  await ready.copy()
  let count = 0
  const ids = []
  for (const t of ready.targets) {
    const { now } = t
    // 途中で止まっていたものは、前に残した元の内容を使う。「貸切」に変えたあとの内容で、上書きしない
    const plan = {
      uid: t.uid, day: t.day, series: now ? now.series : t.plan.series, n: t.n, gid: now ? now.id : t.plan.gid, ...how,
      sourceJson: now ? JSON.stringify(now.source) : t.plan.sourceJson,
      // 中身は、いまカレンダーに入っているもの。サイトの読みこみ（1時間ごと）より新しいことがある
      viewJson: now ? JSON.stringify({ title: t.name, time: t.minutes, managed: t.managed, edited: changed.includes(t) ? Math.floor(Date.now() / 1000) : t.edited, ...t.calendar, ...(t.managed && { status: now.status, today: now.today, note: now.body || t.calendar.note }), ...(changed.includes(t) && { ahead: true }), ...lettered(t.plan, letter) }) : t.plan.viewJson,
    }
    const id = t.plan?.id || await planId(plan.uid, plan.day, plan.series), left = ready.targets.length > 1 ? `（${ready.targets.length}日のうち、${count}日は終わっています）` : ''
    await savePlan(id, { ...plan, step: 'doing' })
    if (now) {
      try { await t.write(how.held) } catch (e) {
        if (e.refused) await dropPlan(id).catch(() => {}) // カレンダーは変わっていないので、状態は前のまま
        throw new Error(`カレンダーに書けていません。${e.message}${left}`)
      }
    }
    await finishPlan(id, { ...plan, step: 'done' }, noticeOfPlan(plan, JSON.parse(plan.viewJson)))
      .catch((e) => { throw new Error(`Googleカレンダーは書きかえましたが、サイトから下げられませんでした。もう一度押してください。${left}（${messageOf(e)}）`) })
    count++; ids.push(id)
  }
  return ids
}

/*
 * サイトに出ている会の、日にち・時間・名前を直す。くり返しの会の何日分かを、まとめて直すこともできる
 *   targets  直す日。known は、ここで見ていた内容の一覧。rest は、残る日
 *   next     { day, time, name, body }  変えないものは入れない（calendar.js の prepareMove）
 *   keep     カレンダーを書きかえる前にする仕事（書きかけや、紹介の名前と日にち）。できなかったら false
 *   agree    先に直されていた日と、お休みや重なりを見せて、進めてよいかを聞く仕事。まだなら false
 *   うまくいかなかったときに投げるものには、続きに使う記録（plans）と、頼んだこと（asked）を付ける
 *   letter   (直す予定の一覧) => いっしょに作る便りの記録。undefined なら前のまま、null なら消す（lettered）
 * はじめに全部の日を「途中」と記録してから、1日ずつ書く。途中で止まっても、残りの日がわかり、続きからできる
 */
export async function move(targets, rest, next, plans, { keep, agree, letter }) {
  const ready = await prepareMove(targets.map((e) => ({ ...e, plan: planOf(plans, e) })), rest, next), changed = ready.targets.filter((t) => t.changed)
  if ((changed.length || ready.warnings.length) && !agree(changed, ready.warnings)) return null
  if (!(await keep())) return null
  const asked = { ...next, days: targets.map((t) => t.day), uids: targets.map((t) => t.uid) }, note = letter(ready.targets)
  const list = await Promise.all(ready.targets.map(async (t) => {
    const half = t.plan?.state === 'live' && t.plan.step === 'doing'
    const view = { title: t.name, time: t.minutes, ...t.calendar, managed: t.managed, edited: t.edited, origin: t.now.origin, move: asked, ...lettered(t.plan, note) }
    return { t, id: t.plan?.id || await planId(t.uid, t.day, t.now.series), before: t.plan, plan: half ? { ...fieldsOf(t.plan), viewJson: JSON.stringify({ ...withoutLetter(t.plan), move: asked, ...lettered(t.plan, note) }) } : { uid: t.uid, day: t.day, series: t.now.series, state: 'live', quiet: false, held: true, step: 'doing', gid: t.now.id, n: t.n, sourceJson: JSON.stringify(t.now.source), viewJson: JSON.stringify(view) } }
  }))
  await savePlans(list.map(({ id, plan }) => [id, plan]))
  let count = 0
  // カレンダーが、たしかに1つも変わっていなければ、記録を前のままに戻す
  // 下書きや中止だった記録は、そのあとカレンダーで元に戻されている。サイトに出ている会として残す
  const undo = () => Promise.all(list.map(({ id, before }) => (!before ? dropPlan(id) : before.state === 'live' ? savePlan(id, fieldsOf(before)) : finishPlan(id, { ...fieldsOf(before), state: 'live', quiet: false, step: 'done' }, null)))).catch(() => {})
  const done = new Map(), broke = (message) => Object.assign(new Error(message), { asked, plans: list.map(({ id, plan }) => ({ id, ...(done.get(id) || plan) })) }) // 続きに使う記録も、いっしょにわたす
  const left = () => (list.length > 1 ? `（${list.length}日のうち、${count}日は終わっています）` : '')
  try { await ready.copy() } catch (e) { await undo(); throw new Error(`まだ何も変えていません。もう一度押してください。（${e.message}）`) }
  for (const { t, id, plan } of list) {
    let edited
    try { edited = Math.floor(await t.write() / 1000) } catch (e) {
      if (e.refused && !count) { await undo(); throw new Error(`カレンダーに書けていません。${e.message}`) }
      throw broke(`${e.refused ? 'カレンダーに書けていません。' : 'カレンダーに書けたか、確かめられませんでした。'}もう一度押すと、続きからできます。${left()}（${e.message}）`)
    }
    const { day, minutes, name } = t.place
    const view = { title: name, time: minutes, ...t.shown, note: t.shown.note || t.calendar.note, edited, moved: true, origin: t.now.origin, from: t.now.origin && t.now.origin !== day ? t.now.origin : '', ...lettered(plan) }
    const now = { ...plan, day, n: day === t.day ? t.n : MADE, step: 'done', sourceJson: JSON.stringify(t.source), viewJson: JSON.stringify(view) }
    await finishPlan(id, now, null).catch((e) => { throw broke(`カレンダーは直しましたが、記録を残せませんでした。もう一度押すと、続きからできます。${left()}（${messageOf(e)}）`) })
    done.set(id, now); count++
  }
  return list.map(({ id, t }) => ({ id, uid: t.uid, ...t.place }))
}

// 別の画面で変わっていないかを、裏で確かめはじめる。Googleの確認画面は、押した直後に開かないと止められるので、先に待たない
export function same(plan) { const check = plan ? checkPlan(plan) : Promise.resolve(); check.catch(() => {}); return check }

/*
 * 新しい会を、下書きで作る。old があれば、その会の日にち・時間・名前を直す
 *   form   { id, name, day, from, to, held }  id は、窓を開いたときに決めた番号。2回押しても、会は1つだけになる
 *          slot は、いまおさえてあるところ。tried は、この画面で場所をおさえようとして、できたかわからないとき
 *   agree  お休みの日や、時間の重なりを見せて、進めてよいかを聞く仕事。まだなら false
 * 返すもの：記録と、カレンダーが変わったか（touched）、さわらずに残した予定があるか（left）。進めないときは null
 */
export async function setDraft(old, form, agree) {
  const id = old?.id || form.id, check = same(old), plan = { ...planOfDraft(form, old), id, slot: form.slot }, free = !form.held && Boolean(form.slot || form.tried)
  const hold = form.held ? await prepareHold(plan, `t${newId()}`) : free ? await allow() && null : null
  await check
  if (hold?.warnings.length && !agree(hold.warnings)) return null
  const save = (now) => finishPlan(id, { ...fieldsOf(now), step: 'done' }, now.held ? noticeOfPlan(now, {}) : null)
  if (!form.held) {
    const left = free && !(await release(plan)), gid = `t${newId()}`
    const now = left ? { ...plan, gid, uid: `${gid}@google.com` } : plan // 残した予定とは、つながりを切る
    await save(now)
    return { ...now, touched: free && !left, left }
  }
  // 先に「おさえてある」と記録する。書いたところで切れても、消すときに場所をあけられる
  if (!old) await save({ ...plan, held: true })
  let made
  try { made = await hold.write() } catch (e) {
    if (!old && e.refused) await save(plan).catch(() => {}) // カレンダーには、たしかに入っていない
    throw new Error(`${old ? 'カレンダーに書けたか、確かめられませんでした。' : e.refused ? '下書きは作りましたが、場所はおさえられていません。' : '下書きは作りましたが、場所をおさえられたか、確かめられませんでした。'}もう一度押すか、「おさえない」を選んでください。（${e.message}）`)
  }
  const now = { ...plan, ...made, held: true }
  await save(now)
  return { ...now, touched: true, left: false }
}

// 公開し直す・開催に戻すときの記録。put は、カレンダーに入ったらすぐ。done は、紹介も公開できたあと。saved は、記録が変わったことを画面に伝える
export function raising(plan, view, saved) {
  const { half, ...before } = JSON.parse(plan.viewJson)
  let now = { ...fieldsOf(plan), viewJson: JSON.stringify({ ...before, ...view, edited: Math.floor(Date.now() / 1000) }) }
  return {
    put: async (made) => {
      now = { ...now, ...made, held: true }
      // 下書きは、紹介も公開できるまで、サイトに出さない。half は、公開の途中のしるし
      const view = JSON.stringify({ ...JSON.parse(now.viewJson), half: true })
      if (now.state === 'draft') { await finishPlan(plan.id, { ...now, viewJson: view, step: 'done' }, noticeOfPlan(now, {})); saved({ ...plan, ...now, viewJson: view }) } else await savePlan(plan.id, { ...now, step: 'done' })
    },
    now: () => now,
    done: () => finishPlan(plan.id, { ...now, state: 'live', quiet: false, step: 'done' }, null),
  }
}
// 途中で止まった仕事の、残りをする。カレンダーは書きかえずみで、サイトへのしるしだけがまだのとき
export const resume = async (plan) => { await checkPlan(plan); const next = fieldsOf(plan); return finishPlan(plan.id, { ...next, step: 'done' }, noticeOfPlan(next, JSON.parse(plan.viewJson))) }
// 中止の会を、下書きにする。カレンダーには、もう予定がない
export const toDraft = async (plan) => { await checkPlan(plan); const next = { ...fieldsOf(plan), state: 'draft', quiet: false }; return finishPlan(plan.id, next, noticeOfPlan(next, {})) }
// 一覧から消す。free なら、おさえてある場所もあける。さわらずに残した予定があれば false
export async function forget(plan, free) {
  const check = same(plan)
  if (free) await allow()
  await check
  const done = !free || await release(plan)
  await dropPlan(plan.id)
  return done
}
