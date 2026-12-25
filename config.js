// 이 앱이 각 서비스에 등록된 공개 식별자. 비밀 값이 아니며 등록된 주소에서만 동작한다.
// 비밀 키(client secret, .p8 파일, AudD 토큰)는 절대 여기에 넣지 않는다.
export const CONFIG = {
  spotifyId: '',   // Spotify Client ID
  tidalId: '',     // TIDAL Client ID
  googleId: '',    // Google OAuth 웹 클라이언트 ID
  appleToken: '',  // Apple Music 개발자 토큰 (origin 을 이 사이트로 제한한 것만, 최대 6개월)
};
