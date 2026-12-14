"""🗺️ 운영자 마을 고치기 · 🚧 울타리 정리 점검 (2026-12-14)
- 15 · 31줄 울타리는 처음 마을(34칸까지)에만 · 큰길 위엔 없어요
- 운영자가 바라보는 칸에 울타리를 놓으면 서버(V.med)를 거쳐 다른 사람 화면에도 바로 · 새로 들어온 사람도 받아요 · 원래대로 하면 사라져요
- 보통 이웃은 'medit'를 보내도 아무 일 없어요
로컬: 메모리 서버(INVITE_OFF=1 PORT=8790) 새로 켜고  CHROME=/usr/bin/google-chrome python3 tests/map_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def login(b, name, errs):
    pg = await b.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL)
    await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name)
    await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()")
    await pg.wait_for_timeout(5000)
    return pg


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        errs = []
        adm = await login(b, '조돌맹', errs)
        nb = await login(b, '이웃%d' % (int(time.time()) % 10000), errs)
        f = await nb.evaluate("({n:W.fences.length,mx:Math.max(...W.fences.map(f=>f.x)),road:W.fences.some(f=>f.y===31&&f.x>40)})")
        print('울타리', f)
        if f['mx'] > 34 or f['road']:
            bad('처음 마을 밖에 울타리가 남았어요')
        X, Y = 41, 24
        k0 = await nb.evaluate("W.fences.some(f=>f.x===%d&&f.y===%d)" % (X, Y))
        # 보통 이웃은 못 바꿔요
        await nb.evaluate("Net.send({t:'adm',op:'medit',x:%d,y:%d,k:'f'})" % (X, Y))
        await nb.wait_for_timeout(1200)
        if await nb.evaluate("W.fences.some(f=>f.x===%d&&f.y===%d)" % (X, Y)) != k0:
            bad('보통 이웃이 마을을 바꿨어요')
        # 운영자가 놓으면 이웃 화면에도
        await adm.evaluate("P.x=%d*TS+8;P.y=%d*TS+12;P.dir='right';medToggle(true);medDo('f')" % (X - 1, Y))
        await adm.wait_for_timeout(1500)
        got = await nb.evaluate("[W.fences.some(f=>f.x===%d&&f.y===%d),W.SOL[%d][%d]]" % (X, Y, Y, X))
        print('이웃 화면', got)
        if got != [True, True]:
            bad('운영자가 놓은 울타리가 이웃 화면에 안 왔어요')
        # 새로 들어온 사람도
        nb2 = await login(b, '새이웃%d' % (int(time.time()) % 10000), errs)
        if not await nb2.evaluate("W.fences.some(f=>f.x===%d&&f.y===%d)" % (X, Y)):
            bad('새로 들어온 사람은 고친 울타리를 못 받았어요')
        # 원래대로
        await adm.evaluate("medDo('')")
        await adm.wait_for_timeout(1500)
        if await nb.evaluate("W.fences.some(f=>f.x===%d&&f.y===%d)" % (X, Y)) != k0:
            bad('원래대로가 이웃 화면에 안 왔어요')
        if await adm.evaluate("$('medBar')?1:0") != 1:
            bad('마을 고치기 막대가 안 보여요')
        await b.close()
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 마을 고치기 · 울타리 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
