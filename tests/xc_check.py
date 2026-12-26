"""🎁 크리스마스 소장품 · 보관함 · 선물 교환 점검 (2026-12-24 · 서버 TEST_XT=1)
- 「소장」으로 시작하는 이름은 손으로 낚을 때마다 소장품이 걸려요 (하루 6개까지는 그대로)
로컬: 서버 TEST_XT=1 INVITE_OFF=1 PORT=8790 켜고 CHROME=/usr/bin/google-chrome python3 tests/xc_check.py
"""
import asyncio, os, sys, time, re
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
src = open(os.path.join(os.path.dirname(__file__), 'playthrough.py')).read()
BOT = re.search(r'BOT = """(.*?)"""', src, re.S).group(1)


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
        t = int(time.time()) % 10000
        A = await login(b, '소장%d' % t, errs)
        adm = await login(b, '조돌맹', errs)
        await A.wait_for_timeout(1500)
        if await A.evaluate("XCS.on") != 1:
            bad('크리스마스 소장품 기간이 아니에요 (TEST_XT)')
        await A.evaluate(BOT)
        for i in range(150):
            await A.wait_for_timeout(1000)
            if await A.evaluate("XCS.td") >= 6 and await A.evaluate("(S.stats.catches|0)") >= 7:
                break
        await A.evaluate("clearInterval(window.__bot)")
        await A.wait_for_timeout(2000)
        r = await A.evaluate("({td:XCS.td,n:Object.values(xcMine()).reduce((a,b)=>a+b,0),c:S.stats.catches|0})")
        print('낚은 소장품', r)
        if r['td'] != 6 or r['n'] < 5:
            bad('손으로 낚을 때 소장품이 걸리고 하루 6개에서 멈춰야 해요 %s' % r)
        if r['c'] < 7:
            bad('봇이 충분히 못 낚았어요 %s' % r)
        await A.evaluate("storeSheet()")
        await A.wait_for_timeout(1200)
        k0 = await A.evaluate("(XC.find(q=>!XC_HAT.has(q[0])&&(XCS.mine[q[0]]|0)>0)||[])[0]||''")
        b0 = await A.evaluate("XCS.mine['%s']|0" % k0)
        await A.evaluate("document.querySelector('[data-sto=b][data-stok=%s]').click()" % k0)
        await A.wait_for_timeout(1200)
        r4 = await A.evaluate("({b:XCS.mine['%s']|0,w:(STO.wh.xc||{})['%s']|0,sh:document.querySelectorAll('.bxshelf.sto .bxi').length,dk:document.querySelectorAll('.bxshelf.sto .bxi.dk').length})" % (k0, k0))
        print('창고 맡기기', k0, b0, r4)
        if r4['b'] != b0 - 1 or r4['w'] != 1 or r4['dk'] < 5:
            bad('창고에 맡기기가 안 돼요 %s' % r4)
        await A.screenshot(path='/tmp/xcbox.png')
        await A.evaluate("document.querySelector('[data-sto=w][data-stok=%s]').click()" % k0)
        await A.wait_for_timeout(1200)
        r5 = await A.evaluate("({b:XCS.mine['%s']|0,w:(STO.wh.xc||{})['%s']|0})" % (k0, k0))
        if r5['b'] != b0 or r5['w'] != 0:
            bad('창고에서 꺼내기가 안 돼요 %s' % r5)
        await A.evaluate("Net.send({t:'sto',c:'xc',k:'*',d:1})")
        await A.wait_for_timeout(1200)
        r6 = await A.evaluate("({b:Object.values(XCS.mine).reduce((a,b)=>a+b,0),w:Object.values(STO.wh.xc||{}).reduce((a,b)=>a+b,0)})")
        print('모두 맡기기', r6)
        if r6['b'] != 0 or r6['w'] < 1:
            bad('가방 것 모두 맡기기가 안 돼요 %s' % r6)
        await A.evaluate("Net.send({t:'sto',c:'xc',k:'*',d:-1})")
        await A.wait_for_timeout(1200)
        # 🎀 치장도 창고에: 입는 건 못 맡기고 · 안 입는 건 맡기면 가방 꾸미기 칸에서 안 보여요
        await adm.evaluate("Net.send({t:'sto_get'})")
        await adm.wait_for_timeout(700)
        cw = await adm.evaluate("(S.cos.own||[]).find(id=>csWornC(id)&&COS_BY[id])||''")
        if cw:
            await adm.evaluate("Net.send({t:'sto',c:'cs',k:'%s',d:1})" % cw)
            await adm.wait_for_timeout(900)
            if await adm.evaluate("!!stoCs()['%s']" % cw):
                bad('입고 있는 치장이 창고에 들어갔어요')
        cu = await adm.evaluate("(S.cos.own||[]).find(id=>!csWornC(id)&&COS_BY[id]&&!/^hc\\d/.test(id)&&!XC_HAT.has(id))||''")
        if cu:
            await adm.evaluate("Net.send({t:'sto',c:'cs',k:'%s',d:1})" % cu)
            await adm.wait_for_timeout(900)
            r7 = await adm.evaluate("({w:!!stoCs()['%s'],bag:lookHtml().includes('data-eq=\"'+COS_BY['%s'].k+':%s\"')})" % (cu, cu, cu))
            print('치장 맡기기', cu, r7)
            if not r7['w'] or r7['bag']:
                bad('치장 맡기기가 안 돼요 %s' % r7)
            await adm.evaluate("Net.send({t:'sto',c:'cs',k:'%s',d:-1})" % cu)
            await adm.wait_for_timeout(900)
            if await adm.evaluate("!!stoCs()['%s']" % cu):
                bad('치장 꺼내기가 안 돼요')
        else:
            print('안 입은 치장이 없어서 맡기기는 건너뛰어요')
        if await A.evaluate("bagTab"):
            pass
        await A.evaluate("closeSheet()")
        k = await A.evaluate("(XC.find(q=>!XC_HAT.has(q[0])&&(XCS.mine[q[0]]|0)>0)||[])[0]||''")
        if not k:
            bad('포장할 소장품이 없어요')
        else:
            before = await A.evaluate("XCS.mine['%s']|0" % k)
            await A.evaluate("Net.send({t:'xg_put',k:'%s',c:2})" % k)
            await A.wait_for_timeout(1200)
            r2 = await A.evaluate("({my:XCS.my,n:XCS.mine['%s']|0,g:XCS.xg.n})" % k)
            print('포장', r2)
            if time.time() >= 1798210800:   # 선물 교환은 12-26 0시(KST)에 끝났어요
                print('선물 교환 기간이 끝나 포장 점검은 건너뛰어요')
            elif not r2['my'] or r2['my'][0] != k or r2['n'] != before - 1 or r2['g'] < 1:
                bad('선물 포장이 안 됐어요 %s' % r2)
            await A.evaluate("xtSheet()")
            await A.wait_for_timeout(900)
            if 'xgw' not in await A.evaluate("document.getElementById('sheetbody').innerHTML"):
                bad('트리 창에 선물 교환 칸이 없어요')
            await A.evaluate("closeSheet()")
            await adm.evaluate("Net.send({t:'xg_deal'})")
            await A.wait_for_timeout(2500)
            r3 = await A.evaluate("({n:XCS.mine['%s']|0,done:XCS.xg.done})" % k)
            print('나눔', r3)
            if r3['n'] != before or not r3['done']:
                bad('선물이 나눠지지 않았어요 (혼자면 내 것이 돌아와요) %s' % r3)
        await A.evaluate("Net.send({t:'cos_buy',id:'h_xknit'})")
        await A.wait_for_timeout(1000)
        own = await A.evaluate("(S.cos.own||[]).includes('h_xknit')")
        hatGot = await A.evaluate("XCS.mine&&xcMine().h_xknit")
        if own and not hatGot:
            bad('크리스마스 모자를 상점에서 살 수 있어요')
        ic = await A.evaluate("XC.every(q=>xcURL(q[0]).length>200)")
        if not ic:
            bad('소장품 그림이 비어요')
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
        await b.close()
    print('✅ 크리스마스 소장품 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
