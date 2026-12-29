import { initializeApp } from 'firebase/app'
import { browserSessionPersistence, connectAuthEmulator, getAuth, setPersistence } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'

// 手元で試すとき（vite build --mode emulator）は、本番につながらない
export const usingEmulators = import.meta.env.MODE === 'emulator'
// ここの値は、公開されてもよいもの。記事を守るのは firestore.rules
const app = initializeApp(usingEmulators ? { projectId: 'demo-tewatashi', apiKey: 'demo', appId: 'demo', authDomain: 'demo-tewatashi.firebaseapp.com' } : {
  projectId: 'tewatashi-c9f83',
  apiKey: 'AIzaSyA1oYvw6E-wcNOXLsRzblPxQqsILCBqlL0',
  appId: '1:559462740061:web:073d685553d09ff4f65db4',
  authDomain: 'tewatashi-c9f83.firebaseapp.com',
})
export const db = getFirestore(app)
export const auth = getAuth(app)
if (usingEmulators) {
  const n = window.location.port === '5191' ? 1 : 0 // 試験（npm test）は、別の番号のエミュレーターを使う
  connectFirestoreEmulator(db, '127.0.0.1', 8187 + n)
  connectAuthEmulator(auth, `http://127.0.0.1:${9187 + n}`, { disableWarnings: true })
}
// タブを閉じたらログアウトする。ログインのボタンを押す前に決めておく（押したあとに待つと、Safariが別画面を止める）
setPersistence(auth, browserSessionPersistence).catch(() => {})
