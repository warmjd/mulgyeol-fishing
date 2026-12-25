"""🤝 같이 걷기 · 🪑 나란히 앉기 · 🐠 도감관 수족관 칩 점검 (2026-12-14)
- 가까이 선 친구에게 「같이 걷기」 → 친구가 받아 주면 짝 · 앞장선 사람이 걸으면 따라가는 사람이 저절로 곁으로
- 「혼자 걷기」로 끝
- 같은 벤치에 둘이 앉으면 왼쪽 · 오른쪽으로 갈라 앉고 화면이 고요해져요(benchview)
로컬: 메모리 서버(INVITE_OFF=1 PORT=8790) 켜고  CHROME=/usr/bin/google-chrome python3 tests/duo_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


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
        A = await login(b, '앞장%d' % t, errs)
        B = await login(b, '곁%d' % t, errs)
        bench = await A.evaluate("(()=>{const ok=(x,y)=>!blockedAt(x,y);const b=W.props.find(p=>p.kind==='bench'&&p.x<60&&p.y<40&&ok(p.x*TS+8,(p.y+2)*TS+12)&&ok(p.x*TS+22,(p.y+2)*TS+12)&&ok(p.x*TS+8+TS*5,(p.y+2)*TS+12));return [b.x,b.y]})()")
        bx, by = bench
        # 벤치 아래 두 칸 옆에 둘이 서요
        await A.evaluate("P.x=%d*TS+8;P.y=%d*TS+12+TS*2;P.dir='right'" % (bx, by))
        await B.evaluate("P.x=%d*TS+8+14;P.y=%d*TS+12+TS*2;P.dir='left'" % (bx, by))
        await A.wait_for_timeout(1500)
        act = await A.evaluate("(()=>{const a=nearAction();return a&&a.type+':'+a.label})()")
        print('A 버튼', act)
        if not act or not act.startswith('duo:같이'):
            bad('친구 곁에서 「같이 걷기」 버튼이 안 나와요')
        await A.evaluate("(()=>{const a=nearAction();if(a&&a.type==='duo')Net.send({t:'duo_ask',to:a.id})})()")
        await B.wait_for_timeout(1200)
        asked = await B.evaluate("!!document.getElementById('askOk')&&!document.getElementById('askwrap').hidden")
        if not asked:
            bad('친구 화면에 같이 걷자는 창이 안 떠요')
        else:
            await B.evaluate("document.getElementById('askOk').click()")
        await A.wait_for_timeout(1200)
        pa = await A.evaluate("DUO.p.size")
        pb = await B.evaluate("DUO.p.size")
        print('짝', pa, pb)
        if pa != 1 or pb != 1:
            bad('짝이 맺어지지 않았어요')
        # A가 오른쪽으로 5칸 걸어요
        await A.evaluate("P.x+=TS*5")
        await A.wait_for_timeout(3500)
        d = await B.evaluate("(()=>{let o=null;for(const q of others.values())if(q.name.startsWith('앞장'))o=q;return o?Math.round(Math.hypot(o.x-P.x,o.y-P.y)):-1})()")
        print('따라간 뒤 거리', d, await B.evaluate("(()=>{const mt=duoMate(Net.me.id);return [mt,JSON.stringify(duoPos(mt&&mt[0])),uiOpen,F.mode,!!P.sit,document.hidden]})()"))
        if d < 0 or d > 20:
            bad('따라가는 사람이 곁으로 오지 않았어요 (%s px)' % d)
        await B.wait_for_timeout(2000)
        await B.screenshot(path='/tmp/duo_walk.png')
        # 혼자 걷기
        await B.evaluate("Net.send({t:'duo_end'})")
        await A.wait_for_timeout(1200)
        if await A.evaluate("DUO.p.size") != 0:
            bad('혼자 걷기가 안 돼요')
        # 🎉 멀리서 축하: A에게 축하할 일 → B 왼쪽 위 줄 · 👏 → A에게 「축하해요」
        await A.evaluate("Net.send({t:'celeb_test'})")
        await B.wait_for_timeout(1200)
        cel = await B.evaluate("(()=>{const e=document.getElementById('celeb');return e&&!e.hidden?e.textContent:''})()")
        print('축하 줄', cel)
        if '시험 축하' not in cel:
            bad('멀리서 축하 줄이 안 떠요')
        await B.evaluate("document.querySelector('#celeb [data-clap=\"1\"]').click()")
        await A.wait_for_timeout(2600)
        tA = await A.evaluate("(()=>{const e=document.getElementById('clpill');return e&&!e.hidden?e.textContent:''})()")
        print('A 박수 줄', tA)
        if '박수' not in tA:
            bad('축하받은 사람에게 「축하해요」가 안 떠요')
        await B.evaluate("Net.send({t:'clap',to:CEL_Q.cur&&CEL_Q.cur.who||''})")
        await A.wait_for_timeout(300)
        # 📢 확성기: A가 외치면 B 왼쪽 위 줄 · 하루 3번 · 45초에 한 번
        await A.evaluate("Net.send({t:'mega',text:'모두 연못으로 와요'})")
        await B.wait_for_timeout(1200)
        mg = await B.evaluate("(()=>{const e=document.getElementById('megapill');return e&&!e.hidden?e.textContent:''})()")
        print('확성기 줄', mg)
        if '연못으로' not in mg:
            bad('확성기 줄이 안 떠요')
        await B.evaluate("Net.send({t:'mega',text:'바로 또'})")
        await B.wait_for_timeout(800)
        tB = await B.evaluate("document.getElementById('toast').textContent")
        if '초 뒤' not in tB:
            bad('확성기 45초 제한이 안 돼요: ' + tB)
        # 💬 말하면 둘레 이름표가 모두에게 사라져요
        await A.wait_for_timeout(3000)
        tg = "(()=>{for(const o of others.values())if(o.name.startsWith('앞장'))return !!(o.tag&&!o.tag.hidden);return null})()"
        t0 = await B.evaluate(tg)
        await A.evaluate("say('안녕하세요')")
        await B.wait_for_timeout(800)
        t1 = await B.evaluate(tg)
        print('말할 때 이름표', t0, t1)
        if t0 is not True or t1 is not False:
            bad('말하는 사람 이름표가 안 숨겨져요 (%s → %s)' % (t0, t1))
        # ☔ 비 오는 날 불빛 · 처마 밑 (그리기 오류 없는지)
        r = await A.evaluate("(()=>{STORM=1;try{rainLights(render.cX,render.cY,false);const b=W.buildings[0];return [typeof rainFish,eaveOf((b.x+1)*TS+8,(b.y+b.h)*TS+8)]}catch(e){return String(e)}})()")
        print('비 불빛', r)
        if not isinstance(r, list) or r[1] != 0:
            bad('비 오는 날 불빛 · 처마 밑 판정이 이상해요: %s' % r)
        # 같은 벤치에 둘이
        await A.evaluate("sitBench(W.props.find(p=>p.kind==='bench'&&p.x===%d&&p.y===%d))" % (bx, by))
        await A.wait_for_timeout(800)
        await B.evaluate("sitBench(W.props.find(p=>p.kind==='bench'&&p.x===%d&&p.y===%d))" % (bx, by))
        await A.wait_for_timeout(3500)
        xa = await A.evaluate("[Math.round(P.x),!!(P.sit&&P.sit.mate),document.body.classList.contains('benchview')]")
        xb = await B.evaluate("[Math.round(P.x),!!(P.sit&&P.sit.mate),document.body.classList.contains('benchview')]")
        print('벤치', xa, xb)
        if abs(xa[0] - xb[0]) < 8 or not (xa[1] and xb[1]):
            bad('둘이 같은 벤치에 겹쳐 앉았어요')
        if not (xa[2] and xb[2]):
            bad('나란히 앉아도 화면이 고요해지지 않아요')
        await A.screenshot(path='/tmp/duo_bench.png')
        # 일어나면 고요 화면이 풀려요
        await A.evaluate("P.sit=null")
        await A.wait_for_timeout(500)
        if await A.evaluate("document.body.classList.contains('benchview')"):
            bad('일어나도 고요 화면이 남아요')
        # 🔥 모닥불: A가 켜고 둘이 곁에 있으면 꺼질 때 둘 다 고마움 창 (TEST_FIRE=1이면 75초)
        cp = await A.evaluate("JSON.stringify(campPos()[0])")
        import json as _j
        fx, fy = _j.loads(cp)
        await A.evaluate("P.sit=null;P.x=%d*TS+8+TS;P.y=%d*TS+12;P.dir='left'" % (fx, fy))
        await B.evaluate("P.sit=null;P.x=%d*TS+8-TS;P.y=%d*TS+12;P.dir='right'" % (fx, fy))
        await A.wait_for_timeout(1500)
        await A.evaluate("campLight(0)")
        await A.wait_for_timeout(1500)
        on = await B.evaluate("fireOn(0)")
        print('모닥불 켜짐(친구 화면)', on)
        if not on:
            bad('친구 화면에 모닥불이 안 켜졌어요')
        await A.wait_for_timeout(95000)
        ta = await A.evaluate("document.getElementById('sheettitle').textContent+' / '+document.getElementById('sheetbody').textContent.slice(0,120)")
        tb = await B.evaluate("document.getElementById('sheettitle').textContent+' / '+document.getElementById('sheetbody').textContent.slice(0,120)")
        print('A', ta)
        print('B', tb)
        if '모닥불' not in ta or '고마워요' not in ta:
            bad('불을 켠 사람에게 고마움 창이 안 떠요')
        if '켜 주셔서' not in tb or '처음 함께' not in tb:
            bad('함께 쬔 사람에게 고마움 · 함께한 이웃 말이 안 떠요')
        if await A.evaluate("fireOn(0)"):
            bad('모닥불이 꺼지지 않았어요')
        await A.evaluate("closeSheet()")
        # 도감관 수족관 칩
        chip = await A.evaluate("(()=>{const pl=PLACES.lib[1].map(x=>x[0]);return pl.includes('aqua')})()")
        if not chip:
            bad('도감관에 수족관 칩이 없어요')
        await A.evaluate("openAqua()")
        await A.wait_for_timeout(2000)
        if not await A.evaluate("!!document.getElementById('aqcv')"):
            bad('수족관이 안 열려요')
        await b.close()
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 같이 걷기 · 나란히 앉기 · 수족관 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
