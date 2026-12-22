# 📟 물결마을 펫 (ESP32-S3-Touch-AMOLED-1.64)

게임 속 내 반려동물을 Waveshare ESP32-S3-Touch-AMOLED-1.64 보드에 띄워요.

- 설치 페이지: https://warmjd.github.io/mulgyeol-fishing/device/web/ (컴퓨터 Chrome · Edge)
- 펌웨어: `mulgyeol_pet/` (Arduino · GFX Library for Arduino · U8g2 · WiFiManager · ArduinoJson)
- 빌드: `.github/workflows/device.yml` 이 V1.1(화면 CS 46) · V1(CS 9) 두 가지를 빌드해 `web/fw/` 에 올려요
- 무선 업데이트: 기기가 6시간마다 `web/version.json` 을 보고 새 번호면 `web/fw/<v11|v1>/app.bin` 으로 바꿔요
- 게임 쪽: server.js `/pet/pair` · `/pet` (읽기만) · 반려동물 창 「기기 연결 코드 받기」
- 펫 그림: `tools/sprites_dump.py` 로 index.html cpSprites에서 뽑아 `pets.h` 로 (게임 그림을 바꾸면 다시)
