"""🐴 탈것 점검 (2026-12-01): 골드 받고 → 뽑기 10번 → 타기 → 건물을 넘어가나 · 빨라졌나 · 울타리는 막히나 · 그림 모아 찍기
python3 tests/ride_check.py   (메모리 서버 · /tmp/ride_*.png)
"""
import asyncio, json, os, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def login(b, name):
    pg = await (await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)).new_page()
    pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append(str(e)[:200]))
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
        name = '탈것점검%d' % (int(time.time()) % 10000)
        pg = await login(b, name)
        ad = await login(b, '조돌맹')
        await ad.evaluate("Net.send({t:'adm',op:'give',to:%s,k:'g',n:30000000})" % json.dumps(name))
        await pg.wait_for_timeout(2500)
        g0 = await pg.evaluate('S.gold')
        await pg.evaluate("Net.send({t:'ride_pull',n:10})")
        await pg.wait_for_timeout(2500)
        sp = await pg.evaluate("(()=>{const before=RLOG_C.filter(q=>q.n===Net.me.name).length;const sp=!!RV.after;const f=RV.after;RV.after=null;$('rvbox').hidden=true;if(f)f();return{sp,before,after:RLOG_C.filter(q=>q.n===Net.me.name).length}})()")
        if not sp['sp'] or sp['before'] != 0 or sp['after'] < 1:
            bad('뽑은 결과가 카드 보기 전에 목록에 보여요 %s' % sp)
        else:
            print('✅ 뽑은 결과는 「확인」 뒤에 목록에')
        r = await pg.evaluate("({own:RIDE.own,p:RIDE.p,g:S.gold})")
        print('뽑기 10번', json.dumps(r, ensure_ascii=False))
        if sum(r['own'].values()) != 10 and not (sum(r['own'].values()) < 10 and 5 in r['own'].values()):   # 같은 것이 ★5를 넘으면 더 안 쌓여요
            bad('뽑기 10번인데 탈것이 %d' % sum(r['own'].values()))
        if round(g0 - r['g']) != 1800000:
            bad('10번 값이 %s' % (g0 - r['g']))
        # 🐴 100번 뽑기 (90번 값 · 카드는 희귀 이상 · 새로 만난 것만 · 등급마다 몇 마리 한 줄)
        g1 = await pg.evaluate('S.gold')
        await pg.evaluate("Net.send({t:'ride_pull',n:100})")
        await pg.wait_for_timeout(3000)
        h = await pg.evaluate("(()=>{const o={n:RV.got.length,sum:RV.sum,g:S.gold};rideRevealCards();o.t=($('rvbox').querySelector('.rvtitle')||{}).textContent||'';const f=RV.after;RV.after=null;$('rvbox').hidden=true;if(f)f();return o})()")
        print('뽑기 100번', h)
        if round(g1 - h['g']) != 18000000 or not (1 <= h['n'] <= 20) or not h['sum'] or '100번' not in h['t']:
            bad('100번 뽑기가 이상해요 %s' % h)
        best = await pg.evaluate("Object.keys(RIDE.own).sort((a,b)=>rideDef(b)[3]-rideDef(a)[3])[0]")
        await pg.evaluate("Net.send({t:'ride_on',id:%s})" % json.dumps(best))
        await pg.wait_for_timeout(1500)
        on = await pg.evaluate('rideMine()')
        print('탄 것', on, '빠르기 ×', await pg.evaluate('rideSpd()'))
        if on != best:
            bad('타기가 안 돼요')
        # 건물 넘기: 집 옆에서 집 쪽으로 걷기
        res = await pg.evaluate("""(()=>{const bl=W.buildings.find(b=>b.x<OLDW&&b.w>=3);const tx=bl.x-1,ty=bl.y+bl.h-1;P.x=tx*TS+8;P.y=ty*TS+12;
          const a=passAt((bl.x+1)*TS+8,ty*TS+12);
          const fc=(W.fences||[]).find(f=>f.y===15&&f.x>5&&f.x<20),fb=fc?passAt(fc.x*TS+8,fc.y*TS+12):null;
          const g=Object.values(gateAt).find(g=>!hasZone(g.zone)),gb=g?passAt(g.x*TS+8,g.y*TS+12):null;
          const z0=S.zones.slice();[2,3,4,5].forEach(z=>{if(!S.zones.includes(z))S.zones.push(z)});const fb2=fc?passAt(fc.x*TS+8,fc.y*TS+12):null;S.zones=z0;
          return {bld:a,fence:fb,fence5:fb2,gate:gb}})()""")
        print('넘기', res)
        if not res['bld']:
            bad('탈것이 건물을 못 넘어요')
        if res['fence']:
            bad('낚시터 문을 다 열기 전인데 탈것이 울타리를 넘어요 (12-03부터 막아요)')
        if res['fence5'] is False:
            bad('달빛 호수까지 열었는데 탈것이 울타리를 못 넘어요')
        if res['gate']:
            bad('탈것이 잠긴 문을 넘어요')
        # 내리면 원래대로
        await pg.evaluate("Net.send({t:'ride_on',id:''})")
        await pg.wait_for_timeout(1200)
        if await pg.evaluate('rideSpd()') != 1:
            bad('내렸는데 빠르기가 그대로')
        # 다른 사람에게도 보여요 (look.rd)
        await pg.evaluate("Net.send({t:'ride_on',id:%s})" % json.dumps(best))
        await pg.wait_for_timeout(2500)
        seen = await ad.evaluate("(()=>{for(const o of others.values())if(o.name===%s)return o.look&&o.look.rd;return null})()" % json.dumps(name))
        print('운영자 화면에서 보인 탈것', seen)
        if not seen:
            bad('다른 사람 화면에 탈것이 안 보여요')
        tiers = await pg.evaluate("Object.keys(RIDE.own).map(k=>rideDef(k)[3])")
        if any(t >= 5 for t in tiers):
            bad('신화 탈것이 뽑기로 나왔어요')
        # 🐚 산호 군도: 거북은 바다를 헤엄 · 달팽이는 못 가요 · 석호에서 낚으면 산호 군도 물고기
        sea = await pg.evaluate("""(()=>{const o={own:RIDE.own,on:RIDE.on};const I=EAST.ISLES[0],wx=I[0]*TS+8,wy=(I[1]-I[3]-3)*TS+12;
          RIDE.own={turtle:1,snail:1};RIDE.on='turtle';const sw=passAt(wx,wy);RIDE.on='snail';const sn=passAt(wx,wy);RIDE.own=o.own;RIDE.on=o.on;
          return {water:W.T[(wy/TS)|0][(wx/TS)|0],turtle:sw,snail:sn}})()""")
        print('바다 헤엄', sea)
        if sea['water'] != 'w' or not sea['turtle'] or sea['snail']:
            bad('거북 헤엄이 이상해요 %s' % sea)
        await pg.evaluate("S.ez=[0,1,2,3,4,5]")   # 🐚 산호 군도 물가는 골드로 여는데 (2026-12-02) 화면만 연 셈 (서버 저장은 되돌아가요)
        await pg.evaluate("""(()=>{const I=EAST.ISLES[0];for(let y=I[1]-4;y<=I[1]+4;y++)for(let x=I[0]-9;x<=I[0]+9;x++){if(isSolid(x,y))continue;P.x=x*TS+8;P.y=y*TS+12;const a=nearAction();if(a&&a.type==='fish'&&a.cast&&W.Z[a.cast.y][a.cast.x]===23)return}})()""")
        await pg.evaluate("""window.__got=[];window.__bot=setInterval(()=>{try{if(F.mode==='result'){if(F.fish&&!window.__got.includes(F.fish.id))window.__got.push(F.fish.id);if(F.t>.6)closeResult();return}if(uiOpen){const sw=document.getElementById('sheetwrap');if(sw&&!sw.hidden)closeSheet();return}
          if(F.mode==='reel'&&F.reel){F.reel.prog=100;return}if(F.mode==='idle'||F.mode==='bite'){pressAct();if(CHG)setTimeout(chgEnd,60)}}catch(e){console.error('bot',e)}},250)""")
        await pg.wait_for_timeout(45000)
        await pg.evaluate("clearInterval(window.__bot)")
        got = await pg.evaluate("SEA2_IDS.filter(id=>window.__got.includes(id)).length")   # 화면에서 낚은 것 (서버는 물가를 안 연 저장을 되돌려요 · 12-07 지킴)
        print('산호 군도 물고기', got, '종 · 지역', await pg.evaluate('regionName()'))
        if got < 1:
            bad('산호 석호에서 물고기가 안 잡혀요')
        await pg.evaluate("try{closeSheet()}catch(e){};rideSheet()")
        await pg.wait_for_timeout(600)
        await pg.screenshot(path='/tmp/ride_sheet.png')
        errs = pg.errs + ad.errs
        if errs:
            bad('스크립트 오류: ' + ' | '.join(errs[:3]))
        print('✅ 탈것 점검 통과' if not fails else '❌ %d' % len(fails))
        await b.close()

asyncio.run(main())
