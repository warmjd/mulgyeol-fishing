"""🐟 이달의 큰 물고기 점검 (2026-12-25)
- 손으로 낚을 때마다 마을 줄이 한 번 당겨져요 · 운영자 「거의 다」 + 한 마리 더 → 끌어올림 · 함께한 이웃 칭호 「함께 끌어올린 손」
- 꾸며 낸 'hold'는 줄을 안 당겨요"""
import asyncio, os, sys, time, re
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
src = open(os.path.join(os.path.dirname(__file__), 'playthrough.py')).read()
BOT = re.search(r'BOT = """(.*?)"""', src, re.S).group(1)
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
        A = await login(b, '큰물%d' % t, errs); adm = await login(b, '조돌맹', errs)
        await adm.evaluate("Net.send({t:'adm',op:'mf',reset:1})"); await A.wait_for_timeout(1000)
        await A.evaluate("Net.send({t:'hold',f:1,c:'mid',fc:1})"); await A.wait_for_timeout(800)
        if await A.evaluate("MFS.n") != 0: bad('꾸며 낸 낚시로 줄이 당겨졌어요')
        await A.evaluate(BOT)
        for i in range(120):
            await A.wait_for_timeout(1000)
            if await A.evaluate("MFS.td") >= 2: break
        await A.evaluate("clearInterval(window.__bot)"); await A.wait_for_timeout(2500)
        r = await A.evaluate("({n:MFS.n,td:MFS.td,by:MFS.by})"); print('당기기', r)
        if r['n'] < 2 or r['td'] < 2: bad('손으로 낚아도 줄이 안 당겨져요 %s' % r)
        await adm.evaluate("Net.send({t:'adm',op:'mf',full:1})"); await A.wait_for_timeout(1000)
        await A.evaluate(BOT)
        for i in range(90):
            await A.wait_for_timeout(1000)
            if await A.evaluate("MFS.done"): break
        await A.evaluate("clearInterval(window.__bot)"); await A.wait_for_timeout(2500)
        r = await A.evaluate("({d:MFS.done,by:MFS.by,ti:owns('t_mf')})"); print('끌어올림', r)
        if not r['d']: bad('다 당겨도 안 올라와요')
        if not r['ti']: bad('함께한 이웃이 칭호를 못 받았어요')
        await A.evaluate("try{closeSheet()}catch(e){};F.mode='idle';P.x=MF_POS[0]*TS+8;P.y=MF_POS[1]*TS+30;P.dir='down'"); await A.wait_for_timeout(800)
        na = await A.evaluate("(nearAction0()||{}).label||''")
        if '큰 물고기' not in na: bad('말뚝 곁 버튼이 안 떠요 %s' % na)
        await A.screenshot(path='/tmp/mf2.png')
        await A.evaluate("mfSheet()"); await A.wait_for_timeout(900); await A.screenshot(path='/tmp/mf1.png')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 이달의 큰 물고기 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
