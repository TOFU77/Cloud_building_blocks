"""注文ごとの解説ページと用語集（docs/guide/）。教材の画面は JavaScript で描くため、同じ中身を普通のページとしても読めるようにする。

open_data.py から呼ぶ。文章はすべて教材のデータ（orders・answers・names・roles）から取り、ここには題名だけを置く。
"""
import json, re, subprocess
from pathlib import Path
from open_data_core import AUTHOR, LICENSE_NAME, LICENSE_URL, YEAR, esc, write

ROOT = Path(__file__).resolve().parent.parent
GITHUB = "https://github.com/TOFU77/Cloud_building_blocks"
SITE = "Cloud building blocks"
# 探す人の言葉での題名。教材の注文名は、その下に添える
TITLE = {
    "01": "Webサーバーのしくみ：Linux・NGINX・Diskの役割", "02": "DNSのしくみ：名前から住所を引く", "03": "TLS証明書の更新：Certbotと有効期限",
    "04": "WebサーバーとAPIの分担：NGINX・Uvicorn・FastAPI", "05": "データベースの保存とバックアップ：PostgreSQL", "06": "キャッシュのしくみ：Redisの控えを捨てるきっかけ",
    "07": "メッセージキューのしくみ：RabbitMQとWorker", "08": "アクセスログの集計：cronと日本時間", "09": "サーバー監視とログ転送：Prometheus・Alertmanager・Fluent Bit",
    "10": "Dockerのしくみ：Dockerfile・OCI Image・Compose", "11": "CI/CDのしくみ：GitとGitHub Actionsで自動公開", "12": "システム構成図の並べ方：左から右へ読める机",
    "M01": "EC2・EBS・VPC・Security Groupの役割", "M02": "Route 53での切り替えとポート番号", "M03": "EBSとS3の違い：写真を保管庫へ移す", "M04": "CloudFrontとACM：写真の配信と証明書",
    "M05": "RDSへの移行：データベースの引っ越しと復元", "M06": "ElastiCache：受付を二台に増やす準備", "M07": "SQSへの移行：キューの引き継ぎ", "M08": "Lambdaとは：並べて動かす小さな処理",
    "M09": "EventBridge SchedulerとLambda：cronからの移行", "M10": "CloudWatchとPrometheusの違い：店の外からの監視", "M11": "ECR・ECS・Fargate・ALBの違いと分担", "M12": "オンプレミスからAWSへの移行の仕上げ",
    "EX01": "S3とCloudFrontで非公開の写真を配信する", "EX02": "GitHub ActionsでS3のサイトを自動公開する", "EX03": "S3に届いた写真だけをLambdaで縮小する", "EX04": "API Gateway・Lambda・DynamoDBの組み合わせ",
    "EX05": "SchedulerとLambdaでRDSを毎朝集計する", "EX06": "一斉アクセスをSQSで受け止める", "EX07": "社内の文章を外に出さずにBedrockを使う", "EX08": "BedrockとほかのAI APIを並べて呼ぶ",
    "EX09": "FargateとECSで夜間だけ処理する", "EX10": "S3の画像が403になる原因：OACとパス", "EX11": "EC2からLambdaへ：使わない月の費用", "EX12": "CloudFrontのログをAthenaで集計する",
}
CHAPTER = [("基礎編", "ソフトウェアが、どんな仕事に分かれているかをつかみます。店の中の機械で写真を見せるところから、自動更新まで進みます。", r"\d"), ("移行編", "その仕事をだれに任せ、代わりに何を支払うかを考えます。店の機械の役目を、一つずつAWSへ移します。", "M"), ("応用編", "覚えたしくみを、別の依頼主の困りごとに当てはめます。依頼主も机も、一問ごとに変わります。", "E")]
# 用語集の並び。土台から、広げる、守って育てるへ。節の中は、手元の部品から同じ役目のAWSのサービスへ
SHELVES = [
    ("土台", "この四つがそろうと、お客さんに画面を見せて、預かった物を残せます。", [
        ("画面と機械", "webui pc server linux ec2"),
        ("要求を受けて返事をする", "nginx apache app python uvicorn fastapi node express api"),
        ("データを残す", "disk ebs s3 postgres mysql rds dynamodb"),
        ("名前で見つけてもらい、本物だと示す", "resolver dns cert ca certbot acm")]),
    ("広げる", "お客さんや仕事が増えたときに、土台へ足します。", [
        ("速く返す、大勢に返す", "redis elasticache alb cloudfront"),
        ("仕事を預ける、時刻に動かす", "rabbit worker queue mq lambda cron schedule"),
        ("箱に固めて、どこでも動かす", "dockerfile image container compose ecr ecs fargate"),
        ("AIやよその窓口を使う", "local_llm bedrock external_api")]),
    ("守って育てる", "動き始めた店を守り、故障に気づき、直した物を届けます。", [
        ("通す相手と、できることを決める", "vpc sg iam firewall proxy"),
        ("記録する、見張る、備える", "logs fluent report athena prometheus alertmanager grafana cloudwatch backup"),
        ("直して届ける", "git github actions jenkins codebuild")]),
]


def load(name):
    return json.loads((ROOT / "docs/data" / f"{name}.json").read_text("utf8"))


def words():
    js = "import {NAMES} from './docs/js/names.js';import {ROLE} from './docs/js/roles.js';console.log(JSON.stringify({NAMES,ROLE}))"
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, check=True, cwd=ROOT).stdout.decode("utf8"))


def urls(base):
    return [f"{base}guide/", f"{base}guide/parts/"] + [f"{base}guide/{o.lower()}/" for o in TITLE]


def build(docs, base):
    docs, W = Path(docs), words()
    orders, answers, notice = load("orders")["orders"], {a["id"]: a for a in load("answers")["answers"]}, load("notice")
    assert [o["id"] for o in orders] == list(TITLE), "注文が増減した。TITLE を直す"
    P = {p["id"]: p for p in load("parts") if p["id"] in W["NAMES"]}
    p_ = lambda t: f"<p>{esc(t)}</p>"

    def page(path, title, about, body, crumbs):
        depth = "../" * (path.count("/"))
        url = base + path
        trail = [(SITE, base)] + [(n, base + u) for n, u in crumbs] + [(title, url)]
        data = [{"@context": "https://schema.org", "@type": "LearningResource", "name": title, "description": about, "url": url, "inLanguage": "ja", "isAccessibleForFree": True,
                 "author": {"@type": "Person", "name": AUTHOR}, "license": LICENSE_URL, "isPartOf": {"@type": "WebSite", "name": SITE, "url": base}},
                {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": k + 1, "name": n, "item": u} for k, (n, u) in enumerate(trail)]}]
        ld = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
        nav = " ／ ".join(f'<a href="{depth + u.removeprefix(base) or "./"}">{esc(n)}</a>' for n, u in trail[:-1])
        write(docs / path / "index.html", f'''<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#03034b">
<title>{esc(title)}｜{SITE}</title>
<meta name="description" content="{esc(about)}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="{SITE}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(about)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{base}assets/og.jpg">
<meta property="og:locale" content="ja_JP">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="32x32" href="{depth}assets/favicon-32.png">
<link rel="apple-touch-icon" href="{depth}assets/apple-touch-icon.png">
<link rel="stylesheet" href="{depth}guide/guide.css">
<script type="application/ld+json">{ld}</script>
</head>
<body>
<header><a href="{depth}">{SITE}</a><span>個人制作の非公式教材</span></header>
<main>
<nav aria-label="現在地">{nav}</nav>
<h1>{esc(title)}</h1>
{body}
</main>
<footer>
<p><a href="{depth}">教材を開く</a>　<a href="{depth}guide/">解説の一覧</a>　<a href="{depth}guide/parts/">部品の用語集</a>　<a href="{depth}open-data/">研究・分析用データ</a></p>
<p>{esc(notice["body"])}店や住所は架空です。実際の設計や見積もりには、各サービスの公式資料をご確認ください。</p>
<p>{esc(notice["attribution"])}</p>
<p>© {YEAR} {AUTHOR}　文章・図版・データは <a href="{LICENSE_URL}" rel="license noopener">{LICENSE_NAME}</a>（第三者の権利とプログラムを除く）。範囲は<a href="{GITHUB}/blob/main/LICENSE" rel="noopener">LICENSE</a>に記しています。</p>
</footer>
</body>
</html>
''')

    def card(i, depth, level=3, seen=()):
        x, q = W["NAMES"][i], P[i]
        full = f'<p class="full" lang="en">{esc(x["full"])}</p>' if x["full"] != q["name"] else ""
        more = x.get("note", "") + (f'標準のポート番号は、{x["port"]}です。' if x.get("port") else "")
        links = "　".join(f'<a href="{depth}guide/{o.lower()}/">{esc(TITLE[o])}</a>' for o in seen)
        return f'''<section class="part" id="{i}"><img src="{depth}{q["texture"]}" alt="{esc(q["name"])}の役目を表す絵" width="128" height="128" loading="lazy"><div>
<h{level}>{esc(q["name"])}</h{level}>{full}<p class="gloss">{esc(x["gloss"])}</p>
{p_(W["ROLE"][i])}{f'<p class="sub">{esc(more)}</p>' if more else ""}{f'<p class="sub">出てくる解説：{links}</p>' if links else ""}</div></section>'''

    label = lambda o: f'注文{o["id"]}「{o["title"]}」'
    where = {i: [] for i in P}
    for k, o in enumerate(orders):
        n, t, a = o["id"], TITLE[o["id"]], answers[o["id"]]
        used = [i for i in dict.fromkeys(o.get("introduced") or o.get("example_parts") or []) if i in P]
        for i in used:
            where[i].append(n)
        gloss = "、".join(f'{P[i]["name"]}（{W["NAMES"][i]["gloss"]}）' for i in used[:4])
        about = f'{o["client"]}の{o["sender"]}から届く注文「{o["title"]}」を題材に、' + (f'{gloss}の役目を、' if gloss else "部品の並べ方を、") + "絵と短い文で説明します。ブラウザで組んで試せる無料の教材付き。"
        b = [f'<p class="lead">町から届く注文を手がかりに学ぶ解説です。題材は、{esc(label(o))}です。</p>',
             f'<p><a class="go" href="../../#{n}">この注文を、机の上で組んで試す</a></p>',
             f'<h2>届いた手紙</h2><blockquote><p>{esc(o["message"])}</p><footer>{esc(o["client"])}　{esc(o["sender"])}より</footer></blockquote>']
        if used:
            b.append("<h2>この注文で覚える部品</h2>" + "\n".join(card(i, "../../") for i in used))
        if o.get("premise"):
            b.append("<h2>出題者からの補足</h2><ul>" + "".join(f"<li>{esc(x)}</li>" for x in o["premise"]) + "</ul>")
        if o.get("faq"):
            b.append("<h2>迷いやすいところ</h2>" + "".join(f'<h3>{esc(x["about"])}</h3>' + "".join(map(p_, x["text"])) for x in o["faq"]))
        if o.get("advice"):
            b.append("<h2>並べ方のこつ</h2><ol>" + "".join(f"<li>{esc(x)}</li>" for x in o["advice"]) + "</ol>")
        b.append(f'<h2>{esc(o["sender"])}に引き渡せる条件</h2><ul>' + "".join(f"<li>{esc(x)}</li>" for x in o["criteria"]) + "</ul>" + p_("試験：" + o["trial"]))
        b.append("<h2>よくある誤りと直し方</h2>" + "".join(f'<h3>{esc(f["wrong"])}</h3><dl><dt>症状</dt><dd>{esc(f["symptom"])}</dd><dt>確かめ方</dt><dd>{esc(f["probe"])}</dd><dt>直し方</dt><dd>{esc(f["fix"])}</dd></dl>' for f in a["failures"]))
        b.append(f'<details><summary>構成例と別解を見る</summary><dl><dt>構成例</dt><dd>{esc(a["solution"])}</dd><dt>別解</dt><dd>{esc(a["alternative"])}</dd></dl></details>')
        b.append(f'<h2>この教材から、あなたへの問い</h2>{p_(o["reflection"])}')
        near = [(w, orders[j]["id"]) for w, j in (("前の解説", k - 1), ("次の解説", k + 1)) if 0 <= j < len(orders)]
        b.append('<nav class="near" aria-label="前後の解説">' + "".join(f'<a href="../{j.lower()}/"><small>{w}</small>{esc(TITLE[j])}</a>' for w, j in near) + "</nav>")
        page(f"guide/{n.lower()}/", t, about, "\n".join(b), [("解説の一覧", "guide/")])

    order = [i for _, _, sections in SHELVES for _, ids in sections for i in ids.split()]
    assert len(order) == len(set(order)) and set(order) == set(P), f"用語集の並びに過不足がある: {set(order) ^ set(P)}"
    count = len(order)
    look = [("EBSとS3", "m03", "外付けドライブと、通信で頼む保管庫"), ("PostgreSQLとRedis", "06", "消せない台帳と、作り直せる控え"), ("ACMとTLS証明書", "m04", "証明書を出す係と、証明書そのもの"),
            ("SQSとRabbitMQ", "m07", "店の外の受付箱と、店の中の受付箱"), ("Dockerfile・OCI Image・Docker", "10", "作り方、箱、動かす係"), ("ECR・ECS・Fargate・EC2", "m11", "箱の倉庫、司令塔、作業場、借りる機械"),
            ("CloudWatchとPrometheus", "m10", "店の外の見張りと、店の中の見張り")]
    toc = shelves = ""
    for k, (tier, about, sections) in enumerate(SHELVES):
        toc += f'<li><strong>{esc(tier)}</strong>：' + "　".join(f'<a href="#s{k}-{n}">{esc(name)}</a>' for n, (name, _) in enumerate(sections)) + "</li>"
        shelves += f"<h2>{esc(tier)}</h2>{p_(about)}" + "".join(
            f'<h3 class="shelf" id="s{k}-{n}">{esc(name)}</h3>' + "\n".join(card(i, "../../", 4, where[i][:3]) for i in ids.split()) for n, (name, ids) in enumerate(sections))
    page("guide/parts/", f"AWSとサーバーの用語集：{count}の部品の正式名称と役目", f"ECR・ECS・Fargate・Lambda・Route 53など、略語や造語の多いAWSのサービスと、Linux・NGINX・Dockerなどサーバーの部品{count}個を、正式名称・一言のたとえ・絵で説明します。",
         f'<p class="lead">暗号のように見える略語も、正式名称と一言のたとえが分かると覚えやすくなります。{count}の部品を、土台の機能から、広げる機能、守って育てる機能へと順に並べました。節の中では、手元で動かす部品が先、同じ役目のAWSのサービスが後です。</p>'
         + f"<h2>並び順</h2><ol>{toc}</ol>"
         + "<h2>混同しやすい名前</h2><ul>" + "".join(f'<li><a href="../{o}/">{esc(n)}</a>：{esc(d)}</li>' for n, o, d in look) + "</ul>"
         + shelves, [("解説の一覧", "guide/")])

    lists = "".join(f'<h2>{esc(c)}</h2>{p_(d)}<ol class="orders">' + "".join(
        f'<li><a href="{o["id"].lower()}/">{esc(TITLE[o["id"]])}</a><small>{esc(label(o))}' + (f'　迷いやすいところ：{esc("、".join(x["about"] for x in o["faq"]))}' if o.get("faq") else "") + "</small></li>"
        for o in orders if re.match(r, o["id"])) + "</ol>" for c, d, r in CHAPTER)
    page("guide/", "AWSとサーバーのしくみ入門：絵と注文で学ぶ解説", f"AWSの入門書や実践書を読む前の助走に。サーバーの基礎からEC2・S3・Lambda・ECSまで、{len(orders)}の注文を通して、部品の役目とつながりを絵と短い文で説明する無料の解説です。",
         f'''<p class="lead">AWSの入門書や実践書を読む前の、助走のための解説です。町の写真館から届く注文に応えながら、サーバーとクラウドの部品が受け持つ仕事を、一つずつ見ていきます。</p>
<p>どの解説も、ブラウザの机の上で部品を組んで試せる<a href="../">教材</a>とつながっています。登録は要りません。無料です。</p>
<ul><li>基礎編では、店の中の機械1台から始めて、Webサーバー、DNS、データベース、キャッシュ、待ち行列、監視、Docker、自動公開を順に足します。</li>
<li>移行編では、その役目を一つずつAWSのサービスへ移します。どのサービスが、手元のどの部品の代わりなのかが分かります。</li>
<li>応用編では、写真配信、受付、集計、AIの利用など、よくある組み合わせを一問ずつ試します。</li></ul>
<p>略語の意味から調べたいときは、<a href="parts/">{count}の部品の用語集</a>をどうぞ。</p>''' + lists, [])
