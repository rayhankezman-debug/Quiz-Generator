"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BookCheck,
  Loader2,
  Play,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
  UploadCloud,
} from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { DiagnosticQuizWizard } from "@/components/study/DiagnosticQuizWizard";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createClient } from "@/lib/supabase/client";
import type {
  ExtractedTopic,
  QuizDifficulty,
  QuizQuestionCount,
  QuizSessionHistory,
  SupportedDocumentType,
  UserProfile,
} from "@/types/study";

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50MB
const ACCEPTED_EXTENSIONS: SupportedDocumentType[] = ["pdf", "docx", "pptx"];
const QUESTION_COUNTS: QuizQuestionCount[] = [5, 10, 15, 20];
const DIFFICULTY_LEVELS: QuizDifficulty[] = ["Easy", "Medium", "Hard"];
const PENDING_QUIZ_STORAGE_KEY = "studypulse_pending_quiz";

interface ExtractedTopicItem extends ExtractedTopic {
  sourceReference?: string;
}

interface ExtractionResult {
  documentName: string;
  documentType: SupportedDocumentType;
  topics: ExtractedTopicItem[];
  geminiFileUri?: string;
  extractedText?: string;
}

interface PreparedQuizPayload {
  fileName: string;
  fileType: SupportedDocumentType;
  allTopics: ExtractedTopicItem[];
  selectedTopics: ExtractedTopicItem[];
  questionCount: QuizQuestionCount;
  difficulty: QuizDifficulty;
  geminiFileUri?: string;
  extractedText?: string;
  isRetrainMode?: boolean;
  preparedAt: string;
}

function getValidatedExtension(fileName: string): SupportedDocumentType | null {
  const parts = fileName.toLowerCase().split(".");
  if (parts.length < 2) return null;
  const ext = parts.pop() as string;
  return ACCEPTED_EXTENSIONS.includes(ext as SupportedDocumentType)
    ? (ext as SupportedDocumentType)
    : null;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function WorkspacePage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [profile, setProfile] = useState<Pick<
    UserProfile,
    "id" | "email" | "full_name"
  > | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzingFileName, setAnalyzingFileName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [extraction, setExtraction] = useState<ExtractionResult | null>(null);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [questionCount, setQuestionCount] = useState<QuizQuestionCount>(10);
  const [difficulty, setDifficulty] = useState<QuizDifficulty>("Medium");

  const [analyticsStats, setAnalyticsStats] = useState({
    totalQuizzes: 0,
    averageScore: 0,
    weakTopicsCount: 0,
  });
  const [sessionAccuracies, setSessionAccuracies] = useState<number[]>([]);
  const [isLoadingAnalytics, setIsLoadingAnalytics] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function loadWorkspaceData() {
      try {
        const supabase = createClient();
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (cancelled) return;

        if (userError || !user) {
          router.push("/login");
          return;
        }

        const [profileResult, sessionsResult] = await Promise.all([
          supabase
            .from("profiles")
            .select("id, email, full_name")
            .eq("id", user.id)
            .single(),
          supabase
            .from("quiz_sessions")
            .select("id, accuracy_percentage, weak_topic_ids")
            .eq("user_id", user.id)
            .order("created_at", { ascending: true }),
        ]);

        if (cancelled) return;

        if (profileResult.data) {
          setProfile(
            profileResult.data as Pick<UserProfile, "id" | "email" | "full_name">
          );
        } else {
          setProfile({
            id: user.id,
            email: user.email ?? "",
            full_name: (user.user_metadata?.full_name as string | undefined) ?? null,
          });
        }

        if (!sessionsResult.error && Array.isArray(sessionsResult.data)) {
          const sessions = sessionsResult.data as Pick<
            QuizSessionHistory,
            "id" | "accuracy_percentage" | "weak_topic_ids"
          >[];

          const totalQuizzes = sessions.length;
          const averageScore =
            totalQuizzes > 0
              ? Math.round(
                  sessions.reduce(
                    (sum, item) => sum + (item.accuracy_percentage ?? 0),
                    0
                  ) / totalQuizzes
                )
              : 0;

          const uniqueWeakTopics = new Set<string>();
          sessions.forEach((session) => {
            (session.weak_topic_ids ?? []).forEach((topicId) => {
              uniqueWeakTopics.add(topicId);
            });
          });

          setAnalyticsStats({
            totalQuizzes,
            averageScore,
            weakTopicsCount: uniqueWeakTopics.size,
          });
          setSessionAccuracies(
            sessions.map((item) => Math.round(item.accuracy_percentage ?? 0))
          );
        }
      } catch {
        // Ignore transient profile or analytics load errors.
      } finally {
        if (!cancelled) {
          setIsLoadingAnalytics(false);
        }
      }
    }

    void loadWorkspaceData();

    return () => {
      cancelled = true;
    };
  }, [router]);

  const handleFileUpload = async (file: File) => {
    setUploadError(null);

    const ext = getValidatedExtension(file.name);
    if (!ext) {
      setUploadError(
        `Unsupported file format for "${file.name}". Please upload a .pdf, .docx, or .pptx file.`
      );
      return;
    }

    if (file.size === 0) {
      setUploadError("The selected file is empty. Please choose a valid study document.");
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setUploadError(
        `"${file.name}" is ${formatFileSize(
          file.size
        )}, which exceeds the 50 MB maximum limit.`
      );
      return;
    }

    setIsAnalyzing(true);
    setAnalyzingFileName(file.name);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch("/api/extract-topics", {
        method: "POST",
        body: formData,
      });

      const data = (await response.json()) as ExtractionResult & { error?: string };

      if (!response.ok) {
        throw new Error(data.error || "Failed to extract topics from document.");
      }

      setExtraction(data);
      setSelectedTopicIds(data.topics.map((topic) => topic.id));
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : "An unexpected error occurred while analyzing the document."
      );
    } finally {
      setIsAnalyzing(false);
      setAnalyzingFileName(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void handleFileUpload(file);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (isAnalyzing) return;

    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleFileUpload(file);
    }
  };

  const toggleTopic = (topicId: string) => {
    setSelectedTopicIds((prev) =>
      prev.includes(topicId)
        ? prev.filter((id) => id !== topicId)
        : [...prev, topicId]
    );
  };

  const handleToggleAllTopics = () => {
    if (!extraction) return;
    if (selectedTopicIds.length === extraction.topics.length) {
      setSelectedTopicIds([]);
    } else {
      setSelectedTopicIds(extraction.topics.map((topic) => topic.id));
    }
  };

  const handleStartQuiz = () => {
    if (!extraction || selectedTopicIds.length === 0) return;

    const selectedTopics = extraction.topics.filter((topic) =>
      selectedTopicIds.includes(topic.id)
    );

    const payload: PreparedQuizPayload = {
      fileName: extraction.documentName,
      fileType: extraction.documentType,
      allTopics: extraction.topics,
      selectedTopics,
      questionCount,
      difficulty,
      geminiFileUri: extraction.geminiFileUri,
      extractedText: extraction.extractedText,
      isRetrainMode: false,
      preparedAt: new Date().toISOString(),
    };

    try {
      window.sessionStorage.setItem(
        PENDING_QUIZ_STORAGE_KEY,
        JSON.stringify(payload)
      );
    } catch {
      // Ignore storage quota errors; navigate to /quiz.
    }

    router.push("/quiz");
  };

  const handleResetToUpload = () => {
    setExtraction(null);
    setSelectedTopicIds([]);
    setUploadError(null);
  };

  const allSelected =
    extraction !== null &&
    extraction.topics.length > 0 &&
    selectedTopicIds.length === extraction.topics.length;

  const firstName =
    profile?.full_name?.trim().split(/\s+/)[0] || null;

  const trendPoints = sessionAccuracies.slice(-7);
  const chartWidth = 640;
  const chartHeight = 170;
  const chartPadX = 16;
  const chartPadY = 16;
  const usableW = chartWidth - chartPadX * 2;
  const usableH = chartHeight - chartPadY * 2;

  const svgCoords = trendPoints.map((val, idx) => {
    const x =
      trendPoints.length <= 1
        ? chartWidth / 2
        : chartPadX + (idx / (trendPoints.length - 1)) * usableW;
    const clamped = Math.max(0, Math.min(100, val));
    const y = chartPadY + ((100 - clamped) / 100) * usableH;
    return { x, y, val: clamped };
  });

  const linePath =
    svgCoords.length > 0
      ? svgCoords
          .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
          .join(" ")
      : "";
  const areaPath =
    svgCoords.length > 1
      ? `${linePath} L ${svgCoords[svgCoords.length - 1].x} ${
          chartHeight - chartPadY
        } L ${svgCoords[0].x} ${chartHeight - chartPadY} Z`
      : "";

  return (
    <div className="min-h-screen bg-[#F4F8FB] md:flex">
      <Navbar userName={profile?.full_name} userEmail={profile?.email} />

      <main className="min-w-0 max-w-full flex-1 overflow-x-hidden px-4 py-5 md:px-8 md:py-8">
        <div className="mx-auto max-w-6xl space-y-7">
        {!extraction ? (
          <>
            {/* View A: Greeting Header + Mode Switcher + Recent Study Sessions */}
            <Tabs defaultValue="upload" className="space-y-6">
              <div className="flex flex-col items-start gap-3 md:flex-row md:items-center md:justify-between">
                <div className="space-y-1">
                  <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] sm:text-[28px]">
                    {firstName ? `Welcome back, ${firstName}` : "Study Workspace"}
                  </h1>
                  <p className="text-sm text-[#52657A]">
                    Calibrate your next study session or analyze course materials
                    with live NLP difficulty scoring.
                  </p>
                </div>

                <TabsList className="grid h-auto w-full grid-cols-2 rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-xs md:inline-flex md:w-auto">
                  <TabsTrigger
                    value="upload"
                    className="rounded-lg px-4 py-2 text-xs font-semibold text-[#52657A] data-[state=active]:bg-[#3674B5] data-[state=active]:text-white data-[state=active]:shadow-xs"
                  >
                    Upload Document
                  </TabsTrigger>
                  <TabsTrigger
                    value="diagnostic"
                    className="rounded-lg px-4 py-2 text-xs font-semibold text-[#52657A] data-[state=active]:bg-[#3674B5] data-[state=active]:text-white data-[state=active]:shadow-xs"
                  >
                    Diagnostic Quiz (NLP)
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="upload" className="mt-0 space-y-4">
                {uploadError && (
                  <Alert variant="destructive" className="rounded-xl">
                    <AlertTriangle className="size-4" />
                    <AlertTitle>Upload Error</AlertTitle>
                    <AlertDescription>{uploadError}</AlertDescription>
                  </Alert>
                )}

                {isAnalyzing ? (
                  <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-lg text-[#0F172A]">
                        <Loader2 className="size-5 animate-spin text-[#3674B5]" />
                        Analyzing &ldquo;{analyzingFileName}&rdquo;...
                      </CardTitle>
                      <CardDescription className="text-[#52657A]">
                        Extracting 5–10 key study topics with page and slide
                        citations. This may take a moment for larger files.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Skeleton className="h-28 rounded-xl" />
                        <Skeleton className="h-28 rounded-xl" />
                        <Skeleton className="h-28 rounded-xl" />
                        <Skeleton className="h-28 rounded-xl" />
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <Card
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                    }}
                    onDrop={handleDrop}
                    className={`rounded-2xl border-2 border-dashed bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)] transition-colors ${
                      isDragging
                        ? "border-[#3674B5] bg-[#D1F8EF]/20"
                        : "border-[#CBD5E1] hover:border-[#578FCA]"
                    }`}
                  >
                    <CardContent className="flex flex-col items-center justify-center gap-4 py-12 text-center">
                      <div className="flex size-14 items-center justify-center rounded-2xl bg-[#D1F8EF] text-[#3674B5]">
                        <UploadCloud className="size-7" />
                      </div>

                      <div className="space-y-1">
                        <h2 className="text-lg font-bold text-[#0F172A]">
                          Drag and drop your study material here
                        </h2>
                        <p className="text-sm text-[#52657A]">
                          Supports <span className="font-semibold">.pdf</span>,{" "}
                          <span className="font-semibold">.docx</span>, and{" "}
                          <span className="font-semibold">.pptx</span> files up to
                          50 MB
                        </p>
                      </div>

                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.docx,.pptx"
                        onChange={handleFileInputChange}
                        className="hidden"
                      />

                      <Button
                        type="button"
                        className="h-11 rounded-xl bg-[#3674B5] px-6 font-semibold text-white shadow-sm hover:bg-[#2B5D94]"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Sparkles className="size-4" />
                        Choose Document
                      </Button>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              <TabsContent value="diagnostic" className="mt-0">
                <DiagnosticQuizWizard />
              </TabsContent>
            </Tabs>

            {/* Learning Progress & Analytics */}
            <section className="space-y-4">
              <h2 className="text-lg font-bold tracking-tight text-[#0F172A]">
                Learning Progress &amp; Analytics
              </h2>

              {isLoadingAnalytics ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                    <Skeleton className="h-24 rounded-2xl" />
                    <Skeleton className="h-24 rounded-2xl" />
                    <Skeleton className="h-24 rounded-2xl" />
                  </div>
                  <Skeleton className="h-56 rounded-2xl" />
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Row 1: 3-Column KPI Bento Grid */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                    <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                      <CardContent className="flex items-start justify-between p-5">
                        <div className="space-y-1.5">
                          <p className="text-xs font-medium text-[#52657A]">
                            Total Quizzes Taken
                          </p>
                          <p className="font-mono text-2xl font-bold text-[#0F172A]">
                            {analyticsStats.totalQuizzes}
                          </p>
                        </div>
                        <div className="flex size-9 items-center justify-center rounded-full bg-[#D1F8EF] text-[#3674B5]">
                          <BookCheck className="size-4" />
                        </div>
                      </CardContent>
                    </Card>

                    <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                      <CardContent className="flex items-start justify-between p-5">
                        <div className="space-y-1.5">
                          <p className="text-xs font-medium text-[#52657A]">
                            Average Accuracy
                          </p>
                          <p className="font-mono text-2xl font-bold text-[#0F172A]">
                            {analyticsStats.averageScore}%
                          </p>
                        </div>
                        <div className="flex size-9 items-center justify-center rounded-full bg-[#D1F8EF] text-[#3674B5]">
                          <Award className="size-4" />
                        </div>
                      </CardContent>
                    </Card>

                    <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                      <CardContent className="flex items-start justify-between p-5">
                        <div className="space-y-1.5">
                          <p className="text-xs font-medium text-[#52657A]">
                            Weak Topics Flagged
                          </p>
                          <p className="font-mono text-2xl font-bold text-[#0F172A]">
                            {analyticsStats.weakTopicsCount}
                          </p>
                        </div>
                        <div className="flex size-9 items-center justify-center rounded-full bg-[#D1F8EF] text-[#3674B5]">
                          <Target className="size-4" />
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  {/* Row 2: Accuracy Trend Over Time Card */}
                  <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <CardTitle className="flex items-center gap-2 text-base font-bold text-[#0F172A]">
                            <TrendingUp className="size-4 text-[#3674B5]" />
                            Accuracy Trend Over Time
                          </CardTitle>
                          <CardDescription className="text-xs text-[#52657A]">
                            Last {trendPoints.length} completed study{" "}
                            {trendPoints.length === 1 ? "session" : "sessions"}
                          </CardDescription>
                        </div>
                        {trendPoints.length > 0 && (
                          <Badge className="rounded-full bg-[#3674B5] px-2.5 py-0.5 font-mono text-xs font-semibold text-white hover:bg-[#3674B5]">
                            Latest: {trendPoints[trendPoints.length - 1]}%
                          </Badge>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent>
                      {trendPoints.length === 0 ? (
                        <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-[#E2E8F0] bg-[#F4F8FB]/60 text-xs text-[#52657A]">
                          Complete quizzes above to visualize your accuracy trend
                          over time.
                        </div>
                      ) : (
                        <div className="w-full overflow-hidden rounded-xl bg-[#F4F8FB]/50 p-3">
                          <svg
                            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                            className="h-44 w-full"
                            role="img"
                            aria-label="Quiz accuracy trend chart"
                          >
                            <defs>
                              <linearGradient
                                id="workspaceAccuracyAreaGradient"
                                x1="0"
                                y1="0"
                                x2="0"
                                y2="1"
                              >
                                <stop
                                  offset="0%"
                                  stopColor="#A1E3F9"
                                  stopOpacity="0.55"
                                />
                                <stop
                                  offset="100%"
                                  stopColor="#A1E3F9"
                                  stopOpacity="0.02"
                                />
                              </linearGradient>
                            </defs>

                            {[25, 50, 75, 100].map((tick) => {
                              const y =
                                chartPadY + ((100 - tick) / 100) * usableH;
                              return (
                                <line
                                  key={tick}
                                  x1={chartPadX}
                                  y1={y}
                                  x2={chartWidth - chartPadX}
                                  y2={y}
                                  stroke="#E2E8F0"
                                  strokeDasharray="3 3"
                                />
                              );
                            })}

                            {areaPath && (
                              <path
                                d={areaPath}
                                fill="url(#workspaceAccuracyAreaGradient)"
                              />
                            )}
                            {linePath && (
                              <path
                                d={linePath}
                                fill="none"
                                stroke="#3674B5"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            )}

                            {svgCoords.map((pt, idx) => (
                              <circle
                                key={idx}
                                cx={pt.x}
                                cy={pt.y}
                                r="4.5"
                                fill="#FFFFFF"
                                stroke="#3674B5"
                                strokeWidth="2.5"
                              />
                            ))}
                          </svg>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}
            </section>
          </>
        ) : (
          /* View B: Topic Selection & Quiz Configuration */
          <section className="space-y-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge className="rounded-full bg-[#D1F8EF] px-2.5 py-0.5 text-xs font-semibold text-[#3674B5] hover:bg-[#D1F8EF]">
                    {extraction.documentType.toUpperCase()}
                  </Badge>
                  <span className="font-mono text-xs text-[#52657A]">
                    {extraction.topics.length} key topics extracted
                  </span>
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
                  {extraction.documentName}
                </h1>
              </div>

              <Button
                type="button"
                variant="outline"
                className="rounded-xl border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F4F8FB]"
                onClick={handleResetToUpload}
              >
                <ArrowLeft className="size-4" />
                Upload Another Document
              </Button>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              {/* Extracted Topics List */}
              <div className="space-y-4 lg:col-span-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-[#0F172A]">
                    Select Topics to Study ({selectedTopicIds.length}/
                    {extraction.topics.length})
                  </h2>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl border-[#E2E8F0] bg-white text-xs font-semibold text-[#3674B5] hover:bg-[#D1F8EF]/40"
                    onClick={handleToggleAllTopics}
                  >
                    {allSelected ? "Deselect All" : "Select All"}
                  </Button>
                </div>

                <div className="space-y-3">
                  {extraction.topics.map((topic) => {
                    const isChecked = selectedTopicIds.includes(topic.id);
                    const citation =
                      topic.sourceReference || topic.citations?.[0] || "Document";

                    return (
                      <Card
                        key={topic.id}
                        className={`cursor-pointer rounded-2xl border bg-white shadow-[0_4px_16px_rgba(54,116,181,0.04)] transition-all ${
                          isChecked
                            ? "border-[#3674B5] bg-[#D1F8EF]/15"
                            : "border-[#E2E8F0] hover:border-[#578FCA]"
                        }`}
                        onClick={() => toggleTopic(topic.id)}
                      >
                        <CardContent className="flex items-start gap-3.5 pt-5">
                          <Checkbox
                            id={`topic-${topic.id}`}
                            checked={isChecked}
                            onCheckedChange={() => toggleTopic(topic.id)}
                            onClick={(e) => e.stopPropagation()}
                            className="mt-1"
                          />
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <Label
                                htmlFor={`topic-${topic.id}`}
                                className="cursor-pointer text-base font-bold text-[#0F172A]"
                              >
                                {topic.title}
                              </Label>
                              <Badge className="rounded-full bg-[#D1F8EF] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#3674B5] hover:bg-[#D1F8EF]">
                                {citation}
                              </Badge>
                            </div>
                            <p className="text-sm leading-relaxed text-[#52657A]">
                              {topic.summary}
                            </p>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </div>

              {/* Quiz Configuration Panel */}
              <div className="lg:col-span-1">
                <Card className="sticky top-8 rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg font-bold text-[#0F172A]">
                      <SlidersHorizontal className="size-4 text-[#3674B5]" />
                      Quiz Configuration
                    </CardTitle>
                    <CardDescription className="text-[#52657A]">
                      Customize your 4-option multiple-choice exam settings.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="space-y-3">
                      <Label className="text-xs font-semibold tracking-wide text-[#52657A] uppercase">
                        Question Count
                      </Label>
                      <RadioGroup
                        value={String(questionCount)}
                        onValueChange={(value) =>
                          setQuestionCount(
                            Number(value) as QuizQuestionCount
                          )
                        }
                        className="grid grid-cols-2 gap-2"
                      >
                        {QUESTION_COUNTS.map((count) => (
                          <Label
                            key={count}
                            htmlFor={`count-${count}`}
                            className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 font-mono text-xs font-semibold transition-colors ${
                              questionCount === count
                                ? "border-[#3674B5] bg-[#D1F8EF]/40 text-[#3674B5]"
                                : "border-[#E2E8F0] bg-[#F4F8FB] text-[#52657A] hover:bg-white"
                            }`}
                          >
                            <RadioGroupItem
                              id={`count-${count}`}
                              value={String(count)}
                            />
                            <span>{count} Questions</span>
                          </Label>
                        ))}
                      </RadioGroup>
                    </div>

                    <div className="space-y-3">
                      <Label className="text-xs font-semibold tracking-wide text-[#52657A] uppercase">
                        Difficulty Level
                      </Label>
                      <RadioGroup
                        value={difficulty}
                        onValueChange={(value) =>
                          setDifficulty(value as QuizDifficulty)
                        }
                        className="grid gap-2"
                      >
                        {DIFFICULTY_LEVELS.map((level) => (
                          <Label
                            key={level}
                            htmlFor={`difficulty-${level}`}
                            className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${
                              difficulty === level
                                ? "border-[#3674B5] bg-[#D1F8EF]/40 text-[#3674B5]"
                                : "border-[#E2E8F0] bg-[#F4F8FB] text-[#52657A] hover:bg-white"
                            }`}
                          >
                            <RadioGroupItem
                              id={`difficulty-${level}`}
                              value={level}
                            />
                            <span>{level}</span>
                          </Label>
                        ))}
                      </RadioGroup>
                    </div>

                    {selectedTopicIds.length === 0 && (
                      <Alert variant="destructive" className="rounded-xl">
                        <AlertTriangle className="size-4" />
                        <AlertDescription>
                          Select at least one topic to start a quiz.
                        </AlertDescription>
                      </Alert>
                    )}

                    <Button
                      type="button"
                      className="h-11 w-full rounded-xl bg-[#3674B5] font-semibold text-white shadow-sm hover:bg-[#2B5D94]"
                      size="lg"
                      disabled={selectedTopicIds.length === 0}
                      onClick={handleStartQuiz}
                    >
                      <Play className="size-4" />
                      Start Quiz
                    </Button>
                  </CardContent>
                </Card>
              </div>
            </div>
          </section>
        )}
        </div>
      </main>
    </div>
  );
}
