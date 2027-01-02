"""ideaboard の設計資料から、公開用の docs/data と docs/assets/faces を作る。

絵は 256px の WebP に変換する。配線・パケット・台紙は clement8 から切り出す。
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
    more = json.loads((ROOT / "tools" / "tsuika.json").read_text("utf8"))   # あとから足した部品と注文。絵は tools/faces
    parts += [{**p, "texture": f"assets/faces/{p['id']}.webp"} for p in more["parts"]]
    (out / "parts.json").write_text(json.dumps(parts, ensure_ascii=False, indent=1), "utf8")
    tidy = json.loads((ROOT / "tools" / "seiton.json").read_text("utf8"))   # 欠番だった12番
    extra = json.loads((ROOT / "tools" / "hosoku.json").read_text("utf8"))["orders"]   # 出題者からの補足
    flow = json.loads((ROOT / "tools" / "junjo.json").read_text("utf8"))   # 応用編の並びと節
    num, section = flow["renumber"], {i: {"section": s["name"]} for s in flow["sections"] for i in s["orders"]}

    def settled(rows):   # ideaboard の番号を読み替えて、応用編を並べ直す
        return [{**r, "id": num.get(r["id"], r["id"]), **({"revisit": num.get(r["revisit"], r["revisit"])} if "revisit" in r else {})} for r in rows]

    def lined(rows):
        return [r for r in rows if r["id"][0] != "E"] + sorted((r for r in rows if r["id"][0] == "E"), key=lambda r: r["id"])
    for n in ("orders", "answers", "benchmarks"):
        d = json.loads((SRC / f"{n}.json").read_text("utf8"))
        if n == "orders":   # 応用編は別の資料にある
            d["orders"] = lined(d["orders"] + settled(json.loads((SRC / "追加注文.json").read_text("utf8"))["orders"]) + more["orders"])
            d["orders"].insert([o["id"] for o in d["orders"]].index("11") + 1, tidy["order"])
            for o in d["orders"]:
                o.update({**section.get(o["id"], {}), **extra.get(o["id"], {})})
            lab = json.loads((ROOT / "tools" / "hikaku.json").read_text("utf8"))   # 写真配信の比較
            d["lab"]["message"] = lab["message"]
        if n == "answers":
            d["answers"].insert([a["id"] for a in d["answers"]].index("11") + 1, tidy["answer"])
            d["answers"] = lined(settled(d["answers"]) + more["answers"])
        (out / f"{n}.json").write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf8")
    layout = json.loads((SRC / "layout.json").read_text("utf8"))
    (out / "notice.json").write_text(json.dumps(layout["notice"], ensure_ascii=False, indent=1), "utf8")
    return parts


def faces(parts):
    out = DOCS / "assets" / "faces"
    out.mkdir(parents=True, exist_ok=True)
    for p in parts:
        own = ROOT / "tools" / "faces" / f"face-{p['id']}.png"
        im = Image.open(own if own.exists() else SRC / "clement" / f"face-{p['id']}.png").convert("RGB")
        im.save(out / f"{p['id']}.webp", quality=88, method=6)


def kit():
    """clement8 のタイルから、画面で使う部分だけを切り出す。"""
    src, out = SRC / "clement8" / "tiles", DOCS / "assets" / "kit"
    out.mkdir(parents=True, exist_ok=True)
    tile = lambda n: Image.open(src / f"{n}.png").convert("RGBA")
    save = lambda im, n: im.save(out / f"{n}.webp", lossless=True, method=6)
    for row, kind in ((1, "request"), (2, "data"), (3, "cue"), (4, "queue")):
        a = tile(f"wire-{row}1")
        if kind == "queue":   # 紫の枠の中でも見えるように、白を混ぜて明るくする
            a = Image.composite(Image.blend(a, Image.new("RGBA", a.size, "white"), 0.42), a, a.getchannel("A"))
            a.putalpha(tile(f"wire-{row}1").getchannel("A"))
        save(a.crop((78, 117, 174, 156)), f"{kind}-body")   # 繰り返して伸ばす胴
        save(a.crop((22, 109, 68, 163)), f"{kind}-cap")     # 出どころの口金
        save(tile(f"wire-{row}4").crop((132, 88, 233, 180)), f"{kind}-plug")
    for name, n in {"blank": 11, "stamp": 12, "ok-hit": 13, "ok": 14, "ng-hit": 23, "ng": 24, "fwd-hit": 43, "fwd": 44}.items():
        save(tile(f"packet-{n}").resize((128, 128), Image.LANCZOS), f"packet-{name}")
    for name, n in {"letter": 11, "ask": 33, "hint": 21, "exp": 42}.items():
        a = tile(f"panel-{n}")
        a = a.crop(a.getbbox())
        save(a.resize((a.width // 2, a.height // 2), Image.LANCZOS), f"panel-{name}")   # 網点が縞にならないよう先に縮める
    save(tile("panel-14").crop((74, 15, 156, 62)), "clip")


if __name__ == "__main__":
    parts = data()
    faces(parts)
    kit()
    print("parts:", len(parts))
