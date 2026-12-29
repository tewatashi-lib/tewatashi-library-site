// 「てわたしを借りる」：いま申し込める期間、1か月の空き状況、予約メッセージづくり
(async () => {
  await window.TEWATASHI_CALENDAR_LIVE; // 最新のカレンダーを確かめてから出す（js/calendar-fresh.js）
  const calendar = window.TEWATASHI_CALENDAR || {};
  const WEEK = '日月火水木金土';
  const DAY = 864e5;
  const $ = (id) => document.getElementById(id);
  const { el, shelf, board, render } = window.TEWATASHI_MONTH;

  // 料金の決まり。変わったら、ここと rental.html の「料金」を直す
  const PRICE = { library: 1500, whole: 3000, kitchen: 2000 };
  const LIMIT = { library: 16, whole: 50 }; // 人数

  // 見ている人の場所に関係なく、日本時間で数える
  const now = new Date(Date.now() + 9 * 3600e3);
  const Y = now.getUTCFullYear();
  const M = now.getUTCMonth();
  const D = now.getUTCDate();
  const today = Date.UTC(Y, M, D);
  const iso = (x) => new Date(x).toISOString().slice(0, 10);
  const monthName = (n) => `${new Date(Date.UTC(Y, n, 1)).getUTCMonth() + 1}月`;
  const lastDay = (n) => Date.UTC(Y, n + 1, 0);
  const dateLabel = (x) => {
    const d = new Date(x);
    return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${WEEK[d.getUTCDay()]}）`;
  };
  const clock = (m) => `${Math.floor(m / 60)}時${m % 60 ? `${m % 60}分` : ''}`;
  const span = ([a, b]) => `${clock(a)}〜${clock(b)}`;
  const wholeDay = ([a, b]) => a === 0 && b === 1440;

  // ---- いま申し込める期間
  // 偶数月の1〜3日に、2か月後と3か月後の分を受け付け、7日までに決める。7日からは空いていればいつでも
  const round = (() => {
    const even = M % 2 === 1; // getUTCMonth は 0 から数えるので、2月は 1
    if (even && D < 7) return { until: M + 1, next: M, show: M + 3, phase: D <= 3 ? 'open' : 'wait' };
    const next = even ? M + 2 : M + 1;
    return { until: next + 1, next, show: next + 1, phase: 'any' };
  })();
  const openUntil = lastDay(round.until);
  const nextMonths = `${monthName(round.next + 2)}・${monthName(round.next + 3)}`;
  $('round-now').textContent = `${monthName(round.until)}${new Date(openUntil).getUTCDate()}日までの空いている日は、いつでも申し込めます。`;
  $('round-next').textContent = {
    any: `${nextMonths}の分は、${monthName(round.next)}1日〜3日に受け付けます。先着順ではありません。希望を調整して、7日までにお返事します。`,
    open: `${nextMonths}の分は、いま受け付けています（3日まで）。先着順ではありません。希望を調整して、7日までにお返事します。`,
    wait: `${nextMonths}の分は、いま調整しています。7日から、空いている日に申し込めます。`,
  }[round.phase];

  // ---- 1か月の空き状況
  const grid = $('vacancy-grid');
  const detail = $('vacancy-detail');
  let month = new Date(lastDay(M)).getUTCDate() - D < 7 ? M + 1 : M; // 月末は、つぎの月から見せる
  let picked = null;

  const describe = (day) => {
    if (!day) return '空き状況は、まだ出ていません';
    const parts = [];
    if (day.busy) parts.push(day.busy.some(wholeDay) ? '予定あり（時間は確認中）' : `予約あり ${day.busy.map(span).join('、')}`);
    if (day.hold) parts.push(day.hold.some(wholeDay) ? '仮予約あり（時間は確認中）' : `仮予約 ${day.hold.map(span).join('、')}`);
    return parts.join('。') || '予約なし';
  };

  const booksOf = (day) => [
    ...(day?.busy || []).map((time) => [time, wholeDay(time) ? 'vac-hold' : 'vac-busy']),
    ...(day?.hold || []).map((time) => [time, 'vac-hold']),
  ];

  const renderGrid = () => {
    const first = Date.UTC(Y, month, 1);
    $('vacancy-month').textContent = `${new Date(first).getUTCFullYear()}年${monthName(month)}`;
    $('vacancy-prev').disabled = month === M;
    $('vacancy-next').disabled = month === round.show;
    render(grid, {
      first,
      today,
      picked,
      dayOf: (x) => {
        const day = calendar[iso(x)];
        return {
          library: day?.open,
          disabled: !day,
          books: booksOf(day),
          label: `${dateLabel(x)} ${x < today ? '終わった日' : describe(day)}${day?.open ? '。図書館の日' : ''}`,
        };
      },
      onPick: (x) => {
        picked = x;
        renderGrid();
        renderDetail();
      },
    });
  };

  const renderDetail = () => {
    if (picked === null) {
      detail.replaceChildren(el('h3', '', '日にちを選んでください'), el('p', 'm-0', '予約の入っている時間と、料金が出ます。そのまま、下の予約の欄にも入れられます。'));
      return;
    }
    const day = calendar[iso(picked)];
    const title = el('h3', '', dateLabel(picked));
    if (day.open) title.append(el('span', 'vac-tag', '図書館の日'));

    const big = el('div', 'vac-big');
    big.setAttribute('aria-hidden', 'true');
    big.append(shelf(booksOf(day)), board(120));

    const rows = (name, items) => {
      const box = el('div', 'vac-rows');
      box.append(el('h4', '', name), ...items);
      return box;
    };
    const row = (cls, main, sub, right) => {
      const line = el('p', cls);
      const left = el('span', '', main);
      if (sub) left.append(el('small', '', sub));
      line.append(left);
      if (right) line.append(el('b', '', right));
      return line;
    };
    const times = [...(day.busy || []).map((x) => [x, 'busy']), ...(day.hold || []).map((x) => [x, 'hold'])]
      .sort((a, b) => a[0][0] - b[0][0])
      .map(([x, kind]) => row(`is-${wholeDay(x) ? 'hold' : kind}`, wholeDay(x) ? '時間は確認中' : span(x), '', kind === 'hold' ? '仮予約' : wholeDay(x) ? '予定あり' : '予約あり'));
    const yen = (n) => `${n.toLocaleString('ja-JP')}円`;
    const prices = day.closed
      ? [row('', '図書館が臨時でお休みの日です。借りられるかは、お問い合わせください。')]
      : day.open
        ? [row('', span(day.open), '奥のスペース', yen(PRICE.library)), row('', 'ほかの時間', '全体を貸し切り', yen(PRICE.whole))]
        : [row('', '空いている時間', '全体を貸し切り', yen(PRICE.whole))];

    const add = el('button', 'btn', 'この日を希望に入れる');
    add.type = 'button';
    add.addEventListener('click', () => {
      const rows = [...form.querySelectorAll('.wish')];
      const row = rows.find((r) => r.querySelector('[type=date]').value === iso(picked)) || rows.find((r) => !r.querySelector('[type=date]').value) || rows[0];
      row.querySelector('[type=date]').value = iso(picked);
      update();
      row.scrollIntoView({ block: 'center' });
      row.querySelector('select').focus({ preventScroll: true });
    });
    detail.replaceChildren(title, big, rows('予約', times.length ? times : [row('', '予約はありません')]), rows(day.closed ? '料金' : '1時間の料金', prices), add);
  };

  const move = (n) => {
    month += n;
    picked = null;
    renderGrid();
    renderDetail();
  };
  $('vacancy-prev').addEventListener('click', () => move(-1));
  $('vacancy-next').addEventListener('click', () => move(1));

  // ---- 予約メッセージ。入力した内容は、どこにも送らず、このページの中で文章にするだけ
  const form = $('request');
  form.querySelectorAll('.wish').forEach((row) => {
    row.querySelector('[type=date]').min = iso(today);
    row.querySelectorAll('select').forEach((select) => {
      select.append(new Option('--', ''));
      for (let m = 0; m <= 1440; m += 30) select.append(new Option(`${Math.floor(m / 60)}:${m % 60 ? '30' : '00'}`, m));
    });
  });

  const wishes = () =>
    [...form.querySelectorAll('.wish')].map((row) => {
      const [from, to] = [...row.querySelectorAll('select')].map((s) => (s.value === '' ? null : Number(s.value)));
      const value = row.querySelector('[type=date]').value;
      return { row, x: value ? Date.parse(value) : null, from, to, day: calendar[value] };
    });

  const estimate = ({ day, from, to }) => {
    if (!day || day.closed) return null;
    const cheap = day.open ? Math.max(0, Math.min(to, day.open[1]) - Math.max(from, day.open[0])) : 0;
    const kitchen = form.elements.kitchen.value === '使う' ? PRICE.kitchen : 0;
    return (cheap * PRICE.library + (to - from - cheap) * PRICE.whole) / 60 + kitchen;
  };

  const hits = (list, w) => (list || []).some(([a, b]) => a < w.to && b > w.from);

  // このままでは申し込めない理由。なければ空の文字
  const problem = (w) => {
    if (w.x === null) return '';
    if (w.x < today) return '過ぎた日です。日付を直してください。';
    if (w.from === null || w.to === null) return '準備と片づけも入れた時間を選んでください。';
    if (w.to <= w.from) return '終わりの時間を、始まりよりあとにしてください。';
    // 時間が確認中の予定（1日じゅうの形で入っている）は、止めずに知らせるだけにする
    if (hits(w.day?.busy?.filter((t) => !wholeDay(t)), w)) return 'この時間には予約が入っています。別の時間か、別の日を選んでください。';
    if (w.day?.open && hits([w.day.open], w) && Number(form.elements.people.value) > LIMIT.library) {
      return `図書館の日の${span(w.day.open)}に借りられるのは、奥のスペースだけで、${LIMIT.library}名までです。人数か、日にちや時間を変えてください。`;
    }
    return '';
  };

  const check = (w) => {
    const stop = problem(w);
    if (stop || w.x === null) return stop;
    const yen = estimate(w);
    const notes = [];
    if (yen !== null) notes.push(`料金のめやす ${yen.toLocaleString('ja-JP')}円`);
    if (w.day?.busy?.some(wholeDay)) notes.push('この日には、時間が確認中の予定があります。借りられるかは、お返事でお知らせします');
    if (hits(w.day?.hold, w)) notes.push('この時間には仮予約があります');
    if (w.x > openUntil) {
      const d = new Date(w.x);
      const n = (d.getUTCFullYear() - Y) * 12 + d.getUTCMonth();
      if (round.phase !== 'open' || n > round.next + 3) {
        const start = n % 2 === 1 ? n - 2 : n - 3; // その月を受け付ける偶数月
        notes.push(start === M ? 'この月の分は、いま調整しています' : `この月の分は、${monthName(start)}1日〜3日に受け付けます`);
      }
    }
    return notes.join('。');
  };

  const compose = () => {
    const f = form.elements;
    const lines = ['てわたしを借りたいです。', ''];
    wishes().forEach((w, i) => {
      if (w.x === null) return;
      const time = w.from !== null && w.to !== null ? ` ${span([w.from, w.to])}` : '';
      lines.push(`第${i + 1}希望：${dateLabel(w.x)}${time}`);
    });
    [['内容', f.purpose], ['人数', f.people], ['キッチン', f.kitchen], ['名前', f.person], ['連絡先', f.contact]].forEach(([name, field]) => {
      const value = field.value.trim();
      if (value) lines.push(`${name}：${value}${name === '人数' ? '人' : ''}`);
    });
    return lines.join('\n');
  };

  const update = () => {
    wishes().forEach((w) => (w.row.querySelector('.wish-note').textContent = check(w)));
    $('request-text').value = compose();
  };
  form.addEventListener('input', update);
  form.addEventListener('submit', (e) => e.preventDefault());

  $('request-copy').addEventListener('click', async () => {
    const status = $('request-status');
    const f = form.elements;
    const stop = (text) => {
      status.textContent = text;
      $('request-send').hidden = true;
    };
    const list = wishes();
    if (list[0].x === null) return stop('第1希望の日を入れてください。');
    const bad = list.findIndex(problem);
    if (bad >= 0) return stop(`第${bad + 1}希望：${problem(list[bad])}`);
    if (Number(f.people.value) > LIMIT.whole) return stop(`人数は${LIMIT.whole}名までです。`);
    const empty = [['内容', f.purpose], ['人数', f.people], ['お名前', f.person]].filter(([, field]) => !field.value.trim());
    if (empty.length) return stop(`${empty.map(([name]) => name).join('、')}を入れてください。`);
    if (!form.reportValidity()) return;
    try {
      await navigator.clipboard.writeText(compose());
      status.textContent = 'コピーしました。Instagramを開いて、メッセージに貼りつけて送ってください。';
    } catch {
      $('request-text').select();
      status.textContent = '上の文章を長押しなどでコピーして、Instagramで送ってください。';
    }
    $('request-send').hidden = false;
  });

  renderGrid();
  renderDetail();
  update();
})();
