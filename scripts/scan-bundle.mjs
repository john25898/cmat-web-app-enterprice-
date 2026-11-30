import fs from "node:fs";
import path from "node:path";

const dir = path.join(process.cwd(), ".next", "static");
const bcryptRe = /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/;
const passwords = [
  "Chak!FN9ance7",
  "Chak!PAFJRE25",
  "Chak!HTAC5MKS",
  "Chak!s9cqYa3u",
];
const needles = ["passwordHash", ...passwords];

let files = [];
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith(".js")) files.push(p);
  }
}
walk(dir);

let bcryptHits = 0;
let needleHits = 0;
for (const f of files) {
  const text = fs.readFileSync(f, "utf8");
  const m = text.match(bcryptRe);
  if (m) {
    bcryptHits++;
    console.log(
      "BCRYPT HASH IN",
      path.relative(dir, f),
      "->",
      m[0].slice(0, 20) + "...",
    );
    const idx = text.indexOf(m[0]);
    console.log(
      "   context:",
      JSON.stringify(text.slice(Math.max(0, idx - 90), idx + 70)),
    );
  }
  for (const n of needles) {
    if (text.includes(n)) {
      needleHits++;
      console.log("NEEDLE", n, "IN", path.relative(dir, f));
    }
  }
}
console.log("---");
console.log("js files scanned:", files.length);
console.log("files with a real bcrypt hash:", bcryptHits);
console.log("files with secrets:", needleHits);
