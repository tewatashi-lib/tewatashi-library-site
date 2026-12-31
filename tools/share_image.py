"""LINEなどでリンクを送ったときに出る画像。上に写真かイラスト、下の白い帯の真ん中に横のロゴ。

- 記事の画像は、tools/update_cms.py が、公開した記事ごとに自動で作る
- 図書館の画像（assets/images/ogp.jpg）を作り直すとき: python3 tools/share_image.py
- 形を変えたら、VERSION を1つ増やし、cms/src/admin.css の .ad-look-pic も同じに直す
"""
import hashlib
import io
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

IMAGES = Path(__file__).resolve().parent.parent / "assets" / "images"
VERSION = 1
SIZE, EDGE, PHOTO, ROUND, LOGO = (1200, 630), 26, (1148, 476), 14, 440
TONES = {"red": "#cf451a", "blue": "#4f7090", "yellow": "#f2b632"}  # css/style.css の .tone- と同じ


def share_name(image):
    """表紙が変わると、名前も変わる。送った先に、前の画像が残らないようにする"""
    key = json.dumps([VERSION, image], sort_keys=True).encode()
    return f"share-{hashlib.sha256(key).hexdigest()[:16]}.jpg"


def photo_part(source, x=50, y=50, zoom=100):
    """サイトの表紙と同じ決まりで切り取る（object-position と、同じ場所を中心にした拡大）"""
    source = ImageOps.exif_transpose(source).convert("RGB")
    width, height = PHOTO
    scale = max(width / source.width, height / source.height) * zoom / 100
    wide, high = min(source.width, width / scale), min(source.height, height / scale)  # 端数で、写真の外に出ないようにする
    left, top = (source.width - wide) * x / 100, (source.height - high) * y / 100
    return source.resize(PHOTO, Image.LANCZOS, box=(left, top, min(source.width, left + wide), min(source.height, top + high)))


def person_part(person, tone):
    part = Image.new("RGB", PHOTO, TONES[tone])
    drawn = ImageOps.contain(Image.open(IMAGES / f"person-{person}.webp").convert("RGBA"), (int(PHOTO[0] * 0.7), int(PHOTO[1] * 0.9)), Image.LANCZOS)
    space = PHOTO[1] - drawn.height
    part.paste(drawn, ((PHOTO[0] - drawn.width) // 2, space if "whisk" in person else space // 2), drawn)  # 腰から下のない絵は、下の端に付ける
    return part


def share_jpeg(part):
    page = Image.new("RGB", SIZE, "white")
    mask = Image.new("L", (PHOTO[0] * 4, PHOTO[1] * 4))
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, mask.width - 1, mask.height - 1), ROUND * 4, fill=255)
    page.paste(part, (EDGE, EDGE), mask.resize(PHOTO, Image.LANCZOS))
    logo = Image.open(IMAGES / "logo-wide.png").convert("RGBA")
    logo = logo.resize((LOGO, round(LOGO * logo.height / logo.width)), Image.LANCZOS)
    band = EDGE + PHOTO[1]
    page.paste(logo, ((SIZE[0] - LOGO) // 2, band + (SIZE[1] - band - logo.height) // 2), logo)
    out = io.BytesIO()
    page.save(out, "JPEG", quality=88, optimize=True)
    return out.getvalue()


def share_image(image, root):
    """image は、記事の表紙（tools/update_cms.py の item["image"]）"""
    if image.get("person"):
        return share_jpeg(person_part(image["person"], image["tone"]))
    with Image.open(root / image["src"]) as source:
        return share_jpeg(photo_part(source, image["x"], image["y"], image.get("zoom", 100)))


if __name__ == "__main__":
    with Image.open(IMAGES / "hero.jpg") as hero:
        (IMAGES / "ogp.jpg").write_bytes(share_jpeg(photo_part(hero)))
    print("assets/images/ogp.jpg を作りました")
