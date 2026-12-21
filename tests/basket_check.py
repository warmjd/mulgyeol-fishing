"""🧺 물결 바구니 점검 (2026-12-21)
운영자(조돌맹)가 골드 · 물고기를 바구니에 두면 서버가 뒤따라오는 이웃에게 하루 한 번 조용히 나눠요 · 준 사람은 일지 한 줄만
로컬: 서버 INVITE_OFF=1 TEST_BK=1 PORT=8790 켜고  CHROME=/usr/bin/google-chrome python3 tests/basket_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def login(b, name, errs):
    pg = await (await b.new_context()).new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL)
    await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name)
    await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()")
    await pg.wait_for_timeout(5000)
    await pg.evaluate("try{closeSheet()}catch(e){}")
    return pg


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        errs = []
        a = await login(b, '조돌맹', errs)
        await a.evaluate("Net.send({t:'adm',op:'give',to:Net.me.name,k:'g',n:200000})")
        await a.wait_for_timeout(1500)
        g0 = await a.evaluate("S.gold")
        await a.evaluate("Net.flushSave(true);setTimeout(()=>Net.send({t:'bk_put',g:50000}),300)")
        await a.wait_for_timeout(2000)
        ra = await a.evaluate("({g:S.gold,l:BKL.length,near:!!bkPos()})")
        print('운영자', g0, ra)
        if ra['g'] != g0 - 50000 or ra['l'] < 1:
            bad('골드를 두고 갔는데 골드가 줄지 않거나 일지 한 줄이 없어요: %s' % ra)
        sh = await a.evaluate("(()=>{bkSheet();const n=document.querySelectorAll('#sheetbody .bkl').length;closeSheet();return n>=1})()")
        if not sh:
            bad('바구니 창에 일지 한 줄이 안 보여요')
        nb = 'bk%d' % (int(time.time()) % 10000)
        c = await login(b, nb, errs)
        cg0 = await c.evaluate("S.gold")
        await c.evaluate("Net.send({t:'bk_get'})")
        await c.wait_for_timeout(3500)
        cg1 = await c.evaluate("S.gold")
        print('새 이웃', cg0, '→', cg1)
        if cg1 - cg0 != 10000:
            bad('뒤따라오는 이웃이 바구니에서 1만 골드를 받지 못했어요 (%s → %s)' % (cg0, cg1))
        await c.evaluate("Net.send({t:'bk_get'})")
        await c.wait_for_timeout(3000)
        cg2 = await c.evaluate("S.gold")
        if cg2 != cg1:
            bad('하루에 두 번 받았어요')
        if errs:
            bad('스크립트 오류 %s' % errs[:3])
        await b.close()
    if fails:
        sys.exit(1)
    print('✅ 물결 바구니 점검 통과')

asyncio.run(main())
