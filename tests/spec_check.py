"""🍂 나무 표본첩 점검 (2026-12-25): 나무를 흔들면 서버가 꾸밈 · 표본 · 우스운 일 중 하나를 주고, 표본첩(도감관 칩)이 열려요"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        errs = []
        pg = await (await b.new_context()).new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(URL); await pg.wait_for_timeout(2500)
        await pg.fill('#tName', '표본%d' % (int(time.time()) % 10000)); await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(5000)
        await pg.evaluate("try{closeSheet()}catch(e){};window._tk=[];const o=Net.ws.onmessage;Net.ws.addEventListener('message',e=>{try{const m=JSON.parse(e.data);if(m.t==='tshk')_tk.push(m)}catch(x){}})")
        for i in range(9):
            t = await pg.evaluate("(()=>{const t=W.trees[%d*7];Net.send({t:'tree_shake',k:t.x+','+t.y,kd:'teal'});return 1})()" % i)
            await pg.wait_for_timeout(3150)
        r = await pg.evaluate("({n:_tk.length,sp:_tk.filter(m=>m.sp).map(m=>m.sp),fun:_tk.filter(m=>m.fun).length,id:_tk.filter(m=>m.id).length,tsp:TSP})")
        print(r)
        if r['n'] < 3: bad('흔들어도 거의 아무것도 안 왔어요')
        for sp in r['sp']:
            if sp not in ('needle', 'cone', 'resin', 'feather', 'twig', 'icicle', 'dewleaf', 'nest', 'heartleaf', 'goldleaf', 'oldnote'): bad('청록 나무에서 안 나올 표본 ' + sp)
        if r['sp'] and not r['tsp']: bad('표본이 화면 표본첩(TSP)에 안 들어왔어요')
        await pg.evaluate("_tk=[];(()=>{const t=W.trees[100];Net.send({t:'tree_shake',k:t.x+','+t.y,kd:'green',tr:1})})()"); await pg.wait_for_timeout(1500)
        tr = await pg.evaluate("_tk.map(m=>[m.sp,m.tr])")
        print('보물 나무', tr)
        if not tr or not tr[0][1] or await pg.evaluate("SPEC_BY['%s'][2]" % tr[0][0]) < 2: bad('보물 나무가 드문 표본을 안 줬어요 %s' % tr)
        if await pg.evaluate("!!trTree()") is False: bad('오늘의 보물 나무가 없어요')
        await pg.evaluate("openSpecBook()"); await pg.wait_for_timeout(1200)
        n = await pg.evaluate("document.querySelectorAll('#sheetbody [data-spv]').length")
        if n != await pg.evaluate("SPEC.length"): bad('표본첩 칸 수가 달라요 %s' % n)
        if r['sp']:
            await pg.evaluate("document.querySelector('[data-spv=\"%s\"]').click()" % r['sp'][0]); await pg.wait_for_timeout(400)
            t = await pg.evaluate("document.getElementById('sheetbody').innerText")
            if '모은 수' not in t: bad('표본을 눌러도 자세히가 안 보여요')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 표본첩 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
