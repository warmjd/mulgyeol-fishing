"""물결마을 자동 점검 (2026-11-30)

고친 뒤 올리기 전에, 또는 GitHub에 올릴 때마다(Actions) 저절로 돌아요.
  1) 혼자 모드로 페이지를 열어 스크립트가 멈추지 않는지 (pageerror 0)
  2) 서버(메모리 저장)에 새 이웃으로 들어가 봇이 낚시 · 판매 · 강화 · 문 열기를 해 봐요
  3) 메뉴 타일을 모두 눌러 봐요
  4) 「가방을 서버 기록에 맞췄어요」(저장 거절)가 한 번도 안 떠야 해요

로컬:  서버를 PORT=8790으로 켠 뒤  python3 tests/smoke.py
       (python3 -m http.server 8811 도 같이 켜 두면 혼자 모드도 봐요)
환경 변수: SMOKE_URL (기본 http://localhost:8790/) · SOLO_URL (기본 http://0.0.0.0:8811/index.html, 없으면 건너뜀)
          CHROME (크롬 실행 파일 경로, 없으면 Playwright 기본) · FISH_SEC (기본 60)
"""
import asyncio, os, sys, urllib.request
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
SOLO = os.environ.get('SOLO_URL', 'http://0.0.0.0:8811/index.html')
FISH_SEC = int(os.environ.get('FISH_SEC', '60'))
fails = []


def bad(msg):
    print('❌', msg)
    fails.append(msg)


BOT = """(()=>{let best=null;const sx=P.x/TS,sy=P.y/TS;for(let y=10;y<40;y++)for(let x=0;x<40;x++){if(isSolid(x,y))continue;
  for(const d of [[1,0],[-1,0],[0,1],[0,-1]]){const X=x+d[0],Y=y+d[1];if(W.T[Y]&&W.T[Y][X]==='w'&&W.Z[Y][X]===1){const dd=Math.hypot(x-sx,y-sy);if(!best||dd<best[2])best=[x,y,dd]}}}
  P.x=best[0]*TS+8;P.y=best[1]*TS+12;window.__bot=setInterval(()=>{try{if(F.mode==='result'){if(F.t>.6)closeResult();return}
  if(uiOpen){const sw=document.getElementById('sheetwrap');if(sw&&!sw.hidden)closeSheet();return}
  if(F.mode==='reel'&&F.reel){F.reel.prog=100;return}if(F.mode==='idle'||F.mode==='bite'){pressAct();if(CHG)setTimeout(chgEnd,60)}}catch(e){console.error('bot',e)}},250)})()"""

TOASTS = """window.__ev=[];const iv=setInterval(()=>{if(typeof toast==='function'&&!toast.__w){const o=toast;
  window.toast=toast=function(m){window.__ev.push(String(m));return o.apply(this,arguments)};toast.__w=1;clearInterval(iv)}},50);"""


async def solo(b):
    try:
        urllib.request.urlopen(SOLO.replace('0.0.0.0', '127.0.0.1'), timeout=3)
    except Exception:
        print('· 혼자 모드 서버가 없어 건너뛰어요')
        return
    pg = await b.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.goto(SOLO)
    await pg.wait_for_timeout(3000)
    await pg.evaluate("document.getElementById('tStart').click()")
    await pg.wait_for_timeout(3000)
    if errs:
        bad('혼자 모드 스크립트 오류: ' + ' | '.join(errs[:3]))
    else:
        print('✅ 혼자 모드 열림')
    await pg.close()


async def online(b):
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    await pg.add_init_script(TOASTS)
    await pg.goto(URL)
    await pg.wait_for_timeout(3000)
    if errs:
        bad('첫 화면 스크립트 오류: ' + ' | '.join(errs[:3]))
        return
    await pg.fill('#tName', '점검봇')
    await pg.fill('#tCode', '1234')
    await pg.evaluate("document.getElementById('tStart').click()")
    await pg.wait_for_timeout(5000)
    if not await pg.evaluate('!!(Net.me&&P)'):
        bad('로그인이 안 됐어요')
        return
    await pg.evaluate('try{closeSheet()}catch(e){}')
    await pg.evaluate(BOT)
    await pg.wait_for_timeout(FISH_SEC * 1000)
    await pg.evaluate('clearInterval(window.__bot)')
    await pg.wait_for_timeout(1500)
    st = await pg.evaluate('({c:S.stats.catches|0,g:S.gold,zones:S.zones.slice()})')
    print('· 낚은 수', st['c'], '· 골드', st['g'])
    if st['c'] < 1:   # GitHub 러너는 느려서 1마리만 낚여도 통과
        bad('낚시가 안 됐어요 (%d마리)' % st['c'])
    # 강화 · 문 열기
    await pg.evaluate("Net.send({t:'enh_try',mode:'safe',n:1})")
    await pg.wait_for_timeout(2000)
    if not await pg.evaluate('S.enh.lv>=1||(S.enh.fl|0)>=1') and st['g'] >= 1000:   # 안전 강화도 확률이라 실패(fl+1)도 통과 · 골드가 너무 적으면 건너뛰어요
        bad('강화가 안 됐어요')
    if st['g'] >= 10000 and await pg.evaluate('sdZoneN(1)>=(GATE_SD[2]||0)'):
        await pg.evaluate("try{closeSheet()}catch(e){};openGate(2)")
        await pg.wait_for_timeout(800)
        await pg.evaluate("$('gOpen')&&$('gOpen').click()")
        await pg.wait_for_timeout(2500)
        if 2 not in await pg.evaluate('S.zones'):
            bad('시냇가 문이 안 열렸어요')
    # 낚시터는 차례로: 시냇가 없이 바닷가 문은 안 열려요
    await pg.evaluate("try{closeSheet()}catch(e){};openGate(3)")
    await pg.wait_for_timeout(500)
    if 2 not in await pg.evaluate('S.zones') and '차례' not in await pg.evaluate("$('gOpen').textContent"):
        bad('시냇가를 안 열었는데 바닷가 문이 열릴 것 같아요')
    await pg.evaluate("try{closeSheet()}catch(e){}")
    # 나그네 이야기: 처음엔 매듭 0 · 나그네가 연못가에 있어요
    if not await pg.evaluate("knN()===0&&NPCS.find(n=>n.id==='nagne').x<40"):
        bad('나그네 이야기 시작이 이상해요')
    await pg.evaluate("storyTalk()")
    await pg.wait_for_timeout(400)
    await pg.evaluate("try{closeSheet()}catch(e){}")
    # 새 친구 그림
    # 등불 빛 사이 기다림 없음 (2026-12-02 조돌맹: 조건만 채우면 바로)
    if await pg.evaluate("(()=>{try{discTick(1);return DISC_T!==0}catch(e){return false}})()"):
        bad('지나가다 뜨는 발견 말풍선이 다시 켜졌어요')
    if not await pg.evaluate("(()=>{const c=document.createElement('canvas');c.width=4;c.height=4;return snowCap(c).width===4})()"):
        bad('겨울 눈 쌓기(snowCap)가 안 돼요')
    if not await pg.evaluate("[30,31,32,33].every(x=>W.T[28][x]!=='w'&&W.T[29][x]!=='w')"):
        bad('시냇가 아래쪽이 울타리 밖으로 열려 있어요')
    # 🌊 12-15 정원의 물줄기: 모든 물로 이어지고 · 물길 때문에 막힌 땅이 없어요 (처음 마을 우리 안은 문이 닫혀 있어 빼요)
    gs = await pg.evaluate("""(()=>{const w=400,h=130,sp=[Math.floor(W.spawn.x/TS),Math.floor(W.spawn.y/TS)],R=new Uint8Array(w*h),q=[sp];R[sp[1]*w+sp[0]]=1;
      while(q.length){const[x,y]=q.pop();for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy;if(a<0||b<0||a>=w||b>=h||R[b*w+a]||isSolid(a,b))continue;R[b*w+a]=1;q.push([a,b])}}
      let bad=0;for(const[x,y]of GSTREAM)for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy;if(a<0||b<0||a>=w||b>=h)continue;if(!isSolid(a,b)&&!R[b*w+a]&&!(a<=34&&b<=31))bad++}
      return[GSTREAM.length,bad,GSTREAM.every(([x,y])=>W.Z[y][x]===0)]})()""")
    if gs[0] < 600 or gs[1] or not gs[2]:
        bad('정원의 물줄기가 이상해요 (칸 %s · 막힌 땅 %s · 낚시 금지 물 %s)' % tuple(gs))
    if not await pg.evaluate("['quick','lift','drag','sink'].every(k=>BOB_TXT[k])"):
        bad('도감 찌 버릇 글이 비었어요')
    if not await pg.evaluate("TACK_TABS.some(t=>t[0]==='bob'&&t[2][0]==='bob')&&!BTQ_TABS.some(t=>t[2].includes('bob'))"):
        bad('낚시 도구에 찌 칸이 없어요 (또는 치장 상점에 찌가 다시 섞였어요)')
    tk = await pg.evaluate("(()=>{try{openTackle();const n=document.querySelectorAll('.cgrid .ccard').length,b=[...document.querySelectorAll('.cgrid .ccard')].every(e=>{const c=COS_BY[e.dataset.btry];return c&&c.k==='bob'});closeSheet();return n>60&&b}catch(e){return String(e)}})()")
    if tk is not True:
        bad('낚시 도구 찌 칸이 이상해요 · %s' % tk)
    if not await pg.evaluate("Object.keys(cosPriceMap()).filter(id=>id.startsWith('b2_')).length>=27&&COS.filter(c=>c.k==='bob'&&c.price>0&&c.price<1e5).length>=15"):
        bad('싼 찌가 모자라요')
    dr = await pg.evaluate("(()=>{const z=S.zones,x=P.x,y=P.y,dd=P.dir;S.zones=[1,2,3,4,5,6];const out=[];for(const id in W.doors){const d=W.doors[id];for(let tx=d.x0;tx<=d.x1;tx++){P.x=tx*TS+8;P.y=d.y*TS+12;for(const dir of ['right','left','down']){P.dir=dir;const c=findCast();if(c&&c.dir===dir){const a=nearAction0();out.push(a&&a.type)}}}}S.zones=z;P.x=x;P.y=y;P.dir=dd;return out})()")
    kp = await pg.evaluate("(()=>{openPlace('shop',openShop);const k=!!document.querySelector('#sheetplace .keep span');closeSheet();bagTab='fish';openBag();const sb=!!document.querySelector('[data-sellbag],[data-shsell]');closeSheet();return [k,sb,keepSpots().length>=4]})()")
    if kp != [True, False, True]:
        bad('가게 주인 · 가방 팔기가 이상해요 %s' % kp)
    wl = await pg.evaluate("(()=>{const x=P.x,y=P.y,dd=P.dir;P.x=WELL[0]*TS+8;P.y=(WELL[1]+1)*TS+12;P.dir='up';const a=nearAction0();P.x=x;P.y=y;P.dir=dd;return a&&a.type})()")
    if wl != 'fish':
        bad('우물 앞에서 낚시 버튼이 안 떠요 %s' % wl)
    if any(t != 'fish' for t in dr):
        bad('문 앞에서 물을 바라봐도 낚시 버튼이 안 떠요 %s' % dr)
    if not await pg.evaluate("(()=>{try{const q=ultmPos();return typeof ultmSheet==='function'&&ultOdds(ULT_IDS[0])>1000&&!W.SOL[q[1]][q[0]]}catch(e){return false}})()"):
        bad('초월 기념비가 이상해요')
    encl = await pg.evaluate("(()=>{const ox=P.x,oy=P.y;ENCL.k='';const a=enclosedHere();let b=false;for(let y=0;y<40&&!b;y++)for(let x=0;x<60&&!b;x++){if(blockedAt((x+.5)*TS,(y+.75)*TS))continue;P.x=(x+.5)*TS;P.y=(y+.75)*TS;ENCL.k='';if(enclosedHere()&&stuckHere())b=true}P.x=ox;P.y=oy;ENCL.k='';return [a,b]})()")
    if encl[0] or not encl[1]:
        bad('갇힘 판정이 이상해요 (마을에서 갇힘 ' + str(encl[0]) + ' · 작은 곳에서 못 알아챔 ' + str(not encl[1]) + ')')
    # 🌟 12-24 물결 끝판: 창이 열리고 · ★3 숫자가 도감 별과 맞고 · 곧 금테 목록이 열린 물가만
    if not await pg.evaluate("(()=>{try{const o=S.sdex;S.sdex=Object.assign({},o||{},{0:60,1:7,[FISH.length-1]:30});const g=g3Total();openGoal();const t=$('sheettitle').textContent,b=document.querySelector('#sheetbody').innerHTML;closeSheet();const nr=goalNear();S.sdex=o;return t.indexOf('물결 끝판')>=0&&b.indexOf('★3 금테 '+g)>=0&&g>=1&&nr.every(x=>bsOpen(x.z))&&HON_G3.length===5}catch(e){console.log(e);return false}})()"):
        bad('물결 끝판 창이 이상해요 (openGoal · maxTotal · goalNear)')
    if not await pg.evaluate("(()=>{const o=S.knot;S.knot={n:1,t:Date.now()};const ok=knLeft()===0;S.knot=o;return ok})()"):
        bad('등불 빛 사이에 기다림이 남아 있어요 (knLeft)')
    # 👔 직업 없음 (2026-12-01): 누구나 공방 · 직업 기술 버튼 없음
    jb = await pg.evaluate("(()=>({j:jobId(),c:canCraft(REC.find(r=>r.id==='b_dough')),m:canCraft(REC.find(r=>r.id==='map')),sk:skMine().length}))()")
    if jb['j'] != '' or jb['c'] == '잠김' or jb['m'] == '잠김' or jb['sk']:
        bad('직업이 아직 남아 있어요 %s' % jb)
    if not await pg.evaluate("!!(SP.pet.arong&&SP.pet.kero)"):
        bad('아롱이 · 케로 그림이 없어요')
    # 숨은 문: 처음엔 곤충이 없어요 · ⚔️ 사냥은 없어졌어요 (2026-12-02 저녁) → 숲 깊은 곳에 가도 꿈의 문이 안 보여요
    if await pg.evaluate('bugOn()||huDisc()'):
        bad('새 이웃인데 곤충이나 꿈의 문이 벌써 열려 있어요')
    await pg.evaluate("(()=>{try{closeSheet()}catch(e){};S.stats.catches=Math.max(S.stats.catches,900);const[x,y]=hPort();P.x=x*TS+8;P.y=(y+1)*TS+12})()")
    await pg.wait_for_timeout(2500)
    if await pg.evaluate('!!S.hdisc||huSeen()'):
        bad('사냥이 없어졌는데 꿈의 문이 보여요')
    await pg.evaluate("forceTp(W.spawn.x,W.spawn.y,'')")
    await pg.wait_for_timeout(800)
    # 메뉴 타일 모두
    keys = await pg.evaluate("(()=>{try{closeSheet()}catch(e){};S.stats.catches=Math.max(S.stats.catches,900);openMenu();return [...document.querySelectorAll('#sheetwrap [data-mn],#sheetwrap [data-soc]')].map(e=>e.hasAttribute('data-mn')?['data-mn',e.dataset.mn]:['data-soc',e.dataset.soc])})()")
    dups = set()
    for k, v in keys:
        await pg.evaluate("(()=>{try{closeSheet()}catch(e){};openMenu();const el=document.querySelector('#sheetwrap [%s=\"%s\"]');if(el)el.click()})()" % (k, v))
        await pg.wait_for_timeout(350)
        d = await pg.evaluate("(()=>{const c={};document.querySelectorAll('[id]').forEach(e=>c[e.id]=(c[e.id]||0)+1);return Object.keys(c).filter(k=>c[k]>1)})()")
        if d:
            dups.add('%s=%s: %s' % (k, v, ','.join(d[:5])))
    # ⚔️🌾 사냥 · 농사는 없어졌어요 (2026-12-02 저녁): 들판에 가도 몬스터가 안 오고 · 들녘은 쉼터 (심기 없음)
    await pg.evaluate("(()=>{try{closeSheet()}catch(e){};const q=EAST.VF.w;P.x=q[0]*TS+8;P.y=(q[1]+2)*TS+8})()")
    await pg.wait_for_timeout(2500)
    vf = await pg.evaluate("({f:VFX.f,farm:!!FARM,crop:farmCanCrop(farmD()||{p:{},o:[]},290,85)})")
    if vf['f'] or not vf['farm'] or vf['crop']:
        bad('들판 몬스터가 오거나 쉼터에 심을 수 있어요 %s' % vf)
    await pg.evaluate("(()=>{const f=EAST.FARM;P.x=f[0]*TS+8;P.y=(f[1]-6)*TS+8})()")
    await pg.wait_for_timeout(800)
    # 🏘️ 장소 칩 (2026-12-01: 메뉴에서 뺀 것들은 건물 · 게시판에서): 장소마다 칩을 모두 눌러 봐요
    plc = await pg.evaluate("Object.keys(PLACES)")
    for pk in plc:
        n = await pg.evaluate("(()=>{try{closeSheet()}catch(e){};PLACE_K=%s;openMenu();PLACE_K=%s;placeBarFill();return [...document.querySelectorAll('#sheetplace [data-mn]')].map(e=>e.dataset.mn)})()" % (repr(pk), repr(pk)))
        if not n:
            bad('장소 칩이 비었어요: ' + pk)
        for v in n:
            await pg.evaluate("(()=>{try{closeSheet()}catch(e){};PLACE_K=%s;openMenu();PLACE_K=%s;placeBarFill();const el=document.querySelector('#sheetplace [data-mn=\"%s\"]');if(el)el.click()})()" % (repr(pk), repr(pk), v))
            await pg.wait_for_timeout(300)
            if await pg.evaluate("!!document.getElementById('aqRoom')"):   # 🐠 12-16 수족관은 걸어 들어가는 화면
                await pg.evaluate("aqRoomOut()")
                continue
            if not await pg.evaluate("!document.getElementById('sheetwrap').hidden&&!document.getElementById('sheetplace').hidden"):
                bad('장소 칩 %s → %s 가 안 열리거나 칩 줄이 사라져요' % (pk, v))
    if dups:   # 같은 id가 두 개면 버튼이 엉뚱한 걸 눌러요 (askNo 사고)
        bad('화면에 같은 id가 두 개: ' + ' | '.join(sorted(dups)[:5]))
    await pg.evaluate('try{closeSheet()}catch(e){}')
    await pg.wait_for_timeout(2500)
    if errs:
        bad('게임 중 스크립트 오류: ' + ' | '.join(errs[:3]))
    ev = await pg.evaluate('window.__ev')
    sync = [e for e in ev if '서버 기록에 맞췄어요' in e]
    if sync:
        bad('저장 거절(가방 맞춤)이 %d번: %s' % (len(sync), sync[0][:80]))
    print('✅ 온라인 점검 끝 · 메뉴', len(keys), '개 · 알림', len(ev), '개')
    await ctx.close()


async def main():
    async with async_playwright() as p:
        kw = {'args': ['--no-sandbox']}
        if os.environ.get('CHROME'):
            kw['executable_path'] = os.environ['CHROME']
        b = await p.chromium.launch(**kw)
        await solo(b)
        await online(b)
        await b.close()
    if fails:
        print('\n점검 실패', len(fails), '개')
        sys.exit(1)
    print('\n모두 통과 🎉')


asyncio.run(main())
