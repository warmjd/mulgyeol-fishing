"""💌 가게 주인이 찾는 물고기 점검 (2026-12-24)
로컬: 서버 INVITE_OFF=1 PORT=8790 켜고  CHROME=/usr/bin/google-chrome python3 tests/keep_want_check.py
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
        nb = 'kw%d' % (int(time.time()) % 10000)
        c = await login(b, nb, errs)
        r = await c.evaluate("({n:Object.keys(KW.w).length,d:KW.d===kstDay(),w:KW.w.shop,ok:Object.values(KW.w).every(x=>FISH[x[0]]&&FISH[x[0]].rar>=2&&FISH[x[0]].rar<=3),line:kwLine('shop')})")
        print('오늘 찾는', r)
        if r['n'] != 10 or not r['d'] or not r['ok']:
            bad('주인 10명 모두 오늘 찾는 물고기(희귀~영웅)가 있어야 해요 %s' % r)
        fid = r['w'][0]
        nm = await c.evaluate("FISH[%d].name" % fid)
        if nm not in (r['line'] or ''):
            bad('주인 말에 찾는 물고기 이름이 없어요 %s' % r['line'])
        await a.evaluate("Net.send({t:'adm',op:'give',to:'%s',k:'%d',n:1})" % (nb, fid))
        await c.wait_for_timeout(2000)
        await c.evaluate("Net.send({t:'keep_gift',k:'shop',f:%d})" % fid)
        await c.wait_for_timeout(1800)
        k = await c.evaluate("({p:(S.kp.shop||{}).p|0,w:(S.kp.shop||{}).w|0,o:KW.o.shop,say:PLACE_SAY,inv:S.inv[%d]|0})" % fid)
        ka = await a.evaluate("KW.o.shop||null")
        print('건넴', k, ka)
        if k['p'] != 6 or k['w'] != 1 or k['inv']:
            bad('찾던 물고기를 건넸는데 정이 6 · 찾던 날 1이 아니에요 %s' % k)
        if not k['o'] or k['o'][0] != nb or not ka or ka[0] != nb:
            bad('그날 처음 가져온 이웃 액자가 안 걸렸어요 %s %s' % (k['o'], ka))
        h = await c.evaluate("(()=>{openPlace('shop',openShop);const t=(document.querySelector('#sheetplace .kwframe')||{}).textContent||'';closeSheet();return t})()")
        if nb not in h:
            bad('주인 카드에 오늘 처음 · 이름이 안 보여요 (%s)' % h)
        # 사진 액자는 상점에 없어요
        await c.evaluate("Net.send({t:'farm_buy',id:'kf_shop',n:1})")
        await c.wait_for_timeout(1500)
        inv = await c.evaluate("(FARM&&FARM.inv&&FARM.inv.kf_shop)|0")
        if inv:
            bad('사진 액자를 골드로 살 수 있어요')
        ic = await c.evaluate("(()=>{try{return decoIcon('kf_shop').length>100&&decoIcon('kf_home').length>100}catch(e){return String(e)}})()")
        if ic is not True:
            bad('사진 액자 그림이 안 그려져요 %s' % ic)
        if errs:
            bad('스크립트 오류 %s' % errs[:3])
        await b.close()
    print('❌ 실패 %d' % len(fails) if fails else '✅ 가게 주인이 찾는 물고기 점검 통과')
    sys.exit(1 if fails else 0)

asyncio.run(main())
