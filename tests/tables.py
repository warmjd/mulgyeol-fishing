"""🗂️ 서버가 믿는 표 만들기 (2026-12-09)

화면(index.html)에서 꺼내 서버가 읽는 JSON으로 적어 둬요. consistency.py가 화면 ↔ 파일을 늘 맞춰 봐요.
  · cos_price.json  — 치장 값 (cosPriceMap · 사기 · 되팔기)
  · fish_pool.json  — 낚시터 · 등급마다 물고기 (fishPoolMap · 서버가 어떤 물고기가 물지 골라요)
  · hs_tiles.json   — 물빛 포인트가 생길 수 있는 물 칸 (hsTileMap · 지도를 바꾸면 다시)
  · pages.json      — 도감 쪽 [이름, 물고기 id] (pageMap · 쪽을 처음 다 채운 사람)
  · fish_len.json   — 물고기 평균 길이 (fishLenMap · 마을 크기 기록 상한)
  · drops.json      — 물결 보물 (dropMap · 낚시로만 · 등급)
치장 · 물고기를 바꾸면:  python3 tests/tables.py --write  (python3 -m http.server 8811 켜 두기)
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

URL = os.environ.get('PAGE_URL', 'http://0.0.0.0:8811/index.html')
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await b.new_page()
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        t = await pg.evaluate("({cos: cosPriceMap(), pool: fishPoolMap(), hs: hsTileMap(), pg: pageMap(), ln: fishLenMap(), dr: dropMap()})")
        await b.close()
    out = {'cos_price.json': dict(sorted(t['cos'].items())), 'fish_pool.json': t['pool'], 'hs_tiles.json': t['hs'], 'pages.json': t['pg'], 'fish_len.json': t['ln'], 'drops.json': t['dr']}
    for fn, d in out.items():
        s = json.dumps(d, ensure_ascii=False, separators=(',', ':')) + '\n'
        if '--write' in sys.argv:
            open(os.path.join(ROOT, fn), 'w').write(s)
            print('적음', fn, len(d))
        else:
            old = open(os.path.join(ROOT, fn)).read() if os.path.exists(os.path.join(ROOT, fn)) else ''
            print(fn, '같아요' if old == s else '달라요 → --write')

asyncio.run(main())
