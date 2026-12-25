"""🌉 물결 큰 다리 점검 (2026-12-25) · 서버 TEST_BRG=1 (공사가 켜진 채 시작 · 「다리」 이름은 손으로 낚으면 늘 판자)
- 손으로 낚으면 판자 · 판자를 보태면 단계 판자 수가 늘고 · 같은 사람은 하루 2장까지 · 판자가 다 차도 사람이 모자라면 같은 사람은 못 보태요
- 단계가 오르면 다리 칸을 걸을 수 있고(물이 아님) · 다리 옆 물로 낚시 버튼이 떠요 · 공사를 끄면 다리가 사라져요"""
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
    await pg.evaluate("try{closeSheet()}catch(e){}")
    return pg
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        adm = await login(b, '조돌맹')
        await adm.evaluate("Net.send({t:'adm',op:'brg',on:1,reset:1})"); await adm.wait_for_timeout(800)
        pg = await login(b, '다리%d' % (int(time.time()) % 10000))
        await pg.wait_for_timeout(800)
        if not await pg.evaluate("BRG.on"): bad('시험 서버인데 공사가 꺼져 있어요')
        await pg.evaluate("""(()=>{for(let y=18;y<30;y++)for(let x=1;x<14;x++){if(isSolid(x,y)||W.T[y][x]==='w')continue;P.x=x*TS+8;P.y=y*TS+12;for(const d of ['down','left','right','up']){P.dir=d;const a=nearAction();if(a&&a.type==='fish'&&a.cast&&W.Z[a.cast.y][a.cast.x]===1)return}}})()""")
        await pg.evaluate("""window.__bot=setInterval(()=>{try{if(F.mode==='result'){if(F.t>.6)closeResult();return}const sw=document.getElementById('sheetwrap');if(uiOpen&&sw&&!sw.hidden){closeSheet();return}
          if(F.mode==='reel'&&F.reel){F.reel.prog=100;return}if(F.mode==='idle'||F.mode==='bite'){pressAct();if(CHG)setTimeout(chgEnd,60)}}catch(e){}},250)""")
        for _ in range(80):
            await pg.wait_for_timeout(1000)
            if await pg.evaluate("BRG.p>=2"): break
        await pg.evaluate("clearInterval(window.__bot)")
        if await pg.evaluate("BRG.p") < 2: bad('손으로 낚아도 판자가 안 와요 (%s)' % await pg.evaluate("BRG.p"))
        await pg.evaluate("brgSheet()"); await pg.wait_for_timeout(800)
        for _ in range(3):
            await pg.evaluate("Net.send({t:'brg_put'})"); await pg.wait_for_timeout(900)
        r = await pg.evaluate("({c:BRG.c,td:BRG.td,wn:BRG.wn.length})")
        print('보탬', r)
        if r['c'] != 2 or r['td'] != 2: bad('하루 2장까지만 보태져야 해요 %s' % r)
        if '판자 보태기' not in await pg.evaluate("document.getElementById('sheetbody').innerText"): bad('다리 창이 안 열려요')
        # 단계를 올리면 걸을 수 있어요 (운영자 op로)
        await adm.evaluate("Net.send({t:'adm',op:'brg',st:5})"); await adm.wait_for_timeout(1500)
        print('상태', await pg.evaluate('[BRG.on,BRG.st,Net.state]'))
        r = await pg.evaluate("""(()=>{S.zones=[1,2,3,4,5,6];const L=BRG_T(),[x,y]=L[Math.floor(L.length/2)];P.x=x*TS+8;P.y=y*TS+12;const ok=!blockedAt(P.x,P.y)&&!isWaterT(x,y);let fish=false;for(const d of ['down','up','left','right']){P.dir=d;const a=nearAction();if(a&&a.type==='fish')fish=true}return{n:L.length,set:BRG.set.size,ok,fish,end:L[L.length-1]}})()""")
        print('다리', r)
        if r['set'] != r['n'] or r['n'] < 40: bad('다 지었는데 다리 칸이 모자라요 %s' % r)
        if not r['ok']: bad('다리 위를 걸을 수 없어요')
        if not r['fish']: bad('다리 위에서 옆 물로 낚시 버튼이 안 떠요')
        await pg.screenshot(path='/tmp/bridge.png')
        await adm.evaluate("Net.send({t:'adm',op:'brg',on:0})"); await adm.wait_for_timeout(1500)
        if await pg.evaluate("BRG.set.size"): bad('공사를 꺼도 다리가 남아 있어요')
        await adm.evaluate("Net.send({t:'adm',op:'brg',on:1,reset:1})"); await adm.wait_for_timeout(600)
        errs = pg._errs + adm._errs
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 물결 큰 다리 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
