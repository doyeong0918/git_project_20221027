// Vercel 서버리스 함수: /week12/api/* → 경기버스 API 프록시 (week12/server.js 의 handleApi 를 그대로 사용)
// 인증키는 Vercel 프로젝트의 Environment Variables 에 넣는다 (BUS_ARRIVAL_API_KEY 등 4개)
// vercel.json 의 rewrite 가 /week12/api/<경로> 를 /api/week12?__path=<경로> 로 넘겨준다.
import { handleApi } from "../week12/server.js";

export default function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  const path = url.searchParams.get("__path") || "";
  url.searchParams.delete("__path");
  req.url = "/api/" + path + url.search;
  return handleApi(req, res);
}
