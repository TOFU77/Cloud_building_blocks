"""研究・分析用データ（docs/open-data/）、解説ページ（docs/guide/）、sitemap.xml を作る。

    python tools/open_data.py          作り直す（node が要る）
    python tools/open_data.py --check  いまの教材と一致しているかだけを見る

画面が読む docs/data/ とは別に書き出す。公開する列は tables() に挙げた分だけ。
"""
import json, subprocess, sys, tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import guide
from open_data_core import DIR, export, inspect, jsonld, page_body, sitemap, write, esc

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
BASE = "https://tofu77.github.io/Cloud_building_blocks/"
DATE = "2027-01-01"   # 注文・判定・部品のどれかを変えたら直す
VARIANTS = {"start": "注文が届いたときの机。まだ合格しない", "reference": "構成例。合格する", "alternative": "別解。合格する", "fault1": "構成例に、一つ目の故障を入れたもの", "fault2": "構成例に、二つ目の故障を入れたもの"}
CHAPTER = {"AWS移行編": "移行編"}


def load(name):
    return json.loads((DOCS / "data" / f"{name}.json").read_text("utf8"))


def tables(X):
    orders, answers, bench, catalogue = load("orders"), load("answers"), load("benchmarks"), load("parts")
    ans, P, L = {a["id"]: a for a in answers["answers"]}, X["parts"], X["looks"]
    cid = lambda c: f'{c["order"]}-{c["variant"]}'
    C, names = X["circuits"], {p["id"]: p for p in catalogue}
    ids = {cid(c) for c in C}
    nodes = lambda c: {n["id"]: n for n in c["nodes"]}
    return [
        {"name": "orders", "title": "注文", "about": "一件が一つの課題。教材の利用者は、依頼の手紙を読み、部品と線で仕組みを組んで試験に合格させる。",
         "fields": [("order_id", "注文番号。01〜12は基礎編、M01〜M12は移行編、EX01〜EX18は応用編"), ("chapter", "章"), ("section", "応用編の中の目的別の節。ほかの章は値なし"), ("title", "題名"), ("client", "依頼主"), ("sender", "手紙の差出人"),
                    ("message", "依頼の手紙"), ("previous_order_id", "机を引き継ぐ前の注文。独立した注文は値なし"), ("introduced_part_ids", "この注文で初めて扱う部品。応用編は値なし"),
                    ("trial", "行う試験の要約"), ("criteria", "合格条件"), ("reflection", "合格のあとに投げかける問い"), ("reference_text", "構成例の説明"), ("alternative_text", "別解の説明。試験できる別解があるとは限らない")],
         "rows": [{"order_id": o["id"], "chapter": CHAPTER.get(o["chapter"], o["chapter"]), "section": o.get("section"), "title": o["title"], "client": o["client"], "sender": o["sender"], "message": o["message"],
                   "previous_order_id": o.get("previous"), "introduced_part_ids": o.get("introduced") or None, "trial": o["trial"], "criteria": o["criteria"], "reflection": o["reflection"],
                   "reference_text": ans[o["id"]]["solution"], "alternative_text": ans[o["id"]]["alternative"]} for o in orders["orders"]]},
        {"name": "circuits", "title": "回路", "about": "一件が一つの構成。部品は nodes、線は edges にあり、circuit_id でつなぐ。同じ注文の構成例と故障入りを比べると、故障の箇所が差分として取り出せる。",
         "fields": [("circuit_id", "回路番号。注文番号と種類をつないだもの"), ("order_id", "注文番号"), ("variant", "種類。" + "、".join(f"{k}＝{v}" for k, v in VARIANTS.items())),
                    ("passed", "この注文の試験と、続けて守るべき前の注文の試験の両方に合格すれば true"), ("broken_order_ids", "合格しなくなった前の注文。無ければ値なし"), ("node_count", "部品の数"), ("edge_count", "線の数")],
         "rows": [{"circuit_id": cid(c), "order_id": c["order"], "variant": c["variant"], "passed": c["passed"], "broken_order_ids": c["broken"] or None, "node_count": len(c["nodes"]), "edge_count": len(c["edges"])} for c in C]},
        {"name": "nodes", "title": "回路の部品", "about": "一件が、ある回路に置かれた一つの部品。",
         "fields": [("circuit_id", "回路番号"), ("node_id", "回路の中での番号。circuit_id と組で一意"), ("part_id", "部品の種類"), ("tag", "同じ種類を区別する札（写真入り、監視機など）"),
                    ("host_node_id", "載っている部品。何にも載っていなければ値なし"), ("given", "注文と一緒に届き、外せない部品なら true"), ("settings", "はじめの状態から変えた設定。setting_key=option の並び。変えていなければ値なし"),
                    ("x", "部品の中心の横の位置（マス、左端が0）。合否が置き場所で決まる注文12だけに入れ、ほかは値なし"), ("y", "部品の中心の縦の位置（マス、奥が0）。xと同じく注文12だけ")],
         "rows": [{"circuit_id": cid(c), "node_id": n["id"], "part_id": n["part"], "tag": n["tag"], "host_node_id": n["host"], "given": n["given"],
                   "settings": [f"{k}={v}" for k, v in sorted(n["cfg"].items()) if P[n["part"]]["initial"].get(k) != v] or None, "x": n["x"], "y": n["y"]} for c in C for n in c["nodes"]]},
        {"name": "edges", "title": "回路の線", "about": "一件が一本の線。向きは、頼む側から頼まれる側。",
         "fields": [("circuit_id", "回路番号"), ("edge_id", "回路の中での番号。circuit_id と組で一意"), ("from_node_id", "頼む側"), ("to_node_id", "頼まれる側"),
                    ("from_part_id", "頼む側の部品の種類"), ("to_part_id", "頼まれる側の部品の種類"), ("port", "端子の種類。request＝通信、data＝物（ファイルや記録）"),
                    ("role", "線の役割。" + "、".join(f'{k}＝{v["name"]}（{v["text"]}）' for k, v in L.items()) + "。部品の組から機械的に決めた分類"), ("crosses_machine", "別の機械や、単独の部品へ渡る線なら true")],
         "rows": [{"circuit_id": cid(c), "edge_id": e["id"], "from_node_id": e["from"], "to_node_id": e["to"], "from_part_id": nodes(c)[e["from"]]["part"], "to_part_id": nodes(c)[e["to"]]["part"],
                   "port": e["kind"], "role": e["look"], "crosses_machine": e["over"]} for c in C for e in c["edges"]]},
        {"name": "checks", "title": "試験の判定", "about": "一件が、ある回路に対する一つの合格条件の判定。症状と調べる場所は、教材が示す手がかり。",
         "fields": [("circuit_id", "回路番号"), ("check_no", "判定の順番"), ("label", "合格条件"), ("passed", "満たせば true"), ("result", "観測された結果"), ("symptom", "起きていること。合格なら値なし"),
                    ("look_at", "調べる場所。合格なら値なし"), ("suspect", "関係する部品と設定。合格なら値なし"), ("suspect_node_id", "関係する部品の node_id。特定しない場合と合格は値なし")],
         "rows": [{"circuit_id": cid(c), "check_no": k + 1, "label": x["label"], "passed": x["ok"], "result": x["got"], "symptom": x["symptom"], "look_at": x["where"], "suspect": x["fix"],
                   "suspect_node_id": x["at"] if x["at"] in nodes(c) else None} for c in C for k, x in enumerate(c["checks"])]},
        {"name": "events", "title": "試験の記録", "about": "一件が、試験の中で起きた一つの出来事。この注文の試験だけの記録で、前の注文の再試験は含まない。",
         "fields": [("circuit_id", "回路番号"), ("step", "順番"), ("clock", "教材の中の時刻か場面"), ("text", "起きたこと"), ("outcome", "ok＝正常、expected＝起きて構わない拒否や停止、failed＝故障"),
                    ("is_reply", "返事として線を逆向きに戻る出来事なら true"), ("edge_ids", "通った線。無ければ値なし"), ("node_id", "起きた部品。線の上の出来事は値なしのことがある")],
         "rows": [{"circuit_id": cid(c), "step": k + 1, "clock": e["clock"], "text": e["text"], "outcome": "ok" if e["ok"] else "expected" if e["soft"] else "failed", "is_reply": e["back"],
                   "edge_ids": e["via"] or None, "node_id": e["at"] if e["at"] in nodes(c) else None} for c in C for k, e in enumerate(c["log"])]},
        {"name": "faults", "title": "故障", "about": "一件が、構成例に一つだけ入れた誤り。誤りを入れた回路とその試験結果は circuit_id で引ける。",
         "fields": [("fault_id", "故障番号"), ("order_id", "注文番号"), ("circuit_id", "故障を入れた回路の番号"), ("type", "分類の記号"), ("type_name", "分類の名前"), ("wrong", "入れた誤り"), ("symptom", "現れる症状"), ("probe", "確かめ方"), ("fix", "直し方")],
         "rows": [{"fault_id": f'{a["id"]}-F{k + 1}', "order_id": a["id"], "circuit_id": next(i for i in [f'{a["id"]}-fault{k + 1}'] if i in ids), "type": f["type"], "type_name": answers["types"][f["type"]],
                   **{q: f[q] for q in ("wrong", "symptom", "probe", "fix")}} for a in answers["answers"] for k, f in enumerate(a["failures"])]},
        {"name": "parts", "title": "部品", "about": "一件が一種類の部品。製品やサービスの働きを、教材のために単純にしたもの。",
         "fields": [("part_id", "部品の種類"), ("name", "名前"), ("category", "教材での分類"), ("role", "何をするか。注文に出てこない部品は値なしのことがある"), ("lesson", "学ぶときの要点"), ("used_in_orders", "回路か部品棚に出てくれば true。false は一覧にあるだけの部品"),
                    ("mounts_on", "載せる相手の種類。単独で置ける部品は値なし。machine＝機械、runtime＝Python か Node.js、ほかは部品の種類"), ("accepts_part_ids", "載せられる部品"), ("sends", "線を出せる端子（request、data）"), ("receives", "線を受けられる端子")],
         "rows": [{"part_id": p["id"], "name": p["name"], "category": p["group"], "role": (q := P.get(p["id"], {})).get("role"), "lesson": p["lesson"], "used_in_orders": q.get("used", False), "mounts_on": q.get("mount"),
                   "accepts_part_ids": q.get("accepts") or None, "sends": q.get("out") or None, "receives": q.get("in") or None} for p in catalogue]},
        {"name": "settings", "title": "部品の設定", "about": "一件が、ある設定の一つの選択肢。",
         "fields": [("part_id", "部品の種類"), ("setting_key", "設定の記号。nodes の settings に対応"), ("setting_label", "設定の名前"), ("option", "選択肢の記号"), ("option_label", "選択肢の意味"), ("is_initial", "置いた直後の値なら true"), ("is_permission", "通す相手や公開範囲を決める設定なら true")],
         "rows": [{"part_id": p, "setting_key": s["key"], "setting_label": s["label"], "option": v, "option_label": t, "is_initial": P[p]["initial"][s["key"]] == v, "is_permission": s["grant"]} for p in P if p in names for s in P[p]["cfg"] for v, t in s["options"]]},
        {"name": "migration_costs", "title": "移行の費用と性能", "about": "一件が移行編の一つの注文。費用は一月あたりの教材点で、円やドルではない。",
         "fields": [("order_id", "注文番号"), ("normal_before", "通常の月の費用、移す前"), ("normal_after", "通常の月の費用、移した後"), ("busy_before", "混み合う月の費用、移す前"), ("busy_after", "混み合う月の費用、移した後"),
                    ("metric", "比べる性能の名前と単位"), ("metric_before", "性能、移す前"), ("metric_after", "性能、移した後")],
         "rows": [{"order_id": g["id"], "normal_before": g["before_cost"][0], "normal_after": g["after_cost"][0], "busy_before": g["before_cost"][1], "busy_after": g["after_cost"][1], "metric": g["metric"], "metric_before": g["before"], "metric_after": g["after_value"]} for g in bench["stages"]]},
    ]


def info(X, T):
    n = {t["name"]: len(t["rows"]) for t in T}
    return {
        "base": BASE, "name": "cloud-building-blocks", "title": "システム構成の教材データ：回路と故障と試験結果", "repository": "https://github.com/TOFU77/Cloud_building_blocks",
        "description": f'システム構成を学ぶ教材の課題{n["orders"]}件について、構成例・別解・故障を入れた構成など{n["circuits"]}の回路を、部品と線の組として書き出し、試験の判定と記録を付けたデータです。故障の分類、症状、直し方も含みます。',
        "data_date": DATE, "data_date_note": "注文・部品・判定の内容を最後に変えた日",
        "license_scope": "作者の課題文、解説、故障の分類、部品の説明、構成と試験結果のデータ", "license_excluded": "製品名・サービス名などの第三者の権利、プログラム",
        "excluded": ["利用者の遊び方や進みぐあいの記録（教材は、利用者の情報を集めていません）", "部品の絵と、注文12を除く回路の、盤の上での置き場所", "別枠の「写真配信の比較」", "試験を行うプログラム（リポジトリで読めますが、利用条件の対象外です）"],
        "notes": [("実測ではない", "判定、時刻、件数、費用、性能は、教材のシミュレーターが決まりに従って出した値です。実際の製品を測ったものではありません。"),
                  ("故障の数", "故障は、構成例に一つずつ人が選んで入れたものです。現場で起きる頻度を表しません。"),
                  ("始まりの回路", "start は、前の注文を構成例で終えた人の机です。合格しないのは未完成だからで、故障を入れたものとは区別してください。"),
                  ("回路どうしの重なり", "基礎編と移行編は前の注文の机を引き継ぎます。隣り合う注文の回路は大部分が同じなので、独立した標本として数えないでください。"),
                  ("拒否", "events の expected は、権限のない人を断るなど、起きてよい出来事です。failed と分けて扱ってください。"),
                  ("別解", "alternative が無い注文は、試験できる別解を教材が用意していないものです。別解が存在しないという意味ではありません。")],
        "cross": "同じ作者が配布している、ほかの題材のデータです。このデータと番号でつながってはいません。",
        "marks": load("notice")["attribution"],
        "example": f'''
# 構成例と、故障を入れた回路の差を取り出す（Python、標準ライブラリだけ）
import json, urllib.request
get = lambda name: json.load(urllib.request.urlopen(f"{BASE}{DIR}/{{name}}.json"))["records"]
nodes, edges = get("nodes"), get("edges")
def parts(c):
    return {{(n["node_id"], n["host_node_id"], n["x"], n["y"], tuple(n["settings"] or [])) for n in nodes if n["circuit_id"] == c}}
def lines(c):
    return {{(e["from_node_id"], e["to_node_id"], e["port"]) for e in edges if e["circuit_id"] == c}}
for f in get("faults"):
    good, bad = f["order_id"] + "-reference", f["circuit_id"]
    print(f["fault_id"], f["wrong"], parts(bad) - parts(good), lines(good) ^ lines(bad))

# 保存する
curl -O {BASE}{DIR}/faults.csv''',
    }


def page(I, T, out):
    url, title = f"{BASE}{DIR}/", "研究・分析用データ｜Cloud building blocks"
    return f'''<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#03034b">
<title>{title}</title>
<meta name="description" content="{esc(I["description"])}">
<link rel="canonical" href="{url}">
<link rel="icon" type="image/png" sizes="32x32" href="../assets/favicon-32.png">
<link rel="apple-touch-icon" href="../assets/apple-touch-icon.png">
<link rel="stylesheet" href="page.css">
{jsonld(I, T)}
</head>
<body>
<header><a href="../">Cloud building blocks</a><span>個人制作の非公式教材</span></header>
<main>
{page_body(out, I, T)}
</main>
<footer><a href="../">教材を開く</a>　<a href="../guide/">解説の一覧</a></footer>
</body>
</html>
'''


def build(docs):
    X = json.loads(subprocess.run(["node", str(ROOT / "tools/export_circuits.mjs")], capture_output=True, check=True).stdout.decode("utf8"))
    T = tables(X)
    I, out = info(X, T), Path(docs) / DIR
    export(out, I, T)
    write(out / "index.html", page(I, T, out))
    guide.build(docs, BASE)
    sitemap(Path(docs) / "sitemap.xml", [BASE, *guide.urls(BASE), f"{BASE}{DIR}/"])


if __name__ == "__main__":
    if "--check" not in sys.argv:
        build(DOCS)
    same = lambda p: p.read_bytes().replace(b"\r\n", b"\n") if p.exists() else None
    with tempfile.TemporaryDirectory() as d:
        build(d)
        err = [f"作り直しと違う: {p.name}" for p in Path(d).rglob("*") if p.is_file() and same(p) != same(DOCS / p.relative_to(d))]
    err += inspect(DOCS, BASE)[0]
    print("\n".join(err) or "ok")
    sys.exit(bool(err))
