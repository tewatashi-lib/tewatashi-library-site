// 「てわたしを借りる」：いま申し込める期間、1か月の空き状況、予約メッセージづくり

// スマホでは、予約を「日にち」「内容」「送る」の3つの画面に分けて、1つずつ見せる（css/style.css の data-step）。
// どの画面かは、アドレスの # で決まる。だから、ほかのページからも開けて、「戻る」で1つ前の画面にもどれる。
// パソコンでは、いつも全部見せる
const RENT = (() => {
  const root = document.documentElement;
  const narrow = window.matchMedia('(max-width: 860px)');
  const STEPS = { '#vacancy': '1', '#reserve': '2', '#send': '3' };
  let topY = 0; // はじめの画面で見ていた位置
  let clicked = false;
  const rent = { narrow, onShow: () => {} };
  const show = () => {
    const before = root.dataset.step;
    const step = STEPS[location.hash];
    if (step) root.dataset.step = step;
    else delete root.dataset.step;
    document.querySelectorAll('#rent-steps a').forEach((a) => (a.hash === location.hash ? a.setAttribute('aria-current', 'step') : a.removeAttribute('aria-current')));
    const byLink = clicked;
    clicked = false;
    if (!narrow.matches) return;
    if (step) window.scrollTo(0, 0);
    else if (before && byLink) document.querySelector(location.hash || 'main')?.scrollIntoView();
    else if (before) window.scrollTo(0, topY);
    rent.onShow(step);
  };
  document.addEventListener('click', (e) => {
    if (!e.target.closest('a[href^="#"]')) return;
    clicked = true;
    if (!root.dataset.step) topY = window.scrollY;
  }, true);
  window.addEventListener('hashchange', show);
  root.classList.add('has-steps');
  show();
  return rent;
})();

(async () => {
  // 最新のカレンダー（js/calendar-fresh.js）と、管理画面で下げた会・中止の会（js/live.js）を確かめてから出す
  await Promise.all([window.TEWATASHI_CALENDAR_LIVE, Promise.race([window.TEWATASHI_LIVE, new Promise((r) => setTimeout(r, 3000))])]);
  const { linkKey = () => '', withNotices = (days) => days } = window.TEWATASHI_POST || {}; // js/post.js
  const calendar = withNotices(window.TEWATASHI_CALENDAR || {}, window.TEWATASHI_CMS?.notices);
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
        if (narrow.matches) openPopup();
      },
    });
  };

  // スマホでは、日にちを押すと、その日の空き状況が窓で出る。トップのカレンダー（js/home.js）と同じ動き
  const popup = $('day-sheet');
  const { narrow } = RENT;
  let afterClose = null; // 窓が閉じて、「戻る」の処理も終わってからすること
  const openPopup = () => {
    renderDetail($('day-detail'));
    // 「戻る」で、窓だけを閉じられるようにする
    history.pushState({ day: true }, '');
    popup.showModal();
    popup.scrollTop = 0;
  };
  popup.addEventListener('click', (e) => {
    if (e.target === popup) popup.close();
  });
  $('day-close').addEventListener('click', () => popup.close());
  popup.addEventListener('close', () => {
    const next = afterClose || (() => grid.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }));
    afterClose = null;
    if (!history.state?.day) return next();
    // 戻ったときにブラウザが画面の位置を直すので、そのあとで動かす
    window.addEventListener('popstate', () => setTimeout(next, 60), { once: true });
    history.back();
  });
  window.addEventListener('popstate', () => {
    if (popup.open && !history.state?.day && !history.state?.sheet) popup.close();
  });

  const renderDetail = (detail = $('vacancy-detail')) => {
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
    // uses は予約を1件ずつ分けたもの。event は day.events の何番目か、personal は個人の予約
    const uses = day.uses || (day.busy || []).map((time) => ({ time }));
    const times = [...uses.map((u) => [u.time, 'busy', u]), ...(day.hold || []).map((x) => [x, 'hold', {}])]
      .sort((a, b) => a[0][0] - b[0][0])
      .map(([x, kind, u]) => {
        const state = kind === 'hold' ? '仮予約' : wholeDay(x) ? '予定あり' : `予約あり${u.personal ? '（個人）' : u.lesson ? '（お教室）' : ''}`;
        const line = row(`is-${wholeDay(x) ? 'hold' : kind}`, wholeDay(x) ? '時間は確認中' : span(x), '', state);
        const event = day.events?.[u.event];
        if (event) {
          // 押すと、トップと同じ紹介の窓が開く（js/home.js）
          // ブラウザに古いファイルが残っていて窓が使えないときは、「開館日・イベント」の同じ紹介へ進む
          const ready = Boolean(window.TEWATASHI_PAGE);
          const link = el(ready ? 'button' : 'a', 'ev-link', event.title);
          if (ready) {
            link.type = 'button';
            link.setAttribute('aria-haspopup', 'dialog');
            link.dataset.day = picked;
            link.dataset.n = u.event;
            if (event.uid) link.dataset.key = linkKey(event.uid);
          } else link.href = `calendar.html#event-${iso(picked)}-${(event.uid && linkKey(event.uid)) || u.event + 1}`;
          line.firstChild.append(el('br'), link);
          if (event.time && String(event.time) !== String(x)) line.firstChild.append(el('small', '', `イベントは${span(event.time)}`));
        }
        return line;
      });
    const yen = (n) => `${n.toLocaleString('ja-JP')}円`;
    const prices = day.closed
      ? [row('', '図書館が臨時でお休みの日です。借りられるかは、お問い合わせください。')]
      : day.open
        ? [row('', span(day.open), '奥のスペース', yen(PRICE.library)), row('', 'ほかの時間', '全体を貸し切り', yen(PRICE.whole))]
        : [row('', '空いている時間', '全体を貸し切り', yen(PRICE.whole))];

    // この日が入る欄。もう入っていればその欄、なければ空いている欄
    const target = () => {
      const rows = wishRows();
      return rows.find((r) => dateOf(r).value === iso(picked)) || rows.find((r) => !dateOf(r).value) || rows[0];
    };
    const add = el('button', 'btn', narrow.matches ? `この日を第${wishRows().indexOf(target()) + 1}希望に入れる` : 'この日を希望に入れる');
    add.type = 'button';
    add.addEventListener('click', () => {
      const row = target();
      dateOf(row).value = iso(picked);
      update();
      const go = async () => {
        if (narrow.matches) await openStep('#reserve');
        if (!narrow.matches || row !== wishRows()[0]) row.scrollIntoView({ block: 'center' });
        row.querySelector('select').focus({ preventScroll: true });
      };
      if (!popup.open) return go();
      afterClose = go;
      popup.close();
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
  const wishRows = () => [...form.querySelectorAll('.wish')];
  const dateOf = (row) => row.querySelector('[type=date]');
  // スマホの画面を切り替えて、切り替わるまで待つ
  const openStep = (hash) =>
    new Promise((done) => {
      if (location.hash === hash) return done();
      window.addEventListener('hashchange', () => done(), { once: true });
      location.hash = hash;
    });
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

  // 足りないところと、直してほしいところ。field は枠を赤くする欄、text はそのそばに出す言葉
  const mistakes = () => {
    const f = form.elements;
    const list = [];
    wishes().forEach((w, i) => {
      const [from, to] = w.row.querySelectorAll('select');
      const day = w.row.querySelector('[type=date]');
      const name = `第${i + 1}希望`;
      if (i === 0 && w.x === null) return list.push({ name: `${name}の日と時間`, field: day, text: '日にちと時間を選んでください。', wish: w.row });
      const text = problem(w);
      if (!text) return;
      const noTime = w.x >= today && (w.from === null || w.to === null);
      const late = w.x >= today && !noTime && w.to <= w.from;
      list.push({ name: noTime ? `${name}の時間` : name, field: noTime ? (w.from === null ? from : to) : late ? to : day, text, wish: w.row });
    });
    const people = Number(f.people.value);
    const need = (name, field, text) => field.value.trim() || list.push({ name, field, text });
    need('内容', f.purpose, 'どんなことをするか、書いてください。');
    if (need('人数', f.people, '人数を数字で入れてください。') && f.people.value.trim()) {
      if (people > LIMIT.whole) list.push({ name: '人数', field: f.people, text: `人数は${LIMIT.whole}名までです。` });
      else if (people < 1 || !Number.isInteger(people)) list.push({ name: '人数', field: f.people, text: '人数を数字で入れてください。' });
    }
    need('お名前', f.person, 'お名前を入れてください。');
    return list;
  };

  // 直してほしい欄に赤い枠と言葉を付け、上にまとめて書く。いちど「コピーする」を押したあとは、入力のたびに出し直す
  let tried = false;
  const showMistakes = () => {
    form.querySelectorAll('.field-error').forEach((e) => e.remove());
    form.querySelectorAll('[aria-invalid]').forEach((e) => ['aria-invalid', 'aria-describedby'].forEach((name) => e.removeAttribute(name)));
    form.querySelectorAll('.wish-note').forEach((e) => e.classList.remove('is-error'));
    const list = tried ? mistakes() : [];
    list.forEach(({ field, text, wish }, i) => {
      field.setAttribute('aria-invalid', 'true');
      const note = wish ? wish.querySelector('.wish-note') : el('span', 'field-error');
      note.id = wish ? `wish-note-${[...form.querySelectorAll('.wish')].indexOf(wish) + 1}` : `field-error-${i}`;
      note.textContent = text;
      if (wish) note.classList.add('is-error');
      else field.after(note);
      field.setAttribute('aria-describedby', note.id);
    });
    const box = $('request-errors');
    box.hidden = !list.length;
    box.replaceChildren(el('b', '', '入力を確認してください。'), list.map((m) => m.name).join('・'));
    return list;
  };

  const update = () => {
    wishes().forEach((w) => (w.row.querySelector('.wish-note').textContent = check(w)));
    showMistakes();
    $('request-text').value = compose();

    // スマホ：第2・第3希望は、足した人にだけ出す。つぎへのボタンには、料金のめやすを添える
    wishRows().forEach((row) => dateOf(row).value && row.classList.add('is-on'));
    const rest = wishRows().slice(1).filter((row) => !row.classList.contains('is-on'));
    $('wish-more').hidden = !rest.length;
    if (rest.length) $('wish-more').textContent = `＋ 第${wishRows().indexOf(rest[0]) + 1}希望を足す`;
    const first = wishes()[0];
    const yen = first.x !== null && !problem(first) ? estimate(first) : null;
    $('request-next').textContent = `送る文章を見る${yen === null ? '' : `（めやす ${yen.toLocaleString('ja-JP')}円）`}`;
  };
  $('wish-more').addEventListener('click', () => {
    const row = wishRows().slice(1).find((r) => !r.classList.contains('is-on'));
    row.classList.add('is-on');
    update();
    dateOf(row).focus();
  });
  wishRows().slice(1).forEach((row) => {
    const off = el('button', 'wish-off sp-only', 'この希望をとる');
    off.type = 'button';
    off.addEventListener('click', () => {
      row.querySelectorAll('input, select').forEach((field) => (field.value = ''));
      row.classList.remove('is-on');
      update();
      $('wish-more').focus();
    });
    row.append(off);
  });
  form.addEventListener('input', update);
  form.addEventListener('submit', (e) => e.preventDefault());

  // 直すところがあれば、その欄まで動いて true を返す
  const stopped = async () => {
    tried = true;
    update();
    const [first] = showMistakes();
    if (!first) return false;
    if (narrow.matches) await openStep('#reserve');
    first.field.focus({ preventScroll: true });
    (first.wish || first.field.closest('label')).scrollIntoView({ block: 'center' });
    return true;
  };

  // スマホ：「送る」の画面へ。文章の欄は、中身の高さに合わせる
  const letter = $('request-text');
  RENT.onShow = (step) => {
    letter.style.height = '';
    if (step !== '3') return;
    if (mistakes().length) return void stopped();
    letter.style.height = '0';
    letter.style.height = `${letter.scrollHeight + 4}px`;
  };
  $('request-next').addEventListener('click', async () => {
    if (!(await stopped())) openStep('#send');
  });
  document.querySelector('#rent-steps a[href="#send"]').addEventListener('click', async (e) => {
    e.preventDefault();
    if (!(await stopped())) openStep('#send');
  });
  // コピーを忘れていても貼りつけられるように、Instagramを開くときにもコピーする
  $('request-send').addEventListener('click', () => navigator.clipboard?.writeText(compose()).catch(() => {}));

  $('request-copy').addEventListener('click', async () => {
    const status = $('request-status');
    if (await stopped()) {
      status.textContent = '入力を確認してください。赤い枠の欄を直すと、コピーできます。';
      $('request-send').hidden = true;
      return;
    }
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
  if (narrow.matches) RENT.onShow(document.documentElement.dataset.step);

  // スマホ：開館日のカレンダーでお休みの日を見ていた人には、その日の窓を開いて見せる（js/home.js が ?day= を付ける）
  const from = new URLSearchParams(location.search).get('day');
  if (from) {
    history.replaceState(history.state, '', location.pathname + location.hash); // 読みこみ直したときに、また開かないように
    const x = Date.parse(from);
    const n = (new Date(x).getUTCFullYear() - Y) * 12 + new Date(x).getUTCMonth();
    if (narrow.matches && location.hash === '#vacancy' && calendar[from] && x >= today && n <= round.show) {
      month = n;
      picked = x;
      renderGrid();
      renderDetail();
      openPopup();
    }
  }
})();
