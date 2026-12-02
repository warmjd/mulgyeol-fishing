"""🗺️ 동쪽 물가 · ⛵ 안개 섬 뱃삯 점검 (2026-12-02)
온라인: 새 이웃은 안개 섬 전에는 동쪽 물가를 못 열어요 (서버가 거절)
혼자 모드(0.0.0.0): 뱃삯 1,000만 → 안개 섬 · 숲 물가 2,000만 → 열림 · 산은 숲 다음 · 등불 6번째 빛 조건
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
            r = await pg.evaluate("""(()=>{const o={};S.zones=[1,2,3,4,5];S.boat=1;S.gold=1.4e7;
              FISH.filter(f=>f.zone===5&&f.id<MAIN_N).slice(0,15).forEach(f=>{sdS()[f.id]=1});
              boardBoat.ok=1;boardBoat(true);boardBoat.ok=0;o.isle=hasZone(6);o.g1=S.gold;
              ezSheet(1);o.mtLock=!!document.querySelector('[data-ezo="1"][disabled]');closeSheet();
              ezSheet(0);o.fLock=!!document.querySelector('[data-ezo="0"][disabled]');closeSheet();
              S.gold=2.5e7;ezSheet(0);document.querySelector('[data-ezo="0"]').click();o.ez=ezS().slice();o.g2=S.gold;
              o.reg=[ezReg(214),ezReg(250),ezReg(380),ezReg(100)];
              o.kn6=KN[5][2]();o.trap13=trapZones().includes(13);o.trap10=trapZones().includes(16);return o})()""")
            print('혼자 모드', r)
            if not r['isle'] or r['g1'] != 4e6:
                bad('안개 섬 뱃삯 1,000만이 이상해요')
            if not r['mtLock']:
                bad('숲보다 산 물가가 먼저 열려요')
            if not r['fLock']:
                bad('골드가 모자란데 숲 물가 버튼이 눌려요')
            if r['ez'] != [0] or r['g2'] != 5e6:
                bad('숲 물가 2,000만 열기가 이상해요')
            if r['reg'] != [0, 1, 4, -1]:
                bad('지역 찾기 ezReg가 이상해요')
            if r['kn6']:
                bad('손맛 200종 전인데 등불 6번째 빛이 들어와요')
            if not r['trap13'] or r['trap10']:
                bad('통발 물가가 이상해요 (숲 13은 열림 · 사탕 16은 닫힘)')
        await pg.close()
        await b.close()
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 물가 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
