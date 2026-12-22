"""🗺️ 동쪽 물가 · ⛵ 안개 섬 뱃삯 점검 (2026-12-02)
온라인: 새 이웃은 안개 섬 전에는 동쪽 물가를 못 열어요 (서버가 거절)
혼자 모드(0.0.0.0): 뱃삯 1,500만 → 안개 섬 · 숲 물가 2,000만 → 열림 · 구름 문 통행 값 전엔 천상계 문 닫힘 · 산은 숲 다음 · 등불 6번째 빛 조건
로컬: 서버 PORT=8790 켜고  CHROME=/usr/bin/google-chrome python3 tests/ez_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
SOLO = os.environ.get('EZ_SOLO_URL', URL.replace('localhost', '0.0.0.0').replace('127.0.0.1', '0.0.0.0'))
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        # 온라인
        pg = await b.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        await pg.fill('#tName', '물가%d' % (int(time.time()) % 10000))
        await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(5000)
        await pg.evaluate("window.__ez=[];const o=ezGot;ezGot=m=>{window.__ez.push(m);o(m)};Net.send({t:'ez_open',r:0})")
        await pg.wait_for_timeout(1500)
        got = await pg.evaluate("window.__ez")
        if not got or '안개 섬' not in (got[-1].get('note') or ''):
            bad('안개 섬 전인데 서버가 동쪽 물가를 막지 않았어요: %s' % got)
        else:
            print('✅ 온라인: 안개 섬 전엔 서버가 막아요')
        if await pg.evaluate("(S.ez||[]).length"):
            bad('물가가 열려 버렸어요')
        # 🛤️ 길 내기 (12-18): 이웃이 먼저 연 문 · 물가는 싸져요
        pv = await pg.evaluate("(()=>{const o={};o.ok=typeof PAVE==='object';const P0=PAVE;PAVE={z2:1,e0:2,z6:5};o.g2=gateP(2);o.g3=gateP(3);o.e0=ezP(0);o.isle=gateP(6);BEH.t=0;o.bx=behindX();openGate(2);o.note=document.getElementById('sheetbody').textContent.includes('먼저 길을');closeSheet();PAVE=P0;BEH.t=0;return o})()")
        if not pv['ok'] or pv['g2'] != 5000 or pv['g3'] != 100000 or pv['e0'] != round(20000000*.35) or pv['isle'] != round(15000000*.25) or not pv['note'] or pv['bx'] != 2:
            bad('길 내기 값이 이상해요: %s' % pv)
        else:
            print('✅ 길 내기:', pv)
        pf = await pg.evaluate("(()=>{const P0=PAVE,F0=PAVEF;PAVE={z2:2};PAVEF={z2:'개척왕'};openGate(2);const t=document.getElementById('sheetbody').textContent;closeSheet();PAVE=P0;PAVEF=F0;return t.includes('개척왕 님이 처음 길을 냈어요')&&COS_BY&&!!COS.find(c=>c.id==='t_pave')})()")
        if not pf:
            bad('처음 길을 낸 사람 이름 · 칭호가 안 보여요')
        else:
            print('✅ 처음 길을 낸 사람 이름 · 칭호')
        await pg.close()
        # 혼자 모드
        pg = await b.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(SOLO)
        await pg.wait_for_timeout(3000)
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(3000)
        if await pg.evaluate("ONLINE"):
            print('· 혼자 모드로 안 열려서 혼자 점검은 건너뛰어요')
        else:
            r = await pg.evaluate("""(()=>{const o={};S.zones=[1,2,3,4,5];S.boat=1;S.gold=1.9e7;
              FISH.filter(f=>f.zone===5&&f.id<MAIN_N).slice(0,15).forEach(f=>{sdS()[f.id]=1});
              boardBoat.ok=1;boardBoat(true);boardBoat.ok=0;o.isle=hasZone(6);o.g1=S.gold;
              ezSheet(1);o.mtLock=!!document.querySelector('[data-ezo="1"][disabled]');closeSheet();
              ezSheet(0);o.fLock=!!document.querySelector('[data-ezo="0"][disabled]');closeSheet();
              S.gold=3.5e7;ezSheet(0);document.querySelector('[data-ezo="0"]').click();o.ez=ezS().slice();o.g2=S.gold;
              o.reg=[ezReg(214),ezReg(250),ezReg(380),ezReg(100)];
              o.kn6=KN[5][2]();o.sky=(skyGateSheet(),!!document.querySelector('[data-skyg="go"]'));closeSheet();o.n=EZ_G.length;o.far=ezPrev(13)===16&&ezPrev(14)===12&&ezPrev(16)===15&&EZ_G[13]===2e11&&W.Z[46][646]===33&&FAR.spot.every((q,i)=>!!nsWhere(14+i));o.skyLk=!ezHas(7);o.lk24=(ezSheet(8),!!document.querySelector('[data-ezo="8"][disabled]'));closeSheet();o.f5=F5O===0&&W.Z[94][690]===34&&ezPrev(17)===13&&(ezSheet(17),!!document.querySelector('[data-ezo="17"][disabled]'))&&(closeSheet(),1)&&!nextSpot.toString().includes('zzz');o.trap13=trapZones().includes(13);o.trap10=trapZones().includes(16);return o})()""")
            print('혼자 모드', r)
            if not r['isle'] or r['g1'] != 4e6:
                bad('안개 섬 뱃삯 1,500만이 이상해요')
            if r['sky'] or r['n'] != 19 or not r.get('far') or not r.get('f5') or not r['skyLk']:
                bad('구름 문 통행 값 전인데 천상계 문이 열려요 (또는 물가 수가 13이 아니에요 · 하늘 낚시터가 처음부터 열려 있어요)')
            if not r['mtLock']:
                bad('숲보다 산 물가가 먼저 열려요')
            if not r['fLock']:
                bad('골드가 모자란데 숲 물가 버튼이 눌려요')
            if r['ez'] != [0] or r['g2'] != 1.5e7:
                bad('숲 물가 2,000만 열기가 이상해요')
            if r['reg'] != [0, 1, 4, -1]:
                bad('지역 찾기 ezReg가 이상해요')
            if not r['lk24']:
                bad('하늘 낚시터 전인데 깊은 숲 호수가 열려요')
            if r['kn6']:
                bad('손맛 200종 전인데 등불 6번째 빛이 들어와요')
            if not r['trap13'] or r['trap10']:
                bad('통발 물가가 이상해요 (숲 13은 열림 · 사탕 16은 닫힘)')
            # 📒 낚시 일지: 쪽마다 창이 열리고 · 11쪽까지 마치면 정원 샘 앞에서 끝나요
            st = await pg.evaluate("""(()=>{const o={};for(let i=0;i<=12;i++){S.knot={n:i,t:0};storyTalk();closeSheet()}S.knot={n:11,t:0};S.wend=0;
              P.x=EDEN.cx*TS+8;P.y=EDEN.cy*TS+8;return 1})()""")
            await pg.wait_for_timeout(2500)
            end = await pg.evaluate("({n:knN(),w:!!S.wend,t:document.getElementById('sheettitle').textContent})")
            print('일지 끝', end)
            if end['n'] != 12 or not end['w']:
                bad('정원 샘 앞에서 일지가 끝나지 않아요')
            alt = await pg.evaluate("""(()=>{const o={};S.knot={n:0,t:0};o.alt=KN_ALT.length;o.task=knTask(4);o.p5=KN[4][0];
              const F=farmD();F.p['290,84']={c:'radish',t:Date.now()-6e5};F.p['292,84']={c:'apple',t:Date.now()-6e3};const g0=S.gold;farmDo('farm_clear',{});o.left=Object.keys(F.p).length;o.gold=S.gold>g0;o.crop=farmCanCrop(F,294,84);return o})()""")
            print('일지 · 쉼터', alt)
            if alt['alt'] or alt['p5'] != '안개 섬' or alt['left'] or not alt['gold'] or alt['crop']:
                bad('일지에 사냥 · 농사 길이 남았거나 쉼터 정리가 이상해요 %s' % alt)
            nur = await pg.evaluate("""(()=>{const a=actorOf('nurung');if(!a)return -1;let fl=0,last=a.face;for(const off of [0,1,-1]){a.x=P.x+off;a.y=P.y+4;a.side=0;for(let i=0;i<240;i++){nurungStep(a,1/60);if(a.face!==last){fl++;last=a.face}}}return fl})()""")
            if nur > 12:
                bad('누릉이가 겹치면 좌우로 떨어요 (%d번)' % nur)
            fr = await pg.evaluate("(()=>{edTick(1);return {on:FRU.on,act:edAct(EDEN.x0,EDEN.cy),sol:W.SOL[EDEN.cy][EDEN.x0]}})()")
            if fr['on'] or fr['act'] or fr['sol']:
                bad('정원지기 · 열매가 아직 남아 있어요 %s' % fr)
        await pg.close()
        await b.close()
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 물가 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
