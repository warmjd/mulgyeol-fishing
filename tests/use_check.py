"""📊 쓰임 기록 점검 (2026-12-23): 보통 이웃이 창 · 장소 칩을 열고 행동하면 서버 V.use에 쌓이고, 운영자 op 'use'로 볼 수 있어요 · 운영자 것은 안 세요"""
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
        A = await login(b, '기록%d' % t, errs)
        await A.evaluate("openPlace('lib',()=>openSheet('📚 도감관','<div></div>'));closeSheet();openSheet('📒 시험 창 12','<div></div>');closeSheet();Net.send({t:'prof',n:Net.me.name})")
        await A.evaluate("(()=>{const v={};for(const k in USEQ){v[k]=USEQ[k];delete USEQ[k]}Net.send({t:'use',v})})()")
        await A.wait_for_timeout(800)
        adm = await login(b, '조돌맹', errs)
        await adm.evaluate("openSheet('운영자 창','');closeSheet();Net.send({t:'adm',op:'use',days:7})")
        await adm.wait_for_timeout(1200)
        txt = await adm.evaluate("document.getElementById('sheetbody').innerText")
        print(txt[:400])
        if '도감관' not in txt: bad('장소 칩이 안 세졌어요')
        if '시험 창 #' not in txt: bad('창 제목이 안 세졌어요 (숫자는 #으로)')
        if '운영자 창' in txt: bad('운영자 것도 셌어요')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 쓰임 기록 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
