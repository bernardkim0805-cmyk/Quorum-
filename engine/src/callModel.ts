// One function for every provider.
//
//   callModel(provider, model, systemPrompt, userText, effort)
//     -> { text, tokensIn, tokensOut, latencyMs }
//
// tokensOut includes thinking tokens. OpenAI and Groq already count them in
// completion_tokens; Gemini reports them separately in thoughtsTokenCount, so
// we add that on.
//
// MOCK_AI=true returns a fake answer and makes no API calls.
// Every request is cut off after TIMEOUT_MS.

import "dotenv/config";
import OpenAI from "openai";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { Provider } from "./models.js";

export type Effort = "low" | "medium" | "high";

export interface ModelReply {
  text: string;
  tokensIn: number;
  tokensOut: number; // includes thinking tokens
  latencyMs: number;
  usage?: { inputTokens: number | null; outputTokens: number | null; provenance: "provider-reported" | "estimated" };
}

const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

// Read these when the call happens, not at import time, so tests can change them.
function timeoutMs(): number {
  const raw = Number(process.env.TIMEOUT_MS);
  return raw > 0 ? raw : 60000;
}

function mockMode(): boolean {
  return process.env.MOCK_AI === "true";
}

// Clients are made once and kept. Built on first use, so a missing key only
// matters for the provider that needs it.
let openaiClient: OpenAI | null = null;
let groqClient: OpenAI | null = null;
let googleClient: GoogleGenAI | null = null;

function getOpenAiClient(): OpenAI {
  if (openaiClient === null) {
    const key = process.env.OPENAI_API_KEY;
    if (!key) {
      throw new Error("OPENAI_API_KEY is missing from .env");
    }
    // maxRetries 0: runPlan does its own single retry, we don't want the SDK
    // quietly spending money on more.
    openaiClient = new OpenAI({ apiKey: key, maxRetries: 0 });
  }
  return openaiClient;
}

function getGroqClient(): OpenAI {
  if (groqClient === null) {
    const key = process.env.GROQ_API_KEY;
    if (!key) {
      throw new Error("GROQ_API_KEY is missing from .env");
    }
    // Groq speaks the OpenAI API, so the same SDK works with a different base URL.
    groqClient = new OpenAI({ apiKey: key, baseURL: GROQ_BASE_URL, maxRetries: 0 });
  }
  return groqClient;
}

function getGoogleClient(): GoogleGenAI {
  if (googleClient === null) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      throw new Error("GEMINI_API_KEY is missing from .env");
    }
    googleClient = new GoogleGenAI({ apiKey: key });
  }
  return googleClient;
}

function thinkingLevelFor(effort: Effort): ThinkingLevel {
  if (effort === "low") {
    return ThinkingLevel.LOW;
  }
  if (effort === "high") {
    return ThinkingLevel.HIGH;
  }
  return ThinkingLevel.MEDIUM;
}

// OpenAI and Groq share this path.
async function callOpenAiStyle(
  client: OpenAI,
  model: string,
  systemPrompt: string,
  userText: string,
  effort: Effort,
  signal: AbortSignal
): Promise<Omit<ModelReply, "latencyMs">> {
  const res = await client.chat.completions.create(
    {
      model: model,
      reasoning_effort: effort,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userText },
      ],
    },
    { signal: signal }
  );

  const text = res.choices[0]?.message?.content || "";
  const tokensIn = res.usage?.prompt_tokens || 0;
  const tokensOut = res.usage?.completion_tokens || 0; // reasoning tokens included
  return { text, tokensIn, tokensOut, usage: { inputTokens: res.usage?.prompt_tokens ?? null, outputTokens: res.usage?.completion_tokens ?? null, provenance: "provider-reported" } };
}

async function callGoogle(
  model: string,
  systemPrompt: string,
  userText: string,
  effort: Effort,
  signal: AbortSignal
): Promise<Omit<ModelReply, "latencyMs">> {
  const ai = getGoogleClient();
  const res = await ai.models.generateContent({
    model: model,
    contents: userText,
    config: {
      systemInstruction: systemPrompt,
      thinkingConfig: { thinkingLevel: thinkingLevelFor(effort) },
      abortSignal: signal,
    },
  });

  const text = res.text || "";
  const usage = res.usageMetadata;
  const tokensIn = usage?.promptTokenCount || 0;
  // Gemini keeps thinking tokens out of candidatesTokenCount, so add them here.
  const answerTokens = usage?.candidatesTokenCount || 0;
  const thinkingTokens = usage?.thoughtsTokenCount || 0;
  return { text, tokensIn, tokensOut: answerTokens + thinkingTokens, usage: { inputTokens: usage?.promptTokenCount ?? null, outputTokens: usage?.candidatesTokenCount === undefined ? null : answerTokens + thinkingTokens, provenance: "provider-reported" } };
}

function mockReply(systemPrompt: string, userText: string): { text: string; tokensIn: number; tokensOut: number } {
  const text =
    "[MOCK] " +
    userText.slice(0, 80) +
    (userText.length > 80 ? "..." : "") +
    " -- fake answer, no API call was made.";
  const tokensIn = Math.ceil((systemPrompt.length + userText.length) / 4);
  const tokensOut = Math.ceil(text.length / 4);
  return { text: text, tokensIn: tokensIn, tokensOut: tokensOut };
}

export async function callModel(
  provider: Provider,
  model: string,
  systemPrompt: string,
  userText: string,
  effort: Effort = "medium",
  callerSignal?: AbortSignal
): Promise<ModelReply> {
  const startedAt = Date.now();

  if (mockMode()) {
    const fake = mockReply(systemPrompt, userText);
    return {
      text: fake.text,
      tokensIn: fake.tokensIn,
      tokensOut: fake.tokensOut,
      latencyMs: Date.now() - startedAt,
      usage: { inputTokens: fake.tokensIn, outputTokens: fake.tokensOut, provenance: "estimated" },
    };
  }

  const timeout = AbortSignal.timeout(timeoutMs());
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
  let reply: Omit<ModelReply, "latencyMs">;

  if (provider === "openai") {
    reply = await callOpenAiStyle(getOpenAiClient(), model, systemPrompt, userText, effort, signal);
  } else if (provider === "groq") {
    reply = await callOpenAiStyle(getGroqClient(), model, systemPrompt, userText, effort, signal);
  } else if (provider === "google") {
    reply = await callGoogle(model, systemPrompt, userText, effort, signal);
  } else {
    throw new Error("unknown provider: " + provider);
  }

  return {
    text: reply.text,
    tokensIn: reply.tokensIn,
    tokensOut: reply.tokensOut,
    latencyMs: Date.now() - startedAt,
    usage: reply.usage,
  };
}
