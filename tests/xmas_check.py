"""🎄 마을 트리 점검 (2026-12-23 · 서버 TEST_XT=1)
- 「트리」로 시작하는 이름은 손으로 낚을 때마다 장식이 걸려요 · 「트리별」은 꼭대기 별
- 장식을 걸면 친구 화면에도 보이고 · 떼면 가방으로 · 별은 꼭대기에만 · 별은 마을에 하나뿐
로컬: 서버 TEST_XT=1 INVITE_OFF=1 PORT=8790 켜고 CHROME=/usr/bin/google-chrome python3 tests/xmas_check.py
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
    pg = await b.new_page()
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
        A = await login(b, '트리별%d' % t, errs)
        B = await login(b, '구경%d' % t, errs)
        on = await A.evaluate("XT.on")
        if on != 1:
            bad('트리 기간이 아니에요 (TEST_XT)')
        await A.evaluate(BOT)
        for i in range(30):
            await A.wait_for_timeout(1000)
            n = await A.evaluate("xtMineN()")
            if n >= 3:
                break
        await A.evaluate("clearInterval(window.__bot)")
        await A.wait_for_timeout(1500)
        mine = await A.evaluate("JSON.stringify(XT.mine)")
        print('낚은 장식', mine)
        if '"star"' not in mine:
            bad('꼭대기 별이 안 걸렸어요')
        k = await A.evaluate("Object.keys(XT.mine).find(k=>k!=='star')")
        if not k:
            bad('장식이 안 걸렸어요')
        else:
            await A.evaluate("Net.send({t:'xt_put',s:0,k:'%s'})" % k)
            await A.wait_for_timeout(900)
            if await A.evaluate("!!XT.o[0]"):
                bad('꼭대기에 별 아닌 장식이 걸렸어요')
            await A.evaluate("Net.send({t:'xt_put',s:5,k:'%s'})" % k)
            await B.wait_for_timeout(1500)
            seen = await B.evaluate("JSON.stringify(XT.o[5]||null)")
            print('친구 화면 자리 5', seen)
            if k not in seen:
                bad('건 장식이 친구 화면에 안 보여요')
            await A.evaluate("Net.send({t:'xt_put',s:3,k:'star'})")
            await A.wait_for_timeout(900)
            if await A.evaluate("!!XT.o[3]"):
                bad('별이 꼭대기 말고 다른 자리에 걸렸어요')
            await A.evaluate("Net.send({t:'xt_put',s:0,k:'star'})")
            await A.wait_for_timeout(900)
            if await A.evaluate("(XT.o[0]||[])[0]") != 'star':
                bad('별을 꼭대기에 못 올렸어요')
            before = await A.evaluate("XT.mine['%s']|0" % k)
            await A.wait_for_timeout(600)
            await A.evaluate("Net.send({t:'xt_take',s:5})")
            await A.wait_for_timeout(900)
            after = await A.evaluate("XT.mine['%s']|0" % k)
            if after != before + 1 or await A.evaluate("!!XT.o[5]"):
                bad('뗀 장식이 가방으로 안 돌아왔어요 (%s → %s)' % (before, after))
            await A.wait_for_timeout(600)
            await A.evaluate("Net.send({t:'xt_put',s:6,k:'%s'})" % k)
            await A.wait_for_timeout(900)
            r3 = await A.evaluate("({o:!!XT.o[6],td:XT.td|0})")
            print('하루 2개', r3)
            if r3['o'] or r3['td'] != 2:
                bad('하루 2개를 넘어 걸렸어요 %s' % r3)
        await B.evaluate("XT.mine={};xtSheet()")
        await B.wait_for_timeout(700)
        if 'xtw' not in await B.evaluate("document.getElementById('sheetbody').innerHTML"):
            bad('트리 창이 안 열려요')
        await B.screenshot(path='/tmp/xmas.png')
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
        await b.close()
    print('✅ 마을 트리 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
