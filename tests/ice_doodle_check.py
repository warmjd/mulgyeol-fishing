"""✏️ 얼음 동상 낙서 점검 (2026-12-23)
- A가 접속을 끊으면 얼음 동상 → B가 곁에서 「✏️ 낙서」 → 도장 + 한 줄
- A가 다시 들어오면 「내가 없는 동안」 창 · 발밑 흔적(IDD) · 지우기
로컬: 메모리 서버(INVITE_OFF=1 PORT=8790) 켜고  CHROME=/usr/bin/google-chrome python3 tests/ice_doodle_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def login(b, name, errs):
    ctx = await b.new_context()
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL)
    await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name)
    await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()")
    await pg.wait_for_timeout(5000)
    await pg.evaluate("try{closeSheet()}catch(e){}")
    return ctx, pg


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        errs = []
        t = int(time.time()) % 10000
        na, nb = '얼음%d' % t, '낙서%d' % t
        ca, A = await login(b, na, errs)
        cb, B = await login(b, nb, errs)
        # 둘 다 광장 근처 같은 자리 · A가 위치를 보내고 나가요
        await A.evaluate("P.x=40*TS+8;P.y=24*TS+12;P.dir='down'")
        await B.evaluate("P.x=40*TS+8+12;P.y=24*TS+12;P.dir='left'")
        await A.wait_for_timeout(2500)
        await ca.close()
        await B.wait_for_timeout(2500)
        has = await B.evaluate("ICE.has(%r)" % na)
        if not has:
            bad('나간 사람이 얼음 동상이 안 됐어요')
        act = await B.evaluate("(()=>{const a=nearAction();return a&&a.label})()")
        print('B 버튼', act)
        if not act or '낙서' not in act:
            bad('얼음 곁에서 「낙서」 버튼이 안 떠요 %s' % act)
        await B.evaluate("Net.send({t:'ice_doodle',n:%r,s:3,w:'보고 싶어'})" % na)
        await B.wait_for_timeout(1500)
        await B.evaluate("Net.send({t:'ice_hold',n:%r})" % na)
        await B.wait_for_timeout(1500)
        hd = await B.evaluate("(ICE.get(%r)||{}).hd||null" % na)
        print('맡아 줌', hd)
        if not hd or hd[0] != nb:
            bad('자리 맡아 주기가 안 돼요')
        px = await B.evaluate("pxCan('heart').width===9&&ICE_ST.every(k=>PXI[k])")
        if not px:
            bad('픽셀 도장 그림이 없어요')
        dd = await B.evaluate("(ICE.get(%r)||{}).dd||null" % na)
        print('낙서', dd)
        if not dd or dd[0][1] != 3 or dd[0][2] != '보고 싶어':
            bad('낙서가 동상에 안 붙어요')
        # A가 다시 들어와요
        ca, A = await login(b, na, errs)
        await A.wait_for_timeout(4500)
        mine = await A.evaluate("(()=>{const e=IDD.get(Net.me.name);return e?[e.l.length,e.u>Date.now(),document.getElementById('sheet').classList.contains('show')||!!document.querySelector('[data-idddel]')]:null})()")
        print('돌아온 A', mine)
        if not mine or mine[0] != 1 or not mine[1]:
            bad('돌아왔는데 발밑 흔적이 없어요')
        if mine and not mine[2]:
            bad('「내가 없는 동안」 창이 안 떠요')
        hb = await A.evaluate("(()=>{hbTick();const e=document.getElementById('hbpill');return [HBW&&HBW.n, HBW&&HBW.u-Date.now()>25*60e3, !!e&&!e.hidden, (HBW&&HBW.l||[])[0], hbK()<1]})()")
        print('자리 온기', hb)
        if not hb or hb[0] != 1 or not hb[1] or hb[3] != nb or not hb[4]:
            bad('돌아왔는데 자리 온기가 이상해요 %s' % hb)
        de = await A.evaluate("deEmoji('🎣 오늘 ★5 · 남겼어요')")
        if de != '오늘 ★5 · 남겼어요':
            bad('이모지 빼기가 이상해요 %r' % de)
        seen = await B.evaluate("IDD.has(%r)" % na)
        if not seen:
            bad('친구 화면에 돌아온 사람 흔적이 안 보여요')
        await A.evaluate("Net.send({t:'idd_del',i:0})")
        await B.wait_for_timeout(1500)
        gone = await B.evaluate("!IDD.has(%r)" % na)
        if not gone:
            bad('지운 흔적이 친구 화면에 남아요')
        if errs:
            bad('스크립트 오류 %s' % errs[:3])
        await b.close()
    if fails:
        print('점검 실패', len(fails), '개')
        sys.exit(1)
    print('✅ 얼음 낙서 점검 통과')

asyncio.run(main())
