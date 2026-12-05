import type {
  GenerateContentParameters,
  GenerateContentResponse,
  GoogleGenAI,
} from "@google/genai";

export const GEMINI_FLASH_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
] as const;

const TRANSIENT_STATUS_CODES = new Set([429, 503, 504]);

function isTransientGeminiError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const record = error as { status?: unknown; code?: unknown; message?: unknown };

  if (
    typeof record.status === "number" &&
    TRANSIENT_STATUS_CODES.has(record.status)
  ) {
    return true;
  }

  if (
    typeof record.code === "number" &&
    TRANSIENT_STATUS_CODES.has(record.code)
  ) {
    return true;
  }

  if (typeof record.message === "string") {
    return /\b(429|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|high demand/i.test(
      record.message
    );
  }

  return false;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Calls `ai.models.generateContent` across candidate Flash models in priority order,
 * waiting 1 second and falling back to the next model on transient 429, 503, or 504 errors.
 */
export async function generateWithFallback(
  ai: GoogleGenAI,
  params: Omit<GenerateContentParameters, "model">,
  models: readonly string[] = GEMINI_FLASH_MODELS
): Promise<GenerateContentResponse> {
  let lastError: unknown;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      return await ai.models.generateContent({
        ...params,
        model,
      });
    } catch (error) {
      lastError = error;
      const hasFallback = i < models.length - 1;

      if (hasFallback && isTransientGeminiError(error)) {
        console.warn(
          `[Gemini] Transient error on model "${model}", waiting 1s before falling back to "${models[i + 1]}"...`,
          error instanceof Error ? error.message : error
        );
        await wait(1000);
        continue;
      }

      throw error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("All candidate Gemini Flash models failed.");
}
