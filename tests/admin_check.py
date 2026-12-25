"""🛠️ 운영자 계정 점검 (2026-12-25 · 조돌맹 「운영자 버튼 안 눌러도 뭐든 사고 뭐든 · 버튼 하나로 그 유저 옆으로」)
- 운영자 골드는 저절로 넉넉해요 · 뽑기 · 낚시로만 나오는 치장도 바로 받아요
- 위 줄 「운영」 → 이웃 「옆으로」 한 번이면 그 사람 곁으로 · 보통 이웃은 버튼이 안 보여요"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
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
        A = await login(b, '운점%d' % t, errs)
        adm = await login(b, '조돌맹', errs)
        an = await A.evaluate("Net.me.name")
        await adm.evaluate("P.x=10*TS;P.y=25*TS"); await A.evaluate("P.x=60*TS;P.y=30*TS"); await adm.wait_for_timeout(6500)
        g = await adm.evaluate("S.gold")
        print('운영자 골드', g)
        if g < 1e13: bad('운영자 골드가 안 채워졌어요 %s' % g)
        if await A.evaluate("!$('bAdm').hidden"): bad('보통 이웃에게 운영 버튼이 보여요')
        if await adm.evaluate("$('bAdm').hidden"): bad('운영자에게 운영 버튼이 안 보여요')
        cid = await adm.evaluate("(SEAT2.map(q=>'sk_'+q[0]).find(id=>!owns(id))||'')")
        await adm.evaluate("buyCos('%s')" % cid); await adm.wait_for_timeout(1500)
        if not await adm.evaluate("owns('%s')" % cid): bad('운영자가 뽑기 의자를 바로 못 받아요 %s' % cid)
        r = await A.evaluate("Net.send({t:'cos_buy',id:'%s'})" % cid); await A.wait_for_timeout(900)
        if await A.evaluate("owns('%s')" % cid): bad('보통 이웃도 뽑기 치장을 살 수 있어요')
        await adm.evaluate("$('bAdm').click()"); await adm.wait_for_timeout(700)
        n = await adm.evaluate("document.querySelectorAll('[data-admgo]').length")
        if n < 1: bad('이웃 목록이 비었어요')
        await adm.screenshot(path='/tmp/admq.png')
        await adm.evaluate("document.querySelector('[data-admgo=\"%s\"]').click()" % an); await adm.wait_for_timeout(1800)
        d = await adm.evaluate("Math.hypot(P.x-60*TS,P.y-30*TS)/TS")
        print('옆으로 뒤 거리(칸)', round(d, 1))
        if d > 3: bad('옆으로 가지 않았어요 %s' % d)
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 운영자 계정 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
