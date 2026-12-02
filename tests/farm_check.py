"""🏡 내 쉼터 점검 (2026-12-02 저녁 · 농사는 없어지고 새벽 들녘은 각자의 쉼터)
온라인: 서버가 심기를 거절 · 정리(farm_clear)는 돼요 · 쉼터 안내 줄
혼자 모드(0.0.0.0): 예전 16칸 → 같은 자리 · 꾸밈 사기/놓기/치우기 · 남은 작물 정리 · 바다 앞에선 낚시가 먼저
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
        await pg.evaluate("try{closeSheet()}catch(e){}")
        await pg.evaluate("Net.send({t:'farm_get'})")
        await pg.wait_for_timeout(1200)
        r = await pg.evaluate("""(()=>{P.x=280*TS+8;P.y=85*TS+12;P.dir='down';return {f:!!FARM,n:FARM&&FARM.n,g:S.gold}})()""")
        if not r['f'] or r['n'] != 24:
            bad('들녘을 못 불러왔어요 %s' % r)
        await pg.wait_for_timeout(400)
        await pg.evaluate("Net.send({t:'farm_plant',xy:[[280,86]],c:'radish'})")
        await pg.wait_for_timeout(1200)
        r = await pg.evaluate("({ui:uiOpen,t:$('sheettitle').textContent,k:Object.keys(FARM.p).length,g:S.gold,in:FD.in,hud:!!document.getElementById('fHud')&&!document.getElementById('fHud').hidden&&document.getElementById('fHud').textContent})")
        if r['k'] or r['g'] != 60 or not r['in'] or '쉼터' not in (r['hud'] or ''):
            bad('온라인 쉼터가 이상해요 (심겨 버렸거나 안내 줄이 없어요) %s' % r)
        else:
            print('✅ 온라인: 서버가 심기를 거절 · 쉼터 안내 줄')
        await pg.evaluate("farmDo('farm_clear',{})")
        await pg.wait_for_timeout(800)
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
              for(let x=304;x<314;x++)F.p[x+',84']={c:'radish',t:Date.now()-6e5};F.p['306,86']={c:'sunf',t:Date.now()-1e3};const g0=S.gold;farmDo('farm_clear',{});o.clrG=S.gold-g0;o.left=Object.keys(F.p).length;
              farmDo('farm_take',{x:302,y:83});o.inv2=F.inv.oak|0;o.o2=F.o.length;farmDo('farm_put',{id:'oak',x:302,y:83});
              P.x=290*TS+8;P.y=(EAST.coast(290)-2)*TS+12;P.dir='down';o.sea=(farmNear()||{}).label||null;
              P.x=301*TS+8;P.y=84*TS+12;P.dir='up';return o})()""")
            print('혼자 모드', r)
            if r['mig'] != '288,84|292,84/24':
                bad('예전 16칸이 제자리로 안 옮겨졌어요 %s' % r['mig'])
            if r['o'] != 3 or r['cropOnPath'] or r['cropOnHouse'] or r['overlap']:
                bad('꾸밈 놓기 · 겹침 검사가 이상해요 %s' % r)
            if r['left'] or r['clrG'] <= 0:
                bad('남은 작물 정리가 이상해요 %s' % r)
            if r['inv2'] != 1 or r['o2'] != 2:
                bad('치우면 가방으로 안 돌아와요 %s' % r)
            if r['sea']:
                bad('바다 앞인데 들녘 버튼이 낚시를 가로채요 %s' % r['sea'])
            if not fails:
                print('✅ 예전 밭 옮김 · 꾸밈 놓기/치우기 · 남은 작물 정리 · 바다 앞 낚시 먼저')
            await pg.wait_for_timeout(1500)
            if SHOT:
                await pg.screenshot(path=SHOT)
        await pg.close()
        await b.close()
        for e in errs:
            bad('스크립트 오류: ' + e)
    print('✅ 쉼터 점검 통과' if not fails else '❌ %d개 문제' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
