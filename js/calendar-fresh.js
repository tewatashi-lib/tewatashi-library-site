// カレンダーの最新を確かめる。ブラウザは、前に読んだ js/calendar-data.js を10分ほど使い回すため。
// 変わっていたら差しかえて true。読めないときは、先に読んだ内容のまま false
window.TEWATASHI_CALENDAR_LIVE = fetch('js/calendar-data.js', { cache: 'no-cache', signal: AbortSignal.timeout(3000) })
  .then((r) => (r.ok ? r.text() : Promise.reject()))
  .then((text) => {
    const next = JSON.parse(text.match(/=\s*(\{[\s\S]*\})/)[1]);
    if (JSON.stringify(next) === JSON.stringify(window.TEWATASHI_CALENDAR)) return false;
    window.TEWATASHI_CALENDAR = next;
    return true;
  })
  .catch(() => false);
