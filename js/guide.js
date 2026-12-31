// トップと「はじめての方へ」：つぎの開館日を、data-next の付いた場所に入れる。決め方は js/home.js と同じ
const showNext = () => {
  const DAY = 864e5;
  const data = window.TEWATASHI;
  const calendar = window.TEWATASHI_CALENDAR || {};
  const now = new Date(Date.now() + 9 * 3600e3); // 日本時間
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  const iso = (x) => new Date(x).toISOString().slice(0, 10);
  const isOpen = (x) => {
    if (data.closed.includes(iso(x))) return false;
    if (data.opened.includes(iso(x))) return true;
    const day = calendar[iso(x)];
    return day ? Boolean(day.open) : data.weekly.includes(new Date(x).getUTCDay());
  };
  const hoursOf = (x) => calendar[iso(x)]?.open || [660, 1020];
  const clock = (m) => `${Math.floor(m / 60)}時${m % 60 ? `${m % 60}分` : ''}`;

  let x = today;
  if (minute >= hoursOf(today)[1]) x += DAY;
  while (!isOpen(x)) {
    x += DAY;
    if (x > today + 90 * DAY) return; // 見つからなければ「火曜・金曜」のまま
  }
  const day = new Date(x);
  const [opens, closes] = hoursOf(x);
  const set = (name, text) => document.querySelectorAll(`[data-next="${name}"]`).forEach((el) => (el.textContent = text));
  // いつもなら開いている曜日のお休みは、はっきり伝える
  const offToday = !isOpen(today) && data.weekly.includes(new Date(today).getUTCDay());
  set('label', x > today ? `${offToday ? '今日はお休みです。' : ''}図書館のつぎの開館日` : minute < opens ? '今日は図書館の開館日です' : '図書館は、いま開いています');
  set('open', `${day.getUTCMonth() + 1}月${day.getUTCDate()}日（${'日月火水木金土'[day.getUTCDay()]}）`);
  set('hours', `${clock(opens)}〜${clock(closes)}`);
};
showNext();
window.TEWATASHI_CALENDAR_LIVE?.then((changed) => changed && showNext());

// 「はじめての方へ」：スマホでは、質問を押すと答えが開く。パソコンでは、いつも全部見せる
const askList = document.querySelector('.page-guide .guide-top ~ .ask .ask-list');
if (askList) {
  const narrow = window.matchMedia('(max-width: 860px)');
  const fold = () => {
    askList.classList.toggle('is-fold', narrow.matches);
    askList.querySelectorAll('dt').forEach((dt, i) => {
      const button = dt.querySelector('.ask-open');
      if (narrow.matches && !button) {
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'ask-open';
        open.setAttribute('aria-expanded', 'false');
        dt.nextElementSibling.id ||= `answer-${i + 1}`;
        open.setAttribute('aria-controls', dt.nextElementSibling.id);
        open.append(...dt.childNodes);
        open.addEventListener('click', () => open.setAttribute('aria-expanded', String(open.getAttribute('aria-expanded') === 'false')));
        dt.append(open);
      } else if (!narrow.matches && button) {
        button.replaceWith(...button.childNodes);
      }
    });
  };
  narrow.addEventListener('change', fold);
  fold();
}
