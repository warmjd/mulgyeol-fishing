"""물결마을 짝 맞추기 점검 (2026-11-30)

화면(index.html)과 서버(server.js)에 따로 적힌 값이 서로 다르면
「저장 거절」 · 「물고기 사라짐」 · 「버튼이 안 눌림」 같은 버그가 돼요.
두 곳의 값을 꺼내 하나하나 맞는지 봐요. 새 표를 두 곳에 같이 만들면 여기에도 한 줄 더해요.

로컬:  NODE_PATH=... python3 tests/consistency.py   (서버 · http.server가 켜져 있어야 해요 · smoke와 같은 환경)
"""
import asyncio, json, os, re, subprocess, sys
from playwright.async_api import async_playwright

URL = os.environ.get('SMOKE_URL', 'http://localhost:8790/')
fails = []


def bad(msg):
    print('❌', msg)
    fails.append(msg)


def server_consts():
    env = dict(os.environ, DUMP_CONSTS='1', PORT='8799')
    out = subprocess.run(['node', 'server.js'], env=env, capture_output=True, text=True, timeout=60).stdout
    line = next(l for l in out.splitlines() if l.startswith('@@'))
    return json.loads(line[2:])


CLIENT = """(()=>{const o={};o.SELL=[SELL_X,SELL_MX];o.G3=FISH.map(f=>!f?0:NEED[f.myth?4:Math.min(4,f.rar|0)][2]).join(',');o.HON_G3=HON_G3.map(h=>[h[0],h[1]]);o.SKY_R={};SKY.forEach(e=>o.SKY_R[e.id]=e.k==='s'?[e.rar,'s',e.cond]:[e.rar,e.k]);{const E=EAST.R.map(()=>new Set());for(let y=0;y<W.T.length;y++)for(let x=OLDW;x<W.T[0].length;x++)if(W.T[y][x]==='w'){const r=ezReg(x),z=W.Z[y][x];if(r>=0&&z)E[r].add(z)}o.EZ_ZONES=E.map(e=>[...e].sort((a,b)=>a-b))}o.PLACE=FISH.map(f=>f?(f.ult?8:f.zone):0);o.RTC=FISH.map(f=>!f?'':f.myth?'m':f.boss?'':f.rar>=4?'l':f.rar===3?'h':'').join(',');
 o.gates={};ZONES.forEach(z=>{if(z.gate>0)o.gates[z.id]=z.gate});o.gates[6]=ISLE_FARE;o.EZ_G=EZ_G;o.BUN=BUN.map(b=>[b[0],b[3]]);o.KEEP_FAV=KEEP_FAV;o.KP_LV=KP_LV;o.RF=[RD_MAX,RF_EZ];o.EZ_SD=EZ_SD;
 o.GATE_SD=GATE_SD;o.ZONE_PRICE=ZONE_PRICE;o.MYTH_PRICE=MYTH_PRICE;o.ULT_PRICE=ULT_PRICE;o.ULT_G=ULT_G;o.GDN_R=GDN_R;o.SEA2_R=SEA2_R;o.FARM_C=FARM_C;o.VFK={w:CF_K.w,m:CF_K.m,v:CF_K.v};o.FISH_N=FISH.length;o.HF_T=HFIELDS.map(f=>f.t);
 o.BAIT_SHOP=Object.fromEntries(BAIT_SHOP);o.PETS=PETS.map(p=>p.id);o.ITEMS=Object.keys(ITEMS);o.SKY_PRICE=SKY_PRICE;
 o.CP_RW=CP_RW.map(r=>r[0]);o.CEL_FISH=CEL_FISH.map(f=>f[0]);
 o.ZRW=ZRW;o.SPEC=SPEC.map(q=>[q[0],q[2],q[3],q[4],q[5]].join('|'));o.RIDES=RIDES.map(q=>[q[0],q[3]]);o.RIDE_RATE=RIDE_RATE;o.RIDE_SKY=RIDE_SKY;o.RACE_G=RACE_G;o.DYE_T=DYE_T;o.CG_POOL=SEAT2.map(q=>['sk_'+q[0],q[2]]);o.CG_W=CG_W;o.CG_PRICE=CG_PRICE;o.GB_POOL=GBOAT.map(q=>['gb_'+q[0],q[2]]);o.PG_POOL=PGEAR.map(q=>['pg_'+q[0],q[2]]);o.XT_ORN=XT_ORN.map(q=>[q[0],q[2]]);o.XC=XC.map(q=>[q[0],q[2]]);o.XC_DAY=XCS.tdm;o.XT_MAX=XT_MAX;o.CG_BOXP=Object.fromEntries(Object.entries(CG_BOX).map(([k,v])=>[k,v.price]));o.HAIR_N=HAIRS.length;o.HS_N=HSTYLES.length;o.RIDE_PRICE=RIDE_PRICE;o.STAMP_TK=STAMP_TK;o.STAMP_MYTH=STAMP_MYTH;o.ENH_S=ENH.S;o.ENH_GOLD=ENH.P.map((q,i)=>ENH_GOLD(i));o.ENH_P=ENH.P;o.ENH_DAILY=ENH.DAILY;o.ENH_FISH=[ENH.FISH_CAP,ENH.FISH_PER];
 o.COS=COS.filter(c=>c&&c.id).map(c=>[c.id,c.k]);o.COS_PRICE=cosPriceMap();o.FPOOL=fishPoolMap();o.HST=hsTileMap();o.PAGES=pageMap();o.FLEN=fishLenMap();o.DROPS=dropMap();
 return o})()"""

# 화면 치장 종류 → 서버 LOOK_IDS 칸
KMAP = {'hat': 'hat', 'outfit': 'o', 'face': 'fa', 'back': 'bk', 'rod': 'rod', 'bob': 'bob', 'title': 'ti'}


def same(name, a, b):
    if a != b:
        bad('%s 다름 · 화면 %s · 서버 %s' % (name, json.dumps(a, ensure_ascii=False)[:160], json.dumps(b, ensure_ascii=False)[:160]))


COMMENT_CODE = re.compile(r'(\b(const|let|if|return|for)\b[^가-힣]{0,40}[;{(]|[A-Za-z_]\w*\.\w+\s*=\s*[^=]|[A-Za-z_]\w*\([^)]*\);)')


def comment_swallow():
    """한 줄 끝 // 주석 뒤에 코드가 붙어 통째로 주석이 된 줄 (지금까지 4번 사고) · 줄 중간 주석은 /* */로"""
    for fn in ['server.js', 'index.html']:
        for i, l in enumerate(open(fn, encoding='utf-8'), 1):
            m = re.search(r'(?<![:\'"\\])//([^\'"`]*)$', l)
            if m and COMMENT_CODE.search(m.group(1)) and 'http' not in l:
                bad('%s:%d // 주석 뒤에 코드가 묻혔어요 · %s' % (fn, i, m.group(1).strip()[:100]))


async def main():
    comment_swallow()
    S = server_consts()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        pg = await b.new_page()
        await pg.goto(URL)
        await pg.wait_for_timeout(2500)
        C = await pg.evaluate(CLIENT)
        await b.close()
    same('문 값 (ZONES gate ↔ GATE_PRICE)', C['gates'], S['GATE_PRICE'])
    same('문 도감 조건 GATE_SD', C['GATE_SD'], S['GATE_SD'])
    for k in ['ZONE_PRICE', 'MYTH_PRICE', 'ULT_PRICE', 'ULT_G', 'GDN_R', 'SEA2_R', 'FARM_C', 'VFK']:
        same(k, C[k], S[k])
    same('입질 표 등급 (fish rar ↔ server rtCls)', C['RTC'], S['RTC'])
    same('★3 금테 마릿수 (NEED ↔ server g3Need)', C['G3'], S['G3'])
    same('금테 칭호 (HON_G3)', C['HON_G3'], S['HON_G3'])
    same('동쪽 지역마다 물 낚시터 EZ_ZONES', C['EZ_ZONES'], S['EZ_ZONES'])
    same('하늘 손님 표 SKY_R', C['SKY_R'], S['SKY_R'])
    same('파는 값 배율 SELL_X', C['SELL'], S['SELL'])
    same('물고기 낚시터 (f.zone ↔ server placeOf)', C['PLACE'], S['PLACE'])
    same('물고기 수 FISH.length ↔ FISH_MAX', C['FISH_N'], S['FISH_MAX'])
    same('사냥터 깊이 HFIELDS.t ↔ HF_T', C['HF_T'], S['HF_T'])
    same('미끼 값 BAIT_SHOP', C['BAIT_SHOP'], S['BAIT_SHOP'])
    same('마을 동물 PETS ↔ PET_IDS', sorted(C['PETS']), sorted(S['PET_IDS']))
    miss = [i for i in C['ITEMS'] if i not in S['ITEM_IDS']]
    if miss:
        bad('서버 ITEM_IDS에 없는 아이템 (팔거나 저장하면 사라져요): ' + ', '.join(miss[:20]))
    same('하늘 물고기 값 SKY_PRICE ↔ SKY_GOLD', C['SKY_PRICE'], S['SKY_GOLD'])
    same('반려동물 레벨 선물 CP_RW ↔ CP_RWS', C['CP_RW'], S['CP_RWS'])
    same('구름 물고기 CEL_FISH', C['CEL_FISH'], S['CEL_FISH'])
    same('낚시터 첫 손님 선물 ZRW', C['ZRW'], S['ZRW'])
    same('동쪽 물가 값 EZ_G', C['EZ_G'], S['EZ_G'])
    same('낚싯대 내구도 · 수리 RD_MAX · RF_EZ', C['RF'], S['RF'])
    same('마을 꾸러미 BUN', C['BUN'], S['BUN'])
    same('가게 주인 좋아하는 물고기 KEEP_FAV', C['KEEP_FAV'], S['KEEP_FAV'])
    same('주인 정 단계 KP_LV', C['KP_LV'], S['KP_LV'])
    same('깊은 호수 도감 조건 EZ_SD', C['EZ_SD'], S['EZ_SD'])
    for k in ['RIDES', 'RIDE_RATE', 'RIDE_PRICE', 'RIDE_SKY', 'DYE_T', 'HAIR_N', 'HS_N', 'CG_POOL', 'CG_W', 'CG_PRICE', 'GB_POOL', 'PG_POOL', 'CG_BOXP', 'XT_ORN', 'XT_MAX', 'XC', 'XC_DAY', 'SPEC', 'RACE_G']:
        same('탈것 ' + k, C[k], S[k])
    same('도장 강화권 STAMP_TK', C['STAMP_TK'], S['STAMP_TK'])
    same('도장 강화권 STAMP_MYTH', C['STAMP_MYTH'], S['STAMP_MYTH'])
    for k in ['ENH_S', 'ENH_P', 'ENH_DAILY', 'ENH_FISH', 'ENH_GOLD']:
        same('강화 ' + k, C[k], S[k])
    same('치장 값 표 (화면 COS ↔ cos_price.json · python3 tests/tables.py --write)', C['COS_PRICE'], S['COS_PRICE'])
    same('물고기 표 (화면 POOL ↔ fish_pool.json · python3 tests/tables.py --write)', C['FPOOL'], S['FPOOL'])
    same('도감 쪽 (화면 PAGE_IDS ↔ pages.json · python3 tests/tables.py --write)', C['PAGES'], S['PAGES'])
    same('물결 보물 (화면 TD_ALL ↔ drops.json · python3 tests/tables.py --write)', C['DROPS'], S['DROPS'])
    same('물고기 길이 (화면 f.len ↔ fish_len.json · python3 tests/tables.py --write)', {str(k): v for k, v in C['FLEN'].items()}, {str(k): v for k, v in S['FLEN'].items()})
    same('물빛 포인트 자리 (화면 지도 ↔ hs_tiles.json · python3 tests/tables.py --write)', C['HST'], S['HST'])
    L = S['LOOK_IDS']
    lm = {}
    for cid, k in C['COS']:
        sk = KMAP.get(k)
        if sk and cid not in L.get(sk, []):
            lm.setdefault(k, []).append(cid)
    for k, ids in lm.items():
        bad('서버 LOOK_IDS.%s에 없는 치장 (입으면 서버가 벗겨요): %s' % (KMAP[k], ', '.join(ids[:15]) + (' …' if len(ids) > 15 else '')))
    print('✅ 짝 맞추기 끝' if not fails else '\n짝 안 맞음 %d 개' % len(fails))
    sys.exit(1 if fails else 0)

asyncio.run(main())
