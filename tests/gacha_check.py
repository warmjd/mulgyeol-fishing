"""🎁 치장 뽑기 점검 (2026-12-22)
- 운영자(조돌맹)에게 골드 → 10번 뽑기: 골드가 9번 값 − 겹친 몫만큼 줄고 · 결과 창 · 뽑은 낚시 자리는 내 것
- 뽑기 치장은 상점에서 못 사요 · 낚시 자리로 쓸 수 있어요 · 프로필에 치장 · 인기도
로컬: INVITE_OFF=1 PORT=8790 서버  CHROME=/usr/bin/google-chrome python3 tests/gacha_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []
def bad(m):
    fails.append(m); print('❌', m)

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
        pg = await login(b, '조돌맹', errs)
        await pg.evaluate("Net.flushSave(true);Net.send({t:'adm',op:'give',to:Net.me.name.toLowerCase(),k:'g',n:10000000})")
        await pg.wait_for_timeout(2500)
        g0 = await pg.evaluate("S.gold")
        await pg.evaluate("openGacha()")
        await pg.wait_for_timeout(500)
        if not await pg.evaluate("!!document.querySelector('[data-cgpull=\"10\"]')"):
            bad('치장 상점에 뽑기 칸이 없어요')
        await pg.evaluate("document.querySelector('[data-cgpull=\"10\"]').click()")
        await pg.wait_for_timeout(2000)
        r = await pg.evaluate("({t:document.getElementById('sheettitle').textContent,n:document.querySelectorAll('.cgc').length,g:S.gold,own:S.cos.own.filter(x=>x.startsWith('sk_')),dup:document.querySelectorAll('.cgc small').length})")
        print('뽑기', r, g0)
        if '뽑기 결과' not in r['t'] or r['n'] != 10:
            bad('10번 뽑기 결과 창이 안 떠요')
        if not r['own']:
            bad('뽑은 낚시 자리가 내 것이 안 됐어요')
        if g0 - r['g'] < 2700000 - 3000000 * 0 - 900000 or g0 - r['g'] > 2700000:
            bad('뽑기 골드가 이상해요 (%s)' % (g0 - r['g']))
        # 12-25: 운영자는 뽑기 치장도 바로 받을 수 있어요 → 보통 이웃으로 확인
        nb0 = await login(b, '뽑점%d' % (int(time.time()) % 10000), errs)
        await nb0.evaluate("Net.send({t:'cos_buy',id:'sk_throne'})")
        await nb0.wait_for_timeout(800)
        if await nb0.evaluate("owns('sk_throne')"):
            bad('뽑기 치장을 상점에서 샀어요')
        await nb0.close()
        sk = r['own'][0] if r['own'] else 'sk_camp'
        await pg.evaluate("openGacha()")
        await pg.wait_for_timeout(400)
        await pg.evaluate("document.querySelector('[data-trsw=\"%s\"]').click()" % sk)
        await pg.wait_for_timeout(500)
        if await pg.evaluate("S.trs") != sk:
            bad('뽑은 낚시 자리를 쓸 수 없어요')
        await pg.screenshot(path='/tmp/gacha.png')
        # ⛵ 배 뽑기 (한 번 100억) · 고급 의자 뽑기 (1억)
        await pg.evaluate("Net.send({t:'adm',op:'give',to:Net.me.name.toLowerCase(),k:'g',n:30000000000})")
        await pg.wait_for_timeout(2500)
        g1 = await pg.evaluate("S.gold")
        await pg.evaluate("openGacha();CG_TAB='b';renderBoutique()")
        await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('[data-cgpull=\"1\"][data-cgp=\"b\"]').click()")
        await pg.wait_for_timeout(2000)
        rb = await pg.evaluate("({g:S.gold,own:S.cos.own.filter(x=>x.startsWith('gb_'))})")
        print('배 뽑기', rb, g1 - rb['g'])
        if len(rb['own']) != 1 or g1 - rb['g'] != 1e10:
            bad('배 뽑기가 이상해요 (%s)' % (g1 - rb['g']))
        if rb['own']:
            await pg.evaluate("wearCos(COS_BY['%s'])" % rb['own'][0])
            await pg.wait_for_timeout(300)
            if not await pg.evaluate("boatOK()"):
                bad('뽑은 배를 탈 수 없어요')
        g2 = await pg.evaluate("S.gold")
        await pg.evaluate("Net.send({t:'cg_pull',n:1,p:'c2'})")
        await pg.wait_for_timeout(1500)
        r2 = await pg.evaluate("({g:S.gold,own:S.cos.own.filter(x=>x.startsWith('sk_')&&cgBoxOf(x)==='c2')})")
        print('고급 의자', r2, g2 - r2['g'])
        if not r2['own'] or g2 - r2['g'] != 1e8:
            bad('고급 의자 뽑기가 이상해요 (%s)' % (g2 - r2['g']))
        # 🐾 반려동물 꾸밈 뽑기
        g3 = await pg.evaluate("S.gold")
        await pg.evaluate("Net.send({t:'cg_pull',n:10,p:'p'})")
        await pg.wait_for_timeout(1800)
        r3 = await pg.evaluate("({g:S.gold,own:S.cos.own.filter(x=>x.startsWith('pg_'))})")
        print('반려 꾸밈', r3['own'][:5], g3 - r3['g'])
        if not r3['own'] or g3 - r3['g'] > 9e6 or g3 - r3['g'] < 9e6 * .3:
            bad('반려동물 꾸밈 뽑기가 이상해요 (%s)' % (g3 - r3['g']))
        await pg.evaluate("try{closeSheet()}catch(e){};if(!S.cp||!S.cp.k)S.cp={k:'cat',c:1,name:'나비',xp:0,born:Date.now(),acc:'',own:[]};openGacha();CG_TAB='p';renderBoutique()")
        await pg.wait_for_timeout(800)
        await pg.evaluate("(()=>{const b=document.querySelector('[data-pgw]:not([data-pgw=\"\"])');if(b)b.click()})()")
        await pg.wait_for_timeout(500)
        acc = await pg.evaluate("[S.cp.acc,cpLookStr()]")
        print('반려 꾸밈 끼기', acc)
        if not str(acc[0]).startswith('pg_') or acc[0] not in acc[1]:
            bad('뽑은 꾸밈을 반려동물에게 못 씌워요')
        await pg.screenshot(path='/tmp/pgshop.png')
        # 이웃 프로필
        nb = await login(b, '구경%d' % (int(time.time()) % 10000), errs)
        await nb.wait_for_timeout(1500)
        await nb.evaluate("(()=>{for(const o of others.values())if(o.name==='조돌맹'){openProfile(o);return}})()")
        await nb.wait_for_timeout(2500)
        t = await nb.evaluate("document.getElementById('sheetbody').textContent")
        print('프로필', t[:160])
        if '인기도' not in t or '치장' not in t or '손맛 도감' not in t:
            bad('이웃 정보 창에 인기도 · 치장 · 기록이 안 보여요')
        await nb.screenshot(path='/tmp/prof.png')
        await b.close()
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
    print('✅ 치장 뽑기 · 이웃 정보 점검 통과' if not fails else '\n실패 %d' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
