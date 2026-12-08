"""☁️ 하늘낚시 지킴 점검 (2026-12-08)
서버를 TEST_SKY=1로 켜면 하늘 낚시터가 열린 셈이에요.
1) 하늘 입질 표 없이 신화 손님을 보내면 골드가 안 늘어야 해요
2) 흔한 손님은 표 없이도 5천 골드 (3초 간격)
3) 화면이 정한 등급(r)은 무시해요
로컬: INVITE_OFF=1 TEST_SKY=1 PORT=8790 node server.js  →  python3 tests/sky_check.py"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): fails.append(m); print('❌', m)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page()
        await pg.goto(URL); await pg.wait_for_timeout(2000)
        await pg.fill('#tName', '하늘점검%d' % (int(time.time()) % 1000)); await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(5000)
        g0 = await pg.evaluate("S.gold")
        await pg.evaluate("Net.send({t:'sky_got',id:'m1',r:5})"); await pg.wait_for_timeout(1500)
        g1 = await pg.evaluate("S.gold")
        print('표 없는 신화', g0, '→', g1)
        if g1 != g0: bad('표 없는 신화 손님에 골드가 들어왔어요')
        await pg.wait_for_timeout(3200)
        await pg.evaluate("Net.send({t:'sky_got',id:'d1',r:5})"); await pg.wait_for_timeout(1500)
        g2 = await pg.evaluate("S.gold")
        print('흔한 손님(r=5라고 우겨도)', g1, '→', g2)
        if g2 - g1 != 17500: bad('흔한 손님 값이 1만7천5백이 아니에요 (%s)' % (g2 - g1))
        await pg.evaluate("Net.send({t:'sky_got',id:'d2'})"); await pg.wait_for_timeout(1200)
        g3 = await pg.evaluate("S.gold")
        if g3 != g2: bad('3초 안에 또 받았어요')
        await b.close()
    print('✅ 하늘 점검 통과' if not fails else '실패 %d' % len(fails)); sys.exit(1 if fails else 0)
asyncio.run(main())
