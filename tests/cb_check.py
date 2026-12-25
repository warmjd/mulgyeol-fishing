"""🌸 봄 벚꽃길 점검 (2026-12-25 · 서버 TEST_CB=1이면 봄)
- 빈 자리에 벚나무 심기 · 하루 한 그루 · 한 나무에 하루 한 번 물
- 운영자 「거의 다」 + 마지막 나무에 물 한 번 → 모두 활짝 · 칭호 「벚꽃길 사람」"""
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
        A = await login(b, '벚A%d' % t, errs); B = await login(b, '벚B%d' % t, errs); adm = await login(b, '조돌맹', errs)
        await adm.evaluate("Net.send({t:'adm',op:'cb',reset:1})"); await A.wait_for_timeout(900)
        if not await A.evaluate("CBS.on"): bad('시험 서버인데 봄이 아니에요')
        await A.evaluate("P.x=CB_SPOTS[2][0]*TS+8;P.y=CB_SPOTS[2][1]*TS+12;P.dir='down'"); await A.wait_for_timeout(500)
        na = await A.evaluate("(nearAction0()||{}).label||''")
        if '심기' not in na: bad('빈 자리 버튼이 안 떠요 %s' % na)
        await A.evaluate("cbSheet(2)"); await A.wait_for_timeout(700)
        await A.evaluate("document.querySelector('[data-cbplant]').click()"); await A.wait_for_timeout(900)
        await A.evaluate("Net.send({t:'cb_plant',i:3})"); await A.wait_for_timeout(900)
        r = await A.evaluate("Object.keys(CBS.s)"); print('심기', r)
        if r != ['2']: bad('하루 한 그루가 이상해요 %s' % r)
        if not await B.evaluate("!!CBS.s[2]"): bad('이웃 화면에 심은 나무가 안 보여요')
        await B.evaluate("Net.send({t:'cb_water',i:2})"); await B.wait_for_timeout(900)
        await B.evaluate("Net.send({t:'cb_water',i:2})"); await B.wait_for_timeout(900)
        r = await B.evaluate("CBS.s[2]"); print('물', r)
        if r['n'] != 1: bad('한 나무에 하루 한 번이 이상해요 %s' % r)
        await adm.evaluate("Net.send({t:'adm',op:'cb',fill:1})"); await A.wait_for_timeout(1000)
        await A.evaluate("Net.send({t:'cb_water',i:13})"); await A.wait_for_timeout(1300)
        r = await A.evaluate("({d:CBS.done,b:Object.values(CBS.s).filter(q=>q.b).length,ti:owns('t_cb')})"); print('꽃길', r)
        if not r['d'] or r['b'] != 14: bad('다 피어도 꽃길이 완성 안 돼요 %s' % r)
        if not r['ti']: bad('함께 가꾼 이웃이 칭호를 못 받았어요')
        await A.evaluate("P.x=CB_SPOTS[5][0]*TS+8;P.y=CB_SPOTS[5][1]*TS+34;P.dir='up'"); await A.wait_for_timeout(1500)
        await A.screenshot(path='/tmp/cb1.png')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 봄 벚꽃길 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
