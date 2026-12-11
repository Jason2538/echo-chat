# Echo

디스코드 형식의 설치형 웹 메신저(PWA). 서버 비용 0원.

- **화면**: GitHub Pages (순수 HTML/CSS/JS)
- **서버**: Google Apps Script 웹앱 (`gas/`)
- **DB / 파일**: Google 스프레드시트 / Google Drive
- **푸시**: Firebase Cloud Messaging

## 기능
서버와 채널, 초대 코드, 1:1·그룹 대화, 읽음 숫자, 입력 중·온라인 표시, 답장·수정·삭제·반응, 마크다운, 검색, 파일 이어 올리기, 오프라인 열람, 다크/라이트 테마

## 개발
```
npm install
npm run dev     # http://localhost:8787/echo-messenger/  (계정: jason, mina … / 비밀번호: echo1234, 로컬 전용)
npm test        # 서버 코드 테스트
npm run assets  # 아이콘·이미지 다시 만들기
```
`tools/gas-shim.mjs`가 구글 서비스를 흉내 내서 `gas/` 코드를 컴퓨터에서 그대로 실행합니다.

## 파일 공개 범위
공유한 파일은 Drive에서 "링크가 있는 사용자 보기" 권한을 갖습니다. 파일 ID는 추측할 수 없고 대화방 멤버에게만 전달되지만, 링크를 아는 사람은 누구나 열 수 있습니다.

## 비밀값
서비스 계정 키, 초대 코드, 시트 ID는 Apps Script의 스크립트 속성에만 저장하며 이 저장소에는 없습니다.

설치 방법은 [SETUP.md](SETUP.md)를 보세요.
