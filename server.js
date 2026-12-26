// 물결마을 낚시터 서버 (Render + Supabase)
// - 게임 화면(index.html)을 그대로 보내 줍니다.
// - 웹소켓(/ws)으로 로그인 · 저장 · 친구 위치를 주고받습니다.
'use strict';
/* 🏘️ 2026-12-16 여러 마을: 그냥 켜면 gateway.js가 바깥 문을 맡고 마을마다 이 파일을 따로 켜요 (MG_CHILD=1).
   SINGLE=1 · DUMP_CONSTS면 예전처럼 이 파일 하나만 (마을 하나) */
if (!process.env.MG_CHILD && !process.env.SINGLE && !process.env.DUMP_CONSTS) { require('./gateway.js'); return; }
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { WebSocketServer } = require('ws');
const { createClient } = require('@supabase/supabase-js');

const PORT = process.env.PORT || 3000;
const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SECRET_KEY;
const MAX_PLAYERS = 16;          // 동시 접속 최대 (5명 기준이라 넉넉하게)
const SNAP_MS = 100;             // 친구 위치를 보내는 간격 (초당 10번)
const SAVE_MS = 45000;   // 2026-11-16 데이터 절약: 5초 → 45초 (접속 끊길 때 · 서버 끌 때는 바로 저장)
// 운영자: 이 닉네임으로 (그 계정 코드로) 로그인하면 운영자 도구를 쓸 수 있어요. Render 환경변수 ADMINS=이름1,이름2 로 바꿀 수 있어요
const ADMINS = new Set((process.env.ADMINS || '조돌맹').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));            // 같은 사람의 저장은 최소 5초 간격으로 DB에 씀

/* ---------- 저장소: Supabase (없으면 메모리 — 테스트용) ---------- */
let db;
if (SB_URL && SB_KEY) {
  const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  db = {
    async get(key) {
      const { data, error } = await sb.from('players').select('name,code_hash,save').eq('key', key).maybeSingle();
      if (error) throw error;
      return data;
    },
    async create(key, name, codeHash) {
      const { error } = await sb.from('players').insert({ key, name, code_hash: codeHash, save: null });
      if (error) throw error;
    },
    async save(key, save) {
      const { error } = await sb.from('players').update({ save, updated_at: new Date().toISOString() }).eq('key', key);
      if (error) throw error;
    },
    // 4단계: 교환소 게시판 · 받은 소식
    async posts() {
      const { data, error } = await sb.from('trade_posts').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    async addPost(p) { const { error } = await sb.from('trade_posts').insert(p); if (error) throw error; },
    async delPost(id) { const { error } = await sb.from('trade_posts').delete().eq('id', id); if (error) throw error; },
    async mails() {
      const since = new Date(Date.now() - 14 * 864e5).toISOString();
      const { data, error } = await sb.from('trade_mail').select('to_key,text,created_at').gte('created_at', since).order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    async addMail(m) { const { error } = await sb.from('trade_mail').insert(m); if (error) throw error; },
    // 낚싯대 강화 순위 (저장 안의 enh만 읽음)
    async ranks() {
      const { data, error } = await sb.from('players').select('key,name,enh:save->enh,look:save->cos->look,own:save->cos->own');
      if (error) throw error;
      return data;
    },
    async all() {   // 💾 백업용: 모든 줄 (code_hash는 빼요)
      const out = []; for (let from = 0; ; from += 500) { const { data, error } = await sb.from('players').select('key,name,save,updated_at').range(from, from + 499); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 500) break; } return out;
    },
    async setCode(key, codeHash) { const { error } = await sb.from('players').update({ code_hash: codeHash }).eq('key', key); if (error) throw error; },
    async ping() { const { error } = await sb.from('players').select('key').limit(1); if (error) throw error; },
    async roster() {   // 직업 현황판: 모두의 직업 · 마을 레벨 · 손맛 도감 · 덕분에
      const { data, error } = await sb.from('players').select('key,name,job:save->job,vl:save->vl,boat:save->boat,dex:save->dex,sdex:save->sdex,giant:save->giant,help:save->help,shiny:save->shiny,hu:save->hu,hunt:save->hunt,wsd:save->wsd,wfx:save->wfx');
      if (error) throw error;
      return data;
    }
  };
  console.log('Supabase 연결 설정됨');
} else {
  const mem = new Map();
  db = {
    async get(key) { return mem.get(key) || null; },
    async all() { return [...mem.entries()].map(([key, r]) => ({ key, name: r.name, save: r.save })); },
    async setCode(key, codeHash) { const r = mem.get(key); if (r) r.code_hash = codeHash; },
    async ping() { },
    async create(key, name, codeHash) { mem.set(key, { name, code_hash: codeHash, save: null }); },
    async save(key, save) { const r = mem.get(key); if (r) r.save = save; },
    async posts() { return []; }, async addPost() {}, async delPost() {},
    async mails() { return []; }, async addMail() {},
    async ranks() { return [...mem.entries()].map(([key, r]) => ({ key, name: r.name, enh: r.save && r.save.enh, look: r.save && r.save.cos && r.save.cos.look, own: r.save && r.save.cos && r.save.cos.own })); },
    async roster() { return [...mem.entries()].map(([key, r]) => ({ key, name: r.name, job: r.save && r.save.job, vl: r.save && r.save.vl, boat: r.save && r.save.boat, dex: r.save && r.save.dex, sdex: r.save && r.save.sdex, giant: r.save && r.save.giant, help: r.save && r.save.help, shiny: r.save && r.save.shiny, hu: r.save && r.save.hu, hunt: r.save && r.save.hunt, wsd: r.save && r.save.wsd, wfx: r.save && r.save.wfx })); }
  };
  console.warn('⚠ SUPABASE_URL / SUPABASE_SECRET_KEY가 없어 메모리에만 저장합니다 (서버가 꺼지면 사라져요).');
}

/* 🏘️ 마을마다 따로 (2026-12-16): 2번 마을부터는 DB 키 앞에 'v2:' 처럼 붙여 같은 표를 나눠 써요 · 1번 마을은 예전 키 그대로 (다른 마을 줄은 안 봐요) */
const VILLAGE = Math.max(1, parseInt(process.env.MG_VILLAGE || '1', 10) || 1), IS_CHILD = !!process.env.MG_CHILD;
db = (function (d) {
  const P = VILLAGE > 1 ? 'v' + VILLAGE + ':' : '', OTHER = /^v\d+:/;
  const mine = k => P ? String(k || '').startsWith(P) : !OTHER.test(String(k || ''));
  const strip = k => P ? String(k).slice(P.length) : String(k);
  const rows = l => (l || []).filter(r => mine(r.key)).map(r => Object.assign({}, r, { key: strip(r.key) }));
  return {
    get: k => d.get(P + k), create: (k, n, h) => d.create(P + k, n, h), save: (k, sv) => d.save(P + k, sv), setCode: (k, h) => d.setCode(P + k, h), ping: () => d.ping(),
    all: async () => rows(await d.all()), ranks: async () => rows(await d.ranks()), roster: async () => rows(await d.roster()),
    posts: async () => (await d.posts() || []).filter(p => mine(p.id)).map(p => Object.assign({}, p, { id: strip(p.id) })),
    addPost: p => d.addPost(Object.assign({}, p, { id: P + p.id })), delPost: id => d.delPost(P + id),
    mails: async () => (await d.mails() || []).filter(m => mine(m.to_key)).map(m => Object.assign({}, m, { to_key: strip(m.to_key) })),
    addMail: m => d.addMail(Object.assign({}, m, { to_key: P + m.to_key }))
  };
})(db);

/* ---------- 코드(비밀번호) 해시 ---------- */
function hashCode(code) {
  const salt = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(code, salt, 32).toString('hex');
  return salt + ':' + h;
}
function checkCode(code, stored) {
  const [salt, h] = String(stored || '').split(':');
  if (!salt || !h) return false;
  const a = crypto.scryptSync(code, salt, 32), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- HTTP: 게임 파일 + 상태 확인 ---------- */
const app = express();
const BUILD = (() => { try { return require('crypto').createHash('md5').update(require('fs').readFileSync(path.join(__dirname, 'index.html'))).digest('hex').slice(0, 10); } catch (e) { return String(Date.now()); } })();
/* 📦 데이터 아끼기 (2026-11-17): 첫 화면(약 1.7MB)을 압축해서 보내고 (br ≈ 0.4MB), 바뀐 게 없으면 304로 아무것도 안 보내요.
   예전엔 열 때마다 1.7MB를 통째로 보내서 Render 무료 데이터(5GB)가 금방 찼어요 */
let PAGE = null;
function pageBuf() { if (PAGE) return PAGE; const zlib = require('zlib'), html = Buffer.from(require('fs').readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace('__BUILD__', BUILD), 'utf8');
  PAGE = { raw: html, gz: zlib.gzipSync(html, { level: 9 }), br: zlib.brotliCompressSync(html, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: html.length } }), etag: '"' + BUILD + '"' };
  console.log('첫 화면 크기', html.length, '→ gzip', PAGE.gz.length, '· br', PAGE.br.length); return PAGE; }
app.get('/', (req, res) => { let P; try { P = pageBuf(); } catch (e) { res.statusCode = 500; return res.end(); }
  res.setHeader('Cache-Control', 'no-cache'); res.setHeader('ETag', P.etag); res.setHeader('Vary', 'Accept-Encoding'); res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.headers['if-none-match'] === P.etag) { res.statusCode = 304; return res.end(); }
  const ae = String(req.headers['accept-encoding'] || ''); if (/\bbr\b/.test(ae)) { res.setHeader('Content-Encoding', 'br'); return res.end(P.br); } if (/gzip/.test(ae)) { res.setHeader('Content-Encoding', 'gzip'); return res.end(P.gz); } res.end(P.raw); });
for (const f of ['manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png', 'icon-mask.png', 'apple-touch-icon.png']) app.get('/' + f, (req, res) => { if (f === 'sw.js') res.setHeader('Service-Worker-Allowed', '/'); res.setHeader('Content-Type', f.endsWith('.webmanifest') ? 'application/manifest+json' : f.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'image/png'); res.setHeader('Cache-Control', f === 'sw.js' ? 'no-cache' : 'public, max-age=2592000'); require('fs').readFile(path.join(__dirname, f), (err, buf) => { if (err) { res.statusCode = 404; return res.end(); } res.end(buf); }); });   // 📲 홈 화면에 추가하면 앱처럼 (주소창 없이)
app.get('/version', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ v: BUILD })); });   // 🔄 새 버전 알림
app.get('/health', (req, res) => res.json({ ok: true, online: players.size }));
/* 📟 펫 기기 (2026-12-22 · 조돌맹 · ESP32 AMOLED 보드에 반려동물을 띄워요)
   게임 반려동물 창 「📟 기기 연결」 → 'dev_code' → 6자리 코드 (첫 글자 = 마을 번호 · 10분)
   기기: GET /pet/pair?v=마을&c=코드 → {tok} (예전 기기는 끊겨요) · GET /pet?v=마을&t=tok → 반려동물 상태 (읽기만 · 같은 기기 15초에 한 번)
   토큰 = 키 + '.' + 무작위 · 저장 s.dvt (보존 목록) · 로그인 비밀번호 · 비밀 키는 기기에 안 가요 */
const DEVP = new Map(), DEVC = new Map(), DEV_AB = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function devCode(key) { const now = Date.now(); for (const [c, o] of DEVP) if (o.exp < now || o.key === key) DEVP.delete(c);
  let c; do { c = String(Math.min(9, VILLAGE)); for (let i = 0; i < 5; i++) c += DEV_AB[crypto.randomInt(DEV_AB.length)]; } while (DEVP.has(c));
  DEVP.set(c, { key, exp: now + 10 * 60e3 }); return c; }
async function devSave(key) { const l = liveByKey(key); if (l) return { s: l[1].save, live: l[1] }; const r = await db.get(key); return r && r.save ? { s: r.save, live: null } : null; }
function devPet(s, on) { const c = s && s.cp && typeof s.cp === 'object' && s.cp.k ? s.cp : null; if (!c) return { ok: 1, pet: null, on };
  const xp = Math.max(0, Math.min(1e7, +c.xp || 0)), L = cpLvS(xp);
  return { ok: 1, on, pet: { n: String(c.name || '반려동물').replace(/[<>|]/g, '').slice(0, 8), k: c.k === 'dog' ? 'dog' : 'cat', c: Math.max(0, Math.min(3, c.c | 0)), lv: L,
    x: Math.floor(xp - CP_CUM_S[L]), nx: L < 99 ? CP_NEED_S(L) : 0, md: Math.round(typeof c.md === 'number' ? Math.max(0, Math.min(100, c.md)) : 100),
    d: Math.max(1, Math.ceil((Date.now() - (+c.born || Date.now())) / 864e5)), acc: String(c.acc || '').slice(0, 16) } }; }
app.get('/pet/pair', async (req, res) => { res.setHeader('Cache-Control', 'no-store');
  const c = String(req.query.c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), o = DEVP.get(c);
  if (!o || o.exp < Date.now()) return res.status(404).json({ ok: 0, err: 'code' });
  DEVP.delete(c);
  try { const tok = await withLock(o.key, async () => { const d = await devSave(o.key); if (!d) return null; const r = crypto.randomBytes(12).toString('hex');
      d.s.dvt = r; if (d.live) queueSave(o.key, d.s); else await db.save(o.key, d.s); return r; });
    if (!tok) return res.status(404).json({ ok: 0, err: 'user' });
    res.json({ ok: 1, v: VILLAGE, tok: o.key + '.' + tok });
  } catch (e) { console.error('pet pair', e.message); res.status(500).json({ ok: 0 }); } });
app.get('/pet', async (req, res) => { res.setHeader('Cache-Control', 'no-store');
  const t = String(req.query.t || ''), i = t.lastIndexOf('.'), key = i > 0 ? t.slice(0, i) : '', r = i > 0 ? t.slice(i + 1) : '';
  if (!key || !/^[0-9a-f]{24}$/.test(r)) return res.status(401).json({ ok: 0 });
  const now = Date.now(), ca = DEVC.get(t); if (ca && now - ca.t < 15000) return res.status(ca.st).json(ca.v);
  try { const d = await devSave(key); let st = 200, v;
    if (!d || d.s.dvt !== r) { st = 401; v = { ok: 0 }; } else v = devPet(d.s, !!d.live);
    if (DEVC.size > 500) DEVC.clear(); DEVC.set(t, { t: now, st, v }); res.status(st).json(v);
  } catch (e) { console.error('pet get', e.message); res.status(500).json({ ok: 0 }); } });
const server = http.createServer(app);

/* ---------- 웹소켓 ---------- */
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 512 * 1024, perMessageDeflate: IS_CHILD ? false : { threshold: 600, zlibDeflateOptions: { level: 6 }, serverNoContextTakeover: false, clientNoContextTakeover: true } });   // 📦 큰 메시지(도감 · 순위 · 저장)는 압축해서
const players = new Map();   // ws -> {id,key,name,color,x,y,d,m,dirty}
let nextId = 1;
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
const broadcast = (o, except) => { const s = JSON.stringify(o); for (const ws of players.keys()) if (ws !== except && ws.readyState === 1) ws.send(s); };

/* 🤝 12-14 같이 걷기 (조돌맹 「동숲 데이트 감성」): 친구에게 청하고 받아 주면 둘이 짝 · 모두에게 'duo' (손잡은 그림) · 끝나면 'duo_end' · 위치는 원래 보내는 그대로라 데이터가 거의 안 늘어요 */
const pById = id => { for (const [w, p] of players) if (p.id === id) return [w, p]; return [null, null]; };
function duoEnd(p) { if (!p || !p.duo) return; const [, o] = pById(p.duo); if (o && o.duo === p.id) { o.duo = null; o.duoLead = 0; } p.duoLead = 0; broadcast({ t: 'duo_end', a: p.id, b: p.duo }); p.duo = null; }
/* 🎉 12-22 멀리서 축하 (조돌맹 「맵이 커진 만큼 신화 · 반짝 · 축하할 일을 멀리서도 잠깐 축하」): 큰 일이 생기면 CELEB[이름] = 때 · 'celeb' {who, tx} (신화 · 반짝은 원래 myth_news · shiny_news로 화면이 만들어요)
   'clap' {to} → 60초 안에 생긴 큰 일에만 · 한 사람에게 한 번 · 받는 사람에게 'clapped' {from} · 모두에게 'clapfx' {to} (머리 위 꽃가루 · 작은 글 하나) */
const CELEB = new Map(), CLAP_MS = 60e3;
function celeb(me, tx, ws) { if (!me || !me.name) return; CELEB.set(me.name, { t: Date.now(), by: new Set() }); if (tx) broadcast({ t: 'celeb', who: me.name, tx }, ws); }
function clapMsg(ws, me, m) {
  const to = String(m.to || '').slice(0, 24), c = CELEB.get(to);
  if (!c || to === me.name || Date.now() - c.t > CLAP_MS || c.by.has(me.name) || c.by.size > 40) return;
  c.by.add(me.name); const v = m.v === -1 ? -1 : 1; for (const [w, p] of players) if (p.name === to) send(w, { t: 'clapped', from: me.name, v });
  broadcast({ t: 'clapfx', to, from: me.name, v });   /* 12-22 조돌맹 「박수 또는 손가락 아래로 우~」: v 1 박수 · -1 우~ */
}
/* 📷 12-22 사진작가 찰칵 (조돌맹 「지나다니며 찍어 드려도 될까요 · 다른 사람 사진도 인스타그램처럼 · 컨셉을 기억」): 사진은 화면이 찍어 작은 JPEG로 보내요
   DB '__photos' 줄에 따로 (마을 기록 V와 따로 · V를 저장할 때마다 사진까지 올리지 않게) · 최근 PH_MAX장 · 한 사람 PH_GAP에 한 장 · 좋아요는 한 번씩 · 내 사진은 지울 수 있어요 */
const PHK = '__photos', PH_MAX = 36, PH_GAP = 8 * 60e3, PH_LAST = new Map(); let PHV = null, PHD = 0;
async function phLoad() { if (PHV) return PHV; try { let r = await db.get(PHK); if (!r) { await db.create(PHK, '사진첩', hashCode(crypto.randomBytes(12).toString('hex'))); r = { save: null }; } PHV = r.save && Array.isArray(r.save.l) ? r.save : { l: [] }; } catch (e) { PHV = PHV || { l: [] }; } return PHV; }
/* 💾 12-25 조돌맹 「데이터가 늘어나니 갑자기 사라지거나 빼앗길까 걱정」: 하루 한 번(한국 시각 새벽 4시 넘어) 모두의 저장을 통째로 '__snap0'~'__snap6' 줄에 (7일 · 요일마다 덮어써요)
   운영자 🏠 운영 「💾 저장 되돌리기」 → 'snap_list' · 'snap_back' {i, n} (접속 중이면 끊고 그날 저장으로) · 시험 서버 TEST_SNAP=1이면 켜자마자 한 번 */
const SNAP_N = 7, SNAP_RESET = new Set();
async function snapTake(force) { if (!V || !db.all) return; const d = kstDay(); if (!force && V.snapD === d) return; if (!force && new Date(Date.now() + 9 * 3600e3).getUTCHours() < 4) return;
  V.snapD = d; vMark(); try { const rows = await db.all(), p = {}; for (const r of rows || []) { const k = String(r.key); if (k.startsWith('__')) continue; const l = liveByKey(k), sv = (l && l[1].save) || (pending.get(k) || {}).save || r.save; if (sv) p[k] = { n: r.name, s: JSON.parse(JSON.stringify(sv)) }; }
    const i = Math.floor(Date.now() / 864e5) % SNAP_N, key = '__snap' + i; if (!(await db.get(key))) await db.create(key, '저장 사진 ' + i, hashCode(crypto.randomBytes(12).toString('hex'))); await db.save(key, { d, at: Date.now(), p }); console.log('💾 저장 사진', d, Object.keys(p).length, '명'); } catch (e) { console.error('snap', e.message); } }
setInterval(() => snapTake(false).catch(() => { }), 30 * 60e3); setTimeout(() => snapTake(!!process.env.TEST_SNAP).catch(() => { }), process.env.TEST_SNAP ? 4000 : 120e3);
async function snapList() { const out = []; for (let i = 0; i < SNAP_N; i++) { try { const r = await db.get('__snap' + i); if (r && r.save && r.save.p) out.push({ i, d: r.save.d, at: r.save.at, n: Object.values(r.save.p).map(q => q.n) }); } catch (e) { } } return out.sort((a, b) => b.at - a.at); }
async function snapBack(i, name) { const r = await db.get('__snap' + (i | 0)); if (!r || !r.save || !r.save.p) return '그 날 저장 사진이 없어요'; const ent = Object.entries(r.save.p).find(([k, q]) => q.n === name || k === String(name).toLowerCase()); if (!ent) return name + ' 님은 그날 사진에 없어요';
  const [key, q] = ent, l = liveByKey(key); if (l) { try { send(l[0], { t: 'news', text: '💾 운영자가 저장을 되돌리는 중이에요 · 잠시 뒤 다시 들어와 주세요' }); l[0].close(); } catch (e) { } await new Promise(res => setTimeout(res, 2500)); }
  const cur = await loadSave(key), sv = JSON.parse(JSON.stringify(q.s)); sv.rev = Math.max(sv.rev | 0, (cur && cur.rev) | 0) + 1000; const pd = pending.get(key); if (pd) { clearTimeout(pd.timer); pending.delete(key); } savedSig.delete(key); SNAP_RESET.add(key); await db.save(key, sv); { const l2 = liveByKey(key); if (l2) { l2[1].save = sv; try { l2[0].close(); } catch (e) { } } } console.log('💾 되돌림', name, r.save.d); return name + ' 님을 ' + r.save.d + ' 저장으로 되돌렸어요'; }
function phSave() { if (PHD) return; PHD = setTimeout(async () => { PHD = 0; try { await db.save(PHK, PHV); } catch (e) { console.error('ph', e.message); } }, 4000); }
const phPub = (p, key) => ({ i: p.i, n: p.n, img: p.img, c: p.c, w: p.w, t: p.t, ln: p.l.length, me: p.l.includes(key) ? 1 : 0, mine: p.k === key || (Array.isArray(p.gk) && p.gk.includes(key)) ? 1 : 0, g: p.g || null });
/* 👥 12-25 마을 단체 사진: 사진작가 앞에서 「단체 사진」 → 둘레(PH_NEAR) 이웃에게 「하나, 둘…」 · 3초 뒤 찍은 사람 화면이 모두를 나란히 그려 보내요 · 서버는 그때 곁에 있던 이웃만 이름을 남겨요 (8명까지) */
const PH_NEAR = 6 * 16, PH_GGAP = 90e3;
const phNearby = me => [...players.values()].filter(o => o !== me && o.name && !o.cel && Math.abs(o.x - me.x) <= PH_NEAR && Math.abs(o.y - me.y) <= PH_NEAR);
function phMsg(ws, me, m) { phLoad().then(PV => { const L = PV.l, now = Date.now();
  if (m.t === 'ph_get') return send(ws, { t: 'phl', list: L.map(p => phPub(p, me.key)) });
  if (m.t === 'ph_call') { if (now - (me.phcT || 0) < 8000) return; me.phcT = now; const ppl = phNearby(me); for (const o of ppl) { const l = liveByKey(o.key); if (l) send(l[0], { t: 'ph_call', by: me.name }); } return send(ws, { t: 'ph_call', me: 1, ppl: ppl.map(o => o.name) }); }
  if (m.t === 'ph_put') { const img = String(m.img || ''); if (!img.startsWith('data:image/jpeg;base64,') || img.length > 32000) return;
    let G = null; if (Array.isArray(m.g) && m.g.length) { const near = phNearby(me), want = new Set(m.g.map(String)); G = near.filter(o => want.has(o.name)).slice(0, 7); if (!G.length) G = null; }
    const LK = G ? 'g:' + me.key : me.key, gap = G ? PH_GGAP : PH_GAP; if (now - (PH_LAST.get(LK) || 0) < gap && !me.admin) return send(ws, { t: 'phl', note: '방금 찍었어요 · 조금 뒤에 또 찍어 드릴게요' });
    PH_LAST.set(LK, now); const p = { i: now.toString(36) + crypto.randomBytes(3).toString('hex'), n: me.name, k: me.key, img, c: String(m.c || '').replace(/[<>]/g, '').slice(0, 24), w: String(m.w || '').slice(0, 20), t: now, l: [] };
    if (G) { p.g = [me.name, ...G.map(o => o.name)]; p.gk = G.map(o => o.key); for (const o of G) { const l = liveByKey(o.key); if (l) send(l[0], { t: 'phl', gshot: p.i, by: me.name }); } }
    L.unshift(p); if (L.length > PH_MAX) L.length = PH_MAX; phSave(); return send(ws, { t: 'phl', shot: p.i, list: L.map(q => phPub(q, me.key)) }); }
  const p = L.find(q => q.i === String(m.i || '')); if (!p) return;
  if (m.t === 'ph_like') { if (!p.l.includes(me.key) && p.k !== me.key) { p.l.push(me.key); phSave(); } return send(ws, { t: 'phl', list: L.map(q => phPub(q, me.key)) }); }
  if (m.t === 'ph_del' && (p.k === me.key || me.admin)) { PV.l = L.filter(q => q !== p); phSave(); return send(ws, { t: 'phl', list: PV.l.map(q => phPub(q, me.key)) }); }
}).catch(e => console.error('ph', e.message)); }
function duoMsg(ws, me, m) {
  const now = Date.now();
  if (m.t === 'duo_ask') { if (me.duo || now - (me.duoT || 0) < 4000) return; me.duoT = now; const [w, o] = pById(m.to | 0); if (!o || o === me || o.duo || !w) return send(ws, { t: 'duo_no', msg: '지금은 같이 걸을 수 없어요' }); if (Math.abs(o.x - me.x) > 64 || Math.abs(o.y - me.y) > 64) return send(ws, { t: 'duo_no', msg: '조금 더 가까이 가서 청해요' }); o.duoReq = { from: me.id, t: now }; return send(w, { t: 'duo_ask', from: me.id, n: me.name }); }
  if (m.t === 'duo_ok') { const r = me.duoReq; me.duoReq = null; if (!r || r.from !== (m.to | 0) || now - r.t > 60000 || me.duo) return; const [w, o] = pById(r.from); if (!o || o.duo) return; o.duo = me.id; me.duo = o.id; o.duoLead = 1; me.duoLead = 0; broadcast({ t: 'duo', a: o.id, b: me.id }); return; }
  if (m.t === 'duo_no') { const r = me.duoReq; me.duoReq = null; if (!r) return; const [w] = pById(r.from); if (w) send(w, { t: 'duo_no', msg: me.name + ' 님은 지금은 혼자 걷고 싶대요' }); return; }
  if (m.t === 'duo_end') return duoEnd(me);
}
/* 🔥 12-14 모닥불 (조돌맹 「곳곳에 모닥불 · 유저가 직접 켜고 모여서 · 호감도는 드러나지 않다가 불이 꺼지면 자연스럽게」): FIRES는 메모리만 · 8분 · 켠 사람은 5분에 한 번 · 15초마다 불 곁(56×40px) 사람끼리 함께한 시간을 V.bond["a|b"]에 (초 · 숫자는 안 보여요) · 꺼질 때 1분 넘게 곁에 있던 사람에게 'fire_end' (누가 켰는지 · 함께한 사람과 쌓인 정도를 말로만) */
const FIRES = {}, FIRE_MS = process.env.TEST_FIRE ? 75000 : 8 * 60 * 1000;   /* 시험 서버(TEST_FIRE=1)는 75초 */
const firePub = () => { const o = {}; for (const i in FIRES) o[i] = { by: FIRES[i].by, end: FIRES[i].end }; return { t: 'fires', f: o }; };
const bondKey = (a, b) => a < b ? a + '|' + b : b + '|' + a;
const bondLv = sec => sec < 600 ? 0 : sec < 3600 ? 1 : sec < 14400 ? 2 : 3;
function fireMsg(ws, me, m) {
  const i = m.i | 0, x = Number(m.x), y = Number(m.y), now = Date.now();
  if (i < 0 || i > 31 || !Number.isFinite(x) || !Number.isFinite(y)) return;
  if (FIRES[i]) return send(ws, firePub());
  if (Math.abs(me.x - x) > 48 || Math.abs(me.y - y) > 48) return send(ws, { t: 'fire_no', msg: '모닥불 곁에서 켜요' });
  if (!me.admin && now - (me.fireT || 0) < 5 * 60 * 1000) return send(ws, { t: 'fire_no', msg: '방금 불을 지폈어요 · 조금 있다 다시 켤 수 있어요' });
  me.fireT = now; FIRES[i] = { by: me.name, bk: me.key, x, y, end: now + FIRE_MS, who: {} }; broadcast(firePub());
}
function fireEnd(i) {
  const f = FIRES[i]; delete FIRES[i]; broadcast(firePub()); if (!f) return;
  const keys = Object.keys(f.who).filter(k => f.who[k].s >= 60), names = {}; keys.forEach(k => names[k] = f.who[k].n);
  for (const [ws, p] of players) { if (!keys.includes(p.key)) continue;
    const w = keys.filter(k => k !== p.key).map(k => [names[k], bondLv((V && V.bond && V.bond[bondKey(p.key, k)]) | 0)]);
    send(ws, { t: 'fire_end', by: f.by, mine: p.key === f.bk ? 1 : 0, n: keys.length, w }); }
}
setInterval(() => { try { const now = Date.now(); for (const i in FIRES) { const f = FIRES[i]; const near = [];
  for (const p of players.values()) if (p.here && !(p.m & 4) && Math.abs(p.x - f.x) < 56 && Math.abs(p.y - f.y) < 40) near.push(p);
  near.forEach(p => { const w = f.who[p.key] || (f.who[p.key] = { n: p.name, s: 0 }); w.s += 15; });
  if (near.length > 1 && V) { V.bond = V.bond || {}; for (let a = 0; a < near.length; a++) for (let b = a + 1; b < near.length; b++) { const k = bondKey(near[a].key, near[b].key); if (k in V.bond || Object.keys(V.bond).length < 20000) V.bond[k] = (V.bond[k] | 0) + 15; } vMark(); }
  if (now >= f.end) fireEnd(i); } } catch (e) { console.error('fire', e.message); } }, 15000);
const duoList = () => { const out = []; for (const p of players.values()) if (p.duo && p.duoLead) out.push([p.id, p.duo]); return out; };
const colorOf = name => { let h = 0; for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0; return h % 6; };

/* ---------- 3·4단계: 외형 · 가방 검증 · 교환 ---------- */
const FISH_N = 200;                                   // 게임의 본 도감 물고기 수
const SEASON_FISH = [[1, 1], [0, 2], [2, 3], [3, 5], [0, 2], [1, 3], [2, 4], [3, 5]]; // 계절 한정 [희귀도, 낚시터] — 게임의 SEASONS 순서
const ISLE_FIRST = FISH_N + SEASON_FISH.length, ISLE_N = 20;   // 2부 안개 섬 20종 (id 208~227)
const PTY_FIRST = ISLE_FIRST + ISLE_N, PTY_RAR = [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 4], BOSS_ID = PTY_FIRST + 12;   // 배낚시 12종 (228~239) + 거대 참다랑어 (240)
const MK_FIRST = BOSS_ID + 1, MK_RAR = [0, 0, 0, 1, 1, 2];   // 물결 시장 6종 (241~246)
const MYTH_FIRST = MK_FIRST + MK_RAR.length, MYTH_Z = [1, 2, 3, 4, 5, 6];   // 신화 6종 (247~252) · 낚시터마다 1종 · index.html MYTH_RAW와 같은 순서
const MYTH_PRICE = [20000, 80000, 300000, 1000000, 2500000, 3000000];   /* 2026-11-30: 낚시터 문 값에 맞춰 (index.html과 같아요) */
const isMyth = id => id >= MYTH_FIRST && id < MYTH_FIRST + MYTH_Z.length;
/* 배낚시 2탄 (2026-11-04): 24종 (253~276) + 보스 2종 (277 왕청새치 · 278 대왕오징어) — index.html PTY2_RAW · BOSS2_RAW와 같은 순서 */
const PTY2_FIRST = MYTH_FIRST + MYTH_Z.length, PTY2_RAR = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4];
const BOSS_IDS = [BOSS_ID, PTY2_FIRST + PTY2_RAR.length, PTY2_FIRST + PTY2_RAR.length + 1], BOSS_PRICE = [20000, 30000, 40000];
const BOSS_NAMES = ['거대 참다랑어', '왕청새치', '대왕오징어'];
const isBoss = id => BOSS_IDS.indexOf(id) >= 0;
const isPty2 = id => id >= PTY2_FIRST && id < PTY2_FIRST + PTY2_RAR.length;
/* 물고기 2배 (2026-11-05): 마을 1~5 각 40종 (279~478) · 안개 섬 새 낚시터 9 안개 연못 · 10 안개 계곡 · 11 산호초 해안 각 40종 (479~598) — index.html FISH2와 같은 순서 */
const VIL2_FIRST = PTY2_FIRST + PTY2_RAR.length + 2, ISX_FIRST = VIL2_FIRST + 200, RAR40 = i => i < 16 ? 0 : i < 28 ? 1 : i < 36 ? 2 : i < 38 ? 3 : 4;
const isV2 = id => id >= VIL2_FIRST && id < ISX_FIRST, isIsx = id => id >= ISX_FIRST && id < ISX_FIRST + 120;
const zone2 = id => isV2(id) ? 1 + Math.floor((id - VIL2_FIRST) / 40) : 9 + Math.floor((id - ISX_FIRST) / 40);
const rar2 = id => RAR40((id - (isV2(id) ? VIL2_FIRST : ISX_FIRST)) % 40);
/* 갯것 40종 (2026-11-09 · 599~638): 통발로만 · 손맛 도감에 들어가요 · 반짝은 없어요 — index.html GET_RAW와 같은 순서 [낚시터, 희귀도] */
const GET_FIRST = ISX_FIRST + 120;
const GET_ZR = [[1,0],[1,1],[1,2],[1,3],[2,0],[2,1],[2,2],[2,3],[3,0],[3,1],[3,2],[3,3],[4,0],[4,1],[4,2],[4,4],[5,0],[5,1],[5,2],[5,4],[8,0],[8,1],[8,2],[8,3],[6,0],[6,1],[6,2],[6,4],[9,0],[9,1],[9,2],[9,3],[10,0],[10,1],[10,2],[10,3],[11,0],[11,1],[11,2],[11,4]];
const isGet = id => id >= GET_FIRST && id < GET_FIRST + GET_ZR.length;
/* 3차-2 물안개 숲 섬 100종 (639~738) [낚시터, 희귀도] — index.html FISH3와 같은 순서 */
const ISY_FIRST = GET_FIRST + GET_ZR.length, ISY_ZR = [[13, 0], [13, 0], [13, 0], [13, 0], [13, 0], [13, 0], [13, 0], [13, 0], [13, 0], [13, 0], [13, 0], [13, 0], [13, 0], [13, 0], [13, 1], [13, 1], [13, 1], [13, 1], [13, 1], [13, 1], [13, 1], [13, 1], [13, 1], [13, 1], [13, 2], [13, 2], [13, 2], [13, 2], [13, 2], [13, 2], [13, 3], [13, 3], [13, 4], [13, 4], [14, 0], [14, 0], [14, 0], [14, 0], [14, 0], [14, 0], [14, 0], [14, 0], [14, 0], [14, 0], [14, 0], [14, 0], [14, 0], [14, 1], [14, 1], [14, 1], [14, 1], [14, 1], [14, 1], [14, 1], [14, 1], [14, 1], [14, 1], [14, 2], [14, 2], [14, 2], [14, 2], [14, 2], [14, 2], [14, 3], [14, 3], [14, 4], [14, 4], [15, 0], [15, 0], [15, 0], [15, 0], [15, 0], [15, 0], [15, 0], [15, 0], [15, 0], [15, 0], [15, 0], [15, 0], [15, 0], [15, 1], [15, 1], [15, 1], [15, 1], [15, 1], [15, 1], [15, 1], [15, 1], [15, 1], [15, 1], [15, 2], [15, 2], [15, 2], [15, 2], [15, 2], [15, 2], [15, 3], [15, 3], [15, 4], [15, 4]];
/* 3차-3 달콤섬 · 소복섬 80종 (739~818) — index.html FISH4와 같은 순서 */
const ISY_ZR2 = [[16, 0], [16, 0], [16, 0], [16, 0], [16, 0], [16, 0], [16, 0], [16, 0], [16, 1], [16, 1], [16, 1], [16, 1], [16, 1], [16, 1], [16, 2], [16, 2], [16, 3], [16, 3], [16, 4], [16, 4], [17, 0], [17, 0], [17, 0], [17, 0], [17, 0], [17, 0], [17, 0], [17, 0], [17, 1], [17, 1], [17, 1], [17, 1], [17, 1], [17, 1], [17, 2], [17, 2], [17, 3], [17, 3], [17, 4], [17, 4], [18, 0], [18, 0], [18, 0], [18, 0], [18, 0], [18, 0], [18, 0], [18, 0], [18, 1], [18, 1], [18, 1], [18, 1], [18, 1], [18, 1], [18, 2], [18, 2], [18, 3], [18, 3], [18, 4], [18, 4], [19, 0], [19, 0], [19, 0], [19, 0], [19, 0], [19, 0], [19, 0], [19, 0], [19, 1], [19, 1], [19, 1], [19, 1], [19, 1], [19, 1], [19, 2], [19, 2], [19, 3], [19, 3], [19, 4], [19, 4]];
ISY_ZR.push(...ISY_ZR2);
/* 3차-5 축제 5세트 20종 · 제주 8종 · 깊은 물 6종 (819~852) — index.html FEST2 · JEJU_RAW · HID_RAW와 같은 순서 */
ISY_ZR.push(...[[5, 0], [5, 1], [5, 2], [5, 4], [1, 0], [1, 1], [1, 2], [1, 4], [16, 0], [16, 1], [16, 2], [16, 4], [2, 0], [2, 1], [2, 2], [2, 4], [3, 0], [3, 1], [3, 2], [4, 4], [20, 0], [20, 0], [20, 1], [20, 1], [20, 2], [20, 2], [20, 3], [20, 4], [21, 2], [21, 2], [21, 3], [21, 3], [21, 4], [21, 4]]);
const isIsy = id => id >= ISY_FIRST && id < ISY_FIRST + ISY_ZR.length;
/* 🌌 초월 물고기 6종 (853~858): 태초 3 · 무한 2 · 창세 1 — 어느 낚시터에서든 직접 낚을 때 아주 아주 가끔 (index.html ULT_RAW와 같은 순서) */
const ULT_FIRST = ISY_FIRST + ISY_ZR.length, ULT_G = [6, 6, 6, 7, 7, 8], ULT_PRICE = [5e7, 5e7, 5e7, 2e8, 2e8, 5e8], ULT_GN = { 6: '태초', 7: '무한', 8: '창세' };
const isUlt = id => id >= ULT_FIRST && id < ULT_FIRST + ULT_G.length;
/* 🌳 정원 연못 20종 (859~878 · index.html GDN_RAW와 같은 순서): 흔함 8 · 보통 6 · 희귀 4 · 영웅 1 · 전설 1 */
const GDN_FIRST = ULT_FIRST + ULT_G.length, GDN_R = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 4];
const isGdn = id => id >= GDN_FIRST && id < GDN_FIRST + GDN_R.length;
/* 🐚 산호 군도 20종 (879~898 · index.html SEA2_RAW와 같은 순서 · 2026-12-01): 남쪽 바다 섬 석호 zone 23 · 헤엄치거나 나는 탈것으로만 가요 */
const SEA2_FIRST = GDN_FIRST + GDN_R.length, SEA2_R = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 4];
const isSea2 = id => id >= SEA2_FIRST && id < SEA2_FIRST + SEA2_R.length;
/* 🏞️ 동쪽 깊은 호수 5곳 150종 (2026-12-14 · index.html E3_RAW와 같은 순서): zone 24~28 · 30종씩 */
const E3_FIRST = SEA2_FIRST + SEA2_R.length, E3_R = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 4], E3_N = 150;
const isE3 = id => id >= E3_FIRST && id < E3_FIRST + E3_N;
const SPR_FIRST = E3_FIRST + E3_N, SPR_R = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 4], isSpr = id => id >= SPR_FIRST && id < SPR_FIRST + SPR_R.length;   /* 🫧 12-14 처음 샘 zone 29 */
const WELL_FIRST = SPR_FIRST + SPR_R.length, WELL_R = [0, 1, 2, 3, 4], isWell = id => id >= WELL_FIRST && id < WELL_FIRST + WELL_R.length;   /* 🪣 12-15 우물 zone 30 · 5종 · 새 물고기 묶음은 이제 WELL 뒤에 */
const F4_FIRST = WELL_FIRST + WELL_R.length, F4_N = 90, isF4 = id => id >= F4_FIRST && id < F4_FIRST + F4_N;   /* 🗺️ 12-21 먼 동쪽 zone 31~33 · 30종씩 · 등급 차례는 E3_R · 새 물고기 묶음은 이제 F4 뒤에 */
const F5_FIRST = F4_FIRST + F4_N, F5_N = 60, isF5 = id => id >= F5_FIRST && id < F5_FIRST + F5_N;   /* 🌫️ 12-23 처음 샘 너머 zone 34 · 35 · 30종씩 · E3_R 차례 · 새 물고기 묶음은 이제 F5 뒤에 */
const MPF_FIRST = F5_FIRST + F5_N, MPF_R = [4, 3, 2, 2, 2, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0], MPF_N = 15, isMpf = id => id >= MPF_FIRST && id < MPF_FIRST + MPF_N;   /* 🏞️ 12-25 모두의 물가 zone 36 · 이름은 투표 (V.mp.fz) · 새 물고기 묶음은 이제 이 뒤에 */
const FISH_MAX = MPF_FIRST + MPF_N;
const ZONE_PRICE = [8, 30, 90, 280, 950, 2000, 400, 100, 2000, 2400, 2600, 400, 2800, 3000, 3200, 15000, 16000, 9000, 10000, 3000, 9000, 2600, 25000, 35000, 50000, 70000, 100000, 140000, 400000, 30, 180000, 230000, 300000, 500000, 650000, 650000],   /* 12-08 다시 깔기 · index.html과 같아요 · 29 = 🪣 우물 */ RAR_MULT = [1, 2.2, 5, 20, 120];   // 2026-11-09: 영웅 · 전설 값 올림 (index.html RARITY와 같아요)
const rarOf = i => i < 8 ? 0 : i < 14 ? 1 : i < 18 ? 2 : i < 19 ? 3 : 4;
/* 💰 2026-12-07 조돌맹 「잡을 때 손맛 돈 말고 팔 때 설레게」: 손맛 보너스(값 ×5)를 없애고 그만큼 파는 값에 (보통 ×6 · 신화 · 초월 ×2) · index.html SELL_X와 같아요 */
const SELL_X = 9, SELL_MX = 2;
const fishSell = id => fishPrice(id) * ((isMyth(id) || isUlt(id)) ? SELL_MX : SELL_X);
function fishPrice(id) {
  let z, r;
  if (isUlt(id)) return ULT_PRICE[id - ULT_FIRST];
  if (isGdn(id)) { z = 21; r = GDN_R[id - GDN_FIRST]; return Math.round(ZONE_PRICE[z] * RAR_MULT[r]); }
  if (isSea2(id)) { z = 22; r = SEA2_R[id - SEA2_FIRST]; return Math.round(ZONE_PRICE[z] * RAR_MULT[r]); }
  if (isMpf(id)) return Math.round(ZONE_PRICE[35] * RAR_MULT[MPF_R[id - MPF_FIRST]]);
  if (isF5(id)) { const k = id - F5_FIRST; z = 33 + Math.floor(k / 30); r = E3_R[k % 30]; return Math.round(ZONE_PRICE[z] * RAR_MULT[r]); }
  if (isF4(id)) { const k = id - F4_FIRST; z = 30 + Math.floor(k / 30); r = E3_R[k % 30]; return Math.round(ZONE_PRICE[z] * RAR_MULT[r]); }
  if (isWell(id)) { z = 29; r = WELL_R[id - WELL_FIRST]; return Math.round(ZONE_PRICE[z] * RAR_MULT[r]); }
  if (isSpr(id)) { z = 28; r = SPR_R[id - SPR_FIRST]; return Math.round(ZONE_PRICE[z] * RAR_MULT[r]); }
  if (isE3(id)) { const k = id - E3_FIRST; z = 23 + Math.floor(k / 30); r = E3_R[k % 30]; return Math.round(ZONE_PRICE[z] * RAR_MULT[r]); }
  if (id < 100) { z = Math.floor(id / 20); r = rarOf(id % 20); }
  else if (id < FISH_N) { z = Math.floor((id - 100) / 20); r = rarOf((id - 100) % 20); }
  else if (isGet(id)) { z = GET_ZR[id - GET_FIRST][0] - 1; r = GET_ZR[id - GET_FIRST][1]; }
  else if (isIsy(id)) { z = ISY_ZR[id - ISY_FIRST][0] - 1; r = ISY_ZR[id - ISY_FIRST][1]; }
  else if (isBoss(id)) return BOSS_PRICE[BOSS_IDS.indexOf(id)];
  else if (isV2(id) || isIsx(id)) { z = zone2(id) - 1; r = rar2(id); }
  else if (isPty2(id)) { z = 6; r = PTY2_RAR[id - PTY2_FIRST]; }
  else if (isMyth(id)) return MYTH_PRICE[id - MYTH_FIRST];   // 신화는 상점에서 '와!' 소리가 나게 (index.html MYTH_PRICE와 같아요)
  else if (id >= MK_FIRST) { z = 7; r = MK_RAR[id - MK_FIRST]; }
  else if (id >= PTY_FIRST) { z = 6; r = PTY_RAR[id - PTY_FIRST]; }
  else if (id >= ISLE_FIRST) { z = 5; r = rarOf(id - ISLE_FIRST); }
  else { const s = SEASON_FISH[id - FISH_N]; if (!s) return 0; r = s[0]; z = s[1] - 1; }
  return Math.max(1, Math.round(ZONE_PRICE[z] * RAR_MULT[r]));
}
const validFish = id => Number.isInteger(id) && id >= 0 && id < FISH_MAX;
const invOf = s => (s && s.inv) || {};
const ITEM_IDS = ['b_shx', 'b_legend_s', 'b_myth', 'b_giant', 'b_scr', 'b_gear', 'b_lux', 'b_ult', 'flesh', 'scale', 'note', 'shell', 'weed', 'pearl', 'feather', 'thread', 'sail', 'toy', 'map', 'b_dough', 'b_shine', 'b_legend_n', 'b_legend', 'shard', 'soup', 'grill', 'snack', 'charm', 'knack'];   // index.html ITEMS와 같아야 해요
/* 2026-11-05 재료 정리: 직업 재료 다섯 가지는 「✨ 솜씨 재료」 하나로, 방수 판자 → 판자, 꽃 염료 → 꽃잎 돛천, 라벤더꿀 → 들꽃꿀 (index.html MERGE와 같아요) */
const MERGE = { scale: 'knack', pearl: 'knack', feather: 'knack', note: 'knack', thread: 'knack', wplank: 'plank', dye: 'cloth', honey_lav: 'honey' };
const mk = k => MERGE[k] || k;
const mkKey = k => typeof k === 'string' && k.startsWith('i:') ? 'i:' + mk(k.slice(2)) : k;
function foldItems(s) { const it = s && s.items; if (!it || typeof it !== 'object') return; for (const k in MERGE) if (it[k]) { it[MERGE[k]] = (it[MERGE[k]] | 0) + (it[k] | 0); delete it[k]; } }
const itemsOf = s => (s && s.items && typeof s.items === 'object') ? s.items : {};
/* 교환 열쇠: 물고기 번호 · 'i:아이템' · 'g'(골드) */
const keyKind = k => k === 'g' ? 'g' : (typeof k === 'string' && k.startsWith('i:') && ITEM_IDS.includes(k.slice(2))) ? 'i' : validFish(+k) && String(+k) === String(k) ? 'f' : null;
function hasKey(s, k, n) { k = mkKey(k); const t = keyKind(k); if (t === 'g') return (Number(s && s.gold) || 0) >= n; if (t === 'i') return (itemsOf(s)[k.slice(2)] | 0) >= n; if (t === 'f') return has(s, +k, n); return false; }
const has = (s, id, n) => (invOf(s)[id] | 0) >= n;
/* 직업 노드 단계 (index.html의 rk와 같아요) */
const JOB_LOCK_MS = 0;   // 직업 3.0: 바꿔도 마지막 스킬이 꺼지지 않아요
const jobLocked = s => { const j = s && s.job; return !!(j && j.ch && Date.now() - j.ch < JOB_LOCK_MS); };
const jobRank = (s, job, node) => 0;   /* 2026-12-01 조돌맹 「직업은 아예 없는 쪽으로」: 직업 기술 · 패시브는 모두 꺼요 */
const jobRankOld = (s, job, node) => { const j = s && s.job; if (!j || j.id !== job || !j.pts || !j.pts[job]) return 0; return j.pts[job][node] | 0; };   // 직업 3.0 (index.html capLocked와 같아요): 바꿔도 마지막 스킬이 꺼지지 않아요
const VL_CUM = [0, 0]; for (let L = 1; L < 30; L++) VL_CUM[L + 1] = VL_CUM[L] + Math.round(40 * Math.pow(L, 1.5));
const vlOf = v => { const xp = v && Number.isFinite(v.xp) ? v.xp : 0; let L = 1; while (L < 30 && xp >= VL_CUM[L + 1]) L++; return L; };
const cleanText = (t, max) => String(t || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// 친구에게 보여 줄 외형: 목록에 있고, 무료이거나 가진 것만
/* 🎀 치장 값 표 (12-08 밤 · 화면 COS에서 꺼내 tests/cos_price.py --write로 만들어요) · 되팔면 반값 */
const DROPS = (() => { try { return JSON.parse(require('fs').readFileSync(path.join(__dirname, 'drops.json'), 'utf8')); } catch (e) { console.error('drops.json 없음', e.message); return { items: [], dye: [], hairN: 34, hsN: 28 }; } })();   /* 🎁 12-25 물결 보물 (index.html TD_ALL · tables.py dropMap) */
const DROP_BY = {}; for (const q of DROPS.items || []) DROP_BY[q[0]] = { k: q[1], T: q[2] | 0 };
const COS_PRICE = (() => { try { return JSON.parse(require('fs').readFileSync(path.join(__dirname, 'cos_price.json'), 'utf8')); } catch (e) { console.error('cos_price.json 없음', e.message); return {}; } })();
const COS_RESELL = 0.5;
/* 🐟 12-09 어떤 물고기가 물지 서버가 골라요 (fish_pool.json · tests/tables.py가 화면 POOL에서 만들어요)
   화면은 던질 때 지금 조건(때 · 날씨 · 자리)에 맞는 물고기를 등급별로 보내고(p · ev), 서버는 표에 있는 것만 받고 「언제나 무는 것(w)」은 꼭 넣은 뒤 하나를 골라요.
   손맛 도감에 새로 들어오는 종은 서버가 고르고 화면이 낚았다고 알린(hold) 것만 (spOk · checkSdex) */
const FPOOL = (() => { try { return JSON.parse(require('fs').readFileSync(path.join(__dirname, 'fish_pool.json'), 'utf8')); } catch (e) { console.error('fish_pool.json 없음', e.message); return { p: {}, ev: {} }; } })();
function spPick(z, r, m) {
  const ok = k => { const P = FPOOL.p[z + '-' + k]; if (!P) return []; const A = new Set(P.a), got = new Set(P.w); const L = Array.isArray(m.p) && Array.isArray(m.p[k]) ? m.p[k] : []; for (const id of L.slice(0, 80)) if (A.has(id | 0)) got.add(id | 0); return [...got]; };
  const one = L => L[(Math.random() * L.length) | 0];
  const top = Math.max(2, r);
  if (Array.isArray(m.ev) && Math.random() < .1) { const ev = m.ev.slice(0, 30).map(x => x | 0).filter(id => { const e = FPOOL.ev[id]; return e && e[0] === z && e[1] <= top; }); if (ev.length) return one(ev); }
  let pool = []; for (let k = r; k >= 0 && !pool.length; k--) pool = ok(k); for (let k = r + 1; k <= top && !pool.length; k++) pool = ok(k);   /* 위로는 희귀까지만 (화면 rtOk와 같아요) */
  for (let k = r; k >= 0 && !pool.length; k--) pool = (FPOOL.p[z + '-' + k] || {}).a || [];
  return pool.length ? one(pool) : -1;
}
const LOOK_IDS = {
  gb: ['', 'gb_paper', 'gb_news', 'gb_pinkp', 'gb_bluep', 'gb_leaf', 'gb_mleaf', 'gb_gleaf', 'gb_lily', 'gb_log', 'gb_raft', 'gb_plank', 'gb_broken', 'gb_bucket', 'gb_crate', 'gb_tire', 'gb_rowb', 'gb_rowr', 'gb_rowm', 'gb_rowy', 'gb_canoe', 'gb_canoeg', 'gb_tubp', 'gb_tuby', 'gb_basket', 'gb_bowl', 'gb_shoe', 'gb_hat', 'gb_ice', 'gb_bottle', 'gb_sponge', 'gb_origami', 'gb_rainp', 'gb_lotus', 'gb_wlotus', 'gb_banana', 'gb_melon', 'gb_pump', 'gb_peach', 'gb_walnut', 'gb_shell', 'gb_teacup', 'gb_tub', 'gb_duck', 'gb_frog', 'gb_otter', 'gb_capy', 'gb_sailw', 'gb_sailr', 'gb_sails', 'gb_lampb', 'gb_flowerb', 'gb_umb', 'gb_raftf', 'gb_catb', 'gb_dog', 'gb_donut', 'gb_broke2', 'gb_snowb', 'gb_swan', 'gb_bswan', 'gb_pswan', 'gb_turtle', 'gb_whale', 'gb_gondola', 'gb_sailp', 'gb_junk', 'gb_cloudb', 'gb_moonb', 'gb_cake', 'gb_sushi', 'gb_icecr', 'gb_bear', 'gb_croc', 'gb_piano', 'gb_bathduck', 'gb_lantf', 'gb_teapot', 'gb_shoe2', 'gb_viking', 'gb_titanic', 'gb_liner', 'gb_steam', 'gb_dragonb', 'gb_sub', 'gb_hotair', 'gb_sakura', 'gb_ghost', 'gb_candy', 'gb_crown', 'gb_island', 'gb_phoenix', 'gb_crystal', 'gb_rainbow', 'gb_starb', 'gb_koi', 'gb_palace', 'gb_aurorab', 'gb_galaxy', 'gb_sundrag', 'gb_dream'],   /* ⛵ 12-23 밤 배 (gacha) */
  rg: ['', 'rg_check', 'rg_flower', 'rg_snow', 'rg_bell', 'rg_lamp', 'rg_flag', 'rg_balloon', 'rg_pin', 'rg_petal', 'rg_star', 'rg_gold'],   /* 🎀 12-15 탈것 꾸미기 (index.html RGEAR) */
  hat: ['straw', 'nohat', 'cap', 'bucket', 'beanie', 'ribbon', 'flower', 'catear', 'frog', 'crown', 'lily', 'fishhat', 'shell', 'captain', 'moonband', 'maple', 'snowcap', 'lotus', 'leaf', 'whalehat', 'jelly', 'mooncrown', 'pirate', 'tiara', 'bearhood', 'bunnyhood', 'cathood', 'pandahood', 'penguinhood', 'foxhood', 'dinohood', 'pumpkin', 'witchhat', 'ghosthead', 'mummyhead', 'wolfhood', 'clownwig', 'devilhorns', 'nightcap', 'chefhat', 'knighthelm', 'halo', 'bunnyears', 'ebcrown', 'laurel', 'aurora'],
  o: ['tee', 'stripe', 'apron', 'overall', 'raincoat', 'hoodie', 'star', 'suit', 'vest', 'sailor', 'wave', 'pondrobe', 'streamsuit', 'sunset', 'deepsea', 'starcloak', 'lifejacket', 'fogcoat', 'masterjacket', 'pd_pink', 'pd_sky', 'pd_lav', 'pd_rose', 'pd_snow', 'pd_sea', 'pd_gold', 'bearsuit', 'bunnysuit', 'catsuit', 'pandasuit', 'penguinsuit', 'foxsuit', 'dinosuit', 'witchrobe', 'dracula', 'ghostsheet', 'mummysuit', 'skeleton', 'wolfsuit', 'clownsuit', 'xtee_r', 'xtee_n', 'xtee_m', 'xtee_y', 'xtee_k', 'xtee_w', 'mtee', 'school', 'pajama', 'chef', 'hanbok_p', 'hanbok_b', 'knight', 'idol', 'ebsuit', 'stardress', 'legendcoat', 'mastercape'],
  fa: ['', 'fangs', 'skullpaint', 'zombie', 'rednose', 'glasses', 'sunglasses', 'heartglasses', 'mask', 'eyepatch', 'mustache', 'blush', 'starsticker', 'whiskers', 'tearpoint'],
  bk: ['', 'dracape', 'devilwings', 'xcape_n', 'xcape_r', 'xcape_k', 'angelwings', 'fairywings', 'butterfly', 'bearbag', 'ebwings', 'flagback', 'kingcape', 'rainbowwings'],
  tf: ['', 'tf_silver', 'tf_gold', 'tf_rainbow'],
  ft: ['', 'ft_petal', 'ft_star', 'ft_drop'],
  rod: ['bamboo', 'mintrod', 'sakura', 'rainbowrod', 'goldrod', 'lotusrod', 'coral', 'galaxy', 's_rod1', 's_rod2', 's_rod3', 's_rod4', 's_rod5'],
  bob: ['basicbob', 'heartbob', 'mushbob', 'catbob', 'goldbob', 'duck', 'leafbob', 'starfish', 'starbob', 'sb_pearl', 'sb_prism', 'sb_rainbow', 'sb_star'],
  ti: ['', 't_new', 't_villager', 't_nap', 't_cat', 't_big', 't_luck', 't_rich', 't_pond', 't_stream', 't_beach', 't_sea', 't_moon', 't_master', 't_enh10', 't_enh15', 't_enh20', 't_pet_ruby', 't_pet_dot', 't_pet_nurung', 't_pet_kkam', 't_pet_churi', 't_pet_arong', 't_pet_kero', 't_s1', 't_s2', 't_s3', 't_s4', 't_s5', 't_s6', 't_smaster', 't_ebvip', 't_jackpot', 't_cup', 't_bounty', 't_host', 't_a_pearl', 't_a_moon', 't_a_tea', 't_a_star', 't_a_cloud', 't_a_sea', 't_fest', 't_medal', 't_regular', 't_vf1', 't_vf2',
    't_sh1', 't_sh10', 't_sh30', 't_myth',
    ...['fish', 'sch', 'cra', 'tam', 'mer', 'pro', 'hun'].flatMap(j => [1, 2, 3].map(r => 't_j' + j + r))]
};
/* 치장 3.0 (2026-11-05): 명품 찌 · 낚싯대 · 세트 · 섬 전용 — index.html COS와 같은 id */
LOOK_IDS.bob.push("b_pebble", "b_tulip", "b_mint", "b_shell", "b_feather", "b_bubble", "b_lamp", "b_koi", "b_coral", "b_needle", "b_comet", "b_aurora2", "b_moonpearl", "b_tidecrown", "b_seaheart", "b_eternal");   /* 🎣 12-08 새 찌 16 */
LOOK_IDS.bob.push("b2_cork", "b2_egg", "b2_berry", "b2_clover", "b2_daisy", "b2_cherry", "b2_frog", "b2_pengu", "b2_lemon", "b2_donut", "b2_chick", "b2_icecream", "b2_bee", "b2_lily", "b2_sprout", "b2_bear", "b2_rabbit", "b2_paperboat", "b2_cactus", "b2_jelly", "b2_teacup", "b2_owl", "b2_chorong", "b2_icicle", "b2_unihorn", "b2_rbfish", "b2_abyss");   /* 🎣 12-08 밤 찌 27 (소박한 찌 14) */
LOOK_IDS.bob.push(["b_cherry", "b_icecream", "b_strawberry", "b_donut", "b_clover", "b_frog", "b_penguin", "b_bunny", "b_sushi", "b_moon", "b_bell", "b_lantern", "b_rubber", "b_crystal", "b_jelly", "b_cloud", "b_ghost", "b_heart2", "b_music", "b_planet", "b_lotus", "b_snowglobe", "b_whale", "b_phoenix", "b_gem", "b_clock", "b_dragon", "b_angel", "b_sun", "b_galaxy", "b_crown", "b_rainbowp", "b_hourglass", "b_starheart", "b_acorn", "b_maple2", "b_pepero", "b_snowman", "b_gift", "b_lucky", "i_fogbob", "i_clambob", "i_lanternfish", "i_dragonbob"]);
LOOK_IDS.rod.push(["r_bone", "r_neon", "r_heart", "r_wand", "r_sakura2", "r_ice", "r_trident", "r_thunder", "r_saber", "r_aurora", "r_dragon", "r_gold2", "r_cosmos", "r_maple", "r_candy", "i_rodcoral", "i_rodfog"]);
LOOK_IDS.hat.push("h_xknit", "h_xtree", "h_xantler", "h_xstar");   /* 🎁 12-24 크리스마스 낚시로만 */
LOOK_IDS.hat.push(["h_wizard", "h_coral", "h_dragon", "h_angel", "h_dark", "h_tricorn", "h_royal", "h_snap", "h_headset", "h_maid", "h_tophat", "h_sheep", "h_starpin", "h_beret", "h_santa", "h_rudolph", "i_keepcap", "i_seahelm"]);
LOOK_IDS.o.push(["o_wizard", "o_mermaid", "o_dragon", "o_angel", "o_dark", "o_navy", "o_royal", "o_zip", "o_varsity", "o_leather", "o_maid", "o_butler", "o_trench", "o_santa", "o_snow", "i_keeper", "i_seadragon"]);
LOOK_IDS.bk.push(["k_wizard", "k_shell", "k_dragon", "k_seraph", "k_dark", "k_navy", "k_royal", "k_guitar", "k_neon", "k_fishbag", "k_moon", "k_maple", "k_snow", "i_lantern", "i_seawing"]);
LOOK_IDS.fa.push(["f_monocle", "f_heart", "f_bandaid", "f_goggle", "f_freckle"]);
const ENH_TITLE_NEED = { t_enh10: 10, t_enh15: 15, t_enh20: 20, t_enh25: 25, t_enh30: 30, t_enh35: 35, t_enh40: 40 };
LOOK_IDS.rod.push('r_music', 'r_cat', 'r_choco', 'r_jelly', 'r_snowflake', 'r_whale', 'r_phoenix', 'r_starlight');
LOOK_IDS.rod.push('rx_tide', 'rx_firework', 'rx_volcano', 'rx_typhoon', 'rx_glacier', 'rx_moon', 'rx_kraken', 'rx_blackhole', 'rx_rbdragon', 'rx_genesis'); LOOK_IDS.bob.push('bx_flame', 'bx_frost', 'bx_wind', 'bx_moonbun', 'bx_galaxy2', 'bx_egg');
LOOK_IDS.rod.push('r_firefly', 'r_music', 'r_moon', 'r_sakura3', 'r_rainfall', 'r_phoenix', 'r_spirit');   // 2026-11-16 새 낚싯대
LOOK_IDS.bob.push('b_firefly', 'b_lotus', 'b_jelly', 'b_moonbell', 'b_phoenix', 'b_aurora');   // 2026-11-16 새 찌
LOOK_IDS.o.push('o_umbi', 'o_tux', 'o_wdress', 'o_warrior', 'o_hero', 'o_paladin', 'o_skyexp'); LOOK_IDS.hat.push('h_warhorn', 'h_herocirc', 'h_paladin', 'h_skygog'); LOOK_IDS.bk.push('k_warfur', 'k_hero', 'k_paladin', 'k_scout', 'k_gsword', 'k_shield'); LOOK_IDS.fa.push('f_warpaint', 'f_scar'); LOOK_IDS.ti.push('t_warrior', 't_hero', 't_paladin');
/* 🍰❄️✨👑 치장 5.0 (2026-11-12) — index.html CUTE_DAY 블록과 같은 id */
LOOK_IDS.hat.push('h_cherrypin', 'h_heartpin', 'h_lacebow', 'h_cake', 'h_macpin', 'h_cupcake', 'h_snowtiara', 'h_earmuff', 'h_snowbunny', 'h_firefly', 'h_starhalo', 'h_rubytiara', 'h_sapphire', 'h_emerald', 'h_pearlpin', 'h_diacrown'); LOOK_IDS.o.push('o_knit', 'o_sailorpk', 'o_cardigan', 'o_macaron', 'o_cakedress', 'o_icequeen', 'o_puffer', 'o_lightdress', 'o_pearlgown', 'o_ballgown'); LOOK_IDS.bk.push('k_balloon', 'k_starballoon', 'k_bunnybag', 'k_lollipop', 'k_cottonwing', 'k_icewing', 'k_lightwing', 'k_jewelcape'); LOOK_IDS.fa.push('f_starblush', 'f_cream', 'f_frost', 'f_gemtear'); LOOK_IDS.ft.push('ft_snow', 'ft_heart', 'ft_sugar', 'ft_shine', 'ft_gem'); LOOK_IDS.tf.push('tf_pink', 'tf_candy', 'tf_ice', 'tf_pearl', 'tf_night', 'tf_jewel'); LOOK_IDS.ti.push('t_dessert', 't_snowgirl', 't_twinkle', 't_milk', 't_catpaw', 't_slime', 't_rookie', 't_goldbag', 't_icepr', 't_macaron', 't_starwalk', 't_jewelbox', 't_heir', 't_dungeon', 't_dreamgate', 't_ribbon', 't_snowqueen', 't_sweetpr', 't_lightfairy', 't_nightmare', 't_dragonsl', 't_abyss', 't_moonpr', 't_heavenpr', 't_crown', 't_demonkill', 't_dreameat', 't_frostgod', 't_goddess', 't_savior', 't_legend', 't_angelq');
LOOK_IDS.hat.push('h_nmhorn'); LOOK_IDS.o.push('o_nmrobe'); LOOK_IDS.bk.push('k_nmwing'); LOOK_IDS.ti.push('t_nm1', 't_nmwalk');
/* 🌸🐱🌙⚔️ 일상 라인 · 💎 명품 한정 (2026-11-12 저녁) — index.html D6 블록과 같은 id */
LOOK_IDS.hat.push('h_flowercrown', 'h_catknit_cream', 'h_catknit_gray', 'h_catknit_black', 'h_nightcap_blue', 'h_nightcap_pink', 'h_nightcap_yellow', 'h_feather'); LOOK_IDS.o.push('o_gingham_pink', 'o_gingham_mint', 'o_gingham_sky', 'o_apron_pink', 'o_apron_mint', 'o_apron_brown', 'o_bearpj_brown', 'o_bearpj_pink', 'o_bearpj_white', 'o_leather_brown', 'o_leather_black', 'o_aurora'); LOOK_IDS.bk.push('k_basket', 'k_cattail_cream', 'k_cattail_gray', 'k_cattail_black', 'k_pillow', 'k_quiver2'); LOOK_IDS.ti.push('t_owner');
LOOK_IDS.ft.push('ft_ginkgo', 'ft_forest', 'ft_bfly', 'ft_flower', 'ft_dark', 'ft_blade', 'ft_ember', 'ft_beast'); LOOK_IDS.bk.push('k_pumpkinball', 'k_bigginkgo'); LOOK_IDS.hat.push('h_bigpumpkin', 'h_bigbow');   // 🍂 가을 (2026-11-16)
LOOK_IDS.ti.push('t_sd100', 't_sd200', 't_sd300', 't_sd450', 't_sd600', 't_sd800', 't_sd1000'); LOOK_IDS.ti.push('t_g30', 't_g100', 't_g250', 't_g500', 't_g1000');
LOOK_IDS.ti.push('t_pioneer', 't_islfish', 't_islbest', 't_pole', 't_pila', 't_gym', 't_ortho', 't_rock');
LOOK_IDS.hat.push('neonband', 'sweatband', 'bandage', 'climbhelm'); LOOK_IDS.o.push('o_polefit', 'o_pilafit', 'o_gymtank', 'o_doccoat'); LOOK_IDS.bk.push('yogamat', 'chalkbag');
LOOK_IDS.ti.push('t_shch1', 't_shch3', 't_shch5');   /* ✨ 반짝 챕터 */
LOOK_IDS.ti.push('t_glamp', 't_gday', 't_gfoot', 't_gking1', 't_gking2', 't_gking3');   /* 🎉 그랜드 오픈 칭호 */
LOOK_IDS.ti.push('t_auc', 't_hard1', 't_hard2'); LOOK_IDS.hat.push('h_tiara', 'h_queencrown'); LOOK_IDS.o.push('o_balldress', 'o_princess', 'o_starnight', 'o_prince'); LOOK_IDS.bk.push('k_bubblenet'); LOOK_IDS.ti.push('t_ballqueen', 't_royal'); LOOK_IDS.rod.push('rz_bubble', 'rz_ribbon', 'rz_ginkgo', 'rz_lantern', 'rz_sakura2', 'rz_aurora2', 'rz_comet', 'rz_unicorn', 'rz_harp', 'rz_eden');   // 2026-11-16 경매 · 성실 칭호
LOOK_IDS.o.push('o_moondress', 'o_sakura', 'o_darkarmor', 'o_hunter'); LOOK_IDS.hat.push('h_moonpin', 'h_sakura', 'h_darkhelm', 'h_hunterhood'); LOOK_IDS.bk.push('k_moonwing', 'k_bigribbon', 'k_darkcape', 'k_axe', 'k_quiver'); LOOK_IDS.fa.push('f_glitter', 'f_blush'); LOOK_IDS.ti.push('t_raid1'); LOOK_IDS.ti.push('t_moonfairy', 't_sakura', 't_darkknight', 't_hunter'); LOOK_IDS.hat.push('h_veil', 'h_fcrown'); LOOK_IDS.ti.push('t_wed', 't_wfchamp');
LOOK_IDS.ti.push('t_enh25', 't_enh30', ...['fish', 'sch', 'cra', 'tam', 'mer', 'pro', 'hun'].flatMap(j => [4, 5, 6].map(r => 't_j' + j + r)));
for (const j of ['fish', 'sch', 'cra', 'tam', 'mer']) { LOOK_IDS.rod.push('jr4_' + j, 'jr6_' + j); LOOK_IDS.bob.push('jb5_' + j); }   // 강화 칭호는 서버 기록으로 확인
const FREE = new Set(['straw', 'nohat', 'tee', 'bamboo', 'basicbob', '']);
const HAIR_N = Math.max(34, DROPS.hairN | 0), HAIR_FREE = 8, HS_N = Math.max(28, DROPS.hsN | 0);   // index.html HAIRS · HSTYLES와 같아야 해요
let LOOK_FLAT = 0; function lookFlat() { if (LOOK_FLAT) return; LOOK_FLAT = 1; for (const k in LOOK_IDS) LOOK_IDS[k] = LOOK_IDS[k].flat(); for (const q of DROPS.items || []) if (LOOK_IDS[q[1]] && !LOOK_IDS[q[1]].includes(q[0])) LOOK_IDS[q[1]].push(q[0]); }   // 예전에 배열째 넣은 id들을 펼쳐요
function cleanLook(l, save, color) {
  lookFlat();
  l = l && typeof l === 'object' ? l : {};
  const own = new Set((save && save.cos && Array.isArray(save.cos.own)) ? save.cos.own : []);
  const n = (v, max, d) => Number.isInteger(v) && v >= 0 && v < max ? v : d;
  const o = { h: 0, k: n(l.k, 5, 0), s: n(l.s, 10, color | 0) };
  for (const k in LOOK_IDS) { const v = l[k]; o[k] = LOOK_IDS[k].includes(v) && (FREE.has(v) || own.has(v)) ? v : LOOK_IDS[k][0]; }
  if (typeof l.bob === 'string' && /^cb_\d+$/.test(l.bob) && own.has(l.bob) && V && V.diy && V.diy[l.bob] && !V.diy[l.bob].h) o.bob = l.bob;   /* 🎨 나만의 찌 */
  o.h = n(l.h, HAIR_N, 0); if (o.h >= HAIR_FREE && !own.has('hc' + o.h)) o.h = 0;   // 8번부터는 염색약
  o.hs = n(l.hs, HS_N, 0); if (o.hs && !own.has('hs' + o.hs)) o.hs = 0;   // 헤어스타일
  const enh = save && save.enh;
  if (ENH_TITLE_NEED[o.ti] && !(enh && enh.max >= ENH_TITLE_NEED[o.ti])) o.ti = '';
  o.e = enh ? enh.lv | 0 : 0;   // 이름표 옆 +강화 수치: 서버 기록 그대로
  { const cup = (save && save.cup) || {}; o.gs = Math.max(cup[o.o] | 0, cup[o.hat] | 0, cup[o.bk] | 0, cup[o.fa] | 0); }   // 치장 별 (입은 것 중 가장 높은 별)
  o.j = typeof l.j === 'string' && /^(fish|sch|cra|tam|mer)[0-3]$/.test(l.j) ? l.j : '';
  o.kc = /^(gold|pink|sky|mint|lav|rb|night|plain)$/.test(l.kc) ? l.kc : '';   // 👑 손맛 왕 이름표 색 (2026-11-16)
  try { const q = thCountS(save, Object.assign({}, l, { rod: o.rod, bob: o.bob })); o.th = q.n >= 3 ? q.t + Math.min(7, q.n) : ''; } catch (e) { o.th = ''; }   /* ✨ 테마 세트 (3칸부터 오라) */
  { const rd = save && save.ride; o.rd = rd && rd.on && rd.own && rd.own[rd.on] ? rd.on + (rd.own[rd.on] | 0) : ''; }   /* 🐾 탈 것 (id + 별) · 서버 기록 그대로 */
  o.cp = typeof l.cp === 'string' && l.cp.length <= 40 && /^(cat|dog)[0-3]\|[^|<>]{1,8}\|\d{1,2}\|[a-z_]{0,12}$/.test(l.cp) ? l.cp : '';   // 🐾 반려동물 (종류·털색|이름|레벨|장식)   // 직업 배지 (아이콘 + 등급 별)
  return o;
}

/* 가방 검증: 받은 저장을 서버가 가진 기록과 비교해요
   1) rev가 서버보다 옛것 → 무시 (교환 전 가방으로 되돌려 물고기를 복사하는 것을 막음)
   2) 물고기는 '잡은 만큼'만 늘 수 있음 (늘어난 마릿수 ≤ 도감 마릿수가 늘어난 만큼)
   3) 도감 마릿수는 줄지 않고, 실제 낚시가 가능한 빠르기까지만 늘어남
   4) 골드는 판(줄어든) 물고기 값만큼만 늘어남 */
/* 낚시터 문: 연 사람만 들어가요. 새로 연 문은 그 값만큼 골드가 줄어야 해요 (index.html ZONES의 gate와 같아야 해요) */
/* 🛤️ 12-18 조돌맹 「따라가기 쉽게 · 먼저 된 사람이 길을 내면 뒤에 오는 사람은 덜 들게」: 길 내기 — 마을의 다른 사람이 먼저 연 문 · 물가는 싸져요.
   먼저 연 사람 수 0 ×1 · 1 ×.6 · 2 ×.4 · 3명 넘게 ×.3 · 앞선 사람은 아무것도 안 잃어요 · 운영자는 세지 않아요 · V.pave {k: [키]} (z2~z6 낚시터 문 · e0~ 물가) */
const PAVE_F = [1, .5, .35, .25];   /* 12-19: 조금 더 세게 */
const paveN = (k, key) => { const a = V && V.pave && V.pave[k]; return Array.isArray(a) ? a.filter(x => x !== key).length : 0; };
const paveF = (k, key) => PAVE_F[Math.min(PAVE_F.length - 1, paveN(k, key))];
const paveCounts = () => { const o = {}; const P = (V && V.pave) || {}; for (const k in P) if (Array.isArray(P[k])) o[k] = P[k].length; return o; };
/* 🛤️ 12-19 조돌맹 「리치맨은 더 할 이유가 없나?」: 처음 길을 낸 사람은 이름이 문 · 물가 창에 남고 칭호 「🛤️ 길을 낸 사람」 (모습만) */
const paveFirst = () => { const o = {}; const P = (V && V.pave) || {}; for (const k in P) if (Array.isArray(P[k]) && P[k][0]) { const r = rosterCache.get(P[k][0]); o[k] = (r && r.name) || P[k][0]; } return o; };
/* 🌫️ 12-23 처음 샘 너머 (zone 34 · 35 · EZ 17 · 18): 처음 샘(e13)을 연 이웃이 F5_NEED명이 되면 안개가 걷혀요 (운영자 op 'f5'로도) · V.f5o 열린 때 */
const F5_NEED = 3;
const f5Open = () => !!(V && (V.f5o || ((V.pave && Array.isArray(V.pave.e13)) ? V.pave.e13.length : 0) >= F5_NEED));
function f5Check() { if (!V || V.f5o || !f5Open()) return; V.f5o = Date.now(); vMark(); broadcast({ t: 'f5', o: 1 }); broadcast({ t: 'big', g: 3, text: '🌫️ 처음 샘 너머 먼바다의 안개가 걷혔어요. 작은 섬 둘이 보여요' }); }
/* 🪨 12-23 처음 샘 기록 돌: 처음 샘 물고기 12종을 모두 별 3개(손으로 낚은 수 · index.html NEED ★3)까지 → V.sst에 이름 (모습만) */
const SST_NEED = [50, 50, 25, 15, 8];
function sstCheck(key, s) { if (!V || !s || !s.sdex) return; const L = Array.isArray(V.sst) ? V.sst : (V.sst = []); const nm = (rosterCache.get(key) || {}).name || (liveByKey(key) || [])[1]?.name; if (!nm || L.some(q => q[0] === nm)) return;
  for (let i = 0; i < SPR_R.length; i++) if ((s.sdex[SPR_FIRST + i] | 0) < SST_NEED[SPR_R[i]]) return;
  L.push([nm, Date.now()]); vMark(); broadcast({ t: 'sst', l: L }); broadcast({ t: 'big', g: 3, text: '🪨 ' + nm + ' 님의 이름이 처음 샘가 돌에 새겨졌어요' }); }
function paveSync(key, s) {
  try { sstCheck(key, s); } catch (e) { } try { pgfCheck(key, s); } catch (e) { }
  if (!V || !s || ADMINS.has(key)) return; const P = V.pave || (V.pave = {}); let ch = 0;
  const add = k => { const a = P[k] || (P[k] = []); if (!a.includes(key)) { a.push(key); ch = 1; } };
  for (const z of zonesOf(s)) if (z >= 2 && z <= 6) add('z' + z);
  if (Array.isArray(s.ez)) for (const r of s.ez) if (Number.isInteger(r) && r >= 0 && r < 64) add('e' + r);
  if (ch) { vMark(); broadcast({ t: 'pave', p: paveCounts(), f: paveFirst() }); try { f5Check(); } catch (e) { } }
  try { if (Object.values(P).some(a => Array.isArray(a) && a[0] === key) && !ownsCos(s, 't_pave')) { const got = giveCos(s, ['t_pave']); if (got.length) { queueSave(key, s); const l = liveByKey(key); if (l) setTimeout(() => { try { send(l[0], { t: 'cos_got', ids: got }); } catch (e) { } }, 3000); } } } catch (e) { }
}
const GATE_PRICE = { 2: 10000, 3: 100000, 4: 500000, 5: 3000000, 6: 15000000 };   /* 2026-12-02: 6 = 안개 섬 첫 뱃삯 (index.html ISLE_FARE) */
const EZ_G = [2e7, 3e7, 4e7, 1.5e8, 8e8, 2e9, 3e8, 4.5e9, 7e+09, 1.1e+10, 1.7e+10, 2.6e+10, 4e+10, 2e11, 6e10, 9e10, 1.3e11, 3e11, 4.5e11];   /* 12-21: 14~16 먼 동쪽 (사탕 호수 다음) · 13 처음 샘 2천억 마지막 · ezPrev */
const ezPrev = r => r === 7 ? 5 : r === 8 ? 7 : r === 13 ? 16 : r === 14 ? 12 : r === 17 ? 13 : r - 1;   /* 13 = 🫧 처음 샘 (사탕 호수 다음 · 마지막) */   /* 12-14: 8~12 동쪽 깊은 호수 (하늘 다음 · index.html EZ_G · EZ_SD와 같아요) */
/* 🔧 낚싯대 내구도 (index.html RD_MAX · RF_EZ · rfBase · rfUnit와 같아요) */
/* 🔧 12-20 조돌맹 「낚싯대를 살수록 최대 내구도가 올라갔으면」: 가진 낚싯대 하나마다 +15 (20자루까지 · 최대 400) · index.html rdMax와 같아요 */
const isRodId = id => LOOK_IDS.rod.flat().includes(id) || /^(r_|rx_|thr2?_)/.test(id);
/* 12-20 조돌맹 「싼 낚싯대를 여러 개 사 두는 편법?」: 한 자루마다 같은 +15가 아니라 값만큼 (10만 아래 +1 · 1천만 아래 +5 · 1억 아래 +10 · 10억 아래 +20 · 그 위 +40 · 모두 합쳐 +300까지) */
const rdPts = p => p < 1e5 ? 1 : p < 1e7 ? 5 : p < 1e8 ? 10 : p < 1e9 ? 20 : 40;
const rdMaxOf = s => { const o = (s && s.cos && Array.isArray(s.cos.own)) ? s.cos.own : []; let n = 0; for (const id of o) if (typeof id === 'string' && id !== 'bamboo' && isRodId(id)) n += rdPts(Number(COS_PRICE[id]) || 0); return 100 + Math.min(300, n); };
const RD_MAX = 100, RF_EZ = { 3: 10000, 4: 16000, 5: 25000, 7: 30000, 8: 35000, 9: 50000, 10: 70000, 11: 100000, 12: 140000, 13: 400000, 14: 180000, 15: 230000, 16: 300000, 17: 500000, 18: 650000 };
function rfBase(s) { let b = 8; for (const z of zonesOf(s)) if (z >= 1 && z <= 6) b = Math.max(b, ZONE_PRICE[z - 1]); for (const r of (Array.isArray(s && s.ez) ? s.ez : [])) if (RF_EZ[r]) b = Math.max(b, RF_EZ[r]); return b; }
/* 🌊 12-23 조돌맹 「서로 어디서 뭐 하는지 몰라 · 다시 모이게」: 모임 물때 = 한국 시각 짝수 시 정각부터 20분, 처음 마을 작은 물가(연못 · 우물 번갈아)에서 손으로 낚으면 내가 연 가장 좋은 물가 흔함만큼 서버가 더 줘요 · 같이 있는 사람 하나마다 +25% (최대 2배) */
const GATH_Z = [1, 30], GATH_P = 2 * 3600e3, GATH_W = 20 * 60e3;
function gathNow(now) { now = now || Date.now(); const k = now + 9 * 3600e3, slot = Math.floor(k / GATH_P), off = k % GATH_P; return { z: GATH_Z[slot % GATH_Z.length], on: off < GATH_W, left: GATH_W - off, slot }; }
const GATH_SEEN = new Map(), SKY_SEEN = new Map();
/* 🌈 12-24 조돌맹 「돈 억지로 벌게 하지 말고 무지개만 · 두 시간마다 말고 5명 넘게 모이면 15분에 한 번」: 한국 시각 15분마다 확인해서 접속 GATH_MIN명 넘으면 GATH_D 동안 모임 물때 (연못 · 우물 번갈아) · 골드 · 입질 보너스 없음 · 화면은 그 물가 둘레에만 무지개 날씨 */
const GATH_Q = process.env.TEST_GATH === '1' ? 20e3 : 15 * 60e3, GATH_D = process.env.TEST_GATH === '1' ? 60e3 : 10 * 60e3, GATH_MIN = 5;
const GTH = { z: 1, end: 0, i: 0, q: -1 };
const gathPub = () => ({ t: 'gath', z: GTH.z, x: GTH.x, y: GTH.y, left: Math.max(0, GTH.end - Date.now()), nz: 1, q: GATH_Q, min: GATH_MIN });
function gathTick() { const now = Date.now(), q = Math.floor((now + 9 * 3600e3) / GATH_Q); if (q === GTH.q) return; const first = GTH.q < 0; GTH.q = q; if (first) return; if (players.size >= GATH_MIN || (process.env.TEST_GATH === '1' && [...players.values()].some(p => p && /^모임/.test(p.name || '')))) { GTH.i++; GTH.z = 1; GTH.end = now + GATH_D;
    /* 🌈 12-24 조돌맹 「무지개가 뜨는 게 아니라 무지개 포인트」: 잔잔한 연못에 🌈 전설의 포인트(물빛 포인트 legend)를 10분 동안 띄워요 */
    const T = HS_TILES.filter(t => t[2] === 1), t = T[(Math.random() * T.length) | 0];
    if (t) { HS = HS.filter(h => h.z !== 1); HS.push({ id: hsSeq++, x: t[0], y: t[1], z: 1, k: 'legend', until: GTH.end, used: {}, g: 1 }); GTH.x = t[0]; GTH.y = t[1]; broadcast({ t: 'hs', list: hsPub() }); }
    broadcast(gathPub()); } }
setInterval(gathTick, 5000);
function crowdN(map, key, now, win) { map.set(key, now); let n = 0; for (const [k, t] of map) { if (now - t > win) map.delete(k); else n++; } return n; }
const crowdMul = n => Math.min(2, 1 + .25 * Math.max(0, n - 1));
const skyK = s => Math.max(1, rfBase(s) / 3e4);   /* ☁️ 12-23: 하늘 손님 값은 내가 연 가장 좋은 물가만큼 (하늘 낚시터 3만 = 1배) */
const rfUnit = s => Math.max(1, Math.round(rfBase(s) * 9 * .35 * (1 + (((s && s.enh && s.enh.lv) | 0) * .05))));
const EZ_SD = { 17: [29, 10], 18: [34, 25], 8: [23, 15], 9: [24, 20], 10: [25, 20], 11: [26, 20], 12: [27, 20], 13: [33, 25], 14: [28, 20], 15: [31, 25], 16: [32, 25] };
const ezSdN = (s, r) => { const q = EZ_SD[r]; if (!q) return 0; const sd = (s && s.sdex) || {}; const ids = q[0] === 23 ? Array.from({ length: SEA2_R.length }, (_, i) => SEA2_FIRST + i) : q[0] === 29 ? Array.from({ length: SPR_R.length }, (_, i) => SPR_FIRST + i) : q[0] >= 34 ? Array.from({ length: 30 }, (_, i) => F5_FIRST + (q[0] - 34) * 30 + i) : q[0] >= 31 ? Array.from({ length: 30 }, (_, i) => F4_FIRST + (q[0] - 31) * 30 + i) : Array.from({ length: 30 }, (_, i) => E3_FIRST + (q[0] - 24) * 30 + i); return ids.filter(id => (sd[id] | 0) > 0).length; };   /* 12-08 다시 (index.html과 같아요) */   /* 12-08: 7 🌌 하늘 낚시터 (안개 섬 다녀온 뒤 · 2천만) */   /* 2026-12-02 오후: 5 🐚 산호 군도 · 6 ☁️ 천상계 구름 문 · 앞 물가 15~50시간쯤 */   /* 🗺️ 2026-12-02 조돌맹 「다음 낚시터 가려면 돈 모아야지 감성을 끝까지」: 동쪽 새 땅 물가를 지역마다 차례로 (숲 · 산 · 새벽 들판 · 눈꽃 고원 · 사탕 마을) · 앞 낚시터 열 시간쯤 벌이 · index.html EZ_G와 같아요 · s.ez (보존 목록) */   /* 2026-11-30 저녁: 문이 두 시간에 다 열려서 올렸어요 */   /* 2026-11-30 돈 구조 다시: 손맛 보너스가 물고기 값에 맞춰져서 문 값도 처음 값으로 · index.html ZONES gate와 같아요 */
const GATE_SD = { 2: 5, 3: 8, 4: 10, 5: 12, 6: 15 };   /* 2026-11-30 낚시터 순서대로 · index.html GATE_SD와 같이 */ //   // 앞 낚시터 손맛 조건 (예: { 2: 12 }). 지금은 골드만 내면 열려요 · index.html GATE_SD와 같아야 해요
/* 이번 저장까지 '직접 낚은' 종 수: 서버가 이미 아는 손맛 + 이번에 도감이 늘어난 종만 (checkSdex와 같은 기준) */
function sdCountZone(old, neu, z) { const os = (old && old.sdex) || {}, ns = (neu && neu.sdex) || {}, od = (old && old.dex) || {}, nd = (neu && neu.dex) || {}; let n = 0;
  for (const id of zoneFishIds(z)) { const was = (os[id] | 0) > 0, now = (ns[id] | 0) > 0 && ((nd[id] ? nd[id].n | 0 : 0) > (od[id] ? od[id].n | 0 : 0)); if (was || now) n++; } return n; }   // 6번 안개 섬은 문 대신 물결호 (마을에 배가 있어야 해요)
function zonesOf(s) { return Array.isArray(s && s.zones) ? s.zones : [1]; }
/* 안개 조각 · 섬 장비: 조각은 서버만 늘려요 (shardRoll · 선물 · 운영자). 등불 · 섬 장비는 줄어든 조각만큼만 오를 수 있어요
   index.html의 IG_UP.shard · LAMP.it(shard)와 같아야 해요 */
const IG_SH = [0, 0, 0, 0], LAMP_SH = [0, 0, 0, 0, 0],   /* 2026-12-02 밤: 안개 조각 없앰 */ IG_KEYS = ['rod', 'bob', 'lure', 'reel'];
function navCost(o, n) {
  o = o && typeof o === 'object' ? o : {}; n = n && typeof n === 'object' ? n : {};
  const og = o.g && typeof o.g === 'object' ? o.g : {}, ng = n.g && typeof n.g === 'object' ? n.g : {};
  let c = 0;
  for (const k of IG_KEYS) { const a = Math.max(1, og[k] | 0), b = Math.max(1, ng[k] | 0); if (b < a || b > 5) return -1; for (let L = a; L < b; L++) c += IG_SH[L - 1]; }
  const la = o.lamp | 0, lb = n.lamp | 0; if (lb < la || lb > 5) return -1; for (let L = la; L < lb; L++) c += LAMP_SH[L];
  return c;
}
/* 🛡️ 이 낚시터 물고기를 낚을 수 있었나 (index.html zoneOk + startCast 동쪽 물가 규칙) · 동쪽 지역마다 그 물에 있는 낚시터 번호 (consistency EZ_ZONES) */
const EZ_ZONES = [[3, 4, 7, 11, 14, 24], [10, 11, 25], [15, 23, 26], [19, 27], [17, 28]];   /* 12-14: 호수는 24~28 (zoneCanFish가 먼저 ez 8~12로 봐요) */
function zoneCanFish(z, nz, ez) {
  if (z === 36) { const m = mpOf(); return !!(m && m.on && m.ph >= 3); }   /* 🏞️ 모두의 물가 (다 지으면 · 문 값 없음) */
  if (z === 1 || z === 7 || z === 20 || z === 21 || z === 22 || z === 30 || z === 0) return true;   /* 30 = 🪣 우물 (늘 열려요) */   /* 21 깊은 물은 멀리 던지는 낚싯대(치장)로 · 20 · 22는 화면도 늘 열려 있어요 */
  if (z === 8 && nz.includes(3)) return true;
  if (z >= 2 && z <= 6 && nz.includes(z)) return true;
  if (z >= 9 && z <= 15 && nz.includes(6)) return true;   /* 12-08: 달콤섬(16·17)은 🍭 사탕 마을 · 소복섬(18·19)은 ❄️ 눈꽃 고원 물가를 열어야 (EZ_ZONES 4 · 3) */
  if (z === 23) return ez.includes(5);
  if (z >= 24 && z <= 28) return ez.includes(z - 16);
  if (z === 29) return ez.includes(13);
  if (z >= 31 && z <= 35) return ez.includes(z - 17);   /* 🗺️ 12-21 먼 동쪽 */   /* 🫧 처음 샘 */   /* 🏞️ 12-14 동쪽 깊은 호수 */
  if (z === 16 || z === 17) return ez.includes(4);   /* 🍭 달콤섬 물 */
  if (z === 18 || z === 19) return ez.includes(3);   /* ❄️ 소복섬 물 */
  for (let r = 0; r < EZ_ZONES.length; r++) if (ez.includes(r) && EZ_ZONES[r].includes(z)) return true;
  return false;
}
function checkSave(old, neu, elapsedMs, extra, gx, admin, key) {
  if (!neu || typeof neu !== 'object') return '저장 형식이 이상해요';
  old = old || { inv: {}, dex: {}, gold: 60, rev: 0 };
  if ((neu.rev | 0) < (old.rev | 0)) return 'stale';
  if ((neu.rev | 0) > (old.rev | 0)) return '교환 기록 번호가 서버와 달라요';
  const oi = invOf(old), ni = invOf(neu), od = old.dex || {}, nd = neu.dex || {};
  if (typeof ni !== 'object' || typeof nd !== 'object') return '저장 형식이 이상해요';
  for (const k in ni) { const n = ni[k]; if (!validFish(+k) || !Number.isInteger(n) || n < 0 || n > 99999) return '가방에 이상한 물고기가 있어요'; }
  for (const k in nd) { if (!validFish(+k) || !nd[k] || !Number.isInteger(nd[k].n) || nd[k].n < 0) return '도감 기록이 이상해요'; }
  let caught = 0, soldValue = 0;
  const ids = new Set([...Object.keys(oi), ...Object.keys(ni), ...Object.keys(od), ...Object.keys(nd)]);
  for (const k of ids) {
    const a = oi[k] | 0, b = ni[k] | 0, da = od[k] ? od[k].n | 0 : 0, dn = nd[k] ? nd[k].n | 0 : 0;
    if (dn < da) return '도감 기록이 줄었어요';
    caught += dn - da;
    if (b - a > dn - da) return '잡지 않은 물고기가 가방에 늘었어요';
    const sold = a + (dn - da) - b; if (sold > 0) soldValue += sold * fishSell(+k);   /* 2026-12-01 한 바퀴에서 찾음: 저장 사이에 낚고 바로 판 물고기(가방엔 0 → 0)를 판 값에 안 쳐서 「판 것보다 골드가 많이 늘었어요」로 되돌렸어요 */
  }
  if (caught > 32 + elapsedMs / 1000 + (extra | 0)) return '너무 빨리 많이 잡혔어요'; // 빠른 낚시 · 두 마리 · 통발(한 번에 최대 30마리) 기준
  const oz = zonesOf(old), nz = zonesOf(neu);
  if (nz.length > 6 || nz.some(z => !Number.isInteger(z) || z < 1 || z > 6) || new Set(nz).size !== nz.length) return '낚시터 기록이 이상해요';
  if (oz.some(z => nz.indexOf(z) < 0)) return '열었던 낚시터가 사라졌어요';
  let gateCost = 0; for (const z of nz) if (oz.indexOf(z) < 0) { if (z >= 3 && z <= 5 && nz.indexOf(z - 1) < 0) return '낚시터는 앞에서부터 차례로 열어요'; gateCost += Math.round((GATE_PRICE[z] || 0) * paveF('z' + z, key)); if (GATE_SD[z] && sdCountZone(old, neu, z - 1) < GATE_SD[z]) return '앞 낚시터에서 직접 낚은 물고기가 모자라요'; }
  if (nz.indexOf(6) >= 0 && oz.indexOf(6) < 0 && !vBoat) return '물결호가 없는데 섬에 갔어요';
  /* 🛡️ 2026-12-07 새 출발 전 점검: 안 연 낚시터(2~6)의 물고기는 새로 낚을 수 없어요 · 동쪽 들판 호수(달빛 호수 물고기)는 동쪽 물가 2번이 열려 있으면 돼요 */
  if (!admin) { const ez = Array.isArray(old.ez) ? old.ez : []; for (const k in nd) { const dn = nd[k].n | 0, da = od[k] ? od[k].n | 0 : 0; if (dn <= da) continue; const z = placeOf(+k); if (!zoneCanFish(z, nz, ez)) { console.warn('안 연 낚시터 물고기', k, z); return '아직 안 연 낚시터의 물고기가 있어요'; } } }   /* 12-07: 섬 · 동쪽 물가 · 산호 군도까지 (index.html zoneOk · startCast와 같은 규칙) */
  const g0 = old.gold == null ? 60 : Number(old.gold) || 0, g1 = neu.gold;   /* 오픈 초기화 저장에 gold가 없던 사람 (11-26) */
  if (!Number.isFinite(g1) || g1 < 0) return '골드가 이상해요';
  // 판매가 보너스(도감 · 단골 2배 · 상인 · 요리 · 정복 · 시세)를 다 겹쳐도 넘지 않게 넉넉히 4배
  // (예전엔 return이 주석 안에 들어가 있어서 이 검사가 꺼져 있었어요)
  if (g1 - g0 + gateCost > soldValue * 8 * (gx || 1) * enhSell(old.enh && old.enh.lv) + 50) { console.warn('골드 점검', { g0, g1, gateCost, soldValue, rev0: old.rev | 0, rev1: neu.rev | 0 }); return gateCost ? '문 값을 내지 않고 낚시터가 열렸어요' : '판 것보다 골드가 많이 늘었어요'; }
  const nav = navCost(old.nav, neu.nav); if (nav < 0) return '섬 장비 기록이 이상해요';
  const sh0 = itemsOf(old).shard | 0, sh1 = itemsOf(neu).shard | 0;
  if (sh1 > sh0 - nav) return nav ? '안개 조각이 모자란데 섬 장비가 올랐어요' : '안개 조각이 저절로 늘었어요';
  return null;
}
/* ---------- 🎫 2026-12-07 입질 표 (어떤 등급이 물지는 서버가 정해요) ----------
   던질 때 화면이 'rt'를 보내면 서버가 등급(흔함~전설) · 신화를 굴려 알려 줘요 · 화면은 그 등급 안에서 물고기를 골라요.
   영웅 이상 · 신화를 새로 낚으면 저장 때 받은 표만큼인지 봐요 (index.html 「입질 표」와 같은 식) */
const RT_BASE = [58, 26, 11, 4, 1], RT_MYTH_P = .015, RT_ULT = 1 / 15000 * 3 + 1 / 60000 * 2 + 1 / 250000;
const RT_CAP = { h: 6, l: 3, m: 2 };
const RT_ENF = process.env.RT_ENF_NOW ? 0 : Date.parse('2026-12-09T15:00:00Z');   // 이때부터는 표를 안 받는 옛 화면도 검사해요 (그 전엔 표를 받은 화면만)
const H2s = (x, y, s) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function rtFc() { const d = Math.floor((Date.now() + 9 * 3600e3) / 864e5), r = k => H2s(d, k, 977); return { rz: 1 + ((r(1) * 5) | 0), rh: 10 + ((r(2) * 12) | 0), lz: 1 + ((r(3) * 5) | 0), lh: 19 + ((r(4) * 4) | 0) }; }
function rtRoll(me, s, m) {
  const z = m.z | 0, lv = 0, g = Math.min(5, 1 + Math.floor(lv / 5)), luck = (1 + .35 * (g - 1)) * (1 + .05 * lv);
  const fc = rtFc(), h = new Date(Date.now() + 9 * 3600e3).getUTCHours();
  let rare = 1, leg = .3; if (fc.rz === z && fc.rh === h) rare *= 2; if (fc.lz === z && fc.lh === h) leg *= 4; { const hk = me.hsOn && me.hsOn.until > Date.now() ? me.hsOn.k : ''; if (hk === 'myth' || hk === 'legend') { leg *= 3; rare *= 1.5; } }   /* 12-19 조돌맹 「전설 · 신화가 아예 안 나와」: 전설 .12 → .3 · 소용돌이 · 전설 포인트면 전설 ×3 · 희귀 이상 ×1.5 */ if (lv >= 22) rare *= 1.1;
  if (z === 7) rare *= Math.max(1, Math.min(2.76, +m.sr || 1.15));   // 배낚시 바다 이벤트 (갈매기 · 청새치)
  const ws = RT_BASE.map((b, i) => b * (1 + (luck - 1) * i * .5) * (i >= 2 && m.e ? .8 : 1) * (i >= 2 ? rare : 1)); ws[4] *= leg;
  if (me.pity && me.pity.n > 0) { ws[me.pity.r] *= 1.6; if (--me.pity.n <= 0) me.pity = null; }
  const one = () => { let r = Math.random() * ws.reduce((a, b) => a + b, 0), ri = 0; for (let i = 0; i < ws.length; i++) { r -= ws[i]; if (r <= 0) { ri = i; break; } } return ri; };
  const hs = me.hsOn && me.hsOn.until > Date.now() ? me.hsOn.k : '';
  let ri = one(); if (hs === 'legend' || hs === 'myth') for (let i = 0; i < 2; i++) ri = Math.max(ri, one());
  const mp = (z >= 1 && z <= 6 ? RT_MYTH_P * (1 + (luck - 1) * .5) * (lv >= 20 ? 3 : lv >= 15 ? 2 : 1) : 0) + RT_ULT * (lv >= 20 ? 1.5 : 1) * (hs === 'legend' ? 3 : 1);
  let my = Math.random() < mp ? 1 : 0; if (!my && (hs === 'legend' || hs === 'myth')) for (let i = 0; i < 2 && !my; i++) my = Math.random() < mp ? 1 : 0;
  return { r: ri, m: my };
}
const rtCls = id => (isMyth(id) || isUlt(id)) ? 'm' : isBoss(id) ? '' : (fishRar(id) | 0) >= 4 ? 'l' : (fishRar(id) | 0) === 3 ? 'h' : '';
function rtNeed(old, neu) { const od = (old && old.dex) || {}, nd = (neu && neu.dex) || {}, o = { h: 0, l: 0, m: 0 }; for (const k in nd) { const dn = (nd[k] && nd[k].n | 0) - (od[k] ? od[k].n | 0 : 0); if (dn <= 0) continue; const c = rtCls(+k); if (c) o[c] += dn; } return o; }
/* 표 하나는 그 등급과 그 아래를 덮어요 (전설 표로 영웅을 낚아도 돼요) */
function rtUse(tk, need) { const t = { h: tk.h | 0, l: tk.l | 0, m: tk.m | 0 }; if (need.m > t.m) return null; t.m -= need.m; let l = need.l; if (l > t.l) return null; t.l -= l; let h = need.h; const fromH = Math.min(h, t.h); t.h -= fromH; h -= fromH; if (h > t.l) return null; t.l -= h; return t; }
/* ---------- 낚싯대 강화 룰렛 (게임의 ENH와 똑같은 규칙 — 결과는 서버가 정해요) ---------- */
const ENH_GCAP = 1e8;
const ENH = {
  MAX0: 30,   // 강화 4.0 (2026-11-05) · ⚒️ 2026-11-18: 누가 처음 +30에 닿으면 봉인된 문이 열리고 +40까지 (MAX는 아래 getter)
  // 강화 2.0 (2026-11-04): 확률은 높게, 대신 단계마다 별을 여러 개 모아야 올라가요. 안전은 실패해도 별을 안 잃고 K번 연속 실패하면 다음은 확정.
  // 도전은 골드 없이 성공 시 별 3개(대성공 6개), +5부터 실패하면 별 1개를 잃어요. index.html ENH와 같아야 해요
  P: [.95, .90, .85, .80, .75, .70, .65, .60, .55, .50, .46, .43, .40, .37, .34, .31, .29, .27, .25, .23, .21, .20, .19, .18, .17, .16, .15, .14, .13, .12, .11, .10, .095, .09, .085, .08, .075, .07, .065, .06],
  S: [10, 60, 100, 130, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 365, 390, 415, 445, 475, 510, 545, 585, 625, 670, 715, 765, 820, 875, 935, 1000, 1070, 1145, 1225, 1310, 1400, 1500, 1605, 1715, 1835, 1965],   /* 2026-11-30: 처음 단계 별을 늘렸어요 (index.html ENH.S와 같아요 · tests/consistency.py가 봐요) */   // 강화 3.0 (2026-11-04): +11부터 별을 줄였어요
  cost: L => Math.min(ENH_GCAP, L >= 17 ? Math.round(Math.min(30, 7 * Math.pow(1.5, L - 17)) * ENH.cost0(L) / 1000) * 1000 : ENH.cost0(L)),   /* 2026-11-19: 안전 강화 1번 최대 1억 (ENH_GCAP) */   // 2026-11-09: +17부터 안전 강화 골드를 크게 (7배 → 최대 30배)
  cost0: L => L < 10 ? Math.round(50 * Math.pow(1.28, L) / 10) * 10 : L < 20 ? Math.round(3000 * Math.pow(1.32, L - 10) / 100) * 100 : Math.round(3000 * Math.pow(1.32, L - 10) * Math.pow(1.4, L - 19) / 1000) * 1000,   // +10부터는 골드를 꽤 써요
  DAILY: 5, FISH_CAP: 40, FISH_PER: 25, IDLE_MIN: 40, IDLE_CAP: 15,   /* 2026-11-13: 켜 두기는 하루 15장 (손으로 낚으면 손맛 보상이 훨씬 커요) */ PIECE_CAP: 20, PIECE_PER: 5, TK_MAX: 9999,
  PTS: [1, 2, 5, 15, 40],
  ESS_FROM: 20   /* 2026-11-16 💠 꿈의 정수: +20부터는 강화 한 번에 정수 1개 (사냥터 우두머리 · 바다 보스 · 레이드에서 얻어요) */
};
ENH.K = ENH.P.map(() => Infinity);   /* 12-08: 천장(확정) 없음 · index.html과 같아요 */
Object.defineProperty(ENH, 'MAX', { get: () => V && V.e30 ? 40 : 30 });
/* 💰 강화는 골드로만 (2026-12-02 저녁 조돌맹 「강화 골드로만 해」): 강화권 · 별 · 꿈의 정수 · 별의 조각 없이 한 번에 ENH_GOLD(L) 골드 · 성공하면 바로 +1 · 실패해도 안 떨어지고 ENH.K번 연속 실패하면 다음은 확정
   평균 누적: +1 약 1천 · +5 약 4만 · +10 약 220만 · +15 약 5천만 · +20 약 7.6억 · +25 약 92억 · +30 약 980억 (index.html ENH_GOLD와 같아요 · tests/consistency.py) */
const ENH_GOLD = L => {const p=ENH.P[L]||.06,k=ENH.K[L]||30,c=(v,a,b)=>Math.max(a,Math.min(b,v)),t=1000*Math.pow(2.2,Math.min(L,10))*Math.pow(1.7,c(L-10,0,10))*Math.pow(1.6,c(L-20,0,10))*Math.pow(1.35,Math.max(0,L-30)),g=t*p/(1-Math.pow(1-p,k+1)),m=Math.pow(10,Math.max(1,Math.floor(Math.log10(g))-1));return Math.round(g/m)*m};
/* 💠 한 번에 드는 정수 · 🌠 별의 조각 (+31부터 · index.html과 같아요) */
const ENH_SF0 = L => L < 34 ? 0 : [1, 1, 2, 2, 3, 3][L - 34] || 3, S2ON = () => typeof V !== 'undefined' && V && (V.season | 0) >= 2;
const ENH_ES = L => (L < ENH.ESS_FROM ? 0 : L < 30 ? 1 : [2, 2, 2, 3, 3, 3, 4, 4, 5, 5][L - 30] || 5) + (S2ON() ? ENH_SF0(L) * 2 : 0), ENH_SF = L => S2ON() ? 0 : ENH_SF0(L);   /* 시즌 2: 🌠 별의 조각 없이 정수로 */
/* 🚪 봉인된 문 · 최초 기록 (V.e30 = 처음 +30 · V.e40f[lv] = 그 단계 처음) */
const e30Pub = () => ({ t: 'e30', o: V && V.e30 || null, f: V && V.e40f || {} });
function enhFirst(me, from, to) { if (!V || me.admin || to <= from) return; let ch = 0;
  if (to >= 30 && !V.e30) { V.e30 = { n: me.name, t: Date.now() }; ch = 1; broadcast({ t: 'big', g: 5, text: '🚪✨ ' + me.name + ' 님이 처음으로 +30에 닿았어요… 강화소 옆 봉인된 문이 열렸어요! 이제 +40까지' }); }
  V.e40f = V.e40f || {}; for (let L = Math.max(31, from + 1); L <= to; L++) if (!V.e40f[L]) { V.e40f[L] = { n: me.name, t: Date.now() }; ch = 1; broadcast({ t: 'big', g: 4, text: '🌠 서버 최초 +' + L + '! ' + me.name + ' 님' }); }
  if (ch) { vMark(); broadcast(e30Pub()); } }
function sfAdd(ws, me, n, why) { if (!(n > 0) || !me || !me.save) return; const e = enhOf(me.save); if (S2ON()) return;   /* 💰 2026-12-02 저녁: 강화는 골드로만 · 정수 · 별의 조각 없음 */ if (S2ON()) { e.es = Math.min(ES_MAX, (e.es | 0) + n * 2); queueSave(me.key, me.save); if (ws) sendEnh(ws, me, { note: ['💠 꿈의 정수 +' + (n * 2) + (why && why.indexOf('(') > 0 ? ' ' + why.slice(why.indexOf('(')) : '')] }); return; }   /* 2026-12-02 저녁: 사냥이 없어져서 새 출발 뒤엔 별의 조각 대신 정수 ×2 (손으로 낚은 반짝 · 전설 · 신화 · 하늘 · 구름 물고기) */ e.sf = Math.min(99999, (e.sf | 0) + n); queueSave(me.key, me.save); if (ws) sendEnh(ws, me, { note: [why || ('🌠 별의 조각 +' + n)] }); }   // 안전: 이만큼 연속 실패하면 다음은 확정
const fishRar = id => isMpf(id) ? MPF_R[id - MPF_FIRST] : isF5(id) ? E3_R[(id - F5_FIRST) % 30] : isF4(id) ? E3_R[(id - F4_FIRST) % 30] : isWell(id) ? WELL_R[id - WELL_FIRST] : isSpr(id) ? SPR_R[id - SPR_FIRST] : isE3(id) ? E3_R[(id - E3_FIRST) % 30] : isSea2(id) ? SEA2_R[id - SEA2_FIRST] : isGdn(id) ? GDN_R[id - GDN_FIRST] : isIsy(id) ? ISY_ZR[id - ISY_FIRST][1] : isGet(id) ? GET_ZR[id - GET_FIRST][1] : isV2(id) || isIsx(id) ? rar2(id) : isBoss(id) ? 4 : isPty2(id) ? PTY2_RAR[id - PTY2_FIRST] : id < 100 ? rarOf(id % 20) : id < FISH_N ? rarOf((id - 100) % 20) : id === BOSS_ID || isMyth(id) ? 4 : id >= MK_FIRST ? MK_RAR[id - MK_FIRST] | 0 : id >= PTY_FIRST ? PTY_RAR[id - PTY_FIRST] | 0 : id >= ISLE_FIRST ? rarOf(id - ISLE_FIRST) : (SEASON_FISH[id - FISH_N] || [0])[0];
/* 전설을 잡은 낚시터 (길잡이 보너스) */
function legZones(save) { const d = (save && save.dex) || {}, out = []; for (const k in d) { const id = +k; if (!(d[k] && d[k].n > 0) || fishRar(id) !== 4) continue; const z = id < FISH_N ? (id < 100 ? Math.floor(id / 20) : Math.floor((id - 100) / 20)) + 1 : id >= ISLE_FIRST && id < PTY_FIRST ? 6 : 0; if (z && out.indexOf(z) < 0) out.push(z); } return out; }
const enhDefault = () => ({ lv: 0, max: 0, tk: 0, star: 0, fl: 0, sure: 0, day: '', fp: 0, ft: 0, it: 0, idle: 0, pc: 0, pcd: 0, lit: 0, st: 0 });
const streakBonus = st => st >= 7 ? 3 : st >= 3 ? 1 : 0;   // 연속 출석: 3일째부터 +1, 7일째부터 +3
const CATCH_GAP = 5, CATCH_TK = 3;
/* 2026-11-13 따라잡기 할인: 강화 1위보다 2단계 낮으면 안전 강화 골드 -40%, 3단계 이상이면 -60% (index.html catchDisc와 같아요) */
/* 🌊 강화 1위의 지원 (2026-11-18 · 조돌맹): 강화 1위(광장 동상 주인)보다 낮을수록 · 1단계마다 성공 +5%p (최대 +25%p) · 성공하면 별 ×(1 + 0.6×차이, 최대 ×4) · 2단계 이상 낮으면 실패해도 별 · 정수를 안 잃어요 (index.html enhCU와 같아요) */
const enhCU = L => { const g = champ ? (champ.lv | 0) - (L | 0) : 0, v = cusOf(), m = CUS_M[v]; if (g < 1 || !m) return null; const s0 = Math.min(4, 1 + .6 * g); return { g, p: Math.min(.25, .05 * g) * m, sx: 1 + (s0 - 1) * m, safe: g >= 2 && v >= 2 }; };
/* 👑 1등의 응원 권한 (2026-11-19 · 조돌맹): 강화 1위가 응원 세기(꺼짐 · 약하게 · 보통 · 크게)를 하루 한 번 바꿔요 · 누가 응원으로 성공하면 1위에게 감사의 별 (하루 CTH_DAY) · 하루 한 번 「축복」 1시간 (1위 빼고 모두 반짝 ×1.3 · 화면: 행운 · 월척) */
const CUS_M = [0, .35, .65, 1], CUS_NM = ['꺼짐', '약하게', '보통', '크게'], CTH_DAY = 120, CBL_MS = 3600e3;
function cusOf() { return 0;   /* 2026-12-02: 1위의 응원 없앰 (순위가 남의 강화를 바꾸지 않게) */ if (typeof V === 'undefined' || !V) return 3; const c = V.cus; return c && c.v >= 0 && c.v <= 3 ? c.v | 0 : 1; }   /* 1위가 아직 안 정했으면 「조금」 (예전엔 「크게」 · 새 이웃이 몇 분 만에 +5가 됐어요) */
function cblOn() { return typeof V !== 'undefined' && V && V.cbl && Date.now() < V.cbl.u; }
function cusPub() { return { t: 'cus', v: cusOf(), d: V && V.cus ? V.cus.d || '' : '', bl: cblOn() ? { n: V.cbl.n, u: V.cbl.u } : null, bd: V && V.cbl ? V.cbl.d || '' : '' }; }
function champThank(n) { if (!champ || !V || n <= 0) return; const d = kstDay(); if (!V.cth || V.cth.d !== d) V.cth = { d, n: 0, p: 0, k: champ.key }; if (V.cth.k !== champ.key) { V.cth.k = champ.key; } const a = Math.min(n, CTH_DAY - V.cth.n); if (a <= 0) return; V.cth.n += a; V.cth.p = (V.cth.p | 0) + a; vMark(); }
setInterval(() => { try { if (!V || !V.cth || !(V.cth.p > 0) || !V.cth.k) return; const k = V.cth.k, n = V.cth.p; V.cth.p = 0; vMark();
  withLock(k, async () => { const s = await loadSave(k); if (!s) return; const up = enhApply(s, 0, 0, n); s.rev = (s.rev | 0) + 1; queueSave(k, s); const r = rankCache.get(k); try { rankSet(k, r ? r.name : '', enhOf(s), r ? r.look : null); } catch (e) { }
    const l = liveByKey(k); if (l && l[1].save === s) sendEnh(l[0], l[1], { rev: s.rev, note: ['👑 응원 감사의 별 ⭐ +' + n + (up ? ' · 낚싯대 +' + up + '단계!' : '') + ' (오늘 ' + V.cth.n + '/' + CTH_DAY + ')'] }); }).catch(e => console.error('cth', e.message)); } catch (e) { } }, 60000);
const catchDisc = lv => { const g = champ ? (champ.lv | 0) - (lv | 0) : 0; return g >= 3 ? .6 : g >= 2 ? .4 : 0; };
const BAG_STARS = 40;   // 🌰 강화 별 주머니: 별 +40 (넘치면 다음 단계로 이어져요)   // 따라잡기: 광장 동상 주인보다 5단계 이상 낮으면 출석 강화권 +2
/* 📢 12-23 확성기 (조돌맹 「메가폰 · 남발할 순 없지만 가끔 · 서로 멀어서」): 한 줄(30자)을 마을 모두에게 · 한 사람 하루 MEGA_DAY번 (s.mgd {d, n} 보존 목록) · 마을 전체 MEGA_CD에 한 번 · 운영자는 하루 제한 없이 */
const MEGA_DAY = 3, MEGA_CD = 45e3; let MEGA_T = 0;
function megaMsg(ws, me, m) {
  const s = me.save; if (!s) return; const text = cleanText(m.text, 30); if (!text) return send(ws, { t: 'mega_ok', err: '하고 싶은 말을 적어요' });
  const now = Date.now(), d = kstDay(), q = s.mgd && s.mgd.d === d ? s.mgd : { d, n: 0 };
  if (!me.admin && q.n >= MEGA_DAY) return send(ws, { t: 'mega_ok', err: '확성기는 하루 ' + MEGA_DAY + '번까지예요 · 내일 또 써요', left: 0 });
  if (now - MEGA_T < MEGA_CD) return send(ws, { t: 'mega_ok', err: '방금 누가 확성기를 썼어요 · ' + Math.ceil((MEGA_CD - (now - MEGA_T)) / 1000) + '초 뒤에 써요', left: MEGA_DAY - q.n });
  MEGA_T = now; q.n++; s.mgd = q; me.dirty = true;
  broadcast({ t: 'mega', n: me.name, id: me.id, text, at: now });
  send(ws, { t: 'mega_ok', ok: 1, left: me.admin ? 99 : MEGA_DAY - q.n });
}
const kstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
function enhOf(save) { if (!save) return null; save.enh = Object.assign(enhDefault(), save.enh && typeof save.enh === 'object' ? save.enh : {}); const E = save.enh; if (!E.esg && E.lv >= ENH.ESS_FROM) { E.esg = 1; E.es = (E.es | 0) + 20; } return save.enh; }   // 이미 +20인 분께는 꿈의 정수 20개를 먼저 드려요
const ES_MAX = 1e9;   /* 2026-11-17 꿈의 정수 가질 수 있는 수 제한 풀기 (예전 99,999) */
const essAdd = (save, n) => { const E = enhOf(save); E.es = Math.min(ES_MAX, (E.es | 0) + n); return E.es; };
function enhDaily(e, out) {
  const d = kstDay(); if (e.day === d) return;
  const y = new Date(Date.now() + 9 * 3600e3 - 864e5).toISOString().slice(0, 10);
  e.st = e.day === y ? Math.min(999, (e.st | 0) + 1) : 1;
  e.day = d; e.ft = 0; e.it = 0; e.idle = 0; e.pcd = 0;
  const gap = champ ? (champ.lv | 0) - (e.lv | 0) : 0, cu = gap >= 10 ? 6 : gap >= CATCH_GAP ? CATCH_TK : 0;   // 따라잡기: 5단계 뒤 +3 · 10단계 뒤 +6
  return;   /* 💰 2026-12-02 저녁: 강화는 골드로만 · 출석 강화권 없음 */
  const n = ENH.DAILY + streakBonus(e.st) + cu; e.tk = Math.min(ENH.TK_MAX, e.tk + n);
  out.push('오늘의 출석 강화권 ' + n + '장!' + (e.st > 1 ? ' (연속 ' + e.st + '일째)' : '') + (cu ? ' · 강화 1위 ' + champ.name + ' 님의 지원 +' + cu : ''));
}
function enhAddPoints(e, pts, out) { return;   /* 💰 강화권 없음 */
  if (e.ft >= ENH.FISH_CAP) { e.fp = 0; return; }
  e.fp += pts;
  while (e.fp >= ENH.FISH_PER && e.ft < ENH.FISH_CAP) { e.fp -= ENH.FISH_PER; e.ft++; e.tk = Math.min(ENH.TK_MAX, e.tk + 1); out.push('낚시 강화권 +1 (오늘 ' + e.ft + '/' + ENH.FISH_CAP + ')'); }
  if (e.ft >= ENH.FISH_CAP) e.fp = 0;
}
function enhAddPiece(e, n, out) { return;   /* 💰 반짝 조각 없음 */
  n = Math.min(n, ENH.PIECE_CAP - e.pcd); if (n <= 0) { out.push('오늘 모을 수 있는 반짝 조각은 다 모았어요'); return; }
  e.pcd += n; e.pc += n; out.push('반짝 조각 +' + n);
  while (e.pc >= ENH.PIECE_PER) { e.pc -= ENH.PIECE_PER; e.tk = Math.min(ENH.TK_MAX, e.tk + 1); out.push('조각 ' + ENH.PIECE_PER + '개로 강화권 +1!'); }
}
/* 강화 3.0: 판매가 단계마다 +25% (index.html enhSell과 같아요) · 안전 강화 골드는 가 본 가장 먼 낚시터가 가까울수록 싸게 */
const enhSell = lv => 1 + .25 * (lv | 0);   /* 12-19 조돌맹 「다시 돌려줘」: 예전 그대로 +25% (index.html 같이) */ const enhSell0 = lv => 1;   /* 🌊 12-18 조돌맹: 강화는 모습만 · 파는 값 · 행운 · 반짝은 누구나 같아요 (index.html 같이) */
/* 💰 2026-11-30 상금은 내 낚시터 차례에 맞춰 (달빛 호수까지 연 사람 = 적힌 값 · 낚시터 흔한 물고기 값 비율) · 한 번에 문이 다 뚫리지 않게 */
const prizeK = s => { const z = Math.min(5, Math.max(1, ...zonesOf(s).filter(x => x <= 5))); return ZONE_PRICE[z - 1] / ZONE_PRICE[4]; };   /* 처음 연못이면 0.8% (어제의 낚시왕 8만 · 연못 두세 시간 벌이) */
const prizeG = (s, g) => 0;   /* 2026-12-02 조돌맹 「돈은 다음 낚시터를 열려고 모으는 것」: 대회 · 깃발 · 낚시왕 · 성실 보상 · 반려동물 선물에서 골드를 안 줘요 (명예 · 강화권 · 상자만) · 예전: max(1000, g × prizeK) */
const zoneDisc = s => { const z = Math.max(1, ...zonesOf(s).filter(x => x <= 5)); return { 1: .2, 2: .35, 3: .5, 4: .7 }[z] || 1; };
/* 다시 왔어요: 마지막 접속에서 3시간 넘게 지나 다시 오면 강화권 +2 (하루 3번) */
function enhSession(e, out) { const now = Date.now(), d = kstDay(); if (!e.ses || e.ses.d !== d) e.ses = { d, n: 0 };
  if (false && e.lg && now - e.lg >= 3 * 3600e3 && e.ses.n < 3) { e.ses.n++; e.tk = Math.min(ENH.TK_MAX, e.tk + 1); out.push('다시 왔어요! 강화권 +1 (오늘 ' + e.ses.n + '/3)'); } e.lg = now; }
function enhRoll(e, mode, gold) { const L = e.lv; if (L >= ENH.MAX) return { err: '이미 최고 단계예요' }; const cost = ENH_GOLD(L); if ((Number(gold) || 0) < cost) return { err: '골드가 모자라요 (' + cost.toLocaleString() + ')' };
  e.fl = e.fl | 0; e.star = 0; const sure = e.fl >= ENH.K[L], ok = sure || Math.random() < ENH.P[L]; if (ok) { e.lv++; e.fl = 0; } else e.fl++; e.max = Math.max(e.max | 0, e.lv);
  return { k: ok ? 'up' : 'keep', ds: ok ? 1 : 0, sure, from: L, to: e.lv, cost, mode: 'safe' }; }
function enhRoll0(e, mode, gold, disc) {   /* 예전 강화권 · 별 방식 (안 써요) */
  const L = e.lv; if (L >= ENH.MAX) return { err: '이미 최고 단계예요' };
  if (e.tk < 1) return { err: '강화권이 없어요' };
  const esN = ENH_ES(L), sfN = ENH_SF(L);
  if (esN && (e.es | 0) < esN) return { err: '💠 꿈의 정수가 모자라요' + (esN > 1 ? ' (이번 단계는 ' + esN + '개)' : ' (손으로 낚은 반짝 · 전설 · 신화에서 얻어요)') };
  if (sfN && (e.sf | 0) < sfN) return { err: '🌠 별의 조각이 모자라요 (이번 단계는 ' + sfN + '개 · 손으로 낚은 전설 · 반짝 · 하늘낚시 · 천상계)' };
  const cost = mode === 'safe' ? Math.round(ENH.cost(L) * (1 - (disc || 0))) : 0; if ((Number(gold) || 0) < cost) return { err: '골드가 모자라요' };
  e.tk--; e.star = e.star | 0; e.fl = e.fl | 0; if (esN) e.es -= esN; if (sfN) e.sf -= sfN;
  const ticket = (e.sure | 0) > 0; if (ticket) e.sure--;   // 도토리 확정권
  const cat = (e.cat | 0) > 0 ? .15 + .1 * (e.catk | 0) : 0; if (cat) e.cat--;   // 공방 장인 강화 촉매
  /* 🔨 대장장이의 위로 (숨김): 10번 넘게 연달아 실패하면 가끔 한 번 크게 도와줘요 */
  const smith = !ticket && (e.cf | 0) >= 10 && Math.random() < .5;
  const cu = enhCU(L), sure = ticket || (mode === 'safe' && e.fl >= ENH.K[L]), ok = sure || Math.random() < ENH.P[L] + cat + (cu ? cu.p : 0) + (smith ? .35 : 0);
  e.cf = ok || smith ? 0 : (e.cf | 0) + 1;
  let k, ds = 0;
  if (ticket) { ds = Math.max(1, ENH.S[L] - (e.star | 0)); k = 'sure'; e.fl = 0; }   // 도토리 확정권: 별을 다 채워서 바로 다음 단계
  else if (ok) { ds = mode === 'safe' ? 1 : (Math.random() < .1 ? 6 : 3); k = ds >= 6 ? 'jack' : 'up'; e.fl = 0; if (cu) ds = Math.round(ds * cu.sx); }
  else { k = 'keep'; if (mode === 'safe') e.fl++; else if (L >= 5 && e.star > 0 && !(cu && cu.safe)) { ds = -1; k = 'down'; } if (cu && cu.safe && esN) e.es = (e.es | 0) + esN; }
  e.star = Math.max(0, e.star + ds);
  while (e.lv < ENH.MAX && e.star >= ENH.S[e.lv]) { e.star -= ENH.S[e.lv]; e.lv++; e.fl = 0; if (e.lv < ENH.MAX) e.star = Math.min(e.star, ENH.S[e.lv] - 1); else e.star = 0; }
  e.max = Math.max(e.max, e.lv);
  return { k, ds, sure, from: L, to: e.lv, cost, mode, smith: smith && ok };
}
/* 반짝 조각: 어디서 왔든 하루 상한이 있어서, 꾸며서 보내도 정직한 사람보다 더 받을 수 없어요 */
const LIFE_RULE = { spark: { cd: 100, ch: 1, n: 1 }, tree: { cd: 1800, ch: .5, n: 1, per: true }, pet: { cd: 600, ch: .4, n: 1, per: true }, litter: { cd: 7000, ch: 1, n: 2 }, sit: { cd: 840, ch: 1, n: 1 } };
const DROP_MS = 10 * 60e3; let dropSeq = 0;   // 떨어진 반짝 조각은 10분 안에 주워요
const PET_IDS = ['ruby', 'dot', 'nurung', 'kkam', 'churi', 'arong', 'kero'];
/* ---------- 동물 친구: 산책 · 냄새 소원 · 선물 보상 (index.html의 petReward와 같은 규칙 — 골드 · 강화권은 서버가 줘요) ---------- */
const PLV_CUM = [0, 0]; for (let L = 1; L < 99; L++) PLV_CUM[L + 1] = PLV_CUM[L] + Math.round(1.3 * Math.pow(L, 1.95)) + 20;
const petLvOf = xp => { let L = 1; while (L < 99 && xp >= PLV_CUM[L + 1]) L++; return L; };
const petXp = st => !st || typeof st !== 'object' ? 0 : (Number.isFinite(st.xp) ? Math.max(0, st.xp) : Math.max(0, (st.a | 0) * 30));
const fetchMax = L => L >= 70 ? 3 : L >= 30 ? 2 : L >= 20 ? 1 : 0;
const WISH_RW = [{ tk: 1, g: 200 }, { tk: 2, g: 500 }, { tk: 3, g: 1200 }, { tk: 4, g: 3000 }, { tk: 5, g: 8000 }];
const fishZone = id => id < 100 ? Math.floor(id / 20) + 1 : Math.floor((id - 100) / 20) + 1;
/* 물고기가 사는 낚시터 (index.html FISH의 zone과 같아요): 1~5 · 6 안개 섬 · 7 배낚시 · 8 물결 시장 */
const placeOf = id => isMpf(id) ? 36 : isF5(id) ? 34 + Math.floor((id - F5_FIRST) / 30) : isF4(id) ? 31 + Math.floor((id - F4_FIRST) / 30) : isWell(id) ? 30 : isSpr(id) ? 29 : isE3(id) ? 24 + Math.floor((id - E3_FIRST) / 30) : isSea2(id) ? 23 : isGdn(id) ? 22 : isIsy(id) ? ISY_ZR[id - ISY_FIRST][0] : isGet(id) ? GET_ZR[id - GET_FIRST][0] : isV2(id) || isIsx(id) ? zone2(id) : isBoss(id) || isPty2(id) ? 7 : isMyth(id) ? MYTH_Z[id - MYTH_FIRST] : id < FISH_N ? fishZone(id) : id < ISLE_FIRST ? (SEASON_FISH[id - FISH_N] || [0, 0])[1] : id < PTY_FIRST ? 6 : id < MK_FIRST ? 7 : 8;
/* 교환 규칙 (2026-11-04): 자유롭게. 물고기 · 아이템 · 골드를 섞어도, 한쪽만 줘도(선물) 돼요.
   안개 조각만 못 주고받아요 (섬은 모두 같이 시작). 손맛 도감 · 낚시터 문은 직접 낚아야만 올라서 주고받아도 대신 해 줄 수 없어요 */
function tradeRule(a, b) {
  const all = [a || {}, b || {}];
  if (all.some(o => (o['i:shard'] | 0) > 0)) return '안개 조각은 주고받을 수 없어요';
  if (!all.some(o => Object.keys(o).some(k => o[k] > 0))) return '올린 것이 없어요';
  /* 💰 2026-12-02 밤 (재화가 골드 하나라서): 골드만 주는 교환은 안 돼요 · 받는 물고기 · 물건 값(파는 값)의 3배까지만 골드를 낼 수 있어요 */
  for (const [o, q] of [[all[0], all[1]], [all[1], all[0]]]) { const g = Number(o.g) || 0; if (g <= 0) continue;
    let v = 0; for (const k in q) { const n = Math.max(0, Number(q[k]) || 0); if (!n || k === 'g') continue; if (k.startsWith('i:')) v += n * (ITEM_NPC[k.slice(2)] || 1000); else if (validFish(+k)) v += n * fishPrice(+k); }
    if (v <= 0) return '골드만 주는 교환은 할 수 없어요 · 물고기나 물건과 바꿔요';
    if (g > Math.max(3000, v * 3)) return '골드가 너무 많아요 · 받는 것 값의 3배(' + Math.round(Math.max(3000, v * 3)).toLocaleString() + ')까지예요'; }
  return null;
}
const ITEM_NPC = { knack: 3000, flesh: 80, scale: 2500, note: 3000, shell: 300, weed: 300, pearl: 4000, feather: 3000, thread: 6000, sail: 30000, toy: 4000, map: 40000, b_dough: 150, b_shine: 1500, b_legend_n: 150000, b_legend: 150000, soup: 900, grill: 900, snack: 600, charm: 5000, b_shine_p: 6000, charm_p: 15000, b_legend_p: 400000 };   // index.html ITEMS의 npc와 같아야 해요
const postOk = p => !!(p.give || p.want);
/* ---------- 직업 2.0: 의뢰판 · 이름 붙은 생산물 · 오늘의 일 · 명장 축복 ---------- */
const MAKER = { knack: 'any', b_shine_p: 'cra', charm_p: 'cra', b_legend_p: 'cra', flesh: 'cra', b_dough: 'cra', soup: 'cra', grill: 'cra', b_shine: 'cra', snack: 'cra', charm: 'cra', b_legend: 'cra', note: 'sch', map: 'sch', shell: 'tam', weed: 'tam', pearl: 'tam', feather: 'tam', scale: 'fish', thread: 'mer', sail: 'mer', toy: 'mer' };   // index.html MAKER와 같아야 해요
const ITEM_NAME = { knack: '솜씨 재료', b_shine_p: '명품 반짝 미끼', charm_p: '명품 행운 부적', b_legend_p: '명품 전설 미끼', flesh: '생선살', b_dough: '반죽 미끼', soup: '생선 수프', grill: '소금구이', b_shine: '반짝 미끼', snack: '펫 간식', charm: '행운 부적', b_legend: '전설 미끼', note: '연구 노트', map: '항로 지도', shell: '조개껍데기', weed: '해초', pearl: '진주', feather: '반짝 깃털', scale: '대물 비늘', thread: '반짝 실', sail: '수입 돛', toy: '펫 장난감' };
const JOB_NAME = { fish: '물결 낚시꾼', sch: '도감 박사', cra: '공방 장인', tam: '동물 친구', mer: '떠돌이 상인', pro: '별빛 예언자', hun: '꿈 사냥꾼' };
const jobOf = s => '';   /* 2026-12-01 직업 없음 */
const MAKER_JOBS = ['fish', 'sch', 'cra', 'tam', 'mer', 'pro', 'hun'];
const REQ_DAYS = 3, REQ_MAX = 3, JR_MASTER = 4000;
const reqsOf = s => Array.isArray(s.req) ? s.req : (s.req = []);
/* 마을(NPC) 의뢰: 날짜로 정해져요. 직업마다 2개, 사람마다 하루 한 번씩 해결 */
const NPC_POOL = { cra: [['b_dough', 3], ['soup', 2], ['grill', 2], ['b_shine', 2], ['snack', 2]], sch: [['knack', 2], ['map', 1]], tam: [['shell', 3], ['weed', 3], ['knack', 2]], mer: [['knack', 2], ['toy', 1]], fish: [['knack', 2], ['f', 2]], pro: [['knack', 2], ['clue', 1]], hun: [['knack', 3], ['shell', 3]] };
const NPC_WHO = ['잡화점 할머니', '도감관 사서', '조선소 할아버지', '시장 아주머니', '등대지기', '꼬마 낚시꾼'];
function npcReqs() {
  const d = kstDay(), seed = +d.replace(/-/g, ''), rnd = i => { const x = Math.sin(seed * 9301 + i * 49297) * 233280; return x - Math.floor(x); }, out = [];
  MAKER_JOBS.forEach((job, ji) => { const pool = NPC_POOL[job], first = Math.floor(rnd(ji * 10) * pool.length); for (let i = 0; i < 2; i++) {
    const p = pool[i === 0 || pool.length < 2 ? first : (first + 1 + Math.floor(rnd(ji * 10 + 1) * (pool.length - 1))) % pool.length]; let item = p[0];   // 같은 직업 두 의뢰는 서로 달라요
    if (item === 'f') { const ids = []; for (let z = 0; z < 3; z++) for (let k = 0; k < 20; k++) if (rarOf(k) === 2) ids.push(z * 20 + k); item = 'f:' + ids[Math.floor(rnd(ji * 10 + i + 5) * ids.length)]; }
    out.push({ id: 'n' + d + job + i, job, item, n: p[1], who: NPC_WHO[Math.floor(rnd(ji * 10 + i + 7) * NPC_WHO.length)] });
  } });
  return out;
}
const hasReqItem = (s, item, n) => item.startsWith('f:') ? has(s, +item.slice(2), n) : (itemsOf(s)[mk(item)] | 0) >= n;
/* 직업 4.0 (2026-11-05): 조사 쪽지 · 장인 명품 상자 — index.html ITEMS와 같아요 */
const MP_IDS = ["mp_b_dragon", "mp_b_angel", "mp_b_sun", "mp_b_galaxy", "mp_b_crown", "mp_b_rainbowp", "mp_b_hourglass", "mp_b_starheart", "mp_r_aurora", "mp_r_dragon", "mp_r_gold2", "mp_r_cosmos"];
ITEM_IDS.push('clue', ...MP_IDS, 'b_shine_p', 'charm_p', 'b_legend_p', 'mp_ring_silver', 'mp_ring_pearl', 'mp_ring_dia', 'mp_ring_star', 'mp_ring_rainbow', 'mp_ring_world');   /* 2026-11-30 짝 맞추기 점검: 장인 명품 · 반지가 빠져서 거래 · 우편 · 선물이 안 됐어요 */ ITEM_IDS.push('b_compass', 'b_twin', 'b_hand'); ITEM_IDS.push('sp_dust', 'sp_moon', 'sp_comet'); Object.assign(ITEM_NAME, { sp_dust: '별먼지', sp_moon: '달 조각', sp_comet: '혜성의 꼬리' }); Object.assign(MAKER, { b_twin: 'cra', b_hand: 'cra' }); Object.assign(ITEM_NAME, { b_compass: '길잡이 미끼', b_twin: '쌍둥이 미끼', b_hand: '손맛 미끼' });   /* 🧺 장인 덧미끼 · 💍 반지 공방 (2026-11-16) */
Object.assign(MAKER, { mp_ring_silver: 'cra', mp_ring_pearl: 'cra', mp_ring_dia: 'cra', mp_ring_star: 'cra', mp_ring_rainbow: 'cra', mp_ring_world: 'cra' }); Object.assign(ITEM_NAME, { mp_ring_silver: '은빛 결혼반지 상자', mp_ring_pearl: '진주 결혼반지 상자', mp_ring_dia: '다이아 결혼반지 상자', mp_ring_star: '별빛 결혼반지 상자', mp_ring_rainbow: '무지개 결혼반지 상자', mp_ring_world: '온 세상의 반지 상자' }); ITEM_IDS.push('snow', 'flake');
ITEM_IDS.push('log', 'plank', 'wplank', 'dye', 'cloth', 'honey', 'honey_lav', 'honey_rb', 'wildhoney', 'pie', 'apple', 'peach', 'orange', 'cherry', 'fl_tulip', 'fl_sun', 'fl_cosmos', 'fl_lav', 'fl_rose', 'fl_hydr', 'fl_lily', 'fl_rb', 'sap_oak', 'sap_pine', 'sap_apple', 'sap_peach', 'sap_orange', 'sap_cherry');   // 자연 1.0 (index.html ITEMS와 같아요)
LOOK_IDS.ti.push('t_shd1', 't_shd2', 't_shd3', 't_shd4', 't_shd5', 't_cb', 't_mf', 't_snm', 't_pot', 't_ny27', 't_spec', 't_xmas', 't_pave', 't_bigcatch', 't_tester', 't_crown2', 't_crown3', 't_fall', 't_enh35', 't_enh40', 't_bking', 't_npc4', 't_npc5', 't_npc6', 't_npc7', 't_npc8'); for (const t of ['dr', 'pi', 'kn', 'st', 'sa', 'cr', 'ga']) { LOOK_IDS.rod.push('thr_' + t, 'thr2_' + t); LOOK_IDS.bob.push('thb_' + t); LOOK_IDS.ft.push('ftt_' + t); LOOK_IDS.tf.push('tft_' + t); LOOK_IDS.ti.push('t_th_' + t); } LOOK_IDS.bob.push('b_bfly'); LOOK_IDS.ti.push('t_bug1', 't_bug2', 't_ark'); LOOK_IDS.ti.push('t_ruby30', 't_litter30', 't_hunt1', 't_hunt2', 't_fs1', 't_fs2', 't_fs3', 't_fs4', 't_fs5', 't_npc1', 't_npc2', 't_npc3');
Object.assign(ITEM_NPC, { snow: 100, flake: 30000, clue: 20000, fl_tulip: 140000, fl_cosmos: 180000, fl_sun: 270000, fl_lav: 450000, fl_rose: 900000, fl_hydr: 1350000, fl_lily: 2200000, fl_rb: 6000000,   /* 2026-11-09: 꽃이 돈이 되게 */ apple: 3000, peach: 4000, orange: 3500, cherry: 8000, honey: 800, wildhoney: 6000, log: 300, plank: 400, wplank: 2500, sap_oak: 1000000, sap_pine: 1000000, sap_apple: 2500000, sap_peach: 4000000, sap_orange: 4000000, sap_cherry: 7500000 }, {"mp_b_dragon": 12500000, "mp_b_angel": 14000000, "mp_b_sun": 15000000, "mp_b_galaxy": 17500000, "mp_b_crown": 20000000, "mp_b_rainbowp": 22500000, "mp_b_hourglass": 50000000, "mp_b_starheart": 75000000, "mp_r_aurora": 12500000, "mp_r_dragon": 15000000, "mp_r_gold2": 25000000, "mp_r_cosmos": 60000000});
Object.assign(MAKER, { clue: 'sch' }, {"mp_b_dragon": "cra", "mp_b_angel": "cra", "mp_b_sun": "cra", "mp_b_galaxy": "cra", "mp_b_crown": "cra", "mp_b_rainbowp": "cra", "mp_b_hourglass": "cra", "mp_b_starheart": "cra", "mp_r_aurora": "cra", "mp_r_dragon": "cra", "mp_r_gold2": "cra", "mp_r_cosmos": "cra"});
Object.assign(ITEM_NAME, { clue: '조사 쪽지' }, {"mp_b_dragon": "용의 알 찌 상자", "mp_b_angel": "천사 찌 상자", "mp_b_sun": "태양 찌 상자", "mp_b_galaxy": "은하수 찌 상자", "mp_b_crown": "왕관 찌 상자", "mp_b_rainbowp": "무지개 진주 찌 상자", "mp_b_hourglass": "시간의 모래시계 찌 상자", "mp_b_starheart": "별의 심장 찌 상자", "mp_r_aurora": "오로라 낚싯대 상자", "mp_r_dragon": "용염 낚싯대 상자", "mp_r_gold2": "순금 용왕 낚싯대 상자", "mp_r_cosmos": "우주의 낚싯대 상자"});
LOOK_IDS.bob.push('jb_fish1','jb_fish3','jb_sch1','jb_sch3','jb_cra1','jb_cra3','jb_tam1','jb_tam3','jb_mer1','jb_mer3','b_trust'); LOOK_IDS.rod.push('jr_fish','jr_sch','jr_cra','jr_tam','jr_mer'); LOOK_IDS.bk.push('k_trust'); LOOK_IDS.ti.push('t_trust1','t_trust2');
const TRUST_SHOP = { t_trust1: 10, t_trust2: 30, b_trust: 40, k_trust: 80 };   // index.html TRUST_SHOP과 같아요
const reqDelta = (item, n) => item.startsWith('f:') ? { [+item.slice(2)]: n } : { ['i:' + mk(item)]: n };
/* 내가 만든 물건이 친구에게 가면 이름표를 붙여 둬요 (그걸로 대박이 나면 고맙다는 소식이 와요) */
function tagMaker(key, item, by, n) {
  return loadSave(key).then(s => { if (!s) return; const mk = s.mk && typeof s.mk === 'object' ? s.mk : (s.mk = {}); const q = Array.isArray(mk[item]) ? mk[item] : (mk[item] = []);
    for (let i = 0; i < Math.min(n, 20); i++) q.push(by); if (q.length > 40) q.splice(0, q.length - 40); queueSave(key, s);
    const l = liveByKey(key); if (l) send(l[0], { t: 'mk', item, by, n }); });
}
/* 숙련도: 접속 중이면 화면이 더하고, 아니면 저장에 바로 더해요 */
async function giveJxp(key, job, n, why) {
  const l = liveByKey(key); if (l) return send(l[0], { t: 'jxp', job, n, why: why || null });
  const s = await loadSave(key); if (!s) return; if (!s.job || typeof s.job !== 'object') return; const x = s.job.xp && typeof s.job.xp === 'object' ? s.job.xp : (s.job.xp = {});
  x[job] = (x[job] | 0) + n; queueSave(key, s); if (why) addMail(key, why);
}
const thanksCnt = new Map();   // key -> {d, n}
async function reqList(me) {
  const list = [], now = Date.now();
  for (const key of rosterCache.keys()) {
    const sv = await loadSave(key); if (!sv || !Array.isArray(sv.req) || !sv.req.length) continue;
    const old = sv.req.filter(q => now - q.at > REQ_DAYS * 864e5);
    for (const q of old) await withLock(key, async () => { const s2 = await loadSave(key), r = reqsOf(s2), i = r.findIndex(x => x.id === q.id); if (i < 0) return; r.splice(i, 1); if (q.pay) await changeBag(key, { g: q.pay }, '의뢰가 ' + REQ_DAYS + '일 지나 내려가고 의뢰비가 돌아왔어요'); else queueSave(key, s2); });
    for (const q of sv.req) if (now - q.at <= REQ_DAYS * 864e5) list.push({ id: q.id, by: (rosterCache.get(key) || {}).name || key, item: q.item, n: q.n, pay: q.pay, at: q.at, mine: key === me.key });
  }
  const nr = me.save && me.save.nrq && me.save.nrq.d === kstDay() ? me.save.nrq.done : [];
  return { t: 'rq_list', list: list.sort((a, b) => b.at - a.at), npc: npcReqs(), ndone: nr, trust: (me.save && me.save.med && me.save.med.n) | 0 };
}
async function findReq(id) { for (const key of rosterCache.keys()) { const sv = await loadSave(key); if (sv && Array.isArray(sv.req) && sv.req.some(q => q.id === id)) return key; } return null; }
/* 손맛 도감: 내가 직접 낚은 물고기만 (교환 · 선물로 받은 건 안 올라가요). 저장에서 늘어난 도감 마릿수만큼만 늘 수 있어요 */
const SZRW_TK = [15, 20, 25, 30, 40, 30];   // 강화 3.0 기준 (예전 3~8)   // index.html SZRW와 같아야 해요
const SZ_COS = { 1: ['t_s1', 's_rod1'], 2: ['t_s2', 's_rod2'], 3: ['t_s3', 's_rod3'], 4: ['t_s4', 's_rod4'], 5: ['t_s5', 's_rod5'], 6: ['t_s6', 'fogcoat'] };
const SZ_ALL = ['t_smaster', 'masterjacket'], SZ_ALL_TK = 50;
const sdexOf = s => (s.sdex && typeof s.sdex === 'object') ? s.sdex : (s.sdex = {});
const sdN = s => { const d = (s && s.sdex) || {}; let n = 0; for (const k in d) if ((d[k] | 0) > 0) n++; return n; };
/* 🐾 탈것 (2026-12-01 · 조돌맹 「순간이동은 없애고 탈것으로 · 느린 것부터 엄청 빠른 것까지 · 건물은 뛰어넘어요」)
   index.html RIDES와 같은 순서 · [id, 등급 0~5] · 등급별 속도는 화면이 RIDE_SPD로 · 같은 탈것을 또 뽑으면 ★ (최대 5 · ★마다 +4%) */
const RIDES = [['snail', 0], ['turtle', 0], ['sheep', 1], ['pig', 1], ['deer', 2], ['frog', 2], ['fox', 3], ['wolf', 3], ['whale', 4], ['tiger', 4], ['dragon', 5], ['cloudw', 5],
  ['duck', 0], ['penguin', 0], ['cat', 1], ['rabbit', 1], ['sled', 1], ['alpaca', 2], ['otter', 2], ['bear', 3], ['reindeer', 3], ['swan', 4],
  ['moonstag', 6], ['flamehorse', 6], ['frostwolf', 6], ['griffin', 6], ['starfox', 6], ['rainbowuni', 6], ['cloudturtle', 6], ['skywhale', 6], ['phoenix', 6], ['galaxydragon', 6],
  ['ducks', 2], ['tandem', 3],   /* 💞 12-25 줄줄이 오리 가족 · 둘이 타는 꽃 자전거 */
  ['crane', 7], ['moonhare', 7], ['glidepeng', 7], ['dreamwhale', 7], ['cloudlamb', 7], ['shadowcat', 7], ['dandelion', 7], ['snowroll', 7]];   /* 🌙 12-25 꿈결 탈것 8 (조돌맹 「직선 빠르기 말고 움직이는 방식이 다른 것 · 천상보다 위」) · 뽑기 RIDE_RATE[7] · 날기 · 깡충 · 미끄럼 · 잠수 · 구름 · 깜빡 · 바람 · 굴러가기 */   /* ✦ 12-21 천상 탈것 10 (조돌맹 「신화 위로 · 점진적으로 빠르게 · 진짜 엄청 비싸게」) · 뽑기로는 안 나와요 (rideRoll은 0~4등급만) · 골드로 앞 것부터 차례로 */
const RIDE_SKY = [['moonstag', 30e8, 3.0], ['flamehorse', 60e8, 3.15], ['frostwolf', 120e8, 3.3], ['griffin', 250e8, 3.45], ['starfox', 500e8, 3.6], ['rainbowuni', 1000e8, 3.75], ['cloudturtle', 2000e8, 3.9], ['skywhale', 3500e8, 4.05], ['phoenix', 6000e8, 4.2], ['galaxydragon', 10000e8, 4.5]];   /* [id, 골드, 빠르기] · client RIDE_SKY와 같아요 */   /* 🐴 12-15 새 탈것 10 · 등급은 6단계 그대로 */
const RIDE_WINTER = new Set(['penguin', 'sled', 'reindeer']), rideWinter = () => { const m = new Date(Date.now() + 9 * 3600e3).getUTCMonth(); return m === 11 || m <= 1; };   /* ❄️ 겨울 손님은 12~2월(한국 시간)에만 뽑기에 나와요 */
const RIDE_RATE = [78, 18, 3.5, 0.45, 0.05, 0, 0.0133, 0.006],   /* 12-21 밤 조돌맹 「천상 탈것도 뽑기로」: [6] = 천상 0.0133% (약 7,500번에 한 번) · 그 안에서는 RIDE_SKY 값이 클수록 드물게 (무게 = 첫 값 / 그 값) → 첫 천상은 약 30억어치 · 은하 용은 약 1조어치 뽑기 */   /* 12-02 밤 조돌맹 「너무 쉬워 · 확률 낮추고 천장 없애」 */ RIDE_PRICE = 200000, RIDE_PITY = 150,   /* 12-01 조돌맹 「100번도 너무 쉬워 · 희소성」: 영웅 1.4% · 전설 0.2% (500번에 하나쯤) · 천장 150번은 영웅까지만 · 신화는 뽑기로 안 나와요 */
  RIDE_GIFT = { 30: 'snail', 100: 'tk', 200: 'tk', 400: 'tk3' };   /* 손맛 도감 30종이면 달팽이 · 100 · 200 · 400종 뽑기권 */
/* 🌌 신화 탈것은 이야기 끝에서만: ☁️ 구름 고래 = 구름 도감 48종 모두 (천상계) · 🐉 별빛 용 = 🏮 물빛 등불 열두 빛 (샘이 다시 흘러요) · 구름 도감 16 · 32종은 뽑기권 */
const RIDE_CEL = { 16: 2, 32: 3 }, RIDE_CEL_ALL = 48;
const rideOf = s => { const r = s.ride && typeof s.ride === 'object' ? s.ride : (s.ride = {}); r.own = r.own && typeof r.own === 'object' ? r.own : {}; r.tk = r.tk | 0; r.p = r.p | 0; r.g = r.g && typeof r.g === 'object' ? r.g : {}; if (r.on && !r.own[r.on]) r.on = ''; return r; };
const RLOG = [];   /* 🐴 마구간 최근 뽑기 (메모리 · 다시 켜면 비어요) */
function rideRoll(r) {
  let t; r.p++;
  if (Math.random() * 100 < RIDE_RATE[7]) { const pool = RIDES.filter(q => q[1] === 7), id = pool[(Math.random() * pool.length) | 0][0], had = r.own[id] | 0; r.own[id] = Math.min(5, had + 1); return { id, t: 7, dup: had > 0, st: r.own[id] }; }
  if (Math.random() * 100 < RIDE_RATE[6]) { const W = RIDE_SKY.map(q => RIDE_SKY[0][1] / q[1]); let x = Math.random() * W.reduce((a, b) => a + b, 0), i = 0; for (; i < W.length - 1; i++) { if (x < W[i]) break; x -= W[i]; } const id = RIDE_SKY[i][0], had = r.own[id] | 0; r.own[id] = Math.min(5, had + 1); return { id, t: 6, dup: had > 0, st: r.own[id] }; }
  { let x = Math.random() * 100; t = 0; for (; t < 4; t++) { if (x < RIDE_RATE[t]) break; x -= RIDE_RATE[t]; } }
  if (t >= 3) r.p = 0;
  const pool = RIDES.filter(q => q[1] === t && (!RIDE_WINTER.has(q[0]) || rideWinter())), id = pool[(Math.random() * pool.length) | 0][0];
  const had = r.own[id] | 0; r.own[id] = Math.min(5, had + 1); return { id, t, dup: had > 0, st: r.own[id] };
}
function checkSdex(oldS, neu, oldDex, newDex, me) {
  const gate = me && (me.rtp || Date.now() >= RT_ENF) && !me.admin && !(WLIVE && Date.now() - WLIVE.at < WED_LEN) ? me : null, cut = [];   /* 🐟 12-09: 손맛 도감 새 종은 서버가 고른 것만 (결혼식 꽃 물고기 · 신화 · 초월 · 시장 · 보스는 빼요) */
  const os = (oldS && oldS.sdex) || {}, ns = neu.sdex && typeof neu.sdex === 'object' ? neu.sdex : {}, out = {};
  let fixed = false;
  for (const k of new Set([...Object.keys(os), ...Object.keys(ns)])) {
    if (!validFish(+k)) { fixed = true; continue; }
    const a = Math.max(0, os[k] | 0), b = Math.max(0, ns[k] | 0);
    const dn = Math.max(0, (newDex[k] ? newDex[k].n | 0 : 0) - (oldDex[k] ? oldDex[k].n | 0 : 0));
    let v = Math.max(a, Math.min(b, a + dn));
    if (gate && !a && v > 0) { const id = +k; if (!(isMyth(id) || isUlt(id) || isBoss(id) || placeOf(id) === 8 || (gate.spOk && gate.spOk.has(id)))) { v = 0; cut.push(id); } else if (gate.spOk) gate.spOk.delete(id); }
    if (v !== b) fixed = true; if (v > 0) out[k] = v;
  }
  if (cut.length) { console.warn('손맛 도감 새 종 (서버가 안 고름)', gate.name, cut); try { susNote(gate, '손맛 도감 새 종 ' + cut.length + '개 뺌 · ' + cut.slice(0, 5).join(',')); } catch (e) { } }
  neu.sdex = out; return fixed;
}
/* 장소마다 하루 한 번: 그날 처음 낚으면 랜덤 선물 (index.html GIFT와 같은 규칙). 어느 낚시터든 선물 가치는 같아요 */
const GIFT_PLACES = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11];   // 배낚시(7)는 귀항 보상이 따로 있어요
const GIFT_COS = ['cap', 'bucket', 'beanie', 'ribbon', 'flower', 'catear', 'frog', 'stripe', 'apron', 'overall', 'raincoat', 'hoodie', 'star'];
function giftOf(s) { const d = kstDay(); let g = s.gift; if (!g || typeof g !== 'object' || g.d !== d || !Array.isArray(g.z)) g = s.gift = { d, z: [] }; return g; }
const GIFT_DAY = 0;   // 2026-11-05: 선물은 「오늘의 마을 일」 보상으로 옮겼어요 · 예전 값 3   // 하루 선물은 아무 낚시터에서나 3번 (7곳을 매일 도는 숙제가 되지 않게) · index.html GIFT_DAY와 같아요
function giftRoll(s, e, delta, cos, out, z) {
  const r = Math.random();
  if (r < .04) {   // 옷 (다 가졌으면 강화권)
    const own = (s.cos && s.cos.own) || [], pool = GIFT_COS.filter(id => !own.includes(id));
    if (pool.length) { const id = pool[(Math.random() * pool.length) | 0]; cos.push(id); out.push('새 옷!'); return; }
  }
  if (r < .12) { e.tk = Math.min(ENH.TK_MAX, e.tk + 1); out.push('강화권 +1'); return; }
  if (r < .45) { e.pc += 2; out.push('반짝 조각 +2'); while (e.pc >= ENH.PIECE_PER) { e.pc -= ENH.PIECE_PER; e.tk = Math.min(ENH.TK_MAX, e.tk + 1); out.push('조각으로 강화권 +1'); } return; }
  const m = z === 6 ? ['pearl', 1] : Math.random() < .06 ? ['knack', 2] : [['flesh', 4], ['shell', 2], ['weed', 2]][(Math.random() * 3) | 0];
  delta['i:' + m[0]] = (delta['i:' + m[0]] | 0) + m[1];   // 재료 이름은 화면이 delta로 보여 줘요
}
/* 안개 조각: 섬 물고기를 직접 낚으면 (손맛 도감이 늘어난 만큼) 희귀할수록 잘. 하루 SHARD_DAY개까지 — index.html shardDrop과 같은 규칙 */
const SHARD_DAY = 120, SHARD_CH = [.15, .25, .6, 1, 1];   // 2026-11-05: 한 주 상한 (몰아서 낚아도 돼요)
const shardDay = () => SHARD_DAY + (arkSt() >= 3 ? 20 : 0);   // ⛵ 돛단 물결호: +20
function shardRoll(s, oldSd) { return 0;   /* 2026-12-02 밤: 안개 조각 없앰 */
  const w = wkId(); if (!s.shd || typeof s.shd !== 'object' || s.shd.w !== w) s.shd = { w, n: 0 };
  const nsd = (s.sdex && typeof s.sdex === 'object') ? s.sdex : {}; let got = 0;
  for (let id of [...Array(PTY_FIRST - ISLE_FIRST).keys()].map(i => ISLE_FIRST + i).concat([...Array(120).keys()].map(i => ISX_FIRST + i), [...Array(ISY_ZR.length).keys()].map(i => ISY_FIRST + i))) {   // 섬 새 낚시터 물고기도 조각을 줘요
    let dn = Math.max(0, (nsd[id] | 0) - (oldSd[id] | 0)); const r = fishRar(id);
    const SD = shardDay(); while (dn-- > 0 && s.shd.n < SD) if (Math.random() < SHARD_CH[r]) { const k = Math.min(r >= 4 ? 3 : 1, SD - s.shd.n); s.shd.n += k; got += k; }
  }
  return got;
}
const dayNum = d => Math.floor(Date.parse(d) / 864e5);
function vdayOf(s) { const t = kstDay(); let v = s.vday; if (!v || typeof v !== 'object' || !v.d) v = s.vday = { d: t, b: 1 }; const dd = dayNum(t) - dayNum(v.d); if (dd > 0) { v.b = Math.min(3, (v.b | 0) + dd); v.d = t; } return v; }
function petRwOf(save) { const d = kstDay(); let r = save.petrw; if (!r || typeof r !== 'object' || r.d !== d) r = save.petrw = { d, walk: 0, wish: 0, fetch: 0 }; return r; }
const popOf = s => Object.assign({ n: 0, up: 0, dn: 0 }, s && s.pop && typeof s.pop === 'object' ? s.pop : {});
const lifeCd = new Map();     // key -> {src[:id]: 시각}
const rankCache = new Map();  // key -> {name, lv, max}
function rankSet(key, name, e, look) {
  if (!(e && (e.max > 0 || e.lv > 0))) return;
  const old = rankCache.get(key);
  rankCache.set(key, { name, lv: e.lv | 0, max: e.max | 0, look: look || (old && old.look) || null });
  champCheck();
}
/* 명예의 전당: 마을 광장 동상은 지금 강화 단계 1등의 모습. 같은 단계면 먼저 오른 사람이 지켜요 */
let champ = null, champBoot = false;
const champPub = () => champ && { name: champ.name, lv: champ.lv, max: champ.max, look: champ.look };
function champCheck() {
  let best = null;
  for (const [k, r] of rankCache) if (!best || r.lv > best.r.lv || (r.lv === best.r.lv && r.max > best.r.max)) best = { k, r };
  if (best && champ && champ.key !== best.k) { const cur = rankCache.get(champ.key); if (cur && cur.lv === best.r.lv) best = { k: champ.key, r: cur }; }
  const nc = best && best.r.lv > 0 ? { key: best.k, name: best.r.name, lv: best.r.lv, max: best.r.max, look: best.r.look } : null;
  if (JSON.stringify(nc) === JSON.stringify(champ)) return;
  const newKing = nc && (!champ || champ.key !== nc.key);
  champ = nc; broadcast({ t: 'champ', c: champPub() });
  if (newKing && champBoot) broadcast({ t: 'news', text: '👑 ' + nc.name + ' 님(+' + nc.lv + ')이 마을 광장 동상의 주인이 됐어요!' });
}
const rankTop = () => [...rankCache.values()].sort((a, b) => b.max - a.max || b.lv - a.lv).slice(0, 10).map(r => ({ name: r.name, lv: r.lv, max: r.max }));
function sendEnh(ws, me, extra) { send(ws, Object.assign({ t: 'enh', enh: me.save.enh }, extra || {})); }
function lookChanged(ws, me) { me.look = cleanLook(me.look, me.save, me.color); broadcast({ t: 'look', id: me.id, look: me.look }, ws); if (rankCache.has(me.key)) rankSet(me.key, me.name, me.save && me.save.enh, me.look); }

/* 서버가 가방을 바꾸는 유일한 방법 (교환). rev를 1 올려요 */
function applyInv(save, delta) {
  save.inv = save.inv || {}; save.dex = save.dex || {};
  for (const k of Object.keys(delta)) { const nk = mkKey(k); if (nk !== k) { delta[nk] = (delta[nk] | 0) + (delta[k] | 0); delete delta[k]; } }   // 옛 재료 이름 → 새 이름 (화면에도 새 이름으로 가요)
  for (const k in delta) {
    const t = keyKind(k); const n = t === 'g' ? Math.round(Number(delta[k]) || 0) : delta[k] | 0; if (!n) continue;   /* 골드는 21억을 넘을 수 있어요 */
    if (t === 'g') { save.gold = Math.max(0, (Number(save.gold) || 0) + n); continue; }
    if (t === 'i') { const it = save.items && typeof save.items === 'object' ? save.items : (save.items = {}); const id = k.slice(2); it[id] = Math.max(0, (it[id] | 0) + n); if (!it[id]) delete it[id]; continue; }
    save.inv[k] = Math.max(0, (save.inv[k] | 0) + n);
    if (n > 0) { const e = save.dex[k] || (save.dex[k] = { n: 0, best: 0 }); e.n += n; }
  }
  save.rev = (save.rev | 0) + 1;
  return save.rev;
}
/* 같은 사람의 가방을 동시에 고치지 않도록 줄 세우기 */
const locks = new Map();
function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => { });
  locks.set(key, tail);
  tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return run;
}
function withLocks(keys, fn) { keys = [...new Set(keys)].sort(); return keys.reduceRight((inner, k) => () => withLock(k, inner), fn)(); }
const liveByKey = key => { for (const [ws, p] of players) if (p.key === key) return [ws, p]; return null; };
const liveById = id => { for (const [ws, p] of players) if (p.id === id) return [ws, p]; return null; };
const lastSaveAt = new Map(); // key -> 마지막으로 받아들인 저장 시각
async function loadSave(key) {
  const l = liveByKey(key); if (l && l[1].save) return l[1].save;
  if (pending.has(key)) return pending.get(key).save;
  const row = await db.get(key); return row ? row.save : null;
}
/* 교환 결과를 가방에 반영하고 바로 DB에 써요. 접속 중이면 화면에도 알려 줌 (잠금 안에서 부르기) */
/* 🛠️ 12-25 조돌맹 「운영자 계정은 운영자 버튼 안 눌러도 뭐든 사고 뭐든 되게」: 운영자 골드가 ADM_G_LOW 아래면 ADM_G까지 조용히 채워요 (5초에 한 번) */
const ADM_G = 1e14, ADM_G_LOW = 1e13;
function admGold(me) { const s = me.save; if (!s || !me.key) return; const now = Date.now(); if (now - (me.agT || 0) < 5000) return; me.agT = now; const g = Number(s.gold) || 0; if (g >= ADM_G_LOW) return; withLock(me.key, () => changeBag(me.key, { g: ADM_G - g }, null)).catch(() => { }); }
async function changeBag(key, delta, why) {
  const save = await loadSave(key); if (!save) throw new Error('저장이 없어요');
  if (typeof delta === 'function') { const o = delta(save); delta = o[0]; why = o[1]; }   /* 저장을 보고 정하는 선물 (상금 prizeG) */
  const rev = applyInv(save, delta);
  const l = liveByKey(key); if (l) { l[1].save = save; send(l[0], { t: 'delta', d: delta, rev, why: why || null }); } // why가 없으면 조용히 반영
  queueSave(key, save);   // 2026-11-16 데이터 절약: 바로 쓰지 않고 모아서 (45초 안에 · 끊기면 바로)
  return rev;
}

const pending = new Map();   // key -> {save, timer}
function queueSave(key, save) {
  const p = pending.get(key) || {};
  p.save = save;
  if (!p.timer) p.timer = setTimeout(() => flushSave(key), SAVE_MS);
  pending.set(key, p);
}
const savedSig = new Map();   // key -> 마지막으로 DB에 쓴 내용의 지문 (같으면 안 써요)
async function flushSave(key) {
  const p = pending.get(key); if (!p) return;
  pending.delete(key); clearTimeout(p.timer);
  let sig = null; try { sig = crypto.createHash('md5').update(JSON.stringify(p.save)).digest('base64'); } catch (e) { }
  if (sig && savedSig.get(key) === sig) return;
  try { await db.save(key, p.save); if (sig) savedSig.set(key, sig); } catch (e) { console.error('저장 실패', key, e.message); }
}

wss.on('connection', (ws, req) => {
  ws.alive = true; ws.fails = 0; ws.admOk = VILLAGE === 1 || !!(req && req.headers && req.headers['x-mg-adm'] === '1');   /* 🏘️ 2번 마을부터 운영자 이름은 문(gateway)이 1번 마을 비밀번호를 확인했을 때만 */
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', async (raw) => {
    ws.alive = true;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const me = players.get(ws);

    if (m.t === 'login' && !me && !ws.busy) {
      ws.busy = true;
      try {
        const name = String(m.name || '').trim().replace(/\s+/g, ' ');
        const code = String(m.code || '').trim();
        if (name.length < 2 || name.length > 10) return send(ws, { t: 'login_fail', msg: '아이디는 2~10글자로 해 주세요.' });
        if (/:/.test(name)) return send(ws, { t: 'login_fail', msg: '아이디에 : 는 쓸 수 없어요.' });
        if (!/^\d{4,8}$/.test(code)) return send(ws, { t: 'login_fail', msg: '비밀번호는 숫자 4~8자리예요.' });
        if (players.size >= MAX_PLAYERS) return send(ws, { t: 'login_fail', msg: '마을이 꽉 찼어요. 잠시 뒤에 다시 와 주세요.' });
        if (ws.fails >= 5) return send(ws, { t: 'login_fail', msg: '잠시 뒤에 다시 시도해 주세요.' });
        const key = name.toLowerCase();
        let row = await db.get(key), isNew = false;
        if (!row) { if (!(ADMINS.has(key) && ws.admOk) && !invOk(m.inv)) { ws.fails++; return send(ws, { t: 'login_fail', msg: m.inv ? '초대 코드가 맞지 않거나 이미 쓰였어요.' : '처음 오는 이웃은 초대 코드가 필요해요 · 운영자에게 받아 주세요.', inv: 1 }); }
          await db.create(key, name, hashCode(code)); invMark(m.inv, name); row = { name, save: null }; isNew = true; }
        else if (!row.code_hash) { await db.setCode(key, hashCode(code)); }   /* 💾 백업에서 되살린 줄(code_hash 없음)은 처음 들어온 코드로 다시 정해요 */
        else if (LOGIN_LOCK.has(key) && LOGIN_LOCK.get(key).until > Date.now()) return send(ws, { t: 'login_fail', msg: '비밀번호를 여러 번 틀렸어요. 15분 뒤에 다시 시도해 주세요.' });
        else if (!checkCode(code, row.code_hash)) { ws.fails++; { const L = LOGIN_LOCK.get(key) || { n: 0, t0: Date.now(), until: 0 }; if (Date.now() - L.t0 > 15 * 60e3) { L.n = 0; L.t0 = Date.now(); } L.n++; if (L.n >= 8) { L.until = Date.now() + 15 * 60e3; L.n = 0; L.t0 = Date.now(); console.warn('🔒 코드 여러 번 틀림:', key); } LOGIN_LOCK.set(key, L); } await new Promise(r => setTimeout(r, 500)); return send(ws, { t: 'login_fail', msg: '비밀번호가 맞지 않아요.' }); }
        // 같은 닉네임이 이미 접속 중이면 예전 접속을 끊음
        for (const [ows, op] of [...players]) if (op.key === key) {
          endTrade(op, op.name + ' 님이 다른 기기로 옮겨 갔어요');
          players.delete(ows); broadcast({ t: 'leave', id: op.id });   // 바로 빼야 예전 가방을 건드리지 않아요
          send(ows, { t: 'kicked' }); ows.close();
        }
        if (pending.has(key)) { const p = pending.get(key); row.save = p.save; }
        if (row.save && row.save.mar && V && V.marEnd && V.marEnd[row.name] > (row.save.mar.d | 0)) { row.save.mar = null; delete V.marEnd[row.name]; vMark(); }   // 💔 상대가 헤어짐을 고른 경우
        let sreset = SNAP_RESET.has(key); SNAP_RESET.delete(key);   /* 💾 되돌린 저장은 화면이 들고 있던 것을 버리고 새로 받아요 */   /* 🌱 시즌 2 새 출발: 예전 시즌 저장이면 이름 · 실명 · 이웃 마을 · 치장만 남기고 처음부터 */
        if (V && (V.season | 0) >= 2) { if (row.save && (row.save.season | 0) !== V.season) { row.save = seasonReset(row.save, key); queueSave(key, row.save); sreset = true; } V.s2 = Array.isArray(V.s2) ? V.s2 : []; if (!V.s2.includes(key)) { V.s2.push(key); vMark(); }
          /* 🏷️ 테스트 개척 주민: 지명 명단(V.tsl)에 없는데 칭호가 있으면 빼요 (자동으로 받았던 것 정리) */ const tsl = Array.isArray(V.tsl) ? V.tsl : [], rs = row.save; if (rs && rs.cos && Array.isArray(rs.cos.own) && rs.cos.own.includes('t_tester') && !tsl.includes(key)) { rs.cos.own = rs.cos.own.filter(x => x !== 't_tester'); if (rs.cos.look && rs.cos.look.ti === 't_tester') rs.cos.look.ti = ''; rs.tst = 0; rs.rev = (rs.rev | 0) + 1; queueSave(key, rs); } }
        try { if (vgRet(key, row.save)) queueSave(key, row.save); } catch (e) { }
        try { ultNote(row, key); } catch (e) { console.error('ultNote', e.message); }
        try { enhNote(row, key); } catch (e) { console.error('enhNote', e.message); }   /* 💌 12-19 강화가 파는 값을 안 바꾸게 된 것 · 한 번만 */
        try { paveSync(key, row.save); } catch (e) { }   /* 🛤️ 길 내기: 예전에 연 문도 접속할 때 세어요 */   /* 💌 12-17 리치맨 님 무한 반짝 · 한 번만 */
        let admBob = [];   /* 🎣 운영자는 찌를 모두 가져요 (시험용 · 2026-12-08) */ if (ADMINS.has(key) && row.save) { const ab = Array.isArray(row.save.admb) ? row.save.admb : (row.save.admb = []), nw = [...new Set(LOOK_IDS.bob.flat())].filter(id => !ab.includes(id)); admBob = giveCos(row.save, nw); ab.push(...nw); if (nw.length) queueSave(key, row.save); }   /* 12-08 밤: 한 번씩만 (되판 찌가 다시 안 생겨요 · 새 찌만 와요 · admb 보존 목록) */
        const color = colorOf(key);
        const p = { id: nextId++, key, name: row.name, color, admin: ADMINS.has(key), x: 0, y: 0, d: 'down', m: 0, b: 0, here: false,
          save: row.save, look: cleanLook(row.save && row.save.cos && row.save.cos.look, row.save, color), tr: null, sayT: 0, emoT: 0 };
        players.set(ws, p);
        send(ws, { t: 'login_ok', vn: VILLAGE, id: p.id, name: p.name, color: p.color, save: row.save, isNew, admin: p.admin, reset: sreset ? 1 : 0, season: V ? V.season | 0 : 0, ln: V && (V.season | 0) < 4 ? launchAt() : 0, tn: V && V.tnOn ? 1 : 0, mapm: V && V.med || 0, pave: paveCounts(), pf: paveFirst(), f5: f5Open() ? 1 : 0, sst: V && Array.isArray(V.sst) ? V.sst : [], lit: V && V.lit || 0, brg: brgPub(row.save), mp: mpPub(row.save, p.key, p.admin ? 'adm' : 1) }); try { mpSeen(key); } catch (e) { } try { bhIn(p, isNew); } catch (e) { }
        if (admBob.length) setTimeout(() => send(ws, { t: 'cos_got', ids: admBob, quiet: 1 }), 3000);
        if (p.admin && V) { const d = Math.floor((Date.now() - (V.bkAt || 0)) / 864e5); if (d >= 7) setTimeout(() => send(ws, { t: 'news', text: '💾 ' + (V.bkAt ? '백업한 지 ' + d + '일 됐어요' : '아직 백업을 안 했어요') + ' · 메뉴 → 운영자 → 시험 탭 「모든 저장 내려받기」' }), 8000); }
        // 지금 있는 친구들 알려 주기 / 내가 왔다고 알리기 (외형 포함)
        for (const [ows, op] of players) if (ows !== ws) send(ws, { t: 'join', id: op.id, name: op.name, color: op.color, x: op.x, y: op.y, d: op.d, here: op.here, look: op.look });
        broadcast({ t: 'join', id: p.id, name: p.name, color: p.color, look: p.look }, ws);
        send(ws, { t: 'ice', list: icePub().filter(e => e.n !== p.name) }); try { iceBack(ws, p); } catch (e) { } iceOff(p); { const hb = V && V.hb && V.hb[p.name]; if (hb && hb.u > Date.now()) setTimeout(() => send(ws, { t: 'hb_mine', e: hb, old: 1 }), 1500); } send(ws, { t: 'idds', o: iddPub() });   // ❄️ 나간 자리 얼음
        send(ws, { t: 'trc', list: trcPub() });   // 🎣 낚시 자리의 흔적
        try { if (V && Date.now() < nyAt() + 6 * 3600e3) send(ws, nyPub(p.save)); } catch (e) { }
        try { if (V) send(ws, potPub(p.save)); } catch (e) { }
        try { if (V) { send(ws, cbPub(p.save, p.name)); const tk = String(p.name).toLowerCase(); if (V.cbT && V.cbT[tk]) { delete V.cbT[tk]; vMark(); if (!ownsCos(p.save, 't_cb')) { giveCos(p.save, ['t_cb']); queueSave(key, p.save); } } } } catch (e) { }   /* 🌸 봄 벚꽃길 */
        try { if (V) { send(ws, mfPub(p.name)); const tk = String(p.name).toLowerCase(); if (V.mfT && V.mfT[tk]) { delete V.mfT[tk]; vMark(); if (!ownsCos(p.save, 't_mf')) { giveCos(p.save, ['t_mf']); queueSave(key, p.save); } } } } catch (e) { }   /* 🐟 이달의 큰 물고기 */
        try { if (V && snmOn()) { send(ws, snmPub(p.save)); const tk = String(p.name).toLowerCase(); if (V.snmT && V.snmT[tk]) { delete V.snmT[tk]; vMark(); if (!ownsCos(p.save, 't_snm')) { giveCos(p.save, ['t_snm']); queueSave(key, p.save); } } } } catch (e) { }   /* ⛄ 마을 큰 눈사람 */   /* 🍲 마을 큰 솥 */   /* 🎆 12-25 새해 불꽃 */
        if (p.save && p.save.cpx) { p.save.cpx.on = Date.now(); send(ws, cpxPub(p.save)); }
        try { mvpGift(ws, p, 'day'); } catch (e) { }
        try { const e0 = p.save && p.save.enh; if (e0 && (e0.lv | 0) >= 30 && V && !V.e30) setTimeout(() => enhFirst(p, 29, 30), 3000); } catch (e) { }   /* 이미 +30인 사람이 있으면 문 열기 */
        try { topCGive(ws, p); } catch (e) { }
        if (false) try { const s0 = p.save; if (s0 && (s0.arkd | 0) > 0) { s0.cmp = Array.isArray(s0.cmp) ? s0.cmp : []; if (!s0.cmp.includes('ark_ref')) { s0.cmp.push('ark_ref'); const g = (s0.arkd | 0) * ARK_REF; const got = giveCos(s0, ['t_ark']); queueSave(p.key, s0); setTimeout(() => { changeBag(p.key, { g }, '⛵ 물결호에 실었던 재료 ' + (s0.arkd | 0).toLocaleString() + '개를 골드로 돌려드려요 · ' + g.toLocaleString() + ' 골드').catch(() => { }); if (got.length) send(ws, { t: 'cos_got', ids: got }); }, 6000); } } } catch (e) { }
        { const C = null && COMP[p.name], s0 = p.save; if (C && s0) { s0.cmp = Array.isArray(s0.cmp) ? s0.cmp : []; if (!s0.cmp.includes(C[0])) { s0.cmp.push(C[0]); queueSave(p.key, s0);
          setTimeout(() => { enhPack(p.key, C[1], C[3]); changeBag(p.key, { g: C[2] }, C[3] + ' · 골드 ' + C[2].toLocaleString()).catch(() => { }); }, 4000); } } }
        if (V && V.plq) send(ws, { t: 'plq', l: Object.values(V.plq) }); send(ws, e30Pub()); send(ws, cusPub()); send(ws, vgPub()); { const h = hideOf(p.name); if (h.length) send(ws, { t: 'hide', n: h }); } if (V && V.skyc && V.skyc.length) send(ws, { t: 'skyc', l: V.skyc });
        { const s0 = p.save; if (s0 && s0.lo && Date.now() - s0.lo > 7 * 864e5 && !p.admin) { const n = Math.max(3, Math.min(40, rosterCache.size - 1)); send(ws, { t: 'wb', n, d: Math.floor((Date.now() - s0.lo) / 864e5) }); broadcast({ t: 'news', text: '🌸 ' + p.name + ' 님이 오랜만에 마을에 돌아왔어요!' }, ws); } }
        send(ws, flagsMsg()); flagPay(ws, p); try { supBox(ws, p); } catch (e) { } send(ws, goPub()); if (V && V.shcl && V.shcl.length) send(ws, { t: 'shch', l: V.shcl, f: V.shcf || {} }); for (let i = 0; i < SW_N; i++) if (SW[i].s[0] || SW[i].s[1] || SW[i].A0) send(ws, swPub(i));   /* 🎉 그랜드 오픈 */   /* 🚩 낚시터 깃발 */
        if (p.save) curMigrate(p.save);
        if (p.save) { const e = enhOf(p.save), out = []; enhDaily(e, out); enhSession(e, out); { const l0 = e.lv | 0; e.star = e.star | 0; while (e.lv < ENH.MAX && e.star >= ENH.S[e.lv]) { e.star -= ENH.S[e.lv]; e.lv++; } e.max = Math.max(e.max | 0, e.lv); if (e.lv > l0) out.push('🎉 강화 3.0! 모아 둔 별로 +' + l0 + ' → +' + e.lv); } rankSet(key, p.name, e, p.look); sendEnh(ws, p, { note: out }); if (out.length) queueSave(key, p.save); }
        send(ws, { t: 'champ', c: champPub() });
        rosterSet(key, p.name, p.save); rosterSend(true);
        if (p.save) withLock(key, async () => { stampMigrate(ws, p.save); queueSave(key, p.save); await welcomeBack(ws, p); cmpOffer(ws, p.save); { const k0 = kingPub(); if (k0 && k0.name === p.name && V && Date.now() - (V.kgA || 0) > 10 * 60e3) { V.kgA = Date.now(); setTimeout(() => broadcast({ t: 'news', text: '👑 손맛 왕 ' + p.name + ' 님이 마을에 왔어요! (손맛 ' + k0.n + '종)' }), 1500); } } }).catch(e => console.error('welcome', e.message));
        send(ws, { t: 'pt', p: ptPub(), today: ptToday(p.save) }); if (p.save) send(ws, { t: 'vday', b: vdayOf(p.save).b });
        { const dl = duoList(); if (dl.length) send(ws, { t: 'duos', p: dl }); } if (Object.keys(FIRES).length) send(ws, firePub()); if (GTH.end > Date.now()) send(ws, gathPub()); send(ws, kwPub()); if (p.save && xcOn()) send(ws, xcPub(p.save, p.key)); send(ws, { t: 'ev', list: evList() }); send(ws, vPub()); send(ws, { t: 'traps', list: trapPub() }); send(ws, dkPub()); if (V && V.snowmen) send(ws, { t: 'snowmen', list: Object.values(V.snowmen) }); if (V && Array.isArray(V.lan)) send(ws, { t: 'lans', list: V.lan.filter(l => Date.now() - l.at < 864e5) }); if (p.save) send(ws, { t: 'med', med: medPub(p.save), wkc: p.save.wkc || null, medw: p.save.medw || null }); togCheck();
        if (p.save && Array.isArray(p.save.auh) && p.save.auh.length) withLock(key, () => holdRefund(key)).catch(e => console.error('hold', e.message));
        console.log('접속', p.name, '현재', players.size, '명');
      } catch (e) {
        console.error('로그인 오류', e.message);
        send(ws, { t: 'login_fail', msg: '서버 저장소에 연결하지 못했어요. 잠시 뒤에 다시 시도해 주세요.' });
      } finally { ws.busy = false; }
      return;
    }
    if (!me) return;
    if (me.admin) admGold(me);   /* 🛠️ 12-25 운영자는 골드가 늘 넉넉해요 (사고 · 뽑고 · 열기 모두) */
    if (m.t === 'pos') {
      const x = Number(m.x), y = Number(m.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      me.x = Math.round(x); me.y = Math.round(y);
      me.d = ['up', 'down', 'left', 'right'].includes(m.d) ? m.d : 'down';
      me.m = (m.m | 0) & 31; me.here = true; me.dirty = true;   // 1 걷는 중 · +2 꽃배 위 (2026-11-16) · +4 구름 위 나라 (2026-11-17)   ⚠️ 11-16에 이 두 줄이 주석에 묻혀서 친구 위치가 안 갔어요 (서로 안 보이던 원인)
      me.b = Number.isInteger(m.b) && m.b >= 0 && m.b < 100000 ? m.b : 0; me.f = (m.f | 0) >= 0 && (m.f | 0) <= 4 ? m.f | 0 : 0;   // 낚시 단계 (친구 화면에 입질 · 줄다리기 · 낚아채기) // 낚시 중인 찌 위치 (친구 화면에 낚싯대 · 찌 스킨)
    } else if (m.t === 'save' && m.data && typeof m.data === 'object') {
      if (V && (V.season | 0) >= 2 && me.save && (me.save.season | 0) !== V.season) return;   /* 🎉 오픈 전에 접속한 화면의 옛 저장은 받지 않아요 (다시 접속하면 새로 시작) */
      withLock(me.key, () => {
        const now = Date.now(), tc = me.trapCred && now - me.trapCred.t < 120000 ? me.trapCred.n : 0, err = checkSave(me.save, m.data, now - (lastSaveAt.get(me.key) || 0), tc, cuTop(me.key, 'sd') ? 1 : 2, me.admin, me.key);   /* 🪤 통발로 한 번에 많이 걷은 만큼은 봐줘요 (2026-11-18 고침) */
        if (err === 'stale') return;                    // 교환 전 옛 가방: 무시 (곧 새 가방이 다시 와요)
        if (!err) try { susCheck(me, me.save, m.data, now - (lastSaveAt.get(me.key) || 0)); } catch (e) { }
        if (err) {
          console.warn('저장 거절', me.name, err);
          if (me.save) return send(ws, { t: 'sync', save: me.save, msg: '가방을 서버 기록에 맞췄어요 (' + err + ')' });
          return;
        }
        if (me.save && !me.admin && (me.rtc || Date.now() > RT_ENF)) {   /* 🎫 영웅 이상 · 신화는 받은 입질 표만큼만 */
          const need = rtNeed(me.save, m.data);
          if (need.h || need.l || need.m) {
            const left = rtUse(me.save.rtk || {}, need);
            if (!left) { console.warn('입질 표 없음', me.name, need, me.save.rtk); return send(ws, { t: 'sync', save: me.save, msg: me.rtc ? '가방을 서버 기록에 맞췄어요 (서버가 정하지 않은 귀한 물고기가 있어요)' : '새 버전이 나왔어요 · 화면을 새로고침해 주세요 (예전 화면에서 낚은 귀한 물고기는 서버에 남지 않아요)' }); }
            me.save.rtk = left;
          }
        }
        // 강화 기록은 서버 것만 믿어요. 새로 잡은 물고기만큼 낚시 점수
        const oldDex = (me.save && me.save.dex) || {}, newDex = m.data.dex || {}, first = !me.save;
        const ce = m.data.enh;   // 화면이 들고 있던 값 (믿지 않음)
        m.data.enh = me.save ? me.save.enh : enhDefault();
        m.data.pop = me.save && me.save.pop ? me.save.pop : { n: 0, up: 0, dn: 0 };   // 인기도도 서버 것만 믿어요
        m.data.popGv = me.save && me.save.popGv ? me.save.popGv : {};
        m.data.petrw = me.save && me.save.petrw ? me.save.petrw : null;   // 동물 친구 보상 받은 기록도 서버 것만
        m.data.cs = me.save && Array.isArray(me.save.cs) ? me.save.cs : [];   // 위탁 판매에 맡긴 물고기는 서버가 들고 있어요
        m.data.boat = me.save && me.save.boat ? me.save.boat : 0;
        m.data.arkd = me.save ? me.save.arkd | 0 : 0;   // 물결호에 실은 수 (방주 칭호)   // 물결호를 만든 기록도 서버 것만
        m.data.don = me.save && me.save.don && typeof me.save.don === 'object' ? me.save.don : {};   // 마을 기부함에 넣은 것
        m.data.zrw = me.save && Array.isArray(me.save.zrw) ? me.save.zrw : [];   // 낚시터 정복 보상 받은 기록
        m.data.ptd = me.save && me.save.ptd ? me.save.ptd : null;   // 오늘 배낚시 나간 횟수
        m.data.gift = me.save && me.save.gift ? me.save.gift : null;   // 오늘 장소별 첫 낚시 선물 받은 기록
        m.data.szrw = me.save && Array.isArray(me.save.szrw) ? me.save.szrw : [];   // 손맛 정복 보상 받은 기록
        m.data.req = me.save && Array.isArray(me.save.req) ? me.save.req : [];   // 내가 올린 의뢰 (의뢰비는 서버가 맡아 둬요)
        m.data.nrq = me.save && me.save.nrq ? me.save.nrq : null;   // 오늘 해결한 마을 의뢰
        m.data.jtd = me.save && me.save.jtd ? me.save.jtd : '';   // 오늘의 일 강화권 받은 날
        m.data.blessd = me.save && me.save.blessd ? me.save.blessd : '';   // 명장 축복 한 날
        m.data.shd = me.save && me.save.shd ? me.save.shd : null;   // 오늘 모은 안개 조각 수 (서버가 세요)
        m.data.evd = me.save && me.save.evd ? me.save.evd : '';   // 행사를 연 날
        m.data.evn = me.save ? me.save.evn | 0 : 0;   // 행사를 연 횟수
        m.data.auh = me.save && Array.isArray(me.save.auh) ? me.save.auh : [];   // 반짝 장터에 맡긴 골드
        m.data.help = me.save && me.save.help ? me.save.help : null;   // 덕분에 받은 횟수
        m.data.eb = me.save && me.save.eb ? me.save.eb : null;   // 은비랜드 칩 (서버만)
        m.data.trust = 0;   // 신뢰는 도토리로 합쳤어요
        for (const k of ['diyd', 'vrt', 'urt', 'cbd', 'bthl', 'snmd', 'potd', 'pote', 'nys', 'nyd', 'sto', 'xc', 'xcd', 'xgr', 'xtd', 'xto', 'mgd', 'swb', 'swr', 'dvt', 'kp', 'bkl', 'bkr', 'cpr2', 'cpv', 'rdur', 'rdb', 'rdc', 'admb', 'rtk', 'wfx', 'wsd', 'ez', 'tst', 'fortd', 'farm', 'npcd', 'mar', 'rpg', 'wfc', 'hunt', 'acm', 'vday', 'blessT', 'med', 'evtk', 'wkc', 'medw', 'shiny', 'aq', 'aql', 'aqlg', 'lsd', 'mnt', 'ride', 'sdtk', 'shtk', 'shb', 'stv', 'skc', 'aqx', 'aqd', 'aqon', 'cup', 'home', 'hml', 'hmlg', 'isl', 'isll', 'islg', 'islw', 'isf', 'hbd', 'cmp1112', 'dropx', 'huntx', 'fort', 'wh', 'esc', 'hexd', 'taxD', 'taxN', 'al', 'cel', 'celd', 'celc', 'cprw', 'clv', 'gin', 'gpre', 'wsp', 'shc', 'shcx', 'fall', 'spc', 'lo', 'cpx', 'cpxd', 'cpst', 'cmp', 'cst', 'trs', 'dg', 'sfsk', 'rn', 'vg', 'vgt', 'vgb', 'vgw', 'tsd', 'tsp', 'brp', 'brd', 'shdx', 'shdv', 'mpm', 'mpd', 'mpb', 'gpa', 'snf', 'cbd', 'bdg']) m.data[k] = me.save && me.save[k] ? me.save[k] : null;   // 도토리 · 행사 강화권 · 주간 보상 받은 기록
        if (V && (V.season | 0) >= 2) { m.data.season = V.season; m.data.s1 = me.save && me.save.s1 || null; }   /* 🌱 시즌 2 도장 */
        for (const k of ['skyd', 'skyn']) if (me.save && me.save[k] != null) m.data[k] = me.save[k];   /* ☁️ 하늘 도감은 서버가 적어요 (서버에 아직 없으면 화면 것을 받아요) */
        if (!m.data.lsd) m.data.lsd = kstDay();
        if (!me.save) m.data.stv = 1;   // 새 친구는 도장 정산이 필요 없어요   // 처음 저장한 날부터 '돌아온 친구 선물' 계산
        const oldSd = (me.save && me.save.sdex) || {}, shxUsed = baitUsed(me.save, m.data, 'b_shx'), luxUsed = baitUsed(me.save, m.data, 'b_lux');
        { let tn = 0; const nsd0 = (m.data && m.data.sdex) || {}; for (const k in nsd0) tn += Math.max(0, (nsd0[k] | 0) - (oldSd[k] | 0)); const an = Math.max(0, ((m.data && m.data.rcx) | 0) - ((me.save && me.save.rcx) | 0)); me.arx = tn ? Math.min(1, an / tn) : 0; }
        { const q = me.bq || (me.bq = {}); for (const k of ['b_scr', 'b_gear']) q[k] = Math.min(500, (q[k] | 0) + baitUsed(me.save, m.data, k)); }   // 주문서 · 장비 미끼: 쓴 만큼 다음 낚시 딸림에 적용
        const sFixed = checkSdex(me.save, m.data, oldDex, newDex, me);   // 손맛 도감은 실제로 낚은 만큼만
        m.data.cosg = me.save && Array.isArray(me.save.cosg) ? me.save.cosg : [];   // 서버가 준 옷: 화면 저장에서 빠져도 다시 넣어요
        if (m.data.cosg.length) { const c = m.data.cos && typeof m.data.cos === 'object' ? m.data.cos : (m.data.cos = {}); c.own = Array.isArray(c.own) ? c.own : []; for (const id of m.data.cosg) if (!c.own.includes(id)) c.own.push(id); }
        const e = enhOf(m.data), out = [];
        enhDaily(e, out);
        if (!first) { let pts = 0, cnt = 0; const nsdP = m.data.sdex || {}; for (const k in newDex) { const dn = (newDex[k].n | 0) - (oldDex[k] ? oldDex[k].n | 0 : 0); if (dn > 0) cnt += dn; } for (const k in nsdP) { const dn = (nsdP[k] | 0) - (oldSd[k] | 0); if (dn > 0) pts += dn * ENH.PTS[Math.min(4, fishRar(+k) | 0)]; } if (pts) enhAddPoints(e, pts, out); if (cnt) wkAdd('fish', cnt); handBonus(ws, me, m.data, oldSd, e); honCheck(ws, me, m.data); }   // 강화 포인트 · 손맛 보너스는 직접 낚은 것만 (자동 낚시는 손맛 도감에 안 올라가요)
        { const w = wkId(), ns = m.data.sdex || {}; let nn = 0; if (!first) for (const k in ns) if ((ns[k] | 0) > 0 && !((oldSd[k] | 0) > 0)) nn++; const W0 = m.data.wsd && m.data.wsd.w === w ? m.data.wsd : { w, n: 0 }; W0.n = (W0.n | 0) + nn; m.data.wsd = W0; }   /* 👑 2026-12-02: 이번 주 손으로 처음 만난 종 (이번 주 손맛 왕) */
        foldItems(m.data); me.save = m.data; try { paveSync(me.key, m.data); } catch (e) { } lastSaveAt.set(me.key, now); if (tc) me.trapCred = null; rosterSet(me.key, me.name, m.data); shipSnap(me, m.data);
        if (first) togCheck();
        if (sFixed) send(ws, { t: 'sdex', sdex: m.data.sdex });   // 손맛 도감을 서버 기록에 맞춰요
        if (!first) { mythCheck(me, m.data, oldSd); luxFish(ws, me, m.data, oldSd, luxUsed); dayStar(me, m.data, oldSd); mentorCheck(me, m.data, oldSd); starCatch(ws, m.data, oldSd); stampCheck(ws, m.data, oldSd); recCheck(ws, me, oldDex, m.data, oldSd); }
        if (!first) {   // 섬 물고기를 직접 낚았으면 안개 조각
          const sh = shardRoll(m.data, oldSd);
          if (sh) { const rev = applyInv(m.data, { 'i:shard': sh }); send(ws, { t: 'delta', d: { 'i:shard': sh }, rev, shd: m.data.shd, why: '🔹 섬 물고기를 직접 낚았어요 (이번 주 ' + m.data.shd.n + '/' + shardDay() + ')' }); }
        }
        if (!first) {   // 장소마다 오늘 첫 낚시 선물
          const g = giftOf(m.data), places = [];
          for (const k in newDex) { const dn = (newDex[k].n | 0) - (oldDex[k] ? oldDex[k].n | 0 : 0), z = placeOf(+k); if (dn > 0 && GIFT_PLACES.includes(z) && !g.z.includes(z) && !places.includes(z) && g.z.length + places.length < GIFT_DAY) places.push(z); }
          if (places.length) {
            const delta = {}, cos = [], gout = [];
            for (const z of places) { g.z.push(z); giftRoll(m.data, e, delta, cos, gout, z); }
            const got = giveCos(m.data, cos), rev = Object.keys(delta).length ? applyInv(m.data, delta) : (m.data.rev | 0);
            send(ws, { t: 'gift', places, d: delta, rev, enh: e, cos: got, note: gout, gift: g });
          }
        }
        queueSave(me.key, m.data);
        if (out.length || first || !ce || ce.tk !== e.tk || ce.lv !== e.lv || ce.max !== e.max) sendEnh(ws, me, { note: out });
      });
    } else onMsg(ws, me, m);
  });
  ws.on('close', () => {
    const p = players.get(ws); if (!p) return;
    try { iceSet(p); } catch (e) { }
    try { bhOut(p); } catch (e) { }
    if (p.save && !p.admin) { p.save.lo = Date.now(); queueSave(p.key, p.save); }
    if (p.save && p.save.cpx && p.save.cpx.on) { const x = p.save.cpx; x.got = (x.got | 0) + Math.max(0, Date.now() - x.on); x.on = 0; queueSave(p.key, p.save); }   /* 🎒 펫 탐험: 끄면 멈춰요 */   /* 🌸 오래 떠났다 돌아오면 (숨김) */
    endTrade(p, p.name + ' 님이 마을을 떠났어요');
    try { cfLeave(p); } catch (e) { } p.hf = null;
    try { swLeave(p); } catch (e) { } try { duoEnd(p); } catch (e) { }
    players.delete(ws);
    if (LOUNGE.delete(p.key)) broadcast({ t: 'lounge', list: [...LOUNGE.values()] });
    // 배낚시 중에 껐다 켜도 배에서 내리지 않아요 (다시 들어오면 갑판으로). 출항 전 대기 중이면 내려요
    if (party && party.members.includes(p.key)) { if (party.state === 'sea') ptSoon(); else ptRemove(p.key); }
    togCheck();
    flushSave(p.key);
    broadcast({ t: 'leave', id: p.id }); rosterSoon();
    console.log('나감', p.name, '현재', players.size, '명');
  });
});

/* ---------- ❄️ 나간 자리 얼음 (2026-11-17): 접속을 끊은 자리에 그 모습 그대로 얼음 동상 · 3일 동안 서서히 녹아요
   마을 기록(V.ice)에 남겨서 서버가 자다 깨도 그대로 · 들어올 때 한 번만 보내요 (5명 · 아주 작아요) ---------- */
const ICE_MS = 3 * 864e5;
function icePub() { if (!V || !V.ice) return []; const now = Date.now(), out = []; for (const k in V.ice) { const e = V.ice[k]; if (!e || now - e.t > ICE_MS) { delete V.ice[k]; vMark(); continue; } out.push(e); } return out; }
function iceSet(p) { if (!V || !p.here || !(p.x > 0 && p.y > 0) || (p.m & 4) || p.y >= 100 * 16) return;   // 구름 위 · 먼바다는 빼요 (마지막 마을 자리가 남아 있어요)
  V.ice = V.ice || {}; const e = { n: p.name, x: p.x, y: p.y, d: p.d, b: p.b | 0, lk: p.look, t: Date.now() }; V.ice[p.key] = e; vMark(); broadcast({ t: 'ice_add', e }); }
/* ✏️ 12-23 조돌맹 「얼음 동상에 낙서 · 글도 · 돌아와도 떠나 있던 만큼 남게」: 도장 ICE_ST개 중 하나 + 한 줄(20자) · 한 동상에 한 사람 하나 · 8개까지
   돌아오면 V.idd[이름] = {l, u = 지금 + 떠나 있던 시간(최대 7일)} → 그동안 그 사람 발밑에 따라다녀요 · 주인은 지울 수 있어요 */
const ICE_ST = 12, IDD_MAX = 7 * 864e5;
function iddPub() { if (!V || !V.idd) return {}; const now = Date.now(), o = {}; for (const n in V.idd) { const e = V.idd[n]; if (!e || !(e.u > now) || !Array.isArray(e.l) || !e.l.length) { delete V.idd[n]; vMark(); continue; } o[n] = e; } return o; }
function iceDoodle(ws, me, m) { if (!V || !V.ice || !me.here) return; const now = Date.now(); if (now - (me.iddT || 0) < 2500) return; me.iddT = now;
  let k0 = null, e = null; for (const k in V.ice) if (V.ice[k] && V.ice[k].n === String(m.n || '')) { k0 = k; e = V.ice[k]; }
  if (!e || k0 === me.key) return; if (Math.hypot((me.x || 0) - e.x, (me.y || 0) - e.y) > 64) return send(ws, { t: 'news', text: '조금 더 가까이 가요' });
  const st = Math.max(0, Math.min(ICE_ST - 1, m.s | 0)), w = cleanText(m.w || '', 20); const L = Array.isArray(e.dd) ? e.dd.filter(d => d[0] !== me.name) : []; if (L.length >= 8) return send(ws, { t: 'news', text: '이 동상엔 자리가 꽉 찼어요' });
  L.push([me.name, st, w]); e.dd = L; vMark(); broadcast({ t: 'ice_dd', n: e.n, dd: L }); }
function iceBack(ws, p) { if (!V || !V.ice) return; const e = V.ice[p.key]; if (!e) return; const now = Date.now(), away = Math.min(IDD_MAX, now - (e.t || now));
  if (Array.isArray(e.dd) && e.dd.length) { V.idd = V.idd || {}; V.idd[p.name] = { l: e.dd.slice(0, 8), u: now + Math.max(30 * 60e3, away) }; vMark(); broadcast({ t: 'idd', n: p.name, e: V.idd[p.name] }); send(ws, { t: 'idd_mine', e: V.idd[p.name] }); }
  /* 🤝 12-23 자리 맡아 주기: 맡아 준 사람 하나마다 온기 30분 (최대 5) · 뒤따라오는 사람은 두 배 */
  if (Array.isArray(e.hd) && e.hd.length) { const l = e.hd.slice(0, 5), bh = bkBehind(p.key) > 0; V.hb = V.hb || {}; V.hb[p.name] = { l, n: l.length, u: now + l.length * HB_MS * (bh ? 2 : 1), bh: bh ? 1 : 0 }; vMark(); send(ws, { t: 'hb_mine', e: V.hb[p.name] }); } }
const HB_MS = 30 * 60e3;
/* 🎟️ 12-23 조돌맹 「구름 이야기를 밀어도 득이 없어」: 나그네의 구름 길 한 땅마다 탈것 뽑기권 (한 번씩 · 이미 연 땅은 나그네에게 말을 걸면) */
function alSgTk(ws, s, a) { const sg = Math.min(4, a.sg | 0), got = a.sgt | 0; if (sg <= got) return false; let t = 0; const nm = []; for (let i = got + 1; i <= sg; i++) { t += AL_SG_TK[i] || 0; nm.push(AL_SG_NM[i]); } a.sgt = sg; if (t > 0) { const key = (players.get(ws) || {}).key; for (let i = got + 1; i <= sg; i++) if (key) setTimeout(() => tdGift(key, [0, 1, 2, 2, 3][i], '☁️ 나그네의 구름 길 · ' + AL_SG_NM[i]), 400 * i); } return true; }   /* 12-25 뽑기권 대신 물결 보물 */
const AL_SG_TK = [0, 100, 200, 300, 600], AL_SG_NM = ['', '크리스탈 골짜기', '얼음 성', '별바다', '마지막 조각'];
function iceHold(ws, me, m) { if (!V || !V.ice || !me.here) return; const now = Date.now(); if (now - (me.ihT || 0) < 2500) return; me.ihT = now;
  let k0 = null, e = null; for (const k in V.ice) if (V.ice[k] && V.ice[k].n === String(m.n || '')) { k0 = k; e = V.ice[k]; }
  if (!e || k0 === me.key) return; if (Math.hypot((me.x || 0) - e.x, (me.y || 0) - e.y) > 64) return send(ws, { t: 'news', text: '조금 더 가까이 가요' });
  const L = Array.isArray(e.hd) ? e.hd : (e.hd = []); if (L.includes(me.name)) return send(ws, { t: 'news', text: '벌써 자리를 맡아 줬어요' }); if (L.length >= 8) return;
  L.push(me.name); vMark(); broadcast({ t: 'ice_hd', n: e.n, hd: L }); }
function iceOff(p) { if (V && V.ice && V.ice[p.key]) { delete V.ice[p.key]; vMark(); broadcast({ t: 'ice_off', n: p.name }); } }

/* ---------- 🎣 낚시 자리의 흔적 (2026-11-17): 한자리에서 오래 낚으면 의자 · 미끼통이 남고, 큰 걸 낚은 자리엔 물고기 팻말 · 하루 동안
   한 사람에 의자 하나 · 팻말 하나 (가장 최근) · V.trc에 저장 · 바뀔 때만 작은 메시지 ---------- */
const TRC_MS = 864e5, TRC_SIT = 5, TRC_PZ = 2, TRC_ALL = 12;   // 같은 자리(3칸 안)에서 5마리부터 의자
function trcPub() { if (!V || !V.trc) return []; const now = Date.now(), out = []; for (const k in V.trc) { const e = V.trc[k]; if (!e || now - e.t > TRC_MS) { delete V.trc[k]; vMark(); continue; } if (!e.id) e.id = k; out.push(e); } return out; }
function trcPut(key, e) { V.trc = V.trc || {}; e.id = key; V.trc[key] = e; vMark(); broadcast({ t: 'trc_add', e }); }
/* 🪧 같은 자리에서 손으로 1,000마리 → 그 자리에 내 이름 팻말이 영원히 (숨김 · 3칸 묶음) */
const SPOT_N = 1000;
function spotCatch(me) { const s = me.save; if (!s || !V || !me.here || (me.m & 4) || !(me.x > 0) || me.y >= 100 * 16) return; const k = Math.round(me.x / 48) + ',' + Math.round(me.y / 48);
  const C = s.spc = s.spc && typeof s.spc === 'object' ? s.spc : {}; C[k] = (C[k] | 0) + 1; const ks = Object.keys(C); if (ks.length > 60) { ks.sort((a, b) => C[a] - C[b]); for (const q of ks.slice(0, ks.length - 60)) delete C[q]; }
  if (C[k] === SPOT_N) { V.plq = V.plq || {}; const id = me.key + ':' + k; if (!V.plq[id]) { const e = { n: me.name, x: Math.round(me.x), y: Math.round(me.y), d: me.d, t: Date.now() }; V.plq[id] = e; vMark(); broadcast({ t: 'plq', a: e }); } } }
/* 🪑 12-25 의자 한마디 ('trc_note' {n 의자 주인, w 한 줄}): 주인은 의자에 한 줄 · 이웃은 곁(4칸)에서 「다녀감」 한 줄 (20자) · 하루 지나면 의자와 같이 사라져요 */
function trcNote(ws, me, m) { if (!V || !V.trc) return; const now = Date.now(); if (now - (me.tnT || 0) < 2500) return; me.tnT = now;
  const w = String(m.w || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20); let e = null; for (const k in V.trc) { const q = V.trc[k]; if (q && q.k === 's' && q.n === m.n && now - q.t < TRC_MS) { e = q; break; } } if (!e) return;
  if (Math.hypot(e.x - me.x, e.y - me.y) > 16 * 4.5) return send(ws, { t: 'race_no', w: '의자 곁에서 남겨요' });
  if (e.n === me.name) e.w = w; else { e.v = Array.isArray(e.v) ? e.v : []; const i = e.v.findIndex(q => q[0] === me.name); if (i >= 0) e.v[i] = [me.name, w, now]; else { if (e.v.length >= 8) e.v.shift(); e.v.push([me.name, w, now]); } }
  vMark(); broadcast({ t: 'trc_add', e }); }
function trcCatch(me, f, c, sh) { if (!V || !me.here || (me.m & 4) || !(me.x > 0) || me.y >= 100 * 16) return; const now = Date.now();
  const sp = me.spot; if (!sp || Math.hypot(me.x - sp.x, me.y - sp.y) > 48) me.spot = { x: me.x, y: me.y, d: me.d, n: 0, t0: now }; const S2 = me.spot; S2.n++; S2.x = me.x; S2.y = me.y; S2.d = me.d;
  if (S2.n >= TRC_SIT && (S2.n === TRC_SIT || S2.n % 5 === 0)) {   /* 🪑 12-25 밤: 의자는 여러 개 · 같은 물가(낚시터)에 TRC_PZ 2개까지 · 모두 TRC_ALL 12개 · 넘으면 가장 오래된 것부터 사라져요 */
    V.trc = V.trc || {}; const z = (() => { try { return placeOf(f) | 0; } catch (e) { return 0; } })(), mine = [];
    for (const k in V.trc) { const q = V.trc[k]; if (q && q.k === 's' && q.n === me.name && now - q.t < TRC_MS) mine.push([k, q]); }
    let hit = mine.find(([, q]) => Math.hypot(q.x - S2.x, q.y - S2.y) < 48), key = hit && hit[0];
    if (!key) { const sameZ = mine.filter(([, q]) => (q.z | 0) === z).sort((a, b) => a[1].t - b[1].t), drop = [];
      if (sameZ.length >= TRC_PZ) drop.push(sameZ[0]); else if (mine.length >= TRC_ALL) drop.push(mine.slice().sort((a, b) => a[1].t - b[1].t)[0]);
      for (const [k] of drop) { delete V.trc[k]; broadcast({ t: 'trc_del', id: k }); }
      key = me.key + ':s:' + z + ':' + now.toString(36); }
    const o0 = hit && hit[1];
    trcPut(key, Object.assign({ id: key, k: 's', z, n: me.name, x: S2.x, y: S2.y, d: S2.d, c: S2.n, m: Math.round((now - S2.t0) / 60000), t: now, sk: trsKey(trsOf(me.save)) }, o0 ? { w: o0.w || '', v: o0.v || [] } : {})); }
  /* 🪑 12-25 의자 한마디: 이웃의 의자 곁(3칸)에서 손으로 낚으면 「다녀감」 · 한 의자에 8명까지 · 한 사람 한 번 */
  if (V.trc) for (const k in V.trc) { const e = V.trc[k]; if (!e || e.k !== 's' || e.n === me.name || now - e.t > TRC_MS || Math.hypot(e.x - me.x, e.y - me.y) > 48) continue; e.v = Array.isArray(e.v) ? e.v : []; if (e.v.some(q => q[0] === me.name) || e.v.length >= 8) continue; e.v.push([me.name, '', now]); vMark(); broadcast({ t: 'trc_add', e }); }
  const r = fishRar(f); if (sh || r >= 3 || c === 'giant') { const old = V.trc && V.trc[me.key + ':b']; const sc = (sh ? 10 : 0) + r + (c === 'giant' ? 1 : 0);
    if (!old || now - old.t > 3 * 3600e3 || sc >= (old.sc | 0)) trcPut(me.key + ':b', { k: 'b', n: me.name, x: me.x, y: me.y, f, sh: sh ? 1 : 0, sc, t: now, sk: trsKey(trsOf(me.save)) }); } }

/* ---------- 🚩 낚시터 깃발 (2026-11-17): 이번 주 그 낚시터에서 손으로 가장 많이 낚은 사람의 깃발 · 월요일 0시에 새로
   지난주 깃발마다 강화권 3장 · 골드 500만 (다음 접속 때) · 주인이 바뀔 때만 작은 메시지 ---------- */
const CP_NEED_S = L => Math.round(10 + .12 * L * L), CP_CUM_S = [0, 0]; for (let L = 1; L < 99; L++) CP_CUM_S[L + 1] = CP_CUM_S[L] + CP_NEED_S(L);
const cpLvS = xp => { let L = 1; while (L < 99 && xp >= CP_CUM_S[L + 1]) L++; return L; };
/* 🎒 펫 탐험 (2026-11-18 · 숨김 · index.html CPX와 같아요): 켜 둔 동안만 시간이 가요 · 접속 시간은 서버가 세요 (메시지는 시작 · 받기 · 접속 때만) */
const CPX = { a: { n: '마을 한 바퀴', m: 30, lv: 1, g: [5e5, 1.5e6], tk: [.25, 1] }, b: { n: '숲속 산책', m: 60, lv: 10, g: [1.5e6, 4e6], tk: [.6, 1] }, c: { n: '먼 바닷가', m: 180, lv: 35, g: [6e6, 1.5e7], tk: [1, 2], es: .3 }, d: { n: '긴 여행', m: 360, lv: 70, g: [1.5e7, 4e7], tk: [1, 3], es: .6 } }, CPX_TK_DAY = 8;
const cpxEl = (x, now) => (x.got | 0) + (x.on ? Math.max(0, now - x.on) : 0);
const cpxPub = s => { const x = s && s.cpx; return { t: 'cpx', x: x ? { c: x.c, need: x.need, el: cpxEl(x, Date.now()) } : null }; };
/* 🎁 물결마을의 선물 (2026-11-18 · 조돌맹): 종합 1~4등 · 1주일 넘게 안 온 사람 빼고 모두에게 크게 (순위 이야기는 화면에 안 해요)
   종합 = 손맛 · 반짝 · 월척 · 전투력 순위를 더한 값이 작은 4명 · 하루 한 번 접속 선물 + 켜 둔 1시간마다 작은 선물 */
let T4_T = 0, T4 = new Set();
function top4(key) { const now = Date.now(); if (now - T4_T > 30000) { T4_T = now; const L = [...rosterCache.entries()], sc = {}; for (const f of ['sd', 'sh', 'gt', 'hl']) { L.slice().sort((a, b) => (b[1][f] | 0) - (a[1][f] | 0)).forEach(([k], i) => { sc[k] = (sc[k] || 0) + i; }); }
  T4 = new Set(L.map(([k]) => k).sort((a, b) => sc[a] - sc[b]).slice(0, 4)); } return T4.has(key); }
const MVP_DAY = { g: 3e8, tk: 150, es: 50, sf: 3 }, MVP_HOUR = { g: 5e7, tk: 10, es: 5 };
function mvpGift(ws, p, kind) { const s = p && p.save; if (V && (V.season | 0) >= 2) return; if (!s || p.admin || top4(p.key)) return; const now = Date.now(); if (s.lo && now - s.lo > 7 * 864e5 && kind === 'day') return;
  if (kind === 'day') { const d = kstDay(); if (s.dg === d) return; s.dg = d; queueSave(p.key, s);
    setTimeout(() => { changeBag(p.key, { g: MVP_DAY.g }, '🎁 오늘의 물결마을 선물 · 골드 ' + MVP_DAY.g.toLocaleString()).catch(() => { }); enhPack(p.key, 'B', '🎁 오늘의 선물 · 강화 상자').catch(() => { });
      const l = liveByKey(p.key); if (l) { const e = enhOf(l[1].save); e.tk = Math.min(ENH.TK_MAX, (e.tk | 0) + MVP_DAY.tk); e.es = Math.min(ES_MAX, (e.es | 0) + MVP_DAY.es); e.sf = (e.sf | 0) + MVP_DAY.sf; queueSave(p.key, l[1].save); sendEnh(l[0], l[1], { note: ['🎁 오늘의 선물 · 🎫 강화권 +' + MVP_DAY.tk + ' · 💠 꿈의 정수 +' + MVP_DAY.es + ' · 🌠 별의 조각 +' + MVP_DAY.sf] }); } }, 6000); return; }
  changeBag(p.key, { g: MVP_HOUR.g }, '🎁 함께해 줘서 고마워요 · 골드 ' + MVP_HOUR.g.toLocaleString()).catch(() => { }); 
  const e = enhOf(s); e.tk = Math.min(ENH.TK_MAX, (e.tk | 0) + MVP_HOUR.tk); e.es = Math.min(ES_MAX, (e.es | 0) + MVP_HOUR.es); queueSave(p.key, s); sendEnh(ws, p, { note: ['🎁 1시간 선물 · 🎫 강화권 +' + MVP_HOUR.tk + ' · 💠 +' + MVP_HOUR.es] }); }
setInterval(() => { for (const [ws, p] of players) { if (!p.save || p.admin) continue; p.ogm = (p.ogm | 0) + 1; if (p.ogm >= 60) { p.ogm = 0; try { mvpGift(ws, p, 'hour'); } catch (e) { } } } }, 60000);
/* 🛠️ 고장 보상 (한 번만 · s.cmp): [id, 상자 등급, 골드, 글] */
/* 🏆 강화 1위 위로 (2026-11-19 · 한 번만): 치킨을 뺀 가장 높은 단계(max) 사람을 V.cmpTop에 한 번 정해 두고, 접속하면 선물 */
const TOPC = { id: 'c1119top', g: 5e11, tk: 300, es: 500, sf: 30, pack: 3, txt: '🏆 물결마을 강화소 · 가장 먼 길을 먼저 걸어 준 대장장이께 드리는 감사 선물' };
function topCPick() { if (!V || V.cmpTop || !rankCache.size) return; let b = null; for (const [k, r] of rankCache) { if (r.name === '치킨') continue; if (!b || (r.max | 0) > (b.r.max | 0) || ((r.max | 0) === (b.r.max | 0) && (r.lv | 0) > (b.r.lv | 0))) b = { k, r }; } if (b) { V.cmpTop = b.k; vMark(); console.log('cmpTop', b.r.name, b.r.max); } }
function topCGive(ws, p) { return;   /* 2026-12-02 저녁: 예전 5,000억 위로 선물이 초기화 뒤 다시 정해져 리치맨에게 들어갔어요 → 없앰 (옛 선물 · 보상은 모두 꺼요) */ topCPick(); const s0 = p.save; if (!s0 || !V || p.key !== V.cmpTop) return; s0.cmp = Array.isArray(s0.cmp) ? s0.cmp : []; if (s0.cmp.includes(TOPC.id)) return; s0.cmp.push(TOPC.id); queueSave(p.key, s0);
  setTimeout(() => { changeBag(p.key, { g: TOPC.g }, TOPC.txt + ' · 골드 ' + TOPC.g.toLocaleString()).catch(() => { }); enhPack(p.key, 'S', TOPC.txt, TOPC.pack).catch(() => { });
    const l = liveByKey(p.key); if (l) { const e = enhOf(l[1].save); e.tk = Math.min(ENH.TK_MAX, (e.tk | 0) + TOPC.tk); e.es = Math.min(ES_MAX, (e.es | 0) + TOPC.es); e.sf = (e.sf | 0) + TOPC.sf; queueSave(p.key, l[1].save); sendEnh(l[0], l[1], { note: ['🏆 감사 선물 · 🎫 강화권 +' + TOPC.tk + ' · 💠 꿈의 정수 +' + TOPC.es + ' · 🌠 별의 조각 +' + TOPC.sf] }); } }, 5000); }
/* 🙈 서로 안 보이기 (2026-11-24 · 조돌맹): 두 사람은 마을에서 서로의 모습 · 말풍선 · 얼음 동상이 안 보여요 (순위 · 기록은 그대로) */
const HIDE_PAIRS = [];   /* 2026-12-02 해제 (조돌맹) */
function hideOf(n) { const out = []; for (const [a, b] of HIDE_PAIRS) { if (a === n) out.push(b); else if (b === n) out.push(a); } return out; }
/* 🪧 내 땅 (2026-12-03 · 조돌맹 「한 명의 땅 · 팻말엔 아이디 · 방명록만 · 꾸밈은 맵에 있는 것들도」)
   V.vgl = { 주인 이름: { s: 땅 번호, ch: 주인 key, chn: 주인 이름, t, it: [[꾸밈 id, dx, dy]...], gb: [[이름, 글, t]...], vis: {d, n:[이름...]}, vn } }
   땅은 client EAST.VPLOT[s] (가로 VPW · 세로 VPH) · 칸 좌표는 땅 안 상대값 (왼쪽 위) · 꾸밈은 ISL_OBJ · 가방은 쉼터 가방(farmOf(s).inv)을 같이 써요 (치우면 가방으로) */
const VPN = 6, VPW = 14, VPH = 10,   /* 12-08: 노을 바닷가로 옮기며 22×13 → 14×10 */ VL_OMAX = [VPW * VPH, 150];
const VG_OLD = { path: 'st', fr: 'tulr', fy: 'tuly', fp: 'tulp', fb: 'lav', fw: 'daisy', fg: 'glow', fv: 'glow', fence: 'fence', bush: 'bush', tree: 'oak', bench: 'bench', lamp: 'lamp', well: 'well', mail: 'mail', house: 'mh0' };
function vgL() { if (!V.vgl || typeof V.vgl !== 'object') V.vgl = {};
  if (!V.vgv2) { const o = {}; for (const v of Object.values(V.vgl)) { if (!v || !v.chn || o[v.chn]) continue; const it = [];   /* 예전 마을 땅 → 주인 한 사람의 땅 · 예전 꾸밈은 비슷한 것으로 */
      for (const q of v.it || []) { if (!Array.isArray(q)) continue; if (typeof q[0] === 'string') { it.push(q.slice(0, 3)); continue; } const id = VG_OLD[q[2]]; if (!id || !ISL_OBJ[id]) continue; it.push([id, q[0] | 0, (q[1] | 0) - (q[2] === 'house' ? 2 : 0)]); }
      o[v.chn] = { s: v.s | 0, ch: v.ch, chn: v.chn, t: v.t || Date.now(), it, gb: Array.isArray(v.gb) ? v.gb.filter(g => g && g[1]).slice(0, 40) : [], vis: { d: '', n: [] }, vn: v.vn | 0 }; }
    V.vgl = o; V.vgv2 = 1; vMark(); }
  if (!V.vgv3) { for (const v of Object.values(V.vgl)) { if (!v) continue; const keep = [], ret = v.ret || {};   /* 12-08: 땅이 작아져서 밖으로 나간 꾸밈은 주인 가방으로 (접속할 때 vgRet) */
      for (const q of v.it || []) { const D = ISL_OBJ[q[0]]; if (D && q[1] >= 0 && q[2] >= 0 && q[1] + D[1] <= VPW && q[2] + D[2] <= VPH) keep.push(q); else if (D) ret[q[0]] = (ret[q[0]] | 0) + 1; }
      v.it = keep; if (Object.keys(ret).length) v.ret = ret; }
    V.vgv3 = 1; vMark(); }
  return V.vgl; }
function vgRet(key, s) { if (!s) return false; let got = false; for (const v of Object.values(vgL())) { if (!v || v.ch !== key || !v.ret) continue; const F = farmOf(s); for (const [id, n] of Object.entries(v.ret)) F.inv[id] = Math.min(999, (F.inv[id] | 0) + (n | 0)); delete v.ret; vMark(); got = true; } return got; }
function vgPub() { const out = []; for (const [n, v] of Object.entries(vgL())) out.push({ n, s: v.s, chn: v.chn, it: v.it || [] }); return { t: 'vls', v: out }; }
function vgOcc(v) { const g = {}, o = {}; for (const it of v.it || []) { const D = ISL_OBJ[it[0]]; if (!D) continue; for (let dx = 0; dx < D[1]; dx++) for (let dy = 0; dy < D[2]; dy++) (D[3] ? o : g)[(it[1] + dx) + ',' + (it[2] + dy)] = it; } return { g, o }; }
function vgMsg(ws, me, m) {
  const L = vgL(), s = me.save; if (!s) return;
  const gbl = (n, v) => send(ws, { t: 'vl_gbl', v: n, gb: v.gb || [], vn: v.vn | 0, chn: v.chn });
  if (m.t === 'vl_claim') { const n = me.name; if (L[n] || Object.values(L).some(v => v.ch === me.key)) return send(ws, { t: 'news', text: '🪧 땅은 한 사람에 한 곳이에요' }); const sl = m.s | 0; if (sl < 0 || sl >= VPN || Object.values(L).some(v => v.s === sl)) return send(ws, { t: 'news', text: '그 땅은 이미 주인이 있어요' });
    L[n] = { s: sl, ch: me.key, chn: me.name, t: Date.now(), it: [], gb: [], vis: { d: '', n: [] }, vn: 0 }; vMark(); broadcast(vgPub()); send(ws, { t: 'news', text: '🪧 이제 여기가 ' + n + ' 님의 땅이에요 · 땅 안에서 「꾸미기」' }); return; }
  const n = String(m.v || ''); const v = L[n]; if (!v) return;
  const mine = v.ch === me.key;
  if (m.t === 'vl_leave') { if (!mine) return; withLock(me.key, async () => { const F = farmOf(s); for (const it of v.it || []) if (ISL_OBJ[it[0]]) F.inv[it[0]] = Math.min(999, (F.inv[it[0]] | 0) + 1); delete L[n]; vMark(); queueSave(me.key, s); send(ws, { t: 'farm', d: { inv: F.inv } }); broadcast(vgPub()); send(ws, { t: 'news', text: '🪧 땅을 내놓았어요 · 꾸밈은 가방으로 돌아왔어요' }); }).catch(() => { }); return; }
  if (m.t === 'vl_put') { if (!mine) return send(ws, { t: 'news', text: '내 땅만 꾸밀 수 있어요' }); const id = String(m.id || ''), D = ISL_OBJ[id], x = m.x, y = m.y; if (!D || /^alof/.test(id) || !Number.isInteger(x) || !Number.isInteger(y)) return;
    if (x < 0 || y < 0 || x + D[1] > VPW || y + D[2] > VPH) return send(ws, { t: 'news', text: '🪧 땅 안에만 놓을 수 있어요' });
    const occ = vgOcc(v), lay = D[3] ? 1 : 0; for (let dx = 0; dx < D[1]; dx++) for (let dy = 0; dy < D[2]; dy++) if ((lay ? occ.o : occ.g)[(x + dx) + ',' + (y + dy)]) return send(ws, { t: 'news', text: '🪑 여기엔 이미 뭔가 있어요' });
    if ((v.it || []).filter(it => ISL_OBJ[it[0]] && (ISL_OBJ[it[0]][3] ? 1 : 0) === lay).length >= VL_OMAX[lay]) return send(ws, { t: 'news', text: '🪑 더 놓을 수 없어요' });
    withLock(me.key, async () => { const F = farmOf(s); if (!((F.inv[id] | 0) > 0)) return send(ws, { t: 'news', text: '🪑 가방에 없어요 · 먼저 사요' }); F.inv[id]--; if (!F.inv[id]) delete F.inv[id]; const q = [id, x, y]; v.it = v.it || []; v.it.push(q); vMark(); queueSave(me.key, s); send(ws, { t: 'farm', d: { inv: F.inv } }); broadcast({ t: 'vlu', v: n, put: q }); }).catch(() => { }); return; }
  if (m.t === 'vl_del') { if (!mine) return; const occ = vgOcc(v), key = (m.x | 0) + ',' + (m.y | 0), it = occ.o[key] || occ.g[key]; if (!it) return;
    withLock(me.key, async () => { const i = v.it.indexOf(it); if (i < 0) return; v.it.splice(i, 1); const F = farmOf(s); F.inv[it[0]] = Math.min(999, (F.inv[it[0]] | 0) + 1); vMark(); queueSave(me.key, s); send(ws, { t: 'farm', d: { inv: F.inv } }); broadcast({ t: 'vlu', v: n, del: [it[1], it[2], it[0]] }); }).catch(() => { }); return; }
  if (m.t === 'vl_visit') { if (mine) return; const d = kstDay(); if (!v.vis || v.vis.d !== d) v.vis = { d, n: [] }; if (v.vis.n.includes(me.name)) return; v.vis.n.push(me.name); v.vn = (v.vn | 0) + 1; vMark();
    for (const [w2, p2] of players) if (p2.key === v.ch && w2 !== ws) send(w2, { t: 'news', text: '👣 ' + me.name + ' 님이 내 땅에 놀러 왔어요' }); return; }
  if (m.t === 'vl_gb') { const txt = String(m.m || '').replace(/[<>]/g, '').trim().slice(0, 40);
    /* 🐟 12-10 방명록에 내가 손으로 낚은 물고기 한 마리 자랑 (바람의나라처럼 사람 사이 이야깃거리 · 손맛 도감에 있는 종만) */
    const gf = Number.isInteger(m.f) && m.f >= 0 && s.sdex && (s.sdex[m.f] | 0) > 0 ? m.f : -1; if (!txt && gf < 0) return; v.gb = v.gb || []; const d = kstDay(); s.vgb = s.vgb && s.vgb.d === d ? s.vgb : { d, n: [] }; if (s.vgb.n.includes(n)) return send(ws, { t: 'news', text: '✏️ 방명록은 한 곳에 하루 한 번이에요' }); s.vgb.n.push(n); queueSave(me.key, s);
    v.gb.unshift(gf >= 0 ? [me.name, txt, Date.now(), gf] : [me.name, txt, Date.now()]); v.gb.length = Math.min(v.gb.length, 40); vMark(); gbl(n, v);
    for (const [w2, p2] of players) if (p2.key === v.ch && w2 !== ws) send(w2, { t: 'news', text: '✏️ ' + me.name + ' 님이 내 땅 방명록에 글을 남겼어요' }); return; }
  if (m.t === 'vl_gb_get') return gbl(n, v);
}
/* 🌱 시즌 2 (2026-11-24 · 조돌맹 「아예 처음부터 · 시즌 2로 새 출발」) */
/* 🎉 정식 오픈 (2026-11-25 · 조돌맹 「시즌 2라고 할 필요 없이 · 시즌 1은 테스트 · 명예의 전당 필요 없고 테스트 참여 멤버만 기록」):
   치장까지 모두 처음부터 · 남는 건 이름 · 실명 · 이웃 마을 · 고장 보상 기록 · 머리/피부/옷 색 · 테스트에 한 번이라도 낚시한 사람은 칭호 「테스트 개척 주민」(tst) */
/* 2026-11-25 조돌맹: 칭호는 자동 말고 운영자가 대여섯 명 지명 (op 'tst' · V.tsl 명단 키) */
function seasonReset(s, key) { const tst = key && V && Array.isArray(V.tsl) && V.tsl.includes(key) ? 1 : 0, ol = s.cos && s.cos.look || {}, look = {};
  for (const k of ['h', 'k', 's']) if (Number.isInteger(ol[k])) look[k] = ol[k]; if (tst) look.ti = 't_tester';
  return { season: V.season, gold: 60, inv: {}, dex: {}, zones: [1], rev: (s.rev | 0) + 100000, rn: s.rn || '', cmp: [], tst,   /* 2026-12-02 저녁: 이웃 마을 이름(vg)도 지워요 · 남는 건 이름 · 비밀번호 · 머리/피부/옷 색 · 지명된 테스트 칭호뿐 */ cos: { own: tst ? ['t_tester'] : [], look }, bkl: Array.isArray(s.bkl) ? s.bkl.slice(-100) : [] }; }   /* 🧺 12-21 물결 바구니에 두고 온 기록만은 처음부터 해도 남아요 */
const S2_RESET_V = ['park', 'diy', 'diyN', 'bth', 'tdx', 'cb', 'cbT', 'mf', 'mfT', 'snm', 'snmT', 'pot', 'ny', 'race', 'mp', 'brg', 'tor', 'xg', 'kwf', 'xt', 'hb', 'idd', 'pgf', 'f5o', 'sst', 'bun', 'lan', 'bk', 'pave', 'flag', 'fpend', 'fpend2', 'fgpend', 'trc', 'plq', 'vgl', 'vgwin', 'vgwk', 'cus', 'cbl', 'cth', 'e30', 'e40f', 'gf', 'gr', 'gse', 'pk', 'skyc', 'shcf', 'shcl', 'shf', 'cmpTop', 'ice', 'hof',
  /* 2026-12-02 저녁 조돌맹 「초기화하면 모든 것 · 처음부터」: 마을 기록도 모두 */ 'dk', 'dkLast', 'wfHist', 'auc', 'rrec', 'rec', 'myth', 'fund', 'wf', 'wed', 'marEnd', 'wend', 'wring', 'snowmen', 'don', 'ships', 'isp', 'isw', 'wk', 'gw', 'gwq', 'ebTop', 'ebLog', 'ebn', 'stw', 'kt', 'kgA', 'traps', 'sts', 'boom', 'ark', 'jp', 'gann', 'bt', 'lan', 's1hof'];
/* 🌅 새 출발 (2026-11-30 · 조돌맹 「날짜 없이 내가 버튼으로」): 운영자가 누르면 번호 4로 · 모두 처음부터 (이름 · 코드 · 머리/피부/옷 색 · 지명된 테스트 칭호는 남아요)
   그 전(3)은 미리 놀기 · 운영자 op 'launch' {at: ms | 0=끄기} 로 시간 바꾸기 (V.lnAt) · 환경 변수 LAUNCH_AT도 돼요 */
const LAUNCH_DEF = 0;   /* 2026-11-30 조돌맹 「날짜는 내가 버튼 눌러서」: 정해 둔 날짜 없음 · 운영자 시험 탭 「🌅 새 출발」 버튼으로만 (op 'launch' at: 지금) */
const launchAt = () => V && V.lnAt != null ? +V.lnAt : LAUNCH_DEF;
/* 🧹 모두 처음부터 (2026-12-02 저녁 조돌맹 「오천억 어디서? 아예 초기화하고 전부 다」): RESET_V보다 낮으면 서버가 켜질 때 저절로 한 번 더 새 출발 · 운영자 「🧹 모두 다시 처음부터」는 V.rsN = 지금 번호 + 1 */
const RESET_V = 5;
const openV = () => { const t = launchAt(); return Math.max(t > 0 && Date.now() >= t ? 4 : 3, RESET_V, (V && V.rsN) | 0); };
function seasonGo(ws) { const OV = openV(); if ((V.season | 0) >= OV) return send(ws, { t: 'news', text: '이미 새 출발했어요' });
  V.season = OV; V.s2 = []; { const D0 = vDefault(); for (const k of S2_RESET_V) { if (k in D0) V[k] = D0[k]; else delete V[k]; } }   /* 처음 값이 있는 건 처음 값으로 (없애면 안 지켜진 곳에서 멈출 수 있어요) */ rosterCache.clear(); rankCache.clear(); champ = null; vMark(); vFlush().catch(() => { });   /* 12-17: 바로 써요 (배포가 겹치면 1분 기다리는 동안 처음부터가 사라졌어요) */
  broadcast({ t: 'champ', c: null }); broadcast({ t: 'big', text: OV >= 4 ? '🌅 물결마을 새 출발! 모두 처음부터 새로 시작해요 · 나그네가 마을 어귀에서 기다려요' : '🌅 물결마을 새 출발! 모두 처음부터 시작해요' });
  setTimeout(() => { for (const w of [...players.keys()]) { try { w.close(); } catch (e) { } } }, 4000); }
/* 🎉 2026-11-25 조돌맹 「버튼 누를 필요 없이 그냥 오픈」: 서버가 켜지고 V를 읽으면 저절로 한 번 정식 오픈 */
setInterval(() => { try { if (V && (V.season | 0) < openV()) { seasonGo(null); console.log('🌅 새 출발', V.season); } } catch (e) { console.log('새 출발 실패', e); } }, 5000);
/* 오픈 뒤엔 다시 접속한 사람(V.s2)만 현황판 · 강화 순위에 (부팅 때 DB에서 예전 기록이 늦게 들어와도 30초마다 정리) */
setInterval(() => { try { if (V && (V.season | 0) >= 2) { const ok = new Set(V.s2 || []); let n = 0; for (const k of [...rosterCache.keys()]) if (!ok.has(k)) { rosterCache.delete(k); n++; } for (const k of [...rankCache.keys()]) if (!ok.has(k)) { rankCache.delete(k); n++; } if (n) { champ = null; champCheck(); try { sdKingCheck(true); } catch (e) { } console.log('오픈 명단 정리', n, '→', rosterCache.size); } } } catch (e) { } }, 30000);
const COMP = { '치킨': ['c1118trap', 'A', 2e7, '🛠️ 통발이 안 걷히던 걸 고쳤어요 · 기다려 줘서 고마워요'], '꼬북린': ['c1118rq', 'A', 1e7, '🛠️ 의뢰 납품 버튼을 고쳤어요 · 기다려 줘서 고마워요'] };
const CP_STG_S = [[1, '🍼 아기'], [10, '🐾 꼬마'], [20, '💛 단짝'], [35, '🛡️ 듬직이'], [50, '✨ 수호'], [70, '🌟 전설'], [90, '🌌 별빛']];
/* 🐾 12-20 조돌맹 「99레벨까지 오래 걸리는데 선물이 너무 적어 · 50개 100개씩」: 레벨마다 탈것 뽑기권 cpLvTk(L) = ⌈L/10⌉ · 10레벨마다 +L · Lv99 +100 (모두 합쳐 약 1,100장) · s.cpr2 = 받은 레벨 (보존 목록) · index.html cpLvTk와 같아요 */
const cpLvTk = L => Math.ceil(L / 10) + (L % 10 === 0 ? L : 0) + (L === 99 ? 100 : 0);
const CP_RWS = [[10, 'C', 1e6], [20, 'C', 3e6], [30, 'B', 5e6], [40, 'B', 1e7], [50, 'A', 2e7], [60, 'B', 3e7], [70, 'A', 5e7], [80, 'A', 7e7], [90, 'A', 1e8], [99, 'S', 3e8]];   /* 2026-11-30: 골드 1/10 */   /* 🐾 반려동물 레벨 선물 */
/* 🪑 하늘 보는 흔들의자 (2026-11-18): 마을 북쪽 끝 둘 · 둘이 나란히 앉아 박자 맞춰 밀면 그네처럼 높이 · 메모리에만 (저장 안 해요)
   흔들림 = A · sin(ω(t - t0)) · A는 tA부터 천천히 줄어요 (SW_TAU) · index.html SW_와 같아요 */
const SW_N = 8, SW_W = 2 * Math.PI / 3.2, SW_TAU = 20000, SW_MAX = 1.15, SW = [];
for (let i = 0; i < SW_N; i++) SW.push({ s: [0, 0], A0: 0, tA: 0, t0: Date.now() });
const swA = (w, t) => w.A0 * Math.exp(-(t - w.tA) / SW_TAU);
const swPub = i => ({ t: 'sw', i, s: SW[i].s, A0: SW[i].A0, tA: SW[i].tA, t0: SW[i].t0, now: Date.now() });
/* 🌠 흔들의자에 둘이 30분 넘게 함께 있으면 별똥별 하나 · 같은 소원 (숨김) */
const SW_WISH = ['우리 내일도 여기서 만나요', '이 별이 오래오래 빛나길', '다음엔 더 큰 물고기를!', '이 하늘을 또 같이 보고 싶어요', '오늘 하루 고마웠어요', '언젠가 구름 위에서도 함께'];
setInterval(() => { const now = Date.now(); SW.forEach((w, i) => { const both = w.s[0] && w.s[1], pk = both ? [w.s[0], w.s[1]].sort().join('|') : '';
  if (!both) { w.pk = ''; return; } if (w.pk !== pk) { w.pk = pk; w.bt = now; w.wf = 0; return; }
  if (!w.wf && now - w.bt >= 30 * 60e3) { w.wf = 1; broadcast({ t: 'sw_wish', i, ids: [w.s[0], w.s[1]], text: SW_WISH[Math.floor(Math.random() * SW_WISH.length)] }); } }); }, 20000);
function swLeave(p) { SW.forEach((w, i) => { const k = w.s.indexOf(p.id); if (k >= 0) { w.s[k] = 0; broadcast(swPub(i)); } }); }
const SKY_GOLD = [1.75e4, 4.2e4, 1.75e5, 8.75e5, 4.2e6, 2.1e7];   /* 12-08: 하늘 낚시터는 산호 군도 다음 · 마지막이라 ×3.5 (평균 약 5만) */   /* 12-07 다시 맞춤: 예전엔 하늘 손님 하나 평균 9만 (달빛 호수를 열자마자 시간당 2천만 · 동쪽 물가를 건너뛰었어요) → 평균 1.4만 (달빛 호수 낚시와 비슷) */
/* ☁️ 하늘 손님 표 (index.html SKY_FR · SKY_CON · SKY_SP와 같아요 · consistency SKY_R): id → [등급, 종류 f 물고기 · c 별자리 · s 특별, 조건] */
const SKY_R = {"d1": [0, "f"], "d2": [0, "f"], "d3": [0, "f"], "d4": [0, "f"], "d5": [1, "f"], "d6": [1, "f"], "d7": [1, "f"], "d8": [2, "f"], "d9": [3, "f"], "d10": [4, "f"], "a1": [0, "f"], "a2": [1, "f"], "a3": [2, "f"], "a4": [3, "f"], "u1": [0, "f"], "u2": [0, "f"], "u3": [1, "f"], "u4": [2, "f"], "u5": [3, "f"], "n1": [0, "f"], "n2": [0, "f"], "n3": [1, "f"], "n4": [1, "f"], "n5": [1, "f"], "n6": [1, "f"], "n7": [2, "f"], "n8": [2, "f"], "n9": [2, "f"], "n10": [3, "f"], "n11": [3, "f"], "n12": [4, "f"], "n13": [4, "f"], "c1": [3, "f"], "c2": [2, "f"], "c3": [3, "f"], "c4": [0, "f"], "c5": [3, "f"], "c6": [3, "f"], "c7": [2, "f"], "c8": [2, "f"], "m1": [5, "f"], "m2": [5, "f"], "leo": [2, "c"], "vir": [2, "c"], "boo": [2, "c"], "lyr": [2, "c"], "aql": [2, "c"], "cyg": [2, "c"], "peg": [2, "c"], "and": [2, "c"], "psc": [2, "c"], "ori": [2, "c"], "gem": [2, "c"], "cma": [2, "c"], "rabbit": [5, "s", "full"], "moonp": [4, "s", "full"], "meteor": [3, "s", "wish"], "comet": [5, "s", "wish"], "promise": [5, "s", "promise"]};
const skyOk = s => !!process.env.TEST_SKY || (Array.isArray(s && s.ez) && s.ez.includes(7));   /* TEST_SKY=1: 시험 서버에서만 모두 열린 셈 (tests/sky_check.py) */   /* 🌌 12-08 조돌맹 「하늘낚시도 잠금」 */
const SKY_RW = [100, 45, 16, 4, .8, .12], SKY_RATIO = [1, 1, .45, .12, .01, .004];
/* 하늘 입질 표: 기다리기 시작할 때 화면이 등급별 무게(그 시간 · 날씨에 나올 수 있는 손님)를 보내면 서버가 등급을 정해요 · 무게는 가장 큰 값까지만 믿어요 */
function skyWmax(s) { const lv = (s && s.enh && s.enh.lv) | 0, g = Math.min(5, 1 + Math.floor(lv / 5)), luck = (1 + .35 * (g - 1)) * (1 + .05 * lv), lk = 1 + Math.max(0, luck - 1) * .5, w = [0, 0, 0, 0, 0, 0];
  for (const id in SKY_R) { const [r, k, c] = SKY_R[id]; if (c === 'wish') continue; let wt = SKY_RW[r] * (r >= 2 ? lk : 1) * (r >= 3 && lv >= 37 ? 1.5 : 1); if (k === 'c') wt = 3; if (id === 'rabbit') wt = .06; else if (id === 'moonp') wt = .5; else if (id === 'promise') wt = .25; w[r] += wt; }
  w.lk = lk; w.lv = lv; return w; }   /* index.html SKY_PRICE와 같아요 */
/* 🚩 12-23 조돌맹 「깃발이 사람 수보다 많아 모두 우승 같아 · 보상도 적고 경쟁도 사라짐」: 한 사람 깃발 제한 없음 · 주말에 깃발 수 1~3등만 뽑기권 FLAG_RK (같으면 그 주 깃발 점수 합) · 황금 깃발 FLAG_GZ_TK */
const FLAG_RK = [500, 250, 120], FLAG_GZ_TK = 300, RANK_RW_OFF = 1;   /* 12-25 밤 조돌맹 「유저가 적어 낚시왕 · 깃발 경쟁이 없어 · 늘 같은 사람」: 순위 보상(하루 낚시왕 · 주간 대회 · 깃발 · 황금 깃발)은 안 줘요 · 기록 · 칭호만 */
const FLAG_CAP = Infinity, FLAG_TK = 3, FLAG_G = 5e5,   /* 2026-11-30: 500만 → 50만 */ SFLAGS = ["sft_dr", "sft_pi", "sft_kn", "sft_st", "sft_sa", "sft_cr", "sft_ga", "sf_star", "sf_heart", "sf_fish", "sf_wave", "sf_rainbow", "sf_moon", "sf_sun", "sf_flower", "sf_clover", "sf_check", "sf_straw", "sf_anchor", "sf_cat", "sf_paw", "sf_snow", "sf_leaf", "sf_cloud", "sf_carp", "sf_fire", "sf_lantern", "sf_galaxy", "sf_crown", "sf_dragon", "sf_aurora"];   /* 🎨 깃발 치장 (index.html SFLAG와 같아요) */
const sfOf = s => s && SFLAGS.includes(s.sflag) && ownsCos(s, s.sflag) ? s.sflag : '';
/* 🌟 황금 깃발 (2026-11-18): 매주 낚시터 한 곳 · 그 주 깃발 주인은 강화 상자(특) + 2억 더 (지난주 사람들이 낚은 곳 중에서 뽑아요) */
const FLAG_GZ0 = [1, 2, 3, 4, 5, 6, 8, 9, 10], FLAG_GG = 5e6;   /* 2026-11-30: 황금 깃발 2억 → 1천만 · 12-01 500만 (prizeG로 낚시터만큼) */
const flagGzPick = zs => { const L = (zs || []).map(Number).filter(z => z && z !== 7 && z <= 30); const A = L.length >= 3 ? L : FLAG_GZ0; return A[Math.floor(Math.random() * A.length)]; };
function flagOf() { if (!V) return null; const w = wkId(); if (!V.flag || V.flag.w !== w) { const old = V.flag; V.flag = { w, z: {}, o: {}, gz: flagGzPick(old && old.z ? Object.keys(old.z) : []), pv: {} }; vMark();
    if (old && old.o) { for (const z in old.o) V.flag.pv[z] = { k: old.o[z].k, t: old.o[z].t || Date.now() };   /* 🏰 같은 사람이 다시 꽂으면 자라던 깃발 그대로 (숨김) */
      const cnt = {}; for (const z in old.o) { const e = old.o[z]; cnt[e.k] = cnt[e.k] || { n: e.n, c: 0 }; cnt[e.k].c++; } const top = Object.values(cnt).sort((a, b) => b.c - a.c)[0];
      if (top && top.c >= 2) { V.hof = Array.isArray(V.hof) ? V.hof : []; V.hof.unshift({ w: old.w, n: top.n, c: top.c }); V.hof = V.hof.slice(0, 40); } }
    if (old && old.o) { V.fpend2 = V.fpend2 || {}; { const cn = {}; for (const z in old.o) { const k = old.o[z].k; const sc = (old.z && old.z[z] && old.z[z][k] && old.z[z][k].c) || 0; cn[k] = cn[k] || { c: 0, s: 0 }; cn[k].c++; cn[k].s += sc; } Object.entries(cn).sort((a, b) => b[1].c - a[1].c || b[1].s - a[1].s).slice(0, 3).forEach(([k, e], i) => { V.fpend2[k] = [FLAG_RK[i], i + 1, e.c]; }); } if (old.gz && old.o[old.gz]) { V.fgpend = V.fgpend || {}; V.fgpend[old.o[old.gz].k] = 1; } broadcast({ t: 'flags', o: {}, gz: V.flag.gz }); for (const k of Object.keys(V.fpend2).concat(Object.keys(V.fgpend || {}))) { const l = liveByKey(k); if (l) flagPay(l[0], l[1]); } } }
  if (!V.flag.gz) { V.flag.gz = flagGzPick(Object.keys(V.flag.z)); vMark(); }
  { const F = V.flag, w0 = Date.parse(F.w + 'T00:00:00+09:00') || Date.now(); for (const z in F.o) if (!F.o[z].t) { F.o[z].t = w0; vMark(); } }
  return V.flag; }
const flagPub = () => { const F = flagOf(), o = {}; if (F) for (const z in F.o) o[z] = F.o[z].n; return o; };
const flagTs = () => { const F = flagOf(), o = {}; if (F) for (const z in F.o) o[z] = F.o[z].t || 0; return o; };
/* ⚡ 라이벌: 한 주에 같은 깃발을 5번 넘게 주고받은 두 사람 (숨김) */
const flagRv = () => { const F = flagOf(), L = []; if (F && F.sw) for (const k in F.sw) if (F.sw[k] >= 5 && F.swn && F.swn[k]) L.push(F.swn[k]); return L; };
const FLAG_ZN = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 13, 14, 15, 16, 17, 18, 19, 20];   /* 2026-11-30: 정원 연못(22)은 엔딩 날까지 잠잠해서 뺐어요 */
const flagCs = () => { const F = flagOf(), o = {}; if (F) for (const z in F.o) if (F.o[z].cs) o[z] = F.o[z].cs; return o; };
const flagsMsg = () => ({ t: 'flags', o: flagPub(), f: flagSf(), ft: flagTs(), rv: flagRv(), cs: flagCs(), gz: (flagOf() || {}).gz || 0 });
const flagSf = () => { const F = flagOf(), o = {}; if (F) for (const z in F.o) if (F.o[z].sf) o[z] = F.o[z].sf; return o; };
function flagCatch(me, f, sh) { const F = flagOf(); if (!F || !me.here) return; const z = placeOf(f); if (!z || z === 7 || z > 30) return; const Z = F.z[z] = F.z[z] || {}; const e = Z[me.key] = Z[me.key] || { n: me.name, c: 0 }; e.c += (sh ? 3 : 1) * ((me.save && me.save.enh && me.save.enh.lv | 0) >= 39 ? 1.5 : 1); /* 반짝은 3마리로 (안내엔 안 써요) · +39 깃발 점수 ×1.5 */ e.n = me.name; vMark();
  const cur = F.o[z]; if ((!cur || cur.k !== me.key) && Object.keys(F.o).filter(q => F.o[q] && F.o[q].k === me.key).length >= FLAG_CAP) return;   /* 🚩 2026-12-02: 한 사람 깃발은 3개까지 (헤비 유저가 모든 물가를 가져가지 않게) */
  if (!cur || (cur.k !== me.key && e.c > ((Z[cur.k] && Z[cur.k].c) | 0))) { const was = cur && cur.n, sf = sfOf(me.save), now = Date.now(), pv = F.pv && F.pv[z];
    const t = pv && pv.k === me.key ? pv.t || now : now, wd = cur && cur.t ? Math.floor((now - cur.t) / 864e5) : 0; if (pv && pv.k !== me.key) delete F.pv[z];
    const cs = cstOf(me.save), wcs = cur && cur.cs || ''; F.o[z] = { k: me.key, n: me.name, sf, t, cs }; broadcast({ t: 'flag', z, n: me.name, was: was || '', sf, ft: t, wd, rv: 0, cs, wcs });
    if (cur && cur.k !== me.key) { const pk = [cur.k, me.key].sort().join('|'); F.sw = F.sw || {}; F.swn = F.swn || {}; F.sw[pk] = (F.sw[pk] | 0) + 1; F.swn[pk] = [cur.n, me.name]; if (F.sw[pk] === 5) broadcast(flagsMsg()); }
    const s = me.save; if (s) { s.fall = s.fall && typeof s.fall === 'object' ? s.fall : {}; if (!s.fall[z]) { s.fall[z] = 1; queueSave(me.key, s); if (FLAG_ZN.every(q => s.fall[q]) && !ownsCos(s, 't_fall')) { const l = liveByKey(me.key), got = giveCos(s, ['t_fall']); if (l && got.length) send(l[0], { t: 'cos_got', ids: got }); } } } } }
/* 🌊 이번 주 응원 상자 (2026-11-18): 월요일부터 첫 접속 때 · 전투력 1위의 절반이 안 되면 강화 상자(대) · 3/4이 안 되면 (중) · 1위 이름으로 */
function supBox(ws, p) { return;   /* 2026-12-02: 1위 대비 응원 상자 없앰 */ const s = p.save; if (!s || p.admin) return; const w = wkId(); if (s.wsp === w) return; const K = xKing.hl, top = K ? K.n | 0 : 0; if (!top || K.key === p.key) return; s.wsp = w; queueSave(p.key, s);
  const r = cpOf(s) / top; if (r >= .75) return; enhPack(p.key, r < .5 ? 'A' : 'B', '⚔️ 전투력 1위 ' + K.name + ' 님의 응원 상자 (이번 주)'); }
function flagPay(ws, me) { if (V && V.fgpend && V.fgpend[me.key]) { delete V.fgpend[me.key]; vMark(); if (!RANK_RW_OFF) tkGift(me.key, FLAG_GZ_TK, '🌟 지난주 황금 깃발'); }
  if (V && V.fpend2 && V.fpend2[me.key]) { const [t, r, c] = V.fpend2[me.key]; delete V.fpend2[me.key]; vMark(); if (!RANK_RW_OFF) tkGift(me.key, t, '🚩 지난주 깃발 ' + r + '등 (' + c + '개)'); }
  if (!V || !V.fpend || !V.fpend[me.key]) return; const n = V.fpend[me.key] | 0; delete V.fpend[me.key]; vMark();
  enhPack(me.key, 'B', '🚩 지난주 낚시터 깃발 ' + n + '개 강화 상자', n); }
function flagBoard() { const F = flagOf(), out = {}; if (!F) return out; for (const z in F.z) out[z] = Object.values(F.z[z]).sort((a, b) => b.c - a.c).slice(0, 3).map(e => [e.n, e.c]); return out; }

/* ---------- 3·4단계 메시지: 외형 · 말 · 감정표현 · 교환소 ---------- */
const EMOTES = ['heart', 'laugh', 'sweat', 'sleepy', 'sparkle', 'clap', 'trick'];
const POST_DAYS = 3, POST_MAX_EACH = 3, POST_MAX_ALL = 80;
let posts = [];                 // 게시판 (DB와 같은 내용을 메모리에도)
const mail = new Map();         // key -> [{at,text}]
const postView = key => posts.map(p => ({ id: p.id, kind: p.kind, by: p.by_name, at: Date.parse(p.created_at), give: p.give, want: p.want, note: p.note, mine: p.by_key === key }));
const boardTo = (ws, key) => send(ws, { t: 'bd_list', posts: postView(key), mail: (mail.get(key) || []).slice(0, 10) });
function addMail(key, text) {
  const list = mail.get(key) || []; list.unshift({ at: Date.now(), text }); mail.set(key, list.slice(0, 20));
  db.addMail({ to_key: key, text }).catch(e => console.error('소식 저장 실패', e.message));
  const l = liveByKey(key); if (l) send(l[0], { t: 'mail', text });
}
const okPair = a => a === null || a === undefined || (Array.isArray(a) && a.length === 2 && validFish(a[0]) && Number.isInteger(a[1]) && a[1] >= 1 && a[1] <= 99);
/* 🔁 12-09 거래 게시판 하나로 (조돌맹 「교환소 아무도 안 써 · 치장도 유저끼리 · 게시판 1개로」): 줄 것 = 물고기 [id, n] 또는 치장 ['c', id] (상점 치장 · 서버가 아는 것 cosg만 · 칭호 빼고) · 받을 것 = 물고기 · 골드 ['g', n] · 없음.
   골드 상한: 치장은 상점 값까지 · 물고기는 파는 값 3배(최소 3천) — 골드를 몰래 옮기는 길이 되지 않게 */
const bdCos = a => { if (Array.isArray(a) && typeof a[1] === 'string' && a[1].startsWith('cb_')) diySync(); return Array.isArray(a) && a.length === 2 && a[0] === 'c' && typeof a[1] === 'string' && Math.floor(Number(COS_PRICE[a[1]]) || 0) > 0 && !a[1].startsWith('t_'); };
const bdGold = a => Array.isArray(a) && a.length === 2 && a[0] === 'g' && Number.isInteger(a[1]) && a[1] >= 1 && a[1] <= 1e12;
const bdGive = a => a === null || a === undefined || okPair(a) || bdCos(a);
const bdWant = a => a === null || a === undefined || okPair(a) || bdGold(a);
/* 🛡️ 12-17 (조돌맹 「교환소 어뷰징?」): ① 게시판에서 받은 치장(s.cbd)은 게시판에 다시 못 올려요 (두 계정이 치장을 주고받으며 골드를 옮기는 고리를 막아요 · 입거나 상점에 반값 되팔기는 돼요 · 상점에서 다시 사면 풀려요) ② 골드를 받는 거래는 한 사람 하루 BD_GDAY번까지 (s.bdg {d, n}) */
const BD_GDAY = 3;
const bdgLeft = s => { const t = kstDay(), g = s && s.bdg && s.bdg.d === t ? s.bdg.n | 0 : 0; return BD_GDAY - g; };
/* 12-24 조돌맹 「귀한 염색약을 천억에 팔고 싶은데 120만이 끝」: 낚시 · 뽑기로만 나오는 치장(염색약 · 뽑기 의자 · 배 · 크리스마스 모자)은 값을 정해 둔 게 없어서 BD_FREE_CAP 1조까지 · 게시판에서 받은 치장은 다시 못 올려서(s.cbd) 계정끼리 골드를 돌리는 고리는 생기지 않아요 · 상점 치장은 그대로 상점 값까지 */
const BD_FREE_CAP = 1e12;
const bdFree = id => /^(sk_|gb_|pg_|cb_)/.test(id) || !!DROP_BY[id] || (typeof DYE_T !== 'undefined' && DYE_T[id] != null) || (typeof XC_HAT !== 'undefined' && XC_HAT.has(id));
const bdGoldCap = give => !give ? 0 : give[0] === 'c' ? (bdFree(give[1]) ? BD_FREE_CAP : Math.floor(Number(COS_PRICE[give[1]]) || 0)) : Math.max(3000, fishPrice(give[0]) * give[1] * 3);
function bdCosTake(key, s, id, why) { const c = s.cos && typeof s.cos === 'object' ? s.cos : (s.cos = {}); c.own = (Array.isArray(c.own) ? c.own : []).filter(x => x !== id); s.cosg = (Array.isArray(s.cosg) ? s.cosg : []).filter(x => x !== id);
  const L = c.look || {}; for (const k in L) if (L[k] === id) L[k] = k === 'hat' ? 'nohat' : k === 'o' ? 'tee' : k === 'rod' ? 'bamboo' : k === 'bob' ? 'basicbob' : '';
  s.rev = (s.rev | 0) + 1; queueSave(key, s); const l = liveByKey(key); if (l) send(l[0], { t: 'cosr', id, gone: why, rev: s.rev }); }
/* 🏪 12-25 판매 부스 (조돌맹 「메이플 · 아스가르드처럼 · 교환 게시판은 그대로 · 로그아웃해도 누가 사 가면 알아서 돈」):
   한 사람 부스 하나 · 내가 선 마을 땅에 (다른 부스와 BTH_GAP px 떨어져서) · 칸 BTH_SLOT 6 · 물고기 묶음(수 · 한 마리 값) 또는 치장 하나 · 올리면 가방에서 빠져 부스에 맡겨져요
   값 상한은 게시판과 같아요 (물고기 한 마리 파는 값 3배 · 최소 3천 / 상점 치장은 상점 값 / 낚시 · 뽑기로만 나오는 치장 1조) · 부스에서 산 치장은 s.cbd (게시판 · 부스에 다시 못 올려요)
   사 가면 판 사람 골드는 changeBag (접속 안 해도 저장에 바로) · s.bthl 판매 기록 → 다음 접속 때 'bth_log' 한 번 · BTH_DAYS 지나면 남은 것은 가방으로 돌아와요 · 운영자도 같은 규칙 */
/* 🎨 12-26 나만의 찌 공방 (조돌맹 「직접 도트 찍어 세상에 하나뿐인 찌 · 효과 · 빛은 천문학적인 돈」) · 대장간 칩 「찌 공방」 · 9×11칸 · 16빛깔 · 같은 그림은 다시 못 만들어요
   V.diy {id: {p 그림(99자 0~f . ), f 효과 목록, n 이름, by 만든 이, t, h 숨김}} · id 'cb_'+번호 · 만들면 giveCos (가진 사람 = 주인 · 게시판 · 부스에서 팔 수 있어요 · 값 상한 1조) */
const DIY_W = 9, DIY_H = 11, DIY_BASE = 1e6, DIY_FX = { glow: 1e10, ring: 5e10, spark: 1e11, rb: 1e12, aura: 3e12 }, DIY_DAY = 3, DIY_MAX = 3000;
const diyAll = () => (V.diy && typeof V.diy === 'object') ? V.diy : (V.diy = {});
const diyCost = f => DIY_BASE + f.reduce((a, k) => a + (DIY_FX[k] || 0), 0);
let DIY_SYNC = -1;
function diySync() { if (!V) return; const D = diyAll(), n = Object.keys(D).length; if (n === DIY_SYNC) return; DIY_SYNC = n; for (const id in D) COS_PRICE[id] = diyCost(D[id].f || []); }
const diyView = (id, d) => ({ id, p: d.p, f: d.f || [], n: d.n, by: d.by, t: d.t, h: d.h ? 1 : 0 });
function diyMsg(ws, me, m) {
  const err = text => send(ws, { t: 'diy_err', text });
  if (!V) return err('마을 기록을 아직 못 읽었어요');
  diySync();
  if (m.t === 'diy_get') { const D = diyAll(); return send(ws, { t: 'diy', l: Object.keys(D).map(id => diyView(id, D[id])), fx: DIY_FX, base: DIY_BASE }); }
  if (m.t === 'diy_hide') { if (!me.admin) return; const d = diyAll()[String(m.id || '')]; if (!d) return; d.h = m.on ? 1 : 0; vMark(); broadcast({ t: 'diy_new', d: diyView(String(m.id), d) }); return; }
  if (m.t !== 'diy_make') return;
  withLock(me.key, async () => {
    const s = me.save; if (!s) return;
    const p = String(m.p || ''); if (p.length !== DIY_W * DIY_H || !/^[0-9a-f.]+$/.test(p)) return err('그림을 다시 그려 주세요');
    if (p.replace(/\./g, '').length < 8) return err('점을 8개 넘게 찍어 주세요');
    const f = [...new Set((Array.isArray(m.f) ? m.f : []).filter(k => DIY_FX[k]))];
    const n = String(m.n || '').replace(/[<>&"'\n\r\t]/g, '').trim().slice(0, 10); if (n.length < 1) return err('찌 이름을 지어 주세요');
    const D = diyAll(); if (Object.keys(D).length >= DIY_MAX) return err('공방 선반이 가득 찼어요');
    for (const id in D) if (D[id].p === p) return err('똑같은 그림의 찌가 이미 있어요 · 세상에 하나뿐이라 조금 바꿔 주세요');
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); const q = s.diyd && s.diyd.d === day ? s.diyd : { d: day, n: 0 };
    if (!me.admin && q.n >= DIY_DAY) return err('오늘은 ' + DIY_DAY + '개까지 만들 수 있어요 · 내일 또 와요');
    const cost = diyCost(f), have = +s.gold || 0; if (!me.admin && have < cost) return err('골드가 모자라요 · ' + Math.ceil(cost).toLocaleString() + '골드');
    V.diyN = (V.diyN | 0) + 1; const id = 'cb_' + V.diyN;
    D[id] = { p, f, n, by: me.name, t: Date.now() }; COS_PRICE[id] = cost; DIY_SYNC = -1; vMark();
    if (!me.admin) s.gold = have - cost; q.n++; s.diyd = q; giveCos(s, [id]); s.cosg = Array.isArray(s.cosg) ? s.cosg : []; if (!s.cosg.includes(id)) s.cosg.push(id);
    s.rev = (s.rev | 0) + 1; queueSave(me.key, s); await flushSave(me.key);
    broadcast({ t: 'diy_new', d: diyView(id, D[id]) });
    if (f.length >= 2) broadcast({ t: 'news', text: '🎨 ' + me.name + ' 님이 세상에 하나뿐인 찌 「' + n + '」을(를) 만들었어요' });
    send(ws, { t: 'diy_ok', id, dgold: me.admin ? 0 : -cost, rev: s.rev, td: q.n, tdm: DIY_DAY });
  }).catch(e => { console.error('diy', e.message); err('처리하지 못했어요'); });
}
const BTH_SLOT = 6, BTH_GAP = 40, BTH_DAYS = 7, BTH_TITLE = 16;
const bthAll = () => (V.bth && typeof V.bth === 'object') ? V.bth : (V.bth = {});
const bthView = (k, b) => ({ k, n: b.n, x: b.x, y: b.y, w: b.w || '', c: b.c | 0, it: b.it.map(q => [q[0], q[1], q[2] | 0, q[3]]) });
function bthPub(k) { const b = bthAll()[k]; broadcast({ t: 'bthu', k, v: b ? bthView(k, b) : null }); }
function bthCap(q) { return q[0] === 'c' ? bdGoldCap(['c', q[1]]) : Math.max(3000, fishSell(q[1]) * 3); }   /* 물고기 한 마리: 상점 파는 값(강화 전)의 3배까지 */
async function bthReturn(key, q, why) { if (q[0] === 'c') { const s = await loadSave(key); if (s) bdCosGive(key, s, q[1], why); } else if ((q[2] | 0) > 0) await changeBag(key, { [q[1]]: q[2] | 0 }, why); }
async function bthClose(key, why) { const b = bthAll()[key]; if (!b) return; delete bthAll()[key]; vMark(); for (const q of b.it) await bthReturn(key, q, why); bthPub(key); }
function bthMsg(ws, me, m) {
  const A = bthAll(), err = msg => send(ws, { t: 'bth_err', msg });
  if (m.t === 'bth_get') { send(ws, { t: 'bths', l: Object.entries(A).map(([k, b]) => bthView(k, b)) });
    const s = me.save; if (s && Array.isArray(s.bthl) && s.bthl.length) { send(ws, { t: 'bth_log', l: s.bthl.slice(-30) }); s.bthl = []; queueSave(me.key, s); } return; }
  if (!me.key || !me.save) return;
  withLock(me.key, async () => {
    const s = me.save, mine = A[me.key];
    if (m.t === 'bth_set') { const x = Math.round(Number(m.x)), y = Math.round(Number(m.y));
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 16 || y < 16 || y >= 130 * 16) return err('여기엔 부스를 놓을 수 없어요');
      if ((me.m & 4) || (me.m & 16) || (me.m & 2)) return err('마을 땅에서만 놓을 수 있어요');
      if (Math.hypot((me.x | 0) - x, (me.y | 0) - y) > 64) return err('조금 더 가까이에서 놓아 주세요');
      for (const [k, b] of Object.entries(A)) if (k !== me.key && Math.hypot(b.x - x, b.y - y) < BTH_GAP) return err('바로 옆에 다른 부스가 있어요');
      const w = String(m.w || '').replace(/[\n\r<>]/g, '').slice(0, BTH_TITLE);
      if (mine) { mine.x = x; mine.y = y; if (m.w != null) mine.w = w; } else A[me.key] = { n: me.name, x, y, w, t: Date.now(), it: [], c: 0 };
      vMark(); bthPub(me.key); return send(ws, { t: 'bth_ok', k: me.key }); }
    if (m.t === 'bth_title') { if (!mine) return; mine.w = String(m.w || '').replace(/[\n\r<>]/g, '').slice(0, BTH_TITLE); vMark(); bthPub(me.key); return; }
    if (m.t === 'bth_add') { if (!mine) return err('먼저 부스를 놓아 주세요'); if (mine.it.length >= BTH_SLOT) return err('칸이 ' + BTH_SLOT + '개까지예요');
      const pr = Math.floor(Number(m.p)); if (!Number.isFinite(pr) || pr < 1) return err('값을 적어 주세요');
      let q;
      if (m.k === 'c') { const id = String(m.id || ''); if (!bdCos(['c', id])) return err('올릴 수 없는 치장이에요');
        if (!ownsCos(s, id) || !(Array.isArray(s.cosg) && s.cosg.includes(id))) return err('올릴 수 없는 치장이에요 (상점에서 산 것 · 받은 것만)');
        if (Array.isArray(s.cbd) && s.cbd.includes(id)) return err('거래로 받은 치장은 다시 올릴 수 없어요');
        if (s.sto && s.sto.cs && s.sto.cs[id]) return err('창고에 맡긴 치장이에요 · 먼저 꺼내 주세요');
        q = ['c', id, 1, pr]; if (pr > bthCap(q)) return err('이 치장은 ' + bthCap(q).toLocaleString() + '골드까지예요');
        bdCosTake(me.key, s, id, '판매 부스에 올렸어요');
      } else { const id = m.id | 0, n = m.n | 0; if (!validFish(id) || n < 1 || n > 99) return err('물고기와 수를 골라 주세요');
        if (!has(s, id, n)) return err('가방에 그 물고기가 부족해요');
        q = ['f', id, n, pr]; if (pr > bthCap(q)) return err('한 마리 ' + bthCap(q).toLocaleString() + '골드까지예요');
        await changeBag(me.key, { [id]: -n }, null); }
      mine.it.push(q); mine.t = Date.now(); vMark(); bthPub(me.key); return send(ws, { t: 'bth_ok', k: me.key }); }
    if (m.t === 'bth_del') { if (!mine) return; const i = m.i | 0, q = mine.it[i]; if (!q) return; mine.it.splice(i, 1); vMark(); await bthReturn(me.key, q, '부스에서 거뒀어요'); bthPub(me.key); return send(ws, { t: 'bth_ok', k: me.key }); }
    if (m.t === 'bth_off') { if (!mine) return; await bthClose(me.key, '부스를 접었어요 · 남은 것은 가방으로'); return send(ws, { t: 'bth_ok', k: null }); }
  }).catch(e => { console.error('bth', e.message); err('처리하지 못했어요'); });
}
function bthBuy(ws, me, m) {
  const A = bthAll(), k = String(m.k || ''), b0 = A[k], err = msg => send(ws, { t: 'bth_err', msg });
  if (!b0 || !me.key || !me.save) return err('부스가 없어졌어요'); if (k === me.key) return err('내 부스예요');
  if (Math.hypot((me.x | 0) - b0.x, (me.y | 0) - b0.y) > 72) return err('부스 곁에서 살 수 있어요');
  withLocks([me.key, k], async () => {
    const b = A[k]; if (!b) return err('부스가 없어졌어요'); const i = m.i | 0, q = b.it[i];
    if (!q || q[1] !== m.id) return err('그 물건은 이미 팔렸어요');
    const n = q[0] === 'c' ? 1 : Math.max(1, Math.min(q[2] | 0, m.n | 0)), cost = q[3] * n;
    if ((Number(me.save.gold) || 0) < cost) return err('골드가 부족해요');
    if (q[0] === 'c' && ownsCos(me.save, q[1])) return err('이미 가지고 있는 치장이에요');
    if (q[0] === 'c') b.it.splice(i, 1); else { q[2] = (q[2] | 0) - n; if (q[2] <= 0) b.it.splice(i, 1); }
    b.c = (b.c | 0) + n; vMark();
    if (q[0] === 'c') { await changeBag(me.key, { g: -cost }, null); const s2 = me.save; s2.cbd = (Array.isArray(s2.cbd) ? s2.cbd : []).filter(x => x !== q[1]).concat([q[1]]).slice(-300); bdCosGive(me.key, s2, q[1], b.n + ' 님의 부스에서 샀어요'); }
    else await changeBag(me.key, { g: -cost, [q[1]]: n }, b.n + ' 님의 부스에서 샀어요');
    await changeBag(k, sv => { const l = liveByKey(k); if (!l) { sv.bthl = (Array.isArray(sv.bthl) ? sv.bthl : []).concat([[Date.now(), me.name, q[0], q[1], n, cost]]).slice(-60); } return [{ g: cost }, l ? me.name + ' 님이 내 부스에서 사 갔어요' : null]; });
    { const l = liveByKey(k); if (l) send(l[0], { t: 'bth_sold', by: me.name, k: q[0], id: q[1], n, g: cost }); }
    bthPub(k); send(ws, { t: 'bth_ok', k, bought: 1 });
  }).catch(e => { console.error('bth_buy', e.message); err('처리하지 못했어요'); });
}
setInterval(() => { if (!V || !V.bth) return; const now = Date.now(); for (const [k, b] of Object.entries(V.bth)) if (now - (b.t || 0) > BTH_DAYS * 864e5) bthClose(k, '판매 부스가 ' + BTH_DAYS + '일 지나 접혔어요 · 남은 것은 가방으로').catch(() => { }); }, 600e3);
/* 🎣 12-14 옛 찌 낚기 (조돌맹 「부지런히 하다 갑자기 세지는 감성 · 옛 찌 낚기 좋네」): 서버가 고른 물고기를 손으로 낚을 때마다 OLD_BOB_P 확률로 물속에 가라앉아 있던 찌가 같이 걸려 올라와요 · 안 가진 찌만 · 값 구간마다 무게 OLD_BOB_W (3천~10만 · ~150만 · ~1,100만 · ~1억 · ~10억 · 그 위) · 운영자 길잡이 찌는 빼요 · 비싼 구간(5 · 6)은 마을 소식 · 시험 서버 TEST_OLDBOB=1이면 「옛찌」로 시작하는 이름만 늘 */
const OLD_BOB_P = 1 / 220, OLD_BOB_CUT = [1e5, 1.5e6, 1.1e7, 1e8, 1e9, Infinity], OLD_BOB_W = [45, 30, 15, 7.5, 2.2, .3];
/* ❄️ 12-16 눈결정 수집: 겨울(12~2월 · 한국 시간) 손으로 낚을 때 SNF_P로 'snow' {sd} → 화면이 모자 위에 내려앉는 걸 보여 주고 「기록장에 담기」 → 'snow_keep' (10분 안 · 그 sd만) → s.snf [[sd, 때]] (최대 SNF_MAX · 보존 목록) · 골드 · 효과 없음 · 시험 서버 TEST_SNOW=1이면 「눈결정」 이름은 늘 */
const SNF_P = 1 / 45, SNF_MAX = 500;
function snowRoll(ws, me) {
  if (!me.save) return; const test = process.env.TEST_SNOW && String(me.name).startsWith('눈결정');
  if (!test && (!rideWinter() || Math.random() >= SNF_P)) return; if (me.snq && Date.now() - me.snq.at < 60e3) return;
  const sd = (Math.floor(Math.random() * 4294967296) ^ (Date.now() & 0xffffffff)) >>> 0; me.snq = { sd, at: Date.now() }; send(ws, { t: 'snow', sd });
}
function snowMsg(ws, me, m) {
  const s = me.save; if (!s) return; if (!Array.isArray(s.snf)) s.snf = [];
  if (m.t === 'snow_get') { send(ws, { t: 'snowk', l: s.snf }); return; }
  const sd = Number(m.sd) >>> 0; if (!me.snq || me.snq.sd !== sd || Date.now() - me.snq.at > 10 * 60e3) { send(ws, { t: 'snowk', l: s.snf }); return; }
  me.snq = null; if (!s.snf.some(q => q[0] === sd)) { s.snf.push([sd, Date.now()]); if (s.snf.length > SNF_MAX) s.snf = s.snf.slice(-SNF_MAX); }
  s.rev = (s.rev | 0) + 1; queueSave(me.key, s); send(ws, { t: 'snowk', l: s.snf, add: 1, rev: s.rev });
}
/* 🧴 12-22 낚시로만 만나는 염색약 (index.html DYE_T와 같은 표 · consistency): 손으로 낚을 때 DYE_P로 한 병 · 등급 무게 DYE_W · 아직 없는 색만 · 상점에선 못 사요 · 되팔면 1할 */
const DYE_T = { hc8: 0, hc9: 0, hc11: 0, hc13: 0, hc14: 0, hc15: 0, hc10: 1, hc16: 1, hc17: 1, hc19: 1, hc12: 1, hc18: 2, hc20: 2, hc21: 2, hc22: 2, hc23: 2, hc24: 2, hc25: 3, hc26: 3, hc27: 3, hc28: 3, hc29: 4, hc30: 4, hc31: 4, hc32: 5, hc33: 5 };
for (const q of DROPS.dye || []) DYE_T[q[0]] = q[1] | 0;   /* 12-25 염색약 36가지 더 */
/* 🎁 12-22 치장 뽑기 (조돌맹 「낚시 자리 치장을 뽑기로 · 앞으로 치장은 뽑기로」): index.html SEAT2와 같은 순서 [id, 등급 -1~4] · 한 번 CG_PRICE · 10번은 9번 값 · 이미 있으면 CG_DUP 돌려줘요 · 상점에선 못 사요 · 되팔면 1할 */
const CG_POOL = [['sk_camp', -1], ['sk_stump', -1], ['sk_mat', -1], ['sk_cooler', 0], ['sk_bean', 0], ['sk_mush', 1], ['sk_shell', 1], ['sk_parasol', 2], ['sk_catc', 2], ['sk_starsofa', 3], ['sk_cloud', 3], ['sk_throne', 4],
  ['sk_bucket', -1], ['sk_crate', -1], ['sk_rug', -1], ['sk_deck', 0], ['sk_tent', 0], ['sk_lantern', 0], ['sk_bear', 1], ['sk_pump', 1], ['sk_lotus', 1], ['sk_boat', 2], ['sk_snowm', 2], ['sk_moon', 3], ['sk_aurora', 4],
  ['sk_log', -1], ['sk_tire', -1], ['sk_pillow', -1], ['sk_stool', -1], ['sk_leaf', -1], ['sk_frog', 0], ['sk_duckt', 0], ['sk_egg', 0], ['sk_donut', 0], ['sk_strawb', 0], ['sk_toast', 0], ['sk_whale', 1], ['sk_teacup', 1], ['sk_bunny', 1], ['sk_cactus', 1], ['sk_cake', 1], ['sk_turtle', 2], ['sk_icecream', 2], ['sk_hotair', 2], ['sk_sunflower', 2], ['sk_swan', 3], ['sk_carousel', 3], ['sk_pumpkinc', 3], ['sk_starwhale', 4]];   /* 12-23 밤 24가지 더 */
const GB_POOL = [['gb_paper', -1], ['gb_news', -1], ['gb_pinkp', -1], ['gb_bluep', -1], ['gb_leaf', -1], ['gb_mleaf', -1], ['gb_gleaf', -1], ['gb_lily', -1], ['gb_log', -1], ['gb_raft', -1], ['gb_plank', -1], ['gb_broken', -1], ['gb_bucket', -1], ['gb_crate', -1], ['gb_tire', -1], ['gb_rowb', -1], ['gb_rowr', -1], ['gb_rowm', -1], ['gb_rowy', -1], ['gb_canoe', -1], ['gb_canoeg', -1], ['gb_tubp', -1], ['gb_tuby', -1], ['gb_basket', -1], ['gb_bowl', -1], ['gb_shoe', -1], ['gb_hat', -1], ['gb_ice', -1], ['gb_bottle', -1], ['gb_sponge', -1], ['gb_origami', 0], ['gb_rainp', 0], ['gb_lotus', 0], ['gb_wlotus', 0], ['gb_banana', 0], ['gb_melon', 0], ['gb_pump', 0], ['gb_peach', 0], ['gb_walnut', 0], ['gb_shell', 0], ['gb_teacup', 0], ['gb_tub', 0], ['gb_duck', 0], ['gb_frog', 0], ['gb_otter', 0], ['gb_capy', 0], ['gb_sailw', 0], ['gb_sailr', 0], ['gb_sails', 0], ['gb_lampb', 0], ['gb_flowerb', 0], ['gb_umb', 0], ['gb_raftf', 0], ['gb_catb', 0], ['gb_dog', 0], ['gb_donut', 0], ['gb_broke2', 0], ['gb_snowb', 0], ['gb_swan', 1], ['gb_bswan', 1], ['gb_pswan', 1], ['gb_turtle', 1], ['gb_whale', 1], ['gb_gondola', 1], ['gb_sailp', 1], ['gb_junk', 1], ['gb_cloudb', 1], ['gb_moonb', 1], ['gb_cake', 1], ['gb_sushi', 1], ['gb_icecr', 1], ['gb_bear', 1], ['gb_croc', 1], ['gb_piano', 1], ['gb_bathduck', 1], ['gb_lantf', 1], ['gb_teapot', 1], ['gb_shoe2', 1], ['gb_viking', 2], ['gb_titanic', 2], ['gb_liner', 2], ['gb_steam', 2], ['gb_dragonb', 2], ['gb_sub', 2], ['gb_hotair', 2], ['gb_sakura', 2], ['gb_ghost', 2], ['gb_candy', 2], ['gb_crown', 2], ['gb_island', 2], ['gb_phoenix', 3], ['gb_crystal', 3], ['gb_rainbow', 3], ['gb_starb', 3], ['gb_koi', 3], ['gb_palace', 3], ['gb_aurorab', 3], ['gb_galaxy', 4], ['gb_sundrag', 4], ['gb_dream', 4]];   /* ⛵ 12-23 밤 배 100가지 (index.html GBOAT 같은 순서 · 새 배는 끝에) */
const PG_POOL = [['pg_leaf', -1], ['pg_acorn', -1], ['pg_knit', -1], ['pg_bandana', -1], ['pg_strawb', 0], ['pg_frog', 0], ['pg_conch', 0], ['pg_glasses', 0], ['pg_sailor', 1], ['pg_mush', 1], ['pg_fishhat', 1], ['pg_crab', 2], ['pg_octo', 2], ['pg_lobster', 3], ['pg_jelly', 3], ['pg_whale', 4]];   /* 🐾 12-25 반려동물 꾸밈 뽑기 (index.html PGEAR 같은 순서 · 새 것은 끝에) */
const CG_BOX = { p: { pool: PG_POOL, price: 1e6, n: '반려동물 꾸밈 뽑기' }, c: { pool: CG_POOL.slice(0, 25), price: 3e5, n: '의자 뽑기' }, c2: { pool: CG_POOL.slice(25), price: 1e8, n: '고급 의자 뽑기' }, b: { pool: GB_POOL, price: 1e10, n: '배 뽑기' } };   /* 🎁 12-23 밤 조돌맹 「새 의자는 1억 · 배는 한 번 100억」 */
const CG_ID = new Set([...CG_POOL, ...GB_POOL, ...PG_POOL].map(q => q[0])), CG_W = [64, 26, 8, 1.6, .36, .04], CG_PRICE = 300000, CG_DUP = .3, CG_RESELL = .1;
function cgRoll(POOL) { POOL = POOL || CG_POOL; const w = CG_W.map((x, t) => POOL.some(q => q[1] + 1 === t) ? x : 0), sum = w.reduce((a, b) => a + b, 0); let r = Math.random() * sum, t = 0; for (; t < w.length - 1; t++) { r -= w[t]; if (r < 0) break; } const pool = POOL.filter(q => q[1] + 1 === t); return pool[Math.floor(Math.random() * pool.length)]; }
function cgPull(ws, me, m) { withLock(me.key, async () => {
  const s = me.save; if (!s) return; const now = Date.now(); if (now - (me.cgT || 0) < 600) return; me.cgT = now; const BX = CG_BOX[m.p] || CG_BOX.c, n = m.n === 10 ? 10 : 1, cost = BX.price * (n === 10 ? 9 : 1), have = Number(s.gold) || 0;
  if (have < cost) return send(ws, { t: 'cgr', note: '골드가 부족해요' });
  let back = 0; const got = []; for (let i = 0; i < n; i++) { const q = cgRoll(BX.pool); if (!q) continue; const nw = !ownsCos(s, q[0]); if (nw) giveCos(s, [q[0]]); else back += Math.floor(BX.price * CG_DUP); got.push([q[0], nw ? 1 : 0, q[1]]); }
  s.gold = have - cost + back; s.rev = (s.rev | 0) + 1; queueSave(me.key, s);
  send(ws, { t: 'cgr', got, dgold: back - cost, rev: s.rev });
  const best = got.reduce((a, g) => Math.max(a, g[2]), -1); const bt = m.p === 'b' ? '아주 귀한 배' : m.p === 'p' ? '아주 귀한 반려동물 꾸밈' : '아주 귀한 낚시 자리'; if (best >= 3 || (m.p === 'b' && best >= 2)) { broadcast({ t: 'big', g: 3, text: '🎁 ' + me.name + ' 님이 ' + BX.n + '에서 ' + bt + '를 만났어요' }); celeb(me, '🎁 ' + me.name + ' 님이 ' + BX.n + '에서 ' + bt + '를 만났어요', ws); }
}).catch(e => console.error('cg', e.message)); }
const DYE_P = 1 / 120, DYE_W = [62, 26, 9, 2.5, .45, .05], DYE_RESELL = 0.1;
/* 🎁 12-25 물결 보물 (조돌맹 「모두 드랍 · 서로 교환 · 등급 · 희소성」): 손으로 낚은 서버가 고른 물고기마다 TD_P · 종류 무게 TD_CW → 그 종류에서 아직 없는 것 중 등급 무게 TD_W
   V.tdx {id: [처음 찾은 이름, 때]} = 물결 보물관 (마을이 함께 채우는 도감) · 레전더리부터 마을 소식 · 시험 서버 TEST_TD=1이면 「보물」 이름은 늘 */
const TD_P = 1 / 30, TD_W = [60, 27, 9.5, 2.8, .65, .05], TD_CW = { bob: 30, rod: 26, fa: 14, tf: 8, ft: 8, ti: 10, hs: 4 }, TD_TN = ['소박', '레어', '에픽', '유니크', '레전더리', '미스틱'];
function tdxMark(me, id) { if (!V) return false; const X = V.tdx || (V.tdx = {}); if (X[id]) return false; X[id] = [me.name, Date.now()]; vMark(); broadcast({ t: 'tdx', id, n: me.name, t0: X[id][1] }); return true; }
function tdRoll(s, minT) {
  const own = id => ownsCos(s, id), cats = Object.keys(TD_CW).filter(k => (DROPS.items || []).some(q => q[1] === k && (q[2] | 0) >= (minT | 0) && !own(q[0]))); if (!cats.length) return null;
  let r = Math.random() * cats.reduce((a, k) => a + TD_CW[k], 0), cat = cats[0]; for (const k of cats) { r -= TD_CW[k]; if (r < 0) { cat = k; break; } }
  const pool = DROPS.items.filter(q => q[1] === cat && (q[2] | 0) >= (minT | 0) && !own(q[0])), w = TD_W.map((x, t) => pool.some(q => (q[2] | 0) === t) ? x : 0), sum = w.reduce((a, b) => a + b, 0); if (!sum) return null;
  let r2 = Math.random() * sum, t = 0; for (; t < w.length - 1; t++) { r2 -= w[t]; if (r2 < 0) break; }
  const P2 = pool.filter(q => (q[2] | 0) === t); const q = P2[Math.floor(Math.random() * P2.length)]; return q ? { id: q[0], T: t } : null;
}
function tdGive(ws, me, minT, why) {   /* 보상으로도 써요 (minT 등급 이상 하나) */
  const s = me.save; if (!s) return null; const q = tdRoll(s, minT); if (!q) return null; giveCos(s, [q.id]); s.rev = (s.rev | 0) + 1; queueSave(me.key, s);
  const first = tdxMark(me, q.id); if (ws) send(ws, { t: 'td', id: q.id, T: q.T, rev: s.rev, first: first ? 1 : 0, why: why || '' });
  if (q.T >= 4) { const tx = '🎁 ' + me.name + ' 님이 ' + TD_TN[q.T] + ' 보물을 건져 올렸어요'; broadcast({ t: 'big', g: 3, text: tx }); if (ws) celeb(me, tx, ws); }
  return q;
}
/* ---------- 🌑 12-25 그림자 마을 (조돌맹 「기묘한 이야기처럼 · 속도 제한 · 둘을 묶어서」)
   우물에 마을이 거꾸로 비치는 밤(KST 22시~새벽 2시)에 우물에서 손으로 낚으면 가끔 낚싯줄이 아래로 끌려가요 → 같은 맵의 「그림자 쪽」
   그림자 쪽에서 손으로 낚은 종은 그림자 도감(s.shdx) · 돈 · 확률은 그대로 · 빠르기 제한은 화면이 (보상이 없어서 서버 검사는 안 해요) ---------- */
const SHD_P = 1 / 5, SHD_TI = [[5, 't_shd1'], [30, 't_shd2'], [100, 't_shd3'], [300, 't_shd4'], [600, 't_shd5']];
const shdWin = () => !!process.env.TEST_SHD || (h => h >= 22 || h < 2)(kstH());
function shdHold(ws, me, f) { const s = me.save; if (!s) return;
  if (me.shd) { const d = s.shdx && typeof s.shdx === 'object' ? s.shdx : (s.shdx = {}); if (d[f]) return; d[f] = Date.now(); const n = Object.keys(d).length; let ti = null;
    for (const [k, t] of SHD_TI) if (n >= k && !ownsCos(s, t) && giveCos(s, [t]).length) ti = t; queueSave(me.key, s); send(ws, { t: 'shdx', f, n, ti }); return; }
  if (placeOf(f) === 30 && ((process.env.TEST_SHD && String(me.name).startsWith('그림자')) || (shdWin() && Math.random() < SHD_P))) { me.shdOk = Date.now(); send(ws, { t: 'shd_pull' }); } }
function shdMsg(ws, me, m) { const s = me.save;
  if (m.t === 'shd_in') { if (!me.admin && !(me.shdOk && Date.now() - me.shdOk < 10 * 60e3)) return send(ws, { t: 'shd_no' }); me.shdOk = 0; me.shd = 1; if (s) { s.shdv = (s.shdv | 0) + 1; queueSave(me.key, s); } return send(ws, { t: 'shd_ok', d: (s && s.shdx) || {}, v: s ? s.shdv : 1 }); }
  if (m.t === 'shd_out') { me.shd = 0; return send(ws, { t: 'shd_bye' }); }
  send(ws, { t: 'shd_info', d: (s && s.shdx) || {}, v: s ? s.shdv | 0 : 0, w: shdWin() }); }
function tdDrop(ws, me) { const s = me.save; if (!s) return; const test = process.env.TEST_TD && String(me.name).startsWith('보물'); if (!test && Math.random() >= TD_P * (dragonOn() ? DRG_X : 1)) return; tdGive(ws, me, 0); }
function dyeDrop(ws, me) {
  const s = me.save; if (!s) return; const test = process.env.TEST_DYE && String(me.name).startsWith('염색'); if (!test && Math.random() >= DYE_P * (dragonOn() ? DRG_X : 1)) return;
  const ids = Object.keys(DYE_T).filter(id => !ownsCos(s, id)); if (!ids.length) return;
  const w = DYE_W.map((x, t) => ids.some(id => DYE_T[id] === t) ? x : 0), sum = w.reduce((a, b) => a + b, 0); let r = Math.random() * sum, t = 0; for (; t < w.length - 1; t++) { r -= w[t]; if (r < 0) break; }
  const pool = ids.filter(id => DYE_T[id] === t), id = pool[Math.floor(Math.random() * pool.length)]; if (!id) return;
  const got = giveCos(s, [id]); if (!got.length) return; s.rev = (s.rev | 0) + 1; queueSave(me.key, s);
  tdxMark(me, id);
  send(ws, { t: 'oldbob', id, tier: t, rev: s.rev, dye: 1 });
  if (t >= 4) { broadcast({ t: 'big', g: 3, text: '🧴 ' + me.name + ' 님이 아주 드문 염색약을 건져 올렸어요' }); celeb(me, '🧴 ' + me.name + ' 님이 아주 드문 염색약을 건져 올렸어요', ws); }
}
function oldBob(ws, me) {
  const s = me.save; if (!s || Math.random() >= (process.env.TEST_OLDBOB && String(me.name).startsWith('옛찌') ? 1 : OLD_BOB_P * (hsBoost(me, 'loot') ? 8 : 1) * (dragonOn() ? DRG_X : 1))) return;   /* 12-19 🎁 보물 거품 포인트면 옛 찌 ×8 (장비가 없어져 효과가 없었어요) */   /* 시험 서버는 「옛찌」 이름만 늘 */
  const all = [...new Set(LOOK_IDS.bob.flat())].filter(id => id !== 'b_compass' && !DROP_BY[id] && Number(COS_PRICE[id]) > 0 && !ownsCos(s, id));
  if (!all.length) return;
  const tierOf = id => OLD_BOB_CUT.findIndex(c => Number(COS_PRICE[id]) <= c), tiers = OLD_BOB_W.map((w, i) => all.some(id => tierOf(id) === i) ? w : 0), sum = tiers.reduce((a, b) => a + b, 0);
  let r = Math.random() * sum, t = 0; for (; t < tiers.length - 1; t++) { r -= tiers[t]; if (r < 0) break; }
  const pool = all.filter(id => tierOf(id) === t); const id = pool[Math.floor(Math.random() * pool.length)]; if (!id) return;
  const got = giveCos(s, [id]); if (!got.length) return; s.rev = (s.rev | 0) + 1; queueSave(me.key, s);
  send(ws, { t: 'oldbob', id, tier: t, rev: s.rev });
  if (t >= 4) { broadcast({ t: 'big', g: 3, text: '🎣 ' + me.name + ' 님이 물속에 오래 가라앉아 있던 찌를 건져 올렸어요' }); celeb(me, '🎣 ' + me.name + ' 님이 아주 귀한 옛 찌를 건져 올렸어요', ws); }
}
function bdCosGive(key, s, id, why) { const got = giveCos(s, [id]); s.rev = (s.rev | 0) + 1; queueSave(key, s); const l = liveByKey(key); if (l) send(l[0], { t: 'cos_got', ids: got, quiet: 1, why, rev: s.rev }); }
async function bdBack(p, why) { if (!p.give) return; if (p.give[0] === 'c') { const s = await loadSave(p.by_key); if (s) bdCosGive(p.by_key, s, p.give[1], why); } else await changeBag(p.by_key, { [p.give[0]]: p.give[1] }, why); }
const fishSpec = a => a ? [a[0], a[1]] : null;

/* 🧭 12-25 플레이 기록 (조돌맹 「유저들의 행동 패턴을 기록하고 데이터를 쌓자 · 더 나은 게임을 위해」): DB 줄 '__behav' (V와 따로 · 사진첩처럼) · 운영자는 안 세요
   1분마다 접속한 이웃마다 하루 기록 {n 이름, m 켜 둔 분, h[24] 시간대, a 낚시 중 분, w 걸은 분, i 가만히 분, s 들어온 번, ss 머문 분들, c 손으로 낚은 수, z {낚시터: 수}, g+ 늘어난 골드, g- 줄어든 골드}
   + 처음 기록 ms {키: {n, t0, e {일: 때}}} (z2… 문 · e0… 동쪽 물가 · L5… 강화 · sd10… 손맛 도감 · c1/100/1000… 낚은 수 · r 첫 탈것) · 45일만
   ⚠️ 대화 글 · 기기 정보는 안 남겨요 · 게임 안 행동만 · 운영자 🏠 운영 「🧭 플레이 기록」에서만 봐요 ---------- */
const BHK = '__behav', BH_DAYS = 45; let BHV = null, BHD = 0;
async function bhLoad() { if (BHV) return BHV; try { let r = await db.get(BHK); if (!r) { await db.create(BHK, '플레이 기록', hashCode(crypto.randomBytes(12).toString('hex'))); r = { save: null }; } BHV = r.save && r.save.d ? r.save : { d: {}, ms: {} }; } catch (e) { BHV = BHV || { d: {}, ms: {} }; } BHV.ms = BHV.ms || {}; return BHV; }
function bhSave() { if (BHD) return; BHD = setTimeout(async () => { BHD = 0; try { const ks = Object.keys(BHV.d).sort(); while (ks.length > BH_DAYS) delete BHV.d[ks.shift()]; await db.save(BHK, BHV); } catch (e) { console.error('bh', e.message); } }, 20000); }
const bhOk = p => p && p.key && p.save && !p.admin && !ADMINS.has(p.key) && !String(p.key).startsWith('__');
function bhRec(p) { const d = kstDay(), D = BHV.d[d] || (BHV.d[d] = {}); const r = D[p.key] || (D[p.key] = { n: p.name, m: 0, h: Array(24).fill(0), a: 0, w: 0, i: 0, s: 0, ss: [], c: 0, z: {}, gp: 0, gm: 0 }); r.n = p.name; return r; }
function bhEv(p, k) { const M = BHV.ms[p.key] || (BHV.ms[p.key] = { n: p.name, t0: Date.now(), e: {} }); M.n = p.name; if (!M.e[k]) { M.e[k] = Date.now(); bhSave(); } }
function bhIn(p, isNew) { if (!p || !p.key || p.admin || ADMINS.has(p.key) || String(p.key).startsWith('__')) return; bhLoad().then(() => { const r = bhRec(p); r.s++; p.bhIn = Date.now(); if (isNew) { const M = BHV.ms[p.key] || (BHV.ms[p.key] = { n: p.name, t0: Date.now(), e: {} }); M.t0 = Date.now(); } bhSave(); }).catch(() => { }); }
function bhOut(p) { if (!bhOk(p) || !BHV || !p.bhIn) return; const r = bhRec(p); if (r.ss.length < 30) r.ss.push(Math.round((Date.now() - p.bhIn) / 6e4)); p.bhIn = 0; bhSave(); }
function bhHold(p, f) { if (!bhOk(p) || !BHV) return; const r = bhRec(p), z = placeOf(f); r.c++; r.z[z] = (r.z[z] | 0) + 1; p.bhH = Date.now(); const n = Object.values(BHV.d).reduce((a, D) => a + ((D[p.key] && D[p.key].c) | 0), 0); for (const t of [1, 10, 100, 500, 1000, 3000, 10000]) if (n >= t) bhEv(p, 'c' + t); }
function bhTick() { if (!BHV) return; const now = Date.now(), hr = new Date(now + 9 * 3600e3).getUTCHours(); let any = 0;
  for (const p of players.values()) { if (!bhOk(p)) continue; any = 1; const r = bhRec(p), s = p.save; r.m++; r.h[hr]++;
    const mv = p.bhX != null && Math.hypot(p.x - p.bhX, p.y - p.bhY) > 24; if (now - (p.bhH || 0) < 90e3) r.a++; else if (mv) r.w++; else r.i++; p.bhX = p.x; p.bhY = p.y;
    const g = Number(s.gold) || 0; if (p.bhG != null) { if (g > p.bhG) r.gp += g - p.bhG; else r.gm += p.bhG - g; } p.bhG = g;
    for (const z of zonesOf(s)) if (z > 1) bhEv(p, 'z' + z); if (Array.isArray(s.ez)) for (const e of s.ez) bhEv(p, 'e' + e);
    const L = (s.enh && s.enh.max) | 0; for (let k = 5; k <= L; k += 5) bhEv(p, 'L' + k); const sd = s.sdex ? Object.keys(s.sdex).length : 0; for (let k = 10; k <= sd; k += k < 100 ? 10 : 50) bhEv(p, 'sd' + k);
    if (s.ride && s.ride.own && Object.keys(s.ride.own).length) bhEv(p, 'r'); }
  if (any) bhSave(); }
setInterval(() => { bhLoad().then(bhTick).catch(() => { }); }, process.env.TEST_BH ? 5e3 : 60e3);   /* 시험 서버 TEST_BH=1은 5초마다 */
function bhRep(days) { const B = BHV || { d: {}, ms: {} }, ks = Object.keys(B.d).sort().slice(-Math.max(1, Math.min(BH_DAYS, days | 0 || 7))), P = {}, H = Array(24).fill(0), Z = {}, DAY = [];
  for (const d of ks) { let dm = 0, du = 0; for (const [k, r] of Object.entries(B.d[d] || {})) { const q = P[k] || (P[k] = { n: r.n, m: 0, a: 0, w: 0, i: 0, s: 0, ss: [], c: 0, gp: 0, gm: 0, days: 0, last: d, z: {} }); q.n = r.n; q.m += r.m; q.a += r.a; q.w += r.w; q.i += r.i; q.s += r.s; q.ss.push(...(r.ss || [])); q.c += r.c; q.gp += r.gp; q.gm += r.gm; q.days++; q.last = d; for (const z in r.z) { q.z[z] = (q.z[z] | 0) + r.z[z]; Z[z] = (Z[z] | 0) + r.z[z]; } (r.h || []).forEach((v, i) => H[i] += v); dm += r.m; du++; } DAY.push([d, du, dm]); }
  const people = Object.entries(P).map(([k, q]) => { const ss = q.ss.slice().sort((a, b) => a - b); const fz = Object.entries(q.z).sort((a, b) => b[1] - a[1])[0]; const M = B.ms[k]; return { n: q.n, m: q.m, a: q.a, w: q.w, i: q.i, s: q.s, med: ss.length ? ss[ss.length >> 1] : 0, c: q.c, gp: q.gp, gm: q.gm, days: q.days, last: q.last, fz: fz ? +fz[0] : 0, t0: M ? M.t0 : 0 }; }).sort((a, b) => b.m - a.m);
  const ms = Object.values(B.ms).map(M => ({ n: M.n, t0: M.t0, e: M.e })).sort((a, b) => (a.t0 || 0) - (b.t0 || 0));
  return { from: ks[0] || '', to: ks[ks.length - 1] || '', people, hours: H, zones: Z, days: DAY, ms }; }
/* 📊 12-23 쓰임 기록 (조돌맹 「기록만 일단 · 나중에 전체적으로 보게」): V.use {날짜: {키: [횟수, [사람 키]]}} · 30일만 · 운영자는 안 세요
   키: m:메시지(서버가 받은 행동) · w:창 제목 · p:장소 칩 (화면이 1분마다 'use'로 모아 보내요) · 운영자 op 'use' {days} → 'use_rep' */
const USE_SKIP = new Set(['pos', 'ping', 'hpos', 'save', 'use', 'cfh', 'hs_hit', 'cel_t', 'rt', 'skt']);
function useAdd(me, k, n) { if (!V || !me || !me.key || me.admin || ADMINS.has(me.key)) return; const U = V.use || (V.use = {}), d = kstDay(), D = U[d] || (U[d] = {}); const e = D[k] || (D[k] = [0, []]); e[0] += n; if (!e[1].includes(me.key) && e[1].length < 200) e[1].push(me.key);
  if (!useAdd.t || Date.now() - useAdd.t > 36e5) { useAdd.t = Date.now(); const ks = Object.keys(U).sort(); while (ks.length > 30) delete U[ks.shift()]; } vMark(); }
function useRep(days) { const U = (V && V.use) || {}, ks = Object.keys(U).sort().slice(-Math.max(1, Math.min(30, days | 0 || 7))), R = {}; for (const d of ks) for (const [k, e] of Object.entries(U[d] || {})) { const r = R[k] || (R[k] = { n: 0, u: new Set(), d: 0 }); r.n += e[0] | 0; for (const u of e[1] || []) r.u.add(u); r.d++; } return { from: ks[0] || '', to: ks[ks.length - 1] || '', rows: Object.entries(R).map(([k, r]) => [k, r.n, r.u.size, r.d]).sort((a, b) => b[2] - a[2] || b[1] - a[1]) }; }
function onMsg(ws, me, m) {
  try { if (m && typeof m.t === 'string' && !USE_SKIP.has(m.t)) useAdd(me, 'm:' + m.t.slice(0, 24), 1); } catch (e) { }
  switch (m.t) {
    case 'use': { if (m.v && typeof m.v === 'object') { let c = 0; for (const [k, n] of Object.entries(m.v)) { if (++c > 40) break; if (typeof k === 'string' && /^[wp]:/.test(k)) useAdd(me, k.slice(0, 36), Math.max(1, Math.min(50, n | 0))); } } return; }
    case 'look':
      me.look = cleanLook(m.look, me.save, me.color);
      broadcast({ t: 'look', id: me.id, look: me.look }, ws);
      if (rankCache.has(me.key)) rankSet(me.key, me.name, me.save && me.save.enh, me.look); break;
    case 'say': {
      const now = Date.now(), text = cleanText(m.text, 30);
      if (!text || now - me.sayT < 600) return; me.sayT = now;
      broadcast({ t: 'say', id: me.id, text }, ws); break;
    }
    case 'cerr': { const now = Date.now(); if (now - (me.ceT || 0) < 5000) break; me.ceT = now; CERRS.push({ at: now, n: me.name, w: cleanText(m.w || '', 10), m: cleanText(m.m || '', 140), s: String(m.s || '').slice(0, 200), v: cleanText(m.v || '', 10) }); while (CERRS.length > 60) CERRS.shift(); console.log('화면 오류', me.name, m.w, m.m, m.s); break; }   // 🐞 2026-11-17
    case 'skill': withLock(me.key, async () => { const s = me.save; if (!s) return; const k = String(m.k || ''), D = SKILLS[k]; if (!D) return;
      if (jobOf(s) !== D.job || !jobRank(s, D.job, D.node)) return send(ws, { t: 'skill_err', text: '이 기술은 ' + JOB_NAME[D.job] + '만 쓸 수 있어요' });
      const now = Date.now(), c = objOf(s, 'skc'), r = jrOf(s, D.job);
      let tgt = null; if (k === 'fort' || k === 'hex') { const nm = cleanText(m.to, 12); tgt = nm === me.name ? [ws, me] : liveByName(nm); if (!tgt) return send(ws, { t: 'skill_err', text: '그 친구가 지금 마을에 없어요' }); if (k === 'hex' && tgt[1] === me) return send(ws, { t: 'skill_err', text: '나에게 흉운은 보낼 수 없어요' }); }
      if (k === 'hex') { const d = kstDay(), hx = objOf(s, 'hexd'); if (hx.d !== d) { hx.d = d; hx.n = 0; } if ((hx.n | 0) >= Math.max(1, jobRank(s, 'pro', 'hex'))) return send(ws, { t: 'skill_err', text: '오늘 흉운은 다 보냈어요', k, used: true }); hx.n++; if (hx.n >= Math.max(1, jobRank(s, 'pro', 'hex'))) c[k] = d; }
      else if (D.daily) { if (c[k] === kstDay()) return send(ws, { t: 'skill_err', text: '오늘은 이미 썼어요. 내일 다시!', k, used: true }); c[k] = kstDay(); }
      else { const next = (c[k] | 0); if (now < next) return send(ws, { t: 'skill_err', text: Math.ceil((next - now) / 60000) + '분 뒤에 다시 쓸 수 있어요', k, next });
        c[k] = now + D.cd(s) * 60e3 * (r >= 3 ? .75 : 1); }   // 명장이면 쿨타임 25% 짧게
      const until = now + (D.dur ? D.dur(s) * 60e3 : 0), out = { t: 'skill_ok', k, until, next: D.daily ? 0 : c[k] };
      if (k === 'boom') { V.boom = { by: me.name, until }; vMark(); vSend(); broadcast({ t: 'news', text: '🔮 ' + me.name + ' 님의 대박 예보! ' + Math.round((until - now) / 60000) + '분 동안 마을 모두 희귀 이상 2배!' }); }
      if (k === 'shx') me.shx = until;
      if (k === 'cat') { s.dropx = until; out.note = '⚒️ 장비 사냥! ' + Math.round((until - now) / 60000) + '분 동안 사냥터 장비 · 주문서 드랍 2배'; }
      if (k === 'rage') s.huntx = until;
      if (k === 'fort' || k === 'hex' || k === 'fate') { const ey = jobRank(s, 'pro', 'eye'), bo = .2 * jobRank(s, 'pro', 'luck'); giveJxp(me.key, 'pro', k === 'fate' ? 40 : 15, null).catch(() => { });
        if (k === 'fate') { let n = 0; for (const [, p] of players) if (p.save && p.key) { fortGive(p.key, fortRoll([30, 45, 25, 0, 0]), me.name, bo).catch(() => { }); n++; } broadcast({ t: 'news', text: '🌟 별빛 예언자 ' + me.name + ' 님이 「운명의 별」을 띄웠어요! 마을 ' + n + '명 모두 좋은 운세 · 2시간' }); }
        else { const fk = k === 'hex' ? fortRoll([0, 0, 0, 60, 40]) : fortRoll([10 + ey * 4, 25 + ey * 4, 35, 20 - ey * 4, 10 - ey * 4]); fortGive(tgt[1].key, fk, me.name, k === 'hex' ? 0 : bo).catch(() => { });
          out.note = (k === 'hex' ? '🌧️ ' : '🔮 ') + (tgt[1] === me ? '나' : tgt[1].name + ' 님') + '의 운세 · 【' + FORT_NM[fk] + '】';
          if (tgt[1] !== me && (fk === 'dg' || fk === 'dh')) broadcast({ t: 'news', text: (fk === 'dg' ? '🌟 ' : '⛈️ ') + me.name + ' 님이 ' + tgt[1].name + ' 님의 운세를 봤더니… 【' + FORT_NM[fk] + '】!' }); } }
      queueSave(me.key, s); send(ws, out);
    }).catch(e => console.error('skill', e.message)); break;
    case 'farm_get': case 'farm_plant': case 'farm_harv': case 'farm_slot': case 'farm_cut': case 'farm_rp': case 'farm_buy': case 'farm_put': case 'farm_take': case 'farm_clear': withLock(me.key, async () => farmMsg(ws, me, m)).catch(e => console.error('farm', e.message)); break;
    case 'fort_npc': withLock(me.key, async () => {   /* 🔮 파도 할멈의 오늘의 운세 (2026-12-01 · 예전 별빛 예언자 대신 · 하루 한 번 · 나만) */
      const s = me.save; if (!s) return; const d = kstDay(); if (s.fortd === d) return send(ws, { t: 'news', text: '🔮 파도 할멈: 오늘 운세는 벌써 봤단다. 내일 또 오렴' });
      s.fortd = d; s.fort = { k: fortRoll([12, 28, 40, 15, 5]), until: Date.now() + FORT_MS, by: '파도 할멈', bo: 0 }; queueSave(me.key, s); send(ws, { t: 'fort', fort: s.fort, by: '파도 할멈' });   /* fortGive는 안에서 같은 잠금을 또 걸어서 여기선 바로 */
    }).catch(e => console.error('fort_npc', e.message)); break;
    case 'ark_put': send(ws, { t: 'news', text: '⛵ 물결호 키우기는 끝났어요 · 방주 효과는 이제 모두에게 늘 있어요' }); break;
    case 'ark_put_old': withLocks([me.key, '__ark'], async () => {
      const s = me.save; if (!s || !V) return; if (!vBoat) return send(ws, { t: 'news', text: '먼저 물결호를 만들어야 해요' });
      const A = arkOf(), need = ARK_NEED[A.st + 1], g = String(m.g || ''); if (!need || !need[g]) return;
      const allowed = ARK_GROUP[g] || [g], left = need[g] - (A.got[g] | 0); if (left <= 0) return send(ws, { t: 'news', text: '그 재료는 다 모였어요' });
      const d = {}; let n = 0;
      for (const [k, v] of Object.entries(m.items && typeof m.items === 'object' ? m.items : {})) { if (!allowed.includes(k)) continue; const t = Math.min(v | 0, left - n); if (t <= 0) continue; if (!hasKey(s, 'i:' + k, t)) return send(ws, { t: 'news', text: '가진 게 모자라요' }); d['i:' + k] = -t; n += t; }
      if (!n) return;
      await changeBag(me.key, d, '⛵ 물결호에 ' + n + '개 실었어요!');
      A.got[g] = (A.got[g] | 0) + n; A.dn[me.name] = (A.dn[me.name] | 0) + n; s.arkd = (s.arkd | 0) + n; queueSave(me.key, s);
      if (Object.keys(need).every(k => (A.got[k] | 0) >= need[k])) {
        A.st++; A.got = {}; broadcast({ t: 'news', text: '🎉⛵ 마을 모두의 힘으로 「' + ARK_NAME[A.st] + '」 완성!' });
        if (A.st >= 5) for (const key of rosterCache.keys()) { const sv = await loadSave(key); if (sv && (sv.arkd | 0) > 0) { const got = giveCos(sv, ['t_ark']); queueSave(key, sv); const l = liveByKey(key); if (l && got.length) send(l[0], { t: 'cos_got', ids: got }); } }
      }
      vMark(); vSend();
    }).catch(e => console.error('ark_put', e.message)); break;
    case 'ship_claim': withLock('__ship', async () => {
      const s = me.save; if (!s || !V) return; const L = shipsOf();
      if (shipIdx(me.key) >= 0) return send(ws, { t: 'ships', ships: shipPub() });
      let i = L.findIndex(x => !x); const now = Date.now();
      if (i < 0) i = L.findIndex(x => x && !liveByKey(x.key) && now - (x.t || 0) > SHIP_IDLE);
      if (i < 0) return send(ws, { t: 'news', text: '빈 꽃배가 없어요 · 7일 넘게 안 온 사람의 배가 비면 받을 수 있어요' });
      L[i] = { key: me.key, name: me.name, at: 'v', t: now, st: 0, gd: shipSnapOf(s) }; vMark();
      send(ws, { t: 'ship_ok', ships: shipPub() }); broadcast({ t: 'ships', ships: shipPub() }, ws);
      broadcast({ t: 'news', text: '🌷 ' + me.name + ' 님이 모두의 정원에 자리를 잡았어요!' });
    }).catch(e => console.error('ship_claim', e.message)); break;
    case 'ship_sail': {
      const i = shipIdx(me.key), at = m.at === 'i' ? 'i' : 'v'; if (i < 0) break; const x = V.ships[i]; if (x.at === at) break;
      if (at === 'i' && !vBoat) { send(ws, { t: 'news', text: '마을 물결호가 있어야 안개 섬 뱃길을 알아요' }); break; }
      const now = Date.now(); if (now - (x.st || 0) < SHIP_SAIL_MS) { send(ws, { t: 'news', text: '⛵ 돛을 다시 펴려면 ' + Math.ceil((SHIP_SAIL_MS - (now - x.st)) / 60000) + '분 기다려요' }); break; }
      x.at = at; x.st = now; vMark();
      send(ws, { t: 'ship_sail', at, ships: shipPub() }); broadcast({ t: 'ships', ships: shipPub() }, ws);
      broadcast({ t: 'news', text: at === 'i' ? '🌫️⛵ ' + me.name + ' 님의 꽃배가 꽃을 싣고 안개 섬으로 떠났어요' : '🏘️⛵ ' + me.name + ' 님의 꽃배가 마을 꽃배 부두로 돌아왔어요' });
      break;
    }
    case 'cmp_get': cmpGet(ws, me); break;
    case 'rank_get': { const k = String(m.k || ''), r = rankOf(k, me); if (r) send(ws, Object.assign({ t: 'rank', k }, r)); break; }
    case 'trust_buy': withLock(me.key, async () => {
      const s = me.save, id = String(m.id || ''), cost = TRUST_SHOP[id]; if (!s || !cost) return;   // 옛 화면용: 이제 도토리로 사요
      const own = (s.cos && s.cos.own) || []; if (own.includes(id)) return send(ws, { t: 'rq_err', msg: '이미 가지고 있어요' });
      const md = s.med || (s.med = { n: 0, tot: 0, d: kstDay(), t: 0 }); if ((md.n | 0) < cost) return send(ws, { t: 'rq_err', msg: '도토리가 모자라요 (' + cost + ')' });
      md.n -= cost; const got = giveCos(s, [id]); queueSave(me.key, s); send(ws, { t: 'cos_got', ids: got }); send(ws, { t: 'med', med: medPub(s), why: '🌰 도토리 교환 완료!' });
    }).catch(e => console.error('trust_buy', e.message)); break;
    case 'mstar': withLock(me.key, async () => {   // 명장 ★: 명장(4000) 다음부터 2000마다 · 강화권 +3 · 안개 조각 +2
      const s = me.save, job = jobOf(s); if (!s || !job) return; const x = s.job.xp && s.job.xp[job] | 0, st = x >= 4000 ? Math.floor((x - 4000) / 2000) : 0;
      const mst = s.mst && typeof s.mst === 'object' ? s.mst : (s.mst = {}), got = mst[job] | 0; if (st <= got) return; const n = Math.min(20, st - got); mst[job] = st;
      const e = enhOf(s), out = []; enhDaily(e, out); e.tk = Math.min(ENH.TK_MAX, e.tk + 3 * n); out.push('⭐ 명장 ★' + st + '! 강화권 +' + 3 * n + ' · 안개 조각 +' + 2 * n);
      await changeBag(me.key, { 'i:shard': 2 * n }, null); queueSave(me.key, s); sendEnh(ws, me, { note: out }); send(ws, { t: 'mst', mst });
      broadcast({ t: 'news', text: '⭐ ' + me.name + ' 님이 「명장 ★' + st + ' ' + JOB_NAME[job] + '」에 올랐어요!' }, ws);
    }).catch(e => console.error('mstar', e.message)); break;
    case 'cos_buy': case 'cos_sell': withLock(me.key, async () => {   /* 🎀 12-08 밤 치장 사기 · 되팔기 (조돌맹): 값은 서버 표 COS_PRICE (cos_price.json · 화면 COS와 consistency가 맞춰 봐요) · 되팔기는 서버가 알고 있는 것(산 것 · 받은 것 = cosg)만 · 반값 */
      const s = me.save; if (!s) return; const id = String(m.id || ''), p = Math.floor(Number(COS_PRICE[id]) || 0);   /* 값이 21억을 넘어요 · |0 쓰면 안 돼요 */ const c = s.cos && typeof s.cos === 'object' ? s.cos : (s.cos = {}); c.own = Array.isArray(c.own) ? c.own : [];
      const no = text => send(ws, { t: 'cosr', id, note: text });
      if (id.startsWith('cb_')) return no(m.t === 'cos_buy' ? '나만의 찌는 대장간 찌 공방에서 만들어요' : '세상에 하나뿐인 찌라 상점엔 못 팔아요 · 게시판이나 판매 부스에서 이웃에게 팔 수 있어요');
      if (m.t === 'cos_buy' && me.admin) {   /* 🛠️ 12-25 조돌맹 「운영자 계정은 뭐든 사고 뭐든 되게」: 운영자는 낚시 · 뽑기로만 나오는 치장도 바로 · 골드 없이 */
        if (c.own.includes(id)) return no('이미 가지고 있어요'); if (!p) return no('그런 치장은 없어요');
        giveCos(s, [id]); if (isRodId(id)) s.rdur = rdMaxOf(s); s.rev = (s.rev | 0) + 1; queueSave(me.key, s);
        return send(ws, { t: 'cosr', id, buy: 1, dgold: 0, rev: s.rev, rd: isRodId(id) ? s.rdur : undefined });
      }
      if (!p) return no('상점에서 파는 치장이 아니에요');
      if (m.t === 'cos_buy') {
        if (DYE_T[id] != null) return no('염색약은 낚시로만 만나요');
        if (XC_HAT.has(id)) return no('크리스마스 낚시로만 만나는 모자예요');
        if (CG_ID.has(id)) return no('뽑기로만 만나는 치장이에요');
        if (/^rg_/.test(id)) return no('탈것 꾸미기는 이제 팔지 않아요');
        if (DROP_BY[id]) return no('낚시로만 만나는 보물이에요');   /* 12-25 조돌맹 */
        if (c.own.includes(id)) return no('이미 가지고 있어요');
        const have = Number(s.gold) || 0; if (have < p) return no('골드가 부족해요');
        const isRod = isRodId(id);   /* 🔧 12-19 조돌맹 「낚싯대를 새로 샀으면 수리 안 해도 되는데」: 새 낚싯대는 새것 (내구도 가득) */
        s.gold = have - p; giveCos(s, [id]); if (Array.isArray(s.cbd)) s.cbd = s.cbd.filter(x => x !== id); if (isRod) { /* 새 낚싯대는 새것 — 다만 처음 사는 낚싯대만 · 지금 수리비보다 비싼 낚싯대일 때만 (싼 걸 사고팔아 수리비를 아끼는 편법 막기) */ const rb = Array.isArray(s.rdb) ? s.rdb : (s.rdb = []), first = !rb.includes(id); if (first) rb.push(id); const RM = rdMaxOf(s), d0 = s.rdur == null ? RM : Math.max(0, Math.min(RM, Number(s.rdur) || 0)); s.rdur = (first && p >= (RM - d0) * rfUnit(s)) ? RM : d0; } s.rev = (s.rev | 0) + 1; queueSave(me.key, s); await flushSave(me.key);
        return send(ws, { t: 'cosr', id, buy: 1, dgold: -p, rev: s.rev, rd: isRod ? s.rdur : undefined });
      }
      const g = Array.isArray(s.cosg) ? s.cosg : [];
      if (!c.own.includes(id)) return no('가지고 있지 않아요');
      if (!g.includes(id)) return no('예전에 산 치장은 되팔 수 없어요');
      const back = Math.floor(p * (DYE_T[id] != null || XC_HAT.has(id) || DROP_BY[id] ? DYE_RESELL : CG_ID.has(id) ? CG_RESELL : COS_RESELL)); c.own = c.own.filter(x => x !== id); s.cosg = g.filter(x => x !== id);
      const L = c.look || {}; for (const k in L) if (L[k] === id) L[k] = k === 'hat' ? 'nohat' : k === 'o' ? 'tee' : k === 'rod' ? 'bamboo' : k === 'bob' ? 'basicbob' : '';
      if (isRodId(id) && s.rdur != null) s.rdur = Math.min(Number(s.rdur) || 0, rdMaxOf(s));
      s.gold = (Number(s.gold) || 0) + back; s.rev = (s.rev | 0) + 1; queueSave(me.key, s); await flushSave(me.key);
      return send(ws, { t: 'cosr', id, sell: 1, dgold: back, rev: s.rev, rd: isRodId(id) ? s.rdur : undefined });
    }).catch(e => console.error('cos', e.message)); break;
    case 'brag': {   // 유니크 이상 치장을 사면 마을에 자랑 (가진 것만 · 같은 건 한 번만)
      const id = String(m.id || ''), own = (me.save && me.save.cos && me.save.cos.own) || [], c = BRAG[id]; if (!c || !own.includes(id)) return;
      const b = me.bragged || (me.bragged = new Set()); if (b.has(id)) return; b.add(id);
      broadcast({ t: 'news', text: c[0] + ' ' + me.name + ' 님이 ' + c[1] + ' 「' + c[2] + '」을(를) 손에 넣었어요!' }); break;
    }
    case 'aq_buy': case 'aq_on': case 'cos_up': case 'pv_buy': case 'pv_list': spendMsg(ws, me, m); break;
    case 'home_get': case 'home_list': case 'home_like': case 'home_buy': case 'home_set': homeMsg(ws, me, m); break;
    case 'shq': shinyAsk(ws, me, m); break;
    case 'shok': shinyOk(ws, me, m); break;
    case 'shx_buy': case 'bait_buy': withLock(me.key, async () => { const s = me.save; if (!s) return; const id = m.t === 'shx_buy' ? 'b_shx' : String(m.id || ''), pr = BAIT_SHOP[id]; if (!pr) return; const n = [1, 5, 10].includes(m.n) ? m.n : 1, g = pr * n; if (!hasKey(s, 'g', g)) return send(ws, { t: 'ev_err', text: '골드가 모자라요' });
      await changeBag(me.key, { g: -g, ['i:' + id]: n }, '🪱 미끼'); }).catch(e => console.error('bait', e.message)); break;
    case 'st_q': case 'st_lounge': case 'st_get': case 'st_score': case 'st_cfg': case 'st_event': case 'st_buy': stMsg(ws, me, m); break;
    case 'isl_get': case 'isl_list': case 'isl_like': case 'isl_gb': case 'isl_buy': case 'isl_set': case 'isl_gbdel': case 'isl_koi': case 'isl_pics': case 'isl_cast': case 'isl_reel': islMsg(ws, me, m); break;
    case 'sh_sell': withLock(me.key, async () => {   // 가방 반짝 칸의 반짝 물고기 팔기: 보통의 10배 × 낚싯대 판매가
      const s = me.save, id = m.id | 0; if (!s || !validFish(id)) return; const b = objOf(s, 'shb'); if (!((b[id] | 0) > 0)) return send(ws, { t: 'news', text: '가방에 그 반짝 물고기가 없어요' });
      b[id]--; const g = Math.round(((isMyth(id) || isUlt(id)) ? fishSell(id) * SH_MY : fishPrice(id) * 25) * enhSell(s.enh && s.enh.lv));   // 반짝은 25배 · 신화 · 초월 반짝은 보통 파는 값의 2배 (12-17 · 25배면 무한 하나가 325억이었어요)
      await changeBag(me.key, { g }, null); send(ws, { t: 'shb', shb: b, sold: id, g });
    }).catch(e => console.error('sh_sell', e.message)); break;
    case 'flag_get': { const now = Date.now(); if (now - (me.fgT || 0) < 1500) return; me.fgT = now; send(ws, Object.assign(flagsMsg(), { t: 'flagc', b: flagBoard() })); break; }
    case 'hof_get': { const now = Date.now(); if (now - (me.hofT || 0) < 1500) return; me.hofT = now; send(ws, { t: 'hof', f: (V && V.hof || []).slice(0, 20), wf: (V && Array.isArray(V.wfHist) ? V.wfHist : []).slice(0, 20).map(h => ({ w: h.w, n: h.n, len: h.len, id: h.id })) }); break; }
    case 'cst': case 'trs': case 'thset': { const s = me.save; if (!s) return; const now = Date.now(); if (now - (me.thT || 0) < 800) return; me.thT = now; const id = String(m.id || '');
      if (m.t === 'thset') { const q = thCountS(s); if (q.n < 7 || !TH_TI[q.t]) return; const ti = 't_th_' + q.t; if (ownsCos(s, ti)) return; const got = giveCos(s, [ti]); if (got.length) { queueSave(me.key, s); send(ws, { t: 'cos_got', ids: got }); broadcast({ t: 'big', g: 4, text: TH_TI[q.t].split(' ')[0] + ' ' + me.name + ' 님이 「' + TH_TI[q.t].slice(TH_TI[q.t].indexOf(' ') + 1) + '」 세트를 모두 갖췄어요!' }); } return; }
      const re = m.t === 'cst' ? /^cst_(dr|pi|kn|st|sa|cr|ga|pg|cd|ic|mu|co|tr)$/ : /^trs_(dr|pi|kn|st|sa|cr|ga)$/; if (id && !((re.test(id) || (m.t === 'trs' && CG_ID.has(id) && /^sk_/.test(id))) && ownsCos(s, id))) return; s[m.t] = id; queueSave(me.key, s);
      if (m.t === 'cst') { const F = flagOf(); let ch = 0; if (F) for (const z in F.o) if (F.o[z].k === me.key && (F.o[z].cs || '') !== id) { F.o[z].cs = id; ch = 1; } if (ch) { vMark(); broadcast(flagsMsg()); } }
      else { for (const q of ['s', 'b']) { const e = V && V.trc && V.trc[me.key + ':' + q]; if (e) { e.sk = trsKey(id); vMark(); } } try { broadcast({ t: 'trc', list: trcPub() }); } catch (e) { } }
      break; }
    case 'sflag': { const s = me.save; if (!s) return; const id = String(m.id || ''); if (id && !(SFLAGS.includes(id) && ownsCos(s, id))) return; s.sflag = id; queueSave(me.key, s); const F = flagOf(); let ch = 0; if (F) for (const z in F.o) if (F.o[z].k === me.key && F.o[z].sf !== id) { F.o[z].sf = id; ch = 1; } if (ch) { vMark(); broadcast(flagsMsg()); } break; }
    case 'rt': {   // 🎫 입질 표 (2026-12-07)
      if (!me.save) break; const now = Date.now(); if (now - (me.rtT || 0) < 700) break; me.rtT = now; me.rtc = 1;
      if ((m.z | 0) >= 40) {   /* ☁️ 구름 호수: 그 호수에 사는 구름 물고기 무게로 등급을 정해요 · 희귀부터는 표 (me.ctk) */
        const sp = String(m.sp || '').slice(0, 1), w = [0, 0, 0, 0, 0]; for (const F of CEL_FISH) if (F[2].indexOf(sp) >= 0) w[F[1]] += [50, 28, 14, 6, 2][F[1]];
        let x = Math.random() * w.reduce((a, b) => a + b, 0), t = 0; for (let i = 0; i < 5; i++) { x -= w[i]; if (x <= 0) { t = i; break; } }
        me.ctk = me.ctk || [0, 0, 0, 0, 0]; if (t >= 2) me.ctk[t] = Math.min(2, (me.ctk[t] | 0) + 1); send(ws, { t: 'rt', q: m.q | 0, r: t, m: 0 }); break; }
      const r = rtRoll(me, me.save, m), tk = me.save.rtk && typeof me.save.rtk === 'object' ? me.save.rtk : (me.save.rtk = {});
      if (r.r === 3) tk.h = Math.min(RT_CAP.h, (tk.h | 0) + 1); if (r.r === 4) tk.l = Math.min(RT_CAP.l, (tk.l | 0) + 1); if (r.m) tk.m = Math.min(RT_CAP.m, (tk.m | 0) + 1);
      me.rtLast = r.r; me.rtT = Date.now(); me.rtMy = r.m ? 1 : 0; let f = -1; if (Array.isArray(m.p)) { me.rtp = 1; f = spPick(m.z | 0, r.r, m); if (f >= 0) me.spPick = [f, ...(me.spPick || [])].slice(0, 2); }
      send(ws, { t: 'rt', q: m.q | 0, r: r.r, m: r.m, f }); break;
    }
    case 'hold': {   // 잡은 물고기를 머리 위로 번쩍 (친구들 화면에도) · 놓치면 털썩
      const now = Date.now(); if (now - (me.holdT || 0) < 700) return; me.holdT = now;
      if (m.miss) { if ((me.rtLast | 0) >= 2) me.pity = { r: me.rtLast, n: 2 }; broadcast({ t: 'hold', id: me.id, miss: 1 }, ws); break; }   /* 놓친 등급은 다음 두 번 1.6배 (화면 F.mpity와 같아요) */
      const f = m.f | 0; if (!validFish(f)) return; const c = ['small', 'mid', 'big', 'giant'].includes(m.c) ? m.c : 'mid';
      const picked = !!(me.spPick && me.spPick.includes(f));
      if (me.spPick && me.spPick.includes(f)) { (me.spOk || (me.spOk = new Set())).add(f); me.spPick = me.spPick.filter(x => x !== f); if (me.spOk.size > 300) me.spOk = new Set([...me.spOk].slice(-150)); }   /* 🐟 서버가 고른 물고기를 낚았어요 */
      try { trcCatch(me, f, c, !!m.sh); } catch (e) { }   // 🎣 낚시 자리의 흔적
      if (m.fc === 1 && !me.admin && me.save) { const RM = rdMaxOf(me.save), d = me.save.rdur == null ? RM : Math.max(0, Math.min(RM, me.save.rdur | 0)); me.save.rdur = Math.max(0, d - 1); }
      if (m.fc === 1 && me.save) { const sv = me.save, L = (sv.cos && sv.cos.look) || {}, rid = typeof L.rod === 'string' && L.rod ? L.rod : 'bamboo'; const rc = sv.rdc && typeof sv.rdc === 'object' ? sv.rdc : (sv.rdc = {}); if (rid.length < 40 && (rc[rid] || Object.keys(rc).length < 200)) rc[rid] = Math.min(1e7, (rc[rid] | 0) + 1); }   /* 🪵 12-20 손때 묻은 낚싯대: 낚싯대마다 손으로 낚은 수 (보존 목록 rdc · 화면 rdcN) */   /* 🔧 12-14 낚싯대 내구도 (화면 rdWear와 같아요 · 저장 보존 목록 rdur) */
      if (m.fc === 1) try { flagCatch(me, f, !!m.sh); } catch (e) { }   /* 🚩 손으로 낚은 것만 */
      if (m.fc === 1) try { spotCatch(me); } catch (e) { }   /* 🪧 같은 자리 1000마리 (숨김) */
      if (m.fc === 1 && picked) try { oldBob(ws, me); } catch (e) { }
      if (m.fc === 1 && picked) try { dyeDrop(ws, me); } catch (e) { }
      if (m.fc === 1 && picked) try { tdDrop(ws, me); } catch (e) { }
      if (m.fc === 1 && picked) try { shdHold(ws, me, f); } catch (e) { }   /* 🌑 12-25 그림자 마을 */
      if (m.fc === 1 && picked && placeOf(f) === 29) try { swbDrop(ws, me); } catch (e) { }
      if (m.fc === 1 && picked) try { xtDrop(ws, me); } catch (e) { }
      if (m.fc === 1 && picked) try { nyDrop(ws, me); } catch (e) { }
      if (m.fc === 1 && picked) try { mfAdd(ws, me, m.f | 0); } catch (e) { }
      if (m.fc === 1) try { bhHold(me, m.f | 0); } catch (e) { }   /* 🧭 플레이 기록 */   /* 🐟 이달의 큰 물고기 */   /* 🎆 12-25 불꽃 씨앗 */
      if (m.fc === 1 && picked) try { brgDrop(ws, me); } catch (e) { }
      if (m.fc === 1 && picked) try { mpDrop(ws, me); } catch (e) { }   /* 🏞️ 12-25 모두의 물가 재료 */   /* 🌉 12-25 떠내려온 판자 */
      if (m.fc === 1 && picked) try { xcDrop(ws, me); } catch (e) { }   /* 🎁 12-24 크리스마스 소장품 */   /* 🎄 12-23 트리 장식 */   /* 🫧 12-23 샘물 한 병 */   /* 🎣 12-14 옛 찌 낚기 */
      /* 🌈 12-24: 모임 물때 골드 보너스 없앰 (조돌맹 「돈을 억지로 벌게끔 하는 기능은 없애」) */
      if (m.fc === 1) try { snowRoll(ws, me); } catch (e) { }   /* ❄️ 12-16 눈결정 */
      if (m.fc === 1) try { const rr = fishRar(f), g = m.sh ? 1 : rr >= 4 ? 2 : rr >= 3 && Math.random() < .25 ? 1 : 0; if (g) sfAdd(ws, me, g, '🌠 별의 조각 +' + g + (m.sh ? ' (반짝)' : ' (전설)')); } catch (e) { }   /* 🌠 손으로 낚은 반짝 · 전설 */
      broadcast({ t: 'hold', id: me.id, f, len: Math.max(1, Math.min(9999, m.len | 0)), c, sh: !!m.sh, nw: !!m.nw, pf: !!m.pf, bt: !!m.bt, x2: Math.min(3, m.x2 | 0), wl: !!m.wl, vr: Array.isArray(m.vr) ? [m.vr[0] | 0, String(m.vr[1] || '').slice(0, 12)] : null, ln: String(m.ln || '').replace(/[<>]/g, '').slice(0, 40) }, ws); break;
    }
    case 'wow': {   // 친구가 든 물고기에 '우와!'
      const now = Date.now(); if (now - (me.wowT || 0) < 1200) return; me.wowT = now; const l = liveById(m.id); if (!l || l[1].key === me.key) return;
      broadcast({ t: 'wow', id: me.id, to: l[1].id, name: me.name }, ws); break;
    }
    case 'emo': {
      const now = Date.now(); if (!EMOTES.includes(m.k) || now - me.emoT < 350) return; me.emoT = now;
      broadcast({ t: 'emo', id: me.id, k: m.k }, ws); break;
    }
    /* ----- 게시판 (접속 시간이 달라도 됨: 줄 물고기는 교환소가 맡아 둠) ----- */
    case 'bd_list': boardTo(ws, me.key); break;
    case 'bth_get': case 'bth_set': case 'bth_title': case 'bth_add': case 'bth_del': case 'bth_off': bthMsg(ws, me, m); break;
    case 'bth_buy': bthBuy(ws, me, m); break;
    case 'bd_post': withLock(me.key, async () => {
      const kind = m.kind === 'want' ? 'want' : 'give', give = m.give || null, want = m.want || null;
      if (!bdGive(give) || !bdWant(want) || (kind === 'give' && !give) || (kind === 'want' && !want)) return send(ws, { t: 'bd_err', msg: '글 내용이 이상해요' });
      if (!give && !want) return send(ws, { t: 'bd_err', msg: '줄 것이나 받을 것을 골라 주세요' });
      if (want && want[0] === 'g') { if (!give) return send(ws, { t: 'bd_err', msg: '골드는 물고기나 치장과 바꿔요' }); const cap = bdGoldCap(give); if (want[1] > cap) return send(ws, { t: 'bd_err', msg: '골드는 ' + cap.toLocaleString() + '까지 받을 수 있어요' }); }
      const isCos = give && give[0] === 'c';
      if (isCos) { const s = me.save || {}; if (!ownsCos(s, give[1]) || !(Array.isArray(s.cosg) && s.cosg.includes(give[1]))) return send(ws, { t: 'bd_err', msg: '올릴 수 없는 치장이에요 (상점에서 산 것 · 받은 것만)' });
        if (Array.isArray(s.cbd) && s.cbd.includes(give[1])) return send(ws, { t: 'bd_err', msg: '게시판에서 받은 치장은 다시 올릴 수 없어요' }); }
      if (want && want[0] === 'g' && bdgLeft(me.save) <= 0) return send(ws, { t: 'bd_err', msg: '골드를 받는 거래는 하루 ' + BD_GDAY + '번까지예요' });
      const myMax = POST_MAX_EACH + jobRank(me.save, 'mer', 'slot');
      if (posts.filter(p => p.by_key === me.key).length >= myMax) return send(ws, { t: 'bd_err', msg: '글은 ' + myMax + '개까지 올릴 수 있어요' });
      if (posts.length >= POST_MAX_ALL) return send(ws, { t: 'bd_err', msg: '게시판이 꽉 찼어요. 조금 뒤에 올려 주세요' });
      if (give && !isCos && !has(me.save, give[0], give[1])) return send(ws, { t: 'bd_err', msg: '가방에 그 물고기가 부족해요' });
      const p = { id: crypto.randomUUID(), by_key: me.key, by_name: me.name, kind, give: fishSpec(give), want: fishSpec(want), note: cleanText(m.note, 20), created_at: new Date().toISOString() };
      try { await db.addPost(p); } catch (e) { console.error('글 저장 실패', e.message); return send(ws, { t: 'bd_err', msg: '게시판에 저장하지 못했어요' }); }
      posts.unshift(p);
      if (isCos) bdCosTake(me.key, me.save, give[1], '게시판에 맡겼어요');
      else if (give) await changeBag(me.key, { [give[0]]: -give[1] }, '게시판에 물고기를 맡겼어요');
      boardTo(ws, me.key);
    }).catch(e => { console.error('bd_post', e.message); send(ws, { t: 'bd_err', msg: '처리하지 못했어요' }); }); break;
    case 'bd_del': withLock(me.key, async () => {
      const i = posts.findIndex(p => p.id === m.id && p.by_key === me.key);
      if (i < 0) return send(ws, { t: 'bd_err', msg: '이미 없어진 글이에요' });
      const p = posts.splice(i, 1)[0];
      await db.delPost(p.id);
      await bdBack(p, '글을 내리고 맡긴 것을 돌려받았어요');
      boardTo(ws, me.key);
    }).catch(e => { console.error('bd_del', e.message); send(ws, { t: 'bd_err', msg: '처리하지 못했어요' }); }); break;
    case 'bd_take': {
      const p0 = posts.find(p => p.id === m.id);
      if (!p0) { send(ws, { t: 'bd_err', msg: '이미 누가 가져갔어요' }); break; }
      if (p0.by_key === me.key) { send(ws, { t: 'bd_err', msg: '내가 쓴 글이에요' }); break; }
      withLocks([me.key, p0.by_key], async () => {
        const i = posts.findIndex(p => p.id === m.id);
        if (i < 0) return send(ws, { t: 'bd_err', msg: '이미 누가 가져갔어요' });
        const p = posts[i];
        if (!postOk(p)) return send(ws, { t: 'bd_err', msg: '예전 규칙으로 쓴 글이라 받을 수 없어요 (곧 내려가요)' });
        const wg = p.want && p.want[0] === 'g', gc = p.give && p.give[0] === 'c';
        if (wg && (Number(me.save && me.save.gold) || 0) < p.want[1]) return send(ws, { t: 'bd_err', msg: '골드가 부족해요' });
        if (p.want && !wg && !has(me.save, p.want[0], p.want[1])) return send(ws, { t: 'bd_err', msg: '가방에 그 물고기가 부족해요' });
        if (gc && ownsCos(me.save, p.give[1])) return send(ws, { t: 'bd_err', msg: '이미 가지고 있는 치장이에요' });
        if (wg) { const ps = await loadSave(p.by_key); if (ps && bdgLeft(ps) <= 0) return send(ws, { t: 'bd_err', msg: '글쓴이가 오늘 골드 거래를 다 했어요 · 내일 다시 와 주세요' }); }
        posts.splice(i, 1); await db.delPost(p.id);
        const d = {};
        if (p.want) d[wg ? 'g' : p.want[0]] = -p.want[1];
        if (p.give && !gc) d[p.give[0]] = (d[p.give[0]] | 0) + p.give[1];
        if (Object.keys(d).length) await changeBag(me.key, d, '거래 완료!');
        if (gc) { const s2 = me.save; s2.cbd = (Array.isArray(s2.cbd) ? s2.cbd : []).filter(x => x !== p.give[1]).concat([p.give[1]]).slice(-300); bdCosGive(me.key, s2, p.give[1], '거래 완료!'); }
        if (p.want) await changeBag(p.by_key, sv => { if (wg) { const t = kstDay(); sv.bdg = sv.bdg && sv.bdg.d === t ? { d: t, n: (sv.bdg.n | 0) + 1 } : { d: t, n: 1 }; } return [{ [wg ? 'g' : p.want[0]]: p.want[1] }, false]; });
        addMail(p.by_key, me.name + ' 님이 「' + (p.kind === 'give' ? '드려요' : '구해요') + '」 글에 응했어요!' + (p.want ? (wg ? ' 골드가' : ' 물고기가') + ' 가방에 들어왔어요.' : ''));
        boardTo(ws, me.key);
      }).catch(e => { console.error('bd_take', e.message); send(ws, { t: 'bd_err', msg: '처리하지 못했어요' }); });
      break;
    }
    /* ----- 직접 교환 (같이 있을 때) ----- */
    case 'tr_req': {
      const o = liveById(m.to);
      if (!o || o[1] === me || o[1].tr || me.tr) return send(ws, { t: 'tr_no', msg: '지금은 교환할 수 없어요' });
      { const H = o[1].hp_; if (H && Date.now() - H.at < 6000) return send(ws, { t: 'tr_no', msg: '⚔️ ' + o[1].name + ' 님은 지금 사냥 중이에요 · 나중에 신청해요' }); }   // 2026-11-16: 사냥 중엔 교환 신청을 받지 않아요
      { const now = Date.now(), k = 'trq_' + o[1].key; me.trq = me.trq || {}; if (now - (me.trq[k] || 0) < 30000) return send(ws, { t: 'tr_no', msg: '같은 친구에게는 30초 뒤에 다시 신청할 수 있어요' }); me.trq[k] = now; }
      send(o[0], { t: 'tr_req', from: me.id, name: me.name }); break;
    }
    case 'tr_ans': {
      const o = liveById(m.from); if (!o) break;
      const [ows, op] = o;
      if (!m.ok || op.tr || me.tr) { send(ows, { t: 'tr_no', msg: me.name + ' 님이 ' + (m.busy ? '지금 바빠요' : '교환을 거절했어요') }); break; }
      const T = { a: [ows, op], b: [ws, me], offer: new Map([[op.id, {}], [me.id, {}]]), ok: new Set() };
      op.tr = me.tr = T;
      send(ows, { t: 'tr_open', with: me.id, name: me.name }); send(ws, { t: 'tr_open', with: op.id, name: op.name }); break;
    }
    case 'tr_offer': withLock(me.key, () => {
      const T = me.tr; if (!T) return;
      const it = {}, src = m.items && typeof m.items === 'object' ? m.items : {};
      for (const k in src) {
        const t = keyKind(k), n = Math.min(t === 'g' ? 1e9 : 9999, Math.floor(Number(src[k]) || 0)); if (!t || n <= 0) continue;
        const cap = t === 'g' ? Math.floor(Number(me.save && me.save.gold) || 0) : t === 'i' ? itemsOf(me.save)[k.slice(2)] | 0 : invOf(me.save)[+k] | 0;
        const v = Math.min(n, cap); if (v > 0) it[k] = v;
      }
      if (Object.keys(it).length > 30) return;
      T.offer.set(me.id, it); T.ok.clear(); trState(T);
    }); break;
    case 'tr_ok': {
      const T = me.tr; if (!T) break;
      if (m.ok) T.ok.add(me.id); else T.ok.delete(me.id);
      if (T.ok.size < 2) { trState(T); break; }
      const [aws, A] = T.a, [bws, B] = T.b;
      withLocks([A.key, B.key], async () => {
        if (A.tr !== T || B.tr !== T) return;
        const oa = T.offer.get(A.id), ob = T.offer.get(B.id);
        const rule = tradeRule(oa, ob);
        if (rule) { T.ok.clear(); trState(T); for (const w of [aws, bws]) send(w, { t: 'bd_err', msg: rule }); return; }
        const fine = Object.keys(oa).every(k => hasKey(A.save, k, oa[k])) && Object.keys(ob).every(k => hasKey(B.save, k, ob[k]));
        if (!fine) { T.ok.clear(); trState(T); for (const w of [aws, bws]) send(w, { t: 'bd_err', msg: '가방이 바뀌어서 다시 확인해 주세요' }); return; }
        const da = {}, dbb = {};
        for (const k in oa) { da[k] = (da[k] | 0) - oa[k]; dbb[k] = (dbb[k] | 0) + oa[k]; }
        for (const k in ob) { dbb[k] = (dbb[k] | 0) - ob[k]; da[k] = (da[k] | 0) + ob[k]; }
        A.tr = B.tr = null;
        const ra = applyInv(A.save, da), rb = applyInv(B.save, dbb);
        queueSave(A.key, A.save); queueSave(B.key, B.save);
        await Promise.all([flushSave(A.key), flushSave(B.key)]);
        send(aws, { t: 'tr_done', d: da, rev: ra }); send(bws, { t: 'tr_done', d: dbb, rev: rb });
        for (const [from, to, o] of [[A, B, oa], [B, A, ob]]) for (const k in o) { const it = keyKind(k) === 'i' ? k.slice(2) : ''; if (it && MAKER[it] && jobOf(from.save) === MAKER[it]) await tagMaker(to.key, it, from.name, o[k]); }
        console.log('교환', A.name, JSON.stringify(oa), '↔', B.name, JSON.stringify(ob));
      }).catch(e => console.error('tr_ok', e.message));
      break;
    }
    case 'tr_cancel': endTrade(me, me.name + ' 님이 교환을 그만뒀어요'); break;
    /* ----- 낚싯대 강화 룰렛 ----- */
    case 'prof_set': { if (!me.save) return; const s = me.save, cl = (v, n) => String(v == null ? '' : v).replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim().slice(0, n);   /* 👤 실명 · 🏘️ 이웃 마을 (2026-11-24) */
      const out = [];
      if (m.rn != null) { const v = cl(m.rn, 10); if (v.length < 2) return send(ws, { t: 'news', text: '실명은 두 글자 이상 적어 주세요' }); if (s.rn && !me.admin) return send(ws, { t: 'news', text: '실명은 한 번 정하면 운영자만 바꿀 수 있어요' }); s.rn = v; out.push('👤 실명을 「' + v + '」(으)로 정했어요'); }
      if (m.vg != null) { const v = cl(m.vg, 8); if (s.vgt && Date.now() - s.vgt < 3600e3 && !me.admin) return send(ws, { t: 'news', text: '🏘️ 이웃 마을은 1시간에 한 번 바꿀 수 있어요' }); s.vg = v; s.vgt = Date.now(); out.push(v ? '🏘️ 이웃 마을: ' + v : '🏘️ 이웃 마을을 비웠어요'); }
      s.rev = (s.rev | 0) + 1; queueSave(me.key, s); send(ws, { t: 'prof_ok', rn: s.rn || '', vg: s.vg || '', rev: s.rev, note: out }); break; }
    case 'diy_get': case 'diy_make': case 'diy_hide': diyMsg(ws, me, m); break;
    case 'vrt_get': { const s = me.save || {}; send(ws, { t: 'vrt', n: s.vrt | 0 }); break; }
    case 'upd_rw': {   /* 🏠 12-26 조돌맹 「게임하다 갑자기 업데이트 눌러야 하면 보상으로 마을 귀환권 1개」 · 예전 버전에서 새로고침한 화면만 · 새 버전마다 한 번 */
      const s = me.save; if (!s) break; const v = String(m.v || '').slice(0, 20);
      if (!v || v === BUILD || s.urt === BUILD) { send(ws, { t: 'vrt', n: s.vrt | 0 }); break; }
      s.urt = BUILD; s.vrt = Math.min(9, (s.vrt | 0) + 1); me.dirty = true; send(ws, { t: 'vrt', n: s.vrt, got: 1 }); break; }
    case 'vrt_use': { const s = me.save; if (!s) break; if ((s.vrt | 0) < 1) { send(ws, { t: 'vrt', n: 0, err: 1 }); break; }
      s.vrt = (s.vrt | 0) - 1; me.dirty = true; send(ws, { t: 'vrt', n: s.vrt, use: 1 }); break; }
    case 'lit_clean': {   /* 🐱 12-19 고양이 화장실은 마을에 하나 (조돌맹 「각자 화면에만 · 공유가 안 돼」) · 2시간마다 더러워져요 · 치운 사람 · 때는 모두에게 */
      if (!V) break; const L = V.lit || {}, now = Date.now();
      if (now - (+L.t || 0) < 2 * 3600e3) { send(ws, { t: 'lit', t0: +L.t || 0, by: L.by || '' }); break; }
      V.lit = { t: now, by: me.name }; vMark(); broadcast({ t: 'lit', t0: now, by: me.name }, ws); send(ws, { t: 'lit', t0: now, by: me.name, mine: 1 }); break;
    }
    case 'spec_get': specGet(ws, me); break;
    case 'tree_shake': try { treeShake(ws, me, m); } catch (e) { console.error('tree', e.message); } break;
    case 'vl_claim': case 'vl_put': case 'vl_del': case 'vl_visit': case 'vl_gb': case 'vl_gb_get': case 'vl_leave': try { vgMsg(ws, me, m); } catch (e) { console.error('vl', e.message); } break;
    case 's1hof': return send(ws, { t: 's1hof', h: V && V.s1hof || null });
    case 'bk_get': case 'bk_put': bkMsg(ws, me, m); break;
    case 'bun_get': case 'bun_put': bunMsg(ws, me, m); break;
    case 'mp_get': case 'mp_put': case 'mp_undo': case 'mp_fish': case 'mp_fdel': case 'mp_name': case 'mp_vote': try { mpMsg(ws, me, m); } catch (e) { console.error('mp', e.message); } break;
    case 'trc_note': try { trcNote(ws, me, m); } catch (e) { } break;
    case 'race_get': case 'race_go': case 'race_end': case 'race_quit': try { raceMsg(ws, me, m); } catch (e) { console.error('race', e.message); } break;
    case 'brg_get': case 'brg_put': try { brgMsg(ws, me, m); } catch (e) { console.error('brg', e.message); } break;
    case 'mf_get': send(ws, mfPub(me.name)); break;
    case 'cb_get': case 'cb_plant': case 'cb_water': try { cbMsg(ws, me, m); } catch (e) { console.error('cb', e.message); } break;
    case 'snm_get': case 'snm_push': case 'snm_put': try { snmMsg(ws, me, m); } catch (e) { console.error('snm', e.message); } break;
    case 'park_get': case 'park_put': case 'park_take': try { parkMsg(ws, me, m); } catch (e) { console.error('park', e.message); } break;
    case 'pot_get': case 'pot_put': case 'pot_eat': try { potMsg(ws, me, m); } catch (e) { console.error('pot', e.message); } break;
    case 'ny_get': case 'ny_put': try { nyMsg(ws, me, m); } catch (e) { console.error('ny', e.message); } break;
    case 'xt_get': case 'xt_put': case 'xt_take': try { xtMsg(ws, me, m); } catch (e) { console.error('xt', e.message); } break;   /* 🎄 12-23 */
    case 'keep_gift': keepGift(ws, me, m); break;
    case 'kw_get': send(ws, kwPub()); break;
    case 'xc_get': case 'xg_put': case 'xg_deal': xcMsg(ws, me, m); break;
    case 'sto_get': case 'sto': stoMsg(ws, me, m); break;
    case 'shd_in': case 'shd_out': case 'shd_get': try { shdMsg(ws, me, m); } catch (e) { console.error('shd', e.message); } break;
    case 'tdx_get': send(ws, { t: 'tdx', a: (V && V.tdx) || {} }); break;
    case 'tor_get': case 'tor_put': case 'tor_take': torMsg(ws, me, m); break;
    case 'lan_get': case 'lan_put': lanMsg(ws, me, m); break;
    case 'ice_doodle': try { iceDoodle(ws, me, m); } catch (e) { } break;
    case 'ice_hold': try { iceHold(ws, me, m); } catch (e) { } break;
    case 'mega': try { megaMsg(ws, me, m); } catch (e) { } break;   /* 📢 12-23 확성기 */
    case 'idd_del': { if (!V || !V.idd || !V.idd[me.name]) break; const E = V.idd[me.name], i = m.i | 0; if (i < 0 || i >= E.l.length) break; E.l.splice(i, 1); if (!E.l.length) delete V.idd[me.name]; vMark(); broadcast({ t: 'idd', n: me.name, e: V.idd[me.name] || null }); break; }
    case 'rod_fix': withLock(me.key, async () => {   /* 🔧 12-14 낚싯대 수리 · 골드는 서버가 빼요 */
      const s = me.save; if (!s) return; const RM = rdMaxOf(s), d = s.rdur == null ? RM : Math.max(0, Math.min(RM, s.rdur | 0));
      if (d >= RM) return send(ws, { t: 'rdur', d });
      const bn = me.admin ? 0 : (() => { const P = V.pave || {}; let n = 0; for (const k in P) { const q = P[k]; if (Array.isArray(q) && q.length && !q.includes(me.key)) n++; } return n; })(), bx = bn >= 10 ? 4 : bn >= 6 ? 3 : bn >= 3 ? 2 : bn >= 1 ? 1.5 : 1;   /* 12-23 뒤따르는 물결 (index.html behindX와 같아요) */
      const cost0 = Math.ceil((RM - d) * rfUnit(s) / bx), cost = m.far ? Math.ceil(cost0 * 1.3) : cost0, have = Number(s.gold) || 0; if (have < cost) return send(ws, { t: 'rdur', d, note: '골드가 모자라요 (' + cost.toLocaleString() + ')' });
      s.gold = have - cost; s.rdur = RM; s.rev = (s.rev | 0) + 1; queueSave(me.key, s); await flushSave(me.key);
      return send(ws, { t: 'rdur', d: RM, dgold: -cost, rev: s.rev, ok: 1 });
    }).catch(e => console.error('rod', e.message)); break;
    case 'ez_get': case 'ez_open': withLock(me.key, async () => {   /* 🗺️ 동쪽 물가 열기 (2026-12-02) */
      const s = me.save; if (!s) return; const ez = Array.isArray(s.ez) ? s.ez.filter(r => Number.isInteger(r) && r >= 0 && r < EZ_G.length) : [];
      if (m.t === 'ez_get') return send(ws, { t: 'ez', ez });
      const r = m.r | 0; if (r < 0 || r >= EZ_G.length || ez.includes(r)) return send(ws, { t: 'ez', ez });
      const no = text => send(ws, { t: 'ez', ez, note: text });
      if ((r < 6 || r === 7) && !zonesOf(s).includes(6)) return no('🌫️ 안개 섬을 먼저 다녀와야 해요');
      if (r > 0 && r < 6 && !ez.includes(r - 1)) return no('🗺️ 앞 물가부터 차례로 열어요');
      if (r === 7 && !ez.includes(5)) return no('🌌 하늘 낚시터는 🐚 산호 군도 다음이에요');
      if (r >= 17 && !f5Open() && !me.admin) return no('🌫️ 아직 안개가 짙어서 건널 수 없어요');
      if (r >= 8) { if (!zonesOf(s).includes(6)) return no('🌫️ 안개 섬을 먼저 다녀와야 해요'); if (!ez.includes(ezPrev(r))) return no(r === 8 ? '🏞️ 깊은 호수는 🌌 하늘 낚시터 다음이에요' : '🗺️ 앞 물가부터 차례로 열어요'); const q = EZ_SD[r]; if (q && ezSdN(s, r) < q[1]) return no('🐟 앞 낚시터 물고기를 손으로 ' + q[1] + '종 만나야 해요'); }   /* ☁️ 6(구름 문)은 골드만 · 사냥 · 농사로만 노는 사람도 (2026-12-02) */
      const g = Math.round(EZ_G[r] * paveF('e' + r, me.key)), have = Number(s.gold) || 0; if (have < g) return no('골드가 모자라요 (' + g.toLocaleString() + ')');
      s.gold = have - g; s.ez = ez.concat([r]); s.rev = (s.rev | 0) + 1; queueSave(me.key, s); await flushSave(me.key); try { paveSync(me.key, s); } catch (e) { }
      if (r === 4) broadcast({ t: 'news', text: '🗺️ ' + me.name + ' 님이 동쪽 땅의 물가를 모두 열었어요' });
      return send(ws, { t: 'ez', ez: s.ez, dgold: -g, rev: s.rev, open: r });
    }).catch(e => console.error('ez', e.message)); break;
    case 'ride_get': case 'ride_pull': case 'ride_on': case 'ride_fav': case 'ride_gift': case 'ride_buy': withLock(me.key, async () => {   /* 🐾 탈것 · 🐴 2026-12-02 저녁: 뽑기는 축제 광장 「탈것 마구간」에서 · 뽑으면 모두에게 ride_show (마구간 위에 결과가 떠요 · RLOG 최근 12번) */
      const s = me.save; if (!s) return; const r = rideOf(s), out = [];
      if (me.admin && RIDES.some(q => (r.own[q[0]] | 0) < 5)) { for (const q of RIDES) r.own[q[0]] = 5; queueSave(me.key, s); }   /* 🛠️ 2026-12-02 조돌맹: 운영자는 미리 둘러보기용으로 탈것 12종 모두 ★5 (용 · 구름 고래는 물 위도) */
      if (m.t === 'ride_on') { const id = String(m.id || ''); if (r.on && !(id && r.own[id])) r.last = r.on; r.on = id && r.own[id] ? id : ''; if (r.on) r.last = r.on; if (m.fav != null) r.fav = m.fav && r.own[m.fav] ? String(m.fav) : ''; queueSave(me.key, s); lookChanged(ws, me); return send(ws, { t: 'ride', ride: r }); }   /* 12-07: 최근 탄 것 r.last · 기본 탈것 r.fav (빠른 타기 버튼) */
      if (m.t === 'ride_fav') { const id = String(m.id || ''); r.fav = id && r.own[id] ? id : ''; queueSave(me.key, s); return send(ws, { t: 'ride', ride: r }); }
      if (m.t === 'ride_gift') {   /* 손맛 도감 30 · 100 · 200 · 400종 선물 (한 번씩) */
        const fl = s.farm ? s.farm.lv | 0 : 0, hl = s.hu ? s.hu.lv | 0 : 0, n = sdN(s);   /* 🌾 농장 Lv6 · ⚔️ 용사 Lv8도 첫 탈것 (낚시만 길이 아니에요 · 2026-12-01) */ for (const k of Object.keys(RIDE_GIFT)) { if (n < +k || r.g[k]) continue; r.g[k] = 1; const v = RIDE_GIFT[k];
          if (v === 'tk' || v === 'tk3') { const kk = me.key, mt = v === 'tk3' ? 2 : 1, kn = k; setTimeout(() => tdGift(kk, mt, '📖 손맛 도감 ' + kn + '종'), 500); }
          else { r.own[v] = Math.max(1, r.own[v] | 0); out.push('🐌 손맛 도감 ' + k + '종! 첫 탈것 「달팽이 껍질차」가 찾아왔어요 · 느리지만 건물도 넘어가요'); } }
        if (n >= 10 && !r.g.b1) { r.g.b1 = 1; const got = giveCos(s, ['b_pebble']); if (got.length) { send(ws, { t: 'cos_got', ids: got, quiet: 1 }); out.push('🎣 손맛 도감 10종! 첫 레어 찌 「조약돌 찌」가 왔어요 · 치장 상점 찌 칸에서 끼워 봐요'); } }   /* 첫 찌 선물 (2026-12-08) */
        const cn = Object.keys(s.celd || {}).filter(k => s.celd[k] > 0).length;
        for (const k of Object.keys(RIDE_CEL)) { const g = 'c' + k; if (cn < +k || r.g[g]) continue; r.g[g] = 1; { const kk = me.key, kn = k; setTimeout(() => tdGift(kk, 2, '☁️ 구름 도감 ' + kn + '종'), 700); } }
        if (cn >= RIDE_CEL_ALL && !r.g.cw) { r.g.cw = 1; r.own.cloudw = Math.max(1, r.own.cloudw | 0); out.push('☁️ 구름 도감을 모두 채웠어요! 구름 고래가 노래하며 내려왔어요 · 신화 탈것 「구름 고래」'); broadcast({ t: 'big', text: '☁️🐋 ' + me.name + ' 님의 구름 도감이 가득 찼어요 · 구름 고래가 마을로 내려왔어요' }); }
        if (V && V.wend && V.wend[me.key] && !r.g.dr) { r.g.dr = 1; r.own.dragon = Math.max(1, r.own.dragon | 0); out.push('🐉 할아버지의 일지를 끝까지 채웠어요 · 정원 위로 별빛 용이 날아올랐어요 · 신화 탈것 「별빛 용」'); broadcast({ t: 'big', text: '🐉 ' + me.name + ' 님의 등불 곁으로 별빛 용이 날아왔어요' }); }
        if (out.length) queueSave(me.key, s); return send(ws, { t: 'ride', ride: r, note: out });
      }
      if (m.t === 'ride_buy') return send(ws, { t: 'ride', ride: r, note: ['천상 탈것은 이제 뽑기에서 아주 드물게 만나요'] });   /* 12-21 밤: 골드로 사기 없앰 · 이미 데려온 건 그대로 */
      if (m.t === 'ride_buy') {   /* ✦ 천상 탈것: 앞 것부터 차례로 · 서버가 골드를 빼요 */
        const i = RIDE_SKY.findIndex(q => q[0] === m.id); if (i < 0) return;
        if (r.own[m.id]) return send(ws, { t: 'ride', ride: r, note: ['이미 함께하고 있어요'] });
        if (i > 0 && !r.own[RIDE_SKY[i - 1][0]]) return send(ws, { t: 'ride', ride: r, note: ['앞 천상 탈것부터 차례로 데려와요'] });
        const cost = RIDE_SKY[i][1], g = Number(s.gold) || 0; if (g < cost) return send(ws, { t: 'ride', ride: r, note: ['골드가 모자라요 (' + cost.toLocaleString() + ')'] });
        s.gold = g - cost; s.rev = (s.rev | 0) + 1; r.own[m.id] = 1; queueSave(me.key, s); await flushSave(me.key);
        broadcast({ t: 'big', text: '✦ ' + me.name + ' 님이 천상 탈것을 데려왔어요 · ' + (i + 1) + '번째 천상' });
        return send(ws, { t: 'ride', ride: r, got: [{ id: m.id, t: 6, dup: false, st: 1 }], dgold: -cost, rev: s.rev, log: RLOG });
      }
      if (m.t === 'ride_pull') {
        const n = m.n === 100 ? 100 : m.n === 10 ? 10 : 1, useTk = !!m.tk;   /* 12-21 밤: 100번 뽑기 (90번 값) */ let cost = 0;
        if (useTk) { if (r.tk < n) return send(ws, { t: 'ride', ride: r, note: ['뽑기권이 모자라요'] }); r.tk -= n; }
        else { cost = n === 100 ? RIDE_PRICE * 90 : n === 10 ? RIDE_PRICE * 9 : RIDE_PRICE; const g = Number(s.gold) || 0; if (g < cost) return send(ws, { t: 'ride', ride: r, note: ['골드가 모자라요 (' + cost.toLocaleString() + ')'] }); s.gold = g - cost; s.rev = (s.rev | 0) + 1; }
        const got = []; for (let i = 0; i < n; i++) got.push(rideRoll(r));
        queueSave(me.key, s); await flushSave(me.key);
        const best = got.reduce((a, b) => b.t > a.t ? b : a, got[0]);
        if (best.t >= 7) { broadcast({ t: 'big', text: '🌙 ' + me.name + ' 님이 뽑기에서 꿈결 탈것을 만났어요!' }); celeb(me, '🌙 ' + me.name + ' 님이 꿈결 탈것을 만났어요', ws); }
        else if (best.t >= 6) { broadcast({ t: 'big', text: '✦ ' + me.name + ' 님이 뽑기에서 천상 탈것을 만났어요!' }); celeb(me, '✦ ' + me.name + ' 님이 천상 탈것을 만났어요', ws); }
        else if (best.t >= 4) broadcast({ t: 'news', text: (best.t >= 5 ? '🌌 ' : '✨ ') + me.name + ' 님이 ' + (best.t >= 5 ? '신화' : '전설') + ' 탈것을 만났어요!' });
        { const ev = { n: me.name, g: (n > 10 ? got.slice().sort((a, b) => b.t - a.t).slice(0, 10) : got).map(x => [x.id, x.t]), c: n, at: Date.now() }; RLOG.unshift(ev); if (RLOG.length > 12) RLOG.pop(); broadcast(Object.assign({ t: 'ride_show' }, ev), ws); }
        return send(ws, { t: 'ride', ride: r, got, dgold: -cost, rev: s.rev, log: RLOG });
      }
      send(ws, { t: 'ride', ride: r, log: RLOG });
    }); break;
    case 'cus_set': { return send(ws, { t: 'news', text: '👑 1위의 응원은 없어졌어요' }); if (!champ || champ.key !== me.key) return send(ws, { t: 'news', text: '👑 강화 1위만 정할 수 있어요' }); const v = m.v | 0; if (v < 0 || v > 3) return; const d = kstDay(); V.cus = V.cus || {}; if (V.cus.d === d && !me.admin) return send(ws, { t: 'news', text: '👑 응원 세기는 하루에 한 번 바꿀 수 있어요' });
      V.cus.v = v; V.cus.d = d; vMark(); broadcast(cusPub()); broadcast({ t: 'news', text: '👑 강화 1위 ' + me.name + ' 님이 응원 세기를 「' + CUS_NM[v] + '」(으)로 정했어요' }); break; }
    case 'cbl': { return send(ws, { t: 'news', text: '👑 1위의 축복은 없어졌어요' }); if (!champ || champ.key !== me.key) return send(ws, { t: 'news', text: '👑 강화 1위만 쓸 수 있어요' }); const d = kstDay(); if (V.cbl && V.cbl.d === d && !me.admin) return send(ws, { t: 'news', text: '👑 축복은 하루에 한 번이에요' });
      V.cbl = { n: me.name, k: me.key, u: Date.now() + CBL_MS, d }; vMark(); broadcast(cusPub()); broadcast({ t: 'big', text: '👑✨ ' + me.name + ' 님의 축복! 1시간 동안 마을 모두에게 반짝 · 월척 · 행운이 함께해요' });
      if (me.save && !ownsCos(me.save, 't_bking')) { const got = giveCos(me.save, ['t_bking']); queueSave(me.key, me.save); if (got.length) send(ws, { t: 'cos_got', ids: got }); } break; }
    case 'enh_try': withLock(me.key, async () => {
      if (!me.save) return send(ws, { t: 'enh', err: '잠시 뒤에 다시 해 주세요' });
      const e = enhOf(me.save), out = []; enhDaily(e, out); if (!e.star) e.star = 0; if (!e.fl) e.fl = 0;
      const mode = m.mode === 'gamble' ? 'gamble' : 'safe', n = Math.max(1, Math.min(10, m.n | 0)), rolls = [], from = e.lv; let gold = 0, err = '', thank = 0;
      for (let i = 0; i < n; i++) {
        const cuN = !!enhCU(e.lv), r = enhRoll(e, 'safe', (Number(me.save.gold) || 0));
        if (r.err) { err = r.err; break; }
        if (cuN && (r.k === 'up' || r.k === 'jack')) thank++;
        if (r.cost) { me.save.gold = (Number(me.save.gold) || 0) - r.cost; gold += r.cost; }
        rolls.push({ k: r.k, ds: r.ds, sure: r.sure, to: r.to, sm: r.smith ? 1 : 0 });
      }
      if (!rolls.length) return sendEnh(ws, me, { err });
      const extra = { rolls, from, to: e.lv, mode };
      if (gold) { me.save.rev = (me.save.rev | 0) + 1; extra.dgold = -gold; extra.rev = me.save.rev; }
      queueSave(me.key, me.save); sendEnh(ws, me, extra);
      try { enhFirst(me, from, e.lv); } catch (er) { }
      lookChanged(ws, me); rankSet(me.key, me.name, e, me.look);
      if (thank && champ && champ.key !== me.key) champThank(thank * (cusOf() >= 3 ? 2 : 1));
      if (e.lv > from && e.lv >= 10) broadcast({ t: 'news', text: (thank && champ && champ.key !== me.key ? '👑 ' + champ.name + ' 님의 응원으로 ' : '✨ ') + me.name + ' 님이 낚싯대 +' + e.lv + ' 강화에 성공했어요!' }, ws);
    }).catch(e => console.error('enh_try', e.message)); break;
    case 'enh_rank': send(ws, { t: 'enh_rank', list: rankTop() }); break;
    case 'giant': {   // 👑 거대 개체 자랑 (+5 낚싯대부터)
      const now = Date.now(); if (now - (me.gtT || 0) < 20000) return; me.gtT = now;
      const nm = cleanText(m.name, 16), len = Math.max(1, Math.min(9999, m.len | 0)); if (!nm) return;
      broadcast({ t: 'news', text: '👑 ' + me.name + ' 님이 거대 ' + nm + '(' + len + 'cm)을(를) 낚았어요!' }, ws); break;
    }
    /* ----- 마을 의뢰판 ----- */
    case 'rq_list': reqList(me).then(r => send(ws, r)).catch(e => console.error('rq_list', e.message)); break;
    case 'rq_post': withLock(me.key, async () => {
      const s = me.save, item = String(m.item || ''), n = Math.max(1, Math.min(20, m.n | 0)), pay = Math.max(0, Math.min(1e8, m.pay | 0));
      if (!s || !MAKER[item]) return send(ws, { t: 'rq_err', msg: '의뢰할 수 없는 물건이에요' });
      if ((Number(s.gold) || 0) < pay) return send(ws, { t: 'rq_err', msg: '골드가 모자라요' });
      if (reqsOf(s).length >= REQ_MAX) return send(ws, { t: 'rq_err', msg: '의뢰는 ' + REQ_MAX + '개까지 올릴 수 있어요' });
      if (pay) await changeBag(me.key, { g: -pay }, null);
      reqsOf(me.save).push({ id: crypto.randomUUID(), item, n, pay, at: Date.now() }); queueSave(me.key, me.save);
      send(ws, { t: 'rq_ok', text: '📜 의뢰를 올렸어요' + (pay ? ' · 의뢰비 ' + pay + '골드는 교환소가 맡아 둬요' : '') });
      for (const [w, p] of players) { if (w === ws) continue; const mk = jobOf(p.save) === MAKER[item];
        send(w, { t: 'news', text: mk ? '🔥 ' + JOB_NAME[MAKER[item]] + ' 님, 마을이 찾아요! ' + me.name + ' 님이 ' + ITEM_NAME[item] + ' ×' + n + '을(를) 찾아요' + (pay ? ' (의뢰비 ' + pay.toLocaleString() + '골드)' : '') : '📜 ' + me.name + ' 님이 ' + ITEM_NAME[item] + ' ×' + n + '을(를) 구해요' + (pay ? ' · ' + pay.toLocaleString() + '골드' : '') }); }
    }).catch(e => console.error('rq_post', e.message)); break;
    case 'rq_del': withLock(me.key, async () => {
      const r = reqsOf(me.save || {}), i = r.findIndex(q => q.id === m.id); if (i < 0) return send(ws, { t: 'rq_err', msg: '이미 없는 의뢰예요' });
      const q = r.splice(i, 1)[0]; if (q.pay) await changeBag(me.key, { g: q.pay }, '의뢰를 내리고 의뢰비를 돌려받았어요'); else queueSave(me.key, me.save);
      send(ws, { t: 'rq_ok', text: '의뢰를 내렸어요' });
    }).catch(e => console.error('rq_del', e.message)); break;
    case 'rq_take': (async () => {
      const owner = await findReq(m.id); if (!owner) return send(ws, { t: 'rq_err', msg: '이미 누가 해결했어요' });
      if (owner === me.key) return send(ws, { t: 'rq_err', msg: '내 의뢰예요' });
      await withLocks([me.key, owner], async () => {
        const os = await loadSave(owner), r = reqsOf(os), i = r.findIndex(q => q.id === m.id); if (i < 0) return send(ws, { t: 'rq_err', msg: '이미 누가 해결했어요' });
        const q = r[i], pro = jobOf(me.save) === MAKER[q.item];   // 직업 4.0: 가진 사람 누구나 · 그 직업이면 숙련도 +60 · 신뢰 2배
        if (!hasReqItem(me.save, q.item, q.n)) return send(ws, { t: 'rq_err', msg: '가진 게 모자라요' });
        r.splice(i, 1); queueSave(owner, os);
        await changeBag(me.key, Object.assign(reqDelta(q.item, -q.n), q.pay ? { g: q.pay } : {}), '📜 의뢰 해결!' + (q.pay ? ' 의뢰비 +' + q.pay + '골드' : ''));
        await changeBag(owner, reqDelta(q.item, q.n), '📜 ' + me.name + ' 님이 의뢰한 ' + ITEM_NAME[q.item] + ' ×' + q.n + '을(를) 보내 줬어요!');
        if (!liveByKey(owner)) addMail(owner, me.name + ' 님이 의뢰한 ' + ITEM_NAME[q.item] + ' ×' + q.n + '을(를) 보내 줬어요!');
        await tagMaker(owner, q.item, me.name, q.n);
        const ms = me.save, ac = (pro ? 2 : 1) * Math.max(1, Math.min(5, Math.ceil(q.n / 2))); await medAdd(me.key, ac, null, true); queueSave(me.key, ms);
        send(ws, { t: 'rq_ok', solved: true, text: '📜 ' + ((rosterCache.get(owner) || {}).name || '') + ' 님의 부탁을 해결했어요! 🌰 도토리 +' + ac + (pro ? ' · 숙련도 +60' : '') });
        if (pro) send(ws, { t: 'jxp', job: MAKER[q.item], n: jrOf(me.save, MAKER[q.item]) >= 4 ? 120 : 60 });
      });
    })().catch(e => { console.error('rq_take', e.message); send(ws, { t: 'rq_err', msg: '처리하지 못했어요' }); }); break;
    case 'rq_npc': withLock(me.key, async () => {
      const q = npcReqs().find(x => x.id === m.id), s = me.save; if (!q || !s) return send(ws, { t: 'rq_err', msg: '오늘 의뢰가 아니에요' });
      /* 직업 없이 가진 사람 누구나 (2026-12-01) */
      const nr = s.nrq && s.nrq.d === kstDay() ? s.nrq : (s.nrq = { d: kstDay(), done: [] }); if (nr.done.includes(q.id)) return send(ws, { t: 'rq_err', msg: '이미 해결했어요' });
      if (!hasReqItem(s, q.item, q.n)) return send(ws, { t: 'rq_err', msg: '가진 게 모자라요' });
      nr.done.push(q.id); await changeBag(me.key, reqDelta(q.item, -q.n), null);
      const e = enhOf(me.save), out = []; enhDaily(e, out); e.pc += 3; out.push('마을 의뢰 해결! 반짝 조각 +3');
      while (e.pc >= ENH.PIECE_PER) { e.pc -= ENH.PIECE_PER; e.tk = Math.min(ENH.TK_MAX, e.tk + 1); out.push('조각으로 강화권 +1'); }
      queueSave(me.key, me.save); sendEnh(ws, me, { note: out });
      send(ws, { t: 'rq_ok', solved: true, text: '🏘️ ' + q.who + '의 의뢰를 해결했어요! 숙련도 +30' }); send(ws, { t: 'jxp', job: q.job, n: 30 });
    }).catch(e => console.error('rq_npc', e.message)); break;
    /* ----- 이름 붙은 생산물: 친구가 만든 미끼로 대박이 나면 만든 사람에게 숙련도 + 소식 ----- */
    case 'thanks': {
      const to = String(m.to || '').trim().toLowerCase(), item = String(m.item || ''); if (!to || to === me.key || !rosterCache.has(to)) return;
      const kind = m.kind === 'fc' || m.kind === 'sit' ? m.kind : 'item'; if (kind === 'item' && !MAKER[item]) return;
      const d = kstDay(), c = thanksCnt.get(me.key); if (c && c.d === d && c.n >= 10) return; thanksCnt.set(me.key, { d, n: c && c.d === d ? c.n + 1 : 1 });
      if (kind === 'fc') {   // 도감 박사의 예보 덕분에
        if (!vNote || vNote.d !== d || vNote.by.toLowerCase() !== to) return;
        giveJxp(to, 'sch', 20, null).catch(() => { }); helpAdd(to, me.name, '내 예보 덕분에 ' + (validFish(m.fish) && fishRar(m.fish) >= 3 ? '영웅급 물고기를' : '귀한 물고기를') + ' 낚았대요').catch(() => { });
        if (validFish(m.fish) && fishRar(m.fish) >= 3) broadcast({ t: 'news', text: '📖 ' + me.name + ' 님이 ' + vNote.by + ' 박사의 예보 덕분에 귀한 물고기를 낚았어요!' }, ws);
        break;
      }
      if (kind === 'sit') {   // 동물 친구의 돌봐주기 덕분에
        const r = rosterCache.get(to), l = liveByKey(to); if (!r || !r.sit || !l) return;
        giveJxp(to, 'tam', 15, null).catch(() => { }); helpAdd(to, me.name, '돌봐주기 덕분에 짝꿍이 레벨업했어요').catch(() => { });
        break;
      }
      helpAdd(to, me.name, '내가 만든 ' + ITEM_NAME[item] + '(으)로 ' + (validFish(m.fish) && fishRar(m.fish) >= 4 ? '전설을' : '귀한 물고기를') + ' 낚았대요').catch(() => { });
      const what = validFish(m.fish) && fishRar(m.fish) >= 4 ? '전설을' : '귀한 물고기를', toName = rosterCache.get(to).name;
      giveJxp(to, MAKER[item], 30, '🌟 ' + me.name + ' 님이 내가 만든 ' + ITEM_NAME[item] + '(으)로 ' + what + ' 낚았어요! 숙련도 +30').catch(e => console.error('thanks', e.message));
      broadcast({ t: 'news', text: '🌟 ' + me.name + ' 님이 ' + toName + '표 ' + ITEM_NAME[item] + '(으)로 ' + what + ' 낚았어요!' }, ws);
      break;
    }
    /* ----- 마을 행사 ----- */
    case 'ev_open': evOpen(ws, me, m); break;
    case 'ev_catch': evCatch(ws, me, m); break;
    case 'ev_buy': evBuy(ws, me, m); break;
    case 'ev_bid': evBid(ws, me, m); break;
    case 'ev_list': send(ws, { t: 'ev', list: evList() }); break;
    case 'rec_list': recInit().then(() => send(ws, { t: 'rec', rec: (V && V.rec) || {}, myth: (V && V.myth) || {} })).catch(() => { }); break;
    case 'aq_set': case 'aq_list': case 'aq_get': case 'aq_like': aqMsg(ws, me, m); break;
    case 'vil': case 'wk_claim': case 'med_buy': case 'ev_rsv': case 'ev_rsv_del': case 'vf_put': vilMsg(ws, me, m); break;
    case 'adq_send': {   // 📮 운영자에게 쓰기 (의견 · 환불 요청)
      if (!V) break; V.adq = Array.isArray(V.adq) ? V.adq : []; const mine = V.adq.filter(x => x.key === me.key && !x.st); if (mine.length >= 3) { send(ws, { t: 'news', text: '아직 답을 기다리는 편지가 3통 있어요' }); break; }
      const kind = m.kind === 'refund' ? 'refund' : 'note', text = cleanText(m.text || '', 200); if (!text && kind === 'note') break;
      const cos = kind === 'refund' ? String(m.cos || '').slice(0, 30) : '', g = kind === 'refund' ? Math.max(0, Math.min(1e9, m.g | 0)) : 0;
      if (kind === 'refund' && !(me.save && me.save.cos && Array.isArray(me.save.cos.own) && me.save.cos.own.includes(cos))) { send(ws, { t: 'news', text: '가지고 있는 치장만 환불을 요청할 수 있어요' }); break; }
      V.adq.push({ id: crypto.randomBytes(4).toString('hex'), key: me.key, name: me.name, kind, cos, cn: String(m.cn || '').slice(0, 30), g, text, at: Date.now(), st: '' }); if (V.adq.length > 100) V.adq.splice(0, V.adq.length - 100); vMark();
      send(ws, { t: 'news', text: '📮 운영자에게 편지를 보냈어요' }); for (const [w2, p2] of players) if (p2.admin) send(w2, { t: 'news', text: '📮 ' + me.name + ' 님의 편지가 왔어요 (운영자 도구)' });
      break; }
    case 'egg': withLock(me.key, async () => {   // 🥚 숨은 보상 (2026-11-09): 루비 '한 바퀴 더' 30일 연속 · 고양이 화장실 30번
      const s = me.save; if (!s) return; const eg = s.egg && typeof s.egg === 'object' ? s.egg : (s.egg = {}); const k = m.k; if (eg[k]) return;
      if (k === 'ruby30' && ((s.wkx && s.wkx.n) | 0) >= 30) { eg[k] = Date.now(); giveCos(s, ['t_ruby30']); queueSave(me.key, s); await flushSave(me.key); await changeBag(me.key, { g: 5000000 }, '🐕 루비가 숨겨 둔 보물'); send(ws, { t: 'egg_ok', k, cos: ['t_ruby30'] }); broadcast({ t: 'news', text: '🐕💎 ' + me.name + ' 님이 30일 동안 루비와 한 바퀴 더 걸었어요… 루비가 숨겨 둔 보물을 찾았대요!' }); }
      else if (k === 'litter30' && (s.litN | 0) >= 30) { eg[k] = Date.now(); giveCos(s, ['t_litter30']); queueSave(me.key, s); await flushSave(me.key); await changeBag(me.key, { g: 2000000, 'i:knack': 30 }, '🐈 고양이들의 감사 선물'); send(ws, { t: 'egg_ok', k, cos: ['t_litter30'] }); broadcast({ t: 'news', text: '🐈✨ ' + me.name + ' 님이 고양이 화장실을 30번 치웠어요. 고양이들이 몰래 모은 선물을 내놨대요!' }); }
    }); break;
    case 'lan_put': {   // 🏮 소원 등불 (3차-2): 하루 동안 · 한 사람 하나 · 최대 40개
      if (!V) break; const text = cleanText(m.text || '', 24); if (!text) break; const now = Date.now();
      V.lan = (Array.isArray(V.lan) ? V.lan : []).filter(l => now - l.at < 864e5 && l.n !== me.name); V.lan.push({ n: me.name, t: text, at: now }); if (V.lan.length > 40) V.lan.shift(); vMark();
      broadcast({ t: 'lans', list: V.lan }); broadcast({ t: 'news', text: '🏮 ' + me.name + ' 님이 고래 만 하늘에 소원 등불을 띄웠어요' }, ws); break; }
    case 'sm_set': {   // ⛄ 소복마을 눈사람 (3차-3): 한 사람에 하나 · 모두에게 보여요
      if (!V) break; V.snowmen = V.snowmen && typeof V.snowmen === 'object' ? V.snowmen : {}; const x = m.x | 0, y = m.y | 0, st = Math.max(0, Math.min(2, m.st | 0));
      const parts = Array.isArray(m.parts) ? m.parts.filter(p => ['nose', 'arms', 'scarf', 'hat', 'star'].includes(p)).slice(0, 5) : [];
      if (Object.entries(V.snowmen).some(([k, s]) => k !== me.key && s.x === x && s.y === y)) break;
      V.snowmen[me.key] = { n: me.name, x, y, st, parts, at: Date.now() }; vMark(); broadcast({ t: 'snowmen', list: Object.values(V.snowmen) }); break; }
    case 'ski_done': broadcast({ t: 'news', text: '🎿 ' + me.name + ' 님이 스키복을 완성했어요! 이제 소복섬에서도 씽씽' }, ws); break;
    /* ----- 💒 결혼 · 축하 ----- */
    case 'cel': { const now = Date.now(); if (now - (me.celT || 0) < 800) break; me.celT = now; const k = String(m.k || ''); if (!['fw', 'big', 'sp', 'pt', 'cf', 'bub', 'bal', 'lan'].includes(k)) break; broadcast({ t: 'cel', k, x: m.x | 0, y: m.y | 0, id: me.id }, ws); break; }
    case 'mar_req': case 'mar_ans': case 'mar_w': case 'mar_go': case 'mar_end': case 'wed_join': case 'wed_msg': case 'wed_list': case 'wed_done': marMsg(ws, me, m); break;
    case 'wf_get': case 'wf_catch': case 'wf_claim': case 'gift_send': case 'gift_list': case 'gift_take': withLock(me.key, async () => socMsg(ws, me, m)).catch(e => console.error('soc', e.message)); break;
    case 'bt_send': case 'bt_try': break;   // 2026-11-11: 유리병 편지는 문 닫음 (낚시 중에 신경 쓰여서)
    case 'gd_water': { if (!V) break; const L = shipsOf(), x = L[m.i | 0]; if (!x || x.key === me.key) break; V.gw = V.gw || {}; const day = kstDay(), gk = me.key + '>' + x.key; if (V.gw[gk] === day) break; V.gw[gk] = day; const ks = Object.keys(V.gw); if (ks.length > 300) delete V.gw[ks[0]];
      const live = liveByKey(x.key); if (live) send(live[0], { t: 'gd_watered', by: [me.name] }); else { V.gwq = V.gwq || {}; (V.gwq[x.key] = V.gwq[x.key] || []).push(me.name); V.gwq[x.key] = V.gwq[x.key].slice(-8); } vMark(); break; }   // 💧 친구 정원 물 주기 (하루 한 번)
    case 'gd_q': { if (V && V.gwq && V.gwq[me.key]) { send(ws, { t: 'gd_watered', by: V.gwq[me.key] }); delete V.gwq[me.key]; vMark(); } break; }
    case 'raid_hit': raidHit(ws, me, m); break;
    case 'raid_down': case 'raid_up': case 'raid_rev': raidDown(ws, me, m); break;
    case 'ring_news': ringNews(ws, me, m); break;
    case 'go_get': { const now = Date.now(); if (now - (me.goT || 0) < 1500) break; me.goT = now; send(ws, Object.assign(goPub(), { rank: goRank() })); break; }
    case 'shch': shchMsg(ws, me, m); break;
    case 'cpx_go': case 'cpx_get': case 'cpx_stop': case 'cp_stg': { const now = Date.now(); if (now - (me.cpxT || 0) < 1500) break; me.cpxT = now; const s = me.save; if (!s || !s.cp || !s.cp.k) break;
      const L = cpLvS(Math.max(0, Math.min(1e7, s.cp.xp | 0))), nm = String(s.cp.name || '반려동물').replace(/[<>]/g, '').slice(0, 8);
      if (m.t === 'cp_stg') { const i = Math.max(1, Math.min(CP_STG_S.length - 1, m.i | 0)); if (L < CP_STG_S[i][0] || (s.cpst | 0) >= i) break; s.cpst = i; queueSave(me.key, s); broadcast({ t: 'news', text: '🐾 ' + me.name + ' 님의 ' + nm + '(이)가 ' + CP_STG_S[i][1] + ' 단계가 됐어요!' }); break; }
      if (m.t === 'cpx_go') { const C = CPX[m.c]; if (!C || s.cpx || L < C.lv) break; s.cpx = { c: m.c, need: C.m * 60e3, got: 0, on: now }; queueSave(me.key, s); send(ws, cpxPub(s)); break; }
      if (m.t === 'cpx_stop') { if (s.cpx) { delete s.cpx; queueSave(me.key, s); } send(ws, cpxPub(s)); break; }
      const x = s.cpx; if (!x || !CPX[x.c] || cpxEl(x, now) < x.need) { send(ws, cpxPub(s)); break; } const C = CPX[x.c], R = (a, b) => a + Math.random() * (b - a), bx = L >= 90 ? 1.5 : 1;
      delete s.cpx; const d = kstDay(); if (!s.cpxd || s.cpxd.d !== d) s.cpxd = { d, tk: 0 }; queueSave(me.key, s);
      const g = prizeG(s, R(C.g[0], C.g[1]) * bx), tk = Math.min(CPX_TK_DAY - s.cpxd.tk, Math.random() < C.tk[0] ? Math.round(R(1, C.tk[1])) : 0);
      if (g > 0) changeBag(me.key, { g }, '🎒 ' + nm + '(이)가 ' + C.n + '에서 돌아왔어요 · 골드 ' + g.toLocaleString()).catch(() => { }); else send(ws, { t: 'news', text: '🎒 ' + nm + '(이)가 ' + C.n + '에서 돌아왔어요' });
      if (tk > 0) { s.cpxd.tk += tk; giveTk(me.key, tk, '🎒 ' + nm + '의 탐험 선물 · 🎫 강화권 +' + tk).catch(() => { }); }
      if (C.es && Math.random() < C.es) { essAdd(s, 1); sendEnh(ws, me, { note: ['🎒 탐험 선물 · 💠 꿈의 정수 +1'] }); }
      send(ws, cpxPub(s)); break; }
    case 'dev_code': { const now = Date.now(); if (now - (me.dvT || 0) < 5000) break; me.dvT = now; if (!me.save) break;   /* 📟 펫 기기 연결 코드 */
      send(ws, { t: 'dev_code', c: devCode(me.key), on: !!me.save.dvt }); break; }
    case 'dev_off': { if (!me.save) break; delete me.save.dvt; queueSave(me.key, me.save); for (const k of [...DEVC.keys()]) if (k.startsWith(me.key + '.')) DEVC.delete(k); send(ws, { t: 'dev_code', c: '', on: false }); break; }
    case 'cp_rw': {   /* 🐾 반려동물 레벨 선물 (2026-11-18 · index.html CP_RW와 같아요) */
      const now = Date.now(); if (now - (me.cprT || 0) < 3000) break; me.cprT = now; const s = me.save; if (!s || !s.cp || !s.cp.k) break;
      /* 12-20 경험치는 화면이 세니까 서버가 빠르기를 막아요: 지난번 받아 준 경험치 + 지난 뒤 분 × 1.6 (켜 둔 1분 = 1 · 기분 좋으면 1.5) · s.cpv {x, t} 보존 목록 */
      const xr = Math.max(0, Math.min(1e7, s.cp.xp | 0)), cv = s.cpv && typeof s.cpv === 'object' ? s.cpv : null, xa = cv ? Math.min(xr, (cv.x | 0) + Math.ceil(1.6 * (now - (+cv.t || now)) / 60000) + 3) : xr; s.cpv = { x: xa, t: now };
      const L = cpLvS(xa), got = Array.isArray(s.cprw) ? s.cprw : (s.cprw = []), nw = [];
      for (const r of CP_RWS) if (L >= r[0] && !got.includes(r[0])) { got.push(r[0]); nw.push(r); }
      { const d0 = Math.max(0, Math.min(99, s.cpr2 | 0)); if (L > d0) { let t = 0; const tdl = []; for (let l = d0 + 1; l <= Math.min(99, L); l++) { t += cpLvTk(l); if (l % 10 === 0 || l === 99) tdl.push(l); } s.cpr2 = Math.min(99, L); for (const l of tdl) setTimeout(() => tdGift(me.key, l === 99 ? 4 : Math.min(3, Math.floor(l / 25)), '🐾 ' + String(s.cp.name || '반려동물').slice(0, 8) + ' Lv' + l), 300);   /* 12-25 뽑기권 대신 10레벨마다 물결 보물 */ t = 0; queueSave(me.key, s); } }
      nw.length = 0;   /* 예전 10레벨 선물은 위 레벨마다 선물에 들어 있어요 */
      if (nw.length) { queueSave(me.key, s); const nm = String(s.cp.name || '반려동물').slice(0, 8); let gs = 0; for (const r of nw) { enhPack(me.key, r[1], '🐾 ' + nm + ' Lv' + r[0] + ' 선물'); gs += prizeG(s, r[2]); } if (gs > 0) changeBag(me.key, { g: gs }, '🐾 ' + nm + ' 레벨 선물 · 골드 ' + gs.toLocaleString()).catch(() => { }); }
      send(ws, { t: 'cprw', l: got, r2: s.cpr2 | 0 }); break; }
    case 'fire_on': fireMsg(ws, me, m); break;
    case 'clap': clapMsg(ws, me, m); break;
    case 'cg_pull': cgPull(ws, me, m); break;
    case 'swb_give': withLock(me.key, () => swbGive(ws, me)).catch(e => console.error('swb', e.message)); break;
    case 'ph_get': case 'ph_put': case 'ph_like': case 'ph_del': case 'ph_call': phMsg(ws, me, m); break;
    case 'celeb_test': if (process.env.TEST_FIRE === '1') celeb(me, '🎉 ' + me.name + ' 님의 시험 축하'); break;
    case 'snow_get': case 'snow_keep': snowMsg(ws, me, m); break;
    case 'duo_ask': case 'duo_ok': case 'duo_no': case 'duo_end': duoMsg(ws, me, m); break;
    case 'sw_sit': { const i = m.i | 0, k = m.k ? 1 : 0, w = SW[i]; if (!w) break; if (w.s[k] && w.s[k] !== me.id) { const o = w.s[1 - k]; if (!o) { swLeave(me); w.s[1 - k] = me.id; broadcast(swPub(i)); } else send(ws, { t: 'sw_no' }); break; } swLeave(me); w.s[k] = me.id; broadcast(swPub(i)); break; }
    case 'sw_up': swLeave(me); break;
    case 'sw_push': { const now = Date.now(), w = SW[m.i | 0]; if (!w || w.s.indexOf(me.id) < 0) break; if (now - (me.swT || 0) < 300) break; me.swT = now;
      const a = swA(w, now), good = Math.abs(Math.cos(SW_W * (now - w.t0) / 1000)) < .4, n = Math.min(SW_MAX, a + (good ? .16 : .03) * (1 - a / SW_MAX * .6));
      w.A0 = n; w.tA = now; if (a < .05) w.t0 = now - 800; broadcast(swPub(m.i | 0)); break; }
    case 'skt': {   /* ☁️ 하늘 입질 표 (12-07) */
      const now = Date.now(); if (!me.save || now - (me.sktT || 0) < 1500) break; me.sktT = now; if (!me.admin && !skyOk(me.save)) break;
      const mx = skyWmax(me.save), w = Array.isArray(m.w) ? m.w.slice(0, 6).map((v, i) => Math.max(0, Math.min(mx[i], Number(v) || 0))) : mx.map((v, i) => i ? 0 : v); w[0] = Math.max(100, w[0]); for (let i = 1; i < 6; i++) w[i] = Math.min(w[i], w[0] * SKY_RATIO[i] * (i >= 2 ? mx.lk : 1) * (i >= 3 && mx.lv >= 37 ? 1.5 : 1));   /* 흔한 손님 무게에 견줘 너무 큰 값은 못 믿어요 (밤 · 그믐 · 보름에도 넉넉하게) */
      let r = Math.random() * w.reduce((a, b) => a + b, 0), t = 0; for (let i = 0; i < 6; i++) { r -= w[i]; if (r <= 0) { t = i; break; } }
      me.skt = me.skt || [0, 0, 0, 0, 0, 0]; if (t >= 3) me.skt[t] = Math.min(2, (me.skt[t] | 0) + 1); send(ws, { t: 'skt', q: m.q | 0, r: t }); break;
    }
    case 'sky_got': {   /* ☁️ 하늘낚시: 골드 · 하늘 도감 기록은 서버가 적어요 · 12-07: 손님 id는 표에서 확인 · 등급은 서버 것 · 영웅 이상은 하늘 입질 표가 있어야 · 별똥별 소원은 서버가 정해요 */
      const now = Date.now(); let id = String(m.id || '').slice(0, 24), wish = !!m.w;
      if (wish) { if (now - (me.skwT || 0) < 45000) break; const h = new Date(now + 9 * 3600e3).getUTCHours(); if (h >= 6 && h < 17 && !me.admin) break; me.skwT = now; id = Math.random() < .05 ? 'comet' : 'meteor'; }
      else { if (now - (me.skgT || 0) < 3000) break; me.skgT = now; }
      const R = SKY_R[id]; if (!R || (!wish && R[2] === 'wish')) break; const r = R[0], c = R[1] === 'c' ? 1 : 0;
      if (!wish && r >= 3 && !me.admin) { const k = me.skt || []; let u = -1; for (let i = r; i < 6; i++) if ((k[i] | 0) > 0) { u = i; break; } if (u < 0) { console.warn('하늘 표 없음', me.name, id); break; } k[u]--; }
      withLock(me.key, () => { const s = me.save; if (!s) return; if (!me.admin && !skyOk(s)) return;   /* ☁️ 하늘 낚시터를 연 사람만 (12-08 · ez 7) */ s.skyd = s.skyd && typeof s.skyd === 'object' ? s.skyd : {}; s.skyd[id] = (s.skyd[id] | 0) + 1; s.skyn = (s.skyn | 0) + 1;
        if (Object.keys(s.skyd).length >= 59 && V) { V.skyc = Array.isArray(V.skyc) ? V.skyc : []; if (!V.skyc.includes(me.name) && V.skyc.length < 60) { V.skyc.push(me.name); vMark(); broadcast({ t: 'skyc', l: V.skyc }); } }
        const n = crowdN(SKY_SEEN, me.key, now, 120e3), g0 = c ? 0 : Math.round(SKY_GOLD[r] * skyK(s)), g = Math.round(g0 * crowdMul(n)); if (g > g0 && !wish) send(ws, { t: 'skyx', g: g - g0, n }); if (g) s.gold = (Number(s.gold) || 0) + g; s.rev = (s.rev | 0) + 1; queueSave(me.key, s); sendEnh(ws, me, { dgold: g, rev: s.rev }); if (wish) send(ws, { t: 'sky_w', id }); }).catch(() => { });
      break; }
    case 'sky_news': { const now = Date.now(); if (now - (me.skyT || 0) < 30000) break; me.skyT = now; const r = Math.max(0, Math.min(5, m.r | 0)); if (r < 4) break; broadcast({ t: 'news', text: '☁️ ' + me.name + ' 님이 하늘낚시로 【' + (r >= 5 ? '신화' : '전설') + '】 「' + cleanText(m.n, 16) + '」을(를) 낚았어요!' + (m.nw ? ' (처음 만났어요)' : '') }); break; }
    case 'wh_get': if (me.save) send(ws, { t: 'wh', wh: whOf(me.save), steps: WH_STEPS }); break;
    case 'wh_claim': whClaim(ws, me).catch(() => { }); break;
    case 'auc_get': aucSettle(); send(ws, aucPub()); break;
    case 'auc_bid': send(ws, { t: 'news', text: '🔨 주간 경매는 문을 닫았어요' }); break;   /* 2026-12-02: 경매 없앰 (돈은 다음 물가를 여는 데) */
    case 'ess_chip': essChip(ws, me, m).catch(() => { }); break;
    case 'kt_get': case 'tax': case 'kt_req': case 'kt_rate': case 'kt_note': case 'kt_fest': case 'kt_prop': case 'kt_ok': ktMsg(ws, me, m); break;
    case 'raid_get': case 'raid_q': case 'raid_qx': if (HUNT_OFF && !me.admin && m.t === 'raid_q') break; raidLobby(ws, me, m); break;
    case 'rrec_get': case 'rrec_new': case 'rrec_join': case 'rrec_leave': rrecMsg(ws, me, m); break;
    case 'hs_get': send(ws, { t: 'hs', list: hsPub() }); break;
    case 'hs_cast': hsCast(ws, me, m); break;
    case 'hpos': { const f = m.f | 0; me.hp_ = f < 0 ? null : { f: Math.min(20, f), x: m.x | 0, y: m.y | 0, at: Date.now() }; { const pm = JSON.stringify({ t: 'hpos', n: me.name, f: f < 0 ? -1 : Math.min(20, f), x: m.x | 0, y: m.y | 0, lv: m.lv | 0, hp: Math.max(0, m.hp | 0), mh: Math.max(1, m.mh | 0), pg: Math.max(0, Math.min(100, m.pg | 0)), cp: Math.max(0, m.cp | 0), d: ['down', 'up', 'left', 'right'].includes(m.d) ? m.d : 'down', mv: m.mv ? 1 : 0, sw: m.sw ? 1 : 0, wt: cleanText(m.wt, 6) }); const pf = me.hpf; me.hpf = f; for (const [w, p] of players) if (w !== ws && w.readyState === 1 && p.hp_ && (p.hp_.f === f || (f < 0 && p.hp_.f === pf))) w.send(pm); }; break; }   // ⚔️ 같은 사냥터 친구 보기   // ⚔️ 같은 사냥터 친구 보기
    case 'story_end': { if (!V || !me.save) break; V.wend = V.wend && typeof V.wend === 'object' ? V.wend : {}; if (V.wend[me.key]) break; V.wend[me.key] = Date.now(); vMark(); broadcast({ t: 'news', text: '📒 ' + me.name + ' 님이 물결 할아버지의 낚시 일지를 끝까지 채웠어요 · 정원 연못에 물결이 일어요' }); break; }   /* 🏮 물빛 등불 엔딩 (STORY.md) · 사람마다 한 번 */
    case 'npc_done': withLock(me.key, async () => {   // 👵🍰⛄ NPC 부탁 (3차-5): 단계마다 한 번만
      const s = me.save; if (!s) return; const N = { grand: [3e5, 8e5, 3e6, 't_npc1'], sugar: [5e5, 1e6, 5e6, 't_npc2'], sobok: [5e5, 1.5e6, 8e6, 't_npc3'], bori: [5e5, 1.5e6, 6e6, 't_npc4'], moss: [5e5, 1.5e6, 6e6, 't_npc5'], dol: [5e5, 1.5e6, 6e6, 't_npc6'], haru: [5e5, 1.5e6, 6e6, 't_npc7'], lolly: [5e5, 1.5e6, 6e6, 't_npc8'] }[m.id];   /* 2026-11-30: 답례 골드 1/10 (index.html NPCS q.g와 같이) */ const st = m.st | 0; if (!N || st < 0 || st > 2) return;
      const d = s.npcd && typeof s.npcd === 'object' ? s.npcd : (s.npcd = {}); if ((d[m.id] | 0) > st) return; d[m.id] = st + 1;
      const cos = st === 2 ? giveCos(s, [N[3]]) : []; let gpa = 0; if (st === 2 && !s.gpa && ['moss', 'dol', 'bori', 'haru', 'lolly'].every(k => (d[k] | 0) >= 3)) { s.gpa = 1; gpa = 1; const F = farmOf(s); for (const k of ['hammock', 'pic']) F.inv[k] = Math.min(999, (F.inv[k] | 0) + 1); send(ws, { t: 'farm', d: { inv: F.inv } }); } /* 📒 12-10 동쪽 다섯 주민 → 할아버지 해먹 · 피크닉 매트 한 번 */ queueSave(me.key, s); await flushSave(me.key); await changeBag(me.key, { g: N[st] }, '💝 부탁을 들어준 답례'); send(ws, { t: 'npc_ok', cos, gpa });
      if (st === 2) broadcast({ t: 'news', text: '💝 ' + me.name + ' 님이 ' + ({ grand: '파도 할멈', sugar: '디저트 요정 슈가', sobok: '소복옹', bori: '들판지기 보리', moss: '숲지기 이끼', dol: '산지기 돌쇠', haru: '눈꽃 아이 하루', lolly: '사탕 장수 롤리' }[m.id]) + '의 마지막 부탁까지 들어줬어요!' });
    }); break;
    case 'fdrop': case 'it_scr': case 'it_dis': case 'it_dis_many': case 'it_star': case 'sc_buy': withLock(me.key, async () => rpgMsg(ws, me, m)).catch(e => console.error('rpg', e.message)); break;
    case 'hunt_buy': case 'hunt_kill': case 'hunt_pot': case 'hunt_die': case 'hunt_eq': case 'hunt_ex': case 'hunt_star': withLock(me.key, async () => {   // ⚔️ 사냥터 (3차-4): 장비는 은비랜드 칩으로만 · 처치하면 칩 · 아주 가끔 상점에 없는 것
      const s = me.save; if (!s) return; const h = s.hunt && typeof s.hunt === 'object' ? s.hunt : (s.hunt = { w: 0, a: 0, b: 0, sw: 0 }); const e = ebOf(s);
      h.inv = Array.isArray(h.inv) ? h.inv : [];
      if (m.t === 'hunt_eq') { const i = m.i | 0, it = h.inv[i]; if (!it) return; if (!RPG_SLOTS.includes(it.t)) return; if (m.c && !it.cs) return send(ws, { t: 'news', text: '☁️ 구름 위에선 구름 장비만 낄 수 있어요' }); const ek = (m.c ? 'ceq' : 'eq') + it.t; /* ☁️ ceq: 구름 위 전용 칸 */ const lv = m.c ? clvOf(s) : (s.hu && s.hu.lv) | 0 || 1; if (h[ek] !== i && itReq(it) > lv) return send(ws, { t: 'news', text: '🔒 ' + (m.c ? '구름' : '용사') + ' Lv' + itReq(it) + '부터 낄 수 있어요 (지금 Lv' + lv + ')' }); h[ek] = h[ek] === i ? null : i; queueSave(me.key, s); return send(ws, { t: 'hunt', hunt: h, c: e.c }); }
      if (m.t === 'hunt_ex') {   // 💤 꿈조각 교환 (2026-11-13): 강화권은 하루 10장까지 · 남는 조각은 주문서 · 물약으로
        const k = String(m.k || 'tk'), X = DR_EX[k]; if (!X || (h.dr | 0) < X[0]) return;
        if (k === 'tk') { const d = kstDay(); if (!h.exd || h.exd.d !== d) h.exd = { d, n: 0 }; if (DR_TK_DAY && h.exd.n >= DR_TK_DAY) return send(ws, { t: 'news', text: '💤 꿈조각 → 강화권은 하루 ' + DR_TK_DAY + '장까지예요 · 남는 조각은 주문서 · 물약으로!' }); h.exd.n++; h.dr -= X[0]; queueSave(me.key, s); await giveTk(me.key, 1, '💤 꿈조각 ' + X[0] + '개 → 낚시 강화권 1장' + (DR_TK_DAY ? ' (오늘 ' + h.exd.n + '/' + DR_TK_DAY + ')' : '')); return send(ws, { t: 'hunt', hunt: h, c: e.c, note: '강화권 1장으로 바꿨어요!' }); }
        h.dr -= X[0]; if (k === 'pot') h.pot = (h.pot | 0) + 10; else { const SC = scrMig(h); SC[k] = (SC[k] | 0) + 1; }
        queueSave(me.key, s); return send(ws, { t: 'hunt', hunt: h, c: e.c, note: X[1] + '(으)로 바꿨어요!' });
      }
      if (m.t === 'hunt_star') {   // ⭐ 사냥터 별점: 처음 깨면 칩 · 처음 별 3개면 칩 + 10% 주문서
        const fi = Math.max(0, Math.min(13, m.fi | 0)), st = Math.max(1, Math.min(3, m.s | 0)); h.star = h.star && typeof h.star === 'object' ? h.star : {};
        if ((m.df | 0) === 2) {   // 🌑 악몽 난이도 첫 정화: 칩 + 사냥터 10곳 모두면 칭호
          h.nclr = h.nclr && typeof h.nclr === 'object' ? h.nclr : {}; if (h.nclr[fi]) return; const now = Date.now(); if (now - (me.hsT || 0) < 60000) return; me.hsT = now; h.nclr[fi] = 1;
          const c = 1e6 * (fi + 1), ids = ['t_nm1']; if (Object.keys(h.nclr).length >= 10) ids.push('t_nmwalk'); e.c = (e.c | 0) + c; const got = giveCos(s, ids); if (got.length) send(ws, { t: 'cos_got', ids: got });
          if (got.includes('t_nmwalk')) broadcast({ t: 'big', g: 5, text: '🌑 ' + me.name + ' 님이 모든 사냥터를 악몽 난이도로 정화했어요!! 칭호 「악몽을 걷는 자」' });
          queueSave(me.key, s); return send(ws, { t: 'hunt', hunt: h, c: e.c, note: '🌑 악몽 첫 정화! 칩 ' + c.toLocaleString() + ' · 악몽 정화 ' + Object.keys(h.nclr).length + '/10' });
        }
        const prev = h.star[fi] | 0; if (st <= prev) return;
        const now = Date.now(); if (now - (me.hsT || 0) < 60000) return; me.hsT = now; h.star[fi] = st; let c = 0, note = '';
        if (!prev) { c += 5e4 * (fi + 1); note = '🌟 첫 정화 보상 · 칩 ' + (5e4 * (fi + 1)).toLocaleString(); }
        if (st === 3) { c += 2e5 * (fi + 1); const SC = scrMig(h), id = Math.random() < .5 ? 'w10' : 'a10'; SC[id] = (SC[id] | 0) + 1; note = '⭐⭐⭐ 첫 별 셋! 칩 ' + c.toLocaleString() + ' + ' + (id[0] === 'w' ? '무기' : '방어구') + ' 주문서 10% 🌟'; }
        e.c = (e.c | 0) + c; queueSave(me.key, s); return send(ws, { t: 'hunt', hunt: h, c: e.c, note });
      }
      if (m.t === 'hunt_pot') { if ((h.pot | 0) > 0) { h.pot--; queueSave(me.key, s); } return; }
      if (m.t === 'hunt_die') { const lost = Math.floor((e.c | 0) * .03); e.c -= lost; queueSave(me.key, s); return send(ws, { t: 'hunt', hunt: h, c: e.c }); }
      if (h.w || h.a || h.b) { let ref = 0; for (const k of ['w', 'a', 'b']) { for (let i = 1; i <= (h[k] | 0); i++) ref += HUNT_PRICE[k][i] | 0; h[k] = 0; } e.c = (e.c | 0) + ref; queueSave(me.key, s); send(ws, { t: 'news', text: '💪 단련이 없어지고 기본 능력치로 바뀌었어요 · 칩 ' + ref.toLocaleString() + '개를 돌려드렸어요' }); }   // 단련 폐지 → 전액 환불
      if (m.t === 'hunt_buy' && m.k !== 'pot' && m.k !== 'ex') return;
      if (m.t === 'hunt_buy' && m.k === 'pot') { if ((e.c | 0) < HPOT_PRICE) return send(ws, { t: 'news', text: '칩이 모자라요' }); e.c -= HPOT_PRICE; h.pot = (h.pot | 0) + 10; queueSave(me.key, s); return send(ws, { t: 'hunt', hunt: h, c: e.c, note: '🧪 힐링포션 10개!' }); }
      if (m.t === 'hunt_buy') {
        const k = m.k, P = HUNT_PRICE[k]; if (!P) return; const nx = (h[k] | 0) + 1; if (nx >= P.length) return; const c = P[nx];
        if ((e.c | 0) < c) return send(ws, { t: 'news', text: '칩이 모자라요 (은비랜드에서 골드를 칩으로 바꿔요)' });
        e.c -= c; h[k] = nx; queueSave(me.key, s); return send(ws, { t: 'hunt', hunt: h, c: e.c, note: '장비를 샀어요!' });
      }
      const now = Date.now(), hfi = Math.max(0, Math.min(13, m.fi | 0)), cr = hsOk(hfi) ? hsCredit(me.key, hfi) : null; if (hsOk(hfi) && !cr) return; /* ⚔️ 함께 보는 사냥터: 서버가 센 처치 몫만 */ if (!cr && now - (me.hkT || 0) < 250) return; me.hkT = now; const r = cr ? cr.r : Math.max(0, Math.min(4, m.rar | 0)), tier = cr ? HF_T[hfi] : Math.max(0, Math.min(16, m.tr | 0)), red = !!m.red, df = Math.max(0, Math.min(2, m.df == null ? 1 : m.df | 0)), dfC = [.6, 1, 2.2][df], dfI = [.6, 1, 1][df];   // 2026-11-16: 🕳️ 꿈의 심연 (fi 11~13 · tier 12~16)
      const el = cr ? !!cr.el : !!m.el; let bo = cr ? !!cr.b : !!m.boss; if (bo && !cr) { if (now - (me.hbT || 0) < 40000) bo = false; else me.hbT = now; }   // 우두머리 처치는 40초에 한 번까지 (조작 방지)
      /* ⏳ 하루 사냥 보상 (2026-11-16): 처음 온 사람 · 따라잡는 사람은 제한 없어요. 용사 Lv40부터만 하루 보상 처치 1,000 · 우두머리 12번 (그 뒤엔 싸울 순 있어도 보상이 없어요) */
      { const hl = (s.hu && s.hu.lv) | 0, d = kstDay(); if (!h.dk || h.dk.d !== d) h.dk = { d, n: 0, b: 0 };
        if (hl >= HUNT_CAP_LV) { if (bo ? h.dk.b >= HUNT_CAP_B : h.dk.n >= HUNT_CAP_N) { if (!me.capT || now - me.capT > 600000) { me.capT = now; send(ws, { t: 'news', text: '⏳ 오늘 사냥 보상은 다 받았어요 (용사 Lv' + HUNT_CAP_LV + '부터 하루 처치 ' + HUNT_CAP_N + ' · 우두머리 ' + HUNT_CAP_B + '번) · 내일 다시 와요' }); } return; } if (bo) h.dk.b++; else h.dk.n++; } }
      const RS = rpgSum(h, (s.hu && s.hu.lv) | 0 || 1);
      { const wi = h.eqw, wit = wi != null ? h.inv[wi] : null; if (wit && wit.t === 'w') wit.kc = (wit.kc | 0) + 1; }   /* 오래 쓴 무기는 이름이 붙어요 (숨김) */
      /* 🤝 함께 사냥: 같은 사냥터 · 가까이(약 16칸) 있는 친구 수 → 칩 · 드랍 보너스 (서버가 직접 세요) */
      let pt = 0; const H0 = me.hp_; if (H0 && now - H0.at < 3000) for (const [, q] of players) { const Q = q.hp_; if (q !== me && Q && Q.f === H0.f && now - Q.at < 3000 && Math.hypot(Q.x - H0.x, Q.y - H0.y) < 260) pt++; } pt = Math.min(3, pt); const pb = 1 + pt * .2;
      const DX = ((+s.dropx || 0) > Date.now() ? 2 : 1) * (jobOf(s) === 'hun' && jobRank(s, 'hun', 'cap') ? 1.25 : 1), HX = ((+s.huntx || 0) > Date.now() ? 2 : 1) * (jobOf(s) === 'hun' ? 1 + .1 * jobRank(s, 'hun', 'trk') : 1);   // ⚒️ 공방 장인 「장비 사냥」: 장비 · 주문서 드랍 2배
      let c = Math.round(dfC * pb * [100, 250, 600, 1500, 5000][r] * (1 + tier * .5) * (red ? 3 : 1) * (el ? 3 : 1) * (bo ? 25 : 1) * (1 + Math.min(200, RS.chip * 2) / 100) * HX);
      { const tx = hunterTax(me, c); c -= tx; } e.c = (e.c | 0) + c;   /* ⚔️ 용사 1위 통행세 */
      const got = []; if (Math.random() < (bo ? .5 : el ? .08 : .015) * pb * DX) { const SC = scrMig(h), id = rollScr(); SC[id] = (SC[id] | 0) + 1; got.push('scr:' + id); } 
      if (!h.sw && r >= 2 && Math.random() < (bo ? .05 : .003 * (r + 1))) { h.sw = 1; got.push('sw'); broadcast({ t: 'news', text: '⚔️✨ ' + me.name + ' 님이 사냥터에서 「전설의 낚싯바늘 검」을 주웠어요!! (상점에 없어요)' }); }
      const own = (s.cos && s.cos.own) || [];
      if (!own.includes('t_hunt1') && Math.random() < .004) got.push(...giveCos(s, ['t_hunt1']));
      if (r >= 4 && !own.includes('t_hunt2') && Math.random() < .05) got.push(...giveCos(s, ['t_hunt2']));
      if (got.some(x => x.startsWith('t_'))) send(ws, { t: 'cos_got', ids: got.filter(x => x.startsWith('t_')) });
      luxRoll(ws, me, s, bo ? 20 : el ? 3 : 1, 'hunt');
      const er = jobOf(s) === 'hun' ? jobRank(s, 'hun', 'ess') : 0; let ess = bo ? [1, 2, 3][df] + (tier >= 12 ? tier - 10 : 0) + (Math.random() < .2 * er ? 1 : 0) : el && Math.random() < .03 * (1 + .2 * er) ? 1 : 0; if (ess) { essAdd(s, ess); got.push('es:' + ess); }   // 💠 꿈의 정수
      h.dr = (h.dr | 0) + Math.round([1, 1, 2, 3, 5][r] * (bo ? 10 : el ? 2 : 1) * (1 + Math.min(200, RS.dr * 2) / 100));
      if (bo) {   // 👑 사냥터 우두머리: 사냥터 · 난이도마다 주 1번 「큰 보상」 · 가까이서 함께 싸운 친구도 받아요
        const wb = n => { const w = wfWeek(), H = n.hunt; H.wb = H.wb && H.wb.w === w ? H.wb : { w, k: {} }; const kk = hfi + ':' + df; if (H.wb.k[kk]) return 0; H.wb.k[kk] = 1;
          const E = ebOf(n), bc = Math.round([4e4, 1.2e5, 4e5][df] * (hfi + 1)); E.c = (E.c | 0) + bc; const SC2 = scrMig(H), sid = df === 0 ? (Math.random() < .5 ? 'w60' : 'a60') : (Math.random() < .5 ? 'w10' : 'a10'); SC2[sid] = (SC2[sid] | 0) + 1; return bc; };
        const bc = wb(s); if (bc) got.push('wb'), send(ws, { t: 'news', text: '🎁 이번 주 첫 우두머리 보상 · 칩 ' + bc.toLocaleString() + ' + 주문서 1장' });
        if (H0) for (const [qw, q] of players) { const Q = q.hp_; if (q === me || !Q || Q.f !== H0.f || now - Q.at > 3000 || Math.hypot(Q.x - H0.x, Q.y - H0.y) >= 260) continue;
          withLock(q.key, async () => { const qs = q.save; if (!qs || !qs.hunt) return; const b2 = wb(qs); if (!b2) return; queueSave(q.key, qs); send(qw, { t: 'hunt', hunt: qs.hunt, c: ebOf(qs).c, note: '🤝 ' + me.name + ' 님과 함께 쓰러뜨린 우두머리 · 이번 주 첫 보상 칩 ' + b2.toLocaleString() + ' + 주문서 1장' }); }).catch(() => { }); }
        if (df === 2 && Math.random() < .08) { const nm = ['h_nmhorn', 'o_nmrobe', 'k_nmwing'].filter(id => !own.includes(id)); if (nm.length) { const g2 = giveCos(s, [nm[(Math.random() * nm.length) | 0]]); if (g2.length) { send(ws, { t: 'cos_got', ids: g2 }); broadcast({ t: 'news', text: '🌑 ' + me.name + ' 님이 악몽 우두머리에게서 악몽 치장을 얻었어요!' }); } } }
      }
      let item = null; if (Math.random() < (bo ? 1 : el ? .3 : .05 + r * .02) * (1 + Math.min(100, RS.luk) / 100) * pb * (bo ? 1 : dfI) * DX) { const gw = tier >= 12 ? (bo ? [0, 8, 26, 32, 22, 9, 2.5, .4, .05] : [30, 30, 20, 13, 5.5, 1.3, .2, .02, 0]) : tier >= 10 ? (bo ? [5, 25, 35, 25, 8, 1.5, .2, .02, 0] : [45, 28, 15, 8, 2, .2, .02, 0, 0]) : bo ? [10, 30, 35, 18, 6.7, .3, 0, .01, 0] : [60, 25, 10, 4, .95, .05, 0, 0, 0];
        item = mkItem(tier, rollG(gw)); invPut(h, item); if (item.g >= 5) broadcast({ t: 'big', g: item.g, text: (item.g >= 6 ? '🌌🌌 ' : '🎁 ') + me.name + ' 님이 사냥터에서 【' + RPG_GN[item.g] + '】 ' + RPG_SN[item.t] + '을(를) 주웠어요!' }); }
      queueSave(me.key, s); send(ws, { t: 'hunt', hunt: h, c: e.c, gain: c, drop: got, item, pt, es: enhOf(s).es | 0 });
    }); break;
    case 'trap_list': case 'trap_set': case 'trap_claim': case 'trap_take': case 'trap_peek': case 'trap_note': case 'trap_skin': case 'trap_bait': if (m.t === 'trap_set' && !me.admin) { send(ws, { t: 'news', text: '통발은 없어졌어요 · 물고기는 손으로 낚아요' }); break; } trapMsg(ws, me, m); break;   /* 🎣 2026-12-03 통발 없앰 (놓아 둔 것은 걷을 수 있어요) */
    /* ----- 은비랜드 ----- */
    case 'eb_info': case 'eb_buy': case 'eb_shop': case 'eb_slot': case 'eb_race': case 'eb_hilo': case 'eb_wheel': case 'eb_egg': case 'eb_vip': ebMsg(ws, me, m); break;
    case 'ebn_pick': case 'ebn_get': break;   /* 2026-12-02: 은비 주간 숫자 없앰 */   /* ⚠️ 11/16에 위 줄을 덮어써서 은비랜드가 멈췄었어요 (11/17 고침) */
    case 'hs_join': case 'hs_leave': case 'hs_who': case 'hs_hit': case 'hs_boss': if (HUNT_OFF && !me.admin && m.t !== 'hs_leave') break; hsMsg(ws, me, m); break;
    case 'al_go': case 'cel_get': case 'cel_in': case 'cel_t': case 'cel_out': case 'cel_fish': case 'cel_eat': case 'cf_join': case 'cf_leave': case 'cf_hit': case 'pk_join': case 'pk_hit': case 'cel_buy': celMsg(ws, me, m); break;
    case 'shf_go': shfMsg(ws, me); break;
    case 'eb_hilo': case 'eb_wheel': case 'eb_egg': case 'eb_vip': ebMsg(ws, me, m); break;
    /* ----- 오늘의 일 세 가지 다 하면 강화권 1장 (하루 한 번) ----- */
    case 'jtask_all': case 'vday_claim': withLock(me.key, async () => {   // 🏘️ 오늘의 마을 일 (2026-11-05): 세 가지 중 두 가지 → 강화권 3 · 도토리 3 · 선물 하나 · 하루 한 몫, 3일치까지 쌓여요
      const s = me.save; if (!s) return; const v = vdayOf(s);
      if (v.b < 1) return send(ws, { t: 'vday', ok: 0, b: 0, msg: '오늘 몫은 이미 받았어요 · 내일 또 한 몫이 쌓여요 (3일치까지)' });
      v.b--; const e = enhOf(s), out = []; enhDaily(e, out); e.tk = Math.min(ENH.TK_MAX, e.tk + 3); out.push('🏘️ 오늘의 마을 일 완료! 강화권 +3 · 🌰 도토리 +3');
      const delta = {}, cos = [], gout = []; giftRoll(s, e, delta, cos, gout, 0); const got = giveCos(s, cos);
      gout.forEach(t => { if (t !== '새 옷!') out.push('🎁 선물: ' + t); }); for (const k in delta) out.push('🎁 선물: ' + (ITEM_NAME[k.slice(2)] || k.slice(2)) + ' ×' + delta[k]);
      if (Object.keys(delta).length) await changeBag(me.key, delta, null);
      await medAdd(me.key, 3, null, true); queueSave(me.key, s); sendEnh(ws, me, { note: out }); if (got.length) send(ws, { t: 'cos_got', ids: got });
      send(ws, { t: 'vday', ok: 1, b: v.b });
    }).catch(e => console.error('vday', e.message)); break;
    case 'vday_get': if (me.save) send(ws, { t: 'vday', b: vdayOf(me.save).b }); break;
    /* ----- 명장 축복: 하루 한 번, 마을 모두에게 20분 행운 ----- */
    case 'bless': withLock(me.key, () => {
      const s = me.save, job = jobOf(s); if (!job) return; const x = (s.job.xp && s.job.xp[job]) | 0;
      if (x < JR_MASTER) return send(ws, { t: 'news', text: '명장 등급부터 할 수 있어요' });
      if (Date.now() - (s.blessT || 0) < 6 * 3600e3) return send(ws, { t: 'news', text: '축복은 6시간마다 할 수 있어요 (' + Math.ceil((6 * 3600e3 - (Date.now() - s.blessT)) / 60000) + '분 남음)' });
      s.blessT = Date.now(); s.blessd = kstDay(); queueSave(me.key, s);
      for (const [w, p] of players) send(w, { t: 'bless', by: me.name, job, mine: p === me });
    }); break;
    /* ----- 운영자 도구: 공지 · 선물(골드 · 강화권 · 아이템 · 물고기) · 직업 대기 풀기. 운영자 계정만 ----- */
    case 'adm': {
      if (!me.admin) return;
      const ok = text => send(ws, { t: 'adm_ok', text });
      if (m.op === 'errs') { const L = CERRS.slice(-12).reverse(); return send(ws, { t: 'adm_ok', text: L.length ? L.map(e => new Date(e.at + 9 * 3600e3).toISOString().slice(11, 16) + ' ' + e.n + ' [' + e.w + '] ' + e.m + (e.s ? ' ← ' + e.s.slice(0, 80) : '')).join('\n') : '최근 화면 오류가 없어요 🎉' }); }
      if (m.op === 'go_set') { if (!V) return ok('마을 기록을 아직 못 읽었어요'); V.go = V.go || {}; const v = String(m.v || '');
        if (v === 'now') V.go.at = Date.now(); else if (v === 'def') V.go.at = GO_AT0; else if (v === 'reset') { V.gf = {}; V.gr = {}; V.gse = 0; } else { const t = Date.parse(v); if (!t) return ok('날짜를 못 읽었어요'); V.go.at = t; }
        if (v !== 'reset') V.gann = goOpen() ? (v === 'now' ? 0 : 1) : 0; vMark(); broadcast(goPub()); return ok('☁️ 그랜드 오픈: ' + new Date(goAt()).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) + (v === 'reset' ? ' · 최초 기록 · 순위를 지웠어요' : '')); }
      if (m.op === 'use') { const r = useRep(m.days); return send(ws, { t: 'use_rep', days: m.days | 0 || 7, ...r }); }
      if (m.op === 'snap_list') { snapList().then(L => send(ws, { t: 'snap_list', L })).catch(() => { }); return; }
      if (m.op === 'snap_back') { snapBack(m.i, String(m.n || '').trim()).then(tx => send(ws, { t: 'news', text: '💾 ' + tx })).catch(e => send(ws, { t: 'news', text: '💾 되돌리지 못했어요 · ' + e.message })); return; }
      if (m.op === 'snap_now') { snapTake(true).then(() => send(ws, { t: 'news', text: '💾 지금 저장 사진을 찍었어요' })).catch(() => { }); return; }
      if (m.op === 'bh') { bhLoad().then(() => send(ws, Object.assign({ t: 'bh_rep', dd: m.days | 0 || 7 }, bhRep(m.days)))).catch(() => { }); return; }
      if (m.op === 'mp') return mpAdm(m, ok);
      if (m.op === 'ny') return nyAdm(m, ok);
      if (m.op === 'pot') return potAdm(m, ok);
      if (m.op === 'snm') return snmAdm(m, ok);
      if (m.op === 'mf') return mfAdm(m, ok);
      if (m.op === 'cb') return cbAdm(m, ok);
      if (m.op === 'brg') { const b = brgOf(); if (!b) return ok('마을 기록을 아직 못 읽었어요'); if (m.reset) { b.st = 0; b.c = 0; b.w = {}; b.all = []; b.done = 0; } if (m.on != null) b.on = !!m.on; if (m.st != null) { b.st = Math.max(0, Math.min(BRG_ST.length, m.st | 0)); b.c = 0; b.w = {}; } vMark(); for (const [w2, o] of players) if (o.save) send(w2, brgPub(o.save)); return ok('🌉 물결 큰 다리 · ' + (b.on ? '공사 중' : '꺼짐') + ' · ' + b.st + '단계'); }
      if (m.op === 'f5') { if (!V) return ok('마을 기록을 아직 못 읽었어요'); V.f5o = m.on ? Date.now() : 0; vMark(); broadcast({ t: 'f5', o: f5Open() ? 1 : 0 }); return ok(m.on ? '🌫️ 처음 샘 너머 안개를 걷었어요' : '🌫️ 안개를 다시 덮었어요 (처음 샘을 연 이웃이 ' + F5_NEED + '명이 되면 저절로 걷혀요)'); }
      if (m.op === 'pk_set') { const p = pkOf(); if (!p) return ok('마을 기록을 아직 못 읽었어요'); if (m.v === 'open') { p.l = p.d = PK_GOAL; p.op = 1; } else { V.pk = null; pkOf(); } vMark(); celCast({ t: 'pk', pk: pkPub() }); return ok(m.v === 'open' ? '⛰️ 가장 높은 곳 문을 열었어요 (이번 주)' : '⛰️ 이번 주 가장 높은 곳을 처음 상태로 돌렸어요'); }   // 🧪 2026-11-17 시험용
      if (m.op === 'season_go') return seasonGo(ws);
      if (m.op === 'bk_tok') { const t = require('crypto').randomBytes(16).toString('hex'); BK_TOK.set(t, { until: Date.now() + 60e3, by: me.name }); return send(ws, { t: 'bk_tok', tok: t, last: V && V.bkAt || 0 }); }
      /* 🏘️ 2026-12-16 여러 마을: 목록 · 새 마을 · 그 마을 초대 코드 (목록은 1번 마을 V.vlist · 마을 서버는 문(gateway)이 켜요) */
      if (m.op === 'vlist') { const go = on => { const l = [{ n: 1, nm: '1번 마을 (처음 마을)' }].concat(VILLAGE === 1 && V && Array.isArray(V.vlist) ? V.vlist : []); send(ws, { t: 'vlist', cur: VILLAGE, multi: IS_CHILD ? 1 : 0, l: l.map(v => ({ n: v.n, nm: v.nm || v.n + '번 마을', on: (on || {})[v.n] | 0 })) }); }; if (global.gwAsk) global.gwAsk('stats').then(go); else go({}); return; }
      if (m.op === 'vnew') { if (VILLAGE !== 1 || !IS_CHILD) return ok('새 마을은 1번 마을에서 만들어요'); if (!V) return ok('마을 기록을 아직 못 읽었어요'); V.vlist = Array.isArray(V.vlist) ? V.vlist : []; { const MX = Math.max(2, +process.env.MG_MAX || 4); if (V.vlist.length + 1 >= MX) return ok('마을은 ' + MX + '개까지예요 (서버 메모리 · Render 환경 변수 MG_MAX로 늘릴 수 있어요 · 유료로 올린 뒤에)'); } const n = 2 + V.vlist.reduce((a, v) => Math.max(a, (v.n | 0) - 1), 0), nm = String(m.nm || '').trim().slice(0, 12) || n + '번 마을'; V.vlist.push({ n, nm, at: Date.now() }); vMark(); try { process.send({ op: 'spawn', n }); } catch (e) { } return ok('🏘️ ' + nm + ' (' + n + '번)을 만들었어요 · 몇 초 뒤 열려요 · 그 마을 초대 코드를 만들어 보내 주세요'); }
      if (m.op === 'vinv') { const n = m.n | 0; if (n === VILLAGE || !IS_CHILD) { m.op = 'inv'; m.n = 5; } else { global.gwAsk('mkinv', { n, k: 5, by: me.name, f: m.f }).then(c => ok(c && c.length ? '🎟️ ' + n + '번 마을 초대 코드 (45일 · 한 번만)\n' + c.join('\n') : n + '번 마을이 아직 안 열렸어요 · 잠시 뒤 다시')); return; } }
      if (m.op === 'inv') { if (!V) return ok('마을 기록을 아직 못 읽었어요'); const n = Math.max(0, Math.min(10, m.n | 0)), f = String(m.f || '').trim().slice(0, 10);
        if (n) { const c = invNew(n, me.name, f); return ok('🎟️ 새 초대 코드 (45일 · 한 번만)' + (f ? ' · ' + f : '') + '\n' + c.join('\n')); }
        const L = Object.entries(V.inv || {}).sort((a, b) => b[1].at - a[1].at).slice(0, 20).map(([k, r]) => k + ' · ' + (r.u ? '✅ ' + r.u : Date.now() - r.at > INV_MS ? '⌛ 지남' : '⏳ 안 씀') + (r.f ? ' (' + r.f + ')' : ''));
        return ok('🎟️ 초대 코드' + (INVITE_OFF ? ' (지금은 꺼져 있어요 · INVITE_OFF)' : '') + '\n' + (L.join('\n') || '아직 없어요')); }
      if (m.op === 'reset_all') { if (!V) return ok('마을 기록을 아직 못 읽었어요'); V.rsN = (V.season | 0) + 1; vMark(); setTimeout(() => { try { seasonGo(null); } catch (e) { } }, 300); return ok('🧹 모두 처음부터 · 곧 모두 다시 접속돼요'); }
      if (m.op === 'medit') { if (!V) return ok('마을 기록을 아직 못 읽었어요'); const x = m.x | 0, y = m.y | 0, k = ['x', 'f', 't', 'fl', ''].includes(m.k) ? m.k : null; if (k === null || x < 0 || x >= 400 || y < 0 || y >= 130) return;   /* 🗺️ 12-14 운영자 마을 고치기 · 새 출발 때도 안 지워요 */
        V.med = V.med || {}; const key = x + ',' + y; if (k) { if (!(key in V.med) && Object.keys(V.med).length >= 4000) return ok('고친 칸이 너무 많아요 (4천 칸)'); V.med[key] = k; } else delete V.med[key]; vMark(); broadcast({ t: 'medit', x, y, k }); return; }
      if (m.op === 'tn') { if (!V) return ok('마을 기록을 아직 못 읽었어요'); V.tnOn = !V.tnOn; vMark(); broadcast({ t: 'tn', on: V.tnOn ? 1 : 0 }); return ok(V.tnOn ? '🧪 테스트 중 안내를 켰어요' : '🧪 테스트 중 안내를 껐어요'); }   /* 2026-12-15 · 기본은 꺼짐 (친구 초대 시작) */   /* 2026-12-02 · 들어올 때 「테스트 중 · 기록이 지워질 수 있어요」 */
      if (m.op === 'launch') { if (!V) return ok('마을 기록을 아직 못 읽었어요'); if ((V.season | 0) >= 4) return ok('이미 새 출발했어요'); if (m.at === 'def') delete V.lnAt; else V.lnAt = Math.max(0, +m.at || 0); vMark(); broadcast({ t: 'ln', at: launchAt() }); const t = launchAt(); return ok(t ? '🌅 새 출발: ' + new Date(t + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') + ' (한국 시각)' : '🌅 새 출발 꺼짐'); }
      if (m.op === 'tst') { if (!V) return ok('마을 기록을 아직 못 읽었어요'); V.tsl = Array.isArray(V.tsl) ? V.tsl : []; const nm = String(m.n || '').trim();
        const names = () => V.tsl.map(k => (rosterCache.get(k) || {}).name || k).join(' · ') || '아직 없어요';
        if (!nm) return ok('🏷️ 테스트 개척 주민: ' + names()); const k = keyByName(nm); if (!k) return send(ws, { t: 'news', text: '그런 이름이 없어요' });
        if (m.on) { if (!V.tsl.includes(k)) V.tsl.push(k); vMark(); Promise.resolve(withLock(k, async () => { const sv = await loadSave(k); if (!sv) return; sv.tst = 1; giveCos(sv, ['t_tester']); queueSave(k, sv); const l = liveByKey(k); if (l) send(l[0], { t: 'cos_got', ids: ['t_tester'] }); })).catch(() => { }); return ok('🏷️ ' + nm + ' 님 지명 · 지금 명단: ' + names()); }
        V.tsl = V.tsl.filter(x => x !== k); vMark(); Promise.resolve(withLock(k, async () => { const sv = await loadSave(k); if (!sv || !sv.cos) return; sv.tst = 0; sv.cos.own = (sv.cos.own || []).filter(x => x !== 't_tester'); if (sv.cos.look && sv.cos.look.ti === 't_tester') sv.cos.look.ti = ''; sv.rev = (sv.rev | 0) + 1; queueSave(k, sv); })).catch(() => { }); return ok('🏷️ ' + nm + ' 님 뺐어요 (다음 접속부터) · 지금 명단: ' + names()); }
      if (m.op === 'rn') { const k = keyByName(String(m.n || '')); if (!k) return send(ws, { t: 'news', text: '그런 이름이 없어요' }); const v = String(m.v || '').replace(/[^\p{L}\p{N} ]/gu, '').trim().slice(0, 10); withLock(k, async () => { const sv = await loadSave(k); if (!sv) return; sv.rn = v; sv.rev = (sv.rev | 0) + 1; queueSave(k, sv); const l = liveByKey(k); if (l && l[1].save === sv) send(l[0], { t: 'prof_ok', rn: sv.rn, vg: sv.vg || '', rev: sv.rev, note: [] }); send(ws, { t: 'news', text: '👤 ' + m.n + ' 님 실명 → ' + (v || '(비움)') }); }).catch(() => { }); return; }
      if (m.op === 'e30') { if (m.v === 'reset') { delete V.e30; delete V.e40f; } else V.e30 = V.e30 || { n: '운영자 시험', t: Date.now() }; vMark(); broadcast(e30Pub()); return send(ws, { t: 'news', text: '🚪 봉인된 문 ' + (V.e30 ? '열림' : '닫힘') }); }
      if (m.op === 'brag') { const d = kstDay(), r = V && V.dk && V.dk.d === d && V.dk.p[me.key]; const n = r ? r.n | 0 : 0; if (!n) return ok('오늘 직접 낚은 물고기가 아직 없어요'); if (me.bragD === d && (me.bragN | 0) >= 3) return ok('오늘 자랑은 세 번까지예요'); me.bragN = me.bragD === d ? (me.bragN | 0) + 1 : 1; me.bragD = d; broadcast({ t: 'big', g: 3, text: '🎣📣 운영자 ' + me.name + ' 님도 오늘 ' + n.toLocaleString() + '마리를 낚았어요!' }); return ok('자랑했어요 (오늘 ' + n + '마리)'); }   // 2026-11-16: 진짜 오늘 마릿수만 (지어낸 숫자는 안 돼요)
      if (m.op === 'notice') { const text = cleanText(m.text, 80); if (text) { broadcast({ t: 'news', text: '📢 운영자: ' + text }); ok('공지를 보냈어요'); } return; }
      /* ----- 갇힘 · 이동 도구 (2026-11-05) ----- */
      if (m.op === 'users') {   // 👥 유저 현황 (운영자만): 밸런스 볼 때
        return (async () => { const list = []; for (const [key, r] of rosterCache) { const sv = await loadSave(key).catch(() => null); if (!sv) continue; const e = sv.enh || {}, eb = sv.eb || {};
          list.push({ n: r.name, on: !!liveByKey(key), hl: (sv.hu && sv.hu.lv) | 0, cp: cpOf(sv), e: e.lv | 0, em: e.max | 0, tk: e.tk | 0, g: Math.floor(Number(sv.gold) || 0), c: eb.c | 0, sh: shN(sv), sd: sdN(sv), ct: (sv.stats && sv.stats.catches) | 0, job: jobOf(sv) || '', ls: sv.lsd || '', pm: (sv.stats && sv.stats.pm) | 0, ss: sv.season | 0, nc: Object.keys((sv.hunt && sv.hunt.nclr) || {}).length, rw: sv.hunt && sv.hunt.rw === wfWeek() ? 1 : 0 }); }
          list.forEach(u => u.idle = !u.hl && !u.ct && !u.e); list.sort((a, b) => (a.idle - b.idle) || b.hl - a.hl || b.cp - a.cp); send(ws, { t: 'adm_users', list, ss: V ? V.season | 0 : 0 }); })().catch(e => console.error('adm users', e.message));
      }
      if (m.op === 'who') {   // 접속자 위치 · 배낚시 여부
        const list = [...players.values()].map(p => { const tx = Math.floor(p.x / 16), ty = Math.floor(p.y / 16); return { name: p.name, tx, ty, where: ty >= 100 ? '배낚시 바다' : ty >= 60 ? '안개 섬' : '물결마을', pt: !!(party && party.members.includes(p.key)) }; });
        return send(ws, { t: 'adm_who', list, party: party ? { state: party.state, members: party.members.map(k => party.names[k]), hold: party.hold, need: party.need, left: Math.max(0, Math.round((party.end - Date.now()) / 1000)) } : null });
      }
      if (m.op === 'pt_end' || m.op === 'pt_clear') {   // 배낚시 강제 귀항(보상 줌) · 해산(보상 없음)
        if (!party) return ok('지금 배낚시가 없어요');
        if (m.op === 'pt_end' && party.state === 'sea') { ptEnd(); return ok('배낚시를 지금 귀항시켰어요 (보상 지급)'); }
        const mem = party.members.slice(); ptClear(); party = null;
        for (const k of mem) { const l = liveByKey(k); if (l) send(l[0], { t: 'pt', p: null, end: '⚓ 운영자가 배낚시를 마쳤어요' }); }
        ptSend(); return ok('배낚시를 해산했어요');
      }
      if (m.op === 'goto' || m.op === 'summon' || m.op === 'kick') {
        const key2 = String(m.to || '').trim().toLowerCase(), l = liveByKey(key2); if (!l) return ok('지금 접속하지 않은 친구예요');
        const t = l[1];
        if (m.op === 'goto') { send(ws, { t: 'tp', x: t.x, y: t.y, why: t.name + ' 님 옆으로 왔어요' }); return ok(t.name + ' 님에게 갔어요'); }
        if (m.op === 'summon') {
          if (party && party.members.includes(key2) && !(me.y >= 1600)) ptRemove(key2);
          send(l[0], { t: 'tp', x: me.x, y: me.y, why: '🛠️ 운영자 ' + me.name + ' 님이 불렀어요' }); return ok(t.name + ' 님을 내 옆으로 불렀어요');
        }
        send(l[0], { t: 'news', text: '🛠️ 운영자가 연결을 새로 고쳐요. 다시 접속해 주세요' }); setTimeout(() => { try { l[0].close(4000, 'admin'); } catch (e) { } }, 300);
        console.log('운영자', me.name, '연결 끊기', t.name); return ok(t.name + ' 님 연결을 끊었어요');
      }
      /* ----- 운영자 시험 도구 · 편지함 (2026-11-09) ----- */
      if (m.op === 'adq_list') return send(ws, { t: 'adq', list: (V && V.adq || []).slice(-40) });
      if (m.op === 'traphurry') { const T = trapsOf(), t = T[me.key]; if (!t) return ok('놓아둔 통발이 없어요'); t.t0 -= Math.max(1, Math.min(48, m.h | 0)) * 3600e3; vMark(); trapSoon(); return ok('내 통발 시간을 ' + (m.h | 0) + '시간 당겼어요'); }
      if (m.op === 'adq_ok' || m.op === 'adq_no') {
        const q = (V && V.adq || []).find(x => x.id === m.id); if (!q || q.st) return ok('이미 처리했거나 없는 요청이에요');
        if (m.op === 'adq_no') { q.st = 'no'; vMark(); addMail(q.key, '운영자 답장: ' + (cleanText(m.why || '', 60) || '요청을 들어주지 못했어요')); const l = liveByKey(q.key); if (l) send(l[0], { t: 'news', text: '📮 운영자 답장이 왔어요 (교환소 소식함)' }); return send(ws, { t: 'adq', list: V.adq.slice(-40) }); }
        return withLock(q.key, async () => {
          const s = await loadSave(q.key); if (!s) return ok('저장이 없어요');
          if (q.kind === 'refund' && q.cos) {
            const own = s.cos && Array.isArray(s.cos.own) ? s.cos.own : []; if (!own.includes(q.cos)) { q.st = 'gone'; vMark(); return ok('그 치장을 이미 갖고 있지 않아요'); }
            s.cos.own = own.filter(x => x !== q.cos); const L = s.cos.look || {}; for (const k in L) if (L[k] === q.cos) L[k] = k === 'hat' ? 'nohat' : k === 'o' ? 'tee' : ''; if (Array.isArray(s.cosg)) s.cosg = s.cosg.filter(x => x !== q.cos);
            queueSave(q.key, s); await flushSave(q.key); await changeBag(q.key, { g: Math.max(0, Math.min(1e9, q.g | 0)) }, '📮 운영자 환불');
            const l = liveByKey(q.key); if (l) { l[1].save = s; send(l[0], { t: 'cos_back', id: q.cos }); }
          }
          q.st = 'ok'; vMark(); addMail(q.key, '운영자 답장: ' + (q.kind === 'refund' ? '환불해 드렸어요 (' + (q.g | 0).toLocaleString() + ' 골드)' : (cleanText(m.why || '', 60) || '잘 읽었어요! 고마워요')));
          const l = liveByKey(q.key); if (l) send(l[0], { t: 'news', text: '📮 운영자 답장이 왔어요' + (q.kind === 'refund' ? ' · 환불 완료!' : '') });
          send(ws, { t: 'adq', list: V.adq.slice(-40) });
        });
      }
      const key = String(m.to || '').trim().toLowerCase(); if (!key) return;
      const nm = (rosterCache.get(key) || {}).name || (liveByKey(key) || [0, {}])[1].name; if (!nm) return ok('그런 친구가 없어요');
      withLock(key, async () => {
        const l = liveByKey(key);
        if (m.op === 'rescue') {   // 마을로 빼내기: 배낚시에서 내리고 광장으로 (접속 안 했으면 다음 접속 때 광장에서 시작)
          if (party && party.members.includes(key)) ptRemove(key);
          if (l) send(l[0], { t: 'tp', to: 'spawn', why: '🛠️ 운영자가 마을로 데려다 줬어요' });
          const s0 = await loadSave(key); if (s0) { s0.px = 0; s0.py = 0; queueSave(key, s0); await flushSave(key); if (!l) addMail(key, '운영자가 마을 광장으로 데려다 줬어요'); }
          console.log('운영자', me.name, '빼내기', nm); return ok(nm + ' 님을 마을로 빼냈어요' + (l ? '' : ' (다음 접속 때 광장에서 시작)'));
        }
        const s = await loadSave(key); if (!s) return ok(nm + ' 님 저장이 아직 없어요');
        if (m.op === 'setlv') { const e = enhOf(s), n = Math.max(0, Math.min(40, m.n | 0)); e.lv = n; e.max = Math.max(e.max | 0, n); e.star = 0; e.fl = 0; queueSave(key, s); await flushSave(key); if (l) { l[1].save = s; sendEnh(l[0], l[1], { note: ['🛠️ 운영자: 낚싯대 +' + n] }); } return ok(nm + ' 님 낚싯대를 +' + n + '(으)로 맞췄어요'); }
        if (m.op === 'al_set' && /^g\d$/.test(String(m.v))) { const a = alOf(s); a.sg = +String(m.v)[1]; a.gd = a.sg >= 1 ? 1 : 0; queueSave(key, s); await flushSave(key); if (l) { l[1].save = s; send(l[0], celPub(s, l[1])); } return ok(nm + ' 님 이야기 단계 → ' + a.sg); }
        if (m.op === 'al_set') {   // 🧪 2026-11-17: 나그네 이야기 단계 맞추기 (시험용)
          const v = String(m.v || '0'), a = alOf(s); a.ch = Math.max(0, Math.min(4, parseInt(v) | 0)); a.pick = a.ch === 4 ? (v.slice(-1) === 'd' ? 'd' : 'l') : ''; a.sw = 0;
          queueSave(key, s); await flushSave(key); if (l) { l[1].save = s; send(l[0], celPub(s, l[1])); } return ok(nm + ' 님 나그네 이야기를 ' + (a.pick ? (a.pick === 'l' ? '빛' : '그림자') + ' 고른 상태' : a.ch + '장') + '(으)로 맞췄어요'); }
        if (m.op === 'cel_reset') { s.cel = { d: kstDay(), m: 0, eat: 0 }; queueSave(key, s); await flushSave(key); if (l) { l[1].save = s; send(l[0], celPub(s, l[1])); send(l[0], { t: 'cel_left', left: celPub(s, l[1]).left }); } return ok(nm + ' 님 구름 숨결을 다시 채웠어요'); }
        if (m.op === 'skreset') { s.skc = {}; queueSave(key, s); await flushSave(key); if (l) { l[1].save = s; send(l[0], { t: 'sk_reset' }); } return ok(nm + ' 님 직업 기술 대기를 모두 풀었어요'); }
        if (m.op === 'ptreset') { s.ptd = null; queueSave(key, s); await flushSave(key); if (l) { l[1].save = s; send(l[0], { t: 'pt', p: ptPub(), today: 0 }); } return ok(nm + ' 님 오늘 배낚시 횟수를 0으로 돌렸어요'); }
        if (m.op === 'unjob') {   // 직업 바꾸기 대기 14일 · 끝 노드 잠금 풀기
          if (s.job && typeof s.job === 'object') { s.job.t = 0; s.job.ch = 0; }
          queueSave(key, s); await flushSave(key); rosterSet(key, nm, s);
          if (l) send(l[0], { t: 'job_free' }); else addMail(key, '운영자가 직업 바꾸기 대기를 풀어 줬어요. 지금 바로 바꿀 수 있어요');
          return ok(nm + ' 님 직업 대기를 풀었어요');
        }
        /* 🎁 운영자 자유 선물 (2026-11-11): 치장 하나 · 전부, 집 가구 · 섬 물건, 사냥 장비(등급 · 단계 · 부위), 은비 칩, 섬 · 집 크기 */
        if (m.op === 'givecos') { const all = [].concat(...Object.values(LOOK_IDS)).filter(Boolean), ids = m.id === '*' ? all : (all.includes(String(m.id)) ? [String(m.id)] : []); if (!ids.length) return ok('그런 치장은 없어요');
          const got = giveCos(s, ids); queueSave(key, s); await flushSave(key); if (l) { l[1].save = s; send(l[0], { t: 'cos_got', ids: got, quiet: 1 }); }
          return ok(nm + ' 님에게 치장 ' + got.length + '개 줬어요' + (got.length < ids.length ? ' (이미 가진 ' + (ids.length - got.length) + '개 빼고)' : '')); }
        if (m.op === 'giveobj') { const id = String(m.id || ''), n = Math.max(-99, Math.min(99, m.n | 0)) || 1, home = m.kind === 'h'; if (home ? !HOME_FUR[id] : !ISL_OBJ[id]) return ok('그런 물건은 없어요');
          const h = home ? homeOf(s) : islOf(s); h.own[id] = Math.max(0, (h.own[id] | 0) + n); queueSave(key, s); await flushSave(key); if (l) l[1].save = s;
          return ok(nm + ' 님 ' + (home ? '집' : '섬') + ' 「' + id + '」 ' + (n > 0 ? '+' : '') + n + ' (지금 ' + h.own[id] + '개)'); }
        if (m.op === 'givegear') { const h = s.hunt && typeof s.hunt === 'object' ? s.hunt : (s.hunt = { w: 0, a: 0, b: 0, sw: 0 }); h.inv = Array.isArray(h.inv) ? h.inv : [];
          const n = Math.max(1, Math.min(10, m.n | 0)), made = []; for (let i = 0; i < n; i++) { const it = mkItem(m.tier | 0, m.g | 0, m.sl === 'rand' ? null : m.sl); invPut(h, it); made.push(it); }
          queueSave(key, s); await flushSave(key); if (l) { l[1].save = s; send(l[0], { t: 'rpg', hunt: h }); }
          return ok(nm + ' 님에게 【' + RPG_GN[made[0].g] + '】 ' + made.map(it => RPG_SN[it.t]).join(' · ') + ' 줬어요 (' + (m.tier | 0) + '단계)'); }
        if (m.op === 'givechip') { const e = ebOf(s), n = Math.max(-1e9, Math.min(1e9, Math.round(+m.n || 0))); e.c = Math.max(0, (e.c | 0) + n); queueSave(key, s); await flushSave(key); if (l) { l[1].save = s; send(l[0], ebPub(s, l[1])); }
          return ok(nm + ' 님 은비 칩 ' + (n > 0 ? '+' : '') + n + ' (지금 ' + e.c + ')'); }
        if (m.op === 'setsize') { const lv = Math.max(0, Math.min(3, m.n | 0)); if (m.kind === 'h') homeOf(s).lv = lv; else islOf(s).lv = lv; queueSave(key, s); await flushSave(key); if (l) l[1].save = s; return ok(nm + ' 님 ' + (m.kind === 'h' ? '집' : '섬') + ' 크기를 ' + lv + '단계로 맞췄어요'); }
        if (m.op === 'give') {
          const k = String(m.k || ''), lim = k === 'g' ? 1e12 : 1e7, n = Math.max(-lim, Math.min(lim, Math.round(+m.n || 0))); if (!n) return;
          if (k === 'cc') { s.celc = Math.max(0, (s.celc | 0) + n); queueSave(key, s); await flushSave(key); if (l) { l[1].save = s; send(l[0], { t: 'celc', n: s.celc }); } return ok(nm + ' 님 💧 구름 방울 ' + (n > 0 ? '+' : '') + n + ' (지금 ' + s.celc + ')'); }
          if (k === 'tk' || k === 'es') {
            const e = enhOf(s); if (k === 'tk') e.tk = Math.max(0, Math.min(ENH.TK_MAX, e.tk + n)); else e.es = Math.max(0, (e.es | 0) + n); queueSave(key, s); await flushSave(key);
            if (l) { l[1].save = s; sendEnh(l[0], l[1], {}); }
          } else {
            if (!keyKind(k)) return ok('그런 물건은 없어요');
            await changeBag(key, { [k]: n }, null);   // 2026-11-11: 받는 사람에게도 조용히
          }
          return ok(nm + ' 님에게 ' + (k === 'g' ? '골드' : k === 'tk' ? '강화권' : k === 'es' ? '💠 꿈의 정수' : k) + ' ' + n + ' 보냈어요');
        }
      }).catch(e => { console.error('adm', e.message); ok('처리하지 못했어요'); });
      break;
    }
    /* ----- 친구 물고기 보기: 친구 가방에 있는 물고기 · 친구 도감에 없는 내 물고기 ----- */
    case 'fr_list': (async () => {
      const mine = invOf(me.save), live = new Set([...players.values()].map(p => p.key)), list = [];
      for (const key of rosterCache.keys()) {
        if (key === me.key) continue;
        const sv = await loadSave(key); if (!sv) continue;
        const inv = invOf(sv), dex = sv.dex || {}, have = [];
        for (const k in inv) if ((inv[k] | 0) > 0 && validFish(+k)) have.push([+k, inv[k] | 0]);
        const lack = Object.keys(mine).filter(k => (mine[k] | 0) > 0 && validFish(+k) && !(dex[k] && dex[k].n > 0)).map(Number);
        const l = liveByKey(key);
        list.push({ name: (rosterCache.get(key) || {}).name || key, on: live.has(key), id: l ? l[1].id : 0, have, lack });
      }
      send(ws, { t: 'fr_list', list });
    })().catch(e => console.error('fr_list', e.message)); break;
    case 'life': break;   /* 💰 반짝 조각 없음 */
    case 'life_old': withLock(me.key, () => {
      const r = LIFE_RULE[m.src]; if (!r || !me.save) return;
      const id = cleanText(m.id, 12), cd = lifeCd.get(me.key) || {}, k = m.src + (r.per ? ':' + id : ''), now = Date.now();
      if (cd[k] && now - cd[k] < r.cd * 1000) return;
      cd[k] = now; lifeCd.set(me.key, cd);
      const e = enhOf(me.save), out = []; enhDaily(e, out);
      if (out.length) { queueSave(me.key, me.save); sendEnh(ws, me, { note: out }); }
      if (Math.random() < r.ch) {   // 조각은 땅에 떨어지고, 주워야(pick) 가방에 들어가요
        const dr = me.drops || (me.drops = new Map());
        for (const [k2, d] of dr) if (now - d.at > DROP_MS) dr.delete(k2);
        let lying = 0; for (const d of dr.values()) lying += d.n;
        const n = Math.min(r.n, ENH.PIECE_CAP - e.pcd - lying);
        if (n <= 0) return send(ws, { t: 'news', text: '오늘 모을 수 있는 반짝 조각은 다 모았어요' });
        const did = ++dropSeq; dr.set(did, { n, at: now });
        send(ws, { t: 'drop', src: m.src, id, did, n });
      }
    }); break;
    case 'pick': withLock(me.key, () => {
      const dr = me.drops, d = dr && dr.get(m.did); if (!d || !me.save) return;
      dr.delete(m.did); if (Date.now() - d.at > DROP_MS) return;
      const e = enhOf(me.save), out = []; enhDaily(e, out); enhAddPiece(e, d.n, out);
      queueSave(me.key, me.save); sendEnh(ws, me, { note: out });
    }); break;
    /* ----- 물결호: 마을 기부함. 서로 다른 친구 4명 이상이 기부하고, 공방 장인(바꾼 지 2주 지난)이 조립해요 ----- */
    case 'don_list': boxState().then(b => send(ws, Object.assign({ t: 'don_list' }, b))).catch(e => console.error('don_list', e.message)); break;
    case 'don_put': withLocks([me.key, '__box'], async () => {   // 기부는 한 번에 하나씩 (넘치지 않게)
      const s = me.save; if (!s || vBoat) return;
      const k = mkKey(m.k), need = BOAT_NEED[k]; if (!need) return;
      const b = await boxState(), sk = k.startsWith('i:') ? k.slice(2) : k, mine = s.don && s.don[k] | 0;
      const left = k === 'g' ? Infinity : need - (b.tot[sk] | 0); let n = Math.min(m.n | 0, left, donCap(k) - mine);
      if (n <= 0) return send(ws, { t: 'news', text: left <= 0 ? '그 재료는 다 모였어요' : '한 사람이 넣을 수 있는 만큼 넣었어요. 다른 친구 몫이에요' });
      if (!hasKey(s, k, n)) return send(ws, { t: 'news', text: '가진 게 모자라요' });
      const don = s.don && typeof s.don === 'object' ? s.don : (s.don = {}); don[k] = (don[k] | 0) + n;
      await changeBag(me.key, { [k]: -n }, '마을 기부함에 기부했어요!');
    }).then(async () => { const b = await boxState(); broadcast(Object.assign({ t: 'don_list' }, b)); }).catch(e => console.error('don_put', e.message)); break;
    case 'boat_build': {
      const keys = [...rosterCache.keys()];
      withLocks(keys.concat([me.key]), async () => {
        const s = me.save; if (!s) return; if (vBoat) return send(ws, { t: 'news', text: '물결호는 이미 있어요!' });
        const b = await boxState();
        if (Object.keys(BOAT_NEED).some(k => (b.tot[k.startsWith('i:') ? k.slice(2) : k] | 0) < BOAT_NEED[k])) return send(ws, { t: 'news', text: '기부함 재료가 아직 모자라요' });
        if (b.donors.length < DONORS_NEED) return send(ws, { t: 'news', text: '서로 다른 친구 ' + DONORS_NEED + '명이 기부해야 해요 (지금 ' + b.donors.length + '명)' });
        for (const key of keys) { const sv = await loadSave(key); if (sv && sv.don && Object.keys(sv.don).length) { sv.don = {}; queueSave(key, sv); } }
        s.boat = 1; vBoat = { by: me.name, with: b.donors }; queueSave(me.key, s); await flushSave(me.key);
        broadcast({ t: 'news', text: '⛵ ' + b.donors.join(', ') + ' 님이 함께 모은 물결호를 ' + me.name + ' 님이 조립했어요! 먼바다 부두 끝에서 안개 섬으로 갈 수 있어요' });
        rosterSend(true);
      }).catch(e => console.error('boat_build', e.message));
      break;
    }
    /* ----- 🍃 손맛 모드 (2026-11-16): 도감에 없는 물고기만 · 아주 천천히 · 기다린 시간만큼 큰 보상 (시간은 서버가 재요) ----- */
    case 'slow_cast': me.slowAt = Date.now(); break;
    case 'slow_got': break;   /* 2026-12-02: 손맛 모드 없앰 */
    case 'slow_got_old': withLock(me.key, () => {
      const s = me.save, t0 = me.slowAt | 0; me.slowAt = 0; if (!s || !t0) return;
      const min = Math.min(150, (Date.now() - t0) / 60000); if (min < 4) return;   // 손맛 모드는 가장 짧아도 5분이에요
      const id = m.id | 0, rar = Math.max(0, Math.min(4, fishRar(id) | 0)), RM = [1, 1.3, 1.7, 2.4, 3.5][rar];
      const g = Math.round((Math.min(3e4, fishPrice(id)) * 25 + 200) * min * RM / 10) * 10,   /* 2026-11-30 물고기 값에 맞춰: 연못 흔함 5분 ≈ 2천 · 먼 낚시터 전설 2시간 ≈ 수억 */ tk = Math.floor((1 + min / 15) * RM), es = Math.floor(min / 20) + (rar >= 3 ? 1 : 0);   // 5분 흔한 물고기 ≈ 100만 · 2시간 전설 ≈ 8,400만 · 정수 7
      const e = enhOf(s), out = []; enhDaily(e, out); e.tk = Math.min(ENH.TK_MAX, e.tk + tk); if (es) e.es = (e.es | 0) + es;
      s.gold = (Number(s.gold) || 0) + g; s.rev = (s.rev | 0) + 1; queueSave(me.key, s);
      out.unshift('🍃 ' + Math.round(min) + '분을 기다려 만난 물고기 · 골드 +' + g.toLocaleString() + ' · 강화권 +' + tk + (es ? ' · 💠 꿈의 정수 +' + es : ''));
      sendEnh(ws, me, { dgold: g, rev: s.rev, note: out });
      if (min >= 60) broadcast({ t: 'news', text: '🍃 ' + me.name + ' 님이 ' + Math.round(min) + '분 동안 고요히 기다려 새 물고기를 만났어요' }, ws);
    }); break;
    /* ----- 낚시터 정복: 한 낚시터를 다 채우면 강화권 · 골드 · 전용 옷 세트 ----- */
    case 'zone_rw': withLock(me.key, () => {
      const s = me.save, z = m.z | 0; if (!s || z < 1 || z > 6) return;
      const zr = Array.isArray(s.zrw) ? s.zrw : (s.zrw = []); if (zr.includes(z)) return send(ws, { t: 'cos_got', ids: [], zrw: zr });
      const dex = s.dex || {}; if (!zoneFishIds(z).every(id => dex[id] && dex[id].n > 0)) return;
      zr.push(z); const e = enhOf(s), out = []; enhDaily(e, out); e.tk = Math.min(ENH.TK_MAX, e.tk + ZRW.tk[z - 1]);
      const g = ZRW.g[z - 1]; s.gold = (Number(s.gold) || 0) + g; s.rev = (s.rev | 0) + 1;
      const ids = giveCos(s, ZONE_COS[z] || []); queueSave(me.key, s);
      sendEnh(ws, me, { dgold: g, rev: s.rev, note: out });
      send(ws, { t: 'cos_got', ids, zrw: zr, z });
      broadcast({ t: 'news', text: '🏆 ' + me.name + ' 님이 「' + ZONE_NAMES[z - 1] + '」을(를) 정복했어요!' }, ws);
    }); break;
    /* ----- 손맛 정복: 직접 낚은 물고기로 한 낚시터를 다 채우면 강화권 · 칭호 · 낚싯대(섬은 옷). 여섯 곳 다 채우면 명인 세트 ----- */
    case 'szone_rw': withLock(me.key, () => {
      const s = me.save, z = m.z | 0; if (!s || z < 1 || z > 6) return;
      const zr = Array.isArray(s.szrw) ? s.szrw : (s.szrw = []); if (zr.includes(z)) return send(ws, { t: 'sz_got', ids: [], szrw: zr });
      const sd = sdexOf(s); if (!zoneFishIds(z).every(id => (sd[id] | 0) > 0)) return;
      zr.push(z); const e = enhOf(s), out = []; enhDaily(e, out);
      let tk = SZRW_TK[z - 1], cos = SZ_COS[z].slice(); const all = [1, 2, 3, 4, 5, 6].every(x => zr.includes(x));
      if (all) { tk += SZ_ALL_TK; cos = cos.concat(SZ_ALL); }
      e.tk = Math.min(ENH.TK_MAX, e.tk + tk);
      const ids = giveCos(s, cos); queueSave(me.key, s);
      sendEnh(ws, me, { note: out });
      send(ws, { t: 'sz_got', ids, szrw: zr, z, tk, all });
      broadcast({ t: 'news', text: '🎣 ' + me.name + ' 님이 직접 낚은 물고기로 「' + ZONE_NAMES[z - 1] + '」 손맛 도감을 다 채웠어요!' + (all ? ' 손맛 명인 탄생!' : '') }, ws);
      rosterSoon();
    }); break;
    /* ----- 4인 배낚시 ----- */
    case 'pt_open': case 'pt_join': case 'pt_board': case 'pt_leave': case 'pt_go': case 'pt_catch': case 'pt_tap': case 'pt_miss': case 'pt_home': ptMsg(ws, me, m); break;
    /* ----- 도감 박사의 예보: 마을 모두에게 ----- */
    case 'vil_note': {
      if (!jobRank(me.save, 'sch', 'fc') && !jobRank(me.save, 'sch', 'cap')) return;
      const text = cleanText(m.text, 80); if (!text) return;
      vNote = { d: kstDay(), by: me.name, text }; broadcast({ t: 'vil_note', note: vNote }); break;
    }
    /* ----- 위탁 판매: 맡긴 물고기는 서버가 들고 있다가 떠돌이 상인이 팔아요 ----- */
    case 'cs_list': csList(ws, me).catch(e => console.error('cs_list', e.message)); break;
    case 'cs_put': withLock(me.key, async () => {
      const id = m.id, n = Math.min(99, m.n | 0); if (!validFish(id) || n <= 0 || !me.save || !has(me.save, id, n)) return;
      const cs = Array.isArray(me.save.cs) ? me.save.cs : (me.save.cs = []);
      if (cs.length >= 12 && !cs.some(c => c.id === id)) return send(ws, { t: 'news', text: '위탁은 12종까지 맡길 수 있어요' });
      await changeBag(me.key, { [id]: -n }, null);
      const c = cs.find(c => c.id === id); if (c) c.n += n; else cs.push({ id, n });
      queueSave(me.key, me.save);
    }).then(() => csList(ws, me)).catch(e => console.error('cs_put', e.message)); break;
    case 'cs_take': withLock(me.key, async () => {
      const cs = me.save && Array.isArray(me.save.cs) ? me.save.cs : []; const i = cs.findIndex(c => c.id === m.id); if (i < 0) return;
      const c = cs.splice(i, 1)[0]; await changeBag(me.key, { [c.id]: c.n }, '맡긴 물고기를 돌려받았어요');
    }).then(() => csList(ws, me)).catch(e => console.error('cs_take', e.message)); break;
    case 'cs_sell': {
      if (!jobRank(me.save, 'mer', 'cons')) return send(ws, { t: 'news', text: '위탁 판매는 떠돌이 상인만 할 수 있어요' });
      const keys = [...rosterCache.keys()];
      withLocks(keys.concat([me.key]), async () => {
        let mine = 0, cnt = 0;
        for (const key of keys) {
          const sv = await loadSave(key); if (!sv || !Array.isArray(sv.cs) || !sv.cs.length) continue;
          let got = 0; for (const c of sv.cs) { const v = fishPrice(c.id) * c.n; got += Math.floor(v * 1.15); mine += Math.floor(v * .15); cnt += c.n; }
          sv.cs = []; sv.gold = (Number(sv.gold) || 0) + got; sv.rev = (sv.rev | 0) + 1;
          const l = liveByKey(key);
          if (l && l[1].save === sv) send(l[0], { t: 'enh', enh: enhOf(sv), dgold: got, rev: sv.rev, note: ['위탁 판매 완료! 골드 +' + got] });
          else addMail(key, me.name + ' 님이 맡긴 물고기를 팔아 줬어요. 골드 +' + got);
          queueSave(key, sv); await flushSave(key);
        }
        if (!cnt) return send(ws, { t: 'news', text: '위탁함이 비어 있어요' });
        me.save.gold = (Number(me.save.gold) || 0) + mine; me.save.rev = (me.save.rev | 0) + 1;
        send(ws, { t: 'jxp', job: 'mer', n: Math.min(120, 20 + cnt * 2) });
        queueSave(me.key, me.save); sendEnh(ws, me, { dgold: mine, rev: me.save.rev, note: ['위탁 ' + cnt + '마리를 팔았어요 · 내 몫 골드 +' + mine] });
      }).then(() => csList(ws, me)).catch(e => console.error('cs_sell', e.message));
      break;
    }
    /* ----- 동물 친구 보상: 산책 · 냄새 소원은 하루 한 번, 선물은 짝꿍 레벨만큼 ----- */
    case 'pet_rw': withLock(me.key, () => {
      const s = me.save; if (!s) return;
      const rw = petRwOf(s), e = enhOf(s), out = []; enhDaily(e, out);
      let g = 0, tk = 0, label = '';
      if (m.kind === 'wish') {
        if (rw.wish) return send(ws, { t: 'news', text: '오늘 냄새 소원 보상은 이미 받았어요' });
        const id = m.id, dex = s.dex || {}, hasD = k => !!(dex[k] && dex[k].n > 0);
        if (!Number.isInteger(id) || id < 0 || id >= FISH_N || zonesOf(s).indexOf(fishZone(id)) < 0) return;
        const full = !!m.full;
        if (full && !hasD(id)) return send(ws, { t: 'news', text: '도감에 없는 물고기예요' });
        if (!full && !Object.keys(dex).some(k => +k < FISH_N && +k !== id && fishZone(+k) === fishZone(id) && hasD(k))) return send(ws, { t: 'news', text: '같은 낚시터 물고기가 도감에 없어요' });
        rw.wish = 1; const w = WISH_RW[fishRar(id)], wr = jobRank(s, 'tam', 'walk'); g = (full ? w.g : Math.round(w.g / 2)) + 100 * wr; tk = (full ? w.tk : Math.floor(w.tk / 2)) + wr; label = '냄새 소원 보상';
      } else if (m.kind === 'fetch') {
        const sp = s.pets && typeof s.pets === 'object' ? s.pets : {}, pt = sp._ && PET_IDS.includes(sp._.pt) ? sp._.pt : 'ruby', L = petLvOf(petXp(sp[pt]));
        if (rw.fetch >= (L < 20 ? 0 : fetchMax(L) + jobRank(s, 'tam', 'gift'))) return;
        rw.fetch++; const tkP = (L >= 70 ? .12 : .06) * (pt === 'ruby' ? 1.5 : 1);
        if (Math.random() < tkP * 2) tk = 1; else g = 150 + L * 15;
        label = '선물 주머니';
      } else return;
      if (tk) e.tk = Math.min(ENH.TK_MAX, e.tk + tk);
      const extra = { note: out.concat([label + ': ' + [g ? '골드 +' + g : '', tk ? '강화권 +' + tk : ''].filter(Boolean).join(' · ')]) };
      if (g) { s.gold = (Number(s.gold) || 0) + g; s.rev = (s.rev | 0) + 1; extra.dgold = g; extra.rev = s.rev; }
      queueSave(me.key, s); sendEnh(ws, me, extra);
    }).catch(e => console.error('pet_rw', e.message)); break;
    /* ----- 스테이터스 창 · 인기도 ----- */
    case 'prof': {
      const l = liveById(m.id); if (!l) return;
      const o = l[1], s = o.save || {}, dex = s.dex || {};
      /* 🔎 친구 상세 (2026-11-12): 용사 · 낀 장비 · 치장 · 마을에 같은 걸 가진 사람 수 */
      const hh = s.hunt && typeof s.hunt === 'object' ? s.hunt : {}, inv = Array.isArray(hh.inv) ? hh.inv : [], eq = {};
      for (const k of RPG_SLOTS) { const it = inv[hh['eq' + k]]; if (it && it.t === k) eq[k] = it; }
      const lk = o.look || {}, wear = ['ti', 'hat', 'o', 'bk', 'fa', 'rod', 'bob', 'ft', 'tf', 'rg'].map(k => lk[k]).filter(Boolean); if ((lk.h | 0) >= HAIR_FREE) wear.push('hc' + (lk.h | 0)); if (lk.hs | 0) wear.push('hs' + (lk.hs | 0));
      villageOwn().then(VO => { const cnt = {}, gcnt = {}; wear.forEach(id => cnt[id] = VO.cos.get(id) || 0);
        for (const k in eq) gcnt[k] = VO.gmax.filter(g => (g[k] | 0) >= (eq[k].g | 0)).length;
        send(ws, { t: 'prof_x', id: o.id, hu: { lv: (s.hu && s.hu.lv) | 0, cp: cpOf(s) }, eq, cnt, gcnt }); }).catch(() => { });
      const pets = {}, sp = s.pets && typeof s.pets === 'object' ? s.pets : {};
      for (const k of PET_IDS) { const st = sp[k]; if (!st || typeof st !== 'object') continue;
        pets[k] = { a: Math.max(0, Math.min(100, st.a | 0)), xp: Math.floor(petXp(st)), h: Math.max(0, Math.min(100, st.h | 0)), hd: typeof st.hd === 'string' ? st.hd.slice(0, 10) : '' }; }
      if (sp._ && PET_IDS.includes(sp._.pt)) pets._ = { pt: sp._.pt };
      send(ws, { t: 'prof', id: o.id, name: o.name, ti: o.look.ti, e: o.look.e, max: s.enh ? s.enh.max | 0 : 0,
        pop: popOf(s), pets, catches: s.stats ? s.stats.catches | 0 : 0, dex: Object.keys(dex).filter(k => dex[k] && dex[k].n > 0).length,
        job: jobOf(s) ? { id: jobOf(s), r: jrOf(s, jobOf(s)), cap: jobRank(s, jobOf(s), 'cap') > 0 } : null,
        help: s.help ? { n: s.help.n | 0, t: s.help.d === kstDay() ? s.help.t | 0 : 0 } : { n: 0, t: 0 }, evn: s.evn | 0, rn: s.rn || '', vg: s.vg || '',
        sd: Object.keys(s.sdex || {}).length, shn: Object.keys(s.shiny || {}).filter(k => (s.shiny[k] | 0) > 0).length, ezn: (Array.isArray(s.ez) ? s.ez.length : 0) + zonesOf(s).filter(z => z >= 2 && z <= 6).length, cosn: (s.cos && Array.isArray(s.cos.own)) ? s.cos.own.length : 0, rdn: Object.keys((s.ride && s.ride.own) || {}).length, cpl: s.cp && typeof s.cp === 'object' ? cpLvS(Number(s.cp.xp) || 0) : 0 });
      break;
    }
    case 'pop': {
      const l = liveById(m.id), v = m.v === 1 ? 1 : 0; if (!l || !v) return;   // 내리기는 없앴어요 (친구끼리 상처만 남아서)
      const [tws, T] = l; if (T.key === me.key) return;
      withLocks([me.key, T.key], () => {
        if (!me.save || !T.save) return send(ws, { t: 'news', text: '잠시 뒤에 다시 해 주세요' });
        const gv = me.save.popGv && typeof me.save.popGv === 'object' ? me.save.popGv : (me.save.popGv = {}), day = kstDay();
        if (gv[T.key] === day) return send(ws, { t: 'news', text: T.name + ' 님에게는 오늘 이미 하트를 줬어요' });
        for (const k in gv) if (gv[k] !== day) delete gv[k];   // 지난 날 기록 정리
        gv[T.key] = day;
        const p = popOf(T.save); p.n += v; if (v > 0) p.up++; else p.dn++; T.save.pop = p;
        queueSave(me.key, me.save); queueSave(T.key, T.save);
        send(ws, { t: 'pop_ok', id: T.id, v, pop: p });
        send(tws, { t: 'pop_got', name: me.name, v, pop: p });
      }).catch(e => console.error('pop', e.message));
      break;
    }
  }
}
/* ---------- 마을 행사: 직업마다 하루 한 번 개최 (버튼 하나 → 저절로 진행 → 결과 뉴스) ----------
   참가는 평소 하던 행동 그대로 (낚시하면 대회 참가, 지나가다 사 먹기, 놀이터에 서 있기). index.html EV_KIND와 같아야 해요 */
const EV_KIND = {
  cup: { job: 'fish', min: 30, name: '월척 대회', ic: '🏆' },
  bounty: { job: 'sch', min: 60, name: '현상수배', ic: '🎯' },
  stall: { job: 'cra', min: 30, name: '포장마차', ic: '🍢' },
  play: { job: 'tam', min: 30, name: '펫 놀이터', ic: '🐾' },
  auc: { job: 'mer', min: 20, name: '반짝 장터', ic: '🔔' }
};
const EV_MAX = 3, STALL_MENU = ['soup', 'grill', 'snack', 'charm'], STALL_EACH = 3, PLAY_R = 4 * 16, NEAR_R = 3 * 16;
const AUC_TI = ['t_a_pearl', 't_a_moon', 't_a_tea', 't_a_star', 't_a_cloud', 't_a_sea'];   // 장터에서만 나오는 칭호
const AUC_MAT = [['knack', 4], ['knack', 6], ['toy', 1], ['charm', 2]];
const EV_TI = ['t_cup', 't_bounty', 't_host'], HOST_TI_N = 5;   // 대회 우승 · 현상금 사냥꾼 · 행사 5번 연 사람
const JR_X = [0, 300, 1200, 4000, 15000, 40000, 100000];   // 대명장 · 전설 · 신화 (index.html JR과 같아요)
const jrOf = (s, job) => { const x = s && s.job && s.job.xp ? s.job.xp[job] | 0 : 0; let r = 0; for (let i = 0; i < JR_X.length; i++) if (x >= JR_X[i]) r = i; return r; };
const evs = new Map(); let evSeq = 0, evT = 0;
const evLeft = e => Math.max(0, e.end - Date.now());
function evPub(e) {
  const o = { id: e.id, kind: e.kind, host: e.hostName, x: e.x, y: e.y, end: e.end, n: e.parts.size };
  if (e.kind === 'cup') o.top = [...e.board.values()].sort((a, b) => b.r - a.r).slice(0, 5).map(b => ({ name: b.name, r: b.r, fish: b.fish, len: b.len }));
  if (e.kind === 'bounty') { o.fish = e.fish; o.win = e.win || null; }
  o.fest = !!e.fest; o.mega = !!e.mega;
  if (e.kind === 'stall') { o.menu = STALL_MENU.map(k => ({ k, price: stallPrice(k), n: e.stock[k] | 0 })); o.sold = e.sold; }
  if (e.kind === 'auc') o.lots = e.lots.map(l => ({ k: l.k, id: l.id, n: l.n, min: l.min, bid: l.bid, by: l.byName || '', next: aucNext(l) }));
  return o;
}
const evList = () => [...evs.values()].map(evPub);
function evSoon() { if (evT) return; evT = setTimeout(() => { evT = 0; broadcast({ t: 'ev', list: evList() }); }, 300); }
const stallPrice = k => Math.round((ITEM_NPC[k] || 0) * .5);
const aucNext = l => l.bid ? Math.max(l.bid + 100, Math.ceil(l.bid * 1.1 / 10) * 10) : l.min;
/* 서버가 주는 강화권 · 옷 (잠금 안에서 부르기) */
/* 🎫 강화 보상 (2026-11-17): 모두 골드보다 낚시 강화를 원해요 → 강화권은 5배 · 💠 꿈의 정수도 함께 · 큰 상은 「강화 상자」 (강화권 · 정수 · 별) */
const TK_X = 1, PACK = { S: { tk: 40, es: 60, st: 120 }, A: { tk: 15, es: 25, st: 40 }, B: { tk: 6, es: 8, st: 12 }, C: { tk: 2, es: 2, st: 3 } };   /* 2026-11-30 한 바퀴 점검: 강화권 ×5 · 상자 강화권 120장이 하루 출석의 24배라 줄였어요 (별 · 정수는 그대로) */
function enhApply(s, tk, es, st) { const E = enhOf(s); if (tk) E.tk = Math.min(ENH.TK_MAX, (E.tk | 0) + tk); if (es) E.es = Math.min(ES_MAX, (E.es | 0) + es); let up = 0; if (st) { E.star = (E.star | 0) + st; while (E.lv < ENH.MAX && E.star >= ENH.S[E.lv]) { E.star -= ENH.S[E.lv]; E.lv++; up++; } E.max = Math.max(E.max | 0, E.lv); } return up; }
const packTxt = (P, up) => '🎫 강화권 +' + P.tk + ' · 💠 정수 +' + P.es + ' · ⭐ 별 +' + P.st + (up ? ' · 낚싯대 +' + up + '단계!' : '');
const PACK_G = { S: 1e6, A: 2e5, B: 5e4, C: 1e4 };   /* 안 써요 */
const PACK_TK = { S: 3, A: 2, B: 1, C: 1 };   /* 🎟️ 2026-12-03 조돌맹 「이제 돈으로 다 하지 않나」: 상자 = 탈것 뽑기권 (순위 · 대회 보상에 골드를 안 줘요) */   /* 💰 2026-12-02 저녁: 강화 상자 = 골드 (강화권 · 정수 · 별 대신) */
/* 🎟️ 12-23 조돌맹 「1 · 2 · 3등 · 보상 후하게 · 주간이면 탈것 뽑기권 1000장은」: 하루 낚시왕 DK_TK · 주간 낚시 대회 WK_TK (1~3등 · 뽑기권만 · 골드 없음) */
const DK_TK = [100, 50, 30], WK_TK = [1000, 500, 300];
function tkKeyOf(name) { for (const [k, r] of rosterCache) if (r && r.name === name) return k; return null; }
/* 🎁 12-25 조돌맹 「보상을 돈이나 탈것 말고 감성적으로 · 다른 아이디어」: 예전 뽑기권 · 강화 상자 보상은 모두 「물결 보물」 하나로 (돈으로 못 사는 것 · 처음 찾으면 보물관에 이름) · 많이 받던 보상일수록 높은 등급 이상 */
const tkToT = n => n >= 1000 ? 4 : n >= 300 ? 3 : n >= 100 ? 2 : n >= 30 ? 1 : 0;
function tdGift(key, minT, why) { minT = 0;   /* 12-25 밤 조돌맹 「주간 1등도 똑같이 랜덤으로 · 늘 헤비 유저라」: 보상 보물도 등급은 낚을 때와 같은 운 (minT는 안 써요) */ if (!key) return Promise.resolve(); return withLock(key, async () => { const s = await loadSave(key); if (!s) return; let q = null; for (let t = minT | 0; t >= 0 && !q; t--) q = tdRoll(s, t);
  if (!q) { addMail(key, why + ' · 물결 보물을 이미 모두 모았어요'); return; } giveCos(s, [q.id]); s.rev = (s.rev | 0) + 1; queueSave(key, s); const nm = (rosterCache.get(key) || {}).name || key, first = tdxMark({ name: nm }, q.id);
  const l = liveByKey(key); if (l && l[1].save === s) send(l[0], { t: 'td', id: q.id, T: q.T, rev: s.rev, first: first ? 1 : 0, why }); addMail(key, why + ' · 🎁 ' + TD_TN[q.T] + ' 보물 하나 (가방 · 보물관에서 봐요)');
  if (q.T >= 4) broadcast({ t: 'big', g: 3, text: '🎁 ' + nm + ' 님이 ' + TD_TN[q.T] + ' 보물을 받았어요' }); }).catch(e => console.error('tdGift', e.message)); }
function tkGift(key, n, why) { if (!key || !(n > 0)) return; tdGift(key, tkToT(n), why); }
function tkGift0(key, n, why) { if (!key || !(n > 0)) return; withLock(key, async () => { const s = await loadSave(key); if (!s) return; rideOf(s).tk = (rideOf(s).tk | 0) + n; queueSave(key, s); const txt = why + ' · 🎟️ 탈것 뽑기권 +' + n; const l = liveByKey(key); if (l && l[1].save === s) sendEnh(l[0], l[1], { note: [txt] }); addMail(key, txt); }).catch(e => console.error('tkGift', e.message)); }
async function enhPack(key, tier, why, n) { const P0 = PACK[tier]; if (!P0) return; n = n || 1; { const mt = { S: 2, A: 1, B: 0, C: 0 }[tier] | 0, w = String(why || '').replace(/강화 상자|선물/g, '').trim(); for (let i = 0; i < Math.min(3, n); i++) await tdGift(key, mt, w || '물결마을의 선물'); return; } { const t = (PACK_TK[tier] || 0) * n; return withLock(key, async () => { const s = await loadSave(key); if (!s) return; rideOf(s).tk += t; queueSave(key, s); const txt = '🎟️ ' + why.replace(/강화 상자/g, '선물') + ' · 탈것 뽑기권 +' + t; const l = liveByKey(key); if (l && l[1].save === s) sendEnh(l[0], l[1], { note: [txt] }); else addMail(key, txt); }).catch(e => console.error('pack', e.message)); } const P = { tk: P0.tk * n, es: P0.es * n, st: P0.st * n };
  return withLock(key, async () => { const s = await loadSave(key); if (!s) return; const up = enhApply(s, P.tk, P.es, P.st); s.rev = (s.rev | 0) + 1; queueSave(key, s); const txt = '📦 ' + why + ' · ' + packTxt(P, up);
    const l = liveByKey(key); if (l && l[1].save === s) sendEnh(l[0], l[1], { rev: s.rev, note: [txt] }); else addMail(key, txt); }).catch(e => console.error('pack', e.message)); }
/* 🌊 따라잡기 (2026-11-18 · 잠수함 · 말 안 해요): 그 분야 1~3등이 아니면 반짝 ×3 · 강화권 ×2 · 구름 경험치 ×2 · 판매 골드 검사 ×2 (화면: 행운 · 판매가 · 월척 · 사냥 경험치 ×2) */
let CU_T = 0, CU_S = {}; function cuTop(key, f) { if (V && (V.season | 0) >= 2) return true;   /* 시즌 2: 숨은 따라잡기 배율 없음 */ const now = Date.now(); if (now - CU_T > 30000) { CU_T = now; CU_S = {}; for (const k of ['sd', 'sh', 'gt', 'hl']) CU_S[k] = new Set([...rosterCache.entries()].filter(([, r]) => (r[k] | 0) > 0).sort((a, b) => (b[1][k] | 0) - (a[1][k] | 0)).slice(0, 3).map(([q]) => q)); } return !!(CU_S[f] && CU_S[f].has(key)); }
async function giveTk(key, n, note) { return;   /* 💰 2026-12-02 저녁: 강화권 없음 (강화는 골드로만) */
  n = Math.round(n * TK_X * (cuTop(key, 'sd') ? 1 : 2)); const es = Math.max(1, Math.round(n / 5)); if (note) note = note.replace(/강화권 \+\d+/, '강화권 +' + n + ' · 💠 +' + es);
  const s = await loadSave(key); if (!s) return; const e = enhOf(s), out = []; enhDaily(e, out); e.tk = Math.min(ENH.TK_MAX, e.tk + n); e.es = Math.min(ES_MAX, (e.es | 0) + es); if (note) out.push(note); queueSave(key, s);
  const l = liveByKey(key); if (l && l[1].save === s) sendEnh(l[0], l[1], { note: out }); else if (note) addMail(key, note);
}
async function giveCosTo(key, ids) {
  const s = await loadSave(key); if (!s) return []; const got = giveCos(s, ids); queueSave(key, s);
  const l = liveByKey(key); if (l && got.length) send(l[0], { t: 'cos_got', ids: got }); return got;
}
/* 덕분에: 누군가 내 직업 덕을 보면 세어 두고, 접속 중이면 바로 알려요 */
async function helpAdd(key, fromName, text) {
  const s = await loadSave(key); if (!s) return; const d = kstDay(), h = s.help && typeof s.help === 'object' ? s.help : (s.help = { n: 0, d, t: 0 });
  if (h.d !== d) { h.d = d; h.t = 0; } h.n = (h.n | 0) + 1; h.t = (h.t | 0) + 1; queueSave(key, s);
  const r = rosterCache.get(key); if (r) { r.help = h.n; rosterSoon(); }
  const l = liveByKey(key); if (l) send(l[0], { t: 'thx', from: fromName, text, n: h.n });
}
/* 2026-11-05 재화 정리: 신뢰 → 도토리 (1:1) · 강화 촉매 → 강화권 · 옛 재료 이름 접기. 한 사람에 한 번 */
function curMigrate(s) {
  foldItems(s); if (s.acm) return; s.acm = 1;
  const md = s.med && typeof s.med === 'object' ? s.med : (s.med = { n: 0, tot: 0, d: kstDay(), t: 0 }); md.n = (md.n | 0) + (s.trust | 0); s.trust = 0;
  const e = s.enh; if (e && (e.cat | 0) > 0) { e.tk = Math.min(ENH.TK_MAX, (e.tk | 0) + (e.cat | 0)); e.cat = 0; }
}
/* ---------- 축제 도토리 · 행사 강화권: 보상은 골드 대신 '하루 상한이 있는 것'으로 ----------
   도토리은 행사에 참여해야만 생겨요 (하루 MED_DAY개, 축제 시간엔 2배). 행사 강화권은 하루 EVTK_DAY장까지 */
const MED_DAY = 10, EVTK_DAY = 6, FEST_H = 21;   // 축제 시간: 밤 9시~10시 (한국 시간)
const kstH = () => new Date(Date.now() + 9 * 3600e3).getUTCHours();
const isFest = () => kstH() === FEST_H;
const medCap = () => MED_DAY + (vSt() >= 1 ? 2 : 0);
const medPub = s => { const md = (s && s.med) || {}; return { n: md.n | 0, tot: md.tot | 0, t: md.d === kstDay() ? md.t | 0 : 0, cap: medCap() }; };
async function medAdd(key, n, why, noCap) {   // 잠금 안에서 부르기
  const s = await loadSave(key); if (!s || n <= 0) return 0; const d = kstDay(), md = s.med && typeof s.med === 'object' ? s.med : (s.med = { n: 0, tot: 0, d, t: 0 });
  if (md.d !== d) { md.d = d; md.t = 0; }
  if (!noCap) { if (isFest()) n *= 2; n = Math.min(n, medCap() - (md.t | 0)); if (n <= 0) return 0; md.t = (md.t | 0) + n; }
  md.n = (md.n | 0) + n; md.tot = (md.tot | 0) + n; queueSave(key, s);
  const l = liveByKey(key); if (l) send(l[0], { t: 'med', med: medPub(s), why: why ? '🌰 ' + why + ' · 도토리 +' + n : null });
  return n;
}
async function evTk(key, n, note) {   // 행사에서 받는 강화권 (하루 상한) · 잠금 안에서
  const s = await loadSave(key); if (!s) return 0; const d = kstDay(), r = s.evtk && s.evtk.d === d ? s.evtk : (s.evtk = { d, n: 0 });
  n = Math.min(n, EVTK_DAY - r.n); if (n <= 0) return 0; r.n += n; await giveTk(key, n, note.replace('{n}', n)); return n;
}
const lockDo = (key, fn) => withLock(key, fn).catch(er => console.error('reward', er.message));
function evOpen(ws, me, m) {
  return withLock(me.key, async () => {
    const s = me.save, K = EV_KIND[m.kind], err = text => send(ws, { t: 'ev_err', text });
    if (!s || !K) return;   /* 직업 없이 누구나 행사를 열어요 (2026-12-01) */
    if (s.evd === kstDay()) return err('행사는 하루에 한 번 열 수 있어요. 내일 또 열어요!');
    if ([...evs.values()].some(e => e.kind === m.kind)) return err('지금 다른 친구가 ' + K.name + '을(를) 열고 있어요');
    if (evs.size >= EV_MAX) return err('지금 행사가 ' + EV_MAX + '개 열려 있어요. 하나가 끝나면 열어 주세요');
    if (!me.here) return err('잠시 뒤에 다시 해 주세요');
    if (m.mega && !hasKey(s, 'g', MEGA_G)) return err('확성기는 ' + fmtN(MEGA_G) + '골드예요');
    const mins = (K.min + vEvExtra()) * (isFest() ? 1.5 : 1);
    const e = { id: 'e' + (++evSeq), kind: m.kind, host: me.key, hostName: me.name, x: me.x, y: me.y, at: Date.now(), end: Date.now() + mins * 60e3, parts: new Set(), timer: 0, mega: !!m.mega, fest: isFest() };
    if (m.kind === 'cup') { e.board = new Map(); e.last = new Map(); }
    if (m.kind === 'bounty') {
      const id = m.fish; if (!validFish(id) || isBoss(id) || (id >= FISH_N && id < ISLE_FIRST) || id >= PTY_FIRST) return err('현상수배할 수 없는 물고기예요');
      e.fish = id;
    }
    if (m.kind === 'stall') { const it = itemsOf(s); e.stock = {}; let tot = 0; for (const k of STALL_MENU) { e.stock[k] = it[k] | 0; tot += it[k] | 0; } if (!tot) return err('팔 음식이 없어요. 공방에서 수프 · 구이 · 간식 · 부적을 먼저 만들어 주세요'); e.sold = 0; e.buy = new Map(); }
    if (m.kind === 'play') { e.seen = new Set(); e.stay = new Map(); }
    if (m.kind === 'auc') {
      const r = n => Math.floor(Math.random() * n), ti = AUC_TI[r(AUC_TI.length)], mt = AUC_MAT[r(AUC_MAT.length)];
      e.lots = [{ k: 'cos', id: ti, n: 1, min: 3000 }, { k: 'i', id: mt[0], n: mt[1], min: Math.round((ITEM_NPC[mt[0]] || 1000) * mt[1] * .4 / 100) * 100 }, { k: 'i', id: 'b_legend', n: 1, min: 30000 }];
      for (const l of e.lots) { l.bid = 0; l.by = ''; l.byName = ''; }
      e.bidders = new Set();
    }
    if (e.mega) await changeBag(me.key, { g: -MEGA_G }, null);
    s.evd = kstDay(); s.evn = (s.evn | 0) + 1; queueSave(me.key, s);
    evs.set(e.id, e); e.timer = setTimeout(() => evEnd(e.id), e.end - Date.now());
    send(ws, { t: 'ev_ok', kind: m.kind });
    // 행사를 열면 오늘의 일도 끝 (강화권 +1, 하루 한 번)
    /* 2026-11-05: 행사를 열면 화면이 「오늘의 마을 일」을 다 채워요 (보상은 마을 일에서) */
    if (s.evn >= HOST_TI_N) { const got = giveCos(s, ['t_host']); if (got.length) send(ws, { t: 'cos_got', ids: got }); }
    if (V) { const n0 = V.rsv.length; V.rsv = V.rsv.filter(r => r.host !== me.key); if (V.rsv.length !== n0) vMark(); }
    wkAdd('open', 1);
    const where = me.y >= 60 * 16 ? '안개 섬' : (me.x >= 34 * 16 && me.y < 31 * 16) ? '축제 광장' : '마을';
    const how = { cup: '낚시만 하면 자동 참가!', bounty: '처음 낚는 사람에게 현상금 (강화권 · 도토리)!', stall: '지나가다 사 먹으면 30분 버프!', play: '근처에 있으면 짝꿍이 ♥ · 경험치', auc: '오늘만 나오는 물건을 골드로 겨뤄요' }[m.kind];
    const text = (e.mega ? '📣 ' : '') + K.ic + ' ' + me.name + ' 님이 ' + where + '에서 「' + K.name + '」을(를) 열었어요! ' + how + (e.fest ? ' 🎉 축제 시간이라 도토리 2배!' : '');
    broadcast({ t: 'news', text }); if (e.mega) broadcast({ t: 'ev_mega', text, kind: m.kind, host: me.name });
    evSoon(); rosterSoon(); vSoon();
  }).catch(e => console.error('ev_open', e.message));
}
const MEGA_G = 50000;   // 행사 확성기: 마을 전체에 크게 알리고, 끝날 때 참가자 도토리 +1
function evCatch(ws, me, m) {
  const id = m.id; if (!validFish(id) || !me.save) return; const now = Date.now();
  for (const e of evs.values()) {
    if (e.kind === 'cup') {
      if (now - (e.last.get(me.key) || 0) < 1500) continue; e.last.set(me.key, now);
      const r = Math.max(0, Math.min(3, Number(m.r) || 0)), len = Math.max(1, Math.min(9999, m.len | 0)); if (!r) continue;
      e.parts.add(me.key); const b = e.board.get(me.key);
      if (!b || r > b.r) e.board.set(me.key, { name: me.name, r: Math.round(r * 1000) / 1000, fish: id, len });
      evSoon();
    } else if (e.kind === 'bounty' && !e.win && id === e.fish) {
      const z = placeOf(id); if (z <= 6 && zonesOf(me.save).indexOf(z) < 0) continue;
      e.win = me.name; e.parts.add(me.key);
      (async () => {
        await lockDo(me.key, async () => { await evTk(me.key, 2, '🎯 현상수배 해결! 강화권 +{n}'); await medAdd(me.key, 3, '현상수배 해결'); await giveCosTo(me.key, ['t_bounty']); });
        if (e.host !== me.key) { await lockDo(e.host, async () => { await evTk(e.host, 1, '🎯 ' + me.name + ' 님이 내 현상수배를 해결했어요! 강화권 +{n}'); await medAdd(e.host, 2, '내 현상수배가 해결됐어요'); }); helpAdd(e.host, me.name, '내 현상수배 덕분에 새 물고기를 낚았대요').catch(() => { }); }
        for (const p of [...players.values()]) if (p.key !== me.key && p.key !== e.host) await lockDo(p.key, () => medAdd(p.key, 1, '현상수배 해결 축하'));
        broadcast({ t: 'news', text: '🎯 현상수배 해결! ' + me.name + ' 님이 ' + e.hostName + ' 박사가 찾던 물고기를 낚았어요! 접속한 모두에게 축하 도토리 🌰' });
        wkAdd('bounty', 1); evEnd(e.id);
      })().catch(er => console.error('bounty', er.message));
    }
  }
}
function evBuy(ws, me, m) {
  const e = evs.get(m.ev), k = String(m.item || ''); const err = text => send(ws, { t: 'ev_err', text });
  if (!e || e.kind !== 'stall' || !STALL_MENU.includes(k)) return err('포장마차가 문을 닫았어요');
  if (e.host === me.key) return err('내 노점이에요');
  if (Math.hypot(me.x - e.x, me.y - e.y) > NEAR_R) return err('포장마차 가까이 가서 사 주세요');
  if ((e.buy.get(me.key) | 0) >= STALL_EACH) return err('한 사람은 ' + STALL_EACH + '개까지 살 수 있어요');
  const price = stallPrice(k);
  withLocks([me.key, e.host], async () => {
    if (!evs.has(e.id)) return err('포장마차가 문을 닫았어요');
    const hs = await loadSave(e.host); if (!hs || (itemsOf(hs)[k] | 0) < 1) { e.stock[k] = 0; evSoon(); return err('그 음식은 다 팔렸어요'); }
    if (!hasKey(me.save, 'g', price)) return err('골드가 모자라요');
    const first = !e.buy.has(me.key);
    e.buy.set(me.key, (e.buy.get(me.key) | 0) + 1); e.parts.add(me.key); e.sold++;
    await changeBag(me.key, { g: -price, ['i:' + k]: 1 }, null);
    await changeBag(e.host, { g: price, ['i:' + k]: -1 }, null);
    e.stock[k] = itemsOf(await loadSave(e.host))[k] | 0;
    send(ws, { t: 'ev_ate', item: k, host: e.hostName });
    if (first) await medAdd(me.key, 1, '포장마차 손님');
    giveJxp(e.host, 'cra', 10, null).catch(() => { }); wkAdd('stall', 1);
    helpAdd(e.host, me.name, '포장마차에서 ' + ITEM_NAME[k] + '을(를) 사 먹었어요 (+' + price + '골드)').catch(() => { });
    if (!Object.values(e.stock).some(n => n > 0)) { broadcast({ t: 'news', text: '🍢 ' + e.hostName + ' 님의 포장마차가 다 팔렸어요! 완판!' }); evEnd(e.id); } else evSoon();
  }).catch(er => console.error('ev_buy', er.message));
}
/* 반짝 장터: 입찰한 골드는 바로 빠지고(교환소가 맡아 둠), 더 높은 입찰이 오면 돌려줘요. 서버가 다시 켜지면 맡긴 골드는 접속할 때 돌려줘요 */
const holdsOf = s => Array.isArray(s.auh) ? s.auh : (s.auh = []);
function holdDel(s, ev, lot) { const h = holdsOf(s), i = h.findIndex(x => x.ev === ev && x.lot === lot); if (i >= 0) h.splice(i, 1); }
async function holdRefund(key) {   // 끝난(사라진) 장터에 맡긴 골드 돌려주기 (잠금 안에서)
  const s = await loadSave(key); if (!s || !Array.isArray(s.auh) || !s.auh.length) return;
  const dead = s.auh.filter(h => !evs.has(h.ev)); if (!dead.length) return; let g = 0;
  for (const h of dead) { g += h.g | 0; holdDel(s, h.ev, h.lot); }
  if (g > 0) await changeBag(key, { g }, '🔔 반짝 장터가 닫혀서 맡겨 둔 ' + g + '골드를 돌려받았어요'); else queueSave(key, s);
}
function evBid(ws, me, m) {
  const e = evs.get(m.ev), err = text => send(ws, { t: 'ev_err', text }); if (!e || e.kind !== 'auc') return err('장터가 끝났어요');
  const l = e.lots[m.lot | 0]; if (!l || !me.save) return; if (e.host === me.key) return err('내 장터에는 입찰할 수 없어요');
  if (l.by === me.key) return err('이미 내가 1등이에요');
  const g = Math.floor(Number(m.g) || 0); if (g < aucNext(l)) return err('지금은 ' + aucNext(l) + '골드부터 입찰할 수 있어요');
  if (l.k === 'cos') { const own = (me.save && me.save.cos && me.save.cos.own) || []; if (own.includes(l.id)) return err('이미 가진 칭호예요'); }
  const prev = l.by, prevG = l.bid;
  withLocks([me.key].concat(prev ? [prev] : []), async () => {
    if (!evs.has(e.id) || l.by !== prev || l.bid !== prevG) return err('그새 입찰이 바뀌었어요. 다시 해 주세요');
    if (!hasKey(me.save, 'g', g)) return err('골드가 모자라요');
    holdsOf(me.save).push({ ev: e.id, lot: m.lot | 0, g }); await changeBag(me.key, { g: -g }, null);
    l.bid = g; l.by = me.key; l.byName = me.name; e.parts.add(me.key);
    if (!e.bidders.has(me.key)) { e.bidders.add(me.key); await medAdd(me.key, 1, '반짝 장터 참여'); }
    if (prev) { const ps = await loadSave(prev); if (ps) holdDel(ps, e.id, m.lot | 0); await changeBag(prev, { g: prevG }, '🔔 반짝 장터: ' + me.name + ' 님이 더 높게 불러서 ' + prevG + '골드를 돌려받았어요'); if (!liveByKey(prev)) addMail(prev, '반짝 장터에서 ' + me.name + ' 님이 더 높게 불렀어요. ' + prevG + '골드는 돌려드렸어요'); }
    if (evLeft(e) < 60e3) { e.end = Date.now() + 60e3; clearTimeout(e.timer); e.timer = setTimeout(() => evEnd(e.id), 60e3); }   // 막판 입찰은 1분 연장
    send(ws, { t: 'ev_err', text: '🔔 ' + g + '골드에 입찰했어요!' }); evSoon();
  }).catch(er => console.error('ev_bid', er.message));
}
/* 펫 놀이터: 1분마다 근처 친구의 짝꿍이 ♥ · 경험치. 5분 넘게 놀면 도토리 */
function evTick() {
  for (const e of evs.values()) {
    if (e.kind !== 'play') continue;
    for (const [ws, p] of players) {
      if (!p.here || !p.save || Math.hypot(p.x - e.x, p.y - e.y) > PLAY_R) continue;
      send(ws, { t: 'ev_pet', host: e.hostName });
      if (p.key === e.host) continue;
      if (!e.seen.has(p.key)) { e.seen.add(p.key); e.parts.add(p.key); giveJxp(e.host, 'tam', 10, null).catch(() => { }); helpAdd(e.host, p.name, '펫 놀이터에서 짝꿍이 신나게 놀았어요').catch(() => { }); evSoon(); }
      const st = (e.stay.get(p.key) | 0) + 1; e.stay.set(p.key, st);
      if (st === 5) { lockDo(p.key, () => medAdd(p.key, 1, '펫 놀이터에서 신나게 놀았어요')); wkAdd('play', 1); }
    }
  }
}
setInterval(evTick, 60000);
async function evEnd(id) {
  const e = evs.get(id); if (!e) return; evs.delete(id); clearTimeout(e.timer); evSoon(); rosterSoon();
  const K = EV_KIND[e.kind], others = [...e.parts].filter(k => k !== e.host), n = others.length, crowd = (n + 1 >= 5 ? 2 : n + 1 >= 3 ? 1 : 0) + (e.mega && n ? 1 : 0);
  try {
    if (e.kind === 'cup') {
      const top = [...e.board.entries()].sort((a, b) => b[1].r - a[1].r);
      for (const [k] of top) await lockDo(k, async () => { await medAdd(k, 1, '월척 대회 참가'); const s = await loadSave(k); if (s) { const en = enhOf(s), out = []; enhDaily(en, out); enhAddPiece(en, 2, out); queueSave(k, s); const l = liveByKey(k); if (l) sendEnh(l[0], l[1], { note: out }); } });
      if (top.length >= 2) {
        for (let i = 0; i < Math.min(3, top.length); i++) { const [k] = top[i]; await lockDo(k, async () => {
          enhPack(k, i === 0 ? 'A' : 'B', '🏆 월척 대회 ' + (i + 1) + '등 강화 상자');
          if (i === 0) { await evTk(k, 2, '🏆 월척 대회 우승! 강화권 +{n}'); await medAdd(k, 3, '월척 대회 우승'); await giveCosTo(k, ['t_cup']); }
          else { await evTk(k, 1, '🏆 월척 대회 ' + (i + 1) + '등! 강화권 +{n}'); await medAdd(k, 2, '월척 대회 ' + (i + 1) + '등'); } }); }
        broadcast({ t: 'news', text: '🏆 월척 대회 끝! 1등 ' + top[0][1].name + ' 님 (평균보다 ' + Math.round(top[0][1].r * 100) + '% 크기)' + (top[1] ? ' · 2등 ' + top[1][1].name : '') + (top[2] ? ' · 3등 ' + top[2][1].name : '') + ' · 참가 ' + top.length + '명' });
      } else broadcast({ t: 'news', text: '🏆 ' + e.hostName + ' 님의 월척 대회가 끝났어요. 다음엔 둘 이상 모이면 순위 상이 나와요!' });
      wkAdd('cup', top.length);
    }
    if (e.kind === 'bounty' && !e.win) broadcast({ t: 'news', text: '🎯 ' + e.hostName + ' 박사의 현상수배는 아무도 해결하지 못했어요…' });
    if (e.kind === 'stall') broadcast({ t: 'news', text: '🍢 ' + e.hostName + ' 님의 포장마차가 문을 닫았어요 · ' + e.sold + '그릇 · 손님 ' + n + '명' });
    if (e.kind === 'play') broadcast({ t: 'news', text: '🐾 ' + e.hostName + ' 님의 펫 놀이터가 끝났어요 · 놀러 온 친구 ' + n + '명' });
    if (e.kind === 'auc') {
      let sum = 0, sold = 0; const res = [];
      for (let i = 0; i < e.lots.length; i++) {
        const l = e.lots[i]; if (!l.by) continue; sum += l.bid; sold++; res.push(l.byName + ' ' + l.bid + '골드');
        await lockDo(l.by, async () => {
          const s = await loadSave(l.by); if (s) holdDel(s, e.id, i);
          if (l.k === 'cos') { await giveCosTo(l.by, [l.id]); addMail(l.by, '🔔 반짝 장터 낙찰! 새 칭호를 받았어요 (' + l.bid + '골드)'); }
          else await changeBag(l.by, { ['i:' + l.id]: l.n }, '🔔 반짝 장터 낙찰! ' + ITEM_NAME[l.id] + ' ×' + l.n + ' (' + l.bid + '골드)');
          helpAdd(e.host, l.byName, '반짝 장터에서 물건을 샀어요').catch(() => { });
        });
      }
      const fee = Math.floor(sum * .1);
      if (fee) await lockDo(e.host, () => changeBag(e.host, { g: fee }, '🔔 반짝 장터 수수료 +' + fee + '골드'));
      broadcast({ t: 'news', text: '🔔 ' + e.hostName + ' 님의 반짝 장터 끝! ' + (res.length ? '낙찰: ' + res.join(' · ') : '이번엔 낙찰이 없었어요') });
      wkAdd('auc', sold);
    }
    // 사람이 많이 모일수록 모두에게 도토리 더 (3명 +1 · 5명 +2 · 확성기 +1)
    if (crowd) for (const k of others) await lockDo(k, () => medAdd(k, crowd, '북적북적 보너스'));
    await lockDo(e.host, async () => {
      if (n >= 2) await evTk(e.host, 1, K.ic + ' 「' + K.name + '」 주최 보상! 강화권 +{n}');
      if (n) await medAdd(e.host, Math.min(5, n) + crowd, '「' + K.name + '」에 친구 ' + n + '명');
    });
    await giveJxp(e.host, K.job, 20 + Math.min(100, n * 10), n ? K.ic + ' 내 「' + K.name + '」에 친구 ' + n + '명이 함께했어요! 숙련도 +' + (20 + Math.min(100, n * 10)) : null);
  } catch (er) { console.error('ev_end', er.message); }
}

/* ---------- 은비랜드: 골드 → 칩 (한 방향) · 슬롯 · 거북이 경주 · 하이로우 · 경품 교환소 ----------
   결과는 전부 서버가 정해요. 칩은 골드로 되돌릴 수 없어서 골드가 빠져나가는 곳이에요 (게임 평균 환급 약 90%).
   칩을 쓰는 이유: 은비랜드에서만 파는 치장 · 칭호, VIP 등급과 매일 보너스, 마을 전체 잭팟. index.html EB와 같아야 해요 */
const EB = {
  RATE: 10, BUY_DAY: 20000, BETS: [10, 50, 100, 500, 1000, 5000, 10000],
  SLOT_W: [30, 24, 18, 12, 8, 4], SLOT3: [5, 10, 24, 60, 150, 0], SLOT2: [0, .4, .7, 1, 2, 4], JP_CUT: .03, JP_BASE: 2000,
  RACE_W: [.34, .26, .18, .13, .09], RACE_X: [2.6, 3.5, 5, 6.9, 10],
  /* 🎡 은비 룰렛 (2026-11-10): 20칸 = 빨강 9 · 파랑 9 · 황금 2 → 빨강/파랑 ×2 · 황금 ×9 (모두 환급 90%) · 거북이 경주 · 하이로우는 문 닫음 */
  WHEEL: ['g', 'r', 'b', 'r', 'b', 'r', 'b', 'r', 'b', 'r', 'g', 'b', 'r', 'b', 'r', 'b', 'r', 'b', 'r', 'b'], WHEEL_X: { r: 2, b: 2, g: 9 },
  VIP: [[5000, '브론즈', 50], [30000, '실버', 200], [150000, '골드', 800], [600000, '다이아', 2000]],   // 2026-11-11: VIP 등급은 문 닫음 (모두 다이아라 의미가 없어서)
  /* 🥚 은비 알 부화 (2026-11-11): 알을 하나 사서 톡 → 무엇이 태어날까? 빈 껍데기 · 병아리 ×1 · 아기 오리 ×2 · 아기 펭귄 ×5 · 아기 여우 ×20 · 아기 유니콘 ×100 · 무지개 용 ×1000 (환급 90%) */
  EGG_X: [0, 1, 2, 5, 20, 100, 1000], EGG_P: [0, .15, .07, .028, .0075, .0012, .0002], EGG_N: ['빈 껍데기', '병아리', '아기 오리', '아기 펭귄', '아기 여우', '아기 유니콘', '무지개 용'],
  SHOP: { ebcrown: 40000, ebsuit: 60000, ebwings: 80000, hc20: 20000, hc21: 20000, t_ebvip: 30000 }
};
let ebJP = EB.JP_BASE;
/* 사냥 장비 칩 값 (index.html HUNT_PRICE와 같아요) */
const DR_EX = { tk: [20, '강화권 1장'], pot: [15, '힐링포션 ×10'], w100: [15, '무기 주문서 100%'], a100: [15, '방어구 주문서 100%'], w60: [35, '무기 주문서 60%'], a60: [35, '방어구 주문서 60%'], w10: [70, '무기 주문서 10%'], a10: [70, '방어구 주문서 10%'] }, DR_TK_DAY = 0;   // 2026-11-16: 하루 제한 없음 (0 = 제한 없음) · 사냥을 해야 강화권이 많이 생겨요   // index.html DR_EX와 같아요
const HUNT_PRICE = { w: [0, 3e5, 8e5, 1.5e6, 3e6, 6e6, 1.2e7, 2.5e7, 5e7, 1e8], a: [0, 3e5, 8e5, 1.5e6, 3e6, 6e6, 1.2e7, 2.5e7, 5e7, 1e8], b: [0, 8e5, 2.5e6, 6e6, 1.5e7, 4e7] }, HPOT_PRICE = 3e5;   // 2026-11-09: 사냥은 최상위 콘텐츠 (첫 단계 50만 칩부터)
const ebOf = s => { const e = s.eb && typeof s.eb === 'object' ? s.eb : (s.eb = { c: 0, d: '', buy: 0, wag: 0, best: 0, vd: '' }); if (e.d !== kstDay()) { e.d = kstDay(); e.buy = 0; e.loss = 0; e.cons = 0; } return e; };
/* 크게 잃은 날을 위한 마음 쓰기: 오늘 순손실 5,000칩마다 은비가 10%를 위로 칩으로 돌려주고, 30,000칩을 잃으면 그날은 쉬어 가요 */
const EB_CONS = 5000, EB_LOSS_CAP = Infinity;   // 2026-11-09: 하루 룰렛 한도 없음
const ebCap = s => 1e12;   // 2026-11-09: 칩 바꾸기 한도 없음 (사냥 장비는 칩으로만)   // VIP일수록 하루에 더 바꿀 수 있어요
const ebVip = wag => { let t = -1; EB.VIP.forEach((v, i) => { if (wag >= v[0]) t = i; }); return t; };
const ebPub = (s, me) => { const e = ebOf(s); return { t: 'eb', c: e.c | 0, buy: e.buy | 0, wag: e.wag | 0, best: e.best | 0, vip: ebVip(e.wag | 0), cap: ebCap(s), vd: e.vd === kstDay(), jp: Math.floor(ebJP), card: me.hiCard || 0 }; };
function ebPick(w) { let r = Math.random() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; } return w.length - 1; }
function ebMsg(ws, me, m) {
  withLock(me.key, async () => {
    const s = me.save; if (!s) return; const e = ebOf(s), err = text => send(ws, { t: 'eb_err', text }), done = extra => { queueSave(me.key, s); send(ws, Object.assign(ebPub(s, me), extra || {})); };
    if (m.t !== 'eb_info') return err('🎰 은비랜드는 문을 닫았어요');   /* 2026-12-02 조돌맹 「뺄 건 과감하게」: 골드 → 칩 · 칩 게임 없앰 (사냥 칩 → 꿈의 정수 바꾸기는 그대로) */
    if (m.t === 'eb_info') { if (!me.hiCard) me.hiCard = 1 + Math.floor(Math.random() * 13); return done(); }
    if (m.t === 'eb_vip') return err('VIP 등급은 문을 닫았어요 · 🥚 알 부화로 최고 당첨에 도전해 봐요');
    if (m.t === 'eb_vip') { const t = ebVip(e.wag | 0); if (t < 0) return err('VIP 브론즈부터 받을 수 있어요'); if (e.vd === kstDay()) return err('오늘 보너스는 이미 받았어요'); e.vd = kstDay(); const n = EB.VIP[t][2]; e.c += n; return done({ win: n, note: 'VIP ' + EB.VIP[t][1] + ' 오늘의 보너스 칩 +' + n }); }
    if (m.t === 'eb_buy') {
      const n = m.all ? Math.floor((Number(s.gold) || 0) / EB.RATE) : Math.floor(Number(m.n) || 0), cap = ebCap(s); if (n < 10 || n > cap) return m.all ? err('골드가 모자라요') : undefined;   /* 2026-11-17 가진 골드 모두 */
      if ((e.buy | 0) + n > cap) return err('오늘은 ' + fmtN(cap - (e.buy | 0)) + '칩까지 바꿀 수 있어요');
      const g = n * EB.RATE; if (!hasKey(s, 'g', g)) return err('골드가 모자라요');
      await changeBag(me.key, { g: -g }, null); e.buy = (e.buy | 0) + n; e.c = (e.c | 0) + n; return done({ note: '칩 ' + fmtN(n) + '개로 바꿨어요' });
    }
    if (m.t === 'eb_shop') {
      const id = String(m.id || ''), price = EB.SHOP[id]; if (!price) return; const own = (s.cos && s.cos.own) || [];
      if (own.includes(id)) return err('이미 가지고 있어요'); if ((e.c | 0) < price) return err('칩이 모자라요');
      e.c -= price; const got = giveCos(s, [id]); send(ws, { t: 'cos_got', ids: got }); return done({ note: '경품 교환 완료!' });
    }
    if (m.t === 'eb_race' || m.t === 'eb_hilo') return err('🐢🃏 그 게임은 문을 닫았어요 · 🎡 룰렛을 즐겨 봐요');
    { const now2 = Date.now(), gap = m.t === 'eb_wheel' ? 3600 : m.t === 'eb_egg' ? 1300 : 2200; if (now2 - (me.ebSpinT || 0) < gap) return err('🎰 잠깐만요, 아직 돌아가는 중이에요'); me.ebSpinT = now2; }   // 🕰️ 연타 방지 (서버에서도)
    if (m.t === 'eb_wheel' && !['r', 'b', 'g'].includes(m.pick)) return;
    const bet = m.bet | 0; if (!EB.BETS.includes(bet)) return; if ((e.c | 0) < bet) return err('칩이 모자라요');
    if ((e.loss | 0) >= EB_LOSS_CAP) return err('🐰 은비: 오늘은 여기까지! 내일 다시 놀러 와요 (하루에 잃을 수 있는 칩을 다 썼어요)');
    e.c -= bet; e.wag = (e.wag | 0) + bet; const v0 = ebVip(e.wag - bet), v1 = ebVip(e.wag);
    let win = 0, extra = {};
    if (m.t === 'eb_slot') {
      ebJP += bet * EB.JP_CUT; vMark(); const r = [ebPick(EB.SLOT_W), ebPick(EB.SLOT_W), ebPick(EB.SLOT_W)];
      if (r[0] === r[1] && r[1] === r[2]) {
        if (r[0] === 5) { win = Math.floor(ebJP * Math.min(1, bet / 500)); ebJP = Math.max(EB.JP_BASE, ebJP - win); extra.jack = true; const got = giveCos(s, ['t_jackpot']); if (got.length) send(ws, { t: 'cos_got', ids: got }); broadcast({ t: 'big', g: 9, text: '🎰 잭팟!! ' + me.name + ' 님이 은비랜드에서 ' + fmtN(win) + '칩을 터뜨렸어요!' }); }
        else win = Math.floor(bet * EB.SLOT3[r[0]]);
      } else { const c = {}; r.forEach(x => c[x] = (c[x] | 0) + 1); for (const x in c) if (c[x] === 2) win = Math.floor(bet * EB.SLOT2[x]); }
      extra.reels = r;
    } else if (m.t === 'eb_egg') {
      let r = Math.random(), k = 0; for (let i = 6; i >= 1; i--) { r -= EB.EGG_P[i]; if (r < 0) { k = i; break; } }
      win = Math.floor(bet * EB.EGG_X[k]); extra.egg = k;
    } else if (m.t === 'eb_wheel') {
      const seg = (Math.random() * EB.WHEEL.length) | 0, col = EB.WHEEL[seg]; if (col === m.pick) win = Math.floor(bet * EB.WHEEL_X[col]); extra.wheel = { seg, pick: m.pick };
      if (col === 'g' && win && bet >= 500) broadcast({ t: 'news', text: '🎡✨ ' + me.name + ' 님이 은비 룰렛 황금 칸을 맞혔어요! +' + fmtN(win) + '칩' });
    } else if (m.t === 'eb_race') {
      const pick = m.pick | 0; if (pick < 0 || pick > 4) { e.c += bet; e.wag -= bet; return; }
      const w = ebPick(EB.RACE_W); if (w === pick) win = Math.floor(bet * EB.RACE_X[pick]); extra.race = { pick, win: w };
    } else if (m.t === 'eb_hilo') {
      const cur = me.hiCard || (me.hiCard = 1 + Math.floor(Math.random() * 13)), hi = m.g === 'hi', cnt = hi ? 13 - cur : cur - 1;
      if (!cnt) { e.c += bet; e.wag -= bet; return err(hi ? 'K보다 높은 카드는 없어요' : 'A보다 낮은 카드는 없어요'); }
      const nx = 1 + Math.floor(Math.random() * 13), ok = hi ? nx > cur : nx < cur; if (ok) win = Math.floor(bet * Math.floor(.94 / (cnt / 13) * 20) / 20);
      me.hiCard = nx; extra.hilo = { from: cur, to: nx, ok };
    } else { e.c += bet; e.wag -= bet; return; }
    e.c += win; if (win > (e.best | 0)) e.best = win; ebOwnerShare(me, bet - win);
    e.loss = (e.loss | 0) + bet - win; const step = Math.floor(Math.max(0, e.loss) / EB_CONS);
    if (step > (e.cons | 0)) { const back = (step - (e.cons | 0)) * EB_CONS / 10; e.cons = step; e.c += back; extra.note = '🐰 은비의 위로 칩 +' + fmtN(back) + ' · 오늘은 운이 조금 없네요'; }
    ebRecord(me.name, m.t.slice(3), bet, win, !!extra.jack);
    { const x = bet ? win / bet : 0; if (!extra.jack && x >= 60) { extra.big = 1; broadcast({ t: 'big', g: 9, text: (m.t === 'eb_egg' ? (extra.egg === 6 ? '🐲🌈 ' : '🦄✨ ') + me.name + ' 님의 알에서 「' + EB.EGG_N[extra.egg] + '」가 태어났어요!' : '🎰✨ ' + me.name + ' 님 슬롯 대박!') + ' ×' + Math.round(x) + ' · +' + fmtN(win) + '칩' }); } }
    if (win >= 5000 && !extra.jack && !extra.big) broadcast({ t: 'news', text: '🎰 ' + me.name + ' 님이 은비랜드에서 ' + fmtN(win) + '칩을 땄어요!' }, ws);
    done(Object.assign(extra, { bet, win }));
  }).catch(er => console.error('eb', er.message));
}
const fmtN = n => Math.round(n).toLocaleString('ko-KR');
/* 🏆 순위 (2026-11-05): 도감 · 은비랜드 · 강화소 · 직업 어디서든 짧게. 은비랜드 최고 당첨 · 최근 대박은 마을 기록(__village)에 남아요 */
function ebRecord(name, game, bet, win, jack) {
  if (!V || !(win > 0)) return; const top = V.ebTop && typeof V.ebTop === 'object' ? V.ebTop : (V.ebTop = {});
  if (win > (top[name] | 0)) { top[name] = win; vMark(); }
  if (jack || win >= Math.max(20000, bet * 10)) { const L = Array.isArray(V.ebLog) ? V.ebLog : (V.ebLog = []); L.unshift({ n: name, g: game, w: win, b: bet, jk: jack ? 1 : 0, at: Date.now() }); L.length = Math.min(L.length, 15); vMark(); }
}
/* 🏘️ 마을 소유 현황 (2분마다 새로): 치장마다 가진 사람 수 · 사람마다 부위별 최고 장비 등급 */
let VOWN = null, VOWN_T = 0;
async function villageOwn() { if (VOWN && Date.now() - VOWN_T < 120e3) return VOWN; const cos = new Map(), gmax = [];
  for (const key of rosterCache.keys()) { const sv = await loadSave(key).catch(() => null); if (!sv) continue;
    for (const id of new Set((sv.cos && Array.isArray(sv.cos.own)) ? sv.cos.own : [])) cos.set(id, (cos.get(id) || 0) + 1);
    const g = {}, inv = sv.hunt && Array.isArray(sv.hunt.inv) ? sv.hunt.inv : []; for (const it of inv) if (it && it.t) g[it.t] = Math.max(g[it.t] | 0, it.g | 0); if (inv.length) gmax.push(g); }
  VOWN = { cos, gmax }; VOWN_T = Date.now(); return VOWN; }
function rankOf(k, me) {
  const top = (arr) => { arr.sort((a, b) => b.v - a.v); const i = arr.findIndex(x => x.n === me.name); return { top: arr.slice(0, 10), me: i >= 0 ? { r: i + 1, v: arr[i].v } : null, total: arr.length }; };
  if (k === 'sd') return top([...rosterCache.values()].map(r => ({ n: r.name, v: r.sd | 0 })).filter(x => x.v > 0));
  const RV = { sh: r => r.sh | 0, gt: r => r.gt | 0, dex: r => (r.dex || []).length, hunt: r => r.hl | 0, vl: r => r.lv | 0, help: r => r.help | 0 };
  if (RV[k]) return top([...rosterCache.values()].map(r => Object.assign({ n: r.name, v: RV[k](r) }, k === 'hunt' ? { lv: r.hlv | 0 } : {})).filter(x => x.v > 0));
  if (k === 'enh') return top([...rankCache.values()].map(r => ({ n: r.name, v: r.lv | 0, m: r.max | 0 })).filter(x => x.v > 0));
  if (k === 'don') return top(Object.entries((V && V.don) || {}).map(([n, v]) => ({ n, v: +v || 0 })).filter(x => x.v > 0));
  if (k === 'eb') return Object.assign(top(Object.entries((V && V.ebTop) || {}).map(([n, v]) => ({ n, v }))), { log: ((V && V.ebLog) || []).slice(0, 10) });
  if (k.startsWith('job:')) { const j = k.slice(4); if (!MAKER_JOBS.includes(j)) return null; return top([...rosterCache.values()].filter(r => r.job === j && (r.jx | 0) > 0).map(r => ({ n: r.name, v: r.jx | 0 }))); }
  return null;
}

/* ---------- 마을 공동 기록: 발전 기금 · 주간 마을 목표 · 행사 예약 · 잭팟 (DB의 '__village' 줄에 저장) ---------- */
const VKEY = '__village';
let V = null, vDirty = false, vT = 0;
const vDefault = () => ({ fund: { g: 0, st: 0 }, don: {}, wk: null, rsv: [], jp: 0 });
/* 발전 기금으로 짓는 축제 광장 시설 (순서대로). index.html VF와 같아야 해요 */
const VF = [
  { id: 'fountain', name: '분수', g: 5e6, eff: '행사 도토리 하루 상한 +2' },
  { id: 'stage', name: '축제 무대', g: 1e7, eff: '모든 행사 시간 +10분' },
  { id: 'carousel', name: '회전목마', g: 2e7, eff: '주간 마을 목표를 다 채우면 강화권 +1 더' },
  { id: 'tower', name: '등대 전망대', g: 3e7, eff: '함께 접속 보너스 행운 +5% → +10%' },
  /* 2026-11-11: 부자 마을의 큰 꿈 (골드 쓸 곳) */
  { id: 'wheel', name: '물결 대관람차', g: 1e8, eff: '낚시터의 물빛 포인트가 하나 더' },
  { id: 'garden', name: '별빛 온실', g: 2e8, eff: '냥이를 만나면 선물을 더 자주 · 하트 +2' },
  { id: 'fire', name: '불꽃놀이 탑', g: 3e8, eff: '매일 밤 9시 10분 동안 불꽃놀이 · 그동안 반짝 ×1.5' },
  { id: 'gate', name: '용사의 성문', g: 5e8, eff: '주간 레이드 보상 +50%' }];
const vSt = () => V ? V.fund.st | 0 : 0;
const fireOn = () => { if (vSt() < 7) return false; const d = new Date(Date.now() + 9 * 3600e3); return d.getUTCHours() === 21 && d.getUTCMinutes() < 10; };   // 🎆 불꽃놀이 탑
const vEvExtra = () => vSt() >= 2 ? 10 : 0;
const togLuck = () => vSt() >= 4 ? .10 : .05;
function vMark() { vDirty = true; }
/* ---------- 🏅 주간 낚시 대회 · 🎁 친구 선물 (2026-11-09) ---------- */
const WF_IDS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97];   // index.html과 같아요
const wfWeek = () => Math.floor((Date.now() + 9 * 3600e3 - Date.UTC(2026, 0, 5)) / (7 * 864e5)), wfId = w => WF_IDS[((w % WF_IDS.length) + WF_IDS.length) % WF_IDS.length];
function wfState() { const w = wfWeek(); V.wf = V.wf && typeof V.wf === 'object' ? V.wf : { w, top: {} }; V.wfHist = Array.isArray(V.wfHist) ? V.wfHist : [];
  if (V.wf.w !== w) { const prevW = V.wfHist[0] && V.wfHist[0].n, tops = Object.entries(V.wf.top || {}).sort((a, b) => b[1] - a[1]), win = tops.filter(t => t[0] !== prevW);   /* 🏅 2026-12-02: 지난주 우승자는 한 주 쉬어요 (기록 순위엔 그대로) */ if (win.length) V.wfHist.unshift({ w: V.wf.w, id: wfId(V.wf.w), n: win[0][0], len: win[0][1], top3: tops.slice(0, 3) }); if (!RANK_RW_OFF) win.slice(0, 3).forEach((t, i) => tkGift(tkKeyOf(t[0]), WK_TK[i], '🏅 주간 낚시 대회 ' + (i + 1) + '등 (' + t[1] + 'cm)')); if (V.wfHist.length > 30) V.wfHist.length = 30; V.wf = { w, top: {} }; vMark(); }
  return V.wf; }
const wfPub = () => { const S = wfState(); return { w: S.w, id: wfId(S.w), top: Object.entries(S.top).sort((a, b) => b[1] - a[1]).slice(0, 10), hist: V.wfHist.slice(0, 10), ends: Date.UTC(2026, 0, 5) + (S.w + 1) * 7 * 864e5 - 9 * 3600e3 }; };
async function socMsg(ws, me, m) {
  const s = me.save; if (!s || !V) return; const no = msg => send(ws, { t: 'news', text: msg }), now = Date.now();
  if (m.t === 'wf_get') return send(ws, Object.assign({ t: 'wf' }, wfPub()));
  if (m.t === 'wf_catch') { const S = wfState(), len = Math.max(1, Math.min(5000, m.len | 0)); if ((m.id | 0) !== wfId(S.w)) return; if (now - (me.wfT || 0) < 3000) return; me.wfT = now;
    const prev = S.top[me.name] | 0; if (len <= prev) return; const was = Object.entries(S.top).sort((a, b) => b[1] - a[1])[0]; S.top[me.name] = len; vMark();
    if (!was || len > was[1]) broadcast({ t: 'news', text: '🏅 주간 낚시 대회 1위가 바뀌었어요! ' + me.name + ' 님 ' + len + 'cm' });
    broadcast(Object.assign({ t: 'wf', live: 1 }, wfPub()));
    return send(ws, Object.assign({ t: 'wf', note: '🏅 주간 대회 기록 ' + len + 'cm 등록!' }, wfPub())); }
  if (m.t === 'wf_claim') { wfState(); const got = s.wfc && typeof s.wfc === 'object' ? s.wfc : (s.wfc = {}); const h = V.wfHist.find(x => x.n === me.name && !got[x.w]); if (!h) return no('받을 우승 상이 없어요');
    got[h.w] = 1; const cos = giveCos(s, ['t_wfchamp']); queueSave(me.key, s);   /* 12-23: 뽑기권은 주가 바뀔 때 1~3등에게 바로 (WK_TK) · 여기선 칭호만 */ await flushSave(me.key);   /* 2026-12-02: 상금 골드 없음 (칭호 · 상자 · 뽑기권) */   /* 2026-11-30: 10억 → 5천만 */ if (cos.length) send(ws, { t: 'cos_got', ids: cos }); return send(ws, Object.assign({ t: 'wf' }, wfPub())); }
  V.gifts = V.gifts && typeof V.gifts === 'object' ? V.gifts : {};
  if (m.t === 'gift_list') return send(ws, { t: 'gifts', list: V.gifts[me.name] || [] });
  if (m.t === 'gift_send') {   // 골드 · 주문서만 보낼 수 있어요 (물고기는 각자 직접!)
    const to = cleanText(m.to, 12); if (!to || to === me.name) return no('받을 친구 이름을 적어 주세요'); const known = [...rosterCache.values()].some(r => r.name === to); if (!known) return no('그 이름의 주민을 찾지 못했어요');
    if (now - (me.gfT || 0) < 5000) return no('조금 있다가 다시 보내요'); const g = Math.max(0, Math.min(1e9, Math.floor(+m.g || 0))), sc = String(m.sc || ''), scN = Math.max(0, Math.min(50, m.n | 0)), note = cleanText(m.note, 40);
    const h = s.hunt || {}; const SC = h.scr || {}; if (!g && !(sc && scN)) return no('보낼 것을 골라요');
    if (g && (Number(s.gold) || 0) < g) return no('골드가 모자라요'); if (sc && scN && (!/^[wa](100|60|10)$/.test(sc) || (SC[sc] | 0) < scN)) return no('주문서가 모자라요');
    const box = V.gifts[to] = V.gifts[to] || []; if (box.length >= 30) return no(to + ' 님 우편함이 가득 찼어요'); me.gfT = now;
    if (sc && scN) { SC[sc] -= scN; queueSave(me.key, s); } if (g) await changeBag(me.key, { g: -g }, null);
    box.push({ id: now.toString(36) + Math.random().toString(36).slice(2, 5), from: me.name, g, sc: sc && scN ? sc : '', n: sc && scN ? scN : 0, note, at: now }); vMark();
    const L = liveByName(to); if (L) send(L[0], { t: 'gift_new', from: me.name }); return send(ws, { t: 'news', text: '🎁 ' + to + ' 님에게 선물을 보냈어요!' }); }
  if (m.t === 'gift_take') { const box = V.gifts[me.name] || [], i = box.findIndex(x => x.id === String(m.id || '')); if (i < 0) return; const x = box.splice(i, 1)[0]; vMark();
    if (x.sc && x.n) { const h = s.hunt && typeof s.hunt === 'object' ? s.hunt : (s.hunt = { w: 0, a: 0, b: 0, sw: 0 }); h.scr = h.scr || {}; h.scr[x.sc] = (h.scr[x.sc] | 0) + x.n; queueSave(me.key, s); send(ws, { t: 'rpg', hunt: h }); }
    if (x.g) { await flushSave(me.key); await changeBag(me.key, { g: x.g }, '🎁 ' + x.from + ' 님의 선물'); }
    return send(ws, { t: 'gifts', list: box, took: x }); }
}
/* ---------- 🗡️ 물결 RPG 장비 (2026-11-09): 8부위 · 7등급 · 랜덤 옵션 · 주문서 강화(리니지식 증발) · 재료 제작 · 낚시 드랍 ---------- */
const RPG_SLOTS = ['w', 'a', 'h', 'r', 'g', 's', 'c', 'n'], RPG_MAIN = { w: 'atk', a: 'def', h: 'hp', g: 'atk', s: 'spd', c: 'def', r: 'cri', n: 'luk' }, RPG_SUB = ['atk', 'def', 'hp', 'cri', 'spd', 'luk', 'chip', 'dr'];
const RPG_GN = ['일반', '고급', '희귀', '영웅', '전설', '신화', '태초', '무한', '창세'], RPG_SN = { w: '무기', a: '갑옷', h: '모자', r: '반지', g: '장갑', s: '신발', c: '망토', n: '목걸이' }, RPG_WT = ['ham', 'net', 'gun', 'wand', 'bow', 'bomb'];
const RPG_MATS = ['teddy', 'fluff', 'chick', 'donut', 'choco', 'shell', 'star', 'fogc', 'ice', 'ribbon'];
const rollG = w => { const tot = w.reduce((a, b) => a + b, 0); let x = Math.random() * tot; for (let g = 0; g < w.length; g++) { x -= w[g]; if (x <= 0) return g; } return 0; };
function mkItem(tier, g, sl) {
  tier = Math.max(0, Math.min(10, tier | 0)); g = Math.max(0, Math.min(8, g | 0)); sl = RPG_SLOTS.includes(sl) ? sl : ['w', 'w', 'w', 'a', 'a', 'h', 'r', 'g', 's', 'c', 'n'][(Math.random() * 11) | 0];
  const it = { t: sl, g, b: [1, 2, 3, 5, 8, 13, 21, 34, 55][g] + Math.floor(tier / 2) * (g >= 7 ? 2 : 1), n: tier, v: (Math.random() * 5) | 0, e: 0, o: [], rq: 0 }; it.rq = rqOf(tier, g);
  if (sl === 'w') it.wt = RPG_WT[(Math.random() * RPG_WT.length) | 0];
  const no = [0, 1, 1, 2, 2, 3, 4, 5, 6][g], pool = RPG_SUB.slice(); for (let i = 0; i < no; i++) { const k = pool.splice((Math.random() * pool.length) | 0, 1)[0]; it.o.push([k, Math.max(1, Math.round((1 + tier * .4) * (1 + g * .4) * (.4 + Math.random() * .6)))]); }
  return it;
}
const STAR_MAX = 10, starCost = it => Math.round(3e5 * (1 + (it.g | 0)) * Math.pow(1.7, it.e | 0) / 1000) * 1000;   // index.html과 같아요
const enhB = it => (it.e | 0) * Math.max(1, Math.ceil((it.b | 0) * .15)) + (it.up | 0);
/* 📜 메이플식 주문서: 무기 주문서(무기) · 방어구 주문서(그 외) · 100%(+1) 60%(+2) 10%(+5) × 장비 계열 · 장비마다 업그레이드 가능 횟수 */
const SCR_P = { 100: 1, 60: .6, 10: .1 }, SCR_G = { 100: 1, 60: 2, 10: 5 }, SCR_SLOTS = [5, 6, 7, 7, 8, 9, 10, 12, 15], SCR_PRICE = { 100: 3e5, 60: 8e5, 10: 1.5e6 };
const scrKind = it => it.t === 'w' ? 'w' : 'a', scrLeft = it => it.us === undefined ? SCR_SLOTS[it.g | 0] : it.us | 0;
function scrMig(h) { const S = h.scr && typeof h.scr === 'object' ? h.scr : (h.scr = {}); if (h.sc) { S.w100 = (S.w100 | 0) + (h.sc | 0); h.sc = 0; } if (h.bsc) { S.w60 = (S.w60 | 0) + (h.bsc | 0); h.bsc = 0; } if (h.mat) { let n = 0; for (const k in h.mat) n += h.mat[k] | 0; if (n) S.a100 = (S.a100 | 0) + Math.ceil(n / 3); delete h.mat; } return S; }
const rollScr = () => { const x = Math.random() * 100, p = x < 60 ? 100 : x < 92 ? 60 : 10; return (Math.random() < .45 ? 'w' : 'a') + p; };
const IT_REQ_G = [0, 1, 3, 6, 10, 15, 22, 30, 40], rqOf = (n, g) => 1 + (n | 0) * 4 + (IT_REQ_G[g | 0] | 0), itReq = it => it.rq != null ? it.rq | 0 : 1;   // 레벨 제한은 새로 나온 장비부터 (예전 장비는 제한 없음)   // 🎚️ 착용 레벨: 계열(n)·등급(g)이 높을수록 용사 레벨이 필요
/* 💪 전투력 (index.html cpCalc와 같아요) */
const cBlessS = s => 1 + Math.max(0, clvOf(s) - 1) * .015;   /* ☁️ 구름의 축복 (index.html cBless와 같아요) */
function cpOf(save) { if (!save || !save.hu) return 0; const lv = Math.max(1, save.hu.lv | 0), h = save.hunt && typeof save.hunt === 'object' ? save.hunt : {}, R = rpgSum(h, lv), bl = cBlessS(save); const atk = (2 + lv + (h.sw ? 3 : 0) + R.atk) * bl, def = Math.floor(lv * .4) + R.def, hp = (30 + lv * 6 + R.hp * 4) * bl, cri = Math.min(1, .1 + R.cri * .02), spd = Math.min(60, R.spd * 1.5); return Math.round(atk * (1 + cri) * 10 + def * 15 + hp * 1.2 + spd * 4 + lv * 20); }
function rpgSum(h, lv, c) { const S = { atk: 0, def: 0, hp: 0, cri: 0, spd: 0, luk: 0, chip: 0, dr: 0 }; const inv = Array.isArray(h.inv) ? h.inv : []; for (const k of RPG_SLOTS) { const it = inv[h[(c ? 'ceq' : 'eq') + k]]; if (!it || it.t !== k || (c && !it.cs)) continue; if (lv != null && itReq(it) > lv) continue; S[RPG_MAIN[k]] += (it.b | 0) + enhB(it); for (const o of it.o || []) if (S[o[0]] !== undefined) S[o[0]] += o[1] | 0; } return S; }
function invPut(h, item) { h.inv = Array.isArray(h.inv) ? h.inv : []; h.inv.push(item); if (h.inv.length <= 60) return; const eqs = RPG_SLOTS.map(k => h['eq' + k]).concat(RPG_SLOTS.map(k => h['ceq' + k])); let lo = -1; h.inv.forEach((x2, i2) => { if (!eqs.includes(i2) && (lo < 0 || x2.g * 100 + x2.b < h.inv[lo].g * 100 + h.inv[lo].b)) lo = i2; }); if (lo >= 0) invDel(h, lo); }
function invDel(h, i) { h.inv.splice(i, 1); for (const k of RPG_SLOTS) for (const ek of ['eq' + k, 'ceq' + k]) { if (h[ek] === i) h[ek] = null; else if (h[ek] > i) h[ek]--; } }
const ZT = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 3, 6: 4, 7: 4, 8: 4, 9: 4, 10: 5, 11: 5, 12: 5, 13: 6, 14: 6, 15: 7, 16: 7, 17: 7, 18: 8, 19: 8, 20: 6, 21: 9 };
const RPG_RECIPES = { weap: [{ teddy: 5, ice: 6 }, 'w', 2], armor: [{ chick: 6, ice: 4, fluff: 6 }, 'a', 2], hat: [{ fluff: 10, teddy: 2 }, 'h', 2], glove: [{ chick: 5, fluff: 5 }, 'g', 1], boot: [{ shell: 6, ribbon: 3 }, 's', 1], cape: [{ fogc: 6, ribbon: 4 }, 'c', 2], ring: [{ donut: 3, choco: 8 }, 'r', 2], neck: [{ star: 15, shell: 5 }, 'n', 3], sc: [{ fogc: 4, fluff: 4 }, 'sc'], bsc: [{ star: 25, ribbon: 6, teddy: 3 }, 'bsc'] };
async function rpgMsg(ws, me, m) {
  const s = me.save; if (!s) return; const h = s.hunt && typeof s.hunt === 'object' ? s.hunt : (s.hunt = { w: 0, a: 0, b: 0, sw: 0 }); h.inv = Array.isArray(h.inv) ? h.inv : []; const mat = h.mat && typeof h.mat === 'object' ? h.mat : (h.mat = {}); const now = Date.now();
  const out = x => { queueSave(me.key, s); send(ws, Object.assign({ t: 'rpg', hunt: h }, x)); };
  if (m.t === 'fdrop') {   // 🎣 낚시하다 딸려 올라오는 것들
    if (!m.slow) me.slowAt = 0;   // 🍃 손맛 모드로 기다리던 중 다른 물고기를 낚았으면 기다린 시간은 무효
    if (m.q) return;   /* 꿈의 문을 찾기 전 (2026-11-30): 주문서 · 장비는 안 딸려 와요 */
    if (now - (me.fdT || 0) < 2500) return; me.fdT = now; const r = Math.max(0, Math.min(4, m.rar | 0)), z = m.z | 0, tier = ZT[z] | 0, hsB = hsBoost(me, 'loot') ? 2 : 1, luk = (1 + Math.min(100, rpgSum(h, (s.hu && s.hu.lv) | 0 || 1).luk) / 100) * hsB, got = [];
    const bq = me.bq || (me.bq = {}), bS = bq.b_scr > 0 ? (bq.b_scr--, 3) : 1, bG = bq.b_gear > 0 ? (bq.b_gear--, 3) : 1;
    const SC = scrMig(h); if (Math.random() < (.07 + r * .015) * luk * bS) { const id = rollScr(); SC[id] = (SC[id] | 0) + 1; got.push({ k: 'scr', id }); }
    if (Math.random() < (.02 + r * .008) * luk * bG) { const it = mkItem(tier, rollG(bG > 1 ? [40, 28, 17, 9, 4, 1.5, .3, .04, .005] : [55, 26, 12, 5, 1.6, .35, .05, .006, .0007])); invPut(h, it); got.push({ k: 'item', item: it }); if (it.g >= 4) broadcast({ t: 'big', g: it.g, text: (it.g >= 6 ? '🌌🌌 ' : '🎣🎁 ') + me.name + ' 님 낚싯줄에 【' + RPG_GN[it.g] + '】 ' + RPG_SN[it.t] + '이(가) 걸려 올라왔어요!' }); }
    if (Math.random() < .002 * luk) { const own = (s.cos && s.cos.own) || [], pool = TRAP_SKINS.concat(TRAP_FLAGS).filter(id => id !== 'tp_bamboo' && id !== 'tf_none' && !own.includes(id)); if (pool.length) { const id = pool[(Math.random() * pool.length) | 0]; giveCos(s, [id]); got.push({ k: 'cos', id }); send(ws, { t: 'cos_got', ids: [id] }); broadcast({ t: 'news', text: '🎣✨ ' + me.name + ' 님이 낚시하다 통발 치장을 건졌어요!' }); } }
    if (!got.length) return; return out({ fd: got });
  }
  if (m.t === 'it_dis_many') {   // 🔨 여러 개 분해 (2026-11-16): 장착한 것은 건너뛰어요
    const ids = [...new Set((Array.isArray(m.ids) ? m.ids : []).map(x => x | 0))].filter(i => i >= 0 && i < h.inv.length && h.inv[i] && !RPG_SLOTS.some(k => h['eq' + k] === i || h['ceq' + k] === i)).sort((a, b) => b - a).slice(0, 60);
    if (!ids.length) return; let n = 0, scN = 0; const SC = scrMig(h);
    for (const i of ids) { const it = h.inv[i]; n += Math.round([1, 2, 4, 8, 16, 40, 120, 500, 2000][it.g] * (1 + (it.e | 0) * .2)); if (Math.random() < (it.g + 1) / 14) { const id = rollScr(); SC[id] = (SC[id] | 0) + 1; scN++; } invDel(h, i); }
    h.dr = (h.dr | 0) + n; return out({ note: '🔨 ' + ids.length + '개를 분해했어요 · 꿈조각 +' + n + (scN ? ' · 📜 주문서 +' + scN : '') });
  }
  const i = m.i | 0, it = h.inv[i];
  if (m.t === 'it_dis') {   // 분해 → 꿈조각
    if (!it || RPG_SLOTS.some(k => h['eq' + k] === i || h['ceq' + k] === i)) return; const n = Math.round([1, 2, 4, 8, 16, 40, 120, 500, 2000][it.g] * (1 + (it.e | 0) * .2)); h.dr = (h.dr | 0) + n; let sc = 0; if (Math.random() < (it.g + 1) / 14) { const SC = scrMig(h), id = rollScr(); SC[id] = (SC[id] | 0) + 1; sc = id; }
    invDel(h, i); return out({ note: '🔨 분해했어요 · 꿈조각 +' + n + (sc ? ' · 📜 ' + (sc[0] === 'w' ? '무기' : '방어구') + ' 주문서 ' + sc.slice(1) + '% +1' : '') });
  }
  if (m.t === 'it_star') {   // ⭐ 장비 별 강화 (2026-11-17): 은비랜드 칩으로 · 실패 없음 · +10까지 · 단계마다 기본 능력치 +15%
    if (!it) return; const st = it.e | 0; if (st >= STAR_MAX) return out({ note: '⭐ 이미 +' + STAR_MAX + '이에요' }); const cost = starCost(it), e = ebOf(s);
    if ((e.c | 0) < cost) return out({ note: '칩이 모자라요 (⭐ 별 강화 ' + cost.toLocaleString() + '칩)' }); e.c -= cost; it.e = st + 1;
    if (it.e >= 8 && it.g >= 4) broadcast({ t: 'news', text: '⭐ ' + me.name + ' 님이 【' + RPG_GN[it.g] + '】 ' + RPG_SN[it.t] + ' 별 강화 +' + it.e + '!' });
    return out({ note: '⭐ 별 강화 성공! +' + it.e + ' · 칩 -' + cost.toLocaleString(), c: e.c });
  }
  if (m.t === 'sc_buy') return out({ note: '📜 주문서는 이제 사냥 드랍 · 꿈조각 교환으로만 얻어요 (칩은 ⭐ 장비 별 강화에 써요)' });   // 2026-11-17: 칩으로 주문서 사기는 없어졌어요
  if (m.t === 'sc_buy') { const id = String(m.k || ''), p = +id.slice(1), n = Math.max(1, Math.min(10, m.n | 0)); if (!/^[wa](100|60|10)$/.test(id)) return; const e = ebOf(s), cost = SCR_PRICE[p] * n; if ((e.c | 0) < cost) return out({ note: '칩이 모자라요 (은비랜드에서 골드를 칩으로 바꿔요)' }); e.c -= cost; const SC = scrMig(h); SC[id] = (SC[id] | 0) + n; return out({ note: '📜 ' + (id[0] === 'w' ? '무기' : '방어구') + ' 주문서 ' + p + '% ×' + n + ' 샀어요', c: e.c }); }
  if (m.t === 'it_scr') {   // 📜 주문서 바르기: 성공·실패 모두 업그레이드 횟수 1 소모
    if (!it) return; const p = [100, 60, 10].includes(m.p | 0) ? m.p | 0 : 100, id = scrKind(it) + p, SC = scrMig(h); if ((SC[id] | 0) < 1) return out({ note: '그 주문서가 없어요' }); const left = scrLeft(it); if (left < 1) return out({ note: '업그레이드 가능 횟수를 다 썼어요' });
    SC[id]--; it.us = left - 1; const ok = Math.random() < SCR_P[p], gain = SCR_G[p] * (1 + Math.floor((it.n | 0) / 3));
    if (ok) { it.up = (it.up | 0) + gain; it.u = (it.u | 0) + 1; if (p === 10) broadcast({ t: 'news', text: '📜✨ ' + me.name + ' 님이 10% 주문서에 성공했어요! (' + RPG_GN[it.g] + ' ' + RPG_SN[it.t] + ')' }); }
    return out({ scr: { ok: ok ? 1 : 0, gain, p, left: it.us } });
  }
}
/* ---------- 💒 물결 예식장: 혼인 신고 · 10분 결혼식 · 영원한 방명록 · 반지로 곁에 가기 ---------- */
const WED_OUT = ['o_tux', 'o_wdress'], RING_IDS = ['ring_silver', 'ring_pearl', 'ring_dia', 'ring_star', 'ring_rainbow', 'ring_world'], FAIRY_XY = [65 * 16 + 8, 4 * 16 + 12], WED_LEN = 600000;
let MARP = null, WLIVE = null;

/* ---------- ✨ 물빛 포인트 (2026-11-10): 낚시터 물 위에 가끔 빛나는 자리 · 모두에게 똑같이 보여요 ----------
   찌가 포인트(가운데 ±1칸)에 떨어지면 효과: shiny 반짝 ×2 · giant 거대 ×2 · loot 장비·주문서 ×2 · myth 귀한 물고기 · school 입질 빨라요 · legend 전부
   후보 자리는 지도에서 미리 뽑은 물 칸 (index.html 지도와 같아요) */
const HS_TILES0 = [[4,22,1],[6,22,1],[2,23,1],[4,23,1],[6,23,1],[8,23,1],[2,24,1],[4,24,1],[6,24,1],[8,24,1],[2,25,1],[4,25,1],[6,25,1],[8,25,1],[4,26,1],[6,26,1],[32,17,2],[32,18,2],[32,19,2],[31,20,2],[32,20,2],[32,21,2],[32,22,2],[32,23,2],[32,24,2],[32,25,2],[32,26,2],[32,27,2],[54,38,3],[22,40,3],[52,40,3],[24,41,3],[51,41,3],[21,42,3],[43,42,3],[69,42,3],[34,43,3],[56,43,3],[25,44,3],[47,44,3],[14,45,3],[45,45,3],[14,46,3],[69,46,3],[4,50,4],[61,50,4],[22,51,4],[12,52,4],[12,53,4],[19,54,4],[22,55,4],[9,57,4],[13,58,4],[112,59,4],[166,59,4],[112,60,4],[160,60,4],[179,60,4],[115,61,4],[157,61,4],[14,3,5],[18,3,5],[12,4,5],[16,4,5],[20,4,5],[8,5,5],[12,5,5],[16,5,5],[20,5,5],[24,5,5],[10,6,5],[14,6,5],[18,6,5],[22,6,5],[10,7,5],[14,7,5],[9,64,6],[54,64,6],[48,65,6],[40,66,6],[19,67,6],[57,67,6],[58,68,6],[61,69,6],[35,71,6],[31,73,6],[1,76,6],[2,79,6],[1,84,6],[32,87,6],[29,90,6],[39,95,6],[12,101,7],[104,101,7],[153,101,7],[182,101,7],[119,102,7],[171,102,7],[109,103,7],[167,103,7],[111,104,7],[175,104,7],[10,108,7],[6,111,7],[11,113,7],[27,115,7],[9,118,7],[14,122,7],[2,43,8],[7,43,8],[2,44,8],[7,44,8],[2,45,8],[7,45,8],[3,46,8],[4,46,8],[5,46,8],[6,46,8],[4,47,8],[5,47,8],[10,76,9],[11,76,9],[10,77,9],[11,77,9],[24,74,10],[24,75,10],[24,76,10],[24,77,10],[24,78,10],[24,79,10],[24,80,10],[25,81,10],[25,84,10],[25,85,10],[24,86,10],[24,87,10],[24,88,10],[24,89,10],[24,90,10],[24,91,10],[5,93,11],[25,93,11],[29,93,11],[8,94,11],[26,94,11],[8,95,11],[26,95,11],[10,96,11],[14,96,11],[18,96,11],[22,96,11],[9,97,11],[13,97,11],[17,97,11],[21,97,11],[10,98,11],[79,15,12],[169,15,12],[139,31,12],[74,32,12],[77,32,12],[109,32,12],[73,33,12],[76,33,12],[79,33,12],[169,33,12],[75,34,12],[78,34,12],[139,34,12],[74,35,12],[77,35,12],[109,35,12],[41,75,13],[43,75,13],[45,75,13],[39,76,13],[41,76,13],[43,76,13],[45,76,13],[47,76,13],[39,77,13],[41,77,13],[43,77,13],[45,77,13],[47,77,13],[41,78,13],[43,78,13],[45,78,13],[56,72,14],[56,73,14],[56,74,14],[56,75,14],[56,76,14],[57,77,14],[57,78,14],[57,79,14],[57,80,14],[57,81,14],[56,82,14],[56,83,14],[56,85,14],[56,86,14],[56,87,14],[56,88,14],[82,64,15],[66,73,15],[88,75,15],[87,77,15],[68,79,15],[65,81,15],[82,82,15],[83,83,15],[66,85,15],[87,86,15],[69,88,15],[69,90,15],[70,92,15],[56,95,15],[56,96,15],[53,97,15],[117,76,16],[114,77,16],[116,77,16],[118,77,16],[120,77,16],[113,78,16],[115,78,16],[117,78,16],[119,78,16],[121,78,16],[113,79,16],[115,79,16],[117,79,16],[119,79,16],[121,79,16],[114,80,16],[99,64,17],[113,64,17],[127,64,17],[104,65,17],[97,66,17],[135,66,17],[95,68,17],[97,69,17],[139,70,17],[139,72,17],[93,90,17],[137,92,17],[95,94,17],[133,95,17],[134,96,17],[131,97,17],[171,75,18],[168,76,18],[170,76,18],[172,76,18],[174,76,18],[167,77,18],[169,77,18],[171,77,18],[173,77,18],[175,77,18],[167,78,18],[169,78,18],[171,78,18],[173,78,18],[175,78,18],[168,79,18],[149,64,19],[163,64,19],[180,64,19],[154,65,19],[187,65,19],[184,66,19],[185,67,19],[189,68,19],[146,70,19],[144,72,19],[192,89,19],[191,92,19],[149,94,19],[189,95,19],[189,96,19],[185,97,19],[81,42,20],[85,42,20],[78,43,20],[90,43,20],[76,45,20],[74,47,20],[73,48,20],[73,49,20],[95,50,20],[95,52,20],[74,54,20],[75,55,20],[77,57,20],[80,58,20],[81,59,20],[85,59,20]];
/* 12-10: 자리표는 hs_tiles.json (tests/tables.py가 지금 지도에서 뽑아요) · 없으면 예전 표 */
/* 📖 12-23 도감 쪽 (pages.json · tests/tables.py가 화면 PAGE_IDS에서 만들어요) → 쪽마다 처음 다 채운 사람 V.pgf[쪽 이름] = [이름, 때] */
const PAGES_J = (() => { try { const t = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'pages.json'), 'utf8')); if (Array.isArray(t)) return t; } catch (e) { console.error('pages.json 없음', e.message); } return []; })();
function pgfCheck(key, s) { if (!V || !s || !s.sdex || ADMINS.has(key) || !PAGES_J.length) return; const F = V.pgf || (V.pgf = {}), d = s.sdex, nm = (rosterCache.get(key) || {}).name || key; for (const [t, ids] of PAGES_J) { if (F[t] || !Array.isArray(ids) || !ids.length) continue; if (ids.every(i => (d[i] | 0) > 0)) { F[t] = [nm, Date.now()]; vMark(); broadcast({ t: 'pgf', t2: t, n: nm, at: F[t][1] }); } } }
const HS_TILES = (() => { try { const t = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'hs_tiles.json'), 'utf8')); if (Array.isArray(t) && t.length) return t; } catch (e) { console.error('hs_tiles.json 없음', e.message); } return HS_TILES0; })();
const HS_KINDS = [['shiny', 22], ['giant', 22], ['loot', 22], ['myth', 12], ['school', 20], ['legend', 2]], HS_NAME = { shiny: '✨ 반짝 물결', giant: '🌊 거대한 그림자', loot: '🎁 보물 거품', myth: '🔮 신비한 소용돌이', school: '🐟 물고기 떼', legend: '🌈 전설의 포인트' }, HS_USES = 50;
let HS = [], hsSeq = 1;
const hsPub = () => HS.map(h => ({ id: h.id, x: h.x, y: h.y, z: h.z, k: h.k, until: h.until }));
function hsTick() {
  const now = Date.now(), before = HS.length; HS = HS.filter(h => h.until > now); let ch = HS.length !== before;
  const want = 3 + (players.size >= 6 ? 1 : 0) + (vSt() >= 5 ? 1 : 0);
  while (HS.length < want) {
    let t = null; for (let k = 0; k < 30; k++) { const c = HS_TILES[(Math.random() * HS_TILES.length) | 0]; if (!HS.some(h => h.z === c[2] || Math.hypot(h.x - c[0], h.y - c[1]) < 12)) { t = c; break; } } if (!t) break;
    let r = Math.random() * 100, k = 'school'; for (const [kk, w] of HS_KINDS) { r -= w; if (r <= 0) { k = kk; break; } }
    const h = { id: hsSeq++, x: t[0], y: t[1], z: t[2], k, until: now + (180 + Math.random() * 120) * 1000, used: {} }; HS.push(h); ch = true;
    if (k === 'legend') broadcast({ t: 'news', text: '🌈 어딘가 낚시터에 전설의 포인트가 떠올랐어요!! 무지개 기둥을 찾아요' });
  }
  if (ch) broadcast({ t: 'hs', list: hsPub() });
}
setInterval(hsTick, 15000); setTimeout(hsTick, 2000);
function hsCast(ws, me, m) {
  if (m.off) { me.hsOn = null; return; }
  const h = HS.find(q => q.id === (m.id | 0)), now = Date.now(); if (!h || h.until < now) return send(ws, { t: 'hs_no', text: '포인트가 사라졌어요' });
  if (Math.max(Math.abs((m.x | 0) - h.x), Math.abs((m.y | 0) - h.y)) > 1) return;
  const n = h.used[me.key] | 0; if (n >= HS_USES) return send(ws, { t: 'hs_no', text: '이 포인트는 ' + HS_USES + '번 다 썼어요 · 다른 포인트를 찾아봐요' });
  h.used[me.key] = n + 1; me.hsOn = { k: h.k, until: now + 90000 };
  send(ws, { t: 'hs_ok', id: h.id, k: h.k, left: HS_USES - n - 1 });
}
/* ---------- 🍾 유리병 편지 (2026-11-11): 바다에 띄우면 누군가의 낚싯줄에 걸려요 · 이름은 비밀 · 답장도 다시 띄울 수 있어요 ---------- */
const BT_NPC = ['오늘 바다가 유난히 반짝였어요. 당신도 봤나요?', '낚시가 잘 안 되는 날도 있어요. 그래도 물소리는 늘 좋아요.', '이 편지를 주운 사람에게 작은 행운이 깃들기를.', '노을이 질 때 부두에 앉아 있으면 마음이 조용해져요.', '언젠가 같은 물가에서 만나요. 그때 인사해 줘요.', '고양이가 제 배에 몰래 탔어요. 지금 옆에서 자고 있어요.', '첫 반짝을 낚았던 날을 아직도 기억해요.', '오늘 하루도 수고했어요. 정말로요.', '비 오는 날의 낚시도 꽤 좋아요. 빗소리가 찌를 대신 흔들어 줘요.', '바다 건너 누군가도 지금 찌를 바라보고 있겠죠?', '어제보다 조금 더 다정한 하루가 되길.', '이 병은 소복마을 바다를 지나왔대요. 조금 차가울지도 몰라요.'];
function btState() { V.bt = V.bt && typeof V.bt === 'object' ? V.bt : { pool: [], seq: 1, from: {} }; V.bt.pool = Array.isArray(V.bt.pool) ? V.bt.pool : []; V.bt.from = V.bt.from || {}; return V.bt; }
function btMsg(ws, me, m) {
  if (!V || !me.save) return; const B = btState(), now = Date.now(), s = me.save;
  if (m.t === 'bt_send') {
    const text = cleanText(m.text, 120); if (text.length < 2) return send(ws, { t: 'news', text: '편지가 너무 짧아요' });
    const day = kstDay(); s.btDay = s.btDay === day ? day : day; s.btN = s.btDayK === day ? (s.btN | 0) : 0; s.btDayK = day; if (s.btN >= 3) return send(ws, { t: 'news', text: '🍾 유리병은 하루에 3개까지 띄울 수 있어요' }); s.btN++;
    let to = null; if (m.re) { const f = B.from[m.re | 0]; if (f && f !== me.key) to = f; }
    const id = B.seq++; B.pool.push({ id, text, from: me.key, to, re: m.re ? 1 : 0, at: now }); B.from[id] = me.key; const ks = Object.keys(B.from); if (ks.length > 400) delete B.from[ks[0]]; if (B.pool.length > 120) B.pool.shift();
    queueSave(me.key, s); vMark(); return send(ws, { t: 'bt_sent', re: !!m.re });
  }
  if (now - (me.btT || 0) < 6 * 60e3) return; if (Math.random() > .18) return; me.btT = now;
  let i = B.pool.findIndex(b => b.to === me.key); if (i < 0) { const c = B.pool.map((b, j) => [b, j]).filter(([b]) => !b.to && b.from !== me.key); if (c.length) i = c[(Math.random() * c.length) | 0][1]; }
  if (i >= 0) { const b = B.pool.splice(i, 1)[0]; vMark(); return send(ws, { t: 'bt_got', id: b.id, text: b.text, re: b.re, at: b.at }); }
  if (Math.random() < .35) send(ws, { t: 'bt_got', id: 0, text: BT_NPC[(Math.random() * BT_NPC.length) | 0], re: 0, at: now, npc: 1 });
}
/* ---------- 🌑 레이드 (2026-11-12): 최소 3명 · 최대 5명이 한 팀으로 · 대기실에 3명이 모이면 20초 뒤 출발 (5명이면 바로) ----------
   보스 체력은 모인 사람들의 공격력에 맞춰져요 · 10분 안에 쓰러뜨리면 모두 같은 보상 · 이번 주 처음이면 「큰 상자」, 이미 깼으면 「도움 상자」 */
const RAID_FI = 10, RAID_MIN = +process.env.RAID_MIN || 1,   /* 2026-11-16: 친구가 없어도 혼자 · 둘이서도 (체력은 팀 공격력에 맞춰요) */ RAID_MAX = 5, RAID_K = +process.env.RAID_K || 840, RAID_T = 10 * 60e3;
const RL = { mem: new Set(), go: 0 }, RAIDS = new Map(); let raidSeq = 1;
/* 2026-11-16 레이드 2.0: 보스 다섯 · 서버가 정한 패턴을 모두 같은 순간에 봐요 · 합동 공격 · 쓰러진 친구 일으키기 · 꿈의 정수 */
const RAID_BOSS = [['nm', ['rain', 'line', 'ring', 'stack']], ['ice', ['rain', 'ring', 'stack', 'rain']], ['lava', ['rain', 'line', 'stack', 'line']], ['storm', ['line', 'ring', 'stack', 'ring']], ['star', ['rain', 'ring', 'line', 'stack']]];
function raidPat(R, now) { const P = RAID_BOSS[R.bk][1], half = R.hp < R.mhp * .5; R.pn = (R.pn | 0) + 1; R.pat = { k: P[(R.pn - 1) % P.length], at: now + (half ? 1500 : 1900), sd: crypto.randomBytes(4).readUInt32LE(0), n: R.pn, tg: (() => { const up = R.mem.filter(k => !(R.down && R.down[k]) && liveByKey(k)); const L = up.length ? up : R.mem; return R.nm[L[(Math.random() * L.length) | 0]]; })() }; R.nextPat = now + (half ? 6500 : 8500); R.dirty = 1; }
const raidAtk = s => { const lv = Math.max(1, (s.hu && s.hu.lv) | 0), h = s.hunt && typeof s.hunt === 'object' ? s.hunt : {}; return (2 + lv + (h.sw ? 3 : 0) + rpgSum(h, lv).atk) * cBlessS(s) * ((s.enh && s.enh.lv | 0) >= 38 ? 1.1 : 1); };
const raidOf = key => { for (const R of RAIDS.values()) if (R.mem.includes(key) && !R.over) return R; return null; };
const raidPubI = R => ({ id: R.id, w: wfWeek(), bk: R.bk | 0, pat: R.pat || null, sn: Date.now(), cb: R.cbAt && Date.now() - R.cbAt < 2000 ? R.cb | 0 : 0, down: R.mem.filter(k => R.down && R.down[k]).map(k => R.nm[k]), hp: Math.max(0, Math.round(R.hp)), mhp: R.mhp, dead: R.dead, fail: R.fail || 0, ends: R.end, names: R.mem.map(k => R.nm[k]), top: R.mem.map(k => [R.nm[k], Math.round(R.dmg[k] || 0)]).sort((a, b) => b[1] - a[1]) });
const rlPub = () => ({ t: 'raid_lobby', n: RL.mem.size, min: RAID_MIN, max: RAID_MAX, names: [...RL.mem].map(k => (liveByKey(k) || [0, {}])[1].name || k), go: RL.go || 0 });
function rlSend() { const m = rlPub(); for (const [w, p] of players) send(w, Object.assign({ mine: RL.mem.has(p.key) ? 1 : 0, inRaid: raidOf(p.key) ? 1 : 0 }, m)); }
function raidSendI(R) { const o = Object.assign({ t: 'raid' }, raidPubI(R)); R.mem.forEach(k => { const l = liveByKey(k); if (l) send(l[0], o); }); }
function raidLobby(ws, me, m) {
  if (m.t === 'raid_get') { send(ws, Object.assign({ mine: RL.mem.has(me.key) ? 1 : 0, inRaid: raidOf(me.key) ? 1 : 0 }, rlPub())); const R = raidOf(me.key); if (R) send(ws, Object.assign({ t: 'raid' }, raidPubI(R))); return; }
  if (m.t === 'raid_qx') { if (RL.mem.delete(me.key)) { if (RL.mem.size < RAID_MIN) RL.go = 0; rlSend(); } return; }
  if (m.t !== 'raid_q' || !me.save) return; if (raidOf(me.key)) return send(ws, { t: 'news', text: '이미 레이드 중이에요' });
  if (((me.save.hu && me.save.hu.lv) | 0) < 10) return send(ws, { t: 'news', text: '🔒 용사 Lv10부터 레이드에 갈 수 있어요' });
  if (RL.mem.size >= RAID_MAX) return send(ws, { t: 'news', text: '대기실이 꽉 찼어요 (5명) · 이번 팀이 출발하면 다음 팀으로 가요' });
  RL.mem.add(me.key); if (RL.mem.size >= RAID_MIN && !RL.go) { RL.go = Date.now() + 20000; for (const k of RL.mem) { const l = liveByKey(k); if (l) send(l[0], { t: 'news', text: '🌑 레이드 팀 ' + RL.mem.size + '명이 모였어요! 20초 뒤 출발해요 (5명이 되면 바로)' }); } }
  if (RL.mem.size >= RAID_MAX) RL.go = Date.now(); rlSend();
}
setInterval(() => {
  const now = Date.now(); for (const k of [...RL.mem]) if (!liveByKey(k)) RL.mem.delete(k); if (RL.mem.size < RAID_MIN && RL.go) { RL.go = 0; rlSend(); }
  if (RL.go && now >= RL.go && RL.mem.size >= RAID_MIN) {   // 🚀 출발
    const mem = [...RL.mem].slice(0, RAID_MAX); RL.mem.clear(); RL.go = 0; const nm = {}; let hp = 0;
    for (const k of mem) { const l = liveByKey(k); nm[k] = l ? l[1].name : k; hp += raidAtk(l && l[1].save || {}) * RAID_K; }
    const R = { id: raidSeq++, mem, nm, hp, mhp: hp, dmg: {}, t0: now, end: now + RAID_T, dead: 0, bk: (Math.random() * RAID_BOSS.length) | 0, lh: {}, down: {}, nextPat: now + 12000 }; RAIDS.set(R.id, R);
    for (const k of mem) { const l = liveByKey(k); if (l) send(l[0], { t: 'raid_go', id: R.id, names: mem.map(q => nm[q]) }); } raidSendI(R); rlSend();
    broadcast({ t: 'news', text: '🌑 ' + mem.map(q => nm[q]).join(' · ') + ' 님이 악몽의 왕좌로 출발했어요!' });
  }
  for (const R of RAIDS.values()) { if (R.over) { if (now - R.over > 60e3) RAIDS.delete(R.id); continue; }
    if (!R.dead && now >= (R.nextPat || 0)) raidPat(R, now);
    for (const k in R.down) if (now - R.down[k] > 21000) { delete R.down[k]; R.dirty = 1; }
    if (R.dirty) { R.dirty = 0; raidSendI(R); }
    if (!R.dead && now > R.end) { R.fail = 1; R.over = now; raidSendI(R); R.mem.forEach(k => { const l = liveByKey(k); if (l) send(l[0], { t: 'raid_res', ok: 0, note: '⏰ 시간이 다 됐어요… 악몽의 왕이 꿈속으로 숨었어요. 다시 모여서 도전해요!' }); }); } }
}, 1000);
function raidDown(ws, me, m) {
  const R = raidOf(me.key); if (!R || R.dead) return; const now = Date.now();
  if (m.t === 'raid_down') { R.down[me.key] = now; R.dirty = 1; return; }
  if (m.t === 'raid_up') { if (R.down[me.key]) { delete R.down[me.key]; R.dirty = 1; } return; }
  const tk = R.mem.find(k => R.nm[k] === m.n); if (!tk || tk === me.key || !R.down[tk] || R.down[me.key]) return;
  const A = me.hp_, tl = liveByKey(tk), B = tl && tl[1].hp_; if (!A || !B || now - A.at > 3000 || Math.hypot(A.x - B.x, A.y - B.y) > 70) return;
  delete R.down[tk]; R.dirty = 1; if (tl) send(tl[0], { t: 'raid_rev', by: me.name }); send(ws, { t: 'news', text: '🤝 ' + R.nm[tk] + ' 님을 일으켜 줬어요!' });
}
function raidHit(ws, me, m) {
  if (!me.save) return; const R = raidOf(me.key); if (!R || R.dead) return; const now = Date.now(), H = me.hp_; if (!H || H.f !== RAID_FI || now - H.at > 4000) return;
  const atk = raidAtk(me.save), el = Math.min(5, Math.max(.5, (now - (me.rhT || now - 1000)) / 1000)); me.rhT = now; let d = Math.max(0, Math.min(atk * 7 * el, Number(m.d) || 0)); if (!d) return; if (R.down && R.down[me.key]) return;
  R.lh[me.key] = now; const co = R.mem.filter(k => k !== me.key && now - (R.lh[k] || 0) < 1600).length; if (co) { d *= 1 + .15 * co; R.cb = co + 1; R.cbAt = now; }   // 🤝 합동 공격: 함께 때리면 한 사람당 +15%
  R.hp -= d; R.dmg[me.key] = (R.dmg[me.key] || 0) + d; R.dirty = 1;
  if (R.hp <= 0) { R.hp = 0; R.dead = now; R.over = now; raidSendI(R); raidEnd(R); }
}
function raidEnd(R) {
  const wk = wfWeek(), boost = vSt() >= 8 ? 1.5 : 1;
  broadcast({ t: 'news', text: '🌅 ' + R.mem.map(k => R.nm[k]).join(' · ') + ' 님이 함께 ' + ['악몽의 왕', '서리 거인', '용암 고래', '폭풍 문어', '별삼킨 해파리'][R.bk | 0] + '을(를) 쓰러뜨렸어요!!' });
  Promise.all(R.mem.map(k => loadSave(k).then(s => !!(s && s.hunt && s.hunt.rw === wk)))).then(done => {
    const needHelp = done.some(x => !x);
    R.mem.forEach((k, i) => withLock(k, async () => {
      const s = await loadSave(k); if (!s) return; const h = s.hunt && typeof s.hunt === 'object' ? s.hunt : (s.hunt = { w: 0, a: 0, b: 0, sw: 0 }); h.inv = Array.isArray(h.inv) ? h.inv : [];
      const e = ebOf(s), lv = Math.max(1, (s.hu && s.hu.lv) | 0), SC = scrMig(h), L = liveByKey(k), nm = R.nm[k]; let note, it = null, cos = [];
      if (h.rw !== wk) {   // 🎁 큰 상자 (이번 주 처음)
        h.rw = wk; e.c = (e.c | 0) + Math.round(3e6 * boost); it = mkItem(Math.min(10, Math.max(1, Math.floor(lv / 4))), rollG([0, 5, 20, 35, 28, 9, 3, .3, .04])); invPut(h, it);
        SC.w10 = (SC.w10 | 0) + 1; SC.a10 = (SC.a10 | 0) + 1; cos = giveCos(s, ['t_raid1']); essAdd(s, 6 + (jobOf(s) === 'hun' && jobRank(s, 'hun', 'cap') ? 3 : 0));
        if (it.g >= 4) broadcast({ t: 'big', g: it.g, text: (it.g >= 6 ? '🌌🌌 ' : '🌅 ') + nm + ' 님이 레이드 상자에서 【' + RPG_GN[it.g] + '】 ' + RPG_SN[it.t] + '을(를) 받았어요!' });
        note = '🎁 레이드 큰 상자 · 칩 ' + Math.round(3e6 * boost).toLocaleString() + ' · 【' + RPG_GN[it.g] + '】 장비 · 10% 주문서 무기 1 · 방어구 1 · 💠 꿈의 정수 6';
      } else if (needHelp) {   // 🤝 도움 상자 (이미 깬 사람이 친구를 도와줬을 때)
        e.c = (e.c | 0) + Math.round(1.5e6 * boost); { const sid = Math.random() < .5 ? 'w10' : 'a10'; SC[sid] = (SC[sid] | 0) + 1; } await giveTk(k, 5, null); essAdd(s, 3);
        note = '🤝 도움 상자 · 친구를 도와줘서 고마워요! 칩 ' + Math.round(1.5e6 * boost).toLocaleString() + ' · 10% 주문서 1장 · 낚시 강화권 5장 · 💠 꿈의 정수 3';
      } else { e.c = (e.c | 0) + 5e5; essAdd(s, 2); note = '🌅 레이드 완료 · 이번 주 큰 상자는 이미 받았어요 · 칩 500,000 · 💠 꿈의 정수 2'; }
      queueSave(k, s); if (L) { send(L[0], { t: 'hunt', hunt: h, c: e.c, note, es: enhOf(s).es | 0 }); send(L[0], { t: 'raid_res', ok: 1, note, item: it }); if (cos.length) send(L[0], { t: 'cos_got', ids: cos }); }
      else addMail(k, note);
    }).catch(er => console.error('raid', er.message)));
  });
}
/* ⚔️ 레이드 모집 (행사 게시판): 시간을 정해 모집 · 함께 갈 사람은 「같이 가요」 · 10분 전 · 시간 되면 알려요 */
const rrecOf = () => (V.rrec = Array.isArray(V.rrec) ? V.rrec : []);
const rrecPub = () => ({ t: 'rrec', list: rrecOf().map(r => ({ id: r.id, host: r.hostName, at: r.at, mem: r.mem.map(x => x[1]) })) });
function rrecMsg(ws, me, m) {
  if (!V) return; const L = rrecOf(), now = Date.now(), err = text => send(ws, { t: 'ev_err', text });
  if (m.t === 'rrec_get') return send(ws, rrecPub());
  if (m.t === 'rrec_new') { const at = Number(m.at) || 0; if (at < now + 5 * 60e3 || at > now + 24 * 3600e3) return err('5분 뒤부터 24시간 안으로 정해 주세요');
    if (L.some(r => r.host === me.key)) return err('모집은 한 번에 하나만 열 수 있어요'); L.push({ id: Date.now() % 1e9, host: me.key, hostName: me.name, at, mem: [[me.key, me.name]], w: 0 }); L.sort((a, b) => a.at - b.at);
    broadcast({ t: 'news', text: '⚔️ ' + me.name + ' 님이 ' + kstHM(at) + ' 레이드 팀을 모집해요! 행사 게시판에서 「같이 가요」' }); }
  else { const r = L.find(x => x.id === (m.id | 0)); if (!r) return;
    if (m.t === 'rrec_join') { if (r.mem.some(x => x[0] === me.key)) return; if (r.mem.length >= RAID_MAX) return err('5명이 다 찼어요'); r.mem.push([me.key, me.name]); const l = liveByKey(r.host); if (l) send(l[0], { t: 'news', text: '⚔️ ' + me.name + ' 님이 ' + kstHM(r.at) + ' 레이드에 같이 가요! (' + r.mem.length + '/5)' }); }
    else if (m.t === 'rrec_leave') { if (r.host === me.key) V.rrec = L.filter(x => x !== r); else r.mem = r.mem.filter(x => x[0] !== me.key); }
    else return; }
  vMark(); broadcast(rrecPub());
}
setInterval(() => { if (!V || !Array.isArray(V.rrec) || !V.rrec.length) return; const now = Date.now(); let ch = false;
  for (const r of V.rrec) { const tell = text => r.mem.forEach(x => { const l = liveByKey(x[0]); if (l) send(l[0], { t: 'news', text }); });
    if (!r.w && r.at - now <= 10 * 60e3) { r.w = 1; ch = true; tell('⏰ 10분 뒤 ' + r.hostName + ' 님 팀 레이드예요! (' + kstHM(r.at) + ')'); }
    if (r.w === 1 && now >= r.at) { r.w = 2; ch = true; tell('⚔️ 지금 레이드 시간이에요! 꿈의 문 → 사냥터 → 「악몽의 왕좌」 대기실로 모여요'); r.mem.forEach(x => { const l = liveByKey(x[0]); if (l) send(l[0], { t: 'rrec_now' }); }); } }
  const n0 = V.rrec.length; V.rrec = V.rrec.filter(r => now < r.at + 30 * 60e3); if (ch || n0 !== V.rrec.length) { vMark(); broadcast(rrecPub()); } }, 30000);
const hsBoost = (me, k) => !!(me.hsOn && Date.now() < me.hsOn.until && (me.hsOn.k === k || me.hsOn.k === 'legend'));
const liveByName = n => { for (const [ws, p] of players) if (p.name === n) return [ws, p]; return null; };
const nearFairy = p => Math.hypot(p.x - FAIRY_XY[0], p.y - FAIRY_XY[1]) < 110;
const ownRing = s => { const own = (s && s.cos && s.cos.own) || []; return RING_IDS.filter(r => own.includes(r)).pop() || ''; };
const wedPub = () => ({ list: ((V && V.wed) || []).slice(0, 60), live: WLIVE && Date.now() - WLIVE.at < WED_LEN ? WLIVE : null });
const RING_NM = { ring_silver: '은빛 결혼반지', ring_pearl: '진주 결혼반지', ring_dia: '다이아 결혼반지', ring_star: '별빛 결혼반지', ring_rainbow: '무지개 결혼반지', ring_world: '🌍 온 세상의 반지' };
function ringNews(ws, me, m) {   // 💍 반지 공방 소식 (공방 장인만 · 1분에 한 번)
  const s = me.save; if (!s || !V) return; const now = Date.now(); if (now - (me.rnT || 0) < 60000 && m.k !== 'world') return; me.rnT = now;
  if (m.k === 'ring' && RING_NM[m.id]) return broadcast({ t: 'news', text: '💍 공방 장인 ' + me.name + ' 님이 「' + RING_NM[m.id] + '」을(를) 만들었어요!' });
  if (m.k === 'pc') { const n = Math.max(0, Math.min(24, m.n | 0)); if (n % 4 === 0 || n >= 16) broadcast({ t: 'news', text: '🌍 ' + me.name + ' 님의 「온 세상의 반지」에 조각이 ' + n + '/24개 새겨졌어요' }); return; }
  if (m.k === 'world') { const W2 = Array.isArray(s.wr && s.wr.d) ? s.wr.d.length : 0; if (W2 < 24) return; V.wring = V.wring || []; if (!V.wring.some(x => x.by === me.name)) { V.wring.push({ by: me.name, at: now }); vMark(); } return broadcast({ t: 'big', g: 7, text: '🌍✨ 공방 장인 ' + me.name + ' 님이 이 세계 스물네 곳의 조각을 모아 「온 세상의 반지」를 완성했어요!!' }); }
}
function marMsg(ws, me, m) {
  const s = me.save; if (!s || !V) return; const no = msg => send(ws, { t: 'news', text: msg }); const now = Date.now(); V.wed = Array.isArray(V.wed) ? V.wed : [];
  if (m.t === 'wed_list') return send(ws, Object.assign({ t: 'wed_list' }, wedPub()));
  if (m.t === 'mar_req') {
    if (s.mar) return no('이미 결혼했어요 💍'); if (WLIVE && now - WLIVE.at < WED_LEN) return no('지금 다른 부부의 결혼식이 열리고 있어요. 끝나면 신고해요');
    const P = liveByName(cleanText(m.p, 12)), Wn = liveByName(cleanText(m.w, 12));
    if (!P || P[1] === me) return no('결혼할 상대가 지금 마을에 없어요'); if (!Wn || Wn[1] === me || Wn[1] === P[1]) return no('증인이 지금 마을에 없어요 (신랑 · 신부가 아닌 다른 사람)');
    const ps = P[1].save; if (!ps) return; if (ps.mar) return no(P[1].name + ' 님은 이미 결혼했어요');
    if (!WED_OUT.includes(me.look && me.look.o) || !WED_OUT.includes(P[1].look && P[1].look.o)) return no('두 사람 모두 턱시도나 웨딩드레스를 입어야 해요');
    if (!ownRing(s) || !ownRing(ps)) return no('두 사람 모두 결혼반지가 있어야 해요 (부티크)');
    if (![me, P[1], Wn[1]].every(nearFairy)) return no('신랑 · 신부 · 증인 모두 요정 리본 곁에 모여야 해요');
    MARP = { a: me.key, an: me.name, b: P[1].key, bn: P[1].name, w: Wn[1].key, wn: Wn[1].name, okB: false, at: now };
    send(P[0], { t: 'mar_ask', a: me.name, b: P[1].name, wn: Wn[1].name, ring: ownRing(s) }); broadcast({ t: 'prop_fx', a: me.name, b: P[1].name, ring: ownRing(s) }); return no('💌 ' + P[1].name + ' 님에게 청혼했어요! 두근두근…');
  }
  if (m.t === 'mar_ans' || m.t === 'mar_w') {
    const q = MARP; if (!q || now - q.at > 180000) return; const isB = m.t === 'mar_ans' && q.b === me.key, isW = m.t === 'mar_w' && q.w === me.key && q.okB; if (!isB && !isW) return;
    const A = liveByName(q.an), B = liveByName(q.bn), Wt = liveByName(q.wn);
    if (!m.ok) { MARP = null; if (A) send(A[0], { t: 'news', text: isB ? '💔 ' + q.bn + ' 님이 아직은 아니래요…' : '증인 ' + q.wn + ' 님이 거절했어요. 다른 증인을 찾아봐요' }); return; }
    if (isB) { q.okB = true; q.at = now; if (Wt) send(Wt[0], { t: 'mar_ask', w: 1, a: q.an, b: q.bn }); if (A) send(A[0], { t: 'news', text: '💞 ' + q.bn + ' 님이 청혼을 받아줬어요! 이제 증인의 서명만 남았어요' }); return; }
    if (!A || !B || !A[1].save || !B[1].save || A[1].save.mar || B[1].save.mar) { MARP = null; return no('신랑이나 신부가 자리에 없어요'); }
    MARP = null; const ra = ownRing(A[1].save), rb = ownRing(B[1].save);
    A[1].save.mar = { p: q.bn, d: now, w: q.wn, ring: ra }; B[1].save.mar = { p: q.an, d: now, w: q.wn, ring: rb };
    queueSave(q.a, A[1].save); queueSave(q.b, B[1].save); send(A[0], { t: 'mar', mar: A[1].save.mar }); send(B[0], { t: 'mar', mar: B[1].save.mar });
    const rec = { id: 'w' + now.toString(36), a: q.an, b: q.bn, w: q.wn, at: now + 3000, g: [q.wn], m: [] }; V.wed.unshift(rec); if (V.wed.length > 300) V.wed.length = 300; vMark();
    WLIVE = { id: rec.id, a: rec.a, b: rec.b, w: rec.w, at: rec.at, world: ra === 'ring_world' || rb === 'ring_world' ? 1 : 0 }; broadcast({ t: 'wed_live', w: WLIVE }); broadcast({ t: 'news', text: '💒 ' + q.an + ' ♥ ' + q.bn + ' 님이 결혼했어요! 증인 ' + q.wn + ' · 지금 북쪽 물결 예식장에서 결혼식이 열려요 🎉' });
    return;
  }
  if (m.t === 'mar_go') {
    const mr = s.mar; if (!mr) return; if (!ownRing(s)) return no('결혼반지가 있어야 해요'); const left = 300000 - (now - (mr.t | 0)); if (left > 0) return no('💍 반지의 힘이 다시 차오르는 중이에요 (' + Math.ceil(left / 60000) + '분)');
    const P = liveByName(mr.p); if (!P || !P[1].here) return no(mr.p + ' 님이 지금 마을에 없어요'); mr.t = now; queueSave(me.key, s);
    send(P[0], { t: 'news', text: '💍 ' + me.name + ' 님이 반지의 힘으로 곁에 왔어요!' }); return send(ws, { t: 'mar_go', x: P[1].x, y: P[1].y, p: mr.p });
  }
  if (m.t === 'mar_end') {
    const mr = s.mar; if (!mr) return; s.mar = null; queueSave(me.key, s); send(ws, { t: 'mar', mar: null, note: '각자의 길을 걷기로 했어요. 결혼 기록은 방명록에 남아 있어요' });
    const P = liveByName(mr.p); if (P && P[1].save && P[1].save.mar && P[1].save.mar.p === me.name) { P[1].save.mar = null; queueSave(P[1].key, P[1].save); send(P[0], { t: 'mar', mar: null, note: '💔 ' + me.name + ' 님이 각자의 길을 걷기로 했어요' }); }
    else { V.marEnd = V.marEnd || {}; V.marEnd[mr.p] = now; }
    const rec = V.wed.find(r => !r.end && ((r.a === me.name && r.b === mr.p) || (r.b === me.name && r.a === mr.p))); if (rec) rec.end = now; vMark(); return;
  }
  const rec = V.wed.find(r => r.id === String(m.id || '')) || (m.t === 'wed_done' && WLIVE && V.wed.find(r => r.id === WLIVE.id));
  if (!rec) return;
  if (m.t === 'wed_join') { if (!WLIVE || WLIVE.id !== rec.id) return; rec.g = rec.g || []; if (!rec.g.includes(me.name) && me.name !== rec.a && me.name !== rec.b && rec.g.length < 200) { rec.g.push(me.name); vMark(); } return; }
  if (m.t === 'wed_msg') { const text = cleanText(m.text, 60); if (!text) return; if (now - (me.wmT || 0) < 10000) return no('조금 있다가 또 남겨요'); me.wmT = now; rec.m = rec.m || []; rec.m.push({ n: me.name, t: text, at: now }); if (rec.m.length > 300) rec.m.shift(); vMark(); return send(ws, Object.assign({ t: 'wed_list' }, wedPub())); }
  if (m.t === 'wed_done') { if (me.name !== rec.a && me.name !== rec.b) return; if (now - rec.at < WED_LEN - 30000) return; const got = giveCos(s, ['t_wed']); queueSave(me.key, s); if (got.length) send(ws, { t: 'cos_got', ids: got }); if (WLIVE && WLIVE.id === rec.id && now - WLIVE.at >= WED_LEN - 30000) WLIVE = null; return; }
}
async function vLoad() {
  try { let r = await db.get(VKEY); if (!r) { await db.create(VKEY, '마을', hashCode(crypto.randomBytes(12).toString('hex'))); r = { save: null }; }
    V = Object.assign(vDefault(), r.save || {}); if (V.jp) ebJP = Math.max(EB.JP_BASE, V.jp); }
  catch (e) { console.error('마을 기록을 읽지 못했어요', e.message); V = vDefault(); }
  wkEnsure(); vSend(); console.log('마을 기록 · 시설 ' + vSt() + '단계 · 기금 ' + V.fund.g);
}
let vSig = null;
/* 12-17 조돌맹 「분명히 눌렀는데」: Render 배포는 새 서버가 먼저 켜져 마을 기록을 읽고, 그 뒤에 옛 서버가 꺼지며 저장해요.
   그 사이 「모두 처음부터」가 눌리면 새 서버가 옛 기록(예전 시즌)으로 덮어써 처음부터가 사라져요 → 켜진 뒤 몇 번 다시 읽어 시즌이 더 높으면 그걸 따라요 */
for (const ms of [20000, 60000, 150000]) setTimeout(async () => { try { if (!V) return; const r = await db.get(VKEY); const d = r && r.save; if (!d) return;
  if ((d.season | 0) > (V.season | 0) || (d.rsN | 0) > (V.rsN | 0)) { console.log('🧹 마을 기록이 더 새로워요 · 시즌', V.season, '→', d.season); V = Object.assign(vDefault(), d); vSig = null; rosterCache.clear(); rankCache.clear(); champ = null; for (const w of [...players.keys()]) { try { w.close(); } catch (e) { } } } } catch (e) { } }, ms);
async function vFlush() { if (!V) return; vDirty = false; V.jp = Math.floor(ebJP); let sig = null; try { sig = crypto.createHash('md5').update(JSON.stringify(V)).digest('base64'); } catch (e) { } if (sig && sig === vSig) return; try { await db.save(VKEY, V); vSig = sig; } catch (e) { console.error('마을 저장', e.message); } }
setInterval(() => { if (vDirty) vFlush(); }, 60000);   // 2026-11-16 데이터 절약: 10초 → 1분
const kstHM = ms => new Date(ms + 9 * 3600e3).toISOString().slice(11, 16);
/* ⛵ 물결호 키우기 (자연 1.0): 마을 모두가 재료를 실어 단계를 올려요 · 마을 기록(__village)에 저장 · index.html ARK와 같아요 */
const ARK_NEED = [null, null, { plank: 300, log: 200 }, { cloth: 30, plank: 200 }, { plank: 400, honey: 60, fruit: 80 }, { plank: 600, cloth: 40, wildhoney: 80, honey_rb: 5, flower: 100, fruit: 120 }];   // index.html ARK와 같아요 (2026-11-05 꽃 · 나무가 귀해져서 줄였어요)
const ARK_GROUP = { fruit: ['apple', 'peach', 'orange', 'cherry'], flower: ['fl_tulip', 'fl_sun', 'fl_cosmos', 'fl_lav', 'fl_rose', 'fl_hydr', 'fl_lily', 'fl_rb'] };
const ARK_NAME = ['', '물결호', '튼튼한 물결호', '돛단 물결호', '물결 범선', '물결 방주'];
const arkOf = () => { if (!V) return { st: 1, got: {}, dn: {} }; const a = V.ark && typeof V.ark === 'object' ? V.ark : (V.ark = { st: 1, got: {}, dn: {} }); a.st = Math.max(1, Math.min(5, a.st | 0)); a.got = a.got || {}; a.dn = a.dn || {}; for (const k in a.got) if (MERGE[k]) { a.got[MERGE[k]] = (a.got[MERGE[k]] | 0) + a.got[k]; delete a.got[k]; } return a; };
const arkSt = () => 5;   /* 2026-11-24: 물결호 키우기 없앰 · 방주 효과는 모두에게 늘 · 실었던 사람은 ARK_REF로 골드 돌려받아요 */
const ARK_REF = 500000;
/* 🌷⛵ 꽃배 (2026-11-05): 한 사람에 한 척 · 8척 · 마을 꽃배 부두 ↔ 안개 섬 부두 (index.html SHIP_N과 같아요)
   7일 넘게 안 온 사람의 배는 빈 배가 돼요 (그 사람 꽃은 저장에 그대로) */
const SHIP_N = 8,   /* 화면에선 2026-11-17부터 정원 마당 대신 별빛 광장 (index.html SHIP_N 0) */ SHIP_IDLE = 7 * 864e5, SHIP_SAIL_MS = 5 * 60e3;
const shipsOf = () => { if (!V) return []; if (!Array.isArray(V.ships)) V.ships = []; while (V.ships.length < SHIP_N) V.ships.push(null); return V.ships; };
const shipSnapOf = s => {
  const g = s && s.gd, p = {}, o = {}; if (!g || typeof g !== 'object') return { n: 6, p, o, bd: 'wood' };
  for (const k in (g.p && typeof g.p === 'object' ? g.p : {})) { const v = g.p[k]; if (v && typeof v.f === 'string' && +k >= 0 && +k < 40) p[k] = { f: v.f.slice(0, 8), t0: +v.t0 || 0 }; }
  for (const k in (g.o && typeof g.o === 'object' ? g.o : {})) { const v = g.o[k]; if (v && typeof v.k === 'string' && +k >= 0 && +k < 12) { o[k] = { k: v.k.slice(0, 8), t0: +v.t0 || 0, fr: +v.fr || 0 }; if (Number.isInteger(v.x) && Number.isInteger(v.y) && v.x >= 0 && v.x < 24 && v.y >= 0 && v.y < 13) { o[k].x = v.x; o[k].y = v.y; } } }
  const dc = (Array.isArray(g.dc) ? g.dc : []).filter(d => d && typeof d.k === 'string' && Number.isInteger(d.x) && Number.isInteger(d.y) && d.x > 0 && d.x < 23 && d.y > 0 && d.y < 12).slice(0, 20).map(d => ({ k: d.k.slice(0, 10), x: d.x, y: d.y }));
  return { n: Math.max(6, Math.min(40, g.n | 0)), p, o, bd: typeof g.bd === 'string' ? g.bd.slice(0, 8) : 'wood', dc };
};
const shipPub = () => shipsOf().map(x => x ? { name: x.name, at: x.at, gd: x.gd } : null);
const shipIdx = key => shipsOf().findIndex(x => x && x.key === key);
let shipT = 0;
function shipSoon() { if (shipT) return; shipT = setTimeout(() => { shipT = 0; broadcast({ t: 'ships', ships: shipPub() }); }, 800); }
function shipSnap(me, s) { if (!V) return; const i = shipIdx(me.key); if (i < 0) return; const x = V.ships[i], gd = shipSnapOf(s); x.t = Date.now(); if (JSON.stringify(gd) !== JSON.stringify(x.gd)) { x.gd = gd; shipSoon(); } vMark(); }
const arkPub = () => { const a = arkOf(); return { st: a.st, got: a.got, dn: Object.entries(a.dn).sort((x, y) => y[1] - x[1]).slice(0, 10).map(([n, v]) => ({ n, v })) }; };
function vPub() {
  if (!V) return { t: 'vil' };
  const st = vSt(), don = Object.entries(V.don).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, g]) => ({ name, g }));
  let hutop = 0; for (const r of rosterCache.values()) hutop = Math.max(hutop, r.hlv | 0);
  const st0 = shinyTop(), ht0 = hunterTop();
  return { t: 'vil', hutop, shtop: st0 ? st0.name : '', hutopN: ht0 ? ht0.name : '', shf: shfOn() ? { until: V.shf.until, by: V.shf.by, d: V.shf.d } : (V.shf && V.shf.d === kstDay() ? { d: V.shf.d } : null), ebo: EB_OWNER, ark: arkPub(), ships: shipPub(), fund: { g: V.fund.g, st, need: VF[st] ? VF[st].g : 0 }, don, wk: V.wk, rsv: V.rsv.map(r => ({ kind: r.kind, host: r.hostName, at: r.at })), fest: isFest(), festH: FEST_H, tog: { n: tog.n, on: tog.on, p: togLuck() }, boom: V.boom && V.boom.until > Date.now() ? V.boom : null, shop: medShop(), medCap: medCap(), kt: ktPub() };
}
function vSend() { broadcast(vPub()); }
function vSoon() { if (vT) return; vT = setTimeout(() => { vT = 0; vSend(); }, 500); }
/* 주간 마을 목표: 월요일마다 새로 3개. 다 같이 채우고, 보상은 각자 받아요 (접속하지 않은 날이 있어도 그 주 안에 받으면 돼요) */
const WK_POOL = [['open', 10, '행사 10번 열기'], ['cup', 12, '월척 대회에 연인원 12명 참가'], ['bounty', 3, '현상수배 3번 해결'], ['stall', 15, '포장마차 15그릇 팔기'],
  ['play', 8, '펫 놀이터에서 연인원 8명이 5분 넘게 놀기'], ['auc', 4, '반짝 장터에서 4번 낙찰'], ['fish', 3000, '마을 전체 물고기 3,000마리 낚기'], ['tog', 600, '3명 이상 함께 접속한 시간 10시간']];
const wkId = () => { const t = new Date(Date.now() + 9 * 3600e3), dow = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - dow); return t.toISOString().slice(0, 10); };
const wkNum = () => Math.floor(Date.parse(wkId()) / (7 * 864e5));
function wkEnsure() {
  if (!V) return; const id = wkId(); if (V.wk && V.wk.id === id) return;
  const pool = WK_POOL.slice(), goals = []; let x = (wkNum() * 2654435761) >>> 0;
  while (goals.length < 3) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; const g = pool.splice(x % pool.length, 1)[0]; goals.push({ k: g[0], n: g[1], t: g[2], p: 0 }); }
  V.wk = { id, goals }; vMark(); vSoon();
}
function wkAdd(k, n) {
  if (!V || !n) return; wkEnsure(); let ch = false;
  for (const g of V.wk.goals) if (g.k === k && g.p < g.n) { g.p = Math.min(g.n, g.p + n); ch = true; if (g.p >= g.n) broadcast({ t: 'news', text: '🏘️ 주간 마을 목표 달성! 「' + g.t + '」 · 마을 행사 → 주간 목표에서 보상을 받아요' }); }
  if (ch) { vMark(); vSoon(); }
}
/* 함께 접속: 3명 이상이면 마을 모두 행운 +5% (등대 전망대가 있으면 +10%) */
let tog = { n: 0, on: false };
function togCheck() { const n = [...players.values()].filter(p => p.save).length, on = n >= 3; if (n !== tog.n || on !== tog.on) { const was = tog.on; tog = { n, on }; if (on && !was) broadcast({ t: 'news', text: '👥 ' + n + '명이 함께 접속했어요! 함께 접속 보너스 · 행운 +' + Math.round(togLuck() * 100) + '%' }); vSoon(); } }
/* 축제 시간 · 예약 알림 · 함께 접속 시간 (1분마다) */
let festWas = null;
setInterval(() => {
  togCheck(); if (tog.on) wkAdd('tog', 1);
  const f = isFest(); if (festWas !== null && f !== festWas) { broadcast({ t: 'news', text: f ? '🎉 축제 시간이 시작됐어요! (밤 ' + FEST_H + '시~' + (FEST_H + 1) + '시) 행사 도토리 2배 · 행사 시간 1.5배' : '🎉 오늘의 축제 시간이 끝났어요. 내일 밤 ' + FEST_H + '시에 또 만나요!' }); vSoon(); } festWas = f;
  if (V && V.rsv.length) { const now = Date.now(); let ch = false;
    for (const r of V.rsv) {
      const K = EV_KIND[r.kind];
      if (!r.w && r.at - now <= 10 * 60e3) { r.w = 1; ch = true; broadcast({ t: 'news', text: '⏰ 10분 뒤 ' + r.hostName + ' 님의 「' + K.name + '」! (' + kstHM(r.at) + ')' }); }
      if (r.w === 1 && now >= r.at) { r.w = 2; ch = true; broadcast({ t: 'news', text: '⏰ 지금 ' + r.hostName + ' 님의 「' + K.name + '」 시간이에요!' }); const l = liveByKey(r.host); if (l) send(l[0], { t: 'ev_rsv_now', kind: r.kind }); }
    }
    const n0 = V.rsv.length; V.rsv = V.rsv.filter(r => now < r.at + 30 * 60e3); if (ch || V.rsv.length !== n0) { vMark(); vSoon(); } }
  wkEnsure();
}, 60000);
/* 도토리 상점: 늘 있는 것 + 주마다 바뀌는 3개. 확정권은 주 1장 (index.html MED_SHOP과 같아야 해요) */
const MED_CORE = [['tf_silver', 10], ['tf_gold', 25], ['t_fest', 15], ['sure', 8], ['t_trust1', 10], ['t_trust2', 30], ['b_trust', 40], ['k_trust', 80]];   // 2026-11-05: 신뢰 상점도 도토리 상점으로
const MED_ROT = [['laurel', 15], ['ft_petal', 20], ['ft_star', 20], ['ft_drop', 20], ['flagback', 30], ['tf_rainbow', 40], ['t_medal', 20], ['t_regular', 10]];
const medShop = () => { const n = wkNum(), out = MED_CORE.slice(); for (let i = 0; i < 3; i++) out.push(MED_ROT[(n * 3 + i) % MED_ROT.length]); return out; };

/* ===== 🪤 통발 3.0 (2026-11-09): 낚시터 물가에 직접 놓는 통발 · 누구나 들여다볼 수 있어요 · 마을 기록(__village)에 저장
   안에 든 물고기는 (seed, 놓은 시각, 빠르기, 칸 수, 미끼)로 모든 화면이 똑같이 계산해요 (index.html trapRoll과 같아요) ===== */
const TRAP_ZONES = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 13, 14, 15, 16, 17, 18, 19], TRAP_PER_ZONE = 6, TRAP_BX = [1, 1.5, 2.5, 3.5, 5];
const TRAP_SKINS = ['tpt_dr', 'tpt_pi', 'tpt_kn', 'tpt_st', 'tpt_sa', 'tpt_cr', 'tpt_ga', 'tp_bamboo', 'tp_rattan', 'tp_shell', 'tp_sakura', 'tp_coral', 'tp_chest', 'tp_moon', 'tp_gold', 'tp_strawcake', 'tp_choco', 'tp_macaron', 'tp_donut', 'tp_icecream', 'tp_cookie', 'tp_candy', 'tp_pudding', 'tp_apple', 'tp_orange', 'tp_lemon', 'tp_grape', 'tp_melon', 'tp_peach', 'tp_cat', 'tp_bear', 'tp_bunny', 'tp_frog', 'tp_panda', 'tp_chick', 'tp_santa', 'tp_tree', 'tp_gift', 'tp_snow', 'tp_ice', 'tp_ginger', 'tp_rose', 'tp_tulip', 'tp_sunflower', 'tp_lavender', 'tp_lotus', 'tp_cherry2', 'tp_hibiscus', 'tp_star', 'tp_aurora', 'tp_crystal', 'tp_dragon', 'tp_cloud', 'tp_music', 'tp_galaxy', 'tp_rainbow'], TRAP_FLAGS = ['tf_none', 'tfl_red', 'tfl_stripe', 'tfl_star', 'tfl_lamp', 'tfl_rainbow', 'tfl_heart', 'tfl_balloon', 'tfl_pinwheel', 'tfl_moon', 'tfl_bell', 'tfl_cane', 'tfl_sun', 'tfl_koi', 'tfl_crown', 'tfl_lantern2', 'tfl_cloud', 'tfl_spark', 'tfl_ribbon'];
const trapsOf = () => { if (!V) return {}; if (!V.traps || typeof V.traps !== 'object') V.traps = {}; return V.traps; };
const trapPub = () => Object.entries(trapsOf()).map(([k, t]) => ({ n: t.n, z: t.z, x: t.x, y: t.y, t0: t.t0, seed: t.seed, min: t.min, cap: t.cap, bx: t.bx, sk: t.sk, fl: t.fl, at: t.at, vis: t.vis || {}, notes: t.notes || [] }));
let trapT = 0;
function trapSoon() { if (trapT) return; trapT = setTimeout(() => { trapT = 0; broadcast({ t: 'traps', list: trapPub() }); }, 300); }
/* ✨ 명품관 테마 치장 (2026-11-18 · index.html TH와 같은 id): 7 테마 × 낚싯대 · 찌 · 통발 · 펫 · 낚시 자리 · 깃발 · 성 양식 */
const TH_K = ['dr', 'pi', 'kn', 'st', 'sa', 'cr', 'ga'], TH_TI = { dr: '🐉 용의 주인', pi: '🏴‍☠️ 해적왕', kn: '⚔️ 기사단장', st: '⚡ 폭풍의 군주', sa: '🌸 벚꽃 공주', cr: '💎 크리스탈의 주인', ga: '🌌 은하수 요정' };
const cstOf = s => s && typeof s.cst === 'string' && /^cst_(dr|pi|kn|st|sa|cr|ga|pg|cd|ic|mu|co|tr)$/.test(s.cst) && ownsCos(s, s.cst) ? s.cst : '';
const trsOf = s => s && typeof s.trs === 'string' && (/^trs_(dr|pi|kn|st|sa|cr|ga)$/.test(s.trs) || (CG_ID.has(s.trs) && /^sk_/.test(s.trs))) && ownsCos(s, s.trs) ? s.trs : '';
const trsKey = id => id && id.startsWith('trs_') ? id.slice(4) : (id || '');
function thCountS(s, l) { const own = new Set((s && s.cos && Array.isArray(s.cos.own)) ? s.cos.own : []), c = {}; const add = id => { const m = /^(thr2|thr|thb|tpt|cpt|trs|sft|cst|ftt|tft)_([a-z]{2})$/.exec(id || ''); if (m && TH_TI[m[2]] && own.has(id)) c[m[2]] = (c[m[2]] | 0) + 1; };
  l = l || (s && s.cos && s.cos.look) || {}; add(l.rod); add(l.bob); add(l.ft); add(l.tf); add(String(l.cp || '').split('|')[3]); add(s && s.sflag); add(s && s.trs); add(s && s.cst); add(s && s.trapLook && s.trapLook.sk);
  let best = '', n = 0; for (const t in c) if (c[t] > n) { n = c[t]; best = t; } return { t: best, n }; }
const ownsCos = (s, id) => !!(s && s.cos && Array.isArray(s.cos.own) && s.cos.own.includes(id));
function trapParams(m) { return { min: Math.max(8, Math.min(60, +m.min || 40)), cap: Math.max(1, Math.min(80, m.cap | 0 || 10)), bx: TRAP_BX.includes(+m.bx) ? +m.bx : 1 }; }
function trapMsg(ws, me, m) {
  if (!V) return; const T = trapsOf(), now = Date.now(), s = me.save, mine = T[me.key];
  const err = text => send(ws, { t: 'news', text });
  if (m.t === 'trap_list') return send(ws, { t: 'traps', list: trapPub() });
  if (m.t === 'trap_set') {
    if (mine) return err('통발은 한 사람에 하나예요. 먼저 놓아둔 통발을 거둬요');
    const z = m.z | 0, x = m.x | 0, y = m.y | 0; if (!TRAP_ZONES.includes(z) || x < 0 || y < 0 || x > 400 || y > 400) return err('여기에는 통발을 놓을 수 없어요');
    const all = Object.values(T); if (all.filter(t => t.z === z).length >= TRAP_PER_ZONE) return err('이 낚시터엔 통발이 꽉 찼어요 (' + TRAP_PER_ZONE + '개)');
    if (all.some(t => Math.abs(t.x - x) <= 1 && Math.abs(t.y - y) <= 1)) return err('바로 옆에 다른 통발이 있어요. 조금 떨어진 곳에 놓아요');
    const sk = TRAP_SKINS.includes(m.sk) && (m.sk === 'tp_bamboo' || ownsCos(s, m.sk)) ? m.sk : 'tp_bamboo', fl = TRAP_FLAGS.includes(m.fl) && (m.fl === 'tf_none' || ownsCos(s, m.fl)) ? m.fl : 'tf_none';
    T[me.key] = Object.assign({ n: me.name, z, x, y, t0: now, at: now, seed: crypto.randomBytes(4).readUInt32LE(0), sk, fl, vis: {}, notes: [] }, trapParams(m));
    vMark(); trapSoon(); return send(ws, { t: 'trap_ok', what: 'set' });
  }
  if (m.t === 'trap_claim' || m.t === 'trap_take') {
    if (!mine) return err('놓아둔 통발이 없어요');
    const snap = JSON.parse(JSON.stringify(mine));
    if (m.t === 'trap_take') delete T[me.key];
    else Object.assign(mine, { t0: now, seed: crypto.randomBytes(4).readUInt32LE(0), vis: {}, notes: [] }, trapParams(m));
    { const n0 = Math.max(0, Math.min(snap.cap, Math.floor((now - snap.t0) / (snap.min * 60000)))); me.trapCred = { n: n0 + 4, t: now }; }
    vMark(); trapSoon(); send(ws, { t: 'trap_got', tr: snap, at: now, take: m.t === 'trap_take' });
    /* 🪤 2026-11-17 통발 개편: 직접 걷어 올리면 칸 수만큼 덤 (강화권 · 💤 꿈조각 · 가끔 주문서) — 화면과 같은 식(trapN)으로 셈해요 */
    const n = Math.max(0, Math.min(snap.cap, Math.floor((now - snap.t0) / (snap.min * 60000)))); if (n >= 3 && s) withLock(me.key, () => {
      const e = enhOf(s), out = [], tk = Math.floor(n / 4 * (snap.bx >= 3.5 ? 1.5 : 1)), dr = n * 30; enhDaily(e, out); e.tk = Math.min(ENH.TK_MAX, e.tk + tk);
      const h = s.hunt = s.hunt || {}; h.dr = (h.dr | 0) + dr; let sc = ''; if (Math.random() < n / 40) { const SC = scrMig(h), id = rollScr(); SC[id] = (SC[id] | 0) + 1; sc = ' · 📜 주문서 1장'; }
      s.rev = (s.rev | 0) + 1; queueSave(me.key, s); out.unshift('🪤 통발 덤 · 강화권 +' + tk + ' · 💤 꿈조각 +' + dr + sc); sendEnh(ws, me, { rev: s.rev, note: out }); send(ws, { t: 'rpg', hunt: h });
    }); return;
  }
  if (m.t === 'trap_peek' || m.t === 'trap_note') {
    const key = Object.keys(T).find(k => T[k].n === m.n); if (!key || key === me.key) return; const t = T[key];
    if (m.t === 'trap_peek') { t.vis = t.vis || {}; if (Object.keys(t.vis).length < 30 || t.vis[me.name]) t.vis[me.name] = Math.min(99, (t.vis[me.name] | 0) + 1); }
    else { const text = String(m.text || '').replace(/[\r\n]/g, ' ').trim().slice(0, 20); if (!text) return; t.notes = (t.notes || []).filter(x => x.n !== me.name); t.notes.push({ n: me.name, t: text, at: now }); if (t.notes.length > 12) t.notes.shift(); }
    vMark(); trapSoon(); return;
  }
  if (m.t === 'trap_skin') {
    if (!mine) return; if (TRAP_SKINS.includes(m.sk) && (m.sk === 'tp_bamboo' || ownsCos(s, m.sk))) mine.sk = m.sk; if (TRAP_FLAGS.includes(m.fl) && (m.fl === 'tf_none' || ownsCos(s, m.fl))) mine.fl = m.fl;
    vMark(); trapSoon(); return;
  }
  if (m.t === 'trap_bait') { if (!mine) return; mine.bx = TRAP_BX.includes(+m.bx) ? +m.bx : 1; vMark(); trapSoon(); return; }
}
function vilMsg(ws, me, m) {
  const err = text => send(ws, { t: 'ev_err', text });
  if (m.t === 'vil') { send(ws, vPub()); if (me.save) send(ws, { t: 'med', med: medPub(me.save), wkc: me.save.wkc || null, medw: me.save.medw || null }); return; }
  if (m.t === 'wk_claim') return withLock(me.key, async () => {
    const s = me.save; if (!s || !V) return; wkEnsure(); const w = V.wk, c = s.wkc && s.wkc.id === w.id ? s.wkc : (s.wkc = { id: w.id, got: [] }), i = m.i === 'all' ? 'all' : m.i | 0;
    if (c.got.includes(i)) return err('이미 받았어요');
    if (i === 'all') { if (!w.goals.every(g => g.p >= g.n)) return err('세 가지를 다 채우면 받아요'); c.got.push('all'); const tk = 2 + (vSt() >= 3 ? 1 : 0); await giveTk(me.key, tk, '🏘️ 주간 마을 목표 모두 달성! 강화권 +' + tk); await medAdd(me.key, 5, '주간 목표 모두 달성', true); }
    else { const g = w.goals[i]; if (!g || g.p < g.n) return err('아직 다 못 채웠어요'); c.got.push(i); await giveTk(me.key, 1, '🏘️ 「' + g.t + '」 달성! 강화권 +1'); await medAdd(me.key, 2, '주간 목표 달성', true); }
    queueSave(me.key, s); send(ws, { t: 'med', med: medPub(s), wkc: c });
  }).catch(er => console.error('wk_claim', er.message));
  if (m.t === 'med_buy') return withLock(me.key, async () => {
    const s = me.save, it = medShop().find(x => x[0] === m.id); if (!s || !it) return err('이번 주에는 없는 물건이에요');
    const md = s.med || (s.med = { n: 0, tot: 0, d: kstDay(), t: 0 }); if ((md.n | 0) < it[1]) return err('도토리가 모자라요');
    if (it[0] === 'sure') {
      const w = s.medw && s.medw.id === wkId() ? s.medw : (s.medw = { id: wkId(), sure: 0 }); if (w.sure >= 1) return err('별 주머니는 일주일에 1개예요');
      w.sure++; md.n -= it[1]; const en = enhOf(s), from = en.lv; en.star = (en.star | 0) + BAG_STARS;
      while (en.lv < ENH.MAX && en.star >= ENH.S[en.lv]) { en.star -= ENH.S[en.lv]; en.lv++; en.fl = 0; } if (en.lv >= ENH.MAX) en.star = 0; en.max = Math.max(en.max | 0, en.lv);
      sendEnh(ws, me, { note: ['🌰 강화 별 주머니! 별 +' + BAG_STARS + (en.lv > from ? ' · 낚싯대 +' + en.lv + ' 달성!' : ' · +' + (en.lv + 1) + '까지 ' + (ENH.S[en.lv] - en.star) + '개')] });
      if (en.lv > from) { lookChanged(ws, me); rankSet(me.key, me.name, en, me.look); if (en.lv >= 10) broadcast({ t: 'news', text: '✨ ' + me.name + ' 님이 낚싯대 +' + en.lv + ' 강화에 성공했어요!' }, ws); }
    } else { const own = (s.cos && s.cos.own) || []; if (own.includes(it[0])) return err('이미 가지고 있어요'); md.n -= it[1]; const got = giveCos(s, [it[0]]); send(ws, { t: 'cos_got', ids: got }); }
    queueSave(me.key, s); send(ws, { t: 'med', med: medPub(s), why: '🌰 도토리 교환 완료!', medw: s.medw || null });
  }).catch(er => console.error('med_buy', er.message));
  if (m.t === 'ev_rsv') {
    const K = EV_KIND[m.kind], s = me.save, at = Number(m.at) || 0, now = Date.now(); if (!s || !K || !V) return;
    /* 직업 없이 누구나 예약 (2026-12-01) */
    if (at < now + 5 * 60e3 || at > now + 24 * 3600e3) return err('5분 뒤부터 24시간 안으로 예약해 주세요');
    V.rsv = V.rsv.filter(r => r.host !== me.key); V.rsv.push({ kind: m.kind, host: me.key, hostName: me.name, at, w: 0 }); V.rsv.sort((a, b) => a.at - b.at); vMark(); vSoon();
    return broadcast({ t: 'news', text: '⏰ ' + me.name + ' 님이 ' + kstHM(at) + '에 「' + K.name + '」을(를) 예약했어요! 시간 되면 알려 드릴게요' });
  }
  if (m.t === 'ev_rsv_del') { if (V) { V.rsv = V.rsv.filter(r => r.host !== me.key); vMark(); vSoon(); } return; }
  if (m.t === 'vf_put') return withLock(me.key, async () => {
    const s = me.save, g = Math.floor(Number(m.g) || 0); if (!s || !V || g < 10000) return;
    if (vSt() >= VF.length) return err('모든 시설을 다 지었어요!'); if (!hasKey(s, 'g', g)) return err('골드가 모자라요');
    await changeBag(me.key, { g: -g }, null); V.fund.g += g; const dTop0 = (Object.entries(V.don).sort((a, b) => b[1] - a[1])[0] || [])[0]; V.don[me.name] = (V.don[me.name] || 0) + g; if (dTop0 !== me.name && Object.entries(V.don).sort((a, b) => b[1] - a[1])[0][0] === me.name) broadcast({ t: 'news', text: '💗 ' + me.name + ' 님이 마을에 가장 많이 기부한 사람이 됐어요! (' + fmtN(V.don[me.name]) + ' 골드)' });
    const tot = V.don[me.name], ti = []; if (tot >= 1e6) ti.push('t_vf1'); if (tot >= 1e7) ti.push('t_vf2'); if (ti.length) { const got = giveCos(s, ti); if (got.length) send(ws, { t: 'cos_got', ids: got }); }
    while (vSt() < VF.length && V.fund.g >= VF[vSt()].g) { V.fund.g -= VF[vSt()].g; V.fund.st++; const f = VF[V.fund.st - 1]; broadcast({ t: 'news', text: '🏗️ 마을 발전 기금으로 축제 광장에 「' + f.name + '」이(가) 생겼어요! ' + f.eff }); }
    if (vSt() >= VF.length) V.fund.g = 0;
    if (g >= 1e6) broadcast({ t: 'news', text: '💝 ' + me.name + ' 님이 마을 발전 기금에 ' + fmtN(g) + '골드를 기부했어요!' }, ws);
    queueSave(me.key, s); send(ws, { t: 'ev_err', text: '💝 ' + fmtN(g) + '골드를 기부했어요. 고마워요!' }); vMark(); vFlush(); vSend();
  }).catch(er => console.error('vf_put', er.message));
}

/* ---------- 반짝 개체 · 신화 · 마을 기록 · 수족관 (2026-11-04) ---------- */
/* 반짝 개체: 직접 낚은(손맛) 물고기마다 서버가 굴려요. 반짝 도감은 끝이 없는 꿈 (누가 먼저 잡아도 내 반짝은 내 것) */
const SHINY_P = r => r >= 4 ? 1 / 150 : 1 / 300, SHINY_TI = [[1, 't_sh1'], [5, 'sb_pearl'], [10, 't_sh10'], [10, 'sb_prism'], [20, 'sb_rainbow'], [30, 't_sh30'], [30, 'sb_star']];
/* 도장 보상 (index.html STAMP_TK와 같아요): 🎣 손맛 · ✨ 반짝 도장을 그 물고기에서 처음 찍으면 강화권 */
const STAMP_TK = { sd: [0, 0, 1, 2, 4], sh: [2, 4, 8, 15, 20] }, STAMP_MYTH = { sd: 5, sh: 30 };   /* 2026-11-30 한 바퀴 점검: 첫날 흔한 물고기 20종 도장만으로 강화권 30장이라 줄였어요 (흔함은 도장만) */
const stampTk = (id, k) => isMyth(id) ? STAMP_MYTH[k] : STAMP_TK[k][fishRar(id)] | 0;
const objOf = (s, k) => s[k] && typeof s[k] === 'object' ? s[k] : (s[k] = {});
function stampGive(ws, s, k, ids, rate, label) {   // 아직 보상 안 받은 도장만 · rate: 예전 기록 정산은 절반
  const done = objOf(s, k === 'sd' ? 'sdtk' : 'shtk'); let n = 0, cnt = 0;
  const sr = rate >= 1 ? 1 + .2 * jobRank(s, 'sch', 'stamp') : 1;   // 도감 박사 '도장 학자'
  for (const id of ids) { if (done[id] || !validFish(id)) continue; done[id] = 1; n += Math.ceil(stampTk(id, k) * rate * sr); cnt++; }
  if (!n) return 0; const e = enhOf(s); e.tk = Math.min(ENH.TK_MAX, e.tk + n);
  if (ws) send(ws, { t: 'enh', enh: e, note: [label.replace('{c}', cnt).replace('{n}', n)] }); return n;
}
function stampCheck(ws, s, oldSd) {
  const nsd = s.sdex || {}, fresh = []; for (const k in nsd) if ((nsd[k] | 0) > 0 && !((oldSd[k] | 0) > 0)) fresh.push(+k);
  if (fresh.length) stampGive(ws, s, 'sd', fresh, 1, fresh.length === 1 ? '🎣 손맛 도장! 강화권 +{n}' : '🎣 손맛 도장 {c}개! 강화권 +{n}');
}
/* 도장 정산 (한 번): 예전 손맛 기록은 절반, 반짝은 전부. 반짝 물고기도 가방 반짝 칸에 넣어 줘요 */
function stampMigrate(ws, s) {
  if (s.stv) return; s.stv = 1; const sd = Object.keys(s.sdex || {}).filter(k => (s.sdex[k] | 0) > 0).map(Number), sh = Object.keys(s.shiny || {}).filter(k => (s.shiny[k] | 0) > 0).map(Number);
  const b = objOf(s, 'shb'); for (const id of sh) if (!b[id]) b[id] = s.shiny[id] | 0;
  const a = stampGive(null, s, 'sd', sd, .5, ''), c = stampGive(null, s, 'sh', sh, 1, '');
  if (a + c) send(ws, { t: 'enh', enh: enhOf(s), note: ['📖 도감이 도장 3개로 바뀌었어요! 지금까지 찍은 도장 보상: 강화권 +' + (a + c) + (a ? ' (예전 손맛은 절반)' : '')] });
  if (sh.length) send(ws, { t: 'shb', shb: b });
}
const SHX_PRICE = 1e6, BAIT_SHOP = {};   /* 2026-12-02: 확률을 사는 미끼는 없앴어요 (index.html BAIT_SHOP와 같아요) */   // 🪱 물결 상점 미끼 (index.html BAIT_SHOP와 같아요)
const baitUsed = (o, nw, k) => Math.max(0, (((o && o.items) || {})[k] | 0) - (((nw && nw.items) || {})[k] | 0));   // 💎 반짝 3배 미끼 (2026-11-11): 상점 1개 100만 · 던질 때 1개 · 그 판에 낚은 물고기 반짝 확률 3배
/* ✨ 반짝 (2026-11-12): 입질 순간 서버가 반짝을 정하고, 반짝이면 무조건 어려운 줄다리기 · 끝까지 감아야 반짝으로 남아요 */
/* 💌 12-17 조돌맹 「리치맨이 가진 무한 물고기 · 합리적으로 처리하고 운영자 편지」: 아무것도 빼앗지 않아요 (압수 금지 · 이미 판 골드 · 강화도 그대로).
   반짝 값이 25배 → 2배로 바뀐 만큼 미안함을 탈것 뽑기권으로 · 우편함에 운영자 편지 · s.cmp 'c1217ult'로 한 번만 */
function ultNote(row, key) { const s = row && row.save; if (!s || row.name !== '리치맨' || !V) return; const cm = Array.isArray(s.cmp) ? s.cmp : (s.cmp = []); if (cm.includes('c1217ult')) return; cm.push('c1217ult');
  const b = s.shb && typeof s.shb === 'object' ? s.shb : {}, keep = Object.keys(b).some(k => (b[k] | 0) > 0 && (isUlt(+k) || isMyth(+k))), tk = keep ? 5 : 2;
  rideOf(s).tk += tk; s.rev = (s.rev | 0) + 1; queueSave(key, s);
  { const d = s.dex || {}; V.myth = V.myth || {}; for (let i = 0; i < ULT_G.length; i++) { const id = ULT_FIRST + i; if (!V.myth[id] && (((d[id] && d[id].n) | 0) > 0 || (b[id] | 0) > 0 || ((s.shiny || {})[id] | 0) > 0)) V.myth[id] = row.name; } }   /* 🌌 초월 기념비에 이름 */
  const note = keep ? '리치맨 님, 운영자 조돌맹이에요. 반짝 물고기에서 버그가 발견돼 고쳤어요. 신화 · 초월 반짝은 이제 보통 값의 2배예요. 가방의 반짝 무한 물고기는 그대로 리치맨 님 것이에요. 값이 바뀐 미안함을 담아 탈것 뽑기권 ' + tk + '장 보내요. 첫날부터 열심히 해 줘서 고마워요!'
    : '리치맨 님, 운영자 조돌맹이에요. 반짝 물고기에서 버그가 발견돼 고쳤어요. 이미 얻은 건 모두 그대로예요. 누구보다 먼저 마을 끝까지 달려가 줘서 고마워요. 작은 선물로 탈것 뽑기권 ' + tk + '장 보내요!';
  V.gifts = V.gifts && typeof V.gifts === 'object' ? V.gifts : {}; const box = V.gifts[row.name] = V.gifts[row.name] || []; box.push({ id: Date.now().toString(36) + 'ult', from: '운영자 조돌맹', g: 0, sc: '', n: 0, note, at: Date.now() }); vMark(); }
/* 💌 12-19 조돌맹 「강화 판매 배율 되돌려야 하나 · 알아서」: 되돌리지 않아요 (먼저 앞선 사람이 계속 더 빨리 멀어지는 구조라서). 대신 그동안 강화를 올린 사람에게 한 번 편지 + 탈것 뽑기권 (강화 5단계마다 1장) · 아무것도 빼앗지 않아요 */
function enhNote(row, key) { const s = row && row.save; if (!s || !V || ADMINS.has(key)) return; const lv = (s.enh && s.enh.lv) | 0; if (lv < 5) return; const cm = Array.isArray(s.cmp) ? s.cmp : (s.cmp = []); if (cm.includes('c1219enh')) return;
  cm.push('c1219enh'); const tk = Math.floor(lv / 5); rideOf(s).tk = (rideOf(s).tk | 0) + tk; s.rev = (s.rev | 0) + 1; queueSave(key, s);
  const note = row.name + ' 님, 운영자 조돌맹이에요. 이제 낚싯대 강화는 파는 값을 올리지 않고, 모습과 손맛만 바꿔요 (누구나 같은 값). 앞선 사람만 계속 멀어지지 않게, 늦게 온 이웃도 함께 걸을 수 있게 바꿨어요. 올려 둔 +' + lv + ' 강화는 그대로예요. 그동안 애쓴 마음에 고마워서 탈것 뽑기권 ' + tk + '장 보내요.';
  V.gifts = V.gifts && typeof V.gifts === 'object' ? V.gifts : {}; const box = V.gifts[row.name] = V.gifts[row.name] || []; box.push({ id: Date.now().toString(36) + 'enh', from: '운영자 조돌맹', g: 0, sc: '', n: 0, note, at: Date.now() }); vMark(); }
const SH_MY = 2;   /* 💰 12-17 신화 · 초월 반짝은 보통 파는 값 × 2 (index.html shSell과 같아요) */
const SH_X = +process.env.SH_X || 1;   // 시험용 배율 (평소 1)
const shinyP = (me, s, id, bx) => SH_X * ((isMyth(id) || isUlt(id)) ? 1 / 60 : SHINY_P(fishRar(id))) * (me && hsBoost(me, 'shiny') ? 3 : 1);   /* 12-19 반짝 물결(물빛 포인트)이면 ×3 · 예전엔 서버가 안 봤어요 */   /* 12-18: 강화 단계 반짝 보너스 없앰 */   /* 🎣 2026-12-03 조돌맹 「기능은 낚싯대 강화 하나」: 반짝 확률도 강화 단계로만 (왕 · 축복 · 챕터 · 미끼 · 축제 · 따라잡기 없음) */
function shinyAsk(ws, me, m) { const s = me.save, id = m.f | 0; if (!s || !validFish(id) || isGet(id)) return; const now = Date.now(); if (now - (me.shqT || 0) < 1200) return send(ws, { t: 'shq', f: id, sh: false }); me.shqT = now;
  /* 🛡️ 12-17 조돌맹 「하루 만에 무한의 무지개 용어 반짝」: 예전엔 아무 물고기 id나 보내면 반짝을 굴려 줘서 화면을 고치면 비싼 반짝을 마음대로 뽑을 수 있었어요.
     이제 서버가 방금 던질 때 정해 준 것만: 서버가 고른 물고기(spPick) · 신화/초월은 서버가 신화를 준 판 · 그 밖엔 서버가 준 등급 이하 · 던진 뒤 5분 안 · 한 번 던지면 한 번 */
  { const fresh = me.rtT && now - me.rtT < 300000, my = isMyth(id) || isUlt(id), pk = !!(me.spPick && me.spPick.includes(id));
    const ok = !me.admin ? fresh && (my ? !!me.rtMy : (pk || (fishRar(id) | 0) <= (me.rtLast | 0))) : true; me.rtT = 0; me.rtMy = 0;
    if (!ok) return send(ws, { t: 'shq', f: id, sh: false }); }
  const bx = m.bx && (((s.items || {}).b_shx) | 0) > 0, sh = Math.random() < shinyP(me, s, id, bx); me.shP = { f: id, t: now, sh }; send(ws, { t: 'shq', f: id, sh }); }
/* ✨ 반짝 챕터 완성 (2026-11-18 · 조돌맹): 반짝 도감 한 페이지를 다 모으면 · 마을 전체 소식 + 30분 반짝 축제 · 강화 상자(특) ×3 · 그 챕터 반짝 ×2 · 밤하늘에 내 별자리 · 최초 완성자 기록 */
const SHCH_TI = [[1, 't_shch1'], [3, 't_shch3'], [5, 't_shch5']];
function shchMsg(ws, me, m) { const s = me.save; if (!s || !V) return; const p = m.p | 0, ids = Array.isArray(m.ids) ? m.ids.map(x => x | 0) : []; if (p < 0 || p > 400 || ids.length < 5 || ids.length > 80) return;
  const sh = s.shiny || {}; if (!ids.every(id => (sh[id] | 0) > 0)) return; const C = objOf(s, 'shc'); if (C[p]) return; const now = Date.now();
  C[p] = now; const X = objOf(s, 'shcx'); for (const id of ids) X[id] = 1; const n = Object.keys(C).length, cos = giveCos(s, SHCH_TI.filter(t => n >= t[0]).map(t => t[1])); queueSave(me.key, s);
  enhPack(me.key, 'S', '✨ 반짝 챕터 완성 강화 상자', 3);
  V.shcf = V.shcf || {}; const first = !V.shcf[p]; if (first) V.shcf[p] = [me.name, now]; V.shcl = V.shcl || []; if (!V.shcl.some(e => e[0] === me.name)) V.shcl.push([me.name, now]); if (V.shcl.length > 40) V.shcl.shift();
  V.shf = { d: V.shf ? V.shf.d : 0, until: Math.max(now, V.shf && V.shf.until || 0) + 30 * 60e3, by: me.name }; vMark();
  const nm = String(m.t || '').replace(/[<>]/g, '').slice(0, 20);
  broadcast({ t: 'big', g: 4, text: '✨🌌 밤하늘에 새 별자리가 떴어요… 30분 동안 마을에 반짝 축제 ✨' });
  broadcast({ t: 'shf', until: V.shf.until, by: me.name }); broadcast({ t: 'shch', n: me.name, p, first: first ? 1 : 0, l: V.shcl, f: V.shcf });
  send(ws, { t: 'shch_ok', p, cos, shc: C, n }); }
function shinyOk(ws, me, m) { const p = me.shP, id = m.f | 0; me.shP = null; if (!p || !p.sh || p.f !== id || Date.now() - p.t > 120000) return; const s = me.save; if (!s) return; shinyGive(ws, me, s, [id]); queueSave(me.key, s); }
function shinyGive(ws, me, s, got) {
  const sh = s.shiny && typeof s.shiny === 'object' ? s.shiny : (s.shiny = {}), first = got.filter(id => !(sh[id] | 0)); for (const id of got) sh[id] = (sh[id] | 0) + 1;
  const b = objOf(s, 'shb'); for (const id of got) b[id] = (b[id] | 0) + 1;
  const tk = first.length ? stampGive(null, s, 'sh', first, 1, '') : 0;
  const kinds = Object.keys(sh).filter(k => sh[k] > 0).length, ti = SHINY_TI.filter(t => kinds >= t[0]).map(t => t[1]), cos = giveCos(s, ti);
  for (const id of got) { send(ws, { t: 'shiny', id, n: sh[id], kinds, cos, shb: b, tk: first.includes(id) ? stampTk(id, 'sh') : 0, enh: s.enh }); broadcast({ t: 'shiny_news', who: me.name, id }, ws); celeb(me); dayAdd(me.key, me.name, 49); }
  const r = rosterCache.get(me.key); if (r) { r.sh = kinds; rosterSoon(); }
}
function shinyRoll(ws, me, s, oldSd, shxN) {
  let bx = Math.max(0, shxN | 0); const ax = 1 - .95 * (me.arx || 0);
  const nsd = s.sdex || {}, sh = s.shiny && typeof s.shiny === 'object' ? s.shiny : (s.shiny = {}), got = [], first = [];
  for (const k in nsd) { const id = +k; if (isGet(id)) continue; let dn = Math.max(0, (nsd[k] | 0) - (oldSd[k] | 0)); const p = (isMyth(id) ? 1 / 60 : SHINY_P(fishRar(id))) * (((s.enh && s.enh.lv) | 0) >= 18 ? 2 : 1) * (((s.enh && s.enh.lv) | 0) >= 28 ? 1.5 : 1) * (me.shx && Date.now() < me.shx ? 3 : 1) * (hsBoost(me, 'shiny') ? 2 : 1) * (fireOn() ? 1.5 : 1); while (dn-- > 0) if (Math.random() < p * ax * (bx-- > 0 ? 3 : 1)) { if (!(sh[id] | 0)) first.push(id); sh[id] = (sh[id] | 0) + 1; got.push(id); } }
  if (!got.length) return;
  const b = objOf(s, 'shb'); for (const id of got) b[id] = (b[id] | 0) + 1;
  const tk = first.length ? stampGive(null, s, 'sh', first, 1, '') : 0;
  const kinds = Object.keys(sh).filter(k => sh[k] > 0).length, ti = SHINY_TI.filter(t => kinds >= t[0]).map(t => t[1]), cos = giveCos(s, ti);
  for (const id of got) { send(ws, { t: 'shiny', id, n: sh[id], kinds, cos, shb: b, tk: first.includes(id) ? stampTk(id, 'sh') : 0, enh: s.enh }); broadcast({ t: 'shiny_news', who: me.name, id }, ws); celeb(me); dayAdd(me.key, me.name, 49); }
  const r = rosterCache.get(me.key); if (r) { r.sh = kinds; rosterSoon(); }
}
/* ---------- 헤비 · 라이트 격차 줄이기 ----------
   1) 돌아온 친구 선물: 하루 이상 못 왔으면 못 온 날만큼(최대 3일) 골드 · 강화권 · '휴식 행운'을 모아 둬요. 마을에서 뒤처진 친구일수록 더 많이
   2) 선배 보너스: 손맛 도감이 두 배 이상 많은 친구가 옆(8칸)에 있을 때 후배가 새 물고기를 낚으면 선배에게 도토리 (하루 10개까지)
   3) 마을의 응원: 화면에서 손맛 도감이 마을 1등의 절반이 안 되면 행운 ↑ (index.html cheerLuck) */
const WB_GOLD = [3000, 8000, 20000, 50000, 120000, 200000], WB_DAYS = 3, WB_TK = 2, WB_REST = 25, MENTOR_DAY = 10;
const dayGap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
function villageTopSd() { let m = 0; for (const r of rosterCache.values()) m = Math.max(m, r.sd | 0); return m; }
async function welcomeBack(ws, p) {
  const s = p.save, d = kstDay(), last = s.lsd; s.lsd = d; queueSave(p.key, s);
  if (!last || last >= d) return;
  const away = Math.min(WB_DAYS, dayGap(last, d) - 1); if (away < 1) return;
  const top = villageTopSd(), mine = sdN(s), behind = top > 0 && mine < top * .5 ? 1.5 : 1;
  const zs = zonesOf(s), z = Math.max(...zs.filter(x => x <= 6), 1), g = Math.round(WB_GOLD[z - 1] * away * behind / 100) * 100, tk = Math.round(WB_TK * away * behind), rest = Math.round(WB_REST * away * behind);
  await changeBag(p.key, { g }, null); await giveTk(p.key, tk, null);
  send(ws, { t: 'welcome', away, g, tk, rest, behind: behind > 1 });
}
function mentorCheck(me, s, oldSd) {
  const nsd = s.sdex || {}; let fresh = 0; for (const k in nsd) if ((nsd[k] | 0) > 0 && !((oldSd[k] | 0) > 0)) fresh++; if (!fresh) return;
  const mine = sdN(s);
  for (const [ws2, o] of players) { if (o === me || !o.save || o.key === me.key) continue; if (Math.hypot((o.x | 0) - (me.x | 0), (o.y | 0) - (me.y | 0)) > 128) continue;
    if (sdN(o.save) < Math.max(10, mine * 2)) continue;
    lockDo(o.key, async () => { const sv = o.save, d = kstDay(), r = sv.mnt && sv.mnt.d === d ? sv.mnt : (sv.mnt = { d, n: 0 }); if (r.n >= MENTOR_DAY) return; const n = Math.min(fresh, MENTOR_DAY - r.n); r.n += n;
      await medAdd(o.key, n, '옆에 있던 ' + me.name + ' 님이 새 물고기를 낚았어요 (선배 보너스)', true); }).catch(() => { });
    const l = liveByKey(me.key); if (l) send(l[0], { t: 'news', text: '🤝 ' + o.name + ' 님 옆에서 새 물고기! 선배에게 도토리가 갔어요' });
  }
}
/* ---------- 직업 3.0: 누르는 기술 (index.html SK와 같아요). 쿨타임은 서버가 save.skc에 지켜요 ---------- */
const CERRS = [];
/* 🕵️ 2026-12-02 밤: 너무 운 좋은 낚시는 막지 않고 운영자 「화면 오류」 목록에 적어 둬요 (화면이 물고기를 정해서 · 재화가 골드 하나라 이게 제일 큰 구멍) */
function susCheck(me, old, neu, ms) { if (!old || !neu || me.admin) return; const od = old.dex || {}, nd = neu.dex || {}; let my = 0, lg = 0;
  for (const k in nd) { const dn = (nd[k] && nd[k].n | 0) - (od[k] ? od[k].n | 0 : 0); if (dn <= 0) continue; if (isMyth(+k) || isUlt(+k)) my += dn; else if ((fishRar(+k) | 0) >= 4) lg += dn; }
  const mins = Math.max(1, ms / 60000); if (my > 1 + mins / 20 || lg > 3 + mins / 3) { CERRS.push({ at: Date.now(), n: me.name, w: '의심', m: '저장 한 번에 신화 ' + my + ' · 전설 ' + lg + ' (' + Math.round(mins) + '분 사이)', s: '' }); while (CERRS.length > 60) CERRS.shift(); console.warn('의심 낚시', me.name, my, lg, Math.round(mins)); } }   // 🐞 화면 오류 (메모리에만)
function susNote(me, m) { CERRS.push({ at: Date.now(), n: me.name, w: '의심', m, s: '' }); while (CERRS.length > 60) CERRS.shift(); }
const SKILLS = {
  focus: { job: 'fish', node: 'focus', dur: () => 10, cd: s => 180 - 45 * jobRank(s, 'fish', 'focus2') },
  legend: { job: 'fish', node: 'cap', daily: true },
  boom: { job: 'sch', node: 'fc', dur: s => 30 + 5 * jobRank(s, 'sch', 'note'), cd: () => 240 },
  shx: { job: 'sch', node: 'cap', dur: () => 30, cd: () => 360 },
  cat: { job: 'cra', node: 'cat', dur: s => 30 + 10 * jobRank(s, 'cra', 'cat2'), daily: true },   // 2026-11-16 「장비 사냥」: 하루 한 번 30분(+10분/단계) 장비 · 주문서 드랍 2배
  auto: { job: 'tam', node: 'auto', dur: s => 10 + 5 * jobRank(s, 'tam', 'sit'), cd: () => 180 },
  gold: { job: 'mer', node: 'gold', dur: s => 10 + 5 * jobRank(s, 'mer', 'cons'), cd: () => 240 },
  fort: { job: 'pro', node: 'fort', cd: () => 60 }, hex: { job: 'pro', node: 'hex', daily: true }, fate: { job: 'pro', node: 'cap', daily: true },
  rage: { job: 'hun', node: 'rage', dur: s => 20 + 5 * jobRank(s, 'hun', 'rage2'), cd: () => 180 },
  vol: { job: 'hun', node: 'vol', cd: () => 2 } };   // 2026-11-16 🌧️ 꿈 화살비 (사냥터 전투 기술 · 효과는 화면에서)
/* 🔮 오늘의 운세 (index.html FORT와 같아요): 대길 · 길 · 중길 · 흉 · 대흉 · 2시간 */
const FORT_K = ['dg', 'g', 'mg', 'h', 'dh'], FORT_NM = { dg: '대길', g: '길', mg: '중길', h: '흉', dh: '대흉' }, FORT_MS = 2 * 3600e3;
function fortRoll(w) { let r = Math.random() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return FORT_K[i]; } return 'mg'; }
async function fortGive(key, k, by, bo) { const l = liveByKey(key); return withLock(key, async () => { const s = await loadSave(key); if (!s) return; s.fort = { k, until: Date.now() + FORT_MS, by, bo: bo || 0 }; queueSave(key, s); if (l) { l[1].save = s; send(l[0], { t: 'fort', fort: s.fort, by }); } }); }
/* 낚시꾼 패시브 '강화의 손맛': 직접 낚을 때 강화 별 (하루 10개) */
function starCatch(ws, s, oldSd) { const r = jobRank(s, 'fish', 'star'); if (!r) return; const nsd = s.sdex || {}; let dn = 0; for (const k in nsd) dn += Math.max(0, (nsd[k] | 0) - (oldSd[k] | 0)); if (!dn) return;
  const e = enhOf(s), d = kstDay(); if (!e.sfd || e.sfd.d !== d) e.sfd = { d, n: 0 }; let got = 0; while (dn-- > 0 && e.sfd.n < 10) if (Math.random() < .03 * r) { got++; e.sfd.n++; }
  if (!got || e.lv >= ENH.MAX) return; e.star = (e.star | 0) + got; while (e.lv < ENH.MAX && e.star >= ENH.S[e.lv]) { e.star -= ENH.S[e.lv]; e.lv++; } e.max = Math.max(e.max | 0, e.lv);
  send(ws, { t: 'enh', enh: e, note: ['🎣 강화의 손맛! 강화 별 +' + got + ' (오늘 ' + e.sfd.n + '/10)'] }); }
/* 오늘의 주인공 집계 (메모리만): 오늘 직접 낚은 마릿수 */
function dayStar(me, s, oldSd) { dayAdd(me.key, me.name, dayPts(me, s, oldSd)); const nsd = s.sdex || {}; let dn = 0; for (const k in nsd) dn += Math.max(0, (nsd[k] | 0) - (oldSd[k] | 0)); if (!dn) return; whAdd(s, dn); const d = kstDay(); if (!me.tday || me.tday.d !== d) me.tday = { d, n: 0 }; me.tday.n += dn; rosterSoon(); }
/* 신화: 조건이 겹칠 때만 나오는 낚시터의 주인. 잡으면 마을 뉴스 · 칭호 · 마을 최초 기록 */
/* 🌠 전설 너머 치장 줍기 (2026-11-11): 직접 낚을 때 · 사냥할 때 아주 아주 가끔 레전더리 이상 낚싯대 · 찌가 나와요 (안 가진 것만 · 마을 전체 알림) */
const LUX_DROP = [   // [id, 등급, 이름, 값]
  ['r_aurora', 3, '오로라 낚싯대', 25e6], ['r_dragon', 3, '용염 낚싯대', 30e6], ['r_whale', 3, '고래 숨결 낚싯대', 40e6], ['r_gold2', 3, '순금 용왕 낚싯대', 50e6], ['rx_tide', 3, '해일 낚싯대', 60e6], ['rx_firework', 3, '불꽃놀이 낚싯대', 70e6],
  ['b_dragon', 3, '용의 알 찌', 25e6], ['b_angel', 3, '천사 찌', 28e6], ['b_sun', 3, '태양 찌', 30e6], ['b_galaxy', 3, '은하수 찌', 35e6], ['b_crown', 3, '왕관 찌', 40e6], ['b_rainbowp', 3, '무지개 진주 찌', 45e6], ['bx_flame', 3, '불꽃 연꽃 찌', 40e6], ['bx_frost', 3, '얼음 결정 찌', 40e6], ['bx_wind', 3, '바람개비 찌', 40e6],
  ['r_phoenix', 4, '불사조 낚싯대', 80e6], ['r_cosmos', 4, '우주의 낚싯대', 120e6], ['rx_volcano', 4, '화산 낚싯대', 150e6], ['rx_typhoon', 4, '태풍 낚싯대', 150e6], ['rx_glacier', 4, '빙하 낚싯대', 150e6], ['r_starlight', 4, '별똥별 낚싯대', 200e6],
  ['b_hourglass', 4, '시간의 모래시계 찌', 100e6], ['b_starheart', 4, '별의 심장 찌', 150e6], ['bx_moonbun', 4, '달토끼 찌', 100e6],
  ['rx_moon', 5, '월광 낚싯대', 300e6], ['rx_kraken', 5, '심해 크라켄 낚싯대', 300e6], ['bx_galaxy2', 5, '은하수 고래 찌', 250e6],
  ['rx_blackhole', 6, '블랙홀 낚싯대', 700e6], ['rx_rbdragon', 6, '무지개 용 낚싯대', 700e6],
  ['rx_genesis', 7, '창세의 낚싯대', 1500e6], ['bx_egg', 7, '창세의 알 찌', 1000e6]];
const LUX_TN = ['', '', '', '레전더리', '미스틱', '태초', '무한', '창세'], LUX_TW = { 3: 50, 4: 30, 5: 12, 6: 6, 7: 2 };
const LUX_P_FISH = +process.env.LUX_P_FISH || 1 / 25000, LUX_P_HUNT = +process.env.LUX_P_HUNT || 1 / 80000;
function luxRoll(ws, me, s, n, where) {   // n번 굴려서 하나라도 나오면 줘요 (한 번에 하나)
  n = Math.min(300, n | 0); let hit = false; for (let i = 0; i < n && !hit; i++) if (Math.random() < (where === 'hunt' ? LUX_P_HUNT : LUX_P_FISH)) hit = true; if (!hit) return null;
  const own = (s.cos && s.cos.own) || [], pool = LUX_DROP.filter(d => !own.includes(d[0])); if (!pool.length) return null;
  let r = Math.random() * pool.reduce((a, d) => a + LUX_TW[d[1]], 0), pick = pool[0]; for (const d of pool) { r -= LUX_TW[d[1]]; if (r < 0) { pick = d; break; } }
  giveCos(s, [pick[0]]); send(ws, { t: 'cos_got', ids: [pick[0]] });
  broadcast({ t: 'big', g: pick[1] + 2, text: (pick[1] >= 5 ? '🌌🌠 ' : '🌠 ') + me.name + ' 님이 ' + (where === 'hunt' ? '사냥하다가' : '낚시하다가') + ' 【' + LUX_TN[pick[1]] + '】 「' + pick[2] + '」를 주웠어요!! (상점가 ' + fmtN(pick[3]) + ' 골드)' });
  return pick[0];
}
function luxFish(ws, me, s, oldSd, boost) { const nsd = s.sdex || {}; let n = 0; for (const k in nsd) n += Math.max(0, (nsd[k] | 0) - (oldSd[k] | 0)); n = Math.round(n * (1 - (me.arx || 0))); if (!n) return; const b = Math.min(n, boost | 0); if (b) luxRoll(ws, me, s, b * 5, 'fish'); if (n - b) luxRoll(ws, me, s, n - b, 'fish'); }
function mythCheck(me, s, oldSd) {
  const nsd = s.sdex || {};
  for (let i = 0; i < MYTH_Z.length; i++) { const id = MYTH_FIRST + i; if ((nsd[id] | 0) > (oldSd[id] | 0)) {
    const first = V && !(V.myth && V.myth[id]); if (V && first) { V.myth = V.myth || {}; V.myth[id] = me.name; vMark(); }
    giveCos(s, ['t_myth']); broadcast({ t: 'myth_news', who: me.name, id, first, g: 5, price: MYTH_PRICE[i] }); celeb(me);
  } }
  for (let i = 0; i < ULT_G.length; i++) { const id = ULT_FIRST + i; if ((nsd[id] | 0) > (oldSd[id] | 0)) {
    const first = V && !(V.myth && V.myth[id]); if (V && first) { V.myth = V.myth || {}; V.myth[id] = me.name; vMark(); }
    giveCos(s, ['t_myth']); broadcast({ t: 'myth_news', who: me.name, id, first, g: ULT_G[i], price: ULT_PRICE[i] }); celeb(me);
  } }
}
/* 마을 기록: 물고기마다 마을에서 가장 큰 기록 (도감 최대 크기) */
async function recList() {
  const out = {};
  for (const key of rosterCache.keys()) { const sv = await loadSave(key); if (!sv || !sv.dex) continue; const nm = (rosterCache.get(key) || {}).name || key;
    for (const k in sv.dex) { const b = sv.dex[k] && sv.dex[k].best | 0; if (b > 0 && validFish(+k) && (!out[k] || b > out[k][0])) out[k] = [b, nm]; } }
  return out;
}
/* 마을 신기록: 물고기마다 마을 1등 크기 (V.rec = { id: [cm, 이름] }). 직접 낚아서 남의 기록을 깨면 마을 전체에 소식 */
let recReady = null;
/* 📏 12-25 마을 크기 기록 상한: 평균 길이(fish_len.json · tests/tables.py)의 SZ_CAP배 넘는 크기는 기록에 안 올려요 (화면의 가장 큰 경우: 거대 ×2.6 · 완벽한 손맛 ×1.1 · ★2 ×1.08 · 집중 ×1.2 ≈ 3.7) */
const FLEN = (() => { try { return JSON.parse(require('fs').readFileSync(path.join(__dirname, 'fish_len.json'), 'utf8')); } catch (e) { return {}; } })(), SZ_CAP = 3.8;
function recInit() { if (!recReady) recReady = recList().then(r => { if (!V) return; V.rec = V.rec || {}; for (const k in r) if (!V.rec[k] || r[k][0] > V.rec[k][0]) V.rec[k] = r[k]; vMark(); }).catch(() => { recReady = null; }); return recReady; }
function recCheck(ws, me, oldDex, s, oldSd) {
  const nd = s.dex || {}, nsd = s.sdex || {}, cand = [];
  for (const k in nd) { const id = +k, nb = nd[k] && nd[k].best | 0, ob = oldDex[k] ? oldDex[k].best | 0 : 0, L = FLEN[id] || 0; if (L && nb > L * SZ_CAP) { console.warn('크기 기록 너무 커요', me.name, id, nb, L); continue; } if (nb > ob && nb < 20000 && validFish(id) && (nsd[k] | 0) > (oldSd[k] | 0)) cand.push([id, nb]); }
  if (!cand.length) return;
  recInit().then(() => { if (!V) return; V.rec = V.rec || {};
    for (const [id, len] of cand) { const cur = V.rec[id]; if (cur && len <= cur[0]) continue; V.rec[id] = [len, me.name]; vMark();
      if (cur && cur[1] !== me.name) { send(ws, { t: 'vrec', id, len, prev: cur }); broadcast({ t: 'vrec_news', who: me.name, id, len, prev: cur }, ws); } } });
}
/* 수족관: 내가 만난 물고기 8마리까지 넣어 두고 친구가 구경 · 하루 한 번 좋아요 */
const AQ_MAX = 8;
function aqClean(s, slots) {
  const dex = s.dex || {}, sh = s.shiny || {}, out = [];
  for (const x of Array.isArray(slots) ? slots.slice(0, aqMax(s)) : []) { const id = x && x.id; if (!validFish(id) || !(dex[id] && dex[id].n > 0)) continue; out.push({ id, sh: !!(x.sh && sh[id] > 0 && ((s.shb || {})[id] | 0) > 0), len: Math.max(1, Math.min(dex[id].best | 0 || 1, x.len | 0 || dex[id].best | 0)) }); }
  return out;
}
/* ---------- 골드 쓰는 곳 2.0 (2026-11-04): 수족관 확장 · 치장 별 · 주간 한정 · 안개 섬 고급 치장 (index.html과 같은 숫자) ---------- */
const AQX_N = [8, 12, 16, 24], AQX_G = [1e6, 5e6, 2e7];
const AQ_DECO = { coral: 3e5, shellbed: 2e5, weed2: 2.5e5, chest: 5e5, castle: 8e5, bubbler: 4e5, sand_pink: 3e5, sand_night: 6e5, light_sun: 1e6, light_moon: 1.5e6 };
const aqMax = s => AQX_N[Math.min(3, s.aqx | 0)];
/* 치장 별 ★1~5: 입은 것이 반짝반짝 (모두에게 보여요). ★5는 반짝 물고기 1마리도 같이 */
const CUP_BASE = { o: 1e5, hat: 6e4, bk: 1.5e5, fa: 4e4, bob: 4e4 }, CUP_MUL = [1, 3, 8, 20, 50];
const cosSlot = id => { lookFlat(); for (const k of ['o', 'hat', 'bk', 'fa', 'bob']) if (LOOK_IDS[k].includes(id)) return k; return ''; };
const cupCost = (id, cur) => { const k = cosSlot(id); return k && cur < 5 ? Math.round(CUP_BASE[k] * CUP_MUL[cur] * (id.startsWith('pv_') ? 2 : 1)) : 0; };
/* 한정 치장: 이미 있는 옷의 특별한 색 (주간 상점 · 안개 섬) */
const PV_WEEK = [['o', 'pondrobe', 'gold'], ['o', 'starcloak', 'ember'], ['o', 'suit', 'gold'], ['o', 'pd_snow', 'crystal'], ['o', 'knight', 'gold'], ['o', 'idol', 'rainbow'], ['o', 'hanbok_p', 'pearl'], ['o', 'witchrobe', 'night'], ['o', 'sailor', 'pearl'],
  ['hat', 'crown', 'rainbow'], ['hat', 'tiara', 'crystal'], ['hat', 'mooncrown', 'ember'], ['hat', 'captain', 'gold'], ['hat', 'witchhat', 'night'], ['hat', 'halo', 'rainbow'],
  ['bk', 'angelwings', 'gold'], ['bk', 'fairywings', 'rainbow'], ['bk', 'dracape', 'ember'], ['bk', 'kingcape', 'night'], ['bk', 'butterfly', 'crystal']];
const PV_ISLE = [['o','fogcoat','fog',2e6,40],['o','deepsea','coral',2e6,40],['o','lifejacket','coral',2e6,40],['hat','pirate','fog',1.5e6,30],['hat','whalehat','coral',1.5e6,30],['bk','xcape_n','fog',3e6,60],
 ['o','sailor','seafoam',3e6,40],['o','pd_sea','abyss',6e6,60],['o','starcloak','fog',6e6,60],['o','idol','seafoam',5e6,50],['o','hanbok_b','abyss',5e6,50],['o','knight','abyss',8e6,80],['o','o_navy','lighthouse',8e6,80],['o','o_mermaid','abyss',9e6,90],
 ['hat','captain','lighthouse',3e6,30],['hat','jelly','abyss',3e6,30],['hat','halo','seafoam',4e6,40],['hat','crown','fog',5e6,50],['hat','mooncrown','abyss',5e6,50],['hat','h_coral','lighthouse',6e6,60],
 ['bk','dracape','lighthouse',8e6,80],['bk','butterfly','abyss',9e6,90],['bk','kingcape','abyss',10e6,100],['bk','fairywings','seafoam',10e6,100],['bk','angelwings','fog',12e6,120],['bk','k_shell','abyss',12e6,120]];   // index.html PV_ISLE와 같아요
/* 섬 전용 신상 (index.html ISLE_ITEMS와 같아요): [id, 골드, 안개 조각] */
const BRAG = {"rx_tide": ["👑", "레전더리", "해일 낚싯대"], "rx_firework": ["👑", "레전더리", "불꽃놀이 낚싯대"], "rx_volcano": ["🌌", "미스틱", "화산 낚싯대"], "rx_typhoon": ["🌌", "미스틱", "태풍 낚싯대"], "rx_glacier": ["🌌", "미스틱", "빙하 낚싯대"], "rx_moon": ["🌕", "태초", "월광 낚싯대"], "rx_kraken": ["🐙", "태초", "심해 크라켄 낚싯대"], "rx_blackhole": ["🕳️", "무한", "블랙홀 낚싯대"], "rx_rbdragon": ["🐉", "무한", "무지개 용 낚싯대"], "rx_genesis": ["✦", "창세", "창세의 낚싯대"], "bx_flame": ["👑", "레전더리", "불꽃 연꽃 찌"], "bx_frost": ["👑", "레전더리", "얼음 결정 찌"], "bx_wind": ["👑", "레전더리", "바람개비 찌"], "bx_moonbun": ["🌌", "미스틱", "달토끼 찌"], "bx_galaxy2": ["🌕", "태초", "은하수 고래 찌"], "bx_egg": ["✦", "창세", "창세의 알 찌"], "r_choco": ["💎", "유니크", "초코 분수 낚싯대"], "r_jelly": ["💎", "유니크", "말랑 젤리 낚싯대"], "r_snowflake": ["💎", "유니크", "눈꽃 요정 낚싯대"], "r_whale": ["👑", "레전더리", "고래 숨결 낚싯대"], "r_phoenix": ["🌌", "미스틱", "불사조 낚싯대"], "r_starlight": ["🌌", "미스틱", "별똥별 낚싯대"], "b_music": ["💎", "유니크", "음표 찌"], "b_planet": ["💎", "유니크", "토성 찌"], "b_lotus": ["💎", "유니크", "연꽃 등불 찌"], "b_snowglobe": ["💎", "유니크", "스노우볼 찌"], "b_whale": ["💎", "유니크", "아기 고래 찌"], "b_phoenix": ["💎", "유니크", "불사조 깃털 찌"], "b_gem": ["💎", "유니크", "루비 하트 찌"], "b_clock": ["💎", "유니크", "시계탑 찌"], "b_dragon": ["🌟", "레전더리", "용의 알 찌"], "b_angel": ["🌟", "레전더리", "천사 찌"], "b_sun": ["🌟", "레전더리", "태양 찌"], "b_galaxy": ["🌟", "레전더리", "은하수 찌"], "b_crown": ["🌟", "레전더리", "왕관 찌"], "b_rainbowp": ["🌟", "레전더리", "무지개 진주 찌"], "b_hourglass": ["🔮", "미스틱", "시간의 모래시계 찌"], "b_starheart": ["🔮", "미스틱", "별의 심장 찌"], "b_maple2": ["💎", "유니크", "단풍 등불 찌"], "b_gift": ["💎", "유니크", "선물상자 찌"], "b_lucky": ["💎", "유니크", "복주머니 찌"], "r_ice": ["💎", "유니크", "빙결 낚싯대"], "r_trident": ["💎", "유니크", "포세이돈 삼지창"], "r_thunder": ["💎", "유니크", "번개 낚싯대"], "r_saber": ["💎", "유니크", "광선 낚싯대"], "r_aurora": ["🌟", "레전더리", "오로라 낚싯대"], "r_dragon": ["🌟", "레전더리", "용염 낚싯대"], "r_gold2": ["🌟", "레전더리", "순금 용왕 낚싯대"], "r_cosmos": ["🔮", "미스틱", "우주의 낚싯대"], "h_coral": ["💎", "유니크", "산호 왕관"], "o_mermaid": ["💎", "유니크", "인어 공주 드레스"], "k_shell": ["💎", "유니크", "진주 조개 날개"], "h_dragon": ["🌟", "레전더리", "용의 뿔"], "o_dragon": ["🌟", "레전더리", "용비늘 갑옷"], "k_dragon": ["🌟", "레전더리", "용의 날개"], "h_angel": ["🌟", "레전더리", "천상의 화관"], "o_angel": ["🌟", "레전더리", "천상의 드레스"], "k_seraph": ["🌟", "레전더리", "세라핌 여섯 날개"], "h_dark": ["🌟", "레전더리", "흑기사 뿔 투구"], "o_dark": ["🌟", "레전더리", "흑기사 갑옷"], "k_dark": ["🌟", "레전더리", "타락천사 날개"], "h_tricorn": ["💎", "유니크", "대항해 삼각모"], "o_navy": ["💎", "유니크", "대항해 선장 코트"], "k_navy": ["💎", "유니크", "대항해 망토"], "h_royal": ["💎", "유니크", "궁중 금관"], "o_royal": ["💎", "유니크", "궁중 용포"], "k_royal": ["💎", "유니크", "금실 비단 망토"], "i_lantern": ["💎", "유니크", "등불 배낭"], "i_seahelm": ["🌟", "레전더리", "해룡 투구"], "i_seadragon": ["🌟", "레전더리", "해룡 비늘 로브"], "i_seawing": ["🌟", "레전더리", "해룡 지느러미 날개"], "i_clambob": ["💎", "유니크", "진주 조개 찌"], "i_lanternfish": ["💎", "유니크", "초롱아귀 찌"], "i_dragonbob": ["🌟", "레전더리", "해룡 비늘 찌"], "i_rodcoral": ["💎", "유니크", "산호 왕국 낚싯대"], "i_rodfog": ["🌟", "레전더리", "안개왕의 지팡이"]};   // 유니크 이상 (index.html tier)
const ISLE_ITEMS = [['i_keepcap',3e6,30],['i_keeper',5e6,50],['i_lantern',6e6,60],['i_seahelm',1e7,100],['i_seadragon',1.5e7,150],['i_seawing',2e7,200],['i_fogbob',3e6,30],['i_clambob',5e6,50],['i_lanternfish',8e6,80],['i_dragonbob',1.2e7,120],['i_rodcoral',6e6,60],['i_rodfog',1.8e7,160]];
const pvId = x => 'pv_' + x[2] + '_' + x[1];
const PV_PRICE = { o: 5e6, hat: 3e6, bk: 8e6 }, PV_ISLE_PRICE = { o: [2e6, 40], hat: [1.5e6, 30], bk: [3e6, 60] };
for (const x of PV_WEEK.concat(PV_ISLE)) LOOK_IDS[x[0]].push(pvId(x));
function pvWeek() { const n = wkNum(), pool = PV_WEEK.slice(), out = []; let seed = n * 7919 + 13; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const backs = pool.filter(x => x[0] === 'bk'); out.push(backs[Math.floor(rnd() * backs.length)]);
  while (out.length < 4) { const x = pool[Math.floor(rnd() * pool.length)]; if (!out.includes(x)) out.push(x); }
  return out.map(x => ({ id: pvId(x), g: PV_PRICE[x[0]] })); }
const pvIsle = () => ISLE_ITEMS.map(x => ({ id: x[0], g: x[1], sh: 0 })).concat(PV_ISLE.map(x => ({ id: pvId(x), g: x[3], sh: 0 })));   /* 안개 조각 없앰 */
const wkLeftMs = () => { const n = wkNum(); return (n + 1) * 7 * 864e5 - Date.parse(new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)) + 0; };
function spendMsg(ws, me, m) {
  const err = text => send(ws, { t: 'ev_err', text });
  if (m.t === 'pv_list') return send(ws, { t: 'pv', week: pvWeek(), isle: pvIsle(), wk: wkNum() });
  withLock(me.key, async () => {
    const s = me.save; if (!s) return;
    if (m.t === 'aq_buy') {
      if (m.k === 'slot') { const lv = s.aqx | 0; if (lv >= 3) return err('수조가 이미 가장 커요'); const g = AQX_G[lv]; if (!hasKey(s, 'g', g)) return err('골드가 모자라요');
        await changeBag(me.key, { g: -g }, null); s.aqx = lv + 1; }
      else { const id = String(m.id || ''), g = AQ_DECO[id]; if (!g) return; const d = Array.isArray(s.aqd) ? s.aqd : (s.aqd = []); if (d.includes(id)) return err('이미 있어요'); if (!hasKey(s, 'g', g)) return err('골드가 모자라요');
        await changeBag(me.key, { g: -g }, null); d.push(id); const on = objOf(s, 'aqon'); if (id.startsWith('sand_')) on.sand = id; if (id.startsWith('light_')) on.light = id; }
      queueSave(me.key, s); return send(ws, Object.assign(aqPub(s, me.name, true), { note: '🐠 수족관이 좋아졌어요!' }));
    }
    if (m.t === 'aq_on') { const on = objOf(s, 'aqon'), id = String(m.id || ''), d = s.aqd || []; const k = m.k === 'light' ? 'light' : 'sand'; on[k] = id && d.includes(id) && id.startsWith(k + '_') ? id : ''; queueSave(me.key, s); return send(ws, aqPub(s, me.name, true)); }
    if (m.t === 'cos_up') {
      const id = String(m.id || ''), own = (s.cos && s.cos.own) || [], k = cosSlot(id); if (!k || !own.includes(id)) return err('가지고 있는 치장만 올릴 수 있어요');
      const cup = objOf(s, 'cup'), cur = cup[id] | 0; if (cur >= 5) return err('이미 ★5예요'); const g = cupCost(id, cur); if (!hasKey(s, 'g', g)) return err('골드가 모자라요');
      let shUse = 0; if (cur === 4) { const b = objOf(s, 'shb'); const ids = Object.keys(b).filter(x => (b[x] | 0) > 0).sort((a, c) => fishPrice(+a) - fishPrice(+c)); if (!ids.length) return err('★5에는 반짝 물고기 1마리가 필요해요 (가방 반짝 칸)'); shUse = +ids[0]; b[shUse]--; }
      await changeBag(me.key, { g: -g }, null); cup[id] = cur + 1; queueSave(me.key, s);
      me.look = cleanLook(me.look, s, me.color); broadcast({ t: 'look', id: me.id, look: me.look }, ws);
      if (cur + 1 >= 5) broadcast({ t: 'news', text: '✨ ' + me.name + ' 님이 치장을 ★5까지 올렸어요!' }, ws);
      return send(ws, { t: 'cup', cup, id, shb: s.shb, used: shUse });
    }
    if (m.t === 'pv_buy') {
      const id = String(m.id || ''), own = (s.cos && s.cos.own) || []; if (own.includes(id)) return err('이미 가지고 있어요');
      const w = pvWeek().find(x => x.id === id), i = pvIsle().find(x => x.id === id), it = w || i; if (!it) return err('이번 주에는 없는 물건이에요');
      if (i && (me.y | 0) < 60 * 16) return err('🏝️ 안개 섬의 섬 상점에서만 살 수 있어요');
      if (!hasKey(s, 'g', it.g)) return err('골드가 모자라요'); if (it.sh && !hasKey(s, 'i:shard', it.sh)) return err('안개 조각이 모자라요 (' + it.sh + '개)');
      const d = { g: -it.g }; if (it.sh) d['i:shard'] = -it.sh; await changeBag(me.key, d, null); const got = giveCos(s, [id]); queueSave(me.key, s);
      send(ws, { t: 'cos_got', ids: got }); broadcast({ t: 'news', text: (w ? '✨ ' : '🏝️ ') + me.name + ' 님이 한정 치장을 샀어요!' }, ws); return;
    }
  }).catch(e => console.error('spend', e.message));
}

/* ---------- 내 집 (2026-11-04): 방 넓히기 · 벽지 · 바닥 · 가구 놓기 · 친구 집 놀러 가기 (index.html HOME과 같은 숫자) ---------- */
const HOME_ROOM = [[6, 5], [8, 6], [10, 7], [12, 8]], HOME_ROOM_G = [0, 1e6, 5e6, 2e7];
const HOME_WALL = { w_cream: 0, w_mint: 3e4, w_pink: 3e4, w_sky: 5e4, w_stripe: 1e5, w_star: 3e5, w_wood: 2e5, w_night: 8e5, w_gold: 3e6 };
const HOME_FLOOR = { f_wood: 0, f_tile: 4e4, f_check: 8e4, f_grass: 1.5e5, f_marble: 6e5, f_carpet: 3e5, f_cloud: 1.5e6, f_gold: 4e6 };
const HOME_FUR = { alof_lamp: [5e5, 1, 1], alof_sofa: [5e6, 2, 1], chair: [2e4, 1, 1], table: [5e4, 2, 1], bed: [1.5e5, 2, 2], sofa: [2e5, 2, 1], lamp: [4e4, 1, 1], plant: [3e4, 1, 1], bigplant: [1.2e5, 1, 1], rug: [8e4, 2, 2], shelf: [1.5e5, 2, 1], wardrobe: [2.5e5, 1, 1],
  tv: [4e5, 2, 1], tank: [6e5, 2, 1], fireplace: [1e6, 2, 1], piano: [2e6, 2, 1], clock: [1.5e5, 1, 1], bear: [1e5, 1, 1], cake: [6e4, 1, 1], trophy: [8e5, 1, 1], arcade: [1.2e6, 1, 1], starlamp: [5e5, 1, 1],
  goldfish: [3e6, 1, 1], fountain: [8e6, 2, 2], cherry: [5e6, 2, 2], throne: [1e7, 1, 1],
  chandelier: [2e7, 2, 1], canopy: [4e7, 2, 2], harp: [3e7, 1, 1], bigaq: [6e7, 2, 2], armor: [3e7, 1, 1], swordrack: [5e7, 2, 1], globe: [8e7, 1, 1], castle: [1e8, 2, 2] };
const homeOf = s => { const h = s.home && typeof s.home === 'object' ? s.home : (s.home = {}); h.lv = Math.max(0, Math.min(3, h.lv | 0)); if (!HOME_WALL.hasOwnProperty(h.wall)) h.wall = 'w_cream'; if (!HOME_FLOOR.hasOwnProperty(h.floor)) h.floor = 'f_wood';
  h.own = h.own && typeof h.own === 'object' ? h.own : {}; h.walls = Array.isArray(h.walls) ? h.walls : ['w_cream']; h.floors = Array.isArray(h.floors) ? h.floors : ['f_wood']; h.items = Array.isArray(h.items) ? h.items : []; return h; };
function homeClean(h, items) {   // 방 안 · 가진 수만큼 · 겹치지 않게
  const [W, H] = HOME_ROOM[h.lv], used = {}, cnt = {}, out = [];
  for (const it of Array.isArray(items) ? items.slice(0, 60) : []) { if (!Array.isArray(it)) continue; const [id, x, y] = [String(it[0]), it[1] | 0, it[2] | 0], F = HOME_FUR[id]; if (!F) continue;
    if ((cnt[id] | 0) >= (h.own[id] | 0) || x < 0 || y < 0 || x + F[1] > W || y + F[2] > H) continue; let ok = true;
    if (id !== 'rug') for (let dx = 0; dx < F[1]; dx++) for (let dy = 0; dy < F[2]; dy++) if (used[(x + dx) + ',' + (y + dy)]) ok = false;
    if (!ok) continue; if (id !== 'rug') for (let dx = 0; dx < F[1]; dx++) for (let dy = 0; dy < F[2]; dy++) used[(x + dx) + ',' + (y + dy)] = 1; cnt[id] = (cnt[id] | 0) + 1; out.push([id, x, y]); }
  return out;
}
const homeScore = h => { let v = HOME_ROOM_G[h.lv] / 1e4 + (HOME_WALL[h.wall] + HOME_FLOOR[h.floor]) / 1e4; for (const it of h.items) v += (HOME_FUR[it[0]] || [0])[0] / 1e4; return Math.round(v); };
const homePub = (s, name, mine, liked, look) => { const h = homeOf(s); return { t: 'home', name, mine, liked: !!liked, lv: h.lv, wall: h.wall, floor: h.floor, items: h.items, likes: s.hml | 0, look: look || null, own: mine ? h.own : null, walls: mine ? h.walls : null, floors: mine ? h.floors : null, score: homeScore(h) }; };
function homeMsg(ws, me, m) {
  const err = text => send(ws, { t: 'ev_err', text });
  if (m.t === 'home_get') return (async () => { const key = String(m.name || me.name).toLowerCase(), sv = key === me.key ? me.save : await loadSave(key); if (!sv) return err('그런 집이 없어요');
    const g = me.save && me.save.hmlg && me.save.hmlg.d === kstDay() ? me.save.hmlg.k : [];
    send(ws, homePub(sv, (rosterCache.get(key) || {}).name || m.name || me.name, key === me.key, g.includes(key), cleanLook(sv.cos && sv.cos.look, sv, colorOf(key)))); })().catch(() => { });
  if (m.t === 'home_list') return (async () => { const list = []; for (const [key, r] of rosterCache) { const sv = await loadSave(key); if (sv && sv.home && (sv.home.items || []).length) list.push({ name: r.name, likes: sv.hml | 0, score: homeScore(homeOf(sv)) }); } list.sort((a, b) => b.likes - a.likes || b.score - a.score); send(ws, { t: 'home_list', list: list.slice(0, 30) }); })().catch(() => { });
  if (m.t === 'home_like') { const key = String(m.name || '').toLowerCase(); if (key === me.key || !rosterCache.has(key)) return;
    return withLocks([me.key, key], async () => { const s = me.save, t = await loadSave(key); if (!s || !t) return; const g = s.hmlg && s.hmlg.d === kstDay() ? s.hmlg : (s.hmlg = { d: kstDay(), k: [] });
      if (g.k.includes(key)) return err('오늘은 이미 좋아요를 눌렀어요'); g.k.push(key); t.hml = (t.hml | 0) + 1; queueSave(me.key, s); queueSave(key, t);
      send(ws, homePub(t, (rosterCache.get(key) || {}).name, false, true, cleanLook(t.cos && t.cos.look, t, colorOf(key))));
      const l = liveByKey(key); if (l) send(l[0], { t: 'news', text: '🏠 ' + me.name + ' 님이 우리 집에 좋아요를 눌렀어요 (♥ ' + t.hml + ')' }); }).catch(() => { }); }
  withLock(me.key, async () => {
    const s = me.save; if (!s) return; const h = homeOf(s), done = () => { queueSave(me.key, s); send(ws, homePub(s, me.name, true, false, me.look)); };
    if (m.t === 'home_buy') {
      let g = 0; const id = String(m.id || '');
      if (m.k === 'room') { if (h.lv >= 3) return err('가장 넓은 집이에요'); g = HOME_ROOM_G[h.lv + 1]; }
      else if (m.k === 'wall') { if (!HOME_WALL.hasOwnProperty(id) || h.walls.includes(id)) return; g = HOME_WALL[id]; }
      else if (m.k === 'floor') { if (!HOME_FLOOR.hasOwnProperty(id) || h.floors.includes(id)) return; g = HOME_FLOOR[id]; }
      else if (m.k === 'fur') { if (!HOME_FUR[id]) return; if (/^alof/.test(id)) return err('ALOF 가구 공장에서만 팔아요'); if ((h.own[id] | 0) >= 9) return err('9개까지 가질 수 있어요'); g = HOME_FUR[id][0]; }
      else return;
      if (!hasKey(s, 'g', g)) return err('골드가 모자라요'); if (g) await changeBag(me.key, { g: -g }, null);
      if (m.k === 'room') { h.lv++; broadcast({ t: 'news', text: '🏠 ' + me.name + ' 님의 집이 넓어졌어요!' }, ws); }
      else if (m.k === 'wall') { h.walls.push(id); h.wall = id; } else if (m.k === 'floor') { h.floors.push(id); h.floor = id; } else h.own[id] = (h.own[id] | 0) + 1;
      return done();
    }
    if (m.t === 'home_set') { if (m.wall && h.walls.includes(m.wall)) h.wall = m.wall; if (m.floor && h.floors.includes(m.floor)) h.floor = m.floor; if (m.items) h.items = homeClean(h, m.items); return done(); }
  }).catch(e => console.error('home', e.message));
}

/* ---------- 🏝️ 내 섬 (2026-11-11): 섬 사기 · 넓히기 · 나무/꽃/집/길 놓기 · 놀러 가기 · 좋아요 · 방명록 (index.html ISL_*와 같은 숫자) ---------- */
const ISL_SZ = [[0, 0], [14, 10], [18, 12], [22, 14]], ISL_G = [0, 3e8, 3e8, 4e8];
const ISL_OBJ = {   // [가격, 가로, 세로, 층(0 땅 · 1 물건)]
  st: [1e4, 1, 1, 0], wd: [2e4, 1, 1, 0], br: [3e4, 1, 1, 0], sd: [1e4, 1, 1, 0], so: [2e4, 1, 1, 0], cl: [2e4, 1, 1, 0], pd: [1e5, 1, 1, 0], sk: [5e5, 1, 1, 0],
  oak: [5e5, 1, 1, 1], pine: [5e5, 1, 1, 1], palm: [8e5, 1, 1, 1], apple: [1.5e6, 1, 1, 1], maple: [2e6, 1, 1, 1], cherry: [5e6, 2, 2, 1], bush: [2e5, 1, 1, 1], rock: [1e5, 1, 1, 1], mush: [5e4, 1, 1, 1], lily: [5e4, 1, 1, 1],
  tulr: [5e4, 1, 1, 1], tuly: [5e4, 1, 1, 1], tulp: [5e4, 1, 1, 1], daisy: [5e4, 1, 1, 1], sunf: [1e5, 1, 1, 1], lav: [1e5, 1, 1, 1], rose: [3e5, 1, 1, 1], glow: [1e6, 1, 1, 1],
  tent: [5e6, 2, 2, 1], cottage: [2e7, 3, 3, 1], greenh: [4e7, 3, 2, 1], rhouse: [5e7, 3, 3, 1], windm: [6e7, 2, 2, 1], light: [8e7, 2, 2, 1], castle2: [2e8, 4, 3, 1],
  fence: [3e4, 1, 1, 1], wfence: [5e4, 1, 1, 1], sign: [5e4, 1, 1, 1], mail: [1e5, 1, 1, 1], lamp: [2e5, 1, 1, 1], bench: [3e5, 2, 1, 1], fire: [5e5, 1, 1, 1], flag: [5e5, 1, 1, 1],
  pic: [8e5, 2, 2, 1], swing: [1e6, 2, 1, 1], hammock: [2e6, 2, 1, 1], arch: [3e6, 2, 1, 1], cathouse: [3e6, 1, 1, 1], well: [3e6, 1, 1, 1], fount: [1e7, 2, 2, 1], statue: [2e7, 2, 2, 1], easel: [5e5, 1, 1, 1], alof_bench: [3e6, 2, 1, 1], alof_cabin: [5e7, 3, 3, 1],
  /* 🏘️ 마을에 있는 것들 (2026-12-03 · client ISL_OBJ 같은 순서) */
  mtree: [3e5, 1, 1, 1], msakura: [5e5, 1, 1, 1], mteal: [5e5, 1, 1, 1], mautumn: [5e5, 1, 1, 1], mrock: [5e4, 1, 1, 1], mcrys: [1e6, 1, 1, 1], mflower: [2e4, 1, 1, 1], mreed: [2e4, 1, 1, 1],
  mlamp: [2e5, 1, 1, 1], mbench: [2e5, 1, 1, 1], mfence: [2e4, 1, 1, 1], mh0: [1e7, 3, 3, 1], mh1: [1e7, 3, 3, 1], mh2: [1e7, 3, 3, 1], mh3: [1e7, 3, 3, 1],
  /* 💌 12-24 가게 주인의 사진 액자 (값 0 = 상점에 없어요 · 오늘 찾는 물고기 3일째 · client ISL_OBJ 같이) */
  kf_shop: [0, 1, 1, 1], kf_isleshop: [0, 1, 1, 1], kf_isleforge: [0, 1, 1, 1], kf_forge: [0, 1, 1, 1], kf_boutique: [0, 1, 1, 1], kf_trade: [0, 1, 1, 1], kf_lib: [0, 1, 1, 1], kf_roster: [0, 1, 1, 1], kf_evboard: [0, 1, 1, 1], kf_home: [0, 1, 1, 1] };
/* 🌳 12-10 나무 흔들기 (조돌맹 「흔들어서 뭐 하는지 · 뭔가 넣어 주라」): 나무마다 30분에 한 번 · 가끔 「내 땅」 꾸밈이 떨어져요 (골드 아님 · 서버가 정해요)
   흔함 22% 꽃 · 풀 · 조약돌 / 드묾 6.5% 장미 · 해바라기 · 라벤더 · 덤불 / 귀함 1.5% 반짝 꽃 · 사과나무 · 하루 6개까지 (s.tsd 보존 목록) · 흔들기는 3초에 한 번 */
const TS_DROP = [[22, ['daisy', 'tulr', 'tuly', 'tulp', 'mush', 'mflower', 'mreed', 'mrock']], [6.5, ['rose', 'sunf', 'lav', 'bush']], [1.5, ['glow', 'apple']]], TS_DAY = 6;
/* 🍂 12-25 나무 표본첩 (조돌맹 「흔들면 뭔가 있어야」): 흔들기가 꾸밈을 안 주면 그 나무에서 볼 수 있는 표본 하나 · 가끔 우스운 일
   SPEC [id, 등급 0~3, 나무(g 초록 · s 벚꽃 · t 청록 · a 단풍 · k 은행 · * 모두), 계절(sp su au wi · '' 늘), 밤만] · client SPEC 같은 순서 (consistency SPEC) · s.tsp {id: 수} (보존 목록) · 하루 TSP_DAY · 24종 다 모으면 칭호 t_spec */
const SPEC = [['oakleaf', 0, 'g', '', 0], ['acorn', 0, 'g', '', 0], ['samara', 1, 'g', '', 0], ['feather', 1, '*', '', 0], ['cicada', 2, 'g', 'su', 0], ['petal', 0, 's', '', 0], ['cherry', 1, 's', 'su', 0], ['sakbud', 1, 's', 'sp', 0],
  ['needle', 0, 't', '', 0], ['cone', 0, 't', '', 0], ['resin', 2, 't', '', 0], ['redleaf', 0, 'a', '', 0], ['yelleaf', 0, 'a', '', 0], ['maplekey', 1, 'a', 'au', 0], ['gleaf', 0, 'k', 'au', 0], ['gnut', 1, 'k', 'au', 0],
  ['twig', 0, '*', 'wi', 0], ['icicle', 2, '*', 'wi', 0], ['dewleaf', 2, '*', '', 1], ['nest', 2, '*', '', 0], ['ladyleaf', 2, 'gs', 'sp', 0], ['heartleaf', 3, '*', '', 0], ['goldleaf', 3, '*', '', 0], ['oldnote', 3, '*', '', 0]];
const SPEC_W = [60, 28, 9, 3], TSP_DAY = 20, TS_FUN = ['bird', 'squirrel', 'leafhat', 'boot', 'cat', 'kite'];
const TS_KD = { green: 'g', sakura: 's', teal: 't', autumn: 'a', ginkgo: 'k' };
function specSeason() { const mo = new Date(Date.now() + 9 * 3600e3).getUTCMonth() + 1; return mo >= 3 && mo <= 5 ? 'sp' : mo >= 6 && mo <= 8 ? 'su' : mo >= 9 && mo <= 11 ? 'au' : 'wi'; }
function specRoll(kd) { const se = specSeason(), h = new Date(Date.now() + 9 * 3600e3).getUTCHours(), night = h >= 19 || h < 5;
  const ok = SPEC.filter(x => (x[2] === '*' || x[2].includes(kd)) && (!x[3] || x[3] === se) && (!x[4] || night)); if (!ok.length) return null;
  let tot = 0; for (const x of ok) tot += SPEC_W[x[1]]; let r = Math.random() * tot; for (const x of ok) { r -= SPEC_W[x[1]]; if (r < 0) return x[0]; } return ok[0][0]; }
function treeShake(ws, me, m) {
  const s = me.save; if (!s) return; const k = String(m.k || ''); if (!/^\d{1,3},\d{1,3}$/.test(k)) return; const now = Date.now();
  if (now - (me.tsT || 0) < 3000) return; me.tsT = now; me.tsk = me.tsk || {}; if (now - (me.tsk[k] || 0) < 30 * 60e3) return; me.tsk[k] = now;
  const d = kstDay(); s.tsd = s.tsd && s.tsd.d === d ? s.tsd : { d, n: 0 }; s.tsp = s.tsp && typeof s.tsp === 'object' ? s.tsp : {};
  const kd = TS_KD[String(m.kd || '')] || 'o';
  let id = null; if (s.tsd.n < TS_DAY && !(m.tr && !s.tsd.tr)) { let x = Math.random() * 100; for (const [w, L] of TS_DROP) { if (x < w) { id = L[(Math.random() * L.length) | 0]; break; } x -= w; } if (id && !ISL_OBJ[id]) id = null; }
  if (id) { withLock(me.key, async () => { const F = farmOf(s); F.inv[id] = Math.min(999, (F.inv[id] | 0) + 1); s.tsd.n++; queueSave(me.key, s); send(ws, { t: 'farm', d: { inv: F.inv } }); send(ws, { t: 'tshk', id, k }); }).catch(() => { }); return; }
  const sn = (s.tsd.sp | 0); let sp = null;
  /* 🌟 12-25 오늘의 보물 나무 (화면이 날짜 씨앗으로 마을 모두 같은 나무 하나를 골라요) · 한 사람 하루 한 번 · 드문 · 귀한 표본 중 하나 (돈 아님) */
  if (m.tr && !s.tsd.tr) { s.tsd.tr = 1; const ok = SPEC.filter(x => x[1] >= 2 && !x[3] && !x[4]); sp = ok[(Math.random() * ok.length) | 0][0]; }
  else if (sn < TSP_DAY && Math.random() < .62) sp = specRoll(kd);
  if (sp) { withLock(me.key, async () => { const nw = !s.tsp[sp]; s.tsp[sp] = Math.min(9999, (s.tsp[sp] | 0) + 1); s.tsd.sp = sn + 1;
      let ti = null; if (nw && SPEC.every(x => s.tsp[x[0]]) && !ownsCos(s, 't_spec')) { const got = giveCos(s, ['t_spec']); if (got.length) ti = 't_spec'; }
      queueSave(me.key, s); send(ws, { t: 'tshk', sp, k, tr: m.tr && s.tsd.tr === 1 ? (s.tsd.tr = 2, 1) : 0, nw: nw ? 1 : 0, n: Object.keys(s.tsp).length, tsp: s.tsp }); if (ti) send(ws, { t: 'cos_got', ids: [ti] }); }).catch(() => { }); return; }
  if (Math.random() < .3) send(ws, { t: 'tshk', fun: TS_FUN[(Math.random() * TS_FUN.length) | 0], k });
}
function specGet(ws, me) { const s = me.save; if (!s) return; send(ws, { t: 'tspk', tsp: s.tsp && typeof s.tsp === 'object' ? s.tsp : {} }); }
const islMax = id => ISL_OBJ[id][3] === 0 ? 320 : 40;
const islOf = s => { const h = s.isl && typeof s.isl === 'object' ? s.isl : (s.isl = {}); h.lv = Math.max(0, Math.min(3, h.lv | 0));
  h.own = h.own && typeof h.own === 'object' ? h.own : {}; h.items = Array.isArray(h.items) ? h.items : []; h.gb = Array.isArray(h.gb) ? h.gb : []; return h; };
function islClean(h, items) {   // 섬 안 · 가진 수만큼 · 물건끼리 겹치지 않게 · 땅은 한 칸에 하나
  const [W, H] = ISL_SZ[h.lv], used = {}, gnd = {}, cnt = {}, out = [];
  for (const it of Array.isArray(items) ? items.slice(0, 900) : []) { if (!Array.isArray(it)) continue; const id = String(it[0]), x = it[1] | 0, y = it[2] | 0, F = ISL_OBJ[id]; if (!F) continue;
    if ((cnt[id] | 0) >= (h.own[id] | 0) || x < 0 || y < 0 || x + F[1] > W || y + F[2] > H) continue;
    if (F[3] === 0) { if (gnd[x + ',' + y]) continue; gnd[x + ',' + y] = 1; }
    else { let ok = true; for (let dx = 0; dx < F[1]; dx++) for (let dy = 0; dy < F[2]; dy++) if (used[(x + dx) + ',' + (y + dy)]) ok = false; if (!ok) continue;
      for (let dx = 0; dx < F[1]; dx++) for (let dy = 0; dy < F[2]; dy++) used[(x + dx) + ',' + (y + dy)] = 1; }
    cnt[id] = (cnt[id] | 0) + 1; out.push([id, x, y]); }
  return out;
}
const islScore = h => { let v = 0; for (let i = 1; i <= h.lv; i++) v += ISL_G[i] / 1e5; for (const it of h.items) v += (ISL_OBJ[it[0]] || [0])[0] / 1e5; return Math.round(v); };
const islPub = (s, name, mine, liked, look, gbd) => { const h = islOf(s); return { t: 'isl', name, mine, liked: !!liked, gbd: !!gbd, lv: h.lv, items: h.items, likes: s.isll | 0, look: look || null, own: mine ? h.own : null, gb: h.gb.slice(-30), score: islScore(h), koi: Array.isArray(h.koi) ? h.koi : [], pics: Array.isArray(h.pics) ? h.pics : [], fl: mine ? Math.max(0, ISF_DAY - islDayN(s)) : undefined }; };
/* 🎣 섬 낚시 대회 · 🏆 이번 주의 섬 (2026-11-11): 섬 부두에서 낚시 · 한 주 동안 가장 큰 물고기 · 한 주 동안 ♥를 가장 많이 받은 섬 → 월요일에 보상 */
const ISF = [['섬 멸치', 5, 12, 30, 5e3], ['산호 자리돔', 8, 18, 22, 1e4], ['줄무늬 놀래기', 15, 35, 16, 2e4], ['무지개 비늘돔', 25, 60, 12, 4e4], ['노을 도미', 30, 80, 9, 6e4], ['푸른 만새기', 50, 140, 6, 1e5], ['별빛 가오리', 60, 180, 3.5, 2e5], ['섬 지킴이 거북', 40, 120, 1.2, 5e5], ['황금 물고기', 30, 90, .3, 2e6]];
const ISF_DAY = 30, ISF_PRIZE = [0, 0, 0], ISB_PRIZE = [0, 0, 0];   /* 2026-12-02: 섬 대회도 골드 없이 칭호만 (예전 3천만~) */
const islDayN = s => (s.isf && s.isf.d === kstDay()) ? s.isf.n | 0 : 0;
function islWeek() {   // 주가 바뀌면 지난주 1~3위에게 보상을 맡겨 둬요
  if (!V) return null; const w = wfWeek(); let W = V.isw;
  if (!W || W.w !== w) {
    if (W && W.w !== w) { V.isp = V.isp || {}; const give = (obj, prize, kind) => Object.entries(obj || {}).sort((a, b) => b[1].v - a[1].v).slice(0, 3).forEach(([k, d], i) => { const p = V.isp[k] || (V.isp[k] = { g: 0, ti: [], why: [] }); p.g += prize[i]; p.why.push(kind + ' ' + (i + 1) + '위'); if (i === 0) p.ti.push(kind === '🎣 섬 낚시 대회' ? 't_islfish' : 't_islbest'); });
      give(W.f, ISF_PRIZE, '🎣 섬 낚시 대회'); give(W.l, ISB_PRIZE, '🏆 이번 주의 섬');
      const f1 = Object.values(W.f || {}).sort((a, b) => b.v - a.v)[0], l1 = Object.values(W.l || {}).sort((a, b) => b.v - a.v)[0];
      if (f1 || l1) broadcast({ t: 'news', text: '🏝️ 지난주 결과! ' + (f1 ? '🎣 섬 낚시왕 ' + f1.n + ' (' + f1.v + 'cm ' + f1.f + ')' : '') + (f1 && l1 ? ' · ' : '') + (l1 ? '🏆 가장 예쁜 섬 ' + l1.n + ' (♥' + l1.v + ')' : '') }); }
    W = V.isw = { w, f: {}, l: {} }; vMark(); }
  return W;
}
function islClaim(ws, me) {
  islWeek(); const p = V && V.isp && V.isp[me.key]; if (!p) return; delete V.isp[me.key]; vMark();
  withLock(me.key, async () => { const s = me.save; if (!s) return; if (p.g > 0) await changeBag(me.key, { g: p.g }, null); if (p.ti.length) giveCos(s, p.ti); queueSave(me.key, s);
    send(ws, { t: 'news', text: '🏝️ ' + p.why.join(' · ') + ' 보상' + (p.g > 0 ? ' · ' + p.g.toLocaleString() + ' 골드' : '') + (p.ti.length ? ' · 칭호 ' + p.ti.map(t => t === 't_islfish' ? '「섬 낚시왕」' : '「가장 예쁜 섬」').join(' ') : '') }); }).catch(() => { });
}
const islBoard = () => { const W = islWeek() || { f: {}, l: {} }, top = o => Object.values(o).sort((a, b) => b.v - a.v).slice(0, 10); return { f: top(W.f), l: top(W.l) }; };
const islDayList = (s, k) => { const g = s && s[k] && s[k].d === kstDay() ? s[k] : null; return g ? g.k : []; };
function islMsg(ws, me, m) {
  const err = text => send(ws, { t: 'ev_err', text });
  const pubFor = (sv, key) => islPub(sv, (rosterCache.get(key) || {}).name || me.name, key === me.key, islDayList(me.save, 'islg').includes(key), cleanLook(sv.cos && sv.cos.look, sv, colorOf(key)), islDayList(me.save, 'islw').includes(key));
  if (m.t === 'isl_get') islClaim(ws, me);
  if (m.t === 'isl_cast') { const sv = me.save; if (!sv || !(islOf(sv).lv > 0) && !m.name) return; if (islDayN(sv) >= ISF_DAY) return err('오늘 섬 낚시는 다 했어요 (하루 ' + ISF_DAY + '번)');
    if (me.isfc && Date.now() - me.isfc.t < 1500) return; sv.isf = { d: kstDay(), n: islDayN(sv) + 1 }; queueSave(me.key, sv); const w = 1500 + Math.floor(Math.random() * 4000); me.isfc = { t: Date.now(), w };
    return send(ws, { t: 'isl_cast', w, left: ISF_DAY - sv.isf.n }); }
  if (m.t === 'isl_reel') { const c = me.isfc; me.isfc = null; if (!c) return; const dt = Date.now() - c.t;
    if (dt < c.w - 250) return send(ws, { t: 'isl_miss', text: '앗, 너무 빨리 당겼어요' }); if (dt > c.w + 1600) return send(ws, { t: 'isl_miss', text: '물고기가 미끼만 먹고 갔어요' });
    let r = Math.random() * ISF.reduce((a, f) => a + f[3], 0), i = 0; for (; i < ISF.length - 1; i++) { r -= ISF[i][3]; if (r < 0) break; }
    const F = ISF[i], u = Math.random(), len = Math.round((F[1] + (F[2] - F[1]) * (1 - Math.sqrt(1 - u * u * .98))) * 10) / 10, g = Math.round(F[4] * (.8 + .4 * Math.random()));
    return withLock(me.key, async () => { await changeBag(me.key, { g }, null); const W = islWeek(); let best = false;
      if (W) { const o = W.f[me.key]; if (!o || len > o.v) { W.f[me.key] = { n: me.name, v: len, f: F[0] }; best = true; vMark(); } }
      if (i >= 7) broadcast({ t: 'news', text: '🎣 ' + me.name + ' 님이 섬에서 「' + F[0] + '」 ' + len + 'cm를 낚았어요!' });
      send(ws, { t: 'isl_got', i, name: F[0], len, g, best }); }).catch(() => { }); }
  if (m.t === 'isl_get') return (async () => { const key = String(m.name || me.name).toLowerCase(), sv = key === me.key ? me.save : await loadSave(key); if (!sv) return err('그런 섬이 없어요');
    send(ws, pubFor(sv, key)); })().catch(() => { });
  if (m.t === 'isl_list') return (async () => { const list = []; for (const [key, r] of rosterCache) { const sv = await loadSave(key); if (sv && sv.isl && (sv.isl.lv | 0) > 0) { const h = islOf(sv); list.push({ name: r.name, lv: h.lv, likes: sv.isll | 0, gb: h.gb.length, score: islScore(h) }); } }
    list.sort((a, b) => b.likes - a.likes || b.score - a.score); send(ws, { t: 'isl_list', list: list.slice(0, 30), board: islBoard() }); })().catch(() => { });
  if (m.t === 'isl_like' || m.t === 'isl_gb') { const key = String(m.name || '').toLowerCase(); if (key === me.key || !rosterCache.has(key)) return;
    const text = m.t === 'isl_gb' ? cleanText(m.text, 60) : ''; if (m.t === 'isl_gb' && !text) return;
    return withLocks([me.key, key], async () => { const s = me.save, t = await loadSave(key); if (!s || !t || !(islOf(t).lv > 0)) return; const fk = m.t === 'isl_like' ? 'islg' : 'islw';
      const g = s[fk] && s[fk].d === kstDay() ? s[fk] : (s[fk] = { d: kstDay(), k: [] });
      if (g.k.includes(key)) return err(m.t === 'isl_like' ? '오늘은 이미 좋아요를 눌렀어요' : '방명록은 하루에 한 번씩 남길 수 있어요'); g.k.push(key);
      if (m.t === 'isl_like') { t.isll = (t.isll | 0) + 1; const W = islWeek(); if (W) { const o = W.l[key] || (W.l[key] = { n: (rosterCache.get(key) || {}).name || key, v: 0 }); o.v++; vMark(); } } else { const h = islOf(t); h.gb.push({ n: me.name, t: text, d: Date.now() }); if (h.gb.length > 40) h.gb.splice(0, h.gb.length - 40); }
      queueSave(me.key, s); queueSave(key, t); send(ws, pubFor(t, key));
      const l = liveByKey(key); if (l) send(l[0], { t: 'news', text: m.t === 'isl_like' ? '🏝️ ' + me.name + ' 님이 내 섬에 좋아요를 눌렀어요 (♥ ' + t.isll + ')' : '📮 ' + me.name + ' 님이 내 섬 방명록에 글을 남겼어요' }); }).catch(() => { }); }
  withLock(me.key, async () => {
    const s = me.save; if (!s) return; const h = islOf(s), done = () => { queueSave(me.key, s); send(ws, islPub(s, me.name, true, false, me.look, false)); };
    if (m.t === 'isl_buy') {
      let g = 0; const id = String(m.id || ''), n = m.n === 10 ? 10 : 1;
      if (m.k === 'land') { if (h.lv >= 3) return err('가장 큰 섬이에요'); g = ISL_G[h.lv + 1]; }
      else if (m.k === 'obj') { if (!ISL_OBJ[id]) return; if (/^alof/.test(id)) return err('ALOF 가구 공장에서만 팔아요'); if ((h.own[id] | 0) + n > islMax(id)) return err(islMax(id) + '개까지 가질 수 있어요'); g = ISL_OBJ[id][0] * n; }
      else return;
      if (!hasKey(s, 'g', g)) return err('골드가 모자라요'); await changeBag(me.key, { g: -g }, null);
      if (m.k === 'land') { const [w0, h0] = ISL_SZ[h.lv]; h.lv++; const [w1, h1] = ISL_SZ[h.lv], dx = (w1 - w0) >> 1, dy = (h1 - h0) >> 1; if (h.lv > 1) h.items = h.items.map(i => [i[0], (i[1] | 0) + dx, (i[2] | 0) + dy]);
        broadcast({ t: 'news', text: h.lv === 1 ? '🏝️ ' + me.name + ' 님이 바다 위에 나만의 섬을 샀어요!' : '🏝️ ' + me.name + ' 님의 섬이 「' + ['', '작은 섬', '넓은 섬', '큰 섬'][h.lv] + '」으로 넓어졌어요!' }); }
      else h.own[id] = (h.own[id] | 0) + n;
      return done();
    }
    if (m.t === 'isl_set') { if (!(h.lv > 0)) return; h.items = islClean(h, m.items); return done(); }
    if (m.t === 'isl_koi') { const dex = s.dex || {}; h.koi = (Array.isArray(m.ids) ? m.ids : []).filter(id => validFish(id) && dex[id] && dex[id].n > 0).slice(0, 12); return done(); }
    if (m.t === 'isl_pics') { const P = Array.isArray(s.paint) ? s.paint : []; h.pics = [...new Set((Array.isArray(m.idx) ? m.idx : []).map(i => i | 0))].filter(i => i >= 0 && i < P.length && P[i]).slice(0, 6).map(i => { const r = P[i];
        return { d: String(r.d || '').slice(0, 10), pl: cleanText(String(r.pl || ''), 20) || '어딘가', look: cleanLook(r.look, s, colorOf(me.key)), pets: (Array.isArray(r.pets) ? r.pets : []).slice(0, 3).map(x => String(x).slice(0, 16)), ph: typeof r.ph === 'number' ? r.ph : .4, sd: r.sd | 0 }; }); return done(); }
    if (m.t === 'isl_gbdel') { const i = m.i | 0; if (i >= 0 && i < h.gb.length) h.gb.splice(i, 1); return done(); }
  }).catch(e => console.error('isl', e.message));
}
/* ---------- 🏙️ 물결 생활 거리 (2026-11-11): 멤버 가게 6곳 + 구름과자 라운지 · 놀이는 언제나 무료 · 굿즈 매출의 10%는 사장님께
   사장님 권한: 세일(0~50%) · 가게 한마디 · 추천 굿즈 · 간판 색 · 영업/휴무 · 하루 한 번 30분 깜짝 세일(마을 전체 알림) ---------- */
const ST_OWNER = { pole: '꼬북린', pila: '은비땅', gym: '치킨', ortho: '조돌맹', rock: '', alof: '리치맨' };
try { if (process.env.ST_OWNERS) Object.assign(ST_OWNER, JSON.parse(process.env.ST_OWNERS)); } catch (e) { }
const ST_NAME = { pole: '꼬북린 폴댄스', pila: '은비땅 필라테스', gym: '치킨 헬스장', ortho: '조돌맹 정형외과', rock: '락트리 클라이밍', alof: 'ALOF 가구 공장' };
const ST_GOODS = {   // id: [가게, 값, 종류 (c 치장 · h 우리 집 가구 · i 내 섬)]
  neonband: ['pole', 3e6, 'c'], o_polefit: ['pole', 8e6, 'c'], t_pole: ['pole', 3e6, 'c'],
  o_pilafit: ['pila', 8e6, 'c'], yogamat: ['pila', 3e6, 'c'], t_pila: ['pila', 3e6, 'c'],
  o_gymtank: ['gym', 6e6, 'c'], sweatband: ['gym', 2e6, 'c'], t_gym: ['gym', 3e6, 'c'],
  o_doccoat: ['ortho', 8e6, 'c'], bandage: ['ortho', 1e6, 'c'], t_ortho: ['ortho', 3e6, 'c'],
  chalkbag: ['rock', 3e6, 'c'], climbhelm: ['rock', 4e6, 'c'], t_rock: ['rock', 3e6, 'c'],
  alof_lamp: ['alof', 5e5, 'h'], alof_sofa: ['alof', 5e6, 'h'], alof_bench: ['alof', 3e6, 'i'], alof_cabin: ['alof', 5e7, 'i'] };
const ST_GAME = { pole: 20000, pila: 120, gym: 600, rock: 8 };   // 점수 최댓값 (조작 방지)
const LOUNGE = new Map();
const stOf = id => { V.sts = V.sts || {}; const o = V.sts[id] || (V.sts[id] = {}); o.sale = Math.max(0, Math.min(50, o.sale | 0)); if (typeof o.open !== 'boolean') o.open = true; o.col = Math.max(0, Math.min(5, o.col | 0)); return o; };
const stEv = o => (o.evUntil || 0) > Date.now();
const stPrice = (id) => { const G = ST_GOODS[id], o = stOf(G[0]); return Math.max(1000, Math.round(G[1] * (1 - o.sale / 100) * (stEv(o) ? .7 : 1) / 1000) * 1000); };
const stPubAll = () => { const o = {}; if (!V) return o; for (const id in ST_NAME) { const s = stOf(id); o[id] = { owner: ST_OWNER[id] || '', msg: s.msg || '', col: s.col, open: s.open, sale: s.sale, ev: stEv(s) ? s.evUntil : 0, pick: s.pick || '' }; } return o; };
function stBoard(g) { const w = wfWeek(); if (!V.stw || V.stw.w !== w) { V.stw = { w, g: {} }; vMark(); } return V.stw.g[g] || (V.stw.g[g] = {}); }
const stTop = g => Object.values(stBoard(g)).sort((a, b) => b.v - a.v || a.t - b.t).slice(0, 10);
function stMsg(ws, me, m) {
  const err = text => send(ws, { t: 'ev_err', text }); if (!V) return;
  const shop = String(m.shop || ''); 
  if (m.t === 'st_q') return send(ws, { t: 'st_pub', shops: stPubAll(), lounge: [...LOUNGE.values()] });
  if (m.t === 'st_lounge') { if (m.on) LOUNGE.set(me.key, me.name); else LOUNGE.delete(me.key); return broadcast({ t: 'lounge', list: [...LOUNGE.values()] }); }
  if (!ST_NAME[shop]) return;
  const isOwner = ST_OWNER[shop] && ST_OWNER[shop].toLowerCase() === me.key, o = stOf(shop);
  const pub = () => { const prices = {}; for (const id in ST_GOODS) if (ST_GOODS[id][0] === shop) prices[id] = stPrice(id);
    send(ws, { t: 'st', shop, owner: ST_OWNER[shop] || '', mine: !!isOwner, cfg: stPubAll()[shop], prices, top: ST_GAME[shop] ? stTop(shop) : [], my: ST_GAME[shop] ? ((stBoard(shop)[me.key] || {}).v || 0) : 0,
      day: isOwner ? (o.day && o.day.d === kstDay() ? o.day : { g: 0, n: 0 }) : null, tot: isOwner ? o.tot | 0 : null, log: isOwner ? (o.log || []).slice(-15) : null, evToday: o.evDay === kstDay() }); };
  if (m.t === 'st_get') return pub();
  if (m.t === 'st_score') { const max = ST_GAME[shop]; if (!max) return; const now = Date.now(); if (now - (me.stT || 0) < 2500) return; me.stT = now;
    const v = Math.max(0, Math.min(max, Math.round(Number(m.v) * 10) / 10 || 0)), B = stBoard(shop), old = B[me.key];
    if (!old || v > old.v) { const prev = stTop(shop)[0]; B[me.key] = { n: me.name, v, t: now }; vMark(); const top = stTop(shop)[0];
      if (top && top.n === me.name && (!prev || prev.n !== me.name) && v > 0) broadcast({ t: 'news', text: '🏆 ' + me.name + ' 님이 이번 주 「' + ST_NAME[shop] + '」 1위가 됐어요!' }); }
    return pub(); }
  if (m.t === 'st_cfg') { if (!isOwner) return err('사장님만 바꿀 수 있어요');
    if (m.sale != null) o.sale = Math.max(0, Math.min(50, m.sale | 0)); if (m.msg != null) o.msg = cleanText(m.msg, 24); if (m.col != null) o.col = Math.max(0, Math.min(5, m.col | 0));
    if (m.open != null) o.open = !!m.open; if (m.pick != null) o.pick = ST_GOODS[m.pick] && ST_GOODS[m.pick][0] === shop ? m.pick : '';
    vMark(); broadcast({ t: 'st_pub', shops: stPubAll() }); return pub(); }
  if (m.t === 'st_event') { if (!isOwner) return; if (o.evDay === kstDay()) return err('깜짝 세일은 하루에 한 번이에요'); o.evDay = kstDay(); o.evUntil = Date.now() + 30 * 60e3; vMark();
    broadcast({ t: 'big', g: 9, text: '🎉 ' + ST_NAME[shop] + ' 깜짝 세일! 30분 동안 모든 굿즈 30% 할인 · 사장님 ' + me.name }); broadcast({ t: 'st_pub', shops: stPubAll() }); return pub(); }
  if (m.t === 'st_buy') { const id = String(m.id || ''), G = ST_GOODS[id]; if (!G || G[0] !== shop) return; if (!o.open) return err('오늘은 사장님이 휴무로 해 뒀어요');
    const okey = ST_OWNER[shop] ? ST_OWNER[shop].toLowerCase() : '', keys = [me.key]; if (okey && okey !== me.key && rosterCache.has(okey)) keys.push(okey);
    return withLocks(keys, async () => { const s = me.save; if (!s) return; const g = stPrice(id);
      if (G[2] === 'c' && ((s.cos && s.cos.own) || []).includes(id)) return err('이미 가지고 있어요');
      if (G[2] === 'h') { const h = homeOf(s); if ((h.own[id] | 0) >= 9) return err('9개까지 가질 수 있어요'); }
      if (G[2] === 'i') { const h = islOf(s); if ((h.own[id] | 0) >= 40) return err('40개까지 가질 수 있어요'); }
      if (!hasKey(s, 'g', g)) return err('골드가 모자라요'); await changeBag(me.key, { g: -g }, null);
      if (G[2] === 'c') { giveCos(s, [id]); send(ws, { t: 'cos_got', ids: [id] }); } else if (G[2] === 'h') { const h = homeOf(s); h.own[id] = (h.own[id] | 0) + 1; } else { const h = islOf(s); h.own[id] = (h.own[id] | 0) + 1; }
      queueSave(me.key, s); const rev = Math.floor(g * .1);
      if (keys.length > 1) { await changeBag(okey, { g: rev }, null); const l = liveByKey(okey); if (l) send(l[0], { t: 'news', text: '🛍️ ' + me.name + ' 님이 내 가게에서 「' + (m.nm ? cleanText(m.nm, 20) : id) + '」을(를) 샀어요 · 매출 +' + fmtN(rev) + ' 골드' }); }
      else if (!okey && V.fund) V.fund.g += rev;
      if (okey !== me.key) { const d = o.day && o.day.d === kstDay() ? o.day : (o.day = { d: kstDay(), g: 0, n: 0 }); d.g += rev; d.n++; o.tot = (o.tot | 0) + rev; o.log = (o.log || []).concat([{ n: me.name, id, g: rev, at: Date.now() }]).slice(-30); }
      vMark(); send(ws, { t: 'st_bought', id, g }); pub(); }).catch(e => console.error('st_buy', e.message)); }
}

const aqPub = (s, name, mine, liked) => ({ t: 'aq', name, slots: aqClean(s, s.aq), likes: s.aql | 0, mine, liked: !!liked, max: aqMax(s), deco: Array.isArray(s.aqd) ? s.aqd : [], on: s.aqon || {} });
function aqMsg(ws, me, m) {
  if (m.t === 'aq_set') return withLock(me.key, () => { const s = me.save; if (!s) return; s.aq = aqClean(s, m.slots); queueSave(me.key, s); send(ws, aqPub(s, me.name, true)); }).catch(() => { });
  if (m.t === 'aq_list') return (async () => { const list = []; for (const [key, r] of rosterCache) { const sv = await loadSave(key); if (sv && Array.isArray(sv.aq) && sv.aq.length) list.push({ name: r.name, n: sv.aq.length, likes: sv.aql | 0, sh: sv.aq.filter(x => x.sh).length }); } list.sort((a, b) => b.likes - a.likes); send(ws, { t: 'aq_list', list }); })().catch(() => { });
  if (m.t === 'aq_get') return (async () => { const key = String(m.name || '').toLowerCase(), sv = await loadSave(key); if (!sv) return send(ws, { t: 'ev_err', text: '그런 수족관이 없어요' });
    const g = me.save && me.save.aqlg && me.save.aqlg.d === kstDay() ? me.save.aqlg.k : [];
    send(ws, aqPub(sv, (rosterCache.get(key) || {}).name || m.name, key === me.key, g.includes(key))); })().catch(() => { });
  if (m.t === 'aq_like') { const key = String(m.name || '').toLowerCase(); if (key === me.key || !rosterCache.has(key)) return;
    return withLocks([me.key, key], async () => { const s = me.save, t = await loadSave(key); if (!s || !t) return; const g = s.aqlg && s.aqlg.d === kstDay() ? s.aqlg : (s.aqlg = { d: kstDay(), k: [] });
      if (g.k.includes(key)) return send(ws, { t: 'ev_err', text: '오늘은 이미 좋아요를 눌렀어요' }); g.k.push(key); t.aql = (t.aql | 0) + 1; queueSave(me.key, s); queueSave(key, t);
      send(ws, aqPub(t, (rosterCache.get(key) || {}).name, false, true));
      const l = liveByKey(key); if (l) send(l[0], { t: 'news', text: '🐠 ' + me.name + ' 님이 내 수족관에 좋아요를 눌렀어요 (♥ ' + t.aql + ')' }); }).catch(() => { }); }
}

/* ---------- 낚시터 정복 ---------- */
const ZRW = { tk: [2, 3, 4, 5, 6, 5], g: [1000, 3000, 10000, 30000, 100000, 150000] };   /* 2026-11-30 한 바퀴 점검: 낚시터 첫 손님 선물이 강화권 10장 · 골드는 다음 문 값의 절반이라 첫날 강화 +5가 됐어요 */   // index.html ZRW와 같아야 해요
const ZONE_COS = { 1: ['lotus', 'pondrobe'], 2: ['leaf', 'streamsuit'], 3: ['whalehat', 'sunset'], 4: ['jelly', 'deepsea'], 5: ['mooncrown', 'starcloak'] };
const ZONE_NAMES = ['잔잔한 연못', '속삭이는 시냇가', '노을 바닷가', '푸른 먼바다', '달빛 호수', '안개 섬'];
function zoneFishIds(z) { if (z === 6) return Array.from({ length: ISLE_N }, (_, i) => ISLE_FIRST + i); const a = []; for (let i = 0; i < 20; i++) { a.push((z - 1) * 20 + i); a.push(100 + (z - 1) * 20 + i); } return a; }
function giveCos(s, ids) { const c = s.cos && typeof s.cos === 'object' ? s.cos : (s.cos = {}); c.own = Array.isArray(c.own) ? c.own : []; const g = Array.isArray(s.cosg) ? s.cosg : (s.cosg = []); const got = [];
  for (const id of ids) { if (!c.own.includes(id)) { c.own.push(id); got.push(id); } if (!g.includes(id)) g.push(id); } return got; }

/* ---------- 4인 배낚시 3.0: 모집 → 4명 이상 출항 → 10분 · 어창 · 바다 이벤트 · 보스 2번(모두가 같이 당겨야) · 만선 귀항 투표 → 귀항 보상 ----------
   - 바다 위에서 접속이 끊겨도 선원으로 남아요. 다시 들어오면 갑판으로 돌아가요 (보스는 접속 중인 사람만 같이 당기면 돼요)
   - 만선(어창 가득)이 되면 바로 귀항 투표를 할 수 있어요. 안 돌아가고 계속 낚으면 대만선(2배)에 도전 */
const PT_MIN = 2 /* 12-21: 2명부터 (마을이 작아서 · 예전 3명) */, PT_MAX = 6, PT_MS = 10 * 60e3, PT_DAY = 2, PT_BOSS_AT = [3.5 * 60e3, 7.5 * 60e3], PT_BOSS_MS = 30e3, PT_LOBBY_MS = 15 * 60e3, PT_TAP_MIN = 14, PT_BOSS_PER = 20;   /* 2026-11-09: 리듬으로 바뀌어서 (링에 맞게 톡) */
const PT_EV = ['dolphin', 'gull', 'school', 'marlin', 'whale', 'wave'], PT_EV_MS = 30e3;   // index.html SEA_EV와 같은 이름
let party = null, ptSendT = 0;
const PT_WEEK = 12, ptDay = () => PT_WEEK + (arkSt() >= 4 ? 4 : 0);   // 2026-11-05: 하루 대신 한 주에 (몰아서 가도 돼요) · ⛵ 물결 범선: +4
const ptToday = s => { const r = s && s.ptd; return r && r.w === wkId() ? r.n | 0 : 0; };   // 이번 주 나간 횟수
const ptLive = () => party ? party.members.filter(k => liveByKey(k)) : [];
function ptPub() {
  if (!party) return null; const b = party.boss, now = Date.now();
  return { state: party.state, leader: party.names[party.leader], members: party.members.map(k => party.names[k]), on: party.members.map(k => !!liveByKey(k)),
    hold: party.hold, need: party.need, end: party.end, goAt: party.goAt || 0, votes: party.votes ? party.votes.length : 0, fullAt: party.fullAt || 0,
    ev: party.ev && party.ev.until > now ? party.ev : null, bossN: party.bossN | 0, bossWin: party.bossWin | 0,
    boss: b ? { k: b.k, got: b.got, need: b.need, until: b.until, min: PT_TAP_MIN, taps: party.members.map(k => b.taps[k] | 0), miss: party.members.map(k => (b.miss || {})[k] | 0), seed: b.seed, at: b.at, sn: Date.now() } : null };
}
function ptSend(extra) { for (const [ws, p] of players) send(ws, Object.assign({ t: 'pt', p: ptPub(), today: ptToday(p.save) }, extra ? extra(p) : {})); }
function ptSoon() { if (ptSendT) return; ptSendT = setTimeout(() => { ptSendT = 0; ptSend(); }, 300); }
function ptClear() { if (party) for (const t of party.timers || []) clearTimeout(t); }
const ptTell = text => { if (party) for (const k of party.members) { const l = liveByKey(k); if (l) send(l[0], { t: 'news', text }); } };

/* 🧺 12-21 물결 바구니 (조돌맹 「좋은데」 · 앞선 사람의 골드 · 물고기가 갈 곳): 처음 샘 곁 바구니에 골드나 물고기를 내려놓으면 서버가 뒤따라오는 이웃에게 조용히 나눠요
   - 받는 사람: 이웃이 먼저 연 곳 중 내가 못 연 곳이 있는 사람 (V.pave) · 하루 한 번 · 다음 문 값의 20%까지 + 물고기 한 마리 · 누가 줬는지는 몰라요
   - 준 사람: 숫자 · 순위 · 칭호 없음 · 일지 한 줄(s.bkl)만 · 그 줄은 「모두 처음부터」에도 남아요 (seasonReset) · 바구니 자체(V.bk)는 처음부터면 비워요 */
const BK_MIN = 1000, BK_SHARE = .2;
const bkOf = () => { const b = V.bk && typeof V.bk === 'object' ? V.bk : (V.bk = {}); b.g = Number(b.g) || 0; b.f = b.f && typeof b.f === 'object' ? b.f : {}; return b; };
function bkBehind(key) { if (process.env.TEST_BK) return 1; const P = V.pave || {}; let n = 0; for (const k in P) { const a = P[k]; if (Array.isArray(a) && a.length && !a.includes(key)) n++; } return n; }
function bkNext(s) { const z = zonesOf(s); for (const k of [2, 3, 4, 5, 6]) if (!z.includes(k)) return GATE_PRICE[k] || 0; const ez = Array.isArray(s.ez) ? s.ez : []; for (let r = 0; r < EZ_G.length; r++) if (!ez.includes(r)) return EZ_G[r] || 0; return 0; }
/* 🫧 12-23 샘물 한 병 (조돌맹 「처음 샘까지 온 사람만 할 수 있는 일 · 뒤 사람을 돕게」): 처음 샘에서 손으로 낚을 때 SWB_P로 한 병 (s.swb · 최대 SWB_MAX)
   'swb_give' → 서버가 뒤따르는 이웃(V.pave로 못 연 곳이 있는 사람 · 운영자 · 나 빼고 · 하루 한 병씩 s.swr) 하나를 골라 다음 물가 값 × SWB_SHARE 골드 (누가 줬는지는 안 알려요) */
const SWB_P = 1 / 40, SWB_MAX = 20, SWB_SHARE = .1;
function swbDrop(ws, me) { const s = me.save; if (!s || me.admin) return; if (!(process.env.TEST_SWB && String(me.name).startsWith('샘물')) && Math.random() >= SWB_P) return; const n = Math.min(SWB_MAX, (s.swb | 0) + 1); if (n === (s.swb | 0)) return; s.swb = n; queueSave(me.key, s); send(ws, { t: 'swb', n, got: 1 }); }
async function swbGive(ws, me) { const s = me.save; if (s && process.env.TEST_SWB && String(me.name).startsWith('샘물') && !(s.swb > 0)) s.swb = 1; if (!s || !(s.swb > 0)) return send(ws, { t: 'swb', n: s ? s.swb | 0 : 0, note: '샘물이 없어요' });
  const d = kstDay(), P = V && V.pave || {}; const cand = [...rosterCache.keys()].filter(k => k !== me.key && !ADMINS.has(k) && (process.env.TEST_SWB || Object.values(P).some(a => Array.isArray(a) && a.length && !a.includes(k))));
  const live = cand.filter(k => liveByKey(k)), pool = live.length ? live : cand; const ok = []; for (const k of pool) { const sv = (liveByKey(k) || [])[1]?.save || await loadSave(k).catch(() => null); if (sv && !(sv.swr && sv.swr.d === d) && bkNext(sv) > 0) ok.push([k, sv]); }
  if (!ok.length) return send(ws, { t: 'swb', n: s.swb, note: '오늘은 샘물을 받을 이웃이 없어요 · 내일 다시 보내 봐요' });
  const [k, sv] = ok[(Math.random() * ok.length) | 0], g = Math.max(10000, Math.round(bkNext(sv) * SWB_SHARE));
  s.swb = (s.swb | 0) - 1; queueSave(me.key, s);
  await changeBag(k, save => { save.swr = { d }; return [{ g }, '🫧 누군가 처음 샘에서 떠 온 샘물 한 병이 도착했어요 · 다음 물가에 보태라고 ' + g.toLocaleString() + ' 골드']; });
  send(ws, { t: 'swb', n: s.swb, sent: 1 }); }
async function bkGive(key) {
  const l = liveByKey(key); if (!l) return; const s = l[1].save; if (!s || l[1].admin) return; const b = bkOf(); if (b.g < 1 && !Object.keys(b.f).length) return;
  const d = kstDay(); if (s.bkr && s.bkr.d === d) return; if (!bkBehind(key)) return;
  const cap = Math.max(10000, Math.round(bkNext(s) * BK_SHARE)), g = Math.min(Math.floor(b.g), cap), fk = Object.keys(b.f).filter(k => (b.f[k] | 0) > 0), fid = fk.length ? fk[(Math.random() * fk.length) | 0] : null;
  if (g < 1 && !fid) return;
  b.g -= g; const delta = {}; if (g > 0) delta.g = g; if (fid) { b.f[fid] = (b.f[fid] | 0) - 1; if (b.f[fid] <= 0) delete b.f[fid]; delta[fid] = 1; }
  s.bkr = { d }; vMark();
  const fn = fid ? '물고기 한 마리' : '';
  await changeBag(key, delta, '🧺 누군가 물결 바구니에 두고 간 ' + [g > 0 ? g.toLocaleString() + ' 골드' : '', fn].filter(Boolean).join(' · ') + '를 받았어요');
}
setInterval(() => { for (const [, p] of players) if (p.key) bkGive(p.key).catch(() => { }); }, 5 * 60e3);
function bkMsg(ws, me, m) {
  if (m.t === 'bk_get') { const s = me.save || {}; setTimeout(() => bkGive(me.key).catch(() => { }), 1500); return send(ws, { t: 'bk', l: Array.isArray(s.bkl) ? s.bkl.slice(-30) : [] }); }
  return withLock(me.key, async () => {
    const s = me.save; if (!s) return; const b = bkOf(), now = Date.now(), L = Array.isArray(s.bkl) ? s.bkl : (s.bkl = []);
    if (now - (me.bkT || 0) < 1500) return; me.bkT = now;
    if (m.g != null) {
      const g = Math.floor(Number(m.g) || 0), have = Number(s.gold) || 0; if (g < BK_MIN || g > have) return send(ws, { t: 'bk', l: L.slice(-30), note: '골드가 모자라요' });
      s.gold = have - g; s.rev = (s.rev | 0) + 1; b.g += g; L.push([now, 'g']); if (L.length > 100) L.splice(0, L.length - 100); vMark(); queueSave(me.key, s); await flushSave(me.key);
      return send(ws, { t: 'bk', l: L.slice(-30), dgold: -g, rev: s.rev, ok: 'g' });
    }
    const id = m.f | 0; if (!validFish(id) || ((s.inv || {})[id] | 0) < 1) return send(ws, { t: 'bk', l: L.slice(-30), note: '가방에 없는 물고기예요' });
    b.f[id] = (b.f[id] | 0) + 1; L.push([now, 'f', id]); if (L.length > 100) L.splice(0, L.length - 100); vMark();
    await changeBag(me.key, { [id]: -1 }, null);
    return send(ws, { t: 'bk', l: L.slice(-30), ok: 'f', f: id });
  }).catch(e => console.error('bk', e.message));
}
/* 🏮 12-21 마을 꾸러미 (조돌맹 「스타듀처럼 · 경쟁 말고 함께 · 다 진행」): 축제 광장 무너진 정자에 물고기 꾸러미 6개 · 앞 꾸러미를 다 채워야 다음 꾸러미가 열려요
   누구나 가방에서 한 마리씩 · 누가 넣었는지는 안 보여요 (내가 채운 칸만 나에게 ♡) · 다 차면 정자가 한 단계씩 다시 서요 · 보상 · 숫자 · 순위 없음 · client BUN과 같은 순서 */
const BUN = [['pond', [3, 8, 10, 16]], ['brook', [20, 22, 29, 31]], ['shore', [44, 48, 51, 55]], ['night', [116, 37, 157, 87]], ['deep', [64, 68, 89, 91]], ['isle', [210, 215, 217, 222]]];
const BUN_NM = ['연못 꾸러미', '시냇가 꾸러미', '바닷가 꾸러미', '밤 물고기 꾸러미', '먼바다 · 달빛 꾸러미', '안개 섬 꾸러미'];
const BUN_DONE = ['정자에 새 바닥이 깔렸어요', '정자에 기둥이 섰어요', '정자에 지붕이 올라갔어요', '정자 처마에 등불이 걸렸어요', '정자에 풍경과 꽃이 놓였어요', '「물결 정자」가 다시 섰어요. 이제 앉아 쉴 수 있어요'];
const bunOf = () => { const b = V.bun && typeof V.bun === 'object' ? V.bun : (V.bun = {}); for (const [id, L] of BUN) if (!Array.isArray(b[id]) || b[id].length !== L.length) b[id] = L.map((_, i) => (Array.isArray(b[id]) && b[id][i]) || 0); return b; };
const bunCur = b => BUN.findIndex(([id]) => b[id].some(v => !v));
const bunPub = key => { const b = bunOf(), o = {}, m = {}; for (const [id] of BUN) { o[id] = b[id].map(v => v ? 1 : 0); m[id] = b[id].map((v, i) => v === key ? i : -1).filter(i => i >= 0); } return { t: 'bun', s: o, m }; };
/* 🎄 12-23 밤 마을 트리 (조돌맹 「크리스마스 · 여섯 명이 같이 꾸미는 큰 트리 · 낚시에서 등급 있는 장식 · 꼭대기 별은 한 달 버티게 극악」)
   index.html XT_ORN 같은 순서 · 기간 XT_FROM ~ XT_TO (TEST_XT=1이면 늘) · 손으로 낚고 서버가 고른 물고기일 때 XT_P로 장식 하나 (등급 XT_W) → s.xto {k: 개수} (보존 목록)
   꼭대기 별(star)은 마을에 하나뿐 · XT_STAR_P (1월 5일부터 XT_STAR_P2) · 한 번 나오면 다시 안 나와요 (V.xt.sd) · 별은 꼭대기 자리(0)에만
   V.xt {o: {자리: [장식, 이름]}, sd 별 낚은 사람, done} · 한 사람 XT_MAX개까지 걸어요 · 30 · 60 · 100개 (불 · 눈 · 오르골) · 100개면 건 사람 모두 칭호 t_xmas + 뽑기권 XT_TK */
const XT_ORN = [['rball', -1], ['gball', -1], ['pine', -1], ['ribbon', -1], ['cookie', -1], ['cotton', -1], ['acorn', -1], ['berry', -1],
  ['cane', 0], ['ginger', 0], ['sock', 0], ['sbell', 0], ['mitten', 0], ['flake', 0], ['holly', 0],
  ['goball', 1], ['snowman', 1], ['gift', 1], ['drum', 1], ['deer', 1], ['iceheart', 1],
  ['lights', 2], ['gbird', 2], ['musicbox', 2], ['rainball', 2],
  ['aurora', 3], ['gtower', 3], ['galflake', 3], ['moonorb', 4], ['star', 5]];
const XT_W = [58, 28, 10, 3, .9, .1], XT_P = 1 / 40, XT_STAR_P = 1 / 120000, XT_STAR_P2 = 1 / 30000, XT_STAR_LATE = Date.UTC(2027, 0, 4, 15), XT_MAX = 20, XT_SLOTS = 101, XT_TK = 30, XT_DAY = 2;   /* 🎄 12-24 조돌맹 「헤비 유저 둘이 벌써 다 걸어서 망했음」: 한 사람 하루 XT_DAY개까지 걸어요 (뗐다 다시 걸어도 세요 · s.xtd {d, n}) → 한 사람 20개는 열흘쯤 · 100개는 이웃 다섯 명 넘게 함께해야 차요 */
const XT_FROM = Date.UTC(2026, 11, 23, 9), XT_TO = Date.UTC(2027, 0, 20, 15);
const xtOn = () => !!process.env.TEST_XT || (Date.now() >= XT_FROM && Date.now() < XT_TO);
const xtOf = () => { const x = V.xt && typeof V.xt === 'object' ? V.xt : (V.xt = {}); if (!x.o || typeof x.o !== 'object') x.o = {}; return x; };
/* 🎄 12-26 조돌맹 「은비땅 아이디는 트리 치장 걸고 떼고 하루 제한 없게」 · 이름으로 (XT_FREE) · 화면엔 「하루 제한 없음」 */
const XT_FREE0 = new Set(['은비땅']), XT_FS = new WeakSet();
const XT_FREE = { has: n => XT_FREE0.has(n) || !!(process.env.TEST_XT_FREE && String(n || '').startsWith(process.env.TEST_XT_FREE)) };
const xtFree = (me) => !!(me && (me.admin || XT_FREE.has(me.name)));
/* 🎄 12-26 「가진 장식이 다 안 떠서 못 걸어요」: 창고(s.sto.xo)에 맡긴 장식도 트리 창에 같이 보여요 · 걸 때 가방에 없으면 창고에서 하나 꺼내 걸어요 */
const xtMine = s => { const o = Object.assign({}, s && s.xto && typeof s.xto === 'object' ? s.xto : {}); const w = s && s.sto && s.sto.xo && typeof s.sto.xo === 'object' ? s.sto.xo : {}; for (const k in w) if ((w[k] | 0) > 0) o[k] = (o[k] | 0) + (w[k] | 0); return o; };
function xtPull(s, o, k) { if ((o[k] | 0) > 0) return; const w = stoOf(s).xo; if ((w[k] | 0) < 1) return; w[k]--; if (!w[k]) delete w[k]; o[k] = 1; }
const xtPub = (s) => { const x = xtOf(); return { t: 'xt', on: xtOn() ? 1 : 0, o: x.o, sd: x.sd || '', done: x.done ? 1 : 0, mine: xtMine(s), td: s && s.xtd && s.xtd.d === kstDay() ? s.xtd.n | 0 : 0, tdm: XT_FS.has(s) ? 0 : XT_DAY }; };
/* 🎅 12-24 산타 썰매 (client santaSlot 같은 식 · H2 같은 해시): 소장품 기간에 20분마다 60% · 지나간 뒤 3분 동안 소장품 ×4 · 트리 장식 ×2 (하루 몫은 그대로) */
const SANTA_SL = 20 * 60e3, SANTA_B = 3 * 60e3, SANTA_XC = 4, SANTA_XT = 2;
/* 🐉 12-25 안개 용이 지나간 뒤 3분 (조돌맹 「용이 지나가면 뭔가 효과」 · 화면 surpTick과 같은 시각 씨앗 · DRG_SL 30분 · 55%) · 옛 찌 · 염색약이 DRG_X배 잘 걸려요 · 시험 서버 TEST_DRG=1이면 늘 */
const DRG_SL = 30 * 60e3, DRG_B = 3 * 60e3, DRG_X = 3;
const dragonOn = (now = Date.now()) => { if (process.env.TEST_DRG) return true; const ds = Math.floor(now / DRG_SL); if (!(H2s(ds, 7, 31) < .55)) return false; const d0 = ds * DRG_SL + H2s(ds, 8, 31) * (DRG_SL - 16000 - 60e3); return now >= d0 && now < d0 + DRG_B; };
const santaOn = (now = Date.now()) => { if (process.env.TEST_SANTA) return true; if (!xcOn()) return false; const ss = Math.floor(now / SANTA_SL); if (!(H2s(ss, 4, 77) < .6)) return false; const s0 = ss * SANTA_SL + Math.floor(H2s(ss, 3, 77) * (SANTA_SL - SANTA_B - 60e3)); return now >= s0 && now < s0 + SANTA_B; };
/* 🌉 12-25 물결 큰 다리 (조돌맹 「돈으로 짓지 않게 · 리치맨 혼자 못 끝내게」 · 운영자 스위치 V.brg.on · 처음엔 꺼져 있어요)
   손으로 낚을 때(서버가 고른 물고기) BRG_P로 떠내려온 판자 s.brp (최대 BRG_HOLD) · 'brg_put' 한 사람 하루 BRG_DAY개까지 보태요 (s.brd)
   단계 BRG_ST [판자 수, 서로 다른 이웃 수] 5단계 · 판자가 다 차도 사람 수가 모자라면 같은 사람 판자는 더 안 받아요 · 다 지으면 먼 동쪽 큰길 끝 → 화산섬 · 숫자 · 순위 · 골드 없음 */
const BRG_ST = [[12, 3], [16, 3], [20, 4], [25, 4], [30, 5]], BRG_P = 1 / 25, BRG_HOLD = 6, BRG_DAY = 2;
function brgOf() { if (!V) return null; const b = V.brg && typeof V.brg === 'object' ? V.brg : (V.brg = { on: !!process.env.TEST_BRG, st: 0, c: 0, w: {}, all: [] }); b.st = Math.max(0, Math.min(BRG_ST.length, b.st | 0)); b.c = b.c | 0; b.w = b.w && typeof b.w === 'object' ? b.w : {}; b.all = Array.isArray(b.all) ? b.all : []; return b; }
function brgPub(s) { const b = brgOf(); if (!b) return null; const q = BRG_ST[b.st] || [0, 0], d = kstDay(), bd = s && s.brd && s.brd.d === d ? s.brd.n | 0 : 0;
  return { t: 'brg', on: b.on ? 1 : 0, st: b.st, n: BRG_ST.length, c: b.c, need: q[0], m: q[1], wn: Object.keys(b.w), all: b.all.slice(0, 60), done: b.done || 0, p: s ? s.brp | 0 : 0, td: bd, tdm: BRG_DAY, hold: BRG_HOLD }; }
function brgDrop(ws, me) {
  const b = brgOf(); if (!b || !b.on || b.st >= BRG_ST.length) return; const s = me.save; if (!s) return; if ((s.brp | 0) >= BRG_HOLD) return;
  if (Math.random() >= (process.env.TEST_BRG && /^다리/.test(me.name) ? 1 : BRG_P)) return;
  s.brp = (s.brp | 0) + 1; queueSave(me.key, s); send(ws, { t: 'brp', p: s.brp, hold: BRG_HOLD });
}
/* ---------- 🏁 12-25 탈것 경주 트랙 (조돌맹 「탈것 경주 재밌겠네」): 바람 들판 남쪽 · 출발선 → 깃발 차례로 → 다시 출발선
   기록은 모두 · 탈것마다 1등 · 걸어서도 · 돈 · 뽑기권 없음 · 같이 출발(4초 안에 누르면 한 묶음) · client RACE_G와 같은 자리 ---------- */
const RACE_G = [[530, 62], [542, 61], [554, 61], [566, 62], [572, 66], [570, 72], [558, 75], [546, 75], [534, 75], [524, 71], [524, 65]], RACE_R = 32;
const RACE_PATH = (() => { let L = 0; for (let i = 0; i < RACE_G.length; i++) { const a = RACE_G[i], b = RACE_G[(i + 1) % RACE_G.length]; L += Math.hypot(a[0] - b[0], a[1] - b[1]) * 16; } return Math.max(200, L - RACE_G.length * RACE_R * 1.6); })();
const RACE_SPD = [.7, 1.2, 1.45, 1.75, 2.1, 2.5, 3, 3.2], RACE_WAIT = 4000, RACE_TOP = 30;
const RACEG = new Map();
function raceOf() { if (!V) return null; V.race = V.race && typeof V.race === 'object' ? V.race : {}; const R = V.race; R.a = R.a && typeof R.a === 'object' ? R.a : {}; R.r = R.r && typeof R.r === 'object' ? R.r : {}; return R; }
function raceSpd(s, id) { if (!id) return 1; const r = rideOf(s); if (!r.own[id]) return 0; const sk = RIDE_SKY.find(q => q[0] === id); if (sk) return sk[2]; const d = RIDES.find(q => q[0] === id); if (!d) return 0; return (RACE_SPD[d[1]] || 1) * (1 + .04 * Math.max(0, (r.own[id] | 0) - 1)); }
function racePub(s, nm) { const R = raceOf(); if (!R) return { t: 'race', a: [], r: {} }; const a = Object.entries(R.a).map(([n, v]) => [n, v[0], v[1]]).sort((x, y) => x[1] - y[1]).slice(0, RACE_TOP); return { t: 'race', a, r: R.r, my: R.a[nm] || null }; }
function raceMsg(ws, me, m) {
  const s = me.save; if (!s || !V) return; const now = Date.now(), R = raceOf();
  if (m.t === 'race_get') return send(ws, racePub(s, me.name));
  if (m.t === 'race_go') { if (now - (me.rcT || 0) < 1500) return; me.rcT = now;
    const id = typeof m.id === 'string' ? m.id.slice(0, 20) : ''; if (id && !raceSpd(s, id)) return send(ws, { t: 'race_no', w: '그 탈것이 없어요' });
    const [gx, gy] = RACE_G[0]; if (Math.hypot(me.x - (gx * 16 + 8), me.y - (gy * 16 + 8)) > 16 * 7) return send(ws, { t: 'race_no', w: '출발선 곁에서 출발해요' });
    let g = null; for (const [k, v] of RACEG) { if (now - v.at > 6e5) RACEG.delete(k); else if (v.at > now + 600 && !g) g = v; }
    if (!g) { g = { id: (now % 1e8).toString(36) + Math.random().toString(36).slice(2, 5), at: now + RACE_WAIT, n: me.name, mem: new Set(), L: [] }; RACEG.set(g.id, g); broadcast({ t: 'race_open', g: g.id, n: me.name, in: RACE_WAIT }, ws); }
    g.mem.add(me.key); me.rc = { g: g.id, at: g.at, id };
    return send(ws, { t: 'race_at', g: g.id, in: g.at - now, id, n: g.mem.size }); }
  if (m.t === 'race_end') { const rc = me.rc; me.rc = null; if (!rc || rc.g !== m.g) return; const g = RACEG.get(rc.g), el = now - rc.at, ms = Math.round(Number(m.ms) || 0);
    if (!(ms > 0) || Math.abs(ms - el) > 2500 || el > 6e5) return send(ws, { t: 'race_no', w: '기록이 맞지 않아요' });
    const [gx, gy] = RACE_G[0]; if (Math.hypot(me.x - (gx * 16 + 8), me.y - (gy * 16 + 8)) > 16 * 8) return send(ws, { t: 'race_no', w: '출발선으로 돌아와야 끝나요' });
    const sp = raceSpd(s, rc.id), min = RACE_PATH / (62 * Math.max(1, sp) * 1.9 * 1.1 + 80) * 1000; if (sp <= 0 || ms < min) { susNote(me, '경주 기록이 너무 빨라요 ' + ms + 'ms · ' + (rc.id || '걸어서')); return send(ws, { t: 'race_no', w: '기록이 맞지 않아요' }); }
    const res = { t: 'race_done', ms, id: rc.id }, my = R.a[me.name]; if (!my || ms < my[0]) { R.a[me.name] = [ms, rc.id, now]; res.pb = 1; }
    const rk = rc.id || 'walk', rr = R.r[rk]; if (!rr || ms < rr[1]) { R.r[rk] = [me.name, ms, now]; res.rr = 1; }
    const all = Object.values(R.a).map(v => v[0]).sort((a, b) => a - b); res.rank = all.indexOf(R.a[me.name][0]) + 1; res.of = all.length; vMark();
    if (g) { g.L.push([me.name, ms, rc.id]); if (g.L.length > 1 || g.mem.size > 1) { const o = { t: 'race_res', g: g.id, L: g.L, n: g.mem.size }; for (const [w2, p2] of players) if (g.mem.has(p2.key)) send(w2, o); } }
    if (res.rank === 1 && res.pb) { broadcast({ t: 'big', g: 2, text: '🏁 ' + me.name + ' 님이 경주 트랙 새 기록 · ' + (ms / 1000).toFixed(2) + '초' }); }
    return send(ws, Object.assign(res, racePub(s, me.name), { t: 'race_done' })); }
  if (m.t === 'race_quit') { const rc = me.rc; me.rc = null; const g = rc && RACEG.get(rc.g); if (g) g.mem.delete(me.key); }
}
function brgMsg(ws, me, m) {
  const s = me.save; if (!s) return; const b = brgOf(); if (!b) return;
  if (m.t === 'brg_get') { send(ws, brgPub(s)); return; }
  if (m.t !== 'brg_put') return; const now = Date.now(); if (now - (me.brgT || 0) < 700) return; me.brgT = now;
  const no = t => send(ws, Object.assign(brgPub(s), { note: t }));
  if (!b.on) return no('다리 공사는 아직 시작하지 않았어요'); if (b.st >= BRG_ST.length) return no('다리는 이미 다 지었어요');
  if ((s.brp | 0) < 1) return no('보탤 판자가 없어요 · 손으로 낚시하다 보면 가끔 떠내려온 판자가 걸려요');
  const d = kstDay(); s.brd = s.brd && s.brd.d === d ? s.brd : { d, n: 0 }; if (s.brd.n >= BRG_DAY && !me.admin) return no('오늘은 판자를 ' + BRG_DAY + '개 보탰어요 · 내일 또 보태 주세요');
  const [need, ppl] = BRG_ST[b.st]; if (b.c >= need && b.w[me.name]) return no('판자는 다 모였어요 · 다른 이웃의 손길이 필요해요');
  s.brp--; s.brd.n++; b.c++; b.w[me.name] = 1; if (!b.all.includes(me.name)) b.all.push(me.name); queueSave(me.key, s);
  let up = false; if (b.c >= need && Object.keys(b.w).length >= ppl) { b.st++; b.c = 0; b.w = {}; up = true; if (b.st >= BRG_ST.length) b.done = now; }
  vMark(); for (const [w2, o] of players) { if (o.save && w2 !== ws) send(w2, brgPub(o.save)); }
  send(ws, Object.assign(brgPub(s), { put: 1 }));
  if (up) broadcast({ t: 'big', g: 3, text: b.st >= BRG_ST.length ? '🌉 물결 큰 다리가 다 지어졌어요 · 이제 걸어서 화산섬까지 가요' : '🌉 물결 큰 다리가 ' + b.st + '단계까지 이어졌어요' });
}
/* 🏞️ 12-25 모두의 물가 (조돌맹 「처음 샘 다음 낚시터는 모두 같이 · 돈보다 재료 · 컨셉 · 물고기 이름까지 함께」 · 운영자 스위치 V.mp.on · 처음엔 꺼져 있어요)
   자리 MP_BOX (처음 마을 북쪽 · 달빛 호수 오른쪽 풀밭) · 안개는 처음 샘을 연 이웃 1명마다 한 겹 걷혀요 (6겹)
   ph 0 안개 · 1 짓기 + 물고기 · 물가 이름 내기 · 2 투표 · 3 다 지음(물고기 묶음은 투표 결과로 Claude가 표에 붙여요)
   짓기 시작: 최근 2주 안에 들어온 이웃(운영자 빼고) 모두가 처음 샘을 열면 저절로 1단계 · 운영자는 「다음 단계」로 언제든
   재료 MP_MAT (조약돌 · 수초 · 고운 모래 · 묘목) 손으로 낚을 때 MP_P · 하루 MP_MDAY개 · 짓기는 하루 MP_BDAY칸 · 물 파기 · 풀로 되돌리기는 재료 없이 · 내가 놓은 칸만 24시간 안에 되돌려요
   물고기 이름: 한 사람 MP_FN개 · 2~10글자 · 종류 낱말 하나 (붕어 · 잉어 …) · 운영자가 확인해야 투표에 올라요 · 투표는 한 사람 MP_VOTE표 · 물가 이름은 한 사람 하나 · 한 표 */
const MP_BOX = [36, 5, 77, 14], MP_MAT = ['st', 'wd', 'sd', 'sp'], MP_P = 1 / 25, MP_MDAY = 6, MP_BDAY = 12, MP_WMAX = 300, MP_FN = 3, MP_VOTE = 5;
const MP_K = { w: null, g: null, p: 'st', s: 'sd', r: 'wd', t: 'sp', f: 'sp' };
const MP_KIND = /붕어|잉어|메기|송어|연어|쏘가리|가물치|피라미|미꾸라지|송사리|은어|빙어|뱀장어|장어|가오리|해마|문어|오징어|해파리|상어|고래|참치|고등어|복어|개복치|아귀|돔|우럭|농어|광어|가자미|숭어|청어|정어리|금붕어|비단잉어|철갑상어|산천어|열목어|꺽지|버들치|각시붕어|납자루|망둥어|새우|게|가재|거북|용|물고기|피쉬/;
function mpOf() { if (!V) return null; const m = V.mp && typeof V.mp === 'object' ? V.mp : (V.mp = { on: !!process.env.TEST_MP, ph: process.env.TEST_MP ? 1 : 0 }); m.ph = Math.max(0, Math.min(3, m.ph | 0)); m.c = m.c && typeof m.c === 'object' ? m.c : {}; m.fp = Array.isArray(m.fp) ? m.fp : []; m.np = Array.isArray(m.np) ? m.np : []; m.vt = m.vt && typeof m.vt === 'object' ? m.vt : {}; m.nv = m.nv && typeof m.nv === 'object' ? m.nv : {}; m.seen = m.seen && typeof m.seen === 'object' ? m.seen : {}; m.q = m.q | 0; return m; }
const mpFog = () => { const P = (V && V.pave && V.pave.e13) || []; return Math.min(6, P.length); };
function mpRecent() { const m = mpOf(); if (!m) return []; const t0 = Date.now() - 14 * 864e5; return Object.keys(m.seen).filter(k => m.seen[k] >= t0 && !ADMINS.has(k)); }
function mpReady() { const R = mpRecent(), P = (V && V.pave && V.pave.e13) || []; return R.length > 0 && R.every(k => P.includes(k)); }
function mpSeen(key) { const m = mpOf(); if (!m) return; m.seen[key] = Date.now(); if (m.on && m.ph === 0 && mpReady()) { m.ph = 1; m.go = Date.now(); vMark(); broadcast({ t: 'big', g: 3, text: '🏞️ 마을 사람 모두가 처음 샘에 닿았어요 · 이제 모두의 물가를 함께 지어요' }); mpBroadcast(); } }
function mpPub(s, key, full) { const m = mpOf(); if (!m) return null; const d = kstDay(), wn = Object.values(m.c).filter(v => v[0] === 'w').length;
  const o = { t: 'mp', on: m.on ? 1 : 0, ph: m.ph, fz: m.fz || undefined, pn: m.pn || undefined, fog: mpFog(), wn, wmax: MP_WMAX, rec: mpRecent().length, rdy: (V.pave && V.pave.e13 || []).filter(k => mpRecent().includes(k)).length };
  if (full) { o.c = m.c; o.fp = m.fp.filter(f => f.ok || f.by === (s && s.__n) || full === 'adm').map(f => ({ id: f.id, n: f.n, by: f.by, ok: f.ok ? 1 : 0, v: m.ph >= 2 ? Object.values(m.vt).filter(L => L.includes(f.id)).length : undefined })); o.np = m.np.map(f => ({ id: f.id, n: f.n, by: f.by, v: m.ph >= 2 ? Object.values(m.nv).filter(x => x === f.id).length : undefined })); }
  if (s) { o.mat = Object.assign({ st: 0, wd: 0, sd: 0, sp: 0 }, s.mpm || {}); o.md = s.mpd && s.mpd.d === d ? s.mpd.n | 0 : 0; o.mdm = MP_MDAY; o.bd = s.mpb && s.mpb.d === d ? s.mpb.n | 0 : 0; o.bdm = MP_BDAY; o.myv = key ? (m.vt[key] || []) : []; o.mynv = key ? m.nv[key] || 0 : 0; }
  return o; }
function mpBroadcast(cell) { for (const [w2, o] of players) if (o.save) send(w2, cell ? Object.assign(mpPub(o.save, o.key), { cell }) : mpPub(o.save, o.key)); }
function mpDrop(ws, me) {
  const m = mpOf(); if (!m || !m.on || m.ph >= 3) return; const s = me.save; if (!s) return; const d = kstDay(); s.mpd = s.mpd && s.mpd.d === d ? s.mpd : { d, n: 0 }; if (s.mpd.n >= MP_MDAY) return;
  if (Math.random() >= (process.env.TEST_MP && /^물가/.test(me.name) ? 1 : MP_P)) return;
  const k = MP_MAT[(Math.random() * 4) | 0]; s.mpm = Object.assign({ st: 0, wd: 0, sd: 0, sp: 0 }, s.mpm || {}); s.mpm[k] = Math.min(99, (s.mpm[k] | 0) + 1); s.mpd.n++; queueSave(me.key, s); send(ws, { t: 'mpm', k, mat: s.mpm });
}
function mpMsg(ws, me, msg) {
  const s = me.save; if (!s) return; const m = mpOf(); if (!m) return; s.__n = me.name;
  const no = t => send(ws, Object.assign(mpPub(s, me.key), { note: t }));
  if (msg.t === 'mp_get') { send(ws, mpPub(s, me.key, me.admin ? 'adm' : 1)); delete s.__n; return; }
  const now = Date.now(); if (now - (me.mpT || 0) < 400) return; me.mpT = now; delete s.__n;
  if (!m.on) return no('모두의 물가는 아직 안개 속이에요');
  if (msg.t === 'mp_put') {
    if (m.ph !== 1 && m.ph !== 2) return no(m.ph === 0 ? '아직 안개가 걷히지 않았어요' : '물가는 다 지어졌어요');
    const x = msg.x | 0, y = msg.y | 0, k = String(msg.k || ''); if (!(k in MP_K)) return; if (x < MP_BOX[0] || x > MP_BOX[2] || y < MP_BOX[1] || y > MP_BOX[3]) return no('모두의 물가 땅 안에서만 지어요');
    const key = x + ',' + y, cur = m.c[key]; const d = kstDay(); s.mpb = s.mpb && s.mpb.d === d ? s.mpb : { d, n: 0 };
    if (cur && cur[1] !== me.name) return no(cur[1] + ' 님이 지은 칸이에요');
    if (cur && cur[0] === k) return;
    if (s.mpb.n >= MP_BDAY && !me.admin) return no('오늘은 ' + MP_BDAY + '칸을 지었어요 · 내일 또 함께해요');
    if (k === 'w' && Object.values(m.c).filter(v => v[0] === 'w').length >= MP_WMAX) return no('물 칸은 ' + MP_WMAX + '칸까지예요');
    const need = MP_K[k]; s.mpm = Object.assign({ st: 0, wd: 0, sd: 0, sp: 0 }, s.mpm || {});
    if (need && (s.mpm[need] | 0) < 1) return no('재료가 모자라요 · 손으로 낚시하다 보면 가끔 걸려요');
    if (cur && MP_K[cur[0]] && now - cur[2] < 864e5) s.mpm[MP_K[cur[0]]] = Math.min(99, (s.mpm[MP_K[cur[0]]] | 0) + 1);
    if (need) s.mpm[need]--; s.mpb.n++; m.c[key] = [k, me.name, now]; vMark(); queueSave(me.key, s); mpBroadcast([key, m.c[key]]); return;
  }
  if (msg.t === 'mp_undo') { const key = (msg.x | 0) + ',' + (msg.y | 0), cur = m.c[key]; if (!cur) return; if (cur[1] !== me.name && !me.admin) return no('내가 지은 칸만 되돌려요');
    if (now - cur[2] > 864e5 && !me.admin) return no('지은 지 하루가 지난 칸은 그대로 둬요');
    if (MP_K[cur[0]]) { s.mpm = Object.assign({ st: 0, wd: 0, sd: 0, sp: 0 }, s.mpm || {}); s.mpm[MP_K[cur[0]]] = Math.min(99, (s.mpm[MP_K[cur[0]]] | 0) + 1); queueSave(me.key, s); }
    delete m.c[key]; vMark(); mpBroadcast([key, null]); return; }
  if (msg.t === 'mp_fish') { if (m.ph !== 1) return no('물고기 이름은 짓는 동안 내요'); const n = String(msg.n || '').replace(/\s+/g, ' ').trim();
    if (n.length < 2 || n.length > 10 || /[<>"'&]/.test(n)) return no('이름은 2~10글자로 지어요'); if (!MP_KIND.test(n)) return no('붕어 · 잉어 · 메기 같은 물고기 종류 낱말을 하나 넣어 주세요 (그림이 이름으로 그려져요)');
    if (m.fp.filter(f => f.by === me.name).length >= MP_FN) return no('물고기 이름은 한 사람 ' + MP_FN + '개까지예요'); if (m.fp.some(f => f.n === n)) return no('이미 있는 이름이에요');
    m.fp.push({ id: ++m.q, n, by: me.name, ok: me.admin ? 1 : 0, t: now }); vMark(); send(ws, Object.assign(mpPub(s, me.key, me.admin ? 'adm' : 1), { note: me.admin ? '물고기 이름을 올렸어요' : '물고기 이름을 냈어요 · 운영자가 확인하면 투표에 올라요' })); return; }
  if (msg.t === 'mp_fdel') { const i = m.fp.findIndex(f => f.id === (msg.id | 0) && (f.by === me.name || me.admin)); if (i < 0 || m.ph > 1 && !me.admin) return; m.fp.splice(i, 1); vMark(); send(ws, mpPub(s, me.key, me.admin ? 'adm' : 1)); return; }
  if (msg.t === 'mp_name') { if (m.ph !== 1) return no('물가 이름은 짓는 동안 내요'); const n = String(msg.n || '').replace(/\s+/g, ' ').trim(); if (n.length < 2 || n.length > 10 || /[<>"'&]/.test(n)) return no('이름은 2~10글자로 지어요');
    const f = m.np.find(q => q.by === me.name); if (f) f.n = n; else m.np.push({ id: ++m.q, n, by: me.name, t: now }); vMark(); send(ws, Object.assign(mpPub(s, me.key, me.admin ? 'adm' : 1), { note: '물가 이름을 냈어요' })); return; }
  if (msg.t === 'mp_vote') { if (m.ph !== 2) return no('투표는 2단계에서 해요'); const id = msg.id | 0;
    if (msg.w === 'n') { if (!m.np.some(f => f.id === id)) return; m.nv[me.key] = id; }
    else { const f = m.fp.find(q => q.id === id && q.ok); if (!f) return; const L = m.vt[me.key] || (m.vt[me.key] = []); const i = L.indexOf(id); if (i >= 0) L.splice(i, 1); else { if (L.length >= MP_VOTE) return no('물고기 투표는 ' + MP_VOTE + '표까지예요'); L.push(id); } }
    vMark(); send(ws, mpPub(s, me.key, me.admin ? 'adm' : 1)); return; }
}
const MP_DEF = ['물결 버들붕어', '모두의 잉어', '함께 메기', '첫 삽 송어', '조약돌 피라미', '수초 그늘 붕어', '모래톱 망둥어', '묘목 그늘 쏘가리', '돌길 송사리', '새 물가 은어', '갈대 숨바꼭질 미꾸라지', '물 붓기 날 잉어', '이웃 손 금붕어', '첫 물결 메기', '모두의 물가 큰 잉어'];
function mpFinal(p) { const vc = id => Object.values(p.vt).filter(L => L.includes(id)).length;
  const L = p.fp.filter(f => f.ok).map(f => [f, vc(f.id)]).sort((a, b) => b[1] - a[1] || a[0].id - b[0].id).slice(0, MPF_N);
  p.fz = Array.from({ length: MPF_N }, (_, i) => L[i] ? [L[i][0].n, L[i][0].by] : [MP_DEF[i], '']);
  const nv = id => Object.values(p.nv).filter(x => x === id).length, N = p.np.slice().sort((a, b) => nv(b.id) - nv(a.id) || a.id - b.id)[0]; p.pn = N ? N.n : '모두의 물가'; }
function mpAdm(m, ok) { const p = mpOf(); if (!p) return ok('마을 기록을 아직 못 읽었어요');
  if (m.on != null) p.on = !!m.on; if (m.next) { p.ph = Math.min(3, p.ph + 1); if (p.ph === 1 && !p.go) p.go = Date.now(); broadcast({ t: 'big', g: 3, text: ['', '🏞️ 모두의 물가를 함께 짓기 시작해요', '🏞️ 모두의 물가 · 물고기와 물가 이름 투표를 시작해요', '🏞️ 모두의 물가가 다 지어졌어요'][p.ph] }); }
  if (p.ph >= 3 && !p.fz) mpFinal(p);
  if (m.back) { p.ph = Math.max(0, p.ph - 1); if (p.ph < 3) { p.fz = null; p.pn = null; } } if (m.ok) { const f = p.fp.find(q => q.id === (m.ok | 0)); if (f) f.ok = 1; } if (m.reset) { V.mp = null; mpOf(); }
  vMark(); mpBroadcast(); return ok('🏞️ 모두의 물가 · ' + (p.on ? ['안개', '짓기', '투표', '다 지음'][p.ph] : '꺼짐') + ' · 최근 2주 ' + mpRecent().length + '명 중 처음 샘 ' + ((V.pave && V.pave.e13 || []).filter(k => mpRecent().includes(k)).length) + '명'); }
/* ---------- 🎆 12-25 새해 불꽃 (조돌맹 「진행」 · 크리스마스 트리처럼 함께): 손으로 낚을 때 가끔 「불꽃 씨앗」 (하루 NY_DAY) → 축제 광장 불꽃 통에 넣어요 · 넣은 사람마다 자기 색
   새해 0시(NY_AT)에 모인 씨앗만큼 마을 하늘에 불꽃 · 돈 · 뽑기권 없음 · 넣은 사람은 칭호 t_ny27 · client NY_AT 같은 시각 ---------- */
const NY_AT = Date.UTC(2026, 11, 31, 15), NY_P = 1 / 18, NY_DAY = 8, NY_HOLD = 40, NY_SHOW = 150e3;
function nyOf() { if (!V) return null; V.ny = V.ny && typeof V.ny === 'object' ? V.ny : {}; const y = V.ny; y.l = y.l && typeof y.l === 'object' ? y.l : {}; return y; }
const nyAt = () => { const y = V && V.ny; return y && y.at ? y.at : NY_AT; };
const nyOn = () => !!process.env.TEST_NY || Date.now() < nyAt();
function nyList() { const y = nyOf(); return y ? Object.entries(y.l).map(([n, v]) => [n, v[0] | 0, v[1] | 0]) : []; }
function nyPub(s) { const d = kstDay(), dd = s && s.nyd && s.nyd.d === d ? s.nyd.n | 0 : 0; return { t: 'ny', at: nyAt(), now: Date.now(), on: nyOn() ? 1 : 0, mine: s ? s.nys | 0 : 0, td: dd, tdm: NY_DAY, l: nyList() }; }
/* ---------- 🐟 12-25 이달의 큰 물고기 (조돌맹 「다 해」 · 함께하는 것): 달마다 잔잔한 연못 깊은 곳에 아주 큰 물고기 한 마리
   마을 누구든 손으로 한 마리 낚을 때마다 줄을 한 번 당겨요 (영웅 이상은 3번) · 한 사람 하루 MF_DAY번까지 · MF_N번 · 서로 다른 이웃 MF_P명이면 끌어올려요
   올라오면 그달 내내 연못가에 · 함께한 이웃 모두 칭호 t_mf 「함께 끌어올린 손」 · 몇 번 당겼는지는 어디에도 안 보여요 (이름만 · 많이 당긴 순서) · 돈 없음
   V.mf {m 'YYYY-MM', n, c:{이름: 수}, d:{이름: [날, 수]}, done, h:[[m, 이름 순서, 때]]} ---------- */
const MF_N = 1000, MF_P = 4, MF_DAY = 40;
const mfMonth = () => { const d = new Date(Date.now() + 9 * 3600e3); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };
function mfOf() { if (!V) return null; const v = V.mf && typeof V.mf === 'object' ? V.mf : (V.mf = {}); v.h = Array.isArray(v.h) ? v.h : []; const mm = mfMonth(); if (v.m !== mm) { v.m = mm; v.n = 0; v.c = {}; v.d = {}; v.done = 0; vMark(); } v.c = v.c || {}; v.d = v.d || {}; return v; }
const mfBy = v => Object.entries(v.c).sort((a, b) => b[1] - a[1]).map(q => q[0]);
function mfPub(nm) { const v = mfOf(); if (!v) return { t: 'mf' }; const d = kstDay(), q = v.d[nm]; return { t: 'mf', m: v.m, n: Math.min(v.n, MF_N), goal: MF_N, pp: MF_P, by: mfBy(v), done: v.done || 0, td: q && q[0] === d ? q[1] : 0, tdm: MF_DAY, h: v.h.slice(0, 6) }; }
function mfAdd(ws, me, fid) { const v = mfOf(); if (!v || v.done) return; const d = kstDay(), q = v.d[me.name] && v.d[me.name][0] === d ? v.d[me.name] : (v.d[me.name] = [d, 0]); if (q[1] >= MF_DAY) return;
  const k = Math.min(MF_DAY - q[1], fishRar(fid) >= 3 ? 3 : 1); q[1] += k; v.c[me.name] = (v.c[me.name] | 0) + k; v.n += k; vMark();
  const by = mfBy(v); if (v.n >= MF_N && by.length >= MF_P) { v.done = Date.now(); v.h.unshift([v.m, by, v.done]); v.h = v.h.slice(0, 12);
    for (const n of by) { const l = liveByKey(String(n).toLowerCase()); if (l && l[1].save) { if (!ownsCos(l[1].save, 't_mf')) { giveCos(l[1].save, ['t_mf']); queueSave(l[1].key, l[1].save); send(l[0], { t: 'cos_got', ids: ['t_mf'], quiet: 1 }); } } else { V.mfT = V.mfT || {}; V.mfT[String(n).toLowerCase()] = 1; } }
    broadcast({ t: 'big', g: 2, text: '🐟 이달의 큰 물고기를 마을이 함께 끌어올렸어요 · ' + by.join(' · ') }); for (const [w2, o] of players) if (w2.readyState === 1) send(w2, Object.assign(mfPub(o.name), { up: 1 })); return; }
  if (v.n >= MF_N) v.n = MF_N;   /* 줄은 다 당겼는데 이웃이 모자라요 → 다른 이웃이 한 번이라도 당기면 올라와요 */
  send(ws, mfPub(me.name)); if (v.n % 10 === 0) for (const [w2, o] of players) if (w2 !== ws && w2.readyState === 1) send(w2, Object.assign(mfPub(o.name), { upd: 1 })); }
function mfAdm(m, ok) { const v = mfOf(); if (!v) return ok('마을 기록을 아직 못 읽었어요'); if (m.full) { v.n = MF_N - 1; for (const n of ['시험이웃1', '시험이웃2', '시험이웃3']) v.c[n] = v.c[n] || 1; } if (m.reset) { V.mf = null; mfOf(); } vMark(); for (const [w2, o] of players) if (w2.readyState === 1) send(w2, mfPub(o.name)); return ok('🐟 이달의 큰 물고기 · ' + V.mf.n + ' / ' + MF_N + ' · 이웃 ' + Object.keys(V.mf.c).length + '명'); }
function nyDrop(ws, me) { if (!V || !nyOn()) return; const s = me.save; if (!s) return; const d = kstDay(); s.nyd = s.nyd && s.nyd.d === d ? s.nyd : { d, n: 0 };
  if (s.nyd.n >= NY_DAY || (s.nys | 0) >= NY_HOLD) return; if (Math.random() >= (process.env.TEST_NY && /^불꽃/.test(me.name) ? 1 : NY_P)) return;
  s.nyd.n++; s.nys = (s.nys | 0) + 1; queueSave(me.key, s); send(ws, { t: 'nys', n: s.nys }); }
function nyMsg(ws, me, m) { const s = me.save; if (!s || !V) return; const y = nyOf(); if (!y) return;
  if (m.t === 'ny_get') return send(ws, nyPub(s));
  if (m.t !== 'ny_put') return; const now = Date.now(); if (now - (me.nyT || 0) < 600) return; me.nyT = now;
  const no = w => send(ws, Object.assign(nyPub(s), { note: w }));
  if (!nyOn()) return no('올해 불꽃은 이미 하늘로 올라갔어요'); const have = s.nys | 0; if (have < 1) return no('넣을 불꽃 씨앗이 없어요 · 손으로 낚다 보면 가끔 걸려요');
  const k = m.n === 'all' ? have : Math.max(1, Math.min(have, m.n | 0 || 1)); const e = y.l[me.name] || (y.l[me.name] = [0, Math.max(0, Math.min(7, m.c | 0))]); if (m.c != null && e[0] === 0) e[1] = Math.max(0, Math.min(7, m.c | 0));
  e[0] += k; s.nys = have - k; let ti = null; if (!ownsCos(s, 't_ny27')) { const got = giveCos(s, ['t_ny27']); if (got.length) ti = 't_ny27'; } queueSave(me.key, s); vMark();
  send(ws, Object.assign(nyPub(s), { put: k, ti })); const L = nyList(); for (const [w2, o] of players) if (w2 !== ws && o.save) send(w2, { t: 'ny', at: nyAt(), now, on: 1, l: L, upd: 1 }); }
function nyAdm(m, ok) { const y = nyOf(); if (!y) return ok('마을 기록을 아직 못 읽었어요'); if (m.show) y.at = Date.now() + 15000; if (m.back) delete y.at; if (m.reset) { V.ny = null; nyOf(); }
  vMark(); const L = nyList(); broadcast({ t: 'ny', at: nyAt(), now: Date.now(), on: nyOn() ? 1 : 0, l: L, upd: 1 }); return ok('🎆 새해 불꽃 · 씨앗 ' + L.reduce((a, q) => a + q[1], 0) + '개 · ' + L.length + '명 · ' + (m.show ? '15초 뒤 미리 보기' : new Date(nyAt() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' '))); }
function xtDrop(ws, me) {
  if (!V || !xtOn()) return; const s = me.save; if (!s) return; const x = xtOf();
  const sp = (process.env.TEST_XT && /^트리별/.test(me.name)) ? 1 : Date.now() >= XT_STAR_LATE ? XT_STAR_P2 : XT_STAR_P;
  let k = null;
  if (!x.sd && Math.random() < sp) { k = 'star'; x.sd = me.name; vMark(); }
  else if (Math.random() < (process.env.TEST_XT && /^트리/.test(me.name) ? 1 : XT_P * (santaOn() ? SANTA_XT : 1))) { const w = XT_W.slice(0, 5), sum = w.reduce((a, b) => a + b, 0); let r = Math.random() * sum, t = 0; for (; t < 4; t++) { r -= w[t]; if (r < 0) break; } const L = XT_ORN.filter(q => q[1] + 1 === t); k = L[(Math.random() * L.length) | 0][0]; }
  if (!k) return; const o = s.xto && typeof s.xto === 'object' ? s.xto : (s.xto = {}); o[k] = Math.min(99, (o[k] | 0) + 1); queueSave(me.key, s);
  const tier = (XT_ORN.find(q => q[0] === k) || [0, -1])[1];
  send(ws, { t: 'xt_got', k, mine: o });
  if (k === 'star') { broadcast({ t: 'big', g: 5, text: '🎄 ' + me.name + ' 님이 물속에서 트리 꼭대기 별을 낚았어요' }); celeb(me, me.name + ' 님이 트리 꼭대기 별을 낚았어요', ws); }
  else if (tier >= 3) celeb(me, me.name + ' 님이 아주 귀한 트리 장식을 낚았어요', ws);
}
/* 🎁 12-24 크리스마스 소장품 · 선물 교환 (조돌맹 「돈으로 살 수 없는 선물 · 이브부터 보름 동안 낚시에서 크리스마스 치장 · 소장할 것 · 보관함」)
   12-24 0시 ~ 1-8 0시 KST · 손으로 낚은 서버가 고른 물고기에서 XC_P 1/25 · 한 사람 하루 XC_DAY 6개 · 등급 무게 XC_W
   소장품은 s.xc {id: 개수} (보존 목록) · 모자 4개(XC_HAT)는 치장으로 (이미 있으면 같은 등급 소장품으로) · 상점 · 뽑기에서 안 팔아요
   🎁 선물 교환: 12-26 0시 KST 전까지 소장품 하나를 포장해 트리 밑에 (V.xg.l [키, 이름, 소장품, 포장 색]) → 0시에 서버가 섞어 다른 이웃에게 (보낸 이 이름 없이) */
const XC = [['cookie', -1], ['cocoa', -1], ['pinec', -1], ['yarn', -1], ['rsock', -1],
  ['snowd', 0], ['canes', 0], ['bell', 0], ['mitts', 0], ['scarf', 0], ['h_xknit', 0],
  ['globe', 1], ['rudoll', 1], ['gifts', 1], ['soldier', 1], ['h_xtree', 1],
  ['mbox', 2], ['minivil', 2], ['sled', 2], ['h_xantler', 2],
  ['aglobe', 3], ['gdeer', 3], ['h_xstar', 3], ['sglobe', 4]];
const XC_HAT = new Set(XC.filter(q => /^h_/.test(q[0])).map(q => q[0]));
const XC_W = [55, 28, 12, 4, .9, .1], XC_P = 1 / 25, XC_DAY = 6, XC_FROM = Date.UTC(2026, 11, 23, 15), XC_TO = Date.UTC(2027, 0, 7, 15), XG_AT = Date.UTC(2026, 11, 25, 15);
const xcOn = () => !!process.env.TEST_XT || (Date.now() >= XC_FROM && Date.now() < XC_TO);
const xcOf = s => s.xc && typeof s.xc === 'object' ? s.xc : (s.xc = {});
const xgOf = () => { const g = V.xg && typeof V.xg === 'object' ? V.xg : (V.xg = {}); if (!Array.isArray(g.l)) g.l = []; return g; };
const xcPub = (s, key) => { const g = xgOf(), my = key ? g.l.find(e => e[0] === key) : null; return { t: 'xc', on: xcOn() ? 1 : 0, mine: s ? xcOf(s) : {}, my: my ? [my[2], my[3]] : null, td: s && s.xcd && s.xcd.d === kstDay() ? s.xcd.n | 0 : 0, tdm: XC_DAY, xg: { open: !g.done && Date.now() < XG_AT ? 1 : 0, n: g.l.length, at: XG_AT, done: g.done ? 1 : 0 } }; };
function xcDrop(ws, me) {
  if (!V || !xcOn()) return; const s = me.save; if (!s) return;
  const dd = kstDay(); if (!s.xcd || s.xcd.d !== dd) s.xcd = { d: dd, n: 0 };
  const test = process.env.TEST_XT && /^소장/.test(me.name);
  if ((s.xcd.n | 0) >= XC_DAY) return;
  if (!(test || Math.random() < XC_P * (santaOn() ? SANTA_XC : 1))) return;
  const sum = XC_W.reduce((a, b) => a + b, 0); let r = Math.random() * sum, t = 0; for (; t < XC_W.length - 1; t++) { r -= XC_W[t]; if (r < 0) break; }
  const L = XC.filter(q => q[1] + 1 === t); let k = L[(Math.random() * L.length) | 0][0];
  const cos = s.cos && typeof s.cos === 'object' ? s.cos : (s.cos = {}); const own = Array.isArray(cos.own) ? cos.own : [];
  if (XC_HAT.has(k) && own.includes(k)) { const L2 = L.filter(q => !XC_HAT.has(q[0])); k = L2[(Math.random() * L2.length) | 0][0]; }
  s.xcd.n = (s.xcd.n | 0) + 1;
  let hat = 0; if (XC_HAT.has(k)) { giveCos(s, [k]); hat = 1; } else { const o = xcOf(s); o[k] = Math.min(999, (o[k] | 0) + 1); }
  queueSave(me.key, s);
  send(ws, Object.assign(xcPub(s, me.key), { got: k, hat }));
  if (hat) send(ws, { t: 'cos_got', ids: [k], quiet: 1 });
  if (t >= 4) { broadcast({ t: 'big', g: 4, text: '🎁 ' + me.name + ' 님이 크리스마스 낚시에서 아주 귀한 소장품을 낚았어요' }); celeb(me, me.name + ' 님이 아주 귀한 크리스마스 소장품을 낚았어요', ws); }
}
async function xgGive(key, k, c) { return withLock(key, async () => { const s = await loadSave(key); if (!s) return; const o = xcOf(s); o[k] = Math.min(999, (o[k] | 0) + 1); s.xgr = [k, c, Date.now()]; queueSave(key, s); const l = liveByKey(key); if (l && l[1].save === s) send(l[0], Object.assign(xcPub(s, key), { xgot: [k, c] })); addMail(key, '🎁 트리 밑에서 누군가의 선물을 받았어요 · 보관함에 넣어 두었어요'); }).catch(e => console.error('xg', e.message)); }
function xgDeal(force) {
  if (!V) return; const g = xgOf(); if (g.done || (!force && Date.now() < XG_AT)) return; g.done = Date.now(); vMark();
  const L = g.l.slice(); if (!L.length) return;
  /* 서로 다른 사람에게 가게 섞어요 (한 사람뿐이면 자기 것이 돌아와요) */
  const idx = L.map((_, i) => i); for (let i = idx.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const to = idx.map((_, i) => idx[(i + 1) % idx.length]);
  for (let i = 0; i < idx.length; i++) { const from = L[idx[i]], rcv = L[to[i]]; xgGive(rcv[0], from[2], from[3]); }
  broadcast({ t: 'big', g: 3, text: '🎁 트리 밑 선물이 이웃들에게 하나씩 건너갔어요' });
}
setInterval(() => { try { xgDeal(false); } catch (e) { } }, 30000);
/* 📦 12-24 물결 창고 (조돌맹 「보관함 탭 말고 건물 같은 창고로 직접 가서 넣고 빼게」): s.sto {xc 소장품, xo 트리 장식, dc 내 땅 꾸밈} · 가방(s.xc · s.xto · farmOf(s).inv)과 서로 옮겨요
   'sto_get' · 'sto' {c, k, d 1 맡기기 / -1 꺼내기, n 개수 · k '*' = 그 칸 모두 (dc는 kf 1이면 추억만 · 0이면 추억 빼고)} → 'sto' {wh, xc, xo, inv} */
const stoOf = s => { const w = s.sto && typeof s.sto === 'object' ? s.sto : (s.sto = {}); for (const c of ['xc', 'xo', 'dc', 'cs']) if (!w[c] || typeof w[c] !== 'object') w[c] = {}; return w; };
/* 🎀 치장(cs)은 가진 채로 창고 선반에만 올려요 (가방 꾸미기 칸에서 안 보여요 · 입고 있는 건 못 맡겨요 · 가진 것 · 되팔기 · 거래는 그대로) */
const csWorn = (s, id) => !!(s.cos && s.cos.look && Object.values(s.cos.look).includes(id));
const stoSrc = (s, c) => c === 'xc' ? xcOf(s) : c === 'xo' ? (s.xto && typeof s.xto === 'object' ? s.xto : (s.xto = {})) : farmOf(s).inv;
const stoOk = (c, k) => c === 'xc' ? XC.some(q => q[0] === k) && !XC_HAT.has(k) : c === 'xo' ? XT_ORN.some(q => q[0] === k) : c === 'dc' ? !!ISL_OBJ[k] && !/^alof/.test(k) : false;
const stoPub = s => ({ t: 'sto', wh: stoOf(s), xc: xcOf(s), xo: s.xto || {}, inv: farmOf(s).inv });
function stoMsg(ws, me, m) {
  if (!V) return; const s = me.save; if (!s) return;
  if (m.t === 'sto_get') return send(ws, stoPub(s));
  return withLock(me.key, async () => {
    const now = Date.now(); if (now - (me.stoT || 0) < 150) return; me.stoT = now;
    if (m.c === 'cs') {
      const W3 = stoOf(s).cs, d1 = m.d === -1 ? -1 : 1, own = (s.cos && Array.isArray(s.cos.own)) ? s.cos.own : [];
      for (const k of Object.keys(W3)) if (!own.includes(k)) delete W3[k];
      const ids = m.k === '*' ? (d1 === 1 ? own.filter(k => !W3[k] && !csWorn(s, k) && !/^hc\d/.test(k)) : Object.keys(W3)) : [String(m.k || '')];
      let moved = 0;
      for (const k of ids) { if (!own.includes(k)) continue; if (d1 === 1) { if (W3[k] || csWorn(s, k)) continue; W3[k] = 1; moved++; } else if (W3[k]) { delete W3[k]; moved++; } }
      if (moved) queueSave(me.key, s);
      return send(ws, Object.assign(stoPub(s), { moved, d: d1, note: !moved && d1 === 1 && m.k !== '*' && csWorn(s, String(m.k)) ? '입고 있는 건 맡길 수 없어요' : undefined }));
    }
    const c = String(m.c || ''), d = m.d === -1 ? -1 : 1; if (!['xc', 'xo', 'dc'].includes(c)) return;
    const W2 = stoOf(s)[c], B = stoSrc(s, c), from = d === 1 ? B : W2, to = d === 1 ? W2 : B;
    const keys = m.k === '*' ? Object.keys(from).filter(k => stoOk(c, k) && (c !== 'dc' || (m.kf ? /^kf_/.test(k) : !/^kf_/.test(k)))) : [String(m.k || '')];
    let moved = 0;
    for (const k of keys) { if (!stoOk(c, k)) continue; const have = from[k] | 0; const n = m.k === '*' ? have : Math.max(1, Math.min(999, m.n | 0 || 1)); const q = Math.min(have, n); if (q <= 0) continue;
      from[k] = have - q; if (!from[k]) delete from[k]; to[k] = Math.min(9999, (to[k] | 0) + q); moved += q; }
    if (moved) queueSave(me.key, s);
    send(ws, Object.assign(stoPub(s), { moved, d }));
  }).catch(e => console.error('sto', e.message));
}
function xcMsg(ws, me, m) {
  if (!V) return; const s = me.save; if (!s) return;
  if (m.t === 'xc_get') return send(ws, xcPub(s, me.key));
  return withLock(me.key, async () => {
    const no = n => send(ws, Object.assign(xcPub(s, me.key), { note: n }));
    if (m.t === 'xg_deal') { if (!me.admin) return; xgDeal(true); return send(ws, xcPub(s, me.key)); }
    if (m.t !== 'xg_put') return; const g = xgOf();
    if (g.done || Date.now() >= XG_AT) return no('선물 교환은 끝났어요');
    const k = String(m.k || ''), c = Math.max(0, Math.min(5, m.c | 0)), o = xcOf(s);
    if (!XC.some(q => q[0] === k) || XC_HAT.has(k)) return no('소장품만 포장할 수 있어요');
    const old = g.l.findIndex(e => e[0] === me.key);
    if (old >= 0) { const e = g.l[old]; o[e[2]] = Math.min(999, (o[e[2]] | 0) + 1); g.l.splice(old, 1); }
    if ((o[k] | 0) < 1) { queueSave(me.key, s); vMark(); return no('보관함에 그 소장품이 없어요'); }
    o[k]--; if (!o[k]) delete o[k]; g.l.push([me.key, me.name, k, c, Date.now()]); queueSave(me.key, s); vMark();
    send(ws, Object.assign(xcPub(s, me.key), { ok: 1, put: [k, c] }));
  }).catch(e => console.error('xc', e.message));
}
function xtMsg(ws, me, m) {
  if (!V) return; const s = me.save; if (s && XT_FREE.has(me.name)) XT_FS.add(s); if (m.t === 'xt_get') return send(ws, xtPub(s));
  return withLock(me.key, async () => {
    if (!s) return; const now = Date.now(); if (now - (me.xtT || 0) < 500) return; me.xtT = now; const x = xtOf(), no = n => send(ws, Object.assign(xtPub(s), { note: n }));
    const i = m.s | 0; if (i < 0 || i >= XT_SLOTS) return;
    /* 12-24 떼기는 기간이 끝나도 언제든 (조돌맹 「떼고 싶을 때 떼어 가게」) · 꼭대기 별은 기간이 끝난 뒤에만 */
    if (m.t === 'xt_take') { const e = x.o[i]; if (!e || e[1] !== me.name) return no('내가 건 장식만 뗄 수 있어요'); if (e[0] === 'star' && xtOn()) return no('꼭대기 별은 그대로 두어요'); delete x.o[i]; const o = s.xto || (s.xto = {}); o[e[0]] = Math.min(99, (o[e[0]] | 0) + 1); queueSave(me.key, s); vMark(); for (const [w2, p] of players) if (w2.readyState === 1) send(w2, xtPub(p.save)); return; }
    if (!xtOn()) return no('트리는 지금 쉬고 있어요');
    const k = String(m.k || ''), o = s.xto && typeof s.xto === 'object' ? s.xto : (s.xto = {});
    if (XT_ORN.some(q => q[0] === k)) xtPull(s, o, k);
    if (!XT_ORN.some(q => q[0] === k) || (o[k] | 0) < 1) return no('가방에 그 장식이 없어요');
    if (x.o[i]) return no('누가 먼저 걸었어요 · 다른 자리에');
    if ((k === 'star') !== (i === 0)) return no(k === 'star' ? '별은 꼭대기에만 올려요' : '꼭대기는 별 자리예요');
    if (Object.values(x.o).filter(e => e[1] === me.name).length >= XT_MAX) return no('한 사람은 ' + XT_MAX + '개까지 걸어요 · 이웃 자리도 남겨 둬요');
    const dd = kstDay(); if (!s.xtd || s.xtd.d !== dd) s.xtd = { d: dd, n: 0 }; if (!xtFree(me) && (s.xtd.n | 0) >= XT_DAY) return no('오늘은 ' + XT_DAY + '개를 걸었어요 · 내일 또 걸어요 (이웃 자리도 남겨 둬요)');
    s.xtd.n = (s.xtd.n | 0) + 1;
    o[k]--; if (!o[k]) delete o[k]; x.o[i] = [k, me.name, now]; queueSave(me.key, s); vMark();
    const n = Object.keys(x.o).length;
    for (const [w2, p] of players) if (w2.readyState === 1) send(w2, Object.assign(xtPub(p.save), w2 === ws ? { ok: i } : {}, [30, 60, 100].includes(n) ? { ms: n } : {}));
    if (n >= 100 && !x.done) {
      x.done = now; vMark(); broadcast({ t: 'big', g: 4, text: '🎄 마을 트리에 장식 100개가 걸렸어요 · 함께 꾸민 이웃 모두 고마워요' });
      const names = [...new Set(Object.values(x.o).map(e => e[1]))];
      for (const nm of names) { const key = tkKeyOf(nm); if (!key) continue; tkGift(key, XT_TK, '🎄 마을 트리를 함께 꾸몄어요'); giveCosTo(key, ['t_xmas']).catch(() => { }); }
    }
  }).catch(e => console.error('xt', e.message));
}
/* 🌳 12-24 마을 나무마다 장식 (조돌맹 「어떤 나무에든 걸고 · 누가 걸었는지 · 떼고 싶을 때 떼어 가게」)
   V.tor {"x,y": [[장식, 이름, 때]]} · 나무 하나 TOR_N 3개 · 한 사람 나무 하나에 1개 · 하루 몫은 광장 트리와 같이(s.xtd · XT_DAY) · 한 사람 TOR_MAX 40그루 · 별은 광장 트리에만
   'tor_get' → 'tor' {o, td, tdm, mine} · 'tor_put' {k, o} · 'tor_take' {k} → 모두에게 'toru' {k, v} · 떼기는 언제든 */
const TOR_N = 3, TOR_MAX = 40, TOR_CAP = 4000;
const torOf = () => (V.tor && typeof V.tor === 'object') ? V.tor : (V.tor = {});
const torPub = s => ({ t: 'tor', o: torOf(), td: s && s.xtd && s.xtd.d === kstDay() ? s.xtd.n | 0 : 0, tdm: XT_FS.has(s) ? 0 : XT_DAY, mine: xtMine(s) });
function torMsg(ws, me, m) {
  if (!V) return; const s = me.save; if (s && XT_FREE.has(me.name)) XT_FS.add(s); if (m.t === 'tor_get') return send(ws, torPub(s));
  return withLock(me.key, async () => {
    if (!s) return; const now = Date.now(); if (now - (me.torT || 0) < 400) return; me.torT = now;
    const T = torOf(), k = String(m.k || ''), no = n => send(ws, Object.assign(torPub(s), { note: n })); if (!/^\d{1,3},\d{1,3}$/.test(k)) return;
    const L = Array.isArray(T[k]) ? T[k] : [], o = s.xto && typeof s.xto === 'object' ? s.xto : (s.xto = {});
    if (m.t === 'tor_take') { const j = L.findIndex(e => e[1] === me.name); if (j < 0) return no('내가 건 장식만 뗄 수 있어요'); const e = L.splice(j, 1)[0]; if (L.length) T[k] = L; else delete T[k];
      o[e[0]] = Math.min(99, (o[e[0]] | 0) + 1); queueSave(me.key, s); vMark(); broadcast({ t: 'toru', k, v: T[k] || [] }); return send(ws, Object.assign(torPub(s), { took: e[0] })); }
    if (m.t !== 'tor_put') return; const id = String(m.o || '');
    if (!XT_ORN.some(q => q[0] === id) || id === 'star') return no('나무엔 트리 장식을 걸어요 · 별은 광장 트리 꼭대기에');
    xtPull(s, o, id);
    if ((o[id] | 0) < 1) return no('가방에 그 장식이 없어요');
    if (L.some(e => e[1] === me.name)) return no('이 나무엔 벌써 하나 걸었어요 · 다른 나무에도 걸어 봐요');
    if (L.length >= TOR_N) return no('이 나무엔 장식이 가득해요');
    if (!T[k] && Object.keys(T).length >= TOR_CAP) return no('마을 나무가 장식으로 가득해요');
    let mineN = 0; for (const v of Object.values(T)) if (Array.isArray(v) && v.some(e => e[1] === me.name)) mineN++; if (mineN >= TOR_MAX) return no('장식은 나무 ' + TOR_MAX + '그루까지 걸어요');
    const dd = kstDay(); if (!s.xtd || s.xtd.d !== dd) s.xtd = { d: dd, n: 0 }; if (!xtFree(me) && (s.xtd.n | 0) >= XT_DAY) return no('오늘은 장식을 ' + XT_DAY + '개 걸었어요 · 내일 또 걸어요');
    s.xtd.n = (s.xtd.n | 0) + 1; o[id]--; if (!o[id]) delete o[id]; L.push([id, me.name, now]); T[k] = L; queueSave(me.key, s); vMark();
    broadcast({ t: 'toru', k, v: L }); send(ws, Object.assign(torPub(s), { ok: k }));
  }).catch(e => console.error('tor', e.message));
}
/* ---------- 🍲 12-25 마을 큰 솥 (조돌맹 「진행」 · 함께하는 것): 축제 광장 솥에 이웃들이 가방 물고기를 한 마리씩 (한 사람 하루 POT_DAY)
   POT_N 마리 · 서로 다른 이웃 POT_P명이 모이면 국이 끓어요 → POT_FEAST 동안 곁에 온 이웃 누구나 한 그릇 · 넣은 물고기 종류 · 귀함에 따라 국 이름이 달라요
   돈 · 뽑기권 없음 · 다섯 번 먹으면 칭호 t_pot 「마을 솥 단골」 · V.pot {r, f:[[id, 이름]], st, fe, e:[이름], nm, h:[[r, 이름, 넣은 이웃, 먹은 수, 때]]} ---------- */
const POT_N = 12, POT_P = 3, POT_DAY = 2, POT_FEAST = 2 * 3600e3, POT_TI = 5;
function potOf() { if (!V) return null; V.pot = V.pot && typeof V.pot === 'object' ? V.pot : {}; const p = V.pot; p.r = p.r | 0 || 1; p.f = Array.isArray(p.f) ? p.f : []; p.e = Array.isArray(p.e) ? p.e : []; p.h = Array.isArray(p.h) ? p.h : []; p.st = p.st === 'feast' ? 'feast' : 'fill';
  if (p.st === 'feast' && Date.now() > (p.fe || 0)) { p.h.unshift([p.r, p.nm || '', [...new Set(p.f.map(q => q[1]))], p.e.length, p.fe]); p.h = p.h.slice(0, 6); p.r++; p.f = []; p.e = []; p.st = 'fill'; p.nm = ''; p.fe = 0; vMark(); }
  return p; }
function potName(f) { const ids = [...new Set(f.map(q => q[0]))], k = ids.length, top = Math.max(...f.map(q => fishRar(q[0]))); const base = k >= 10 ? '물결마을 잔치 국' : k >= 7 ? '알록달록 어죽' : k >= 4 ? '얼큰한 매운탕' : '맑은 생선국'; return (top >= 4 ? '전설 한 숟갈 ' : top >= 3 ? '귀한 ' : '') + base; }
function potPub(s) { const p = potOf(); const d = kstDay(), td = s && s.potd && s.potd.d === d ? s.potd.n | 0 : 0; return { t: 'pot', r: p.r, f: p.f, st: p.st, fe: p.fe || 0, now: Date.now(), e: p.e, nm: p.nm || '', h: p.h, n: POT_N, pp: POT_P, td, tdm: POT_DAY, eat: s ? s.pote | 0 : 0 }; }
function potBroadcast() { for (const [w2, o] of players) if (o.save && w2.readyState === 1) send(w2, potPub(o.save)); }
/* 🅿️ 12-26 탈것 주차장 (조돌맹 「땅도 넓은데 어딘가에 탈것 주차장」): 별빛 광장 풀밭 12칸 (index.html PARK)
   V.park {칸: [키, 이름, 탈것+★, 때]} · 한 사람 한 칸 (다른 칸에 세우면 옮겨요) · 가진 탈것만 · 세우면 내려요 · 7일 뒤 저절로 빠져요 · 돈 · 보상 없음 */
const PARK_N = 12, PARK_MS = 7 * 864e5;
function parkOf() { if (!V) return {}; const o = V.park && typeof V.park === 'object' ? V.park : (V.park = {}); const now = Date.now();
  for (const i of Object.keys(o)) { const e = o[i]; if (!Array.isArray(e) || !(+i >= 0 && +i < PARK_N) || now - (+e[3] || 0) > PARK_MS) delete o[i]; } return o; }
const parkPub = () => { const o = parkOf(), s = {}; for (const i in o) s[i] = [o[i][1], o[i][2], o[i][3]]; return { t: 'park', s }; };
function parkMsg(ws, me, m) {
  if (!V) return; const s = me.save; if (!s) return; const o = parkOf();
  if (m.t === 'park_get') return send(ws, parkPub());
  const now = Date.now(); if (now - (me.parkT || 0) < 700) return; me.parkT = now;
  const no = w => send(ws, Object.assign(parkPub(), { note: w }));
  const mine = Object.keys(o).find(i => o[i][0] === me.key);
  if (m.t === 'park_take') { if (mine == null) return no('세워 둔 탈것이 없어요'); const e = o[mine]; delete o[mine]; vMark();
    const r = rideOf(s), id = String(e[2] || '').replace(/\d+$/, ''); let on = '';
    if (m.ride && r.own[id]) { r.on = id; r.last = id; on = id; queueSave(me.key, s); }
    if (on) { lookChanged(ws, me); send(ws, { t: 'ride', ride: r }); }
    send(ws, Object.assign(parkPub(), { took: 1, on })); broadcast(parkPub(), ws); return; }
  if (m.t === 'park_put') { const i = m.i | 0; if (!(i >= 0 && i < PARK_N)) return; if (o[i] && o[i][0] !== me.key) return no('다른 이웃 탈것이 세워져 있어요');
    const r = rideOf(s), id = String(m.id || r.on || ''); const st = r.own[id] | 0; if (!st || !RIDES.some(q => q[0] === id)) return no('가진 탈것만 세울 수 있어요');
    if (mine != null) delete o[mine]; o[i] = [me.key, me.name, id + Math.min(5, st), now]; if (r.on === id) r.on = ''; r.last = id; queueSave(me.key, s); vMark();
    lookChanged(ws, me); send(ws, { t: 'ride', ride: r });
    send(ws, Object.assign(parkPub(), { put: i, off: 1 })); broadcast(parkPub(), ws); return; }
}
function potMsg(ws, me, m) {
  if (!V) return; const s = me.save; if (!s) return; const p = potOf(); if (!p) return;
  if (m.t === 'pot_get') return send(ws, potPub(s));
  const now = Date.now(); if (now - (me.potT || 0) < 800) return; me.potT = now; const no = w => send(ws, Object.assign(potPub(s), { note: w }));
  if (m.t === 'pot_eat') { if (p.st !== 'feast') return no('아직 국이 안 끓었어요'); if (p.e.includes(me.name)) return no('오늘 국은 벌써 한 그릇 먹었어요');
    p.e.push(me.name); s.pote = (s.pote | 0) + 1; let ti = null; if (s.pote >= POT_TI && !ownsCos(s, 't_pot')) { const got = giveCos(s, ['t_pot']); if (got.length) ti = 't_pot'; } queueSave(me.key, s); vMark();
    send(ws, Object.assign(potPub(s), { ate: 1, ti })); for (const [w2, o] of players) if (w2 !== ws && o.save && w2.readyState === 1) send(w2, Object.assign(potPub(o.save), { upd: 1 })); return; }
  if (m.t !== 'pot_put') return;
  return withLock(me.key, async () => {
    if (p.st !== 'fill') return no('국이 끓고 있어요 · 다 먹고 나면 다시 채워요'); const id = m.f | 0; if (!validFish(id)) return;
    const d = kstDay(); s.potd = s.potd && s.potd.d === d ? s.potd : { d, n: 0 }; if (s.potd.n >= POT_DAY && !me.admin) return no('오늘은 솥에 ' + POT_DAY + '마리 넣었어요 · 내일 또 넣어요');
    if (((s.inv || {})[id] | 0) < 1) return no('가방에 그 물고기가 없어요');
    const ppl = new Set(p.f.map(q => q[1])); if (p.f.length >= POT_N - 1 && ppl.size + (ppl.has(me.name) ? 0 : 1) < POT_P) return no('솥은 거의 찼어요 · 다른 이웃의 물고기가 더 필요해요');
    s.potd.n++; p.f.push([id, me.name]); await changeBag(me.key, { [id]: -1 }, null); queueSave(me.key, s);
    let done = false; if (p.f.length >= POT_N && new Set(p.f.map(q => q[1])).size >= POT_P) { p.st = 'feast'; p.fe = Date.now() + POT_FEAST; p.nm = potName(p.f); done = true; broadcast({ t: 'big', g: 2, text: '🍲 축제 광장 마을 솥에 ' + p.nm + '이(가) 끓었어요 · 두 시간 동안 누구나 한 그릇' }); }
    vMark(); send(ws, Object.assign(potPub(s), { put: id })); for (const [w2, o] of players) if (w2 !== ws && o.save && w2.readyState === 1) send(w2, Object.assign(potPub(o.save), { upd: 1, done: done ? 1 : 0 }));
  }).catch(e => console.error('pot', e.message));
}
function potAdm(m, ok) { const p = potOf(); if (!p) return ok('마을 기록을 아직 못 읽었어요'); if (m.fill) { while (p.f.length < POT_N) p.f.push([1 + (p.f.length % 5), ['시험이웃1', '시험이웃2', '시험이웃3'][p.f.length % 3]]); p.st = 'feast'; p.fe = Date.now() + POT_FEAST; p.nm = potName(p.f); } if (m.end) p.fe = 1; if (m.reset) V.pot = null; potOf(); vMark(); potBroadcast(); return ok('🍲 마을 솥 · ' + (V.pot ? (V.pot.st === 'feast' ? '끓는 중 · ' + V.pot.nm : '채우는 중 ' + V.pot.f.length + '/' + POT_N) : '')); }
/* ---------- ⛄ 12-25 마을 큰 눈사람 (조돌맹 「다 해 · 순서대로」 · 함께하는 것): 겨울(12~2월)에만 축제 광장에서
   눈덩이는 혼자서는 안 굴러가요 · 한 사람이 밀고 SNM_PAIR 안에 다른 이웃이 밀면 한 번 굴러가요 (몸통 SNM_B · 머리 SNM_H)
   다 굴리면 이웃마다 꾸밈 하나씩 (눈 · 코 · 단추 · 목도리 · 모자 · 나뭇가지 팔 · 한 사람 한 눈사람에 하나 · 하루 하나) · 다 붙이면 완성 → 광장에 겨울 내내 (SNM_KEEP개)
   밀기는 한 사람 하루 SNM_DAY번 (s.snmd) · 완성하면 함께한 이웃 모두 칭호 t_snm 「눈사람 친구」 · 돈 · 뽑기권 없음
   V.snm {r, b, h, w:[이름, 때], by:[이름], p:{조각: 이름}, pd:{이름: 날}, l:[[r, by, p, 때]]} ---------- */
const SNM_B = 6, SNM_H = 4, SNM_PAIR = 15e3, SNM_DAY = 10, SNM_KEEP = 3, SNM_PC = ['eye', 'nose', 'btn', 'scarf', 'hat', 'arm'];
const snmOn = () => !!process.env.TEST_SNM || rideWinter();
function snmOf() { if (!V) return null; const v = V.snm && typeof V.snm === 'object' ? V.snm : (V.snm = {}); v.r = v.r | 0 || 1; v.b = v.b | 0; v.h = v.h | 0; v.by = Array.isArray(v.by) ? v.by : []; v.p = v.p && typeof v.p === 'object' ? v.p : {}; v.pd = v.pd && typeof v.pd === 'object' ? v.pd : {}; v.l = Array.isArray(v.l) ? v.l : []; return v; }
function snmPub(s, x) { const v = snmOf(); if (!v) return { t: 'snm', on: 0 }; const d = kstDay(), td = s && s.snmd && s.snmd.d === d ? s.snmd.n | 0 : 0; return Object.assign({ t: 'snm', on: snmOn() ? 1 : 0, r: v.r, b: v.b, h: v.h, nb: SNM_B, nh: SNM_H, w: v.w && Date.now() - v.w[1] < SNM_PAIR ? v.w[0] : '', by: v.by, p: v.p, l: v.l, td, tdm: SNM_DAY }, x || {}); }
function snmAll(x, skip) { for (const [w2, o] of players) if (w2 !== skip && o.save && w2.readyState === 1) send(w2, snmPub(o.save, Object.assign({ upd: 1 }, x || {}))); }
/* ---------- 🌸 12-25 봄 벚꽃길 (조돌맹 「다 해」 · 함께하는 것): 봄(3~5월 · 한국 시간)에 큰 연못 아래 길가 CB_N자리에 이웃들이 벚나무를 심고 서로 물을 줘요
   한 사람 하루 심기 하나 · 물 주기 CB_WDAY번 (한 나무에 하루 한 번) · 서로 다른 날 · 이웃의 물 CB_BLOOM번이면 활짝 · 심은 사람 말고 물 준 이웃이 CB_PPL명 넘어야
   다 피면 마을 소식 · 함께한 이웃 모두 칭호 t_cb 「벚꽃길 사람」 · 나무는 봄이 지나도 그 자리에 (다음 봄에 또 피어요) · 돈 없음
   V.cb {s:{i:{by, t, w:[[이름, 날]]}}, done} ---------- */
const CB_N = 14, CB_WDAY = 6, CB_BLOOM = 5, CB_PPL = 2;
const cbOn = () => { if (process.env.TEST_CB) return true; const m = new Date(Date.now() + 9 * 3600e3).getUTCMonth(); return m >= 2 && m <= 4; };
function cbOf() { if (!V) return null; const v = V.cb && typeof V.cb === 'object' ? V.cb : (V.cb = {}); v.s = v.s && typeof v.s === 'object' ? v.s : {}; return v; }
const cbBloom = e => e && e.w.length >= CB_BLOOM && new Set(e.w.map(q => q[0]).filter(n => n !== e.by)).size >= CB_PPL;
function cbPub(s, nm, x) { const v = cbOf(); if (!v) return { t: 'cb' }; const d = kstDay(), q = s && s.cbd && s.cbd.d === d ? s.cbd : { p: 0, w: 0 }; const o = {}; for (const i in v.s) { const e = v.s[i]; o[i] = { by: e.by, n: e.w.length, b: cbBloom(e) ? 1 : 0, ppl: [...new Set(e.w.map(q => q[0]))], me: e.w.some(q => q[0] === nm && q[1] === d) ? 1 : 0 }; } return Object.assign({ t: 'cb', on: cbOn() ? 1 : 0, s: o, n: CB_N, nb: CB_BLOOM, np: CB_PPL, done: v.done || 0, tp: q.p | 0, tw: q.w | 0, twm: CB_WDAY }, x || {}); }
function cbAll(skip, x) { for (const [w2, o] of players) if (w2 !== skip && o.save && w2.readyState === 1) send(w2, cbPub(o.save, o.name, Object.assign({ upd: 1 }, x || {}))); }
function cbMsg(ws, me, m) {
  if (!V) return; const s = me.save; if (!s) return; const v = cbOf(); if (!v) return;
  if (m.t === 'cb_get') return send(ws, cbPub(s, me.name));
  const now = Date.now(); if (now - (me.cbT || 0) < 700) return; me.cbT = now; const no = w => send(ws, cbPub(s, me.name, { note: w }));
  if (!cbOn()) return no('벚나무는 봄에 심고 가꿔요'); const i = m.i | 0; if (i < 0 || i >= CB_N) return;
  const d = kstDay(); s.cbd = s.cbd && s.cbd.d === d ? s.cbd : { d, p: 0, w: 0 };
  if (m.t === 'cb_plant') { if (v.s[i]) return no('여기엔 벌써 벚나무가 있어요'); if (s.cbd.p && !me.admin) return no('오늘은 한 그루 심었어요 · 내일 또 심어요');
    s.cbd.p = 1; v.s[i] = { by: me.name, t: now, w: [] }; queueSave(me.key, s); vMark(); send(ws, cbPub(s, me.name, { pl: i })); cbAll(ws); return; }
  if (m.t === 'cb_water') { const e = v.s[i]; if (!e) return no('먼저 벚나무를 심어요'); if (e.w.some(q => q[0] === me.name && q[1] === d)) return no('오늘은 이 나무에 물을 줬어요');
    if (s.cbd.w >= CB_WDAY && !me.admin) return no('오늘은 물을 많이 줬어요 · 내일 또 줘요');
    const was = cbBloom(e); s.cbd.w++; e.w.push([me.name, d]); if (e.w.length > 60) e.w = e.w.slice(-60); queueSave(me.key, s); vMark(); const bl = !was && cbBloom(e);
    let done = 0; if (bl && !v.done && Object.keys(v.s).length >= CB_N && Object.values(v.s).every(cbBloom)) { done = 1; v.done = now; const ppl = new Set(); for (const k in v.s) { ppl.add(v.s[k].by); v.s[k].w.forEach(q => ppl.add(q[0])); }
      for (const n of ppl) { const l = liveByKey(String(n).toLowerCase()); if (l && l[1].save) { if (!ownsCos(l[1].save, 't_cb')) { giveCos(l[1].save, ['t_cb']); queueSave(l[1].key, l[1].save); send(l[0], { t: 'cos_got', ids: ['t_cb'], quiet: 1 }); } } else { V.cbT = V.cbT || {}; V.cbT[String(n).toLowerCase()] = 1; } }
      broadcast({ t: 'big', g: 2, text: '🌸 물결 벚꽃길이 활짝 피었어요 · 함께 가꾼 이웃 ' + ppl.size + '명' }); }
    send(ws, cbPub(s, me.name, { wt: i, bl: bl ? 1 : 0, done })); cbAll(ws, { bl: bl ? i + 1 : 0, done }); return; }
}
function cbAdm(m, ok) { const v = cbOf(); if (!v) return ok('마을 기록을 아직 못 읽었어요'); if (m.fill) { const d = kstDay(); for (let i = 0; i < CB_N; i++) { const e = v.s[i] || (v.s[i] = { by: '시험이웃1', t: Date.now(), w: [] }); if (i < CB_N - 1) { while (!cbBloom(e)) e.w.push(['시험이웃' + (2 + e.w.length % 3), d + '-' + e.w.length]); } else while (e.w.length < CB_BLOOM - 1) e.w.push(['시험이웃' + (2 + e.w.length % 2), d + '-' + e.w.length]); } } if (m.reset) V.cb = null; cbOf(); vMark(); cbAll(null); return ok('🌸 벚꽃길 · 심은 나무 ' + Object.keys(V.cb.s).length + ' / ' + CB_N + ' · 핀 나무 ' + Object.values(V.cb.s).filter(cbBloom).length); }
function snmMsg(ws, me, m) {
  if (!V) return; const s = me.save; if (!s) return; const v = snmOf(); if (!v) return;
  if (m.t === 'snm_get') return send(ws, snmPub(s));
  const now = Date.now(); if (now - (me.snmT || 0) < 700) return; me.snmT = now; const no = w => send(ws, snmPub(s, { note: w }));
  if (!snmOn()) return no('눈사람은 겨울에만 만들어요');
  const add = n => { if (!v.by.includes(n)) v.by.push(n); };
  if (m.t === 'snm_push') {
    if (v.h >= SNM_H) return no('눈덩이는 다 굴렸어요 · 이제 꾸며요');
    const d = kstDay(); s.snmd = s.snmd && s.snmd.d === d ? s.snmd : { d, n: 0 }; if (s.snmd.n >= SNM_DAY && !me.admin) return no('오늘은 눈덩이를 많이 굴렸어요 · 내일 또 같이 굴려요');
    s.snmd.n++; queueSave(me.key, s);
    if (v.w && v.w[0] !== me.name && now - v.w[1] < SNM_PAIR) { const with_ = v.w[0]; v.w = null; if (v.b < SNM_B) v.b++; else v.h++; add(with_); add(me.name); vMark();
      send(ws, snmPub(s, { roll: 1, with: with_ })); snmAll({ roll: 1, with: me.name, pair: with_ }, ws); return; }
    v.w = [me.name, now]; vMark(); send(ws, snmPub(s, { wait: 1 })); snmAll({ push: me.name }, ws); return;
  }
  if (m.t === 'snm_put') {
    if (v.h < SNM_H) return no('먼저 눈덩이를 다 굴려요'); const k = String(m.k || ''); if (!SNM_PC.includes(k)) return; if (v.p[k]) return no('그 자리는 벌써 다른 이웃이 꾸몄어요');
    if (Object.values(v.p).includes(me.name) && !me.admin) return no('이 눈사람엔 벌써 하나 붙였어요 · 다른 이웃 차례예요');
    const d = kstDay(); if (v.pd[me.name] === d && !me.admin) return no('오늘은 하나 붙였어요');
    v.p[k] = me.name; v.pd[me.name] = d; add(me.name); let done = 0;
    if (SNM_PC.every(q => v.p[q])) { done = 1; v.l.unshift([v.r, v.by.slice(), Object.assign({}, v.p), now]); v.l = v.l.slice(0, SNM_KEEP);
      for (const n of v.by) { const l = liveByKey(String(n).toLowerCase()); if (l && l[1].save && !ownsCos(l[1].save, 't_snm')) { giveCos(l[1].save, ['t_snm']); queueSave(l[1].key, l[1].save); send(l[0], { t: 'cos_got', ids: ['t_snm'], quiet: 1 }); } else if (!l) { V.snmT = V.snmT || {}; V.snmT[String(n).toLowerCase()] = 1; } }
      broadcast({ t: 'big', g: 2, text: '⛄ 축제 광장에 ' + v.r + '번째 눈사람이 다 만들어졌어요 · ' + v.by.join(' · ') });
      v.r++; v.b = 0; v.h = 0; v.w = null; v.by = []; v.p = {}; v.pd = {}; }
    vMark(); send(ws, snmPub(s, { put: k, done })); snmAll({ done }, ws); return;
  }
}
function snmAdm(m, ok) { const v = snmOf(); if (!v) return ok('마을 기록을 아직 못 읽었어요'); if (m.roll) { v.b = SNM_B; v.h = SNM_H; v.by = v.by.length ? v.by : ['시험이웃1', '시험이웃2']; } if (m.reset) V.snm = null; snmOf(); vMark(); snmAll(); return ok('⛄ 눈사람 · ' + V.snm.r + '번째 · 몸통 ' + V.snm.b + '/' + SNM_B + ' · 머리 ' + V.snm.h + '/' + SNM_H); }
function bunMsg(ws, me, m) {
  if (!V) return; if (m.t === 'bun_get') return send(ws, bunPub(me.key));
  return withLock(me.key, async () => {
    const s = me.save; if (!s) return; const now = Date.now(); if (now - (me.bunT || 0) < 800) return; me.bunT = now;
    const b = bunOf(), c = bunCur(b), bi = BUN.findIndex(([id]) => id === m.b), i = m.i | 0; if (bi < 0 || bi !== c) return send(ws, Object.assign(bunPub(me.key), { note: '앞 꾸러미부터 채워요' }));
    const L = BUN[bi][1], id = L[i]; if (id == null || b[m.b][i]) return send(ws, bunPub(me.key));
    if (((s.inv || {})[id] | 0) < 1) return send(ws, Object.assign(bunPub(me.key), { note: '가방에 그 물고기가 없어요' }));
    b[m.b][i] = me.key; vMark(); await changeBag(me.key, { [id]: -1 }, null);
    const done = b[m.b].every(v => v);
    for (const [w2, p] of players) if (w2.readyState === 1) send(w2, Object.assign(bunPub(p.key), w2 === ws ? { ok: id } : {}, done ? { done: bi, txt: BUN_DONE[bi] } : {}));
  }).catch(e => console.error('bun', e.message));
}

/* 🧑‍🌾 12-21 가게 주인과 정 (스타듀 선물 · 하트): 하루에 한 사람에게 한 마리씩 · 좋아하는 물고기 +3 · 귀한 물고기(영웅 이상) +2 · 그 밖 +1 · 숫자 · 하트는 안 보여요 (말이 달라져요)
   s.kp {k: {p, d, l}} (보존 목록 kp) · 정이 2 · 4단계가 되면 손편지 + 작은 꾸밈 (「내 땅」 가방) · client KEEP과 같은 키 · KEEP_FAV 같이 */
const KEEP_FAV = { shop: 48, isleshop: 215, isleforge: 210, forge: 10, boutique: 16, trade: 4, lib: 31, roster: 8, evboard: 51, home: 40 };
const KEEP_NM = { shop: '미르', isleshop: '해솔', isleforge: '바위', forge: '무쇠', boutique: '달래', trade: '콩', lib: '책갈피', roster: '느티', evboard: '펜', home: '누릉이' };
const KP_LV = [2, 6, 12, 20, 30];
const kpLv = p => KP_LV.filter(t => p >= t).length;
const KEEP_GIFT = { shop: ['mlamp', 'bench'], isleshop: ['lily', 'palm'], isleforge: ['rock', 'fire'], forge: ['mlamp', 'fire'], boutique: ['rose', 'swing'], trade: ['sign', 'mail'], lib: ['easel', 'pic'], roster: ['mtree', 'well'], evboard: ['flag', 'arch'], home: ['cathouse', 'hammock'] };
const KEEP_LETTER = {
  shop: ['{n} 님, 가게 문 닫고 쓰는 편지예요. 늘 싱싱한 물고기 가져와 줘서 고마워요. 가게 앞에 두던 작은 등불을 보내요. 밤길 밝히는 데 써요. — 미르', '{n} 님, 요즘 가게에서 제일 기다려지는 손님이 누군지 알아요? 하하, 말 안 할래요. 오래 앉아 쉬라고 벤치 하나 보내요. — 미르'],
  isleshop: ['{n} 님, 안개 너머까지 자주 와 줘서 고마워요. 섬 연못에서 건진 수련 한 송이 보내요. — 해솔', '{n} 님 오는 날은 안개도 빨리 걷히는 것 같아요. 섬 야자수 묘목이에요. 잘 키워 줘요. — 해솔'],
  isleforge: ['{n} 님, 망치 쉬는 틈에 몇 자 적어요. 섬 바닷가에서 주운 둥근 돌이에요. 별거 아니지만. — 바위', '{n} 님, 우리 대장간 불씨를 조금 나눠 보내요. 추운 밤에 켜 둬요. — 바위'],
  forge: ['{n} 님, 탕탕 두드리다 손을 멈추고 써요. 쇠로 만든 작은 등불이에요. 녹슬면 가져와요, 다시 닦아 줄게. — 무쇠', '{n} 님, 불 앞에 앉아 있으면 생각나는 사람이 몇 있는데 그중 하나예요. 작은 화덕 하나 보내요. — 무쇠'],
  boutique: ['{n} 님, 남은 천으로 장미 한 송이를 만들었어요. 진짜 같죠? — 달래', '{n} 님, 바느질만 하다 보면 바람 쐬고 싶을 때가 있어요. 그럴 때 타라고 그네 하나 보내요. — 달래'],
  trade: ['{n} 님, 게시판에서 떼어 낸 팻말이 하나 남았어요. 내 땅에 꽂아 둬요. — 콩', '{n} 님 이름 앞으로 편지가 오면 좋겠다 싶어서 우편함을 하나 보내요. 첫 편지는 저예요. — 콩'],
  lib: ['{n} 님, 도서관 창가에 두던 이젤이에요. 무언가 그리고 싶은 날 써요. — 책갈피', '{n} 님, 오래된 낚시 책 사이에서 나온 그림이에요. 액자에 넣어 보내요. 어딘가 {n} 님을 닮았어요. — 책갈피'],
  roster: ['{n} 님, 이장이 되고 나서 마을 나무를 하나씩 세는 게 버릇이 됐다오. 한 그루 보내니 잘 키워 주게. — 느티', '{n} 님, 마을에 오래 있어 줘서 고맙소. 내가 어릴 적 물 긷던 우물을 닮은 것을 하나 보내오. — 느티'],
  evboard: ['{n} 님, 기록하다 보니 {n} 님 이름이 자주 나오더라고요. 작은 깃발 하나 보내요. — 펜', '{n} 님, 기록엔 숫자만 남는데 편지엔 마음이 남네요. 문 하나 세워 두라고 아치를 보내요. — 펜'],
  home: ['냥. (누릉이가 작은 고양이 집을 물어다 놓았어요.)', '냐아… (누릉이가 해먹 끈을 끌고 와 발밑에 두었어요. 같이 낮잠 자자는 것 같아요.)'] };
/* 💌 12-24 오늘 찾는 물고기 (조돌맹 「NPC와 호감도 · 감성적으로 · 경쟁은 나중에」): 주인마다 날마다 한 마리 (날짜 씨앗 · 낮은 물가 희귀~영웅 · 모두 같아요)
   건네면 정이 크게(+6) · 찾던 물고기를 건넨 날 e.w · 3일째 그 주인만의 사진 액자(kf_<k> · 상점에 없어요) + 편지 · 10일째 편지 하나 더
   그날 처음 가져온 이웃은 V.kwf {d, o:{k:[이름, 물고기]}} · 가게 앞 액자에 하루 걸려요 · 골드 · 뽑기권 · 숫자 없음 */
const KW_Z = { shop: [1, 2, 3], forge: [1, 2, 3], boutique: [1, 2, 3], trade: [1, 2, 3], lib: [1, 2, 3], roster: [1, 2, 3], evboard: [1, 2, 3], home: [1, 2, 3], isleshop: [9, 10], isleforge: [9, 10] };
const KW_POOL = {};
function kwPool(k) { if (KW_POOL[k]) return KW_POOL[k]; const out = [];   /* fish_pool.json p['zone-등급'].w = 때 · 날씨 상관없이 무는 물고기 */
  for (const z of KW_Z[k] || []) for (const r of [2, 3]) for (const id of ((FPOOL.p || {})[z + '-' + r] || {}).w || []) if (placeOf(id) === z && KEEP_FAV[k] !== id) out.push([id, z]);
  out.sort((a, b) => a[0] - b[0]); return KW_POOL[k] = out; }
const kwHash = t => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; };
function kwWant(k, d) { const P = kwPool(k); return P.length ? P[kwHash(k + '|' + d) % P.length] : null; }
function kwPub(d) { d = d || kstDay(); const w = {}; for (const k in KEEP_NM) { const x = kwWant(k, d); if (x) w[k] = x; } const o = V && V.kwf && V.kwf.d === d ? V.kwf.o : {}; return { t: 'kw', d, w, o }; }
const KW_LETTER = {
  shop: ['{n} 님, 사흘이나 제가 찾던 물고기를 가져다줬죠. 그 얘길 했더니 다들 웃더라고요. 가게 앞에서 찍은 사진이에요. 액자에 넣어 보내요. — 미르', '{n} 님, 열흘째예요. 이제 아침에 「오늘은 뭐가 보고 싶다」 말하면서 {n} 님 얼굴부터 떠올려요. 고마워요, 정말로. — 미르'],
  isleshop: ['{n} 님, 안개 너머에서 그 물고기를 구해 오다니. 섬에서 찍은 제 사진이에요. 마을에 두고 가끔 봐 줘요. — 해솔', '{n} 님, 열 번이나 바다를 건너왔네요. 섬 사람들이 {n} 님을 「안개 길 친구」라고 불러요. — 해솔'],
  isleforge: ['{n} 님. 말은 못 했지만 고마웠어요. 사진 한 장. 망치는 빼고 찍었어요. — 바위', '{n} 님. 열흘. 불 앞에서 세어 봤어요. 다음에 오면 차 한 잔 해요. — 바위'],
  forge: ['{n} 님, 사흘 내리 제 부탁을 들어줬네요. 불 앞에서 찍은 사진이에요. 그을음은 못 지웠어요, 하하. — 무쇠', '{n} 님, 열흘이에요. 쇠는 두드릴수록 단단해진다던데, 사람 사이도 그런가 봐요. — 무쇠'],
  boutique: ['{n} 님, 사흘이나! 고마워서 새 옷 입고 사진 찍었어요. 예쁘게 나왔죠? — 달래', '{n} 님, 열흘째 저 때문에 물가를 다녀왔네요. 다음 옷은 {n} 님 생각하면서 지을게요. — 달래'],
  trade: ['{n} 님! 사흘 연속이라니, 제 게시판에 자랑해야겠어요. 제 사진 줄게요. 브이 했어요. — 콩', '{n} 님, 열흘! 이제 {n} 님은 제 단골 중의 단골이에요. 비밀 하나: 저 사실 물고기 무서워해요. — 콩'],
  lib: ['{n} 님, 사흘 동안 제 부탁을 들어줬다고 기록해 뒀어요. 창가에서 찍은 사진을 함께 보내요. — 책갈피', '{n} 님, 열흘째 되는 날 쓰는 편지예요. 책에는 없는 이야기를 {n} 님 덕분에 많이 알게 됐어요. — 책갈피'],
  roster: ['{n} 님, 늙은이 부탁을 사흘이나 들어주니 고맙소. 젊을 적 사진 한 장 보내오. 알아보겠소? 허허. — 느티', '{n} 님, 열흘이오. 마을 사람들 이름을 적는 내 공책에 {n} 님은 맨 앞장에 있다오. — 느티'],
  evboard: ['{n} 님, 사흘. 기록판 뒤에서 찍은 제 사진이에요. 펜은 귀에 꽂았어요. — 펜', '{n} 님, 열흘째예요. 숫자로는 열이지만, 기록에는 「고마운 이웃」이라고 적었어요. — 펜'],
  home: ['(누릉이가 어디서 찍혔는지 모를 제 사진이 든 액자를 밀고 왔어요. 뿌듯한 얼굴이에요.)', '(누릉이가 발등에 머리를 콩 박고 한참 골골거렸어요. 열흘 동안 고마웠다는 것 같아요.)'] };
function keepGift(ws, me, m) {
  const k = String(m.k || ''), id = m.f | 0; if (!KEEP_NM[k] || !validFish(id)) return;
  return withLock(me.key, async () => {
    const s = me.save; if (!s) return; const now = Date.now(); if (now - (me.kgT || 0) < 1200) return; me.kgT = now;
    const kp = s.kp && typeof s.kp === 'object' ? s.kp : (s.kp = {}), e = kp[k] && typeof kp[k] === 'object' ? kp[k] : (kp[k] = { p: 0, d: '', l: 0 }), d = kstDay();
    if (e.d === d) return send(ws, { t: 'kp', k, e, r: 'again' });
    if (((s.inv || {})[id] | 0) < 1) return send(ws, { t: 'kp', k, e, r: 'none' });
    const kw = kwWant(k, d), want = !!kw && kw[0] === id;
    const fav = KEEP_FAV[k] === id, rar = fishRar(id), add = want ? 6 : fav ? 3 : rar >= 3 ? 2 : 1, lv0 = kpLv(e.p | 0);
    e.p = (e.p | 0) + add; e.d = d; const lv = kpLv(e.p); s.rev = (s.rev | 0) + 1;
    await changeBag(me.key, { [id]: -1 }, null);
    let letter = 0, first = 0;
    if (want) { e.w = (e.w | 0) + 1;
      if (!me.admin) { if (!V.kwf || V.kwf.d !== d) V.kwf = { d, o: {} }; if (!V.kwf.o[k]) { V.kwf.o[k] = [me.name, id]; first = 1; vMark(); broadcast(kwPub(d)); } }
      const wi = e.w === 3 ? 0 : e.w === 10 ? 1 : -1;
      if (wi >= 0) { const F = farmOf(s); if (wi === 0 && ISL_OBJ['kf_' + k]) { F.inv['kf_' + k] = Math.min(999, (F.inv['kf_' + k] | 0) + 1); send(ws, { t: 'farm', d: { inv: F.inv } }); }
        const note = KW_LETTER[k][wi].replace(/\{n\}/g, me.name); V.gifts = V.gifts && typeof V.gifts === 'object' ? V.gifts : {}; const box = V.gifts[me.name] = V.gifts[me.name] || []; box.push({ id: now.toString(36) + 'kw' + k + wi, from: (k === 'home' ? '' : '가게 주인 ') + KEEP_NM[k], g: 0, sc: '', n: 0, note, at: now, kl: k }); vMark(); letter = 1; } }
    for (const L of [2, 4]) if (lv0 < L && lv >= L && (e.l | 0) < L) { e.l = L; const gi = KEEP_GIFT[k][L === 2 ? 0 : 1], F = farmOf(s); if (ISL_OBJ[gi]) F.inv[gi] = Math.min(999, (F.inv[gi] | 0) + 1);
      const note = KEEP_LETTER[k][L === 2 ? 0 : 1].replace(/\{n\}/g, me.name); V.gifts = V.gifts && typeof V.gifts === 'object' ? V.gifts : {}; const box = V.gifts[me.name] = V.gifts[me.name] || []; box.push({ id: now.toString(36) + 'kp' + k + L, from: (k === 'home' ? '' : '가게 주인 ') + KEEP_NM[k], g: 0, sc: '', n: 0, note, at: now, kl: k }); vMark(); letter = 1;
      send(ws, { t: 'farm', d: { inv: F.inv } }); }
    queueSave(me.key, s);
    send(ws, { t: 'kp', k, e, r: want ? 'want' : fav ? 'fav' : rar >= 3 ? 'rare' : 'ok', f: id, letter, first, rev: s.rev });
  }).catch(err => console.error('kp', err.message));
}

/* 🏮 12-21 등불 띄우는 밤 (스타듀 축제 · 순위 없는 모임날): 연말(12/24 ~ 1/1)과 보름달 밤 · 한국 시간 저녁 6시 ~ 새벽 4시 · 한 사람에 등불 하나 · 연못 · 처음 샘 물 위에 밤새 떠 있어요 · 다음 밤엔 새로 */
const lanMoon = ms => { const p = ((ms - Date.UTC(2026, 10, 9, 7, 2)) / 864e5 / 29.530588853) % 1; return p < 0 ? p + 1 : p; };
function lanKey(now) { now = now || Date.now(); if (process.env.TEST_LAN) return 'test'; const k = new Date(now + 9 * 3600e3), h = k.getUTCHours(); if (h >= 4 && h < 18) return ''; const ev = new Date(now + 9 * 3600e3 - (h < 4 ? 24 * 3600e3 : 0)), mo = ev.getUTCMonth() + 1, dd = ev.getUTCDate();
  const xmas = (mo === 12 && dd >= 24) || (mo === 1 && dd === 1), p = lanMoon(Date.UTC(ev.getUTCFullYear(), ev.getUTCMonth(), dd, 12) - 9 * 3600e3), full = Math.abs(p - .5) < .035;
  return xmas || full ? ev.toISOString().slice(0, 10) : ''; }
const lanOf = () => { const k = lanKey(), l = V.lan && typeof V.lan === 'object' ? V.lan : (V.lan = { k: '', l: [] }); if (l.k !== k) { l.k = k; l.l = []; vMark(); } return l; };
function lanMsg(ws, me, m) {
  if (!V) return; const L = lanOf();
  if (m.t === 'lan_get') return send(ws, { t: 'lan', k: L.k, l: L.l });
  if (!L.k) return send(ws, { t: 'lan', k: '', l: [], note: '오늘은 등불 띄우는 밤이 아니에요' });
  const now = Date.now(); if (now - (me.lanT || 0) < 2000) return; me.lanT = now;
  if (L.l.some(e => e[2] === me.name)) return send(ws, { t: 'lan', k: L.k, l: L.l, note: '오늘 밤 등불은 벌써 띄웠어요' });
  const x = Math.round(Number(m.x) || 0), y = Math.round(Number(m.y) || 0); if (x < 0 || y < 0 || x > 9000 || y > 9000 || L.l.length >= 300) return;
  L.l.push([x, y, me.name, (Math.random() * 6) | 0, cleanText(m.w || '', 24)]);   /* 12-23: 소원 한 줄 (누가 다가가면 보여요) */ vMark(); broadcast({ t: 'lan', k: L.k, l: L.l, by: me.name });
}
function ptMsg(ws, me, m) {
  const now = Date.now(), isMem = party && party.members.includes(me.key);
  /* 항구의 '물결 어선'에 직접 걸어가서 타요 (부두 근처에 있어야 해요). 첫 사람이 타면 모집 시작 · 4명이 타면 20초 뒤 자동 출항 (선장은 바로 출항) */
  if (m.t === 'pt_open' || m.t === 'pt_join' || m.t === 'pt_board') {
    if (isMem && party.state === 'sea') return ptSend();   // 다시 들어온 선원: 상태만 다시 알려 줘요
    const tx = (me.x | 0) / 16, ty = (me.y | 0) / 16; if (tx < 14 || tx > 23 || ty < 43 || ty > 50) return send(ws, { t: 'news', text: '⚓ 항구 부두의 물결 어선 앞에서 탈 수 있어요' });
    if (ptToday(me.save) >= ptDay()) return send(ws, { t: 'news', text: '이번 주 배낚시는 ' + ptDay() + '번 다 나갔어요 (월요일에 다시)' });
    if (!party) {
      party = { leader: me.key, members: [me.key], names: { [me.key]: me.name }, state: 'lobby', hold: 0, need: 0, end: 0, boss: null, timers: [], last: {}, goAt: 0 };
      party.timers.push(setTimeout(() => { if (party && party.state === 'lobby') { ptClear(); party = null; ptSend(); } }, PT_LOBBY_MS));
      broadcast({ t: 'news', text: '⚓ ' + me.name + ' 님이 물결 어선에 탔어요! 항구로 와서 같이 타요 (' + PT_MIN + '명부터 출항)' }, ws);
      return ptSend();
    }
    if (party.state !== 'lobby' || isMem) return; if (party.members.length >= PT_MAX) return send(ws, { t: 'news', text: '어선이 꽉 찼어요 (' + PT_MAX + '명)' });
    party.members.push(me.key); party.names[me.key] = me.name;
    if (party.members.length >= PT_MIN && !party.goAt) { party.goAt = now + 20e3; party.timers.push(setTimeout(() => { if (party && party.state === 'lobby' && party.goAt) ptGo(); }, 20e3)); broadcast({ t: 'news', text: '⚓ 물결 어선 ' + party.members.length + '명! 20초 뒤 출항해요 (더 탈 사람은 서둘러요)' }); }
    return ptSend();
  }
  if (!party) return;
  if (m.t === 'pt_leave') { if (isMem) ptRemove(me.key); return; }
  if (m.t === 'pt_go') { if (party.state !== 'lobby' || party.leader !== me.key) return; return ptGo(ws); }
  if (!isMem || party.state !== 'sea') return;
  if (m.t === 'pt_catch') {
    if (now - (party.last[me.key] || 0) < 1200) return; party.last[me.key] = now;
    const school = party.ev && party.ev.k === 'school' && party.ev.until > now;
    let pp = [1, 2, 4, 8, 15][Math.max(0, Math.min(4, m.rar | 0))] * (school ? 2 : 1); const st = ptSt(me.key); st.c++; st.best = Math.max(st.best | 0, Math.max(0, Math.min(4, m.rar | 0)));
    /* 🤝 12-21 손발 척척: 다른 선원이 3초 안에 같이 낚으면 둘 다 어창 점수 2배 · 모두의 화면에 둘 사이 하트 */
    const la = party.lastAny; if (la && la.k !== me.key && now - la.t < 3000 && !la.used) { la.used = 1; pp *= 2; st.cb = (st.cb | 0) + 1; const o = ptSt(la.k); o.cb = (o.cb | 0) + 1; o.pts += la.pp; ptAdd(la.pp);
      for (const k of party.members) { const l = liveByKey(k); if (l) send(l[0], { t: 'pt_combo', a: party.names[la.k], b: me.name }); } }
    party.lastAny = { k: me.key, t: now, pp };
    st.pts += pp; ptAdd(pp); return ptSoon();
  }
  if (m.t === 'pt_home') {   // 만선이면 귀항 투표 · 접속한 선원 절반 이상이면 바로 돌아가요
    if (party.hold < party.need || party.boss) return;
    party.votes = party.votes || []; if (party.votes.indexOf(me.key) < 0) party.votes.push(me.key);
    const live = ptLive().length, need = Math.max(1, Math.ceil(live / 2));
    if (party.votes.filter(k => liveByKey(k)).length >= need) { ptTell('⚓ 만선 귀항! 뱃머리를 항구로 돌려요'); return ptEnd(); }
    ptTell('⚓ ' + me.name + ' 님이 귀항에 한 표 (' + party.votes.length + '/' + need + ')'); return ptSend();
  }
  if (m.t === 'pt_miss') { const b = party.boss; if (!b) return; b.miss = b.miss || {}; if ((b.miss[me.key] | 0) > 200) return; b.miss[me.key] = (b.miss[me.key] | 0) + 1; ptSt(me.key).miss++; return ptSoon(); }
  if (m.t === 'pt_tap') {
    const b = party.boss; if (!b) return; const tc = b.tc[me.key] || (b.tc[me.key] = []); while (tc.length && now - tc[0] > 1000) tc.shift(); if (tc.length >= 10) return; tc.push(now);
    b.got++; b.taps[me.key] = (b.taps[me.key] | 0) + 1; ptSt(me.key).hit++;
    const live = ptLive(); if (b.got >= b.need && live.every(k => (b.taps[k] | 0) >= PT_TAP_MIN)) ptBossWin(); else ptSoon();
  }
}
const ptSt = key => { party.st = party.st || {}; return party.st[key] || (party.st[key] = { c: 0, pts: 0, hit: 0, miss: 0 }); };
function ptAdd(n) {
  const was = party.hold; party.hold += n;
  if (was < party.need && party.hold >= party.need) { party.fullAt = Date.now(); ptTell('🚩 만선!! 어창이 가득 찼어요. 귀항 투표로 바로 돌아가거나, 계속 낚아서 대만선(' + party.need * 2 + ')에 도전해요'); ptSend(p => party.members.includes(p.key) ? { full: 1 } : {}); }
  else if (was < party.need * 2 && party.hold >= party.need * 2) { ptTell('🏆 대만선!!! 어창이 두 배로 넘쳐요. 귀항 보상이 커져요'); ptSend(p => party.members.includes(p.key) ? { full: 2 } : {}); }
}
function ptGo(ws) {
  if (!party || party.state !== 'lobby') return; const now = Date.now();
  party.members = party.members.filter(k => liveByKey(k));
  if (party.members.length < PT_MIN) { party.goAt = 0; ptSend(); if (ws) send(ws, { t: 'news', text: PT_MIN + '명이 타야 출항할 수 있어요' }); return; }
  ptClear(); party.timers = []; party.state = 'sea'; party.goAt = 0; party.end = now + PT_MS + 3000; party.need = 40 * party.members.length; party.hold = 0; party.votes = []; party.bossN = 0; party.bossWin = 0; party.bossKinds = [];
  for (const k of party.members) { const l = liveByKey(k); if (l && l[1].save) { const s = l[1].save; s.ptd = { w: wkId(), n: ptToday(s) + 1 }; queueSave(k, s); } }
  for (const at of PT_BOSS_AT) party.timers.push(setTimeout(ptBoss, at));
  party.timers.push(setTimeout(ptEnd, PT_MS + 3000), setTimeout(ptEvent, 35e3 + Math.random() * 20e3));
  broadcast({ t: 'news', text: '⚓ ' + party.members.map(k => party.names[k]).join(', ') + ' 님이 물결 어선을 타고 먼바다로 떠났어요!' });
  ptSend(p => party.members.includes(p.key) ? { go: party.members.indexOf(p.key) } : { sail: 1 });
}
/* 바다 이벤트: 40~75초마다 하나씩 (보스 중엔 쉬어요). 모두 같은 장면을 봐요 */
function ptEvent() {
  if (!party || party.state !== 'sea') return; const now = Date.now();
  party.timers.push(setTimeout(ptEvent, 40e3 + Math.random() * 35e3));
  if (party.boss || party.end - now < 25e3) return;
  const last = party.ev && party.ev.k; let k; do k = PT_EV[(Math.random() * PT_EV.length) | 0]; while (k === last);
  party.ev = { k, until: now + PT_EV_MS, at: now };
  if (k === 'whale') ptAdd(3 * party.members.length);   // 행운의 고래: 어창 보너스
  if (k === 'wave') ptAdd(2 * party.members.length);    // 큰 파도가 갑판에 물고기를 올려 보내요
  ptSend(p => party.members.includes(p.key) ? { sev: k } : {});
}
function ptBoss() {
  if (!party || party.state !== 'sea' || party.boss) return; const now = Date.now();
  const used = party.bossKinds || [], pool = [0, 0, 0, 1, 1, 2].filter(k => used.indexOf(k) < 0); const k = pool.length ? pool[(Math.random() * pool.length) | 0] : 0; used.push(k); party.bossKinds = used;
  party.ev = null; party.bossN = (party.bossN | 0) + 1;
  party.boss = { k, got: 0, need: PT_BOSS_PER * Math.max(1, ptLive().length), until: now + PT_BOSS_MS, taps: {}, tc: {}, miss: {}, seed: crypto.randomBytes(4).readUInt32LE(0), at: now };
  const b = party.boss;
  party.timers.push(setTimeout(() => { if (party && party.boss === b) { const lazy = ptLive().filter(k => (b.taps[k] | 0) < PT_TAP_MIN).map(k => party.names[k]); party.boss = null;
    ptTell(BOSS_NAMES[b.k] + '(이)가 줄을 끊고 사라졌어요…' + (lazy.length ? ' (' + lazy.join(', ') + ' 님이 ' + PT_TAP_MIN + '번 이상 당겨야 했어요)' : ' (조금만 더 빨리 연타했으면!)')); ptSend(p => party.members.includes(p.key) ? { bossEnd: 'lost' } : {}); } }, PT_BOSS_MS));
  ptSend(p => party.members.includes(p.key) ? { boss: 1 } : {});
}
async function ptBossWin() {
  const b = party.boss, id = BOSS_IDS[b.k] || BOSS_ID, mem = party.members.slice(); party.boss = null; party.bossWin = (party.bossWin | 0) + 1; ptAdd(20);
  ptSend(p => party.members.includes(p.key) ? { bossEnd: 'win', bk: b.k } : {});
  broadcast({ t: 'news', text: '🎉 ' + mem.map(k => party.names[k]).join(', ') + ' 님이 다 같이 ' + BOSS_NAMES[b.k] + '(을)를 낚았어요!' });
  for (const k of mem) await withLock(k, async () => {
    await changeBag(k, { [id]: 1 }, '🎉 다 같이 ' + BOSS_NAMES[b.k] + '(을)를 낚았어요!');
    const s = await loadSave(k); if (!s) return; const sd = sdexOf(s); sd[id] = (sd[id] | 0) + 1; queueSave(k, s); setTimeout(() => tdGift(k, 1, '🎉 다 같이 ' + BOSS_NAMES[b.k] + ' 낚기'), 600);   // 다 같이 당긴 것도 손맛 · 🎟️ 탈것 뽑기권 +1 (12-21 · 예전 꿈의 정수)
    const l = liveByKey(k); if (l) { send(l[0], { t: 'sdex', sdex: sd }); }
  }).catch(e => console.error('boss', e.message));
}
function ptRemove(key) {
  if (!party) return; party.members = party.members.filter(k => k !== key);
  const l = liveByKey(key); if (l && party.state === 'sea') send(l[0], { t: 'pt', p: ptPub(), end: '먼저 돌아왔어요 (보상 없음)' });
  if (!party.members.length) { ptClear(); party = null; return ptSend(); }
  if (party.leader === key) party.leader = party.members[0];
  if (party.state === 'lobby' && party.members.length < PT_MIN) party.goAt = 0;
  ptSend();
}
async function ptEnd() {
  if (!party || party.state !== 'sea') return; const P = party; ptClear(); party = null;
  /* ⚓ 12-21 배낚시 4.0 (조돌맹 「같이 배낚시를 더 좋게」): 보상은 골드 + 🎟️ 탈것 뽑기권 + 칭호 (예전 강화권 · 재료는 이제 쓸 데가 없어서) · 선원마다 역할 이름 (👑 가장 많이 · 🤝 손발 척척 · 🐟 가장 귀한 손맛 · 🎯 리듬) */
  const full = P.hold >= P.need, big = P.hold >= P.need * 2, tk = big ? 3 : full ? 2 : 1, g = (big ? 3000000 : full ? 1500000 : 400000) + (P.bossWin | 0) * 500000;
  const STS = P.st || {}, top = f => { let b = null, bv = 0; for (const k of P.members) { const v = (STS[k] || {})[f] | 0; if (v > bv) { bv = v; b = k; } } return b; }, mvp = top('pts'), cbk = top('cb'), bst = top('best'), rh = top('hit');
  const role = k => [k === mvp ? 'mvp' : '', k === cbk ? 'cb' : '', k === bst ? 'best' : '', k === rh ? 'rh' : ''].filter(Boolean);
  const tkOf = k => tk + (k === mvp && ((STS[k] || {}).pts | 0) > 0 ? 1 : 0) + (k === cbk ? 1 : 0);
  broadcast({ t: 'pt_result', hold: P.hold, need: P.need, full, big, boss: P.bossWin | 0, min: Math.round((Date.now() - (P.end - PT_MS - 3000)) / 60000), list: P.members.map(k => { const x = STS[k] || {}; return { name: P.names[k], c: x.c | 0, pts: x.pts | 0, hit: x.hit | 0, miss: x.miss | 0, cb: x.cb | 0, best: x.best | 0, g, rt: tkOf(k), role: role(k) }; }) });
  for (const k of P.members) {
    await withLock(k, async () => {
      const s = await loadSave(k); if (!s) return;
      const rt = tkOf(k); setTimeout(() => tdGift(k, rt >= 4 ? 2 : rt >= 2 ? 1 : 0, '⚓ 함께 배낚시'), 800);
      const own = (s.cos && s.cos.own) || [], drop = [];
      if (full && !own.includes('lifejacket') && Math.random() < (big ? .5 : .3)) drop.push('lifejacket');
      if (full && !own.includes('pirate') && Math.random() < (big ? .12 : .06)) drop.push('pirate');
      if (big) drop.push('t_bigcatch');   /* 🏆 대만선을 한 번이라도 함께하면 칭호 */
      const got = giveCos(s, drop);
      await changeBag(k, { g }, null);
      const msg = '⚓ 귀항! 어창 ' + P.hold + '/' + P.need + (big ? ' 대만선!!' : full ? ' 만선!' : '') + ' · 골드 +' + g + ' · 🎁 물결 보물 하나' + (got.length ? ' · 새 치장!' : '') + (P.bossWin ? ' · 보스 ' + P.bossWin + '마리 🎉' : '');
      const l = liveByKey(k);
      if (l) { if (got.length) send(l[0], { t: 'cos_got', ids: got }); send(l[0], { t: 'pt', p: null, end: msg }); }
      else addMail(k, msg);
      queueSave(k, s);
    }).catch(e => console.error('ptEnd', e.message));
  }
}

/* ---------- 직업 현황판 · 예보 ---------- */
const rosterCache = new Map();   // key -> {name, job, lv, sit}
let vNote = null, rosterSig = '', rosterT = 0, vBoat = { by: '물결마을' };   /* 2026-12-03 조돌맹 「돈 하나로」: 물결호는 늘 부두에 (공방 재료로 짓지 않아요 · 첫 뱃삯 골드만) */   /* TEST_BOAT: 시험 서버에서만 마을 배가 있는 셈 (tests/playthrough.py late) */
function rosterSet(key, name, save) {
  const j = save && save.job, job = j && ['fish', 'sch', 'cra', 'tam', 'mer'].includes(j.id) ? j.id : '';
  rosterCache.set(key, { wfx: save && save.wfx && save.wfx.w === wkId() ? save.wfx.n | 0 : 0, wsd: save && save.wsd && save.wsd.w === wkId() ? save.wsd.n | 0 : 0, wsk: wkId(), name, job, lv: vlOf(save && save.vl), sit: jobRank(save, 'tam', 'sit') > 0, legs: legZones(save), sd: sdN(save), g3: g3N(save), gt: gtN(save), sh: shN(save), dex: dexIds(save && save.dex), help: save && save.help ? save.help.n | 0 : 0, hl: cpOf(save), hlv: (save && save.hu && save.hu.lv) | 0, hk: (save && save.hu && save.hu.kills) | 0, cpl: save && save.cp && save.cp.k ? cpLvS(Math.max(0, Math.min(1e7, save.cp.xp | 0))) : 0, mar: (save && save.mar && save.mar.p) || '', jr: jrOf(save, job), jx: (save && save.job && save.job.xp && save.job.xp[job]) | 0 });
  if (save && save.boat && !vBoat) vBoat = { by: name };
  rosterSoon();
}
const shN = s => { const d = (s && s.shiny && typeof s.shiny === 'object') ? s.shiny : {}; let n = 0; for (const k in d) if ((d[k] | 0) > 0) n++; return n; };
const gtN = s => (s && s.giant && typeof s.giant === 'object') ? Object.keys(s.giant).length : 0;
const dexIds = d => { const out = []; if (d && typeof d === 'object') for (const k in d) if (d[k] && d[k].n > 0 && validFish(+k)) out.push(+k); return out; };
/* 👑 손맛 왕 (2026-11-05 · 2026-12-02부터 「이번 주」): 이번 주 손으로 처음 만난 종이 가장 많은 사람 · 월요일마다 새로 · 같으면 지금 왕이 지켜요 (조돌맹 「헤비 유저가 다 가져가면 라이트 유저가 재미없어」) */
let sdKing = null;
const wsdOf = r => r && r.wsk === wkId() ? r.wsd | 0 : 0;
function sdKingCheck(init) {
  if (sdKing && sdKing.w !== wkId()) sdKing = null;
  let best = null; for (const [k, r] of rosterCache) { const n = wsdOf(r); if (n > 0 && (!best || n > best.n)) best = { key: k, name: r.name, n }; }
  if (!best) return;
  if (sdKing && rosterCache.has(sdKing.key)) { const cur = wsdOf(rosterCache.get(sdKing.key)); sdKing.n = cur; sdKing.name = rosterCache.get(sdKing.key).name; if (best.key !== sdKing.key && best.n <= cur) return; }
  if (sdKing && best.key === sdKing.key) return;
  const prev = sdKing; sdKing = { key: best.key, name: best.name, n: best.n, since: Date.now(), w: wkId() };
  if (init) return;
  broadcast({ t: 'news', text: prev ? '👑 이번 주 손맛 왕이 바뀌었어요 · ' + best.name + ' 님 (이번 주 새로 ' + best.n + '종)' : '👑 이번 주 손맛 왕 · ' + best.name + ' 님 (새로 ' + best.n + '종)' });
  console.log('손맛 왕', best.name, best.n);
}
const kingPub = () => sdKing ? { name: sdKing.name, n: sdKing.n, since: sdKing.since } : null;

/* =====================================================================
   ☁️ 구름 위 나라 (2026-11-17) — 지상 용사 Lv99 + 꿈의 심연 3 정화 → 나그네의 부탁 3장 → 빛 / 그림자
   · 하늘낚시 중 「틈」으로 들어가요 · 하루 「구름 숨결」 90분 (데이터 아끼기 · 마을로 돌아올 이유)
   · 구름 낚시 30종 (celd · 서버가 보상) · 함께 쓰는 필드 2곳: 몬스터 위치는 모두의 화면이 같은 식(씨앗 · 시간)으로 계산하고
     서버는 체력 · 쓰러뜨림 · 다시 나타남만 알려 줘요 → 사람당 초당 수십 바이트
   ===================================================================== */
const CEL_MIN = 90, CEL_EAT = 10;
const CEL_FISH = [   // [이름, 등급 0~4, 낚시터 r 무지개 호수 · c 솜사탕 구름 끝 · m 안개 호수 · t 번개 낭떠러지]
 ['솜구름 송사리', 0, 'rc'], ['분홍 솜사탕붕어', 0, 'c'], ['햇살 피라미', 0, 'r'], ['무지개 버들치', 1, 'r'], ['딸기우유 잉어', 1, 'c'], ['꿀별 금붕어', 1, 'rc'], ['새벽 종달고기', 2, 'r'], ['오로라 열대어', 2, 'rc'], ['아기 구름고래', 3, 'c'], ['일곱빛 비단잉어', 3, 'r'], ['해무리 가오리', 4, 'r'], ['새벽 별고래', 4, 'c'],
 ['안개 송사리', 0, 'mt'], ['보랏빛 미꾸리', 0, 'm'], ['그을음 메기', 0, 't'], ['번개 피라미', 1, 't'], ['달그림자 붕어', 1, 'm'], ['도깨비불 금붕어', 1, 'mt'], ['천둥 장어', 2, 't'], ['밤안개 해파리', 2, 'm'], ['검은 비늘 잉어', 3, 'mt'], ['폭풍 가오리', 3, 't'], ['그믐달 상어', 4, 'm'], ['뇌운 용고기', 4, 't'],
 ['구름 조각 물고기', 1, 'rcmt'], ['깃털 날치', 2, 'rcmt'], ['별가루 해마', 2, 'rm'], ['유리 날개 물고기', 3, 'ct'], ['하늘빛 산호어', 3, 'rm'], ['가장 높은 곳의 그림자', 4, 'rcmt'],
 ['수정 송사리', 0, 'x'], ['프리즘 피라미', 1, 'x'], ['자수정 붕어', 1, 'x'], ['빛결 메기', 2, 'x'], ['무지개 수정어', 3, 'x'], ['노래하는 수정고래', 4, 'x'],
 ['눈꽃 송사리', 0, 'i'], ['얼음 빙어', 0, 'i'], ['서리 열목어', 1, 'i'], ['만년설 연어', 2, 'i'], ['오로라 송어', 3, 'i'], ['잠든 얼음 왕', 4, 'i'],
 ['별빛 송사리', 0, 's'], ['은하 피라미', 1, 's'], ['초승달 붕어', 1, 's'], ['혜성 꼬리고기', 2, 's'], ['성운 해파리', 3, 's'], ['별바다의 마지막 조각', 4, 's']];   // 2026-11-17 이야기 땅 (index.html CEL_FISH와 같은 순서)
const CF_KINDS = {   // 필드 몬스터: [이름, 체력, 공격, 칩, 정수 확률, 장비 확률]
  l: [['솜털 양구름', 2600, 70, 22000, .01, .05], ['햇살 나비', 2200, 60, 20000, .01, .05], ['무지개 달팽이', 4200, 95, 30000, .015, .07], ['금빛 종달새', 15000, 160, 90000, .08, .3], ['새벽 구름고래', 320000, 260, 900000, 1, 1]],
  x: [['수정 반딧불', 5200, 120, 40000, .02, .07], ['프리즘 토끼', 5600, 125, 42000, .02, .07], ['노래하는 종', 8000, 160, 60000, .03, .09], ['자수정 골렘', 30000, 240, 160000, .1, .35], ['수정 용', 600000, 380, 1600000, 1, 1]],
  i: [['눈송이 정령', 7000, 150, 55000, .02, .08], ['서리 여우', 7600, 160, 58000, .02, .08], ['얼음 펭귄 기사', 11000, 200, 80000, .03, .1], ['눈보라 늑대', 42000, 300, 220000, .12, .4], ['잠든 얼음 왕의 그림자', 900000, 460, 2400000, 1, 1]],
  s: [['별똥 해파리', 9500, 190, 75000, .03, .09], ['은하 고양이', 10000, 200, 78000, .03, .09], ['초승달 나방', 15000, 250, 110000, .04, .12], ['성운 거북', 60000, 380, 320000, .15, .45], ['별바다의 고래', 1300000, 560, 3500000, 1, 1]],
  d: [['그림자 박쥐', 2400, 80, 22000, .01, .05], ['안개 여우', 2800, 75, 24000, .01, .05], ['번개 해파리', 4400, 110, 32000, .015, .07], ['보랏빛 도깨비불', 16000, 175, 95000, .08, .3], ['천둥 거북', 340000, 280, 950000, 1, 1]] };
/* 2026-11-18 구름 Lv에 맞춰 몬스터 체력 · 공격 (새벽 · 그림자 Lv1~20 · 수정 20~35 · 얼음 35~50 · 별바다 50~) · index.html CF_SC와 같아요 */
const CF_SC = { l: [.1, .17], d: [.1, .17], x: [.25, .3], i: [.4, .4], s: [.55, .48] }; for (const f in CF_KINDS) for (const r of CF_KINDS[f]) { r[1] = Math.round(r[1] * CF_SC[f][0]); r[2] = Math.round(r[2] * CF_SC[f][1]); }
/* 🌲 마을 들판 몬스터 (2026-12-01 조돌맹 「사냥만 하고 싶은 사람도 · 천상계처럼 필드에」): 동쪽 새 땅 남쪽 빈터 셋 · 꿈의 문 없이도 바로 사냥
   w 숲속 빈터(용사 Lv1~) · m 산기슭 언덕(Lv10~) · v 눈꽃 언덕(Lv25~) · [이름, 체력, 공격, 칩, 정수 확률, 장비 확률, 골드] · index.html CF_K와 같아요 · 스케일 없이 그대로 */
const VF_KEYS = ['w', 'm', 'v'], VF_TIER = { w: 0, m: 3, v: 6 }, VF_XL = { w: 1, m: 3, v: 6 };
Object.assign(CF_KINDS, {
  w: [['솜털 양', 32, 4, 100, 0, .02, 20], ['햇살 나비', 28, 5, 100, 0, .02, 20], ['무지개 달팽이', 60, 7, 250, 0, .03, 40], ['금빛 종달새', 220, 12, 600, .02, .12, 150], ['숲의 큰 고래구름', 5000, 22, 20000, 1, 1, 3000]],
  m: [['그림자 박쥐', 110, 14, 250, 0, .03, 120], ['안개 여우', 100, 13, 250, 0, .03, 120], ['번개 해파리', 180, 18, 600, .01, .04, 240], ['보랏빛 도깨비불', 650, 28, 1500, .04, .15, 700], ['천둥 거북', 16000, 42, 50000, 1, 1, 30000]],
  v: [['눈송이 정령', 280, 26, 450, .01, .04, 400], ['서리 여우', 260, 25, 450, .01, .04, 400], ['얼음 펭귄 기사', 420, 32, 1100, .02, .05, 800], ['눈보라 늑대', 1600, 46, 2600, .06, .18, 2500], ['얼음 왕의 그림자', 40000, 66, 90000, 1, 1, 100000]] });
const CF_N = 14, CF_RESPAWN = 25e3, CF_BOSS_RESPAWN = 10 * 60e3;
const CF = { l: null, d: null, x: null, i: null, s: null, w: null, m: null, v: null };
let cfSeq = 1;
function cfMon(f, k) { const K = CF_KINDS[f][k]; return { id: cfSeq++, k, s: (Math.random() * 1e9) | 0, b: Date.now(), hp: K[1], mhp: K[1], dm: new Map() }; }
function cfKind() { const r = Math.random(); return r < .34 ? 0 : r < .68 ? 1 : r < .93 ? 2 : 3; }
function cfField(f) { if (!CF[f]) { CF[f] = { mons: [], boss: 0, bossAt: Date.now() + 60e3 }; for (let i = 0; i < CF_N; i++) CF[f].mons.push(cfMon(f, cfKind())); } const F = CF[f];
  if (!F.boss && Date.now() >= F.bossAt) { const m = cfMon(f, 4); F.mons.push(m); F.boss = m.id; cfCast(f, { t: 'cfn', f, m: cfPub(m) }); cfCast(f, { t: 'news', text: ({ l: '🐋 새벽빛 들판에 「새벽 구름고래」', d: '🐢 그림자 숲에 「천둥 거북」', x: '🐉 크리스탈 골짜기에 「수정 용」', w: '🐋 숲속 빈터에 「숲의 큰 고래구름」', m: '🐢 산기슭 언덕에 「천둥 거북」', v: '👑 눈꽃 언덕에 「얼음 왕의 그림자」', i: '👑 얼음 성에 「잠든 얼음 왕의 그림자」', s: '🐳 별바다에 「별바다의 고래」' })[f] + '가 나타났어요! 함께 쓰러뜨려요' }); }
  return F; }
const cfPub = m => [m.id, m.k, m.s, m.b, m.hp, m.mhp];
function cfMembers(f) { const L = []; for (const [w, p] of players) if (p.cf === f) L.push([w, p]); return L; }
function cfCast(f, msg) { for (const [w] of cfMembers(f)) send(w, msg); }
function cfLeave(p) { if (p && p.cf) { const f = p.cf; p.cf = null; cfCast(f, { t: 'cfp', f, n: cfMembers(f).length }); } }
setInterval(() => { for (const f of ['l', 'd', 'x', 'i', 's']) if (CF[f] && !cfMembers(f).length && CF[f].mons.length < CF_N) { while (CF[f].mons.filter(m => m.k < 4).length < CF_N) CF[f].mons.push(cfMon(f, cfKind())); } }, 60e3);
function celDay(s) { const d = kstDay(); if (!s.cel || typeof s.cel !== 'object' || s.cel.d !== d) s.cel = { d, m: 0, eat: 0 }; return s.cel; }
function alOf(s) { if (!s.al || typeof s.al !== 'object') s.al = { ch: 0, l: 0, d: 0, pick: '', sw: 0 }; return s.al; }
/* ---------- 🎉 구름 위 나라 그랜드 오픈 (2026-11-18 · 조돌맹과 정함): 정한 날 · 시각에 모두에게 한꺼번에 열려요 · 구름 위는 새 서버처럼 0부터
   용사 Lv30이면 나그네 이야기(1~3장 · 길 고르기)는 미리 · 들어가는 건 오픈 뒤 · 땅은 날짜마다 열려요 · 구름 Lv은 따로 · 최초 기록 · 4주 시즌 순위 ---------- */
const GO_AT0 = Date.parse('2026-11-21T21:00:00+09:00'), GO_LV = 30, GO_LAND = { x: 3, i: 7, p: 14, s: 21 }, GO_SEASON = 28, GO_LATE = 14;
const goAt = () => (V && V.go && +V.go.at) || GO_AT0, goOpen = () => Date.now() >= goAt(), goDay = () => (Date.now() - goAt()) / 864e5;
const goLand = k => goOpen() && goDay() >= (GO_LAND[k] || 0), goWeek1 = () => goOpen() && goDay() < 7;
const goPub = () => ({ t: 'go', at: goAt(), now: Date.now(), land: GO_LAND, season: GO_SEASON, lv: GO_LV, gf: (V && V.gf) || {}, gse: V && V.gse ? 1 : 0 });
const goRank = () => Object.entries((V && V.gr) || {}).sort((a, b) => b[1][1] - a[1][1]).slice(0, 10).map(e => e[1]);
function goFirst(k, name, text) { if (!V) return; const F = V.gf = V.gf || {};
  if (k === 'foot') { F.foot = F.foot || []; if (F.foot.length >= 3 || F.foot.some(x => x[0] === name)) return false; F.foot.push([name, Date.now()]); }
  else { if (F[k]) return false; F[k] = [name, Date.now()]; }
  vMark(); broadcast({ t: 'big', g: 4, text }); broadcast(goPub()); return true; }
/* ☁️ 구름 Lv: 구름 위에서 사냥 · 낚시하면 올라요 · 마을 용사 레벨과 따로 (구름 위 힘은 이걸로) */
const CLV_NEED = L => Math.round(30 + 8 * Math.pow(L, 1.6)), CLV_CUM = [0, 0]; for (let L = 1; L < 99; L++) CLV_CUM[L + 1] = CLV_CUM[L] + CLV_NEED(L);
const clvOf = s => { const x = Math.max(0, +(s && s.clv) || 0); let L = 1; while (L < 99 && x >= CLV_CUM[L + 1]) L++; return L; };
function clvAdd(ws, p, s, n) { if (!(n > 0) || !s) return; if (p && p.key && !cuTop(p.key, 'hl')) n *= 2; if (s.gin && s.gin > goAt() + GO_LATE * 864e5) n *= 2;   /* 늦은 개척자 2배 */
  const b = clvOf(s); s.clv = Math.round((+s.clv || 0) + n); const L = clvOf(s);
  if (p && !p.admin && V && goOpen() && !V.gse) { V.gr = V.gr || {}; V.gr[p.key] = [p.name, s.clv, L]; vMark(); }
  if (ws) send(ws, { t: 'clv', xp: s.clv, up: L > b ? L : 0 });
  if (L > b && L >= 30 && p && !p.admin) goFirst('lv30', p.name, '☁️👑 ' + p.name + ' 님이 처음으로 구름 Lv30에 닿았어요!'); }
setInterval(() => { if (!V) return;   /* 오픈 순간 · 시즌 끝 */
  if (goOpen() && !V.gann) { V.gann = 1; vMark(); broadcast(goPub()); }   /* 2026-11-30: 구름 문은 찾는 곳이 되어 온 마을 큰 알림은 안 해요 (새 서버 · 런칭 뒤 처음 온 사람 화면을 가렸어요) */
  if (goOpen() && goDay() >= GO_SEASON && !V.gse) { V.gse = 1; vMark(); const top = Object.entries(V.gr || {}).sort((a, b) => b[1][1] - a[1][1]).slice(0, 3);
    top.forEach(([key, r], i) => { enhPack(key, 'S', '☁️ 오픈 시즌 ' + (i + 1) + '등', 3 - i); giveCosTo(key, ['t_gking' + (i + 1)]).catch(() => { }); });
    broadcast({ t: 'big', g: 4, text: '☁️🏆 구름 위 나라 오픈 시즌이 끝났어요! ' + top.map((e, i) => ['🥇', '🥈', '🥉'][i] + ' ' + e[1][0]).join(' · ') }); broadcast(goPub()); } }, 15e3);
const HUNT_OFF = true;   /* ⚔️🌾 2026-12-02 저녁 조돌맹 「사냥 · 농사 둘 다 빼」: 꿈의 문 · 들판 · 레이드 · 천상계 필드 · 수호자 입구를 막아요 (코드는 남김) */
const alReady = (s, me) => me.admin || !!s.gin || (Array.isArray(s.ez) && s.ez.includes(1));   /* 2026-12-02 저녁: 예전 용사 Lv30 → 「⛰️ 물결 산」 물가를 열면 */   /* 2026-11-18: Lv30 (심연 조건 없앰) · 들어가는 건 오픈 뒤 */
const AL_LV = GO_LV;
const celPub = (s, me) => { const c = celDay(s), a = alOf(s); return { t: 'cel', al: a, ready: alReady(s, me), open: goOpen() ? 1 : 0, at: goAt(), clv: +s.clv || 0, left: 999,   /* 2026-12-03 조돌맹: 구름 숨결 제한 없앰 */ eat: c.eat | 0, buy: c.buy | 0, celd: s.celd || {}, celc: s.celc | 0, pk: pkPub(), admin: !!me.admin }; };
/* ---------- ⛰️ 가장 높은 곳 (2026-11-17): 새벽빛 들판(빛) · 그림자 숲(그림자) 저울을 둘 다 채우면 그 주에 문이 열려요 → 「새벽과 밤의 수호자」 (주 1번)
   수호자는 20초마다 빛 ↔ 그림자 모습이 바뀌고, 반대편 길을 고른 사람이 1.5배로 때려요 · 공격 무늬는 시간으로 모든 화면이 같이 계산 (위치는 안 보내요) ---------- */
const PK_GOAL = 150, PK_HP = 400000,   /* 2026-11-18 구름 Lv에 맞춰 (예전 250만) */ PK_PT = [1, 1, 1, 5, 30];
function pkOf() { if (!V) return null; const w = wkId(); if (!V.pk || V.pk.w !== w) { V.pk = { w, l: 0, d: 0, op: 0, hp: PK_HP, mhp: PK_HP, dm: {}, clr: 0 }; vMark(); } return V.pk; }
const pkPub = () => { const p = pkOf(); return p ? { l: p.l | 0, d: p.d | 0, g: PK_GOAL, op: p.op | 0, hp: p.hp, mhp: p.mhp, clr: p.clr | 0 } : null; };
function celCast(msg) { for (const [w, p] of players) if (p.celAt) send(w, msg); }
function pkAdd(f, k) { const p = pkOf(); if (!p || p.op || (f !== 'l' && f !== 'd')) return; const b = p[f] | 0; p[f] = Math.min(PK_GOAL, b + PK_PT[k]); if (p[f] === b) return; vMark();
  if (p.l >= PK_GOAL && p.d >= PK_GOAL && goLand('p')) { p.op = 1; broadcast({ t: 'news', text: '⛰️ 빛과 그림자의 저울이 모두 찼어요! 구름 위 가장 높은 곳의 문이 열렸어요' }); }
  celCast({ t: 'pk', pk: pkPub() }); }
const csN = h => { let n = 0; const inv = Array.isArray(h && h.inv) ? h.inv : []; for (const k of RPG_SLOTS) { const it = inv[h['ceq' + k]]; if (it && it.t === k && it.cs) n++; } return n; };   // ☁️ 구름 장비 몇 개 꼈는지
const CEL_SHOP = { breath: 60, es: 40, tk: 25 }   /* 2026-11-17: 장비는 상점에서 안 팔아요 (구름 위 장비는 드랍으로만) */, CEL_BUY_MIN = 20;
const CEL_RQ = [1, 2, 5, 10, 16, 24, 34, 46, 60];   /* 구름 장비 착용: 구름 Lv */
function celGear(s, g, sl) { const h = s.hunt = s.hunt || {}; h.inv = Array.isArray(h.inv) ? h.inv : []; const it = mkItem(10, g, sl); it.rq = CEL_RQ[it.g | 0]; it.n = 16; it.cs = alOf(s).pick === 'd' ? 'd' : 'l'; invPut(h, it); return it; }
/* 🌾 새벽 들녘 농장 (2026-12-01 조돌맹 「낚시도 사냥도 안 하고 싶은 사람도 · 심고 팔고 돈 벌기」): 골드는 서버가 직접 (심을 때 빼고 · 거둘 때 더해요)
   FARM_C [이름, 씨앗 값, 거둔 값, 자라는 분, 농장 Lv, (나무면) 첫 열매 분] · index.html FARM_C와 같아요 · 나무는 한 번 심으면 열매가 계속 (3개까지 모여요) */
const FARM_C = { radish: ['무', 20, 120, 5, 1], potato: ['감자', 60, 400, 15, 1], rice: ['벼', 150, 1000, 30, 2], carrot: ['당근', 400, 2600, 60, 3], corn: ['옥수수', 900, 5600, 120, 4], straw: ['딸기', 2000, 11000, 180, 5],
  pump: ['호박', 5000, 26000, 360, 7], melon: ['수박', 12000, 62000, 600, 9], sunf: ['해바라기', 30000, 150000, 900, 11], apple: ['사과나무', 100000, 40000, 240, 13, 720], peach: ['복숭아나무', 300000, 110000, 360, 16, 1080],
  grape: ['포도나무', 1000000, 240000, 360, 19, 1440], tea: ['찻잎', 200000, 900000, 600, 22], gins: ['인삼', 1000000, 4600000, 1440, 26], lotus: ['연꽃', 2000000, 6800000, 1440, 30], smelon: ['별빛 수박', 4000000, 11000000, 1440, 35], mpeach: ['달빛 복숭아나무', 30000000, 2200000, 360, 40, 2880] };   /* 2026-12-02 조돌맹 「농사만 하고 싶은 사람도」: Lv19~40 작물 6종 · 한 칸 시간당 4만~36만 (같은 단계 낚시보다 낮게) */
const FARM_K = process.env.TEST_FARM ? 1 / 300 : 1, FARM_GOLD = .04;   /* 황금 작물 4% · 값 5배 (나무 열매는 아니에요) */   /* 시험 서버만 빨리 자라요 */
/* 🌾 새벽 들녘 통째로 (2026-12-02 조돌맹 「16칸밖에 없다니 · 큰 맵 하나를 통으로 · 전부 쓰고 꾸미라고」): 새벽 들판 남쪽 풀밭 전체(FL)가 사람마다 자기 들녘
   F.p {"x,y": 작물} · F.n 한꺼번에 기를 수 있는 자리 (FARM_N0 24 공짜 · 300까지) · F.o [[꾸밈 id, x, y]] (내 섬 ISL_OBJ 그대로) · F.inv 가진 꾸밈 (치우면 돌아와요)
   F.dd {d 오늘, m 기른 분} · farmBud(Lv)분까지는 그대로 · 넘으면 경험치 없이 값 절반 · 두 배 넘으면 1/5 (헤비 유저가 땅만 넓혀서 다 가져가지 않게) · F.rp 거두면 같은 씨앗 다시 심기 */
const FARM_MAX = 300, FARM_N0 = 24, farmSlotCost = n => n < FARM_N0 ? 0 : Math.min(3e6, 1e5 + 1e4 * (n - FARM_N0)), farmNeed = L => Math.round(60 * Math.pow(L, 1.8)), farmBud = L => 8000 + 800 * L;
const FL = { x0: 268, x1: 322, y0: 78, sign: '295,78' }, flCoast = x => Math.round(100 + 3 * Math.sin(x / 23) + 2 * Math.sin(x / 9.3)), FARM_OMAX = [400, 200];   /* 꾸밈 땅 · 물건 최대 */
const farmIn = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= FL.x0 && x < FL.x1 && y >= FL.y0 && y < flCoast(x) && (x + ',' + y) !== FL.sign;
const farmDay = () => Math.floor((Date.now() + 9 * 3600e3) / 864e5);
function farmOf(s) { const f = s.farm && typeof s.farm === 'object' ? s.farm : (s.farm = { lv: 1, xp: 0, n: FARM_N0, p: {} }); f.lv = Math.max(1, Math.min(99, f.lv | 0)); f.xp = Math.max(0, Math.floor(+f.xp || 0)); f.n = Math.max(FARM_N0, Math.min(FARM_MAX, f.n | 0));
  if (Array.isArray(f.p)) { const o = {}; f.p.forEach((q, i) => { if (q) o[(288 + (i % 8) * 2) + ',' + (84 + ((i / 8) | 0) * 3)] = q; }); f.p = o; }   /* 예전 16칸 → 같은 자리 그대로 */
  if (!f.p || typeof f.p !== 'object') f.p = {}; if (!Array.isArray(f.o)) f.o = []; if (!f.inv || typeof f.inv !== 'object') f.inv = {}; if (!f.d || typeof f.d !== 'object') f.d = {}; if (!f.g || typeof f.g !== 'object') f.g = {}; f.rp = !!f.rp;
  /* 🪧 2026-12-03 조돌맹 「꾸미는 곳은 내 땅 하나」: 쉼터에 놓았던 것 · 내 섬에서 산 것은 한 번 가방으로 (압수 없이) */
  if (!f.om) { f.om = 1; for (const it of f.o) if (ISL_OBJ[it[0]]) f.inv[it[0]] = Math.min(999, (f.inv[it[0]] | 0) + 1); f.o = []; const h = s.isl && typeof s.isl === 'object' ? s.isl : null; if (h && h.own && typeof h.own === 'object') for (const id in h.own) if (ISL_OBJ[id] && !/^alof/.test(id)) f.inv[id] = Math.min(999, (f.inv[id] | 0) + (h.own[id] | 0)); }
  return f; }   /* d: 작물 도감(거둔 수) · g: 황금 작물 */
function farmOcc(F) { const g = {}, o = {}; for (const it of F.o) { const D = ISL_OBJ[it[0]]; if (!D) continue; for (let dx = 0; dx < D[1]; dx++) for (let dy = 0; dy < D[2]; dy++) (D[3] ? o : g)[(it[1] + dx) + ',' + (it[2] + dy)] = it; } return { g, o }; }
function farmTree(q, C, now) { if (!C[5] || !q) return; q.f = Math.max(0, Math.min(3, q.f | 0)); if (!q.nx) q.nx = q.t + C[5] * 60e3 * FARM_K; while (q.f < 3 && now >= q.nx) { q.f++; q.nx += C[3] * 60e3 * FARM_K; } }
function farmMsg(ws, me, m) { const s = me.save; if (!s) return; const now = Date.now(); if (m.t !== 'farm_get' && now - (me.fmT || 0) < 200) return; me.fmT = now; const F = farmOf(s); let dg = 0, oCh = false; const out = [], pd = {};
  const gold = () => (Number(s.gold) || 0) + dg, used = () => Object.keys(F.p).length;
  const fin = () => { if (dg) { s.gold = (Number(s.gold) || 0) + dg; s.rev = (s.rev | 0) + 1; } queueSave(me.key, s); if (dg) sendEnh(ws, me, { dgold: dg, rev: s.rev });
    const d = { lv: F.lv, xp: F.xp, n: F.n, d: F.d, g: F.g, dd: F.dd, rp: F.rp, inv: F.inv, p: pd }; if (oCh) d.o = F.o; send(ws, { t: 'farm', d, now, note: out.join(' · ') || undefined }); };
  if (m.t === 'farm_get') { queueSave(me.key, s); return send(ws, { t: 'farm', farm: F, now }); }
  if (m.t === 'farm_rp') { F.rp = !!m.on; return fin(); }
  if (m.t === 'farm_slot') { const want = Math.max(1, Math.min(50, m.n | 0)); let k = 0; while (k < want && F.n < FARM_MAX) { const c = farmSlotCost(F.n); if (gold() < c) break; dg -= c; F.n++; k++; } if (!k) return send(ws, { t: 'news', text: '🌾 골드가 모자라요 (' + farmSlotCost(F.n).toLocaleString() + ')' }); out.push('🌾 기를 자리 ' + F.n + '곳이 됐어요'); return fin(); }
  if (m.t === 'farm_plant') return send(ws, { t: 'news', text: '🏡 농사는 없어졌어요 · 들녘은 내 쉼터로 꾸며요' });   /* 🌾 2026-12-02 저녁 조돌맹 「농사 빼 · 들녘은 쉼터로」 */
  if (m.t === 'farm_plant0') { const C = FARM_C[m.c]; if (!C) return fin(); if (F.lv < C[4]) return send(ws, { t: 'news', text: '🌾 농장 Lv' + C[4] + '부터 심을 수 있어요' }); const occ = farmOcc(F); let k = 0, why = '';
    const xy = Array.isArray(m.xy) ? m.xy.slice(0, 60) : [[m.x, m.y]];
    for (const it of xy) { if (!Array.isArray(it)) continue; const x = it[0], y = it[1], key = x + ',' + y; if (!farmIn(x, y) || F.p[key] || occ.g[key] || occ.o[key]) continue; if (used() >= F.n) { why = '기를 자리가 다 찼어요 · 자리를 늘려요'; break; } if (gold() < C[1]) { why = '씨앗 값이 모자라요'; break; }
      dg -= C[1]; F.p[key] = pd[key] = { c: m.c, t: now }; k++; }
    if (why && !k) out.push('🌾 ' + why); else if (why) out.push('🌱 ' + k + '곳 심었어요 · ' + why); return fin(); }
  if (m.t === 'farm_cut') { const key = String(m.k || ''); if (F.p[key]) { delete F.p[key]; pd[key] = 0; out.push('🪓 비웠어요'); } return fin(); }
  if (m.t === 'farm_buy') { const D = ISL_OBJ[m.id], n = Math.max(1, Math.min(20, m.n | 0)); if (!D || !(D[0] > 0)) return fin(); if (gold() < D[0] * n) return send(ws, { t: 'news', text: '🪑 골드가 모자라요 (' + (D[0] * n).toLocaleString() + ')' }); dg -= D[0] * n; F.inv[m.id] = Math.min(999, (F.inv[m.id] | 0) + n); out.push('🪑 꾸밈을 샀어요 · 가방에 ' + F.inv[m.id] + '개'); return fin(); }
  if (m.t === 'farm_put') { const id = String(m.id || ''), D = ISL_OBJ[id], x = m.x, y = m.y; if (!D || !((F.inv[id] | 0) > 0)) return fin(); const occ = farmOcc(F);
    if (F.o.filter(it => ISL_OBJ[it[0]] && (ISL_OBJ[it[0]][3] ? 1 : 0) === (D[3] ? 1 : 0)).length >= FARM_OMAX[D[3] ? 1 : 0]) return send(ws, { t: 'news', text: '🪑 들녘에 더 놓을 수 없어요' });
    for (let dx = 0; dx < D[1]; dx++) for (let dy = 0; dy < D[2]; dy++) { const key = (x + dx) + ',' + (y + dy); if (!farmIn(x + dx, y + dy) || F.p[key] || (D[3] ? occ.o[key] : occ.g[key])) return send(ws, { t: 'news', text: '🪑 여기엔 못 놓아요' }); }
    F.o.push([id, x, y]); F.inv[id]--; if (!F.inv[id]) delete F.inv[id]; oCh = true; return fin(); }
  if (m.t === 'farm_take') { const occ = farmOcc(F), key = m.x + ',' + m.y, it = occ.o[key] || occ.g[key]; if (!it) return fin(); const i = F.o.indexOf(it); if (i >= 0) { F.o.splice(i, 1); F.inv[it[0]] = Math.min(999, (F.inv[it[0]] | 0) + 1); oCh = true; } return fin(); }
  if (m.t === 'farm_clear') { F.rp = false; m = { t: 'farm_harv', clr0: 1 }; }   /* 남은 작물: 다 자란 건 거두고 나머지는 비워요 (아래 harv 뒤에) */
  if (m.t === 'farm_harv') { F.rp = false; let n = 0, xp = 0, re = 0, tired = false; const day = farmDay(); if (!F.dd || F.dd.d !== day) F.dd = { d: day, m: 0 }; const B = farmBud(F.lv);
    const unit = (C, mult) => { const m0 = F.dd.m; F.dd.m += C[3]; const k = m0 < B ? 1 : m0 < 2 * B ? .5 : .2; if (k < 1) tired = true; dg += Math.round(C[2] * mult * k); if (k === 1) xp += Math.ceil(C[3] / 2); };
    const ks = Array.isArray(m.ks) ? m.ks.slice(0, 400).map(String) : Object.keys(F.p);
    for (const key of ks) { const q = F.p[key]; if (!q) continue; const C = FARM_C[q.c]; if (!C) { delete F.p[key]; pd[key] = 0; continue; }
      if (C[5]) { const full = (q.f | 0) >= 3; farmTree(q, C, now); if (q.f > 0) { for (let j = 0; j < q.f; j++) unit(C, 1); n += q.f; F.d[q.c] = (F.d[q.c] | 0) + q.f; if (full || q.f >= 3) q.nx = Math.max(q.nx, now + C[3] * 60e3 * FARM_K); q.f = 0; pd[key] = q; } continue; }
      if (now >= q.t + C[3] * 60e3 * FARM_K) { const gd = Math.random() < FARM_GOLD; unit(C, gd ? 5 : 1); n++; F.d[q.c] = (F.d[q.c] | 0) + 1;
        if (gd) { F.g[q.c] = (F.g[q.c] | 0) + 1; out.push('✨ 황금 ' + C[0] + '! (5배)'); if (F.g[q.c] === 1 && Object.keys(F.g).length === Object.keys(FARM_C).filter(k => !FARM_C[k][5]).length) broadcast({ t: 'news', text: '🌟 ' + me.name + ' 님이 황금 작물을 모두 거뒀어요' }); }
        if (F.rp && gold() >= C[1] && F.lv >= C[4]) { dg -= C[1]; F.p[key] = pd[key] = { c: q.c, t: now }; re++; } else { delete F.p[key]; pd[key] = 0; } } }
    if (m.clr0) { for (const k of Object.keys(F.p)) { delete F.p[k]; pd[k] = 0; } }
    if (!n) return fin(); F.xp += xp; if (xp) { const w = wkId(); s.wfx = s.wfx && s.wfx.w === w ? s.wfx : { w, n: 0 }; s.wfx.n += xp; rosterSet(me.key, me.name, s); }   /* 🌾 이번 주 농부 왕 (농장 경험치 = 기른 시간 · 하루 기운 안에서만) */
    out.push('🌾 ' + n + '개 거뒀어요 · 골드 +' + dg.toLocaleString() + (xp ? ' · 농장 경험치 +' + xp : '') + (re ? ' · 다시 심음 ' + re : '') + (tired ? ' · 오늘 들녘 기운을 넘겨서 값이 줄었어요' : ''));
    while (F.xp >= farmNeed(F.lv) && F.lv < 99) { F.xp -= farmNeed(F.lv); F.lv++; out.push('🌱 농장 Lv' + F.lv + '!'); if (F.lv % 5 === 0) { enhPack(me.key, F.lv % 20 === 0 ? 'A' : F.lv % 10 === 0 ? 'B' : 'C', '🌱 농장 Lv' + F.lv + ' 선물'); if (F.lv % 10 === 0) { rideOf(s).tk += 1; out.push('🎟️ 탈것 뽑기권 +1'); } }   /* 2026-12-02: 5레벨마다 강화 상자 · 10레벨마다 탈것 뽑기권 (Lv99까지) */ if (F.lv === 5 || F.lv === 10 || F.lv === 20) broadcast({ t: 'news', text: '🌾 ' + me.name + ' 님의 들녘이 농장 Lv' + F.lv + '이 됐어요' }); }
    return fin(); }
}
/* 🌲 마을 들판 처치: 용사 무기로 · 칩 · 골드(20초씩 모아서) · 정수 · 보통 사냥 장비 · 용사 경험치는 화면이 (보통 사냥과 같아요) */
const VFG = new Map();   // key → 모은 골드
function vfHit(ws, me, m, now) { const s = me.save, f = me.cf; if (!s || !CF[f]) return; if (now - (me.cfhT || 0) < 240) return; me.cfhT = now; const F = CF[f], mo = F.mons.find(x => x.id === (m.id | 0)); if (!mo || mo.hp <= 0) return;
  const h = s.hunt || {}, lv = Math.max(1, Math.min(200, (s.hu && s.hu.lv) | 0)), R = rpgSum(h, lv), cap = Math.round((2 + lv + 3 + R.atk) * 1.1 * 2.2 * 1.4 * 1.6 * 1.3 + 30), d = Math.max(1, Math.min(cap, m.d | 0));
  mo.hp -= d; mo.dm.set(me.key, (mo.dm.get(me.key) || 0) + d);
  if (mo.hp > 0) return cfQ(f, mo, me.id, d);
  F.mons = F.mons.filter(x => x !== mo); const K = CF_KINDS[f][mo.k], boss = mo.k === 4; if (boss) { F.boss = 0; F.bossAt = now + CF_BOSS_RESPAWN; }
  cfCast(f, { t: 'cfd', f, id: mo.id, by: me.name, k: mo.k });
  for (const [key, dmg] of mo.dm) { if (dmg < mo.mhp * (boss ? .03 : .15) && key !== me.key) continue; const l = liveByKey(key); if (!l) continue; const [w2, p2] = l, s2 = p2.save; if (!s2 || p2.cf !== f) continue;
    withLock(key, () => { const e = ebOf(s2), E = enhOf(s2), share = boss ? 1 : key === me.key ? 1 : .5, c = Math.round(K[3] * share); e.c = (e.c | 0) + c; VFG.set(key, (VFG.get(key) || 0) + Math.round(K[6] * share));
      let es = Math.random() < K[4] ? (boss ? 2 + ((Math.random() * 3) | 0) : 1) : 0; if (es) E.es = (E.es | 0) + es; const note = [(boss ? '🏆 ' : '') + K[0] + ' · 칩 +' + c.toLocaleString() + (es ? ' · 💠 +' + es : '')];
      const h2 = s2.hunt = s2.hunt || {}; h2.inv = Array.isArray(h2.inv) ? h2.inv : [];
      if (Math.random() < K[5] && h2.inv.length < 60) { const gw = boss ? [0, 4, 20, 34, 26, 12, 3.5, .5, 0] : [30, 34, 22, 10, 3, .8, .2, 0, 0]; let r = Math.random() * gw.reduce((x, y) => x + y, 0), g = 0; for (; g < 8; g++) { r -= gw[g]; if (r <= 0) break; } const it = mkItem(VF_TIER[f], g); invPut(h2, it); note.push('🎁 【' + RPG_GN[g] + '】 ' + RPG_SN[it.t]); }
      queueSave(key, s2); send(w2, { t: 'rpg', hunt: s2.hunt, c: e.c, note: note.join(' · ') }); if (es) sendEnh(w2, p2, {}); }).catch(() => { }); }
  setTimeout(() => { if (!CF[f]) return; if (!boss) { const nm = cfMon(f, cfKind()); CF[f].mons.push(nm); cfCast(f, { t: 'cfn', f, m: cfPub(nm) }); } }, boss ? 1000 : 15e3);
  if (boss) broadcast({ t: 'news', text: '🏆 ' + K[0] + '을(를) 쓰러뜨렸어요! (' + [...mo.dm.keys()].length + '명이 함께)' }); }
setInterval(() => { for (const [key, g] of VFG) { VFG.delete(key); if (!(g > 0)) continue; const l = liveByKey(key); if (!l) continue; const [w2, p2] = l; withLock(key, () => { const s2 = p2.save; if (!s2) return; s2.gold = (Number(s2.gold) || 0) + g; s2.rev = (s2.rev | 0) + 1; queueSave(key, s2); sendEnh(w2, p2, { dgold: g, rev: s2.rev }); }).catch(() => { }); } }, 20e3);
/* ⚔️ 꿈의 문 사냥터 함께 보기 (2026-12-01 · 조돌맹 「사냥터 몬스터는 모두 같은 걸 · 서버 데이터는 가성비 있게」)
   서버는 몬스터 목록 · 체력만 들고 있어요 (위치는 안 보내요 · 씨앗으로 화면마다 같은 자리에서 태어나요)
   때리기는 화면이 0.4초씩 모아 'hs_hit' 한 번 · 바뀐 체력 · 쓰러짐 · 새로 태어남도 0.5초마다 한 묶음 'hsu'로만 */
const HF_T = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 10, 12, 14, 16], HS_ABY = { 11: 3.3, 12: 10, 13: 30 }, HSF_N = 9, HS_RESP = 12e3, HS_BOSS_CD = 60e3;
const HSF = {}; let hsfSeq = 1; const HKC = new Map();   /* HKC: 키 → 처치 몫 [{fi,r,el,b}] (hunt_kill은 몫이 있어야 보상) */
function hsfMon(fi, b) { const t = HF_T[fi]; let r = 0; if (b) r = Math.random() < .5 ? 3 : 4; else { const w = [50, 28, 14, 5, 2]; let q = Math.random() * 99; for (; r < 4; r++) { q -= w[r]; if (q <= 0) break; } }
  const my = !b && Math.random() < .003 ? 1 : 0, el = !b && !my && Math.random() < .08 ? 1 : 0;
  const hp = Math.round((5 + r * 6) * (1 + t * 1.3) * 2.5 * (my ? 6 : 1) * (el ? 2.5 : 1) * (b ? 5 : 1) * (HS_ABY[fi] || 1));
  return { id: hsfSeq++, s: (Math.random() * 1e9) | 0, r, el, my, b: b ? 1 : 0, hp, mhp: hp, dm: new Map() }; }
const hsfPub = m => [m.id, m.s, m.r, m.el, m.my, m.b, m.hp, m.mhp];
function hsField(fi) { if (!HSF[fi]) { HSF[fi] = { mons: [], boss: 0, bossAt: 0, q: new Map(), k: [], n: [], idle: 0 }; for (let i = 0; i < HSF_N; i++) HSF[fi].mons.push(hsfMon(fi, 0)); } return HSF[fi]; }
const hsOk = fi => Number.isInteger(fi) && fi >= 0 && fi <= 13 && fi !== 10;
function hsMembers(fi) { const L = []; for (const [w, p] of players) if (p.hf === fi) L.push(w); return L; }
function hsMsg(ws, me, m) { const now = Date.now(), fi = m.f | 0;
  if (m.t === 'hs_join') { if (!hsOk(fi)) { me.hf = null; return; } me.hf = fi; const F = hsField(fi); F.idle = 0; return send(ws, { t: 'hsj', f: fi, m: F.mons.map(hsfPub) }); }
  if (m.t === 'hs_leave') { me.hf = null; return; }
  if (m.t === 'hs_who') { if (now - (me.hwT || 0) < 2000) return; me.hwT = now; const w = {}; for (const [, p] of players) if (p.hp_ && p.hp_.f >= 0 && now - p.hp_.at < 6000) (w[p.hp_.f] = w[p.hp_.f] || []).push(p.name); return send(ws, { t: 'hsw', w }); }
  if (me.hf !== fi || !HSF[fi]) return; const F = HSF[fi], s = me.save; if (!s) return;
  if (m.t === 'hs_boss') { if (F.boss || now < F.bossAt) return; const b = hsfMon(fi, 1); F.mons.push(b); F.boss = b.id; F.n.push(b); return; }
  if (m.t === 'hs_hit') { if (now - (me.hsT || 0) < 300) return; const gap = Math.min(1500, now - (me.hsT || now - 400)); me.hsT = now;
    const h = s.hunt || {}, lv = Math.max(1, Math.min(200, (s.hu && s.hu.lv) | 0)), R = rpgSum(h, lv), sky = fi >= 11 ? 1 + Math.max(0, clvOf(s) - 1) * .1 : 1;
    const one = (2 + lv + 3 + R.atk) * 1.1 * 1.15 * 1.5 * 2 * 1.3 * sky * 1.2, cap = Math.round(one * Math.max(2, gap / 160) + 20);   /* 한 몬스터에 0.16초마다 한 대 넘게는 안 쳐요 */
    for (const q of (Array.isArray(m.d) ? m.d : []).slice(0, 8)) { const mo = F.mons.find(x => x.id === (q[0] | 0)); if (!mo || mo.hp <= 0) continue; const d = Math.max(0, Math.min(cap, q[1] | 0)); if (!d) continue;
      mo.hp -= d; mo.dm.set(me.key, (mo.dm.get(me.key) || 0) + d); if (mo.hp > 0) { F.q.set(mo.id, mo.hp); continue; }
      F.q.delete(mo.id); F.mons = F.mons.filter(x => x !== mo); const ids = [];
      for (const [key, dmg] of mo.dm) { if (!mo.b && dmg < mo.mhp * .12 && key !== me.key) continue; const l = liveByKey(key); if (!l || l[1].hf !== fi) continue; ids.push(l[1].id); const c = HKC.get(key) || []; c.push({ fi, r: mo.r, el: mo.el, b: mo.b, my: mo.my, at: now }); while (c.length > 30) c.shift(); HKC.set(key, c); }
      F.k.push([mo.id, ids]);
      if (mo.b) { F.boss = 0; F.bossAt = now + HS_BOSS_CD; } else setTimeout(() => { const G = HSF[fi]; if (!G) return; const nm = hsfMon(fi, 0); G.mons.push(nm); G.n.push(nm); }, HS_RESP); }
    return; } }
/* 처치 몫 꺼내기 (hunt_kill에서): 30초 안 · 같은 사냥터 · 없으면 null */
function hsCredit(key, fi) { const c = HKC.get(key); if (!c) return null; const now = Date.now(); while (c.length && now - c[0].at > 30e3) c.shift(); const i = c.findIndex(x => x.fi === fi); if (i < 0) return null; return c.splice(i, 1)[0]; }
setInterval(() => { for (const k in HSF) { const F = HSF[k], fi = +k, W = hsMembers(fi);
    if (!W.length) { if ((F.idle = (F.idle || 0) + 1) > 600) delete HSF[k]; F.q.clear(); F.k = []; F.n = []; continue; } F.idle = 0;
    if (!F.q.size && !F.k.length && !F.n.length) continue;
    const msg = JSON.stringify({ t: 'hsu', f: fi, h: [...F.q], k: F.k, n: F.n.map(hsfPub) }); F.q.clear(); F.k = []; F.n = [];
    for (const w of W) if (w.readyState === 1) w.send(msg); } }, 500);
/* ☁️ 들판 체력도 0.4초마다 한 묶음 (예전엔 한 대마다 모두에게) */
const CFQ = {};
function cfQ(f, mo, by, d) { const q = CFQ[f] || (CFQ[f] = new Map()); q.set(mo.id, [mo.id, mo.hp, by, d]); }
setInterval(() => { for (const f in CFQ) { const q = CFQ[f]; if (!q.size) continue; const b = [...q.values()].filter(x => CF[f] && CF[f].mons.some(m => m.id === x[0])); q.clear(); if (b.length) cfCast(f, { t: 'cfh', f, b }); } }, 400);
function celMsg(ws, me, m) { const s = me.save; if (!s) return; const now = Date.now();
  if (m.t === 'cel_get') { try { if (alSgTk(ws, s, alOf(s))) { s.rev = (s.rev | 0) + 1; queueSave(me.key, s); } } catch (e) { } return send(ws, celPub(s, me)); }
  if (m.t === 'al_go') return withLock(me.key, () => {   // 나그네의 부탁: 1장 등불 · 2장 별 조각(돌려주기 l / 갖기 d) · 3장 갈림길(l / d) · 돌아오는 길(바꾸기 · 7일에 한 번)
    const a = alOf(s), st = m.step | 0, c = m.c === 'd' ? 'd' : 'l';
    if (!alReady(s, me)) return send(ws, { t: 'news', text: '🕯️ 나그네: 아직은… 「⛰️ 물결 산」 물가를 열면 다시 와 주세요' });
    if (st === 1 && a.ch === 0) a.ch = 1;
    else if (st === 2 && a.ch === 1) a.ch = 2;
    else if (st === 3 && a.ch === 2) { a.ch = 3; a[c] = (a[c] | 0) + 1; }
    else if (st === 6 && a.ch === 4 && a.pick && (goLand('x') || me.admin) && !(a.sg >= 1)) { a.sg = 1; }   /* 2026-11-18: 수호자 대신 날짜로 (오픈 D+3) */   /* 4장 수호자의 지도 → 💎 크리스탈 골짜기 */
    else if (st >= 7 && st <= 9 && a.ch === 4 && (a.sg | 0) === st - 6) { const d = s.celd || {}, cnt = (i0) => { let c = 0; for (let i = i0; i < i0 + 6; i++) if (d[i]) c++; return c; };
      if (st === 7 && cnt(30) < 3) return; if (st === 8 && cnt(36) < 3) return; if (st === 9 && !d[47]) return;
      if (!me.admin && ((st === 7 && !goLand('i')) || (st === 8 && !goLand('s')))) return send(ws, { t: 'news', text: '🕯️ 나그네: 다음 땅으로 가는 다리는 아직 구름에 덮여 있어요' }); a.sg = st - 5;
      if (!me.admin) goFirst(st === 7 ? 'x' : st === 8 ? 'i' : 's', me.name, st === 7 ? '💎👑 ' + me.name + ' 님이 처음으로 크리스탈 골짜기의 노래를 들었어요!' : st === 8 ? '❄️👑 ' + me.name + ' 님이 처음으로 얼음 성의 이야기를 들었어요!' : '🌌👑 ' + me.name + ' 님이 처음으로 별바다의 마지막 조각을 찾았어요!');
      if (st === 9) broadcast({ t: 'news', text: '🕊️ ' + me.name + ' 님이 별바다에서 마지막 조각을 찾아 나그네에게 건넸어요' }); }
    else if (st === 4 && a.ch === 3) { if (!goOpen()) s.gpre = 1; /* 🕯️ 오픈 전에 길을 고른 사람 = 사전 예약 */ a.ch = 4; a.pick = c; a[c] = (a[c] | 0) + 1; broadcast({ t: 'news', text: (c === 'l' ? '🌅 ' : '🌒 ') + me.name + ' 님이 갈림길에서 ' + (c === 'l' ? '빛' : '그림자') + '의 길을 골랐어요' }); }
    else if (st === 5 && a.ch === 4 && a.pick && c !== a.pick) { if (now - (a.sw || 0) < 7 * 864e5) return send(ws, { t: 'news', text: '🕯️ 길을 바꾸는 건 7일에 한 번이에요' }); a.pick = c; a.sw = now; a[c] = (a[c] | 0) + 1; }
    else { if (alSgTk(ws, s, a)) { s.rev = (s.rev | 0) + 1; queueSave(me.key, s); } return send(ws, celPub(s, me)); }
    alSgTk(ws, s, a);
    s.rev = (s.rev | 0) + 1; queueSave(me.key, s); send(ws, celPub(s, me)); });
  if (m.t === 'cel_in') { if (!me.admin && !s.gin && !(Array.isArray(s.ez) && s.ez.includes(6))) return send(ws, { t: 'cel_no', msg: '☁️ 구름 문 통행 값을 먼저 내요' });   /* 2026-12-02: 사냥 길은 골드가 적어서 용사 Lv40이면 통행 값 없이 */ if (!me.admin && !goOpen()) return send(ws, { t: 'cel_no', msg: '☁️ 구름 위 나라는 아직 열리지 않았어요 · 마을 팻말에서 오픈 시각을 확인해요' }); if (!me.admin && !alOf(s).pick) return send(ws, { t: 'cel_no', msg: '🕯️ 갈림길에서 길을 고른 사람만 들어갈 수 있어요' });
    if (!me.admin && !s.gin) { s.gin = now; const ids = []; if (s.gpre) ids.push('t_glamp'); if (now < goAt() + 3600e3) ids.push('t_gday'); if (goFirst('foot', me.name, '👣 ' + me.name + ' 님이 구름 위 나라에 ' + (((V && V.gf && V.gf.foot) || []).length + 1) + '번째로 첫 발을 디뎠어요!')) ids.push('t_gfoot');
      const got = giveCos(s, ids); queueSave(me.key, s); if (got.length) send(ws, { t: 'cos_got', ids: got }); } const P = celPub(s, me); if (P.left <= 0) return send(ws, { t: 'cel_no', msg: '☁️ 오늘 구름 숨결을 다 썼어요 · 내일 다시 와요' }); me.celAt = now; me.celT = now;
    { const h = s.hunt = s.hunt || {}; if (!h.cst) { h.cst = 1; h.inv = Array.isArray(h.inv) ? h.inv : []; const got = []; for (const sl of ['w', 'a', 'h']) { if (h.inv.length >= 60) break; const it = celGear(s, 1, sl); it.rq = 1; h['ceq' + sl] = h.inv.indexOf(it); got.push(RPG_SN[sl]); } queueSave(me.key, s);   // ☁️ 첫 구름 장비 (나그네의 선물) · 구름 위에선 구름 장비만 써요
      send(ws, { t: 'rpg', hunt: h, note: '🕯️ 나그네가 건넨 첫 구름 장비: ' + got.join(' · ') + ' · 구름 위에선 구름 장비만 힘을 내요 (몬스터에게서 더 좋은 걸 얻어요)' }); } }
    return send(ws, Object.assign(P, { t: 'cel_ok' })); }
  if (m.t === 'cel_t') { if (!me.celAt) return; if (now - (me.celT || 0) < 55e3) return; me.celT = now; const c = celDay(s);  const P = celPub(s, me); if (P.left <= 0) { me.celAt = 0; cfLeave(me); return send(ws, { t: 'cel_out', msg: '☁️ 구름 숨결이 다했어요 · 별빛 광장으로 돌아가요' }); } return send(ws, { t: 'cel_left', left: P.left }); }
  if (m.t === 'cel_out') { me.celAt = 0; cfLeave(me); return; }
  if (m.t === 'cel_eat') { if (!me.celAt) return; const c = celDay(s); if ((c.eat | 0) >= 1) return send(ws, { t: 'news', text: '🍭 솜사탕은 하루에 한 번만 뜯을 수 있어요' }); c.eat = 1; queueSave(me.key, s); send(ws, { t: 'news', text: '🍭 달콤해요! 구름 숨결 +' + CEL_EAT + '분' }); return send(ws, { t: 'cel_left', left: celPub(s, me).left }); }
  if (m.t === 'cel_fish') return withLock(me.key, () => { if (!me.celAt) return; if (now - (me.cfT || 0) < 7000) return; me.cfT = now;
    const id = m.id | 0, F = CEL_FISH[id], sp = String(m.sp || '').slice(0, 1); if (!F || F[2].indexOf(sp) < 0) return;
    if (F[1] >= 2 && !me.admin) { const k = me.ctk || []; let u = -1; for (let i = F[1]; i < 5; i++) if ((k[i] | 0) > 0) { u = i; break; } if (u < 0) { console.warn('구름 표 없음', me.name, id); return; } k[u]--; }   /* ☁️ 12-07: 희귀 이상 구름 물고기는 서버가 정한 표만큼 */
    const rar = F[1], a = alOf(s), home = a.pick && ((a.pick === 'l') === (id < 12 || (id >= 24 && 'rc'.indexOf(sp) >= 0))) ? 1.2 : 1;
    const g = Math.round([3e5, 8e5, 2e6, 6e6, 2e7][rar] * home * skyK(s)), tk =   /* ☁️ 12-23: 구름 물고기 값도 내가 연 가장 좋은 물가만큼 (하늘 낚시터 3만 = 1배) */ [1, 2, 3, 6, 12][rar], es = rar >= 3 ? rar - 2 : 0;
    s.celd = s.celd && typeof s.celd === 'object' ? s.celd : {}; const first = !s.celd[id]; s.celd[id] = (s.celd[id] | 0) + 1; if (Math.random() < (first ? 1 : .08)) try { sfAdd(ws, me, 1, '🌠 별의 조각 +1 (구름 물고기)'); } catch (e) { }
    const e = enhOf(s), out = [], cc = [1, 2, 4, 8, 20][rar]; enhDaily(e, out); e.tk = Math.min(ENH.TK_MAX, e.tk + tk); if (es) e.es = (e.es | 0) + es; s.gold = (Number(s.gold) || 0) + g; s.celc = (s.celc | 0) + cc; s.rev = (s.rev | 0) + 1; queueSave(me.key, s);
    out.unshift('☁️ ' + F[0] + (first ? ' · 🆕 구름 도감!' : '') + ' · 골드 +' + g.toLocaleString() + ' · 강화권 +' + tk + (es ? ' · 💠 +' + es : '') + ' · 💧 +' + cc);
    clvAdd(ws, me, s, [6, 10, 18, 35, 70][rar]); sendEnh(ws, me, { dgold: g, rev: s.rev, note: out }); send(ws, { t: 'celd', celd: s.celd, celc: s.celc });
    if (rar >= 4) broadcast({ t: 'news', text: '☁️✨ ' + me.name + ' 님이 구름 위에서 전설 「' + F[0] + '」을(를) 낚았어요!' }); });
  if ((m.t === 'cf_join' || m.t === 'pk_join') && HUNT_OFF && !me.admin) return;   /* ⚔️ 2026-12-02 저녁: 사냥 없어짐 */
  if (m.t === 'cf_join' && VF_KEYS.includes(m.f)) { const f = m.f; cfLeave(me); me.cf = f; const F = cfField(f); send(ws, { t: 'cf', f, now, list: F.mons.map(cfPub) }); return cfCast(f, { t: 'cfp', f, n: cfMembers(f).length }); }   /* 🌲 마을 들판: 구름 위가 아니어도 */
  if (m.t === 'cf_join') { const f = ['l', 'd', 'x', 'i', 's'].includes(m.f) ? m.f : 'l'; if ('xis'.includes(f) && ((alOf(s).sg | 0) < { x: 1, i: 2, s: 3 }[f] || !goLand(f)) && !me.admin) return; if (!me.celAt) return; cfLeave(me); me.cf = f; const F = cfField(f); send(ws, { t: 'cf', f, now, list: F.mons.map(cfPub) }); return cfCast(f, { t: 'cfp', f, n: cfMembers(f).length }); }
  if (m.t === 'cf_leave') return cfLeave(me);
  if (m.t === 'pk_join') { if (!me.celAt) return; const p = pkOf(); if (!p) return; if (!p.op && p.l >= PK_GOAL && p.d >= PK_GOAL && goLand('p')) { p.op = 1; vMark(); } if (!p.op && !me.admin) return send(ws, { t: 'news', text: '⛰️ 아직 문이 닫혀 있어요' }); cfLeave(me); me.cf = 'p'; return send(ws, { t: 'pkj', now, pk: pkPub() }); }
  if (m.t === 'pk_hit') { if (me.cf !== 'p') return; const p = pkOf(); if (!p || !p.op || p.clr || p.hp <= 0) return; if (now - (me.cfhT || 0) < 240) return; me.cfhT = now;
    const h = s.hunt || {}, lv = clvOf(s), R = rpgSum(h, lv, true), cap = Math.round(((8 + lv * 3 + R.atk) * 1.1 * 2.2 * 1.3 + 60) * (1 + .04 * csN(h)) * 1.5 * 1.45), d = Math.max(1, Math.min(cap, m.d | 0));
    p.hp = Math.max(0, p.hp - d); p.dm[me.key] = (p.dm[me.key] | 0) + d; vMark();
    if (p.hp > 0) return cfCast('p', { t: 'pkh', hp: p.hp, by: me.id, d });
    p.clr = 1; cfCast('p', { t: 'pkd', by: me.name }); celCast({ t: 'pk', pk: pkPub() });
    { const top = Object.entries(p.dm).filter(([k]) => { const l = liveByKey(k); return !(l && l[1].admin); }).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => { const l = liveByKey(k); return l ? l[1].name : k; }); if (top.length) goFirst('pk', top.join(' · '), '⛰️👑 ' + top.join(' · ') + ' 님이 처음으로 「새벽과 밤의 수호자」를 고요하게 했어요!'); }
    const keys = Object.keys(p.dm); broadcast({ t: 'big', g: 4, text: '⛰️🏆 「새벽과 밤의 수호자」가 고요해졌어요! (' + keys.length + '명이 함께) 이번 주 가장 높은 곳에 평화가 와요' });
    for (const key of keys) { if ((p.dm[key] | 0) < p.mhp * .02 && keys.length > 1) continue; const l = liveByKey(key); if (!l) continue; const [w2, p2] = l, s2 = p2.save; if (!s2) continue;
      withLock(key, () => { const E = enhOf(s2), g = 5e7; alOf(s2).gd = 1; clvAdd(w2, p2, s2, 600); rideOf(s2).tk += 1; s2.gold = (Number(s2.gold) || 0) + g; E.es = (E.es | 0) + 10; s2.celc = (s2.celc | 0) + 300; const it = celGear(s2, Math.random() < .15 ? 8 : 7); setTimeout(() => enhPack(key, 'A', '⛰️ 수호자의 강화 상자'), 500);
        s2.rev = (s2.rev | 0) + 1; queueSave(key, s2); send(w2, { t: 'rpg', hunt: s2.hunt, note: '⛰️ 수호자의 선물 · 골드 +' + g.toLocaleString() + ' · 💠 +10 · 💧 +300 · 🎟️ 탈것 뽑기권 +1 · 🎁 ' + (it.cs === 'd' ? '밤구름' : '새벽구름') + ' 【' + RPG_GN[it.g] + '】 ' + RPG_SN[it.t] }); send(w2, { t: 'celc', n: s2.celc }); sendEnh(w2, p2, { dgold: g, rev: s2.rev }); }).catch(() => { }); }
    return; }
  if (m.t === 'cel_buy') return withLock(me.key, () => { if (!me.celAt) return; const k = String(m.k || ''), cost = CEL_SHOP[k]; if (!cost) return; const have = s.celc | 0; if (have < cost) return send(ws, { t: 'news', text: '💧 구름 방울이 모자라요 (' + have + '/' + cost + ')' });
    const E = enhOf(s); let note = '';
    if (k === 'breath') { const c = celDay(s); if (c.buy) return send(ws, { t: 'news', text: '⏳ 숨결 병은 하루에 한 번이에요' }); c.buy = 1; note = '⏳ 구름 숨결 +' + CEL_BUY_MIN + '분'; }
    else if (k === 'gear') { const h = s.hunt || {}; if (Array.isArray(h.inv) && h.inv.length >= 60) return send(ws, { t: 'news', text: '🎒 가방이 꽉 찼어요 · 분해하고 다시 와요' }); const it = celGear(s, Math.random() < .1 ? 8 : 7, RPG_SLOTS.includes(m.sl) ? m.sl : undefined); note = '🎁 ' + (it.cs === 'd' ? '밤구름' : '새벽구름') + ' 【' + RPG_GN[it.g] + '】 ' + RPG_SN[it.t]; }
    else if (k === 'es') { E.es = (E.es | 0) + 3; note = '💠 꿈의 정수 +3'; }
    else if (k === 'tk') { if (E.tk >= ENH.TK_MAX) return send(ws, { t: 'news', text: '강화권이 이미 가득해요' }); E.tk = Math.min(ENH.TK_MAX, E.tk + 5); note = '🎫 강화권 +5'; }
    s.celc = have - cost; s.rev = (s.rev | 0) + 1; queueSave(me.key, s);
    send(ws, { t: 'celc', n: s.celc, note }); if (k === 'gear') send(ws, { t: 'rpg', hunt: s.hunt }); if (k === 'es' || k === 'tk') sendEnh(ws, me, { rev: s.rev }); if (k === 'breath') send(ws, { t: 'cel_left', left: celPub(s, me).left }); });
  if (m.t === 'cf_hit' && VF_KEYS.includes(me.cf)) return vfHit(ws, me, m, now);
  if (m.t === 'cf_hit') { const f = me.cf; if (!f || !CF[f]) return; if (now - (me.cfhT || 0) < 240) return; me.cfhT = now; const F = CF[f], mo = F.mons.find(x => x.id === (m.id | 0)); if (!mo || mo.hp <= 0) return;
    const h = s.hunt || {}, lv = clvOf(s), R = rpgSum(h, lv, true), cap = Math.round(((8 + lv * 3 + R.atk) * 1.1 * 2.2 * 1.3 + 60) * (1 + .04 * csN(h)) * 1.45), d = Math.max(1, Math.min(cap, m.d | 0));   /* 2026-11-17 3단 베기 ×1.4 */
    mo.hp -= d; mo.dm.set(me.key, (mo.dm.get(me.key) || 0) + d);
    if (mo.hp > 0) return cfQ(f, mo, me.id, d);
    F.mons = F.mons.filter(x => x !== mo); const K = CF_KINDS[f][mo.k], boss = mo.k === 4; if (boss) { F.boss = 0; F.bossAt = now + CF_BOSS_RESPAWN; }
    cfCast(f, { t: 'cfd', f, id: mo.id, by: me.name, k: mo.k }); pkAdd(f, mo.k);
    for (const [key, dmg] of mo.dm) { if (dmg < mo.mhp * (boss ? .03 : .15) && key !== me.key) continue; const l = liveByKey(key); if (!l) continue; const [w2, p2] = l, s2 = p2.save; if (!s2 || p2.cf !== f) continue;
      withLock(key, () => { const e = ebOf(s2), E = enhOf(s2), a = alOf(s2), home = a.pick === f ? 1.2 : 1, share = boss ? 1 : key === me.key ? 1 : .5, c = Math.round(K[3] * home * share), cc = [1, 1, 1, 4, 25][mo.k]; e.c = (e.c | 0) + c; s2.celc = (s2.celc | 0) + cc;
        const w1 = goWeek1() ? 2 : 1; clvAdd(w2, p2, s2, Math.round([6, 6, 8, 30, 250][mo.k] * { l: 1, d: 1, x: 2, i: 3, s: 4 }[f] * (boss ? 1 : share)));
        let es = Math.random() < K[4] * w1 ? (boss ? 3 + ((Math.random() * 4) | 0) : 1) : 0; if (es) E.es = (E.es | 0) + es; const note = [(boss ? '🏆 ' : '✨ ') + K[0] + ' · 칩 +' + c.toLocaleString() + ' · 💧 +' + cc + (es ? ' · 💠 +' + es : '')];
        const h2 = s2.hunt = s2.hunt || {}; h2.inv = Array.isArray(h2.inv) ? h2.inv : [];
        if (Math.random() < K[5] * w1 && h2.inv.length < 60) { const gw = boss ? [0, 0, 6, 22, 34, 24, 10, 3.5, .5] : [6, 20, 30, 26, 12, 4.5, 1.2, .25, .05]; let r = Math.random() * gw.reduce((x, y) => x + y, 0), g = 0; for (; g < 8; g++) { r -= gw[g]; if (r <= 0) break; } const it = celGear(s2, g); note.push('🎁 ' + (it.cs === 'd' ? '밤구름' : '새벽구름') + ' 【' + RPG_GN[g] + '】 ' + RPG_SN[it.t]); }   // ☁️ 구름 위 드랍은 모두 구름 장비
        s2.rev = (s2.rev | 0) + 1; queueSave(key, s2); send(w2, { t: 'rpg', hunt: s2.hunt, c: e.c, note: note.join(' · ') }); send(w2, { t: 'celc', n: s2.celc }); if (es) sendEnh(w2, p2, { rev: s2.rev }); }).catch(() => { }); }
    setTimeout(() => { if (!CF[f]) return; if (!boss) { const nm = cfMon(f, cfKind()); CF[f].mons.push(nm); cfCast(f, { t: 'cfn', f, m: cfPub(nm) }); } }, boss ? 1000 : CF_RESPAWN);
    if (boss) broadcast({ t: 'news', text: '🏆 ' + K[0] + '을(를) 쓰러뜨렸어요! (' + [...mo.dm.keys()].length + '명이 함께)' }); return; }
}
/* ---------- 🐰 은비랜드 주인 몫 (2026-11-16): 손님이 잃은 칩의 20%가 은비랜드 주인(은비땅)에게 · 손님이 따로 내는 건 없어요 · 5분마다 모아서 ---------- */
const EB_OWNER = (process.env.EB_OWNER || '은비땅').trim(), EBO_RATE = .2, EBO_PEND = { n: 0 };
const keyByName = nm => { for (const [key, r] of rosterCache) if (r.name === nm) return key; return null; };
function ebOwnerShare(me, net) { if (net <= 0 || me.name === EB_OWNER) return; EBO_PEND.n += Math.floor(net * EBO_RATE); }
setInterval(() => { const n = EBO_PEND.n | 0; if (n < 1) return; const key = keyByName(EB_OWNER); if (!key) return; EBO_PEND.n = 0;
  withLock(key, async () => { const sv = await loadSave(key); if (!sv) return; const E = ebOf(sv); E.c = (E.c | 0) + n; queueSave(key, sv); const l = liveByKey(key); if (l) { l[1].save = sv; send(l[0], Object.assign(ebPub(sv, l[1]), { note: '🐰 은비랜드 주인 몫 · 칩 +' + fmtN(n) })); } }).catch(() => { EBO_PEND.n += n; }); }, 5 * 60e3);
/* ---------- 🔢 은비 주간 숫자 (2026-11-16): 한 주에 한 번 1~5 중 하나 고르기 (공짜) · 월요일 0시에 은비가 숫자를 뽑아 맞힌 사람 중 한 명에게 도토리 30개 · 아무도 못 맞히면 다음 주로 쌓여요 (최대 90) ---------- */
const EBN_BASE = 30, EBN_MAX = 90;
function ebnOf() { V.ebn = V.ebn && typeof V.ebn === 'object' ? V.ebn : { w: wfWeek(), picks: {}, pot: EBN_BASE, last: null }; return V.ebn; }
function ebnRoll() { if (!V) return; const N = ebnOf(), w = wfWeek(); if (N.w === w) return; const num = 1 + Math.floor(Math.random() * 5), hit = Object.entries(N.picks).filter(([, p]) => p.n === num);
  if (hit.length) { const [key, p] = hit[(Math.random() * hit.length) | 0]; const pot = N.pot | 0; withLock(key, () => medAdd(key, pot, '🔢 은비 주간 숫자 ' + num + ' 당첨', true)).catch(() => { }); addMail(key, '🔢 은비 주간 숫자 ' + num + ' 당첨! 도토리 ' + pot + '개'); broadcast({ t: 'news', text: '🔢 이번 주 은비 숫자는 「' + num + '」! ' + p.name + ' 님이 도토리 ' + pot + '개를 받았어요' + (hit.length > 1 ? ' (맞힌 ' + hit.length + '명 중 추첨)' : '') }); N.last = { num, name: p.name, pot, n: hit.length }; N.pot = EBN_BASE; }
  else { N.last = { num, name: '', pot: N.pot, n: 0 }; N.pot = Math.min(EBN_MAX, (N.pot | 0) + EBN_BASE); if (Object.keys(N.picks).length) broadcast({ t: 'news', text: '🔢 이번 주 은비 숫자는 「' + num + '」 · 아무도 못 맞혔어요! 다음 주 도토리 ' + N.pot + '개' }); }
  N.w = w; N.picks = {}; vMark(); }
setInterval(ebnRoll, 60000);
const ebnPub = me => { const N = ebnOf(), mine = N.picks[me.key]; return { t: 'ebn', w: N.w, pot: N.pot, mine: mine ? mine.n : 0, n: Object.keys(N.picks).length, last: N.last }; };
function ebnMsg(ws, me, m) { if (!V) return; ebnRoll(); const N = ebnOf();
  if (m.t === 'ebn_pick') { const n = m.n | 0; if (n < 1 || n > 5) return; if (N.picks[me.key]) return send(ws, { t: 'news', text: '🔢 이번 주 숫자는 이미 골랐어요 (' + N.picks[me.key].n + ')' }); N.picks[me.key] = { n, name: me.name }; vMark(); send(ws, { t: 'news', text: '🔢 「' + n + '」을(를) 골랐어요 · 월요일 0시에 은비가 숫자를 뽑아요' }); }
  send(ws, ebnPub(me)); }
/* ---------- ✨ 반짝 축제 (2026-11-16): 반짝 1위가 하루 한 번 · 30분 동안 마을 모두 반짝 확률 1.5배 ---------- */
const shfOn = () => !!(V && V.shf && V.shf.until > Date.now());
let SHK_C = { t: 0, k: '' }; const shKingKey = () => { const now = Date.now(); if (now - SHK_C.t > 60e3) { const b = shinyTop(); SHK_C = { t: now, k: b ? b.key : '' }; } return SHK_C.k; };
function shinyTop() { let best = null; for (const [key, r] of rosterCache) if ((r.sh | 0) > 0 && (!best || (r.sh | 0) > best.sh)) best = { key, name: r.name, sh: r.sh | 0 }; return best; }
function shfMsg(ws, me) { if (!V || !me.save) return; const top = shinyTop(); if (!top || top.key !== me.key) return send(ws, { t: 'news', text: '✨ 반짝 1위만 열 수 있어요' }); const d = kstDay(); if (V.shf && V.shf.d === d) return send(ws, { t: 'news', text: '✨ 반짝 축제는 하루에 한 번이에요' });
  V.shf = { d, until: Date.now() + 30 * 60e3, by: me.name }; vMark(); broadcast({ t: 'news', text: '✨🎉 반짝 1위 ' + me.name + ' 님이 「반짝 축제」를 열었어요! 30분 동안 모두 반짝 확률 1.5배' }); broadcast({ t: 'shf', until: V.shf.until, by: me.name }); }
/* ---------- ⚔️ 용사 1위 통행세 (2026-11-16): 꿈의 문을 지나 사냥하는 사람이 번 칩의 3%가 용사 1위에게 (1위 본인은 안 내요) · 5분마다 모아서 ---------- */
const HUNT_CAP_LV = 40, HUNT_CAP_N = 1000, HUNT_CAP_B = 12, HT_RATE = .03;
const HT_PEND = new Map();   // key -> 모인 칩
function hunterTop() { let best = null; for (const [key, r] of rosterCache) if (!best || (r.hlv | 0) > best.hlv) best = { key, name: r.name, hlv: r.hlv | 0 }; return best && best.hlv > 0 ? best : null; }
function hunterTax(me, c) { return 0;   /* 2026-12-02: 1위 통행세 없앰 (순위가 돈이 되지 않게) */ const top = hunterTop(); if (!top || top.key === me.key || c < 30) return 0; const tx = Math.floor(c * HT_RATE); if (tx < 1) return 0; HT_PEND.set(top.key, (HT_PEND.get(top.key) || 0) + tx); return tx; }
setInterval(() => { for (const [key, n] of HT_PEND) { HT_PEND.delete(key); withLock(key, async () => { const sv = await loadSave(key); if (!sv) return; const E = ebOf(sv); E.c = (E.c | 0) + n; queueSave(key, sv); const l = liveByKey(key); if (l) { l[1].save = sv; send(l[0], { t: 'hunt', hunt: sv.hunt || {}, c: E.c, note: '⚔️ 용사 1위 통행세 · 칩 +' + n.toLocaleString() }); } }).catch(() => { }); } }, 5 * 60e3);
/* ---------- 👑 손맛 왕의 마을 (2026-11-16): 세금 · 마을 공지 · 손맛 축제 · 벤치 · 벌집 놓기/치우기 · 마을 사람 부탁 허락 ----------
   세금은 산 사람이 서버에서 직접 내요 (가게 골드 구매의 0~5%) · 왕 몫은 하루 10억까지, 5분마다 모아서 보내요 */
const KT_TAX_OFF = true;   /* 2026-12-02: 손맛 왕 세금 없앰 (가게 살 때 1위에게 골드가 가던 것) */
const KT_PAY_DAY = 3e8, KT_KING_DAY = 1e9, KT_ONE = 5e7, KT_PROP_MAX = 16, KT_REQ_MAX = 20;
const ktOf = () => { V.kt = V.kt && typeof V.kt === 'object' ? V.kt : {}; const K = V.kt; K.rate = Math.max(0, Math.min(5, K.rate | 0)); K.pend = +K.pend || 0; K.p = K.p && typeof K.p === 'object' ? K.p : { rm: [], add: [] }; K.p.rm = Array.isArray(K.p.rm) ? K.p.rm : []; K.p.add = Array.isArray(K.p.add) ? K.p.add : []; K.req = Array.isArray(K.req) ? K.req : []; return K; };
const ktPub = () => { if (!V) return null; const K = ktOf(), now = Date.now(); return { rate: K.rate, got: K.gotD === kstDay() ? K.got | 0 : 0, tot: +K.tot || 0, p: K.p, req: K.req.map(r => ({ id: r.id, n: r.n, k: r.k, x: r.x, y: r.y, op: r.op, why: r.why })), note: K.note && now - K.note.at < 6 * 3600e3 ? K.note : null, fest: K.fest && K.fest.until > now ? K.fest : null }; };
const isKing = me => !!(sdKing && me && me.key === sdKing.key);
function ktSend() { broadcast({ t: 'kt', kt: ktPub(), king: kingPub() }); }
function ktMsg(ws, me, m) {
  if (!V || !me.save) return; const K = ktOf(), now = Date.now(), day = kstDay();
  if (m.t === 'kt_get') return send(ws, { t: 'kt', kt: ktPub(), king: kingPub() });
  if (m.t === 'tax') {   // 가게에서 골드로 샀어요 → 왕 세금
    if (KT_TAX_OFF || !sdKing || isKing(me) || !K.rate) return; const b = Math.max(0, Math.min(2e10, Math.round(+m.b || 0))); let tax = Math.min(KT_ONE, Math.round(b * K.rate / 100)); if (tax < 1) return;
    const sv = me.save; if (sv.taxD !== day) { sv.taxD = day; sv.taxN = 0; } tax = Math.min(tax, KT_PAY_DAY - (sv.taxN | 0), Math.max(0, Number(sv.gold) || 0)); if (tax < 1) return;
    if (K.gotD !== day) { K.gotD = day; K.got = 0; } tax = Math.min(tax, KT_KING_DAY - (K.got | 0) - K.pend); if (tax < 1) return;
    sv.taxN = (sv.taxN | 0) + tax; K.pend += tax; vMark();
    return withLock(me.key, () => changeBag(me.key, { g: -tax }, '👑 세금 ' + tax.toLocaleString() + '골드 (손맛 왕 ' + sdKing.name + ' 님 · ' + K.rate + '%)')).catch(() => { });
  }
  if (m.t === 'kt_req') {   // 마을 사람의 부탁: 여기에 벤치 · 벌집을 놓거나 치워 주세요
    if (isKing(me)) return; const k = m.k === 'hive' ? 'hive' : 'bench', op = m.op === 'rm' ? 'rm' : 'add', x = m.x | 0, y = m.y | 0; if (x < 1 || x > 71 || y < 1 || y > 58) return send(ws, { t: 'news', text: '마을 안에서만 부탁할 수 있어요' });
    if (K.req.filter(r => r.key === me.key).length >= 2) return send(ws, { t: 'news', text: '부탁은 두 개까지 기다릴 수 있어요' });
    K.req.push({ id: (K.rid = (K.rid | 0) + 1), key: me.key, n: me.name, k, op, x, y, why: cleanText(m.why || '', 40), at: now }); while (K.req.length > KT_REQ_MAX) K.req.shift(); vMark(); ktSend();
    const l = liveByKey(sdKing && sdKing.key); if (l) send(l[0], { t: 'news', text: '📜 ' + me.name + ' 님의 부탁: ' + (op === 'rm' ? '치워 주세요' : '놓아 주세요') + ' (' + (k === 'hive' ? '벌집' : '벤치') + ') · 👑 마을 관리에서 허락해요' });
    return send(ws, { t: 'news', text: '📜 손맛 왕에게 부탁을 보냈어요' });
  }
  if (!isKing(me)) return send(ws, { t: 'news', text: '👑 손맛 왕만 할 수 있어요' });
  if (m.t === 'kt_rate') { K.rate = Math.max(0, Math.min(5, m.rate | 0)); vMark(); ktSend(); return broadcast({ t: 'news', text: '👑 손맛 왕 ' + me.name + ' 님이 가게 세금을 ' + K.rate + '%로 정했어요' + (K.rate ? ' (하루 한 사람 최대 ' + (KT_PAY_DAY / 1e8) + '억)' : '') }); }
  if (m.t === 'kt_note') { if (K.noteD === day) return send(ws, { t: 'news', text: '마을 공지는 하루에 한 번이에요' }); const text = cleanText(m.text || '', 60); if (text.length < 2) return; K.noteD = day; K.note = { text, by: me.name, at: now }; vMark(); ktSend(); return broadcast({ t: 'ktnote', text, by: me.name }); }
  if (m.t === 'kt_fest') { if (K.festD === day) return send(ws, { t: 'news', text: '손맛 축제는 하루에 한 번이에요' }); K.festD = day; K.fest = { until: now + 30 * 60e3, by: me.name }; vMark(); ktSend(); return broadcast({ t: 'news', text: '🎉 손맛 왕 ' + me.name + ' 님이 「손맛 축제」를 열었어요! 30분 동안 모두 물고기 판매가 +10%' }); }
  if (m.t === 'kt_prop' || m.t === 'kt_ok') {
    let o = m; if (m.t === 'kt_ok') { const i = K.req.findIndex(r => r.id === (m.id | 0)); if (i < 0) return; const r = K.req.splice(i, 1)[0]; const rl = liveByKey(r.key); if (!m.ok) { vMark(); ktSend(); if (rl) send(rl[0], { t: 'news', text: '👑 손맛 왕이 이번 부탁은 어렵대요' }); return; } o = r; if (rl) send(rl[0], { t: 'news', text: '👑 손맛 왕이 부탁을 들어줬어요!' }); }
    const k = o.k === 'hive' ? 'hive' : 'bench', x = o.x | 0, y = o.y | 0; if (x < 1 || x > 71 || y < 1 || y > 58) return;
    if (o.op === 'rm') { const ai = K.p.add.findIndex(a => a.x === x && a.y === y); if (ai >= 0) K.p.add.splice(ai, 1); else if (!K.p.rm.includes(x + ',' + y) && K.p.rm.length < 40) K.p.rm.push(x + ',' + y); }
    else { const ri = K.p.rm.indexOf(x + ',' + y); if (ri >= 0) K.p.rm.splice(ri, 1); else { if (K.p.add.length >= KT_PROP_MAX) return send(ws, { t: 'news', text: '새로 놓을 수 있는 건 ' + KT_PROP_MAX + '개까지예요' }); if (!K.p.add.some(a => a.x === x && a.y === y)) K.p.add.push({ k, x, y }); } }
    vMark(); ktSend(); return;
  }
}
setInterval(() => { if (!V) return; const K = ktOf(); if (K.pend < 1 || !sdKing) return; const g = Math.floor(K.pend), day = kstDay(); K.pend = 0; if (K.gotD !== day) { K.gotD = day; K.got = 0; } K.got = (K.got | 0) + g; K.tot = (+K.tot || 0) + g; vMark();
  changeBag(sdKing.key, { g }, '👑 마을 세금 +' + g.toLocaleString() + '골드').catch(() => { }); }, 5 * 60e3);

/* ---------- 💪 성실 보상 · 🔨 주간 경매 · 💠 칩으로 꿈의 정수 (2026-11-16) ----------
   성실 보상: 이번 주 직접 낚은 마릿수(손맛)로 단계마다 상자 · 자동 낚시는 안 쳐요
   경매: 골드로 입찰 · 밀리면 바로 돌려받아요 · 일요일 밤(월요일 0시)에 1등에게 · 쓴 골드는 사라져요 (골드 줄이기) */
const WH_STEPS = [[100, { tk: 30, es: 5, g: 500000 }], [300, { tk: 60, es: 12, g: 1500000 }], [700, { tk: 120, es: 25, g: 4000000 }], [1500, { tk: 240, es: 50, g: 10000000, ti: 't_hard1' }], [3000, { tk: 400, es: 90, g: 20000000, ti: 't_hard2' }]];   /* 2026-11-30: 골드 1/20 */   /* 2026-11-17 강화 보상 크게 */
const whOf = s => { const w = wfWeek(); if (!s.wh || s.wh.w !== w) s.wh = { w, n: 0, got: [] }; if (!Array.isArray(s.wh.got)) s.wh.got = []; return s.wh; };
function whAdd(s, n) { whOf(s).n += n; }
async function whClaim(ws, me) { return withLock(me.key, async () => { const s = me.save; if (!s) return; const W = whOf(s); const out = []; let gs = 0;
  for (let i = 0; i < WH_STEPS.length; i++) { const [need, r] = WH_STEPS[i]; if (W.n < need || W.got.includes(i)) continue; W.got.push(i);
    if (r.tk) { const e = enhOf(s); e.tk = Math.min(ENH.TK_MAX, e.tk + r.tk); } if (r.es) essAdd(s, r.es); gs += r.g ? prizeG(s, r.g) : 0; if (r.ti) { const g2 = giveCos(s, [r.ti]); if (g2.length) send(ws, { t: 'cos_got', ids: g2 }); }
    out.push(need + '마리: 강화권 ' + r.tk + (r.es ? ' · 💠 ' + r.es : '') + (r.ti ? ' · 칭호' : '')); }
  if (gs) { const rev = applyInv(s, { g: gs }); send(ws, { t: 'delta', d: { g: gs }, rev, why: null }); }
  queueSave(me.key, s); send(ws, { t: 'wh', wh: W, steps: WH_STEPS, enh: s.enh, note: out.length ? '💪 성실 보상! ' + out.join(' / ') : '' }); }); }
const AUC_PRIZE = [['💠 꿈의 정수 40개', s => essAdd(s, 40)], ['🌰 강화 별 주머니 ×3 (별 +120)', s => { const e = enhOf(s); e.star = (e.star | 0) + 120; while (e.lv < ENH.MAX && e.star >= ENH.S[e.lv]) { e.star -= ENH.S[e.lv]; e.lv++; } e.max = Math.max(e.max | 0, e.lv); }], ['🎟️ 강화권 300장', s => { const e = enhOf(s); e.tk = Math.min(ENH.TK_MAX, e.tk + 300); }]];
const AUC_MIN = 1e8;
const aucOf = () => { const w = wfWeek(); V.auc = V.auc && typeof V.auc === 'object' ? V.auc : { w, top: null, hist: [] }; if (!Array.isArray(V.auc.hist)) V.auc.hist = []; return V.auc; };
const aucPub = () => { const A = aucOf(), w = wfWeek(); return { t: 'auc', w, prize: AUC_PRIZE[w % AUC_PRIZE.length][0], top: A.w === w && A.top ? { name: A.top.name, bid: A.top.bid } : null, min: Math.max(AUC_MIN, A.w === w && A.top ? Math.ceil(A.top.bid * 1.05 / 1e6) * 1e6 : 0), hist: A.hist.slice(0, 5) }; };
function aucSettle() { if (!V) return; const A = aucOf(), w = wfWeek(); if (A.w === w) return; const top = A.top, pw = A.w; V.auc = { w, top: null, hist: A.hist }; vMark();
  if (top) { const P2 = AUC_PRIZE[pw % AUC_PRIZE.length]; V.auc.hist.unshift({ w: pw, name: top.name, bid: top.bid, prize: P2[0] }); V.auc.hist.length = Math.min(V.auc.hist.length, 20);
    withLock(top.key, async () => { const s2 = await loadSave(top.key); if (!s2) return; P2[1](s2); giveCos(s2, ['t_auc']); queueSave(top.key, s2); const l = liveByKey(top.key); if (l) { l[1].save = s2; send(l[0], { t: 'enh', enh: s2.enh }); send(l[0], { t: 'cos_got', ids: ['t_auc'] }); } addMail(top.key, '🔨 주간 경매 낙찰! ' + P2[0] + ' · 칭호 「경매의 큰손」'); }).catch(() => { });
    broadcast({ t: 'news', text: '🔨 이번 주 경매 낙찰! ' + top.name + ' 님 · ' + (top.bid / 1e8).toFixed(1) + '억 골드 · ' + P2[0] }); } }
setInterval(aucSettle, 60e3);
async function aucBid(ws, me, m) { if (!V || !me.save) return; aucSettle(); const A = aucOf(), P0 = aucPub(), g = Math.round(+m.g || 0);
  if (!(g >= P0.min) || g > 1e12) return send(ws, { t: 'news', text: '입찰은 ' + (P0.min / 1e8).toFixed(2) + '억 골드부터예요' });
  if (A.top && A.top.key === me.key) return send(ws, { t: 'news', text: '이미 1등이에요!' });
  return withLock('__auc', async () => { const cur = aucOf(); if (cur.top && g < Math.ceil(cur.top.bid * 1.05 / 1e6) * 1e6) return send(ws, { t: 'news', text: '누가 먼저 더 높게 불렀어요' });
    const s = me.save; if ((Number(s.gold) || 0) < g) return send(ws, { t: 'news', text: '골드가 모자라요' });
    await withLock(me.key, () => changeBag(me.key, { g: -g }, '🔨 경매 입찰 ' + (g / 1e8).toFixed(2) + '억'));
    const prev = cur.top; cur.top = { key: me.key, name: me.name, bid: g, at: Date.now() }; vMark();
    if (prev) { withLock(prev.key, () => changeBag(prev.key, { g: prev.bid }, '🔨 경매에서 밀렸어요 · ' + (prev.bid / 1e8).toFixed(2) + '억 돌려받았어요')).catch(() => { }); const l = liveByKey(prev.key); if (l) send(l[0], { t: 'news', text: '🔨 ' + me.name + ' 님이 더 높게 불렀어요! (' + (g / 1e8).toFixed(2) + '억)' }); }
    broadcast(aucPub()); broadcast({ t: 'news', text: '🔨 경매 · ' + me.name + ' 님 ' + (g / 1e8).toFixed(2) + '억 골드!' }); }); }
const ESS_CHIP = 1e7, ESS_CHIP_WK = 10;   // 💠 칩 1천만 → 꿈의 정수 1개 · 한 주 10개까지
/* 2026-11-17: 한 주 10개 제한을 풀었어요 · 원하는 만큼 (1 · 10 · 칩 모두) */
function essChip(ws, me, m) { return withLock(me.key, async () => { const s = me.save; if (!s) return; const e = ebOf(s), q = objOf(s, 'esc'), have = Math.floor((e.c || 0) / ESS_CHIP);
  const n = m && m.all ? have : Math.max(1, Math.min(100000, (m && m.n) | 0 || 1)); if (n < 1 || have < n) return send(ws, { t: 'news', text: '칩이 모자라요 (정수 1개 = 1천만 칩)' });
  e.c -= ESS_CHIP * n; q.n = (q.n | 0) + n; essAdd(s, n); queueSave(me.key, s); send(ws, { t: 'enh', enh: s.enh, note: ['💠 칩 ' + (ESS_CHIP * n).toLocaleString() + ' → 꿈의 정수 +' + n] }); send(ws, ebPub(s, me)); }); }
/* 🌊 월척 왕 (거대 개체 종 수) · ✨ 반짝 왕 (반짝 종 수) (2026-11-09): 손맛 왕처럼 1등만, 같으면 지금 왕이 지켜요 */
const xKing = { gt: null, sh: null, hl: null }, XK_NAME = { gt: ['🌊 월척 왕', '종 월척'], sh: ['✨ 반짝 왕', '종 반짝'], hl: ['⚔️ 용사 왕', '전투력'] };
function xKingCheck(f, init) {
  let best = null; for (const [k, r] of rosterCache) { const n = r[f] | 0; if (n > (f === 'hl' ? 199 : 0) && (!best || n > best.n)) best = { key: k, name: r.name, n }; }
  if (!best) return; const cur = xKing[f];
  if (cur && rosterCache.has(cur.key)) { const c = rosterCache.get(cur.key)[f] | 0; cur.n = c; cur.name = rosterCache.get(cur.key).name; if (best.key !== cur.key && best.n <= c) return; }
  if (cur && best.key === cur.key) return;
  xKing[f] = { key: best.key, name: best.name, n: best.n, since: Date.now() };
  if (!init && rosterCache.size > 1) broadcast({ t: 'news', text: XK_NAME[f][0] + ' 탄생! ' + best.name + ' 님 (' + (f === 'hl' ? '전투력 ' + best.n : best.n + XK_NAME[f][1]) + ')' });
}
const xKingPub = () => { const o = {}; { const eb = Object.entries((V && V.ebTop) || {}).sort((a, b) => b[1] - a[1])[0]; o.eb = eb && eb[1] > 0 ? { name: eb[0], n: eb[1] } : null; } { const d = Object.entries((V && V.don) || {}).sort((a, b) => b[1] - a[1])[0]; o.don = d && d[1] > 0 ? { name: d[0], n: d[1] } : null; } for (const f of ['gt', 'sh', 'hl']) { xKingCheck(f, !xKingCheck.ready); const k = xKing[f]; o[f] = k ? { name: k.name, n: k.n } : null; } xKingCheck.ready = 1;
  /* 🏅 주간 챔피언 · 🎣 어제의 낚시왕 · ⚒️ 강화 1위 (2026-11-12) */
  try { const e = rankOf('enh', null), t = e && e.top && e.top[0]; o.enh = t && t.v > 0 ? { name: t.n, n: t.v } : null; } catch (er) { o.enh = null; }
  { const y = new Date(Date.now() + 9 * 3600e3 - 864e5).toISOString().slice(0, 10), L = V && V.dkLast; o.dk = L && L.d === y ? { name: L.name, n: L.n } : null; }
  { const H = V && Array.isArray(V.wfHist) ? V.wfHist[0] : null; o.wf = H && H.w === wfWeek() - 1 ? { name: H.n, n: H.len, id: H.id } : null; }
  /* 숨은 것 (안내 안 해요): ⚔️ 오래 사냥한 3명 (처치 수) · 🔨 경매 단골 (낙찰 합계 1위) */
  { const t = [...rosterCache.values()].filter(r => (r.cpl | 0) >= 10).sort((a, b) => b.cpl - a.cpl)[0]; o.cpk = t ? { name: t.name, n: t.cpl } : null; }   /* 🐾 반려 1위 */
  { const ks = sdKing && sdKing.key, t = [...rosterCache.entries()].filter(([k, r]) => k !== ks && r.wsk === wkId() && (r.wfx | 0) > 0).sort((a, b) => b[1].wfx - a[1].wfx)[0]; o.fk = HUNT_OFF ? null : t ? { name: t[1].name, n: t[1].wfx } : null; }   /* 🌾 이번 주 농부 왕 (2026-12-02 · 손맛 왕과 같은 사람이면 다음 사람 · 왕관은 한 사람에 하나) */
  o.hk = [...rosterCache.values()].filter(r => (r.hk | 0) >= 3000).sort((a, b) => b.hk - a.hk).slice(0, 3).map(r => r.name);
  { const A = {}; for (const h of (V && V.auc && V.auc.hist) || []) A[h.name] = (A[h.name] || 0) + (h.bid || 0); const t = Object.entries(A).sort((a, b) => b[1] - a[1])[0]; o.auc = t ? t[0] : ''; }
  return o; };
/* 👑 두 왕관 · 물결의 군주 (숨김): 1위 자리를 동시에 2개 · 3개 (손맛 왕 · 월척 · 반짝 · 용사 · 강화 · 은비랜드 · 기부) */
function crownCheck(king, kings) { const c = {}; const add = n => { if (n) c[n] = (c[n] | 0) + 1; }; add(king && king.name); for (const f of ['gt', 'sh', 'hl', 'enh', 'eb', 'don']) add(kings[f] && kings[f].name);
  for (const [ws, p] of players) { const n = c[p.name] | 0; if (n < 2 || !p.save) continue; const ids = ['t_crown2'].concat(n >= 3 ? ['t_crown3'] : []).filter(id => !ownsCos(p.save, id)); if (!ids.length) continue;
    const got = giveCos(p.save, ids); if (got.length) { queueSave(p.key, p.save); send(ws, { t: 'cos_got', ids: got }); } } }
/* 🎣 하루 낚시왕 (2026-11-09): 오늘 직접 낚은 마릿수 · 반짝 50마리 · 신화 100마리로 쳐요 · 한국 자정에 1등에게 1천만 골드 */
const WEEK_G = 15000000;   /* 주간 낚시 대회 우승 (달빛 호수 기준 · prizeG로 낚시터만큼) */
const DAYK_G = 3000000;   /* 2026-12-01 한 바퀴 점검: 시냇가 낚시왕 31만(바닷가 문 셋 값)이라 줄였어요 · 달빛 호수 300만 ≈ 너댓 시간 벌이 */   // 2026-11-30 돈 구조 다시: 1억 → 1천만 (물고기 값 경제에 맞춰)
/* 🖐️ 손맛 보너스 (2026-11-12): 직접 낚은 물고기(손맛 도감에 오른 것)마다 골드 · 가끔 강화권. 자동 낚시엔 없어요 */
const HB_SOFT = [300, 800];
const HB_X = 5, HB_CAP = 5e6, HB_MYTH = 1e7, HB_TK = [.01, .01, .03, .08, .2], HB_TK_DAY = 80;   /* 2026-11-30 돈 구조 다시 (조돌맹 「몇십만 원이 한 번에 벌려서 이상해」): 예전엔 흔한 물고기도 10만 · 이제 그 물고기 값 ×5 (연못 흔함 40 · 달빛 호수 흔함 4,750 · 먼 낚시터 전설은 수백만) */
/* ❦ 손맛 명예 칭호 (2026-11-12): 손맛 도감 종 수로만 · 돈으로 못 사요 (index.html HON_SD와 같아요) */
const HON_SD = [[100, 't_sd100'], [200, 't_sd200'], [300, 't_sd300'], [450, 't_sd450'], [600, 't_sd600'], [800, 't_sd800'], [1000, 't_sd1000']];
/* 🌟 12-24 물결 끝판: 물고기마다 ★3 금테 (index.html NEED[..][2]와 같아요 · consistency G3) · 금테 칭호 HON_G3 */
const G3_NEED = [50, 50, 25, 15, 8];
const g3Need = id => G3_NEED[(isMyth(id) || isUlt(id)) ? 4 : Math.min(4, fishRar(id) | 0)];
const g3N = s => { const d = (s && s.sdex) || {}; let n = 0; for (const k in d) { const id = +k; if (id >= 0 && id < FISH_MAX && !isBoss(id) && (d[k] | 0) >= g3Need(id)) n++; } return n; };
const HON_G3 = [[30, 't_g30'], [100, 't_g100'], [250, 't_g250'], [500, 't_g500'], [1000, 't_g1000']];
function honCheck(ws, me, s) { { const g = g3N(s), own0 = (s.cos && s.cos.own) || [], gi = HON_G3.filter(h => g >= h[0] && !own0.includes(h[1])).map(h => h[1]); if (gi.length) { const gg = giveCos(s, gi); if (gg.length) { send(ws, { t: 'cos_got', ids: gg }); const tp = HON_G3.filter(h => gg.includes(h[1])).pop(); if (tp && tp[0] >= 100) broadcast({ t: 'big', g: 5, text: '🌟 ' + me.name + ' 님이 ★3 금테 물고기 ' + tp[0] + '종을 채웠어요!' }); } } }
  const n = sdN(s), own = (s.cos && s.cos.own) || [], ids = HON_SD.filter(h => n >= h[0] && !own.includes(h[1])).map(h => h[1]); if (!ids.length) return;
  const got = giveCos(s, ids); if (!got.length) return; send(ws, { t: 'cos_got', ids: got }); const top = HON_SD.filter(h => got.includes(h[1])).pop();
  if (top && top[0] >= 300) broadcast({ t: 'big', g: 5, text: '❦ ' + me.name + ' 님이 손맛 도감 ' + top[0] + '종을 채웠어요! 명예 칭호를 받았어요' }); }
function handBonus(ws, me, s, oldSd, e) {
  return;   /* 2026-12-07: 손맛 보너스 없앰 (그만큼 파는 값이 올랐어요 · fishSell) */
  const nsd = s.sdex || {}; let g = 0, n = 0, tk = 0;
  for (const k in nsd) { const dn = Math.min(50, Math.max(0, (nsd[k] | 0) - (oldSd[k] | 0))); if (!dn) continue; const id = +k; if (isGet(id)) continue;
    const my = isMyth(id) || isUlt(id), r = Math.min(4, fishRar(id) | 0); g += dn * (my ? Math.min(HB_MYTH, fishPrice(id)) : Math.min(HB_CAP, Math.round(fishPrice(id) * HB_X))); n += dn; for (let i = 0; i < dn; i++) if (Math.random() < (my ? 1 : HB_TK[r])) tk++; }
  if (!n) return; const d = kstDay(), h = s.hbd && s.hbd.d === d ? s.hbd : (s.hbd = { d, g: 0, n: 0, t: 0 });
  { const c = h.n | 0; g = Math.round(g * (c >= HB_SOFT[1] ? .2 : c >= HB_SOFT[0] ? .5 : 1)); }   /* 💰 2026-11-30 골드 부풀기 막기: 하루 300마리부터 절반 · 800마리부터 1/5 */
  tk = Math.max(0, Math.min(tk, HB_TK_DAY - (h.t | 0))); h.t = (h.t | 0) + tk; h.g = (h.g || 0) + g; h.n = (h.n | 0) + n;
  if (tk) e.tk = Math.min(ENH.TK_MAX, e.tk + tk); const rev = applyInv(s, { g }); send(ws, { t: 'hb', g, tk, rev, enh: tk ? e : null });
}
/* 🙇 자동 낚시 사과 보상 (2026-11-12): 모두에게 반짝 3배 미끼 3개 · 예전 +20 자동 낚시를 못 써 본 친구(+20을 한 번도 못 찍은)에게 골드 3억 · 강화권 1000장 · 반짝 미끼 10개 더 · 칭호 */
const CMP_END = Date.parse('2026-12-01T00:00:00+09:00');
const cmpBig = s => ((s.enh && s.enh.max) | 0) < 20 && (((s.stats && s.stats.catches) | 0) >= 200);
function cmpOffer(ws, s) { if (!s || s.cmp1112 || Date.now() > CMP_END || (V && (V.season | 0) >= 2)) return; send(ws, { t: 'cmp', big: cmpBig(s) }); }
function cmpGet(ws, me) { withLock(me.key, async () => { const s = me.save; if (!s || s.cmp1112 || Date.now() > CMP_END || (V && (V.season | 0) >= 2)) return; const big = cmpBig(s); s.cmp1112 = 1;
  const delta = big ? { g: 3e8, 'i:b_shx': 13 } : { 'i:b_shx': 3 }, rev = applyInv(s, delta), e = enhOf(s); if (big) e.tk = Math.min(ENH.TK_MAX, e.tk + 1000);
  const cos = big ? giveCos(s, ['t_pioneer']) : []; queueSave(me.key, s);
  send(ws, { t: 'delta', d: delta, rev, why: '🙇 사과 선물을 받았어요' + (big ? ' · 강화권 +1000' : '') }); sendEnh(ws, me); if (cos.length) send(ws, { t: 'cos_got', ids: cos });
}).catch(e => console.error('cmp', e.message)); }
function dayPts(me, s, oldSd) { const nsd = s.sdex || {}; let pts = 0; for (const k in nsd) { const dn = Math.max(0, (nsd[k] | 0) - (oldSd[k] | 0)); if (dn) pts += dn * (isMyth(+k) ? 100 : 1); } pts = Math.round(pts * (1 - .95 * (me.arx || 0))); return pts; }
function dayAdd(key, name, n) { if (!V || !n) return; const d = kstDay(); if (!V.dk || V.dk.d !== d) { dayClose(); V.dk = { d, p: {} }; } const p = V.dk.p; p[key] = p[key] || { n: 0, name }; p[key].n += n; p[key].name = name; vMark(); dkSoon(); }
function dayClose() { if (!V || !V.dk || V.dk.paid) return; const arr = Object.entries(V.dk.p).sort((a, b) => b[1].n - a[1].n); V.dk.paid = 1; const prevK = V.dkLast && V.dkLast.k, arr2 = arr.filter(e => e[0] !== prevK); if (!arr2.length || V.dk.d === kstDay()) return; const [k, r] = arr2[0];   /* 🎣 2026-12-02: 어제 낚시왕은 하루 쉬어요 */
  if (!RANK_RW_OFF) arr2.slice(0, 3).forEach(([k2, r2], i) => tkGift(k2, DK_TK[i], '🎣 ' + V.dk.d + ' 하루 낚시왕 ' + (i + 1) + '등 (' + r2.n + '마리)'));   /* 12-23: 1~3등 100 · 50 · 30장 */
  broadcast({ t: 'news', text: '🎣 어제의 낚시왕은 ' + r.name + ' 님! (' + r.n + '마리) 탈것 뽑기권을 받았어요' }); V.dkLast = { d: V.dk.d, name: r.name, n: r.n, k }; }
const dkPub = () => { const d = kstDay(), dk = V && V.dk && V.dk.d === d ? V.dk : null; return { t: 'dayk', d, list: dk ? Object.values(dk.p).sort((a, b) => b.n - a.n).slice(0, 10) : [], last: V && V.dkLast || null, g: DAYK_G }; };
let dkT = 0; function dkSoon() { if (dkT) return; dkT = setTimeout(() => { dkT = 0; broadcast(dkPub()); }, 1500); }
setInterval(() => { if (V && V.dk && V.dk.d !== kstDay() && !V.dk.paid) { dayClose(); V.dk = { d: kstDay(), p: {} }; vMark(); dkSoon(); } }, 60000);
function rosterSoon() { clearTimeout(rosterT); rosterT = setTimeout(rosterSend, 500); }
function rosterSend(force) {
  const live = new Set([...players.values()].map(p => p.key));
  const list = [...rosterCache.entries()].map(([k, r]) => ({ name: r.name, job: r.job, lv: r.lv, on: live.has(k), sit: r.sit && live.has(k), sd: r.sd | 0, g3: r.g3 | 0, ws: wsdOf(r), gt: r.gt | 0, sh: r.sh | 0, hl: r.hl | 0, help: r.help | 0, jr: r.jr | 0 }));
  const vdex = [...new Set([...rosterCache.values()].flatMap(r => r.dex || []))].sort((a, b) => a - b);   // 마을 도감: 모두가 만난 물고기
  const note = vNote && vNote.d === kstDay() ? vNote : null, paths = [...new Set([...rosterCache.values()].flatMap(r => r.legs || []))].sort();
  // 누릉이가 따라다니는 '오늘의 주인공': 오늘 직접 제일 많이 낚은 친구. 아직 아무도 안 낚았으면 30분마다 접속한 친구를 돌아가며
  let rich = null, rn = 0; const on = []; for (const p of players.values()) { if (!p.save) continue; on.push(p.name); const n = p.tday && p.tday.d === kstDay() ? p.tday.n : 0; if (n > rn) { rn = n; rich = p.name; } }
  if (!rich && on.length) { on.sort(); rich = on[Math.floor(Date.now() / 1800e3) % on.length]; }
  sdKingCheck(); const king = kingPub(), kings = xKingPub();
  const sig = JSON.stringify([list, note, vBoat, paths, vdex, rich, king && king.name, king && king.n, kings]);
  if (!force && sig === rosterSig) return; rosterSig = sig; try { crownCheck(king, kings); } catch (e) { }
  broadcast({ t: 'roster', list, note, boat: vBoat, paths, vdex, rich, king, kings });
}
/* 마을 기부함: 모두의 저장에 흩어진 기부를 모아서 봐요 */
const BOAT_NEED = { 'i:knack': 13, 'i:map': 1, 'i:sail': 1, g: 10000000 }, DONORS_NEED = 4, DON_MIN_G = 10000;   // index.html BOAT_NEED와 같아야 해요
/* 한 사람이 넣을 수 있는 양: 재료는 필요한 양의 절반(최소 1), 골드는 1만까지. 골드는 목표를 넘어도 받아서 누구나 기부에 참여할 수 있어요 */
const donCap = k => k === 'g' ? 5000000 : Math.max(1, Math.ceil(BOAT_NEED[k] / 2));   // 골드는 한 사람 500만까지
async function boxState() {
  const tot = {}, donors = [], per = {};
  for (const key of rosterCache.keys()) {
    const sv = await loadSave(key), d0 = sv && sv.don; if (!d0 || typeof d0 !== 'object') continue;
    const d = {}; for (const k in d0) { const nk = mkKey(k); d[nk] = (d[nk] | 0) + (d0[k] | 0); }   // 옛 재료 이름으로 낸 것도 솜씨 재료로 세요
    let counts = false; for (const k in d) { const n = d[k] | 0; if (!BOAT_NEED[k] || n <= 0) continue; tot[k] = (tot[k] | 0) + n; if (k === 'g' ? n >= DON_MIN_G : n >= 1) counts = true; }
    const nm = (rosterCache.get(key) || {}).name || key; if (counts) donors.push(nm);
    per[nm] = {}; for (const k in d) if (BOAT_NEED[k]) per[nm][k.startsWith('i:') ? k.slice(2) : k] = d[k] | 0;
  }
  const t2 = {}; for (const k in tot) t2[k.startsWith('i:') ? k.slice(2) : k] = tot[k];   // 화면은 'scale', 'g'로 봐요
  return { tot: t2, donors, per };
}
async function csList(ws, me) {
  const all = [];
  for (const key of rosterCache.keys()) { const sv = await loadSave(key); if (sv && Array.isArray(sv.cs)) for (const c of sv.cs) all.push({ by: (rosterCache.get(key) || {}).name || key, id: c.id, n: c.n }); }
  send(ws, { t: 'cs_list', mine: (me.save && Array.isArray(me.save.cs)) ? me.save.cs : [], all });
}
function trState(T) {
  for (const [[w, p], [, o]] of [[T.a, T.b], [T.b, T.a]])
    send(w, { t: 'tr_state', mine: T.offer.get(p.id), theirs: T.offer.get(o.id), okMe: T.ok.has(p.id), okThem: T.ok.has(o.id) });
}
function endTrade(me, msg) {
  const T = me.tr; if (!T) return;
  const other = T.a[1] === me ? T.b : T.a;
  T.a[1].tr = T.b[1].tr = null;
  send(other[0], { t: 'tr_close', msg });
}
/* 3일 지난 글은 내리고, 맡긴 물고기는 주인에게 돌려줘요 */
async function expirePosts() {
  const old = posts.filter(p => Date.now() - Date.parse(p.created_at) > POST_DAYS * 864e5 || !postOk(p));   // 예전 규칙 글(선물 · 다른 낚시터)도 내려요
  for (const p of old) {
    await withLock(p.by_key, async () => {
      if (!posts.includes(p)) return;
      const rule = postOk(p);
      posts = posts.filter(x => x !== p); await db.delPost(p.id);
      await bdBack(p, rule ? '게시판 글 기한이 지나 맡긴 것이 돌아왔어요' : '거래 규칙이 바뀌어 글을 내리고 맡긴 것을 돌려드렸어요');
      addMail(p.by_key, rule ? '게시판 글이 ' + POST_DAYS + '일이 지나 내려갔어요.' : '이제 물고기는 같은 낚시터 물고기끼리만 바꿔요. 예전 글은 내려갔어요.');
    }).catch(e => console.error('글 정리 실패', e.message));
  }
}
(async () => {
  try {
    await vLoad();
    posts = await db.posts();
    for (const r of await db.mails()) { const l = mail.get(r.to_key) || []; if (l.length < 20) l.push({ at: Date.parse(r.created_at), text: r.text }); mail.set(r.to_key, l); }
    console.log('교환소 글', posts.length, '개 불러옴');
    expirePosts();
  } catch (e) { console.error('⚠ 교환소 표를 읽지 못했어요. supabase.sql의 교환소 부분을 Run 했는지 확인하세요:', e.message); }
})();
setInterval(expirePosts, 60 * 60 * 1000);
/* 켜 두기만 해도: 접속해 있는 30분마다 강화권 1장 (하루 3장) */
setInterval(() => {
  for (const [ws, p] of players) {
    if (!p.save || ws.readyState !== 1) continue;
    withLock(p.key, () => {
      const e = enhOf(p.save), out = []; enhDaily(e, out);
      if (false && e.it < ENH.IDLE_CAP) { e.idle += 60000; if (e.idle >= ENH.IDLE_MIN * 60000) { e.idle = 0; e.it++; e.tk = Math.min(ENH.TK_MAX, e.tk + 1); out.push('켜 둔 보상! 강화권 +1 (오늘 ' + e.it + '/' + ENH.IDLE_CAP + ')'); } }
      queueSave(p.key, p.save); if (out.length) sendEnh(ws, p, { note: out });
    });
  }
}, 60000);
db.roster().then(rows => { for (const r of rows || []) { if (String(r.key).startsWith('__')) continue; if (r.boat && !vBoat) vBoat = { by: r.name }; if (!rosterCache.has(r.key)) rosterCache.set(r.key, { name: r.name, job: r.job && r.job.id || '', lv: vlOf(r.vl), sit: false, legs: legZones({ dex: r.dex }), sd: sdN({ sdex: r.sdex }), g3: g3N({ sdex: r.sdex }), gt: gtN({ giant: r.giant }), sh: shN({ shiny: r.shiny }), hl: cpOf({ hu: r.hu, hunt: r.hunt }), hlv: (r.hu && r.hu.lv) | 0, hk: (r.hu && r.hu.kills) | 0, dex: dexIds(r.dex), help: r.help ? r.help.n | 0 : 0, jr: jrOf({ job: r.job }, r.job && r.job.id), jx: (r.job && r.job.xp && r.job.id && r.job.xp[r.job.id]) | 0, ...(r.wsd && r.wsd.w ? { wsk: r.wsd.w, wsd: r.wsd.n | 0 } : {}) }); } sdKingCheck(true);   /* 12-25 조돌맹 「손맛 왕이 접속자 우선 · 가짜 같아」: 서버가 켜질 때 저장의 이번 주 기록(wsd)도 읽어요 */ console.log('현황판', rosterCache.size, '명'); }).catch(e => console.error('현황판을 읽지 못했어요', e.message));
db.ranks().then(rows => { for (const r of (rows || []).filter(r => !String(r.key).startsWith('__'))) rankSet(r.key, r.name, r.enh, cleanLook(r.look, { cos: { own: Array.isArray(r.own) ? r.own : [] }, enh: r.enh }, colorOf(r.key))); champBoot = true; console.log('강화 순위', rankCache.size, '명 · 동상', champ ? champ.name + ' +' + champ.lv : '없음'); }).catch(e => { champBoot = true; console.error('강화 순위를 읽지 못했어요', e.message); });

/* 🔒 같은 이름으로 15분 안에 코드를 8번 틀리면 15분 잠가요 (접속을 새로 해도 같이 세요) */
const LOGIN_LOCK = new Map();
/* 🎟️ 초대 코드 (2026-11-30 · 조돌맹 「내가 아는 사람만」): 새 이름은 운영자가 만든 코드가 있어야 가입돼요 · 한 번만 · 14일
   V.inv {코드: {at, by, f(누구 몫 메모), u(쓴 이름), ut}} · 이미 있는 이름은 그대로 들어와요 · 시험 서버는 INVITE_OFF=1 */
const INVITE_OFF = process.env.INVITE_OFF === '1', INV_MS = 45 * 864e5, INV_CH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const invKey = c => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
function invOk(c) { if (INVITE_OFF) return true; if (!V || !V.inv) return false; const r = V.inv[invKey(c)]; return !!(r && !r.u && Date.now() - r.at < INV_MS); }
function invMark(c, name) { if (INVITE_OFF || !V || !V.inv) return; const r = V.inv[invKey(c)]; if (!r) return; r.u = name; r.ut = Date.now(); vMark(); }
function invNew(n, by, f) { V.inv = V.inv && typeof V.inv === 'object' ? V.inv : {}; const now = Date.now(); for (const k of Object.keys(V.inv)) if (!V.inv[k].u && now - V.inv[k].at > INV_MS) delete V.inv[k];
  const out = []; for (let i = 0; i < n; i++) { let k; do { k = VILLAGE > 1 ? 'V' + VILLAGE : ''; for (let j = 0; j < (VILLAGE > 1 ? 5 : 6); j++) k += INV_CH[require('crypto').randomInt(INV_CH.length)]; } while (V.inv[k]);   /* 🏘️ 2번 마을부터 코드 앞에 V2 · 문이 이걸 보고 마을을 골라요 */ V.inv[k] = { at: now, by, f: f || '' }; out.push(k); } vMark(); return out; }
setInterval(() => { const n = Date.now(); for (const [k, L] of LOGIN_LOCK) if (L.until < n && n - L.t0 > 30 * 60e3) LOGIN_LOCK.delete(k); }, 10 * 60e3);
/* 💤 Supabase 무료는 한동안 조용하면 멈춰요 → 6시간마다 가볍게 한 번 읽어요 */
setInterval(() => { db.ping().catch(e => console.warn('Supabase 깨우기 실패', e.message)); }, 6 * 3600e3);
/* 💾 백업 (운영자만): 시험 탭 「백업 내려받기」 → 1분짜리 표 → /backup?t=표 로 모든 저장을 JSON 파일로 (code_hash는 빼요) */
const BK_TOK = new Map();
app.get('/backup', async (req, res) => { const t = String((req.url.split('t=')[1] || '').split('&')[0]); const k = BK_TOK.get(t); BK_TOK.delete(t);
  if (!k || k.until < Date.now()) { res.statusCode = 403; return res.end('expired'); }
  try { const rows = await db.all(); const body = JSON.stringify({ at: new Date().toISOString(), n: rows.length, rows }); if (V) { V.bkAt = Date.now(); vMark(); }
    res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Disposition', 'attachment; filename="mulgyeol-backup-' + new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10) + '.json"'); res.end(body); console.log('💾 백업', rows.length, '줄 ·', k.by);
  } catch (e) { res.statusCode = 500; res.end('fail ' + e.message); } });

// 친구 위치 묶어서 보내기
/* 2026-11-24 데이터 아끼기: 가까운 사람(화면 근처)에게만 1초 10번 · 먼 사람은 2초마다 한 번 (지도 · 넓어진 맵) */
const NEAR_X = 1100, NEAR_Y = 900; let snapN = 0;
setInterval(() => {
  snapN++; const mv = [];
  for (const p of players.values()) if (p.here && p.dirty) { mv.push(p); p.dirty = false; p.far = true; }
  let far = null; if (snapN % 20 === 0) { far = []; for (const p of players.values()) if (p.far) { far.push(p); p.far = false; } }
  if (!mv.length && !(far && far.length)) return;
  const row = p => [p.id, p.x, p.y, p.d, p.m, p.b, p.f | 0];
  for (const [ws, r] of players) { if (ws.readyState !== 1) continue; const out = [], seen = new Set();
    for (const p of mv) if (p === r || (Math.abs(p.x - r.x) < NEAR_X && Math.abs(p.y - r.y) < NEAR_Y)) { out.push(row(p)); seen.add(p); }
    if (far) for (const p of far) if (!seen.has(p) && p !== r) out.push(row(p));
    if (out.length) send(ws, { t: 's', p: out }); }
}, SNAP_MS);

// 끊긴 연결 정리
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false; try { ws.ping(); } catch (e) { }
  }
}, 30000);

// Render가 서버를 끌 때 남은 저장을 마저 씀
async function shutdown() {
  console.log('종료: 남은 저장을 기록하는 중');
  await Promise.all([...pending.keys()].map(flushSave)); await vFlush();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

/* 🧪 tests/consistency.py: 화면(index.html)과 같아야 하는 값을 꺼내 보여요 (DUMP_CONSTS=1이면 서버를 켜지 않고 끝) */
if (process.env.DUMP_CONSTS) { lookFlat(); process.stdout.write('@@' + JSON.stringify({ DROPS, FLEN, RACE_G, SPEC: SPEC.map(q => q.join('|')), XC: XC.map(q => [q[0], q[1]]), XC_DAY, G3: Array.from({ length: FISH_MAX }, (_, i) => g3Need(i)).join(','), HON_G3, XT_ORN, XT_MAX, RIDE_SKY, DYE_T, CG_POOL, CG_W, CG_PRICE, GB_POOL, PG_POOL, CG_BOXP: Object.fromEntries(Object.entries(CG_BOX).map(([k, v]) => [k, v.price])), HAIR_N, HS_N, BUN: BUN.map(b => [b[0], b[1]]), KEEP_FAV, KP_LV, RF: [RD_MAX, RF_EZ], EZ_SD, FPOOL, HST: HS_TILES, PAGES: PAGES_J, COS_PRICE, COS_RESELL, HF_T, GATE_PRICE, GATE_SD, ZONE_PRICE, RAR_MULT, MYTH_PRICE, ULT_PRICE, ULT_G, GDN_R, SEA2_R, FARM_C, VFK: Object.fromEntries(VF_KEYS.map(k => [k, CF_KINDS[k].map(r => r.slice(0, 3))])), BAIT_SHOP, PET_IDS, ITEM_IDS, LOOK_IDS, SKY_GOLD, CP_RWS: CP_RWS.map(r => r[0]), ZRW, PACK, STAMP_TK, STAMP_MYTH, RIDES, RIDE_RATE, RIDE_PRICE, EZ_G, CEL_FISH: CEL_FISH.map(f => f[0]), FISH_MAX, ENH_S: ENH.S, ENH_GOLD: ENH.P.map((q, i) => ENH_GOLD(i)), ENH_P: ENH.P, ENH_DAILY: ENH.DAILY, ENH_FISH: [ENH.FISH_CAP, ENH.FISH_PER], SKY_R, SKY_GOLD, RTC: Array.from({ length: FISH_MAX }, (_, i) => rtCls(i)).join(','), PLACE: Array.from({ length: FISH_MAX }, (_, i) => placeOf(i)), SELL: [SELL_X, SELL_MX], EZ_ZONES }) + '\n', () => process.exit(0)); }   /* 12-24: 64KB 넘으면 console.log + exit가 잘려서 다 쓴 뒤에 끝내요 */
server.listen(PORT, IS_CHILD ? '127.0.0.1' : undefined, () => { console.log('물결마을 서버 시작: ' + VILLAGE + '번 마을 · 포트 ' + PORT); if (IS_CHILD && process.send) { const go = () => V ? process.send({ op: 'ready' }) : setTimeout(go, 200); go(); } });
/* 🏘️ 문(gateway)과 이야기 (IPC): 이 아이디 있어요? · 1번 마을 비밀번호 확인 · 마을 목록 · 초대 코드 */
if (IS_CHILD && process.send) {
  const GW = new Map(); let gq = 1;
  global.gwAsk = (op, o) => new Promise(res => { const id = 'c' + (gq++); const t = setTimeout(() => { GW.delete(id); res(null); }, 8000); GW.set(id, v => { clearTimeout(t); res(v); }); try { process.send(Object.assign({ op, id }, o || {})); } catch (e) { clearTimeout(t); res(null); } });
  process.on('message', async q => {
    if (!q) return;
    if (q.op === 'reply') { const f = GW.get(q.id); if (f) { GW.delete(q.id); f(q.v); } return; }
    const R = v => { try { process.send({ op: 'reply', id: q.id, v }); } catch (e) { } };
    try {
      if (q.op === 'has') { const r = await db.get(String(q.key || '')); return R(!!r); }
      if (q.op === 'auth') { const r = await db.get(String(q.key || '')); return R(!!(r && r.code_hash && checkCode(String(q.code || ''), r.code_hash))); }
      if (q.op === 'vlist') { for (let i = 0; i < 150 && !V; i++) await new Promise(r => setTimeout(r, 200)); return R(V && Array.isArray(V.vlist) ? V.vlist : []); }
      if (q.op === 'mkinv') { if (!V) return R(null); return R(invNew(Math.max(1, Math.min(10, q.k | 0)), String(q.by || '운영자'), String(q.f || '').slice(0, 10))); }
    } catch (e) { R(null); }
  });
  process.on('disconnect', () => shutdown());
}
