// 📟 물결마을 펫 기기 설정 (Waveshare ESP32-S3-Touch-AMOLED-1.64)
#pragma once

// 보드 버전: V1.1(요즘 것) 화면 CS = GPIO46 · V1(처음 것) = GPIO9  — GitHub Actions가 두 가지로 따로 빌드해요
#ifndef LCD_CS_PIN
#define LCD_CS_PIN 46
#endif
#if LCD_CS_PIN == 9
#define FW_VARIANT "v1"
#else
#define FW_VARIANT "v11"
#endif

#ifndef FW_VER
#define FW_VER 0            // Actions가 빌드 번호를 넣어요 (0이면 손으로 올린 시험판 · 무선 업데이트 안 해요)
#endif

// 화면 (CO5300 · QSPI · 280×456 · 가로 20칸 밀림)
#define LCD_SCK 10
#define LCD_D0 11
#define LCD_D1 12
#define LCD_D2 13
#define LCD_D3 14
#define LCD_RST 21
#define LCD_W 280
#define LCD_H 456
#define LCD_COL_OFS 20

// 터치 FT3168 · IMU QMI8658 (같은 I2C)
#define I2C_SDA 47
#define I2C_SCL 48
#define TOUCH_ADDR 0x38
#define IMU_ADDR 0x6B

// 서버
#define GAME_HOST "https://mulgyeol-fishing.onrender.com"
#define FW_BASE "https://warmjd.github.io/mulgyeol-fishing/device/web/"

// 반려동물 상태를 묻는 간격 · 게임 서버는 한국 시간 8시~새벽 2시에만 깨어 있어요 (그 밖엔 펫도 자요)
#define POLL_MS (2UL * 60UL * 1000UL)
#define OTA_MS (6UL * 60UL * 60UL * 1000UL)
