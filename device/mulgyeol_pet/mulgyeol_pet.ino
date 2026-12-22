/* 📟 물결마을 펫 — 게임 속 내 반려동물을 책상 위 작은 화면에 (2026-12-22)
   보드: Waveshare ESP32-S3-Touch-AMOLED-1.64 (280×456 AMOLED · 터치 · IMU)
   - 처음 켜면 Wi-Fi 「Mulgyeol-Pet-xxxx」 가 생겨요 → 휴대폰으로 붙어 집 Wi-Fi와 게임 연결 코드(6자리)를 넣어요
   - 게임 서버 /pet 에서 이름 · 레벨 · 기분을 2분마다 받아요 (읽기만 · 게임 값은 안 바꿔요)
   - 화면을 톡: 하트 · 흔들면: 어지러워요 · 6초 꾹 누르면: 처음 설정으로
   - 새 버전이 GitHub Pages에 올라오면 저절로 바꿔요 (무선 업데이트) */
#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <WiFiManager.h>
#include <WiFiMulti.h>
#include "esp_wifi.h"
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <HTTPUpdate.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <Arduino_GFX_Library.h>
#include <U8g2lib.h>
#include <time.h>
#include "config.h"
#include "pets.h"

/* ---------------- 화면 ---------------- */
Arduino_DataBus *bus = new Arduino_ESP32QSPI(LCD_CS_PIN, LCD_SCK, LCD_D0, LCD_D1, LCD_D2, LCD_D3);
Arduino_CO5300 *panel = new Arduino_CO5300(bus, LCD_RST, 0 /* 돌림 */, LCD_W, LCD_H, LCD_COL_OFS, 0, LCD_COL_OFS, 0);
Arduino_Canvas *gfx = new Arduino_Canvas(LCD_W, LCD_H, panel);

static inline uint16_t C(uint8_t r, uint8_t g, uint8_t b) { return ((r & 0xF8) << 8) | ((g & 0xFC) << 3) | (b >> 3); }
const uint16_t COL_BG = C(6, 8, 18), COL_TXT = C(250, 246, 236), COL_DIM = C(140, 150, 170), COL_AQUA = C(158, 220, 230),
               COL_AQUA_D = C(95, 179, 193), COL_PINK = C(255, 138, 176), COL_GOLD = C(255, 208, 90), COL_GRASS = C(96, 170, 92),
               COL_GRASS_D = C(64, 128, 70), COL_WATER = C(40, 92, 140), COL_WATER_D = C(26, 60, 104), COL_RED = C(240, 96, 96);

const uint8_t *FONT_KO = u8g2_font_unifont_t_korean2;

int utf8W(const char *s) {   // 유니폰트: 영문 8칸 · 한글 16칸
  int w = 0;
  for (const unsigned char *p = (const unsigned char *)s; *p; ) {
    if (*p < 0x80) { w += 8; p++; }
    else if ((*p & 0xE0) == 0xC0) { w += 8; p += 2; }
    else if ((*p & 0xF0) == 0xE0) { w += 16; p += 3; }
    else { w += 16; p += 4; }
  }
  return w;
}
void text(const char *s, int x, int baseY, uint16_t col, int size = 1, bool center = false) {
  gfx->setFont(FONT_KO); gfx->setUTF8Print(true); gfx->setTextSize(size); gfx->setTextColor(col);
  int w = utf8W(s) * size;
  gfx->setCursor(center ? x - w / 2 : x, baseY);
  gfx->print(s);
}
void bright(uint8_t v) { static int last = -1; if (last == v) return; last = v; panel->setBrightness(v); }

/* ---------------- 터치 · 흔들기 ---------------- */
bool i2cRead(uint8_t a, uint8_t reg, uint8_t *buf, uint8_t n) {
  Wire.beginTransmission(a); Wire.write(reg); if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((int)a, (int)n) != n) return false;
  for (int i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}
bool i2cWrite(uint8_t a, uint8_t reg, uint8_t v) { Wire.beginTransmission(a); Wire.write(reg); Wire.write(v); return Wire.endTransmission() == 0; }
bool touchRead(int &x, int &y) {
  uint8_t b[5];
  if (!i2cRead(TOUCH_ADDR, 0x02, b, 5)) return false;
  if ((b[0] & 0x0F) == 0) return false;
  x = ((b[1] & 0x0F) << 8) | b[2]; y = ((b[3] & 0x0F) << 8) | b[4];
  return x < LCD_W + 20 && y < LCD_H + 20;
}
bool imuOk = false;
void imuInit() {
  uint8_t id = 0;
  if (!i2cRead(IMU_ADDR, 0x00, &id, 1) || id != 0x05) return;
  i2cWrite(IMU_ADDR, 0x02, 0x40);   // 주소 저절로 늘기
  i2cWrite(IMU_ADDR, 0x03, 0x15);   // 가속도 ±4g · 약 250Hz
  i2cWrite(IMU_ADDR, 0x08, 0x01);   // 가속도 켜기
  imuOk = true;
}
float imuG() {   // 지금 받는 힘 (g)
  if (!imuOk) return 1;
  uint8_t b[6]; if (!i2cRead(IMU_ADDR, 0x35, b, 6)) return 1;
  int16_t ax = b[0] | (b[1] << 8), ay = b[2] | (b[3] << 8), az = b[4] | (b[5] << 8);
  return sqrtf((float)ax * ax + (float)ay * ay + (float)az * az) / 8192.0f;
}

/* ---------------- 저장 · 상태 ---------------- */
Preferences prefs;
String tok;            // 게임 서버가 준 열쇠 (아이디.무작위)
/* Wi-Fi 여러 개 (집 · 회사 · 핫스팟 · 5개까지) — 켜질 때 주변에 있는 것 중 가장 센 곳에 붙어요 */
WiFiMulti wmulti;
volatile bool portalOn = false;
int wN = 0;
bool savedCred(String &ss, String &pp) {
  wifi_config_t c; if (esp_wifi_get_config(WIFI_IF_STA, &c) != ESP_OK) return false;
  ss = String((const char *)c.sta.ssid).substring(0, strnlen((const char *)c.sta.ssid, 32));
  pp = String((const char *)c.sta.password).substring(0, strnlen((const char *)c.sta.password, 64));
  return ss.length() > 0;
}
void wifiRemember(const String &ss, const String &pp) {
  if (!ss.length()) return;
  String S[5], P[5]; int n = 0;
  for (int i = 0; i < wN && i < 5; i++) { String a = prefs.getString(("ws" + String(i)).c_str(), ""); if (a.length() && a != ss) { S[n] = a; P[n] = prefs.getString(("wp" + String(i)).c_str(), ""); n++; } }
  if (n >= 5) { for (int i = 1; i < 5; i++) { S[i - 1] = S[i]; P[i - 1] = P[i]; } n = 4; }   // 가장 오래된 것부터 잊어요
  S[n] = ss; P[n] = pp; n++;
  for (int i = 0; i < n; i++) { prefs.putString(("ws" + String(i)).c_str(), S[i]); prefs.putString(("wp" + String(i)).c_str(), P[i]); }
  wN = n; prefs.putInt("wn", wN);
}
void wifiLoadList() {
  wN = constrain(prefs.getInt("wn", 0), 0, 5);
  for (int i = 0; i < wN; i++) { String a = prefs.getString(("ws" + String(i)).c_str(), ""), b = prefs.getString(("wp" + String(i)).c_str(), ""); if (a.length()) wmulti.addAP(a.c_str(), b.c_str()); }
}
int vil = 1;           // 마을 번호

struct Pet { bool has = false; String n; int k = 0, c = 0, lv = 1, x = 0, nx = 1, md = 100, d = 1; bool on = false; };
SemaphoreHandle_t mtx;
Pet net;                       // 네트워크 쪽이 채워요
volatile bool netFresh = false, netAuthBad = false, netLoaded = false, updating = false;
volatile uint32_t netOkAt = 0;
volatile int netErr = 0;

String urlEnc(const String &s) {
  String o; char h[4];
  for (size_t i = 0; i < s.length(); i++) { uint8_t c = s[i];
    if (isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~') o += (char)c; else { sprintf(h, "%%%02X", c); o += h; } }
  return o;
}
int httpGet(const String &url, String &body, uint16_t tmo = 60000) {
  WiFiClientSecure cl; cl.setInsecure();
  HTTPClient h; h.setTimeout(tmo); h.setConnectTimeout(20000); h.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  if (!h.begin(cl, url)) return -1;
  int code = h.GET(); if (code > 0) body = h.getString();
  h.end(); return code;
}
int kstHour() { time_t t = time(nullptr); if (t < 1700000000) return 12; struct tm tmv; localtime_r(&t, &tmv); return tmv.tm_hour; }
bool serverAwake() { int h = kstHour(); return h >= 8 || h < 2; }

bool fetchPet() {
  String b; int code = httpGet(String(GAME_HOST) + "/pet?v=" + vil + "&t=" + urlEnc(tok), b);
  if (code == 401) { netAuthBad = true; return false; }
  if (code != 200) { netErr = code; return false; }
  JsonDocument doc; if (deserializeJson(doc, b)) { netErr = -2; return false; }
  Pet p; p.on = doc["on"] | false; JsonObject o = doc["pet"];
  if (!o.isNull()) { p.has = true; p.n = (const char *)(o["n"] | "반려동물"); p.k = String((const char *)(o["k"] | "cat")) == "dog" ? 1 : 0;
    p.c = constrain((int)(o["c"] | 0), 0, 3); p.lv = o["lv"] | 1; p.x = o["x"] | 0; p.nx = o["nx"] | 0; p.md = o["md"] | 100; p.d = o["d"] | 1; }
  xSemaphoreTake(mtx, portMAX_DELAY); net = p; netFresh = true; netLoaded = true; netAuthBad = false; netErr = 0; netOkAt = millis(); xSemaphoreGive(mtx);
  return true;
}
void otaCheck() {
  if (FW_VER == 0) return;
  String b; if (httpGet(String(FW_BASE) + "version.json", b, 20000) != 200) return;
  JsonDocument doc; if (deserializeJson(doc, b)) return;
  int v = doc["v"] | 0; if (v <= FW_VER) return;
  updating = true; delay(400);
  WiFiClientSecure cl; cl.setInsecure();
  httpUpdate.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS); httpUpdate.rebootOnUpdate(true);
  httpUpdate.update(cl, String(FW_BASE) + "fw/" + FW_VARIANT + "/app.bin");   // 잘 되면 다시 켜져요
  updating = false;
}
void netTask(void *) {
  uint32_t lastPoll = 0, lastOta = 0; bool first = true;
  for (;;) {
    if (portalOn) { vTaskDelay(pdMS_TO_TICKS(1000)); continue; }
    if (WiFi.status() != WL_CONNECTED) { if (wN) wmulti.run(12000); else WiFi.reconnect(); if (WiFi.status() != WL_CONNECTED) vTaskDelay(pdMS_TO_TICKS(5000)); continue; }
    uint32_t now = millis();
    if (first || now - lastOta > OTA_MS) { lastOta = now; otaCheck(); }
    if ((first || now - lastPoll > POLL_MS) && (first || serverAwake()) && !netAuthBad) {
      lastPoll = now; if (!fetchPet() && !netLoaded) lastPoll = now - POLL_MS + 20000;   // 처음엔 20초 뒤 다시
    }
    first = false; vTaskDelay(pdMS_TO_TICKS(2000));
  }
}

/* ---------------- 그림 ---------------- */
void drawSpr(const PetSpr &s, int x, int y, int sc, bool flip) {
  for (int j = 0; j < s.h; j++) for (int i = 0; i < s.w; i++) {
    uint16_t c = s.px[j * s.w + i]; if (c == PET_TRANSP) continue;
    gfx->fillRect(x + (flip ? s.w - 1 - i : i) * sc, y + j * sc, sc, sc, c);
  }
}
const char *HEART[] = { ".XX.XX.", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..." };
const char *STAR[] = { "..X..", ".XXX.", "XXXXX", ".XXX.", "..X.." };
void drawMap(const char **m, int rows, int x, int y, int sc, uint16_t c) {
  for (int j = 0; j < rows; j++) for (int i = 0; m[j][i]; i++) if (m[j][i] == 'X') gfx->fillRect(x + i * sc, y + j * sc, sc, sc, c);
}
struct Part { float x, y, vy; float life; uint8_t kind; uint16_t col; };   // 0 하트 1 별 2 Z
Part parts[40]; int nParts = 0;
void addPart(float x, float y, uint8_t k, uint16_t c, float vy = -40) { if (nParts < 40) parts[nParts++] = { x, y, vy, 1.0f, k, c }; }

/* ---------------- 펫 움직임 ---------------- */
Pet pet;           // 화면에 그리는 것
int lastLv = 0;
float px = 140, tx = 140; bool face = false;   // face true = 왼쪽
uint32_t nextIdea = 0, hopUntil = 0, dizzyUntil = 0, cheerUntil = 0, lvUpUntil = 0, bubbleUntil = 0;
const int GY = 292;   // 땅 높이

const char *stageOf(int L) {
  const int at[] = { 1, 10, 20, 35, 50, 70, 90 }; const char *nm[] = { "아기", "꼬마", "단짝", "듬직이", "수호", "전설", "별빛" };
  int i = 0; for (int k = 0; k < 7; k++) if (L >= at[k]) i = k; return nm[i];
}
int petScale(int L) { return 6 + min(3, L / 15); }
bool asleep() { int h = kstHour(); return h >= 0 && h < 7; }

bool careBusy(uint32_t now);
void drawBar(int x, int y, int w, int h, float f, uint16_t col);
void think(uint32_t now) {
  if (now < nextIdea) return;
  nextIdea = now + 3500 + random(5500);
  if (careBusy(now)) return;
  if (asleep() || pet.md <= 0) { tx = px; return; }
  if (random(100) < 35) tx = px; else tx = 50 + random(180);
}

/* ---------------- 마지막 시바 저장 (Wi-Fi가 없어도 바로 보여 주려고) ---------------- */
void savePet() {
  prefs.putString("pn", pet.n); prefs.putInt("pk", pet.k); prefs.putInt("pc", pet.c); prefs.putInt("plv", pet.lv);
  prefs.putInt("px", pet.x); prefs.putInt("pnx", pet.nx); prefs.putInt("pmd", pet.md); prefs.putInt("pd", pet.d); prefs.putBool("ph", true);
}
void loadPet() {
  if (!prefs.getBool("ph", false)) return;
  pet.has = true; pet.on = false; pet.n = prefs.getString("pn", "반려동물"); pet.k = prefs.getInt("pk", 0); pet.c = prefs.getInt("pc", 0);
  pet.lv = prefs.getInt("plv", 1); pet.x = prefs.getInt("px", 0); pet.nx = prefs.getInt("pnx", 1); pet.md = prefs.getInt("pmd", 100); pet.d = prefs.getInt("pd", 1);
}

/* ---------------- 돌보기 (다마고치처럼 · 기기 안에서만 · 게임 값은 안 바꿔요) ----------------
   배부름 · 놀이 두 가지 (밤엔 안 줄어요 · 0이 돼도 아프거나 떠나지 않고 졸라요만) · 가끔 응가 (최대 3개 · 톡 치우기)
   아래 단추 셋: 간식(물고기) · 놀기(공) · 쓰다듬기(꾹 누르고 있기) */
float full = 80, fun = 80; int poopN = 0; uint32_t careTick = 0, poopNext = 0, careSaveAt = 0, petTickAt = 0;
struct Food { bool on = false; float x = 0, y = 0, vy = 0; } food;
struct Ball { bool on = false; float x = 0, y = 0, vx = 0, vy = 0; uint32_t until = 0; } ball;
uint32_t eatUntil = 0, petUntil = 0, sayUntil = 0, sayNext = 0, btnFlash[3] = { 0, 0, 0 };
String sayTxt;
const int POOP_X[3] = { 34, 246, 96 };
const int BTN_Y = 382, BTN_H = 58, BTN_W = 84;
int btnX(int i) { return 8 + i * 90; }
bool careBusy(uint32_t now) { return food.on || ball.on || now < petUntil || now < eatUntil; }
void say(const char *t, uint32_t ms = 3000) { sayTxt = t; sayUntil = millis() + ms; }
void careLoad() { full = prefs.getFloat("cf", 80); fun = prefs.getFloat("cu", 80); poopN = constrain(prefs.getInt("cp", 0), 0, 3); }
void careSave() { prefs.putFloat("cf", full); prefs.putFloat("cu", fun); prefs.putInt("cp", poopN); careSaveAt = millis(); }
void careTickFn(uint32_t now) {
  if (!careTick) { careTick = now; poopNext = now + (150 + random(120)) * 60000UL; return; }
  float m = (now - careTick) / 60000.0f; if (m < 0.25f) return; careTick = now;
  if (!asleep()) { full = max(0.0f, full - m * 100 / 480.0f); fun = max(0.0f, fun - m * 100 / 360.0f); }   // 8시간 · 6시간이면 바닥
  if (!asleep() && now > poopNext) { if (poopN < 3) poopN++; poopNext = now + (150 + random(120)) * 60000UL; careSave(); }
  if (now - careSaveAt > 300000) careSave();
}
void doSnack(uint32_t now) {
  if (asleep()) { say("쿨쿨... 내일 먹을래요"); return; }
  if (food.on || now < eatUntil) return;
  if (full > 92) { say("배불러요!"); return; }
  food.on = true; food.x = constrain(px + (random(2) ? 56 : -56), 40.0f, 240.0f); food.y = 112; food.vy = 0; tx = food.x;
}
void doPlay(uint32_t now) {
  if (asleep()) { say("쿨쿨... 졸려요"); return; }
  if (ball.on) return;
  if (full < 15) { say("배고파서 힘이 없어요"); return; }
  ball.on = true; ball.x = px < 140 ? 230 : 50; ball.y = 140; ball.vx = (ball.x > 140 ? -1 : 1) * (60 + random(40)); ball.vy = 0; ball.until = now + 7000;
}
void doPet(uint32_t now) {
  petUntil = now + 900; if (!ball.on && !food.on) tx = px;
  if (now - petTickAt < 280) return; petTickAt = now;
  addPart(px - 22 + random(44), GY - 118, 0, COL_PINK, -45); fun = min(100.0f, fun + 0.8f);
}
void careUpdate(uint32_t now, float dt) {
  if (food.on) {
    if (food.y < GY - 10) { food.vy += 400 * dt; food.y = min((float)GY - 10, food.y + food.vy * dt); }
    tx = food.x;
    if (food.y >= GY - 10 && fabsf(px - food.x) < 14) {
      food.on = false; eatUntil = now + 1600; full = min(100.0f, full + 35); careSave();
      for (int i = 0; i < 4; i++) addPart(px - 15 + random(30), GY - 110, 0, COL_PINK, -50);
      if (full > 92) say("배불러요!", 2200);
    }
  }
  if (ball.on) {
    ball.vy += 420 * dt; ball.x += ball.vx * dt; ball.y += ball.vy * dt;
    if (ball.y > GY - 8) { ball.y = GY - 8; ball.vy = -fabsf(ball.vy) * 0.72f; if (fabsf(ball.vy) < 60) ball.vy = -170 - random(80); }
    if (ball.x < 20) { ball.x = 20; ball.vx = fabsf(ball.vx); }
    if (ball.x > 260) { ball.x = 260; ball.vx = -fabsf(ball.vx); }
    tx = ball.x;
    if (fabsf(px - ball.x) < 20 && ball.y > GY - 40 && random(100) < 10) { ball.vx = (ball.x > px ? 1 : -1) * (70 + random(60)); ball.vy = -260; hopUntil = now + 500; }   // 코로 톡
    if (now > ball.until) {
      ball.on = false; fun = min(100.0f, fun + 30); careSave(); tx = px;
      for (int i = 0; i < 4; i++) addPart(px - 15 + random(30), GY - 110, 1, COL_GOLD, -50);
      say("재밌어요!", 2500);
    }
  }
  if (!asleep() && now > sayNext && now > sayUntil && !careBusy(now)) {   // 가끔 졸라요
    sayNext = now + 25000 + random(30000);
    if (poopN > 0 && random(100) < 50) say("치워 줘요...");
    else if (full < 30) say("배고파요");
    else if (fun < 30) say("놀아 줘요!");
    else if (pet.on && random(100) < 45) say("낚시 중이에요!");
  }
}
// 픽셀 그림 (글자마다 색: X 몸 · o 눈/점 · w 흰색)
const char *FISH[] = { "..XXXX.X.", ".XXXXXXXX", "XoXXXXXX.", ".XXXXXXXX", "..XXXX.X." };
const char *POOP[] = { "...X...", "..XXX..", ".XXXXX.", ".XoXoX.", "XXXXXXX", "XXXXXXX" };
const char *BALL[] = { ".XXXX.", "XXwwXX", "XwwwwX", "XXXXXX", "XXwXXX", ".XXXX." };
const char *HANDH[] = { ".XX.XX.", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..." };
void drawMap2(const char **m, int rows, int x, int y, int sc, uint16_t cx, uint16_t co, uint16_t cw = 0xFFFF) {
  for (int j = 0; j < rows; j++) for (int i = 0; m[j][i]; i++) { char ch = m[j][i];
    uint16_t c = ch == 'X' ? cx : ch == 'o' ? co : ch == 'w' ? cw : 0; if (ch != '.') gfx->fillRect(x + i * sc, y + j * sc, sc, sc, c); }
}
void drawCare(uint32_t now, int ox, int oy) {
  for (int i = 0; i < poopN; i++) drawMap2(POOP, 6, POOP_X[i] - 10 + ox, GY - 16 + oy, 3, C(150, 100, 60), C(60, 36, 20));
  if (food.on) drawMap2(FISH, 5, (int)food.x - 13 + ox, (int)food.y - 8 + oy, 3, C(255, 150, 70), C(40, 30, 30));
  if (ball.on) drawMap2(BALL, 6, (int)ball.x - 9 + ox, (int)ball.y - 9 + oy, 3, C(240, 90, 90), 0, COL_TXT);
}
void drawSay(int ox, int oy, int petTop) {
  if (millis() > sayUntil || !sayTxt.length()) return;
  int w = utf8W(sayTxt.c_str()) + 24, bx = constrain((int)px - w / 2, 4, LCD_W - 4 - w) + ox, by = max(100, petTop - 42) + oy;
  int tipx = constrain((int)px + ox, bx + 12, bx + w - 12);
  gfx->fillRoundRect(bx, by, w, 30, 8, COL_TXT); gfx->fillTriangle(tipx - 6, by + 29, tipx + 6, by + 29, tipx, by + 37, COL_TXT);
  text(sayTxt.c_str(), bx + w / 2, by + 21, COL_BG, 1, true);
}
void drawNeed(int i, int ox, int oy, float f) {
  int x = btnX(i) + ox, y = 350 + oy;
  if (i == 0) drawMap2(HANDH, 6, x, y - 2, 2, COL_PINK, 0);
  else if (i == 1) drawMap2(FISH, 5, x - 2, y, 2, C(255, 150, 70), C(40, 30, 30));
  else drawMap2(BALL, 6, x, y - 1, 2, C(240, 90, 90), 0, COL_TXT);
  uint16_t col = f < .3f ? C(240, 120, 110) : i == 0 ? COL_PINK : i == 1 ? C(255, 180, 90) : COL_AQUA;
  drawBar(x + 22, y, BTN_W - 22, 10, f, col);
}
void drawButtons(uint32_t now, int ox, int oy) {
  const char *lb[] = { "간식", "놀기", "쓰다듬기" };
  for (int i = 0; i < 3; i++) {
    int x = btnX(i) + ox, y = BTN_Y + oy; bool hot = now < btnFlash[i] || (i == 2 && now < petUntil);
    gfx->fillRoundRect(x, y, BTN_W, BTN_H, 10, hot ? C(54, 66, 104) : C(22, 28, 50)); gfx->drawRoundRect(x, y, BTN_W, BTN_H, 10, C(70, 84, 124));
    if (i == 0) drawMap2(FISH, 5, x + BTN_W / 2 - 13, y + 10, 3, C(255, 150, 70), C(40, 30, 30));
    else if (i == 1) drawMap2(BALL, 6, x + BTN_W / 2 - 9, y + 7, 3, C(240, 90, 90), 0, COL_TXT);
    else drawMap2(HANDH, 6, x + BTN_W / 2 - 10, y + 7, 3, COL_PINK, 0);
    text(lb[i], x + BTN_W / 2, y + BTN_H - 8, asleep() ? COL_DIM : COL_TXT, 1, true);
  }
}

/* ---------------- 장면 ---------------- */
uint32_t starSeed = 12345;
void drawScene(uint32_t now, int ox, int oy) {
  bool night = asleep() || kstHour() >= 19 || kstHour() < 6;
  // 하늘 (AMOLED라 검정 바탕 · 밤엔 별 · 낮엔 해)
  if (night) {
    uint32_t s = starSeed; for (int i = 0; i < 26; i++) { s = s * 1103515245 + 12345; int x = (s >> 8) % 270 + 5; s = s * 1103515245 + 12345; int y = 96 + (s >> 8) % 150;
      gfx->fillRect(x + ox, y + oy, (i % 5 == 0) ? 3 : 2, (i % 5 == 0) ? 3 : 2, (i % 3) ? COL_DIM : COL_TXT); }
    gfx->fillCircle(226 + ox, 128 + oy, 15, C(250, 236, 190)); gfx->fillCircle(233 + ox, 122 + oy, 13, COL_BG);   // 초승달
  } else {
    gfx->fillCircle(226 + ox, 128 + oy, 16, C(255, 214, 120));
    gfx->fillRect(40 + ox, 140 + oy, 44, 8, C(60, 70, 90)); gfx->fillRect(52 + ox, 132 + oy, 24, 8, C(60, 70, 90));   // 구름
  }
  // 풀밭 · 물결
  gfx->fillRect(0, GY + oy, LCD_W, 14, COL_GRASS);
  for (int x = 0; x < LCD_W; x += 8) gfx->fillRect(x + ((x / 8) % 2) * 3, GY - 3 + oy, 2, 3, COL_GRASS);
  gfx->fillRect(0, GY + 10 + oy, LCD_W, 4, COL_GRASS_D);
  gfx->fillRect(0, GY + 14 + oy, LCD_W, 22, COL_WATER);
  int w = (now / 400) % 16;
  for (int x = -16; x < LCD_W; x += 16) { gfx->fillRect(x + w, GY + 20 + oy, 8, 2, COL_AQUA_D); gfx->fillRect(x + 8 - w / 2, GY + 29 + oy, 6, 2, COL_WATER_D); }
}

void drawBar(int x, int y, int w, int h, float f, uint16_t col) {
  gfx->fillRect(x, y, w, h, C(30, 34, 50));
  int fw = (int)((w - 4) * constrain(f, 0.0f, 1.0f)); if (fw > 0) gfx->fillRect(x + 2, y + 2, fw, h - 4, col);
  gfx->drawRect(x, y, w, h, C(70, 80, 110));
}

void drawPet(uint32_t now, float dt, int ox, int oy) {
  int sc = petScale(pet.lv);
  bool walking = fabsf(tx - px) > 2 && now > dizzyUntil && now > eatUntil && now > petUntil;
  if (walking) { float sp = (ball.on ? 78 : food.on ? 52 : 34) * dt; px += (tx > px ? 1 : -1) * min(sp, fabsf(tx - px)); face = tx < px; }
  const PetSpr &spr = walking ? PET_SPR[pet.k][pet.c][1 + ((now / 180) % 2)] : PET_SPR[pet.k][pet.c][0];
  int hop = 0;
  if (now < hopUntil) { float t = (hopUntil - now) / 600.0f; hop = (int)(sinf(t * 3.14159f) * 26); }
  if (now < cheerUntil) hop = max(hop, (int)(fabsf(sinf(now / 130.0f)) * 18));
  if (now < eatUntil) hop = ((now / 140) % 2) * 4;   // 냠냠
  if (now < petUntil) hop = (int)(fabsf(sinf(now / 220.0f)) * 3);
  int wpx = spr.w * sc, hpx = spr.h * sc;
  int x = (int)px - wpx / 2 + ox, y = GY - hpx - hop + oy + 2;
  if (now < dizzyUntil) x += (int)(sinf(now / 45.0f) * 4);
  drawSpr(spr, x, y, sc, face);
  // 기분 표시
  if (asleep()) { if (random(100) < 3) addPart(px + 30, y + 6, 2, COL_DIM, -18); }
  else if (pet.md <= 0) { gfx->fillRect(x + (face ? 2 : wpx - 4) * 1, y + sc * 5, 3, 6, COL_AQUA); }   // 눈물 한 방울
  else if (pet.md >= 80 && random(1000) < 12) addPart(px + random(-30, 30), y, 0, COL_PINK);
  if (now < dizzyUntil) for (int i = 0; i < 3; i++) { float a = now / 160.0f + i * 2.09f; drawMap(STAR, 5, (int)(px + cosf(a) * 28) - 7 + ox, y - 14 + (int)(sinf(a) * 6) + oy, 3, COL_GOLD); }
  drawSay(ox, 0, y);
}

void drawParts(float dt, int ox, int oy) {
  for (int i = 0; i < nParts; ) {
    Part &p = parts[i]; p.y += p.vy * dt; p.life -= dt * 0.6f;
    if (p.life <= 0) { parts[i] = parts[--nParts]; continue; }
    if (p.kind == 0) drawMap(HEART, 6, (int)p.x + ox, (int)p.y + oy, 3, p.col);
    else if (p.kind == 1) drawMap(STAR, 5, (int)p.x + ox, (int)p.y + oy, 3, p.col);
    else text("z", (int)p.x + ox, (int)p.y + oy, p.col, 2);
    i++;
  }
}

void drawInfo(uint32_t now, int ox, int oy) {
  char buf[64];
  // 위 줄: 함께한 날 · 상태
  snprintf(buf, sizeof buf, "함께 %d일", pet.d); text(buf, 12 + ox, 22 + oy, COL_DIM);
  const char *st = nullptr; uint16_t sc = COL_DIM;
  if (WiFi.status() != WL_CONNECTED) st = "Wi-Fi 찾는 중";
  else if (netAuthBad) { st = "연결이 끊겼어요"; sc = COL_RED; }
  else if (pet.on) { st = "게임 중"; sc = C(110, 220, 120); }
  else if (netOkAt && millis() - netOkAt > 30UL * 60 * 1000) st = "소식 기다리는 중";
  if (st) { int w = utf8W(st); if (sc == C(110, 220, 120)) gfx->fillCircle(268 - w - 10 + ox, 17 + oy, 4, sc); text(st, 268 - w + ox, 22 + oy, sc); }
  // 이름 · 레벨
  text(pet.n.c_str(), 140 + ox, 62 + oy, COL_TXT, 2, true);
  if (pet.nx > 0) snprintf(buf, sizeof buf, "Lv %d  %s   다음 레벨까지 %d분", pet.lv, stageOf(pet.lv), max(0, pet.nx - pet.x));
  else snprintf(buf, sizeof buf, "Lv %d  %s   최고 레벨", pet.lv, stageOf(pet.lv));
  text(buf, 140 + ox, 86 + oy, COL_AQUA, 1, true);
  if (pet.nx > 0) drawBar(60 + ox, 92 + oy, 160, 7, (float)pet.x / pet.nx, COL_AQUA);
  // 기분(게임) · 배부름 · 놀이
  drawNeed(0, ox, oy, pet.md / 100.0f); drawNeed(1, ox, oy, full / 100.0f); drawNeed(2, ox, oy, fun / 100.0f);
  drawButtons(now, ox, oy);
  if (now < lvUpUntil) {
    gfx->fillRoundRect(60 + ox, 170 + oy, 160, 44, 10, COL_GOLD);
    snprintf(buf, sizeof buf, "Lv %d 축하해요!", pet.lv); text(buf, 140 + ox, 199 + oy, COL_BG, 1, true);
  }
}

void screenMsg(const char *title, const char *l1, const char *l2 = "", const char *l3 = "", const char *l4 = "") {
  gfx->fillScreen(COL_BG);
  drawSpr(PET_SPR[0][0][0], 140 - 6 * 7, 70, 7, false);
  text(title, 140, 190, COL_AQUA, 2, true);
  const char *ls[] = { l1, l2, l3, l4 };
  for (int i = 0; i < 4; i++) if (ls[i] && *ls[i]) text(ls[i], 140, 240 + i * 26, COL_TXT, 1, true);
  char v[24]; snprintf(v, sizeof v, "v%d %s", FW_VER, FW_VARIANT); text(v, 140, 440, COL_DIM, 1, true);
  gfx->flush();
}

/* ---------------- 설정 (Wi-Fi + 연결 코드) ---------------- */
WiFiManager wm;
char codeBuf[10] = "";
WiFiManagerParameter pCode("code", "물결마을 연결 코드 (게임 반려동물 창 → 기기 연결 코드 받기)", "", 8);
String apName() { uint64_t m = ESP.getEfuseMac(); char b[24]; snprintf(b, sizeof b, "Mulgyeol-Pet-%02X%02X", (unsigned)((m >> 32) & 0xFF), (unsigned)((m >> 40) & 0xFF)); return b; }   /* Wi-Fi를 켜기 전엔 macAddress가 0000이라 칩 번호로 */
bool addMode = false;
void onAp(WiFiManager *) {
  String ap = apName();
  if (addMode) screenMsg("Wi-Fi 추가", "휴대폰 Wi-Fi에서", ap.c_str(), "에 붙어 새 Wi-Fi를 넣어요", "(5분 안에, 연결 코드는 없어도 돼요)");
  else screenMsg("처음 설정", "휴대폰 Wi-Fi에서", ap.c_str(), "에 붙으면 설정 창이 떠요", "집 Wi-Fi와 연결 코드를 넣어요");
}
void addWifi() {   // 화면 위쪽 3초: 예전 Wi-Fi · 게임 연결은 그대로 두고 하나 더
  portalOn = true; addMode = true; delay(400);
  WiFiManager w2; w2.setTitle("물결마을 펫 · Wi-Fi 추가"); w2.setAPCallback(onAp); w2.setConfigPortalTimeout(300); w2.setBreakAfterConfig(true);
  w2.startConfigPortal(apName().c_str());
  String ss, pp; if (savedCred(ss, pp)) wifiRemember(ss, pp);
  char b[24]; snprintf(b, sizeof b, "기억하는 Wi-Fi %d개", wN);
  screenMsg("Wi-Fi 저장했어요", ss.c_str(), b, "다시 켜져요"); delay(2000); ESP.restart();
}
bool pair(const String &code) {
  String c = code; c.trim(); c.toUpperCase();
  if (c.length() != 6 || c[0] < '1' || c[0] > '9') return false;
  screenMsg("연결 중", "게임 서버를 깨우고 있어요", "(1분쯤 걸릴 수 있어요)");
  String b; int st = httpGet(String(GAME_HOST) + "/pet/pair?v=" + c[0] + "&c=" + c, b, 65000);
  if (st != 200) return false;
  JsonDocument doc; if (deserializeJson(doc, b)) return false;
  String t = (const char *)(doc["tok"] | ""); if (!t.length()) return false;
  tok = t; vil = doc["v"] | (c[0] - '0');
  prefs.putString("tok", tok); prefs.putInt("v", vil); prefs.putInt("lv", 0);
  return true;
}
void factoryReset() {
  screenMsg("처음으로", "Wi-Fi와 연결을 지웠어요", "다시 켜져요");
  prefs.clear(); wm.resetSettings(); delay(1500); ESP.restart();
}

/* ---------------- 시작 ---------------- */
void setup() {
  Serial.begin(115200);
  gfx->begin(); gfx->fillScreen(COL_BG); bright(200);
  Wire.begin(I2C_SDA, I2C_SCL, 400000); i2cWrite(TOUCH_ADDR, 0x00, 0x00); imuInit();
  prefs.begin("mgpet", false);
  tok = prefs.getString("tok", ""); vil = prefs.getInt("v", 1); lastLv = prefs.getInt("lv", 0);
  screenMsg("물결마을 펫", "켜는 중이에요");
  mtx = xSemaphoreCreateMutex();

  WiFi.mode(WIFI_STA);
  wm.setTitle("물결마을 펫"); wm.setAPCallback(onAp); wm.addParameter(&pCode); wm.setConnectTimeout(25); wm.setConfigPortalTimeout(0);
  if (!tok.length()) {   // 처음엔 늘 설정 창 (연결 코드를 받아야 해서)
    if (!wm.startConfigPortal(apName().c_str())) { screenMsg("Wi-Fi 연결 실패", "다시 켜 볼게요"); delay(3000); ESP.restart(); }
    String ss, pp; if (savedCred(ss, pp)) wifiRemember(ss, pp);
    wifiLoadList();
  } else {
    // 이미 연결해 둔 기기: 공유기가 늦게 켜지거나 Wi-Fi가 없어도 설정 창으로 가지 않아요
    // 저장해 둔 시바를 먼저 보여 주고, 뒤에서 계속 다시 붙어요
    WiFi.setAutoReconnect(true);
    if (!prefs.getInt("wn", 0)) { String ss, pp; if (savedCred(ss, pp)) wifiRemember(ss, pp); }   // 예전 버전에서 넘어올 때 지금 Wi-Fi를 목록에
    wifiLoadList();
    if (!wN) WiFi.begin();
  }

  configTzTime("KST-9", "pool.ntp.org", "time.google.com");
  if (!tok.length()) {
    if (!pair(String(pCode.getValue()))) {
      screenMsg("코드가 맞지 않아요", "게임에서 새 코드를 받아", "다시 넣어 주세요", "(코드는 10분 동안만 돼요)");
      delay(5000); prefs.remove("tok"); ESP.restart();
    }
  }
  loadPet(); careLoad();
  if (!pet.has) screenMsg("물결마을 펫", "반려동물을 부르는 중...", "(게임 서버가 자고 있으면 1분쯤)");
  xTaskCreatePinnedToCore(netTask, "net", 16384, nullptr, 1, nullptr, 0);
}

/* ---------------- 매 장면 ---------------- */
uint32_t lastFrame = 0, touchStart = 0, lastTouchAt = 0, shakeT = 0; int shakeN = 0; bool touching = false;
void loop() {
  uint32_t now = millis(); float dt = (now - lastFrame) / 1000.0f; if (dt > .2f) dt = .2f; lastFrame = now;

  if (updating) { screenMsg("새 버전으로 바꾸는 중", "잠깐만 기다려요", "끄지 말아 주세요"); delay(500); return; }
  if (netFresh) {
    xSemaphoreTake(mtx, portMAX_DELAY); pet = net; netFresh = false; xSemaphoreGive(mtx);
    if (pet.has && lastLv && pet.lv > lastLv) { lvUpUntil = now + 6000; cheerUntil = now + 4000; for (int i = 0; i < 14; i++) addPart(40 + random(200), 260 + random(40), i % 2, i % 2 ? COL_GOLD : COL_PINK, -60 - random(40)); }
    if (pet.has && pet.lv != lastLv) { lastLv = pet.lv; prefs.putInt("lv", lastLv); }
    if (pet.has) savePet(); else prefs.putBool("ph", false);
  }

  // 터치
  int x, y; bool t = touchRead(x, y);
  static int touchBtn = -1, touchY0 = 0;
  if (t && !touching) { touching = true; touchStart = now; touchY0 = y; touchBtn = -1;
    if (pet.has && y >= BTN_Y - 6 && y <= BTN_Y + BTN_H + 6) {   // 아래 단추
      touchBtn = constrain((x - 4) / 90, 0, 2); btnFlash[touchBtn] = now + 160;
      if (touchBtn == 0) doSnack(now); else if (touchBtn == 1) doPlay(now); else doPet(now);
    } else if (pet.has) {
      bool cleaned = false;
      for (int i = 0; i < poopN; i++) if (abs(x - POOP_X[i]) < 24 && y > GY - 40 && y < GY + 20) {   // 응가 치우기
        poopN--; cleaned = true; careSave();
        for (int k = 0; k < 5; k++) addPart(POOP_X[i] - 12 + random(24), GY - 20, 1, COL_AQUA, -40 - random(30));
        say(poopN ? "고마워요!" : "깨끗해요!", 2200); break;
      }
      if (!cleaned) {
        if (!asleep()) { hopUntil = now + 600; if (!careBusy(now)) tx = constrain(x, 50, 230); for (int i = 0; i < 5; i++) addPart(px - 20 + random(40), GY - 120, 0, COL_PINK, -50 - random(30)); }
        else addPart(px + 20, GY - 110, 2, COL_DIM, -20);
      }
    }
  }
  if (t && touching && touchBtn == 2) doPet(now);   // 쓰다듬기는 누르고 있는 동안
  if (!t && touching) { touching = false; uint32_t held = now - touchStart; if (touchY0 < 110 && held >= 3000 && held < 6000) addWifi(); }
  if (t) lastTouchAt = now;
  if (touching && touchY0 < 110 && now - touchStart > 6000) factoryReset();   // 처음 설정은 화면 위쪽을 6초

  // 흔들기
  float g = imuG();
  if (fabsf(g - 1) > 0.9f) { if (now - shakeT > 900) shakeN = 0; shakeT = now; if (++shakeN >= 4 && now > dizzyUntil) { dizzyUntil = now + 2200; shakeN = 0; } }

  // 밝기: 밤엔 아주 어둡게 · 오래 안 만지면 조금 어둡게 (번인 막기)
  bright(asleep() ? 18 : (now - lastTouchAt > 120000 ? 90 : 210));

  // 번인 막기: 몇 분마다 화면 전체를 1~2칸 옮겨요
  int ph = (now / 180000) % 4, ox = (ph == 1) - (ph == 3), oy = (ph == 2) - (ph == 0);

  gfx->fillScreen(COL_BG);
  if (!pet.has) {
    if (netAuthBad) { text("연결이 끊겼어요", 140, 200, COL_RED, 2, true); text("화면 위쪽을 6초 꾹 누르면", 140, 250, COL_TXT, 1, true); text("처음 설정으로 돌아가요", 140, 274, COL_TXT, 1, true); }
    else if (netLoaded) { drawScene(now, ox, oy); text("아직 반려동물이 없어요", 140, 200, COL_TXT, 1, true); text("게임 동물의 집에서", 140, 230, COL_DIM, 1, true); text("데려와 주세요", 140, 254, COL_DIM, 1, true); }
    else { text("반려동물을 부르는 중...", 140, 220, COL_TXT, 1, true); if (netErr) { char b[32]; snprintf(b, sizeof b, "(다시 해 볼게요, %d)", netErr); text(b, 140, 250, COL_DIM, 1, true); } }
  } else {
    careTickFn(now); careUpdate(now, dt); think(now);
    drawScene(now, ox, oy);
    drawCare(now, ox, oy);
    drawPet(now, dt, ox, oy);
    drawParts(dt, ox, oy);
    drawInfo(now, ox, oy);
    if (touching && touchY0 < 110 && now - touchStart > 1000) {
      uint32_t h = now - touchStart;
      gfx->fillRoundRect(30, 104, 220, 52, 10, C(22, 28, 50));
      if (h < 3000) { text("손을 떼지 말고 기다려요", 140, 126, COL_TXT, 1, true); text("3초 Wi-Fi 추가, 6초 처음 설정", 140, 148, COL_DIM, 1, true); }
      else { char b[40]; snprintf(b, sizeof b, "지금 떼면: Wi-Fi 추가"); text(b, 140, 126, COL_AQUA, 1, true);
        snprintf(b, sizeof b, "%d초 더 누르면 처음 설정", (int)((6000 - h) / 1000) + 1); text(b, 140, 148, COL_RED, 1, true); }
    }
  }
  gfx->flush();
  uint32_t used = millis() - now; if (used < 50) delay(50 - used);   // 20fps 쯤
}
