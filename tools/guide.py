"""注文ごとの解説ページと用語集（日本語は docs/guide/、英語は docs/en/guide/）。教材の画面は JavaScript で描くため、同じ中身を普通のページとしても読めるようにする。

open_data.py から呼ぶ。文章はすべて教材のデータ（orders・answers・names・roles）から取り、ここには題名だけを置く。
英語の文は、教材と同じ docs/data/en.json と、このページだけで使う tools/guide_en.json から引く。訳のない文があれば、そこで止まる。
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
    "EX01": "S3とCloudFrontで非公開の写真を配信する", "EX02": "S3の画像が403になる原因：OACとパス", "EX03": "GitHub ActionsでS3のサイトを自動公開する",
    "EX04": "CloudFrontのログをAthenaで集計する", "EX05": "API Gateway・Lambda・DynamoDBの組み合わせ", "EX06": "S3に届いた写真だけをLambdaで縮小する",
    "EX07": "一斉アクセスをSQSで受け止める", "EX08": "SchedulerとLambdaでRDSを毎朝集計する", "EX09": "FargateとECSで夜間だけ処理する",
    "EX10": "社内の文章を外に出さずにBedrockを使う", "EX11": "BedrockとほかのAI APIを並べて呼ぶ", "EX12": "Auto Scalingとは：混む時間だけEC2を増やす",
    "EX13": "マルチAZとは：片方のデータセンターが止まっても続ける", "EX14": "パブリックサブネットとプライベートサブネット、NAT Gatewayの役割", "EX15": "IAMの最小権限とは：合鍵でできることを絞る",
    "EX16": "CognitoとIAMの違い：認証と認可", "EX17": "EC2からLambdaへ：使わない月の費用", "EX18": "EC2を止めても請求が続く理由とAWS Budgets",
}
CHAPTER = [("基礎編", "ソフトウェアが、どんな仕事に分かれているかをつかみます。店の中の機械で写真を見せるところから、自動更新まで進みます。", r"\d"), ("移行編", "その仕事をだれに任せ、代わりに何を支払うかを考えます。店の機械の役目を、一つずつAWSへ移します。", "M"), ("応用編", "覚えたしくみを、別の依頼主の困りごとに当てはめます。依頼主も机も、一問ごとに変わります。", "E")]

# 解説の末尾に添える、同じ作者の作品の紹介。解説（題と一段落）と、作者からのお知らせを分けて書く。置くのは EX10 だけ
MORE = {"EX10": ("要約まで社内で済ませるなら", "この注文のLocal LLMは、型番を消す係でした。性能の足りる機械があれば、要約まで社内のAIに任せ、文章を外へ送らない方法もあります。",
                 "作者からのお知らせ：AIを動かすパソコンを、お客さんの予算と用途に合わせて組む店の経営ゲーム「{0}」も作りました。Steamにあります（有料、無料体験版あり。OLC Salon Lab名義）。",
                 "Minimal AI Build Shop 24-26", "https://store.steampowered.com/app/5466130?utm_source=cloudblocks&utm_campaign=ex10&utm_content=")}


def load(name):
    return json.loads((ROOT / "docs/data" / f"{name}.json").read_text("utf8"))


def words():
    js = "import {NAMES,SHELVES} from './docs/js/names.js';import {ROLE} from './docs/js/roles.js';console.log(JSON.stringify({NAMES,ROLE,SHELVES}))"
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, check=True, cwd=ROOT).stdout.decode("utf8"))


def urls(base):
    return [f"{base}{g}{p}" for g in ("guide/", "en/guide/") for p in ("", "parts/", *(f"{o.lower()}/" for o in TITLE))]


def build(docs, base):
    W = words()
    for lang in ("ja", "en"):
        build_in(lang, docs, base, W)


def build_in(lang, docs, base, W):
    docs, en = Path(docs), lang == "en"
    EN = {**load("en"), **json.loads((ROOT / "tools/guide_en.json").read_text("utf8"))} if en else {}

    def t_(ja, *put):
        """その言葉での文。{0} {1} は差し込む所"""
        out = EN[ja] if en and re.search("[\u3040-\u30ff\u3400-\u9fff]", ja) else ja
        return re.sub(r"\{(\d)\}", lambda m: str(put[int(m[1])]), out) if put else out

    half = lambda x: str(x).translate({ord("（"): " (", ord("）"): ")", ord("、"): ", "}) if en else x
    low = lambda x: x[0].lower() + x[1:] if en else x   # 文の途中に入るたとえは、小文字で始める
    G, HOME, GAP = "en/guide/" if en else "guide/", "?lang=en" if en else "", " / " if en else "　"
    COLON, COMMA, SP = (": ", ", ", " ") if en else ("：", "、", "")
    TT = {o: t_(x) for o, x in TITLE.items()}
    orders, answers, notice = load("orders")["orders"], {a["id"]: a for a in load("answers")["answers"]}, load("notice")
    assert [o["id"] for o in orders] == list(TITLE), "注文が増減した。TITLE を直す"
    P = {p["id"]: p for p in load("parts") if p["id"] in W["NAMES"]}
    e_ = lambda x, *put: esc(t_(x, *put))
    p_ = lambda x: f"<p>{e_(x)}</p>"

    def page(path, title, about, body, crumbs):
        depth = "../" * (path.count("/"))
        url, other = base + path, path.removeprefix("en/") if en else "en/" + path
        trail = [(SITE, base + HOME)] + [(n, base + u) for n, u in crumbs] + [(title, url)]
        ja_url, en_url = (base + other, url) if en else (url, base + other)
        data = [{"@context": "https://schema.org", "@type": "LearningResource", "name": title, "description": about, "url": url, "inLanguage": lang, "isAccessibleForFree": True,
                 "author": {"@type": "Person", "name": AUTHOR}, "license": LICENSE_URL, "isPartOf": {"@type": "WebSite", "name": SITE, "url": base}},
                {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": k + 1, "name": n, "item": u} for k, (n, u) in enumerate(trail)]}]
        ld = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
        nav = (" / " if en else " ／ ").join(f'<a href="{depth + u.removeprefix(base) or "./"}">{esc(n)}</a>' for n, u in trail[:-1])
        write(docs / path / "index.html", f'''<!DOCTYPE html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#03034b">
<title>{esc(title)}{" | " if en else "｜"}{SITE}</title>
<meta name="description" content="{esc(about)}">
<link rel="canonical" href="{url}">
<link rel="alternate" hreflang="ja" href="{ja_url}">
<link rel="alternate" hreflang="en" href="{en_url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="{SITE}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(about)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{base}assets/og.jpg">
<meta property="og:locale" content="{"en_US" if en else "ja_JP"}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="32x32" href="{depth}assets/favicon-32.png">
<link rel="apple-touch-icon" href="{depth}assets/apple-touch-icon.png">
<link rel="stylesheet" href="{depth}guide/guide.css">
<script type="application/ld+json">{ld}</script>
</head>
<body>
<header><a href="{depth}{HOME}">{SITE}</a><span>{e_("個人制作の非公式教材")}</span><a class="lang" href="{depth}{other}" {'lang="ja" hreflang="ja">日本語' if en else 'lang="en" hreflang="en">English'}</a></header>
<main>
<nav aria-label="{e_("現在地")}">{nav}</nav>
<h1>{esc(title)}</h1>
{body}
</main>
<footer>
<p><a href="{depth}{HOME}">{e_("教材を開く")}</a>{GAP}<a href="{depth}{G}">{e_("解説の一覧")}</a>{GAP}<a href="{depth}{G}parts/">{e_("部品の用語集")}</a>{GAP}<a href="{depth}open-data/">{e_("研究・分析用データ")}</a></p>
<p>{e_(notice["body"])}{SP}{e_("店や住所は架空です。実際の設計や見積もりには、各サービスの公式資料をご確認ください。")}</p>
<p>{e_(notice["attribution"])}</p>
<p>© {YEAR} {AUTHOR}{GAP if not en else ". "}{t_("文章・図版・データは {0}（第三者の権利とプログラムを除く）。範囲は{1}に記しています。部品のアイコン画像は、ChatGPTで生成したものです。", f'<a href="{LICENSE_URL}" rel="license noopener">{LICENSE_NAME}</a>', f'<a href="{GITHUB}/blob/main/LICENSE" rel="noopener">LICENSE</a>')}</p>
</footer>
</body>
</html>
''')

    def card(i, depth, level=3, seen=()):
        x, q = W["NAMES"][i], P[i]
        full = f'<p class="full" lang="en">{esc(x["full"])}</p>' if x["full"] != t_(q["name"]) else ""
        more = SP.join(filter(None, [t_(x.get("note", "")), t_("標準のポート番号は、{0}です。", half(t_(str(x["port"])))) if x.get("port") else ""]))
        links = GAP.join(f'<a href="{depth}{G}{o.lower()}/">{esc(TT[o])}</a>' for o in seen)
        return f'''<section class="part" id="{i}"><img src="{depth}{q["texture"]}" alt="{e_("{0}の役目を表す絵", t_(q["name"]))}" width="128" height="128" loading="lazy"><div>
<h{level}>{e_(q["name"])}</h{level}>{full}<p class="gloss">{e_(x["gloss"])}</p>
{p_(W["ROLE"][i])}{f'<p class="sub">{esc(more)}</p>' if more else ""}{f'<p class="sub">{e_("出てくる解説")}{COLON}{links}</p>' if links else ""}</div></section>'''

    label = lambda o: t_("注文{0}「{1}」", o["id"], t_(o["title"]))
    root = "../" * (G.count("/") + 1)
    where = {i: [] for i in P}
    for k, o in enumerate(orders):
        n, t, a = o["id"], TT[o["id"]], answers[o["id"]]
        used = [i for i in dict.fromkeys(o.get("introduced") or o.get("example_parts") or []) if i in P]
        for i in used:
            where[i].append(n)
        gloss = (" and " if en else COMMA).join(f'{t_(P[i]["name"])}{" (" if en else "（"}{low(t_(W["NAMES"][i]["gloss"]))}{")" if en else "）"}' for i in used[:2 if en else 4])
        about = t_("{0}の{1}から届く注文「{2}」を題材に、{3}、絵と短い文で説明します。ブラウザで組んで試せる無料の教材付き。", t_(o["client"]), t_(o["sender"]), t_(o["title"]), t_("{0}の役目を", gloss) if gloss else t_("部品の並べ方を"))
        b = [f'<p class="lead">{e_("町から届く注文を手がかりに学ぶ解説です。題材は、{0}です。", label(o))}</p>',
             f'<p><a class="go" href="{root}{HOME}#{n}">{e_("この注文を、机の上で組んで試す")}</a></p>',
             f'<h2>{e_("届いた手紙")}</h2><blockquote>{p_(o["message"])}<footer>{e_("{0}　{1}より", t_(o["client"]), t_(o["sender"]))}</footer></blockquote>']
        if used:
            b.append(f"<h2>{e_('この注文で覚える部品')}</h2>" + "\n".join(card(i, root) for i in used))
        if o.get("premise"):
            b.append(f"<h2>{e_('出題者からの補足')}</h2><ul>" + "".join(f"<li>{e_(x)}</li>" for x in o["premise"]) + "</ul>")
        if o.get("faq"):
            b.append(f"<h2>{e_('迷いやすいところ')}</h2>" + "".join(f'<h3>{e_(x["about"])}</h3>' + "".join(map(p_, x["text"])) for x in o["faq"]))
        if o.get("advice"):
            b.append(f"<h2>{e_('並べ方のこつ')}</h2><ol>" + "".join(f"<li>{e_(x)}</li>" for x in o["advice"]) + "</ol>")
        b.append(f'<h2>{e_("{0}に引き渡せる条件", t_(o["sender"]))}</h2><ul>' + "".join(f"<li>{e_(x)}</li>" for x in o["criteria"]) + "</ul>" + f"<p>{e_('試験')}{COLON}{e_(o['trial'])}</p>")
        b.append(f"<h2>{e_('よくある誤りと直し方')}</h2>" + "".join(f'<h3>{e_(f["wrong"])}</h3><dl><dt>{e_("症状")}</dt><dd>{e_(f["symptom"])}</dd><dt>{e_("確かめ方")}</dt><dd>{e_(f["probe"])}</dd><dt>{e_("直し方")}</dt><dd>{e_(f["fix"])}</dd></dl>' for f in a["failures"]))
        b.append(f'<details><summary>{e_("構成例と別解を見る")}</summary><dl><dt>{e_("構成例")}</dt><dd>{e_(a["solution"])}</dd><dt>{e_("別解")}</dt><dd>{e_(a["alternative"])}</dd></dl></details>')
        b.append(f'<h2>{e_("この教材から、あなたへの問い")}</h2>{p_(o["reflection"])}')
        if n in MORE:
            head, text, news, name, to = MORE[n]
            b.append(f'<h2>{e_(head)}</h2>{p_(text)}<p class="news">{t_(news, f'<a href="{esc(to + lang)}" rel="noopener">{e_(name)}</a>')}</p>')
        near = [(w, orders[j]["id"]) for w, j in (("前の解説", k - 1), ("次の解説", k + 1)) if 0 <= j < len(orders)]
        b.append(f'<nav class="near" aria-label="{e_("前後の解説")}">' + "".join(f'<a href="../{j.lower()}/"><small>{e_(w)}</small>{esc(TT[j])}</a>' for w, j in near) + "</nav>")
        page(f"{G}{n.lower()}/", t, about, "\n".join(b), [(t_("解説の一覧"), G)])

    order = [i for s in W["SHELVES"] for i in s["parts"]]
    assert len(order) == len(set(order)) and set(order) == set(P), f"用語集の並びに過不足がある: {set(order) ^ set(P)}"
    count = len(order)
    look = [("EBSとS3", "m03", "外付けドライブと、通信で頼む保管庫"), ("PostgreSQLとRedis", "06", "消せない台帳と、作り直せる控え"), ("ACMとTLS証明書", "m04", "証明書を出す係と、証明書そのもの"),
            ("SQSとRabbitMQ", "m07", "店の外の受付箱と、店の中の受付箱"), ("Dockerfile・OCI Image・Docker", "10", "作り方、箱、動かす係"), ("ECR・ECS・Fargate・EC2", "m11", "箱の倉庫、司令塔、作業場、借りる機械"),
            ("CloudWatchとPrometheus", "m10", "店の外の見張りと、店の中の見張り")]
    toc = GAP.join(f'<a href="#s{k}">{e_(s["name"])}</a>' for k, s in enumerate(W["SHELVES"]))
    shelves = "".join(f'<h2 id="s{k}">{e_(s["name"])}</h2>' + "\n".join(card(i, root, 3, where[i][:3]) for i in s["parts"]) for k, s in enumerate(W["SHELVES"]))
    page(G + "parts/", t_("AWSとサーバーの用語集：{0}の部品の正式名称と役目", count), t_("ECR・ECS・Fargate・Lambda・Route 53など、略語や造語の多いAWSのサービスと、Linux・NGINX・Dockerなどサーバーの部品{0}個を、正式名称・一言のたとえ・絵で説明します。", count),
         f'<p class="lead">{e_("暗号のように見える略語も、正式名称と一言のたとえが分かると覚えやすくなります。{0}の部品を、受け持つ仕事ごとに並べました。手元で動かす部品が先、同じ役目のAWSのサービスが後です。", count)}</p>'
         + f"<h2>{e_('分類から探す')}</h2><p>{toc}</p>"
         + f"<h2>{e_('混同しやすい名前')}</h2><ul>" + "".join(f'<li><a href="../{o}/">{e_(n)}</a>{COLON}{e_(d)}</li>' for n, o, d in look) + "</ul>"
         + shelves, [(t_("解説の一覧"), G)])

    def item(o):
        faq = f'{GAP}{e_("迷いやすいところ")}{COLON}{esc(("; " if en else COMMA).join(t_(x["about"]) for x in o["faq"]))}' if o.get("faq") else ""
        return f'<li><a href="{o["id"].lower()}/">{esc(TT[o["id"]])}</a><small>{esc(label(o))}' + (f'{GAP}{e_(o["section"])}' if o.get("section") else "") + faq + "</small></li>"
    lists = "".join(f'<h2>{e_(c)}</h2>{p_(d)}<ol class="orders">' + "".join(item(o) for o in orders if re.match(r, o["id"])) + "</ol>" for c, d, r in CHAPTER)
    page(G, t_("AWSとサーバーのしくみ入門：絵と注文で学ぶ解説"), t_("AWSの入門書や実践書を読む前の助走に。サーバーの基礎からEC2・S3・Lambda・ECSまで、{0}の注文を通して、部品の役目とつながりを絵と短い文で説明する無料の解説です。", len(orders)),
         f'''<p class="lead">{e_("AWSの入門書や実践書を読む前の、助走のための解説です。町の写真館から届く注文に応えながら、サーバーとクラウドの部品が受け持つ仕事を、一つずつ見ていきます。")}</p>
<p>{t_("どの解説も、ブラウザの机の上で部品を組んで試せる{0}とつながっています。登録は要りません。無料です。", f'<a href="{"../" * G.count("/")}{HOME}">{e_("教材")}</a>')}</p>
<ul><li>{e_("基礎編では、店の中の機械1台から始めて、Webサーバー、DNS、データベース、キャッシュ、待ち行列、監視、Docker、自動公開を順に足します。")}</li>
<li>{e_("移行編では、その役目を一つずつAWSのサービスへ移します。どのサービスが、手元のどの部品の代わりなのかが分かります。")}</li>
<li>{e_("応用編では、写真配信、受付、集計、AIの利用など、よくある組み合わせを一問ずつ試します。")}</li></ul>
<p>{t_("略語の意味から調べたいときは、{0}をどうぞ。", f'<a href="parts/">{e_("{0}の部品の用語集", count)}</a>')}</p>''' + lists, [])
