/*
 * イベントの紹介。イベントの名前を押すと、ブログの記事のように開きます。
 * 日付と時間はGoogleカレンダーから入ります。ここには「どんなイベントか」を書きます。
 * CMSを入れたら、window.TEWATASHI_EVENTS を、CMSから受け取った一覧に差しかえてください。
 *
 *   match   カレンダーの予定名に、この言葉が入っていたら、この紹介を出す（上から順に探す）
 *   title   見出し。書かなければ、カレンダーの予定名をそのまま使う
 *   person  表紙の切り絵。assets/images/person-○○.webp の ○○ を書く。書かなければ、日替わりの絵になる
 *   tone    本と表紙の色を決めておきたいとき。red、blue、yellow のどれか。書かなければ、自動で決まる
 *   blocks  本文。下のブロックを、好きな順に、好きなだけ積む
 *   dates   その日だけの情報。time（時間）、status（一覧に出す短い言葉）、blocks（本文の前に足すブロック）
 *   source  もとにした投稿の日付とアドレス
 *   contact 問い合わせ先のボタン。書かなければ、図書館のメッセージ
 *
 * ブロックの種類
 *   { type: 'text',  text: '文章' }
 *   { type: 'h',     text: '小見出し' }
 *   { type: 'list',  items: ['ひとつめ', 'ふたつめ'] }
 *   { type: 'facts', items: [['参加費', '300円'], ['定員', '5名']] }
 *   { type: 'note',  text: '目立たせたいお知らせ' }
 *   { type: 'image', src: 'assets/images/○○.jpg', alt: '写真の説明', caption: '写真の下の言葉' }
 * 文章の中では、**太字** と [リンク](https://…) が使えます。
 */
window.TEWATASHI_EVENTS = [
  {
    match: 'お話のタネの会',
    person: 'talking',
    blocks: [
      { type: 'text', text: '学校に行きづらさを感じているお子さんがいる、保護者のための小さな会です。' },
      { type: 'text', text: '毎回ひとつのテーマをきっかけに、日々のことをゆっくり話します。ふらっと来ても、途中から入っても、途中で帰っても大丈夫です。' },
      { type: 'h', text: '参加するには' },
      { type: 'text', text: '申し込みがなくても参加できます。事前の連絡も歓迎です。' },
      {
        type: 'facts',
        items: [
          ['対象', '学校に行きづらさを感じているお子さんのご家族'],
          ['参加費', '300円'],
          ['定員', '5名ほど'],
        ],
      },
    ],
    dates: {
      '2027-01-15': { blocks: [{ type: 'note', text: '1月のテーマは「最近、ちょっと気持ちが動いたことはありますか？」' }] },
    },
    source: { date: '2026年12月18日', url: 'https://www.instagram.com/ohanashi_no_tane/p/DhFWDNbE-q-/' },
    contact: { label: '主催者のInstagram', url: 'https://www.instagram.com/ohanashi_no_tane/' },
  },
  {
    match: 'ときめきマルシェ',
    blocks: [
      { type: 'text', text: '食べものや雑貨のお店、ハンドマッサージや耳ツボの体験が、図書館に集まる日です。図書館も、いつもどおり使えます。' },
      { type: 'h', text: '並ぶもの' },
      {
        type: 'list',
        items: [
          '自家焙煎のコーヒーとお菓子',
          'ドレッシング（試食もあります）',
          'いなり寿司、細巻き、お赤飯',
          'アート作品と小物',
          'ハンドマッサージ、耳ツボ、アロマスプレーつきの占星術の体験',
        ],
      },
      { type: 'h', text: '体験の予約' },
      { type: 'text', text: '予約や質問は、出店者へ直接お願いします。出店者は[図書館の投稿](https://www.instagram.com/kitanarashino.tewatashi.lib/p/DhF25dQkrvc/)で見られます。' },
    ],
    dates: { '2027-01-26': { time: '11時〜15時30分' } },
    source: { date: '2026年12月18日', url: 'https://www.instagram.com/kitanarashino.tewatashi.lib/p/DhF25dQkrvc/' },
    contact: { label: '主催者のInstagram', url: 'https://www.instagram.com/tewatashi_tane/' },
  },
  {
    match: 'ヘッドセラピー',
    person: 'hammock',
    title: 'ヘッドセラピー・アクセスバーズ',
    blocks: [
      { type: 'text', text: '本を選ぶあいまに、頭をほぐしてもらえる体験です。' },
      { type: 'text', text: 'ヘッドセラピーは、頭にやさしくふれて、頭皮をゆるめます。強くもむことはありません。お子さんを抱っこしたままでも受けられます。' },
      { type: 'h', text: '受けるには' },
      { type: 'text', text: '予約ができます。空いている時間なら、当日ふらっと来ても受けられます。' },
      {
        type: 'facts',
        items: [
          ['ヘッドセラピー', '20分 1,100円'],
          ['アクセスバーズ', '20分 1,100円'],
        ],
      },
    ],
    source: { date: '2026年12月22日', url: 'https://www.instagram.com/soul_.bloom_lab/p/DhSIzlQEU18/' },
    contact: { label: '主催者のInstagram', url: 'https://www.instagram.com/soul_.bloom_lab/' },
  },
  {
    match: 'imacoco cooking',
    person: 'whisk',
    tone: 'yellow',
    blocks: [{ type: 'text', text: 'おうちのごはんに生かせる料理を、図書館のキッチンで紹介する料理教室です。' }],
    dates: {
      '2027-01-29': {
        status: '満席',
        blocks: [
          { type: 'note', text: '満席のため、予約の受付は終わりました。' },
          { type: 'text', text: 'この日の料理は、スペアリブの煮込みとバターライスです。' },
        ],
      },
    },
    source: { date: '2026年12月17日', url: 'https://www.instagram.com/imacoco_imacocokara/p/DhEf0inzylV/' },
    contact: { label: '主催者のInstagram', url: 'https://www.instagram.com/imacoco_imacocokara/' },
  },
  {
    match: '哲学カフェ',
    person: 'talking',
    blocks: [
      { type: 'text', text: '「哲学」といっても、むずかしい話はしません。その日に集まった人でテーマを決めて、おしゃべりをする会です。' },
      { type: 'h', text: '会の約束' },
      {
        type: 'list',
        items: [
          '人の話を否定せずに聴く',
          '話したくないときは、聴くだけでいい',
          '答えが出なくてもいい',
          '聞いたことは、外で話さない',
        ],
      },
      { type: 'h', text: '参加するには' },
      { type: 'text', text: '主催者のInstagramに、メッセージで申し込んでください。' },
    ],
    source: { date: '2026年11月28日', url: 'https://www.instagram.com/tewatashi_tane/p/DgR_vORE7vn/' },
    contact: { label: '主催者のInstagram', url: 'https://www.instagram.com/tewatashi_tane/' },
  },
  {
    match: '大人の部活(ヨガ)',
    person: 'stretch-out',
    blocks: [
      { type: 'text', text: '体がかたい人も、初めての人も参加できるリラックスヨガです。人と比べず、先生の声に合わせてゆっくり体を動かします。' },
      { type: 'text', text: 'ヨガのあとに、お茶の時間があります。' },
      { type: 'h', text: '持ってくるもの' },
      { type: 'list', items: ['ヨガマットかバスタオル', 'フェイスタオル2枚', '飲み水'] },
      { type: 'text', text: '動きやすい服で来てください。' },
      { type: 'h', text: '参加するには' },
      { type: 'text', text: '主催者のInstagramに、メッセージで申し込んでください。' },
      {
        type: 'facts',
        items: [
          ['参加費', '500円'],
          ['お茶の時間', '300円'],
          ['定員', '8名ほど'],
        ],
      },
    ],
    source: { date: '2026年11月27日', url: 'https://www.instagram.com/tewatashi_tane/p/DgRHbPsT4ep/' },
    contact: { label: '主催者のInstagram', url: 'https://www.instagram.com/tewatashi_tane/' },
  },
  {
    match: 'パンチニードル',
    person: 'punch-needle',
    blocks: [
      { type: 'text', text: '「てわたしのタネ」がひらく、おとなの部活動です。' },
      { type: 'text', text: 'この日のくわしい内容は、主催者のInstagramで確認してください。' },
    ],
    contact: { label: '主催者のInstagram', url: 'https://www.instagram.com/tewatashi_tane/' },
  },
  {
    // ヨガのほかの「大人の部活」
    match: '大人の部活',
    blocks: [
      { type: 'text', text: '「てわたしのタネ」がひらく、おとなの部活動です。ヨガや哲学カフェなど、いろいろな会があります。' },
      { type: 'text', text: 'この日のくわしい内容は、主催者のInstagramで確認してください。' },
    ],
    contact: { label: '主催者のInstagram', url: 'https://www.instagram.com/tewatashi_tane/' },
  },
  // ここから下は、絵だけ決めてあるもの。blocks を書くと、紹介が出る
  { match: '彩り文字', person: 'color-letters', tone: 'yellow' },
  { match: '本好きたち', person: 'tea-time', tone: 'blue' },
  // まだ何も決めていないもの：こころのほけんしつ
];
