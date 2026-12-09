"""🌅 새 출발 예행연습 (2026-12-09)
초대 코드를 켠 시험 서버(INVITE_OFF 없이)에서 새 출발 날 순서를 통째로 해 봐요.
  ① 운영자(조돌맹)가 초대 코드 3장 만들기 ② 이웃이 코드로 들어와 낚시 · 골드 받기
  ②-2 운영자 「🏷️ 테스트 개척 주민」 지명  ③ 운영자 「🧹 모두 다시 처음부터」 ④ 「🧪 테스트 중 안내」 끄기
  ⑤ 이웃이 다시 들어오면 골드 60 · 낚은 수 0 · 안내 창 없음 · 지명된 사람만 칭호가 남아요 ⑥ 쓴 코드는 다시 못 쓰고, 안 쓴 코드는 새 출발 뒤에도 써져요
서버:  PORT=8791 node server.js   (INVITE_OFF 없이)  →  SMOKE_URL=http://localhost:8791/ python3 tests/launch_rehearsal.py
"""
import asyncio, os, re, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8791/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def login(b, name, inv='', errs=None):
    pg = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page()
    if errs is not None:
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL)
    await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name)
    await pg.fill('#tCode', '1234')
    if inv:
        await pg.evaluate("(v=>{const e=document.getElementById('tInv');if(e){e.hidden=false;e.value=v}})('%s')" % inv)
    await pg.evaluate("document.getElementById('tStart').click()")
    await pg.wait_for_timeout(5000)
    return pg


async def adm(pg, op, extra=''):
    return await pg.evaluate("""(async()=>{let got=null;const o=Net.onmsg||null;const W=window.__admq||(window.__admq=[]);W.length=0;
      const h=e=>{try{const m=JSON.parse(e.data);if(m.t==='adm_ok')W.push(m.text)}catch(x){}};Net.ws.addEventListener('message',h);
      Net.send(Object.assign({t:'adm',op:'%s'},%s));for(let i=0;i<30&&!W.length;i++)await new Promise(r=>setTimeout(r,100));Net.ws.removeEventListener('message',h);return W[0]||''})()""" % (op, extra or '{}'))


async def main():
    errs = []
    tag = int(time.time()) % 10000
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        a = await login(b, '조돌맹', errs=errs)
        if not await pg_ok(a):
            bad('운영자가 못 들어왔어요'); return await finish(b, errs)
        t = await adm(a, 'inv', "{n:3,f:'예행'}")
        codes = re.findall(r'^([A-Z0-9-]{4,})$', t, re.M)
        print('① 초대 코드', codes)
        if len(codes) < 3:
            bad('초대 코드를 못 만들었어요: %r' % t); return await finish(b, errs)
        x = await login(b, '없는코드%d' % tag, 'NOPE-0000')
        if await x.evaluate("!!(Net.me)"):
            bad('틀린 코드로 들어와졌어요')
        await x.close()
        n1 = '이웃%d' % tag
        u = await login(b, n1, codes[0], errs)
        if not await u.evaluate("!!(Net.me)"):
            bad('초대 코드로 못 들어왔어요'); return await finish(b, errs)
        tn0 = await u.evaluate("TESTN")
        await u.evaluate("(()=>{S.stats.catches=(S.stats.catches|0)+3;Net.flushSave(true)})()")
        await u.wait_for_timeout(1500)
        print('② 이웃 들어옴 · 테스트 안내', tn0)
        await u.close()
        await a.evaluate("Net.send({t:'adm',op:'tst',n:'%s',on:1})" % n1)
        await a.wait_for_timeout(1500)
        # ③ 모두 처음부터 · ④ 테스트 안내 끄기
        t = await adm(a, 'reset_all')
        print('③', t)
        await a.wait_for_timeout(9000)
        a = await login(b, '조돌맹', errs=errs)
        t = await adm(a, 'tn')
        print('④', t)
        if '껐' not in t:
            t = await adm(a, 'tn')
            print('④ 다시', t)
        # ⑤ 이웃 다시
        u = await login(b, n1, '', errs)
        st = await u.evaluate("({me:!!Net.me,gold:S.gold,c:S.stats.catches|0,tn:TESTN,season:typeof SEASON!=='undefined'?SEASON:-1,sd:Object.keys(S.sdex||{}).length,note:!!document.querySelector('#sheetwrap:not([hidden])'),tt:S.cos.own.includes('t_tester')})")
        print('⑤ 다시 들어온 이웃', st)
        if not st['me']:
            bad('새 출발 뒤 이웃이 못 들어와요 (이름 · 비밀번호가 남아야 해요)')
        elif st['gold'] != 60 or st['c'] != 0 or st['sd']:
            bad('새 출발 뒤 처음부터가 아니에요 %s' % st)
        if st['me'] and not st.get('tt'):
            bad('지명된 테스트 개척 주민 칭호가 사라졌어요')
        if st.get('tn'):
            bad('테스트 중 안내가 아직 켜져 있어요')
        await u.close()
        # ⑥ 코드
        x = await login(b, '재사용%d' % tag, codes[0])
        if await x.evaluate("!!(Net.me)"):
            bad('쓴 초대 코드를 또 썼어요')
        await x.close()
        y = await login(b, '새이웃%d' % tag, codes[1], errs)
        ok2 = await y.evaluate("!!(Net.me)")
        print('⑥ 안 쓴 코드로 새 이웃', ok2)
        if not ok2:
            bad('새 출발 전에 만든(안 쓴) 초대 코드가 새 출발 뒤에 안 돼요')
        else:
            g = await y.evaluate("({gold:S.gold,c:S.stats.catches|0,tt:S.cos.own.includes('t_tester')})")
            if g['tt']:
                bad('지명 안 한 새 이웃에게 테스트 칭호가 있어요')
            if g['gold'] != 60:
                bad('새 이웃 골드가 60이 아니에요 %s' % g)
        await finish(b, errs)


async def pg_ok(pg):
    return await pg.evaluate("!!(Net.me)")


async def finish(b, errs):
    await b.close()
    if errs:
        bad('스크립트 오류 %s' % errs[:3])
    print('✅ 새 출발 예행연습 통과' if not fails else '❌ %d개 실패' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
