"""🫧 샘물 한 병 점검 (2026-12-23)
처음 샘에서 떠 온 샘물을 보내면 서버가 뒤따르는 이웃 한 명에게 골드로 보태요 · 받는 사람은 누가 보냈는지 몰라요
로컬: 서버 INVITE_OFF=1 TEST_SWB=1 PORT=8790 (이름이 「샘물」로 시작하면 샘물 한 병이 있는 셈 · 운영자 빼고 모두 뒤따르는 이웃으로 쳐요)
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m):
    print('❌', m); fails.append(m)

async def login(b, name, errs):
    pg = await (await b.new_context()).new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL); await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name); await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(5000)
    await pg.evaluate("try{closeSheet()}catch(e){}")
    return pg

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        errs = []; t = int(time.time()) % 10000
        adm = await login(b, '조돌맹', errs)
        A = await login(b, '샘물%d' % t, errs)
        Bp = await login(b, '뒤%d' % t, errs)
        g0 = await Bp.evaluate("S.gold")
        await A.evaluate("Net.send({t:'swb_give'})"); await A.wait_for_timeout(2500)
        g1 = await Bp.evaluate("S.gold")
        n = await A.evaluate("SWB.n")
        print('알림', await A.evaluate("document.getElementById('toast')&&document.getElementById('toast').textContent"))
        print('받은 쪽 골드', g0, '→', g1, '· 보낸 쪽 남은 병', n)
        if g1 - g0 < 10000: bad('뒤따르는 이웃이 샘물 골드를 못 받았어요')
        if n != 0: bad('보낸 샘물이 줄지 않았어요')
        await A.evaluate("Net.send({t:'swb_give'})"); await A.wait_for_timeout(2000)
        g2 = await Bp.evaluate("S.gold")
        if g2 != g1: bad('같은 날 두 번 받았어요')
        await A.evaluate("bkSheet()"); await A.wait_for_timeout(300)
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 샘물 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
