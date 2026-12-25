"""🍲 마을 큰 솥 점검 (2026-12-25)
- 가방 물고기를 솥에 넣으면 가방에서 빠지고 솥에 들어가요 · 하루 2마리까지
- 운영자 「채워서 끓이기」 → 잔치 · 한 그릇은 한 사람 한 번 · 먹은 이웃 목록"""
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
        A = await login(b, '솥%d' % t, errs)
        adm = await login(b, '조돌맹', errs)
        an = await A.evaluate("Net.me.name")
        await adm.evaluate("Net.send({t:'adm',op:'pot',reset:1})"); await adm.wait_for_timeout(600)
        await adm.evaluate("Net.send({t:'adm',op:'give',to:'%s',k:'1',n:3})" % an); await A.wait_for_timeout(1800)
        if await A.evaluate("(S.inv[1]|0)") < 3: bad('시험용 물고기가 가방에 안 왔어요')
        await A.evaluate("P.x=POT_POS[0]*TS+8;P.y=POT_POS[1]*TS+30;P.dir='up'"); await A.wait_for_timeout(700)
        na = await A.evaluate("(nearAction0()||{}).label||''")
        if '솥' not in na: bad('솥 곁에서 버튼이 안 떠요 %s' % na)
        await A.evaluate("potSheet()"); await A.wait_for_timeout(900)
        for i in range(3):
            await A.evaluate("(document.querySelector('[data-potf]')||{click(){}}).click()"); await A.wait_for_timeout(1100)
        r = await A.evaluate("({f:POTS.f.length,td:POTS.td,inv:S.inv[1]|0})")
        print('넣기', r)
        if r['f'] != 2 or r['td'] != 2 or r['inv'] != 1: bad('솥 넣기 · 하루 2마리가 이상해요 %s' % r)
        await adm.evaluate("Net.send({t:'adm',op:'pot',fill:1})"); await A.wait_for_timeout(1500)
        if not await A.evaluate("potFeast()"): bad('운영자 채우기 뒤 국이 안 끓어요')
        print('국', await A.evaluate("POTS.nm"))
        await A.evaluate("potSheet()"); await A.wait_for_timeout(800)
        await A.evaluate("document.querySelector('[data-poteat]').click()"); await A.wait_for_timeout(1200)
        await A.evaluate("Net.send({t:'pot_eat'})"); await A.wait_for_timeout(1200)
        r2 = await A.evaluate("({e:POTS.e,b:POTB>Date.now()})")
        print('먹기', r2)
        if r2['e'].count(an) != 1 or not r2['b']: bad('한 그릇 먹기가 이상해요 %s' % r2)
        await A.screenshot(path='/tmp/pot1.png')
        await adm.evaluate("Net.send({t:'adm',op:'pot',end:1})"); await A.wait_for_timeout(800)
        await A.evaluate("Net.send({t:'pot_get'})"); await A.wait_for_timeout(1000)
        r3 = await A.evaluate("({st:POTS.st,r:POTS.r,h:POTS.h.length})")
        print('다음 솥', r3)
        if r3['st'] != 'fill' or r3['r'] < 2 or r3['h'] < 1: bad('잔치가 끝나도 다음 솥으로 안 넘어가요 %s' % r3)
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 마을 큰 솥 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
