"""👥 마을 단체 사진 점검 (2026-12-25)
- 사진작가 창 「단체 사진」 → 곁의 이웃에게 「하나, 둘…」 · 3초 뒤 모두 나란히 한 장 · 사진첩 카드에 함께 찍힌 이름 · 함께 찍힌 이웃에게도 내 사진처럼
- 멀리 있는 이웃 이름은 서버가 빼요"""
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
        A = await login(b, '단A%d' % t, errs); B = await login(b, '단B%d' % t, errs); C = await login(b, '단C%d' % t, errs); D = await login(b, '단D%d' % t, errs)
        for i, pg in enumerate([A, B, C]):
            await pg.evaluate("P.x=(41+%d)*TS+8;P.y=24*TS+12;P.dir='down'" % i)
        await D.evaluate("P.x=80*TS;P.y=30*TS")
        await A.wait_for_timeout(2500)
        n = await A.evaluate("phMates().length")
        if n != 2: bad('곁의 이웃 수가 이상해요 %s' % n)
        await A.evaluate("phRender()"); await A.wait_for_timeout(500)
        if not await A.evaluate("!!document.querySelector('[data-phgrp]')"): bad('단체 사진 버튼이 안 보여요')
        await A.evaluate("document.querySelector('[data-phgrp]').click()"); await A.wait_for_timeout(900)
        await B.screenshot(path='/tmp/grp0.png')
        await A.wait_for_timeout(5000)
        r = await A.evaluate("(PHG.list||[])[0]||{}")
        g = r.get('g') or []
        print('단체 사진', g, len(r.get('img', '')))
        if len(g) != 3: bad('함께 찍힌 이름이 이상해요 %s' % g)
        await A.evaluate("Net.send({t:'ph_put',img:(PHG.list||[])[0].img,c:'시험',g:['%s']})" % (await D.evaluate("Net.me.name"))); await A.wait_for_timeout(1200)
        r2 = await A.evaluate("(PHG.list||[])[0]||{}")
        if r2.get('g') and len(r2['g']) > 1: bad('멀리 있는 이웃 이름이 들어갔어요 %s' % r2.get('g'))
        await B.evaluate("Net.send({t:'ph_get'})"); await B.wait_for_timeout(1000)
        mine = await B.evaluate("(PHG.list||[]).some(p=>p.mine&&p.g&&p.g.length===3)")
        if not mine: bad('함께 찍힌 이웃 사진첩에 내 사진으로 안 보여요')
        await A.evaluate("phSheet()"); await A.wait_for_timeout(900)
        await A.screenshot(path='/tmp/grp1.png')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 마을 단체 사진 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
