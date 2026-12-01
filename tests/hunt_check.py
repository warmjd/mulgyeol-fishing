"""사냥 한 판 점검 (2026-12-01): 꿈의 문을 찾은 이웃이 첫 사냥터에 들어가 2분 동안 몬스터 곁으로 가서 때려요.
처치 수 · 경험치 · 레벨 · 드랍 · 스크립트 오류 · 저장 거절을 알려 줘요.   python3 tests/hunt_check.py
"""
import asyncio, json, os, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await (await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)).new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.add_init_script("window.__ev=[];const iv=setInterval(()=>{if(typeof toast==='function'&&!toast.__w){const o=toast;window.toast=toast=function(m){window.__ev.push(String(m));return o.apply(this,arguments)};toast.__w=1;clearInterval(iv)}},50);")
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        await pg.fill('#tName', '사냥점검%d' % (int(time.time()) % 10000))
        await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(5000)
        await pg.evaluate("try{closeSheet()}catch(e){};S.hdisc=1;hPool(0).forEach(f=>{if(!S.dex[f.id])S.dex[f.id]={n:1,best:10}});huEnter(0,true)")   # 꿈의 문은 200마리쯤 낚은 뒤라 첫 사냥터 물고기는 다 만나 있어요 (못 만난 종은 ×4 체력 · 피해 ×.25)
        await pg.wait_for_timeout(1500)
        s0 = await pg.evaluate("({on:HUNT.on,lv:huS().lv,xp:huS().xp|0,hp:HUNT.hp})")
        print('들어감', json.dumps(s0, ensure_ascii=False))
        await pg.evaluate("""window.__hb=setInterval(()=>{try{if(!HUNT.on)return;let best=null,bd=1e9;for(const m of HUNT.mons){if(m.hp<=0||m.dead)continue;const d=Math.hypot(m.x-HUNT.x,m.y-HUNT.y);if(d<bd){bd=d;best=m}}
          if(best){if(bd>22){const k=Math.min(6,bd)/bd;HUNT.x+=(best.x-HUNT.x)*k;HUNT.y+=(best.y-HUNT.y)*k}huAttack()}if(HUNT.hp<huMaxHp()*.3)HUNT.hp=huMaxHp()*.6}catch(e){console.error(e)}},120)""")
        for i in range(4):
            await pg.wait_for_timeout(30000)
            st = await pg.evaluate("({on:HUNT.on,k:HUNT.run&&HUNT.run.k,xp:HUNT.run&&HUNT.run.xp,lv:huS().lv,drop:HUNT.run&&HUNT.run.items&&HUNT.run.items.length,mons:HUNT.mons.length,wave:HUNT.run&&HUNT.run.wave})")
            print('%d초' % ((i + 1) * 30), json.dumps(st, ensure_ascii=False))
        await pg.evaluate("clearInterval(window.__hb);try{huExit()}catch(e){}")
        await pg.wait_for_timeout(3000)
        ev = await pg.evaluate('window.__ev')
        print('알림:', ' | '.join(dict.fromkeys(e[:50] for e in ev))[:900])
        print('스크립트 오류:', errs[:5] or '없음')
        await b.close()

asyncio.run(main())
