"""한 바퀴 돌아보기 (2026-11-30 · 조돌맹 「내가 하나씩 테스트하고 알려 주는 게 맞나?」)

새 이웃 하나가 처음부터 들어와서 사람처럼 놀아요: 낚고 → 팔고 → 문 열고 → 강화하고 → 나그네와 이야기.
1분마다 상태를 적고, 「이상한 점프」(골드 · 강화권 · 강화 단계 · 열린 낚시터가 너무 빨리 느는 것)를 찾아 알려 줘요.

로컬 (메모리 서버를 새로 켠 뒤):  python3 tests/playthrough.py [분 · 기본 20] [late]
 late: 운영자가 360만을 줘서 뒤쪽까지 · 안개 섬까지 보려면 서버를 TEST_BOAT=1로 켜요 (마을 배가 있는 셈)
"""
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
MIN = int(sys.argv[1]) if len(sys.argv) > 1 else 20
LATE = 'late' in sys.argv   # 운영자가 처음에 골드 360만 (문 넷 값)을 줘서 뒤쪽 단계까지 빨리 가 봐요

# 사람이라면 이 정도가 자연스러워요 (넘으면 「이상해요」) · 봇은 사람보다 약 BOT_X배 빨리 낚아서 봇 시간 × BOT_X = 사람 시간으로 봐요
BOT_X = 3
LIMIT = {
    'enh_by_min': {15: 1, 45: 2, 90: 3, 180: 4, 360: 5},   # 사람 n분 안에 강화 단계가 이것보다 높으면 너무 빨라요
    'zones_by_min': {10: 1, 60: 2, 150: 3, 300: 4},         # 사람 n분 안에 열린 낚시터 수
    'tk_jump': 20,                                           # 1분 사이 강화권이 이만큼 넘게 늘면
}

BOT = """(()=>{window.__fishZone=z=>{const c=[];const sx=P.x/TS,sy=P.y/TS;
  for(let y=1;y<W.T.length-1;y++)for(let x=1;x<OLDW;x++){if(isSolid(x,y))continue;
   for(const d of [[1,0],[-1,0],[0,1],[0,-1]]){const X=x+d[0],Y=y+d[1];if(W.T[Y]&&W.T[Y][X]==='w'&&W.Z[Y][X]===z){c.push([x,y,Math.hypot(x-sx,y-sy)]);break}}}
  c.sort((a,b)=>a[2]-b[2]);for(const q of c.slice(0,80)){P.x=q[0]*TS+8;P.y=q[1]*TS+12;const a=nearAction();if(a&&a.type==='fish'&&a.cast&&W.Z[a.cast.y][a.cast.x]===z)return true}return false};
  __fishZone(1);window.__bot=setInterval(()=>{try{if(window.__pause)return;if(F.mode==='result'){if(F.t>.6)closeResult();return}
  if(uiOpen){const sw=document.getElementById('sheetwrap');if(sw&&!sw.hidden)closeSheet();return}
  /* 12-08 보통 사람처럼: 진짜 입질엔 0.3~0.9초 늦게 · 깊은 훼이크엔 가끔 속아요 · 줄다리기는 85% 이겨요 */
  const H=window.__H||(window.__H={bite:0,got:0,lateMiss:0,fake:0,reelLost:0});
  if(F.mode==='reel'&&F.reel){if(!F.reel.__d){F.reel.__d=1;if(Math.random()<.15){F.reel.prog=0;H.reelLost++}else F.reel.prog=100}return}
  if(F.mode==='nibble'){if(F.dip>.5&&F.dipK/bobVis()>1.8&&!F.__fk){F.__fk=1;if(Math.random()<.3){H.fake++;pressAct();return}}if(F.dip<=.1)F.__fk=0;return}
  if(F.mode==='bite'){if(F.__bt!==F.fish){F.__bt=F.fish;F.__rt=.3+Math.random()*.6;H.bite++}if(F.t>=F.__rt){const w=bobWin(F.fish);if(F.t>w)H.lateMiss++;else H.got++;pressAct()}return}
  if(F.mode==='idle'){pressAct();if(CHG)setTimeout(chgEnd,60)}}catch(e){console.error('bot',e)}},100)})()"""

TOASTS = """window.__ev=[];const iv=setInterval(()=>{if(typeof toast==='function'&&!toast.__w){const o=toast;
  window.toast=toast=function(m){window.__ev.push(String(m));return o.apply(this,arguments)};toast.__w=1;clearInterval(iv)}},50);
  window.__ban=[];const ib=setInterval(()=>{if(typeof showBanner==='function'&&!showBanner.__w){const o=showBanner;
  window.showBanner=showBanner=function(m){window.__ban.push(String(m));return o.apply(this,arguments)};showBanner.__w=1;clearInterval(ib)}},50);"""

STATE = """(()=>({g:Math.round(S.gold),c:S.stats.catches|0,sold:S.stats.sold|0,z:S.zones.filter(z=>z<=6).length,
 zmax:Math.max(...S.zones.filter(z=>z<=6)),dex:Object.keys(S.dex).filter(k=>S.dex[k].n>0).length,
 lv:S.enh.lv|0,star:S.enh.star|0,tk:S.enh.tk|0,es:S.enh.es|0,kn:typeof knN==='function'?knN():-1,
 menu:document.querySelectorAll('[data-mlock]').length,fst:typeof fstepCur==='function'?fstepCur():-2}))()"""

# 1분마다 사람이 할 법한 일: 다 팔기 → 문 열 수 있으면 열기 → 강화권 다 쓰기 → 나그네
ROUND = """(async()=>{window.__pause=1;const out=[];try{
  if(typeof closeSheet==='function')try{closeSheet()}catch(e){}
  let g0=S.gold;for(const id in S.inv){if(FISH[id]&&S.inv[id]>0&&!(S.lock&&S.lock[id]))sell(+id,S.inv[id])}
  if(S.gold>g0)out.push('팔기 +'+Math.round(S.gold-g0));
  if(rdNow()<=25&&S.gold>=rfCost()){const c=rfCost();Net.flushSave(true);await new Promise(r=>setTimeout(r,300));Net.send({t:'rod_fix'});await new Promise(r=>setTimeout(r,1200));out.push('🔧 수리 -'+c)}   /* 12-14 낚싯대 내구도 */
  for(const z of [2,3,4,5]){if(hasZone(z))continue;const zz=ZONES.find(q=>q.id===z);if(S.gold>=zz.gate){openGate(z);await new Promise(r=>setTimeout(r,400));const b=document.getElementById('gOpen');if(b&&!b.disabled){b.click();await new Promise(r=>setTimeout(r,1200));if(hasZone(z)){out.push('문 '+z+' 열림');__fishZone(z)}}try{closeSheet()}catch(e){}}break}
  if(hasZone(5)&&!hasZone(6)&&typeof boardBoat==='function'){try{boardBoat(true);await new Promise(r=>setTimeout(r,1500));try{closeSheet()}catch(e){}if(hasZone(6)){out.push('안개 섬 도착');__fishZone(6)}}catch(e){out.push('배 '+e.message)}}
  if(huSeen()&&!huDisc()){const ox=P.x,oy=P.y,h=hPort();P.x=h[0]*TS+8;P.y=(h[1]+2)*TS+12;await new Promise(r=>setTimeout(r,2500));if(huDisc())out.push('꿈의 문 찾음');P.x=ox;P.y=oy}
  if(S.gold>=ENH_GOLD(S.enh.lv)*3){Net.send({t:'enh_try',mode:'safe',n:1});await new Promise(r=>setTimeout(r,1500))}   /* 💰 강화는 골드로만 (문 값을 남기고 여유가 있을 때) */
  if(typeof storyTalk==='function'){storyTalk();await new Promise(r=>setTimeout(r,300));const b=document.querySelector('[data-knot]');if(b&&!/cel/.test(b.dataset.knot)){b.click();await new Promise(r=>setTimeout(r,500))}try{closeSheet()}catch(e){}}
  }catch(e){out.push('ERR '+e.message)}window.__pause=0;return out})()"""


def odd(t, s, prev, log):
    m = t / 60 * BOT_X
    for k, lim in LIMIT['enh_by_min'].items():
        if m <= k and s['lv'] > lim:
            log.setdefault('enh', '⚠️ 사람 %d분쯤에 강화 +%d (그쯤이면 +%d 정도가 자연스러워요)' % (m, s['lv'], lim))
            break
    for k, lim in LIMIT['zones_by_min'].items():
        if m <= k and s['z'] > lim:
            log.setdefault('z', '⚠️ 사람 %d분쯤에 낚시터 %d곳 (그쯤이면 %d곳 정도)' % (m, s['z'], lim))
            break
    if prev and s['tk'] - prev['tk'] > LIMIT['tk_jump']:
        log.setdefault('tk%d' % len(log), '⚠️ 1분 사이 강화권 %d → %d' % (prev['tk'], s['tk']))
    if prev and prev['g'] > 2000 and s['g'] - prev['g'] > 10 * max(1, prev['g'] - prev.get('g0', 0)) and s['z'] == prev['z']:
        log.setdefault('g%d' % len(log), '⚠️ 1분 사이 골드 %s → %s (문 연 것 말고)' % (format(prev['g'], ','), format(s['g'], ',')))


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await (await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)).new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.add_init_script(TOASTS)
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        name = '한바퀴%d' % (int(time.time()) % 10000)
        await pg.fill('#tName', name)
        await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(5000)
        if LATE:
            ad = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page()
            await ad.goto(URL)
            await ad.wait_for_timeout(2000)
            await ad.fill('#tName', '조돌맹')
            await ad.fill('#tCode', '1234')
            await ad.evaluate("document.getElementById('tStart').click()")
            await ad.wait_for_timeout(4000)
            await ad.evaluate("Net.send({t:'adm',op:'give',to:%s,k:'g',n:3610000})" % json.dumps(name))
            await ad.wait_for_timeout(3000)
            await ad.context.close()
        s0 = await pg.evaluate(STATE)
        print('처음', json.dumps(s0, ensure_ascii=False))
        await pg.evaluate(BOT)
        if LATE:
            await pg.evaluate('window.__late=1')
        t0 = time.time()
        prev = s0
        warn = {}
        seen = set()
        for i in range(MIN):
            await pg.wait_for_timeout(60000)
            did = await pg.evaluate(ROUND)
            await pg.wait_for_timeout(1500)
            s = await pg.evaluate(STATE)
            ev = await pg.evaluate('window.__ev.splice(0)') + await pg.evaluate('window.__ban.splice(0)')
            new = [e for e in ev if e[:14] not in seen]
            for e in new:
                seen.add(e[:14])
            h = await pg.evaluate('window.__H||{}')
            print('      🎣 입질 %d · 낚음 %d · 늦음 %d · 훼이크에 속음 %d · 줄다리기 놓침 %d' % (h.get('bite',0), h.get('got',0), h.get('lateMiss',0), h.get('fake',0), h.get('reelLost',0)))
            print('%2d분 골드 %s · %d마리 · 도감 %d · 낚시터 %d · 강화 +%d(별 %d · 권 %d) · 등불 %d · 첫걸음 %d · 잠긴메뉴 %d | %s' % (
                i + 1, format(s['g'], ','), s['c'], s['dex'], s['z'], s['lv'], s['star'], s['tk'], s['kn'], s['fst'], s['menu'], ' · '.join(did)))
            for e in new[:6]:
                print('      💬', e[:110])
            s['g0'] = prev['g']
            odd(time.time() - t0, s, prev, warn)
            prev = s
        rej = [e for e in seen if '맞췄' in e or '거절' in e or '되돌' in e]
        print('\n== 한 바퀴 끝 ==')
        for w in warn.values():
            print(w)
        if rej:
            print('⚠️ 저장 거절/되돌림:', rej)
        if errs:
            print('⚠️ 스크립트 오류:', errs[:5])
        if not warn and not rej and not errs:
            print('✅ 이상한 점프 없음')
        await pg.screenshot(path='/tmp/playthrough_end.png')
        await b.close()

asyncio.run(main())
