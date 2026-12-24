"""🌈 모임 물때 점검 (2026-12-24): 서버 TEST_GATH=1이면 「모임」으로 시작하는 이름이 있을 때 20초마다 모임 물때가 열려요 · 골드는 안 붙고 그 물가 둘레에만 무지개 날씨"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        errs = []
        pg = await (await b.new_context()).new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(URL); await pg.wait_for_timeout(2500)
        await pg.fill('#tName', '모임%d' % (int(time.time()) % 10000)); await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(5000)
        await pg.evaluate("try{closeSheet()}catch(e){}")
        on = False
        for _ in range(30):
            await pg.wait_for_timeout(1500)
            if await pg.evaluate("gathNow().on"): on = True; break
        if not on: bad('모임 물때가 안 열렸어요')
        else:
            r = await pg.evaluate("""(()=>{const G=gathNow(),sp=gathSpot(G.z);P.x=sp.x;P.y=sp.y;const near=weatherNow();P.x=sp.x+TS*40;P.y=sp.y;const far=gathRb();P.x=sp.x;P.y=sp.y;return{near,far,z:G.z}})()""")
            print(r)
            if r['near'] != 'rainbow': bad('모임 물가에 무지개가 안 떴어요')
            if r['far']: bad('멀리서도 무지개예요')
        g0 = await pg.evaluate("S.gold")
        await pg.wait_for_timeout(500)
        src = await pg.evaluate("String(questTick)")
        if '+fmtShort(GATHG.g)' in src: bad('모임 골드 글이 남았어요')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 모임 물때 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
