"""docs/index.html の読み込み先に、中身から作った印（?v=…）を付ける。

GitHub Pages はファイルを10分間使い回すよう指定するので、印がないと更新直後に新旧の版が混ざる。
docs/js か docs/css を変えたら、公開の前に実行する（忘れると tests/stamp.test.js が失敗する）。
"""
import hashlib, json, re
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"


def mark(path):
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()[:8]


files = sorted(p for p in (DOCS / "js").rglob("*.js") if p.name != "main.js")
imports = {f"./{p.relative_to(DOCS).as_posix()}": f"./{p.relative_to(DOCS).as_posix()}?v={mark(p)}" for p in files}
page = DOCS / "index.html"
html = page.read_text("utf8")
tag = f'<script type="importmap">{json.dumps({"imports": imports})}</script>\n'
html = re.sub(r'<script type="importmap">.*?</script>\n', "", html, flags=re.S)
html = html.replace("</head>", tag + "</head>")
html = re.sub(r'css/style\.css(\?v=\w+)?', f'css/style.css?v={mark(DOCS / "css/style.css")}', html)
html = re.sub(r'js/main\.js(\?v=\w+)?"', f'js/main.js?v={mark(DOCS / "js/main.js")}"', html)
page.write_text(html, "utf8", newline="\n")
print("stamped", len(files) + 2)
