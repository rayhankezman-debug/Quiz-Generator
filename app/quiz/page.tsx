"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Loader2,
  RotateCcw,
  Sparkles,
  XCircle,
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
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createClient } from "@/lib/supabase/client";
import type {
  ExtractedTopic,
  QuizConfig,
  QuizDifficulty,
  QuizQuestion,
  QuizQuestionCount,
  QuizSessionHistory,
  SupportedDocumentType,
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
  fileType: SupportedDocumentType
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
  fileType: SupportedDocumentType;
  allTopics?: ExtractedTopic[];
  selectedTopics: ExtractedTopic[];
  questionCount: QuizQuestionCount;
  difficulty: QuizDifficulty;
  geminiFileUri?: string;
  extractedText?: string;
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
        if (
          !parsedPayload?.fileName ||
          !Array.isArray(parsedPayload.selectedTopics) ||
          parsedPayload.selectedTopics.length === 0 ||
          (!parsedPayload.geminiFileUri && !parsedPayload.extractedText)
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
        document_type: payload.fileType,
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

  return (
    <div className="min-h-screen bg-muted/20">
      <Navbar userName={profile?.full_name} userEmail={profile?.email} />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        {isGenerating || isRetraining ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Loader2 className="size-5 animate-spin text-primary" />
                {isRetraining
                  ? "Generating Targeted Weak-Topic Retraining Quiz..."
                  : sessionId
                    ? "Loading Saved Quiz Review..."
                    : "Generating Your Exam Questions..."}
              </CardTitle>
              <CardDescription>
                {sessionId && !isRetraining
                  ? "Retrieving your completed quiz answers, topic breakdown, and explanations."
                  : payload
                    ? `Creating ${payload.questionCount} ${payload.difficulty} questions from "${payload.fileName}"`
                    : "Preparing your study session..."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-14 w-full rounded-xl" />
            </CardContent>
          </Card>
        ) : generationError ? (
          <Card className="mx-auto max-w-xl">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="size-5" />
                {sessionId && !payload?.isRetrainMode
                  ? "Unable to Load Quiz Session"
                  : "Quiz Generation Failed"}
              </CardTitle>
              <CardDescription>{generationError}</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/">
                <Button type="button" variant="outline">
                  <ArrowLeft className="size-4" />
                  Back to Workspace
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : evaluation ? (
          /* Phase B: Evaluation, Answer Review & Weak Topic Retraining */
          <div className="space-y-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{payload?.difficulty}</Badge>
                  {payload?.isRetrainMode && (
                    <Badge className="gap-1 bg-amber-500 text-white hover:bg-amber-500">
                      <RotateCcw className="size-3" />
                      Weak Topic Retrain
                    </Badge>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {isHistoricalReview
                      ? "Saved Session Review"
                      : isSavingSession
                        ? "Saving results..."
                        : "Saved to Study History"}
                  </span>
                </div>
                <h1 className="text-2xl font-bold tracking-tight">
                  Exam Results: {payload?.fileName}
                </h1>
              </div>

              <div className="flex flex-wrap gap-2">
                {evaluation.weakTopicIds.length > 0 && (
                  <Button
                    type="button"
                    onClick={() => void handleRetrainWeakTopics()}
                    disabled={isRetraining}
                  >
                    <Sparkles className="size-4" />
                    Retrain Weak Topics ({evaluation.weakTopicIds.length})
                  </Button>
                )}
                <Link href="/">
                  <Button type="button" variant="outline">
                    <ArrowLeft className="size-4" />
                    Back to Workspace
                  </Button>
                </Link>
              </div>
            </div>

            {retrainError && (
              <Alert variant="destructive">
                <AlertTriangle className="size-4" />
                <AlertTitle>Document Re-upload Required</AlertTitle>
                <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <span>{retrainError}</span>
                  <Link href="/" className="shrink-0">
                    <Button type="button" variant="outline" size="sm">
                      Go to Workspace
                    </Button>
                  </Link>
                </AlertDescription>
              </Alert>
            )}

            {saveWarning && (
              <Alert variant="destructive">
                <AlertTriangle className="size-4" />
                <AlertTitle>History Sync Warning</AlertTitle>
                <AlertDescription>{saveWarning}</AlertDescription>
              </Alert>
            )}

            {/* Overall Score & Topic Mastery Breakdown */}
            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-1">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Award className="size-5 text-primary" />
                    Overall Score
                  </CardTitle>
                  <CardDescription>
                    Deferred exam evaluation summary
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-baseline gap-2">
                    <span className="text-4xl font-bold tracking-tight">
                      {evaluation.accuracyPercentage}%
                    </span>
                    <span className="text-sm text-muted-foreground">
                      ({evaluation.score} / {evaluation.totalQuestions} correct)
                    </span>
                  </div>
                  <Progress value={evaluation.accuracyPercentage} />
                  <p className="text-xs text-muted-foreground">
                    {evaluation.weakTopicIds.length > 0
                      ? `${evaluation.weakTopicIds.length} topic(s) scored below 70% and are flagged as Needs Review.`
                      : "Great job! You achieved 70% or higher across all tested topics."}
                  </p>
                </CardContent>
              </Card>

              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <BookOpen className="size-5 text-primary" />
                    Topic Mastery Breakdown
                  </CardTitle>
                  <CardDescription>
                    Topics below 70% accuracy are flagged for targeted retraining.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {evaluation.topicPerformance.map((topic) => (
                    <div key={topic.topic_id} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium">
                          {topic.topic_title}
                        </span>
                        <div className="flex items-center gap-2">
                          {topic.needs_review && (
                            <Badge variant="destructive" className="gap-1">
                              <AlertTriangle className="size-3" />
                              Needs Review
                            </Badge>
                          )}
                          <span className="text-xs font-medium text-muted-foreground tabular-nums">
                            {topic.correct_count}/{topic.total_count} ({topic.accuracy}%)
                          </span>
                        </div>
                      </div>
                      <Progress value={topic.accuracy} />
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>

            {/* Answer Review Section */}
            <section className="space-y-4">
              <h2 className="text-xl font-semibold tracking-tight">
                Answer Review &amp; Explanations
              </h2>

              <Tabs defaultValue="all">
                <TabsList>
                  <TabsTrigger value="all">
                    All Questions ({questions.length})
                  </TabsTrigger>
                  <TabsTrigger value="incorrect">
                    Incorrect ({questions.length - evaluation.score})
                  </TabsTrigger>
                  <TabsTrigger value="correct">
                    Correct ({evaluation.score})
                  </TabsTrigger>
                </TabsList>

                {(["all", "incorrect", "correct"] as const).map((tabKey) => {
                  const filtered = questions
                    .map((q, idx) => ({ q, idx }))
                    .filter(({ q }) => {
                      const isCorrect = userAnswers[q.id] === q.correct_option_index;
                      if (tabKey === "incorrect") return !isCorrect;
                      if (tabKey === "correct") return isCorrect;
                      return true;
                    });

                  return (
                    <TabsContent key={tabKey} value={tabKey} className="mt-4 space-y-4">
                      {filtered.length === 0 ? (
                        <Card>
                          <CardContent className="py-8 text-center text-sm text-muted-foreground">
                            No questions in this category.
                          </CardContent>
                        </Card>
                      ) : (
                        filtered.map(({ q, idx }) => {
                          const selectedIdx = userAnswers[q.id];
                          const isCorrect = selectedIdx === q.correct_option_index;

                          return (
                            <Card key={q.id}>
                              <CardHeader className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <Badge variant="outline">Question {idx + 1}</Badge>
                                    <Badge variant="secondary">{q.topic_title}</Badge>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge variant="outline" className="gap-1">
                                      <FileText className="size-3" />
                                      Source: {q.citation}
                                    </Badge>
                                    {isCorrect ? (
                                      <Badge className="gap-1 bg-emerald-600 text-white hover:bg-emerald-600">
                                        <CheckCircle2 className="size-3" />
                                        Correct
                                      </Badge>
                                    ) : (
                                      <Badge variant="destructive" className="gap-1">
                                        <XCircle className="size-3" />
                                        Incorrect
                                      </Badge>
                                    )}
                                  </div>
                                </div>
                                <CardTitle className="text-base leading-snug">
                                  {q.question}
                                </CardTitle>
                              </CardHeader>
                              <CardContent className="space-y-3">
                                <div className="grid gap-2">
                                  {q.options.map((option, optIdx) => {
                                    const isUserChoice = selectedIdx === optIdx;
                                    const isRightAnswer = q.correct_option_index === optIdx;

                                    let optionClasses =
                                      "border-border bg-background text-foreground";
                                    if (isRightAnswer) {
                                      optionClasses =
                                        "border-emerald-500 bg-emerald-500/10 text-foreground";
                                    } else if (isUserChoice && !isCorrect) {
                                      optionClasses =
                                        "border-destructive bg-destructive/10 text-foreground";
                                    }

                                    return (
                                      <div
                                        key={optIdx}
                                        className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm ${optionClasses}`}
                                      >
                                        <span>
                                          <strong className="mr-2">
                                            {OPTION_LETTERS[optIdx]}.
                                          </strong>
                                          {option}
                                        </span>
                                        <div className="flex shrink-0 items-center gap-1.5">
                                          {isUserChoice && (
                                            <Badge variant="outline">Your Answer</Badge>
                                          )}
                                          {isRightAnswer && (
                                            <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                                              Correct Answer
                                            </Badge>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>

                                {selectedIdx === undefined && (
                                  <p className="text-xs font-medium text-destructive">
                                    You did not answer this question.
                                  </p>
                                )}

                                <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                                  <p className="font-medium text-foreground">Explanation</p>
                                  <p className="mt-1 text-muted-foreground">
                                    {q.explanation}
                                  </p>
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
        ) : currentQuestion ? (
          /* Phase A: Continuous Exam Simulation (Deferred Feedback) */
          <div className="space-y-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{payload?.difficulty}</Badge>
                  {payload?.isRetrainMode && (
                    <Badge className="gap-1 bg-amber-500 text-white hover:bg-amber-500">
                      <RotateCcw className="size-3" />
                      Weak Topic Retrain
                    </Badge>
                  )}
                  <span className="text-xs text-muted-foreground">
                    Exam Mode — Answers are revealed after submission
                  </span>
                </div>
                <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                  {payload?.fileName}
                </h1>
              </div>

              <Button type="button" onClick={handleSubmitClick}>
                <ClipboardCheck className="size-4" />
                Submit &amp; View Results
              </Button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Question {currentIndex + 1} of {questions.length}
                </span>
                <span>
                  {answeredCount} of {questions.length} answered ({progressPercentage}%)
                </span>
              </div>
              <Progress value={progressPercentage} />
            </div>

            <div className="grid gap-6 lg:grid-cols-4">
              {/* Active Question Card */}
              <div className="space-y-4 lg:col-span-3">
                <Card>
                  <CardHeader className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Badge variant="outline">
                        Question {currentIndex + 1}
                      </Badge>
                      <Badge variant="secondary">
                        {currentQuestion.topic_title}
                      </Badge>
                    </div>
                    <CardTitle className="text-lg leading-snug">
                      {currentQuestion.question}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {currentQuestion.options.map((option, optIdx) => {
                      const isSelected = userAnswers[currentQuestion.id] === optIdx;

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => handleSelectOption(currentQuestion.id, optIdx)}
                          className={`flex w-full items-center gap-3.5 rounded-xl border p-4 text-left text-sm transition-all ${
                            isSelected
                              ? "border-primary bg-primary/10 ring-2 ring-primary/20"
                              : "border-border bg-background hover:border-primary/40 hover:bg-muted/40"
                          }`}
                        >
                          <span
                            className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                              isSelected
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-muted/50 text-foreground"
                            }`}
                          >
                            {OPTION_LETTERS[optIdx]}
                          </span>
                          <span className="leading-relaxed">{option}</span>
                        </button>
                      );
                    })}
                  </CardContent>
                </Card>

                <div className="flex items-center justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={currentIndex === 0}
                    onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                  >
                    <ArrowLeft className="size-4" />
                    Previous
                  </Button>

                  {currentIndex < questions.length - 1 ? (
                    <Button
                      type="button"
                      onClick={() =>
                        setCurrentIndex((prev) =>
                          Math.min(questions.length - 1, prev + 1)
                        )
                      }
                    >
                      Next
                      <ArrowRight className="size-4" />
                    </Button>
                  ) : (
                    <Button type="button" onClick={handleSubmitClick}>
                      <ClipboardCheck className="size-4" />
                      Submit &amp; View Results
                    </Button>
                  )}
                </div>
              </div>

              {/* Question Number Grid Navigator */}
              <div className="lg:col-span-1">
                <Card className="sticky top-24">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Question Navigator</CardTitle>
                    <CardDescription>
                      Jump to any question to review or change your answer.
                    </CardDescription>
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
                            className={`flex h-9 items-center justify-center rounded-md border text-xs font-semibold transition-all ${
                              isCurrent
                                ? "ring-2 ring-primary ring-offset-1"
                                : ""
                            } ${
                              isAnswered
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-muted-foreground hover:bg-muted"
                            }`}
                          >
                            {idx + 1}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between border-t pt-3 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <span className="size-2.5 rounded-xs bg-primary" />
                        Answered ({answeredCount})
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="size-2.5 rounded-xs border border-border bg-background" />
                        Unanswered ({questions.length - answeredCount})
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>

            <Dialog open={isSubmitDialogOpen} onOpenChange={setIsSubmitDialogOpen}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Submit Incomplete Exam?</DialogTitle>
                  <DialogDescription>
                    You have answered {answeredCount} of {questions.length} questions.{" "}
                    {questions.length - answeredCount} question(s) are still unanswered
                    and will be marked incorrect if you submit now.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsSubmitDialogOpen(false)}
                  >
                    Continue Exam
                  </Button>
                  <Button
                    type="button"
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
    <div className="min-h-screen bg-muted/20">
      <Navbar />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Loader2 className="size-5 animate-spin text-primary" />
              Loading Quiz Workspace...
            </CardTitle>
            <CardDescription>
              Preparing your study session and answer review.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="h-8 w-3/4" />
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
