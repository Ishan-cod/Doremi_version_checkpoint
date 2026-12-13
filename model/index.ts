import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { openai } from "@ai-sdk/openai";
import { google } from "@ai-sdk/google";

const optionalEnv = (name: string): string | undefined =>
  (globalThis as typeof globalThis & {
    process?: { env?: Record<string, string | undefined> };
  }).process?.env?.[name];

// ============================================================
// PROVIDER CONFIGURATIONS
// ============================================================

// 1. OLLAMA (Local models)

const ollama = createOpenAICompatible({
  name: "ollama",
  baseURL:
    optionalEnv("EVE_MODEL_BASE_URL") ??
    "http://localhost:11434/v1",
  includeUsage: true,
});


// 2. OPENROUTER

const openrouter = createOpenAICompatible({
  name: "openrouter",
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: optionalEnv("OPENROUTER_API_KEY"),
  includeUsage: true,
});


// 3. GROQ

const groq = createOpenAICompatible({
  name: "groq",
  baseURL: "https://api.groq.com/openai/v1",
  apiKey: optionalEnv("GROQ_API_KEY"),
  includeUsage: true,
});


// 4. OPENAI
// Uses OPENAI_API_KEY from environment variables.


// 5. GOOGLE GEMINI
// Uses GOOGLE_GENERATIVE_AI_API_KEY from environment variables.





// ============================================================
// ACTIVE MODEL
//
// Uncomment exactly ONE model configuration.
// Every Eve agent will use this model.
// ============================================================


// ---------------- OLLAMA ----------------

// export const model = ollama("llama3.2:3b");
export const model = ollama("qwen2.5:7b");
// export const model = ollama("mistral:7b");


// ---------------- OPENROUTER ----------------

// export const model = openrouter("YOUR_MODEL_ID");


// ---------------- GROQ ----------------

// export const model = groq("YOUR_MODEL_ID");


// ---------------- OPENAI ----------------

// export const model = openai("gpt-6-astra");


// ---------------- GOOGLE GEMINI ----------------

// export const model = google("gemini-4-argon");
