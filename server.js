require("dotenv").config();
const express = require("express");
const cors = require("cors");
const admin = require("firebase-admin");
const path = require("path");
const { startAgent } = require("./agent");

// ── Firebase setup ─────────────────────────────────────────────────────────
const serviceAccount = require(process.env.GOOGLE_APPLICATION_CREDENTIALS);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  projectId: process.env.FIREBASE_PROJECT_ID,
});

const db = admin.firestore();
const COLLECTION = "numbers";
const DOC_ID = "list"; // single document storing all numbers

// ── SSE clients list ───────────────────────────────────────────────────────
const sseClients = new Set();

function broadcast(values) {
  const data = `data: ${JSON.stringify({ values })}\n\n`;
  sseClients.forEach((res) => res.write(data));
}

// ── Express setup ──────────────────────────────────────────────────────────
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// GET /api/stream  →  browser subscribes for live updates
app.get("/api/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  sseClients.add(res);
  req.on("close", () => sseClients.delete(res));
});

// GET /api/numbers  →  returns the current list of numbers
app.get("/api/numbers", async (req, res) => {
  try {
    const doc = await db.collection(COLLECTION).doc(DOC_ID).get();
    if (!doc.exists) {
      // First run: create a default list
      const defaultNumbers = [3, 7, 0, 5, 2];
      await db.collection(COLLECTION).doc(DOC_ID).set({ values: defaultNumbers });
      return res.json({ values: defaultNumbers });
    }
    res.json(doc.data());
  } catch (err) {
    console.error("GET /api/numbers error:", err);
    res.status(500).json({ error: "Failed to read numbers" });
  }
});

// POST /api/numbers  →  saves a new list of numbers
app.post("/api/numbers", async (req, res) => {
  try {
    const { values } = req.body;
    if (!Array.isArray(values)) {
      return res.status(400).json({ error: "values must be an array" });
    }
    const numbers = values.map(Number);
    await db.collection(COLLECTION).doc(DOC_ID).set({ values: numbers });
    broadcast(numbers);
    res.json({ success: true, values: numbers });
  } catch (err) {
    console.error("POST /api/numbers error:", err);
    res.status(500).json({ error: "Failed to save numbers" });
  }
});

// ── Start server + agent ───────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n✅ Server running at http://localhost:${PORT}`);
  console.log("📋 Starting AI agent...\n");
  startAgent(db, COLLECTION, DOC_ID, broadcast);
});
