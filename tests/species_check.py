"""🐟 서버가 고른 물고기 점검 (2026-12-09)
① 던지면 서버가 물고기를 골라 줘요 (rt f) · 그 물고기를 낚으면 손맛 도감에 들어가요
② 서버가 고르지 않은 종을 화면에서 손맛 도감에 몰래 넣으면 서버가 빼요 (물고기 · 골드는 그대로)
④ 처음 다섯 마리는 훼이크 없이 · 당길 시간 넉넉히 (learnFish)
⑤ 물고기마다 별 (손으로 5 · 20 · 50마리 · ★1 찌 버릇 · ★3 금테 · 값 +10%)
③ 보낸 목록이 비어도 「언제나 무는 물고기」 중에서 골라요 (원하는 종만 보내도 소용없어요)
python3 tests/species_check.py   (메모리 서버 · INVITE_OFF=1)
"""
import asyncio, os, sys, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        await pg.fill('#tName', '종점검%d' % (int(time.time()) % 10000))
        await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(5000)
        if not await pg.evaluate("learnFish()&&bobWin(FISH[0])>BOB_WIN[bobPat(FISH[0])]*.85+.4"):
            bad('처음 다섯 마리 배우는 동안 당길 시간이 넉넉하지 않아요')
        st = await pg.evaluate("(()=>{const f=FISH.find(f=>f.zone===1&&f.rar===0),id=f.id,o=(S.sdex||{})[id];S.sdex=S.sdex||{};const p0=sellPrice(f);S.sdex[id]=5;const t1=tierOf(id),b1=dexDetail(id).includes(BOB_TXT[bobPat(f)]);S.sdex[id]=50;const t3=tierOf(id),p3=sellPrice(f),g=dexCell(id).includes(' gold');if(o==null)delete S.sdex[id];else S.sdex[id]=o;return {t1,b1,t3,r:p3/p0,g}})()")
        print('⭐ 별', st)
        if not (st['t1'] == 1 and st['b1'] and st['t3'] == 3 and 1.05 < st['r'] < 1.15 and st['g']):
            bad('물고기 별이 이상해요 %s' % st)
        bd = await pg.evaluate("(()=>{const v0=bobPerf().v;const o={seen:1,b:5,x:P.x+TS*3,y:P.y,cel:0};others.set('__bud',o);BUD.t=0;const v1=bobPerf().v;o.x=P.x+TS*20;BUD.t=0;const v2=bobPerf().v;others.delete('__bud');BUD.t=0;return [v0,v1,v2]})()")
        print('🤝 함께 낚기', bd)
        # 12-18 찌는 모두 치장: 어떤 찌든 · 곁에 누가 있든 늘 가장 또렷 · 당길 시간은 1.6초 넘게 · 깔짝임엔 소리 · 진동 없음
        if not (bd[0] == bd[1] == bd[2] and bd[0] >= 1.3):
            bad('찌가 모두 똑같이 또렷하지 않아요 %s' % bd)
        if not await pg.evaluate("FISH.slice(0,300).every(f=>bobWin(f)>=1.6)"):
            bad('당길 시간이 1.6초보다 짧은 물고기가 있어요')
        # ① 진짜로 던져서 낚기 (연못 물가 찾기 → 낚시 → 바로 챔질 · 감기)
        r = await pg.evaluate("""(async()=>{const sl=ms=>new Promise(r=>setTimeout(r,ms));const seen=[],held=[];
          const o=onHsMsg;onHsMsg=m=>{if(m.t==='rt')seen.push(m.f);return o(m)};const ns=Net.send.bind(Net);Net.send=m=>{if(m&&m.t==='hold'&&!m.miss)held.push(m.f);return ns(m)};
          let best=null;const sx=P.x/TS,sy=P.y/TS;for(let y=10;y<40;y++)for(let x=0;x<40;x++){if(isSolid(x,y))continue;for(const d of [[1,0],[-1,0],[0,1],[0,-1]]){const X=x+d[0],Y=y+d[1];if(W.T[Y]&&W.T[Y][X]==='w'&&W.Z[Y][X]===1){const dd=Math.hypot(x-sx,y-sy);if(!best||dd<best[2])best=[x,y,dd]}}}
          P.x=best[0]*TS+8;P.y=best[1]*TS+12;
          for(let t=0;t<400&&held.length<3;t++){await sl(250);try{if(F.mode==='result'){if(F.t>.6)closeResult();continue}if(uiOpen){const sw=document.getElementById('sheetwrap');if(sw&&!sw.hidden)closeSheet();continue}
            if(F.mode==='reel'&&F.reel){F.reel.prog=100;continue}if(F.mode==='idle'||F.mode==='bite'){pressAct();if(CHG)setTimeout(chgEnd,60)}}catch(e){}}
          onHsMsg=o;Net.send=ns;return {held,seen,sd:held.map(id=>((S.sdex||{})[id]|0))}})()""")
        if not r['held']:
            r['e'] = '못 낚음'
        print('진짜 낚시', r)
        if r.get('e'):
            bad('봇이 못 낚았어요 %s' % r)
        elif any(h not in r['seen'] for h in r['held']):
            bad('낚은 물고기가 서버가 고른 게 아니에요 %s' % r)
        await pg.evaluate("Net.flushSave(true)")
        await pg.wait_for_timeout(2500)
        if not r.get('e') and not await pg.evaluate("%s.every(id=>((S.sdex||{})[id]|0)>0)" % r['held']):
            bad('서버가 고른 물고기가 손맛 도감에서 빠졌어요')
        # ② 몰래 넣은 종 (서버가 안 고른 연못 흔한 물고기)
        cheat = await pg.evaluate("(()=>{const sd=S.sdex||{};const f=FISH.find(f=>f.zone===1&&f.rar===0&&!f.when&&!(sd[f.id]>0));return f.id})()")
        await pg.evaluate("(id=>{S.dex[id]=S.dex[id]||{n:0};S.dex[id].n=(S.dex[id].n|0)+1;S.inv[id]=(S.inv[id]|0)+1;S.sdex[id]=1;Net.flushSave(true)})(%d)" % cheat)
        await pg.wait_for_timeout(3000)
        st = await pg.evaluate("(id=>({sd:((S.sdex||{})[id]|0),inv:(S.inv[id]|0)}))(%d)" % cheat)
        print('몰래 넣은 종', cheat, st)
        if st['sd'] > 0:
            bad('서버가 안 고른 종이 손맛 도감에 남았어요')
        if st['inv'] < 1:
            bad('물고기까지 빠졌어요 (압수 금지)')
        # ③ 원하는 종만 보내기 → 그래도 언제나 무는 물고기가 섞여요
        r3 = await pg.evaluate("""(async()=>{const want=FISH.find(f=>f.zone===1&&f.rar===0).id;const got=[];const o=onHsMsg;onHsMsg=m=>{if(m.t==='rt')got.push(m.f);return o(m)};
          for(let i=0;i<14;i++){Net.send({t:'rt',q:900+i,z:1,p:[[want],[],[],[],[]],ev:[]});await new Promise(r=>setTimeout(r,760))}onHsMsg=o;return {want,got}})()""")
        other = [x for x in r3['got'] if x != r3['want'] and x >= 0]
        print('원하는 종만 보냄 →', r3['got'])
        if not other:
            bad('원하는 종만 보내니 늘 그 종이 나와요')
        await b.close()
    if errs:
        bad('스크립트 오류 %s' % errs[:3])
    print('✅ 물고기 고르기 점검 통과' if not fails else '❌ %d개 실패' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
