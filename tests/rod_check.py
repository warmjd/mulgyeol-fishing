"""🔧 낚싯대 내구도 · 수리 · 🏞️ 깊은 호수 잠금 점검 (2026-12-14)
온라인: 손으로 낚을 때마다 서버가 내구도를 1씩 줄여요 · 'rod_fix'는 서버가 골드를 빼고 100으로 · 0이면 못 던져요
        깊은 호수(zone 24~28)는 하늘 낚시터 다음 · 서버가 막아요
로컬: 서버 INVITE_OFF=1 PORT=8790 켜고  CHROME=/usr/bin/google-chrome python3 tests/rod_check.py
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
        await pg.fill('#tName', '수리%d' % (int(time.time()) % 10000))
        await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(5000)
        r0 = await pg.evaluate("({d:rdNow(),u:rfUnit(),c:rfCost(),g:S.gold})")
        print('처음', r0)
        if r0['d'] != 100 or r0['c'] != 0:
            bad('처음 내구도가 100이 아니에요')
        # 손으로 두 마리 (서버 hold fc:1)
        await pg.evaluate("Net.send({t:'hold',fc:1,f:0,len:10,c:'mid'})")
        await pg.wait_for_timeout(900)
        await pg.evaluate("Net.send({t:'hold',fc:1,f:1,len:10,c:'mid'})")
        await pg.wait_for_timeout(900)
        await pg.evaluate("window.__rd=[];const o=rdGot;rdGot=m=>{window.__rd.push(m);o(m)};S.rdur=98;Net.flushSave(true);setTimeout(()=>Net.send({t:'rod_fix'}),300)")
        await pg.wait_for_timeout(2000)
        got = await pg.evaluate("({m:window.__rd,d:rdNow(),g:S.gold})")
        print('수리', got)
        m = got['m'][-1] if got['m'] else {}
        if not m.get('ok') or m.get('dgold') != -2 * r0['u'] or got['d'] != 100:
            bad('서버가 닳은 만큼(2) 수리비를 받고 100으로 고치지 않았어요: %s' % got)
        # 0이면 못 던져요
        mx = await pg.evaluate("(()=>{const o=S.cos.own.slice();const pm=cosPriceMap();const rods=COS.filter(c=>c.k==='rod'&&c.id!=='bamboo'&&!/^jr/.test(c.id));const cheap=rods.filter(c=>(pm[c.id]||0)<1e5).map(c=>c.id),big=rods.filter(c=>(pm[c.id]||0)>=1e9).slice(0,1).map(c=>c.id);S.cos.own.push(...cheap);const a=rdMax();S.cos.own=o.concat(big);const b=rdMax();S.cos.own=o;return [a-100<=cheap.length,b,rdMax()]})()")
        if mx != [True, 140, 100]:
            bad('싼 낚싯대는 하나에 +1 · 10억 넘는 낚싯대는 +40이어야 해요: %s' % mx)
        else:
            print('✅ 낚싯대를 살수록 최대 내구도', mx)
        rc = await pg.evaluate("(()=>{const o=S.rdc;S.rdc={bamboo:1000};const a=rdcName('bamboo');S.rdc={bamboo:299};const b=rdcName('bamboo');S.rdc=o;return [a,b]})()")
        if rc != ['손때 묻은 ', '']:
            bad('손때 이름이 이상해요: %s' % rc)
        else:
            print('✅ 손때 묻은 낚싯대', rc)
        blk = await pg.evaluate("""(()=>{P.x=WELL[0]*TS+8;P.y=(WELL[1]+1)*TS+8;P.dir='up';S.rdur=0;const c=findCast();if(!c)return 'nocast';const m0=F.mode;startCast(c);const r=F.mode;S.rdur=100;startCast(c);const r2=F.mode;return r===m0&&r2!==m0?'blocked':'bad:'+r+'/'+r2})()""")
        print('0일 때', blk)
        if blk != 'blocked':
            bad('내구도 0인데 던져져요')
        # 깊은 호수 잠금 (서버)
        lk = await pg.evaluate("window.__ez=[];const o=ezGot;ezGot=m=>{window.__ez.push(m);o(m)};S.gold=1e12;Net.send({t:'ez_open',r:8})")
        await pg.wait_for_timeout(1500)
        ez = await pg.evaluate("({m:window.__ez,ez:S.ez||[]})")
        print('깊은 호수', ez)
        if 8 in ez['ez']:
            bad('하늘 낚시터 전인데 깊은 숲 호수가 열렸어요')
        await b.close()
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 낚싯대 · 깊은 호수 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
