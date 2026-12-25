# Music:mark

노래를 듣고 찾아서 플레이리스트에 담고, Spotify, TIDAL, Apple Music, YouTube Music으로 옮기는 개인용 웹앱. 서버 없이 정적 파일만으로 동작한다.

- PC에서 실행: 이 폴더에서 `npm start` 후 http://127.0.0.1:8000
- 폰에서 사용: 마이크 때문에 https 주소가 필요하므로 GitHub Pages, Cloudflare Pages 같은 정적 호스팅에 올린다.
- Spotify, TIDAL, Apple Music, YouTube 연결 값(공개 식별자)은 `config.js`에 넣는다. 비밀 키와 AudD 토큰은 넣지 않는다.
- 주소는 `gh-pages` 브랜치에서 나간다. `main`과 `gh-pages`를 함께 올린다: `git push origin main main:gh-pages`
- 검사: `npm test`
