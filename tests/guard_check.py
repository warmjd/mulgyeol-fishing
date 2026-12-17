"""🛡️ 안 연 낚시터 물고기 점검 (2026-12-07)
새 이웃이 화면에서 시냇가 너머(낚시터 3) 물고기를 도감에 몰래 넣고 저장하면 서버가 거절해서 되돌리는지 봐요.
연못(낚시터 1) 물고기는 그대로 받아 줘야 해요. 입질 표(서버가 정한 등급) 없이 전설을 넣어도 되돌려요.
python3 tests/guard_check.py   (메모리 서버)
"""
import asyncio, os, time
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(m):
    print('❌', m)
    fails.append(m)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await (await b.new_context(viewport={'width': 390, 'height': 844})).new_page()
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        await pg.fill('#tName', '지킴점검%d' % (int(time.time()) % 10000))
        await pg.fill('#tCode', '1234')
        await pg.evaluate("document.getElementById('tStart').click()")
        await pg.wait_for_timeout(5000)
        ids = await pg.evaluate("(()=>{const a=FISH.find(f=>f.zone===1&&f.rar===1),c=FISH.find(f=>f.zone===3&&f.rar===1);return [a.id,c.id]})()")
        ok_id, bad_id = ids
        # 1) 연못 물고기: 받아 줘야 해요
        await pg.evaluate("(id=>{S.dex[id]=S.dex[id]||{n:0};S.dex[id].n=(S.dex[id].n|0)+1;S.inv[id]=(S.inv[id]|0)+1;Net.flushSave(true)})(%d)" % ok_id)
        await pg.wait_for_timeout(2500)
        if not await pg.evaluate("!!(S.dex[%d]&&S.dex[%d].n>0)" % (ok_id, ok_id)):
            bad('연못 물고기 저장이 거절됐어요')
        # 1-1) 12-17 반짝 지킴: 서버가 정해 준 판이 아닌 초월 물고기로 반짝을 물어보면 늘 「아니요」 (예전엔 1/60로 반짝 · 무한 반짝 하나 325억)
        shq = await pg.evaluate("""(async()=>{const id=ULT_IDS[3];let n=0,yes=0;const h=e=>{try{const m=JSON.parse(e.data);if(m.t==='shq'&&m.f===id){n++;if(m.sh)yes++}}catch(_){}};Net.ws.addEventListener('message',h);
          for(let i=0;i<40;i++){Net.send({t:'shq',f:id});await new Promise(r=>setTimeout(r,1250))}Net.ws.removeEventListener('message',h);return [n,yes]})()""")
        print('꾸며 낸 초월 반짝 물음 (대답 수, 반짝):', shq)
        if shq[0] < 30 or shq[1] > 0:
            bad('꾸며 낸 초월 반짝 물음에 반짝이 나왔거나 대답이 없어요 %s' % shq)
        # 2) 안 연 낚시터(3) 물고기: 거절하고 되돌려야 해요
        await pg.evaluate("(id=>{S.dex[id]={n:1};S.inv[id]=1;Net.flushSave(true)})(%d)" % bad_id)
        await pg.wait_for_timeout(3500)
        left = await pg.evaluate("!!(S.dex[%d]&&S.dex[%d].n>0)" % (bad_id, bad_id))
        print('안 연 낚시터 물고기 남음?', left)
        if left:
            bad('안 연 낚시터 물고기가 그대로 남았어요')
        # 3) 🎫 입질 표 없이 전설 두 마리 (표 하나로는 많아야 한 마리): 거절하고 되돌려야 해요
        lg = await pg.evaluate("(()=>{const l=FISH.find(f=>f.zone===1&&f.rar===4&&!f.myth&&!f.boss);Net.send({t:'rt',q:1,z:1});return l.id})()")
        await pg.wait_for_timeout(800)
        await pg.evaluate("(id=>{S.dex[id]={n:2};S.inv[id]=2;Net.flushSave(true)})(%d)" % lg)
        await pg.wait_for_timeout(3500)
        left = await pg.evaluate("!!(S.dex[%d]&&S.dex[%d].n>0)" % (lg, lg))
        print('표 없는 전설 남음?', left)
        if left:
            bad('입질 표 없는 전설이 그대로 남았어요')
        await b.close()
    print('✅ 지킴 점검 통과' if not fails else '❌ %d개 실패' % len(fails))
    raise SystemExit(1 if fails else 0)

asyncio.run(main())
