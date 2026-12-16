"""🔁 거래 게시판 점검 (2026-12-09)
치장을 맡기고 골드로 팔기 · 상점 값보다 비싸면 거절 · 골드가 모자라면 못 사요 · 사면 치장이 옮겨 가고 골드가 오가요
서버가 모르는 치장(화면에서만 가진 것)은 못 올려요 · 칭호는 못 올려요 · 곁에 선 사람 「교환 신청」 버튼 없음
로컬: 서버 PORT=8790 (INVITE_OFF=1) 켜고  CHROME=/usr/bin/google-chrome python3 tests/trade_check.py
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
    await pg.wait_for_timeout(6000)
    if name == '조돌맹':   # 운영자 찌 선물은 저장이 있는 두 번째 로그인부터 (서버를 막 켰을 땐 저장이 없어요) → 한 번 다시 이어요
        await pg.evaluate("(()=>{try{Net.flushSave(true)}catch(e){}setTimeout(()=>{try{Net.ws.close()}catch(e){}},1500)})()")
        await pg.wait_for_timeout(9000)
    await pg.evaluate("(()=>{window.__bd=[];const o=toast;toast=(t,...a)=>{window.__bd.push(String(t));return o(t,...a)};return 1})()")
    return pg

W = "await new Promise(r=>setTimeout(r,1500));"


async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        ad = await login(b, '조돌맹', errs)
        if not await ad.evaluate("ONLINE&&owns('b2_cork')"):
            print('· 운영자로 들어가지 못해서 점검을 건너뛰어요')
            await b.close()
            return
        price = await ad.evaluate("cosPriceMap().b2_cork")
        r = await ad.evaluate("(async()=>{window.__bd=[];Net.send({t:'bd_post',kind:'give',give:['c','b2_cork'],want:['g',%d]});%sreturn{t:window.__bd.join('|'),own:owns('b2_cork')}})()" % (price + 1, W))
        if '까지' not in r['t'] or not r['own']:
            bad('상점 값보다 비싼 치장 글이 올라가요: %s' % r)
        r = await ad.evaluate("(async()=>{window.__bd=[];Net.send({t:'bd_post',kind:'give',give:['c','t_tester'],want:null});%sreturn window.__bd.join('|')})()" % W)
        if '이상' not in r:
            bad('칭호를 게시판에 올릴 수 있어요: %s' % r)
        r = await ad.evaluate("(async()=>{window.__bd=[];Net.send({t:'bd_post',kind:'give',give:['c','b2_cork'],want:['g',%d],note:'코르크 찌'});%sNet.send({t:'bd_list'});%sreturn{own:owns('b2_cork'),posts:(TR.posts||[]).filter(p=>p.mine).map(p=>p.give)}})()" % (price, W, W))
        if r['own'] or not any(g and g[0] == 'c' for g in r['posts']):
            bad('치장 맡기기가 이상해요: %s' % r)
        else:
            print('✅ 치장을 게시판에 맡겼어요 (가방에서 빠짐)')
        nm = '거래%d' % (int(time.time()) % 10000)
        nb = await login(b, nm, errs)
        if await nb.evaluate("typeof nearAction0==='function'&&String(nearAction0).indexOf(\"type:'player'\")>=0"):
            bad('곁에 선 사람 교환 신청이 남아 있어요')
        r = await nb.evaluate("(async()=>{const id=Object.keys(cosPriceMap()).find(k=>k.indexOf('b2_')===0&&k!=='b2_cork');S.cos.own.push(id);window.__bd=[];Net.send({t:'bd_post',kind:'give',give:['c',id],want:null});%sreturn window.__bd.join('|')})()" % W)
        if '올릴 수 없는' not in r:
            bad('서버가 모르는 치장을 올릴 수 있어요: %s' % r)
        pid = await nb.evaluate("(async()=>{Net.send({t:'bd_list'});%sconst p=(TR.posts||[]).find(p=>p.give&&p.give[1]==='b2_cork');return p&&p.id})()" % W)
        if not pid:
            bad('게시판에서 글이 안 보여요')
        else:
            r = await nb.evaluate("(async()=>{window.__bd=[];Net.send({t:'bd_take',id:'%s'});%sreturn{t:window.__bd.join('|'),own:owns('b2_cork')}})()" % (pid, W))
            if '부족' not in r['t'] or r['own']:
                bad('골드가 모자란데 샀어요: %s' % r)
            ag0 = await ad.evaluate("S.gold")
            await ad.evaluate("(async()=>{Net.send({t:'adm',op:'give',to:'%s',k:'g',n:%d})})()" % (nm, price))
            await nb.wait_for_timeout(2000)
            r = await nb.evaluate("(async()=>{const g0=S.gold;window.__bd=[];Net.send({t:'bd_take',id:'%s'});%s%sreturn{g0,g1:S.gold,own:owns('b2_cork'),t:window.__bd.join('|')}})()" % (pid, W, W))
            ag1 = await ad.evaluate("(async()=>{%sreturn S.gold})()" % W)
            if not r['own'] or r['g0'] - r['g1'] != price:
                bad('치장 사기가 이상해요: %s' % r)
            elif ag1 - ag0 != price:
                bad('판 사람에게 골드가 안 들어왔어요: %s → %s (값 %s)' % (ag0, ag1, price))
            else:
                print('✅ 골드 %s로 치장을 사고 · 판 사람에게 골드가 들어왔어요' % price)
            r = await nb.evaluate("(async()=>{window.__bd=[];Net.send({t:'bd_post',kind:'give',give:['c','b2_cork'],want:null});%sreturn window.__bd.join('|')})()" % W)
            if '다시 올릴 수 없어요' not in r:
                bad('게시판에서 받은 치장을 다시 올릴 수 있어요 (골드 옮기기 고리): %s' % r)
            else:
                print('✅ 게시판에서 받은 치장은 다시 못 올려요')
        await nb.evaluate("Net.flushSave&&Net.flushSave(true)")
        # 운영자에게 찌를 돌려줘요 (다른 점검이 써요)
        await ad.evaluate("(async()=>{Net.send({t:'cos_buy',id:'b2_cork'})})()")
        await ad.wait_for_timeout(1500)
        await b.close()
    if errs:
        bad('화면 오류: %s' % errs[:3])
    if fails:
        sys.exit(1)
    print('✅ 거래 게시판 점검 통과')

asyncio.run(main())
