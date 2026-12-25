"""🏪 판매 부스 점검 (2026-12-25)
운영자가 부스를 놓고 물고기 · 치장을 올려요 (값 상한 넘으면 거절) → 운영자가 나간 뒤 새 이웃이 부스 곁에서 사요 (멀면 안 돼요)
→ 골드 · 물고기 · 치장이 옮겨 가요 → 운영자가 다시 들어오면 「내가 없는 동안」 창 · 부스를 접으면 남은 물고기가 가방으로 · 산 치장은 다시 못 올려요
로컬: 서버 PORT=8790 (INVITE_OFF=1) 켜고  CHROME=/usr/bin/google-chrome python3 tests/booth_check.py"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
W = "await new Promise(r=>setTimeout(r,1300));"
async def login(b, name, errs, again=False):
    pg = await (await b.new_context()).new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL); await pg.wait_for_timeout(2500)
    await pg.fill('#tName', name); await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(6000)
    await pg.evaluate("(()=>{window.__bd=[];const o=toast;toast=(t,...a)=>{window.__bd.push(String(t));return o(t,...a)};})()")
    return pg
async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        A = await login(b, '조돌맹', errs)
        if not await A.evaluate("ONLINE&&!!Net.me"): print('· 운영자로 못 들어가서 건너뛰어요'); await b.close(); return
        await A.evaluate("try{closeSheet()}catch(e){};Net.send({t:'adm',op:'give',to:Net.me.name.toLowerCase(),k:'2',n:5})"); await A.wait_for_timeout(1500)
        own = await A.evaluate("(()=>{if(!owns('b2_cork'))Net.send({t:'cos_buy',id:'b2_cork'});return 1})()"); await A.wait_for_timeout(1500)
        pos = await A.evaluate("(async()=>{P.x=40*TS+8;P.y=33*TS+8;%sNet.send({t:'bth_set',x:Math.round(P.x),y:Math.round(P.y),w:'시험 부스'});%s return {n:BTH.size,x:P.x,y:P.y,inv:S.inv[2]|0}})()" % (W, W))
        print('부스 놓기', pos)
        if not pos['n']: bad('부스가 안 놓여요')
        r = await A.evaluate("(async()=>{window.__bd=[];Net.send({t:'bth_add',k:'f',id:2,n:3,p:1e12});%sreturn window.__bd.join('|')})()" % W)
        if '까지' not in r: bad('한 마리 값 상한을 넘었는데 올라가요: %s' % r)
        r = await A.evaluate("(async()=>{Net.send({t:'bth_add',k:'f',id:2,n:3,p:10});%sNet.send({t:'bth_add',k:'c',id:'b2_cork',p:30});%sconst b=bthMine();return {it:b&&b.it,inv:S.inv[2]|0,own:owns('b2_cork')}})()" % (W, W))
        print('올린 것', r)
        if not r['it'] or len(r['it']) != 2 or r['own']: bad('부스에 올리기가 이상해요: %s' % r)
        if r['inv'] != pos['inv'] - 3: bad('올린 물고기가 가방에서 안 빠져요')
        await A.context.close()
        nm = '손님%d' % (int(time.time()) % 10000)
        B = await login(b, nm, errs); await B.evaluate("try{closeSheet()}catch(e){}")
        g0 = await B.evaluate("S.gold")
        k = await B.evaluate("(()=>{const b=[...BTH.values()].find(b=>b.w==='시험 부스');return b?b.k:null})()")
        if not k: bad('새 이웃에게 부스가 안 보여요')
        r = await B.evaluate("(async()=>{window.__bd=[];Net.send({t:'bth_buy',k:%r,i:0,id:2,n:1});%sreturn window.__bd.join('|')})()" % (k, W))
        if '곁에서' not in r: bad('멀리서도 살 수 있어요: %s' % r)
        await B.evaluate("P.x=40*TS+8;P.y=34*TS+4"); await B.wait_for_timeout(1500)
        na = await B.evaluate("(()=>{const a=nearAction0();return a&&a.label})()")
        if not na or '부스' not in na: bad('부스 곁에서 「판매 부스」 버튼이 안 떠요: %s' % na)
        r = await B.evaluate("(async()=>{Net.send({t:'bth_buy',k:%r,i:0,id:2,n:1});%sconst b=BTH.get(%r);const ci=b.it.findIndex(q=>q[1]==='b2_cork');Net.send({t:'bth_buy',k:%r,i:ci,id:'b2_cork',n:1});%s%sreturn {g:S.gold,f:S.inv[2]|0,own:owns('b2_cork'),left:BTH.get(%r).it}})()" % (k, W, k, k, W, W, k))
        print('산 뒤', r, '처음 골드', g0)
        if r['g'] != g0 - 40 or r['f'] != 1 or not r['own']: bad('사기가 이상해요: %s' % r)
        r = await B.evaluate("(async()=>{P.x+=70;%sNet.send({t:'bth_set',x:Math.round(P.x),y:Math.round(P.y)});%swindow.__bd=[];Net.send({t:'bth_add',k:'c',id:'b2_cork',p:20});%sreturn window.__bd.join('|')})()" % (W, W, W))
        if '다시' not in r: bad('부스에서 산 치장을 다시 올릴 수 있어요: %s' % r)
        A = await login(b, '조돌맹', errs)
        await A.wait_for_timeout(4000)
        tt = await A.evaluate("sheetTT()+' '+document.getElementById('sheetbody').innerText")
        print('다시 들어온 운영자', tt[:120].replace('\n', ' '))
        if '없는 동안' not in tt or nm not in tt: bad('「내가 없는 동안」 판매 기록이 안 떠요')
        r = await A.evaluate("(async()=>{const f0=S.inv[2]|0;Net.send({t:'bth_off'});%s%sreturn {d:(S.inv[2]|0)-f0,b:!!bthMine()}})()" % (W, W))
        print('부스 접기', r)
        if r['d'] != 2 or r['b']: bad('부스를 접어도 남은 물고기가 안 돌아와요: %s' % r)
        await b.close()
    if errs: bad('스크립트 오류 %s' % errs[:3])
    if fails: print('실패', len(fails)); sys.exit(1)
    print('✅ 판매 부스 점검 통과')
asyncio.run(main())
