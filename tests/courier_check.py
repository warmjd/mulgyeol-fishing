"""🧺 마을 동물 배달 친구 점검 (2026-12-26)
가방에 물고기가 있으면 마을 동물 곁에서 「배달 부탁」 → 처음엔 미르의 쪽지 → 모두 맡기면 가게 값 그대로 골드 · 가방 비어요 · 저장 거절 없음
반려동물 Lv40이면 「친구 부르기」로 먼 동물이 곁에 와요 · 쉬는 시간
로컬: 서버 PORT=8790 (INVITE_OFF=1) 켜고  CHROME=/usr/bin/google-chrome python3 tests/courier_check.py"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await (await b.new_context()).new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(URL); await pg.wait_for_timeout(2500)
        await pg.fill('#tName', '조돌맹'); await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(6000)
        await pg.evaluate("try{closeSheet()}catch(e){};Net.send({t:'adm',op:'give',to:Net.me.name.toLowerCase(),k:'2',n:4});Net.send({t:'adm',op:'give',to:Net.me.name.toLowerCase(),k:'5',n:2})")
        await pg.wait_for_timeout(2500)
        r = await pg.evaluate("""(async()=>{const W=m=>new Promise(r=>setTimeout(r,m));const a=pets.find(a=>!isFollower(a)&&!a.boat&&a.p.id!=='ruby');a.forced=1;a.state='sit';a.t=99;P.x=a.x;P.y=a.y+6;await W(400);
          const lab=(nearAction0()||{}).label||'';const g0=S.gold,n0=courFish()[0],exp=courFish()[1];courSheet(a);await W(300);const sheet=document.getElementById('sheetbody').innerText;
          courSell();await W(2500);return {lab,g0,n0,exp,g1:S.gold,n1:courFish()[0],sheet:sheet.slice(0,200)}})()""")
        print('배달', {k: r[k] for k in r if k != 'sheet'})
        if '배달' not in r['lab']: bad('마을 동물 곁에서 「배달 부탁」이 안 떠요: %s' % r['lab'])
        if '미르' not in r['sheet']: bad('처음 쪽지가 안 보여요')
        if r['n0'] < 1 or r['n1'] != 0: bad('물고기가 다 안 맡겨져요')
        if r['g1'] - r['g0'] < r['exp'] * .99 or r['g1'] - r['g0'] > r['exp'] * 1.01 + 1: bad('가게 값 그대로가 아니에요 %s' % r)
        await pg.wait_for_timeout(4000)
        if await pg.evaluate("S.gold") < r['g1'] - 1: bad('저장 뒤 골드가 되돌아갔어요')
        c = await pg.evaluate("""(async()=>{const W=m=>new Promise(r=>setTimeout(r,m));S.cp=S.cp||{k:'cat',c:0,name:'몽실',born:Date.now()};S.cp.xp=CP_CUM[40]+1;S.cpCall=0;
          P.x=30*TS;P.y=40*TS;const far=pets.find(a=>!isFollower(a)&&!a.boat);far.forced=0;far.x=10*TS;far.y=25*TS;const ok=cpCallOk();cpCall();await W(300);
          const near=pets.some(a=>Math.hypot(a.x-P.x,a.y-P.y)<TS*3.5);const left=cpCallLeft();return {ok,near,left,html:cpInfoHtml().includes('친구 부르기')}})()""")
        print('친구 부르기', c)
        if not c['ok'] or not c['near'] or c['left'] <= 0 or not c['html']: bad('친구 부르기가 이상해요 %s' % c)
        await b.close()
    if errs: bad('스크립트 오류 %s' % errs[:3])
    if fails: print('실패', len(fails)); sys.exit(1)
    print('✅ 배달 친구 점검 통과')
asyncio.run(main())
