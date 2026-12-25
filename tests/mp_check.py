"""🏞️ 모두의 물가 점검 (2026-12-25) · 서버 TEST_MP=1 (켜진 채 1단계 짓기 · 「물가」 이름은 손으로 낚으면 늘 재료)
- 물 파기는 재료 없이 · 이웃 화면에도 물 칸이 생겨요 · 남이 지은 칸은 못 되돌려요 · 재료가 없으면 돌길을 못 놓아요
- 물고기 이름은 종류 낱말이 있어야 · 운영자 확인 · 투표는 한 사람 5표"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
async def login(b, nm):
    pg = await (await b.new_context()).new_page(); pg._errs = []
    pg.on('pageerror', lambda e: pg._errs.append(str(e)[:200]))
    await pg.goto(URL); await pg.wait_for_timeout(2500)
    await pg.fill('#tName', nm); await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(5000)
    await pg.evaluate("try{closeSheet()}catch(e){};window._n=[];Net.ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.note)_n.push(m.note)})")
    return pg
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        adm = await login(b, '조돌맹')
        await adm.evaluate("Net.send({t:'adm',op:'mp',reset:1,on:1,next:1})"); await adm.wait_for_timeout(800)
        t = int(time.time()) % 10000
        A = await login(b, '물가%d' % t); B = await login(b, '이웃%d' % t)
        await A.wait_for_timeout(600)
        if not await A.evaluate("MP.on&&MP.ph===1"): bad('시험 서버인데 모두의 물가가 짓기 단계가 아니에요 %s' % await A.evaluate("[MP.on,MP.ph]"))
        # 물 파기 (재료 없이)
        cell = await A.evaluate("""(()=>{for(let y=6;y<=13;y++)for(let x=40;x<=75;x++){if(W.T[y][x]==='g'&&!W.SOL[y][x]&&!MP.c[x+','+y]){Net.send({t:'mp_put',x,y,k:'w'});return [x,y]}}})()""")
        await A.wait_for_timeout(1200)
        r = await B.evaluate("(([x,y])=>({t:W.T[y][x],s:W.SOL[y][x],c:MP.c[x+','+y]}))(%s)" % cell)
        print('물 파기', cell, r)
        if r['t'] != 'w' or not r['s']: bad('이웃 화면에 물 칸이 안 생겼어요')
        await B.evaluate("Net.send({t:'mp_undo',x:%d,y:%d})" % tuple(cell)); await B.wait_for_timeout(900)
        if await A.evaluate("(([x,y])=>W.T[y][x])(%s)" % cell) != 'w': bad('남이 지은 칸을 되돌렸어요')
        await B.evaluate("Net.send({t:'mp_put',x:%d,y:%d,k:'p'})" % (cell[0] + 1, cell[1])); await B.wait_for_timeout(900)
        if not any('재료' in n for n in await B.evaluate("_n")): bad('재료 없이 돌길이 놓였어요')
        # 손으로 낚아 재료
        await A.evaluate("""(()=>{for(let y=18;y<30;y++)for(let x=1;x<14;x++){if(isSolid(x,y)||W.T[y][x]==='w')continue;P.x=x*TS+8;P.y=y*TS+12;for(const d of ['down','left','right','up']){P.dir=d;const a=nearAction();if(a&&a.type==='fish'&&a.cast&&W.Z[a.cast.y][a.cast.x]===1)return}}})()""")
        await A.evaluate("""window.__bot=setInterval(()=>{try{if(F.mode==='result'){if(F.t>.6)closeResult();return}const sw=document.getElementById('sheetwrap');if(uiOpen&&sw&&!sw.hidden){closeSheet();return}
          if(F.mode==='reel'&&F.reel){F.reel.prog=100;return}if(F.mode==='idle'||F.mode==='bite'){pressAct();if(CHG)setTimeout(chgEnd,60)}}catch(e){}},250)""")
        for _ in range(60):
            await A.wait_for_timeout(1000)
            if await A.evaluate("Object.values(MP.mat).reduce((a,b)=>a+b,0)>=1"): break
        await A.evaluate("clearInterval(window.__bot)")
        if await A.evaluate("Object.values(MP.mat).reduce((a,b)=>a+b,0)") < 1: bad('손으로 낚아도 재료가 안 와요')
        # 물고기 이름
        await A.evaluate("Net.send({t:'mp_fish',n:'노을빛 친구'})"); await A.wait_for_timeout(600)
        if not any('종류 낱말' in n for n in await A.evaluate("_n")): bad('종류 낱말 없는 이름이 들어갔어요')
        await A.evaluate("Net.send({t:'mp_fish',n:'노을빛 버들붕어'})"); await A.wait_for_timeout(600)
        await adm.evaluate("Net.send({t:'mp_get'})"); await adm.wait_for_timeout(800)
        fid = await adm.evaluate("(MP.fp.find(f=>f.n==='노을빛 버들붕어')||{}).id")
        if not fid: bad('운영자 화면에 낸 이름이 안 보여요')
        else:
            await adm.evaluate("Net.send({t:'adm',op:'mp',ok:%d})" % fid); await adm.wait_for_timeout(600)
            await adm.evaluate("Net.send({t:'adm',op:'mp',next:1})"); await adm.wait_for_timeout(800)
            await B.evaluate("Net.send({t:'mp_vote',id:%d})" % fid); await B.wait_for_timeout(700)
            await B.evaluate("Net.send({t:'mp_get'})"); await B.wait_for_timeout(700)
            v = await B.evaluate("(MP.fp.find(f=>f.id===%d)||{}).v" % fid)
            if v != 1: bad('투표가 안 세어졌어요 %s' % v)
            await adm.evaluate("Net.send({t:'adm',op:'mp',next:1})"); await adm.wait_for_timeout(1200)
            r = await A.evaluate("(([x,y])=>({ph:MP.ph,n0:FISH[MP_IDS[0]].name,by:FISH[MP_IDS[0]].by,n1:FISH[MP_IDS[1]].name,z:W.Z[y][x],open:bsOpen(36)}))(%s)" % cell)
            print('다 지음', r)
            if r['ph'] != 3 or r['n0'] != '노을빛 버들붕어': bad('다 지었는데 1등 물고기 이름이 안 바뀌었어요 %s' % r)
            if r['z'] != 36 or not r['open']: bad('다 지었는데 물 칸이 모두의 물가 낚시터가 안 됐어요 %s' % r)
        await A.evaluate("mpSheet()"); await A.wait_for_timeout(800)
        await A.screenshot(path='/tmp/mp.png')
        await adm.evaluate("Net.send({t:'adm',op:'mp',reset:1,on:1,next:1})"); await adm.wait_for_timeout(500)
        errs = A._errs + B._errs + adm._errs
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 모두의 물가 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
