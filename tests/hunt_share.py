"""함께 보는 사냥터 점검 (2026-12-01): 두 이웃이 같은 사냥터에 들어가 같은 몬스터(번호 · 체력)를 보는지,
한 사람이 때리면 다른 사람 화면에서도 체력이 줄고 쓰러지는지, 처치 보상(칩)이 들어오는지 봐요.   python3 tests/hunt_share.py
"""
import asyncio, json, os, time, sys
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


async def join(b, name):
    pg = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL); await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name); await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(5000)
    await pg.evaluate("try{closeSheet()}catch(e){};S.hdisc=1;huEnter(0,true);setInterval(()=>{if(HUNT.on)HUNT.hp=huMaxHp()},300)")
    await pg.wait_for_timeout(2000)
    return pg, errs

MONS = "HUNT.mons.filter(o=>!o.die).map(o=>[o.sid,o.f.id,Math.round(o.hx),Math.round(o.hy),o.mhp]).sort((a,b)=>a[0]-b[0])"


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        t = int(time.time()) % 10000
        a, ea = await join(b, '함께A%d' % t)
        c, ec = await join(b, '함께B%d' % t)
        ma, mc = await a.evaluate(MONS), await c.evaluate(MONS)
        print('A 몬스터', len(ma), '· B 몬스터', len(mc))
        if not ma or ma != mc: fails.append('두 화면 몬스터가 달라요 %s / %s' % (ma[:3], mc[:3]))
        if any(x[0] is None for x in ma): fails.append('서버 몬스터가 아니에요')
        tg = ma[0][0]
        hp0 = await c.evaluate("HUNT.mons.find(o=>o.sid===%d).hp" % tg)
        c0 = await a.evaluate("(EBS.data&&EBS.data.c)|0")
        await a.evaluate("const m=HUNT.mons.find(o=>o.sid===%d);HUNT.x=m.x;HUNT.y=m.y+4;for(let i=0;i<3;i++)huHitMon(m,1,false)" % tg)
        await a.wait_for_timeout(1500)
        hp1 = await c.evaluate("(HUNT.mons.find(o=>o.sid===%d)||{hp:-1}).hp" % tg)
        print('B 화면 체력', hp0, '→', hp1)
        if not (hp1 < hp0): fails.append('B 화면에서 체력이 안 줄었어요')
        await a.evaluate("""window.__k=setInterval(()=>{const m=HUNT.mons.find(o=>o.sid===%d&&!o.die);if(!m){clearInterval(window.__k);return}HUNT.x=m.x;HUNT.y=m.y+4;HUNT.hp=huMaxHp();huHitMon(m,20,true)},200)""" % tg)
        await a.wait_for_timeout(9000)
        ga, gc = await a.evaluate("HUNT.mons.some(o=>o.sid===%d&&!o.die)" % tg), await c.evaluate("HUNT.mons.some(o=>o.sid===%d&&!o.die)" % tg)
        k = await a.evaluate("HUNT.run.k")
        c1 = await a.evaluate("(EBS.data&&EBS.data.c)|0")
        print('A 칩', c0, '→', c1)
        if c1 <= c0: fails.append('처치 보상(칩)이 안 들어왔어요')
        print('쓰러짐 A', not ga, '· B', not gc, '· A 처치 수', k)
        if ga or gc: fails.append('한쪽에서 안 쓰러졌어요')
        if k < 1: fails.append('A 처치가 안 세졌어요')
        await a.wait_for_timeout(16000)
        n2a, n2c = await a.evaluate(MONS), await c.evaluate(MONS)
        print('다시 태어난 뒤 A', len(n2a), 'B', len(n2c), '같음', n2a == n2c)
        if n2a != n2c: print('A', [x[0] for x in n2a], 'B', [x[0] for x in n2c], await a.evaluate('HUNT.on'), await c.evaluate('HUNT.on'))
        if n2a != n2c: fails.append('새로 태어난 몬스터가 두 화면에서 달라요')
        print('스크립트 오류', (ea + ec)[:4] or '없음')
        if ea or ec: fails.append('스크립트 오류')
        await b.close()
    print('❌ ' + ' / '.join(fails) if fails else '✅ 함께 보는 사냥터 통과')
    sys.exit(1 if fails else 0)

asyncio.run(main())
