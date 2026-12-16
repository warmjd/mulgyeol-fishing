"""총점검 · 버튼 다 눌러 보기 (2026-12-01 · 조돌맹 「나머지도 총점검」)

골드 · 강화권을 넉넉히 받은 보통 이웃(운영자 아님)이 메뉴를 하나씩 열고, 그 안의 버튼을 모두 한 번씩 눌러 봐요.
누른 뒤 새 창이 열리면 그 창의 버튼도 한 번 더 (2단계까지).
- 스크립트 오류(pageerror) · 콘솔 오류 · 서버의 이상한 대답(오류 · error · undefined · NaN)을 모아서 어느 버튼에서 났는지 알려 줘요.
- 확인 창(askConfirm)은 「취소」로 닫아요 (되돌릴 수 없는 일은 안 해요).

로컬 (메모리 서버를 새로 켠 뒤):  python3 tests/tour.py
"""
import asyncio, json, os, re, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
SKIP = re.compile(r'로그아웃|나가기|탈퇴|초기화|지우기|버리기|삭제|새 출발|모두 팔기|강제|kick|ban', re.I)

LIST_BTNS = """(()=>{const w=document.getElementById('sheetwrap');if(!w||w.hidden)return [];
 const bs=[...w.querySelectorAll('button,[data-mn],[data-soc],.btn,[role=button]')].filter(b=>b.offsetParent&&!b.disabled);
 return bs.map((b,i)=>{b.dataset.__t=i;return [i,(b.innerText||b.title||'').replace(/\\s+/g,' ').trim().slice(0,30),[...b.attributes].filter(a=>a.name.startsWith('data-')&&a.name!=='data-__t').map(a=>a.name+'='+a.value).join(' ').slice(0,60)]})})()"""
CLICK = """(i=>{const b=document.querySelector('#sheetwrap [data-__t="'+i+'"]');if(!b)return 0;b.click();return 1})"""
CLOSE = """(()=>{try{const n=document.getElementById('cfNo');if(n&&n.offsetParent)n.click()}catch(e){}try{closeSheet()}catch(e){}try{aqRoomOut()}catch(e){}try{if(F.mode==='result')closeResult()}catch(e){}})()"""
TITLE = """(()=>{const t=document.querySelector('#sheet h2,#sheet .shh,#sheet .ttl');return t?t.innerText.slice(0,24):''})()"""


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await (await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)).new_page()
        where = ['처음']
        probs = []
        pg.on('pageerror', lambda e: probs.append(('💥 스크립트 오류', ' > '.join(where), str(e)[:160])))
        pg.on('console', lambda m: m.type == 'error' and 'ERR_' not in m.text and 'Failed to load' not in m.text and probs.append(('⚠️ 콘솔 오류', ' > '.join(where), m.text[:160])))
        await pg.add_init_script("""window.__news=[];const iv=setInterval(()=>{if(window.Net&&Net.ws&&!Net.ws.__w){const ws=Net.ws;ws.__w=1;ws.addEventListener('message',e=>{try{const m=JSON.parse(e.data);if(m.t==='news'||m.t==='err'||m.ok===0)window.__news.push((m.text||m.msg||m.e||'')+'')}catch(_){}})}},200);""")
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        name = '총점검%d' % (int(time.time()) % 10000)
        await pg.fill('#tName', name)
        await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(5000)
        # 운영자가 넉넉히 (골드 5억 · 강화권 200 · 정수 100)
        ad = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page()
        await ad.goto(URL)
        await ad.wait_for_timeout(2000)
        await ad.fill('#tName', '조돌맹')
        await ad.fill('#tCode', '1234')
        await ad.evaluate("document.getElementById('tStart').click()")
        await ad.wait_for_timeout(4000)
        for k, n in [('g', 5e8), ('tk', 200), ('es', 100)]:
            await ad.evaluate("Net.send({t:'adm',op:'give',to:%s,k:%s,n:%d})" % (json.dumps(name), json.dumps(k), n))
            await ad.wait_for_timeout(800)
        await ad.context.close()
        await pg.wait_for_timeout(2500)
        await pg.evaluate(CLOSE)
        await pg.evaluate("S.stats.catches=Math.max(S.stats.catches|0,900)")
        keys = await pg.evaluate("(()=>{openMenu();return [...document.querySelectorAll('#sheetwrap [data-mn],#sheetwrap [data-soc]')].map(e=>e.hasAttribute('data-mn')?['data-mn',e.dataset.mn,e.innerText.replace(/\\s+/g,' ').slice(0,14)]:['data-soc',e.dataset.soc,e.innerText.replace(/\\s+/g,' ').slice(0,14)])})()")
        have = set(v for _, v, _ in keys)   # 🏘️ 장소 칩으로 옮긴 것들도 (2026-12-01)
        for k2, v2, l2 in await pg.evaluate("Object.values(PLACES).flatMap(p=>p[1].map(c=>['data-mn',c[0],c[2]]))"):
            if v2 not in have:
                have.add(v2); keys.append([k2, v2, l2])
        print('메뉴 %d개' % len(keys))
        clicks = 0
        news_seen = set()
        for k, v, label in keys:
            await pg.evaluate(CLOSE)
            open_js = "(()=>{openMenu();let el=document.querySelector('#sheetwrap [%s=\"%s\"]');if(!el){el=document.createElement('button');el.setAttribute('%s','%s');el.hidden=true;$('sheetbody').appendChild(el)}el.click()})()" % (k, v, k, v)
            where[:] = [label or v]
            await pg.evaluate(open_js)
            await pg.wait_for_timeout(450)
            btns = await pg.evaluate(LIST_BTNS)
            for i, txt, attrs in btns[:40]:
                if SKIP.search(txt) or 'data-adm' in attrs or 'data-mn' in attrs or 'data-soc' in attrs:
                    continue
                await pg.evaluate(CLOSE)
                await pg.evaluate(open_js)
                await pg.wait_for_timeout(300)
                await pg.evaluate(LIST_BTNS)
                where[:] = [label or v, txt or attrs]
                if not await pg.evaluate(CLICK + '(%d)' % i):
                    continue
                clicks += 1
                await pg.wait_for_timeout(500)
                # 2단계: 새로 열린 창의 버튼 몇 개
                sub = await pg.evaluate(LIST_BTNS)
                for j, t2, a2 in sub[:8]:
                    if SKIP.search(t2) or 'data-adm' in a2 or 'data-mn' in a2 or 'data-soc' in a2 or t2 == txt:
                        continue
                    where[:] = [label or v, txt or attrs, t2 or a2]
                    await pg.evaluate(CLICK + '(%d)' % j)
                    clicks += 1
                    await pg.wait_for_timeout(350)
                    await pg.evaluate(LIST_BTNS)
                    break
                for n in await pg.evaluate('window.__news.splice(0)'):
                    if re.search(r'오류|error|undefined|NaN|null|\[object', n, re.I) and n not in news_seen:
                        news_seen.add(n)
                        probs.append(('📮 서버 대답', ' > '.join(where), n[:160]))
        await pg.evaluate(CLOSE)
        await pg.wait_for_timeout(2500)
        st = await pg.evaluate("({g:Math.round(S.gold),lv:S.enh.lv,tk:S.enh.tk})")
        print('버튼 %d번 눌렀어요 · 끝 상태 %s' % (clicks, json.dumps(st, ensure_ascii=False)))
        seen = set()
        for kind, w, msg in probs:
            key = (kind, msg[:60])
            if key in seen:
                continue
            seen.add(key)
            print('%s · %s · %s' % (kind, w, msg))
        print('✅ 문제 없음' if not probs else '\n문제 %d가지' % len(seen))
        await b.close()

asyncio.run(main())
