import fs from "fs-extra";
import path from "path";
import { BASE_DIR, mimeForImage } from "../paths.ts";
import type { TokenUsageLog } from "./types";

/**
 * Thin, dependency-light gateway client for the visual pipeline.
 *
 * Unlike production.ts (which is tied to the Studio's multi-stage prompts), this
 * module only needs: (a) text JSON planning calls and (b) multimodal vision calls
 * for verifying candidate images. It talks to the active OpenAI-compatible
 * gateway (OmniRoute / FreeLLMAPI) configured in global/auth/llm-gateways.json
 * and fails over across models on 429/5xx/timeouts.
 */

export interface GatewayUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  model?: string;
  durationMs?: number;
}

export interface GatewayChatResult {
  ok: boolean;
  content?: string;
  modelUsed?: string;
  usage?: GatewayUsage;
  error?: string;
  attempts: Array<{ model: string; error: string }>;
}

interface GatewayConfig {
  label: string;
  baseUrl: string;
  apiKey?: string;
}

// Ordered by practical reliability + capability on this gateway (verified with
// live JSON probes on 2026-12-21). Env override JOLLOW_VISUAL_TEXT_MODEL can
// prepend custom models. Combos like auto/* proved slow/flaky, so direct IDs
// are preferred; the auto/best-free safety net stays last.
const DEFAULT_TEXT_MODELS = [
  "cohere/command-a-plus-05-2026",
  "groq/qwen/qwen3.8-27b",
  "groq/openai/gpt-oss-120b",
  "cfp/deepseek-ai/deepseek-v4-pro-0813",
  "cfp/moonshotai/kimi-k2.6",
  "cfp/zai-org/glm-5.2",
  "gemini/gemini-3.1-flash-lite",
  "cohere/command-a-03-2025",
  "auto/best-free",
];

// Vision-capable models verified to return the exact boolean verdict schema.
// auto/best-vision, auto/pro-vision and auto/vision timed out in probes.
const DEFAULT_VISION_MODELS = [
  "cohere/command-a-vision-07-2025",
  "groq/qwen/qwen3.8-27b",
  "gemini/gemini-3.1-flash-lite",
];

function envList(name: string): string[] {
  const raw = process.env[name];
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function textModelChain(): string[] {
  return [...envList("JOLLOW_VISUAL_TEXT_MODEL"), ...DEFAULT_TEXT_MODELS];
}

export function visionModelChain(): string[] {
  return [...envList("JOLLOW_VISUAL_VISION_MODEL"), ...DEFAULT_VISION_MODELS];
}

async function loadGatewayConfig(): Promise<GatewayConfig | null> {
  const candidates = [
    path.join(BASE_DIR, "global", "auth", "llm-gateways.json"),
    path.join(process.cwd(), "global", "auth", "llm-gateways.json"),
    path.join(process.cwd(), "..", "global", "auth", "llm-gateways.json"),
  ];
  for (const file of candidates) {
    if (!(await fs.pathExists(file))) continue;
    const raw = (await fs.readJson(file).catch(() => null)) as any;
    if (!raw) continue;
    const id = raw.activeGateway === "freellmapi" ? "freellmapi" : "omniroute";
    const gw = raw.gateways?.[id] || raw.gateways?.omniroute;
    if (gw?.baseUrl) {
      return {
        label: String(gw.label || id),
        baseUrl: String(gw.baseUrl).replace(/\/+$/, ""),
        apiKey: gw.apiKey ? String(gw.apiKey) : undefined,
      };
    }
  }
  return null;
}

function extractTextContent(rawContent: unknown): string {
  if (typeof rawContent === "string") return rawContent;
  if (Array.isArray(rawContent)) {
    return rawContent
      .map((part: any) =>
        typeof part === "string" ? part : String(part?.text || ""),
      )
      .join("");
  }
  return "";
}

function toCount(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}

export async function callGatewayChat(opts: {
  models: string[];
  messages: any[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<GatewayChatResult> {
  const cfg = await loadGatewayConfig();
  const attempts: Array<{ model: string; error: string }> = [];
  if (!cfg) {
    return {
      ok: false,
      error: "No LLM gateway configured in global/auth/llm-gateways.json.",
      attempts,
    };
  }

  for (const model of opts.models) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      opts.timeoutMs ?? 110_000,
    );
    const started = Date.now();
    try {
      const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model,
          temperature: opts.temperature ?? 0.25,
          max_tokens: opts.maxTokens ?? 3000,
          messages: opts.messages,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        const msg = `${cfg.label} ${model} HTTP ${res.status}: ${errText.slice(0, 180)}`;
        attempts.push({ model, error: msg });
        continue;
      }

      const payload = (await res.json().catch(() => null)) as any;
      const content = extractTextContent(payload?.choices?.[0]?.message?.content);
      if (!content.trim()) {
        const msg = `${model} returned empty content${payload?.error?.message ? `: ${String(payload.error.message).slice(0, 160)}` : ""}`;
        attempts.push({ model, error: msg });
        continue;
      }
      const rawUsage = payload?.usage || {};
      const promptTokens = toCount(rawUsage.prompt_tokens ?? rawUsage.input_tokens);
      const completionTokens = toCount(
        rawUsage.completion_tokens ?? rawUsage.output_tokens,
      );
      const totalTokens =
        toCount(rawUsage.total_tokens) ??
        (promptTokens != null || completionTokens != null
          ? (promptTokens || 0) + (completionTokens || 0)
          : undefined);
      return {
        ok: true,
        content,
        modelUsed: String(payload?.model || model),
        usage: {
          promptTokens,
          completionTokens,
          totalTokens,
          model: String(payload?.model || model),
          durationMs: Date.now() - started,
        },
        attempts,
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === "AbortError"
          ? `${model} timed out`
          : `${model} ${err instanceof Error ? err.message : String(err)}`;
      attempts.push({ model, error: msg });
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    error:
      attempts[attempts.length - 1]?.error ||
      "All models failed to return a response.",
    attempts,
  };
}

export function extractJsonObject(raw: string): any {
  const cleaned = String(raw || "")
    .replace(/^\uFEFF/, "")
    .trim();
  const tryParse = (s: string) => JSON.parse(s);

  try {
    const v = tryParse(cleaned);
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {
    /* continue */
  }

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fenced) {
    try {
      const v = tryParse(fenced[1].trim());
      if (v && typeof v === "object" && !Array.isArray(v)) return v;
    } catch {
      /* continue */
    }
  }

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const v = tryParse(cleaned.slice(start, end + 1));
      if (v && typeof v === "object" && !Array.isArray(v)) return v;
    } catch {
      /* continue */
    }
  }
  throw new Error("Model did not return a valid JSON object.");
}

export async function callGatewayJson(
  system: string,
  user: string,
  opts: {
    stage: string;
    models?: string[];
    temperature?: number;
    maxTokens?: number;
    timeoutMs?: number;
  },
): Promise<{
  ok: boolean;
  data?: any;
  modelUsed?: string;
  usage?: GatewayUsage;
  usageLog?: TokenUsageLog;
  error?: string;
}> {
  const models = opts.models || textModelChain();
  let last: {
    error: string;
    modelUsed?: string;
    usage?: GatewayUsage;
    raw?: string;
  } = { error: "No models attempted." };

  // Fail over across models not only on HTTP/empty responses, but also when a
  // model returns truncated or non-JSON content (e.g. a reasoning model that
  // spent its completion budget before finishing the object).
  for (const model of models) {
    const res = await callGatewayChat({
      models: [model],
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: opts.temperature ?? 0.25,
      maxTokens: opts.maxTokens ?? 3000,
      timeoutMs: opts.timeoutMs,
    });
    if (!res.ok || !res.content) {
      last = { error: res.error || "Empty response.", modelUsed: res.modelUsed, usage: res.usage };
      continue;
    }
    try {
      const data = extractJsonObject(res.content);
      return {
        ok: true,
        data,
        modelUsed: res.modelUsed,
        usage: res.usage,
        usageLog: usageLogFromGateway(opts.stage, res),
      };
    } catch (err) {
      const snippet = res.content.slice(-240).replace(/\s+/g, " ");
      last = {
        error: `${err instanceof Error ? err.message : "Invalid JSON from model."} [${model} returned ${res.content.length} chars; tail: ${snippet}]`,
        modelUsed: res.modelUsed,
        usage: res.usage,
        raw: res.content,
      };
    }
  }
  return {
    ok: false,
    error: last.error,
    modelUsed: last.modelUsed,
    usage: last.usage,
  };
}

export async function callGatewayVisionJson(
  imagePaths: string[],
  system: string,
  user: string,
  opts: {
    stage: string;
    models?: string[];
    temperature?: number;
    maxTokens?: number;
    timeoutMs?: number;
  },
): Promise<{
  ok: boolean;
  data?: any;
  modelUsed?: string;
  usage?: GatewayUsage;
  usageLog?: TokenUsageLog;
  error?: string;
}> {
  const contentParts: any[] = [{ type: "text", text: user }];
  for (const imagePath of imagePaths) {
    if (!(await fs.pathExists(imagePath))) continue;
    const stat = await fs.stat(imagePath).catch(() => null);
    if (!stat || stat.size > 12 * 1024 * 1024) continue;
    const b64 = (await fs.readFile(imagePath)).toString("base64");
    // Downscale-safe: only pass images under ~8 MB raw.
    contentParts.push({
      type: "image_url",
      image_url: { url: `data:${mimeForImage(imagePath)};base64,${b64}` },
    });
  }

  const models = opts.models || visionModelChain();
  let last: {
    error: string;
    modelUsed?: string;
    usage?: GatewayUsage;
  } = { error: "No vision models attempted." };

  for (const model of models) {
    const res = await callGatewayChat({
      models: [model],
      messages: [
        { role: "system", content: system },
        { role: "user", content: contentParts },
      ],
      temperature: opts.temperature ?? 0.05,
      maxTokens: opts.maxTokens ?? 900,
      timeoutMs: opts.timeoutMs ?? 120_000,
    });
    if (!res.ok || !res.content) {
      last = { error: res.error || "Empty response.", modelUsed: res.modelUsed, usage: res.usage };
      continue;
    }
    try {
      const data = extractJsonObject(res.content);
      return {
        ok: true,
        data,
        modelUsed: res.modelUsed,
        usage: res.usage,
        usageLog: usageLogFromGateway(opts.stage, res),
      };
    } catch (err) {
      last = {
        error: `${err instanceof Error ? err.message : "Invalid JSON from vision model."} [${model} returned ${res.content.length} chars]`,
        modelUsed: res.modelUsed,
        usage: res.usage,
      };
    }
  }
  return {
    ok: false,
    error: last.error,
    modelUsed: last.modelUsed,
    usage: last.usage,
  };
}

export function usageLogFromGateway(
  stage: string,
  res: Pick<GatewayChatResult, "usage" | "modelUsed">,
): TokenUsageLog {
  return {
    stage,
    promptTokens: res.usage?.promptTokens || 0,
    completionTokens: res.usage?.completionTokens || 0,
    totalTokens: res.usage?.totalTokens || 0,
    model: res.usage?.model || res.modelUsed || "unknown",
    cached: false,
    at: new Date().toISOString(),
  };
}
