// הממשק: שולח לשרת ומציג את מה שהשרת החזיר. הכללים עצמם נמצאים בשרת.
const $ = (id) => document.getElementById(id);
let requestId = crypto.randomUUID(); // מזהה הבקשה: נשאר אותו דבר עד שההזמנה נשמרה

async function call(method, url, body) {
  const res = await fetch(url, { method, body: body && JSON.stringify(body) });
  return { ok: res.ok, status: res.status, ...(await res.json()) };
}

function say(text, isError) {
  $("status").textContent = text;
  $("status").className = isError ? "error" : "";
}

async function showOrders() {
  const { orders = [] } = await call("GET", "/api/orders");
  $("orders").replaceChildren(
    ...orders.map((o) => {
      const li = document.createElement("li");
      li.textContent = `הזמנה ${o.id}: ${o.quantity} ${o.product}, ${o.pickup_time ?? "שעה חסרה"}`;
      return li;
    })
  );
}

async function login() {
  await call("POST", "/api/login", { user: $("user").value });
  requestId = crypto.randomUUID();
  say("");
  await showOrders();
}

$("user").addEventListener("change", login);
$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("save").disabled = true;
  try {
    const result = await call("POST", "/api/orders", {
      request_id: requestId,
      product: $("product").value,
      quantity: Number($("quantity").value),
      pickup_time: $("time").value || null,
    });
    if (!result.ok) return say(result.errors.join("; "), true);
    say(`נשמרה הזמנה ${result.order.id}.`);
    requestId = crypto.randomUUID();
    await showOrders();
  } catch {
    say("אין תשובה מהשרת. אפשר ללחוץ שוב: אותה הזמנה לא תישמר פעמיים.", true);
  } finally {
    $("save").disabled = false;
  }
});
login().catch(() => say("אין חיבור לשרת. האם הוא רץ?", true));
