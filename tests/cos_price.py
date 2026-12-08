"""🎀 치장 값 표 만들기 (2026-12-08 밤)

서버는 치장 값을 모르니 화면 COS(cosRebal 뒤)에서 꺼내 cos_price.json으로 적어 둬요.
치장 값 · 새 치장을 바꾸면:  python3 tests/cos_price.py --write  (http.server 8811 켜 두기)
consistency.py가 화면 값 ↔ cos_price.json을 늘 맞춰 봐요.
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

URL = os.environ.get('PAGE_URL', 'http://0.0.0.0:8811/index.html')


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await b.new_page()
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        m = await pg.evaluate("cosPriceMap()")
        await b.close()
    m = dict(sorted(m.items()))
    if '--write' in sys.argv:
        open(os.path.join(os.path.dirname(__file__), '..', 'cos_price.json'), 'w').write(json.dumps(m, ensure_ascii=False, separators=(',', ':')) + '\n')
        print('cos_price.json', len(m), '개')
    else:
        print(json.dumps(m)[:300])

asyncio.run(main())
