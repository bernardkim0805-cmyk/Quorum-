// Tests for callModel. Run with: npm run test:wrapper
//
// Makes two real calls on cheap models with tiny prompts. Groq is skipped
// until GROQ_API_KEY is in .env.

import "dotenv/config";
import { callModel } from "../src/callModel.js";
import type { ModelReply } from "../src/callModel.js";

let failures = 0;

function check(name: string, ok: boolean, detail: string) {
  if (ok) {
    console.log("PASS  " + name + "  " + detail);
  } else {
    console.log("FAIL  " + name + "  " + detail);
    failures = failures + 1;
  }
}

function looksLikeAnAnswer(reply: ModelReply): boolean {
  return reply.text.length > 0 && reply.tokensIn > 0 && reply.tokensOut > 0 && reply.latencyMs >= 0;
}

function describe(reply: ModelReply): string {
  return (
    "in=" + reply.tokensIn +
    " out=" + reply.tokensOut +
    " " + reply.latencyMs + "ms" +
    ' text="' + reply.text.replace(/\s+/g, " ").slice(0, 50) + '"'
  );
}

const SYSTEM = "You are a maths tutor. Answer in one short sentence.";
const USER = "What is 7 times 6?";

async function main() {
  // 1. mock mode makes no API calls
  process.env.MOCK_AI = "true";
  const mock = await callModel("openai", "gpt-6.2-astra", SYSTEM, USER, "low");
  check("mock mode", looksLikeAnAnswer(mock) && mock.text.startsWith("[MOCK]"), describe(mock));
  process.env.MOCK_AI = "false";

  // 2. unknown provider is rejected
  let threw = false;
  try {
    await callModel("bedrock" as never, "whatever", SYSTEM, USER, "low");
  } catch (err) {
    threw = true;
  }
  check("unknown provider throws", threw, "");

  // 3. real OpenAI call, cheapest model (skipped without a key)
  if (!process.env.OPENAI_API_KEY) {
    console.log("SKIP  openai real call  no OPENAI_API_KEY");
  } else try {
    const reply = await callModel("openai", "gpt-6-luna", SYSTEM, USER, "low");
    check("openai real call", looksLikeAnAnswer(reply), describe(reply));
  } catch (err) {
    check("openai real call", false, String(err).slice(0, 120));
  }

  // 4. real Gemini call, mid model (skipped without a key)
  if (!process.env.GEMINI_API_KEY) {
    console.log("SKIP  google real call  no GEMINI_API_KEY");
  } else try {
    const reply = await callModel("google", "gemini-4-hydrogen", SYSTEM, USER, "low");
    check("google real call", looksLikeAnAnswer(reply), describe(reply));
  } catch (err) {
    check("google real call", false, String(err).slice(0, 120));
  }

  // 5. Groq, only if the key is there
  if (process.env.GROQ_API_KEY) {
    try {
      const reply = await callModel("groq", "openai/gpt-oss-20b", SYSTEM, USER, "low");
      check("groq real call", looksLikeAnAnswer(reply), describe(reply));
    } catch (err) {
      check("groq real call", false, String(err).slice(0, 120));
    }
  } else {
    console.log("SKIP  groq real call  no GROQ_API_KEY in .env");
  }

  // 6. the timeout actually cuts a call off (needs a key, or it fails for the wrong reason)
  if (!process.env.OPENAI_API_KEY) {
    console.log("SKIP  timeout stops the call  no OPENAI_API_KEY");
  } else {
  const savedTimeout = process.env.TIMEOUT_MS;
  process.env.TIMEOUT_MS = "1";
  let timedOut = false;
  try {
    await callModel("openai", "gpt-6-luna", SYSTEM, USER, "low");
  } catch (err) {
    timedOut = true;
  }
  process.env.TIMEOUT_MS = savedTimeout;
  check("timeout stops the call", timedOut, "TIMEOUT_MS=1");
  }

  console.log("");
  if (failures > 0) {
    console.log(failures + " test(s) failed");
    process.exit(1);
  }
  console.log("all wrapper tests passed");
}

main();
