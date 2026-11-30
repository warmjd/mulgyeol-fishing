"""런칭 리허설 (2026-11-30 · 손으로 돌려요 · 메모리 서버를 새로 켠 뒤): 운영자 · 테스터 · 손님 셋이 들어와 → 테스터 지명 → 3초 뒤 런칭 → 다시 들어와 초기화 · 칭호가 남는지 봐요. 실제 서버에선 절대 돌리지 않아요."""
import asyncio
from playwright.async_api import async_playwright
U='http://localhost:8790/'
async def login(b,n):
    pg=await (await b.new_context(viewport={'width':390,'height':844})).new_page(); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)[:150])); pg.errs=errs
    await pg.goto(U); await pg.wait_for_timeout(2000)
    await pg.fill('#tName',n); await pg.fill('#tCode','1234')
    await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(4000)
    await pg.evaluate('try{closeSheet()}catch(e){}'); return pg
async def st(pg): return await pg.evaluate("({g:S.gold,z:S.zones,own:S.cos.own.filter(x=>x==='t_tester'),ti:S.cos.look&&S.cos.look.ti,season:SEASON,ln:LAUNCH,c:S.stats.catches|0})")
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome')
    adm=await login(b,'조돌맹'); A=await login(b,'테스터가'); B=await login(b,'손님나')
    for pg in (A,B): await pg.evaluate("S.gold=5000;S.stats.catches=50;Net.flushSave&&Net.flushSave(true)")
    await A.wait_for_timeout(3000)
    print('전 A',await st(A)); print('전 B',await st(B))
    news=[]
    adm.on('console',lambda m:None)
    await adm.evaluate("window.__n=[];const o=toast;window.toast=function(m){window.__n.push(String(m));return o.apply(this,arguments)}")
    await adm.evaluate("Net.send({t:'adm',op:'tst',n:'테스터가',on:1})"); await adm.wait_for_timeout(1500)
    await adm.evaluate("Net.send({t:'adm',op:'launch',at:Date.now()+3000})"); await adm.wait_for_timeout(12000)
    print('운영자 알림',await adm.evaluate('window.__n.slice(-5)'))
    for pg in (A,B): await pg.context.close()
    A=await login(b,'테스터가'); B=await login(b,'손님나'); await A.wait_for_timeout(4000)
    print('후 A',await st(A)); print('후 B',await st(B))
    await A.evaluate("Net.send({t:'adm'})")
    print('오류',A.errs,B.errs,adm.errs)
    await b.close()
asyncio.run(main())
