// בדיקה אוטומטית: מפעילה את השרת על קובץ נתונים זמני ושולחת אליו בקשות ישירות,
// בלי הממשק. מריצים: node check.js
const fs = require("fs");
const os = require("os");
const path = require("path");
const { openDb } = require("./src/db");
const { createServer } = require("./server");

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "bakery-"));
const file = path.join(folder, "orders.db");
let passed = 0;
let total = 0;
function check(name, ok) {
  total += 1;
  if (ok) passed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
}

async function start() {
  const db = openDb(file);
  const server = createServer(db);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, cookie) => {
    const res = await fetch(base + url, { method, body: body && JSON.stringify(body), headers: cookie ? { cookie } : {} });
    return { status: res.status, body: await res.json(), cookie: (res.headers.get("set-cookie") || "").split(";")[0] };
  };
  const login = async (user) => (await call("POST", "/api/login", { user })).cookie;
  const stop = async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  };
  return { call, login, stop };
}

const order = (request_id, extra) => ({ request_id, product: "לחמניות", quantity: 4, pickup_time: "09:00", ...extra });

async function main() {
  let app = await start();
  let dana = await app.login("dana");
  const saved = await app.call("POST", "/api/orders", order("request-0001"), dana);
  await app.stop();
  app = await start(); // כמו כיבוי והדלקה של השרת: אותו קובץ נתונים
  dana = await app.login("dana");
  const michal = await app.login("michal");
  const id = saved.body.order && saved.body.order.id;
  const again = await app.call("GET", `/api/orders/${id}`, null, dana);
  check("persist: the order is still there after the server restarts", saved.status === 201 && again.body.order?.quantity === 4);

  const count = async () => (await app.call("GET", "/api/orders", null, dana)).body.orders.length;
  const rejected = async (extra) => {
    const res = await app.call("POST", "/api/orders", order("request-0002", extra), dana);
    return res.status === 400 && res.body.errors.length === 1 && (await count()) === 1;
  };
  check("validate: quantity -2 is rejected and nothing is saved", await rejected({ quantity: -2 }));
  check("validate: quantity 1.5 is rejected and nothing is saved", await rejected({ quantity: 1.5 }));
  check("validate: a product that is not on the menu is rejected", await rejected({ product: "פיצה" }));
  const noTime = await app.call("POST", "/api/orders", order("request-0003", { pickup_time: null }), dana);
  check("validate: a missing pickup time is saved as null", noTime.status === 201 && noTime.body.order.pickup_time === null);

  const before = await count();
  const repeat = await app.call("POST", "/api/orders", order("request-0001"), dana);
  check("duplicate: the same request again returns the same order", repeat.status === 200 && repeat.body.order.id === id && (await count()) === before);

  const nobody = await app.call("GET", `/api/orders/${id}`);
  check("access: without logging in there is no answer (401)", nobody.status === 401 && !nobody.body.order);
  const other = await app.call("GET", `/api/orders/${id}`, null, michal);
  check("access: Michal cannot open Dana's order (403, no details)", other.status === 403 && !JSON.stringify(other.body).includes("לחמניות"));
  const list = await app.call("GET", "/api/orders", null, michal);
  check("access: Michal's list does not include Dana's orders", list.status === 200 && list.body.orders.length === 0);
  const forged = await app.call("POST", "/api/orders", order("request-0004", { owner: "dana" }), michal);
  check("access: an owner written in the request is ignored", forged.status === 201 && forged.body.order.owner === "michal");

  await app.stop();
  console.log(`${passed} of ${total} checks passed`);
  process.exitCode = passed === total ? 0 : 1;
}

main().finally(() => fs.rmSync(folder, { recursive: true, force: true }));
