"""🪧 내 땅 점검 (2026-12-03): 빈 땅 정하기 → 꾸밈 사서 놓기 (가방 -1) → 치우기 (가방 +1) → 다른 이웃 방명록 → 미리보기 그림 찍기
python3 tests/plot_check.py   (메모리 서버 · /tmp/plot_*.png)
"""
import asyncio, json, os, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def login(b, name):
    pg = await (await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)).new_page()
    pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append(str(e)[:200]))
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
        name = '땅점검%d' % (int(time.time()) % 10000)
        pg = await login(b, name)
        ad = await login(b, '조돌맹')
        await ad.evaluate("Net.send({t:'adm',op:'give',to:%s,k:'g',n:60000000})" % json.dumps(name))
        await pg.wait_for_timeout(2000)
        slot = await pg.evaluate("(()=>{const o=VG_SLOT();for(let i=0;i<EAST.VPLOT.length;i++)if(!o[i])return i;return -1})()")
        if slot < 0:
            bad('빈 땅이 없어요'); return
        await pg.evaluate("Net.send({t:'vl_claim',s:%d})" % slot)
        await pg.wait_for_timeout(1500)
        if not await pg.evaluate("!!vgMy()&&vgMy().s===%d" % slot):
            bad('땅 정하기가 안 돼요')
        for id_, n in [('mtree', 2), ('well', 1), ('st', 6), ('bush', 2), ('mh2', 1), ('mlamp', 1), ('tulp', 3), ('mfence', 6)]:
            await pg.evaluate("Net.send({t:'farm_buy',id:'%s',n:%d})" % (id_, n))
            await pg.wait_for_timeout(350)
        await pg.wait_for_timeout(800)
        inv = await pg.evaluate("FARM&&FARM.inv")
        print('가방', inv)
        if not inv or inv.get('mtree') != 2:
            bad('꾸밈 사기가 안 돼요 %s' % inv)
        puts = [('mh2', 1, 1), ('mtree', 6, 1), ('mtree', 11, 1), ('well', 9, 4), ('bush', 6, 4), ('mlamp', 5, 6), ('tulp', 11, 7), ('tulp', 12, 7), ('tulp', 13, 7)] + [('st', 7 + i % 2, 5 + i // 2) for i in range(6)] + [('mfence', 0, 7), ('mfence', 1, 7), ('mfence', 2, 7), ('mfence', 2, 8), ('mfence', 2, 9), ('mfence', 3, 9)]
        for id_, x, y in puts:
            await pg.evaluate("Net.send({t:'vl_put',v:myName(),id:'%s',x:%d,y:%d})" % (id_, x, y))
            await pg.wait_for_timeout(260)
        await pg.wait_for_timeout(1200)
        st = await pg.evaluate("({n:vgMy().it.length,inv:FARM.inv})")
        print('놓은 수', st)
        if st['n'] != len(puts):
            bad('놓은 수 %d / %d' % (st['n'], len(puts)))
        # 가방에 남은 게 없으면 놓기 모드가 끝나요
        await pg.evaluate("FD.deco='mh2';Net.send({t:'farm_get'})")
        await pg.wait_for_timeout(900)
        if await pg.evaluate("FD.deco"):
            bad('가방이 비었는데 놓기 모드가 남아 있어요')
        # 꾸미기 창 미리보기
        await pg.evaluate("FD.cat='n';FD.pv='mtree';farmSheet(null,1)")
        await pg.wait_for_timeout(600)
        if not await pg.evaluate("!!document.querySelector('#sheetbody img[src^=\"data:image\"]')"):
            bad('꾸미기 창에 미리보기 그림이 없어요')
        await pg.screenshot(path='/tmp/plot_shop.png')
        await pg.evaluate("closeSheet()")
        # 겹쳐 놓기는 막혀요
        await pg.evaluate("Net.send({t:'vl_put',v:myName(),id:'bush',x:6,y:1})")
        await pg.wait_for_timeout(600)
        if await pg.evaluate("vgMy().it.length") != len(puts):
            bad('겹쳐 놓기가 돼요')
        # 치우기 → 가방으로
        b0 = await pg.evaluate("FARM.inv.mtree|0")
        await pg.evaluate("Net.send({t:'vl_del',v:myName(),x:11,y:1})")
        await pg.wait_for_timeout(900)
        b1 = await pg.evaluate("FARM.inv.mtree|0")
        if b1 != b0 + 1:
            bad('치우기 뒤 가방 %s → %s' % (b0, b1))
        # 밟고 지나가요 (나무 칸이 막히지 않아요)
        sol = await pg.evaluate("(()=>{const{a,b}=vgRect(vgMy().s);return W.SOL[b+1][a+6]})()")
        if sol:
            bad('꾸밈 칸이 막혀요')
        # 다른 이웃: 팻말 이름 · 방명록
        o = await login(b, '땅손님%d' % (int(time.time()) % 10000))
        await o.wait_for_timeout(1000)
        seen = await o.evaluate("VG_SLOT()[%d]" % slot)
        if seen != name:
            bad('다른 이웃에게 팻말 이름이 %s' % seen)
        await o.evaluate("Net.send({t:'vl_gb',v:%s,m:'놀러 왔어요 예쁘다'})" % json.dumps(name))
        await o.wait_for_timeout(900)
        await pg.evaluate("vgSheet(%d)" % slot)
        await pg.wait_for_timeout(1200)
        gb = await pg.evaluate("$('sheetbody').innerText")
        if '예쁘다' not in gb:
            bad('방명록이 안 보여요')
        await pg.screenshot(path='/tmp/plot_sheet.png')
        await pg.evaluate("closeSheet()")
        # 땅 안에 서서 미리보기 (놓기 모드)
        await pg.evaluate("""(()=>{const{a,b}=vgRect(vgMy().s);P.x=(a+16)*TS+8;P.y=(b+6)*TS+12;P.x=(a+11)*TS+8;P.y=(b+5)*TS+12;P.dir='left';FD.deco='mtree'})()""")
        await pg.evaluate("setInterval(()=>{S.t=DAY_LEN*.5},5)")
        await pg.wait_for_timeout(1500)
        lab = await pg.evaluate("(nearAction()||{}).label||''")
        print('버튼', lab)
        if '놓기' not in lab:
            bad('놓기 버튼이 아니에요: %s' % lab)
        await pg.screenshot(path='/tmp/plot_preview.png')
        await pg.evaluate("""(()=>{const{a,b}=vgRect(vgMy().s);P.x=(a+6)*TS+8;P.y=(b+8)*TS+12;P.dir='down';FD.deco=''})()""")
        await pg.wait_for_timeout(1200)
        await pg.screenshot(path='/tmp/plot_fence.png')
        await pg.evaluate("""(()=>{const{a,b}=vgRect(vgMy().s);P.x=(a+7)*TS;P.y=(b-3)*TS+12;P.dir='down';FD.deco=''})()""")
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path='/tmp/plot_sign.png')
        # 📒 12-10 동쪽 주민 다섯 명 부탁을 끝까지 → 해먹 · 피크닉 매트 한 번 (두 번째엔 안 와요)
        r = await pg.evaluate("""(async()=>{const h0=(FARM.inv||{}).hammock|0;for(const id of GPA_ID)for(let st=0;st<3;st++){Net.send({t:'npc_done',id,st});await new Promise(r=>setTimeout(r,350))}await new Promise(r=>setTimeout(r,2500));const h1=(FARM.inv||{}).hammock|0;Net.send({t:'npc_done',id:'lolly',st:2});await new Promise(r=>setTimeout(r,1500));S.npcq={moss:3,dol:1};return{h0,h1,h2:(FARM.inv||{}).hammock|0,n:gpaNotes().length}})()""")
        if r['h1'] != r['h0'] + 1 or r['h2'] != r['h1'] or r['n'] != 4:
            bad('할아버지 쪽지 · 해먹 선물이 이상해요: %s' % r)
        else:
            print('✅ 동쪽 주민 다섯 명 → 해먹 한 번 · 쪽지 %d줄' % r['n'])
        for q in (pg, o, ad):
            if q.errs:
                bad('스크립트 오류 %s' % q.errs[:3])
        await b.close()
    print('✅ 내 땅 점검 통과' if not fails else '❌ %d개 문제' % len(fails))
    if fails:
        raise SystemExit(1)

asyncio.run(main())
