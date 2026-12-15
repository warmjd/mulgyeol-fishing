"""🪣 우물 물고기 · 🎀 탈것 꾸미기 · ❄️ 겨울 탈것 점검 (2026-12-15)
- 우물(zone 30)에서 손으로 낚으면 우물 물고기(f.well)가 잡혀요 · 서버가 저장을 받아요
- 마구간 「탈것 꾸미기」에서 사면 서버가 골드를 빼고, 끼면 친구 화면에도 look.rg로 보여요
- 탈것 22종 · 겨울 탈것은 RIDE_WINTER
로컬: INVITE_OFF=1 PORT=8790 서버  CHROME=/usr/bin/google-chrome python3 tests/well_gear_check.py
"""
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def login(b, name):
    pg = await (await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)).new_page()
    pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append(str(e)[:200]))
    await pg.goto(URL)
    await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name)
    await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()")
    await pg.wait_for_timeout(5000)
    await pg.evaluate("try{closeSheet()}catch(e){}")
    return pg


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        name = '우물점검%d' % (int(time.time()) % 10000)
        pg = await login(b, name)
        ad = await login(b, '조돌맹')
        n = await pg.evaluate("[RIDES.length,[...RIDE_WINTER].length,WELL_IDS.length,W.Z[WELL[1]][WELL[0]]]")
        print('탈것 · 겨울 · 우물 물고기 · 우물 물', n)
        if n[0] != 22 or n[1] != 3 or n[2] != 5 or n[3] != 30:
            bad('표가 이상해요 %s' % n)
        # 🪣 우물 앞에 서서 낚기
        ok = await pg.evaluate("""(()=>{const[wx,wy]=WELL;for(const[dx,dy,d] of [[0,1,'up'],[-1,0,'right'],[1,0,'left'],[0,-1,'down']]){const x=wx+dx,y=wy+dy;if(isSolid(x,y))continue;P.x=x*TS+8;P.y=y*TS+12;P.dir=d;const a=nearAction();if(a&&a.type==='fish'&&a.cast&&W.Z[a.cast.y][a.cast.x]===30)return d}return null})()""")
        if not ok:
            bad('우물 앞에서 낚시 버튼이 안 떠요')
        await pg.evaluate("""window.__bot=setInterval(()=>{try{if(F.mode==='result'){if(F.t>.6)closeResult();return}if(uiOpen){const sw=document.getElementById('sheetwrap');if(sw&&!sw.hidden)closeSheet();return}
          if(F.mode==='reel'&&F.reel){F.reel.prog=100;return}if(F.mode==='idle'||F.mode==='bite'){pressAct();if(CHG)setTimeout(chgEnd,60)}}catch(e){console.error('bot',e)}},250)""")
        got = []
        for _ in range(90):
            await pg.wait_for_timeout(1000)
            got = await pg.evaluate("Object.keys(S.sdex||{}).map(Number)")
            if len(got) >= 2:
                break
        await pg.evaluate("clearInterval(window.__bot)")
        wells = await pg.evaluate("Object.keys(S.sdex||{}).map(Number).filter(i=>FISH[i]&&FISH[i].well).map(i=>FISH[i].name)")
        print('우물에서 만난 종', wells, got)
        if not wells or len(wells) != len(got):
            bad('우물에서 우물 물고기가 안 잡혀요 %s' % got)
        await pg.evaluate("saveState(true)")
        await pg.wait_for_timeout(3000)
        rej = await pg.evaluate("(document.getElementById('toast')||{}).textContent||''")
        if '되돌' in rej or '거절' in rej:
            bad('서버가 우물 물고기 저장을 거절했어요: ' + rej)
        # 🎀 탈것 꾸미기 사기 · 끼기 · 친구 화면
        await ad.evaluate("Net.send({t:'adm',op:'give',to:%s,k:'g',n:5000000})" % json.dumps(name))
        await pg.wait_for_timeout(2500)
        await pg.evaluate("rideShop(1)")
        await pg.wait_for_timeout(500)
        nrow = await pg.evaluate("document.querySelectorAll('[data-rgbuy]').length")
        if nrow < 10:
            bad('마구간에 탈것 꾸미기 줄이 없어요 (%s)' % nrow)
        g0 = await pg.evaluate("S.gold")
        await pg.evaluate("document.querySelector('[data-rgbuy=\"rg_check\"]').click()")
        await pg.wait_for_timeout(1200)
        await pg.evaluate("(()=>{const b=document.getElementById('askOk');if(b&&b.offsetParent)b.click()})()")
        await pg.wait_for_timeout(2000)
        st = await pg.evaluate("[owns('rg_check'),S.cos.look.rg,S.gold]")
        print('산 뒤', st, '처음 골드', g0)
        if not st[0] or st[1] != 'rg_check' or st[2] >= g0:
            bad('탈것 꾸미기를 사도 안 끼워지거나 골드가 안 빠졌어요 %s' % st)
        await pg.wait_for_timeout(2500)
        seen = await ad.evaluate("(()=>{const o=[...others.values()].find(o=>o.name===%s);return o&&o.look?o.look.rg:null})()" % json.dumps(name))
        print('친구 화면 rg', seen)
        if seen != 'rg_check':
            bad('친구 화면에 탈것 꾸미기가 안 보여요 (%s)' % seen)
        await pg.screenshot(path='/tmp/rgshop.png')
        for q in (pg, ad):
            if q.errs:
                bad('스크립트 오류 %s' % q.errs[:3])
        await b.close()
    if fails:
        print('❌ 실패', len(fails))
        sys.exit(1)
    print('✅ 우물 · 탈것 꾸미기 점검 통과')


asyncio.run(main())
