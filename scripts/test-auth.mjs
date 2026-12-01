/**
 * End-to-end auth checks against a running server.
 * Usage: node scripts/test-auth.mjs http://localhost:3101
 */

const base = process.argv[2] || "http://localhost:3101";

let pass = 0;
let fail = 0;

function check(label, ok, detail = "") {
  if (ok) {
    pass++;
    console.log(`  PASS  ${label}`);
  } else {
    fail++;
    console.log(`  FAIL  ${label}${detail ? " :: " + detail : ""}`);
  }
}

function cookieFrom(res) {
  const raw = res.headers.getSetCookie?.() ?? [];
  const line = raw.find((c) => c.startsWith("chak_session="));
  if (!line) return null;
  const value = line.split(";")[0].slice("chak_session=".length);
  return { value, raw: line };
}

async function main() {
  console.log(`Testing ${base}\n`);

  // 1. Unauthenticated me
  console.log("[1] GET /api/auth/me without cookie");
  {
    const res = await fetch(`${base}/api/auth/me`, { cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    check("status 200", res.status === 200, String(res.status));
    check("user is null", body.user === null, JSON.stringify(body));
  }

  // 2. Protected endpoint without cookie
  console.log("\n[2] GET /api/seed-timesheet without cookie");
  {
    const res = await fetch(`${base}/api/seed-timesheet`, {
      cache: "no-store",
      redirect: "manual",
    });
    check("status 401", res.status === 401, String(res.status));
  }

  // 3. Wrong password
  console.log("\n[3] POST /api/auth/login (wrong password)");
  {
    const res = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "hr@chak.org",
        password: "definitely-wrong",
      }),
    });
    const body = await res.json().catch(() => ({}));
    check("status 401", res.status === 401, String(res.status));
    check("no cookie set", cookieFrom(res) === null, "cookie was set");
    check(
      "error message",
      typeof body.error === "string" &&
        body.error.includes("Invalid username or password"),
      JSON.stringify(body),
    );
  }

  // 4. Unknown email
  console.log("\n[4] POST /api/auth/login (unknown email)");
  {
    const res = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "nobody@nowhere.test", password: "x" }),
    });
    check("status 401", res.status === 401, String(res.status));
  }

  // 5. Correct password
  console.log("\n[5] POST /api/auth/login (program_hr, correct password)");
  let sessionCookie = null;
  {
    const res = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "hr@chak.org", password: "Chak!PAFJRE25" }),
    });
    const body = await res.json().catch(() => ({}));
    check("status 200", res.status === 200, String(res.status));
    check(
      "role is program_hr",
      body.user?.role === "program_hr",
      JSON.stringify(body.user),
    );
    check("name present", !!body.user?.name, JSON.stringify(body.user));

    const cookie = cookieFrom(res);
    check("chak_session cookie set", !!cookie, "missing set-cookie");
    if (cookie) {
      sessionCookie = cookie.value;
      check("cookie is HttpOnly", /HttpOnly/i.test(cookie.raw), cookie.raw);
      check(
        "cookie is SameSite=Lax",
        /SameSite=lax/i.test(cookie.raw),
        cookie.raw,
      );
      check("cookie has Max-Age", /Max-Age=\d+/i.test(cookie.raw), cookie.raw);
    }
    check(
      "password hash never returned",
      !JSON.stringify(body).includes("$2b$"),
      JSON.stringify(body),
    );
    check(
      "password never returned",
      !JSON.stringify(body).includes("Chak!PAFJRE25"),
      "leak",
    );
  }

  // 6. me with cookie
  console.log("\n[6] GET /api/auth/me with cookie");
  {
    const res = await fetch(`${base}/api/auth/me`, {
      cache: "no-store",
      headers: { cookie: `chak_session=${sessionCookie}` },
    });
    const body = await res.json().catch(() => ({}));
    check("status 200", res.status === 200, String(res.status));
    check(
      "user restored",
      body.user?.email === "hr@chak.org",
      JSON.stringify(body),
    );
    check(
      "role restored",
      body.user?.role === "program_hr",
      JSON.stringify(body),
    );
  }

  // 7. Protected endpoint with cookie
  console.log("\n[7] GET /api/seed-timesheet with cookie");
  {
    const res = await fetch(`${base}/api/seed-timesheet`, {
      cache: "no-store",
      headers: { cookie: `chak_session=${sessionCookie}` },
      redirect: "manual",
    });
    check("not 401", res.status !== 401, String(res.status));
  }

  // 8. Forged / tampered cookie
  console.log("\n[8] GET /api/auth/me with tampered cookie");
  {
    const tampered = sessionCookie.slice(0, -3) + "AAA";
    const res = await fetch(`${base}/api/auth/me`, {
      cache: "no-store",
      headers: { cookie: `chak_session=${tampered}` },
    });
    const body = await res.json().catch(() => ({}));
    check("user is null", body.user === null, JSON.stringify(body));
  }

  // 9. Fabricated payload signed with wrong secret
  console.log("\n[9] GET /api/auth/me with unsigned JWT");
  {
    const header = Buffer.from(
      JSON.stringify({ alg: "HS256", typ: "JWT" }),
    ).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({
        sub: "hacker@evil.test",
        role: "program_hr",
        name: "Hacker",
        iss: "chak-timesheet-portal",
        aud: "chak-timesheet-portal",
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString("base64url");
    const res = await fetch(`${base}/api/auth/me`, {
      cache: "no-store",
      headers: { cookie: `chak_session=${header}.${payload}.forgedsignature` },
    });
    const body = await res.json().catch(() => ({}));
    check("user is null", body.user === null, JSON.stringify(body));
  }

  // 10. A staff account, to prove role derivation
  console.log("\n[10] POST /api/auth/login (staff account)");
  {
    const res = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "incharge.akachiu.health.centre@chak.org",
        password: "Chak!s9cqYa3u",
      }),
    });
    const body = await res.json().catch(() => ({}));
    check(
      "status 200",
      res.status === 200,
      `${res.status} ${JSON.stringify(body)}`,
    );
    check(
      "role is a valid role",
      [
        "staff",
        "facility_incharge",
        "county_rep",
        "program_hr",
        "finance",
      ].includes(body.user?.role),
      JSON.stringify(body.user?.role),
    );
  }

  // 11. Logout clears cookie
  console.log("\n[11] POST /api/auth/logout");
  {
    const res = await fetch(`${base}/api/auth/logout`, {
      method: "POST",
      headers: { cookie: `chak_session=${sessionCookie}` },
    });
    const raw = (res.headers.getSetCookie?.() ?? []).find((c) =>
      c.startsWith("chak_session="),
    );
    check("status 200", res.status === 200, String(res.status));
    check("cookie cleared", !!raw && /Max-Age=0/i.test(raw), String(raw));
  }

  console.log(`\n===== ${pass} passed, ${fail} failed =====`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("Test harness error:", err);
  process.exit(2);
});
