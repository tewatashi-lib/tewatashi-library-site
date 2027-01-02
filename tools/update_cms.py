"""管理画面で公開したニュースとイベントの紹介をFirestoreから読み、サイトのファイルを作り直す。下書きに戻した会と中止の会のしるしも、いっしょに書き出す。

- js/cms-data.js        トップ・一覧・イベントで使う内容
- news/（番号）.html     自分で書いた記事のページ。news.html を型にして作る
- assets/news/（番号）.jpg  公開した記事で使った写真
- assets/news/share-….jpg  記事のリンクを送ったときに出る画像。表紙に、図書館のロゴを付けたもの

- 読むのは、だれでも読める published だけ。鍵はいらない。下書きは読まない（ルールで読めない）
- 決まった項目と、サイトで表示できるブロックだけを書き出す。リンクは https:// だけを通す
- 読めないときは、前のファイルを残して失敗にする
- 前はあったニュースが0件になったときは、前のニュースを残して失敗にする
  （本当に全部やめるときは、--allow-empty を付けて動かす）
- イベントの紹介は、0件になってもよい。サイトは、Googleカレンダーの内容に戻る

公開先へ送る処理は、ここには入れない（.github/workflows/calendar.yml の publish）
"""
import argparse
import base64
import binascii
import html
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from share_image import share_image, share_name

PROJECT = "tewatashi-c9f83"
SITE = Path(__file__).resolve().parent.parent
IMAGES = SITE / "assets" / "images"
HEAD = "// 管理画面で公開した内容から、自動で作られます。手で直しても、次の更新で消えます（tools/update_cms.py）\n"
URL_FORM = re.compile(r'https://[A-Za-z0-9.-]+(:\d+)?([/?#][^\s\\<>"]*)?')
PHOTO_ID = re.compile(r"[A-Za-z0-9]{20}")
PERSON = re.compile(r"person:([a-z0-9-]{1,40}):(red|blue|yellow)")
VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
PAGE_ID = re.compile(r"[A-Za-z0-9-]{1,40}")
JOINER = "\u2060"  # 見えない文字。書いた * を、太字の印とまちがえないようにする


def documents_url(project, host):
    root = f"http://{host}" if host else "https://firestore.googleapis.com"
    return f"{root}/v1/projects/{project}/databases/(default)/documents"


def fetch(project, host, collection, field, now, since=""):
    """now までのものを全部読む。since があれば、その日からのもの。host があるときは、手元のエミュレーターから読む"""
    limit = ("GREATER_THAN_OR_EQUAL", {"stringValue": since}) if since else ("LESS_THAN_OR_EQUAL", {"timestampValue": now.strftime("%Y-%m-%dT%H:%M:%S.%fZ")})
    query = {"structuredQuery": {
        "from": [{"collectionId": collection}],
        "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": limit[0], "value": limit[1]}},
    }}
    request = urllib.request.Request(f"{documents_url(project, host)}:runQuery", json.dumps(query).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=60) as r:
        return [row["document"] for row in json.load(r) if "document" in row]


def seen_until(documents, gone):
    """ここまでの変更は書き出した、という時刻。サイト（cms/src/live.js）は、これより後の変更だけをFirestoreから読む"""
    times = [d.get("fields", {}).get(k, {}).get("timestampValue", "") for k, docs in (("showAt", documents), ("at", gone)) for d in docs]
    parts = lambda t: (t[:19], t[19:].strip(".Z").ljust(9, "0"))  # 秒より細かい桁の数は、そろっていない
    return max(times, key=parts, default="")


def fetch_photo(project, host, photo):
    """公開した記事の写真1枚。読めない写真は None"""
    try:
        with urllib.request.urlopen(f"{documents_url(project, host)}/images/{photo}", timeout=60) as r:
            data = base64.b64decode(json.load(r)["fields"]["data"]["stringValue"], validate=True)
    except urllib.error.HTTPError as e:
        if e.code in (403, 404):
            return None
        raise
    except (KeyError, binascii.Error):
        return None
    return data if data.startswith(b"\xff\xd8\xff") else None


def safe_url(value):
    return value if isinstance(value, str) and len(value) <= 2000 and URL_FORM.fullmatch(value) else ""


# ---- 本文。管理画面の cms/src/content.js の siteBlocks と同じ結果になる（cms/test/content.test.mjs で確かめている）
def items_of(content):
    return [i for i in content if isinstance(i, dict)] if isinstance(content, list) else []


def plain(items):
    return "".join(plain(items_of(i.get("content"))) if i.get("type") == "link" else str(i.get("text") or "") for i in items_of(items))


def is_bold(item):
    return isinstance(item.get("styles"), dict) and item["styles"].get("bold") is True


def markup(items):
    out = ""
    for item in items_of(items):
        if item.get("type") == "link":
            inner = items_of(item.get("content"))
            label = plain(inner)
            href = safe_url(item.get("href"))
            if not href:
                out += label.replace("*", "*" + JOINER)
                continue
            label = label.replace("[", "［").replace("]", "］").replace("\n", " ")
            if not label.strip():
                continue
            href = href.replace("(", "%28").replace(")", "%29").replace("*", "%2A")
            link = f"[{label.replace('*', '*' + JOINER)}]({href})"
            out += f"**{link}**" if all(is_bold(i) for i in inner) else link
        else:
            text = str(item.get("text") or "").replace("*", "*" + JOINER)
            out += "\n".join(f"**{line}**" if line.strip() else line for line in text.split("\n")) if is_bold(item) else text
    return out.strip()


def one_line(items):
    return plain(items).replace("\n", " ").strip()


def size(value):
    return value if type(value) is int and 0 < value < 10000 else 0


def photo_file(photo):
    return f"assets/news/{photo}.jpg"


LISTS = {"bulletListItem": "list", "numberedListItem": "steps"}


def site_blocks(blocks):
    out, last = [], ""
    for block in items_of(blocks):
        kind = block.get("type")
        if kind == "table":
            content = block.get("content")
            rows = items_of(content.get("rows")) if isinstance(content, dict) else []
            cells = [r["cells"] for r in rows if isinstance(r.get("cells"), list) and len(r["cells"]) == 2]
            facts = [[one_line(k), markup(v)] for k, v in cells]
            facts = [f for f in facts if f[0] or f[1]]
            if facts:
                out.append({"type": "facts", "items": facts})
        elif kind == "heading":
            text = one_line(block.get("content"))
            if text:
                big = isinstance(block.get("props"), dict) and block["props"].get("level") == 2
                out.append({"type": "h", "text": text, **({"big": True} if big else {})})
        elif kind == "photo":
            props = block.get("props") if isinstance(block.get("props"), dict) else {}
            photo, caption = str(props.get("image") or ""), text_field(props.get("caption"), 200)
            w, h, no = size(props.get("w")), size(props.get("h")), size(props.get("no"))
            if not PHOTO_ID.fullmatch(photo):
                continue
            out.append({"type": "image", "src": photo_file(photo), "alt": caption, "caption": caption, **({"w": w, "h": h} if w and h else {}), **({"no": no} if no else {})})
        elif kind == "card":
            props = block.get("props") if isinstance(block.get("props"), dict) else {}
            url = safe_url(props.get("url"))
            if not url:
                continue
            out.append({"type": "card", "url": url, "title": text_field(props.get("title"), 200) or re.match(r"https://([^/:?#]+)", url).group(1),
                        **{k: v for k, v in (("text", text_field(props.get("text"), 200)), ("image", safe_url(props.get("image")))) if v}})
        elif kind == "button":
            props = block.get("props") if isinstance(block.get("props"), dict) else {}
            label, url = text_field(props.get("label"), 40), safe_url(props.get("url"))
            if not label or not url:
                continue
            out.append({"type": "button", "label": label, "url": url})
        elif kind == "video":
            props = block.get("props") if isinstance(block.get("props"), dict) else {}
            if not VIDEO_ID.fullmatch(str(props.get("video") or "")):
                continue
            out.append({"type": "video", "id": props["video"]})
        elif kind == "divider":
            out.append({"type": "line"})
        elif kind in ("paragraph", "bulletListItem", "numberedListItem", "notice", "quote"):
            text = markup(block.get("content"))
            if text and kind in LISTS:
                if last == kind and out and out[-1]["type"] == LISTS[kind]:
                    out[-1]["items"].append(text)
                else:
                    out.append({"type": LISTS[kind], "items": [text]})
            elif text:
                out.append({"type": {"notice": "note", "quote": "quote"}.get(kind, "text"), "text": text})
        else:
            continue  # 知らないブロックは捨てる
        last = kind
    return out


def read_news(document):
    """1件を、サイトの形にする。出せないものは None"""
    fields = document.get("fields", {})
    get = lambda name: fields.get(name, {}).get("stringValue", "")
    item = {"id": document["name"].rsplit("/", 1)[-1], "date": get("date"), "title": get("title").strip(), "text": get("text").strip()}
    if get("kind") != "news" or not PAGE_ID.fullmatch(item["id"]):
        return None
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?", item["date"]) or not item["title"]:
        return None
    person = PERSON.fullmatch(get("cover"))
    if person and (SITE / "assets" / "images" / f"person-{person[1]}.webp").exists():
        item["image"] = {"person": person[1], "tone": person[2]}
    elif PHOTO_ID.fullmatch(get("cover")):
        x, y = (min(100, max(0, int(fields.get(k, {}).get("integerValue", 50)))) for k in ("coverX", "coverY"))
        zoom = min(300, int(fields.get("coverZoom", {}).get("integerValue", 100)))
        item["image"] = {"src": photo_file(get("cover")), "x": x, "y": y, **({"zoom": zoom} if zoom > 100 else {})}
    if get("url"):
        item["url"] = safe_url(get("url"))
        return item if item["url"] else None
    try:
        item["blocks"] = site_blocks(json.loads(get("bodyJson") or "[]"))
    except ValueError:
        return None
    return item if item["blocks"] else None


def text_field(value, limit):
    return value.strip()[:limit] if isinstance(value, str) else ""


def seconds_of(document):
    """公開した時刻（秒）。カレンダーと、あとから直したほうを出すため"""
    value = document.get("fields", {}).get("publishedAt", {}).get("timestampValue", "")
    return int(datetime.fromisoformat(value[:19] + "+00:00").timestamp()) if value else 0


def read_event(document):
    """イベントの紹介1件を、サイトの形にする。出せないものは None"""
    fields = document.get("fields", {})
    get = lambda name: fields.get(name, {}).get("stringValue", "")
    names = [v.get("stringValue", "") for v in fields.get("names", {}).get("arrayValue", {}).get("values", [])]
    names = [n for n in names if n]
    try:
        body, buttons, days = (json.loads(get(k) or empty) for k, empty in (("bodyJson", "[]"), ("buttonsJson", "[]"), ("daysJson", "{}")))
    except ValueError:
        return None
    if not names or not isinstance(buttons, list) or not isinstance(days, dict):
        return None
    person = get("person")
    if not re.fullmatch(r"[a-z0-9-]+", person) or not (IMAGES / f"person-{person}.webp").exists():
        person = ""
    dates = {}
    for day, info in sorted(days.items()):
        if not re.fullmatch(r"20\d\d-\d\d-\d\d", day) or not isinstance(info, dict):
            continue
        status, blocks = text_field(info.get("status"), 10), site_blocks(info.get("blocks"))
        item = {**({"status": status} if status else {}), **({"blocks": blocks} if blocks else {})}
        if item:
            dates[day] = item
    links = [{"label": text_field(b.get("label"), 40), "url": safe_url(b.get("url"))} for b in items_of(buttons)]
    return {
        "id": document["name"].rsplit("/", 1)[-1],
        "names": names,
        "base": get("base"),
        "tone": get("tone") if get("tone") in ("red", "blue", "yellow") else "",
        "person": person,
        "blocks": site_blocks(body),
        "buttons": [b for b in links if b["label"] and b["url"]][:3],
        "days": dates,
        **({"at": seconds} if (seconds := seconds_of(document)) else {}),
    }


def read_notice(document):
    """下書きに戻した会か、中止の会のしるし1件。cms/src/content.js の noticeOf と同じ形。下書きの会は、名前を出さない"""
    fields = document.get("fields", {})
    get = lambda name, kind="stringValue", empty="": fields.get(name, {}).get(kind, empty)
    uid, day, state = get("uid"), get("day"), get("state")
    if not uid or not re.fullmatch(r"20\d\d-\d\d-\d\d", day) or state not in ("hidden", "cancelled"):
        return None
    start, end, at = int(get("from", "integerValue", -1)), int(get("to", "integerValue", -1)), get("at", "timestampValue")
    return {
        "uid": uid, "day": day, "series": get("series", "booleanValue", False), "held": get("held", "booleanValue", False), "n": int(get("n", "integerValue", 0)),
        "at": int(datetime.fromisoformat(at[:19] + "+00:00").timestamp()) if at else 0,
        **({"state": "cancelled", "event": {"title": get("title"), "time": [start, end] if 0 <= start < end else None}} if state == "cancelled" and get("title") else {}),
    }


def fetch_notices(project, host, now, before):
    """今日からの、下書きに戻した会と中止の会。読めないときは、前のものを使う（ニュースの更新は止めない）"""
    today = (now + timedelta(hours=9)).date().isoformat()
    try:
        found = [n for n in map(read_notice, fetch(project, host, "notices", "day", now, today)) if n]
    except urllib.error.HTTPError as e:
        print(f"下書き・中止のしるしを読めませんでした（{e.code}）。前のものを使います", file=sys.stderr)
        found = [n for n in before.get("notices", []) if n["day"] >= today]
    return sorted(found, key=lambda n: (n["day"], n["uid"]))


def build(documents):
    news, events = [], []
    for document in documents:
        created = document.get("fields", {}).get("createdAt", {}).get("timestampValue", "")
        is_event = document.get("fields", {}).get("kind", {}).get("stringValue") == "event"
        item = read_event(document) if is_event else read_news(document)
        if item and is_event:
            events.append((created, item["id"], item))
        elif item:
            news.append((item["date"], created, item))
        else:
            print(f"出せない記事を飛ばしました: {document.get('name', '').rsplit('/', 1)[-1]}", file=sys.stderr)
    news.sort(key=lambda n: n[:2], reverse=True)  # 新しい月から。同じ月は、あとに作ったものから
    events.sort(key=lambda e: e[:2])
    return [item for _, _, item in news], [item for _, _, item in events]


# ---- 記事のページ。文章の形は js/post.js の blocksHtml と同じ結果になる（cms/test/content.test.mjs で確かめている）
def esc(value):
    return re.sub(r"[&<>\"']", lambda m: f"&#{ord(m.group())};", str(value))


def rich(text):
    out = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", esc(text))
    out = re.sub(r"\[([^\]]+)\]\((https://[^)\s]+)\)", r'<a href="\2" target="_blank" rel="noopener">\1</a>', out)
    return out.replace("\n", "<br>")


def photo_html(b):
    wh = f' width="{b["w"]}" height="{b["h"]}"' if b.get("w") else ""
    caption = f"<figcaption>{esc(b['caption'])}</figcaption>" if b.get("caption") else ""
    return f'<figure><img src="{esc(b["src"])}" alt="{esc(b.get("alt") or "")}"{wh}>{caption}</figure>'


def card_html(b):
    text = f"<span>{esc(b['text'])}</span>" if b.get("text") else ""
    image = f'<img src="{esc(b["image"])}" alt="" loading="lazy" referrerpolicy="no-referrer">' if b.get("image") else ""
    host = re.match(r"https://([^/:?#]+)", b["url"]).group(1)
    return f'<a class="post-card" href="{esc(b["url"])}" target="_blank" rel="noopener"><b>{esc(b["title"])}</b>{text}<small>{esc(host)}</small>{image}</a>'


HOME = "https://tewatashi-lib.com/"
INSTA_MARK = '<svg class="insta-mark" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"></rect><circle cx="12" cy="12" r="4.2"></circle><circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" stroke="none"></circle></svg>'
INSTA = re.compile(r"https?://(www\.)?(instagram\.com|ig\.me)/")


def button_html(b):
    """記事の下のボタン。このサイトの中のページは、同じ画面で開く"""
    if b["url"].startswith(HOME):
        link = f'<a class="btn" href="{esc(b["url"][len(HOME):] or "./")}">{esc(b["label"])}</a>'
    else:
        link = f'<a class="btn" href="{esc(b["url"])}" target="_blank" rel="noopener">{INSTA_MARK if INSTA.match(b["url"]) else ""}{esc(b["label"])}</a>'
    return f'<div class="post-foot">{link}</div>'


BLOCK = {
    "text": lambda b: f"<p>{rich(b['text'])}</p>",
    "h": lambda b: ('<h3 class="post-big">' if b.get("big") else "<h3>") + f"{esc(b['text'])}</h3>",
    "list": lambda b: "<ul>" + "".join(f"<li>{rich(t)}</li>" for t in b["items"]) + "</ul>",
    "steps": lambda b: "<ol>" + "".join(f"<li>{rich(t)}</li>" for t in b["items"]) + "</ol>",
    "quote": lambda b: f"<blockquote>{rich(b['text'])}</blockquote>",
    "line": lambda b: "<hr>",
    "video": lambda b: f'<div class="post-video"><iframe src="https://www.youtube-nocookie.com/embed/{esc(b["id"])}" title="YouTubeの動画" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>',
    "facts": lambda b: "<dl>" + "".join(f"<div><dt>{esc(k)}</dt><dd>{rich(v)}</dd></div>" for k, v in b["items"]) + "</dl>",
    "note": lambda b: f'<p class="post-note">{rich(b["text"])}</p>',
    "image": photo_html,
    "card": card_html,
    "button": button_html,
}


def blocks_html(blocks):
    return "".join(BLOCK[b["type"]](b) for b in blocks)


def day_label(date):
    y, m, *d = (int(n) for n in date.split("-"))
    return f"{y}年{m}月" + (f"{d[0]}日" if d else "")


def cover_html(image):
    if image.get("person"):
        return f'<div class="art-cover is-person tone-{image["tone"]}"><img class="person" src="assets/images/person-{image["person"]}.webp" alt=""></div>'
    x, y = image["x"], image["y"]
    if image.get("zoom"):
        return f'<div class="art-cover is-zoom"><img src="{image["src"]}" alt="" style="object-position:{x}% {y}%;transform:scale({image["zoom"] / 100:g});transform-origin:{x}% {y}%"></div>'
    return f'<img class="art-cover" src="{image["src"]}" alt="" style="object-position:{x}% {y}%">'


def lead_of(blocks, limit):
    """一覧と、リンクを送ったときに出す、はじめの文章"""
    text = " ".join(b["text"] for b in blocks if b["type"] in ("text", "note"))
    text = re.sub(r"\[([^\]]+)\]\(https://[^)\s]+\)", r"\1", text).replace("**", "").replace(JOINER, "").replace("\n", " ")
    return text if len(text) <= limit else text[:limit].rstrip() + "…"


def article_page(template, item, share=""):
    """share は、リンクを送ったときに出る画像。ないときは、図書館の画像のまま"""
    title = f'{item["title"]}｜北習志野てわたし図書館'
    lead = item["text"] if not item["blocks"] else lead_of(item["blocks"], 110) or item["text"] or item["title"]
    attr = lambda v: html.escape(v, quote=True)
    page = template.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="../">', 1)  # 1つ下の置き場所なので、リンクは上から数える
    page = re.sub(r"<title>.*?</title>", lambda _: f"<title>{attr(title)}</title>", page, count=1)
    for name, value in (('property="og:title"', title), ('name="description"', lead), ('property="og:description"', lead), ('property="og:type"', "article")):
        page = re.sub(rf'<meta {name} content="[^"]*">', lambda _: f'<meta {name} content="{attr(value)}">', page, count=1)
    if share:
        page = page.replace("assets/images/ogp.jpg", share)
    main_html = f'''<main class="art" data-id="{item["id"]}">
<p class="art-back"><a href="news.html">てわたし便り</a></p>
<h1>{esc(item["title"])}</h1>
<p class="art-date">{day_label(item["date"])}</p>
{cover_html(item["image"]) if item.get("image") else ""}
<div class="post">{blocks_html(item["blocks"])}</div>
</main>
<aside class="art-more" id="news-more" hidden><h2 class="heading">ほかの記事</h2><ul class="arts"></ul><p><a class="btn" href="news.html">記事の一覧</a></p></aside>'''
    page, count = re.subn(r"<!--一覧-->.*<!--/一覧-->", lambda _: main_html, page, count=1, flags=re.S)
    if count != 1 or 'class="page-news' not in page:
        raise SystemExit("news.html の形が変わっていて、記事のページを作れませんでした")
    return page.replace('class="page-news', 'class="page-art', 1)


def write(path, content):
    """中身が変わったときだけ書く。途中で止まっても、前のファイルがこわれないようにする"""
    data = content.encode() if isinstance(content, str) else content
    if path.exists() and path.read_bytes() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_bytes(data)
    temp.replace(path)


def bodies(item):
    """本文と、イベントの「この日だけ」の本文"""
    return [i["blocks"] for i in (item, *item.get("days", {}).values()) if i.get("blocks")]


def photos_in(item):
    return [b["src"] for blocks in bodies(item) for b in blocks if b["type"] == "image"] + ([item["image"]["src"]] if item.get("image", {}).get("src") else [])


def write_share(root, item):
    """リンクを送ったときに出る画像を作り、置き場所を返す。作れない写真のときは、写真をそのまま使う"""
    image = item.get("image")
    if not image:
        return ""
    src = f"assets/news/{share_name(image)}"
    if not (root / src).exists():
        try:
            write(root / src, share_image(image, root))
        except (OSError, ValueError, SyntaxError) as e:
            print(f"ロゴ入りの画像を作れませんでした: {item['id']} {e}", file=sys.stderr)
            return image.get("src", "")
    return src


def read_before(path):
    """前に書き出した内容。まだなければ空"""
    if not path.exists():
        return {}
    found = re.search(r"^window\.TEWATASHI_CMS = (\{.*\});$", path.read_text(encoding="utf-8"), re.M | re.S)
    if not found:
        raise SystemExit("前の js/cms-data.js を読めませんでした。手で直していないか確認してください")
    return json.loads(found.group(1))


def main():
    parser = argparse.ArgumentParser(description="公開中のニュースとイベントの紹介を、サイトのファイルに書き出す")
    parser.add_argument("--root", type=Path, default=SITE, help="書き出す場所")
    parser.add_argument("--allow-empty", action="store_true", help="0件でも書き出す")
    args = parser.parse_args()
    out, pages, photos = args.root / "js" / "cms-data.js", args.root / "news", args.root / "assets" / "news"
    host = os.environ.get("FIRESTORE_EMULATOR_HOST", "")
    project = "demo-tewatashi" if host else PROJECT
    before = read_before(out)
    try:
        now = datetime.now(timezone.utc) - timedelta(seconds=0 if host else 10)  # 時計の少しのずれで断られないようにする
        documents = fetch(project, host, "published", "showAt", now)
        seen = seen_until(documents, fetch(project, host, "gone", "at", now))
        news, events = build(documents)
        notices = fetch_notices(project, host, now, before)
        # 写真。番号と中身の組は変わらないので、前に書き出したものは読まない
        for src in {s for item in news + events for s in photos_in(item)}:
            if (args.root / src).exists():
                continue
            data = fetch_photo(project, host, Path(src).stem)
            if data:
                write(args.root / src, data)
                continue
            print(f"読めない写真を飛ばしました: {src}", file=sys.stderr)
            for item in news + events:
                for blocks in bodies(item):
                    blocks[:] = [b for b in blocks if b.get("src") != src]
                if item.get("image", {}).get("src") == src:
                    del item["image"]
    except (OSError, ValueError) as e:
        raise SystemExit(f"Firestoreを読めませんでした。前のファイルを残します: {e}")
    if not documents and not notices and not before and not args.allow_empty:
        print("公開中のものは、まだありません。サイトは js/data.js のニュースと、カレンダーの内容を出します")
        return
    lost = bool(before.get("news")) and not news and not args.allow_empty
    template = (SITE / "news.html").read_text(encoding="utf-8")
    shares = {n["id"]: write_share(args.root, n) for n in news if "blocks" in n}
    articles = {f'{n["id"]}.html': article_page(template, n, shares[n["id"]]) for n in news if "blocks" in n}
    for name, page in articles.items():
        write(pages / name, page)
    # 目次と一覧には、本文のかわりに、はじめの文章だけを入れる
    short = [{**{k: v for k, v in n.items() if k != "blocks"}, **({"lead": lead_of(n["blocks"], 80)} if "blocks" in n else {})} for n in news]
    if lost:
        short, seen = before["news"], before.get("seen", "")
    # news は、一度も公開していないあいだは入れない。サイトは js/data.js のニュースを出す
    data = {**({"news": short} if short or "news" in before else {}), "events": events, **({"notices": notices} if notices else {})}
    lists = ",\n".join(f'  "{k}": [' + ",".join("\n    " + json.dumps(n, ensure_ascii=False) for n in v) + ("\n  ]" if v else "]") for k, v in data.items())
    write(out, f"{HEAD}window.TEWATASHI_CMS = {{\n  \"seen\": {json.dumps(seen)},\n{lists}\n}};\n")
    if lost:
        raise SystemExit("公開中のニュースが0件です。前のニュースを残しました。全部やめるときは --allow-empty を付けてください")
    # 公開をやめた記事のページと、使わなくなった写真を片づける。この2つの置き場所には、ここで作ったものだけがある
    used = {Path(s).name for item in news + events for s in photos_in(item)} | {Path(s).name for s in shares.values()}
    for path in [p for p in pages.glob("*.html") if p.name not in articles] + [p for p in photos.glob("*.jpg") if p.name not in used]:
        path.unlink()
    print(f"ニュース{len(news)}件（記事のページ{len(articles)}件）、イベントの紹介{len(events)}件を書き出しました")


if __name__ == "__main__":
    main()
