"""💾 저장 사진 · 되돌리기 점검 (2026-12-25): 운영자가 사진을 찍고 → 이웃 골드가 바뀐 뒤 → 그날 사진으로 되돌리면 골드가 돌아와요"""
import asyncio, os, sys, time, json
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
        errs = []; t = int(time.time()) % 10000; nm = '사진%d' % t
        A = await login(b, nm, errs); ad = await login(b, '조돌맹', errs)
        await A.evaluate("Net.flushSave(true)"); await A.wait_for_timeout(1500)
        g0 = await A.evaluate("S.gold")
        await ad.evaluate("Net.send({t:'adm',op:'snap_now'})"); await ad.wait_for_timeout(2500)
        await ad.evaluate("Net.send({t:'adm',op:'give',to:%s,k:'g',n:777777})" % json.dumps(nm)); await A.wait_for_timeout(2500)
        g1 = await A.evaluate("S.gold"); print('골드', g0, '→', g1)
        if g1 != g0 + 777777: bad('운영자 선물이 안 들어왔어요')
        await ad.evaluate("Net.send({t:'adm',op:'snap_list'})"); await ad.wait_for_timeout(1500)
        btn = await ad.evaluate("(()=>{const b=[...document.querySelectorAll('[data-snapb]')].find(b=>b.dataset.snapb.endsWith('|'+%s));return b?b.dataset.snapb:''})()" % json.dumps(nm))
        print('사진 버튼', btn)
        if not btn: bad('저장 사진 목록에 이웃이 없어요')
        else:
            i = int(btn.split('|')[0])
            await ad.evaluate("Net.send({t:'adm',op:'snap_back',i:%d,n:%s})" % (i, json.dumps(nm))); await ad.wait_for_timeout(5000)
            A2 = await login(b, nm, errs); g2 = await A2.evaluate("S.gold"); print('되돌린 뒤', g2)
            if g2 != g0: bad('되돌려도 골드가 그대로예요 (%s)' % g2)
        await b.close()
    print('✅ 저장 사진 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
