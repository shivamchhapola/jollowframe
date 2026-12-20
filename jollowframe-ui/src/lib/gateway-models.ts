export type GatewayModelStage =
  | "ideas"
  | "narration"
  | "av_blueprint"
  | "video"
  | "publish"
  | "thumbnail";

/**
 * Auto-model preference per studio stage.
 *
 * `narration-free` (24k) is adequate for small JSON/script prompts. Ideas,
 * AV blueprint, publish, and thumbnail stay on their dedicated small-task
 * combos. Context size is the only reason video receives a separate 131K combo;
 * routing additional high-tier direct models through every stage wastes quota
 * and may change provider/model behavior for no quality benefit.
 *
 * `publish-free` and `thumb-free` are tiny-output, fast/cheap combos created
 * in OmniRoute (groq qwen3.8-27b first, then gemini flash-lite, then free
 * Cloudflare/Cohere fallbacks). They only write short JSON (metadata or a
 * 2-4 word thumbnail headline) and never receive the full composition HTML.
 *
 * `av-blueprint-free` is a dedicated combo (qwen3.8-27b →
 * gemini-3.1-flash-lite → Cloudflare Llama-3.3-70b) tuned for long blueprint
 * JSON output; qwen3.8-27b emits compact JSON fast (~0.2s). (SambaNova
 * MiniMax was dropped because its credits are exhausted.)
 *
 * `video-free` is rebuilt as a Gemini-first large-context chain:
 * Gemini 3 Flash -> OpenRouter Gemini variants -> Qwen 3.8/OpenAI GPT-OSS
 * fallbacks -> OpenRouter DeepSeek as the last resort. LM Arena, Nara,
 * and the 6K Cloudflare/low-TPM Groq members are intentionally excluded.
 *
 * Routing policy:
 * 1. Small stages use their dedicated small-output combo first.
 * 2. Video uses `video-free` first, since it is the only large-payload stage.
 * 3. Direct model dropdown entries remain available for manual benchmarking.
 * 4. Generic auto/cheap fallbacks are last resorts, not routine routes.
 */
export const STAGE_AUTO_MODEL_PREFERENCE: Record<GatewayModelStage, string[]> =
  {
    ideas: ["ideas-free", "auto/cheap", "auto/fast"],
    narration: ["narration-free", "ideas-free", "auto/fast"],
    av_blueprint: ["av-blueprint-free", "narration-free", "auto/fast"],
    video: ["video-free"],
    publish: ["publish-free", "narration-free", "auto/cheap"],
    thumbnail: ["thumb-free", "publish-free", "auto/cheap"],
  };

export const STAGE_LABELS: Record<GatewayModelStage, string> = {
  ideas: "Ideas",
  narration: "Narration",
  av_blueprint: "AV Blueprint",
  video: "Video composition",
  publish: "Publish metadata",
  thumbnail: "Thumbnail concept",
};

export function pickStageAutoModel(
  stage: GatewayModelStage,
  available: string[],
): string {
  const list =
    STAGE_AUTO_MODEL_PREFERENCE[stage] || STAGE_AUTO_MODEL_PREFERENCE.narration;
  return list.find((m) => available.includes(m)) || available[0] || "auto";
}

export function describeStageAutoModel(
  stage: GatewayModelStage,
  available: string[],
): string {
  const picked = pickStageAutoModel(stage, available);
  const fallback = picked === "auto" && !available.includes("auto");
  if (picked === "auto") return "Auto";
  if (picked === "auto/best-free")
    return "Auto (best free combo - large context)";
  if (picked === "auto/smart") return "Auto (smart combo)";
  if (picked === "av-blueprint-free") return "Auto (AV Blueprint combo)";
  if (picked === "video-free") return "Auto (Video composition combo)";
  if (picked === "narration-free") return "Auto (narration-free combo)";
  if (picked === "ideas-free") return "Auto (ideas-free combo)";
  if (picked === "publish-free")
    return "Auto (publish-free combo - low-token metadata)";
  if (picked === "thumb-free")
    return "Auto (thumb-free combo - tiny concept JSON)";
  return fallback ? "Auto" : `Auto (${picked})`;
}
