"""🐴 조금 떨어져도 낚시 · 들어가기 (2026-12-25 저녁): 손을 떼도 저절로 안 움직여요 · 2칸 안 물가 · 문이면 버튼이 뜨고, 누르면 그 자리로 가서 바로 해요"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(URL); await pg.wait_for_timeout(2500)
        await pg.fill('#tName', '도착%d' % (int(time.time()) % 10000)); await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(5000)
        await pg.evaluate("try{closeSheet()}catch(e){};RIDE.own={snail:1};RIDE.on='snail'")
        # 연못 물가에서 2칸 떨어진 땅 찾기
        r = await pg.evaluate("""(()=>{for(let y=3;y<40;y++)for(let x=2;x<40;x++){if(W.T[y][x]!=='w'||W.Z[y][x]!==1)continue;const sx=x,sy=y-2;if(W.T[sy][sx]!=='w'&&W.T[sy+1][sx]!=='w'&&!W.SOL[sy][sx]&&!W.SOL[sy+1][sx]&&passAt(sx*TS+8,sy*TS+10)){P.x=sx*TS+8;P.y=sy*TS+10;P.dir='down';P.wasMv=1;return[sx,sy]}}return null})()""")
        print('시작 자리', r)
        if not r: bad('시험 자리를 못 찾았어요')
        await pg.wait_for_timeout(800)
        moved = await pg.evaluate("[Math.floor(P.x/TS),Math.floor((P.y-2)/TS)]")
        if moved != r: bad('누르지 않았는데 움직였어요 %s' % moved)
        lab = await pg.evaluate("(nearAction()||{}).label||''"); print('버튼', lab)
        if lab != '낚시': bad('조금 떨어진 물가에서 낚시 버튼이 안 떠요 (%s)' % lab)
        await pg.evaluate("pressAct()"); await pg.wait_for_timeout(1500)
        print('상태', await pg.evaluate("[F.mode,uiOpen,!!P.sit,P.aboard,JSON.stringify(P.dk),P.wasMv,JSON.stringify(dockFind&&(P.wasMv=0,null))]"))
        st = await pg.evaluate("[F.mode,Math.floor(P.x/TS),Math.floor((P.y-2)/TS),P.dir]")
        print('누른 뒤', st)
        if st[0] == 'idle': bad('누르면 물가로 가서 낚시를 시작해야 해요')
        await pg.evaluate("try{F.mode='idle'}catch(e){}")
        # 문 앞
        d = await pg.evaluate("(()=>{const d=W.doors.shop;P.x=d.x0*TS+8;P.y=(d.y+2)*TS+10;P.dk=null;return[d.x0,d.y]})()")
        await pg.wait_for_timeout(600)
        print('문 버튼', await pg.evaluate("(nearAction()||{}).label||''"))
        await pg.evaluate("(()=>{nearAction();const a=ACT_CANDS.find(x=>x.label==='들어가기');if(a)a.fn()})()"); await pg.wait_for_timeout(1000)
        a = await pg.evaluate("(document.getElementById('sheetwrap').hidden?'':'shop')"); print("자리", await pg.evaluate("[Math.floor(P.x/TS),Math.floor((P.y-2)/TS),JSON.stringify(dockFind()),W.doors.shop]"))
        print('문 앞 행동', a)
        if a != 'shop': bad('문 앞으로 맞춰 서지 않아요 (%s)' % a)
        await b.close()
        if errs: bad('스크립트 오류 ' + ' | '.join(errs[:2]))
    print('✅ 도착 맞춤 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
