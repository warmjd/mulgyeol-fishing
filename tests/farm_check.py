"""🌾 새벽 들녘 통째로 점검 (2026-12-02)
온라인 (서버 TEST_FARM=1 이면 300배 빨리 자라요): 들녘 안에서 심기 · 걸으며 심기 · 거두기 골드는 서버가 · 들녘 밖은 못 심어요
혼자 모드(0.0.0.0): 예전 16칸 → 같은 자리 · 꾸밈 사기/놓기/치우기 · 오늘 기운 넘으면 경험치 없이 값 절반 · 바다 앞에선 낚시가 먼저
로컬: 서버 TEST_FARM=1 INVITE_OFF=1 PORT=8790 켜고  CHROME=/usr/bin/google-chrome python3 tests/farm_check.py [사진 경로]
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
SOLO = URL.replace('localhost', '0.0.0.0').replace('127.0.0.1', '0.0.0.0')
SHOT = sys.argv[1] if len(sys.argv) > 1 else ''
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        errs = []
        # 온라인
        pg = await b.new_page(viewport={'width': 420, 'height': 820})
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        await pg.fill('#tName', '들녘%d' % (int(time.time()) % 10000))
        await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(5000)
        await pg.evaluate("Net.send({t:'farm_get'})")
        await pg.wait_for_timeout(1200)
        r = await pg.evaluate("""(()=>{P.x=280*TS+8;P.y=85*TS+12;P.dir='down';return {f:!!FARM,n:FARM&&FARM.n,g:S.gold}})()""")
        if not r['f'] or r['n'] != 24:
            bad('들녘을 못 불러왔어요 %s' % r)
        await pg.wait_for_timeout(400)
        r = await pg.evaluate("""(()=>{FD.seed='radish';farmPlant([[280,86],[281,86],[282,86]]);Net.send({t:'farm_plant',xy:[[200,40]],c:'radish'});return FD.in})()""")
        if not r:
            bad('들녘 안인데 FD.in이 꺼져 있어요')
        await pg.wait_for_timeout(1500)
        r = await pg.evaluate("({k:Object.keys(FARM.p),g:S.gold})")
        if sorted(r['k']) != ['280,86', '281,86', '282,86'] or r['g'] != 0:
            bad('심기가 이상해요 %s' % r)
        else:
            print('✅ 온라인 심기 3곳 · 씨앗 값은 서버가 · 들녘 밖은 안 심겨요')
        await pg.wait_for_timeout(1500)
        await pg.evaluate("farmDo('farm_harv',{})")
        await pg.wait_for_timeout(1500)
        r = await pg.evaluate("({k:Object.keys(FARM.p).length,g:S.gold,xp:FARM.xp,dd:FARM.dd})")
        if r['k'] or r['g'] < 360:
            bad('거두기가 이상해요 %s' % r)
        else:
            print('✅ 거두기 골드 +%d (서버가) · 경험치 %d' % (r['g'], r['xp']))
        # 걸으며 심기
        await pg.evaluate("FD.walk=true;P.x=286*TS+8;P.y=90*TS+12")
        for i in range(5):
            await pg.wait_for_timeout(220)
            await pg.evaluate("P.x+=TS")
        await pg.wait_for_timeout(1500)
        r = await pg.evaluate("({k:Object.keys(FARM.p).length,walk:FD.walk,hud:!!document.getElementById('fHud')&&!document.getElementById('fHud').hidden})")
        if r['k'] < 4 or not r['hud']:
            bad('걸으며 심기가 이상해요 %s' % r)
        else:
            print('✅ 걸으며 심기 %d곳 · 들녘 안내 줄 보여요' % r['k'])
        await pg.close()
        # 혼자 모드
        pg = await b.new_page(viewport={'width': 420, 'height': 820})
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(SOLO)
        await pg.wait_for_timeout(3000)
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(3000)
        if await pg.evaluate("ONLINE"):
            print('· 혼자 모드로 안 열려서 건너뛰어요')
        else:
            r = await pg.evaluate("""(()=>{const o={};const old=farmFix({lv:3,xp:0,n:5,p:[{c:'radish',t:1},null,{c:'potato',t:1}]});o.mig=Object.keys(old.p).sort().join('|')+'/'+old.n;
              S.gold=5e7;P.x=300*TS+8;P.y=82*TS+12;P.dir='down';const F=farmD();F.lv=20;
              farmDo('farm_buy',{id:'oak',n:1});farmDo('farm_buy',{id:'st',n:1});farmDo('farm_buy',{id:'cottage',n:1});
              farmDo('farm_put',{id:'st',x:300,y:83});farmDo('farm_put',{id:'oak',x:302,y:83});farmDo('farm_put',{id:'cottage',x:296,y:86});
              o.o=F.o.length;o.inv=JSON.stringify(F.inv);o.cropOnPath=farmCanCrop(F,300,83);o.cropOnHouse=farmCanCrop(F,297,87);o.overlap=farmCanPut(F,'oak',297,87);
              FD.deco='oak';o.lb=(farmNear()||{}).label;FD.deco='';
              for(let x=304;x<314;x++)F.p[x+',84']={c:'radish',t:Date.now()-6e5};
              F.dd={d:farmDay(),m:farmBud(F.lv)};const g0=S.gold,x0=F.xp;farmDo('farm_harv',{});o.tiredG=S.gold-g0;o.tiredXp=F.xp-x0;
              for(let x=304;x<314;x++)F.p[x+',85']={c:'pump',t:Date.now()-1e5};F.p['306,86']={c:'sunf',t:Date.now()-1e8};
              farmDo('farm_take',{x:302,y:83});o.inv2=F.inv.oak|0;o.o2=F.o.length;farmDo('farm_put',{id:'oak',x:302,y:83});
              P.x=290*TS+8;P.y=(EAST.coast(290)-2)*TS+12;P.dir='down';o.sea=(farmNear()||{}).label||null;
              P.x=301*TS+8;P.y=84*TS+12;P.dir='up';return o})()""")
            print('혼자 모드', r)
            if r['mig'] != '288,84|292,84/24':
                bad('예전 16칸이 제자리로 안 옮겨졌어요 %s' % r['mig'])
            if r['o'] != 3 or r['cropOnPath'] or r['cropOnHouse'] or r['overlap']:
                bad('꾸밈 놓기 · 겹침 검사가 이상해요 %s' % r)
            if r['tiredXp'] != 0 or r['tiredG'] != 600:
                bad('기운 넘친 날 값 절반 · 경험치 0이 아니에요 %s' % r)
            if r['inv2'] != 1 or r['o2'] != 2:
                bad('치우면 가방으로 안 돌아와요 %s' % r)
            if r['sea']:
                bad('바다 앞인데 들녘 버튼이 낚시를 가로채요 %s' % r['sea'])
            if not fails:
                print('✅ 예전 밭 옮김 · 꾸밈 놓기/치우기 · 기운 · 바다 앞 낚시 먼저')
            await pg.wait_for_timeout(1500)
            if SHOT:
                await pg.screenshot(path=SHOT)
        await pg.close()
        await b.close()
        for e in errs:
            bad('스크립트 오류: ' + e)
    print('✅ 들녘 점검 통과' if not fails else '❌ %d개 문제' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
