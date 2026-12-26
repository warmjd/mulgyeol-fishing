"""🏠 마을 귀환권 점검 (2026-12-26)
새 버전 줄을 눌러 새로고침한 화면(예전 버전 표시 mg_updrw)이면 한 장 · 같은 버전으로 또 해도 그대로 · 쓰면 마을 광장 · 0장이면 서버가 거절
로컬: 서버 PORT=8790 (INVITE_OFF=1) 켜고  CHROME=/usr/bin/google-chrome python3 tests/vrt_check.py"""
import asyncio, os, sys
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
async def login(pg, flag):
    await pg.goto(URL); await pg.wait_for_timeout(2000)
    if flag: await pg.evaluate("localStorage.setItem('mg_updrw','oldbuild00')")
    await pg.fill('#tName', '귀환시험'); await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(6000)
    await pg.evaluate("try{closeSheet()}catch(e){};try{document.getElementById('askwrap').hidden=true}catch(e){}")
async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await (await b.new_context()).new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await login(pg, False)
        n0 = await pg.evaluate("VRT.n")
        if n0 != 0: bad('처음부터 귀환권이 있어요 %s' % n0)
        await pg.evaluate("Net.flushSave(true)"); await pg.wait_for_timeout(1500)
        await login(pg, True)
        n1 = await pg.evaluate("VRT.n")
        await pg.evaluate("Net.flushSave(true)"); await pg.wait_for_timeout(1500)
        await login(pg, True)
        n2 = await pg.evaluate("VRT.n")
        print('귀환권', n0, n1, n2)
        if n1 != 1: bad('업데이트 새로고침 뒤 한 장이 안 와요 %s' % n1)
        if n2 != 1: bad('같은 버전으로 또 받았어요 %s' % n2)
        html = await pg.evaluate("openBag();document.getElementById('sheetbody').innerHTML")
        if '마을 귀환권' not in html: bad('가방에 귀환권 버튼이 없어요')
        r = await pg.evaluate("""(async()=>{const Z=m=>new Promise(r=>setTimeout(r,m));closeSheet();P.x=W.spawn.x+40*TS;P.y=W.spawn.y;await Z(300);
          VRT.ask=Date.now();Net.send({t:'vrt_use'});await Z(1500);const d=Math.hypot(P.x-W.spawn.x,P.y-W.spawn.y);
          VRT.ask=Date.now();Net.send({t:'vrt_use'});await Z(1200);return {d,n:VRT.n}})()""")
        print('쓰기', r)
        if r['d'] > 64: bad('마을 광장으로 안 갔어요 %s' % r)
        if r['n'] != 0: bad('남은 장 수가 이상해요 %s' % r)
        await b.close()
    if errs: bad('스크립트 오류 %s' % errs[:3])
    if fails: print('실패', len(fails)); sys.exit(1)
    print('✅ 마을 귀환권 점검 통과')
asyncio.run(main())
