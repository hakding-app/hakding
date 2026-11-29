"""블로그 이미지 만들기 (Pillow) — 한 번 만들어 커밋해 두고, 디자인을 바꿀 때만 다시 실행한다.

python scripts/make_blog_images.py                 # 카테고리 기본 이미지 → blog/assets/cat/<key>.png
python scripts/make_blog_images.py --sample-chart  # 샘플 글용 막대 차트 → content/posts/images/

기본 이미지는 썸네일이 없는 글의 목록 이미지·공유 미리보기(og:image)로 쓰인다. 글자는 넣지 않는다.
"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
W, H = 1200, 630
BG, GROUND = (245, 242, 238), (236, 230, 223)
PEACH, PEACH_D, PEACH_L = (243, 176, 142), (180, 87, 43), (252, 235, 223)
INK, WHITE = (87, 83, 78), (255, 255, 255)


def base():
    im = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(im)
    d.ellipse((-200, 400, W + 200, 1100), fill=GROUND)  # 카드 아래쪽 언덕
    return im, d


def panel(d, box, r=28):
    x0, y0, x1, y1 = box
    d.rounded_rectangle((x0 + 6, y0 + 10, x1 + 6, y1 + 10), r, fill=(229, 222, 214))  # 그림자
    d.rounded_rectangle(box, r, fill=WHITE)


def middle_school(d):  # 학교군 지도: 구역 3개 + 핀
    panel(d, (330, 130, 870, 500))
    d.polygon([(380, 190), (560, 170), (600, 300), (420, 330)], fill=PEACH_L, outline=PEACH, width=4)
    d.polygon([(560, 170), (800, 200), (790, 330), (600, 300)], fill=(246, 238, 232), outline=PEACH, width=4)
    d.polygon([(420, 330), (600, 300), (790, 330), (760, 450), (440, 450)], fill=PEACH_L, outline=PEACH, width=4)
    for x, y in [(480, 250), (690, 255), (600, 395)]:
        d.ellipse((x - 18, y - 18, x + 18, y + 18), fill=PEACH_D)
        d.ellipse((x - 7, y - 7, x + 7, y + 7), fill=WHITE)


def high_school(d):  # 등급 막대
    panel(d, (330, 130, 870, 500))
    for i, h in enumerate([120, 190, 250, 160, 90]):
        x = 400 + i * 88
        d.rounded_rectangle((x, 450 - h, x + 56, 450), 10, fill=PEACH_D if i == 2 else PEACH)
    d.line((380, 452, 820, 452), fill=(220, 210, 200), width=4)


def academy(d):  # 체크리스트
    panel(d, (380, 120, 820, 510))
    for i in range(4):
        y = 180 + i * 80
        d.rounded_rectangle((430, y, 480, y + 50), 12, fill=PEACH if i < 3 else PEACH_L, outline=PEACH, width=3)
        if i < 3:
            d.line((442, y + 26, 455, y + 38, 470, y + 14), fill=WHITE, width=7, joint="curve")
        d.rounded_rectangle((505, y + 14, 760 - i * 30, y + 36), 11, fill=(240, 234, 228))


def elementary(d):  # 달력
    panel(d, (360, 120, 840, 510))
    d.rounded_rectangle((360, 120, 840, 200), 28, fill=PEACH)
    d.rectangle((360, 170, 840, 200), fill=PEACH)
    for r in range(4):
        for c in range(6):
            x, y = 400 + c * 70, 230 + r * 66
            fill = PEACH_D if (r, c) == (1, 3) else PEACH_L if (r + c) % 4 == 0 else (243, 238, 233)
            d.rounded_rectangle((x, y, x + 46, y + 44), 10, fill=fill)


DRAW = {"middle-school": middle_school, "high-school": high_school, "academy": academy, "elementary": elementary}


def make_category_images():
    out = ROOT / "blog" / "assets" / "cat"
    out.mkdir(parents=True, exist_ok=True)
    for key, fn in DRAW.items():
        im, d = base()
        fn(d)
        im.save(out / f"{key}.png", optimize=True)
        print("saved", out / f"{key}.png")


def make_sample_chart():
    font = ImageFont.truetype("C:/Windows/Fonts/malgun.ttf", 30)
    bold = ImageFont.truetype("C:/Windows/Fonts/malgunbd.ttf", 30)
    rows = [("언양", 1.17), ("진장·염포", 1.19), ("복산·병영", 1.09), ("구영", 0.83), ("울산 전체", 1.01)]
    im = Image.new("RGB", (W, H), WHITE)
    d = ImageDraw.Draw(im)
    x0, scale = 260, 700
    one = x0 + int(1.0 * scale)
    for i, (name, v) in enumerate(rows):
        y = 70 + i * 105
        d.text((x0 - 24, y + 22), name, font=font, fill=INK, anchor="rm")
        d.rounded_rectangle((x0, y, x0 + int(v * scale), y + 46), 12, fill=PEACH_D if v > 1.05 else PEACH)
        d.text((x0 + int(v * scale) + 14, y + 22), f"{v:.2f}", font=bold, fill=INK, anchor="lm")
    d.line((one, 50, one, 590), fill=(200, 190, 180), width=3)
    d.text((one + 8, 596), "1.0 = 딱 맞음", font=font, fill=(150, 140, 130), anchor="lm")
    out = ROOT / "content" / "posts" / "images"
    out.mkdir(parents=True, exist_ok=True)
    im.save(out / "sample-school-group-ratio.png", optimize=True)
    print("saved", out / "sample-school-group-ratio.png")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample-chart", action="store_true")
    a = ap.parse_args()
    make_sample_chart() if a.sample_chart else make_category_images()
