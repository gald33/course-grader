// השרת: מגיש את הממשק, זוכר מי נכנס, ומעביר כל בקשה דרך הכללים ב-src/orders.js.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { openDb } = require("./src/db");
const { saveOrder, listOrders, readOrder } = require("./src/orders");

const FILES = { "/": ["index.html", "text/html; charset=utf-8"], "/app.js": ["app.js", "text/javascript; charset=utf-8"] };
// שני משתמשי בדיקה בדויים, בלי סיסמה. זו לא כניסה אמיתית – לא מפרסמים אותה.
const TEST_USERS = ["dana", "michal"];

function createServer(db) {
  const sessions = new Map(); // מזהה כניסה אקראי -> שם המשתמש

  function handle(req, url, input) {
    if (req.method === "POST" && url === "/api/login") {
      if (!TEST_USERS.includes(input.user)) return { status: 400, body: { errors: ["משתמש לא מוכר"] } };
      const token = crypto.randomUUID();
      sessions.set(token, input.user);
      return { status: 200, body: { user: input.user }, cookie: `session=${token}; HttpOnly; SameSite=Strict; Path=/` };
    }
    const token = /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie || "");
    const user = token && sessions.get(token[1]);
    if (!user) return { status: 401, body: { errors: ["צריך להיכנס קודם"] } };
    if (req.method === "GET" && url === "/api/orders") return listOrders(db, user);
    if (req.method === "POST" && url === "/api/orders") return saveOrder(db, user, input);
    const one = /^\/api\/orders\/(\d{1,15})$/.exec(url);
    if (req.method === "GET" && one) return readOrder(db, user, Number(one[1]));
    return { status: 404, body: { errors: ["לא נמצא"] } };
  }

  return http.createServer((req, res) => {
    if (req.method === "GET" && FILES[req.url]) {
      const [name, type] = FILES[req.url];
      res.writeHead(200, { "Content-Type": type });
      return fs.createReadStream(path.join(__dirname, "public", name)).pipe(res);
    }
    let text = "";
    req.on("data", (chunk) => {
      text += chunk;
      if (text.length > 10000) req.destroy();
    });
    req.on("end", () => {
      let result;
      try {
        const input = text ? JSON.parse(text) : {};
        result = handle(req, req.url, input === null ? {} : input);
      } catch (err) {
        const bad = err instanceof SyntaxError;
        if (!bad) console.error(err);
        result = { status: bad ? 400 : 500, body: { errors: [bad ? "בקשה לא תקינה" : "תקלה בשרת, ההזמנה לא נשמרה"] } };
      }
      const headers = { "Content-Type": "application/json; charset=utf-8" };
      if (result.cookie) headers["Set-Cookie"] = result.cookie;
      res.writeHead(result.status, headers);
      res.end(JSON.stringify(result.body));
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const file = path.join(__dirname, "data", "orders.db");
  createServer(openDb(file)).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}  data: ${file}`));
}

module.exports = { createServer };
