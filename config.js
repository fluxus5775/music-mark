// 이 앱이 각 서비스에 등록된 공개 식별자. 비밀 값이 아니며 등록된 주소에서만 동작한다.
// 비밀 키(client secret, .p8 파일, AudD 토큰)는 절대 여기에 넣지 않는다.
export const CONFIG = {
  spotifyId: '50d7e98c052b4777a76c12b67e2acd61', // Spotify Client ID
  tidalId: 'K80c5Vq5K46d0xKO', // TIDAL Client ID
  googleId: '32585130072-tcvs3t8icuomt6idq6uqa2oeae9tkrv9.apps.googleusercontent.com', // Google OAuth 웹 클라이언트 ID
  appleToken: 'eyJhbGciOiJFUzI1NiIsImtpZCI6IldSVVlaNDJUMk4iLCJ0eXAiOiJKV1QifQ.eyJpc3MiOiJLWkhVN05RQzZKIiwiaWF0IjoxNzk4MjIzMjAwLCJleHAiOjE4MTM3NzUyMDAsIm9yaWdpbiI6WyJodHRwczovL2ZsdXh1czU3NzUuZ2l0aHViLmlvIl19.bCFGarteMegCrJ76lVl2QO68lDdphPSnitrFSE4AYwdSJrVilHafUjWuf4ZzFdIvbw88ZYTX9H81F2GMhzcrfg', // Apple Music 개발자 토큰 (origin 을 이 사이트로 제한한 것만, 최대 6개월. 2027-06-24 만료)
};
