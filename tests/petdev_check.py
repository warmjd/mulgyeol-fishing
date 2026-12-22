"""📟 펫 기기 점검 (2026-12-22)
반려동물 창 「기기 연결 코드」 → 기기가 /pet/pair 로 토큰을 받고 → /pet 으로 반려동물 상태를 읽어요 (읽기만)
로컬: 서버 INVITE_OFF=1 PORT=8790 켜고  CHROME=/usr/bin/google-chrome python3 tests/petdev_check.py
"""
import asyncio, json, os, sys, time, urllib.request, urllib.error, urllib.parse
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


def get(path):
    try:
        with urllib.request.urlopen(URL.rstrip('/') + path, timeout=10) as r:
            return r.status, json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or '{}')


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        errs = []
        pg = await (await b.new_context()).new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        nm = 'pd%d' % (int(time.time()) % 10000)
        await pg.fill('#tName', nm)
        await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(5000)
        await pg.evaluate("try{closeSheet()}catch(e){}")
        # 반려동물 데려오기 (화면 저장) → 창 열기 → 코드 받기
        await pg.evaluate("S.cp={k:'dog',c:3,name:'몽실',xp:CP_CUM[12]+5,born:Date.now()-3*864e5,acc:'',own:[],md:77};saveState(true);Net.flushSave(true)")
        await pg.wait_for_timeout(1500)
        await pg.evaluate("openSheet('🐾 반려동물',cpSheet())")
        await pg.evaluate("document.querySelector('[data-cpa=\"dev\"]').click()")
        await pg.wait_for_timeout(1500)
        code = await pg.evaluate("(()=>{const b=document.getElementById('devBox');const m=b&&b.textContent.match(/[0-9][A-Z0-9]{5}/);return m?m[0]:''})()")
        print('코드', code)
        if not code:
            bad('반려동물 창에 기기 연결 코드가 안 보여요')
        else:
            st, r = get('/pet/pair?v=%s&c=%s' % (code[0], code))
            print('pair', st, r)
            tok = r.get('tok') if st == 200 else None
            if not tok:
                bad('코드로 토큰을 못 받았어요: %s %s' % (st, r))
            else:
                st2, r2 = get('/pet/pair?v=1&c=%s' % code)
                if st2 != 404:
                    bad('같은 코드를 두 번 쓸 수 있어요')
                st, pet = get('/pet?v=1&t=' + urllib.parse.quote(tok))
                print('pet', st, pet)
                pp = pet.get('pet') or {}
                if st != 200 or pp.get('n') != '몽실' or pp.get('lv') != 12 or pp.get('md') != 77 or pp.get('k') != 'dog' or pet.get('on') is not True:
                    bad('반려동물 상태가 이상해요: %s' % pet)
                st, r3 = get('/pet?v=1&t=' + urllib.parse.quote(tok[:-1] + ('0' if tok[-1] != '0' else '1')))
                if st != 401:
                    bad('틀린 토큰으로도 읽혀요')
                # 화면 저장 뒤에도 토큰이 남는지 (보존 목록)
                await pg.evaluate("S.cp.md=50;saveState(true);Net.flushSave(true)")
                await pg.wait_for_timeout(17000)
                st, pet = get('/pet?v=1&t=' + urllib.parse.quote(tok))
                print('저장 뒤', st, pet)
                if st != 200 or (pet.get('pet') or {}).get('md') != 50:
                    bad('화면 저장 뒤 토큰이 지워졌거나 기분이 안 바뀌었어요: %s %s' % (st, pet))
                # 연결 끊기
                await pg.evaluate("Net.send({t:'dev_off'})")
                await pg.wait_for_timeout(17000)
                st, _ = get('/pet?v=1&t=' + urllib.parse.quote(tok))
                if st != 401:
                    bad('연결을 끊었는데 기기가 계속 읽어요 (%s)' % st)
        if errs:
            bad('스크립트 오류: %s' % errs[:3])
        await b.close()
    if fails:
        print('실패', len(fails))
        sys.exit(1)
    print('✅ 펫 기기 점검 통과')


asyncio.run(main())
