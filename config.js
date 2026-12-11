// 공개돼도 되는 설정만 넣는다 (비밀값은 Apps Script의 스크립트 속성에만!)
self.ECHO_CONFIG = {
  GAS_URL: 'https://script.google.com/macros/s/AKfycbwjAJxFW1GVfswi_1OE0rcuiuJ1C_EOX8BLInDHnuoytFHcFb0hBdBaSTpNvPlivQs8Wg/exec',                        // Apps Script 웹앱 주소
  DRIVE: 'https://drive.google.com',
  FIREBASE: null,                     // Firebase 웹 앱 설정 (푸시)
  VAPID: '',                          // 웹 푸시 인증서 공개키
};
