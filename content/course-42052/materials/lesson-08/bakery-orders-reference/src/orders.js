// כללי ההזמנה, בצד השרת: מה תקין, מה נשמר, ומי רשאי לקרוא.
const MENU = ["לחמניות", "עוגיות"];
const MAX_QUANTITY = 100;

// מחזיר רשימת בעיות. רשימה ריקה = הקלט תקין.
function validateOrder(input) {
  const errors = [];
  if (typeof input !== "object" || input === null || Array.isArray(input)) return ["הבקשה אינה הזמנה"];
  if (!MENU.includes(input.product)) errors.push("המוצר לא בתפריט");
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > MAX_QUANTITY) {
    errors.push(`הכמות צריכה להיות מספר שלם בין 1 ל-${MAX_QUANTITY}`);
  }
  if (input.pickup_time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(input.pickup_time))) {
    errors.push("שעת האיסוף צריכה להיות בצורה 09:00, או ריקה");
  }
  if (typeof input.request_id !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(input.request_id)) {
    errors.push("חסר מזהה בקשה");
  }
  return errors;
}

// owner מגיע מהכניסה שהשרת זוכר, אף פעם לא מתוך הבקשה.
function saveOrder(db, owner, input) {
  const errors = validateOrder(input);
  if (errors.length) return { status: 400, body: { errors } };
  const added = db
    .prepare(
      `INSERT INTO orders (owner, request_id, product, quantity, pickup_time) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (owner, request_id) DO NOTHING`
    )
    .run(owner, input.request_id, input.product, input.quantity, input.pickup_time);
  const order = db.prepare("SELECT * FROM orders WHERE owner = ? AND request_id = ?").get(owner, input.request_id);
  // 201 = נוצרה הזמנה; 200 = הבקשה כבר טופלה, וזו אותה הזמנה.
  return { status: added.changes ? 201 : 200, body: { order } };
}

function listOrders(db, owner) {
  return { status: 200, body: { orders: db.prepare("SELECT * FROM orders WHERE owner = ? ORDER BY id").all(owner) } };
}

function readOrder(db, owner, id) {
  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
  // הזמנה של מישהו אחר והזמנה שלא קיימת מקבלות אותה תשובה, בלי שום פרט.
  if (!order || order.owner !== owner) return { status: 403, body: { errors: ["אין לכם גישה להזמנה הזאת"] } };
  return { status: 200, body: { order } };
}

module.exports = { MENU, validateOrder, saveOrder, listOrders, readOrder };
