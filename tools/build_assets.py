"""ideaboard の設計資料から、公開用の docs/data と docs/assets/faces を作る。

絵は 256px の WebP に変換する。
"""
import json, shutil
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "ideaboard"
DOCS = ROOT / "docs"


def data():
    out = DOCS / "data"
    out.mkdir(parents=True, exist_ok=True)
    parts = json.loads((SRC / "parts.json").read_text("utf8"))
    for p in parts:
        p["texture"] = f"assets/faces/{p['id']}.webp"
    # parts.json に無い支給品。絵は face-ca.png
    parts.append({
        "id": "ca", "name": "教材用認証局", "label": "CA", "group": "名前と証明書",
        "texture": "assets/faces/ca.webp",
        "lesson": "申請した名前を確かめて証明書を出す役。この教材だけで通用する架空の認証局。",
    })
    (out / "parts.json").write_text(json.dumps(parts, ensure_ascii=False, indent=1), "utf8")
    for n in ("orders", "answers"):
        d = json.loads((SRC / f"{n}.json").read_text("utf8"))
        (out / f"{n}.json").write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf8")
    layout = json.loads((SRC / "layout.json").read_text("utf8"))
    (out / "notice.json").write_text(json.dumps(layout["notice"], ensure_ascii=False, indent=1), "utf8")
    return parts


def faces(parts):
    out = DOCS / "assets" / "faces"
    out.mkdir(parents=True, exist_ok=True)
    for p in parts:
        im = Image.open(SRC / "clement" / f"face-{p['id']}.png").convert("RGB")
        im.save(out / f"{p['id']}.webp", quality=88, method=6)


def icon():
    """アプリの印。製品の絵は使わず、閲覧端末の絵から切り出す。"""
    im = Image.open(SRC / "clement" / "face-webui.png").convert("RGB").crop((28, 0, 228, 200))
    im.resize((180, 180), Image.LANCZOS).save(DOCS / "assets" / "icon.png", optimize=True)


if __name__ == "__main__":
    parts = data()
    faces(parts)
    icon()
    print("parts:", len(parts))
