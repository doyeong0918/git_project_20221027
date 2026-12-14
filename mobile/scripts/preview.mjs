// 로컬에서 Vercel 배포 모습 그대로 미리 보기 — `npm run preview` → http://localhost:3000
// dist/ 를 정적으로 보여 주고, /week12/api/* · /week14/api/* 는 Vercel 과 같은 방식으로 api/ 함수에 넘긴다.
// (로컬에서는 각 주차 폴더의 .env 에 있는 인증키를 쓴다)
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const PORT = Number(process.env.PORT) || 3000;
const require = createRequire(import.meta.url);

const FUNCTIONS = {
  week12: (await import("../api/week12.mjs")).default,
  week14: require("../api/week14.js"),
};
const REDIRECTS = new Set(["/week11/11th", "/week11/11th_2", "/week12", "/week14"]);
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json; charset=utf-8", ".ico": "image/x-icon",
};

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const api = url.pathname.match(/^\/(week12|week14)\/api\/(.*)$/);
  if (api) {
    url.searchParams.set("__path", api[2]);
    req.url = `/api/${api[1]}${url.search}`;
    return FUNCTIONS[api[1]](req, res);
  }
  if (REDIRECTS.has(url.pathname)) {
    res.writeHead(307, { Location: url.pathname + "/" + url.search }).end();
    return;
  }
  let file = normalize(join(DIST, decodeURIComponent(url.pathname)));
  if (file !== DIST && !file.startsWith(DIST + sep)) return res.writeHead(403).end();
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
  }
}).listen(PORT, () => console.log(`Vercel 미리 보기 → http://localhost:${PORT}`));
