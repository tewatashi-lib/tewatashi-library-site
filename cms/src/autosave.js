// 書きかけは、このブラウザの中だけに残す。画面を閉じたり、止まったりしても消えないようにするため。どこにも送らない
const PREFIX = 'tewatashi-cms:'
export const autosaveKey = (id) => `${PREFIX}news:${id || 'new'}`
const browserStorage = () => { try { return window.localStorage } catch { return null } }

export function readAutosave(key, storage = browserStorage()) {
  try {
    const data = JSON.parse(storage.getItem(key))
    return data && typeof data.form === 'object' && Array.isArray(data.blocks) ? data : null
  } catch { return null }
}
// ブラウザに断られたとき（いっぱい、使えない）は false
export function writeAutosave(key, data, storage = browserStorage()) {
  try { storage.setItem(key, JSON.stringify(data)); return true } catch { return false }
}
export function removeAutosave(key, storage = browserStorage()) {
  try { storage.removeItem(key) } catch { /* 消すものがない */ }
}
