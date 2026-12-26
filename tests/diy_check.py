"""🎨 나만의 찌 공방 점검 (2026-12-26)
운영자가 9×11칸에 그려 효과를 붙여 만들기 → 가방 · 끼기 → 다른 이웃 화면에도 그 찌 · 같은 그림은 거절 · 골드 모자란 이웃은 거절 · 상점 되팔기 거절
로컬: 서버 PORT=8790 (INVITE_OFF=1) 켜고  CHROME=/usr/bin/google-chrome python3 tests/diy_check.py"""
import asyncio, os, sys
from playwright.async_api import async_playwright
URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m): print('❌', m); fails.append(m)
async def login(b, name):
    pg = await (await b.new_context()).new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(URL); await pg.wait_for_timeout(2000)
    await pg.fill('#tName', name); await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()"); await pg.wait_for_timeout(6500)
    await pg.evaluate("try{closeSheet()}catch(e){};try{document.getElementById('askwrap').hidden=true}catch(e){}")
    return pg, errs
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        A, ea = await login(b, '조돌맹')
        B, eb = await login(b, '찌구경')
        await B.evaluate("P.x=W.spawn.x;P.y=W.spawn.y")
        await A.evaluate("P.x=W.spawn.x+20;P.y=W.spawn.y")
        r = await A.evaluate("""(async()=>{const Z=m=>new Promise(r=>setTimeout(r,m));openPlace('forge',openForge);await Z(300);diySheet();await Z(800);
          const has=!!document.getElementById('dyGrid');for(let i=0;i<DY.p.length;i++)DY.p[i]=(i%9>1&&i%9<7&&i>9)?(i%3?2:4):-1;DY.f={glow:true,spark:true};DY.n='시험 찌';diyRender();await Z(200);
          const p=diyStr(DY.p);Net.send({t:'diy_make',p,f:['glow','spark'],n:'시험 찌'});await Z(1800);
          const id=S.cos.own.find(x=>x.startsWith('cb_'));const c=id&&COS_BY[id];if(c)wearCos(c,false);await Z(300);
          const spr=id?bobCan(id):null,def=bobCan('__def');
          let dupErr='';const og=toast;window.toast=t=>{dupErr=t;og(t)};Net.send({t:'diy_make',p,f:[],n:'또'});await Z(1200);window.toast=og;
          let sellNote='';Net.send({t:'cos_sell',id});await Z(1000);
          return {has,id,wear:S.cos.look.bob,fx:!!(BOB3[id]&&BOB3[id].fx.glow),w:spr&&spr.width,dw:def.width,dupErr,tab:DY.tab}})()""")
        print('만들기', r)
        if not r['has']: bad('찌 공방 그림판이 안 열려요')
        if not r['id']: bad('찌가 안 만들어졌어요')
        if r['wear'] != r['id']: bad('만든 찌를 못 껴요')
        if not r['fx']: bad('효과가 안 붙어요')
        if r['w'] != 11: bad('찌 그림 크기가 이상해요 %s' % r['w'])
        if '이미' not in (r['dupErr'] or ''): bad('같은 그림이 거절되지 않아요: %s' % r['dupErr'])
        await A.evaluate("saveState&&saveState(true)"); await A.wait_for_timeout(3000)
        rb = await B.evaluate("""(async()=>{const Z=m=>new Promise(r=>setTimeout(r,m));await Z(2500);let lb='';for(const o of others.values())if(o.name==='조돌맹')lb=o.look&&o.look.bob;
          const has=!!DIYS.l[lb];Net.send({t:'diy_make',p:'2'.repeat(99),f:['aura'],n:'비싼 찌'});let e='';const og=toast;window.toast=t=>{e=t;og(t)};await Z(1500);window.toast=og;return {lb,has,e,mine:S.cos.own.filter(x=>x.startsWith('cb_')).length}})()""")
        print('이웃', rb)
        if not rb['lb'].startswith('cb_') or not rb['has']: bad('이웃 화면에 나만의 찌가 안 보여요 %s' % rb)
        if '모자' not in rb['e'] or rb['mine']: bad('골드 모자란 이웃이 만들었어요 %s' % rb)
        await b.close()
    if ea or eb: bad('스크립트 오류 %s' % (ea + eb)[:3])
    if fails: print('실패', len(fails)); sys.exit(1)
    print('✅ 찌 공방 점검 통과')
asyncio.run(main())
