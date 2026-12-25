"""🏁 탈것 경주 · 🪑 의자 한마디 점검 (2026-12-25)
- 출발선에서 걸어서 출발 → 깃발을 차례로 지나 돌아오면 기록이 남아요 (모두 · 탈것마다 '걸어서')
- 너무 빨리 끝냈다고 꾸미면 서버가 받지 않아요
- 같은 자리 5마리 → 의자 · 주인 한마디 · 이웃이 곁에서 낚으면 다녀감 + 한 줄"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
async def login(b, name, errs):
    pg = await (await b.new_context()).new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL); await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name); await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(5000)
    await pg.evaluate("try{closeSheet()}catch(e){};window._m=[];Net.ws.addEventListener('message',e=>{try{const m=JSON.parse(e.data);if(/^race|^trc/.test(m.t))_m.push(m)}catch(x){}})")
    return pg
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        errs = []; sfx = int(time.time()) % 10000
        a = await login(b, '경주%d' % sfx, errs)
        # 트랙 길 · 팻말
        r = await a.evaluate("(()=>{let bad=0;for(const g of RACE_G){if(W.SOL[g[1]][g[0]]||W.T[g[1]][g[0]]!=='p')bad++}return{bad,sign:!!RC_SIGN}})()")
        if r['bad']: bad('경주 깃발 자리가 길이 아니거나 막혔어요 %s' % r)
        await a.evaluate("P.x=RC_SIGN[0]*TS+8;P.y=RC_SIGN[1]*TS+14"); await a.wait_for_timeout(800)
        na = await a.evaluate("(nearAction0()||{}).label||''")
        if '경주' not in na: bad('팻말 곁에서 경주 버튼이 안 떠요 %s' % na)
        await a.evaluate("raceSheet()"); await a.wait_for_timeout(800)
        if not await a.evaluate("raceOpen()&&!!document.querySelector('[data-rcgo]')"): bad('경주 창이 안 열려요')
        # 출발
        await a.evaluate("const[x,y]=rcG(0);P.x=x;P.y=y+20"); await a.wait_for_timeout(700)
        await a.evaluate("document.querySelector('[data-rcgo]').click()"); await a.wait_for_timeout(1500)
        if not await a.evaluate("RCE.on"): bad('출발이 안 돼요 %s' % await a.evaluate("_m"))
        await a.wait_for_timeout(3200)
        for i in list(range(1, 11)) + [0]:
            await a.evaluate("const[x,y]=rcG(%d);P.x=x;P.y=y" % i); await a.wait_for_timeout(900)
        await a.wait_for_timeout(1500)
        d = await a.evaluate("_m.filter(m=>m.t==='race_done')")
        print('경주', [(x.get('ms'), x.get('pb'), x.get('rr'), x.get('rank')) for x in d], await a.evaluate("_m.filter(m=>m.t==='race_no').map(m=>m.w)"))
        if not d: bad('한 바퀴 돌아도 기록이 안 남아요')
        else:
            if not d[0].get('pb'): bad('첫 기록이 내 기록으로 안 남아요')
            if not (d[0].get('r') or {}).get('walk'): bad('걸어서 1등이 안 남아요')
        # 꾸며 낸 빠른 기록
        await a.evaluate("_m=[];const[x,y]=rcG(0);P.x=x;P.y=y;Net.send({t:'race_go',id:''})"); await a.wait_for_timeout(2000)
        await a.evaluate("Net.send({t:'race_end',g:(_m.find(m=>m.t==='race_at')||{}).g,ms:900})"); await a.wait_for_timeout(1200)
        if await a.evaluate("_m.some(m=>m.t==='race_done')"): bad('너무 빠른 꾸민 기록을 받아 줬어요')
        # 🪑 의자 한마디
        await a.evaluate("RCE.on=0;P.x=20*TS+8;P.y=26*TS+8"); await a.wait_for_timeout(700)
        for i in range(5):
            await a.evaluate("Net.send({t:'hold',f:1,c:'mid'})"); await a.wait_for_timeout(800)
        me = await a.evaluate("Net.me.name")
        if not await a.evaluate("[...TRC.values()].some(e=>e.k==='s'&&e.n===Net.me.name)"): bad('5마리 낚아도 의자가 안 생겨요')
        await a.evaluate("Net.send({t:'trc_note',n:Net.me.name,w:'여기 붕어 잘 와요'})"); await a.wait_for_timeout(1000)
        bb = await login(b, '의자%d' % sfx, errs)
        await bb.evaluate("P.x=20*TS+20;P.y=26*TS+8"); await bb.wait_for_timeout(900)
        await bb.evaluate("Net.send({t:'hold',f:1,c:'mid'})"); await bb.wait_for_timeout(1200)
        await bb.evaluate("Net.send({t:'trc_note',n:'%s',w:'다녀가요'})" % me); await bb.wait_for_timeout(1200)
        e = await bb.evaluate("[...TRC.values()].find(e=>e.k==='s'&&e.n==='%s')||null" % me)
        print('의자', e and (e.get('w'), e.get('v')))
        if not e or e.get('w') != '여기 붕어 잘 와요': bad('주인 한마디가 안 보여요')
        elif not any(q[0].startswith('의자') and q[1] == '다녀가요' for q in e.get('v') or []): bad('이웃 다녀감 한 줄이 안 남아요')
        await bb.evaluate("chairSheet('%s')" % me); await bb.wait_for_timeout(600)
        t = await bb.evaluate("document.getElementById('sheetbody').innerText")
        if '다녀가요' not in t: bad('의자 창에 다녀감이 안 보여요')
        # 🪑 의자는 여러 개 · 같은 물가엔 2개까지 (가장 오래된 것이 사라져요)
        for sx in (30, 40):
            await a.evaluate("P.x=%d*TS+8;P.y=26*TS+8" % sx); await a.wait_for_timeout(500)
            for i in range(5):
                await a.evaluate("Net.send({t:'hold',f:1,c:'mid'})"); await a.wait_for_timeout(700)
        await a.wait_for_timeout(800)
        cs = await a.evaluate("[...TRC.values()].filter(e=>e.k==='s'&&e.n===Net.me.name).map(e=>Math.round(e.x/TS))")
        print('의자 자리', cs)
        if len(cs) != 2 or 20 in cs: bad('같은 물가 의자가 2개가 아니에요: %s' % cs)
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 경주 · 의자 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
