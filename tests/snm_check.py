"""⛄ 마을 큰 눈사람 점검 (2026-12-25)
- 혼자 밀면 안 굴러가요 · 다른 이웃이 15초 안에 같이 밀면 한 번 굴러가요
- 다 굴리면 꾸밈은 한 사람 하나 · 여섯 개 다 붙이면 완성 → 광장에 남고 칭호 「눈사람 친구」"""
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
        A = await login(b, '눈A%d' % t, errs); B = await login(b, '눈B%d' % t, errs)
        adm = await login(b, '조돌맹', errs)
        await adm.evaluate("Net.send({t:'adm',op:'snm',reset:1})"); await A.wait_for_timeout(900)
        if not await A.evaluate("SNMS.on"): bad('겨울인데 눈사람이 안 켜져요')
        await A.evaluate("P.x=SNM_POS[0]*TS+8;P.y=SNM_POS[1]*TS+26;P.dir='up'"); await A.wait_for_timeout(600)
        na = await A.evaluate("(nearAction0()||{}).label||''")
        if '눈' not in na: bad('눈덩이 곁 버튼이 안 떠요 %s' % na)
        await A.evaluate("snmSheet()"); await A.wait_for_timeout(700)
        await A.evaluate("document.querySelector('[data-snmpush]').click()"); await A.wait_for_timeout(1000)
        if await A.evaluate("SNMS.b") != 0: bad('혼자 밀었는데 굴러갔어요')
        if not await B.evaluate("SNMS.w"): bad('이웃에게 「밀고 있어요」가 안 보여요')
        await B.evaluate("Net.send({t:'snm_push'})"); await B.wait_for_timeout(1000)
        r = await A.evaluate("({b:SNMS.b,by:SNMS.by})"); print('같이 밀기', r)
        if r['b'] != 1 or len(r['by']) != 2: bad('같이 밀어도 안 굴러가요 %s' % r)
        await adm.evaluate("Net.send({t:'adm',op:'snm',roll:1})"); await A.wait_for_timeout(900)
        await A.evaluate("Net.send({t:'snm_put',k:'eye'})"); await A.wait_for_timeout(900)
        await A.evaluate("Net.send({t:'snm_put',k:'nose'})"); await A.wait_for_timeout(900)
        r = await A.evaluate("SNMS.p"); print('꾸밈', r)
        if r.get('eye') is None or r.get('nose'): bad('한 사람 하나가 이상해요 %s' % r)
        await B.evaluate("Net.send({t:'snm_put',k:'nose'})"); await B.wait_for_timeout(900)
        for k in ['btn', 'scarf', 'hat', 'arm']:
            await adm.evaluate("Net.send({t:'snm_put',k:'%s'})" % k); await adm.wait_for_timeout(850)
        await A.wait_for_timeout(1200)
        r = await A.evaluate("({l:SNMS.l.length,r:SNMS.r,b:SNMS.b,ti:owns('t_snm')})"); print('완성', r)
        if r['l'] != 1 or r['r'] != 2 or r['b'] != 0: bad('다 붙여도 완성이 안 돼요 %s' % r)
        if not r['ti']: bad('함께한 이웃이 칭호를 못 받았어요')
        await A.evaluate("P.x=SNM_DONE[0][0]*TS+8;P.y=SNM_DONE[0][1]*TS+26;snmSheet(0)"); await A.wait_for_timeout(900)
        await A.screenshot(path='/tmp/snm1.png')
        await A.evaluate("closeSheet();P.x=SNM_POS[0]*TS+20;P.y=SNM_POS[1]*TS+40"); await A.wait_for_timeout(900)
        await A.screenshot(path='/tmp/snm2.png')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 마을 큰 눈사람 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
