"""🏘️ 여러 마을 점검 (2026-12-16)
- 운영자가 1번 마을에서 새 마을을 만들고, 그 마을 초대 코드(V2…)를 만들어요
- 그 코드로 온 새 이웃은 2번 마을로 · 코드 없는 이웃은 1번 마을로 · 서로 안 보여요 · 한 번 정해진 아이디는 늘 그 마을로
- 운영자 이름으로 다른 마을에 몰래 들어가기(틀린 비밀번호 + vg) 막혀요 · 진짜 운영자는 vg로 들어가요
로컬: INVITE_OFF=1 PORT=8790 node server.js (문 + 마을 서버)  CHROME=/usr/bin/google-chrome python3 tests/multi_check.py
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


JS = r"""
window.MC_ = {};
window.conn = (tag, login) => new Promise(res => {
  const ws = new WebSocket(location.origin.replace('http', 'ws') + '/ws'); const c = { ws, got: [] }; MC_[tag] = c;
  ws.onmessage = e => { try { const m = JSON.parse(e.data); c.got.push(m); if (m.t === 'login_ok' || m.t === 'login_fail') res(m); } catch (_) { } };
  ws.onopen = () => ws.send(JSON.stringify(Object.assign({ t: 'login' }, login)));
  setTimeout(() => res({ t: 'timeout' }), 15000);
});
window.say = (tag, o) => MC_[tag].ws.send(JSON.stringify(o));
window.wait = (tag, t, ms) => new Promise(res => { const c = MC_[tag], n0 = c.got.length, t0 = Date.now(); const f = () => { const m = c.got.slice(n0).find(x => x.t === t); if (m) return res(m); if (Date.now() - t0 > (ms || 8000)) return res(null); setTimeout(f, 100); }; f(); });
window.ask = (tag, o, t, ms) => { const n0 = MC_[tag].got.length; say(tag, o); return new Promise(res => { const c = MC_[tag], t0 = Date.now(); const f = () => { const m = c.got.slice(n0).find(x => x.t === t); if (m) return res(m); if (Date.now() - t0 > (ms || 8000)) return res(null); setTimeout(f, 100); }; f(); }); };
0;
"""


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await b.new_page()
        await pg.goto(URL)
        await pg.wait_for_timeout(1500)
        await pg.evaluate(JS)
        sfx = str(int(time.time()) % 100000)
        A, B = '갑' + sfx, '을' + sfx
        adm = await pg.evaluate("conn('adm',{name:'조돌맹',code:'1234'})")
        print('운영자', adm.get('t'), adm.get('vn'), adm.get('admin'))
        if adm.get('t') != 'login_ok' or adm.get('vn') != 1:
            bad('운영자가 1번 마을로 못 들어갔어요 %s' % adm)
        # 새 마을 (이미 있으면 목록에서 2번을 써요)
        vl = await pg.evaluate("ask('adm',{t:'adm',op:'vlist'},'vlist')")
        if not vl or not any(v['n'] == 2 for v in vl.get('l', [])):
            r = await pg.evaluate("ask('adm',{t:'adm',op:'vnew',nm:'시험 마을'},'adm_ok')")
            print('새 마을', r and r.get('text'))
            await pg.wait_for_timeout(6000)
            vl = await pg.evaluate("ask('adm',{t:'adm',op:'vlist'},'vlist')")
        print('마을 목록', vl and [(v['n'], v['nm']) for v in vl['l']], vl and vl.get('multi'))
        if not vl or not any(v['n'] == 2 for v in vl['l']):
            bad('2번 마을이 목록에 없어요')
        code = None
        for _ in range(5):
            r = await pg.evaluate("ask('adm',{t:'adm',op:'vinv',n:2},'adm_ok')")
            txt = (r or {}).get('text', '')
            ls = [x for x in txt.split('\n') if x.startswith('V2')]
            if ls:
                code = ls[0]
                break
            await pg.wait_for_timeout(1500)
        print('2번 마을 코드', code)
        if not code:
            bad('2번 마을 초대 코드를 못 만들었어요')
        a = await pg.evaluate("conn('a',{name:%r,code:'1234',inv:%r})" % (A, code or ''))
        bb = await pg.evaluate("conn('b',{name:%r,code:'1234'})" % B)
        print('갑', a.get('t'), a.get('vn'), '· 을', bb.get('t'), bb.get('vn'))
        if a.get('vn') != 2:
            bad('2번 마을 코드로 온 이웃이 2번 마을이 아니에요 %s' % a)
        if bb.get('vn') != 1:
            bad('코드 없는 이웃이 1번 마을이 아니에요 %s' % bb)
        # 서로 안 보이기: 같은 자리로 움직여 봐요
        for t in ('a', 'b'):
            await pg.evaluate("say(%r,{t:'pos',x:600,y:400,d:'down',m:0})" % t)
        await pg.wait_for_timeout(2500)
        seen = await pg.evaluate("[MC_.a.got.some(m=>m.t==='join'&&m.name===%r), MC_.b.got.some(m=>m.t==='join'&&m.name===%r), MC_.adm.got.some(m=>m.t==='join'&&m.name===%r)]" % (B, A, A))
        print('보이나요 (갑→을 · 을→갑 · 1번 운영자→갑)', seen)
        if any(seen):
            bad('다른 마을 사람이 보여요 %s' % seen)
        same = await pg.evaluate("MC_.b.got.some(m=>m.t==='join'&&m.name==='조돌맹')")
        if not same:
            bad('같은 마을 사람도 안 보여요 (점검이 헛돌아요)')
        # 다시 들어와도 같은 마을 (코드 없이)
        a2 = await pg.evaluate("conn('a2',{name:%r,code:'1234'})" % A)
        if a2.get('vn') != 2:
            bad('2번 마을 이웃이 다시 들어올 때 다른 마을로 가요 %s' % a2)
        # 같은 이름은 다른 마을에서 새로 못 만들어요 (그 이름의 마을로 가서 비밀번호가 달라 실패)
        dup = await pg.evaluate("conn('dup',{name:%r,code:'9999'})" % A)
        if dup.get('t') != 'login_fail':
            bad('같은 아이디를 다른 비밀번호로 새로 만들 수 있어요 %s' % dup)
        # 운영자 이름 훔치기: 틀린 비밀번호 + vg 2
        hj = await pg.evaluate("conn('hj',{name:'조돌맹',code:'8888',vg:2})")
        print('운영자 이름 훔치기', hj.get('t'), hj.get('vn'))
        if hj.get('t') == 'login_ok':
            bad('틀린 비밀번호로 운영자가 다른 마을에 들어갔어요')
        ad2 = await pg.evaluate("conn('ad2',{name:'조돌맹',code:'1234',vg:2})")
        print('운영자 2번 마을', ad2.get('t'), ad2.get('vn'), ad2.get('admin'))
        if ad2.get('vn') != 2 or not ad2.get('admin'):
            bad('운영자가 2번 마을로 못 들어가요 %s' % ad2)
        colon = await pg.evaluate("conn('co',{name:'v2:abc',code:'1234'})")
        if colon.get('t') != 'login_fail':
            bad(': 가 든 아이디가 만들어져요')
        await b.close()
    if fails:
        print('❌ 실패', len(fails))
        sys.exit(1)
    print('✅ 여러 마을 점검 통과')


asyncio.run(main())
