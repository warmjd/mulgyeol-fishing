"""🧭 플레이 기록 점검 (2026-12-25 · 서버 TEST_BH=1이면 5초마다 쌓여요)
- 이웃이 켜 두고 손으로 낚으면 사람마다 · 시간대 · 낚시터 · 첫 손맛이 쌓여요 · 운영자는 안 세요 · 운영자 「🧭 플레이 기록」 창이 열려요"""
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
        A = await login(b, '기록%d' % t, errs); adm = await login(b, '조돌맹', errs)
        an = await A.evaluate("Net.me.name")
        await A.evaluate(BOT)
        for i in range(90):
            await A.wait_for_timeout(1000)
            if await A.evaluate("(S.stats.catches|0)") >= 2: break
        await A.evaluate("clearInterval(window.__bot)"); await A.wait_for_timeout(12000)
        await adm.evaluate("Net.send({t:'adm',op:'bh',days:1})"); await adm.wait_for_timeout(1500)
        r = await adm.evaluate("BHR")
        ppl = {q['n']: q for q in (r or {}).get('people', [])}
        print('사람', {k: (v['m'], v['c'], v['s']) for k, v in ppl.items()})
        if an not in ppl: bad('이웃 기록이 안 쌓였어요')
        else:
            q = ppl[an]
            if q['m'] < 1 or q['c'] < 1 or q['s'] < 1: bad('켜 둔 분 · 손맛 · 들어온 번이 이상해요 %s' % q)
        if '조돌맹' in ppl: bad('운영자도 세고 있어요')
        ms = {q['n']: q for q in r.get('ms', [])}
        if an not in ms or 'c1' not in ms[an].get('e', {}): bad('첫 손맛 기록이 없어요')
        if sum(r.get('hours', [])) < 1: bad('시간대 기록이 없어요')
        if not r.get('zones'): bad('낚시터 기록이 없어요')
        t0 = await adm.evaluate("document.getElementById('sheettitle').textContent")
        if '플레이 기록' not in t0: bad('운영자 창이 안 열려요 %s' % t0)
        for tb in ['h', 'z', 'd', 'e']:
            await adm.evaluate("document.querySelector('[data-bht=\"%s\"]').click()" % tb); await adm.wait_for_timeout(300)
        await adm.evaluate("document.querySelector('[data-bht=\"p\"]').click()"); await adm.wait_for_timeout(300)
        await adm.screenshot(path='/tmp/bh1.png')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 플레이 기록 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
