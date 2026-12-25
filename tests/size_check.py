"""📏 크기 메달 · 마을 크기 기록 점검 (2026-12-25)
- 손으로 낚으면 내 최고 크기 · 마을 기록이 남고, 도감 자세히 칸 · 물결 끝판 창 · 기록판에 크기 메달이 보여요
- 화면이 터무니없는 크기(평균의 3.8배 넘게)를 보내도 서버는 마을 기록에 안 올려요"""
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
        A = await login(b, '크기%d' % t, errs); B = await login(b, '부풀%d' % t, errs)
        if await A.evaluate("[szMedR(1.1),szMedR(1.2),szMedR(1.5),szMedR(2.1)].join()") != '0,1,2,3': bad('메달 기준이 이상해요')
        await A.evaluate(BOT)
        for i in range(90):
            await A.wait_for_timeout(1000)
            if await A.evaluate("(S.stats.catches|0)") >= 2: break
        await A.evaluate("clearInterval(window.__bot)"); await A.wait_for_timeout(1500)
        await A.evaluate("Net.flushSave(true)"); await A.wait_for_timeout(2000)
        await A.evaluate("VREC=null;Net.send({t:'rec_list'})"); await A.wait_for_timeout(1200)
        an = await A.evaluate("Net.me.name")
        r = await A.evaluate("Object.entries((VREC&&VREC.rec)||{}).filter(e=>e[1][1]===Net.me.name).length")
        print('A 마을 기록', r)
        if r < 1: bad('손으로 낚아도 마을 크기 기록이 안 남아요')
        id_ = await A.evaluate("+Object.keys(S.sdex||{}).find(k=>S.dex[k])")
        dd = await A.evaluate("dexDetail(%d)" % id_)
        if '내 최고' not in dd: bad('도감 자세히 칸에 크기 줄이 없어요')
        await A.evaluate("openGoal()"); await A.wait_for_timeout(600)
        if '크기 메달' not in await A.evaluate("document.getElementById('sheetbody').textContent"): bad('끝판 창에 크기 메달이 없어요')
        await A.evaluate("closeSheet()")
        await B.evaluate("window.__o=Net.send.bind(Net);Net.send=m=>{if(m&&m.t==='save'&&m.data&&m.data.dex){for(const k in m.data.dex)if(m.data.sdex&&m.data.sdex[k])m.data.dex[k].best=15000}return window.__o(m)}")
        await B.evaluate(BOT)
        for i in range(90):
            await B.wait_for_timeout(1000)
            try:
                if await B.evaluate("(S.stats.catches|0)") >= 2: break
            except Exception: break
        try:
            await B.evaluate("clearInterval(window.__bot)"); await B.wait_for_timeout(1500)
            await B.evaluate("Net.flushSave(true)")
        except Exception as e: print('부풀린 화면은 다시 불러와졌어요', str(e)[:60])
        await A.wait_for_timeout(3000)
        await A.evaluate("VREC=null;Net.send({t:'rec_list'})"); await A.wait_for_timeout(1200)
        big = await A.evaluate("Object.values((VREC&&VREC.rec)||{}).filter(v=>v[0]>=15000).length")
        print('부풀린 기록', big)
        if big: bad('터무니없는 크기가 마을 기록에 올라갔어요')
        await A.evaluate("openEvents&&openEvents()"); await A.wait_for_timeout(800)
        await A.screenshot(path='/tmp/size1.png')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 크기 기록 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
