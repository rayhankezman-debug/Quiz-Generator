import { NextResponse } from "next/server";
import { createPartFromUri, GoogleGenAI, Type } from "@google/genai";
import { generateWithFallback } from "@/lib/gemini";
import { extractDocxText, extractPptxText } from "@/lib/parsers";
import { createClient } from "@/lib/supabase/server";
import type { ExtractedTopic, SupportedDocumentType } from "@/types/study";

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50MB
const SUPPORTED_EXTENSIONS: SupportedDocumentType[] = ["pdf", "docx", "pptx"];

interface RawGeminiTopic {
  id: string;
  title: string;
  summary: string;
  sourceReference: string;
  keyConcepts?: string[];
}

interface GeminiTopicsPayload {
  topics: RawGeminiTopic[];
}

export interface ExtractedTopicResponseItem extends ExtractedTopic {
  sourceReference: string;
}

function getFileExtension(fileName: string): SupportedDocumentType | null {
  const parts = fileName.toLowerCase().split(".");
  if (parts.length < 2) return null;
  const ext = parts.pop() as string;
  return SUPPORTED_EXTENSIONS.includes(ext as SupportedDocumentType)
    ? (ext as SupportedDocumentType)
    : null;
}

const TOPIC_EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    topics: {
      type: Type.ARRAY,
      description: "5 to 10 key study topics extracted from the document.",
      items: {
        type: Type.OBJECT,
        properties: {
          id: {
            type: Type.STRING,
            description: "Unique slug or identifier for the topic, e.g. topic-1.",
          },
          title: {
            type: Type.STRING,
            description: "Clear, concise topic title in English.",
          },
          summary: {
            type: Type.STRING,
            description: "2 to 3 concise sentences summarizing the topic in English.",
          },
          sourceReference: {
            type: Type.STRING,
            description: "Exact page or slide citation, e.g. 'Page 4' or 'Slide 8'.",
          },
          keyConcepts: {
            type: Type.ARRAY,
            description: "2 to 5 key concepts or terms covered in this topic.",
            items: { type: Type.STRING },
          },
        },
        required: ["id", "title", "summary", "sourceReference", "keyConcepts"],
      },
    },
  },
  required: ["topics"],
};

const SYSTEM_PROMPT = `You are an expert academic study assistant. Analyze the provided study document and extract 5 to 10 key topics in English.
Rules:
- ALL output (titles, summaries, key concepts, and source references) MUST be in English.
- Each topic must have a unique id (e.g., "topic-1", "topic-2"), a clear title, a 2-3 sentence summary, 2-5 key concepts, and an accurate sourceReference (e.g., "Page 4" for PDFs, "Slide 8" for PowerPoint presentations, or "Section 2" / "Document Body" for Word documents).`;

async function waitForActiveGeminiFile(
  ai: GoogleGenAI,
  fileName: string,
  maxAttempts = 40,
  delayMs = 1500
) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const fileInfo = await ai.files.get({ name: fileName });
    if (fileInfo.state === "ACTIVE") {
      return fileInfo;
    }
    if (fileInfo.state === "FAILED") {
      throw new Error(
        fileInfo.error?.message || "Gemini file processing failed for this PDF."
      );
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  throw new Error(
    "Timed out waiting for Gemini to finish processing the uploaded PDF."
  );
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Unauthorized. Please sign in to extract topics." },
        { status: 401 }
      );
    }

    const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
    if (!geminiApiKey) {
      return NextResponse.json(
        { error: "Server configuration error: GEMINI_API_KEY is missing." },
        { status: 500 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "No file was uploaded. Please select a .pdf, .docx, or .pptx file." },
        { status: 400 }
      );
    }

    const documentType = getFileExtension(file.name);
    if (!documentType) {
      return NextResponse.json(
        {
          error:
            "Unsupported file format. Please upload a .pdf, .docx, or .pptx document.",
        },
        { status: 400 }
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        { error: "The uploaded file is empty." },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: "File exceeds the 50MB size limit." },
        { status: 400 }
      );
    }

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });

    let responseText: string | undefined;
    let geminiFileUri: string | undefined;
    let extractedText: string | undefined;

    if (documentType === "pdf") {
      const pdfBlob = new Blob([await file.arrayBuffer()], {
        type: "application/pdf",
      });

      const uploadedFile = await ai.files.upload({
        file: pdfBlob,
        config: {
          mimeType: "application/pdf",
          displayName: file.name,
        },
      });

      if (!uploadedFile.name) {
        throw new Error("Gemini file upload did not return a file identifier.");
      }

      const activeFile = await waitForActiveGeminiFile(ai, uploadedFile.name);
      if (!activeFile.uri) {
        throw new Error("Active Gemini file did not include a file URI.");
      }

      geminiFileUri = activeFile.uri;

      const aiResponse = await generateWithFallback(ai, {
        contents: [
          createPartFromUri(
            activeFile.uri,
            activeFile.mimeType ?? "application/pdf"
          ),
          `${SYSTEM_PROMPT}\n\nExtract 5 to 10 key topics from this PDF document (${file.name}), citing exact page numbers.`,
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: TOPIC_EXTRACTION_SCHEMA,
        },
      });

      responseText = aiResponse.text;
    } else {
      const buffer = Buffer.from(await file.arrayBuffer());
      extractedText =
        documentType === "docx"
          ? await extractDocxText(buffer)
          : await extractPptxText(buffer);

      if (!extractedText.trim()) {
        return NextResponse.json(
          {
            error:
              "No readable text could be extracted from this document. Please check the file and try again.",
          },
          { status: 422 }
        );
      }

      const aiResponse = await generateWithFallback(ai, {
        contents: `${SYSTEM_PROMPT}\n\nDocument Name: ${file.name}\nDocument Type: ${documentType.toUpperCase()}\n\nContent:\n${extractedText}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: TOPIC_EXTRACTION_SCHEMA,
        },
      });

      responseText = aiResponse.text;
    }

    if (!responseText) {
      throw new Error("Gemini did not return any topic extraction output.");
    }

    const parsed = JSON.parse(responseText) as GeminiTopicsPayload;
    const rawTopics = Array.isArray(parsed.topics) ? parsed.topics : [];

    if (rawTopics.length === 0) {
      throw new Error("No topics could be extracted from this document.");
    }

    const topics: ExtractedTopicResponseItem[] = rawTopics.map((topic, index) => {
      const sourceReference = topic.sourceReference?.trim() || "Document";
      return {
        id: topic.id?.trim() || `topic-${index + 1}`,
        title: topic.title?.trim() || `Topic ${index + 1}`,
        summary: topic.summary?.trim() || "",
        key_concepts: Array.isArray(topic.keyConcepts) ? topic.keyConcepts : [],
        citations: [sourceReference],
        sourceReference,
      };
    });

    return NextResponse.json({
      documentName: file.name,
      documentType,
      topics,
      ...(geminiFileUri ? { geminiFileUri } : {}),
      ...(extractedText ? { extractedText } : {}),
    });
  } catch (error) {
    console.error("[extract-topics] Error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred while extracting topics.",
      },
      { status: 500 }
    );
  }
}
