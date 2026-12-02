"""🌾 농사 시간 계산 (2026-12-02): 하루 몇 번 들르면 농장 Lv이 언제 오르는지 · FARM_C · farmNeed · 경험치(C[3]/2)를 바꾸면 여기도 같이 고치고 돌려 봐요
python3 tests/farm_math.py
"""
C={'radish':['무',20,120,5,1],'potato':['감자',60,400,15,1],'rice':['벼',150,1000,30,2],'carrot':['당근',400,2600,60,3],'corn':['옥수수',900,5600,120,4],'straw':['딸기',2000,11000,180,5],
 'pump':['호박',5000,26000,360,7],'melon':['수박',12000,62000,600,9],'sunf':['해바라기',30000,150000,900,11],'apple':['사과나무',100000,40000,240,13,720],'peach':['복숭아나무',300000,110000,360,16,1080],
 'grape':['포도나무',1000000,240000,360,19,1440],'tea':['찻잎',200000,900000,600,22],'gins':['인삼',1000000,4600000,1440,26],'lotus':['연꽃',2000000,6800000,1440,30],'smelon':['별빛 수박',4000000,11000000,1440,35],'mpeach':['달빛 복숭아나무',30000000,2200000,360,40,2880]}
import math
need=lambda L:round(60*L**1.8)
slotc=lambda n:round(1000*2**(n-3))
def sim(checks_per_day,days=400,active_hours=16):
    gold=60;lv=1;xp=0;n=3;beds=[None]*16;t=0.0;log={};gin=0
    gap=active_hours/(checks_per_day-1)*60 if checks_per_day>1 else 1440
    sched=[]  # minutes of day
    for d in range(days):
        for k in range(checks_per_day): sched.append(d*1440+8*60+k*gap)
    for i,now in enumerate(sched):
        nxt=sched[i+1] if i+1<len(sched) else now+1440
        # harvest
        for j in range(n):
            b=beds[j]
            if not b: continue
            c=C[b['c']]
            if len(c)>5:
                first=b['t']+c[5]
                if now>=first:
                    f=min(3,1+int((now-first)//c[3])) if b.get('last') is None else min(3,int((now-b['last'])//c[3]))
                    if f>0: gold+=f*c[2]*1.0;xp+=f*math.ceil(c[3]/2);b['last']=now
            elif now>=b['t']+c[3]:
                gold+=c[2]*1.16;xp+=math.ceil(c[3]/2);beds[j]=None   # 황금 4% ×5 → 평균 ×1.16
        while xp>=need(lv) and lv<99: xp-=need(lv);lv+=1;log.setdefault(lv,now/1440)
        # buy slots if cheap relative (keep seeds money)
        while n<16 and gold>slotc(n)*2: gold-=slotc(n);n+=1
        # plant best crop per empty bed: profit per real minute until next harvest opportunity
        for j in range(n):
            if beds[j]: continue
            best=None
            for k,c in C.items():
                if c[4]>lv or gold<c[1]: continue
                if len(c)>5:
                    if any(b and b['c']==k for b in beds): pass
                    val=(c[2]*24*60/c[3]-c[1]/30)  # rough per day
                else:
                    cycles=1; wait=max(c[3],nxt-now) if c[3]<=nxt-now else c[3]
                    val=(c[2]*1.16-c[1])/max(wait, nxt-now)*1440
                if best is None or val>best[0]: best=(val,k)
            if best: c=C[best[1]];gold-=c[1];beds[j]={'c':best[1],'t':now}
    return log,gold
for cpd in (3,6):
    log,g=sim(cpd)
    print('하루 %d번 들르면:'%cpd, ' · '.join('Lv%d %.0f일'%(L,log[L]) for L in (5,10,15,20,25,30,35,40) if L in log))
# 2026-12-02 들녘 통째로: 자리가 늘어도 하루 경험치는 「오늘 들녘 기운」 farmBud(L)분/2 까지 · 날마다 기운을 다 채우는 사람(가장 빠른 사람)
bud=lambda L:8000+800*L
lv,xp,d=1,0,0
fast={}
while lv<40:
    d+=1;xp+=bud(lv)//2
    while xp>=need(lv) and lv<99: xp-=need(lv);lv+=1;fast.setdefault(lv,d)
print('기운을 날마다 다 채우면 (가장 빠름):',' · '.join('Lv%d %d일'%(L,fast[L]) for L in (10,20,30,40) if L in fast))
