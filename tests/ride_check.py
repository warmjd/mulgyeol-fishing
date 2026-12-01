"""🐴 탈것 점검 (2026-12-01): 골드 받고 → 뽑기 10번 → 타기 → 건물을 넘어가나 · 빨라졌나 · 울타리는 막히나 · 그림 모아 찍기
python3 tests/ride_check.py   (메모리 서버 · /tmp/ride_*.png)
"""
import asyncio, json, os, time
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
        name = '탈것점검%d' % (int(time.time()) % 10000)
        pg = await login(b, name)
        ad = await login(b, '조돌맹')
        await ad.evaluate("Net.send({t:'adm',op:'give',to:%s,k:'g',n:30000000})" % json.dumps(name))
        await pg.wait_for_timeout(2500)
        g0 = await pg.evaluate('S.gold')
        await pg.evaluate("Net.send({t:'ride_pull',n:10})")
        await pg.wait_for_timeout(2500)
        r = await pg.evaluate("({own:RIDE.own,p:RIDE.p,g:S.gold})")
        print('뽑기 10번', json.dumps(r, ensure_ascii=False))
        if sum(r['own'].values()) != 10:
            bad('뽑기 10번인데 탈것이 %d' % sum(r['own'].values()))
        if round(g0 - r['g']) != 1800000:
            bad('10번 값이 %s' % (g0 - r['g']))
        best = await pg.evaluate("Object.keys(RIDE.own).sort((a,b)=>rideDef(b)[3]-rideDef(a)[3])[0]")
        await pg.evaluate("Net.send({t:'ride_on',id:%s})" % json.dumps(best))
        await pg.wait_for_timeout(1500)
        on = await pg.evaluate('rideMine()')
        print('탄 것', on, '빠르기 ×', await pg.evaluate('rideSpd()'))
        if on != best:
            bad('타기가 안 돼요')
        # 건물 넘기: 집 옆에서 집 쪽으로 걷기
        res = await pg.evaluate("""(()=>{const bl=W.buildings.find(b=>b.x<OLDW&&b.w>=3);const tx=bl.x-1,ty=bl.y+bl.h-1;P.x=tx*TS+8;P.y=ty*TS+12;
          const a=passAt((bl.x+1)*TS+8,ty*TS+12);
          const fc=(W.fences||[]).find(f=>f.y===15&&f.x>5&&f.x<20),fb=fc?passAt(fc.x*TS+8,fc.y*TS+12):null;
          const g=Object.values(gateAt).find(g=>!hasZone(g.zone)),gb=g?passAt(g.x*TS+8,g.y*TS+12):null;
          return {bld:a,fence:fb,gate:gb}})()""")
        print('넘기', res)
        if not res['bld']:
            bad('탈것이 건물을 못 넘어요')
        if res['fence']:
            bad('탈것이 울타리를 넘어요')
        if res['gate']:
            bad('탈것이 잠긴 문을 넘어요')
        # 내리면 원래대로
        await pg.evaluate("Net.send({t:'ride_on',id:''})")
        await pg.wait_for_timeout(1200)
        if await pg.evaluate('rideSpd()') != 1:
            bad('내렸는데 빠르기가 그대로')
        # 다른 사람에게도 보여요 (look.rd)
        await pg.evaluate("Net.send({t:'ride_on',id:%s})" % json.dumps(best))
        await pg.wait_for_timeout(2500)
        seen = await ad.evaluate("(()=>{for(const o of others.values())if(o.name===%s)return o.look&&o.look.rd;return null})()" % json.dumps(name))
        print('운영자 화면에서 보인 탈것', seen)
        if not seen:
            bad('다른 사람 화면에 탈것이 안 보여요')
        await pg.evaluate("try{closeSheet()}catch(e){};rideSheet()")
        await pg.wait_for_timeout(600)
        await pg.screenshot(path='/tmp/ride_sheet.png')
        errs = pg.errs + ad.errs
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
        print('✅ 탈것 점검 통과' if not fails else '❌ %d' % len(fails))
        await b.close()

asyncio.run(main())
