"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BrainCircuit,
  Loader2,
  Play,
  Sparkles,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { predictDifficultyFromPrompt } from "@/lib/nlp-recommender";
import type {
  ExtractedTopic,
  QuizDifficulty,
  QuizQuestion,
  QuizQuestionCount,
} from "@/types/study";

const PENDING_QUIZ_STORAGE_KEY = "studypulse_pending_quiz";
const DIAGNOSTIC_COUNTS: Extract<QuizQuestionCount, 5 | 10 | 15>[] = [
  5, 10, 15,
];
const DIFFICULTY_CLASSES: QuizDifficulty[] = ["Easy", "Medium", "Hard"];

interface SamplePromptOption {
  label: string;
  prompt: string;
}

const SAMPLE_PROMPTS: SamplePromptOption[] = [
  {
    label: "Basic Artificial Intelligence",
    prompt:
      "I am a beginner with no prior background in artificial intelligence, learning introductory foundational concepts from scratch.",
  },
  {
    label: "Intermediate Data Structures",
    prompt:
      "I already know the basics of data structures and want deeper practice questions for a university midterm exam.",
  },
  {
    label: "Advanced Cybersecurity",
    prompt:
      "Advanced level complex case studies in cybersecurity, with deep technical analysis and optimization for a university seminar assessment.",
  },
];

interface DiagnosticApiResponse {
  title: string;
  difficulty: QuizDifficulty;
  topics: ExtractedTopic[];
  questions: QuizQuestion[];
  error?: string;
}

function getDifficultyBadgeClass(difficulty: QuizDifficulty): string {
  switch (difficulty) {
    case "Easy":
      return "bg-emerald-600 text-white hover:bg-emerald-600";
    case "Medium":
      return "bg-amber-500 text-white hover:bg-amber-500";
    case "Hard":
      return "bg-rose-600 text-white hover:bg-rose-600";
  }
}

export function DiagnosticQuizWizard() {
  const router = useRouter();

  const [userPrompt, setUserPrompt] = useState("");
  const [questionCount, setQuestionCount] = useState<5 | 10 | 15>(10);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmedPrompt = userPrompt.trim();

  const nlpInference = useMemo(
    () => predictDifficultyFromPrompt(trimmedPrompt),
    [trimmedPrompt]
  );

  const handleGenerateDiagnostic = async () => {
    setError(null);

    if (trimmedPrompt.length < 5) {
      setError(
        "Please describe what you want to study (at least 5 characters) before generating a quiz."
      );
      return;
    }

    setIsGenerating(true);

    try {
      const response = await fetch("/api/diagnostic-quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userPrompt: trimmedPrompt,
          predictedDifficulty: nlpInference.predictedDifficulty,
          questionCount,
        }),
      });

      const data = (await response.json()) as DiagnosticApiResponse;

      if (
        !response.ok ||
        !Array.isArray(data.questions) ||
        data.questions.length === 0
      ) {
        throw new Error(
          data.error || "Failed to generate your diagnostic quiz."
        );
      }

      const topicSummaryText = data.topics
        .map(
          (topic) =>
            `${topic.title}: ${topic.summary} (${topic.key_concepts.join(", ")})`
        )
        .join("\n");

      const pendingPayload = {
        fileName: data.title,
        fileType: "AI_GUIDED_PATH" as const,
        documentType: "AI_GUIDED_PATH" as const,
        allTopics: data.topics,
        selectedTopics: data.topics,
        questionCount,
        difficulty: data.difficulty,
        extractedText: `Learning Goal: ${trimmedPrompt}\n\nTopics:\n${topicSummaryText}`,
        questions: data.questions,
        isRetrainMode: false,
        preparedAt: new Date().toISOString(),
      };

      try {
        window.sessionStorage.setItem(
          PENDING_QUIZ_STORAGE_KEY,
          JSON.stringify(pendingPayload)
        );
      } catch {
        // Ignore storage quota errors; navigate to /quiz.
      }

      router.push("/quiz");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "An unexpected error occurred while creating your diagnostic quiz."
      );
      setIsGenerating(false);
    }
  };

  const confidencePercent = Math.round(nlpInference.confidenceScore * 100);

  const probabilityBarColors: Record<QuizDifficulty, string> = {
    Easy: "bg-[#3674B5]",
    Medium: "bg-[#578FCA]",
    Hard: "bg-[#A1E3F9]",
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[62%_1fr]">
      {/* Left: AI Guided Diagnostic Path Card */}
      <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
        <CardHeader className="pb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="text-lg font-bold tracking-tight text-[#0F172A]">
                AI Guided Diagnostic Path
              </CardTitle>
              <CardDescription className="text-sm text-[#52657A]">
                Enter your focus area or pick a preset to generate targeted quiz
                questions.
              </CardDescription>
            </div>
            <Badge className="shrink-0 gap-1 rounded-full bg-[#D1F8EF] px-2.5 py-1 text-xs font-semibold text-[#3674B5] hover:bg-[#D1F8EF]">
              <Sparkles className="size-3" />
              Adaptive
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {error && (
            <Alert variant="destructive" className="rounded-xl">
              <AlertTriangle className="size-4" />
              <AlertTitle>Generation Error</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <Textarea
              id="diagnostic-prompt"
              value={userPrompt}
              onChange={(e) => setUserPrompt(e.target.value)}
              placeholder="Describe your major, current topic, and study goal..."
              rows={4}
              maxLength={2000}
              disabled={isGenerating}
              className="min-h-28 rounded-xl border-[#E2E8F0] bg-[#F4F8FB] px-4 py-3 text-sm text-[#0F172A] placeholder:text-[#52657A]/70 focus-visible:bg-white"
            />
            <div className="flex items-center justify-between text-xs text-[#52657A]">
              <span>Strictly academic focus — coursework, concepts, and quizzes</span>
              <span className="font-mono tabular-nums">{userPrompt.length}/2000</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <Label className="text-xs font-medium text-[#52657A]">
              Quick presets
            </Label>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_PROMPTS.map((sample) => (
                <Button
                  key={sample.label}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isGenerating}
                  className="h-8 rounded-full border-[#578FCA]/50 bg-white px-3.5 text-xs font-medium text-[#3674B5] hover:border-[#3674B5] hover:bg-[#D1F8EF]/40"
                  onClick={() => {
                    setError(null);
                    setUserPrompt(sample.prompt);
                  }}
                >
                  {sample.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="flex flex-col items-stretch justify-between gap-3 border-t border-[#E2E8F0] pt-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <Label className="text-xs font-semibold text-[#52657A]">
                Questions
              </Label>
              <RadioGroup
                value={String(questionCount)}
                onValueChange={(value) =>
                  setQuestionCount(Number(value) as 5 | 10 | 15)
                }
                className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#F4F8FB] p-1"
              >
                {DIAGNOSTIC_COUNTS.map((count) => (
                  <Label
                    key={count}
                    htmlFor={`diag-count-${count}`}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 font-mono text-xs font-semibold transition-all ${
                      questionCount === count
                        ? "bg-white text-[#3674B5] shadow-xs"
                        : "text-[#52657A] hover:text-[#0F172A]"
                    }`}
                  >
                    <RadioGroupItem
                      id={`diag-count-${count}`}
                      value={String(count)}
                      disabled={isGenerating}
                      className="sr-only"
                    />
                    <span>{count}</span>
                  </Label>
                ))}
              </RadioGroup>
            </div>

            <Button
              type="button"
              size="lg"
              className="h-11 w-full rounded-xl bg-[#3674B5] px-6 font-semibold text-white shadow-sm hover:bg-[#2B5D94] sm:w-auto"
              disabled={isGenerating || trimmedPrompt.length < 5}
              onClick={() => void handleGenerateDiagnostic()}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Generating Diagnostic Quiz...
                </>
              ) : (
                <>
                  <Play className="size-4" />
                  Generate Diagnostic Quiz →
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Right: Live NLP Difficulty Classifier Card */}
      <Card className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white pt-0 shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
        <div className="space-y-2.5 bg-[#D1F8EF] px-5 py-4">
          <div className="flex items-center gap-2 text-[#0F172A]">
            <BrainCircuit className="size-4 text-[#3674B5]" />
            <h3 className="text-sm font-bold tracking-tight">
              Live NLP Difficulty Classifier
            </h3>
          </div>
          <span className="inline-block rounded-md bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-[#52657A]">
            TF-IDF + LogReg
          </span>
        </div>

        <CardContent className="space-y-5 pt-5">
          <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F4F8FB]/70 p-3.5">
            <p className="text-xs font-medium text-[#52657A]">
              Predicted Difficulty
            </p>
            <div className="flex items-center justify-between gap-2">
              <Badge
                className={`rounded-full px-3 py-1 text-xs font-semibold ${getDifficultyBadgeClass(
                  nlpInference.predictedDifficulty
                )}`}
              >
                {nlpInference.predictedDifficulty}
              </Badge>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-white px-2.5 py-1 font-mono text-xs font-semibold text-[#0F172A]">
                <span className="size-1.5 rounded-full bg-[#3674B5]" />
                {confidencePercent}% Confidence
              </span>
            </div>
          </div>

          <div className="space-y-3">
            {DIFFICULTY_CLASSES.map((label) => {
              const probPercent = Math.round(
                (nlpInference.probabilities[label] ?? 0) * 100
              );
              return (
                <div key={label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0F172A]">{label}</span>
                    <span className="font-mono font-medium text-[#52657A] tabular-nums">
                      {probPercent}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#E9F1F8]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${probabilityBarColors[label]}`}
                      style={{ width: `${probPercent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-1 border-t border-[#E2E8F0] pt-3 text-[11px] text-[#52657A]">
            <p className="flex items-center justify-between">
              <span>Model Test Accuracy</span>
              <span className="font-mono font-semibold text-[#0F172A]">
                {nlpInference.modelAccuracy}%
              </span>
            </p>
            {trimmedPrompt.length === 0 && (
              <p className="pt-1 italic text-[#52657A]/80">
                Enter your study goal or select a preset to run live feature
                extraction.
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
