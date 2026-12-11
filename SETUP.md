# 설치 안내

## 1. 구글 서버 (Apps Script)
1. https://script.google.com/home/usersettings 에서 **Google Apps Script API**를 켭니다.
2. 이 폴더에서 `npx clasp login` 실행 → 브라우저에서 구글 계정으로 허용.
3. `npx clasp create-script --type standalone --title "Echo Messenger" --rootDir gas` 후 `npx clasp push -f`
4. `npx clasp open-script`로 편집기를 열고, 함수 목록에서 `setup`을 골라 **실행** → 권한 허용. 실행 로그에 **초대 코드**가 나옵니다.
5. `npx clasp create-deployment` → 배포 ID를 아래에 기록.
6. `config.js`의 `GAS_URL`에 `https://script.google.com/macros/s/배포ID/exec` 입력.

**배포 ID**: `AKfycbwjAJxFW1GVfswi_1OE0rcuiuJ1C_EOX8BLInDHnuoytFHcFb0hBdBaSTpNvPlivQs8Wg`

업데이트할 때는 주소가 바뀌지 않게 항상 같은 배포를 갱신합니다.
```
npx clasp push -f
npx clasp update-deployment AKfycbwjAJxFW1GVfswi_1OE0rcuiuJ1C_EOX8BLInDHnuoytFHcFb0hBdBaSTpNvPlivQs8Wg
```
화면을 업데이트할 때는 `sw.js`의 `VERSION`을 올린 뒤 push 합니다.

## 2. 푸시 알림 (Firebase)
1. https://console.firebase.google.com → 프로젝트 만들기 (애널리틱스는 꺼도 됨)
2. 프로젝트 설정 → 일반 → 웹 앱(`</>`) 추가 → 나온 설정값을 `config.js`의 `FIREBASE`에 입력
3. 프로젝트 설정 → 클라우드 메시징 → 웹 푸시 인증서 → 키 쌍 생성 → `config.js`의 `VAPID`에 입력
4. 같은 화면에서 Firebase Cloud Messaging API(V1)가 "사용 설정됨"인지 확인
5. 프로젝트 설정 → 서비스 계정 → 새 비공개 키 생성 → 받은 JSON 내용 전체를 Apps Script 편집기 → 프로젝트 설정 → 스크립트 속성에 `FCM_SA_JSON` 이름으로 저장. **이 파일은 누구에게도 보내지 마세요.**

## 3. 휴대폰에 설치
- **아이폰**(iOS 16.4 이상): 사파리로 접속 → 공유 버튼 → **홈 화면에 추가** → 홈 화면의 Echo로 열기 → 나 → 이 기기에서 알림 받기

  ![아이폰 설치](assets/illustrations/ios-add.svg)
- **갤럭시**: 크롬으로 접속 → 메뉴(⋮) → **앱 설치**

## 4. 친구 초대
- **가입 초대 코드**: 아무나 가입하지 못하게 막는 코드. 스크립트 속성 `INVITE_CODE`에서 확인·변경.
- **서버 초대 코드**: 앱에서 서버 이름 → 친구 초대. 서버마다 다릅니다.

## 5. 자주 묻는 질문
- **알림이 안 와요** → 나 → 알림에서 켜져 있는지, 방 알림이 꺼져 있지 않은지 확인하세요. 아이폰은 홈 화면에 설치한 앱에서만 옵니다.
- **업로드가 멈춰요** → 앱을 다시 열고 같은 대화방에서 같은 파일을 고르면 이어서 올라갑니다.
- **"연결 중…"이 계속 떠요** → 인터넷을 확인하고, 나 → 서버 상태를 눌러 보세요.
- **비밀번호가 잠겼어요** → 10분 뒤에 풀립니다.
