import { NextResponse } from "next/server";
import { createPartFromUri, GoogleGenAI, Type } from "@google/genai";
import { generateWithFallback } from "@/lib/gemini";
import { createClient } from "@/lib/supabase/server";
import type {
  ExtractedTopic,
  QuizDifficulty,
  QuizQuestion,
  QuizQuestionCount,
  SupportedDocumentType,
} from "@/types/study";

const VALID_COUNTS: QuizQuestionCount[] = [5, 10, 15, 20];
const VALID_DIFFICULTIES: QuizDifficulty[] = ["Easy", "Medium", "Hard"];

interface GenerateQuizRequestBody {
  fileName: string;
  fileType: SupportedDocumentType;
  geminiFileUri?: string;
  extractedText?: string;
  topics: ExtractedTopic[];
  questionCount: QuizQuestionCount;
  difficulty: QuizDifficulty;
}

interface RawGeminiQuestion {
  id: string;
  topicId: string;
  topicTitle: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourceReference: string;
}

interface GeminiQuizPayload {
  questions: RawGeminiQuestion[];
}

const QUIZ_GENERATION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      description: "Multiple-choice questions grounded in the study document.",
      items: {
        type: Type.OBJECT,
        properties: {
          id: {
            type: Type.STRING,
            description: "Unique question identifier, e.g. q-1, q-2.",
          },
          topicId: {
            type: Type.STRING,
            description: "Must exactly match one of the provided topic IDs.",
          },
          topicTitle: {
            type: Type.STRING,
            description: "Exact title of the matched topic.",
          },
          question: {
            type: Type.STRING,
            description: "Clear, unambiguous multiple-choice question in English.",
          },
          options: {
            type: Type.ARRAY,
            description: "Array of exactly 4 distinct answer options in English.",
            items: { type: Type.STRING },
          },
          correctIndex: {
            type: Type.INTEGER,
            description: "Zero-based index (0, 1, 2, or 3) of the correct option.",
          },
          explanation: {
            type: Type.STRING,
            description:
              "Detailed, student-friendly tutor-style explanation in English (3-5 sentences) structured into 3 short paragraphs separated by double newlines (\\n\\n): Core Concept (why the correct answer is right), Practical Example / Analogy (a concrete real-world example or analogy), and Why Other Options Are Incorrect (why the main distractors are wrong).",
          },
          sourceReference: {
            type: Type.STRING,
            description: "Exact page or slide citation, e.g. 'Page 14' or 'Slide 8'.",
          },
        },
        required: [
          "id",
          "topicId",
          "topicTitle",
          "question",
          "options",
          "correctIndex",
          "explanation",
          "sourceReference",
        ],
      },
    },
  },
  required: ["questions"],
};

function buildPrompt(
  fileName: string,
  topics: ExtractedTopic[],
  questionCount: QuizQuestionCount,
  difficulty: QuizDifficulty
): string {
  const topicList = topics
    .map(
      (topic) =>
        `- id: "${topic.id}" | title: "${topic.title}" | citation: "${
          topic.citations?.[0] ?? "Document"
        }" | summary: ${topic.summary}`
    )
    .join("\n");

  const difficultyGuidance: Record<QuizDifficulty, string> = {
    Easy: "Focus on foundational definitions, direct recall, and core facts explicitly stated in the document.",
    Medium:
      "Focus on conceptual understanding, relationships between ideas, and straightforward application.",
    Hard: "Focus on deeper analysis, synthesis across concepts, subtle distinctions, and scenario-based reasoning.",
  };

  return `You are an expert academic exam author. Generate exactly ${questionCount} multiple-choice questions in English based strictly on the provided study document ("${fileName}").

Difficulty Level: ${difficulty}
${difficultyGuidance[difficulty]}

Target Topics (generate questions ONLY for these topics, distributing questions across them as evenly as possible):
${topicList}

Strict Requirements:
1. ALL text (questions, options, explanations, and sourceReference) MUST be in English.
2. Generate exactly ${questionCount} questions.
3. Each question MUST have "topicId" matching one of the exact "id" values listed above and "topicTitle" matching its title.
4. Each question MUST have strictly 4 distinct options in "options" (no duplicate options, no "All of the above" / "None of the above" unless genuinely appropriate, prefer 4 concrete choices).
5. "correctIndex" MUST be 0, 1, 2, or 3 corresponding to the single correct option.
6. "explanation" MUST be a clear, encouraging, tutor-style explanation (3-5 sentences total) formatted into 3 distinct parts separated by double newlines (\\n\\n):
   - Core Concept: Explain in approachable, student-friendly language why the correct answer is right based on the document (avoid dry single-sentence definitions or verbatim copy-pasting).
   - Practical Example / Analogy: Give a brief, concrete real-world example or analogy to help the student grasp the concept intuitively.
   - Why Other Options Are Incorrect: Briefly explain why the main incorrect options (distractors) are wrong so the student avoids common misconceptions.
7. "sourceReference" MUST cite the exact page or slide number (e.g., "Page 14" or "Slide 8").`;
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
        { error: "Unauthorized. Please sign in to generate a quiz." },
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

    const body = (await request.json()) as Partial<GenerateQuizRequestBody>;
    const {
      fileName,
      geminiFileUri,
      extractedText,
      topics,
      questionCount,
      difficulty,
    } = body;

    if (!fileName || !Array.isArray(topics) || topics.length === 0) {
      return NextResponse.json(
        { error: "Missing required document name or selected topics." },
        { status: 400 }
      );
    }

    if (!questionCount || !VALID_COUNTS.includes(questionCount)) {
      return NextResponse.json(
        { error: "Question count must be 5, 10, 15, or 20." },
        { status: 400 }
      );
    }

    if (!difficulty || !VALID_DIFFICULTIES.includes(difficulty)) {
      return NextResponse.json(
        { error: "Difficulty must be Easy, Medium, or Hard." },
        { status: 400 }
      );
    }

    if (!geminiFileUri && !extractedText) {
      return NextResponse.json(
        {
          error:
            "Missing document context (geminiFileUri or extractedText). Please re-upload your document.",
        },
        { status: 400 }
      );
    }

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const prompt = buildPrompt(fileName, topics, questionCount, difficulty);

    const contents = geminiFileUri
      ? [createPartFromUri(geminiFileUri, "application/pdf"), prompt]
      : `${prompt}\n\nDocument Content:\n${extractedText}`;

    const aiResponse = await generateWithFallback(ai, {
      contents,
      config: {
        responseMimeType: "application/json",
        responseSchema: QUIZ_GENERATION_SCHEMA,
      },
    });

    const responseText = aiResponse.text;
    if (!responseText) {
      throw new Error("Gemini did not return any quiz questions.");
    }

    const parsed = JSON.parse(responseText) as GeminiQuizPayload;
    const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];

    if (rawQuestions.length === 0) {
      throw new Error("No quiz questions were generated. Please try again.");
    }

    const topicMap = new Map(topics.map((topic) => [topic.id, topic]));

    const questions: QuizQuestion[] = rawQuestions
      .slice(0, questionCount)
      .map((item, index) => {
        const matchedTopic =
          topicMap.get(item.topicId) ?? topics[index % topics.length];

        const rawOptions = Array.isArray(item.options)
          ? item.options.map((opt) => String(opt).trim()).filter(Boolean)
          : [];
        while (rawOptions.length < 4) {
          rawOptions.push(`Option ${rawOptions.length + 1}`);
        }
        const normalizedOptions: [string, string, string, string] = [
          rawOptions[0],
          rawOptions[1],
          rawOptions[2],
          rawOptions[3],
        ];

        const rawIdx = Number.isInteger(item.correctIndex) ? item.correctIndex : 0;
        const clampedIdx = (
          rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0
        ) as 0 | 1 | 2 | 3;

        return {
          id: item.id?.trim() || `q-${index + 1}`,
          topic_id: matchedTopic.id,
          topic_title: matchedTopic.title,
          question: item.question?.trim() || `Question ${index + 1}`,
          options: normalizedOptions,
          correct_option_index: clampedIdx,
          explanation:
            item.explanation?.trim() ||
            "Review the referenced section in your study document for details.",
          citation:
            item.sourceReference?.trim() ||
            matchedTopic.citations?.[0] ||
            "Document",
        };
      });

    return NextResponse.json({ questions });
  } catch (error) {
    console.error("[generate-quiz] Error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred while generating the quiz.",
      },
      { status: 500 }
    );
  }
}
