# Vercel 한 곳에 묶어 배포하기

헌혈나눔을 메인(`/`)으로 하고, 실습 사이트를 아래 주소로 함께 올린다.
모든 화면 가운데 아래의 **사이트 이동 바**(`heolnanum/js/site-nav.js`)로 서로 오갈 수 있다.

| 주소 | 사이트 | 원래 폴더 |
|---|---|---|
| `/` | 헌혈나눔 | `heolnanum/` |
| `/week11/11th/` | 날씨 한눈에 | `week11/11th/` |
| `/week11/11th_2/` | 무비플로우 | `week11/11th_2/` |
| `/week12/` | 경기버스 실시간 | `week12/public/` (+ API 함수 `api/week12.mjs`) |
| `/week14/` | 여기갈래 | `week14/public/` (+ API 함수 `api/week14.js`) |

## 구성 파일

- `vercel.json`: 빌드 명령, 결과 폴더(`dist`), `/week12/api/*`·`/week14/api/*`를 함수로 넘기는 규칙
- `scripts/build-vercel.mjs`: 위 표대로 `dist/`를 만든다 (`.env`는 복사하지 않음)
- `api/week12.mjs`, `api/week14.js`: 각 주차 `server.js`의 API 처리 함수를 그대로 불러 쓰는 서버리스 함수
- `scripts/preview.mjs`: 로컬에서 배포와 같은 모습으로 미리 보기

## 로컬 미리 보기

```
cd mobile
npm install
npm run preview      # → http://localhost:3000
```

각 주차 폴더의 `.env`에 있는 인증키를 그대로 쓴다. 주차별 단독 실행(`node server.js`)도 예전처럼 된다.

## API 키 (Vercel → Settings → Environment Variables)

| 이름 | 쓰는 곳 | 비고 |
|---|---|---|
| `BUS_ARRIVAL_API_KEY` | 12주차 버스 도착 | 공공데이터포털 일반 인증키(Decoding) |
| `BUS_STATION_API_KEY` | 12주차 정류소 | 〃 |
| `BUS_ROUTE_API_KEY` | 12주차 노선 | 〃 |
| `BUS_LOCATION_API_KEY` | 12주차 버스 위치 | 〃 |
| `TOUR_API_KEY` | 14주차 관광정보 | 공공데이터포털 일반 인증키 |

Vercel에 넣을 필요 없는 것:

- 헌혈나눔 Supabase: `heolnanum/js/supabase-config.js`의 URL과 publishable(anon) 키. 브라우저에 공개되도록 만든 키이고, 데이터는 RLS 정책이 지킨다. `service_role` 키는 절대 넣지 않는다.
- 11주차 날씨(Open-Meteo): 키가 필요 없다.
- 11주차 영화(KOBIS): 방문자가 화면에서 직접 키를 입력한다.
- 12주차 `PORT`: 로컬 전용.
