require("dotenv/config");
const bcrypt = require("bcrypt");
const { Client } = require("pg");

const url = process.env.DATABASE_POOLED_URL;
if (!url) {
  console.error("DATABASE_POOLED_URL is not set (backend/.env).");
  process.exit(1);
}

const host = new URL(url).hostname;
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
  console.error(`Refusing to seed "${host}": only a local test database is allowed.`);
  process.exit(1);
}

const DAY = 24 * 60 * 60 * 1000;
const MANILA_OFFSET = 8 * 60 * 60 * 1000;

const [Y, M, D] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" })
  .format(new Date())
  .split("-")
  .map(Number);

const utc = (ms) => new Date(ms).toISOString().slice(0, 23).replace("T", " ");

const expiry = (n) => utc(Date.UTC(Y, M - 1, D + n));
const manila = (n, hh, mm) => utc(Date.UTC(Y, M - 1, D + n, hh, mm) - MANILA_OFFSET);
const lastMonth = utc(Date.UTC(Y, M - 2, 20, 11, 0) - MANILA_OFFSET);
const loadedAt = Date.now();
const minutesBeforeLoad = (n) => utc(loadedAt - n * 60 * 1000);

const products = [
  [1, "Biogesic", "Paracetamol", "ANALGESICS", "5.50"],
  [2, "Amoxil", "Amoxicillin", "ANTIBIOTICS", "18.75"],
  [3, "Claritin", "Loratadine", "ANTIHISTAMINES", "32.00"],
  [4, "Enervon", "Multivitamins", "VITAMINS", "8.00"],
  [5, "Kremil-S", "Aluminum Hydroxide", "ANTACIDS", "9.25"],
  [6, "Safeguard", "Bar Soap", "HYGIENE", "45.00"],
  [7, "Solmux", "Carbocisteine", "OTHERS", "12.00"],
  [8, "Neozep", "Phenylephrine", "OTHERS", "6.50"],
  [9, "Tempra", "Paracetamol", "ANALGESICS", "7.00"],
];

const stocks = [
  [1, 1, "BIO-019", 19, 200],
  [2, 1, "BIO-020", 20, 200],
  [3, 1, "BIO-021", 21, 200],
  [4, 2, "AMX-EXP", 100, -1],
  [5, 2, "AMX-D01", 100, 1],
  [6, 2, "AMX-D29", 100, 29],
  [7, 2, "AMX-D30", 100, 30],
  [8, 2, "AMX-D31", 100, 31],
  [9, 3, "CLA-EXPLOW", 5, -10],
  [10, 3, "CLA-A01", 98, 300],
  [11, 4, "ENV-A01", 483, 365],
  [12, 5, "KRM-021", 21, 365],
  [13, 6, "SFG-020", 20, 365],
  [14, 7, "SOL-EXP", 50, -3],
  [15, 8, "NEO-EXP", 40, -2],
  [16, 8, "NEO-OK", 30, 90],
];

const transactions = [
  [1, lastMonth, "COMPLETED", [11, 4, 2, 8.0]],
  [2, manila(-1, 10, 0), "COMPLETED", [11, 4, 10, 8.0]],
  [3, manila(0, 0, 10), "COMPLETED", [11, 4, 5, 8.0]],
  [4, manila(0, 0, 20), "COMPLETED", [10, 3, 2, 32.0]],
  [5, manila(0, 0, 30), "CANCELLED", [11, 4, 3, 8.0]],
  [6, manila(0, 0, 40), "REFUNDED", [10, 3, 1, 32.0]],
];

async function upsertUser(db, name, email, password, role) {
  if (!email || !password) return;
  const hashed = await bcrypt.hash(password, 10);
  await db.query(
    `INSERT INTO "User" (name, email, "hashedPassword", role, "isActive", "updatedAt")
     VALUES ($1, $2, $3, $4::"Role", true, now())
     ON CONFLICT (email) DO UPDATE
       SET "hashedPassword" = EXCLUDED."hashedPassword", role = EXCLUDED.role,
           "isActive" = true, "updatedAt" = now()`,
    [name, email, hashed, role],
  );
}

async function main() {
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query("BEGIN");

    const env = process.env;
    await upsertUser(db, "Test Owner", env.TEST_OWNER_EMAIL, env.TEST_OWNER_PASSWORD, "OWNER");
    await upsertUser(db, "Test Staff", env.TEST_STAFF_EMAIL, env.TEST_STAFF_PASSWORD, "STAFF");

    const owner = await db.query(`SELECT id FROM "User" WHERE role = 'OWNER' ORDER BY id LIMIT 1`);
    if (owner.rowCount === 0) {
      throw new Error("No OWNER account. Set TEST_OWNER_EMAIL and TEST_OWNER_PASSWORD in backend/.env.");
    }
    const ownerId = owner.rows[0].id;

    await db.query(
      `TRUNCATE "AuditLog", "TransactionItem", "Transaction", "Stock", "Product" RESTART IDENTITY CASCADE`,
    );

    for (const [id, name, genericName, category, price] of products) {
      await db.query(
        `INSERT INTO "Product" (id, name, "genericName", category, price, "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4::"Category", $5, $6, $6)`,
        [id, name, genericName, category, price, minutesBeforeLoad(id)],
      );
    }
    for (const [id, productId, batchNumber, quantity, days] of stocks) {
      await db.query(
        `INSERT INTO "Stock" (id, "productId", "batchNumber", quantity, "expiryDate", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $6)`,
        [id, productId, batchNumber, quantity, expiry(days), minutesBeforeLoad(id)],
      );
    }
    for (const [id, createdAt, status, [stockId, productId, quantity, unitPrice]] of transactions) {
      const subtotal = (quantity * unitPrice).toFixed(2);
      await db.query(
        `INSERT INTO "Transaction" (id, "totalAmount", status, "handledBy", "createdAt", "updatedAt")
         VALUES ($1, $2, $3::"TransactionStatus", $4, $5, $5)`,
        [id, subtotal, status, ownerId, createdAt],
      );
      await db.query(
        `INSERT INTO "TransactionItem" ("transactionId", "productId", "stockId", quantity, "unitPrice", subtotal)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, productId, stockId, quantity, unitPrice.toFixed(2), subtotal],
      );
    }

    for (const table of ["Product", "Stock", "Transaction"]) {
      await db.query(
        `SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), (SELECT max(id) FROM "${table}"))`,
      );
    }

    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    await db.end();
  }

  const today = `${Y}-${String(M).padStart(2, "0")}-${String(D).padStart(2, "0")}`;
  console.log(`Baseline test data loaded for ${today} (Asia/Manila).`);
  console.log(`  ${products.length} products, ${stocks.length} batches, ${transactions.length} transactions`);
  console.log("  Expected on the dashboard (before any other test changes the data):");
  console.log("    Today's sales      PHP 104.00  (+30% vs. yesterday's PHP 80.00)");
  console.log("    Transactions       6, 1 cancelled");
  console.log(`    Current stock      ${stocks.reduce((sum, s) => sum + s[3], 0)} items across ${stocks.length} batches`);
  console.log("    Low stock alerts   4  (BIO-019, BIO-020, CLA-EXPLOW, SFG-020)");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
