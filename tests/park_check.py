"""🅿️ 탈것 주차장 점검 (2026-12-26)
운영자가 탈것을 타고 주차장 칸에 세우면 내리고 · 다른 이웃 화면에도 그 칸에 보여요 · 남의 칸엔 못 세워요 · 가진 탈것만 · 다시 타기 · 빼기
로컬: 메모리 서버(INVITE_OFF=1 PORT=8790) 켜고  CHROME=/usr/bin/google-chrome python3 tests/park_check.py  (SHOT=1이면 /tmp/park_*.png)"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
async def login(b, name, errs):
    pg = await (await b.new_context(viewport={'width': 400, 'height': 760})).new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL); await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name); await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(5500)
    await pg.evaluate("try{closeSheet()}catch(e){}")
    return pg
async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        adm = await login(b, '조돌맹', errs)
        nb = await login(b, '주차%d' % (int(time.time()) % 10000), errs)
        go = "P.x=(PARK.x+5)*TS+8;P.y=(PARK.y+3)*TS+8;P.dir='down'"
        await adm.evaluate(go); await nb.evaluate(go)
        await adm.evaluate("Net.send({t:'ride_get'})"); await adm.wait_for_timeout(1200)
        rid = await adm.evaluate("rideBest()"); print('탈것', rid)
        await adm.evaluate("Net.send({t:'ride_on',id:'%s'})" % rid); await adm.wait_for_timeout(1200)
        r = await adm.evaluate("(()=>{const a=nearAction0&&nearAction0();return {on:RIDE.on,lab:a&&a.label}})()")
        print('운영자', r)
        if r['on'] != rid: bad('탈것에 안 탔어요')
        if r['lab'] != '주차장': bad('주차장 안에서 버튼이 안 떠요 %s' % r)
        await adm.evaluate("parkSheet()"); await adm.wait_for_timeout(800)
        if not await adm.evaluate("!!document.querySelector('[data-pk=put][data-pki=\"2\"]')"): bad('세우기 버튼이 없어요')
        await adm.evaluate("document.querySelector('[data-pk=put][data-pki=\"2\"]').click()"); await adm.wait_for_timeout(1500)
        r = await adm.evaluate("({on:RIDE.on,s:PARKS.s[2]})"); print('세운 뒤', r)
        if r['on'] or not r['s'] or not r['s'][1].startswith(rid): bad('세운 뒤가 이상해요 %s' % r)
        await nb.wait_for_timeout(800)
        s = await nb.evaluate("PARKS.s[2]"); print('이웃이 본 칸', s)
        if not s: bad('이웃 화면에 안 보여요')
        await nb.evaluate("Net.send({t:'park_put',i:2,id:RIDES[0][0]})"); await nb.wait_for_timeout(1000)
        s2 = await nb.evaluate("PARKS.s[2]&&PARKS.s[2][0]")
        if s2 != '조돌맹': bad('남의 칸을 빼앗았어요 %s' % s2)
        await nb.evaluate("Net.send({t:'park_put',i:5,id:RIDES[0][0]})"); await nb.wait_for_timeout(1000)
        if await nb.evaluate("!!PARKS.s[5]"): bad('없는 탈것을 세웠어요')
        await nb.evaluate("render.cX=0;"); await nb.wait_for_timeout(600)
        if os.environ.get('SHOT'):
            await nb.evaluate("P.x=(PARK.x+5)*TS;P.y=(PARK.y+8)*TS"); await nb.wait_for_timeout(1000); await nb.screenshot(path='/tmp/park_1.png')
            await adm.evaluate("parkRender(1)"); await adm.wait_for_timeout(600); await adm.screenshot(path='/tmp/park_2.png')
        await adm.evaluate("Net.send({t:'park_take',ride:1})"); await adm.wait_for_timeout(1500)
        r = await adm.evaluate("({on:RIDE.on,s:PARKS.s[2]||null})"); print('다시 타기', r)
        if r['on'] != rid or r['s']: bad('다시 타기가 이상해요 %s' % r)
        await b.close()
    if errs: bad('스크립트 오류 %s' % errs[:3])
    if fails: print('실패', len(fails)); sys.exit(1)
    print('✅ 탈것 주차장 점검 통과')
asyncio.run(main())
