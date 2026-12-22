"""📷 사진작가 찰칵 점검 (2026-12-22)
- 찰칵이 있는 자리로 가면 「📷 사진작가」 버튼 · 컨셉을 적고 찍으면 사진첩에 걸려요 · 이웃 화면에서도 보이고 좋아요가 돼요
로컬: INVITE_OFF=1 PORT=8790 서버  CHROME=/usr/bin/google-chrome python3 tests/photo_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m):
    fails.append(m); print('❌', m)
async def login(b, name, errs):
    pg = await b.new_page()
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
        A = await login(b, '찍힘%d' % t, errs)
        await A.evaluate("(()=>{const q=phNow();P.x=q[0]*TS+8+TS;P.y=q[1]*TS+12})()")
        await A.wait_for_timeout(800)
        act = await A.evaluate("(()=>{const a=nearAction();return a&&a.type})()")
        print('버튼', act)
        if act != 'photo': bad('사진작가 곁에서 버튼이 안 나와요')
        await A.evaluate("phSheet()"); await A.wait_for_timeout(1000)
        await A.fill('#phCap', '겨울 바다 산책')
        await A.evaluate("document.querySelector('[data-phshot]').click()")
        await A.wait_for_timeout(400)
        g = await A.evaluate("PHG.go&&PHG.go.sp")
        print('사진 자리', g)
        if not g: bad('사진 자리를 못 골랐어요')
        else: await A.evaluate("(()=>{const q=PHG.go.sp;P.x=q.x*TS+8;P.y=q.y*TS+12;P.moving=false})()")
        await A.wait_for_timeout(4500)
        r = await A.evaluate("({t:document.getElementById('sheettitle').textContent,n:document.querySelectorAll('.phc').length,c:document.querySelector('.phc .phw')&&document.querySelector('.phc .phw').textContent,len:(PHG.list&&PHG.list[0]&&PHG.list[0].img.length)||0})")
        print('사진첩', r)
        if r['n'] < 1 or '겨울 바다' not in (r['c'] or ''): bad('찍은 사진이 사진첩에 안 걸렸어요')
        await A.screenshot(path='/tmp/photo.png')
        if os.environ.get('PH_DUMP'):
            import base64; open('/tmp/ph1.jpg','wb').write(base64.b64decode((await A.evaluate('PHG.list[0].img')).split(',')[1]))
        fg = await A.evaluate("getComputedStyle(document.querySelector('.phb button')).color")
        print('지우기 글자색', fg)
        if fg in ('rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'): bad('사진첩 버튼 글자가 안 보여요')
        B = await login(b, '구경꾼%d' % t, errs)
        await B.evaluate("phSheet()"); await B.wait_for_timeout(1500)
        await B.evaluate("document.querySelector('[data-phlike]').click()"); await B.wait_for_timeout(1200)
        ln = await B.evaluate("document.querySelector('.phb i').textContent")
        print('좋아요', ln)
        if '1' not in ln: bad('이웃이 좋아요를 못 눌러요')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 사진작가 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
