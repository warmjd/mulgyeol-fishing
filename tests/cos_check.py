"""🎀 치장 사기 · 되팔기 점검 (2026-12-08 밤)
온라인: 운영자가 받은 찌를 되팔면 반값이 들어오고 가방에서 빠져요 · 안 가진 것 · 예전에 산 것(서버가 모르는 것)은 거절 · 값은 서버 표(cos_price.json)
새 이웃: 산 찌는 서버가 골드를 빼고 되팔 수 있어요 · 골드가 모자라면 거절
로컬: 서버 PORT=8790 (INVITE_OFF=1) 켜고  CHROME=/usr/bin/google-chrome python3 tests/cos_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def login(b, name, errs):
    pg = await b.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL)
    await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name)
    await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()")
    await pg.wait_for_timeout(6000)
    if name == '조돌맹':   # 운영자 찌 선물은 저장이 있는 두 번째 로그인부터 (서버를 막 켰을 땐 저장이 없어요) → 한 번 다시 이어요
        await pg.evaluate("(()=>{try{Net.flushSave(true)}catch(e){}setTimeout(()=>{try{Net.ws.close()}catch(e){}},1500)})()")
        await pg.wait_for_timeout(9000)
    await pg.evaluate("(()=>{window.__cr=[];const o=cosR;cosR=m=>{window.__cr.push(m);o(m)};return 1})()")
    return pg


async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        if os.environ.get('COS_ADMIN', '1') == '1':
            pg = await login(b, '조돌맹', errs)
            if not await pg.evaluate("ONLINE&&owns('b_eternal')"):
                print('· 운영자로 들어가지 못해서 운영자 점검은 건너뛰어요')
            else:
                r = await pg.evaluate("""(async()=>{const id='b_eternal',p=cosPriceMap()[id],g0=S.gold;S.cos.look.bob=id;Net.send({t:'cos_sell',id});await new Promise(r=>setTimeout(r,1500));
                  const m=window.__cr.pop()||{};return{p,g0,g1:S.gold,own:owns(id),look:S.cos.look.bob,m}})()""")
                if r['m'].get('note') or r['g1'] - r['g0'] != r['p'] // 2 or r['own'] or r['look'] != 'basicbob':
                    bad('운영자 찌 되팔기가 이상해요: %s' % r)
                else:
                    print('✅ 운영자 찌 되팔기 +%s · 가방에서 빠짐 · 기본 찌로' % r['m'].get('dgold'))
                r = await pg.evaluate("(async()=>{Net.send({t:'cos_sell',id:'b_eternal'});await new Promise(r=>setTimeout(r,1000));return(window.__cr.pop()||{}).note||''})()")
                if '가지고' not in r:
                    bad('안 가진 찌를 또 팔 수 있어요: %s' % r)
                # 다시 사기 → 서버가 골드를 빼요
                r = await pg.evaluate("(async()=>{Net.send({t:'cos_sell',id:'b2_cork'});await new Promise(r=>setTimeout(r,1200));const g0=S.gold,p=cosPriceMap().b2_cork;buyCos('b2_cork',true);await new Promise(r=>setTimeout(r,1500));return{d:g0-S.gold,p,own:owns('b2_cork')}})()")
                if r['d'] != 0 or not r['own']:   # 12-25: 운영자는 골드 없이 바로 받아요
                    bad('다시 사기가 이상해요: %s' % r)
                else:
                    print('✅ 다시 사기 · 운영자는 골드 없이 받아요')
            await pg.close()
        pg = await login(b, '치장%d' % (int(time.time()) % 10000), errs)
        r = await pg.evaluate("(async()=>{Net.send({t:'cos_buy',id:'b2_cork'});await new Promise(r=>setTimeout(r,1200));return{n:(window.__cr.pop()||{}).note||'',own:owns('b2_cork')}})()")
        if '부족' not in r['n'] or r['own']:
            bad('골드가 모자란데 찌를 샀어요: %s' % r)
        else:
            print('✅ 골드가 모자라면 서버가 막아요')
        r = await pg.evaluate("(async()=>{S.cos.own.push('b2_abyss');Net.send({t:'cos_sell',id:'b2_abyss'});await new Promise(r=>setTimeout(r,1200));return(window.__cr.pop()||{}).note||''})()")
        if not r:
            bad('화면에만 있는 찌(서버가 모르는 것)를 되팔 수 있어요')
        else:
            print('✅ 서버가 모르는 찌는 못 팔아요 · %s' % r)
        await pg.close()
        await b.close()
    if errs:
        bad('스크립트 오류: %s' % errs[:3])
    print('✅ 치장 점검 끝' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
