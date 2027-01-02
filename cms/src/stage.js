import { allow, prepareHold, prepareLower, release } from './calendar'
import { checkPlan, dropPlan, finishPlan, messageOf, savePlan } from './cms'
import { eventId } from './content'
import { isSeen } from './description'
import { newId, noticeOfPlan, planOfDraft } from './plans'

// 会を、サイトから下げる（下書きに戻す・中止する）。元の予定の内容は、そのまま plans に残す
// くり返しの予定は、日ごとに1件。そうでない予定は、日にちを動かしても同じ1件のまま
const planId = (uid, day, series) => eventId(series ? `plan:${uid}|${day}` : `plan:${uid}`)
const fieldsOf = ({ uid, day, series, state, quiet, held, step, gid, n, sourceJson, viewJson }) => ({ uid, day, series, state, quiet, held, step, gid, n, sourceJson, viewJson })

/*
 *   targets  下げる日（js/home.js の eventOf の形）。known は、ここで見ていた内容の一覧。rest は、残る日
 *   how      { state: 'draft' | 'cancelled', quiet, held }
 *   keep     カレンダーを書きかえる前に、書きかけを残す仕事。残せなかったら false
 *   agree    画面を開いたあとにカレンダーで直されていた日を見せて、進めてよいかを聞く仕事。まだなら false
 */
export async function lower(targets, rest, how, plans, keep, agree) {
  const find = (e) => plans.find((p) => p.uid === e.uid && (!p.series || p.day === e.day))
  const ready = await prepareLower(targets.map((e) => ({ ...e, plan: find(e) })), rest)
  const changed = ready.targets.filter((t) => t.now && t.managed && !t.known.some((k) => isSeen(t.now, k)))
  if (changed.length && !agree(changed)) return false
  if (!(await keep())) return false
  await ready.copy()
  let count = 0
  for (const t of ready.targets) {
    const { now } = t
    // 途中で止まっていたものは、前に残した元の内容を使う。「貸切」に変えたあとの内容で、上書きしない
    const plan = {
      uid: t.uid, day: t.day, series: now ? now.series : t.plan.series, n: t.n, gid: now ? now.id : t.plan.gid, ...how,
      sourceJson: now ? JSON.stringify(now.source) : t.plan.sourceJson,
      // 中身は、いまカレンダーに入っているもの。サイトの読みこみ（1時間ごと）より新しいことがある
      viewJson: now ? JSON.stringify({ title: t.name, time: t.minutes, managed: t.managed, edited: changed.includes(t) ? Math.floor(Date.now() / 1000) : t.edited, ...t.calendar, ...(t.managed && { status: now.status, today: now.today, note: now.body || t.calendar.note }), ...(changed.includes(t) && { ahead: true }) }) : t.plan.viewJson,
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
    count++
  }
  return true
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
