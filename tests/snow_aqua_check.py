"""❄️ 눈결정 · 🐠 걸어 들어가는 수족관 · 🪑 걸터앉는 자리 · 흔들의자 점검 (2026-12-16) · 서버 TEST_SNOW=1 (「눈결정」 이름은 늘)
- 손으로 낚으면 눈결정이 내려앉고 카드 「기록장에 담기」 → 서버 기록장에 1송이 · 다시 들어와도 남아 있어요
- 꾸며 낸 snow_keep(받지 않은 sd)은 안 담겨요
- 도감관 수족관(aqRoom)이 열리고 닫혀요 · 걸터앉는 자리 4곳에 앉아져요 · 흔들의자 6개 모두 서버가 받아요
로컬: INVITE_OFF=1 TEST_SNOW=1 PORT=8790 서버  CHROME=/usr/bin/google-chrome python3 tests/snow_aqua_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def login(b, name):
    pg = await b.new_page(viewport={'width': 390, 'height': 800})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL)
    await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name)
    await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()")
    await pg.wait_for_timeout(5000)
    await pg.evaluate("try{closeSheet()}catch(e){};0")
    return pg, errs


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        await asyncio.sleep(5)   # 새로 켠 서버는 5초 뒤 한 번 새 출발(모두 끊어요)
        name = '눈결정%d' % (int(time.time()) % 10000)
        pg, errs = await login(b, name)
        await pg.evaluate("Net.send({t:'snow_keep',sd:12345});0")
        await pg.wait_for_timeout(1200)
        if await pg.evaluate("(SNF.l||[]).length"):
            bad('받지 않은 눈결정이 담겼어요')
        await pg.evaluate("""(()=>{for(let y=18;y<30;y++)for(let x=1;x<14;x++){if(isSolid(x,y)||W.T[y][x]==='w')continue;P.x=x*TS+8;P.y=y*TS+12;for(const d of ['down','left','right','up']){P.dir=d;const a=nearAction();if(a&&a.type==='fish'&&a.cast&&W.Z[a.cast.y][a.cast.x]===1)return}}})();0""")
        await pg.evaluate("""window.__bot=setInterval(()=>{try{if(document.querySelector('[data-snkeep]'))return;if(F.mode==='result'){if(F.t>.6)closeResult();return}if(uiOpen){const sw=document.getElementById('sheetwrap');if(sw&&!sw.hidden)closeSheet();return}
          if(F.mode==='reel'&&F.reel){F.reel.prog=100;return}if(F.mode==='idle'||F.mode==='bite'){pressAct();if(CHG)setTimeout(chgEnd,60)}}catch(e){console.error('bot',e)}},250);0""")
        sd = None
        for _ in range(70):
            await pg.wait_for_timeout(1000)
            sd = await pg.evaluate("(()=>{const b=document.querySelector('[data-snkeep]');return b?b.dataset.snkeep:null})()")
            if sd:
                break
        await pg.evaluate("clearInterval(window.__bot);0")
        if not sd:
            bad('손으로 낚았는데 눈결정 카드가 안 떠요')
        else:
            await pg.screenshot(path='/tmp/snowcard.png')
            await pg.evaluate("document.querySelector('[data-snkeep]').click();0")
            await pg.wait_for_timeout(1500)
            n = await pg.evaluate("(SNF.l||[]).length")
            print('눈결정 기록장', n, sd)
            if n != 1:
                bad('눈결정이 기록장에 안 담겼어요 (%s)' % n)
            await pg.evaluate("try{saveState(true)}catch(e){};0")
        # 수족관
        await pg.evaluate("aqRoom();0")
        await pg.wait_for_timeout(1500)
        if not await pg.evaluate("!!document.getElementById('aqRoom')"):
            bad('수족관에 못 들어가요')
        await pg.screenshot(path='/tmp/aqroom.png')
        await pg.evaluate("document.querySelector('[data-aqr=\"out\"]').click();0")
        await pg.wait_for_timeout(400)
        if await pg.evaluate("!!document.getElementById('aqRoom')||uiOpen"):
            bad('수족관에서 못 나와요')
        # 걸터앉는 자리
        r = await pg.evaluate("SEATS.map((q,i)=>{P.sit=null;P.x=q.x*TS+8;P.y=q.y*TS+12;const b=nearBench();if(!b)return 'x'+i;sitBench(b);const ok=!!P.sit;P.sit=null;return ok?'o':'s'+i}).join('')")
        if r != 'oooo':
            bad('걸터앉는 자리 %s' % r)
        # 흔들의자 6개
        nsw = await pg.evaluate("SWG.length")
        got = await pg.evaluate("""(async()=>{const ok=[];for(let i=0;i<SWG.length;i++){swSit(i,0);await new Promise(r=>setTimeout(r,500));ok.push(SWS[i].s.indexOf(Net.me.id)>=0?1:0);swUp();await new Promise(r=>setTimeout(r,300))}return ok.join('')})()""")
        print('흔들의자', nsw, got)
        if nsw < 6 or got != '1' * nsw:
            bad('흔들의자를 서버가 다 받지 않아요 %s' % got)
        await pg.close()
        # 다시 들어와도 남아 있어요
        if sd:
            await asyncio.sleep(2)
            pg2, e2 = await login(b, name)
            await pg2.evaluate("openSnowBook();0")
            await pg2.wait_for_timeout(1500)
            n = await pg2.evaluate("(SNF.l||[]).length")
            if n != 1:
                bad('다시 들어오니 눈결정 기록장이 비었어요 (%s)' % n)
            errs += e2
        await b.close()
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    if fails:
        print('실패 %d' % len(fails))
        sys.exit(1)
    print('✅ 눈결정 · 수족관 · 앉는 자리 · 흔들의자 점검 통과')

asyncio.run(main())
