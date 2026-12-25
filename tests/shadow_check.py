"""🌑 그림자 마을 점검 (2026-12-25)
- 우물에서 손으로 낚으면 (시험 서버 TEST_SHD=1 · 「그림자」 이름) 낚싯줄이 끌려가 그림자 마을로
- 마을 이웃에겐 안 보여요 · 그림자 쪽에서 낚은 종은 그림자 도감 · 빠르면 우물가로 · 건물 불 꺼짐 · 처음 샘에서 나와요
- 끌려가지 않았는데 들어가기(shd_in)는 안 돼요"""
import asyncio, os, sys, time, re
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
src = open(os.path.join(os.path.dirname(__file__), 'playthrough.py')).read()
BOT = re.search(r'BOT = """(.*?)"""', src, re.S).group(1).replace('__fishZone(1);', '__fishZone(30);')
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
        A = await login(b, '그림자%d' % t, errs); B = await login(b, '이웃%d' % t, errs)
        await B.evaluate("window._m=[];Net.ws.addEventListener('message',e=>{try{const m=JSON.parse(e.data);if(/^shd/.test(m.t))_m.push(m.t)}catch(x){}});Net.send({t:'shd_in'})"); await B.wait_for_timeout(900)
        if await B.evaluate("SHD.on||!_m.includes('shd_no')"): bad('끌려가지 않았는데 들어가졌어요')
        await A.evaluate("Net.send({t:'shd_get'})"); await A.wait_for_timeout(700)
        if not await A.evaluate("SHD.w"): bad('우물에 거꾸로 비친 밤 표시가 안 와요')
        await A.evaluate(BOT)
        for i in range(150):
            await A.wait_for_timeout(1000)
            if await A.evaluate("SHD.on"): break
        if not await A.evaluate("SHD.on"): bad('우물에서 낚아도 그림자 마을로 안 가요')
        await A.wait_for_timeout(2500); await A.evaluate("try{closeSheet()}catch(e){}")
        aid = await A.evaluate("Net.me.id")
        await B.evaluate("P.x=%s;P.y=%s" % ('WELL[0]*TS+8', '(WELL[1]+2)*TS+8')); await B.wait_for_timeout(2500)
        seen = await B.evaluate("(o=>o?{cel:o.cel,shd:o.shd}:null)(others.get(%d))" % aid)
        print('마을 이웃이 보는 그림자 사람', seen)
        if not seen or not seen['cel']: bad('마을 이웃에게 그림자 쪽 사람이 보여요')
        await A.evaluate("try{closeSheet()}catch(e){};__fishZone(1)")
        for i in range(150):
            await A.wait_for_timeout(1000)
            if await A.evaluate("shdN()") >= 1: break
        n = await A.evaluate("shdN()"); print('그림자 도감', n)
        if n < 1: bad('그림자 쪽에서 낚아도 그림자 도감이 안 채워져요')
        await A.evaluate("clearInterval(window.__bot);F.mode='idle';try{closeSheet()}catch(e){}"); await A.wait_for_timeout(1500)
        await A.screenshot(path='/tmp/shd1.png')
        # 빠르게 달리면 우물가로
        await A.evaluate("P.x=30*TS+8;P.y=22*TS+8;SHD.lx=P.x;SHD.ly=P.y;SHD.tr=null;for(let i=0;i<60&&!SHD.tr;i++){P.x+=12;shdTick(.05)}")
        d = await A.evaluate("Math.hypot(P.x-WELL[0]*TS,P.y-WELL[1]*TS)/TS"); print('되돌아온 거리(칸)', round(d, 1))
        if d > 4: bad('빨리 달려도 우물가로 안 돌아가요')
        await A.evaluate("SHD.heat=0;for(let i=0;i<60;i++){P.x+=3;shdTick(.05)}")
        if await A.evaluate("SHD.heat") > .05: bad('천천히 걸어도 꿈틀해요')
        # 건물 불 꺼짐
        lab = await A.evaluate("(()=>{const q=Object.values(W.doors).find(q=>q.t);if(!q)return'';P.x=q.x0*TS+8;P.y=q.y*TS+10;P.dir='up';return(nearAction()||{}).label||''})()")
        if '불 꺼짐' not in lab: bad('그림자 쪽 건물에 들어가져요 %s' % lab)
        # 처음 샘에서 나오기
        await A.evaluate("P.x=SPRING[0]*TS+16;P.y=(SPRING[1]+2)*TS+10;P.dir='up'"); await A.wait_for_timeout(300)
        lab = await A.evaluate("(nearAction()||{}).label||''")
        if '불빛' not in lab: bad('처음 샘에 불빛 켜기가 없어요 %s' % lab)
        await A.evaluate("nearAction().fn()"); await A.wait_for_timeout(2200)
        if await A.evaluate("SHD.on"): bad('불빛을 켜도 안 돌아와요')
        await A.evaluate("shdBook()"); await A.wait_for_timeout(700); await A.screenshot(path='/tmp/shd2.png')
        if '그림자' not in await A.evaluate("document.getElementById('sheet').innerText"): bad('그림자 표식 창이 안 열려요')
        if not await A.evaluate("(()=>{const id=+Object.keys(SHD.d)[0];return dexCell(id).includes('shdm')})()"): bad('도감 칸에 그림자 표식이 없어요')
        if '어둠 표식' not in await A.evaluate("(()=>{openGoal();const t=document.getElementById('sheetbody').innerText;closeSheet();return t})()"): bad('물결 끝판에 어둠 표식 칸이 없어요')
        await A.evaluate("try{closeSheet()}catch(e){};dexSel=-1;openDex&&openDex()"); await A.wait_for_timeout(1200); await A.screenshot(path='/tmp/shd3.png')
        # 🐾 내 반려동물을 누르면 정보 카드
        await A.evaluate("try{closeSheet()}catch(e){};S.cp={k:'cat',c:1,name:'몽실',xp:CP_CUM[12],born:Date.now(),acc:'',own:[],md:60}"); await A.wait_for_timeout(2000)
        await A.evaluate("(()=>{const a=CPA.me,ox=(innerWidth-VW*SC)/2;document.getElementById('cv').dispatchEvent(new PointerEvent('pointerdown',{clientX:ox+(a.x-lastCX)*SC,clientY:(a.y-6-lastCY)*SC,bubbles:true}))})()"); await A.wait_for_timeout(700)
        if '몽실' not in await A.evaluate("document.getElementById('sheet').innerText"): bad('내 반려동물을 눌러도 정보 카드가 안 떠요')
        await b.close()
        if errs: bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 그림자 마을 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
