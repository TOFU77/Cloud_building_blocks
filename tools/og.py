"""共有されたときに出る絵（docs/assets/og.jpg、1200x630）を、部品の絵から作る。文言か絵を変えたときだけ流す。要 playwright"""
from pathlib import Path
from playwright.sync_api import sync_playwright

DOCS = Path(__file__).resolve().parent.parent / "docs"
FACES = "webui dns cloudfront s3 ec2 container postgres redis queue lambda ecr ecs fargate alb cloudwatch".split()
imgs = "".join(f'<img src="{(DOCS / "assets/faces" / (f + ".webp")).as_uri()}">' for f in FACES)
page = f"""<meta charset="utf-8"><style>*{{box-sizing:border-box;margin:0}}body{{width:1200px;height:630px;background:#03034b;color:#fff;font-family:'Yu Gothic';font-weight:700;padding:44px 50px;display:flex;gap:44px;align-items:center}}
div{{flex:1}}h1{{font-size:50px;line-height:1.25}}p{{font-size:31px;line-height:1.55;margin-top:26px;color:#63ffba}}small{{display:block;margin-top:30px;font-size:23px;color:#cdbcff}}
section{{display:grid;grid-template-columns:repeat(3,150px);gap:12px;width:474px;height:542px;overflow:hidden;align-content:center;grid-auto-rows:100px}}img{{width:100%;height:100px;object-fit:cover;object-position:50% 30%;border:2px solid #8854f3;border-radius:4px}}</style>
<div><h1>Cloud<br>building blocks</h1><p>AWSとサーバーのしくみを、<br>積み木のように組んで学ぶ</p><small>無料・登録不要　個人制作の非公式教材</small></div><section>{imgs}</section>"""
tmp = DOCS.parent / "_og.html"
tmp.write_text(page, "utf8")
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        g = b.new_page(viewport={"width": 1200, "height": 630})
        g.goto(tmp.as_uri())
        g.wait_for_timeout(300)
        g.screenshot(path=DOCS / "assets/og.jpg", type="jpeg", quality=86)
        b.close()
finally:
    tmp.unlink()
