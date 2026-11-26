const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const { createApp } = require("../app");
const { Pessoa, Par } = require("../models");
const apiRoutes = require("../api");

const ORIGIN = "http://localhost:8080";
const PASSWORD = "test-admin-password-not-real";

async function withServer(run, overrides = {}, routeOverride) {
  const routes = express.Router();
  let writes = 0;
  routes.get("/", (_req, res) => res.json([{ id: 1, hash: "private-test-hash" }]));
  routes.get("/restricao", (_req, res) => res.json([]));
  routes.get("/sorteia", (_req, res) => { writes++; res.json({ ok: true }); });
  routes.post("/sorteia", (_req, res) => { writes++; res.json({ ok: true }); });
  routes.post("/restricao", (_req, res) => { writes++; res.sendStatus(201); });
  routes.post("/", (_req, res) => { writes++; res.sendStatus(201); });
  routes.put("/", (_req, res) => { writes++; res.sendStatus(200); });
  routes.put("/:id", (_req, res) => { writes++; res.sendStatus(200); });
  routes.delete("/:id", (_req, res) => { writes++; res.sendStatus(204); });
  routes.get("/u/:hash", (req, res) => res.json({ result: req.params.hash }));

  const settings = {
    ADMIN_PASSWORD: PASSWORD,
    SESSION_SECRET: "random-test-session-secret-not-for-production-0123456789",
    FRONTEND_ORIGIN: ORIGIN,
    AUTH_COOKIE_SECURE: "false",
    ...overrides,
  };
  const app = createApp({ routes: routeOverride || routes, settings });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const url = `http://127.0.0.1:${server.address().port}`;
    await run({ url, writes: () => writes });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("HTTP: anonymous admin endpoints deny access before any route is executed; result remains public", async () => {
  await withServer(async ({ url, writes }) => {
    const loginPage = await fetch(url + "/admin/login.html");
    assert.equal(loginPage.status, 200);
    assert.match(await loginPage.text(), /adminLoginForm/);
    for (const path of ["/admin", "/admin/"]) {
      const entry = await fetch(url + path, { redirect: "manual" });
      assert.equal(entry.status, 302);
      assert.equal(entry.headers.get("location"), "/admin/login.html");
    }
    const script = await fetch(url + "/admin/js/auth-client.js");
    assert.equal(script.status, 200);
    assert.match(await script.text(), /fetchAdminSession/);
    const adminPage = await fetch(url + "/admin/index.html");
    assert.equal(adminPage.status, 200);
    assert.match(await adminPage.text(), /btnSortear/);
    for (const [method, path] of [
      ["GET", "/"], ["GET", "/?id=1"], ["GET", "/restricao"],
      ["GET", "/sorteia"], ["POST", "/sorteia"], ["POST", "/"], ["PUT", "/"],
      ["PUT", "/1"], ["DELETE", "/1"], ["POST", "/restricao"],
      ["GET", "/auth/session"], ["POST", "/auth/logout"],
    ]) {
      const response = await fetch(url + path, { method });
      assert.equal(response.status, 401, `${method} ${path}`);
      assert.doesNotMatch(await response.text(), /private-test-hash/);
    }
    assert.equal(writes(), 0);
    const result = await fetch(url + "/u/individual-link");
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { result: "individual-link" });
  });
});

test("HTTP: the admin receives a short URL that opens the result directly", async () => {
  const person = { id: 7, nome_completo: "Pessoa fictícia", hash: "ab".repeat(32) };
  const originalFindAll = Pessoa.findAll;
  const originalFindByPk = Pessoa.findByPk;
  const originalFindPair = Par.findOne;
  Pessoa.findAll = async () => [{ ...person, toJSON: () => ({ ...person }) }];
  Pessoa.findByPk = async (id) => id === person.id ? person : null;
  Par.findOne = async () => null;
  const shortOrigin = "https://ao.example";

  try {
    await withServer(async ({ url }) => {
      const login = await fetch(url + "/auth/login", {
        method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ password: PASSWORD }),
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.get("set-cookie").split(";")[0];
      const listing = await fetch(url + "/", { headers: { Cookie: cookie } });
      const [{ shortResultUrl }] = await listing.json();
      const link = new URL(shortResultUrl);
      assert.equal(link.origin, shortOrigin);
      assert.match(link.pathname, /^\/r\/[A-Za-z0-9_-]{22}$/);

      const resultUrl = url + link.pathname;
      const result = await fetch(resultUrl, { redirect: "manual" });
      assert.equal(result.status, 200);
      assert.equal(result.headers.get("location"), null);
      assert.equal(result.headers.get("cache-control"), "no-store");
      assert.match(await result.text(), /Pessoa fictícia/);
      assert.equal((await fetch(resultUrl, { method: "POST" })).status, 401);

      person.hash = "cd".repeat(32);
      assert.equal((await fetch(resultUrl)).status, 404);
    }, { RESULT_LINK_ORIGIN: shortOrigin }, apiRoutes);
  } finally {
    Pessoa.findAll = originalFindAll;
    Pessoa.findByPk = originalFindByPk;
    Par.findOne = originalFindPair;
  }
});

test("HTTP: login, session, CSRF, allowed and foreign origins, logout", async () => {
  await withServer(async ({ url, writes }) => {
    const wrong = await fetch(url + "/auth/login", {
      method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong" }),
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers.get("set-cookie"), null);

    const foreign = await fetch(url + "/auth/login", {
      method: "POST", headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
      body: JSON.stringify({ password: PASSWORD }),
    });
    assert.equal(foreign.status, 403);

    const login = await fetch(url + "/auth/login", {
      method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ password: PASSWORD }),
    });
    assert.equal(login.status, 200);
    assert.equal(login.headers.get("access-control-allow-origin"), ORIGIN);
    assert.equal(login.headers.get("access-control-allow-credentials"), "true");
    const cookie = login.headers.get("set-cookie").split(";")[0];
    assert.match(login.headers.get("set-cookie"), /HttpOnly/);
    const { csrfToken } = await login.json();

    const session = await fetch(url + "/auth/session", { headers: { Cookie: cookie } });
    assert.equal(session.status, 200);
    assert.deepEqual(await session.json(), { csrfToken });
    const listing = await fetch(url + "/", { headers: { Cookie: cookie } });
    assert.equal(listing.status, 200);
    assert.equal((await listing.json())[0].hash, "private-test-hash");

    for (const headers of [
      { Cookie: cookie, Origin: ORIGIN },
      { Cookie: cookie, Origin: "https://attacker.example", "X-CSRF-Token": csrfToken },
      { Cookie: cookie, Origin: ORIGIN, "X-CSRF-Token": "incorrect" },
    ]) {
      const denied = await fetch(url + "/", { method: "PUT", headers });
      assert.equal(denied.status, 403);
    }
    assert.equal(writes(), 0);

    for (const path of ["/sorteia", "/sorteia/"]) {
      const drawDenied = await fetch(url + path, { headers: { Cookie: cookie, Origin: ORIGIN } });
      assert.equal(drawDenied.status, 403, path);
    }
    const missingOrigin = await fetch(url + "/sorteia", {
      headers: { Cookie: cookie, "X-CSRF-Token": csrfToken },
    });
    assert.equal(missingOrigin.status, 403);
    const missingCsrf = await fetch(url + "/sorteia", {
      method: "POST", headers: { Cookie: cookie, Origin: ORIGIN },
    });
    assert.equal(missingCsrf.status, 403);
    assert.equal(writes(), 0);

    const allowedHeaders = { Cookie: cookie, Origin: ORIGIN, "X-CSRF-Token": csrfToken };
    const saved = await fetch(url + "/", { method: "POST", headers: allowedHeaders });
    assert.equal(saved.status, 201);
    assert.equal(writes(), 1);
    const drawAllowed = await fetch(url + "/sorteia", { method: "POST", headers: allowedHeaders });
    assert.equal(drawAllowed.status, 200);
    assert.equal(writes(), 2);

    const preflight = await fetch(url + "/", {
      method: "OPTIONS", headers: { Origin: ORIGIN, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-csrf-token" },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), ORIGIN);

    const logout = await fetch(url + "/auth/logout", { method: "POST", headers: allowedHeaders });
    assert.equal(logout.status, 204);
    assert.match(logout.headers.get("set-cookie"), /Max-Age=0/);
  });
});

test("HTTP: localhost backend admin UI accepts its own origin without a new local env variable", async () => {
  await withServer(async ({ url }) => {
    const login = await fetch(url + "/auth/login", {
      method: "POST", headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
      body: JSON.stringify({ password: PASSWORD }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const session = await fetch(url + "/auth/session", { headers: { Cookie: cookie } });
    assert.equal(session.status, 200);
  });
});

test("HTTP: Render-style HTTPS frontend receives cross-site Secure cookie", async () => {
  const frontend = "https://amigo-oculto-frong.onrender.com";
  await withServer(async ({ url }) => {
    for (const origin of [frontend, "https://amigo-oculto-back.onrender.com"]) {
      const response = await fetch(url + "/auth/login", {
        method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ password: PASSWORD }),
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("access-control-allow-origin"), frontend);
      assert.match(response.headers.get("set-cookie"), /SameSite=None/);
      assert.match(response.headers.get("set-cookie"), /Secure/);
      const cookie = response.headers.get("set-cookie").split(";")[0];
      const session = await fetch(url + "/auth/session", { headers: { Cookie: cookie } });
      assert.equal(session.status, 200);
      const { csrfToken } = await session.json();
      const logout = await fetch(url + "/auth/logout", {
        method: "POST", headers: { Cookie: cookie, Origin: origin, "X-CSRF-Token": csrfToken },
      });
      assert.equal(logout.status, 204);
    }
  }, { FRONTEND_ORIGIN: frontend, ADMIN_ORIGIN: undefined, AUTH_COOKIE_SECURE: "true" });
});
