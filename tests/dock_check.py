"""🐴 도착 맞춤 점검 (2026-12-25): 탈것을 타고 가다 손을 떼면 2칸 안의 낚시 물가 · 건물 문 앞으로 미끄러져 딱 서요"""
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
        await pg.wait_for_timeout(1200)
        print('상태', await pg.evaluate("[F.mode,uiOpen,!!P.sit,P.aboard,JSON.stringify(P.dk),P.wasMv,JSON.stringify(dockFind&&(P.wasMv=0,null))]"))
        st = await pg.evaluate("[!!findCast(),Math.floor(P.x/TS),Math.floor((P.y-2)/TS),P.dir]")
        print('멈춘 뒤', st)
        if not st[0]: bad('손을 떼도 물가로 맞춰 서지 않아요')
        # 문 앞
        d = await pg.evaluate("(()=>{const d=W.doors.shop;P.x=d.x0*TS+8;P.y=(d.y+2)*TS+10;P.wasMv=1;P.dk=null;return[d.x0,d.y]})()")
        await pg.wait_for_timeout(1200)
        a = await pg.evaluate("(nearAction()||{}).type||''"); print("자리", await pg.evaluate("[Math.floor(P.x/TS),Math.floor((P.y-2)/TS),JSON.stringify(dockFind()),W.doors.shop]"))
        print('문 앞 행동', a)
        if a != 'shop': bad('문 앞으로 맞춰 서지 않아요 (%s)' % a)
        await b.close()
        if errs: bad('스크립트 오류 ' + ' | '.join(errs[:2]))
    print('✅ 도착 맞춤 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)
asyncio.run(main())
