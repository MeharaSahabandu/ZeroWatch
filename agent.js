const Anthropic = require("@anthropic-ai/sdk");
const cron = require("node-cron");

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function checkAndFixNumbers(db, collection, docId, broadcast) {
  console.log(`[${new Date().toLocaleTimeString()}] 🤖 Agent checking numbers...`);

  // Read current numbers from Firebase
  const doc = await db.collection(collection).doc(docId).get();
  if (!doc.exists) {
    console.log("  No data found, skipping.");
    return;
  }

  const { values } = doc.data();
  console.log("  Current values:", values);

  // Ask Claude to check the numbers and decide what to do
  const response = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 256,
    messages: [
      {
        role: "user",
        content: `You are a number monitoring agent. Here is the current list of numbers: ${JSON.stringify(values)}.

Your rule: if any number is exactly 0, replace it with 1. Leave all other numbers unchanged.

Respond with ONLY a JSON object in this exact format (no explanation, no markdown):
{"changed": true, "values": [1, 2, 3]}

If nothing needed to change, respond:
{"changed": false, "values": ${JSON.stringify(values)}}`,
      },
    ],
  });

  const raw = response.content[0].text.trim();
  console.log("  Claude response:", raw);

  let result;
  try {
    result = JSON.parse(raw);
  } catch {
    console.error("  ⚠️  Could not parse Claude's response:", raw);
    return;
  }

  if (result.changed) {
    await db.collection(collection).doc(docId).set({ values: result.values });
    broadcast(result.values);
    console.log("  ✅ Fixed! New values:", result.values);
  } else {
    console.log("  ✓ No zeros found. Nothing to change.");
  }
}

function startAgent(db, collection, docId, broadcast) {
  checkAndFixNumbers(db, collection, docId, broadcast).catch(console.error);

  cron.schedule("* * * * *", () => {
    checkAndFixNumbers(db, collection, docId, broadcast).catch(console.error);
  });

  console.log("🕐 Agent scheduled: checks every 1 minute.");
}

module.exports = { startAgent };
