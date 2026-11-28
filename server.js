const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const path = require("path");

const app = express();
const db = new Database("computer-center.db");
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'cashier', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT UNIQUE, name TEXT NOT NULL,
 category TEXT DEFAULT 'General', cost REAL NOT NULL DEFAULT 0, price REAL NOT NULL DEFAULT 0,
 stock INTEGER NOT NULL DEFAULT 0, min_stock INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS customers (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sales (
 id INTEGER PRIMARY KEY AUTOINCREMENT, receipt_no TEXT UNIQUE NOT NULL,
 customer_id INTEGER REFERENCES customers(id), subtotal REAL NOT NULL, discount REAL NOT NULL DEFAULT 0,
 total REAL NOT NULL, amount_paid REAL NOT NULL, change_due REAL NOT NULL,
 payment_method TEXT NOT NULL DEFAULT 'Cash', user_id INTEGER REFERENCES users(id),
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sale_items (
 id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER NOT NULL REFERENCES sales(id),
 product_id INTEGER NOT NULL REFERENCES products(id), product_name TEXT NOT NULL,
 qty INTEGER NOT NULL, unit_price REAL NOT NULL, unit_cost REAL NOT NULL, line_total REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS services (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, price REAL NOT NULL DEFAULT 0,
 description TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS service_jobs (
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer_name TEXT NOT NULL, service_id INTEGER REFERENCES services(id),
 service_name TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 1, total REAL NOT NULL,
 status TEXT NOT NULL DEFAULT 'Pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS expenses (
 id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT NOT NULL, description TEXT DEFAULT '',
 amount REAL NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS stock_movements (
 id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id),
 movement TEXT NOT NULL, quantity INTEGER NOT NULL, note TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS audit_logs (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT NOT NULL, details TEXT DEFAULT '',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

const adminName = process.env.ADMIN_USERNAME || "admin";
const adminPass = process.env.ADMIN_PASSWORD || "ChangeMe123!";
if (!db.prepare("SELECT id FROM users WHERE username=?").get(adminName)) {
  db.prepare("INSERT INTO users(username,password_hash,role) VALUES(?,?,?)")
    .run(adminName, bcrypt.hashSync(adminPass, 10), "admin");
}
if (db.prepare("SELECT COUNT(*) n FROM services").get().n === 0) {
  const add = db.prepare("INSERT INTO services(name,price,description) VALUES(?,?,?)");
  [["Printing",2,"Per page"],["Photocopy",2,"Per page"],["Scanning",10,"Per document"],
   ["Computer Formatting",500,"Basic formatting"],["Software Installation",150,"Per installation"],
   ["Computer Repair",300,"Starting service fee"]].forEach(x => add.run(...x));
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(session({
 secret: process.env.SESSION_SECRET || "development-secret-change-this",
 resave: false, saveUninitialized: false,
 cookie: { httpOnly: true, sameSite: "lax", secure: false, maxAge: 8 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, "public")));

const auth = (req,res,next) => req.session.user ? next() : res.status(401).json({error:"Please log in."});
const admin = (req,res,next) => req.session.user?.role === "admin" ? next() : res.status(403).json({error:"Admin access required."});
const num = v => Number.isFinite(Number(v)) ? Number(v) : 0;
const log = (req, action, details="") => db.prepare("INSERT INTO audit_logs(user_id,action,details) VALUES(?,?,?)").run(req.session.user.id,action,details);

app.post("/api/login",(req,res)=>{
 const {username,password}=req.body||{};
 const user=db.prepare("SELECT * FROM users WHERE username=?").get(String(username||""));
 if(!user || !bcrypt.compareSync(String(password||""),user.password_hash)) return res.status(401).json({error:"Invalid username or password."});
 req.session.user={id:user.id,username:user.username,role:user.role};
 res.json({user:req.session.user});
});
app.post("/api/logout",(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.post("/api/register",(req,res)=>{
 const {username,password}=req.body||{};
 const name=String(username||"").trim();
 if(!name||String(password||"").length<8) return res.status(400).json({error:"Username and password (at least 8 characters) are required."});
 try{
  const x=db.prepare("INSERT INTO users(username,password_hash,role) VALUES(?,?,?)").run(name,bcrypt.hashSync(String(password),10),"cashier");
  req.session.user={id:x.lastInsertRowid,username:name,role:"cashier"};
  res.json({user:req.session.user});
 }catch(e){res.status(400).json({error:"Username already exists."});}
});
app.get("/api/me",(req,res)=>res.json({user:req.session.user||null}));

app.get("/api/dashboard",auth,(req,res)=>{
 const today=db.prepare("SELECT COALESCE(SUM(total),0) total, COUNT(*) count FROM sales WHERE date(created_at)=date('now','localtime')").get();
 const month=db.prepare("SELECT COALESCE(SUM(total),0) total FROM sales WHERE strftime('%Y-%m',created_at)=strftime('%Y-%m','now','localtime')").get();
 const products=db.prepare("SELECT COUNT(*) count FROM products").get();
 const low=db.prepare("SELECT COUNT(*) count FROM products WHERE stock<=min_stock").get();
 const expenses=db.prepare("SELECT COALESCE(SUM(amount),0) total FROM expenses WHERE strftime('%Y-%m',created_at)=strftime('%Y-%m','now','localtime')").get();
 const cost=db.prepare("SELECT COALESCE(SUM(si.qty*si.unit_cost),0) total FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE strftime('%Y-%m',s.created_at)=strftime('%Y-%m','now','localtime')").get();
 res.json({today,month,products:products.count,lowStock:low.count,expenses:expenses.total,estimatedProfit:month.total-cost.total-expenses.total});
});

app.get("/api/products",auth,(req,res)=>res.json(db.prepare("SELECT * FROM products ORDER BY name").all()));
app.post("/api/products",auth,admin,(req,res)=>{
 const p=req.body||{};
 if(!p.name || num(p.price)<0 || num(p.cost)<0 || num(p.stock)<0) return res.status(400).json({error:"Valid product name, price, cost and stock are required."});
 try {
  const info=db.prepare("INSERT INTO products(sku,name,category,cost,price,stock,min_stock) VALUES(?,?,?,?,?,?,?)")
   .run(p.sku||null,p.name,p.category||"General",num(p.cost),num(p.price),Math.floor(num(p.stock)),Math.floor(num(p.min_stock)));
  db.prepare("INSERT INTO stock_movements(product_id,movement,quantity,note) VALUES(?,?,?,?)").run(info.lastInsertRowid,"IN",Math.floor(num(p.stock)),"Initial stock");
  log(req,"PRODUCT_CREATED",p.name); res.json({id:info.lastInsertRowid});
 } catch(e){res.status(400).json({error:e.message.includes("UNIQUE")?"SKU already exists.":e.message});}
});
app.put("/api/products/:id",auth,admin,(req,res)=>{
 const p=req.body||{};
 if(!p.name || num(p.price)<0 || num(p.cost)<0 || num(p.stock)<0) return res.status(400).json({error:"Invalid product details."});
 const old=db.prepare("SELECT * FROM products WHERE id=?").get(req.params.id);
 if(!old)return res.status(404).json({error:"Product not found."});
 try {
  db.prepare("UPDATE products SET sku=?,name=?,category=?,cost=?,price=?,stock=?,min_stock=? WHERE id=?")
   .run(p.sku||null,p.name,p.category||"General",num(p.cost),num(p.price),Math.floor(num(p.stock)),Math.floor(num(p.min_stock)),req.params.id);
  const diff=Math.floor(num(p.stock))-old.stock;
  if(diff)db.prepare("INSERT INTO stock_movements(product_id,movement,quantity,note) VALUES(?,?,?,?)").run(old.id,diff>0?"IN":"ADJUST",Math.abs(diff),"Manual stock adjustment");
  log(req,"PRODUCT_UPDATED",p.name);res.json({ok:true});
 }catch(e){res.status(400).json({error:e.message});}
});
app.delete("/api/products/:id",auth,admin,(req,res)=>{
 try {db.prepare("DELETE FROM products WHERE id=?").run(req.params.id);log(req,"PRODUCT_DELETED",req.params.id);res.json({ok:true});}
 catch(e){res.status(400).json({error:"Cannot delete a product already used in sales."});}
});

const createSale=db.transaction((req,body)=>{
 if(!Array.isArray(body.items)||!body.items.length)throw Error("Cart is empty.");
 let subtotal=0, prepared=[];
 for(const item of body.items){
  const product=db.prepare("SELECT * FROM products WHERE id=?").get(num(item.product_id));
  const qty=Math.floor(num(item.qty));
  if(!product||qty<1)throw Error("Invalid product or quantity.");
  if(product.stock<qty)throw Error(`Insufficient stock for ${product.name}. Available: ${product.stock}`);
  const line=product.price*qty;subtotal+=line;prepared.push({product,qty,line});
 }
 const discount=Math.max(0,num(body.discount));
 if(discount>subtotal)throw Error("Discount cannot exceed subtotal.");
 const total=Number((subtotal-discount).toFixed(2)),paid=num(body.amount_paid);
 if(paid<total)throw Error("Amount paid is less than total.");
 const receipt="CC-"+Date.now()+"-"+Math.floor(Math.random()*900+100);
 const sale=db.prepare("INSERT INTO sales(receipt_no,customer_id,subtotal,discount,total,amount_paid,change_due,payment_method,user_id) VALUES(?,?,?,?,?,?,?,?,?)")
  .run(receipt,body.customer_id||null,subtotal,discount,total,paid,paid-total,body.payment_method||"Cash",req.session.user.id);
 for(const x of prepared){
  db.prepare("INSERT INTO sale_items(sale_id,product_id,product_name,qty,unit_price,unit_cost,line_total) VALUES(?,?,?,?,?,?,?)")
   .run(sale.lastInsertRowid,x.product.id,x.product.name,x.qty,x.product.price,x.product.cost,x.line);
  db.prepare("UPDATE products SET stock=stock-? WHERE id=?").run(x.qty,x.product.id);
  db.prepare("INSERT INTO stock_movements(product_id,movement,quantity,note) VALUES(?,?,?,?)").run(x.product.id,"OUT",x.qty,receipt);
 }
 db.prepare("INSERT INTO audit_logs(user_id,action,details) VALUES(?,?,?)").run(req.session.user.id,"SALE_COMPLETED",receipt);
 return {id:sale.lastInsertRowid,receipt_no:receipt,subtotal,discount,total,amount_paid:paid,change_due:Number((paid-total).toFixed(2)),items:prepared.map(x=>({name:x.product.name,qty:x.qty,price:x.product.price,line_total:x.line}))};
});
app.post("/api/sales",auth,(req,res)=>{
 try{res.json(createSale(req,req.body||{}));}catch(e){res.status(400).json({error:e.message});}
});
app.get("/api/sales",auth,(req,res)=>res.json(db.prepare(`
 SELECT s.*,u.username FROM sales s LEFT JOIN users u ON u.id=s.user_id ORDER BY s.id DESC LIMIT 300
`).all()));
app.get("/api/sales/:id",auth,(req,res)=>{
 const sale=db.prepare("SELECT * FROM sales WHERE id=?").get(req.params.id);
 if(!sale)return res.status(404).json({error:"Sale not found."});
 sale.items=db.prepare("SELECT * FROM sale_items WHERE sale_id=?").all(sale.id);res.json(sale);
});

app.get("/api/customers",auth,(req,res)=>res.json(db.prepare("SELECT * FROM customers ORDER BY name").all()));
app.post("/api/customers",auth,(req,res)=>{
 if(!req.body.name?.trim())return res.status(400).json({error:"Customer name is required."});
 const x=db.prepare("INSERT INTO customers(name,phone) VALUES(?,?)").run(req.body.name.trim(),req.body.phone||"");
 res.json({id:x.lastInsertRowid});
});
app.get("/api/services",auth,(req,res)=>res.json(db.prepare("SELECT * FROM services ORDER BY name").all()));
app.post("/api/services/jobs",auth,(req,res)=>{
 const b=req.body||{},svc=db.prepare("SELECT * FROM services WHERE id=?").get(num(b.service_id)),qty=Math.floor(num(b.quantity));
 if(!svc||!b.customer_name?.trim()||qty<1)return res.status(400).json({error:"Valid service, customer and quantity are required."});
 const x=db.prepare("INSERT INTO service_jobs(customer_name,service_id,service_name,quantity,total) VALUES(?,?,?,?,?)").run(b.customer_name,svc.id,svc.name,qty,svc.price*qty);
 log(req,"SERVICE_JOB_CREATED",svc.name);res.json({id:x.lastInsertRowid});
});
app.get("/api/services/jobs",auth,(req,res)=>res.json(db.prepare("SELECT * FROM service_jobs ORDER BY id DESC LIMIT 300").all()));
app.patch("/api/services/jobs/:id",auth,(req,res)=>{
 const allowed=["Pending","In Progress","Completed","Released"];
 if(!allowed.includes(req.body.status))return res.status(400).json({error:"Invalid status."});
 db.prepare("UPDATE service_jobs SET status=? WHERE id=?").run(req.body.status,req.params.id);res.json({ok:true});
});

app.get("/api/expenses",auth,(req,res)=>res.json(db.prepare("SELECT * FROM expenses ORDER BY id DESC LIMIT 300").all()));
app.post("/api/expenses",auth,admin,(req,res)=>{
 const b=req.body||{};if(!b.category?.trim()||num(b.amount)<=0)return res.status(400).json({error:"Category and a positive amount are required."});
 const x=db.prepare("INSERT INTO expenses(category,description,amount) VALUES(?,?,?)").run(b.category,b.description||"",num(b.amount));
 log(req,"EXPENSE_ADDED",b.category);res.json({id:x.lastInsertRowid});
});
app.get("/api/reports/summary",auth,(req,res)=>{
 const from=req.query.from||"2000-01-01",to=req.query.to||"2999-12-31";
 const sales=db.prepare("SELECT COUNT(*) transactions,COALESCE(SUM(total),0) sales FROM sales WHERE date(created_at) BETWEEN date(?) AND date(?)").get(from,to);
 const cost=db.prepare("SELECT COALESCE(SUM(si.qty*si.unit_cost),0) cost FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE date(s.created_at) BETWEEN date(?) AND date(?)").get(from,to);
 const expenses=db.prepare("SELECT COALESCE(SUM(amount),0) total FROM expenses WHERE date(created_at) BETWEEN date(?) AND date(?)").get(from,to);
 const daily=db.prepare("SELECT date(created_at) day, SUM(total) total FROM sales WHERE date(created_at) BETWEEN date(?) AND date(?) GROUP BY date(created_at) ORDER BY day").all(from,to);
 res.json({sales,cost:cost.cost,expenses:expenses.total,estimatedProfit:sales.sales-cost.cost-expenses.total,daily});
});
app.get("/api/stock-movements",auth,admin,(req,res)=>res.json(db.prepare("SELECT sm.*,p.name product_name FROM stock_movements sm JOIN products p ON p.id=sm.product_id ORDER BY sm.id DESC LIMIT 300").all()));
app.get("/api/users",auth,admin,(req,res)=>res.json(db.prepare("SELECT id,username,role,created_at FROM users ORDER BY id").all()));
app.post("/api/users",auth,admin,(req,res)=>{
 const b=req.body||{};if(!b.username||String(b.password||"").length<8||!["admin","cashier"].includes(b.role))return res.status(400).json({error:"Username, password (at least 8 characters), and valid role are required."});
 try{const x=db.prepare("INSERT INTO users(username,password_hash,role) VALUES(?,?,?)").run(b.username,bcrypt.hashSync(b.password,10),b.role);log(req,"USER_CREATED",b.username);res.json({id:x.lastInsertRowid});}
 catch(e){res.status(400).json({error:"Username already exists."});}
});
app.get("/api/audit-logs",auth,admin,(req,res)=>res.json(db.prepare("SELECT a.*,u.username FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 300").all()));

app.get("/favicon.ico",(req,res)=>res.status(204).end());
app.use((req,res)=>res.status(404).send("Not found"));
const port=process.env.PORT||3000;
app.listen(port,()=>console.log(`RAJ Computer Center running at http://localhost:${port}`));
