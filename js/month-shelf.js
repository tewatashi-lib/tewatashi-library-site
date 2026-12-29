// 1か月の本棚。トップの「てわたしカレンダー」と「てわたしを借りる」の「空いている日」で、同じ形を使う
window.TEWATASHI_MONTH = (() => {
  const WEEK = '日月火水木金土';
  const DAY = 864e5;
  const FROM = 8 * 60; // 棚に出す時間。8時〜22時
  const TO = 22 * 60;
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const place = (node, a, b) => {
    node.style.left = `${((a - FROM) / (TO - FROM)) * 100}%`;
    node.style.width = `${((b - a) / (TO - FROM)) * 100}%`;
    return node;
  };

  // 1日を本棚の1区画に見立てる。予定の入った時間に本が立つ。1時間で1冊
  // books は [[始まりの分, 終わりの分], 本の見た目] の並び
  const shelf = (books) => {
    const box = el('span', 'vac-shelf');
    books.forEach(([[a, b], cls]) => {
      const to = Math.min(b, TO);
      for (let from = Math.max(a, FROM); from < to; from += 60) {
        const book = place(el('i', `${cls}${Math.floor(from / 60) % 2 ? ' is-dark' : ''}`), from, Math.min(from + 60, to));
        book.style.height = `${[92, 78, 98, 85][Math.floor(from / 60) % 4]}%`;
        box.append(book);
      }
    });
    return box;
  };

  // 時間を書いた棚板
  const board = (step = (TO - FROM) / 2) => {
    const line = el('span', 'vac-board');
    for (let m = FROM; m <= TO; m += step) {
      const time = el('span', '', m / 60);
      time.append(el('small', '', '時'));
      line.append(time);
    }
    return line;
  };

  // first は月の1日。dayOf(x) が、その日の見せ方を返す
  const render = (grid, { first, today, picked, dayOf, onPick }) => {
    const month = new Date(first);
    const last = Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0);
    const blanks = (n) => grid.append(...Array.from({ length: n }, () => el('span', 'vac-blank')));
    grid.replaceChildren(...[...WEEK].map((w) => el('span', 'vac-week', w)));
    // 今月は、もう終わった週を出さない
    const start = Math.max(first, today - new Date(today).getUTCDay() * DAY);
    blanks(new Date(start).getUTCDay());
    for (let x = start; x <= last; x += DAY) {
      const day = dayOf(x);
      const cell = el('button', `vac-day${day.library ? ' is-library' : ''}`);
      cell.type = 'button';
      cell.disabled = x < today || Boolean(day.disabled);
      cell.setAttribute('aria-pressed', String(x === picked));
      cell.setAttribute('aria-label', day.label);
      const number = el('b', '', new Date(x).getUTCDate());
      if (day.tag && !cell.disabled) {
        // せまい画面では、はじめの1文字だけ見せる
        const tag = el('small', '', day.tag[0]);
        tag.append(el('span', '', day.tag.slice(1)));
        number.append(tag);
      }
      cell.append(number);
      if (!cell.disabled) cell.append(shelf(day.books), board());
      cell.addEventListener('click', () => {
        onPick(x);
        grid.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      });
      grid.append(cell);
    }
    blanks(6 - new Date(last).getUTCDay());
  };

  return { el, place, shelf, board, render };
})();
