# 물결마을 낚시터 — Claude 작업 안내서

새 대화에서 「물결마을 ○○ 바꿔줘」라고 하면 이 저장소(warmjd/mulgyeol-fishing) 이야기예요. 이 파일을 먼저 읽고 바로 일해요.

## 구성
- `index.html` — 게임 전부 (캔버스 픽셀 월드, 약 1.2만 줄 한 파일). `server.js` — Node(express + ws) 서버, Supabase에 저장 (Render 배포).
- main에 바로 커밋 · 푸시해요. 커밋 끝에 세션이 알려 주는 Co-Authored-By · Claude-Session 줄을 붙여요.
- **🤖 자동 점검 (2026-11-30)**: `tests/smoke.py` (혼자 모드 열기 · 새 이웃 봇 낚시 · 강화 · 시냇가 문 · 숨은 꿈의 문 찾기 · 메뉴 31개 · 저장 거절 0) · GitHub에 올리면 `.github/workflows/check.yml`이 저절로 돌려요 (실패하면 Actions에 빨간 X · 메일). 로컬: 서버 `INVITE_OFF=1 PORT=8790` + `python3 -m http.server 8811` 켜고 `CHROME=/usr/bin/google-chrome python3 tests/smoke.py`. **푸시 전에 꼭 돌려요.** 새 기능을 만들면 smoke.py에 한 줄씩 점검을 더해요.
- **🧪 짝 맞추기 (2026-11-30)**: `tests/consistency.py` — 화면과 서버에 따로 적힌 값(문 값 · GATE_SD · 물고기 값 · 미끼 · 동물 · ITEM_IDS · LOOK_IDS · 하늘 값 · 구름 물고기 · 반려 선물)을 서버 `DUMP_CONSTS=1`과 페이지에서 꺼내 비교 + `//` 주석 뒤에 묻힌 코드 찾기 (Actions에서도 돌아요). 두 곳에 같은 표를 새로 만들면 여기에 한 줄 더해요. smoke는 메뉴를 열 때마다 같은 id 두 개도 봐요.
- 확인: `<script>`만 뽑아 `node --check`, `node --check server.js`. 화면은 `python3 -m http.server`로 열고 hostname을 `0.0.0.0`으로 접속하면 오프라인 모드(서버 없이)로 Playwright 스크린샷 가능 (localhost면 온라인 모드라 서버 필요).

## 꼭 지킬 약속 (사용자 규칙)
- 「텍스트로만」, 「기획만」, 「일단 보류」라고 하면 **구현하지 말고** 글(또는 이미지)로만 답해요.
- 저장소가 공개라서 **저작권 있는 그림 · 캐릭터 금지**, 직접 그린 픽셀 아트만.
- 운영자는 **조돌맹**만. 비밀 키(SUPABASE_SECRET_KEY · service_role)는 절대 묻거나 받지 않아요. 데이터 내보내기에 code_hash 빼기.
- 가짜 · 미끼 정보 금지. 아이템 압수 금지. 운영자 선물은 받는 사람에게 티 안 나게.
- **잠수함 패치**(사용자가 말하면): 업데이트 소식(UPD_LOG)에 안 쓰고, 커밋 메시지도 평범하게.
- 📰 **업데이트 소식은 없앴어요 (2026-12-02 저녁 조돌맹 「필요 없어」)**: 메뉴 타일 · 빨간 점 없음 · UPD_LOG 코드는 남겼지만 더 쓰지 않아요 (보이는 곳이 없어요). 바뀐 걸 꼭 알려야 하면 소식함 · 마을 알림으로 짧게.
- 화면 글자는 `cx.fillText`로 그려도 또렷한 글자 층(tcv)에 다시 써져요. 문자열 안에 줄바꿈(\n)을 넣으면 스크립트 전체가 멈추니 수정마다 `node --check`.
- 노가다 · 귀찮은 일 만들지 않기. **손으로 낚는 게 자동 낚시보다 훨씬 유리**하게.
- **손맛 도감**(직접 낚은 종)이 핵심 콘텐츠. 손맛 왕(마을 주인)은 2026-12-02부터 **이번 주** 손으로 처음 만난 종 1등 (월요일 새로).
- 귀엽고 아기자기한 모바일 게임 퀄리티. UI는 화면을 가리지 않게.
- **📖 게임 안내서**: 2026-12-01 메뉴에서 없앴어요 (조돌맹 「복잡해서 없는 게 나아요」 · 코드 gbHtml은 남김 · 더 고칠 필요 없음). 예전 규칙: 보이는 기능을 새로 만들거나 바꾸면 안내서의 해당 탭도 같이 고쳐요 (이스터에그 · 잠수함 패치 · 유저가 직접 알아내야 하는 건 쓰지 않아요). 숫자 · 이름은 가능하면 게임 값(ENH · BAIT_SHOP · JOBS · CHAMP 등)을 그대로 써요.
- 사용자는 「알아서」 진행하는 걸 좋아해요. **질문하지 말고, 우려되는 부분은 내 판단대로 고쳐서 진행** (2026-11-29 조돌맹). 끝나면 한국어로 무엇을 했고 무엇이 남았는지 짧게.

## 🌅 새 출발 (`LAUNCH.md`가 계획표 · 날마다 진행 기록 추가)
- **화면 글에 「정식 런칭」 · 「정식 오픈」 말을 쓰지 않아요 · 「🌅 새 출발」** (2026-11-30 조돌맹). **날짜를 미리 정하거나 알리지 않아요** · 조돌맹이 운영자 시험 탭 「🌅 지금 새 출발」(두 번 확인)을 누르는 순간 시작 (op 'launch' at: 지금 → V.lnAt · openV() 3→4 · seasonGo). 제목 화면 · 접속 배너 날짜 안내 없음 (LAUNCH 0).
- seasonReset(s, key)는 V.tsl 지명자에게 t_tester 남김. 새 출발 뒤엔 새 기능 말고 버그만.
- 💤 .github/workflows/keepalive.yml: 저장소 변수 SITE_URL이 있으면 10분마다 /version 두드려 Render를 깨워 둬요.

## 이야기 (보이는 글엔 종교 · 성경 느낌 없이)
- 📜 **이야기 뼈대는 `STORY.md`** (2026-12-02 다시 씀 · 「물결 할아버지의 낚시 일지」 12쪽 · 나그네 = 할아버지의 친구(반전 없음) · 쪽 사이 기다림 없음 · 정원지기 · 열매 없음). 코드: KN · knS/knN/knReady · storyTalk · storyEnd(정원 샘 앞 1.5초마다 확인 → 할아버지 편지) · nagnePlace NG(쪽마다 다음 물가 앞) · lampDraw는 안 그려요 · server 'story_end'(V.wend 소식) · 운영자 시험 탭 빛 ±1/엔딩(= 쪽). 온 세상의 반지는 WR_OFF로 숨김. 무너진 가게는 다시 짓지 않아요(버릴 건물). 새 장소 · 대사 · 기능은 여기에 맞추기.
- 🚫 **성경을 떠올리게 하는 숫자 · 장면 · 말은 은근하게라도 쓰지 않아요** (2026-11-30 조돌맹 · 153 · 빵과 물고기 · 정체를 알아보는 장면 등). 이야기 자체로 자연스럽게.
- 🌳 정원 연못(zone 22)은 엔딩(S.wend · 온 세상의 반지 완성) 전까지 낚시 안 돼요 (startCast) · FLAG_ZN에서 22 뺌.
- 물결 정원: 2026-12-02부터 정원지기 · 금빛 열매 · 함께 걷기 · 정원 일기 없음 (edTick은 정원 문만 열고 return · edAct null · edDraw return · 행운 보너스 없음 · 내 정보 정원 일기 버튼 숨김). 정원 문은 늘 열려요. 네 줄기 강은 낚시 금지.
- 직접적인 종교 단어는 쓰지 않아요.
- 🌳 정원 연못 (2026-11-17, 조돌맹 요청): 언덕 아래 길 옆 작은 연못(zone 22)만 낚시 돼요 · 네 줄기 강 · 샘은 그대로 금지. 물고기 20종 GDN (859~878 · client GDN_RAW · server GDN_R · FISH_MAX 879). 새 물고기 묶음은 항상 맨 끝(GDN 뒤)에 붙여요 (id가 밀리면 모두의 도감이 깨져요).

## 서버가 믿는 값
- 강화(enh) · 칩(eb) · 사냥(hunt) · 운세(fort) · 주간 기록(wh) 등은 서버 것만 믿어요. 새 서버 전용 필드를 만들면 `server.js`의 save 처리에서 **보존 목록(`for (const k of [...]) m.data[k] = me.save[k]`)에 꼭 추가**해요 (안 하면 화면 저장 때 지워져요).
- 새 아이템 id는 client `ITEMS` + server `ITEM_IDS`(+ITEM_NAME/MAKER) 둘 다. 새 치장은 server `LOOK_IDS`에도.
- 데이터 절약: 저장은 queueSave(45초 모아서), 같은 내용이면 안 써요.
- **Render 무료 · 한 달 5GB** (넘으면 멈추거나 초과 요금). 첫 화면은 br/gzip 압축 + ETag 304 (`pageBuf`), 웹소켓은 perMessageDeflate. 새 실시간 기능은 데이터 양을 먼저 계산하고 시간 제한 · 변화만 보내기.

## 지금까지 만든 큰 것들 (2026-11-16 기준)
- 실제 시간 하늘: 서울 해돋이 · 해넘이(sunCalc), 진짜 달 모양(moonAge), 맵 **북쪽 끝 = 지평선**(산 · 구름 · 별 · 은하수 · 보름달 토끼), 물에 비친 구름 · 달빛. 북쪽 끝에선 카메라가 올라가고 위쪽 알림 · 미니맵을 숨겨요(body.skyview).
- ☁️ **하늘낚시**: 북쪽 끝에서 하늘로 던지기 · 「별 잡기」 미니게임 · 하늘 도감 59종(물고기 42 · 계절 별자리 12 · 특별 5) · 별똥별 소원 · 전용 음악(skyn/skyd). 오래 즐기도록 전설 ~1/500, 신화 ~1/3000.
- 강화 +30까지, +20부터 💠 꿈의 정수 필요. 레이드 2.0(보스 5 · 공유 패턴 · 합동 공격 · 일으키기).
- 👑 손맛 왕의 마을: 가게 세금 0~5% · 공지 · 손맛 축제 · 벤치/벌집 배치 · 부탁 허락.
- 💍 반지 공방(공방 장인만) · 엔딩 「온 세상의 반지」 24조각 — 아직 없는 곳: 산 3조각(mt1~3), 깊은 바다(deep), 마지막 조각(last). 우주(별바다) 3조각은 하늘낚시로 열림.
- 직업 7개: 물결 낚시꾼 · 도감 박사 · 공방 장인 · 동물 친구(펫 성장 1.5배) · 떠돌이 상인 · 별빛 예언자(운세 대길~대흉) · 꿈 사냥꾼.
- 미끼: 장인 미끼는 덧미끼로 상점 미끼와 함께. 🧭 길잡이 미끼는 **운영자 전용**.
- 경제: 주간 경매(골드 소각) · 성실 보상(주간 손맛 마릿수) · 칩→꿈의 정수.

## 2026-11-17 추가된 것
- 🍃 손맛 모드(도감에 없는 물고기만 · 5분~2시간 · 서버 slow_cast/slow_got 보상) · 🕳️ 꿈의 심연 1~3(HFIELDS 11~13, 도감 없으면 100배) · 혼자 레이드(RAID_MIN 1) · 하루 사냥 보상(Lv40부터) · 용사 1위 통행세 3% · 은비 주간 숫자(ebn) · 은비땅 주인 몫 20%(EB_OWNER) · 반짝 축제(shf) · +25 꽃배 부르기 · 친구 낚시 단계(pos.f) · 새 낚싯대 7 · 찌 6

## 2026-11-17 ☁️ 구름 위 나라
- **구름 위 나라는 조돌맹과 Claude만 아는 비밀 작업**이에요 (아직 Lv99 유저가 없음 · 최고 84). 구름 위 바뀐 것은 UPD_LOG에 안 써요 (잠수함). 마을에 보이는 이야기(🌪️ 하늘이 갈라진 밤)만 써요.
- 🌪️ 하늘이 갈라진 밤: 내 정원 = 바닷가 **부서진 꽃배** (SHIP_N 1 · shipO [155,36] · 입구 위쪽 SHIP_EXIT [5,0] · wreckYard) · 생활 거리 가게 6곳 모두 무너짐 (RUINS · ruinsDraw · 바다에 떠다니는 조각 · ALOF 간판은 alofSignDraw로 앞바다를 둥둥). 구름과자 라운지만 그대로.
- 다음 계획 (조돌맹과 정함): ① 구름 위를 마을과 같은 타일 엔진으로 크게 다시 짓기 → 낚시는 원래 낚시 그대로 (전용 낚시 화면 없애기) · 물 위 걷기(+25)는 구름 위에선 안 됨 ② 구름 위는 빛/그림자 전용 장비 칸 · 드랍으로만 얻기 (상점 장비 판매는 없앰) ③ 나그네 이야기 장마다 새 땅: 💎 크리스탈 골짜기 → ❄️ 얼음 성 → 🌌 별바다 → 마지막 조각.
- 🌟 별빛 광장 (예전 정원 마당 · SHIP_N 0) · 🕯️ 나그네(NPCS 'nagne') 부탁 3장 → 빛/그림자 (server `al`, 7일에 한 번 바꾸기) · 조건: 용사 Lv70(AL_LV) + 심연 1 정화 (2026-11-17에 낮췄어요) · 운영자는 광장 구름 문으로 미리보기.
- 하늘낚시 20초 뒤 「틈」(riftBtn) → 처음 한 번 어둠의 길 → 구름 항구. 별도 장면 `CEL` (celUpdate/celRender, 1100×800, 섬 CISL · 다리 CBR · 구름 배 CFERRY).
- 하루 구름 숨결 90분 (server `cel`, cel_t 1분마다) · 구름 낚시 30종 (server `celd`, cel_fish 7초 제한) · 필드 2곳(새벽빛 들판 l · 그림자 숲 d): 몬스터 위치는 씨앗+시간으로 모든 화면이 같이 계산 (cfPos), 서버는 체력 · 쓰러뜨림 · 다시 나타남만 (cf_*). 데이터 아끼려고 위치는 안 보내요.
- 구름 위에 있는 사람은 pos.m에 +4 → 마을 화면에선 안 보이고, 구름 위에서만 보여요.
- ⛰️ 가장 높은 곳: 주간 저울(V.pk · 빛 l = 새벽빛 들판 처치, 그림자 d = 그림자 숲 처치, 각 150) 다 차면 열림 → 「새벽과 밤의 수호자」(PK_HP 250만 · 20초마다 모습 바뀜 · 반대 길 ×1.5 · 빛구슬 무늬는 시간 씨앗으로 화면마다 계산). server pkOf/pk_join/pk_hit · 운영자 pk_set(open/reset).
- 💧 구름 방울(server `celc`, 보존 목록에 있음) · ☁️ 구름 상점(cel_buy: gear 300 · breath 60 하루 1번 · es 40 · tk 25) · 구름 장비 it.cs='l'|'d' (낀 개수마다 구름 위 피해 +4%, 받는 피해 -4%, server csN).
- 운영자 도구: 🧪 시험 · 👥 유저 · 🎁 선물 · 📣 마을 탭. 시험 탭에서 어디든 순간 이동 · 구름 위 섬 · 사냥터 잠금 없이 · 나그네 단계 · 숨결 채우기 · 용사 레벨 · 나에게 골드/강화권/정수/칩/구름 방울 · 가장 높은 곳 문 열기/초기화.

## ☁️ 구름 위 나라 2.0 (짓는 중 · 운영자 미리보기만)
- 마을과 같은 타일 세상: MH 230 · 마을은 VMH 130줄 그대로 (genWorld 마을 반복문 · 나무 RNG는 VMH로 · 바꾸면 마을 나무 자리가 바뀌어요) · 130줄(RY0)부터 구름 위 (realmBuild: 섬 RISL · 다리 RBR · 호수 RLAKE zone 40~43 · 꾸밈 RDECO).
- 그리기: realmSky(하늘) · realmGround(512px 조각 캐시 RCH) · realmShore · realmDraws(RD 꾸밈) · 땅 타일 C(땅) Q(길) q(다리) v(빈 하늘, SOL).
- 낚시는 마을 낚시 그대로: zone 40~43이면 startNibble에서 celPick (구름 물고기 id 음수) → finishCatch 앞에서 celCatchDone → 서버 cel_fish. 자동 낚시 안 됨 · 꽃배(+25) 안 됨.
- 들어가기: 운영자 시험 탭 「새 구름 위 나라」 → realmGo (서버 cel_in · 숨결 cel_t) · 나가기 구름 나루 포털. 예전 CEL 장면(필드 · 수호자)은 아직 그대로 · 옮기는 중.
- 필드(새벽빛 들판 · 그림자 숲) · 수호자도 새 세상에서: realmFieldTick (CEL.x/y를 P에 맞춰 예전 celFieldUpdate · celAttack · pk* 그대로) · cfPos는 inRealm이면 RISL 좌표 · PKB는 새 정상. 하늘 틈 → (처음이면 어둠의 길) → celArrive → realmArrive. 예전 CEL 장면은 어둠의 길만 써요.

## 2026-11-17 ❄️ 머물던 자리
- 접속을 끊으면 그 자리에 얼음 동상 (server V.ice · iceSet/iceOff/icePub · 3일 ICE_MS) · client ICE · drawIce (녹는 단계) · 끄기 설정은 안 만들어요 (친한 친구들 게임).
- ⚠️ server pos 처리에서 `me.here = true; me.dirty = true;`가 주석 뒤에 붙어 11-16부터 친구 위치가 안 갔어요 → 고침. 한 줄 끝에 주석을 붙일 때 뒤에 코드가 있는지 꼭 확인.

- 🎣 낚시 자리의 흔적: 같은 자리 5마리부터 의자 · 미끼통 (k 's'), 전설 이상 · giant · 반짝은 물고기 팻말 (k 'b') · 하루 (server V.trc · trcCatch는 'hold'에서) · client TRC · drawTrc.
- ⚠️ 반짝 물고기 팔기(sh_sell)도 주석에 묻혀 11/16 밤부터 골드 없이 물고기만 빠졌어요 → 고침.

## 앞으로 하고 싶다고 한 것
- 산 맵 · 우주(별바다) 맵 → 반지 남은 조각 채우기. 눈 오는 겨울. 비눗방울 잠자리채가 앞모습에서 잘 안 보이는 것 손보기.

## ☁️ 구름 위 나라 2.0 (이어서 · 2026-11-17)
- MH 330 · 하늘 틈 → (처음이면 어둠의 길) → 새 세상(realmArrive). 예전 CEL 장면은 어둠의 길만 써요.
- 구름 위 장비: 구름 위에선 `ceq`+칸(구름 위 전용 칸)만 힘을 내요 (client EQK · server rpgSum(h,lv,true) · hunt_eq c:1 · 구름 장비 it.cs만). 처음 들어가면 나그네가 무기 · 갑옷 · 모자 (h.cst) · 필드 드랍은 모두 구름 장비 (celGear). 구름 상점은 장비를 안 팔아요.
- 📖 나그네 4~7장 (server al.sg · al.gd=수호자 보상 받은 사람): sg1 💎 크리스탈 골짜기(zone44 'x') → 3종 → sg2 ❄️ 얼음 성(zone45 'i') → 3종 → sg3 🌌 별바다(zone46 's') → 「별바다의 마지막 조각」(celd 47) → sg4 🕊️ 끝. 땅 RLAND · lgate 잠금(realmLandOpen). 구름 물고기 48종 (30~47 이야기 땅 · client · server CEL_FISH 같은 순서). 반지 조각 mt1(sg2) · mt2(sg3) · mt3(수호자) · last(sg4).
- 이야기 땅 몬스터: 필드 x · i · s (server CF_KINDS · cf_join은 sg 확인) · client rMonDraw (땅마다 5종 그림).
- 🏰 얼음 성 안: 섬 icein (다리 없음 · 성 문 icast ↔ idoor) · 잠든 얼음 왕(ithr · sg3부터 깨어나요).
- 운영자 시험 탭: 섬마다 바로 가기(rSafe로 빈자리) · 이야기 단계 버튼(al_set g0~g4).

## 2026-11-17 마을
- 🤢 잊힌 통발: trapRot/trapRotDraw (t0부터 2~15일 천천히) · **글 설명은 통발을 열었을 때만** (이름표엔 안 써요). ALOF 간판도 글자 이름표 없이 그림만.
- ⚠️ 주석 사고 3번째: 사냥 처치 보상 `const got = []`가 주석에 묻혀 11/16 밤부터 사냥 보상이 안 들어갔어요 → 고침. **줄 중간 주석은 /* */로.**
- 🚩 낚시터 깃발 (2026-11-17): server V.flag {w, z:{zone:{key:{n,c}}}, o:{zone:{k,n}}} · 'hold'에 fc:1(손으로 낚은 것만) → flagCatch(placeOf 낚시터) · 주인 바뀔 때만 'flag' · 월요일 새로 · 지난주 깃발마다 강화권 3 · 500만 (V.fpend → flagPay) · 'flag_get' → 'flagc' 1~3등. client FLAGS · flagPos(낚시터 물가 자동) · drawFlags · flagNear · flagSheet.
- 🎨 깃발 치장 (2026-11-17): COS k 'sflag' 24종 (sf_* · client SFLAG [모양 pen/swal/ban/sock, 색, 무늬] · drawSFlag) · 끼면 S.sflag + 'sflag' 메시지 → server SFLAGS · ownsCos 확인 · s.sflag · 내 깃발 F.o[z].sf 바꾸고 'flags'(o, f) 다시 보냄.
- ⚔️ 구름 위 사냥 손맛 (2026-11-17 · 잠수함): RC 모듈 (rcTick · rcScreen · rcHitFx · rcKill · rcDash) · 3단 베기(3번째 ×1.4, 넉백 · 돌진) · 히트스톱 RC.stop · 하얀 번쩍(lighter로 한 번 더 그리기) · 몬스터 공격 예고 mo.wind(빨간 원 + !) → 💨 구르기(#rDash, Shift/C) 무적 RC.iv · 수호자 빛구슬도 구르기로 피함 · 서버 cf_hit/pk_hit 240ms · cap ×1.45.
- 구름 위 선명하게: RPAL 진하게 · 섬 가장자리 테두리 · 구름 위에선 마을 날씨 안 그림 · 하루 색조 65% 약하게.
- 치장 상점: 카드 눌러 입어 볼 땐 renderBoutique.po=1 → 미리보기만 바꿔요. 🚩 깃발 미리보기 sfPrevStart (#sfprev).
- ❄️ 음비의 겨울옷 o_umbi (drawOutfit · server LOOK_IDS.o).
- ⚠️ 하늘낚시 골드를 화면이 더해서 저장 거절('판 것보다 골드가 많이 늘었어요') → sync로 하늘 도감까지 되돌아갔어요 (11-16~17) → 고침: server 'sky_got' (SKY_GOLD · s.skyd/skyn · rev+1 · dgold). skyd/skyn은 서버에 있으면 서버 것 유지. **화면에서 골드를 직접 더하는 새 기능은 만들지 말기 (서버가 주기).**
- 🎲 은비칩: 원하는 수 입력 · eb_buy all:1 (가진 골드 모두).
- 💠 꿈의 정수: 가질 수 있는 수 ES_MAX 1e9 · 칩→정수 한 주 10개 제한 없앰 (ess_chip n · all).
- 🐾 반려동물 기분 (2026-11-18 · 업데이트 소식에 안 씀): S.cp.md 0~100 · 켜 둔 4분마다 -1 · 0이면 경험치 없음 · 80 이상 1.5배 · 쓰다듬기 +25 (20분) · 간식 하루 2번 가득 (cpPlay). 레벨 선물 CP_RW(10~99) = server cp_rw (cpLvS · CP_RWS · s.cprw 보존 목록) · 강화 상자 + 골드.
- 로컬 서버 시험: scratchpad/stub/node_modules(express · supabase 가짜) + /opt/npm-tools/node_modules(ws)로 NODE_PATH 잡고 `PORT=8790 node server.js` → 메모리 저장 · localhost:8790 온라인 모드로 Playwright 가능.

## 🎉 2026-11-18 구름 위 나라 그랜드 오픈 (조돌맹과 정함 · 이제 비밀 아님)
- server GO_AT0 2026-11-21 21:00 KST (운영자 시험 탭에서 바꾸기 · V.go.at) · goOpen/goLand(x 3 · i 7 · p 14 · s 21일) · goWeek1(드랍 · 숨결 2배) · 늦은 개척자(14일 뒤 첫 입장 s.gin) 구름 경험치 2배.
- 조건: 용사 Lv30 (alReady) · 나그네 1~4장은 미리 · cel_in은 오픈 뒤 · 오픈 전 길 고름 = s.gpre → 칭호 t_glamp · 1시간 안 t_gday · 첫 3명 t_gfoot (V.gf.foot).
- ☁️ 구름 Lv: s.clv(경험치) · CLV_NEED 30+8L^1.6 · client cLv/hLv/hRealm · 구름 위 힘: 공격 8+Lv×3+장비 · 방어 · 체력은 용사 공식에 구름 Lv · 구름 장비 rq = CEL_RQ[g] · 첫 장비 1등급 rq1.
- 몬스터 CF_SC로 줄였어요 (서버 CF_KINDS · client CF_K 같이) · 수호자 40만 · 빛구슬 120.
- 최초 기록 V.gf (foot · lv30 · x · i · pk · s) · 시즌 4주 V.gr 순위 → V.gse 1~3등 강화 상자(특) + t_gking1~3. 'go' 메시지 · 'go_get'(순위) · 팻말 goSigns(마을 광장 · 별빛 광장) · goSheet.
- 🪑 하늘 보는 흔들의자 (2026-11-18): SWG [[70,2],[84,2]] 마을 북쪽 끝 · 둘이 앉기 · server SW (메모리 · sw_sit/sw_up/sw_push · 끝 박자 |cos|<.4면 +.16) · 흔들림 A·sin(ω(t−t0)) 화면마다 계산 · 앉으면 P.swing (내 그림은 의자가 그려요) · 둘이면 하트.
- ⛵ 꽃배 물 위 속도 절반 (P.boatK).
- 🕳️ 심연 다시 맞춤 (2026-11-18 · 업데이트 소식 안 씀): 예전 100배 벽 → abyssMul (기본 심연1 ×.5 · 2 ×.75 · 3 ×1 · 도감 없는 물고기 ×4 · 우두머리 빈 종마다 +40% 최대 ×6).
- ☁️ 구름의 축복 (2026-11-18 · 업데이트 소식 안 씀): 구름 Lv마다 마을 사냥 공격 · 체력 +1.5% (client cBless · huCP · server cBlessS · cpOf · raidAtk). 구름 위 안에선 안 붙어요.
- 🕳️ 심연 = 천상계를 다녀와야 세지는 구조 (2026-11-18 · 조돌맹 · 업데이트 소식 안 씀): ABY_HP {11:3.3, 12:10, 13:30} · ABY_AT · 심연에서만 ☁️ 하늘빛 abyssSky() = 1 + (구름 Lv-1)×10% 피해 (huHitMon) · 구름 Lv10 아래로 심연 들어가면 안내 배너.
- ☁️ 구름 문 (2026-11-18): 마을 광장 (goSigns()[0] · 시작점 왼쪽 아래) · skyGateDraw · skyGateSheet 「천상계 가는 길」 4단계(Lv30 · 나그네 3부탁 · 빛/그림자 · 오픈) · 📍 나그네 길 안내(GUIDE) · 다 되면 바로 celAsk. 접속 때 skyHint(내 말풍선 · 단계별 한 줄 · S.gin 있으면 안 나와요). 예전 꿈의 문 「포탈이 생겼어!」 말풍선(DISC portal)은 없앴어요.
- 🌟 황금 깃발 (2026-11-18): V.flag.gz (월요일마다 지난주 낚은 곳 중 한 곳 · flagGzPick) · 주인은 다음 주 강화 상자(특) + 2억 (V.fgpend → flagPay) · 'flags'/'flagc'에 gz · client FLAG_GZ · 금빛 깃대 · 별 · 이름표 늘 보임 · 깃발 창 맨 위.
- 잠수함 (말 안 해요): 깃발 점수 반짝 = 3마리 (flagCatch sh · 안내 글에 안 써요) · 반짝 1위(shinyTop · shKingKey 1분 캐시) 반짝 확률 ×1.15.
- 🌊 1위의 응원 (2026-11-18 · 조돌맹 · 1등 이름으로 보여요): 🎣 낚시 강화 1위의 지원 enhCU (server enhRoll · client 강화소 줄) 1단계마다 성공 +5%p(최대 25) · 별 ×(1+0.6g, 최대 4) · g≥2 실패해도 별 · 정수 안 잃음 / ⚔️ 용사 1위의 격려 huCatch (5레벨부터 1레벨마다 +5%, 최대 ×4 · HUTOPN) / ⚔️ 이번 주 응원 상자 supBox (전투력 1위 xKing.hl 대비 <50% A · <75% B · s.wsp 보존 목록).

## ✨ 반짝 챕터 (2026-11-18 · 숨김 · 잠수함: 업데이트 소식 · 안내서 · 진행도 표시 없음, 완성한 쪽만 도감에 표시 · 마을 알림은 이름 없이 「새 별자리」)
- 도감 한 쪽(PAGE_IDS[p]) 반짝을 다 모으면 client shchScan → 'shch' → server shchMsg (모두 반짝인지 확인) · s.shc[p] · s.shcx(그 물고기 반짝 ×2, shinyP) · 보존 목록 shc/shcx · 강화 상자(특) ×3 · 칭호 SHCH_TI (t_shch1/3/5) · V.shcf(챕터 최초 완성) · V.shcl · 마을 30분 반짝 축제(V.shf) · 'big'/'shch' 알림 · 'shch_ok' 축하 창.
- 밤하늘에 「이름자리」 별자리 (skyDraw · 이름 씨앗) · 도감 쪽마다 .shch 줄 (최초 완성 이름).

## 🎁 숨은 기쁨들 (2026-11-18 · 조돌맹 · 전부 잠수함: 업데이트 소식 · 안내서에 안 써요)
- 🏰 깃발이 자라요: server F.o[z].t (꽂은 때) · 주가 바뀌어도 같은 사람이 다시 꽂으면 F.pv로 이어져요 · 'flags'/'flagc'에 ft · client FLAGT · flagStage(1일 풀 · 3일 꽃 · 5일 돌담 · 7일 작은 성 · 14일 빛나는 성) · drawFlagGrow · 이름표 「n일째」 · 3일 넘은 깃발을 뺏으면 'flag' wd → 무너짐 배너.
- ⚡ 깃발 라이벌(F.sw 한 주 5번 주고받기 → rv · 이름표 ⚡) · 🚩 모든 물가의 주인(s.fall · FLAG_ZN 19곳 · t_fall) · 🪨 물결마을의 기억 비석(동상 옆 MM_P [13,21] · V.hof 주간 깃발 왕 + wfHist · 3주 연속 금빛 · 'hof_get'). ⚠️ hofDraw는 예전 명예의 전당(트로피) 이름이라 비석은 mm*.
- 👑 1위 바뀌는 순간 폭죽 kingTake/skyFw · 1위 발자취 kingFoot(월척 물방울 · 용사 불꽃 · 강화 불티 · 기부 분홍 · 처치 수 상위 3명 KINGS.hk 그림자) · 두 왕관/물결의 군주(crownCheck · t_crown2/3).
- ⚔️ 사냥: S.hu.kf/kb(사냥터별 처치 · 우두머리) · huFame(한 곳 5천 또는 모두 5만) → 약한 몬스터 도망 · 발자국 HUNT.fp · huBossMem(30 · 100번 · 용사 1위에겐 절) · 무기 it.kc(server) → rpName 앞말(손에 익은 · 천 번 벤 · 백전의 · 전설이 된).
- 🔨 대장장이 위로: server e.cf 연속 실패 10번부터 50%로 +35%p (rolls sm).
- 🐟 꽃배 +28 물고기 떼 · +30 별빛 발자국 (boatFx) · ✨ 도감 다 채운 낚시터 물 반짝(zoneDoneSet) · 🌼 켜 둔 시간 S.stats.pm 20시간마다 발밑 꽃(가만히 3초) · 🐾 펫 Lv50 물고기 물어 오기(CPFE · PFISH) · Lv99는 얼음 동상 곁 · 🌿 정원 일기 100일 빛 · 🪧 같은 자리 손맛 1,000마리 팻말(server spotCatch · s.spc · V.plq) · ⭐ 하늘 도감 59종 별(V.skyc · SKYD9) · 🌠 흔들의자 둘이 30분 → sw_wish · 🛍️ 경매 단골(KINGS.auc) · 🌸 7일 넘게 떠났다 오면 꽃(s.lo · 'wb').
- 보존 목록에 fall · spc · lo 추가했어요.

## 🐾 반려동물 2.0 (2026-11-18 · 조돌맹 · 업데이트 소식 · 안내서 안 씀)
- 경험치는 늘 같아요 (1분 1 · 기분만) · 배율 · 새벽 보너스 · 놀이터 · 각성 · 사냥 동행 없음 (조돌맹이 뺐어요).
- 단계 CP_STG (아기 1 · 꼬마 10 · 단짝 20 · 듬직이 35 · 수호 50 · 전설 70 · 별빛 90) · cpStageFx/cpWings (반짝 · 하트 · 목도리 · 발자국 · 날개 · 별가루) · 단계 오르면 'cp_stg' → server s.cpst 한 번만 마을 소식.
- 재능 CP_TAL: 레벨 되면 저절로 (누를 것 없음) · 15 입질 「!」 · 25/55 조절 바 · 30/60 통발 · 35/70 탐험 코스 · 40 판매 · 45/80 행운 · 90 탐험 골드 ×1.5 · jobMods/trapMax는 cpLvQ (TDZ 안전).
- 🎒 탐험 CPX a 30분 · b 1시간(Lv10) · c 3시간(Lv35) · d 6시간(Lv70): server s.cpx {c,need,got,on} · 접속할 때 on · 끊을 때 got에 더해요 (켜 둔 동안만) · cpx_go/get/stop · 강화권 하루 CPX_TK_DAY 8 (s.cpxd) · 보존 목록 cpx · cpxd · cpst.
- 🐾 반려 1위: roster cpl → KINGS.cpk · 펫 머리 왕관 · 이름표 🐾.

## 🛠️ 2026-11-18 저녁 고침
- 📜 의뢰 납품 · 해결하기 안 눌림: raidClick도 data-rq를 써서 의뢰 버튼을 먹었어요 → raidClick은 in/out/enter/board만. **data-* 이름 겹치지 않게 조심.**
- 🪤 통발: 칸 큰 통발(+27 · 펫 재능)을 걷으면 checkSave '너무 빨리 많이 잡혔어요' → sync로 물고기 사라짐 → trap_claim 때 me.trapCred(걷은 수+4, 2분)만큼 봐줘요.
- 고장 보상은 server COMP (이름 → [id, 상자, 골드, 글]) · 접속 때 한 번 (s.cmp 보존 목록). 치킨 · 꼬북린 지급.
- 💰 직업 기술 버튼(#skb) 위치: 실수로 길게 눌려 가운데로 옮겨진 사람 → 저장 키 skbpos2로 바꿔 모두 제자리 · 0.9초 꾹 + 움직이면 취소 · 화면 가운데(30~70%)면 무시.
- ⛵ 꽃배 물 위 P.boatK .5 → .85.
- 🪑 흔들의자 하늘 보기: P.swing이면 body.swingview (UI · #tags 이름표 숨김, 말풍선 .bub만) · SWV면 worldTag 안 그림 · 카메라 render.swk로 VH×.2 더 올림 · 음악 tracks.swing 「하늘 그네」 · 앉아 있을 땐 업데이트 소식 자동 열기 안 해요.
- ❎ 확인 창(askConfirm) 취소: 거래 요청 #ask의 askNo와 id가 겹쳐 32곳 모두 취소가 안 됐어요 → cfNo. **id 겹치지 않게.**

## ✨ 명품관 · 테마 치장 2.0 (2026-11-18 밤)
- TH 7 테마(dr 용 · pi 해적 · kn 기사 · st 폭풍 · sa 벚꽃 · cr 크리스탈 · ga 은하수) × TH_SLOT 7칸: thr_ 낚싯대(3억 · ROD3 · ROD_PERK + 큰 효과 rs) · thb_ 찌(5천만 · BOB3) · tpt_ 통발(1억 · thTrap · 3배 가격 안 붙게 !c.lux) · cpt_ 펫(1천만 · thPetAcc · CP_ACC) · trs_ 낚시 자리(1억 · thTrcSeat/thTrcSign · server s.trs · trc 항목 sk) · sft_ 깃발(10억 · SFLAG em 'th_' · thFlagEm/thFlagFx) · cst_ 성 양식(50억 · thCastle · server s.cst · F.o[z].cs · flagsMsg cs).
- 성 단계 flagStage: 21일 6(해자 castleMoat) · 28일 7(전설 · 👑 이름표) · 7일 넘은 성 뺏기면 thCollapse(테마 연출, 'flag' wcs).
- 세트: thMine() · server thCountS → look.th 'dr5'(3칸부터) → thAura 오라 · 7칸이면 client 'thset' → server 확인 후 t_th_* 칭호 + big 소식.
- 명품관 openLux/renderLux (테마 카드 → 7칸만 그림 · luxIcon 캐시) · 메뉴 성장 「명품관」 · 치장 상점 맨 위 버튼 · 일반 치장 상점에선 c.lux 숨김. tidySheet가 .muted 긴 글을 지워서 TIDY_SKIP에 .luxi/.luxh/.luxc.
- server 'flags'는 이제 flagsMsg() 하나로 (ft · rv · cs 빠지지 않게). client는 ft/cs가 있을 때만 갈아끼워요.
- ✨ 명품관 2.0 (같은 밤): 테마 효과는 모두 새로 — rodSig k 'T_<t>'(테마 낚싯대) · 'T_<t>2'(각성 낚싯대 thr2_ 15억) → RFX → rfxDraw default thRfx · 찌 'Tb_<t>' → thBobSig · 낚싯대 끝 tip 'th:<t>' → thTip(TH_TIP). 발자국 ftt_(FOOT_FX/FX_COL th<t>) · 이름표 tft_(FRAME_COL + 주입 CSS .ntag.tft_). lux2 블록은 FX_COL 정의 바로 뒤 (TDZ). TH_SLOT 10칸 · 칭호는 7칸 이상.
- 🏰 성 전시장: CSTX 6 (pg 누각 · cd 사탕 · ic 얼음 · mu 버섯 · co 산호 · tr 나무 위) · xCastle · server cstOf 정규식에 같이.

## 🌊 따라잡기 (2026-11-18 밤 · 조돌맹 · 잠수함: 업데이트 소식 · 안내서 · 화면 표시 없음)
- 그 분야 1~3등이 아니면: server cuTop(key, f) (rosterCache 30초 캐시 · sd 손맛 · sh 반짝 · gt 월척 · hl 전투력) → 반짝 shinyP ×3 (sh) · giveTk 강화권 ×2 (sd) · clvAdd 구름 경험치 ×2 (hl) · checkSave 골드 검사 ×2 (sd).
- client CU3 (roster list로 같은 기준 · list에 hl 추가) · cuX(f,m) → 행운 · 판매가 ×2 (sd) · 월척 확률 ×2 (gt) · 사냥 경험치 ×2 (hl). 오프라인은 ×1.
- 반려동물 경험치는 조돌맹이 「늘 같게」라고 해서 안 넣었어요.

## 🚪 봉인된 문 · +31~+40 (2026-11-18 밤 · 조돌맹)
- ENH.MAX는 getter: V.e30(처음 +30 닿은 사람) 있으면 40, 없으면 30 (server · client E30). 이미 +30인 사람이 접속하면 문이 저절로 열려요. 운영자 시험 탭 「🚪 봉인된 문」 열기/닫기 (op 'e30').
- 비용: ENH_ES(+20~29 1개 · +30~39 2~5개) · ENH_SF(+34부터 🌠 별의 조각 e.sf 1~3). 🌠 얻는 곳(sfAdd): 손으로 낚은 반짝 1 · 신화 2 · 전설 25% · 하늘낚시 전설 이상(하루 6 · s.sfsk) · 구름 물고기 첫 종 100%/그 외 8%.
- 단계 효과 ENH_MILE2: 31 낚싯대 끝 별 · 32 별똥별 꼬리 · 33 통발 +5칸 · 34 물 위 별자리 발자국 · 35 🌀 별빛 순간이동(길 안내 · 하루 3번 S.tpd) · 36 반짝 ×1.2 + 물고기 뛰어오름 · 37 하늘 전설/신화 ×1.5 + 밤 머리 위 별 · 38 사냥/레이드 공격 +10% + 오로라 · 39 깃발 점수 ×1.5 · 40 발밑 구름 + 칭호. 효과 그림은 enhStarFx (친구도 look.e로 보여요).
- 문: DOOR_P [28,27] 강화소 오른쪽 · doorDraw(+25부터 빛 새요) · doorSheet (닫힘 · 열림 표 + 최초 기록 V.e40f). 서버 최초 +31~40 'big' 알림. 칭호 t_enh35 · t_enh40.
- 🎁 날마다 선물 (잠수함 · 업데이트 소식 · 안내서에 안 씀 · 순위 얘기 안 함): 전체 4등(top4: sd · sh · gt · hl 순위 합) 아래 + 7일 안에 접속한 사람 → 접속 때 하루 한 번 MVP_DAY(3억 · 강화권 150 · 정수 50 · 🌠 3 · 강화 상자 B, s.dg) · 켜 둔 1시간마다 MVP_HOUR(5천만 · 강화권 10 · 정수 5). 보존 목록 dg · sfsk.
- ⚠️ 2026-11-19: 처음엔 강화권을 giveTk로 줘서 ×5(TK_X) ×2(따라잡기) = 하루 1,500장이 들어갔어요 (치킨 이틀 만에 +26) → 이제 e.tk에 바로 더해요 (적힌 숫자 그대로). **선물 강화권은 giveTk 말고 직접.** 상자도 A → B.
- 🏆 강화 1위 위로 TOPC (2026-11-19 · 한 번만 · s.cmp 'c1119top'): V.cmpTop = 치킨 뺀 가장 높은 max · 골드 5,000억 · 강화 상자(특) ×3 · 강화권 300 · 정수 500 · 🌠 30. applyInv · client applyDelta의 골드는 이제 |0 안 해요 (21억 넘는 골드 선물 가능).
- 🪑 흔들의자 고요 모드 (2026-11-18 · 잠수함): swingview면 body의 cv · tcv 말고 모두 숨김(조이스틱 · 앉기/밀기 버튼 · 알림 · 말풍선 · #tags) · 효과음(Snd.sfx) 꺼짐 · 음악만 · 일어나기는 화면 두 번 톡톡(swTap · 키보드 이동도 그대로).
- 🌌 천상계 하늘 (2026-11-19 · 깜짝이라 업데이트 소식 안 씀): realmSky = 깊은 남색 바탕 + skyGalaxy() 캐시(2048×1000 · 은하수 띠 · 먼지 11만 점 · 성운 · 어두운 먼지 줄기 · 푸른 큰 별 빛살)를 'lighter'로 · 반짝이 70개 · 별똥별 · 구름 띠는 아주 옅게. 하루 첫 입장(S.rwd)은 realmWow: 온 화면 은하수 + 「천 상 계」 글자 + 별똥별 소나기 → 5초에 걸쳐 드러남 (body.rwow로 UI 숨김).
- 👑 1등의 응원 권한 (2026-11-19 · 조돌맹 · 업데이트 소식 · 안내서 씀): server V.cus {v 0~3, d} · cusOf · CUS_M [0,.35,.65,1] → enhCU 세기 (safe는 v≥2) · 'cus_set'(1위만 · 하루 한 번) · 응원으로 성공하면 champThank → V.cth (하루 CTH_DAY 120 · 「크게」 ×2 · 60초마다 1위 save에 별 enhApply) · 마을 소식 「👑 ○○ 님의 응원으로」 · 'cbl' 축복 V.cbl {n,k,u,d} 1시간 (shinyP ×1.3 · client cblOn → 행운 ×1.2 · 월척 ×1.3 · 1위 본인 제외) · 칭호 t_bking · 'cus' 메시지 cusPub (접속 때 · 바뀔 때) · client CUS · 강화소 .cusbox (1위에게만).
- ⚒️ 안전 강화 1번 골드 최대 1억 (server ENH_GCAP · client ENH.cost Math.min 1e8).
- 🙈 서로 안 보이기 (2026-11-24 · 조돌맹 · 잠수함 · **2026-12-02 해제** HIDE_PAIRS [] · V.hidep 안 봐요): server HIDE_PAIRS · hideOf → 접속 때 'hide' · client HIDE → addOther 안 함 · 말풍선 · 얼음 동상도 안 보여요. 순위 · 기록은 그대로.

## 🧹 2026-11-24 출시 전 다듬기 (조돌맹: 「처음부터 새로 · 단계마다 바로 · 알아서 과감하게」)
- ⛵ 물결호 키우기(ARK) 없앰: client · server arkSt() = 5 (방주 효과 모두에게 늘) · 'ark_put'은 안내만 · 정원 「물결호」 칸 · 배 이야기 화면 칸 뺌 · 실었던 사람(s.arkd)은 접속 때 한 번 arkd × ARK_REF 50만 골드 + t_ark (s.cmp 'ark_ref'). 물결호(배) 자체 · 안개 섬 항해는 그대로.
- 다음: 새 마을 10배 맵 (처음부터 새 배치) → 운영자 미리보기로 짓고 완성되면 한 번에 교체. 좌표가 index.html 곳곳(숫자*TS 200곳+)에 흩어져 있어서 먼저 이름 붙은 장소표로 모으는 게 순서.
- 🗺️ 동쪽 새 땅 (2026-11-24 · 1단계): MW 194 → 900 (OLDW 194까지 예전 마을 · 좌표 그대로) · eastBuild/eastDecor (genWorld 안) · EAST {R 지역 5 · LAKES [x,y,rx,ry,zone] · STOPS · coast · road 58줄} · 지역: 숲 200~335 · 산 335~470 · 새벽 들판 470~620 · 눈꽃 고원 620~760 (타일 'n') · 사탕 마을 760~900 (타일 'c'). 물은 예전 zone 번호 재사용 → startCast에서 x≥OLDW면 hasZone 필요 · flagPos는 x<OLDW만. 🚏 꽃마차 정류장 prop 'stop' (stopNear · stopSheet · stopDraw · data-stop · 공짜 순간이동). onIsle · onWinter · crit/눈사람/plates · bugWhere · regionName(eastRegion)는 x<OLDW로 막았어요 (예전엔 y≥60이면 섬이었음).
- 다음 단계: 새 땅에 가게 · 볼거리 · 이야기 · 새 물고기(맨 끝에 붙이기) · 산 반지 조각(mt) 자리.
- 👤 실명 · 🏘️ 이웃 마을 (2026-11-24 · 조돌맹 「실명제 · 표면은 별명」): server s.rn (한 번만 · 운영자 op 'rn' {n,v}) · s.vg (8자 · 1시간 s.vgt) · 'prof_set' → 'prof_ok' · 'prof' 응답에 rn · vg · 보존 목록 rn · vg · vgt. client rnAsk (접속 때 실명 없으면 한 번 · skyHint 앞) · profileHtml에 👤 · 🏘️ · 내 정보 버튼 data-rnset/vgset · 운영자 시험 탭 「👤 실명 고치기」.
- 📶 친구 위치 (2026-11-24): server 스냅샷을 받는 사람마다 · 가까운(NEAR_X 1100 · NEAR_Y 900px) 사람만 1초 10번 · 먼 사람은 2초(20틱)마다 · 청년부 100명 대비 (무료 5GB 안에서).
- 🏡 새 땅 2단계 (2026-11-24): eastBuild(…, buildings) 안 bld() · 큰길 북쪽 (yb = road-2) · 새벽 들판 e_shop · e_forge · e_btq · e_trade · e_lib (t = 예전 가게 a.type 그대로 · doors에 t/lab) · 꾸밈 집 e_cabin · e_lodge · e_igloo(2) · e_candy1~3 · e_farm (t 없으면 doors에 안 넣음). 🔭 전망대 EAST.SCOPE → openWorldMap (꽃마차 창 data-wmap에서도) · ⛲ fountain (eastPropDraw). NPC 5명 bori · moss · dol · haru · lolly (NPCS · server npc_done N · 칭호 t_npc4~8). eastAir(dt): 숲 밤 반딧불 · 눈꽃 눈 · 사탕 별사탕. 가로등은 큰길 남쪽(road+2).
- 🏘️ 우리 마을 땅 ① (2026-11-24 · 조돌맹 「동물의숲처럼 · 낚시 메인」): EAST.VPLOT 14곳 (큰길 남쪽 63줄 · 22×13 · inPlot) · server V.vgl {마을이름: {s, ch, chn, it:[[dx,dy,k,주인,색]], gb, vis, vn, mu}} · vgMsg (vl_claim · vl_put · vl_del · vl_visit · vl_gb · vl_gb_get · vl_chief) · VL_ITEMS 가격 (client VG_IT 같게) · 'vls' 전체 · 'vlu' 바뀐 것만. client VG · vgSol(SOL) · vgTick(들어가면 방문) · vgNear(입구 팻말 → vgSheet) · vgEditNear(내 마을 땅 안 → 🛠️ 꾸미기/🧹 치우기, 바라보는 칸 vgFront) · vgDrawables/vgItemDraw/vgArch. 집 3×3 (buildHouse VG_HC 8색). 방명록 하루 한 번 s.vgb (보존 목록). ⚠️ SP.path는 배열이라 길은 직접 그려요. 이름 vl* 는 서버에 vlOf(용사 레벨)가 있어서 vg* 로 썼어요.
- 🌸 마을 ② (2026-11-24): 꽃 항목 q = [dx,dy,k,주인,0,심은때,물,마지막] · vgStage (24h 새싹 · 48h 봉오리 · 그 뒤 활짝) · 'vl_water' (하루 VG_WDAY 20 · 꽃마다 하루 한 번 s.vgw 보존 목록 · 6시간 당김 · 활짝+옆에 다른 색이면 7% fg 금빛/fv 무지개) · 'vlu' upd. 🐟 박물관 'vl_give' (v.mu {물고기id: 이름} · changeBag -1 · 10종마다 마을 사람 강화권 c/10×2) · vgMus · 팻말 창 버튼 data-vgmus.
- 🏦 마을 ③ (2026-11-24): v.bank · v.wk {w, s} (vgWk/vgPt) · 손님 +3점 · 금고 100만 (카페면 200만) · 방명록 +2 · 50만 · 기증 +5 · 200만 · 꾸밈 +1 · 건물 +10 · 잔치 +5. VG_LM 건물 (arch Lv2 3천만 · cafe Lv3 5천만 · stage Lv4 1억 · monu Lv5 2억 · 금고로 · 마을에 하나씩 · 3×3 VG_BIG). 'vl_party' 촌장 · 무대 · 하루 한 번 v.pu 1시간 → client vgParty 행운 ×1.3. vgWeekly (1분 · wkId 바뀌면 지난주 1등 V.vgwin · 금고 5천만) · vgPub에 bank · ws · pu · win. 🎆 지역 행사 eastFest (KST 20시 · 날마다 EAST.R 하나 · 행운 ×1.3 · client만).
- 🧹 화면 정리 (2026-11-24 · 조돌맹 「정리해줘 · 처음부터 시작해도 돼」): MENU_GATE (낚은 수 S.stats.catches로 메뉴 열림 · 잠긴 타일 data-mlock) · 업데이트 창 자동 열기 끔(빨간 점만) · #toast 위쪽 작게.
- 🌱 시즌 2 (2026-11-24 · 조돌맹 「시즌 2로 새 출발 · 준비되는 대로」): 운영자 시험 탭 「🌱 시즌 2 시작」 (두 번 확인) → server seasonGo: V.s1hof (sd · sh · gt · hl · e 1~3등) · V.season 2 · V.s2 [] · S2_RESET_V 마을 기록 지움 · rosterCache/rankCache 비움 · 모두 접속 끊기. 접속 때 예전 시즌 저장이면 seasonReset (rn · vg · vgt · cos · cosg · cmp · s1만 남김 · rev +100000) → login_ok reset:1 → client가 SAVE_KEY 지우고 새로고침. save 처리에서 m.data.season 도장. 부팅 20초 뒤 V.s2에 없는 명단은 정리. 시즌 2엔 cuTop 늘 true (따라잡기 없음) · mvpGift 꺼짐 · client cuX 1 (Net.season). 비석 창 「🪨 시즌 1 명예」('s1hof').
- ⚠️ 운영자 op e30 · rn은 대상 이름(m.to) 찾는 줄 아래에 있어서 작동 안 했어요 → pk_set 바로 아래로 옮김. **새 운영자 op는 pk_set 근처(대상 찾기 전)에.**
- 💰 화폐 정리 (2026-11-24): 지갑(walletTick)은 🎫 강화권 · 💠 정수만 (openCur 'es' 추가) · 안개 조각 · 도토리는 가방/오늘. 시즌 2(S2ON: server V.season · client var SEASON ← login_ok)면 ENH_SF 0 · 대신 ENH_ES에 SF×2 더함. MENU_GATE 올림 (hunt 200 · raid 500 · lux 400 · auc 300 · kt 300).
- 🎉 2026-11-25 「시즌 2」→ **정식 오픈**으로 (조돌맹 「시즌 1은 테스트 · 명예의 전당 필요 없고 테스트 참여 멤버만 기록」): 화면 글은 시즌 대신 정식 오픈 · seasonReset은 치장까지 모두 지움 (rn · vg · vgt · cmp · 머리/피부/옷 색만) · 테스트 때 낚시한 사람 s.tst=1 + 칭호 t_tester 「테스트 개척 주민」(장착해서 시작 · 보존 목록 tst) · V.s1hof 안 만들어요 (비석의 시즌 1 명예 버튼 없앰). 내부 이름(V.season · S2ON · seasonGo · op season_go)은 그대로. 광장 동상(강화 1위)은 그대로. 칭호 t_tester는 자동이 아니라 운영자 시험 탭 「🏷️ 테스트 개척 주민 지명」(op 'tst' {n,on} · V.tsl 키 명단 · 명단에 없는데 칭호 있으면 접속 때 빼요). 버튼 없이 서버가 켜지면 5초마다 확인해 V.season<2면 seasonGo(null) 자동 실행 (2026-11-25 밤 오픈).
- 🛠️ 2026-11-26 오픈 고침: 자동 오픈 때 접속 중이던 화면 저장이 새 도장(season)을 받아 초기화가 안 됐어요 → OPEN_V 3 · save 처리 맨 앞에서 me.save.season ≠ V.season이면 저장 무시.
- 🗺️ 2026-11-26 지도 정리 ①: MW 900 → 400 (EAST.R 194~232~268~322~361~400 · LAKES 5개 · VPLOT 7×2 (62줄 · 79줄) · 골목 EAST.lane 76 · LINKS 세로길 · COASTR 바다길) · 가게/집/NPC/전망대/분수 x 다시 · 남쪽 호수 둘 · 남쪽 개울 없앰. 🚧 울타리 빈틈 막기 (genWorld 끝 블록): 시냇가 28~30칸 21 · 28줄 · 34칸 세로줄(0~14 · 16~28 · 32~40) · 우리 집 (27,20) 열기 · 꽃배 부두 (63~64,48) 먼바다 문. 첫 접속 재화 안내 창 자동 열기 끔.
- 🛠️ 2026-11-29 점검: 초기화 저장에 gold 60 · inv · dex · zones (없으면 checkSave가 '판 것보다 골드' 무한 거절) · 오픈 명단 정리 30초마다 (부팅 때 DB 옛 기록이 늦게 들어와 손맛 왕 동상이 옛사람) · 금빛 열매는 바로 바라볼 때만 버튼을 가져가요 (edAct · 예전엔 1칸 근처면 낚시 버튼을 가로챔) · 예전 사과 편지(cmp1112)는 오픈 뒤 안 보내요 · 꽃배 부두 끝(63~64, 48~51)은 「내 섬행」 나루터라 문 없음. 봇 시험: pressAct 뒤 CHG면 chgEnd() · reel이면 F.reel.prog=100 · result면 closeResult().
- 🚪 2026-11-29 문 값 (조돌맹 「질문 말고 판단해서 늘 진행」): 손맛 보너스(흔함 10만)에 맞춰 시냇가 50만 · 바닷가 300만 · 먼바다 3천만 · 달빛 호수 1억 (client ZONES gate · server GATE_PRICE 같이) · 혼자 모드(ONLINE 아님)는 예전 값(3천 · 1만5천 · 6만 · 20만)으로 ZONES 바로 뒤에서 되돌려요.
- 🧭 2026-11-29 출시 전 점검: 첫 걸음 FSTEP 6단계 (#hint 자리 · fstepCur/fstepTick · S.fst 99면 끝 · 길 안내 shop/forge/gate2 · hideHint는 단계가 남으면 안 숨김) · firstGuide (첫 접속 가까운 연못 물가 GUIDE · S.g1st) · skyHint는 용사 Lv20(GO.lv-10)부터 · dkpill/wfpill은 30마리부터 · 안내서 start 탭에 첫 걸음 · 문 값.
- 🗺️ 2026-11-30 동선: 꽃마차 정류장 12곳 (p 축제 광장 · b 노을 바닷가(44,34 · 울타리 밖) · i 섬 나루터 · s 별빛 광장 · g 물결 정원 앞 추가 · 정류장 자리는 모래 's'도 OK · 창의 작은 글은 x≥OLDW면 새 땅) · 큰길 잇기 (31줄 190~196 · 196칸 31~36 · 32줄 65~72) · ⛰️ 물결 산 봉우리 prop 'peak' (peakDraw · 3칸 바닥 SOL) · 보리 (301, road-1) · e3 정류장 (290,58) · 오늘의 마을 일은 첫 걸음 끝난 뒤.
- 📦 2026-11-30 정리: UPD_LOG 테스트 기간 소식 65개 정리 (11/24 동쪽 새 땅부터만 · 맨 끝에 「정식 오픈 전 소식」 한 줄) · 치장 신제품 알림은 30마리부터 · 첫 걸음은 150마리면 저절로 끝. ⚠️ 큰 블록을 잘라낼 땐 괄호 짝으로 끝을 찾고, `node --check`만 말고 **페이지를 열어 pageerror가 없는지 꼭 확인** (문법은 맞아도 정의가 사라지면 스크립트가 멈춰요).
- 🛡️ 2026-11-30 오래 운영하기: 🔒 로그인 잠금 LOGIN_LOCK (같은 키 15분 8번 틀리면 15분) · 💤 Supabase 6시간마다 db.ping() · 💾 운영자 시험 탭 「모든 저장 내려받기」 (op bk_tok → /backup?t= · db.all() · code_hash 빼요 · V.bkAt · 7일 넘으면 운영자 접속 때 알림) · 백업에서 되살린 줄(code_hash 없음)은 처음 들어온 코드로 다시 정해요 (db.setCode) · 💰 손맛 보너스 하루 HB_SOFT [300, 800]마리부터 ×.5 · ×.2.
- 🧊 **기능 동결 (2026-11-30 · 조돌맹 「다 중요하네 · 판단해서 진행」)**: 오픈 뒤엔 새 시스템을 늘리지 말고 있는 것을 다듬어요. 새 기능을 만들자고 하면 먼저 「지금 있는 것 중 무엇을 대신하거나 빼는지」 같이 말해요. 부운영자는 Render 환경 변수 ADMINS에 쉼표로 이름 추가 (코드 고칠 필요 없음).
- 남은 큰 일: 🗺️ 정식 오픈 맵 새로 짓기 (예전 마을 + 동쪽 새 땅을 한 마을로 재배치 · 시즌 2는 위치 기록 0이라 가능) — 새 대화에서 genWorld부터 차근차근.

## 🌿 2026-11-30 처음이 더 가볍게 (조돌맹 「처음부터 너무 많이 보여 · 돈 구조 이상해 · 아는 사람만」)
- 💰 손맛 보너스 = 물고기 값 × HB_X 5 (최대 HB_CAP 500만 · 신화/초월은 min(1천만, 값)) · 예전 흔함 10만 고정은 없앰. 🍃 손맛 모드 slow_got = (min(3만, 값)×25+200)×분×RM. 문 값은 처음 값 3천 · 1만5천 · 6만 · 20만 (client ZONES · server GATE_PRICE · 혼자 모드 덮어쓰기 없앰). 큰 대회 · 왕 상금(억 단위)은 그대로 — 나중에 손볼 후보.
- 🌀 꿈의 문은 마을 광장에서 없앰 → 물안개 숲 깊은 곳 hPort() (spotNear(221,9)) · huSeen(200마리부터 보임 · 소문 S.hrum) · 4칸 안에 가면 S.hdisc (huDisc · 사냥 Lv2 이상이거나 운영자도 OK) · 메뉴 사냥터 · 레이드는 찾기 전 「🔒 숲 어딘가…」(data-mlock="hunt") · 길 안내 hunthut은 찾은 뒤만.
- ☁️ 구름 문은 물결 산 꼭대기 sgPos() (spotNear(251,9)) · sgSeen = 꿈의 문 찾음 + 용사 Lv20 · 가까이 가면 S.sgdisc (sgDisc · S.gin이나 운영자도) · skyHint는 찾기 전엔 산 소문만. 그랜드 오픈 팻말(goSigns 두 번째) · 오픈 배너는 없앰.
- 📦 재화 동상(cst) 줄 없앰 · 🚪 봉인된 문은 낚싯대 +20부터 (E30이면 늘) · 🎪 행사 게시판 이름표는 60마리부터 · 물빛 포인트 배너(hsTickC)는 30마리부터.
- 🦋 곤충: bugOn() = S.bugOn(내 화단 첫 활짝 꽃 → 나비가 찾아오는 이야기 창) 또는 이미 잠자리채 · 곤충 기록 있음 · 그 전엔 곤충 · 잠자리채 판매 · 곤충 도감 탭 없음.
- 🎟️ 초대 코드: server V.inv (invNew · invOk · invMark · 45일(12-02에 14일에서 늘림 · 연말 초대) · 한 번만) · 새 이름은 m.inv 필요 (ADMINS 이름은 없이도) · 틀리면 ws.fails · 운영자 시험 탭 「🎟️ 초대 코드」 1장 · 5장 · 목록 (op 'inv' {n, f}) · client 제목 화면 #tInv · Net.login(n,c,inv). 시험 서버 · Actions는 INVITE_OFF=1.
- 👤 실명 · 이웃 마을 묻기 없앰 (2026-11-30 · 조돌맹): rnAsk()는 바로 return · 내 정보(profileHtml)에서 실명/이웃 마을 줄 · 버튼 뺌 · 마을 이름(S.vg)은 빈 마을 땅 창에서만 정해요 (data-vgset). 서버 s.rn · 운영자 실명 고치기는 그대로.
- 🏃 버벅임 (2026-11-30): render에서 W.gates · W.buildings · W.props는 화면 밖이면 안 그려요 (예전엔 400칸 맵 전부를 매 장면 그림) · 글자 층 TDPR 최대 2 (3배 폰에서 1170×2532 캔버스를 매 장면 지우고 다시 그렸어요) · flushText는 글자가 없으면 한 번만 지워요 · npcTags는 바뀔 때만 DOM 고쳐요. **새로 그리는 것은 꼭 화면 안(x0~x1, y0~y1)인지 먼저 보기.**
- 🐶 아롱이 · 🐱 케로 (2026-11-30 · 조돌맹): PETS에 arong(kind 'pup' · PET_MAPS.pup 하얀 강아지 · 말린 꼬리 · 티셔츠 s · 목줄 p) · kero(cat · 진한 치즈 · 하얀 턱/양말) · server PET_IDS · 칭호 t_pet_arong/t_pet_kero (LOOK_IDS.ti) · catBoatCol · 쓰다듬기 말 · PET_SKILL. 새 마을 동물을 더할 땐 이 목록들 다 같이.
- 💞 마을 동물 「레벨」 → 「우정」 (헷갈림): onPetLevel 알림 · 동물 친구 창 · 펫 창 · LV_RW 표시를 우정으로 · 「특기 (다음 업데이트)」 줄은 없는 기능이라 뺌. 🏠 분양센터 반려동물(S.cp)은 Lv 그대로 + 오를 때 「🐾 내 반려동물 ○○ Lv」 알림.
- 🚪 낚시터 차례 (2026-11-30): GATE_SD {2:5, 3:8, 4:10, 5:12} (client · server) · 앞 문을 안 열면 다음 문 막힘 (openGate okPv · server checkSave z 3~5) · 안개 섬 배는 달빛 호수(5) 연 뒤 (boardBoat · 운영자 예외) · 새 땅(x≥OLDW) 물의 zone 7 이상은 hasZone(6)이면 열려요 (예전엔 영영 잠김 · 13/10/18/16 호수 등).
- ⏳ 온 세상의 반지: WR_CD 14일 · 조각 하나 새기면 S.wr.t · wrLeft() 동안 다음 조각 못 새겨요 (24조각 ≈ 1년). 화면에만 있는 제한 (서버 검사 없음).
- 💰 상금 다시 맞춤 (2026-11-30): DAYK_G 1천만 · 주간 대회 5천만 · FLAG_G 50만 · FLAG_GG 1천만 · WH_STEPS 골드 1/20 · CP_RWS 골드 1/10 (client CP_RW 글도) · 루비 보물 500만 · 고양이 선물 200만. 강화권 · 상자는 그대로. 사냥 장비 · 섬 · 마을 건물 같은 큰 지출(1억대)은 늦은 목표로 그대로.
- 🟫 도트 UI는 해 보고 뺐어요 (2026-11-30 · 조돌맹 「네모만 있고 폰트 가독성이 별로」) · 지금 둥근 UI · 둥근 글씨 그대로 가요. 다시 꺼내지 않기.

## 💰 2026-11-30 저녁 경제 다시 (조돌맹 「대회 한 번에 다 뚫리지 않나?」)
- 문 값 1만 · 10만 · 50만 · 300만 (client ZONES · server GATE_PRICE) · 모두 여는 데 손으로 4~5시간 + 손맛 도감 조건(GATE_SD).
- 상금은 내 낚시터만큼: server prizeK(s) = 내가 연 가장 먼 낚시터(≤5) 흔함 값 / 950 (연못 0.8%) · prizeG(s, g) · changeBag(key, sv => [delta, why]) 함수형도 돼요. 쓰는 곳: 어제의 낚시왕 DAYK_G · 주간 대회 5천만 · 깃발 FLAG_G · 황금 깃발 FLAG_GG · 성실 보상 WH g · 반려 선물 CP_RWS · 반려 탐험 CPX. client pzK/pzG/pzT (화면 글자). 새 골드 상금은 prizeG로 감싸요.
- 💬 나그네 「이번 주 이야기」 KN_WAIT (막마다 5줄 · 주마다 바뀜 · storyTalk 아래) · 35일 기다리는 동안에도 이야기가 이어지게.
- ⚒️ 강화 천천히 (2026-11-30 밤 · 조돌맹 「4~5마리 낚고 +5?」): 출석 강화권 ENH.DAILY 10 → 5 · 별 ENH.S 처음부터 늘림 (+1 10 · +5까지 200 · +10까지 850 · +20까지 약 3,400 · 새 출발 첫날 +1 · 일주일 +5 · 한 달 +10 쯤) · client · server 같이 (consistency가 ENH.S · P · DAILY · FISH도 봐요).
- 🔁 **한 바퀴 돌아보기 (2026-11-30 밤 · 조돌맹 「내가 하나씩 테스트해서 알려 줘야 하나?」)**: `tests/playthrough.py [분]` — 새 이웃 봇이 낚고 · 팔고 · 문 열고 · 강화 · 나그네까지 사람처럼 놀며 1분마다 상태 · 알림을 적고 이상한 점프를 경고해요 (메모리 서버 새로 켜고 · 봇은 사람보다 약 3배 빨라요). **밸런스 · 보상을 바꾸면 이걸로 한 바퀴 돌려 보고 결과를 말해요.**
- 강화권 들어오는 곳 다시 (같은 밤): TK_X 5 → 1 · 상자 강화권 PACK S 40 · A 15 · B 6 · C 2 (별 · 정수 그대로) · 낚시터 첫 손님 ZRW tk [2,3,4,5,6,5] · g [1천 · 3천 · 1만 · 3만 · 10만 · 15만] · 손맛 도장 STAMP_TK sd [0,1,2,3,5] sh [2,4,8,15,20] · 신화 5/30 · 다시 왔어요 +1 · 손맛 모드 (1+분/15)×RM · 통발 칸/4 · 1위 응원 기본 「약하게」(cusOf 1). 강화 별 ENH.S [10,60,100,130,160,…] (+5까지 460 · +10 1,560 · +20 5,400). 꿈의 문 찾기 전엔 낚시에 주문서 · 장비가 안 딸려 와요 ('fdrop' q).
- 📖 도감은 손맛 하나 (같은 밤 · 조돌맹 「새 출발이면 손맛이 전부」): pageDone/pageCount = sdHas0 (쪽 완성 · 쪽 보너스 · 도감 칭호 · 마스터) · 도감 화면 🐟 만남 칸 · 「안 만난」 거르기 · 순위 「📖 도감」 칸 없앰 · 통발 · 교환으로만 만난 종은 흐리게(.cell.unk.seen) · S.dex는 기록(크기 · 마릿수)으로만 남아요.
- 💰 12-01 새벽 한 바퀴(55분 · 연못 → 먼바다): 연못 신화 하나(30만 + 손맛 30만)로 문 셋이 한 번에 → MYTH_PRICE [2만 · 8만 · 30만 · 100만 · 250만 · 300만] (client · server) · 자정 낚시왕이 시냇가에서 31만 → DAYK_G 300만 · 주간 대회 WEEK_G 1,500만 · 황금 깃발 FLAG_GG 500만 (모두 prizeG로 낚시터만큼) · 손맛 도장 sd [0,0,1,2,4] (흔함 · 보통은 도장만). playthrough 경고는 봇 3배 속도로 고쳐 사람 시간으로 말해요.
- 🏮 12-01 한 바퀴(late · 운영자가 360만 줘서 달빛 호수까지): **등불 빛 사이 기다림이 안 됐어요** — knLeft의 (k.t|0)이 날짜(ms)를 32비트로 잘라 늘 0 → 연못·바닷가·달빛 호수 열자마자 빛 3개가 몇 분 만에 → (+k.t||0)로 고침 (wrLeft도) · smoke에 knLeft 점검. **날짜 · 시각(ms)엔 절대 |0 쓰지 않기** (21억 넘어요). playthrough.py `late` (운영자 골드) · 배(안개 섬)는 마을 배(VBOAT)가 있어야 해서 봇은 못 가요.
- 🧰 12-01 총점검 도구: `tests/tour.py` (보통 이웃이 메뉴 29개 · 버튼 240여 개를 2단계까지 눌러 보고 스크립트 오류 · 서버 이상한 대답을 모아요 · 확인 창은 취소) · `tests/hunt_check.py` (첫 사냥터 2분) · playthrough `late` + 서버 `TEST_BOAT=1`(시험 서버에서만 마을 배가 있는 셈 → 안개 섬까지).
- 12-01 총점검에서 고친 것: 서버 checkSave가 **저장 사이에 낚고 바로 판 물고기**를 판 값에 안 쳐서 가끔 「판 것보다 골드가 많이 늘었어요」로 되돌렸어요 → sold = 전 가방 + 새로 낚은 수 − 새 가방 · 안개 섬 권장 강화 +14 → +6 (새 땅 · 달콤 · 소복도 낮춤 · 강화가 천천히 오르게 바뀌어서).

## 🐴 탈것 (2026-12-01 · 조돌맹 「순간이동은 다 없애고 탈것으로 · 느린 것부터 엄청 빠른 것까지 · 건물은 뛰어넘어요」)
- 순간이동 없앰: 꽃마차 정류장(정류장 prop을 안 만들어요 · stopNear는 늘 null) · 마을로 귀환(goHome은 stuckHere일 때만 · 메뉴 「갇혔어요 · 마을로」) · +35 별빛 순간이동(tpOk false · +35는 탈것 빠르기 +10%) · 강화 걸음 빨라짐(enhSpeed 늘 1). 배(안개 섬 물결호)는 뱃길이라 그대로.
- server RIDES [id, 등급] 12종 · RIDE_RATE [40,32,18,7.5,2.2,.3] · RIDE_PRICE 20만 (10번 = 9번 값) · RIDE_PITY 30 (영웅 이상) · 같은 것 또 → ★ (최대 5) · s.ride {own:{id:★}, on, tk, p, g} (보존 목록 'ride' · 'mnt'는 멘토라 다른 거예요) · 'ride_get' · 'ride_pull' {n, tk} · 'ride_on' {id} · 'ride_gift' (손맛 도감 30 달팽이 · 100/200 뽑기권 1 · 400 뽑기권 3) · 주간 낚시 대회 우승 뽑기권 2 · cleanLook o.rd = id+★ (다른 사람에게 보여요).
- client RIDES [id, 이름, 이모지, 등급, 말] · RIDE_SPD [.7,1.2,1.45,1.75,2.1,2.5] (★마다 +4%) · rideOnNow (사냥 · 구름 위 · 배 · 꽃배 · 산책 · 그네 땐 안 타요) · ridePass: 건물 · 나무 · 바위 넘기 · 울타리(W.fences) · 잠긴 문(gateAt) · 정원(inEden) · 이웃 마을 땅은 못 넘어요 · 물은 고래 · 신화만 · rideDraw(옆모습 픽셀 · 탄 사람 올릴 높이 돌려줌) · rideSheet(메뉴 성장 🐴 탈것) · startCast: 울타리 밖 물가라도 안 연 낚시터(1~6)는 못 낚아요.
- 점검: `tests/ride_check.py` (Actions에서도) · consistency에 RIDES · RIDE_RATE · RIDE_PRICE.
- 🏡 12-01 동쪽 정리: 탈것 확률 RIDE_RATE [55,30,11.5,2.8,.6,.1] · 천장 RIDE_PITY 100 (영웅 이상) · 이스터에그는 만들지 않아요 (공개 게임이라 AI로 다 뚫려요) · 마을 땅 EAST.VPLOT 6곳 (62줄 · server VPN 6 · 범위 밖 s는 client에서 무시) · 새벽 들판 가게는 🛒 새벽 장터(e_shop) 하나 · 나그네 nagnePlace NG 표가 빛 수마다 자리 (숲 205,55 · 들판 290,55 · 산 248,44).
- 🐴 12-01 오후 희소성: RIDE_RATE [60,30.4,8,1.4,.2,0] · RIDE_PITY 150은 영웅(3)만 · 신화는 뽑기 없음 → ☁️ cloudw = 구름 도감(s.celd) 48종 (r.g.cw) · 🐉 dragon = V.wend[key] (r.g.dr) · 구름 도감 16/32 뽑기권 2/3 (RIDE_CEL · r.g.c16/c32) · 수호자 처치 rideOf(s2).tk+1 · 'ride_gift'가 모두 확인 (client 20초 interval) · RIDE_WHERE 탈것 창 🔒 안내.
- 🐚 산호 군도 (12-01): EAST.ISLES [[300,116,14,8,'shell'],[238,112,5,4,'light'],[364,119,6,4,'rock']] · 조개섬 석호 + 둘레 바다 zone 23 (ZONES id 23 · ZONE_PRICE[22] 4000) · 물고기 SEA2 20종 879~898 (client SEA2_RAW · server SEA2_R/isSea2 · FISH_MAX 899 · 도감 「산호 군도」 2쪽) · 이제 새 물고기 묶음은 SEA2 뒤에. 🐢 turtle도 헤엄 (ridePass wet) · ridePass는 예전 마을(x<OLDW)만 99줄 아래 막아요 · atSeaView/lostAtSea/seaHome/newPlayer의 y≥100 판단은 x<OLDW만 (배낚시 바다). 소품 palm · lhouse · whrock · shellp (eastPropDraw). eastDecor는 바닷가 아래엔 나무 안 심어요. ride_check.py가 거북 헤엄 · 석호 낚시까지 봐요.
- 📋 천상계 할 일 realmGoals (#celHud 누르기 · 처음 들어오면 S.rgoal 한 번 자동): 구름 도감 · 나그네 구름 길 · 가장 높은 곳 · 구름 Lv 효과 · 오늘 숨결.
- 🛠️ 운영자 도구 정리 (12-01): 탭 🏠 운영(기본 · 새 출발 · 초대 코드 · 백업 · 자주 쓰는 도움 · 접는 묶음 「사람 관리」「마을 전체 스위치」) · 👥 유저(맨 위 친구 고르기 admTo) · 🎁 선물 · 📣 마을 · 🧪 시험(나만 바뀌는 것 · 접는 묶음 G(k) details.admg · 펼침은 ADM.open). 순간 이동에 동쪽 새 땅 · 꿈의 문 · 구름 문 · 산호 군도 (warp2 east/hport/sgate/coral). 새 운영 버튼은 마을 전체면 🏠 운영, 나만이면 🧪 시험 묶음에.
- 👔 **직업 없앰 (12-01 · 조돌맹 「아예 없는 쪽으로 · 아쉬운 건 NPC나 상점으로」)**: client jS()는 늘 id '' (jobId '' → rk(직업) 0 · 직업 기술 · 패시브 · 숙련도 · 명장 모두 꺼짐) · server jobOf ''/jobRank 0. 공방 「만들기」는 누구나 모든 REC (recR 2단계 · cap 1 · noteNeed 8 · 명품 20%) · 「수입품」 누구나 하루 3개 · 위탁 탭 없앰 · 결혼반지 · 물결호 조립 누구나 · 🔮 운세는 파도 할멈(npcPress grand · data-fortnpc · server 'fort_npc' 하루 한 번 s.fortd 보존 목록) · 행사는 누구나 다섯 가지 중 골라 열기(EVU.kind · data-evk · server 직업 검사 뺌) · 마을 의뢰 납품 누구나 · 메뉴 「직업」 → ⭐ 마을 생활(openTree = com 노드만) · 일꾼 현황판 → 🏘️ 마을 현황판(openRoster) · 운영자 직업 바꾸기/대기 풀기 뺌. JOBS 표 · 코드는 남겨 뒀어요(다시 쓰지 않기). smoke가 jobId '' · 공방 잠김 없음을 봐요.
- 🏘️ **메뉴는 내 것만 · 나머지는 장소에서 (12-01 · 조돌맹 「메뉴에 너무 많아 · 건물 · NPC로 직접 가서」)**: 메뉴 = 내 정보 · 소식함 · 우편함 · 설정 · 탈것 · 오늘 할 일 · 길 안내 · 추억 + 「마을에서 해요」(MENU_WHERE → data-go 길 안내). 장소 칩 PLACES {evboard · forge · boutique · trade · lib · roster · home · hunthut · statue} → 행동 dispatch에서 openPlace(k, opener) → PLACE_K · openSheet가 #sheetplace(시트 머리 아래 칩 줄 · placeBarFill · MENU_GATE 잠금)를 채워요 · 칩은 data-mn (#sheetplace 클릭을 sheetbody로 넘겨요) · closeSheet/openMenu에서 PLACE_K null. 새 data-mn 키 lib · myhome(우리 집 · 'home'은 갇힘 귀환) · hall. ⛲ 분수 소원 동전 fountWish (새벽 들판 295, road-3 · 하루 한 번 · 1천×pzK 골드 · 1시간 행운 ×1.1 · 입질 ×.95 · S.fount · fountMods는 recalc에서). 파도 할멈 GO 'grand' · 분수 'fount'. smoke · tour가 장소 칩도 눌러요. 새 기능은 메뉴 말고 알맞은 장소의 PLACES 칩으로.
- 🍃 **메뉴 더 비움 (12-01 저녁 · 조돌맹 「길 안내도 알려 주지 말고 직접 가서 이야기하다가 알게 · 보는 것 자체가 피곤」)**: 메뉴 = 내 정보 · 소식함 · 우편함 · 설정 + 한 칸(탈것 · 오늘 · 낚시 일기 · 내 그림 · 사진 · 업데이트 · 안내서) + 운영자에게 쓰기. 「마을에서 해요」 · 길 안내 타일 · 통발 길 안내 버튼 없앰 (MENU_WHERE · openGoList는 안 써요) · 미니맵 · 알림판 · 순위판 켜고 끄기는 ⚙️ 설정으로. 메뉴에 새 타일을 늘리지 않기.
- 🧭 **낚시 강요 없애기 (12-01 밤 · 조돌맹 「사냥만 · 농사만 하고 싶은 사람도 · 억지로 낚시하게 만들지 말자」)**:
  - ⚔️ 마을 들판 몬스터: EAST.VF {w 숲속 빈터 [214,86] Lv1 · m 산기슭 언덕 [250,86] Lv10 · v 눈꽃 언덕 [341,86] Lv25} · 구름 위 들판 엔진 그대로(CFM · cfPos VQ 분기 · celFieldUpdate · celAttack · rcHurt → vfDown) · client VFX.f (VF는 이미 다른 표 이름이라 VFX) · vfTick(render) · vfHud(#vfHud) · vfXp(용사 경험치 화면) · 그림은 VF_ART {w:l, m:d, v:i}. server VF_KEYS · CF_KINDS w/m/v [이름, 체력, 공격, 칩, 정수, 장비, 골드] · cf_join(구름 위 아니어도) · vfHit(용사 무기 cap · 칩 · 보통 장비 mkItem(VF_TIER) · 골드는 VFG에 모아 20초마다 dgold) · consistency VFK.
  - 🌾 새벽 들녘 농장: EAST.FARM [295,85] · 밭 16칸 prop fbed(사람마다 자기 밭으로 그려요 · farmBedDraw) · 팻말 fsign · farmNear(nearAction0 맨 앞) · farmSheet · server farmMsg (farm_get/plant/harv/slot/cut · 골드는 서버가 dgold · s.farm 보존 목록) · FARM_C 11종 (client · server 같게 · consistency) · 나무는 열매 3개까지 모여요 · 밭 3칸 → 16칸 farmSlotCost 2000×2.2^(n-3) · 농장 Lv farmNeed 60L^1.8 · 시험 서버 TEST_FARM=1이면 300배 빨리.
  - 첫 걸음 FSTEP 한 단계(낚시 · 사냥 · 농사 무엇이든 1번) · firstGuide 끔 · actN() = 낚은 수 + 들판 처치 + 농장 Lv×20 (메뉴 · 장소 칩 열림) · huSeen 용사 Lv5도 · hfOpen HF_LV [1,5,10…40] 용사 Lv으로도 사냥터 열림 · 첫 탈것 달팽이는 용사 Lv5 · 농장 Lv3도 (server ride_gift).
- ⚖️ 12-01 밤 밸런스 (조돌맹 「판단해서 조절」): 농사는 한 칸 시간당 무 1.2천 → 복숭아 1.8만 (FARM_C 판값 올림 · 밭 칸 값 1000×2^(n-3) · 16칸 410만) · 들판 경험치 [8,8,12,40,400]×{w1 · m4 · v8} · 첫 탈것 달팽이 기준은 용사 Lv8 · 농장 Lv6 (손맛 도감 30종과 비슷한 시간). 기준: 손 낚시 연못 시간당 ~1만 · 달빛 호수 ~100만 · 농사는 놓아 두는 만큼 그보다 낮게 · 들판 사냥은 같은 단계 낚시와 비슷하게.

## 🔇 2026-12-01 밤 (조돌맹)
- 누를 때 소리 없앰: Snd.sfx에서 tap · page · ui · back · no는 바로 return (게임 소리만). 새 UI 소리 만들지 않기.
- 탈것 창 소리 반복: rideSheet가 ride_get → 대답 → rideSheet → ride_get 끝없이 → rideSheet(re)면 안 물어요.
- 📚 도감은 도감관(PLACES lib)에서만 · 화면 아래 #bDex 숨김.
- 🐾 마을 동물 길 찾기: catBfs(칸 BFS · 물 · SOL 피함) → catNewDest가 갈 수 있는 칸만 골라 a.path · catPathStep. 배 타기는 이제 거의 안 해요.
- ⚔️ 들판 몬스터 m · v 체력 · 공격 낮춤 (Lv10 / Lv25로 1분에 13마리 · 죽음 3번쯤) · w 공격 조금 낮춤.
- ⚔️ **꿈의 문 사냥터 함께 보기** (2026-12-01 · 조돌맹 「언제나 같은 몬스터 · 서버 데이터 가성비」): server HSF[fi] (HSF_N 9마리 · 12초 뒤 다시 · 체력 공식은 HF_T · HS_ABY · red/난이도는 체력에 안 들어가요) · hsMsg hs_join/leave/hit/boss/who · 'hsj' 목록 · 'hsu' 0.5초 묶음 {h 체력, k 쓰러짐+몫 id, n 새로} · 처치 몫 HKC → hunt_kill은 몫이 있어야 보상 (r · el · b는 서버 것). client HSX · hsOn(온라인 · 레이드 아님) · hsMk(씨앗으로 자리 · 물고기) · onHfMsg · hsTick(피해 0.4초 묶음 · 목표 채우면 hs_boss) · 쉴 땐 hx/hy 둘레를 시각(Date.now)으로 돌아요(화면마다 같게). 혼자 모드 · 레이드는 예전 그대로. hpos는 이제 같은 사냥터 사람에게만 · 0.5초 (예전엔 모두에게 0.3초). 들판 cfh도 0.4초 묶음(b). 점검 tests/hunt_share.py (Actions에서도) · consistency HF_T. 서버 이름 HS/hsPub/onHsMsg는 예전 핫스팟이라 hsf*/onHfMsg로.
- 혼자 모드 = 서버 없이 그 기기에서만 (0.0.0.0으로 열거나 연결이 안 될 때) · 사용자에겐 거의 안 보여요.

## 💰 2026-12-02 돈 = 다음 물가 (조돌맹 「초반 감성을 끝까지 · 뺄 건 과감하게 · 판단해서」)
- **원칙: 골드는 낚시(· 사냥 · 농사)로 벌어서 다음 물가를 여는 데 써요. 순위 · 대회 · 깃발 보상으로 골드를 주지 않아요.** 새 보상은 칭호 · 상자 · 강화권 · 뽑기권으로.
- server prizeG는 늘 0 (어제의 낚시왕 · 주간 대회 · 깃발 · 황금 깃발 · 성실 보상 WH · 반려 선물 CP_RWS · 반려 탐험 CPX) · ISF/ISB_PRIZE 0 · 0이면 changeBag 안 불러요.
- ⛵ 안개 섬 첫 뱃삯 ISLE_FARE (오후에 1,500만으로) = server GATE_PRICE[6] · GATE_SD[6] 15 (달빛 호수 손맛) · boardBoat에서 askConfirm.
- 🗺️ 동쪽 물가 EZ_G [2천만 · 3천만 · 6천만 · 1.2억 · 2억] (EAST.R 순서 숲 · 산 · 들판 · 눈꽃 · 사탕) · server 'ez_get'/'ez_open' (서버가 골드를 빼요 · s.ez 보존 목록) · client ezS/ezHas/ezReg/ezSheet/ezGot · startCast는 x≥OLDW면 지역 열림 확인(산호 군도 23은 그대로 자유) · 통발 EZ_ZR · 점검 tests/ez_check.py (Actions에서도) · consistency EZ_G · 섬 뱃삯.
- 🏮 등불 빛 사이 기다림 없음 (knCd 0).
- **같은 날 오후 더 (조돌맹 「10시간도 짧아 · 3배 미끼도? · 오른쪽 큰 맵 · 하늘섬까지 확장 · 추천 다 진행」)**: ISLE_FARE 1,500만 · EZ_G [3천만 · 6천만 · 8천만 · 2억 · 4억 · 5억(🐚 산호 군도 · startCast z 23) · 7억(☁️ 천상계 구름 문 · skyGateSheet ⑤ · server cel_in은 s.gin이나 ez 6 필요)] · EZ_NM(i) · 앞 물가 15~50시간쯤. **물가를 더 늘리면 EZ_G 끝에 붙이고 client · server · ez_check 같이.** 상점 미끼 BAIT_SHOP 없음 (12-02 밤 · 상점은 물고기 팔기만 · 미끼 버튼은 가진 미끼 · 효과가 있을 때만). 📒 이야기 = 할아버지의 낚시 일지 (STORY.md) · tests/ez_check.py가 일지 쪽 창 · 정원 샘 엔딩 · 정원지기 없음도 봐요. ride_check는 산호 석호 낚시 전에 S.ez를 열어 둬요.
- 🧹 없앤 것 (코드는 남기고 입구만 막음 · 다시 꺼내지 않기): 🎰 은비랜드(건물 · ebMsg는 eb_info만 · ebn) · ✨ 명품관(openLux · 치장 상점 버튼 · PLACES 칩) · 🔨 경매(auc_bid · openAuc) · 👑 1위의 응원 · 축복(cusOf 0 · cus_set/cbl 거절 · enhCU null) · 응원 상자 supBox · 손맛 왕 세금 KT_TAX_OFF · 용사 1위 통행세 hunterTax 0. 사냥 칩 → 정수(ess_chip)는 그대로.
- 🧭 12-02 낮: 첫 걸음 안내 한 줄 · 이모지 없이 (#hint 작게) · 미니맵 84×60 · 🏘️ 오늘의 마을 일 없앰 (jtaskCheck · vdayTry return · 오늘 창 칸 뺌) → #qpanel = 일지 다음 쪽 할 일 한 줄 (questTick · 누르면 나그네 GUIDE · 설정 「길 안내」 S.qOff). **화면 글엔 이모지를 아껴 써요 (조돌맹 「가독성」).**
- 🌅 12-02 첫 화면: 제목 「물결마을」 하나 · .tsub 한 줄 · 저녁 호수 배경(#title 그라데이션 + ::after 물결 · 달 반사) · 칸 이름 아이디/비밀번호/초대 코드 (괄호 없이) · 로그인 알림 글도 아이디/비밀번호로 (server 메시지 같이). 로컬 서버는 페이지를 처음에 캐시(pageBuf)하니 index.html 고치면 서버를 다시 켜고 스크린샷.
- 🍃 12-02: 손맛 모드 없앰 (slowOn false · #bSlow 안 보임 · server slow_got 무시).
- 🐱 12-02: 누릉이가 따라다니다 겹치면 좌우로 떨던 것 → nurungStep이 a.face 대신 a.side(26px 넘게 벗어날 때만 바뀜)로 설 자리를 정해요 · ez_check가 떨림 횟수를 봐요.
- 🛠️ 12-02: 운영자(me.admin)는 ride_get 때 탈것 12종 모두 ★5 (미리 둘러보기). 운영자는 isAdmin으로 낚시터 · 동쪽 물가 잠금도 없이 낚아요 · 🧪 시험 탭 순간 이동(동쪽 새 땅 · 꿈의 문 · 구름 문 · 산호 군도 · 🌾 농장 · ⚔️ 들판 3곳 farm/vfw/vfm/vfv).
- 🌾 12-02 「농사만 · 사냥만 하는 사람도 · 다 진행」: FARM_C 17종 (Lv19 포도나무 · 22 찻잎 · 26 인삼 · 30 연꽃 · 35 별빛 수박 · 40 달빛 복숭아나무 · client · server 같이) · 작물 도감 F.d · 황금 작물 F.g (FARM_GOLD 4% · 5배 · 나무 열매 제외 · 밭 창 위 줄). 일지 KN_ALT (쪽마다 [용사 Lv, 농장 Lv] · k[4] = 낚시 원본 · knAltOk/knAltTxt · knPath로 길 안내 한 줄은 내가 주로 하는 놀이) · ☁️ 구름 문 EZ 6은 골드만(3억 · 안개 섬 · 앞 물가 조건 없음). 👑 이번 주 손맛 왕 (server s.wsd {w,n} 보존 목록 · rosterCache wsd/wsk · wsdOf · sdKing.w) · 🚩 FLAG_CAP 3 · 🏅 주간 대회 지난주 우승자 · 어제 낚시왕(V.dkLast.k)은 쉬어요.
- 🌱 12-02 오후: 농장 경험치 = 기른 시간 (C[3]/2 · 나무는 열매마다) · 예전 판값/10은 Lv40이 닷새 · 이제 하루 3번 들르면 Lv20 2주 · Lv40 두 달쯤 (밭 16칸 × 시간이 상한이라 헤비 유저도 못 당겨요) · 5레벨마다 enhPack C/B/A · 10레벨마다 탈것 뽑기권 · 🌾 이번 주 농부 왕 (server s.wfx 보존 목록 · roster wfx · xKingPub o.fk · 손맛 왕과 같은 사람 빼고 · client isXKing('fk') 이름표 🌾). 시간 계산은 `tests/farm_math.py` (FARM_C · 경험치를 바꾸면 같이 고쳐서 돌려요).
- ☁️ 12-02: 구름 문은 통행 값(EZ 6 · 3억) 또는 용사 Lv40 (들판 사냥 골드는 v 들판 시간당 30만쯤이라 3억은 사냥만으론 너무 멀어요 · server cel_in · client skyGateSheet ok5).
- 🐱 12-02: 가끔 뜨던 저장 거절 「판 것보다 골드가 많이 늘었어요」 원인 = 마을 고양이 인사 선물(CAT_GIFT)이 화면에서 골드를 더했어요 → 골드 없이 선물 말만. 서버는 이런 거절 때 '골드 점검' {g0,g1,soldValue,rev} 를 로그에 남겨요. **화면에서 S.gold+= 하는 새 코드 금지 (온라인이면 서버가 주기).**
- 🌾 **새벽 들녘 통째로 (2026-12-02 · 조돌맹 「16칸밖에 없다니 · 큰 맵 하나를 통으로 · 전부 쓰고 꾸미라고」)**: 새벽 들판 남쪽 풀밭 전체 FL {x0 268, x1 322, y0 78, ~coast} 가 사람마다 자기 들녘 (내 화면엔 내 것만 · 남의 들녘은 안 보여요). F.p는 이제 {"x,y": 작물} (예전 배열 16칸은 farmFix/farmOf가 같은 자리로 옮겨요) · F.n 기르는 자리 FARM_N0 24 공짜 → FARM_MAX 300 (farmSlotCost 10만+1만씩 · 최대 300만) · 꾸밈 F.o [[id,x,y]] = 내 섬 ISL_OBJ · 그림 islObj/islGnd 그대로 · F.inv 가방(치우면 돌아와요) · 꾸밈 땅 400 · 물건 200까지 · 꾸밈은 안 막아요(밟고 지나가요). 🌱 걸으며 심기(FD.walk · 0.5초씩 모아 farm_plant xy) · 거두면 다시 심기 F.rp · 익은 작물 곁 5×5 한 번에 거두기 · #fHud 들녘 안내 줄. ⚖️ **오늘 들녘 기운** F.dd {d,m} · farmBud(L)=8000+800L 분까지 그대로 · 넘으면 경험치 0 · 값 ½ · 두 배 넘으면 ⅕ → 땅을 넓혀도 Lv40은 가장 빨라야 44일 (farm_math). 서버는 'farm' 응답에 d(바뀐 것만 · p 델타 · o는 바뀔 때만) · 처음 farm_get만 통째로. 바다를 바라보면 들녘 버튼을 안 띄워요 (낚시 먼저). 점검 tests/farm_check.py (Actions · 서버 TEST_FARM=1).

## 🎣 2026-12-02 저녁 · 사냥 · 농사 없앰 (조돌맹 「둘 다 빼 · 들녘은 쉼터로 각자의 공간처럼」)
- **물결마을은 낚시 하나.** 사냥 · 농사를 다시 꺼내지 않아요 (새 놀이는 낚시를 더 편하게 하는 쪽으로).
- 사냥: client `HUNT_OFF=1` (TS 바로 위 · genWorld보다 먼저) · huDisc/huSeen 늘 false (꿈의 문 안 보임) · vfTick · vfsign 없음 · realmFieldTick fF '' (천상계 들판 · 수호자 없음) · server `HUNT_OFF` (alReady 옆) · hs_join · raid_q · cf_join · pk_join 거절 (운영자만). 코드 · 운영자 시험 탭 사냥 묶음은 남김. 가진 장비 · 칩은 그대로 (압수 안 함).
- 구름 문 · 나그네 부탁: 예전 용사 Lv30 → 「⛰️ 물결 산」 물가(ez 1) (server alReady = admin · gin · ez 1 · client skyGateSheet ok1 · sgSeen · skyHint) · 용사 Lv40 통행 면제 없앰.
- 일지: 5쪽 「숲의 문」 → 「안개 섬」(ISLE_IDS 손맛 10종) · KN_ALT [] · knPath 0 · FSTEP 낚시 한 번 · actN = 낚은 수. 첫 탈것 달팽이는 손맛 도감 30종만.
- 💠 정수: 사냥 우두머리 대신 sfAdd가 새 출발(S2ON) 뒤엔 정수 ×2 (손으로 낚은 반짝 · 전설 · 신화 · 하늘 · 구름 물고기).
- 🏡 내 쉼터: 새벽 들녘(FL)은 각자의 쉼터 · farmCanCrop false · server farm_plant 거절 · 'farm_clear'(다 자란 건 거두고 나머지 비움) · 거둬도 다시 심기 없음 · 농부 왕 o.fk null · 쉼터 창(farmSheet)은 꾸밈만 + 남은 작물 정리 · #fHud 「내 쉼터 · 꾸미기」. F.o · F.inv 꾸밈은 그대로.
- 점검: smoke (꿈의 문 안 보임 · 들판 몬스터 없음 · 심기 없음) · tests/farm_check.py = 쉼터 점검 · ez_check 일지 5쪽 · 쉼터 정리 · Actions에서 hunt_share 뺌 (파일은 남김).

## 🌅 2026-12-02 저녁 · 새 출발은 모두 처음부터 · 업데이트 소식 없앰 (조돌맹 「초기화하면 모든 것 · 도감이나 뭐든」)
- seasonReset: 남는 건 이름 · 비밀번호 · 머리/피부/옷 색 · 지명된 테스트 칭호(t_tester) · 서버용 rn/cmp뿐 (이웃 마을 이름 vg도 지움). 도감 · 골드 · 가방 · 강화 · 탈것 · 쉼터 꾸밈 · 일지 모두 처음.
- seasonGo: S2_RESET_V에 마을 기록을 모두 더했어요 (낚시왕 · 주간 대회 · 신기록 · 첫 신화 · 기금 · 결혼 · 일지 끝(wend) · 눈사람 · 기부 · 배 · 섬 · 마을 목표 · 손맛 왕 마을 · 통발 · 등불 등). vDefault에 있는 건 처음 값으로, 없는 건 지워요.
- 점검: 운영자 op 'adm' launch at 지금 → 9초 뒤 다시 들어오면 season 4 · 골드 60 · 낚은 수 0 확인함 · 새 출발 뒤 서버에서 smoke 통과.

## 🧹 2026-12-02 저녁 · 한 번 더 모두 처음부터 · 가방 단순하게 (조돌맹 「오천억 어디서? 아예 초기화 · 장비 · 반짝 · 치장 별 칸 없애 · 물고기 이름」)
- 5,000억은 예전 「🏆 강화 1위 위로」(TOPC)였어요: 새 출발 때 V.cmpTop이 지워져 다시 뽑혔고(리치맨 +7) 접속하자 들어감 → topCGive 바로 return · 예전 고장 보상 COMP · 물결호 ark_ref도 꺼요 · seasonReset은 cmp도 비워요. **옛 선물 · 보상 코드는 다시 켜지 않기.**
- 🧹 모두 처음부터: server RESET_V 5 (openV = max(새 출발 4, RESET_V, V.rsN)) → 배포하면 서버가 켜질 때 저절로 한 번 더 seasonGo (지금 모두 지워져요). 다음에 또 지우려면 운영자 🏠 운영 「🧹 모두 다시 처음부터」(두 번 확인 · op 'reset_all' → V.rsN = season+1) 또는 RESET_V 올리기. season 번호는 이제 5부터 (S2ON · 비교는 모두 >=라 괜찮아요).
- 🎒 가방: 탭은 물고기 · 물건 · 꾸미기 셋 (⚔️ 장비 · ✨ 반짝 탭 없앰 · bagTab sh/gear는 fish로) · 반짝 물고기는 있을 때만 물고기 탭 아래 · 꾸미기의 치장 별 칸(cupHtml) 안 보임 (이미 올린 별 효과는 그대로) · 물고기 칸은 4줄 + 이름 (.bgrid2 · .bcl b).
- ride_check: 같은 탈것이 ★5를 넘으면 더 안 쌓여서 10번 뽑기 합이 10보다 작을 수 있어요 → 점검이 그걸 봐줘요.

## 💰 2026-12-02 저녁 · 강화는 골드로만 · 수족관 · 집 꾸미기 없앰 (조돌맹)
- 강화: 한 번에 ENH_GOLD(L) 골드만 (client · server 같은 식 · consistency ENH_GOLD) · 성공하면 바로 +1 · 실패해도 안 떨어지고 ENH.K번 실패하면 다음은 확정 · 별 · 강화권 · 꿈의 정수 · 별의 조각 · 도전 강화 없음. 평균 누적 +1 1천 · +5 4만 · +10 220만 · +15 5천만 · +20 7.6억 · +25 92억 · +30 980억. 예전 방식은 enhRoll0(안 써요).
- 강화권 들어오던 곳은 모두 멈춤 (출석 · 낚시 점수 · 켜 두기 · 다시 왔어요 · 반짝 조각(lifeEvent 없음 · server 'life' 무시) · giveTk return · sfAdd return) · 강화 상자 enhPack = 골드 PACK_G {S 100만 · A 20만 · B 5만 · C 1만}. 지갑 줄(walletTick) 숨김 · 가방 강화권/조각 · 오늘 창 강화권 · 구름 상점 정수/강화권 줄 없앰.
- 예전 보상 글(서버가 보내는 「강화권 +n」 등)은 client noTk()가 toast · showBanner에서 그 말만 빼요. **새 보상 글에 강화권 · 정수 · 별 · 조각을 쓰지 않기.**
- 강화 단계 글: 걷는 속도 · 「신의 후광 · 바다의 신」 → 물결 후광 (종교 말 없이).
- 🐠 수족관: 축제 광장 aqua 건물을 안 지어요 · 메뉴/길 안내에서 빠짐 (openAqua 코드는 남김). 🏠 우리 집 꾸미기: 집 문 · PLACES home은 동물 친구 · 반려동물만 (myhome → openPetsOverview · openHome 코드는 남김).
- 🛠️ 운영자 도구 정리 (2026-12-02 저녁 · 조돌맹 「안 쓰는 건 없애고 쓰는 것만」): 🏠 운영 = 새 출발/모두 처음부터 · 초대 코드 · 백업 · 자주 쓰는 도움 · 테스트 개척 주민/실명 · 봉인된 문 / 👥 유저 = 친구 고르기 · 현황 · 빼내기/소환/가기/끊기 · 위치 · 배낚시 / 🎁 선물 = 골드 · 물건 · 치장 · 물고기 / 📣 마을 = 공지 · 자랑 · 화면 오류 · 편지함 / 🧪 시험 = 순간 이동 · 천상계 · 이야기 · 나에게(골드 · 구름 방울 · 길잡이 미끼) · 강화 단계/펫/통발. 뺀 것: 사냥 묶음 · 가장 높은 곳 · 구름 위 오픈 날짜 · 강화권/정수/칩 · 가구 · 사냥 장비 · 섬/집 크기 · 직업 기술 초기화 (admClick 처리 코드는 남겨 둠).
- 🪑 12-02 저녁: 벤치에 앉으면 sprite 0~18줄 + 신발 2줄만 (다리 짧게) · 벤치(칸+15) 뒤에 그려요(drawables y P.y+4) · 그림자 없음 · 겹쳐 그리는 것들은 P.y+1 기준. 🎣 낚은 뒤 P.dir='down'을 없앴어요 (다음에 던질 때 방향이 바뀌던 원인 · 물고기 든 모습은 drawHoldAt이 앞모습). ☂️ 은행잎 우산(k_bigginkgo)은 손에서 올라간 손잡이 + 둥근 지붕 (bigCosDraw).

## 🐴 2026-12-02 밤 · 탈것 마구간 · 가방 탈것 칸 · 도트 간판 (조돌맹 「뽑는 건물 · 모두 구경 · 메뉴 간소화 · 옛날 도트 감성」)
- 🐴 탈것 마구간: buildings id 'ride' [36,21] 3×3 (buildHouse kind 'ride' · 건초 차양 · 반문) · 문 → rideShop() (뽑기 + 「마을 사람들의 최근 뽑기」 RLOG_C) · 메뉴 탈것 타일 없앰 · rideSheet는 마구간/가방으로 돌려요.
- 👀 같이 구경: server RLOG (최근 12번 · ride_get/ride_pull 응답에 log) · 뽑으면 broadcast 'ride_show' {n, g:[[id,등급]]} → client RSHOW · rideShowDraw (마구간 지붕 위 판 · 영웅 이상은 빛 · 가루).
- 🎒 가방 「탈것」 탭 (rideOwnHtml · 고르기/내리기 · 못 만난 탈것 흐리게).
- 🪧 도트 간판: SIGN_K (건물 → 아이콘 + 이름) · SIGN_ICON 12칸 픽셀 그림 · signImg 캐시 · bSignDraw = 문 왼쪽 매단 나무 간판 + 지붕 앞 이름판. 새 건물엔 SIGN_K 한 줄.
- 🐴 12-02 밤: 탈것으로 건물 · 나무 위에 겹친 채 내리면 갇히던 것 → rideUnstick (update 맨 앞 · 0.25초 뒤 가장 가까운 빈 땅으로) · 겹친 동안 던지기 막음(startCast) · 그림은 건물 위로(drawables y +1e6).
- 🧪 테스트 중 안내 (12-02 밤 · 조돌맹): server V.tnOff (없으면 켜짐) · login_ok tn · op 'tn' 켜고 끄기(🏠 운영 「🧪 테스트 중 안내」) · broadcast 'tn' · client TESTN · testNotice() 접속 때 한 번 창. ⚠️ season이 이미 5라 「🌅 지금 새 출발」(op launch)은 「이미 새 출발했어요」로 막혀요 → 진짜 시작은 「🧹 모두 다시 처음부터」 + 테스트 안내 끄기.
- 🏷️ 12-02 밤: 이름표는 탈것 높이(ME._rh · o._rh)만큼 올려요 (탄 사람을 가리던 것) · 왕 이름표 글은 「👑 손맛 왕」 · 「✨ 반짝 1위」 · 「🌊 월척 1위」만 (「새로 n종」 같은 숫자 뺌 · 동상 · 내 정보도). 메이플 월드 따라 하기는 안 해요 (조돌맹).
- 🧹 12-02 밤 (조돌맹 「자동낚시 · 의뢰 · 도토리 다 없애」): AFK_OFF 1 (startAfk 막음 · #bAfk 안 보임) · 강화 단계 표 ENH_MILE에서 +8 자동 낚시 · +20 자동 낚시 글 뺌 · 교환소 📜 의뢰 탭 없음 (openReq → 게시판) · 행사 게시판 탭은 행사 · 기록만 (레이드 모집 · 주간 목표 · 도토리 상점 · 마을 발전 없음 · hubTop 도토리 칸 없음) · 오늘 창은 이번 주(배낚시 · 안개 조각) + 내 재화(골드 · 안개 조각)만 · noTk가 도토리 · 🌰 보상 글도 빼요.
- 🎵 12-02 밤: 낚시 음악은 낚시를 멈추고 15초까지 그대로 (FISH_BGM_T · 다시 던질 때마다 처음으로 돌아가던 것) · 🐴 탈것이 울타리도 넘어요 (안 연 낚시터는 startCast가 막아요 · ride_check도 바꿈) · 🐴 #rideBtn 내리기/타기 (화면 아래 가운데 · 건물 위에선 못 내려요) · 📷 사진은 폰 해상도로 (픽셀 또렷 + 글자 층 tcv) · 🖼️ 내 그림 메뉴 · 떠돌이 화가 없앰 (painterNear null) · 펫 글에서 강화권 · 자동 낚시 · 손맛 모드 말 뺌 (PET_SKILL · LV_RW · CPX 「다녀온 이야기」 · CP_RW 「골드 상자」).
- 🔹 12-02 밤 (조돌맹 「안개조각도 없애자」): 재화는 골드 하나 · server shardRoll 0 · IG_SH/LAMP_SH 0 (navCost 0) · 섬 상점 sh 0 (pvIsle · pvLocal) · 통발 섬 칸 shard → pearl · 등불 소원 공짜(서버가 하루 한 사람 하나) · 섬 장비 · 묘목 · 결혼반지 조각 값 없음 · 오늘 창 · 재화 창(CUR는 gold만 · curFirstTick return)에서 뺌.
- 🐴 12-02 밤 (조돌맹 「너무 쉬워 · 확률 낮추고 천장 없애」): RIDE_RATE [78, 18, 3.5, .45, .05, 0] (client · server) · 천장(RIDE_PITY) 안 써요 (server rideRoll · 마구간 글).
- 💰 12-02 밤 골드 하나 점검: server tradeRule — 골드만 주는 교환 안 됨 · 받는 물고기/물건 값(fishPrice · ITEM_NPC)의 3배(최소 3천)까지만 골드 · 🕵️ susCheck(저장 한 번에 신화 > 1+분/20 · 전설 > 3+분/3이면 막지 않고 운영자 「화면 오류」에 '의심'으로 적어요). 남은 구멍: 물고기를 화면이 정해요(서버 검증 없음) · enhSell 1+.25×강화(+10 ×3.5) 복리.
- 🎣 12-02 밤 손맛 (조돌맹 「이제 낚시뿐 · 실제 낚시처럼」): 챔질(hook) 물보라 · 살짝 흔들 · 진동 · 줄다리기 중 reelBob()(찌가 물고기 따라 좌우로 끌리고 감을수록 내 쪽으로 · 점프 땐 들려요) · 낚싯대 끝이 당기는 힘만큼 휘어요(tip0 → tip) · 물속 물고기 그림자 + 꼬리 · stepReel r.hap 진동(당길 때 툭툭 · 달릴 때 드르륵 · 팽팽하면 길게 · 안드로이드만, 아이폰 사파리는 진동 없음) · 끌어올릴 때 F.from = reelBob 자리.
- ☁️ 12-02 밤: 하늘낚시는 달빛 호수(zone 5)를 연 뒤부터 (client skyOpen · skyCanCast가 막고 1분에 한 번 안내 · server sky_got도 zones 5 확인 · 운영자는 늘) — 탈것이 울타리를 넘게 되면서 처음부터 북쪽 끝에 갈 수 있게 돼서.
- 🎨 12-02 밤 (조돌맹 「팬톤 2027 Aqua Splash 14-4812 TCX로」): CSS --aqua #9edce6 · --aqua-d #5fb3c1 · --aqua-ink #1d4f58 · 기본 버튼(.btn) · 고른 탭(.tab.on)은 아쿠아 · 바탕 탭 · 고스트 버튼 #e6f5f8 · --paper-2 #eef8fa · --line #cfe8ee · --sky = 아쿠아 · body · theme-color · manifest #c6eaf0. **새 UI 색은 --aqua 계열로.** 분홍(.btn.pink)은 「사기 · 중요한 것」에 그대로.
- 🚶 12-02 밤 (조돌맹 「기본 마을에 길 막는 게 너무 많아 · 벌꿀 · 팻말 없애」): genWorld prop()에서 barrel(벌집) · sign(팻말)은 안 만들어요 · 가로등 · 벤치 · 쓰레기는 지나가요(SOL 아님) · HIVE_AT [] · 꽃배 벌집 없음 · 왕의 마을 「발밑에 벌집」 버튼 없음 · 주인 없는 낚시터 깃발은 안 그리고 깃발 버튼도 안 떠요 (낚시 버튼을 가로채지 않게) · 명예의 전당 탭은 손맛 · 주간 · 반짝 · 거대 · 강화만 (용사 · 은비랜드 · 마을 기여 뺌).
- 🎟️ 12-03 (조돌맹 「주간 우승 강화 상자(특)은 뭐지」): 「강화 상자」 보상은 모두 🎟️ 탈것 뽑기권으로 (server enhPack = PACK_TK S3 · A2 · B1 · C1 · 글의 「강화 상자」→「선물」) · 어제의 낚시왕 · 깃발(하나마다 1) · 황금 깃발 3 · 반짝 챕터 9 · 반려 레벨 선물 · 주간 우승은 칭호 + 뽑기권 2 · 화면 글도 같이. **새 보상은 골드 아니면 뽑기권 · 칭호로.**

## 🪧 2026-12-03 새벽 · 이웃 마을 땅 → 내 땅 (조돌맹 「한 명의 땅 · 팻말엔 아이디 · 여기까지 내 구역 느낌 · 바라보는 칸 미리보기 · 맵 구조물 다 주기 · 방명록만 · 통발 느낌」)
- 동쪽 큰길 남쪽 땅 6곳(EAST.VPLOT)은 **한 사람의 땅** · 촌장 · 주민 · 마을 Lv · 금고 · 주간 대항 · 박물관 · 잔치 · 꽃 물주기 없앰. server V.vgl 키 = 주인 이름 {s, ch, chn, it:[[ISL_OBJ id, dx, dy]], gb, vis, vn} · 예전 마을 땅은 vgL()에서 한 번 옮겨요 (V.vgv2 · VG_OLD 비슷한 꾸밈으로). 메시지 vl_claim(한 사람 한 곳) · vl_put/vl_del(주인만 · 가방 farmOf(s).inv에서 빼고 넣어요 · 'farm' d.inv 보냄) · vl_visit · vl_gb · vl_gb_get · vl_leave(꾸밈은 가방으로).
- 꾸밈은 쉼터와 **같은 가방 · 같은 ISL_OBJ** (ALOF 제외) · 밟고 지나가요 (SOL 없음 → 나무 놓을 때 튕기던 것 없어요). 마을에 있는 것들 추가 (client · server ISL_OBJ 같이): mtree · msakura · mteal · mautumn · mrock · mcrys · mflower · mreed · mlamp · mbench · mfence · mh0~3 (mapObjDraw · 마을 그림 그대로). 울타리(fence · wfence · mfence)는 옆 · 위아래 이웃 따라 저절로 이어져요 (mapObjDraw.nb) · 우물 · 덤불 그림 다시.
- 그림: vgGround(살짝 밝은 바닥 · 깎은 풀 가장자리 · 조약돌 · 네 귀퉁이 말뚝 · 땅 꾸밈) · vgDrawables(물건 · 팻말 vgSignDraw = 나무 팻말에 주인 이름 · 빈 땅은 「빈 땅」 · 입구 길 왼쪽 a+8.5) · 내 땅 안에선 바라보는 칸 점선 · 놓기 모드(FD.deco + FD.pin)면 흐린 미리보기 (초록 = 놓을 수 있음 · 빨강 = 안 돼요 · 노랑 = 치우기). 쉼터 놓기도 같은 미리보기.
- 팻말 창 = 방명록 하나 (+ 주인은 꾸미기 · 땅 내놓기). farmSheet(sel, pin)이 pin이면 「🪧 내 땅 꾸미기」. 점검 tests/plot_check.py (Actions에서도).
- 🚧 12-03 (조돌맹 「시냇가 우측도 울타리로 · 길을 열면서 하나씩 · 내 시간으로 성장 · 어뷰징 불가」): 탈것은 예전 마을 울타리를 **달빛 호수(zone 5)까지 문을 다 연 뒤에만** 뛰어넘어요 (ridePass FENCE_SET · 운영자 예외) · 헤엄 탈것(고래 · 거북 · 신화)도 안 연 낚시터(1~6) 물로는 못 들어가요. ride_check가 둘 다 봐요.

## 🐟 2026-12-03 새벽 · 물고기 2.0 · 값은 처음부터 (조돌맹 「물고기가 서로 닮고 이름만 달라 · 크기 · 머리 위로 어마어마하게 · 물음표 값 별로」)
- 물고기 그림은 f2Build (index.html 「물고기 2.0」 블록 · buildArt 아래): f2Gene = 이름(F2_KIND 정규식 → 종류 40가지: 붕어 · 잉어 · 비단잉어 · 금붕어 · 메기 · 쏘가리 · 참치 · 청새치 · 상어 · 귀상어 · 고래상어 · 고래 · 범고래 · 가오리 · 해마 · 오징어 · 해파리 · 개복치 · 아귀 · 쏠배감펭 · 용 …) + 이름 낱말(F2_KEY: 황금 · 은빛 · 무지개 · 노을 · 달빛 · 별 · 안개 · 유리 · 얼음 · 반딧불 · 오로라 · 벚꽃 · 이끼 · 사탕 · 단풍 · 왕관 · 뿔 · 토끼 귀 · 털모자 · 하트 · 사슴뿔 …) + 예전 spec 색 · 무늬(pat) + 씨앗 → 몸 · 지느러미 · 꼬리 · 입 · 수염 · 눈 · 무늬를 한 칸씩 그려요. 해마 · 해파리 · 오징어 · 가오리는 따로 (f2Seahorse/Jelly/Squid/Ray). 갑각류 · 조개 · 성게 등(F2_OLD)과 LEGEND_ART는 예전 그림.
- 크기 = 실제 길이(F2_SZ: 4cm 12px · 30cm 25px · 120cm 40px · 500cm 66px · 1500cm 98px) × 종류 L × 전설 1.18 · 신화 1.3 (최대 150px). fishCan이 f2Build를 써요 · 들어 올릴 때(drawHoldAt) 실제 크기 그대로 × 이번 개체 길이 비율(.8~1.4). 떠오르는 작은 그림(floats · 놓아준 물고기)은 fishMini로 줄여요 · 도감 칸은 CSS로 맞춰요.
- 값은 처음부터 보여요 (soldKnown 늘 true · 낚은 말풍선 holdHtml에 골드). 물고기 그림을 손볼 땐 /tmp가 아니라 이 블록을 고치고 여러 종을 한 장에 찍어 비교해요.

## 🎣 2026-12-03 새벽 · 낚싯대 한 자루 (조돌맹 「필요한 건 낚싯대 한 자루 · 기능은 강화 · 모든 건 돈 하나 · 나머진 치장」)
- **기능은 낚싯대 강화 하나.** 찌 · 미끼 · 릴 · 섬 장비 단계 gl(k) = 1 + 강화 5단계마다 (+20이면 모두 5단계) · 방수 등불 lampLv = 강화/4 · 섬 물고기 조건 글(needText)은 「낚싯대 +n 필요」 · 강화 단계 표 ENH_MILE에 「찌 · 미끼 · 릴 n단계」 · 통발 · 사냥 · 깃발 줄은 뺌.
- recalc: 도감 쪽 보너스 · 함께 접속 · 연속 손맛 · 휴식 · 치장 낚싯대 효과(ROD_PERK · rodPerkTxt '') · 응원 · 손맛 왕 · 따라잡기 · 펫 재능/동반 · 먹는 버프 · 치장 별 · 운세 · 분수 · 축복 · 마을 잔치 · 지역 행사 = **모두 꺼요** (jobMods · fortMods · fountMods 안 불러요). sellPrice = 값 × 강화 × 시장 특가만 (정복 +10% zoneSell 1 · 단골 · 열매 · 축제 없음). 미끼 효과 없음 (rollMods 전설 기본 .12 · 전설 시간 ×4 · 희귀 시간 ×2) · 미끼/먹기 버튼 · 미끼 줄(#itpill) 숨김.
- server shinyP = 강화 단계(18 · 28 · 36)만. 
- 운세(파도 할멈)는 재미로만 (FORT 효과 {}) · 분수는 반짝이기만 · 펫은 모습만 (재능 CP_TAL [] · 탐험 숨김 · 「함께여서 좋은 점」 글 · cpBig 없음).
- 없앤 것: 공방(PLACES forge에서 craft 칩) · 통발(놓기 버튼 · placeTrap · server trap_set 거절 · 치장 상점 통발 탭/상품 · 놓아 둔 건 걷을 수 있어요) · 구름 상점(celShop) · 내 섬(openIsland 안내만) · 쉼터(farmNear · farmGround/Drawables return · 팻말 prop 없음).
- 꾸밈 가방 옮기기: server farmOf에서 한 번(f.om) 쉼터에 놓인 것 + 내 섬에서 산 것(s.isl.own)을 가방(f.inv)으로 · 꾸미는 곳은 「내 땅」 하나.
- 물결호는 늘 있어요: server vBoat 늘 있음 · client boatReady true · 안개 섬은 첫 뱃삯 골드만 (배 짓기 · 등불 · 섬 장비 칸은 물결호 창에서 뺌).
- Actions에서 farm_check 뺌 (쉼터가 없어서 · 파일은 남김).
- ☁️ 12-03 (조돌맹 「숨결 제한도 없애자」): 구름 숨결 없음 · server celPub left 999 · cel_t는 시간을 안 세요 · 천상계 위 줄(#celHud)은 「☁️ 구름 위 나라 · 구름 도감 n/48」만 · 할 일 창 「오늘」 칸도 시간 제한 없다는 글로.
- 🖼️ 12-03 (조돌맹 「살 때 미리보기 · 하나 남았을 땐 놓으면 바로 끝」): 꾸미기 창 줄마다 그림(decoIcon · 그린 부분만 잘라 캐시) · 줄을 누르면 위에 크게 미리보기(FD.pv · 사기/놓기) · 가방에 그 꾸밈이 0개가 되면 놓기 모드 끝 + 「다 놓았어요」 (farmGot). plot_check가 둘 다 봐요.
- 🐴 12-03 (조돌맹 「올라서 있는 느낌 말고 탑승한 느낌」): rideSit(spr, x, y, h, moving, dir) — 탈것 위에 안장 · 허리까지만(sprite 0~16줄) · 다리는 바지/신발 색(rideSitCol 캐시)으로 따로 (옆모습: 허벅지 앞으로 + 종아리 옆구리 · 앞/뒤: 양옆으로) · 나 · 친구 모두 같은 함수.
- ✨ 12-07 HD 빛 (조돌맹 「HD-2D처럼 퀄리티」): render 안 hdBegin → hdCast(그림, 왼쪽 위, 발 자리) 로 나무 · 건물 · 나 · 친구 그림자를 HD.sl 층에 모아 hdShadowsFlush(남보라 · 한 번에 옅게 · 해 방위 skyNow로 아침 왼쪽 · 저녁 오른쪽) · hdPost(위쪽 공기 안개 · 해 쪽 빛 · 위아래 띠 미니어처 흐림 = 1/4 캔버스 줄였다 키우기) · 천상계 · 바다 보기 땐 꺼요 · 설정 「빛 · 그림자 효과」 S.hdOff. 새로 서 있는 큰 것(건물 · 큰 소품)은 hdCast 한 줄 더해요. 다음 후보: 타일 경계 섞기 · 물 반사 · 창문 불빛 번짐.
- 😊 12-07: 감정표현은 탈것 높이(_rh)와 이름표 실제 높이(offsetHeight)를 넘어 이름표 위로 (drawEmote).
- ✨ 12-07 HD 빛 2 (조돌맹 「되는 만큼」): hdEdges(풀밭이 길 · 모래 · 사탕 · 눈 칸으로 들쭉날쭉 번짐 · hdFringe 캐시) · hdReflect(hdCast가 뒤집은 그림을 HD.rl에 · 물 칸(W.T 'w')에만 · 3px 줄마다 물결 흔들 · 푸른 기) · hdBloom(1/4 캔버스 getImageData 3장면에 한 번 · 밝기 문턱 밤 185 · 저녁 205 · 낮 236 · lighter 두 겹 · 실패하면 HD.noBloom). 모두 S.hdOff로 같이 꺼져요.
- 💧 12-07 HD 빛 3: hdWater(물 깊이 = hdWD 칸 거리 캐시 HD.wd → 작은 그림에 한 점씩 찍고 부드럽게 키워 칸 네모 없이 · 물가 거품 일렁 · 북쪽 둑 그늘) · hdSky(낮 구름 그림자 720×560 되풀이 무늬 · 모든 화면 같은 자리 · 해 뜰/질 녘 빛줄기 screen) · 저녁 빛 번짐은 약하게(문턱 215 · .26).
- 🪨 12-07 HD 빛 4: hdBanks(풀밭 ↔ 물 경계에 돌 둑 · 북쪽 6px 바위 벽 · 남 · 옆 작은 돌 · hdRock 캐시 3빛깔 · 모래 해변엔 없음) · hdTree(나무 윗부분 45% · 가운데 25%만 바람에 1px 흔들 · 효과 끄면 예전 그대로) · hdRain(비 오면 물에 빗방울 파문 · 땅에 튀는 물방울 · 길/모래 웅덩이는 HD.pw로 40초에 차오르고 그친 뒤 90초에 말라요) · 낮엔 빛 번짐 끔(파스텔이 뿌옇게 돼서).
- 🧱 12-07 HD 빛 5: hdLit(그림 테두리로 해 쪽은 밝게 · 반대쪽 · 아래는 어둡게 · 그림마다 해 왼쪽/오른쪽 두 장 캐시 · 건물 · 나무 · 나 · 친구 · 키 14px 넘는 소품(가로등 등)은 그림자 · 음영도) · hdGrass(풀밭 5칸에 1칸 풀 포기 · 끝이 살랑) · hdGlint(깊은 물 햇빛 반짝 · 낮만) · hdMotes(해 뜰/질 녘 빛 먼지) · 미니어처 흐림은 가림 캔버스 없이 띠 5줄 겹치기 · 빛 번짐 6장면에 한 번 · ⚠️ 느린 폰 지킴: 효과 켠 채 10초 넘게 35fps 아래면 한 번만 저절로 꺼요(S.hdAuto). 시간 재기: 데스크톱 소프트웨어 그리기로 한 장면 3ms → 6ms.
- 🧘 12-07 저녁 (조돌맹 「움직일 때 엄청 흔들리고 정신없어 · 억지스러우면 기존대로」): **움직이는 꾸밈은 모두 뺐어요** — 미니어처 흐림(어른거림) · 나무 · 풀 흔들림(1px 튐) · 반사 물결 · 거품 움직임 · 구름 그림자 · 빛줄기 · 빛 먼지 · 물 반짝 · 위쪽 안개 · 해 쪽 빛 (함수는 return으로 남김 · 다시 켜지 않기). 남긴 것 = 가만히 있는 것만: 해 그림자 · 입체 음영 · 돌 둑 · 물 깊이 · 땅 경계 · 풀 포기 · 정지 반사 · 비 웅덩이/빗방울 · 밤 빛 번짐(땅에 붙인 5px 격자라 걸어도 안 흔들려요). hdCast 좌표는 반올림. 걸을 때 장면 차이 점검(/tmp식 flick 테스트): 효과 끔 7.6 · 켬 8.2로 거의 같아요.
- 💡 12-07 저녁 (조돌맹 「빛이 아직 흔들리고 너무 밝아 · 가로등 · 건물 조명 과해」): 빛 번짐 hdBloom 뺌(return) · 창문 불빛 깜빡임(sin) 없앰 · 가로등 빛 .55 → .28 · 창문 칸 .95 → .64 · 창문 빛 .6 → .22. **빛 · 조명은 깜빡이거나 번지게 만들지 않기.**
- 🌳 12-07 나무 2.0 (같은 저녁 · 「하나씩 처음부터 손으로」): treeSprite 같은 26×34 · 잎 덩어리 7~9개를 위에서 아래로 덮어 그려 덩어리마다 왼쪽 위 밝게 · 오른쪽 아래 테두리 짙게 (4단 색) · 잎결 점 · 줄기 위 그늘 · 뿌리 · 벚꽃 흰 점 · 초록 나무 가끔 빨간 열매.
- 🏠 12-07 구조물 입체 (조돌맹 「마을 구조물이 평면 · 모든 것 입체적으로」): buildHouse 끝에 houseVol (오른쪽 옆벽 x43~45 · 지붕 오른쪽 면 어둡게 · 처마 두께 · 처마 그늘 3줄 · 앞벽 좌우 명암 · 문 · 창 들어간 그늘 · 돌 기초 44~46줄 · 굴뚝 옆면) → 모든 집 · 가게 · 동쪽 건물 · 내 땅 집에 같이. bufVol(소품 테두리 안쪽 명암 · 해 왼쪽 위) = 울타리 · 문 · 가로등 · 벤치 · 벌집 · 바위 · 팻말. 나무 · 집 · 소품은 그림에 명암을 구워 넣어서 실시간 hdLit은 캐릭터만 써요.
- 🗼 12-07 그려 두는 소품: eastPropDraw · peakDraw는 (p, ctx, ox, oy)를 받아요 · 가만히 있는 소품(PBK: 등대 · 고래 바위 · 조개 · 전망대 · 산봉우리)은 propBaked로 한 번만 작은 캔버스에 그리고 volCan(테두리 명암) · propCast로 해 그림자. 광장 동상(statueCan)도 volCan. 움직이는 소품(야자수 · 팻말 · 정류장 · 게시판)은 그대로. 남은 손볼 곳: 행사 게시판 evbDraw · kstDraw · 배 drawBoat · 꽃배 · 우물 · 다리.
- 🛶 12-07 남은 구조물 손으로: 행사 게시판(기둥 · 판 테두리 두께 · 지붕 아래 그늘 · 깃발 흔들림 없앰) · 1위 트로피 받침 옆면 · 빛 깜빡임 없앰 · 마을 배(뱃전 빛 · 판자 줄 · 뒤쪽 그늘) · 꽃배 · 우물 기둥 · 판자 타일(판자마다 왼쪽 밝게 · 오른쪽 그늘 = 다리 · 부두 모두). 이제 남은 평평한 건 없어요.
- 🐉 12-07 용 물고기: F2_DRAGON (이름에 용 · 룡 · 용왕 · 용신 · 해룡 · 의 용 · 해마 · 철갑상어 빼고)이면 예전 그림(F2_OLD · spec.art)보다 f2Build 용 그림이 먼저 · 용 템플릿 h .1 → .15 · 금빛 갈라진 뿔 둘 · 갈기 · 발톱 달린 다리 넷 (f2Build 머리 장식 칸). 캐릭터 그림도 bufVol 명암을 구워 넣고(lookSprites) 실시간 hdLit은 안 써요. 풀밭 · 흙길 · 모래 타일 2.0 (풀 포기 · 조약돌 위 밝게 아래 그늘 · 모래 바람결 줄 · 작은 조개).
- 🛡️ 12-07 새 출발 전 지킴: server checkSave(…, admin) — 새로 낚은 물고기의 낚시터(placeOf 2~6)가 안 열려 있으면 저장 거절(되돌림) · 동쪽 들판 호수(zone 5 물고기)는 ez 2가 열려 있으면 OK · 운영자는 빼요. 점검 tests/guard_check.py (Actions에서도). 남은 것: 같은 낚시터 안에서 어떤 물고기가 나왔는지는 여전히 화면이 정해요(susCheck가 신화 · 전설이 너무 많으면 운영자 「화면 오류」에 적어요) · 판매값 강화 배율 1+.25×강화는 강화 비용이 훨씬 빨리 커져서 그대로 둬요.
- 👑 12-07 전설 · 신화 물고기: rar≥4는 예전 그림(spec.art)이 있어도 f2Build로 그려요 (갑각류 · 조개 F2_OLD만 예전 그림) · 들어 올렸을 때 작지 않게 폭 최소 전설 34 · 신화 46 · 나비고기 무늬는 전설이면 검정 대신 자기 빛깔.
- 🎫 12-07 입질 표 (물고기 등급은 서버가 정해요): 던질 때 화면이 'rt' {q, z, e(느긋하게), sr(배낚시 바다 이벤트)}를 보내면 server rtRoll(RARITY 58/26/11/4/1 · 강화 행운 · 오늘 예보 rtFc · +22 희귀 ×1.1 · 놓친 등급 me.pity · 물빛 포인트 hsOn 세 번 중 최고 · 신화 + 초월 확률)이 등급 r · 신화 m을 정해 'rt'로 알려 주고 s.rtk {h 영웅, l 전설, m 신화}에 표를 쌓아요(RT_CAP 6/3/2 · 보존 목록 rtk). client RT · rtAsk(startCast) · startNibble이 RT.x로 rollFish 등급을 덮어쓰고 · 표가 없으면 희귀까지만 · 결혼 · 행사 · 용의 행운 · 초월도 rtOk로 막고 rtDown으로 내려요. 저장 때 rtNeed(새로 낚은 영웅 이상 · 신화 · 초월, 보스 빼고) > 표(rtUse · 전설 표는 영웅도 덮어요)면 거절 · 운영자 빼요 · 표를 한 번이라도 받은 화면(me.rtc)만, RT_ENF(2026-12-10 0시 KST)부터는 모두. 등급 짝은 consistency 'RTC'(화면 rar ↔ server rtCls). guard_check가 표 없는 전설 두 마리를 되돌리는지 봐요. **물고기를 고르는 새 길을 만들면 rtOk를 꼭 거쳐요.**
- 💬 12-07 한 바퀴(30분 · 사람 90분쯤): 시냇가 문 사람 66분 · +5 90분 · 저장 거절 0. 고친 것: fixJosa(알림 · 마을 소식의 「이(가) · 을(를) · 와(과) · (으)로」를 받침 따라) · 「마을 레벨 · 테크 포인트」 알림 뺌(쓸 곳 없음) · 손맛 왕 알림 「행운 +10%」 뺌 · 반려동물 창의 효과 설명 접기 둘(행운 · 자동 낚시) 뺌 (효과 없는데 적혀 있었어요).
- 🛠️ 12-07 저녁 (조돌맹 여러 가지): ① 먼바다 문 앞 부두에서 「어선 타기」가 문 열기를 가로챔 → nearAction0에서 잠긴 문(1칸 안)을 hbNear보다 먼저 ② 항구에 떠 있는 어선 위(로비)에선 낚시 안 돼요 (nearAction0 · startCast P.aboard) · 출항한 바다에선 그대로 ③ 🐴 빠른 타기: #rideBtn은 ⭐ 기본 탈것 r.fav(가방 탈것 칸 「☆ 기본으로」 · 'ride_fav') → 최근 탄 것 r.last(server ride_on이 적어요 · 다시 켜도 남아요) → 가진 것 중 가장 좋은 것 rideBest 순서 · 탈것이 하나라도 있으면 늘 보여요 ④ 운영자 「🧹 모두 다시 처음부터」 · 「테스트 중 안내」 버튼이 admClick의 /^ln/ 묶음 안에 있어서 안 눌렸어요 → 밖으로 (season 6 확인).
- 💰 12-07 손맛 보너스 없앰 (조돌맹 「잡을 때 돈 말고 팔 때 설렘」): server handBonus return · 그만큼 파는 값으로 SELL_X 6 (신화 · 초월 SELL_MX 2) · client sellPrice × sellX(f) · server fishSell(id) = checkSave 판 값 · consistency SELL · PLACE(화면 f.zone ↔ placeOf, 초월은 8).
- 🎣 12-07 찌만 보고 낚기 (조돌맹 「힌트는 찌 관찰 · 물결 파동」): 입질 · 꿀떡에 소리 · 진동 · 화면 흔들림 · 어두워짐 · 머리 위 「!」 없음 · 버튼은 wait · nibble · bite 모두 「챔질」 그대로 · biteFx는 찌 둘레 물결(2+등급) + 물보라만 · 찌가 더 깊이 잠겨요 · 기다릴 때 물결은 3.5~5.5초마다 · +3 자동 챔질 없앰 (ENH_MILE +3 글도).
- 🌊 12-07 질감 덜어내기 · 물가 부드럽게 (조돌맹 「질감 과시 · 경계선이 너무 명확」): 풀밭 타일은 고른 풀빛 + 넷 중 하나만 풀 포기 · 흙길 조약돌 셋 중 하나 · 모래 바람결 한 줄 두 칸에 하나 · hdGrass 풀 포기 9칸에 하나 · hdBanks(돌 둑) · 물가 거품 줄 · 둑 그늘 줄 뺌 → hdShore: 물 칸 둘레의 땅(g s p c n) 쪽 6px + 물 쪽 8px 띠를 땅 색 → 물 색 그라데이션(shoreCan 캐시 · SHORE_LAND).
- 🛡️ 12-07 밤 지킴 넓힘 (조돌맹 「탈것으로 넘어가서 돈 버는 것 점검」): server zoneCanFish(z, nz, ez) — 안개 섬 물(9~19)은 섬(6) 연 뒤 · 시장(8)은 바닷가(3) · 산호(23)는 ez 5 · 동쪽 물은 그 지역 ez가 열려 있어야(EZ_ZONES · consistency가 지도에서 꺼내 비교) · 20 · 21 · 22 · 7은 열어 둬요. ride_check는 화면에서 낚은 것만 세요(서버는 안 연 물가 저장을 되돌려요).
- 🎣 12-07 밤 버튼 글 심플하게: 낚시 · 당기기 · 감기 (예전 챔질 · 다시 던지기 · 누르고 있기).
- 🎣 12-07 밤 찌 성격 BOB_K (f2Gene 종류 → quick 쏙 · lift 올림 · drag 끌고 가기 · sink 묵직) · BOB_WIN 당길 시간 .75 · 1.35 · 1.6 · 1.9초(등급마다 -.1 · 느긋하게 +.6) · 깔짝임 깊이 F.dipK(희귀부터 40% 훼이크) · drag는 깔짝임도 옆으로 · 깔짝일 때 당기면 놓쳐요(S.nibHint 처음 한 번 · 느긋하게는 봐줘요).
- 🧱 12-07 밤: 걷다가 끼면 마을 광장으로 순간이동하던 것(wallN · forceTp spawn) 없앰 — 탈것을 타고 지붕 위에 서 있어도 끼인 걸로 봐서 자주 옮겨졌어요 · 걸어서 끼면 rideUnstick이 가장 가까운 빈 땅으로만. 🪨 석청 찾기(안개 섬 바위) 없앰.
- ☁️ 12-07 밤 하늘낚시 · 구름 물고기 지킴 (조돌맹 「하늘낚시로 돈 많이 버는 것」): 예전엔 sky_got의 등급 r을 화면이 정해서 전설 · 신화 값(800만 · 4천만)을 마음대로 받을 수 있었고, 정직하게 해도 달빛 호수를 열자마자 시간당 2천만쯤 → SKY_GOLD/SKY_PRICE [5천 · 1.2만 · 5만 · 25만 · 120만 · 600만] (평균 1.4만 · 달빛 호수 낚시와 비슷) · server SKY_R(손님 id → 등급 · 종류 · consistency) · 'skt' 하늘 입질 표(화면이 등급별 무게 skyRoll('w')를 보내면 skyWmax · SKY_RATIO로 줄여서 서버가 등급을 정해요 · 영웅 이상은 me.skt 표) · sky_got은 id만 믿고 3초 간격 · 별똥별 소원은 'sky_got' w:1 → 서버가 별똥별/혜성을 정해 'sky_w'로 (45초 간격 · 낮엔 안 돼요). 구름 물고기도 'rt'(z≥40 · sp)로 등급 → 희귀 이상은 me.ctk 표가 있어야 cel_fish 보상.
- 🍰 12-07 밤 달콤섬 · 소복섬 (조돌맹 「상위 콘텐츠인데 약해」): 시럽 호수 · 얼음 호수 크게 (반지름 6.5×3.6 → 9.5×4.6 · genWorld 3차-3) · 물빛을 진하게 (WATER_COL 16 딸기 시럽 · 17 · 18 얼음 파랑) — 크림 · 눈 땅과 색이 비슷해 호수가 묻혀 보였어요. 다음 후보: 섬마다 볼거리 하나 더(초콜릿 폭포 · 오로라 빙벽).
- 🌌 12-08 하늘 낚시터 잠금 (조돌맹 「하늘낚시도 잠금」): EZ_G에 7번 2천만 (client · server · EZ_NM 「🌌 하늘 낚시터」) · 안개 섬 다녀온 뒤 · 앞 물가 차례 없음 · skyOpen = 운영자 · ezHas(7) · server skyOk(s)가 skt · sky_got을 막아요 · 북쪽 끝에서 던지려 하면 ezSheet(7)이 떠요(1분에 한 번). ez_check가 물가 수 8 · 처음엔 잠김을 봐요.
- 🍫 12-08 달콤섬 초콜릿 폭포(chocfall 126,73) · ❄️ 소복섬 오로라 빙벽(aurorawall 158,74) — drawDeco 정지 그림 · DECO_SOL 3×2.
- ☁️ 12-08 tests/sky_check.py (Actions · 서버 TEST_SKY=1 → skyOk 늘 true): 표 없는 신화 손님엔 골드 0 · 흔한 손님은 화면이 r=5라고 해도 5천 · 3초 안 두 번은 안 받아요.
- 🎣 **12-08 찌가 낚시 실력 (조돌맹 「실제 낚시처럼 어렵게 · 비싸고 화려한 찌를 사면 쉬워지게 · 찌 값이 제일 중요 · 찌를 더 많이」)** — 이제 기능은 낚싯대 강화 + 찌 둘이에요. BOB_PERF 등급별 v 또렷함 · w 당길 여유(초) · f 깔짝임 줄이기 (기본 빨간 찌 -2 · 작은/보상 찌 -1 · 레어 0 ~ 미스틱 4 · 테마 찌 thb_는 BOB3 tier 4) · 모양 덤(bobPerfOf: glow 밤 · 비 · 안개에도 또렷 · ring/rise 물결 크게 +또렷 · spark/orbit/fall 깔짝 -5%) · 미스틱은 진짜 입질 때 찌 반짝. 기본은 더 어렵게: 당길 시간 BOB_WIN ×.85 · 깔짝임 1번 더(반) · 깔짝임 세기 들쭉날쭉 · 훼이크 55%(찌가 좋을수록 줄어요) · 기다릴 때 물살 미세 흔들림 · 밤엔 찌가 덜 보여요(bobVis ×.8). 찌 값은 BOB3 등급마다 ×1 · 2 · 4 · 6 · 8 (세 묶음 forEach 모두) → 미스틱 9.6~12억. 상점 카드에 bobPerfTxt. 새 찌 16종(b_pebble · b_tulip · b_mint · b_shell · b_feather · b_bubble · b_lamp · b_koi · b_coral · b_needle · b_comet · b_aurora2 · b_moonpearl · b_tidecrown · b_seaheart · b_eternal · server LOOK_IDS.bob). ⚠️ 'b_compass'는 운영자 길잡이 미끼 · 'b_aurora'는 예전 미스틱 찌라 새 id는 꼭 grep으로 겹치는지 보기.
- 🎣 12-08 찌 칸 · 첫 찌 선물: 치장 상점 탭 「🎣 찌」(BTQ_TABS 'bob' · 맨 위에 찌 성능 설명) · 「💎 낚싯대」는 낚싯대만 · server ride_gift에서 손맛 도감 10종이면 한 번 b_pebble 조약돌 찌 (r.g.b1 · cos_got quiet). smoke가 찌 칸을 봐요.
- 👀 12-08 찌는 「보이는 것」만 (조돌맹 「비싼 찌는 움직임을 구분하는 용도 · 수치 보여줄 필요 없어 · 체감이 중요」): BOB_PERF w(당길 여유)는 안 써요 · f는 깔짝임 수를 줄이지 않고 훼이크 깊이만 얕게(×(1-.55f)) → 좋은 찌일수록 훼이크와 진짜 입질이 눈으로 갈려요 · v 또렷함 · 밤 빛 · 물결은 그대로. 상점 카드의 성능 글(bobPerfTxt) 뺌 · 찌 칸 위는 한 줄. **찌 성능을 숫자 · 막대로 보여 주지 않기.**
- 🎣 12-08 운영자 찌 모두: server login에서 ADMINS면 LOOK_IDS.bob.flat() 모두 giveCos (admBob · 3초 뒤 cos_got quiet). ⚠️ LOOK_IDS.bob엔 예전에 배열째 넣은 줄이 있어서 꼭 .flat().
- ⚒️ 12-08 강화 사이사이 단계 (조돌맹 「강화가 어려워졌으니 중간중간 체감」): ENH_MILE이 +1~+30 모든 단계에 하나씩 · 새 효과: +1 던질 때 물결 하나 더 · +2/+9/+19 줄다리기 앞에서 시작(enhLead 3/6/10 · reelSetup prog) · +3/+8 낚싯줄 빛(LINE_STEP · +10 하늘 · +15 보라 · +20 황금 그대로) · +4/+14/+23/+29 입질 ×.95 (enhFx wait) · +6/+16 꾹 던지기 +1칸(enhReach · castFar) · +11 끌어올릴 때 큰 물보라 · +13/+27 막대 +5%(enhFx bar) · +26 팽팽할 때 처음 한 번 10만 밀려요(r.h26). 예전 글의 「찌 · 미끼 · 릴 n단계」 · 신화 확률 말은 뺐어요 (없는 효과). 새 단계 효과는 이 표와 코드 둘 다.
- 🎉 12-08 강화 성공 때 새로 생긴 것 보여 주기: forgeShow가 오른 단계 사이의 ENH_MILE을 결과 칸(.fg-new 카드)에 늘어놓고 마지막 것을 배너로 · 아래 「다음 보상」 카드가 다음 단계를 미리 보여 줘요.
- 👁️ 12-08 강화 단계는 눈에 보이게 (조돌맹 「직관적으로」): 몸으로 안 느껴지던 +4/+14/+23/+29 입질 ×.95 · +13/+27 막대 +5%는 뺐어요 → +4 던질 때 하늘빛 물방울 · +13 걸었을 때 물기둥 · +14 낚은 물고기 위 빛 · +23 감을 때 물방울 · +27 금빛 가루 · +29 기다릴 때 금빛 물결 (enhDrops · ripple(x,y,c) 색). **새 강화 단계 효과는 눈 · 손으로 바로 느껴지는 것으로.**
- 🔁 12-08 한 바퀴 다시 (조돌맹 「진행해」): playthrough 봇이 이제 보통 사람처럼 낚아요 (진짜 입질엔 0.3~0.9초 늦게 · 깊은 훼이크엔 30% 속음 · 줄다리기 15% 놓침 · 1분마다 🎣 줄). 결과: 찌만 보고 낚게 바뀐 뒤 연못 수입이 사람 1분에 ~65골드라 시냇가 문(1만)까지 2시간 반 → SELL_X 6 → 9 (client · server · consistency SELL)로 1시간 40분쯤. 🪶 도감 「찌 버릇」 줄 (BOB_TXT · 손으로 낚은 물고기만 · bobPat) · 도감 칸의 「강화권 +n」 글 뺌. ⭐ +31~40 표: +33 별빛 낚싯줄(LINE_STEP 33) · +39 낚은 물고기 둘레 별빛 고리 · 「월척이 더 잘」 뺌(없는 효과). ⚠️ sky · ride · smoke는 SMOKE_URL 없이 돌려요 (SMOKE_URL은 consistency만).
- 🚧 12-08 시냇가는 문으로만 (조돌맹 「오른쪽 아래가 뚫려 있어서 첫 문이라는 걸 알기 어려워요」): 시냇가 물이 28줄(30~33칸)까지 내려와 울타리 밖 29줄에서 바로 닿았어요 → 그 물칸을 땅으로 메우고 28줄 울타리를 28~33칸까지 (genWorld 울타리 빈틈 블록). 바닷가 · 먼바다는 원래대로 걸어서 갈 수 있어요(31줄 63~64 · 72~ 길) · 낚시는 문을 열어야 돼요. smoke가 28 · 29줄을 봐요.
- 🎫 12-08 12월 10일 입질 표 검사 대비: server RT_ENF는 환경 변수 RT_ENF_NOW=1이면 바로 켜져요(시험용) · 켠 채로 smoke · guard_check · playthrough late 8분 → 정직하게 낚은 저장 거절 0. 표를 한 번도 안 받은 옛 화면이 거절되면 「새 버전이 나왔어요 · 새로고침해 주세요」로 알려요 (옛 화면엔 /version 새로고침 버튼도 떠요).
- ❄️ 12-08 겨울 마을 (12~2월 · isWinterS): 지붕 · 나무 위 눈 snowCap(그림 위쪽 가장자리 3~4줄 하얗게 · WeakMap 캐시 · treeSpr = snowCap(treeSpr0) · 집 drawImage) · 호수 · 연못 가장자리 살얼음 iceEdge(땅에 닿은 물칸 3px · 바다 zone 3 · 4 · 7 · 8 · 23은 안 얼어요 · 천상계 빼고) · 움직이는 건 원래 있던 느린 눈송이뿐. 3월이면 저절로 사라져요.
- 🤫 12-08 조용한 시작 (조돌맹 「켜면 나오는 쓸데없는 알림 없이 · 아주 조용하고 심플하게」): 환영 toast · 루비 소원 toast · 통발 · 신제품 toast 없음 · 발견 말풍선/배너 discTick return · 마을 동물 마주침 toast · 5곳 배너 없음(하트 · 말풍선 · 일기만) · 다른 사람 'big' 소식은 배너 말고 소식함(vilNews) · 화면 위 마을 소식 띠는 설정 「마을 소식 띠」(S.tickOn)를 켤 때만 · 미니맵 처음엔 꺼짐(mmOn = S.mmOff 0/false일 때만 · 「지도」 버튼 · 길 안내 땐 켜져요) · 👥 접속 수는 다른 사람이 있을 때만 · 손맛 왕 동상 이름표는 왕이 있을 때만 · NPC 「?」 없음 · 「!」는 할 일이 있을 때만 가만히 · 절전 버튼은 설정 안으로(#bEco 숨김 · sEco). **새 알림 · 배너를 늘리지 않기.** 테스트 중 안내 창은 운영자 스위치라 그대로.
- 🧹 12-08 길 정리 (조돌맹 「결혼식장 옆 구름 문 애매 · 구름과자 라운지 · 부서진 건물 · 꽃배 필요 없어」): 별빛 광장 구름 문(PLAZA.gate) 그림 · 누르기 · 기둥 SOL · 문까지 가는 길 없앰 (구름 문은 물결 산 sgPos 하나 · PLAZA.gate 좌표는 천상계에서 돌아오는 자리로만 남김) · 구름과자 라운지 건물(st_roof) 안 지어요 · 무너진 가게 ruinsDraw · ALOF 간판 alofSignDraw return · 바닷가 부서진 꽃배 SHIP_N 0 (client만 · 땅은 모래 · 바다 그대로) · +25 꽃배 부르기 boatOK false. 다시 꺼내지 않기.
- 🌿 12-08: 정원지기 이름표만 정원에 떠 있던 것 → edkPlace return · 생활 거리 자리 지역 이름 「🌅 노을 바닷가」.
- 🪧 12-08 내 땅은 노을 바닷가로 (조돌맹 「동선이 별로 · 알아서」): EAST.VPLOT [101+16i, 34] · VPW 14 · VPH 10 (client · server 같이) · genWorld 끝 블록이 노을 바닷가(94~194칸)를 47줄쯤까지 땅으로 넓혀요(바닷가 낚시는 새 모래 끝에서) · 큰길(31줄)에서 땅마다 짧은 길 · 팻말 VG_SX(길 왼쪽) · vgNear/vgGround/vgDrawables의 EAST.x0 조건 뺌 · 지역 이름 「🪧 바닷가 땅」. server vgL V.vgv3: 작아진 땅 밖 꾸밈은 v.ret → 주인이 접속하면 vgRet로 가방에. 예전 동쪽 땅 자리는 그냥 들판.
- 💤 12-08: keepalive는 SITE_URL이 없어도 기본 주소 https://mulgyeol-fishing.onrender.com 을 깨워요 (저장소 변수는 Claude가 못 넣어서 파일에 적었어요).
- 💤 12-08: 깨우기는 한국 시간 8시~새벽 2시만 (cron 0-16,23 UTC · Render 무료 750시간 넉넉 · 24시간 억지로 켜 두기로 안 보이게).
- ⚒️ 12-08 강화 확정(천장) 없앰 (조돌맹 「확정 없으면 안 돼?」): ENH.K = Infinity (client · server) · ENH_GOLD는 k=∞라 한 번 값 = 단계 평균 비용 × 확률 (평균 들이는 골드는 예전과 같아요 · 운에 따라 들쭉날쭉) · 강화소 「확정까지」 칸 · 확률표 확정 줄 · 안내 글 뺌. 🏆 명예의 전당 트로피(HOF_AT 23,24 · 강화소 위)는 이제 밟고 지나가요 (SOL에서 뺌).
- 🔍 12-08 점검 (조돌맹 「진행」): ① 처음 10분 봇(사람 40분쯤): 첫 문 1만까지 순조 · 저장 거절 0 · 반짝 도장 「강화권 +n」 배너 없앰 ② 같은 등급 안의 물고기 값은 낚시터마다 같아요(흔함~영웅 1배 · 전설도 신화 빼면 같아요) → 종을 화면이 골라도 돈 구멍은 없고, 손맛 도감 종 고르기만 남았어요(손맛 왕 순위 영향 · 서버가 종까지 정하는 건 큰 공사라 보류) ③ RT_ENF는 12-10 0시 KST 자동 · 실제 서버 로그는 Claude가 못 봐요 ④ 강화 확정 없앤 뒤 단계당 시도: +29(12%) 평균 8번 · 열 명 중 한 명은 18번 넘게 · 백 명 중 한 명은 36번 넘게 ⑤ 바닷가 땅 아래 물은 zone 3(바닷가) 그대로 ⑥ 시험 서버에서 「모두 다시 처음부터」(op reset_all) → 골드 60 · season +1 · 땅(vgl)도 비워짐 확인.
- 💰 12-08 벌이 사다리 다시 (조돌맹 「다음 낚시터 가려고 돈 모으는 설렘」 · 진행): 예전엔 안개 섬을 열자마자 소복 바다(흔함 1.2만)가 가장 벌이가 좋아서 그 뒤 동쪽 · 산호 · 하늘은 벌이가 안 늘었어요. ZONE_PRICE (client · server) 안개 섬 2천~3,200 · ❄️ 소복(18 · 19) 9천 · 1만 · 🍭 달콤(16 · 17) 1.5만 · 1.6만 · 🐚 산호 석호 2.5만. **달콤섬 물(16 · 17)은 「사탕 마을」(ez 4) · 소복섬 물(18 · 19)은 「눈꽃 고원」(ez 3) 물가를 열어야** (server zoneCanFish 9~15만 섬 · startCast 토스트 + ezSheet) · 동쪽 숲 앞바다 19 → 11 (genWorld) · EZ_ZONES[0]에서 19 뺌. EZ_G [2천만 · 3천만 · 4천만 · 1.5억 · 8억 · 20억 · 3억(구름 문) · 45억(하늘 · 산호 다음 마지막 · server ez_open r 7은 ez 5 필요)]. 하늘 손님 값 ×3.5 (SKY_GOLD/SKY_PRICE · sky_check 1.75만). 어림 시간(하루 5시간 헤비): 안개 섬 5일 · 소복 12일 · 달콤 18일 · 산호 28일 · 하늘 40일 · +25 46일 · +30 160일쯤 (중간 1.5시간 ×3.3 · 라이트 30분 ×10). 숲 · 산 · 들판은 구경 · 도감 물가(벌이 그대로라 싸게).
- 💄 12-08 치장 값 다시: cosRebal (COS_BY 만든 바로 뒤 · setTimeout 0으로 모든 치장이 만들어진 뒤 한 번) — 10만 아래 그대로 · 1천만까지 ×1.5 · 1억까지 ×2.5 · 그 위 ×4 (최대 100억 · 두 자리로 다듬기 · ring · trap 빼고). 찌 미스틱 32~48억 · 전설 7~11억 = 끝판 자랑. 화면에서만 사요 (서버 값 표 없음).
- 🎣 12-08 밤 낚시 도구 · 되팔기 · 찌 27종 (조돌맹 「운영자 찌 값이 안 보여 · 되팔기 · 상점 종류 너무 많아 · 싼 찌도 많이」): ① 찌 · 낚싯대는 물결 상점 안 「🎣 낚시 도구」(PLACES shop 칩 · openTackle · TACK_TABS) · 치장 상점은 신제품 · 옷차림(모자 · 옷 · 얼굴 · 망토 · 헤어 칩 BTQ_SUB) · 이름 꾸밈(칭호 · 발자국 · 이름표) · 깃발 · 한정 · 이번 주 · 치장 상점엔 찌 · 낚싯대 안 섞여요(TACK_K). #sheetplace flex:none (긴 창에서 칩이 눌려 안 보였어요). ② 가진 치장 카드에도 값 + 「되팔기」(반값 COS_RESELL .5) · 온라인 사기도 서버가 골드를 빼요: server 'cos_buy'/'cos_sell' → 'cosr' (값은 서버 COS_PRICE = cos_price.json · 되팔기는 서버가 아는 것 = cosg(산 것 · 받은 것)만 · 값이 21억 넘어 |0 금지). **치장 값 · 새 치장을 바꾸면 `python3 tests/tables.py --write`** (12-09에 cos_price.py → tables.py) (consistency가 화면 cosPriceMap ↔ json을 봐요). 운영자 찌 선물은 한 번씩만(s.admb 보존 목록 · 되판 찌는 다시 안 와요 · 새 찌만). 점검 tests/cos_check.py (Actions에서도). ③ 찌 27종 b2_*: 소박한 찌 14 (등급 -1 · 3천~10만 · 등급 표시 없음) · 레어 4 · 에픽 4 · 유니크 2 · 레전더리 2 · 미스틱 1 (server LOOK_IDS.bob).
- 🐟 **12-09 어떤 물고기가 물지 서버가 골라요** (조돌맹 「진행」 · 손맛 도감 · 손맛 왕 순위를 화면 조작으로 못 채우게): 던질 때 rtAsk가 지금 조건(때 · 날씨 · 자리 · 낚싯대)에 맞는 물고기를 등급별로 p[0..4] · 계절 ev와 함께 보내면 server spPick이 fish_pool.json(화면 POOL에서 만든 표 · a 모두 · w 언제나 무는 것)에 있는 것만 받고 w는 꼭 넣은 뒤 등급 r 안에서 하나 골라 'rt' f로 알려 줘요(계절 10% · 아래로 · 희귀까지 위로). 화면 rollFish는 RT.x.f를 그대로 써요(신화 표면 신화 먼저 · 용의 행운 surpFish는 안 써요). 'hold' f가 서버가 고른 것(me.spPick 최근 2개)이면 me.spOk에 넣고, checkSdex(…, me)는 손맛 도감 **새 종**이 spOk에 없으면 빼요(물고기 · 골드는 그대로 · 압수 아님 · console.warn + 운영자 「화면 오류」 '의심' susNote). 빼는 건 me.rtp(이번 접속에서 목록을 보낸 화면)이거나 RT_ENF(12-10 0시 KST) 뒤 · 운영자 · 결혼식 중 · 신화 · 초월 · 시장(8) · 보스는 빼요. **물고기 · 낚시터 · 계절 물고기를 바꾸면 `python3 tests/tables.py --write`** (fish_pool.json · consistency가 봐요). 점검 tests/species_check.py (Actions) · playthrough(RT_ENF_NOW=1)에서 빠진 종 0.
- 🎣 12-09 찌 차이 (분석 · 바꾼 것 없음): 「쏙」 입질 깊이와 훼이크 깊이 차이(게임 px) 기본 빨간 찌 1.3(헷갈릴 때 0.8) · 소박한 1.7 · 레어 2.1 · 에픽 2.7 · 유니크 3.4 · 레전더리 4.3 · 미스틱 5.4(4.7) → 4배쯤. 들어 올리기(lift) · 끌기(drag) 입질은 방향이 달라 어느 찌든 쉬워요.
- 🌅 12-09 새 출발 예행연습 `tests/launch_rehearsal.py` (INVITE_OFF 없이 서버를 따로 켜서 · 11-30 것을 지금 버튼으로 다시 씀) · 당일 순서는 LAUNCH.md 「✅ 새 출발 날 순서」. 새 출발 전에 만든 안 쓴 초대 코드도 뒤에 써져요 · 「🧪 테스트 중 안내」는 누를 때마다 켜고 꺼요.

- 🎓 12-09 첫 낚시 배우기 (조돌맹 「진행」): learnFish() = 낚은 수 5 아래 → 훼이크 깔짝임 없음 · 당길 시간 +0.5초 · 깔짝일 때 당겨도 안 놓치고 안내만 · 처음 늦었을 때(10마리 전 한 번 S.lateHint) 「찌가 쏙 들어가거나 휙 끌려갈 때 바로 당겨요」 · 일지 1쪽 나그네 말에 할아버지 메모 한 줄(깔짝 = 맛보기 · 쏙/휙 = 당기기). 새 창 · 알림 없이. species_check가 learnFish를 봐요.
- 📱 12-09 느린 폰 · 첫 화면 재 봄 (바꾼 것 없음): CPU 6배 느리게 하면 빛 효과 켬 31fps · 끔 44fps (35fps 아래 10초면 저절로 끄는 S.hdAuto가 있어요) · 첫 화면 전송 612KB(br) · 6Mbps에서 3~5초. 입구만 막은 옛 코드(사냥 · 농사 · 경매 등)를 지워도, esbuild로 공백을 줄여도 압축 뒤 10% 남짓이라 새 출발 전엔 안 지워요 (깨질 위험이 더 커요 · 대부분 물고기 표 · 픽셀 그림 데이터).
- ⭐ 12-09 물고기마다 별 3개 (조돌맹 「돈 말고 하나씩 성장 · 미끼는 넣지 말자」): 예전 종 보너스 별(tierOf · NEED · S.dex 마릿수 · 효과 꺼져 있었음)을 **손으로 낚은 수(S.sdex · 서버가 지켜요)** 로 바꿔 살렸어요. NEED 흔함 · 보통 5/20/50 · 희귀 3/10/25 · 영웅 2/6/15 · 전설 · 신화 2/4/8. ★1 도감에 찌 버릇이 적혀요(그 전엔 「손으로 n마리 더」) · 흔함 · 보통은 익숙한 손맛(감기 없이 · hook의 mastered) · ★2 그 종은 8% 크게(F.len) · ★3 도감 칸 금테(.cell.gold) + 파는 값 +10%(REGULAR_SELL · sellPrice · 서버 checkSave는 넉넉해서 그대로). 도감 칸 위 ★ · 자세히 칸 「⭐ 별」 줄 · 별 오를 때 낚은 순간 toast 한 줄(예전 것). 새 재화 · 메뉴 없음. species_check가 별을 봐요.
- 🎀 12-09: 가진 치장 카드는 「산 값 n」 + 「되팔기 +반값」으로 보여요 (조돌맹이 되팔기를 100%로 오해할 수 있어서 · 서버는 원래 반값).
- 🌊 12-09 물가 · 흙길 · 건물 도트 (조돌맹 「물가 · 땅길 다듬기 · 건물도 · 알아서」 · 참고 그림은 느낌만): hdCoast/coastCan(물 칸마다 땅 쪽 거리 · 세상 좌표 노이즈 H2라 칸 사이 이어져요 · 물가 둑 → 흰 거품 한 줄 → 점 거품 → 옅은 물 · 겨울엔 얼음 테 · 바다 ICE_NO 빼고 · HD.cc 캐시) · HD 켜면 물 칸 흰 테두리(drawTile mask)와 iceEdge는 안 그려요 · hdEdges2/edgeCan(풀밭이 길 · 모래 · 사탕 · 눈 칸으로 1~4px 들쭉날쭉 · 짙은 풀 가장자리 · 길 쪽 살짝 어두운 테 · HD.ec) · pathTile 얼룩 · 조약돌 위 밝게 아래 그늘. buildHouse: 기와 줄(엇갈린 이음) · 지붕 마루 · 판자벽 줄 · 창 십자 창살 · 창턱 꽃 상자 · 문 판 둘 · 문틀 · 디딤돌 · 차양 awnDraw(위 밝은 띠 · 끝 물결 모양 · 모든 가게 줄무늬 차양이 이걸 써요) → 모든 집 · 가게에 같이. 다 가만히 있는 그림이에요.
- 🔁 12-09 교환소 = 거래 게시판 하나 (조돌맹 「교환소 아무도 안 써 · 치장도 유저끼리 · 게시판 1개로」): 직접 교환 · 친구 물고기 탭 없앰 · 곁에 선 사람 「교환 신청」 버튼(nearAction0 type 'player') 없앰 · 들어오는 tr_req는 바로 거절. 게시판 글: 줄 것 = 물고기 [id,n] 또는 치장 ['c', id] (상점 치장 · 서버가 아는 것 cosg만 · 칭호 t_ 빼고 · 맡기면 가방에서 빠지고 입고 있던 건 벗겨져요) · 받을 것 = 물고기 · 골드 ['g', n] · 없음. 골드 상한 bdGoldCap: 치장은 상점 값까지 · 물고기는 파는 값 3배(최소 3천) → 골드를 몰래 옮기는 길이 안 되게 · 되팔기(반값)보다 이웃에게 파는 게 나아요. server bdCos/bdGold/bdGive/bdWant · bdCosTake('cosr' gone) · bdCosGive('cos_got' why) · bdBack(글 내리기 · 3일 지나면 돌려줘요). client writeHtml(gt 물고기/치장 · wt 물고기/골드/없음 · trGold) · cosPickHtml · tchip · bdCap. 점검 tests/trade_check.py (Actions에서도). 
- 🏃 12-09 옷가게 느림 (조돌맹 「들어가면 너무 오래」): 옷차림 탭 324칸 그림을 한 번에 만들어 데스크톱 0.5초(폰 2~3초) → cardHtml은 처음 12칸만 바로 cosIcon · 나머지는 빈 그림 + data-lzc → lzIcons가 그린 뒤 한 장면 12ms씩 채워요 (0.04초에 열려요). 🚫 배낚시 모집 자리(26,23 · 강화소 위 · 팻말은 없는데 눌렸어요) 없앰.
- 🔍 12-09 총점검 (RT_ENF_NOW=1 · 내일 0시 상태 그대로): tour.py 버튼 281번 문제 없음 · playthrough 30분 late(사람 90분쯤 · 186마리 · 달빛 호수까지 · +10) 저장 거절 0 · 서버가 뺀 새 종 0.
- 🌊 12-09 그래픽 마무리: 사탕 · 눈 땅도 모래 · 길로 들쭉날쭉 번져요 (EDGE_OVER {s:'cn', p:'cns'} · 모래도 길로) · 바다 구역마다 물빛이 달라 네모로 보이던 곳 → hdZoneBlend (칸마다 물빛 한 점 → 3번 흐림 → 내 빛깔과 다른 만큼만 덮어요 · 물 칸만 clip · 물결 무늬 그대로) · 산호 바다(zone 23) 물 타일이 없어 연못 빛으로 그려지던 것 → SP.water 1~23 · WATER_COL 23.
- 🎄 12-09 연말 장식 (12월만 · isXmas): 집 · 가게 처마 전구 줄 + 문 위 리스 (xmasCan · 가만히 · 깜빡이지 않아요 · 1월이면 저절로 없어져요).
- 🤝 12-10 사람 사이 이유 (조돌맹 「바람의나라 재미 요소 · 진행」 · 예전 「함께 접속」 보너스 자리를 대신해요): ① 함께 낚기 fishBuddy — 7칸 안에서 다른 사람도 찌를 던져 두면(others o.b>0) 내 찌가 한 단계쯤 또렷해요 (bobPerf: v +.08 · f +.15 · ring 1 · 0.5초마다 셈 · 숫자 · 알림 없음 · species_check가 봐요) ② 방명록 물고기 자랑 — 남의 땅 방명록에 손맛 도감 물고기 한 마리를 같이 남겨요 (client select #vgGbF · server vl_gb m.f는 s.sdex에 있는 종만 · 항목 [이름, 글, 때, 물고기] · 글 없이 물고기만도 돼요).
- ✨ 12-10 물빛 포인트가 땅에 생기던 것 (조돌맹): 서버 HS_TILES가 예전 지도에서 뽑은 표라 시냇가 메우기 · 바닷가 넓히기 뒤 300곳 중 19곳이 땅이었어요 → 자리표는 hs_tiles.json (client hsTileMap: 낚시터 1~20 물 칸 · 둘레 한 칸도 같은 물 · 물가에서 2~3칸 · 좁은 개울은 물 칸 그대로 · 낚시터마다 16곳) · server는 파일을 읽고 없으면 예전 표(HS_TILES0) · 화면 hsDraw는 물 칸이 아니면 안 그려요 · consistency HST. **지도(genWorld)를 바꾸면 `python3 tests/tables.py --write`.** 💡 약초 캐기는 조돌맹과 이야기 끝에 안 넣기로 (낚시 하나 · 친구끼리 먼저 캐기 다툼).
- ✨ 12-10 물빛 포인트 그림 가만히 (조돌맹 「진행」 · 움직이거나 깜빡이는 빛 없음 약속): 예전 hsDraw는 반짝이가 돌고 색이 바뀌고 마지막 20초 깜빡였어요 → hsCan(k) 종류마다 한 번 그린 그림 캐시(HS_COL 빛깔 · 두 겹 옅은 고리 · 반짝 별 · 거대 그림자 · 보물 거품 · 소용돌이 · 흰 물고기 떼 · 전설은 무지개 빛기둥) · 마지막 20초는 천천히 옅어지기만.
- 🐴 12-10 탈것 뽑기 설렘 (조돌맹 「기대감 · 디테일하게」): 배너 대신 rideReveal — ① 마구간 문(#rvbox .rvdoor)이 덜컹거리며 틈 빛이 느긋 회색부터 한 단계씩 올라 **실제로 나온 가장 높은 등급**에서 멈춰요 (가짜 힌트 없음 · 소리 rattle · rstep) ② 문을 톡 → 엎어진 카드(1장 · 10장) · 하나씩 뒤집기 또는 「모두 열기」 ③ 카드: 탈것 그림(rideDraw에 ctx 인자 · rideCardCan 캐시) · 이름 · 등급 색 · NEW 또는 ★n(server rideRoll이 st를 같이 보내요) · 영웅부터 테두리 빛 · 등급마다 소리 rrev(r) ④ 「확인」. 예전 Snd.sfx('legend')는 소리가 없었어요(없는 이름) → legend = rrev(4).
- 🌳 12-10 나무 흔들기 (조돌맹 「속도가 왜 빨라 · 흔들어서 뭐 해 · 지우진 말고 뭔가 넣어」): 흔들림 sin(t×40) 1초 6번 바르르 → sin(t×11)×2 점점 잦아들기 0.9초 · server treeShake('tree_shake' {k}): 나무마다 30분 · 3초에 한 번 · 하루 6개(s.tsd 보존 목록) · 22% 꽃 · 풀 · 조약돌 / 6.5% 장미 · 해바라기 · 라벤더 · 덤불 / 1.5% 반짝 꽃 · 사과나무 → 「내 땅」 꾸밈 가방(farmOf inv · 'farm' d.inv) + 'tshk' → client treeDrop(꾸밈 그림이 나무에서 툭 떨어져 2.6초 뒤 사라짐 · toast 한 줄). 골드 없음.
- 📜 12-10 행사 게시판 → 「기록판」 (조돌맹 「행사 게시판 있어야 하나」): PLACES evboard 칩은 기록 하나 · 이름표 · 길 안내 「기록판」 · openEvents는 늘 기록 탭(EVU.tab 'rec') · hubTabs ''. 직업은 12-01에 이미 없앴어요.
- ✉️ 12-10 동쪽 주민의 할아버지 이야기 (조돌맹 「우측 NPC · 건물이 허무해」): GPA_MEM (moss · dol · bori · haru · lolly 세 줄씩 · STORY.md에 맞게 할아버지는 떠나 있어요) — 부탁을 들어줄 때마다 그 줄을 창으로 · 부탁을 다 들어준 뒤 말 걸면 날마다 한 줄 · 일지(storyTalk) 「✉️ 할아버지의 쪽지 n / 15」(gpaNotes) · 다섯 명 모두 끝까지면 server npc_done이 한 번 해먹 · 피크닉 매트를 「내 땅」 가방에 (s.gpa 보존 목록 · npc_ok gpa) · plot_check가 봐요. 새 동쪽 이야기는 GPA_MEM에 이어 붙여요.
- 🌿 12-10 주변 소리 · 땅마다 발소리 (조돌맹 「효과음 · 배경음 구분 · 상호작용」): Snd 안 ambBus (음악 bgmBus · 효과음 sfxBus와 따로 · 설정 「주변 소리」 S.set.amb 기본 .7) · Snd.amb(st): 이어지는 소리 sea(바다 물결 · 느린 숨) · brook(개울 · 연못) · rain + 가끔 새(낮) · 귀뚜라미(밤) · 개구리(밤 민물가) · 갈매기(낮 바닷가). 게임 쪽 ambSndTick(0.5초 · 둘레 9칸 물 · ICE_NO 구역 = 바다) · 그네 · 하늘낚시 · 천상계에선 꺼요 · 겨울 섬(onWinter)엔 새 · 벌레 없음. 발소리 Snd.sfx('step', stepKind()) — 풀 g · 모래 s · 눈 n · 판자 b. UI 누를 때 소리는 여전히 없어요.
- 🐴 12-11 탈것 뽑기 다듬기 (조돌맹 스크린샷): 문 뒤 마구간 창 목록 · 지붕 판에 내 결과가 먼저 보이던 것 → rideGot이 RV.after에 미뤄 두고 「확인」 때 RLOG_C · RSHOW · rideSheet(1) · 내 'ride_show'도 그동안 무시 · 덮개 .9로 진하게 · 10장 카드가 폰 폭을 넘던 것 → grid minmax(0,1fr). ride_check가 봐요.
- 🎣 12-11 문 앞 낚시 (조돌맹 「동물의 집 때문에 낚시를 못 해」): nearAction0에서 문 칸에 서서 물을 바라보면(findCast().dir === P.dir · 위 말고) 낚시가 먼저 · 내 깃발 곁도 같아요. 문은 위를 보고 들어가요. smoke가 모든 문을 봐요.
- 🌳 12-11 물결 정원 열기 (조돌맹 「나무로 둘러싸인 것 · 그냥 개방」): 정원 둘레 나무 벽(genWorld 물결 정원 블록) 대신 낮은 꽃 두렁(deco flower · 밟고 지나가요) · 어느 쪽에서든 들어와요 · 탈것도 정원에 들어가요(ridePass inEden 막음 뺌). 안쪽 언덕 돌담 · 나무 · 강(낚시 금지)은 그대로.
- 🍃 12-11 동쪽 주민 가볍게 (조돌맹 「할아버지를 왜 알아야 해 · 가볍게 가자」): 부탁을 들어주면 예전처럼 배너 한 줄만 · 할아버지 이야기 창 · 일지 「할아버지의 쪽지」 칸 · 다 들어준 뒤 이야기 한 줄 없앰 (GPA_MEM · gpaNotes 코드는 남김). 다섯 명 모두 끝까지면 해먹 · 피크닉 매트 선물은 그대로 (창 제목 「동쪽 주민들의 선물」).
- 🪣 12-11 우물 한 칸 (조돌맹 「1칸짜리 우물 · 거기서도 낚시」): WELL [44,26] 축제 광장 가운데 · genWorld 울타리 블록 끝에서 물 한 칸(T 'w' · Z 1 = 연못 물고기 · 언제나 열림 · 둘레 꾸밈 · 소품 치움) · wellGround(돌 테두리 · 깊은 물빛 · wellCan 캐시) · wellDrawables(나무 기둥 · 빨간 지붕 · 줄 · 두레박 · 가만히) · 물빛 포인트는 안 생겨요(3×3 물 아님). smoke가 우물 앞 낚시 버튼을 봐요.
- 🌅 12-11 제목 화면 도트 그림 · 새 앱 아이콘 (조돌맹 「메인 화면 고퀄 도트 일러스트 · 감성 · 앱 아이콘」): #title 맨 아래 canvas #tbg에 titleScene(cv, ph, 160, 화면 비율) — 160px 폭으로 한 번 그려 pixelated로 키워요 · ph = titlePhase()(skyNow 해 높이 · 없으면 서울 시각) dawn · day · dusk · night 4가지 빛깔 · 하늘 띠 + 베이어 디더 · 별 · 은하수(밤) · 해/달 둥근 빛 · 구름 · 먼 산 두 겹 · 물가 마을(지붕 · 불 켜진 창) · 등대 · 물에 비친 하늘 · 마을 · 빛기둥 · 부두 + 낚시하는 사람 + 등불 · 갈대 · 연잎 · 반딧불 · 위 왼쪽 벚꽃 가지 — 모두 가만히(움직이는 것 없음) · 화면 크기 바뀌면 다시 그려요. 글은 하늘 위쪽(흰 글씨) · 로그인 칸은 유리 카드(#tLogin) · 마을 · 물 · 부두는 아래로 보이게 · 키 작은 폰은 @media(max-height:740px)로 줄이고 지평선 .67. 예전 물고기 세 마리(#tfish) · 아래 바다(::after) 숨김. 앱 아이콘 icon-192/512 · icon-mask · apple-touch-icon = 32px 도트(노을 하늘 · 초승달 · 찌 · 물결 · 달빛 기둥) · 주소에 ?v=2 · manifest background_color #2a2a62. 아이콘을 다시 그리면 v를 올려요 (서버가 30일 캐시).
- 🌅 12-11 제목 화면 다듬기 (조돌맹 폰 스크린샷 「아래 빈 공간 · 글이 잘 안 보여 · 입력 칸이 너무 커」): #title 높이 100lvh(아이폰 홈 화면 앱에서 아래가 비던 것) + 바탕 · html · body 색을 그림 맨 아래 물빛으로(titleBg가 칠하고 제목을 닫을 때 지워요) · 그림 비율은 #title 실제 크기로 · 낮(ph day)엔 #title.tday로 글씨를 진한 남색 + 흰 빛 · 로그인 카드 폭 min(220px,78vw) · 칸 높이 34px · 글자 15px · 마을로 가기 버튼 작게.
- 🎮 12-11 도트 입장 화면 (조돌맹 「입력 칸 · 글씨까지 도트로 하나로 · 초대 코드는 숨기고 다음에 · 최하단 빈칸」): pxSkin() — 화면 폭/160 = 그림 한 칸 크기로 작은 캔버스를 그려 배경으로 깔아요(pixelated) · 로고 #tlogo(물결마을 글씨를 작게 그려 알파 문턱 → 크림 · 살구 빛 + 남보라 테두리 · 그림자) · #tLogin 나무 액자 + 양피지(위 가운데 분홍 리본 · 네 귀퉁이 금빛 못) · input.tpx 칸(갈색 테 · 안쪽 그늘 · 누르면 분홍 테) · .tpxbtn 분홍 도트 버튼 · titleBg 끝 · 로그인 칸 보일 때 · 칸 focus · ResizeObserver(#tLogin)마다 다시 그려요. 초대 코드 칸(#tInv)은 처음엔 숨기고, 서버 login_fail inv:1(새 이름)일 때만 보여요. h1은 화면 읽기용(.tsr). #title 높이 = 100lvh + 아래 안전 영역(홈 화면 앱 최하단 빈칸).
- 📱 12-11 아이폰 홈 화면 앱 맨 아래 빈 띠 (조돌맹 「게임 안에서도 아래가 잘려」): 앱(standalone)에선 innerHeight가 아래 안전 영역만큼 짧았어요 → fullH()(앱이면 screen 높이 · 차이 120px 안일 때만 · --fullh CSS 변수) · resize가 이 높이로 그려요 · #cv · #tcv는 이제 화면 위에 붙여요(top 0 · 예전 가운데) → 이름표 등 화면 좌표의 oy는 모두 0 · 제목 화면 높이 var(--fullh). 새로 화면 좌표를 계산할 땐 oy 0.
- 📱 12-11 (이어서 · 조돌맹 「그대로 · 심각」): 진짜 원인은 iOS 홈 화면 앱 버그 — 자판이 한 번 열렸다 닫히면(로그인) 화면 높이가 줄어든 채 남고 그 아래는 아예 안 그려져요. vpHeal(): 가장 컸던 innerHeight(maxIH)보다 4px 넘게 작으면 body를 display none → 다시 보여서 WebKit이 높이를 다시 재게 해요 · 칸에서 손 뗄 때(focusout 140 · 600ms) · startGame · 앱으로 돌아올 때(visibilitychange) · 최대 4번. 아이폰에서만 확인 가능해요.
- 📱 12-11 (셋째): 빈 띠 높이가 위 안전 영역(상태 표시줄)과 같아서 홈 화면 앱 화면이 그만큼 짧게 잡히는 iOS 버그도 겹쳐요 → standalone이면 html min-height calc(100% + env(safe-area-inset-top)) · overflow hidden (애플 포럼 해결법). 서비스 워커는 캐시를 안 해서 새로 열면 늘 최신이에요.
- 📱 12-11 (넷째 · 확인됨): 조돌맹 폰 숫자 ih879 · sh926 · st47 · sb34 → WebKit 301108(iOS 26 홈 화면 앱 + black-translucent + viewport-fit=cover면 웹 화면이 상태 표시줄 높이만큼 짧고 그 아래는 안 그려져요 · 페이지 쪽 방법은 잘 안 들어요). 상태 표시줄을 default(불투명)로 바꿨어요 → iOS가 홈 화면에 추가할 때만 읽어서 **아이콘을 지우고 다시 추가해야** 적용돼요. fullH는 위 안전 영역이 있을 때만(safeTop) 화면 높이로. html min-height min(100lvh, 100%+위 안전 영역)도 남겨 둠. 조돌맹 폰에서 다시 추가 뒤 해결 확인 · 임시 숫자 줄 vpProbe는 지웠어요.
- 📱 12-11 맨 위 띠 색: topTint(r,g,b) — html 바탕 · meta theme-color를 화면 맨 위 색으로 (제목은 하늘 맨 위 한 점 · 게임은 1.5초마다 cv 맨 윗줄 평균) · 불투명 상태 표시줄이 화면과 이어져 보여요.
- 🏞️ **12-14 동쪽 깊은 호수 = 하늘 다음 사다리** (조돌맹 「소복섬 · 하늘 다음 차례로 우측 넓은 땅 낚시터 · 돈 · 물고기 · 조건 점진적 · 종류 더」): 동쪽 호수 5곳은 이제 새 낚시터 zone 24 깊은 숲 · 25 산마루(조금 넓힘 7×6) · 26 새벽 들판 · 27 눈꽃 · 28 사탕 호수 (EAST.LAKES · 예전엔 13/10/5/18/16 물고기를 다시 썼어요) · 물고기 150종 E3 (30종씩 · 흔함 12 · 보통 9 · 희귀 6 · 영웅 2 · 전설 1 · id 899~1048 · client E3_RAW/E3_IDS/E3_P 도감 3쪽씩 · server E3_FIRST/E3_R/isE3 · FISH_MAX 1049) · 흔함 값 ZONE_PRICE 3.5만 · 5만 · 7만 · 10만 · 14만 · 물빛 WATER_COL · SP.water 28까지. 여는 값 EZ_G 8~12 = 70억 · 110억 · 170억 · 260억 · 400억 (8은 하늘 낚시터 ez 7 다음 · 그 뒤 차례) · 도감 조건 EZ_SD {8: 산호 손맛 15/20, 9~12: 앞 호수 20/30} (client ezSdN · server ezSdN · consistency EZ_SD) · server zoneCanFish 24~28 = ez 8~12 · 16/17 = ez 4 · 18/19 = ez 3 (EZ_ZONES는 지도에서 다시) · startCast · ezSheet(🐟 조건 줄). **새 물고기 묶음은 이제 E3 뒤에.** 점검 tests/rod_check.py가 하늘 전 깊은 호수가 안 열리는지 봐요 · ez_check 물가 수 13.
- 🔧 **12-14 낚싯대 내구도 · 수리** (조돌맹 「낚시 하나뿐이니 내구도 · 상점에서 돈 내고 수리 · 수리비 점진적」): 손으로 한 마리 낚을 때마다 1 닳음 (RD_MAX 100 · client rdWear · server 'hold' fc 1에서 s.rdur −1 · 보존 목록 rdur · 운영자 · 자동은 안 닳아요) · 0이면 못 던져요(startCast) · 20 · 0에 toast 한 줄 · 물결 상점 「물고기 팔기」 맨 위 rdCard → 'rod_fix' (서버가 골드 빼요 · 'rdur' {d, dgold, rev, ok}). 수리비 = 닳은 만큼 × rfUnit = 가장 멀리 연 곳 흔함 값(rfBase: 문 연 낚시터 1~6 · RF_EZ 소복 1만 · 달콤 1.6만 · 산호 2.5만 · 하늘 3만 · 깊은 호수 3.5만~14만) × 9 × .35 × (1 + 강화 ×5%) → 번 돈의 10~20%쯤 · consistency RF. 점검 tests/rod_check.py (Actions) · playthrough 봇은 25 아래면 고쳐요.
- 🔥 12-14 조급함의 열기 · 바로 옆 찌 (조돌맹이 준 낚시터 아이디어 중 맞는 것만 · 성경 말 없이): hotPull — 2분 안에 너무 일찍 세 번 당기면 20분 동안 입질 ×1.35 · 걸음 ×.85 · 볼이 빨개요(가만히 · HOT_CY) · 또 서두르면 +3분(최대 40분) · S.hotU (앱을 꺼도 시간은 흘러요) · 식으면 한 줄 알림 · 배우는 중(learnFish) · 느긋하게 모드는 빼요. fishCrowd — 다른 사람 1.6칸 안에서 던지면 입질 ×1.3 (처음 한 번 S.crowdHint 안내) · 7칸 함께 낚기(fishBuddy)는 그대로.
- 🌊 12-14 물가 2.0 (조돌맹 「물이랑 땅 경계 퀄리티가 낮아」): coastCan이 칸 가운데끼리 땅 1 · 물 0을 쌍선형으로 이어 0.5 선을 물가로 그려요 → 대각선 물가는 사선 · 튀어나온 땅 모서리는 둥글게 · 땅 칸 모서리에도 물(거품 · 겨울 살얼음)을 칠해요 (hdCoast가 물 칸 + COAST_LAND 땅 칸 모두) · 다리 · 부두 칸은 나와 같은 값이라 물가를 안 만들어요 · 가만히 · HD.cc 캐시. 달빛 호수 안 「깊은 물」(zone 21) 물빛이 짙은 남색 네모로 보이던 것 → WATER_COL 21 [176,156,228] (호수보다 조금만 짙게).
- 🔥 12-14 조급함의 열기 뺌 (조돌맹 「그냥 빼자」): hotOn 늘 false · hotPull return · 남은 S.hotU는 0으로. 바로 옆 찌(fishCrowd)는 그대로.
- 🚧 12-14 울타리 정리 (조돌맹 「쓸데없는 울타리 · 낚시가 우선 · 필요한 건 남기고 · 서로 이어지게」): 15 · 31줄 울타리가 맵 끝(400칸)까지 · 큰길 위에도 깔려 있었어요 → genWorld 끝(doors 바로 위)에서 처음 마을 우리(x ≤ 34 · 34칸 세로줄은 29줄 아래 뺌)만 남기고, 나무 · 소품 · 건물이 없는 칸은 SOL을 풀어요. 울타리 그림은 fenceNb(옆 · 위아래 울타리 · 문)로 가로 · 세로를 같이 그려 모서리가 이어져요.
- ✨ 12-14 물빛 포인트는 설 수 있는 물가 앞에만: hsTileMap의 거리 재기를 stand(물 아님 · SOL 아님 · 건물 아님) 칸으로 → 건물 · 울타리 · 나무 뒤에 생겨 못 낚던 것 없어요 · hs_tiles.json 283곳 (tables.py --write).
- 🗺️ **12-14 운영자 마을 고치기** (조돌맹 「땅 꾸미기 하듯 실시간으로 구조 바꾸기」): 🏠 운영 「🗺️ 마을 고치기」 → 위 막대(#medBar) 치우기 · 울타리 · 나무(가까운 나무 종류) · 꽃 · 원래대로 · 끝 · 바라보는 칸(vgFront) 점선(빨강 = 건물 · 문 · 천상계라 안 돼요). client MEDT {orig 처음 모습, cur} · medApply/medLoad/medDo/medGround (MED는 도토리 이름이라 MEDT) · server op 'medit' {x,y,k} → V.med {"x,y": k} (최대 4천 칸 · 새 출발 때도 안 지워요 · S2_RESET_V에 넣지 않기) · broadcast 'medit' · login_ok mapm. 물 칸 · 땅 모양(타일)은 안 바꿔요. 점검 tests/map_check.py (Actions에서도 · 운영자 조돌맹으로 로그인). 고친 뒤 물빛 포인트 자리표는 그대로(서버 hs_tiles.json)라 크게 바꿨으면 tables.py --write.
- 🌊 12-14 물가는 빛 효과와 상관없이 (조돌맹 폰 스크린샷 · 네모 물가): 느린 폰에서 빛 · 그림자 효과가 저절로 꺼지면(S.hdAuto) 물가 2.0 · 땅 경계도 같이 꺼져 예전 네모 물가였어요 → coastOn()(천상계 · 배낚시 바다 보기만 빼고 늘) 으로 hdCoast · hdEdges2 · drawTile 흰 테두리 · iceEdge를 나눴어요. 미리 그려 둔 캐시 그림이라 가벼워요.
- 💞 **12-14 데이트 감성** (조돌맹 동숲 데이트 릴스 「이런 감성 · 알아서」 · 보상 · 숫자 · 알림 없음):
  - 🤝 같이 걷기: 친구 1.3칸 곁에서 행동 버튼 「같이 걷기」(duoNear · nearAction0 벤치 다음) → server duoMsg duo_ask/duo_ok/duo_no/duo_end (4초 간격 · 64px 안 · 60초 안에 받기) → broadcast 'duo' {a 앞장, b 따라감} · 접속 때 'duos' · 끊기면 duoEnd. client DUO.p · onDuoMsg · duoFollow(따라가는 사람이 손을 안 대면 앞장 곁 12px로 · 8칸 넘게 멀어지면 끝 · 창이 열려 있으면 멈춰요) · duoDraws(나란히 서면 손잡은 2px 줄 · 둘 다 1.5초 가만히면 이름표 위 하트 heartAt) · 곁에 서 있으면 「혼자 걷기」.
  - 🪑 나란히 앉기: 'pos' m 비트 +8 = 벤치에 앉음 (server &15 · client o.sit · 친구도 앉은 그림) · 같은 벤치면 번호 작은 사람이 왼쪽 −5 · 오른쪽 +5 (benchTick · P.sit.x0 가운데) · 머리 위 하트 · 2초 뒤 body.benchview(흔들의자 swingview와 같은 목록 · 조이스틱 · 일어나기는 그대로).
  - 🐠 수족관: 건물은 다시 안 짓고 도감관 PLACES lib 칩 「수족관」 → openAqua (예전 서버 aq_* 그대로).
  - 예전 「함께 낚시 · 행운 +n%」 고리 · 흔들리는 줄 · 글(drawGroupAura · groupTick 알림)은 없앴어요 (보너스는 이미 꺼져 있어 틀린 안내였어요).
  - 점검 tests/duo_check.py (Actions에서도 · 로그인 뒤 테스트 안내 창을 닫아요).
- 🌊 12-14 바닷물 소리 작게 (조돌맹 「너무 커」): Snd.amb sea .16 → .055 · lowpass 520 → 420.
- 🔥 **12-14 모닥불** (조돌맹 「곳곳에 모닥불 · 직접 켜고 모여서 · 호감도는 안 보이다가 불이 꺼지면 자연스럽게 · 켜 주셔서 감사합니다 · 따뜻한 온기」): 자리 CAMP0 6곳 (처음 마을 [9,20] 처음 샘 · 연못 사이 · 축제 광장 · 노을 바닷가 · 숲 · 들판 · 안개 섬 · spotNear로 빈 땅 · 화덕은 SOL) · 꺼진 화덕 곁에서 「모닥불 켜기」(campNear · nearAction0 같이 걷기 앞 · 낚시가 먼저) → server fireMsg (FIRES 메모리 · 8분 · 시험 서버 TEST_FIRE=1이면 75초 · 켠 사람 5분에 한 번 · 48px 안) · broadcast 'fires' {i:{by,end}} · 15초마다 불 곁(56×40px) 사람끼리 V.bond["a|b"] += 15초 (숫자는 어디에도 안 보여요 · 2만 쌍까지 · 새 출발에도 안 지워요) · 꺼질 때 1분 넘게 곁에 있던 사람에게 'fire_end' {by, mine, n, w:[[이름, 단계 0~3]]} → client onFireMsg 창 「🔥 모닥불이 사그라들었어요」 (켠 사람: 고마워요 · 둘러앉은 이웃들이 온기를 나눴어요 / 나머지: ○○ 님, 모닥불을 켜 주셔서 고마워요 · 따뜻한 온기를 느꼈어요 / 함께 불을 쬔 이웃: 처음 함께 · 몇 번 함께한 온기 · 이제 익숙한 온기 · 오래 함께한 불 친구 = 10분 · 1시간 · 4시간 · 그 이상). 그림 campDraws: 돌 화덕 campPitCan · 불꽃 3장 천천히 · 둘레 빛은 가만히(lighter). 점검 duo_check 안 (Actions · runall 서버 TEST_FIRE=1).
- 🫧 **12-14 처음 샘 = 마지막 낚시터** (조돌맹 「마지막엔 처음 마을로 돌아와 연못 옆 작은 물가 · 규모는 작지만 엄청 비싼 물고기 · 같이 모여서」): SPRING [6,17] 2×2 zone 29 (genWorld 끝 · 둘레 비움 · MASK 다시) · springGround 돌 18개 둘레 + 꽃 (가만히) · 물고기 12종 SPR 1049~1060 (client SPR_RAW/SPR_IDS · server SPR_FIRST/SPR_R/isSpr · FISH_MAX 1061 · 흔함 40만 ZONE_PRICE[28] · 전설 「할아버지의 큰 잉어」 4,800만) · EZ_G[13] 700억 · EZ_SD 13 [28, 20] (사탕 호수 손맛 20) · EZ_NM 「🫧 처음 샘」 · RF_EZ 13 40만 · server zoneCanFish 29 = ez 13 · startCast는 안 열면 ezSheet(13). **새 물고기 묶음은 이제 SPR 뒤에.** ez_check 물가 수 14. 처음부터 보이지만 잠겨 있어요 (새 이웃은 「저건 뭐지?」 · 끝판에 돌아오는 곳).
- 🎣 **12-15 옛 찌 낚기** (조돌맹 「사냥 때 부지런히 하다 드랍으로 갑자기 세지던 감성 · 옛 찌 낚기 좋네」 · 관전 화면은 안 만들기로): server oldBob — 'hold' fc 1 + 서버가 고른 물고기(picked = me.spPick)일 때 OLD_BOB_P 1/220 → 안 가진 찌(LOOK_IDS.bob · b_compass 빼고) 하나를 값 구간 OLD_BOB_CUT [10만 · 150만 · 1,100만 · 1억 · 10억 · 그 위] · 무게 OLD_BOB_W [45 · 30 · 15 · 7.5 · 2.2 · .3]로 골라 giveCos · 'oldbob' {id, tier, rev} · 구간 4 · 5는 마을 소식('big' g3 · 소식함). client OLDB.q → 낚은 결과를 닫고 idle일 때 카드 「🎣 물속에서 옛 찌가 함께 걸려 올라왔어요」(cosIcon · OLDB_TX 작은 · 손때 묻은 · 반짝이는 · 귀한 · 아주 귀한 · 전해 오던 · 구간 4부터 금빛 테 · 구간 3부터 소리) · 「바로 끼기」 data-obwear → wearCos. 어림: 하루 300마리면 하루 한두 개 · 1억~10억 찌는 1만 마리에 하나쯤 · 10억 넘는 찌는 7만 마리에 하나쯤. 점검 tests/oldbob_check.py (Actions · 서버 TEST_OLDBOB=1이면 「옛찌」로 시작하는 이름만 늘 걸려요 · 꾸며 낸 'hold'엔 안 와요).
- 🎟️ 12-15 친구 초대 시작: 「테스트 중 안내」는 이제 기본 꺼짐 (server V.tnOn · 운영자 🏠 운영 버튼으로 켜요 · 예전 V.tnOff는 안 봐요) · 총점검(runall 13개 · tour 버튼 274번 · 새 출발 예행연습) 모두 통과.
- 🪣 **12-15 우물 물고기** (조돌맹 「우물은 연못 중복일 뿐?」): 우물 칸은 이제 zone 30 (ZONES 「🪣 우물」 · 늘 열림 · server zoneCanFish 30) · 우물에서만 5종 WELL (id 1061~1065 · 미꾸라지 · 송사리 · 버들붕어 · 달그림자 붕어(밤) · 옛 우물의 금빛 잉어(전설) · client WELL_RAW/WELL_IDS f.well · server WELL_FIRST/WELL_R/isWell · FISH_MAX 1066 · ZONE_PRICE[29] 30) · 기다림 ×2.5 (잘 안 물어요) · 도감 쪽 「처음 샘」(그동안 쪽이 없었어요) · 「우물」 추가. **새 물고기 묶음은 이제 WELL 뒤에.**
- 🐴 **12-15 탈것 22종 · 탈것 꾸미기** (조돌맹 「탈것 종류 · 탈것 치장 · 등급은 알아서」): 등급은 6단계 · 빠르기(RIDE_SPD) 그대로 (더 빠르면 마을이 좁아져요 · 위는 모습 · 꾸밈으로). 새 10종(RIDES 끝 · client · server 같은 순서): 🦆 duck · 🐧 penguin(0) · 🐈 cat · 🐇 rabbit · 🛷 sled(1) · 🦙 alpaca · 🦦 otter(2) · 🐻 bear · 🦌 reindeer(3) · 🦢 swan(4). ❄️ 겨울 손님 RIDE_WINTER(penguin · sled · reindeer)는 12~2월(KST)에만 뽑기에 나와요 (server rideWinter · rideRoll pool) · 헤엄 RIDE_WET. 🎀 탈것 꾸미기 RGEAR 11종 (COS k 'rgear' · look.rg · server LOOK_IDS.rg · 안장포 · 방울 · 등불/깃발/풍선/바람개비 깃대 · 꽃잎/별가루 발자국 · 황금 마구 · 값 30만~8억(cosRebal 뒤)) · rideDraw(…, ctx_, rg) → rgDraw · 마구간 창 rgShopHtml (data-rgbuy/data-rgwear) · 다른 사람에게도 보여요 · 모습만. 점검 tests/well_gear_check.py (Actions에서도).
- 🌊 **12-15 정원의 물줄기** (조돌맹 「정원이 처음의 샘이라 모든 물로 이어지게」): genWorld 끝(doors 바로 위) 블록이 정원 네 줄기 강 끝에서 물길을 이어요 (Z=0 · 낚시 안 돼요 · zoneOk(0) false라 낚시 버튼을 가로채지 않아요) — 북동 물길(6~7줄) → 숲 개울(14) · 산 개울(10) → 들판 · 눈꽃 · 사탕 호수 갈래 / 서쪽 물길(4~5줄) → 달빛 호수 → 처음 샘 → 잔잔한 연못 · 시냇가(위로 15줄) / 남서(97~98칸) · 남동(198~199칸) → 바다 / 정원 연못 → 동남 강. run(xa,ya,xb,yb,너비,굽이,다리 간격) · cell: 길(p · k)과 만나면 나무다리 · 울타리 칸은 울타리 그대로 물만 아래로(SOL 유지 · 사람 · 탈것 못 지나가요) · 건물 · 문 · 소품 · 큰 소품 칸은 비켜요 · MASK 다시. 칸 목록 GSTREAM. 시냇가 아래 28줄은 그대로 닫혀요(smoke). smoke가 물길 때문에 막힌 땅이 없는지(BFS · 처음 마을 우리 안은 빼고) 봐요. **물길을 고치면 tables.py --write** (물빛 포인트 자리).
- 🏘️ **12-16 여러 마을 (채널)** (조돌맹 「서로 아예 모르는 사람들 · 순위 · 모든 게 따로 · 채널이 계속 늘어나요」): `node server.js`는 이제 **gateway.js**가 바깥 문(PORT)을 맡고 마을마다 server.js를 따로 켜요 (fork · MG_CHILD=1 · MG_VILLAGE=n · 127.0.0.1 안쪽 포트 20000+(PORT%1000)×10+n · 마을 서버 웹소켓 압축 없음 · 문이 압축). `SINGLE=1`이나 `DUMP_CONSTS`면 예전처럼 하나만.
  - 마을끼리 아무것도 안 나눠요: server.js의 db를 감싼 층이 2번 마을부터 키 앞에 `v2:` (players · trade_posts id · trade_mail to_key) · 1번 마을은 예전 키 그대로 · 다른 마을 줄은 all/ranks/roster/posts/mails에서 걸러요 (V 마을 기록도 `v2:__village`). 아이디에 `:` 금지.
  - 어느 마을로: 문이 첫 'login' 글만 보고 — 운영자 이름(ADMINS)은 늘 1번(vg가 있고 1번 마을 비밀번호가 맞으면 그 마을 · 마을 서버는 헤더 x-mg-adm=1일 때만 운영자 이름을 초대 없이 만들어요) · 이미 있는 아이디면 그 마을(IPC 'has' · DIR 기억) · 새 이웃은 초대 코드 `V2xxxxx`(2번 마을부터 invNew가 V+번호+5글자) · 아니면 1번. login_fail이면 이어 둔 것을 끊고 다시 골라요 · login_ok 뒤엔 그대로 이어 주기만. 같은 아이디는 모든 마을에서 하나.
  - 운영자 🏠 운영 「🏘️ 마을」: 목록(op vlist · 지금 사람 수 = 문 'stats') · 들어가기(vgGo → localStorage mg_vg · 새로고침 → 「마을로 가기」 한 번 · 다른 마을 저장이 섞이지 않게) · 코드 5장(op vinv → 문 'mkinv' → 그 마을) · 새 마을(1번 마을에서만 op vnew → V.vlist · 문 'spawn') · 2번 마을부터 「1번 마을로 돌아가기」. login_ok vn = 마을 번호 (client VN · 백업 /backup?t=&v=VN).
  - 마을 수 MG_MAX(기본 4 · Render 무료 512MB: 문 55MB · 1번 마을 ~100MB · 빈 마을 ~70MB) · 마을마다 동시 16명(MAX_PLAYERS). 문은 1번 마을이 준비되면 열어요 · 마을 서버가 멈추면 2초 뒤 다시 켜요 · 끌 때 마을마다 저장을 마치길 기다려요.
  - 점검 tests/multi_check.py (Actions에서도 · 새 마을 · V2 코드 · 서로 안 보임 + 같은 마을은 보임 · 다시 들어와도 같은 마을 · 같은 아이디 다른 비밀번호 실패 · 운영자 이름 훔치기 막힘 · 운영자 vg). 로컬에서 서버를 끌 땐 `pkill -f "node server.js"` (마을 서버들은 문이 끊기면 스스로 저장하고 꺼져요). cos_check · trade_check는 운영자를 한 번 다시 이어요 (운영자 찌 선물은 저장이 있는 두 번째 로그인부터).
- 💞 **12-16 겨울 · 동숲 감성 묶음** (조돌맹 「다 하자 · 흔들의자 너무 좋다고 난리」 · 보상 · 숫자 · 알림 없음):
  - 🪑 흔들의자 6개: SWG에 물가 넷 더 (연못 [7,28] · 달빛 호수 [17,10] · 들판 호수 [294,35] · 눈꽃 호수 [340,40] · 물을 바라봐요) · server SW_N 6. 더 놓을 땐 client SWG · server SW_N 같이 (위가 물인 물가 남쪽 · 좌우 2칸 빈 땅).
  - 🪑 걸터앉는 자리 SEATS (우물가 · 들판 분수 · 부두 끝 둘 · nearBench가 같이 찾아요 · sitBench 그대로 · 둘이면 나란히) · 부두 끝(dg)은 다리를 물 위로 (sitDraw · 나 · 친구 같은 그림).
  - 💞 같은 감정표현 emoMatch: 3칸 안에서 2.5초 안에 같은 감정표현이면 둘 사이 하트 (가만히).
  - 🦋 나비 BFL: 맑은 낮 · 겨울 아니면 25~60초에 한 마리가 울타리 · 벤치 · 꽃에 앉았다 날아가요 (화면에 하나 · 다가가면 날아가요).
  - ❄️ 눈결정 수집: 사진은 안 쓰고 snowCan(sd, N)이 육각 대칭으로 그려요 (갈래 SNF_K 6 · 씨앗마다 하나뿐 · 캐시). server snowRoll(겨울 rideWinter · 손으로 낚을 때 SNF_P 1/45 · 'snow' {sd}) → 화면 snfDraw(모자 위로 천천히) → 낚시 끝나면 카드 「기록장에 담기」 → 'snow_keep'(받은 sd · 10분 안) → s.snf [[sd, 때]] 최대 500 (보존 목록 snf) · 도감관 칩 「❄️ 눈결정」 openSnowBook. 시험 서버 TEST_SNOW=1이면 「눈결정」 이름은 늘.
  - ❄️ 내리는 눈은 작은 육각 눈결정 SNF_FLK (마을 겨울 parts flake · 소복섬 SNOWF 일부) · 깜빡이지 않아요.
  - 🐠 걸어 들어가는 수족관 aqRoom (도감관 칩 「수족관」): 큰 유리창 · 내가 손으로 만난 물고기 14종까지 헤엄 · 나(뒷모습 · 3배) + 같이 걷는 친구나 3칸 안 친구가 나란히 · 3초 뒤 하트 · 「수족관 꾸미기」는 예전 openAqua 창. #aqRoom 오버레이 · aqRoomOut.
  - 점검 tests/snow_aqua_check.py (Actions · 서버 TEST_SNOW=1) · smoke/tour는 수족관 칩이 들어가는 화면인 걸 알아요.
- 🌙 12-16 밤 (조돌맹 「달빛 더 퀄리티 · 물소리 시끄러워 · 물빛 포인트 멈춰서 고장 난 듯」): ① 물에 비친 달 2.0 moonRefl — moonReflCan(달 모양 · 밝기마다 한 번 그려 둔 그림: 뒤집혀 눌린 달 + 물결 틈 · 아래로 길게 부서지는 빛 줄 흰 심 · 크림 · 옅은 물빛) + moonReflGlow(타원 은은한 번짐) · 시작은 화면에서 그 줄 처음 물 칸 · 줄마다 아주 천천히 좌우로만 일렁여요 · 달일 땐 예전 빠른 부서진 빛 · 반짝 점 · 빛 기둥 안 그려요 (해는 그대로). ② 주변 소리 바다 .055→.02 · 개울 .05→.018(대역 900) · 비 .08→.045. ③ 물빛 포인트 다시 움직여요: hsCan은 바탕 빛만 · hsLive(k,X,Y,Date.now/1000)가 퍼지는 고리 둘 · 도는 별 · 오가는 그림자 · 올라가는 거품 · 도는 소용돌이 · 빙글 도는 물고기 떼 (깜빡임 없음 · 모든 화면 같은 시각).
- 🎓 12-16 밤 처음 40마리만 쉽게 (조돌맹 「첫인상이 너무 어려워 · 그래도 시스템은 안 바꾸고 싶어」): learnK() = 1 − 낚은 수/40 → 당길 시간 +0.5초·K · 훼이크 확률 ×(1−.6K) · 줄다리기 막대 ×(1+.3K) · 물고기 힘 ×(1−.25K) · 놓치는 빠르기 ×(1−.35K) · 깔짝일 때 당겨도 안 놓치고 안내만(learnK>0) · 40마리면 원래 손맛 그대로. 익숙한 사람의 난이도(BOB_WIN×.85 · 훼이크 55%)는 안 바꿨어요.
- 📳 12-16 밤 (조돌맹 「훼이크 없앨까 · 진동 넣어 달래 · 알아서」): 훼이크(깊은 깔짝임)는 희귀 등급부터만 (흔함 · 보통은 쏙 들어갈 때 당기기만 · 비싼 찌의 쓸모는 귀한 물고기에서 그대로) · bobTick() 찌가 움직일 때마다(깔짝임 · 진짜 입질 모두 같은 세기 18ms) 짧게 진동 → 진짜인지는 찌를 보고 · 설정 화면 「진동」 칩(S.vibOff) · 끄면 navigator.vibrate를 감싸 걸림 · 줄다리기 진동도 꺼요 · 아이폰 사파리는 웹 진동이 없어요.
- 🔍 12-17 새벽 찌 크게 보기 (조돌맹 「작은 찌를 계속 봐야 하는 피로 · 다들 편하게」): bobZoom() — 기다릴 때(wait · nibble · bite) 낚시 버튼 위 #bobZoom(136×88 · 둥근 창)에 찌 둘레 34×22 게임 칸을 4배로 (render.cX/cY · F.bobW · 다 그린 cv를 그대로 옮겨 그려요 · 밤빛 · 찌 모양 그대로) · 창 · 그네 · 사진 땐 숨겨요 · 설정 「찌 크게 보기」(S.bzOff). 찌가 움직일 때마다(깔짝임 · 진짜 입질 같은 소리) 작은 「퐁」 Snd 'bplip' + 진동 → 아이폰도 소리로 알 수 있어요.
- 🏷️ 12-17 위로 던지면 이름표가 찌를 가리던 것 (조돌맹): placeTags에서 낚시하는 동안(cast~reel) 내 찌 화면 자리(BS)와 겹치는 이름표(나 · 친구)는 opacity .12 · 벗어나면 원래대로.
- 🛡️ 12-17 거래 게시판 어뷰징 막기 (조돌맹 「교환소 어뷰징?」): 막힌 고리 = 두 계정이 치장을 주고받기(A가 치장을 B에게 골드로 팔고 → B가 「없음」으로 되돌려주고 → 또 팔기 → 골드가 계속 옮겨짐). ① 게시판에서 받은 치장은 s.cbd에 적고 다시 못 올려요 (입기 · 상점 반값 되팔기는 돼요 · 상점에서 다시 사면 풀려요) ② 골드를 받는 거래는 한 사람 하루 BD_GDAY 3번 (s.bdg {d, n} · 글 쓸 때 · 받을 때 둘 다 봐요 · changeBag 함수형으로 세요) · 보존 목록 cbd · bdg · trade_check가 다시 올리기 막힘을 봐요. 남은 것: 부계정이 직접 낚은 물고기를 「없음」으로 넘기기(부계정도 초대 코드가 있어야 해서 운영자가 막을 수 있어요).
- 🧹 12-17 「모두 처음부터」가 사라진 것 (조돌맹 「분명히 눌렀는데 리치맨 1억」): 마을 기록(V)은 1분마다만 저장해요. 그리고 Render 배포는 새 서버가 먼저 켜져 V를 읽고, 옛 서버는 그 뒤에 꺼져요. 그래서 처음부터를 누른 직후 배포가 겹치면(12-16 밤 23:46~00:07에 4번 배포) 새 서버가 예전 시즌으로 덮어썼을 가능성이 커요. 그 사이 접속한 사람만 처음부터가 됐고, 접속 안 한 사람은 예전 기록 그대로예요 → seasonGo는 바로 vFlush · 켜진 뒤 20초 · 1분 · 2분 반에 V를 다시 읽어 season/rsN이 더 높으면 그걸 따르고 모두 다시 접속시켜요. 유저 현황 표에 「켜 둔 시간」(stats.pm) · 처음부터 전 기록(save.season ≠ V.season)은 빨간 글. **「모두 처음부터」를 누른 뒤 몇 분은 푸시하지 않기.**
- 🆘 12-17 갇힌 사람 스스로 나오기 (조돌맹 「운영자만 구할 수 있는 건 모순 · 귀환 버튼?」): 순간 귀환은 되살리지 않고, 갇힘 판정만 넓혔어요 — stuckHere = 벽 속에 낌 + enclosedHere(걸어서 닿는 칸이 ENCL_N 1200보다 적은 곳 · 울타리 · 물에 둘러싸인 곳 · 탈것을 탄 동안 · 천상계는 빼요 · 1.5초 캐시). 마을 큰 땅은 2.5만 칸, 안개 섬은 2천 칸이라 해당 없어요. 갇히면 메뉴 아래 「갇혔어요 · 마을로」(goHome)가 떠요. smoke가 마을에선 아니고 작은 곳에선 갇힘인지 봐요.
- 📳 12-17 저녁 진동은 진짜 입질에만 (조돌맹 「훼이크에 진동이 있으면 안 돼 · 안드로이드는 무조건 낚기 편하게」): bobTick(real) — 깔짝임 · 훼이크는 작은 「퐁」 소리만, 진짜 입질(bite)엔 소리 + 툭-툭 진동 [45,35,70]. 설정 「진동」 켤 때 맛보기도 진짜 입질 진동. **진동이 오면 = 지금 당기기** (안드로이드 · 아이폰 사파리는 웹 진동 없음).
- 🛡️ 12-17 밤 반짝 지킴 (조돌맹 「오픈 하루 만에 무한의 무지개 용어 · 반짝 325억」): 서버 shinyAsk('shq')가 **아무 물고기 id나 받아 반짝을 굴려** 줬어요 (초월 · 신화는 1/60 · +18이면 1/30) → 화면을 고치면 비싼 반짝을 마음대로 뽑을 수 있는 구멍. 이제 던질 때 서버 rt가 정한 판만: me.rtT(5분 안) · 한 번 던지면 한 번 · 신화/초월은 그 판에 서버가 m을 줬을 때(me.rtMy) · 그 밖엔 서버가 고른 물고기(spPick)나 서버가 준 등급 이하. 💰 신화 · 초월 반짝 팔기 = 보통 파는 값 × SH_MY 2 (예전 값 × 25 → 무한 하나 325억 · 사다리 끝 처음 샘 700억의 절반) · client shSell 같이. guard_check가 꾸며 낸 초월 반짝 물음 40번 → 반짝 0을 봐요. 실제로 구멍을 썼는지는 서버 로그가 없어 Claude가 못 가려요 (보통 낚시로 무한 두 번은 거의 불가능).
- 💌 12-17 밤 리치맨 무한 물고기 처리 (조돌맹 「합리적으로 · 운영자 편지」): 아무것도 빼앗지 않아요 (이미 판 골드 · +25 · 도감 그대로). server ultNote(row, key) — 로그인 때 이름이 리치맨이고 s.cmp에 'c1217ult'가 없으면 한 번: 가방에 신화 · 초월 반짝이 남아 있으면 탈것 뽑기권 5(값이 25배 → 2배로 바뀐 미안함) · 없으면 2 · 우편함(V.gifts)에 「운영자 조돌맹」 편지 · 가진 초월 물고기는 V.myth에 처음 낚은 사람으로.
- 🌌 12-17 밤 초월 기념비 (조돌맹 「저 물고기로 동상 · 누가 잡았는지 · 요즘 시세 · 확률을 작게」): 마을 광장 길 오른쪽 ultmPos() = spotNear(18,22) · 돌 받침 위에 마을에서 처음 낚은 초월 물고기(V.myth · 'rec_list' myth · 'myth_news' first) 그림 · 가만히 · ultmNear(🌌 기념비) → ultmSheet: 초월 6종 처음 낚은 사람(못 낚은 건 ??? ) · 요즘 시세(값 × SELL_MX × 내 강화 · 반짝은 × 2) · 한 번 던질 때 약 n번에 한 번(ultOdds = server rtRoll RT_ULT · ULT_P 그대로 · 연못~달빛 호수에선 신화가 나와서 「바다 · 섬 · 동쪽 물가」) · 밟고 지나가요. **초월 확률 · 값을 바꾸면 client ULT_RT도 같이.** smoke가 봐요.
- 🎣 **12-18 낚시는 다시 아주 쉽게 · 찌는 치장만** (조돌맹 「예전처럼 아주 쉽게 · 당기기 버튼이 켜지게 · 눈 피곤하지 않게 · 찌 확대 창 없어도 돼 · 물었을 때 소리 · 찌는 기능 없이 치장」): 기다릴 때(wait · nibble) 버튼은 흐린 「기다리는 중 · 누르면 거두기」(눌러도 벌칙 없이 거두기만) · **진짜 입질 때만 노란 「당기기!」 + 머리 위 큰 「!」(biteMark · 가만히) + 소리 Snd 'bite' + 진동** (bobTick(real) · 깔짝임은 조용) · bobWin 가장 짧아도 1.6초(BOB_WIN + 1.1) · learnK() 늘 1(쉬운 줄다리기 · 예전 식은 learnK0) · 깔짝일 때 당겨 놓치던 것 없음 · bobPerf 늘 가장 또렷(BOB_PERF[4] · 찌 · 함께 낚기 상관없이) · 찌 확대 창 bobZoom 끔 · 설정 「찌 크게 보기」 뺌 · 찌 칸 글 「찌는 모습만 달라요」. species_check가 찌가 모두 같은지 · 당길 시간 1.6초 넘는지 봐요. **낚시를 다시 어렵게 만들지 않기.**
- 🌊 **12-18 오늘의 물때** (조돌맹 「하루 10시간 헤비 유저 · 격차 · 힐링이 일처럼 · 1년 동안 · 피로도?」): 낚시는 얼마든지 · **팔 때 하루(한국 시간) TIDE_N 150마리까지 제값, 그 뒤엔 TIDE_LOW 20%** (client sell · tideLeft/tideQuote/tideOrder · S.tide {d, n} · 다 팔기는 비싼 물고기부터 제값 · 상점 「물고기 팔기」 위 한 줄 tideCard). 벌이가 다음 물가 · 이야기를 정하니까 하루 진행이 2시간쯤에서 천천히 멈춰요 (헤비 · 라이트 격차가 5배 → 2배쯤). ⚠️ 서버는 아직 물때를 안 세요 (checkSave 골드 점검이 ×8로 넉넉해서 화면을 고치면 넘을 수 있어요 · 필요하면 서버 s.tide로).
- 📒 **12-18 일지 뒷면 12쪽** (조돌맹 「1년짜리인데 하루면 끝 · 뒷부분 더 많이」): 일지를 다 채운 날(S.wend)부터 30일마다 한 쪽(KB_GAP · KB_TXT 12 · 할아버지의 계절 낚시 글 · 성경 말 없이) · 쪽마다 내가 예전에 손으로 만난 물고기 셋(흔함~영웅 · when 없는 것 먼저 · 씨앗으로 고정)을 열린 뒤 손으로 한 마리씩 다시 낚으면 「📜 글씨 읽기」 · S.kb {t0, p:{i:{f, b(그때 손맛 수), d}}} · 나그네 storyTalk 끝(done) 화면 kbHtml · 다음 쪽은 날짜 🔒 · 날짜로 열려서 1년보다 빨리 못 끝내요 · 보상 · 알림 없음.
