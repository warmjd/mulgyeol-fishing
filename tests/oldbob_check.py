"""🎣 옛 찌 낚기 점검 (2026-12-14) · 서버 TEST_OLDBOB=1 (늘 걸려요)
- 손으로 낚으면 서버가 안 가진 찌 하나를 주고 「옛 찌」 카드가 떠요 · 「바로 끼기」로 끼워져요
- 서버가 고르지 않은 물고기로 'hold'를 보내면 찌가 안 와요
로컬: INVITE_OFF=1 TEST_OLDBOB=1 PORT=8790 서버  CHROME=/usr/bin/google-chrome python3 tests/oldbob_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await b.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        await pg.fill('#tName', '옛찌%d' % (int(time.time()) % 10000))
        await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(5000)
        await pg.evaluate("try{closeSheet()}catch(e){}")
        n0 = await pg.evaluate("S.cos.own.length")
        # 꾸며 낸 'hold'는 찌를 안 받아요
        await pg.evaluate("Net.send({t:'hold',f:1,c:'mid',fc:1})")
        await pg.wait_for_timeout(1500)
        if await pg.evaluate("OLDB.q.length") or await pg.evaluate("S.cos.own.length") != n0:
            bad('서버가 고르지 않은 물고기로도 옛 찌가 왔어요')
        # 연못 물가에서 손으로 한 마리
        await pg.evaluate("""(()=>{for(let y=18;y<30;y++)for(let x=1;x<14;x++){if(isSolid(x,y)||W.T[y][x]==='w')continue;P.x=x*TS+8;P.y=y*TS+12;for(const d of ['down','left','right','up']){P.dir=d;const a=nearAction();if(a&&a.type==='fish'&&a.cast&&W.Z[a.cast.y][a.cast.x]===1)return}}})()""")
        await pg.evaluate("""window.__bot=setInterval(()=>{try{if(F.mode==='result'){if(F.t>.6)closeResult();return}if(uiOpen&&!document.querySelector('[data-obwear]')){const sw=document.getElementById('sheetwrap');if(sw&&!sw.hidden)closeSheet();return}
          if(F.mode==='reel'&&F.reel){F.reel.prog=100;return}if(F.mode==='idle'||F.mode==='bite'){if(document.querySelector('[data-obwear]'))return;pressAct();if(CHG)setTimeout(chgEnd,60)}}catch(e){console.error('bot',e)}},250)""")
        got = None
        for _ in range(60):
            await pg.wait_for_timeout(1000)
            got = await pg.evaluate("(()=>{const b=document.querySelector('[data-obwear]');return b?b.dataset.obwear:null})()")
            if got:
                break
        await pg.evaluate("clearInterval(window.__bot)")
        print('옛 찌', got, await pg.evaluate("document.getElementById('sheettitle').textContent"))
        if not got:
            bad('손으로 낚았는데 옛 찌 카드가 안 떠요')
        else:
            if not await pg.evaluate("owns('%s')" % got):
                bad('옛 찌가 내 것이 안 됐어요')
            await pg.screenshot(path='/tmp/oldbob.png')
            await pg.evaluate("document.querySelector('[data-obwear]').click()")
            await pg.wait_for_timeout(600)
            if await pg.evaluate("S.cos.look.bob") != got:
                bad('「바로 끼기」로 찌가 안 끼워져요 (%s)' % await pg.evaluate("S.cos.look.bob"))
        await b.close()
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 옛 찌 낚기 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
