"""학딩 블로그 빌드 — content/ 의 마크다운을 정적 페이지로 만들어 학딩 앱 파일과 함께 _site/ 에 낸다.

python scripts/build_blog.py            # 배포용: 공개 글만 (status: published, 날짜가 오늘 이전)
python scripts/build_blog.py --preview  # 내 PC 미리보기: 초안·예약 글 포함, 광고 자리 표시

머리말 오류·없는 카테고리·중복 슬러그 등이 하나라도 있으면 아무것도 만들지 않고 실패한다(사이트는 직전 상태 유지).
설계: 블로그운영\\설계\\B1-02_블로그_설계서.md
"""
import argparse
import datetime as dt
import hashlib
import json
import math
import re
import shutil
import sys
from pathlib import Path
from xml.sax.saxutils import escape

import markdown
import yaml
from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup

ROOT = Path(__file__).resolve().parents[1]
CONTENT, BLOG, OUT = ROOT / "content", ROOT / "blog", ROOT / "_site"
KST = dt.timezone(dt.timedelta(hours=9))
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
PER_PAGE = 12
REQUIRED = ("title", "slug", "description", "date", "category", "status")
HOME_SLOTS = ("none", "large", "small")  # 머리말 home: 블로그 홈 큰 카드 / 추천 글 / 홈에 안 띄움
PICKS = 3
# 앱 파일을 _site로 복사할 때 빼는 것 (빌드 재료·저장소 관리 파일). .gitignore 항목도 함께 뺀다.
SKIP = {".git", ".github", "content", "blog", "scripts", "_site", "requirements.txt", ".gitignore", ".pages.yml",
        "README.md", "__pycache__"}

errors, warnings = [], []
_sink = None  # 글 하나를 처리하는 동안 문제를 모아 두는 곳 (초안이면 경고로 돌린다)


_soft = None  # 초안이면 미리보기는 만들고 경고만 할 가벼운 문제 (예: 사진 설명)


def err(msg):
    (errors if _sink is None else _sink).append(msg)


def soft(msg):
    (errors if _soft is None else _soft).append(msg)


# ---------- 읽기 ----------

def read_front(path):
    text = path.read_text("utf-8-sig").replace("\r\n", "\n")  # 메모장 BOM·CRLF 허용
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n?(.*)$", text, re.S)
    if not m:
        err(f"{path.name}: 머리말(--- … ---)이 없습니다")
        return None, ""
    try:
        meta = yaml.safe_load(m.group(1)) or {}
    except yaml.YAMLError as e:
        err(f"{path.name}: 머리말 형식 오류 — {e}")
        return None, ""
    return meta, m.group(2)


def as_date(v, path, field):
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    try:
        return dt.date.fromisoformat(str(v))
    except ValueError:
        err(f"{path.name}: {field} 날짜 형식은 YYYY-MM-DD 입니다 ({v})")
        return None


# ---------- 본문 변환 ----------

# 편집기(Pages CMS)가 [ ] { } 앞에 역슬래시를 붙여 저장해도 알아보도록 \\? 허용
NOTE_RE = re.compile(r"^> \\?\[!note\\?\][ \t]*(.*)\n((?:>.*\n?)*)", re.M)
CTA_RE = re.compile(r"\\?\{\\?\{\s*cta\s+([\w-]+)\s*\\?\}\\?\}")
IMG_P_RE = re.compile(r'<p><img alt="([^"]*)" src="([^"]+)"(?: title="([^"]*)")? ?/?></p>')
H2_RE = re.compile(r"<h2>(.*?)</h2>", re.S)
TAG_RE = re.compile(r"<[^>]+>")


def body_to_html(md_text, path, site):
    # > [!note] 제목  → 메모 상자
    def note(m):
        inner = "\n".join(re.sub(r"^> ?", "", ln) for ln in m.group(2).splitlines())
        title = f"<b>{m.group(1).strip()}</b>\n\n" if m.group(1).strip() else ""
        return f'<div class="note" markdown="1">\n{title}{inner}\n</div>\n'
    md_text = NOTE_RE.sub(note, md_text)

    # {{ cta 이름 }}  → site.yml 의 cta 카드
    def cta(m):
        c = (site.get("cta") or {}).get(m.group(1))
        if not c:
            err(f"{path.name}: site.yml 에 cta '{m.group(1)}' 가 없습니다")
            return ""
        return (f'<div class="cta"><b>{c["title"]}</b><p>{c["text"]}</p>'
                f'<a href="{c["url"]}">{c["button"]}</a></div>')
    md_text = CTA_RE.sub(cta, md_text)

    # 편집기(Sveltia CMS)는 CommonMark 기준이라 한글 앞뒤 굵게(**'학딩'**에)를 \*\* 로, 물결(~)을 \~ 로 바꿔 저장 → 되돌림
    md_text = md_text.replace(r"\*\*", "**").replace(r"\~", "~")

    # 그림 파일 이름만 쓰면 /blog/images/ 로
    md_text = re.sub(r"(!\[[^\]]*\]\()(?!https?://|/)([^)\s]+)", r"\1/blog/images/\2", md_text)

    if re.search(r"^#\s", re.sub(r"```.*?```", "", md_text, flags=re.S), re.M):
        err(f"{path.name}: 본문에 '# 제목'(H1)을 쓰지 마세요. 제목은 머리말 title 하나뿐입니다")

    html = markdown.markdown(md_text, extensions=["tables", "fenced_code", "attr_list", "md_in_html", "sane_lists"])

    def figure(m):
        alt, src, cap = m.group(1), m.group(2), m.group(3)
        if not alt or re.search(r"\.(png|jpe?g|webp|gif)$", alt, re.I):
            soft(f"{path.name}: 그림 {src} 의 사진 설명(alt)을 내용이 드러나게 써 주세요 (지금: '{alt}')")
        cap_html = f"<figcaption>{cap}</figcaption>" if cap else ""
        return f'<figure class="fig"><img src="{src}" alt="{alt}" loading="lazy">{cap_html}</figure>'
    html = IMG_P_RE.sub(figure, html)
    html = html.replace("<table>", '<div class="tbl"><table>').replace("</table>", "</table></div>")

    toc, n = [], 0
    def h2(m):
        nonlocal n
        n += 1
        toc.append({"id": f"s{n}", "title": TAG_RE.sub("", m.group(1))})
        marker = "<!--AD_MID-->" if n == 2 else ""
        return f'{marker}<h2 id="s{n}">{m.group(1)}</h2>'
    html = H2_RE.sub(h2, html)

    chars = len(re.sub(r"\s", "", TAG_RE.sub("", html)))
    return html, toc, max(1, math.ceil(chars / 500))


# ---------- 모으기 ----------

def load_categories():
    cats = yaml.safe_load((CONTENT / "categories.yml").read_text("utf-8")) or []
    for i, c in enumerate(cats):
        c["order"] = i
        c.setdefault("short", c["name"])
        c["url"] = f"/blog/category/{c['key']}/"
        c["image"] = f"/blog/assets/cat/{c['key']}.png"
        if not (BLOG / "assets" / "cat" / f"{c['key']}.png").exists():
            err(f"categories.yml: {c['key']} 기본 이미지(blog/assets/cat/{c['key']}.png)가 없습니다")
    return {c["key"]: c for c in cats}


def load_posts(cats, site, today):
    """모든 글을 읽는다. 공개 글의 문제는 빌드 실패, 초안의 문제는 경고만 하고 그 초안을 건너뛴다
    (쓰다 만 초안 하나 때문에 다른 글 배포가 막히지 않게)."""
    global _sink, _soft
    posts, slugs = [], {}
    for path in sorted((CONTENT / "posts").glob("*.md")):
        meta, body = read_front(path)
        if meta is None:
            continue
        _sink, _soft = [], []
        post = load_post(path, meta, body, cats, site, today, slugs)
        problems, light = _sink, _soft
        _sink = _soft = None
        published = meta.get("status") == "published"
        (errors if published else warnings).extend(problems + light)
        if problems:
            continue
        if post:
            posts.append(post)
    posts.sort(key=lambda p: (p["date"], p["slug"]), reverse=True)
    return posts


def load_post(path, meta, body, cats, site, today, slugs):
    missing = [k for k in REQUIRED if not meta.get(k)]
    if missing:
        err(f"{path.name}: 필수 항목이 없습니다 — {', '.join(missing)}")
        return None
    slug = str(meta["slug"])
    if not SLUG_RE.match(slug):
        err(f"{path.name}: slug '{slug}' — 영문 소문자·숫자·하이픈만 씁니다")
    if slug in slugs:
        err(f"{path.name}: slug '{slug}' 가 {slugs[slug]} 와 겹칩니다")
    slugs[slug] = path.name
    if meta["category"] not in cats:
        err(f"{path.name}: 없는 카테고리 '{meta['category']}' (categories.yml 확인)")
        return None
    if meta["status"] not in ("draft", "published"):
        err(f"{path.name}: status 는 draft 또는 published 입니다")
    home = str(meta.get("home") or "none")
    if home not in HOME_SLOTS:
        err(f"{path.name}: home 은 {', '.join(HOME_SLOTS)} 중 하나입니다 ({home})")
    # 썸네일: 파일 이름만 써도 되고, 편집기가 넣는 /blog/images/파일 형태도 받는다
    thumb_file = re.sub(r"^/?blog/images/", "", str(meta.get("thumbnail") or "").strip())
    if thumb_file and not meta.get("thumbnail_alt"):
        err(f"{path.name}: thumbnail 이 있으면 thumbnail_alt(대체텍스트)도 써야 합니다")
    if thumb_file and not (CONTENT / "posts" / "images" / thumb_file).exists():
        err(f"{path.name}: 썸네일 파일 content/posts/images/{thumb_file} 이 없습니다")
    date = as_date(meta["date"], path, "date")
    updated = as_date(meta["updated"], path, "updated") if meta.get("updated") else None
    if date is None:
        return None
    live = meta["status"] == "published" and date <= today
    html, toc, minutes = body_to_html(body, path, site)
    cat = cats[meta["category"]]
    series = meta.get("series") if isinstance(meta.get("series"), dict) and meta["series"].get("name") else None
    return {
        "title": meta["title"], "slug": slug, "description": str(meta["description"]).strip(),
        "date": date, "updated": updated, "cat": cat, "tags": [str(t) for t in meta.get("tags") or [] if t],
        "thumb": f"/blog/images/{thumb_file}" if thumb_file else cat["image"],
        "thumb_alt": meta.get("thumbnail_alt") or f"{cat['name']} 카테고리 기본 이미지",
        "has_thumb": bool(thumb_file), "series": series, "home": home,
        "redirect_from": meta.get("redirect_from") or [], "url": f"/posts/{slug}/",
        "preview_url": f"/_preview/{slug}/", "file": path.stem,
        "html": html, "toc": toc, "minutes": minutes, "draft": not live,
        "status_label": "" if live else ("초안" if meta["status"] == "draft" else f"예약 {date:%m.%d}"),
    }


def load_pages(preview):
    pages = []
    for path in sorted((CONTENT / "pages").glob("*.md")):
        meta, body = read_front(path)
        if meta is None:
            continue
        if meta.get("status") != "published" and not preview:
            continue
        slug = str(meta.get("slug") or path.stem)
        html = markdown.markdown(body, extensions=["tables", "sane_lists"])
        html = html.replace("<table>", '<div class="tbl"><table>').replace("</table>", "</table></div>")
        pages.append({"title": meta.get("title", slug), "slug": slug, "description": meta.get("description", ""),
                      "updated": meta.get("updated"), "url": f"/{slug}/", "draft": meta.get("status") != "published",
                      "html": html})
    return pages


def related(post, posts, k=3):
    def score(p):
        return (p["cat"]["key"] == post["cat"]["key"]) * 2 + len(set(p["tags"]) & set(post["tags"]))
    cands = [p for p in posts if p is not post]
    cands.sort(key=lambda p: (score(p), p["date"]), reverse=True)
    return cands[:k]


# ---------- 쓰기 ----------

def write(rel, text):
    p = OUT / rel.strip("/") / "index.html" if not rel.endswith((".xml", ".txt", ".html")) else OUT / rel.strip("/")
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, "utf-8")


def copy_app():
    ignored = set()
    gi = ROOT / ".gitignore"
    if gi.exists():
        for ln in gi.read_text("utf-8").splitlines():
            ln = ln.strip()
            if ln and not ln.startswith("#") and "*" not in ln:
                ignored.add(ln.strip("/"))
    for item in ROOT.iterdir():
        if item.name in SKIP or item.name in ignored:
            continue
        dst = OUT / item.name
        shutil.copytree(item, dst) if item.is_dir() else shutil.copy2(item, dst)


def pages_of(items):
    return [items[i:i + PER_PAGE] for i in range(0, len(items), PER_PAGE)] or [[]]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", action="store_true", help="초안·예약 글 포함, 광고 자리 표시")
    a = ap.parse_args()

    site = yaml.safe_load((CONTENT / "site.yml").read_text("utf-8"))
    today = dt.datetime.now(KST).date()
    cats = load_categories()
    all_posts = load_posts(cats, site, today)
    pages = load_pages(a.preview)
    if warnings:
        print("초안 경고 — 공개 전에 고쳐 주세요 (필수 항목 문제가 있는 초안은 미리보기에서도 빠집니다):",
              *[f"  - {w}" for w in warnings], sep="\n")
    if errors:
        print("빌드 실패 — 아래를 고쳐 주세요:", *[f"  - {e}" for e in errors], sep="\n")
        sys.exit(1)
    live = [p for p in all_posts if not p["draft"]]
    unlisted = [p for p in all_posts if p["draft"]]  # 초안·예약 글 → /_preview/ 에만
    posts = all_posts if a.preview else live          # 목록·카테고리·관련 글에 쓰는 글

    for c in cats.values():
        c["count"] = sum(1 for p in posts if p["cat"] is c)
    cat_list = sorted(cats.values(), key=lambda c: c["order"])

    env = Environment(loader=FileSystemLoader(BLOG / "templates"), autoescape=select_autoescape(["html"]),
                      trim_blocks=True, lstrip_blocks=True)
    env.filters["ymd"] = lambda d: f"{d:%Y.%m.%d}" if d else ""
    css_ver = hashlib.md5((BLOG / "assets" / "blog.css").read_bytes()).hexdigest()[:8]  # CSS가 바뀌면 주소도 바뀌어 캐시 무효화
    env.globals.update(site=site, cats=cat_list, preview=a.preview, year=today.year, css_ver=css_ver)
    ads_on = bool(site["ads"].get("enabled") and site["ads"].get("client"))
    env.globals["ads_on"] = ads_on
    ad_tpl = env.get_template("partials/ad.html")

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    copy_app()
    shutil.copytree(BLOG / "assets", OUT / "blog" / "assets")
    if (CONTENT / "posts" / "images").exists():
        shutil.copytree(CONTENT / "posts" / "images", OUT / "blog" / "images")

    # 블로그 홈 (벤토만): 큰 카드 = home: large → site.featured → 최신 글,
    # 추천 글 = home: small (최신순 3편), 모자라면 최신 글로 채움. home: none 은 채움에서도 뺀다
    featured = (next((p for p in posts if p["home"] == "large"), None)
                or next((p for p in posts if p["slug"] == site.get("featured")), None)
                or (posts[0] if posts else None))
    picks = [p for p in posts if p["home"] == "small" and p is not featured][:PICKS]
    picks += [p for p in posts if p["home"] != "none" and p is not featured and p not in picks][:PICKS - len(picks)]
    write("/blog/", env.get_template("home.html").render(
        path="/blog/", featured=featured, picks=picks, nav_active="home"))

    # 전체 글 + 쪽 넘김
    chunks = pages_of(posts)
    for i, items in enumerate(chunks, 1):
        path = "/blog/all/" if i == 1 else f"/blog/all/page/{i}/"
        write(path, env.get_template("all.html").render(
            path=path, items=items, total=len(posts), page_no=i, page_total=len(chunks), base="/blog/all/",
            nav_active="all"))

    # 카테고리
    for c in cat_list:
        cposts = [p for p in posts if p["cat"] is c]
        cchunks = pages_of(cposts)
        for i, items in enumerate(cchunks, 1):
            path = c["url"] if i == 1 else f"{c['url']}page/{i}/"
            write(path, env.get_template("list.html").render(
                path=path, cat=c, items=items, page_no=i, page_total=len(cchunks), base=c["url"],
                nav_active=c["key"]))

    # 글 (+ 초안·예약 글은 /_preview/글주소/ 에 검색 제외로)
    def render_post(p, is_preview):
        show = a.preview or is_preview
        mid = ad_tpl.render(slot="mid", preview=show) if (ads_on or show) else ""
        body = Markup(p["html"].replace("<!--AD_MID-->", mid))
        ld = [{
            "@context": "https://schema.org", "@type": "BlogPosting", "headline": p["title"],
            "description": p["description"], "datePublished": p["date"].isoformat(),
            "dateModified": (p["updated"] or p["date"]).isoformat(), "image": site["url"] + p["thumb"],
            "author": {"@type": "Person", "name": site["author"]},
            "publisher": {"@type": "Organization", "name": "학딩", "logo": {"@type": "ImageObject", "url": site["url"] + "/hakding-logo.svg"}},
            "mainEntityOfPage": site["url"] + p["url"]},
            {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "블로그", "item": site["url"] + "/blog/"},
                {"@type": "ListItem", "position": 2, "name": p["cat"]["name"], "item": site["url"] + p["cat"]["url"]},
                {"@type": "ListItem", "position": 3, "name": p["title"], "item": site["url"] + p["url"]}]}]
        return env.get_template("post.html").render(
            path=p["url"], post=p, body=body, related=related(p, posts), nav_active=p["cat"]["key"], preview=show,
            jsonld=Markup(json.dumps(ld, ensure_ascii=False).replace("</", "<\\/")))

    for p in posts:
        write(p["url"], render_post(p, False))
        for old in p["redirect_from"]:
            write(f"/posts/{old}/", env.get_template("redirect.html").render(to=p["url"]))
    for p in unlisted:
        write(p["preview_url"], render_post(p, True))

    # 미리보기 화면: 글을 골라 PC·태블릿·모바일 폭으로 보기 (검색 제외)
    order = sorted(all_posts, key=lambda p: (not p["draft"], -p["date"].toordinal()))
    write("/_preview/", env.get_template("preview.html").render(path="/_preview/", items=order))

    # 소개·개인정보처리방침·문의
    for pg in pages:
        write(pg["url"], env.get_template("page.html").render(path=pg["url"], page=pg, nav_active=""))

    # sitemap · robots · RSS (공개된 것만 — 미리보기에서도 초안은 넣지 않음)
    last = max([p["updated"] or p["date"] for p in live], default=today)
    urls = [("/blog/", last), ("/blog/all/", last)]
    urls += [(c["url"], None) for c in cat_list if any(p["cat"] is c for p in live)]
    urls += [(p["url"], p["updated"] or p["date"]) for p in live]
    urls += [(pg["url"], pg["updated"]) for pg in pages if not pg["draft"]]
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          f"  <url><loc>{site['url']}/</loc></url>"]
    for u, lm in urls:
        sm.append(f"  <url><loc>{escape(site['url'] + u)}</loc>" + (f"<lastmod>{lm}</lastmod>" if lm else "") + "</url>")
    sm.append("</urlset>")
    write("/sitemap.xml", "\n".join(sm) + "\n")
    write("/robots.txt", f"User-agent: *\nAllow: /\nDisallow: /_preview/\n\nSitemap: {site['url']}/sitemap.xml\n")
    items = "".join(
        f"<item><title>{escape(p['title'])}</title><link>{site['url']}{p['url']}</link><guid>{site['url']}{p['url']}</guid>"
        f"<pubDate>{dt.datetime.combine(p['date'], dt.time(6), KST):%a, %d %b %Y %H:%M:%S +0900}</pubDate>"
        f"<category>{escape(p['cat']['name'])}</category><description>{escape(p['description'])}</description></item>"
        for p in live[:20])
    write("/feed.xml", '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>'
          f"<title>{escape(site['name'])}</title><link>{site['url']}/blog/</link>"
          f"<description>{escape(site['home_desc'])}</description><language>ko</language>{items}</channel></rss>\n")

    print(f"빌드 완료 → {OUT}  (공개 {len(live)}편, 초안·예약 {len(unlisted)}편은 /_preview/, 페이지 {len(pages)}개"
          f"{' · 내 PC 미리보기' if a.preview else ''})")


if __name__ == "__main__":
    main()
