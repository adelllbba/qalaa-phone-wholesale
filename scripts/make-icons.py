# -*- coding: utf-8 -*-
"""توليد أيقونات PWA لقلعة فون — رسم هندسي محلي بالكامل (Pillow، بلا خدمات خارجية).

قلعة ببرجين وبوابة تحمل هاتفًا، على خلفية #09090B، بخط زمردى وحيد (#10B981).
نرسم بدقة 2048 ثم ننزل — حواف نظيفة.
"""
from PIL import Image, ImageDraw
import os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', 'public', 'icons'))
os.makedirs(OUT, exist_ok=True)

BG = (9, 9, 11, 255)          # #09090B
SURFACE = (24, 24, 27, 255)   # #18181B
LINE = (39, 39, 42, 255)      # #27272A
EMERALD = (16, 185, 129, 255) # #10B981
SCREEN = (17, 17, 19, 255)

S = 2048  # لوحة الرسم المضاعفة


def draw_master(rounded: bool) -> Image.Image:
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    if rounded:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.215), fill=BG)
    else:
        d.rectangle([0, 0, S - 1, S - 1], fill=BG)

    # خط القلعة الأرضي — الشارة الزمردية الوحيدة
    d.line([(300, 1360), (1748, 1360)], fill=EMERALD, width=44)

    def tower(x0: int) -> None:
        x1 = x0 + 300
        d.rounded_rectangle([x0, 780, x1, 1360], radius=24,
                            fill=SURFACE, outline=LINE, width=12)
        for i in range(3):  # الشرفات — ثلاثة أسنان
            tx = x0 + i * 112
            d.rectangle([tx, 680, tx + 76, 780], fill=SURFACE, outline=LINE, width=10)

    tower(300)
    tower(1448)

    # الكتلة المركزية
    d.rounded_rectangle([600, 920, 1448, 1360], radius=24,
                        fill=SURFACE, outline=LINE, width=12)
    for i in range(3):
        tx = 784 + i * 190
        d.rectangle([tx, 820, tx + 100, 920], fill=SURFACE, outline=LINE, width=10)

    # الهاتف داخل البوابة
    d.rounded_rectangle([880, 960, 1168, 1300], radius=90,
                        fill=BG, outline=EMERALD, width=22)
    d.rounded_rectangle([920, 1020, 1128, 1220], radius=30, fill=SCREEN)
    d.ellipse([1004, 1240, 1044, 1280], fill=EMERALD)

    return img


def save(img: Image.Image, size: int, name: str) -> None:
    img.resize((size, size), Image.LANCZOS).save(
        os.path.join(OUT, name), 'PNG', optimize=True)
    print('OK', name)


master_round = draw_master(rounded=True)   # زوايا مدوّرة — أيقونة عادية
master_full = draw_master(rounded=False)   # خلفية ممتدة — maskable / iOS

save(master_round, 512, 'icon-512.png')
save(master_round, 192, 'icon-192.png')
save(master_full, 512, 'maskable-512.png')
save(master_full, 192, 'maskable-192.png')
save(master_full, 180, 'apple-touch-icon.png')

print('تمت الأيقونات ->', OUT)
