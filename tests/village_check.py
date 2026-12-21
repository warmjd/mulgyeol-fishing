"""🏮 마을 꾸러미 · 가게 주인과 정 · 등불 띄우는 밤 점검 (2026-12-21)
로컬: 서버 INVITE_OFF=1 TEST_LAN=1 PORT=8790 켜고  CHROME=/usr/bin/google-chrome python3 tests/village_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def login(b, name, errs):
    pg = await (await b.new_context()).new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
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
        errs = []
        a = await login(b, '조돌맹', errs)
        for f in [3, 8, 10, 16, 20, 48, 48]:
            await a.evaluate("Net.send({t:'adm',op:'give',to:Net.me.name,k:'%d',n:1})" % f)
            await a.wait_for_timeout(400)
        await a.wait_for_timeout(1200)
        # 앞 꾸러미부터
        await a.evaluate("Net.send({t:'bun_put',b:'brook',i:0})")
        await a.wait_for_timeout(1200)
        r = await a.evaluate("({brook:BUNS&&BUNS.brook,inv:S.inv[20]|0})")
        if r['brook'] and any(r['brook']):
            bad('앞 꾸러미를 안 채웠는데 다음 꾸러미에 들어갔어요 %s' % r)
        for i in range(4):
            await a.evaluate("Net.send({t:'bun_put',b:'pond',i:%d})" % i)
            await a.wait_for_timeout(1100)
        r = await a.evaluate("({s:BUNS&&BUNS.pond,m:BUNM.pond,st:bunStage(),inv:[3,8,10,16].map(i=>S.inv[i]|0)})")
        print('꾸러미', r)
        if r['st'] < 1 or len(r['m'] or []) != 4 or any(r['inv']):
            bad('연못 꾸러미를 채웠는데 정자가 안 서거나 물고기가 안 빠졌어요 %s' % r)
        sh = await a.evaluate("(()=>{bunSheet();const n=document.querySelectorAll('#sheetbody .bun1').length;closeSheet();return n})()")
        if sh != 24:
            bad('정자 창 칸이 24개가 아니에요 (%s)' % sh)
        # 가게 주인 선물
        await a.evaluate("Net.send({t:'keep_gift',k:'shop',f:48})")
        await a.wait_for_timeout(1500)
        k1 = await a.evaluate("({p:(S.kp&&S.kp.shop&&S.kp.shop.p)|0,inv:S.inv[48]|0,say:PLACE_SAY})")
        await a.evaluate("Net.send({t:'keep_gift',k:'shop',f:48})")
        await a.wait_for_timeout(1500)
        k2 = await a.evaluate("({p:(S.kp&&S.kp.shop&&S.kp.shop.p)|0,inv:S.inv[48]|0})")
        print('주인', k1, k2)
        if k1['p'] != 3 or k1['inv'] != 1:
            bad('좋아하는 물고기를 건넸는데 정이 3 오르지 않았어요 %s' % k1)
        if k2['p'] != 3 or k2['inv'] != 1:
            bad('하루에 두 번 건네졌어요 %s' % k2)
        # 장소 창 🎁
        g = await a.evaluate("(()=>{openPlace('shop',openShop);const b=document.querySelector('#sheetplace [data-kgift]');if(b)b.click();const n=document.querySelectorAll('#sheetplace .kgp').length;closeSheet();return !!b&&n===1})()")
        if not g:
            bad('상점 주인 카드에 🎁 버튼 · 물고기 고르기가 안 떠요')
        # 등불
        await a.evaluate("Net.send({t:'lan_put',x:120,y:300})")
        await a.wait_for_timeout(1500)
        nb = 'vc%d' % (int(time.time()) % 10000)
        c = await login(b, nb, errs)
        await c.evaluate("Net.send({t:'lan_get'});Net.send({t:'bun_get'})")
        await c.wait_for_timeout(2000)
        rc = await c.evaluate("({l:LAN.l.length,k:LAN.k,st:bunStage(),m:(BUNM.pond||[]).length,ql:(document.getElementById('qpanel')||{}).textContent||''})")
        print('이웃', rc)
        if rc['l'] != 1 or rc['k'] != 'test':
            bad('이웃 화면에 등불이 안 보여요 %s' % rc)
        if rc['st'] < 1 or rc['m'] != 0:
            bad('이웃 화면에 정자 단계가 안 보이거나 남의 ♡가 보여요 %s' % rc)
        # 🗺️ 온 마을 지도 · 이웃 찾기
        await c.evaluate("()=>{P.x=40*TS;P.y=40*TS}")
        await a.wait_for_timeout(2500)
        wm = await a.evaluate("(()=>{wmapOpen();const d=document.querySelectorAll('#wmL .wmd:not(.wms)').length,ch=[...document.querySelectorAll('.wmp')].map(b=>b.dataset.wmp);const b=document.querySelector('.wmp:not(.me)');if(b)b.click();const go=!!document.querySelector('[data-wmgo]');return{d,ch,go}})()")
        print('지도', wm)
        if wm['d'] < 2 or nb not in wm['ch'] or not wm['go']:
            bad('온 마을 지도에 이웃이 안 보이거나 「여기로 가기」가 없어요 %s' % wm)
        await a.evaluate("try{closeSheet()}catch(e){}")
        # ✦ 천상 탈것: 골드로 · 앞 것부터 차례로
        for _ in range(9):
            await a.evaluate("Net.send({t:'adm',op:'give',to:'%s',k:'g',n:1000000000})" % nb)
            await a.wait_for_timeout(350)
        await c.wait_for_timeout(1500)
        await c.evaluate("Net.send({t:'ride_buy',id:'flamehorse'})")
        await c.wait_for_timeout(1200)
        await c.evaluate("Net.send({t:'ride_buy',id:'moonstag'})")
        await c.wait_for_timeout(1500)
        await c.evaluate("Net.send({t:'ride_buy',id:'flamehorse'})")
        await c.wait_for_timeout(1500)
        await c.evaluate("Net.send({t:'ride_buy',id:'frostwolf'})")
        await c.wait_for_timeout(1500)
        rs = await c.evaluate("({m:RIDE.own.moonstag|0,f:RIDE.own.flamehorse|0,w:RIDE.own.frostwolf|0,g:S.gold,spd:rideSpdOf('flamehorse',1),sh:(()=>{rideShop(1);const n=document.querySelectorAll('.rsk').length;closeSheet();return n})()})")
        print('천상 탈것', rs)
        if rs['m'] != 1 or rs['f'] != 1 or rs['w'] != 0 or rs['sh'] != 10 or rs['g'] > 100:
            bad('천상 탈것 사기가 이상해요 %s' % rs)
        await a.evaluate("Net.send({t:'lan_put',x:130,y:300})")
        await a.wait_for_timeout(2500)
        ra = await a.evaluate("LAN.l.length")
        if ra != 1:
            bad('한 사람이 등불을 두 개 띄웠어요')
        if errs:
            bad('스크립트 오류 %s' % errs[:3])
        await b.close()
    if fails:
        sys.exit(1)
    print('✅ 마을 꾸러미 · 주인 · 등불 점검 통과')

asyncio.run(main())
