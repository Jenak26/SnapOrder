import { type NextRequest } from "next/server";
import type {
  AnalyzeImageResult,
  AnalyzeResponse,
  AnalyzeError,
  MatchResult,
} from "@/app/_lib/types";
import { generateRecommendations } from "@/app/_lib/mockRestaurants";
import { isLiveMode } from "@/app/_lib/swiggy/config";
import { GoogleGenAI } from "@google/genai";

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const GEMINI_VISION_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];

function isRetryableGeminiError(error: unknown) {
  const status = (error as { status?: number })?.status;
  const message =
    error instanceof Error ? error.message : JSON.stringify(error ?? "");

  return (
    status === 429 ||
    status === 503 ||
    message.includes("RESOURCE_EXHAUSTED") ||
    message.includes("UNAVAILABLE") ||
    message.includes("high demand")
  );
}

/**
 * POST /api/analyze-image
 *
 * Accepts multipart/form-data with a single "image" field.
 * Validates type + size, then calls Gemini API for real image recognition.
 */
export async function POST(request: NextRequest): Promise<Response> {
  try {
    const formData = await request.formData();
    const file = formData.get("image");
    

    // ── Validation ───────────────────────────────────────
    if (!file || !(file instanceof File)) {
      return Response.json(
        { success: false, error: "No image file provided." } satisfies AnalyzeError,
        { status: 400 }
      );
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return Response.json(
        {
          success: false,
          error: `Unsupported file type "${file.type}". Use JPG, PNG, or WebP.`,
        } satisfies AnalyzeError,
        { status: 400 }
      );
    }

    if (file.size > MAX_SIZE) {
      return Response.json(
        {
          success: false,
          error: `File too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Max 10 MB.`,
        } satisfies AnalyzeError,
        { status: 400 }
      );
    }

    // Check for API Key
    if (!process.env.GEMINI_API_KEY) {
      console.error("GEMINI_API_KEY is missing from environment variables");
      return Response.json(
        { success: false, error: "Server configuration error: Missing API Key." } satisfies AnalyzeError,
        { status: 500 }
      );
    }

    // ── Call Gemini AI ───────────────────────────────────
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    
    // Convert File to Base64
    const arrayBuffer = await file.arrayBuffer();
    const base64Data = Buffer.from(arrayBuffer).toString("base64");

    const prompt = `You are an expert food identification AI. Analyze this image and return a strict JSON response.
If the image contains food, identify the dish and return:
{
  "dish_name": "Name of the dish (e.g. Masala Dosa, Sushi, Tiramisu, Dal Rice)",
  "cuisine": "Cuisine type (e.g. South Indian, Japanese, Italian, North Indian)",
  "confidence": <number between 0 and 1>,
  "search_query": "A good search query to find this food near me (e.g. 'masala dosa near me')"
}
Optimize for accurate identification of both Indian and global foods.
If the image does NOT contain food, return EXACTLY:
{
  "dish_name": "Not Food",
  "cuisine": "Unknown",
  "confidence": 0,
  "search_query": ""
}`;

    let aiResponse: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
    let lastGeminiError: unknown;

    for (const model of GEMINI_VISION_MODELS) {
      try {
        aiResponse = await ai.models.generateContent({
          model,
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    data: base64Data,
                    mimeType: file.type,
                  },
                },
                {
                  text: prompt,
                },
              ],
            },
          ],
          config: {
            responseMimeType: "application/json",
          },
        });
        break;
      } catch (error) {
        lastGeminiError = error;
        console.warn(`[analyze-image] ${model} failed`, error);

        if (!isRetryableGeminiError(error)) {
          throw error;
        }
      }
    }

    if (!aiResponse) {
      throw lastGeminiError instanceof Error
        ? lastGeminiError
        : new Error("Gemini image analysis failed");
    }

    // `text` is a getter property in @google/genai v1.x, not a method
    const jsonText = aiResponse.text;
    if (!jsonText) {
      throw new Error("Empty response from Gemini API");
    }

    let aiResult: Record<string, unknown>;
    try {
      aiResult = JSON.parse(jsonText);
    } catch {
      console.error("[analyze-image] Failed to parse Gemini response:", jsonText);
      throw new Error("Gemini returned invalid JSON");
    }

    // Handle non-food images gracefully
    if (
      aiResult.dish_name === "Not Food" ||
      aiResult.confidence === 0 ||
      !aiResult.dish_name
    ) {
      return Response.json(
        {
          success: false,
          error: "We couldn't detect any food in this image. Please try another photo.",
        } satisfies AnalyzeError,
        { status: 400 }
      );
    }

    // Map the result to our expected type with safe fallbacks
    const analysis: AnalyzeImageResult = {
      dish_name: String(aiResult.dish_name),
      cuisine: String(aiResult.cuisine ?? "Unknown"),
      confidence: Number(aiResult.confidence) || 0.5,
      search_query: String(aiResult.search_query ?? `${aiResult.dish_name} near me`),
    };

    // Live results come from /api/search, once there's an address to search from.
    if (isLiveMode()) {
      return Response.json({ success: true, analysis, results: [] } satisfies AnalyzeResponse);
    }

    const demoPrices: Record<string, number> = { "₹": 149, "₹₹": 349, "₹₹₹": 499 };
    const results: MatchResult[] = generateRecommendations(
      analysis.dish_name,
      analysis.dish_name
    ).map((r, i) => ({
      name: r.popular,
      restaurant: r.name,
      distance: r.distance,
      price: `₹${demoPrices[r.priceRange] ?? 299}`,
      match: 95 - i * 5,
      rating: r.rating,
      deliveryTime: r.deliveryTime,
      image: r.image,
    }));

    const response: AnalyzeResponse = {
      success: true,
      analysis,
      results,
    };

    return Response.json(response);
  } catch (err) {
    console.error("[analyze-image]", err);
    return Response.json(
      { success: false, error: "Failed to analyze image. Please try again." } satisfies AnalyzeError,
      { status: 500 }
    );
  }
}
