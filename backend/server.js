
/*
  Simple Node/Express backend scaffold for Wingo Predictor
  - Payment endpoints are placeholders designed for Razorpay integration.
  - Keys are generated per-plan and stored in a simple JSON file (db.json).
  - Admin panel is protected by a static password: DOPAMIN (as requested).
  NOTE: Replace RAZOR_KEY_ID and RAZOR_KEY_SECRET in your environment for real payments.
*/
const express = require('express');
const bodyParser = require('body-parser');
const fs = require('fs');
const crypto = require('crypto');
const cors = require('cors');
const shortid = require('shortid');

const DB_FILE = './db.json';
if(!fs.existsSync(DB_FILE)){
  fs.writeFileSync(DB_FILE, JSON.stringify({
    plans: {
      initiate: { price: 600, durationDays: 5, maxDevices:1 },
      quantum: { price: 2300, durationDays: 30, maxDevices:1 },
      transcend: { price: 5700, durationDays: 0, maxDevices:0 } // 0 = unlimited
    },
    orders: [],
    keys: [],
    admin: { password: 'DOPAMIN' },
    payments: []
  }, null, 2));
}

function readDB(){ return JSON.parse(fs.readFileSync(DB_FILE)); }
function writeDB(js){ fs.writeFileSync(DB_FILE, JSON.stringify(js, null, 2)); }

const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static('../frontend'));

function generateKey(plan){
  if(plan === 'transcend') return 'HACK.X';
  // random 12 char key
  return shortid.generate() + '-' + Math.random().toString(36).slice(2,8);
}

// Create an order (frontend will call this before opening checkout)
app.post('/api/create-order', (req, res) => {
  const { plan } = req.body;
  const db = readDB();
  const planInfo = db.plans[plan];
  if(!planInfo) return res.status(400).json({ error: 'Invalid plan' });
  const order = {
    id: 'ord_' + Date.now(),
    amount: planInfo.price,
    plan,
    status: 'created'
  };
  db.orders.push(order);
  writeDB(db);
  return res.json({ order });
});

/*
  verify-payment
  For real Razorpay integration you should verify the signature server-side.
  Here we accept the posted data and, for simplicity, generate & return the key.
  The frontend should also call this endpoint after payment success.
*/
app.post('/api/verify-payment', (req, res) => {
  const { orderId, paymentId, signature } = req.body;
  const db = readDB();
  const order = db.orders.find(o => o.id === orderId);
  if(!order) return res.status(400).json({ error: 'Order not found' });

  // In production verify signature using RAZOR_SECRET:
  // expected = hmac_sha256(orderId + "|" + paymentId, RAZOR_SECRET)
  // if(expected !== signature) -> fail

  // For this scaffold, we'll accept and mark paid
  order.status = 'paid';
  order.paymentId = paymentId || ('pay_' + Date.now());
  db.payments.push({ orderId: order.id, plan: order.plan, amount: order.amount, ts: Date.now() });

  // generate key
  const key = generateKey(order.plan);
  let expiresAt = null;
  const planInfo = db.plans[order.plan];
  if(planInfo.durationDays && planInfo.durationDays > 0){
    expiresAt = Date.now() + planInfo.durationDays*24*60*60*1000;
  }
  db.keys.push({
    key,
    plan: order.plan,
    createdAt: Date.now(),
    expiresAt,
    devicesAllowed: planInfo.maxDevices
  });

  writeDB(db);
  return res.json({ success: true, key, expiresAt });
});

// Endpoint used by predictor to validate a key
app.post('/api/validate-key', (req,res) => {
  const { key } = req.body;
  const db = readDB();
  const found = db.keys.find(k => k.key === key);
  if(!found) return res.json({ valid:false, reason:'not_found' });
  if(found.expiresAt && Date.now() > found.expiresAt) return res.json({ valid:false, reason:'expired' });
  return res.json({ valid:true, plan: found.plan, expiresAt: found.expiresAt });
});

// Admin login check
app.post('/api/admin/login', (req,res) => {
  const { password } = req.body;
  const db = readDB();
  if(password === db.admin.password) return res.json({ success:true });
  return res.json({ success:false });
});

// Admin: list orders/keys and update prices
app.get('/api/admin/data', (req,res) => {
  // small protection via query param ?pw=... (not secure; change to sessions in prod)
  const pw = req.query.pw;
  const db = readDB();
  if(pw !== db.admin.password) return res.status(403).json({error:'forbidden'});
  return res.json({ orders: db.orders, keys: db.keys, plans: db.plans, payments: db.payments });
});

app.post('/api/admin/update-plan', (req,res) => {
  const { pw, plan, price, durationDays, maxDevices } = req.body;
  const db = readDB();
  if(pw !== db.admin.password) return res.status(403).json({error:'forbidden'});
  if(!db.plans[plan]) return res.status(400).json({error:'invalid plan'});
  if(price !== undefined) db.plans[plan].price = price;
  if(durationDays !== undefined) db.plans[plan].durationDays = durationDays;
  if(maxDevices !== undefined) db.plans[plan].maxDevices = maxDevices;
  writeDB(db);
  return res.json({ success:true, plans: db.plans });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, ()=> console.log('Server listening on', PORT));
