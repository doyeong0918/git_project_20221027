// Vercel 서버리스 함수: /week14/api/* → 한국관광공사 API 프록시 (week14/server.js 의 handleRequest 를 그대로 사용)
// 인증키는 Vercel 프로젝트의 Environment Variables 에 TOUR_API_KEY 로 넣는다.
// vercel.json 의 rewrite 가 /week14/api/<경로> 를 /api/week14?__path=<경로> 로 넘겨준다.
const { handleRequest } = require("../week14/server.js");

module.exports = function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  const path = url.searchParams.get("__path") || "";
  url.searchParams.delete("__path");
  req.url = "/api/" + path + url.search;
  return handleRequest(req, res);
};
