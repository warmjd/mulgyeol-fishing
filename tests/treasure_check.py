"""🎁 물결 보물 점검 (2026-12-25 · 서버 TEST_TD=1)
- 「보물」로 시작하는 이웃은 손으로 낚을 때마다 보물이 걸려요 → 가방에 들어오고 · 보물관에 처음 찾은 이름이 남아요
- 다른 이웃도 보물관에서 같은 칸이 채워진 걸 봐요 · 상점에서 살 수 없어요 · 상점 목록에도 안 나와요"""
import asyncio, os, sys, time, re
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
src = open(os.path.join(os.path.dirname(__file__), 'playthrough.py')).read()
BOT = re.search(r'BOT = """(.*?)"""', src, re.S).group(1)
def bad(m): print('❌', m); fails.append(m)
async def login(b, name, errs):
    pg = await (await b.new_context()).new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL); await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name); await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(5000)
    await pg.evaluate("try{closeSheet()}catch(e){}")
    return pg
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        errs = []; t = int(time.time()) % 10000
        A = await login(b, '보물%d' % t, errs); B = await login(b, '구경%d' % t, errs)
        n = await A.evaluate("[TD_ALL.length,TD_ALL.filter(c=>c.dcat==='bob').length,TD_ALL.filter(c=>c.dcat==='rod').length,HAIRS.length,HSTYLES.length]")
        print('보물 수 · 찌 · 낚싯대 · 염색 · 머리', n)
        if n[1] < 200 or n[2] < 200: bad('찌 · 낚싯대가 200가지가 안 돼요')
        await A.evaluate(BOT)
        for i in range(100):
            await A.wait_for_timeout(1000)
            if await A.evaluate("(S.stats.catches|0)") >= 3: break
        await A.evaluate("clearInterval(window.__bot)"); await A.wait_for_timeout(2500)
        got = await A.evaluate("S.cos.own.filter(id=>TD_BY[id])")
        print('받은 보물', got)
        if len(got) < 2: bad('손으로 낚아도 보물이 안 와요')
        await B.evaluate("tdhSheet()"); await B.wait_for_timeout(1500)
        found = await B.evaluate("Object.keys(TDX.a||{}).filter(id=>TD_BY[id])")
        print('보물관에 남은 것', found[:5])
        if not set(got) & set(found): bad('보물관에 처음 찾은 보물이 안 보여요')
        cats = {await B.evaluate("TD_BY[%r].dcat" % i) for i in got}
        for k in cats:
            await B.evaluate("TDH_T=%r;tdhRender()" % k); await B.wait_for_timeout(400)
            cell = await B.evaluate("document.querySelectorAll('#sheetbody .tdc:not(.no)').length")
            if cell < 1: bad('보물관 %s 칸이 안 채워져요' % k)
        await B.screenshot(path='/tmp/tdhall.png')
        g0 = await B.evaluate("S.gold")
        await B.evaluate("Net.send({t:'cos_buy',id:'d_b000'})"); await B.wait_for_timeout(1500)
        if await B.evaluate("owns('d_b000')"): bad('보물을 상점에서 살 수 있어요')
        await B.evaluate("closeSheet();openBoutique()"); await B.wait_for_timeout(800)
        shown = await B.evaluate("[...document.querySelectorAll('#sheetbody [data-buy]')].filter(b=>TD_BY[b.dataset.buy]).length")
        if shown: bad('치장 상점에 보물이 보여요 (%d)' % shown)
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 물결 보물 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
