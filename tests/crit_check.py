"""🐸 꽝 친구 · 🔧 수리 좌판 점검 (2026-12-26)
꽝 친구 여섯이 오류 없이 그려지고 끝나는지 · 끝나면 사라지는지 · 낚은 판이 꽝이면 물고기가 안 들어오는지
수리 좌판: 동쪽 좌판 곁에서 고치면 출장비(×1.3)만 빠지고 내구도가 가득
로컬: 서버 PORT=8790 (INVITE_OFF=1) 켜고  CHROME=/usr/bin/google-chrome python3 tests/crit_check.py  (SHOT=1이면 /tmp/crit_*.png)"""
import asyncio, os, sys
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await (await b.new_context(viewport={'width': 400, 'height': 760})).new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(URL); await pg.wait_for_timeout(2000)
        await pg.fill('#tName', '꽝시험'); await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(6000)
        await pg.evaluate("try{closeSheet()}catch(e){};try{document.getElementById('askwrap').hidden=true}catch(e){}")
        for k in ['frog', 'duck', 'turtle', 'crab', 'jelly', 'star']:
            await pg.evaluate("S.crT=0;CRT=null;crtStart(false,'%s')" % k)
            for i, t in enumerate([350, 900, 1300, 2000]):
                await pg.wait_for_timeout(t - ([0, 350, 900, 1300][i]))
                if os.environ.get('SHOT'): await pg.screenshot(path='/tmp/crit_%s_%d.png' % (k, i))
            await pg.wait_for_timeout(1700)
            left = await pg.evaluate("CRT&&CRT.k")
            if left: bad('%s 가 안 끝나요' % k)
        # 꽝 판: 물고기가 안 들어와요
        r = await pg.evaluate("""(()=>{S.crT=0;const id=Object.keys(FISH).map(Number).find(i=>FISH[i].rar===0);F.fish=FISH[id];F.zone=1;F.mode='pull';const n0=S.inv[id]|0,c0=S.stats.catches;const R=Math.random;Math.random=()=>0;try{finishCatch()}finally{Math.random=R}return {n:(S.inv[id]|0)-n0,c:S.stats.catches-c0,crt:!!CRT,mode:F.mode}})()""")
        print('꽝 판', r)
        if r['n'] != 0 or r['c'] != 0 or not r['crt'] or r['mode'] != 'idle': bad('꽝 판이 이상해요 %s' % r)
        await pg.wait_for_timeout(3200)
        # 수리 좌판
        r = await pg.evaluate("""(async()=>{const Z=m=>new Promise(r=>setTimeout(r,m));closeSheet();CRT=null;const[tx,ty]=rpstPos()[1];P.x=tx*TS+8;P.y=ty*TS+30;await Z(300);
          const nr=nearAction0&&nearAction0();S.rdur=10;Net.flushSave(true);await Z(1500);const g0=S.gold,c=rpstCost();
          Net.send({t:'rod_fix',far:1});await Z(1500);return {lab:nr&&nr.label,g0,g1:S.gold,c,c0:rfCost(),d:S.rdur,M:rdMax()}})()""")
        print('수리 좌판', r)
        if not r['lab'] or '수리' not in r['lab']: bad('좌판 곁 버튼이 없어요 %s' % r)
        if r['d'] != r['M']: bad('좌판 수리가 이상해요 %s' % r)
        await b.close()
    if errs: bad('스크립트 오류 %s' % errs[:3])
    if fails: print('실패', len(fails)); sys.exit(1)
    print('✅ 꽝 친구 · 수리 좌판 점검 통과')
asyncio.run(main())
