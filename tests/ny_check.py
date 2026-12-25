"""🎆 새해 불꽃 점검 (2026-12-25 · 서버 TEST_NY=1)
- 「불꽃」으로 시작하는 이름은 손으로 낚을 때마다 씨앗이 걸려요 (하루 8개까지는 그대로)
- 불꽃 통에 넣으면 이웃 화면 목록에도 · 칭호 「새해 첫 불꽃」
- 운영자 미리 보기(15초 뒤) → 카운트다운 숫자 · 하늘에 불꽃"""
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
        A = await login(b, '불꽃%d' % t, errs)
        B = await login(b, '구경%d' % t, errs)
        await A.evaluate(BOT)
        for i in range(150):
            await A.wait_for_timeout(1000)
            if await A.evaluate("NYS.td") >= 8 and await A.evaluate("(S.stats.catches|0)") >= 9: break
        await A.evaluate("clearInterval(window.__bot)"); await A.wait_for_timeout(2500)
        r = await A.evaluate("({td:NYS.td,mine:NYS.mine,c:S.stats.catches|0})")
        print('씨앗', r)
        if r['mine'] < 6 or r['mine'] > 8: bad('씨앗이 안 걸리거나 하루 8개를 넘었어요 %s' % r)
        await A.evaluate("try{closeSheet()}catch(e){};F.mode='idle';P.x=NY_POS[0]*TS+8;P.y=NY_POS[1]*TS+30;P.dir='up'"); await A.wait_for_timeout(800)
        na = await A.evaluate("(nearAction0()||{}).label||''")
        if '불꽃' not in na: bad('불꽃 통 곁에서 버튼이 안 떠요 %s' % na)
        await A.evaluate("nySheet()"); await A.wait_for_timeout(900)
        await A.evaluate("document.querySelector('[data-nyc=\"2\"]').click()"); await A.wait_for_timeout(300)
        await A.evaluate("document.querySelector('[data-nyput=\"all\"]').click()"); await A.wait_for_timeout(1500)
        r2 = await A.evaluate("({mine:NYS.mine,l:NYS.l,ti:!!(S.cos.own||{}).t_ny27})")
        print('넣기', r2)
        if r2['mine'] != 0 or not r2['l'] or r2['l'][0][2] != 2: bad('불꽃 통에 넣기 · 빛깔이 안 돼요 %s' % r2)
        if not r2['ti']: bad('칭호 새해 첫 불꽃이 안 왔어요')
        if not await B.evaluate("NYS.l.some(q=>q[0].startsWith('불꽃'))"): bad('이웃 화면에 넣은 사람이 안 보여요')
        await A.screenshot(path='/tmp/ny1.png')
        adm = await login(b, '조돌맹', errs)
        await adm.evaluate("Net.send({t:'adm',op:'ny',show:1})"); await adm.wait_for_timeout(1500)
        await B.evaluate("try{closeSheet()}catch(e){}")
        await B.wait_for_timeout(8500)
        n = await B.evaluate("(document.getElementById('nybig')||{}).textContent||''")
        print('카운트다운', n)
        if not n.isdigit(): bad('마지막 10초 숫자가 안 보여요 %s' % n)
        await B.wait_for_timeout(9000)
        await B.screenshot(path='/tmp/ny2.png')
        if await B.evaluate("nyShowT()") < 0 or await B.evaluate("nyBursts().length") < 6: bad('불꽃 쇼가 안 시작됐어요')
        await adm.evaluate("Net.send({t:'adm',op:'ny',back:1})"); await adm.wait_for_timeout(800)
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 새해 불꽃 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
