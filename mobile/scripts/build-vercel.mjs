// Vercel 배포용 묶음(dist/) 만들기 — `npm run build` (Vercel 이 배포할 때 자동으로 실행)
//
//   dist/                 ← heolnanum (메인, 주소 맨 앞 /)
//   dist/week11/11th/     ← 11주차 날씨
//   dist/week11/11th_2/   ← 11주차 영화
//   dist/week12/          ← 12주차 경기버스 (Tailwind CSS 를 여기서 새로 빌드)
//   dist/week14/          ← 14주차 여행지
//
// API 키가 필요한 12·14주차의 /api 는 정적 파일이 아니라 api/week12.mjs, api/week14.js 함수가 처리한다.
// .env 같은 비밀 파일은 dist 로 복사하지 않는다 (public 폴더만 복사).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");

const SITES = [
  { from: "heolnanum", to: "", skip: ["supabase"] },
  { from: "week11/11th", to: "week11/11th" },
  { from: "week11/11th_2", to: "week11/11th_2" },
  { from: "week12/public", to: "week12" },
  { from: "week14/public", to: "week14" },
];

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

for (const site of SITES) {
  const src = join(ROOT, site.from);
  const skip = (site.skip || []).map((name) => join(src, name));
  cpSync(src, join(DIST, site.to), {
    recursive: true,
    filter: (path) => !skip.some((s) => path === s || path.startsWith(s + "\\") || path.startsWith(s + "/")) &&
      !/(^|[\\/])\.env/.test(path),
  });
  console.log(`  ✔ ${site.from} → dist/${site.to}`);
}

// 12주차 styles.css 는 Git 에 올리지 않는 빌드 결과라서 여기서 Tailwind 로 만든다.
function tailwindCli() {
  for (const base of [ROOT, join(ROOT, "week12")]) {
    try {
      const req = createRequire(join(base, "package.json"));
      const pkgPath = req.resolve("@tailwindcss/cli/package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      const bin = typeof pkg.bin === "string" ? pkg.bin : Object.values(pkg.bin)[0];
      return join(dirname(pkgPath), bin);
    } catch {
      /* 다음 위치에서 찾기 */
    }
  }
  throw new Error("@tailwindcss/cli 를 찾지 못했어요. mobile 폴더에서 npm install 을 먼저 실행하세요.");
}

const input = join(ROOT, "week12", "src", "input.css");
if (existsSync(input)) {
  execFileSync(process.execPath, [tailwindCli(), "-i", input, "-o", join(DIST, "week12", "styles.css"), "--minify"], {
    cwd: join(ROOT, "week12"),
    stdio: "inherit",
  });
  console.log("  ✔ week12 Tailwind CSS 빌드");
}

console.log("dist/ 완성");
