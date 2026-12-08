import { NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";
import { generateWithFallback } from "@/lib/gemini";
import { predictDifficultyFromPrompt } from "@/lib/nlp-recommender";
import { createClient } from "@/lib/supabase/server";
import type {
  ExtractedTopic,
  QuizDifficulty,
  QuizQuestion,
  QuizQuestionCount,
} from "@/types/study";

const DIAGNOSTIC_MODELS = ["gemini-3.5-flash", "gemini-3.5-flash-lite"] as const;
const VALID_COUNTS: QuizQuestionCount[] = [5, 10, 15, 20];
const VALID_DIFFICULTIES: QuizDifficulty[] = ["Easy", "Medium", "Hard"];

interface DiagnosticQuizRequestBody {
  userPrompt: string;
  predictedDifficulty?: QuizDifficulty;
  questionCount: QuizQuestionCount;
}

interface RawDiagnosticTopic {
  id: string;
  title: string;
  summary: string;
  keyConcepts?: string[];
  sourceReference: string;
}

interface RawDiagnosticQuestion {
  id: string;
  topicId: string;
  topicTitle: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourceReference: string;
}

interface GeminiDiagnosticPayload {
  studyPathTitle: string;
  topics: RawDiagnosticTopic[];
  questions: RawDiagnosticQuestion[];
}

const DIAGNOSTIC_QUIZ_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    studyPathTitle: {
      type: Type.STRING,
      description:
        "Concise academic title for this diagnostic study quiz in English.",
    },
    topics: {
      type: Type.ARRAY,
      description:
        "3 to 6 core academic study topics tailored to the learner's prompt.",
      items: {
        type: Type.OBJECT,
        properties: {
          id: {
            type: Type.STRING,
            description: "Unique slug or identifier for the topic, e.g. topic-1.",
          },
          title: {
            type: Type.STRING,
            description: "Clear academic topic title in English.",
          },
          summary: {
            type: Type.STRING,
            description:
              "2 concise academic sentences summarizing what this topic covers.",
          },
          keyConcepts: {
            type: Type.ARRAY,
            description: "2 to 4 key academic concepts covered in this topic.",
            items: { type: Type.STRING },
          },
          sourceReference: {
            type: Type.STRING,
            description:
              "Academic module or concept reference, e.g. 'Module 1: Core Definitions'.",
          },
        },
        required: [
          "id",
          "title",
          "summary",
          "keyConcepts",
          "sourceReference",
        ],
      },
    },
    questions: {
      type: Type.ARRAY,
      description:
        "Academic multiple-choice diagnostic questions aligned with the generated topics.",
      items: {
        type: Type.OBJECT,
        properties: {
          id: {
            type: Type.STRING,
            description: "Unique question identifier, e.g. q-1, q-2.",
          },
          topicId: {
            type: Type.STRING,
            description: "Must exactly match one of the generated topic IDs.",
          },
          topicTitle: {
            type: Type.STRING,
            description: "Exact title of the matched topic.",
          },
          question: {
            type: Type.STRING,
            description:
              "Clear, unambiguous academic multiple-choice question in English.",
          },
          options: {
            type: Type.ARRAY,
            description: "Array of strictly 4 distinct answer choices in English.",
            items: { type: Type.STRING },
          },
          correctIndex: {
            type: Type.INTEGER,
            description:
              "Zero-based index (0, 1, 2, or 3) of the single correct option.",
          },
          explanation: {
            type: Type.STRING,
            description:
              "Detailed, student-friendly tutor-style explanation in English (3-5 sentences) structured into 3 short paragraphs separated by double newlines (\\n\\n): Core Concept (why the correct answer is right), Practical Example / Analogy (a concrete real-world example or analogy), and Why Other Options Are Incorrect (why the main distractors are wrong).",
          },
          sourceReference: {
            type: Type.STRING,
            description:
              "Academic concept or curriculum reference, e.g. 'Topic 2: Asymptotic Analysis'.",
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
  required: ["studyPathTitle", "topics", "questions"],
};

function buildDiagnosticPrompt(
  userPrompt: string,
  difficulty: QuizDifficulty,
  questionCount: QuizQuestionCount
): string {
  const difficultyGuidance: Record<QuizDifficulty, string> = {
    Easy: "Focus on introductory definitions, foundational terminology, intuitive conceptual checks, and beginner-friendly academic examples.",
    Medium:
      "Focus on university coursework comprehension, conceptual relationships, standard problem-solving, and midterm-level reasoning.",
    Hard: "Focus on advanced analytical synthesis, rigorous theoretical distinctions, multi-step problem solving, and seminar/research-level mastery.",
  };

  return `You are an expert university curriculum designer and academic exam author.
A student provided the following learning goal without uploading a document:
"${userPrompt}"

Target Difficulty: ${difficulty}
${difficultyGuidance[difficulty]}

Task:
1. Design 3 to 6 cohesive academic study topics tailored to the student's learning goal.
2. Generate exactly ${questionCount} multiple-choice diagnostic questions distributed evenly across those topics.

Strict Requirements:
- ALL output (studyPathTitle, topics, questions, options, explanations, and sourceReference) MUST be in English.
- Strictly academic focus (coursework, conceptual mastery, exam readiness, scientific/analytical reasoning). Do NOT include job interview prep, career coaching, or resume/behavioral questions.
- Every question MUST reference a valid "topicId" from your generated "topics" list and its matching "topicTitle".
- Every question MUST have strictly 4 distinct concrete options in "options".
- "correctIndex" MUST be 0, 1, 2, or 3.
- "explanation" MUST be a clear, encouraging, tutor-style academic explanation (3-5 sentences total) formatted into 3 distinct parts separated by double newlines (\\n\\n):
  - Core Concept: Explain in approachable, student-friendly language why the correct answer is right based on the academic topic (avoid dry single-sentence definitions).
  - Practical Example / Analogy: Give a brief, concrete real-world example or analogy to help the student grasp the concept intuitively.
  - Why Other Options Are Incorrect: Briefly explain why the main incorrect options (distractors) are wrong so the student avoids common misconceptions.`;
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
        { error: "Unauthorized. Please sign in to generate a diagnostic quiz." },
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

    const body = (await request.json()) as Partial<DiagnosticQuizRequestBody>;
    const userPrompt = body.userPrompt?.trim() ?? "";

    if (userPrompt.length < 5) {
      return NextResponse.json(
        {
          error:
            "Please enter a study goal or topic description (at least 5 characters).",
        },
        { status: 400 }
      );
    }

    if (userPrompt.length > 2000) {
      return NextResponse.json(
        { error: "Study prompt must be 2,000 characters or fewer." },
        { status: 400 }
      );
    }

    const questionCount = body.questionCount;
    if (!questionCount || !VALID_COUNTS.includes(questionCount)) {
      return NextResponse.json(
        { error: "Question count must be 5, 10, 15, or 20." },
        { status: 400 }
      );
    }

    const nlpInference = predictDifficultyFromPrompt(userPrompt);
    const predictedDifficulty: QuizDifficulty =
      body.predictedDifficulty &&
      VALID_DIFFICULTIES.includes(body.predictedDifficulty)
        ? body.predictedDifficulty
        : nlpInference.predictedDifficulty;

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });
    const prompt = buildDiagnosticPrompt(
      userPrompt,
      predictedDifficulty,
      questionCount
    );

    const aiResponse = await generateWithFallback(
      ai,
      {
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: DIAGNOSTIC_QUIZ_SCHEMA,
        },
      },
      DIAGNOSTIC_MODELS
    );

    const responseText = aiResponse.text;
    if (!responseText) {
      throw new Error("AI did not return a diagnostic quiz response.");
    }

    const parsed = JSON.parse(responseText) as GeminiDiagnosticPayload;
    const rawTopics = Array.isArray(parsed.topics) ? parsed.topics : [];
    const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];

    if (rawTopics.length === 0 || rawQuestions.length === 0) {
      throw new Error(
        "Unable to generate diagnostic topics and questions. Please refine your prompt and try again."
      );
    }

    const topics: ExtractedTopic[] = rawTopics.map((topic, index) => {
      const ref = topic.sourceReference?.trim() || `Topic ${index + 1}`;
      return {
        id: topic.id?.trim() || `topic-${index + 1}`,
        title: topic.title?.trim() || `Study Topic ${index + 1}`,
        summary: topic.summary?.trim() || "",
        key_concepts: Array.isArray(topic.keyConcepts)
          ? topic.keyConcepts.map((c) => String(c).trim()).filter(Boolean)
          : [],
        citations: [ref],
      };
    });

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

        const rawIdx = Number.isInteger(item.correctIndex)
          ? item.correctIndex
          : 0;
        const clampedIdx = (
          rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0
        ) as 0 | 1 | 2 | 3;

        return {
          id: item.id?.trim() || `diag-q-${index + 1}`,
          topic_id: matchedTopic.id,
          topic_title: matchedTopic.title,
          question: item.question?.trim() || `Question ${index + 1}`,
          options: normalizedOptions,
          correct_option_index: clampedIdx,
          explanation:
            item.explanation?.trim() ||
            "Review the core academic principles for this topic.",
          citation:
            item.sourceReference?.trim() ||
            matchedTopic.citations[0] ||
            matchedTopic.title,
        };
      });

    const title =
      parsed.studyPathTitle?.trim() || "Diagnostic Study Quiz";

    return NextResponse.json({
      title,
      difficulty: predictedDifficulty,
      topics,
      questions,
      nlpInference,
    });
  } catch (error) {
    console.error("[diagnostic-quiz] Error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred while generating the diagnostic quiz.",
      },
      { status: 500 }
    );
  }
}
