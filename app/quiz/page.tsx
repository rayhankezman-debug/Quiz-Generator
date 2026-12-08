"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  RotateCcw,
  Sparkles,
  XCircle,
  Zap,
} from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createClient } from "@/lib/supabase/client";
import type {
  ExtractedTopic,
  QuizConfig,
  QuizDifficulty,
  QuizDocumentType,
  QuizQuestion,
  QuizQuestionCount,
  QuizSessionHistory,
  TopicPerformance,
  UserProfile,
} from "@/types/study";

const PENDING_QUIZ_STORAGE_KEY = "studypulse_pending_quiz";
const OPTION_LETTERS = ["A", "B", "C", "D"] as const;
const VALID_QUESTION_COUNTS: QuizQuestionCount[] = [5, 10, 15, 20];
const VALID_DIFFICULTIES: QuizDifficulty[] = ["Easy", "Medium", "Hard"];

function normalizeQuestionCount(value: unknown): QuizQuestionCount {
  return VALID_QUESTION_COUNTS.includes(value as QuizQuestionCount)
    ? (value as QuizQuestionCount)
    : 10;
}

function normalizeDifficulty(value: unknown): QuizDifficulty {
  return VALID_DIFFICULTIES.includes(value as QuizDifficulty)
    ? (value as QuizDifficulty)
    : "Medium";
}

function readStoredSourceContext(
  fileName: string,
  fileType: QuizDocumentType
): Pick<PendingQuizPayload, "geminiFileUri" | "extractedText"> {
  try {
    const rawStored = window.sessionStorage.getItem(PENDING_QUIZ_STORAGE_KEY);
    if (!rawStored) return {};

    const parsed = JSON.parse(rawStored) as Partial<PendingQuizPayload>;
    if (parsed.fileName !== fileName || parsed.fileType !== fileType) {
      return {};
    }

    return {
      ...(parsed.geminiFileUri ? { geminiFileUri: parsed.geminiFileUri } : {}),
      ...(parsed.extractedText ? { extractedText: parsed.extractedText } : {}),
    };
  } catch {
    return {};
  }
}

interface PendingQuizPayload {
  fileName: string;
  fileType: QuizDocumentType;
  documentType?: QuizDocumentType;
  allTopics?: ExtractedTopic[];
  selectedTopics: ExtractedTopic[];
  questionCount: QuizQuestionCount;
  difficulty: QuizDifficulty;
  geminiFileUri?: string;
  extractedText?: string;
  questions?: QuizQuestion[];
  isRetrainMode?: boolean;
  preparedAt?: string;
}

interface EvaluationResult {
  score: number;
  totalQuestions: number;
  accuracyPercentage: number;
  topicPerformance: TopicPerformance[];
  weakTopicIds: string[];
}

function evaluateQuiz(
  questions: QuizQuestion[],
  userAnswers: Record<string, number>
): EvaluationResult {
  let score = 0;
  const topicBuckets = new Map<
    string,
    { topic_title: string; correct_count: number; total_count: number }
  >();

  for (const q of questions) {
    const selected = userAnswers[q.id];
    const isCorrect = selected === q.correct_option_index;
    if (isCorrect) score += 1;

    const existing = topicBuckets.get(q.topic_id);
    if (existing) {
      existing.total_count += 1;
      if (isCorrect) existing.correct_count += 1;
    } else {
      topicBuckets.set(q.topic_id, {
        topic_title: q.topic_title,
        correct_count: isCorrect ? 1 : 0,
        total_count: 1,
      });
    }
  }

  const totalQuestions = questions.length;
  const accuracyPercentage =
    totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 0;

  const topicPerformance: TopicPerformance[] = Array.from(
    topicBuckets.entries()
  ).map(([topic_id, bucket]) => {
    const accuracy =
      bucket.total_count > 0
        ? Math.round((bucket.correct_count / bucket.total_count) * 100)
        : 0;
    return {
      topic_id,
      topic_title: bucket.topic_title,
      correct_count: bucket.correct_count,
      total_count: bucket.total_count,
      accuracy,
      needs_review: accuracy < 70,
    };
  });

  const weakTopicIds = topicPerformance
    .filter((topic) => topic.needs_review)
    .map((topic) => topic.topic_id);

  return {
    score,
    totalQuestions,
    accuracyPercentage,
    topicPerformance,
    weakTopicIds,
  };
}

function QuizPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("sessionId")?.trim() || null;

  const [profile, setProfile] = useState<Pick<
    UserProfile,
    "id" | "email" | "full_name"
  > | null>(null);
  const [payload, setPayload] = useState<PendingQuizPayload | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [isGenerating, setIsGenerating] = useState(true);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [isHistoricalReview, setIsHistoricalReview] = useState(false);

  // Phase A: Exam simulation state
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userAnswers, setUserAnswers] = useState<Record<string, number>>({});
  const [isSubmitDialogOpen, setIsSubmitDialogOpen] = useState(false);

  // Phase B: Results & review state
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const [isSavingSession, setIsSavingSession] = useState(false);
  const [saveWarning, setSaveWarning] = useState<string | null>(null);
  const [retrainError, setRetrainError] = useState<string | null>(null);
  const [isRetraining, setIsRetraining] = useState(false);

  const requestGeneratedQuestions = useCallback(
    async (quizPayload: PendingQuizPayload) => {
      const response = await fetch("/api/generate-quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: quizPayload.fileName,
          fileType: quizPayload.fileType,
          geminiFileUri: quizPayload.geminiFileUri,
          extractedText: quizPayload.extractedText,
          topics: quizPayload.selectedTopics,
          questionCount: quizPayload.questionCount,
          difficulty: quizPayload.difficulty,
        }),
      });

      const data = (await response.json()) as {
        questions?: QuizQuestion[];
        error?: string;
      };

      if (!response.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
        throw new Error(data.error || "Failed to generate quiz questions.");
      }

      return data.questions;
    },
    []
  );

  useEffect(() => {
    let cancelled = false;

    async function initializeQuiz() {
      setIsGenerating(true);
      setGenerationError(null);

      try {
        const supabase = createClient();
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (cancelled) return;

        if (userError || !user) {
          router.replace("/login");
          return;
        }

        const { data: profileData } = await supabase
          .from("profiles")
          .select("id, email, full_name")
          .eq("id", user.id)
          .single();

        if (cancelled) return;

        if (profileData) {
          setProfile(
            profileData as Pick<UserProfile, "id" | "email" | "full_name">
          );
        } else {
          setProfile({
            id: user.id,
            email: user.email ?? "",
            full_name: (user.user_metadata?.full_name as string | undefined) ?? null,
          });
        }

        if (sessionId) {
          const { data: sessionRow, error: sessionError } = await supabase
            .from("quiz_sessions")
            .select("*")
            .eq("id", sessionId)
            .eq("user_id", user.id)
            .single();

          if (cancelled) return;

          if (sessionError || !sessionRow) {
            throw new Error(
              "Could not find that quiz session in your study history."
            );
          }

          const savedSession = sessionRow as QuizSessionHistory;
          const savedQuestions = Array.isArray(savedSession.questions)
            ? savedSession.questions
            : [];
          const savedAnswers =
            savedSession.user_answers &&
            typeof savedSession.user_answers === "object"
              ? savedSession.user_answers
              : {};
          const savedTopics = Array.isArray(savedSession.extracted_topics)
            ? savedSession.extracted_topics
            : [];
          const savedConfig = (savedSession.quiz_config ??
            {}) as Partial<QuizConfig>;

          const computedEval = evaluateQuiz(savedQuestions, savedAnswers);
          const topicPerformance =
            Array.isArray(savedSession.topic_performance) &&
            savedSession.topic_performance.length > 0
              ? savedSession.topic_performance
              : computedEval.topicPerformance;
          const weakTopicIds = Array.isArray(savedSession.weak_topic_ids)
            ? savedSession.weak_topic_ids
            : topicPerformance
                .filter((topic) => topic.needs_review || topic.accuracy < 70)
                .map((topic) => topic.topic_id);

          const totalQuestions =
            typeof savedSession.total_questions === "number" &&
            savedSession.total_questions > 0
              ? savedSession.total_questions
              : savedQuestions.length;
          const score =
            typeof savedSession.score === "number"
              ? savedSession.score
              : computedEval.score;
          const accuracyPercentage =
            typeof savedSession.accuracy_percentage === "number"
              ? Math.round(savedSession.accuracy_percentage)
              : totalQuestions > 0
                ? Math.round((score / totalQuestions) * 100)
                : 0;

          const selectedTopicIds = Array.isArray(savedConfig.selected_topic_ids)
            ? savedConfig.selected_topic_ids
            : [];
          const matchedSelectedTopics =
            selectedTopicIds.length > 0
              ? savedTopics.filter((topic) =>
                  selectedTopicIds.includes(topic.id)
                )
              : savedTopics;

          const fallbackTopics: ExtractedTopic[] =
            matchedSelectedTopics.length > 0
              ? matchedSelectedTopics
              : savedTopics.length > 0
                ? savedTopics
                : topicPerformance.map((topic) => ({
                    id: topic.topic_id,
                    title: topic.topic_title,
                    summary: `Saved study topic: ${topic.topic_title}.`,
                    key_concepts: [],
                    citations: [],
                  }));

          const storedSourceContext = readStoredSourceContext(
            savedSession.document_name,
            savedSession.document_type
          );

          setPayload({
            fileName: savedSession.document_name,
            fileType: savedSession.document_type,
            allTopics:
              savedTopics.length > 0 ? savedTopics : fallbackTopics,
            selectedTopics: fallbackTopics,
            questionCount: normalizeQuestionCount(savedConfig.question_count),
            difficulty: normalizeDifficulty(savedConfig.difficulty),
            ...storedSourceContext,
            isRetrainMode: Boolean(savedConfig.is_retrain_mode),
          });
          setQuestions(savedQuestions);
          setUserAnswers(savedAnswers);
          setEvaluation({
            score,
            totalQuestions,
            accuracyPercentage,
            topicPerformance,
            weakTopicIds,
          });
          setIsHistoricalReview(true);
          setIsSavingSession(false);
          setSaveWarning(null);
          setRetrainError(null);
          return;
        }

        const rawStored = window.sessionStorage.getItem(PENDING_QUIZ_STORAGE_KEY);
        if (!rawStored) {
          router.replace("/");
          return;
        }

        const parsedPayload = JSON.parse(rawStored) as PendingQuizPayload;
        const resolvedDocType =
          parsedPayload.documentType ?? parsedPayload.fileType;
        const isGuidedDiagnostic =
          resolvedDocType === "AI_GUIDED_PATH" &&
          Array.isArray(parsedPayload.questions) &&
          parsedPayload.questions.length > 0;

        if (
          !parsedPayload?.fileName ||
          !Array.isArray(parsedPayload.selectedTopics) ||
          parsedPayload.selectedTopics.length === 0 ||
          (!isGuidedDiagnostic &&
            !parsedPayload.geminiFileUri &&
            !parsedPayload.extractedText)
        ) {
          router.replace("/");
          return;
        }

        if (cancelled) return;
        setIsHistoricalReview(false);
        setEvaluation(null);
        setUserAnswers({});
        setCurrentIndex(0);
        setPayload(parsedPayload);

        if (isGuidedDiagnostic && parsedPayload.questions) {
          setQuestions(parsedPayload.questions);
          return;
        }

        const generated = await requestGeneratedQuestions(parsedPayload);
        if (cancelled) return;

        setQuestions(generated);
      } catch (err) {
        if (!cancelled) {
          setGenerationError(
            err instanceof Error
              ? err.message
              : sessionId
                ? "Unable to load your saved quiz session. Please return to the workspace and try again."
                : "Unable to generate your quiz. Please return to the workspace and try again."
          );
        }
      } finally {
        if (!cancelled) {
          setIsGenerating(false);
        }
      }
    }

    void initializeQuiz();

    return () => {
      cancelled = true;
    };
  }, [requestGeneratedQuestions, router, sessionId]);

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    if (evaluation) return;
    setUserAnswers((prev) => ({
      ...prev,
      [questionId]: optionIndex,
    }));
  };

  const finalizeAndSaveQuiz = async () => {
    if (!payload || questions.length === 0) return;

    setIsSubmitDialogOpen(false);
    const result = evaluateQuiz(questions, userAnswers);
    setEvaluation(result);
    setSaveWarning(null);
    setIsSavingSession(true);

    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        throw new Error("Your session expired. Results are displayed below, but could not be saved.");
      }

      const now = new Date().toISOString();
      const { error: insertError } = await supabase.from("quiz_sessions").insert({
        user_id: user.id,
        document_name: payload.fileName,
        document_type: payload.documentType ?? payload.fileType,
        extracted_topics: payload.allTopics ?? payload.selectedTopics,
        quiz_config: {
          question_count: payload.questionCount,
          difficulty: payload.difficulty,
          selected_topic_ids: payload.selectedTopics.map((t) => t.id),
          is_retrain_mode: Boolean(payload.isRetrainMode),
        },
        questions,
        user_answers: userAnswers,
        score: result.score,
        total_questions: result.totalQuestions,
        accuracy_percentage: result.accuracyPercentage,
        topic_performance: result.topicPerformance,
        weak_topic_ids: result.weakTopicIds,
        completed_at: now,
      });

      if (insertError) {
        throw new Error(insertError.message);
      }
    } catch (err) {
      setSaveWarning(
        err instanceof Error
          ? `Quiz evaluated, but saving session history failed: ${err.message}`
          : "Quiz evaluated, but saving session history failed."
      );
    } finally {
      setIsSavingSession(false);
    }
  };

  const handleSubmitClick = () => {
    const answeredCount = Object.keys(userAnswers).length;
    if (answeredCount < questions.length) {
      setIsSubmitDialogOpen(true);
      return;
    }
    void finalizeAndSaveQuiz();
  };

  const handleRetrainWeakTopics = async () => {
    if (!payload || !evaluation || evaluation.weakTopicIds.length === 0) return;

    setRetrainError(null);

    const sourceTopics = payload.allTopics ?? payload.selectedTopics;
    const matchedWeakTopics = sourceTopics.filter((topic) =>
      evaluation.weakTopicIds.includes(topic.id)
    );
    const weakTopics: ExtractedTopic[] =
      matchedWeakTopics.length > 0
        ? matchedWeakTopics
        : evaluation.topicPerformance
            .filter((topic) => evaluation.weakTopicIds.includes(topic.topic_id))
            .map((topic) => ({
              id: topic.topic_id,
              title: topic.topic_title,
              summary: `Targeted review for ${topic.topic_title}.`,
              key_concepts: [],
              citations: [],
            }));

    if (weakTopics.length === 0) return;

    const storedContext = readStoredSourceContext(
      payload.fileName,
      payload.fileType
    );
    const geminiFileUri = payload.geminiFileUri || storedContext.geminiFileUri;
    const extractedText = payload.extractedText || storedContext.extractedText;

    if (!geminiFileUri && !extractedText) {
      setRetrainError(
        `Original source content for "${payload.fileName}" is no longer available in this browser session. Please return to the Study Workspace and re-upload the document to retrain your weak topics.`
      );
      return;
    }

    const retrainPayload: PendingQuizPayload = {
      fileName: payload.fileName,
      fileType: payload.fileType,
      allTopics: sourceTopics,
      selectedTopics: weakTopics,
      questionCount: normalizeQuestionCount(payload.questionCount),
      difficulty: normalizeDifficulty(payload.difficulty),
      ...(geminiFileUri ? { geminiFileUri } : {}),
      ...(extractedText ? { extractedText } : {}),
      isRetrainMode: true,
      preparedAt: new Date().toISOString(),
    };

    try {
      window.sessionStorage.setItem(
        PENDING_QUIZ_STORAGE_KEY,
        JSON.stringify(retrainPayload)
      );
    } catch {
      // Ignore storage quota errors.
    }

    setIsHistoricalReview(false);
    setEvaluation(null);
    setUserAnswers({});
    setCurrentIndex(0);
    setSaveWarning(null);
    setGenerationError(null);
    setPayload(retrainPayload);
    setQuestions([]);
    setIsRetraining(true);

    try {
      const generated = await requestGeneratedQuestions(retrainPayload);
      setQuestions(generated);
    } catch (err) {
      setGenerationError(
        err instanceof Error
          ? err.message
          : "Unable to generate a retraining quiz for weak topics."
      );
    } finally {
      setIsRetraining(false);
    }
  };

  const currentQuestion = questions[currentIndex];
  const answeredCount = Object.keys(userAnswers).length;
  const progressPercentage =
    questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  const isGuidedMode =
    (payload?.documentType ?? payload?.fileType) === "AI_GUIDED_PATH";
  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = evaluation
    ? ringCircumference * (1 - evaluation.accuracyPercentage / 100)
    : ringCircumference;

  if (evaluation && !isGenerating && !isRetraining && !generationError) {
    return (
      <div className="min-h-screen bg-[#F4F8FB] md:flex">
        <Navbar userName={profile?.full_name} userEmail={profile?.email} />

        <main className="min-w-0 flex-1 px-4 py-7 sm:px-8 lg:px-10">
          <div className="mx-auto max-w-6xl space-y-7">
            {/* Phase B Header */}
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] sm:text-[28px]">
                  Quiz Evaluation &amp; Review
                </h1>
                <p className="text-sm text-[#52657A]">
                  {payload?.fileName} &bull;{" "}
                  {isHistoricalReview
                    ? "Saved Session Review"
                    : isSavingSession
                      ? "Saving results..."
                      : "Saved to Study History"}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <Link href="/">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 rounded-full border-[#E2E8F0] bg-white px-4 text-xs font-semibold text-[#0F172A] hover:bg-[#F4F8FB]"
                  >
                    &larr; Back to Workspace
                  </Button>
                </Link>
                {evaluation.weakTopicIds.length > 0 && (
                  <Button
                    type="button"
                    className="h-10 rounded-full bg-[#3674B5] px-5 text-xs font-semibold text-white shadow-sm hover:bg-[#2B5D94]"
                    onClick={() => void handleRetrainWeakTopics()}
                    disabled={isRetraining}
                  >
                    Retrain Weak Topics &rarr;
                  </Button>
                )}
              </div>
            </div>

            {retrainError && (
              <Alert variant="destructive" className="rounded-2xl">
                <AlertTriangle className="size-4" />
                <AlertTitle>Document Re-upload Required</AlertTitle>
                <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <span>{retrainError}</span>
                  <Link href="/" className="shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-xl"
                    >
                      Go to Workspace
                    </Button>
                  </Link>
                </AlertDescription>
              </Alert>
            )}

            {saveWarning && (
              <Alert variant="destructive" className="rounded-2xl">
                <AlertTriangle className="size-4" />
                <AlertTitle>History Sync Warning</AlertTitle>
                <AlertDescription>{saveWarning}</AlertDescription>
              </Alert>
            )}

            {/* Top 3-Card Bento Summary Row */}
            <div className="grid gap-5 lg:grid-cols-3">
              {/* 1. Overall Score Card */}
              <Card className="flex items-center justify-center rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                <div className="flex items-center gap-5">
                  <div className="relative flex size-24 shrink-0 items-center justify-center">
                    <svg className="size-24 -rotate-90" viewBox="0 0 96 96">
                      <circle
                        cx="48"
                        cy="48"
                        r={ringRadius}
                        fill="none"
                        stroke="#E2E8F0"
                        strokeWidth="8"
                      />
                      <circle
                        cx="48"
                        cy="48"
                        r={ringRadius}
                        fill="none"
                        stroke="#3674B5"
                        strokeWidth="8"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringOffset}
                      />
                    </svg>
                    <span className="absolute font-mono text-lg font-bold text-[#0F172A]">
                      {evaluation.accuracyPercentage}%
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[#52657A]">
                      Overall Score
                    </p>
                    <p className="font-mono text-xl font-bold text-[#0F172A]">
                      {evaluation.score} / {evaluation.totalQuestions} Correct
                    </p>
                    <Badge
                      className={`gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        evaluation.accuracyPercentage >= 70
                          ? "bg-[#D1F8EF] text-[#3674B5] hover:bg-[#D1F8EF]"
                          : "bg-amber-100 text-amber-800 hover:bg-amber-100"
                      }`}
                    >
                      <CheckCircle2 className="size-3" />
                      {evaluation.accuracyPercentage >= 70
                        ? "Passed • Target 70%"
                        : "Needs Review • Target 70%"}
                    </Badge>
                  </div>
                </div>
              </Card>

              {/* 2. Topic Mastery Card */}
              <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-bold text-[#0F172A]">
                      Topic Mastery
                    </CardTitle>
                    <span className="font-mono text-xs text-[#52657A]">
                      {evaluation.topicPerformance.length}{" "}
                      {evaluation.topicPerformance.length === 1
                        ? "sub-topic"
                        : "sub-topics"}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {evaluation.topicPerformance.map((topic) => (
                    <div key={topic.topic_id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-semibold text-[#0F172A]">
                          {topic.topic_title}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {topic.needs_review && (
                            <Badge className="rounded-full bg-amber-100 px-2 py-0 text-[10px] font-semibold text-amber-800 hover:bg-amber-100">
                              Needs Review
                            </Badge>
                          )}
                          <span className="font-mono font-semibold text-[#52657A] tabular-nums">
                            {topic.accuracy}%
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E9F1F8]">
                        <div
                          className={`h-full rounded-full ${
                            topic.needs_review ? "bg-[#578FCA]" : "bg-[#3674B5]"
                          }`}
                          style={{ width: `${topic.accuracy}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>

              {/* 3. Adaptive Retraining Ready Card */}
              <Card className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white pt-0 shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                <div className="flex items-center gap-2 bg-[#D1F8EF] px-5 py-3.5 text-[#0F172A]">
                  <Zap className="size-4 text-[#3674B5]" />
                  <h3 className="text-sm font-bold tracking-tight">
                    {evaluation.weakTopicIds.length > 0
                      ? "Adaptive Retraining Ready"
                      : "All Topics Mastered"}
                  </h3>
                </div>

                <CardContent className="flex flex-1 flex-col justify-between gap-4 pt-4">
                  <p className="text-xs leading-relaxed text-[#52657A]">
                    {evaluation.weakTopicIds.length > 0
                      ? `${evaluation.weakTopicIds.length} sub-topic(s) scored below 70%. Generate a focused remedial drill to lock in those concepts.`
                      : "Great work! Every tested sub-topic scored 70% or higher on this assessment."}
                  </p>

                  {evaluation.weakTopicIds.length > 0 ? (
                    <Button
                      type="button"
                      className="h-10 w-full rounded-full bg-[#3674B5] text-xs font-semibold text-white shadow-sm hover:bg-[#2B5D94]"
                      onClick={() => void handleRetrainWeakTopics()}
                      disabled={isRetraining}
                    >
                      <Sparkles className="size-3.5" />
                      Start Weak-Topic Drill
                    </Button>
                  ) : (
                    <Link href="/" className="w-full">
                      <Button
                        type="button"
                        variant="outline"
                        className="h-10 w-full rounded-full border-[#E2E8F0] text-xs font-semibold text-[#3674B5] hover:bg-[#D1F8EF]/40"
                      >
                        Start New Study Session
                      </Button>
                    </Link>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Detailed Answer & Explanations */}
            <section className="space-y-4">
              <Tabs defaultValue="all" className="space-y-4">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <h2 className="text-lg font-bold tracking-tight text-[#0F172A]">
                    Detailed Answer &amp; Explanations
                  </h2>

                  <TabsList className="h-auto self-start rounded-full border border-[#E2E8F0] bg-white p-1 shadow-xs sm:self-auto">
                    <TabsTrigger
                      value="all"
                      className="rounded-full px-3.5 py-1.5 font-mono text-xs font-semibold text-[#52657A] data-[state=active]:bg-[#3674B5] data-[state=active]:text-white"
                    >
                      All ({questions.length})
                    </TabsTrigger>
                    <TabsTrigger
                      value="incorrect"
                      className="rounded-full px-3.5 py-1.5 font-mono text-xs font-semibold text-[#52657A] data-[state=active]:bg-[#3674B5] data-[state=active]:text-white"
                    >
                      Incorrect ({Math.max(0, questions.length - evaluation.score)})
                    </TabsTrigger>
                    <TabsTrigger
                      value="correct"
                      className="rounded-full px-3.5 py-1.5 font-mono text-xs font-semibold text-[#52657A] data-[state=active]:bg-[#3674B5] data-[state=active]:text-white"
                    >
                      Correct ({evaluation.score})
                    </TabsTrigger>
                  </TabsList>
                </div>

                {(["all", "incorrect", "correct"] as const).map((tabKey) => {
                  const filtered = questions
                    .map((q, idx) => ({ q, idx }))
                    .filter(({ q }) => {
                      const isCorrect =
                        userAnswers[q.id] === q.correct_option_index;
                      if (tabKey === "incorrect") return !isCorrect;
                      if (tabKey === "correct") return isCorrect;
                      return true;
                    });

                  return (
                    <TabsContent key={tabKey} value={tabKey} className="space-y-4">
                      {filtered.length === 0 ? (
                        <Card className="rounded-2xl border border-[#E2E8F0] bg-white">
                          <CardContent className="py-10 text-center text-sm text-[#52657A]">
                            No questions in this category.
                          </CardContent>
                        </Card>
                      ) : (
                        filtered.map(({ q, idx }) => {
                          const selectedIdx = userAnswers[q.id];
                          const isCorrect =
                            selectedIdx === q.correct_option_index;
                          const userAnswerText =
                            selectedIdx !== undefined
                              ? q.options[selectedIdx]
                              : "Unanswered";
                          const correctAnswerText =
                            q.options[q.correct_option_index];

                          return (
                            <Card
                              key={q.id}
                              className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]"
                            >
                              <CardContent className="space-y-4 pt-6">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-mono text-xs font-semibold text-[#52657A]">
                                    Question {String(idx + 1).padStart(2, "0")}
                                  </span>

                                  {isCorrect ? (
                                    <Badge className="gap-1 rounded-full bg-[#D1F8EF] px-3 py-0.5 text-xs font-semibold text-[#3674B5] hover:bg-[#D1F8EF]">
                                      <CheckCircle2 className="size-3" />
                                      Correct
                                    </Badge>
                                  ) : (
                                    <Badge className="gap-1 rounded-full bg-rose-100 px-3 py-0.5 text-xs font-semibold text-rose-700 hover:bg-rose-100">
                                      <XCircle className="size-3" />
                                      Incorrect
                                    </Badge>
                                  )}
                                </div>

                                <h3 className="text-base font-bold leading-snug text-[#0F172A]">
                                  {q.question}
                                </h3>

                                <div className="space-y-2">
                                  {q.options.map((option, optIdx) => {
                                    const letter = String.fromCharCode(65 + optIdx);
                                    const isOptionCorrect = option === correctAnswerText;
                                    const isUserSelected = option === userAnswerText;
                                    const isUserIncorrect =
                                      isUserSelected && !isOptionCorrect;

                                    return (
                                      <div
                                        key={`${q.id}-opt-${optIdx}`}
                                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${
                                          isOptionCorrect
                                            ? "border-emerald-400 bg-[#D1F8EF]/50 text-slate-900"
                                            : isUserIncorrect
                                              ? "border-rose-300 bg-rose-50/80 text-slate-900"
                                              : "border-slate-200 bg-white text-slate-600"
                                        }`}
                                      >
                                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                          <span
                                            className={`flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                                              isOptionCorrect
                                                ? "bg-emerald-600 text-white"
                                                : isUserIncorrect
                                                  ? "bg-rose-600 text-white"
                                                  : "bg-slate-100 text-slate-600"
                                            }`}
                                          >
                                            {letter}
                                          </span>
                                          <span className="break-words font-medium">
                                            {option}
                                          </span>
                                        </div>

                                        {isOptionCorrect && isUserSelected && (
                                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                                            <CheckCircle2 className="size-3.5 text-emerald-600" />
                                            Your Answer • Correct
                                          </span>
                                        )}

                                        {isOptionCorrect && !isUserSelected && (
                                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                                            <CheckCircle2 className="size-3.5 text-emerald-600" />
                                            Correct Answer
                                          </span>
                                        )}

                                        {isUserIncorrect && (
                                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                                            <XCircle className="size-3.5 text-rose-600" />
                                            Your Answer
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>

                                {/* Explanation Callout Box */}
                                <div className="space-y-3 rounded-xl border border-[#E2E8F0] border-l-4 border-l-[#3674B5] bg-[#F4F8FB] p-4">
                                  <p className="text-xs font-bold tracking-wide text-[#3674B5]">
                                    Explanation
                                  </p>
                                  <p className="whitespace-pre-line text-sm leading-relaxed text-[#0F172A]/90">
                                    {q.explanation}
                                  </p>
                                  <div>
                                    <span className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-[#52657A]">
                                      Source: {q.citation}
                                    </span>
                                  </div>
                                </div>
                              </CardContent>
                            </Card>
                          );
                        })
                      )}
                    </TabsContent>
                  );
                })}
              </Tabs>
            </section>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F8FB]">
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {isGenerating || isRetraining ? (
          <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg text-[#0F172A]">
                <Loader2 className="size-5 animate-spin text-[#3674B5]" />
                {isRetraining
                  ? "Generating Targeted Weak-Topic Retraining Quiz..."
                  : sessionId
                    ? "Loading Saved Quiz Review..."
                    : "Generating Your Quiz Questions..."}
              </CardTitle>
              <CardDescription className="text-[#52657A]">
                {sessionId && !isRetraining
                  ? "Retrieving your completed quiz answers, topic breakdown, and explanations."
                  : payload
                    ? `Creating ${payload.questionCount} ${payload.difficulty} questions from "${payload.fileName}"`
                    : "Preparing your study session..."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-8 w-3/4 rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
            </CardContent>
          </Card>
        ) : generationError ? (
          <Card className="mx-auto max-w-xl rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="size-5" />
                {sessionId && !payload?.isRetrainMode
                  ? "Unable to Load Quiz Session"
                  : "Quiz Generation Failed"}
              </CardTitle>
              <CardDescription className="text-[#52657A]">
                {generationError}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/">
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl border-[#E2E8F0]"
                >
                  <ArrowLeft className="size-4" />
                  Back to Workspace
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : currentQuestion ? (
          /* Phase A: Distraction-Free Active Quiz Simulation */
          <div className="space-y-6">
            {/* Floating White Exam Header Bar + Slim 6px Progress Bar */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white px-3 py-2.5 shadow-[0_8px_28px_rgba(54,116,181,0.06)] sm:px-5 sm:py-3 md:flex-nowrap">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Link href="/" className="shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 shrink-0 rounded-full border-[#E2E8F0] bg-[#F4F8FB] px-3.5 text-xs font-semibold text-[#52657A] hover:bg-white hover:text-[#0F172A]"
                    >
                      &larr; Exit
                    </Button>
                  </Link>

                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <h1 className="truncate text-sm font-bold text-[#0F172A] sm:text-base">
                      {payload?.fileName}
                    </h1>
                    <Badge className="shrink-0 rounded-full bg-[#D1F8EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#3674B5] hover:bg-[#D1F8EF]">
                      {isGuidedMode ? "Diagnostic Mode" : "Quiz Mode"} &bull;{" "}
                      {payload?.difficulty}
                    </Badge>
                    {payload?.isRetrainMode && (
                      <Badge className="shrink-0 gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100">
                        <RotateCcw className="size-3" />
                        Weak Topic Retrain
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="ml-auto flex shrink-0 items-center gap-2.5">
                  <span className="shrink-0 whitespace-nowrap rounded-full border border-[#E2E8F0] bg-[#F4F8FB] px-3 py-1 font-mono text-xs font-semibold text-[#0F172A]">
                    {String(currentIndex + 1).padStart(2, "0")} /{" "}
                    {String(questions.length).padStart(2, "0")}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    className="h-9 shrink-0 whitespace-nowrap rounded-full bg-[#3674B5] px-4 text-xs font-semibold text-white shadow-sm hover:bg-[#2B5D94]"
                    onClick={handleSubmitClick}
                  >
                    Submit
                  </Button>
                </div>
              </div>

              {/* Slim 6px Progress Bar */}
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                <div
                  className="h-full rounded-full bg-[#3674B5] transition-all duration-300"
                  style={{ width: `${progressPercentage}%` }}
                />
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-[70%_1fr]">
              {/* Left 70%: Active Question Card */}
              <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                <CardContent className="space-y-6 p-4 sm:p-8">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full border border-[#E2E8F0] bg-[#F4F8FB] px-3 py-1 font-mono text-[11px] font-semibold tracking-wider text-[#52657A] uppercase">
                      Question {String(currentIndex + 1).padStart(2, "0")}
                    </span>
                    <Badge className="rounded-full bg-[#D1F8EF] px-3 py-1 text-xs font-semibold text-[#3674B5] hover:bg-[#D1F8EF]">
                      {currentQuestion.topic_title}
                    </Badge>
                  </div>

                  <h2 className="text-lg font-bold leading-snug text-[#0F172A] sm:text-xl">
                    {currentQuestion.question}
                  </h2>

                  <div className="space-y-3">
                    {currentQuestion.options.map((option, optIdx) => {
                      const isSelected = userAnswers[currentQuestion.id] === optIdx;

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => handleSelectOption(currentQuestion.id, optIdx)}
                          className={`flex w-full items-center justify-between gap-3.5 rounded-xl p-4 text-left text-sm transition-all ${
                            isSelected
                              ? "border-2 border-[#3674B5] bg-[#D1F8EF]/35"
                              : "border border-[#E2E8F0] bg-white hover:border-[#578FCA] hover:bg-[#F4F8FB]/60"
                          }`}
                        >
                          <div className="flex items-center gap-3.5">
                            <span
                              className={`flex size-8 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                                isSelected
                                  ? "bg-[#3674B5] text-white"
                                  : "border border-[#E2E8F0] bg-[#F4F8FB] text-[#52657A]"
                              }`}
                            >
                              {OPTION_LETTERS[optIdx]}
                            </span>
                            <span
                              className={`leading-relaxed ${
                                isSelected
                                  ? "font-semibold text-[#0F172A]"
                                  : "font-medium text-[#0F172A]"
                              }`}
                            >
                              {option}
                            </span>
                          </div>

                          {isSelected && (
                            <CheckCircle2 className="size-5 shrink-0 text-[#3674B5]" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-5">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 rounded-full border-[#E2E8F0] px-4 text-xs font-semibold text-[#52657A] hover:bg-[#F4F8FB] hover:text-[#0F172A]"
                      disabled={currentIndex === 0}
                      onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                    >
                      <ArrowLeft className="size-3.5" />
                      Previous
                    </Button>

                    {currentIndex < questions.length - 1 ? (
                      <Button
                        type="button"
                        className="h-10 rounded-full bg-[#3674B5] px-5 text-xs font-semibold text-white shadow-sm hover:bg-[#2B5D94]"
                        onClick={() =>
                          setCurrentIndex((prev) =>
                            Math.min(questions.length - 1, prev + 1)
                          )
                        }
                      >
                        Next Question
                        <ArrowRight className="size-3.5" />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        className="h-10 rounded-full bg-[#3674B5] px-5 text-xs font-semibold text-white shadow-sm hover:bg-[#2B5D94]"
                        onClick={handleSubmitClick}
                      >
                        <ClipboardCheck className="size-3.5" />
                        Submit
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Right 30%: Sticky Question Navigator */}
              <div>
                <Card className="sticky top-6 rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm font-bold text-[#0F172A]">
                        Question Navigator
                      </CardTitle>
                      <span className="font-mono text-xs font-semibold text-[#52657A]">
                        {answeredCount} / {questions.length}
                      </span>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-5 gap-2">
                      {questions.map((q, idx) => {
                        const isAnswered = userAnswers[q.id] !== undefined;
                        const isCurrent = idx === currentIndex;

                        return (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => setCurrentIndex(idx)}
                            className={`flex h-9 items-center justify-center rounded-xl border font-mono text-xs font-semibold transition-all ${
                              isCurrent
                                ? "border-[#3674B5] bg-[#3674B5] text-white shadow-xs"
                                : isAnswered
                                  ? "border-[#A1E3F9] bg-[#D1F8EF] text-[#3674B5]"
                                  : "border-[#E2E8F0] bg-[#F4F8FB] text-[#52657A] hover:border-[#578FCA]"
                            }`}
                          >
                            {idx + 1}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 text-[11px] font-medium text-[#52657A]">
                      <span className="flex items-center gap-1.5">
                        <span className="size-2.5 rounded-full bg-[#D1F8EF] ring-1 ring-[#A1E3F9]" />
                        Answered
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="size-2.5 rounded-full bg-[#3674B5]" />
                        Current
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="size-2.5 rounded-full border border-[#CBD5E1] bg-[#F4F8FB]" />
                        Unanswered
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>

            <Dialog open={isSubmitDialogOpen} onOpenChange={setIsSubmitDialogOpen}>
              <DialogContent className="rounded-2xl border-[#E2E8F0] bg-white sm:max-w-md">
                <DialogHeader>
                  <DialogTitle className="text-[#0F172A]">
                    Submit Incomplete Quiz?
                  </DialogTitle>
                  <DialogDescription className="text-[#52657A]">
                    You have answered {answeredCount} of {questions.length}{" "}
                    questions. {questions.length - answeredCount} question(s) are
                    still unanswered and will be marked incorrect if you submit now.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-xl border-[#E2E8F0]"
                    onClick={() => setIsSubmitDialogOpen(false)}
                  >
                    Continue Quiz
                  </Button>
                  <Button
                    type="button"
                    className="rounded-xl bg-[#3674B5] text-white hover:bg-[#2B5D94]"
                    onClick={() => void finalizeAndSaveQuiz()}
                  >
                    Submit &amp; View Results
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        ) : null}
      </main>
    </div>
  );
}

function QuizPageFallback() {
  return (
    <div className="min-h-screen bg-[#F4F8FB]">
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg text-[#0F172A]">
              <Loader2 className="size-5 animate-spin text-[#3674B5]" />
              Loading Quiz Workspace...
            </CardTitle>
            <CardDescription className="text-[#52657A]">
              Preparing your study session and answer review.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="h-8 w-3/4 rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

export default function QuizPage() {
  return (
    <Suspense fallback={<QuizPageFallback />}>
      <QuizPageContent />
    </Suspense>
  );
}
