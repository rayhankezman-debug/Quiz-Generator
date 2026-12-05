"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  FileText,
  History,
  Loader2,
  Play,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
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

function hasWeakTopic(session: QuizSessionHistory): boolean {
  if (Array.isArray(session.weak_topic_ids) && session.weak_topic_ids.length > 0) {
    return true;
  }
  if (Array.isArray(session.topic_performance)) {
    return session.topic_performance.some(
      (topic) => topic.needs_review || topic.accuracy < 70
    );
  }
  return false;
}

export default function WorkspacePage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [profile, setProfile] = useState<Pick<
    UserProfile,
    "id" | "email" | "full_name"
  > | null>(null);
  const [history, setHistory] = useState<QuizSessionHistory[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [sessionToDelete, setSessionToDelete] =
    useState<QuizSessionHistory | null>(null);
  const [isDeletingSession, setIsDeletingSession] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzingFileName, setAnalyzingFileName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [extraction, setExtraction] = useState<ExtractionResult | null>(null);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [questionCount, setQuestionCount] = useState<QuizQuestionCount>(10);
  const [difficulty, setDifficulty] = useState<QuizDifficulty>("Medium");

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

        const [profileResult, historyResult] = await Promise.all([
          supabase
            .from("profiles")
            .select("id, email, full_name")
            .eq("id", user.id)
            .single(),
          supabase
            .from("quiz_sessions")
            .select("*")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(10),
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

        if (!historyResult.error && Array.isArray(historyResult.data)) {
          setHistory(historyResult.data as QuizSessionHistory[]);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingHistory(false);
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

  const handleDeleteSession = async () => {
    if (!sessionToDelete) return;

    setIsDeletingSession(true);
    setHistoryError(null);

    try {
      const supabase = createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw new Error("Your session expired. Please sign in again.");
      }

      const { error: deleteError } = await supabase
        .from("quiz_sessions")
        .delete()
        .eq("id", sessionToDelete.id)
        .eq("user_id", user.id);

      if (deleteError) {
        throw new Error(deleteError.message);
      }

      setHistory((prev) =>
        prev.filter((item) => item.id !== sessionToDelete.id)
      );
      setSessionToDelete(null);
    } catch (err) {
      setHistoryError(
        err instanceof Error
          ? err.message
          : "Unable to delete this study session. Please try again."
      );
    } finally {
      setIsDeletingSession(false);
    }
  };

  const allSelected =
    extraction !== null &&
    extraction.topics.length > 0 &&
    selectedTopicIds.length === extraction.topics.length;

  return (
    <div className="min-h-screen bg-muted/20">
      <Navbar userName={profile?.full_name} userEmail={profile?.email} />

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
        {!extraction ? (
          <>
            {/* View A: Upload & Recent Study History */}
            <section className="space-y-4">
              <div className="space-y-1">
                <h1 className="text-2xl font-bold tracking-tight">Study Workspace</h1>
                <p className="text-sm text-muted-foreground">
                  Upload a PDF, Word document, or PowerPoint deck (up to 50 MB) to extract
                  key topics and generate an exam-mode quiz.
                </p>
              </div>

              {uploadError && (
                <Alert variant="destructive">
                  <AlertTriangle className="size-4" />
                  <AlertTitle>Upload Error</AlertTitle>
                  <AlertDescription>{uploadError}</AlertDescription>
                </Alert>
              )}

              {isAnalyzing ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <Loader2 className="size-5 animate-spin text-primary" />
                      Analyzing &ldquo;{analyzingFileName}&rdquo;...
                    </CardTitle>
                    <CardDescription>
                      Extracting 5–10 key study topics with page and slide citations. This
                      may take a moment for larger files.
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
                  className={`border-2 border-dashed transition-colors ${
                    isDragging
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/50"
                  }`}
                >
                  <CardContent className="flex flex-col items-center justify-center gap-4 py-12 text-center">
                    <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <UploadCloud className="size-7" />
                    </div>

                    <div className="space-y-1">
                      <h2 className="text-lg font-semibold">
                        Drag and drop your study material here
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        Supports <span className="font-medium">.pdf</span>,{" "}
                        <span className="font-medium">.docx</span>, and{" "}
                        <span className="font-medium">.pptx</span> files up to 50 MB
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
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Sparkles className="size-4" />
                      Choose Document
                    </Button>
                  </CardContent>
                </Card>
              )}
            </section>

            <section className="space-y-4">
              <div className="flex items-center gap-2">
                <History className="size-5 text-muted-foreground" />
                <h2 className="text-lg font-semibold tracking-tight">
                  Recent Study History
                </h2>
              </div>

              {isLoadingHistory ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Skeleton className="h-24 rounded-xl" />
                  <Skeleton className="h-24 rounded-xl" />
                </div>
              ) : history.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center gap-2 py-10 text-center">
                    <BookOpen className="size-8 text-muted-foreground/60" />
                    <p className="text-sm font-medium">No quiz sessions yet</p>
                    <p className="text-xs text-muted-foreground">
                      Upload a document above to extract topics and take your first quiz.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {history.map((session) => {
                    const needsReview = hasWeakTopic(session);
                    const accuracy = Math.round(session.accuracy_percentage ?? 0);

                    return (
                      <Link
                        key={session.id}
                        href={`/quiz?sessionId=${encodeURIComponent(session.id)}`}
                        className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <Card className="h-full transition-all duration-150 group-hover:border-primary/50 group-hover:bg-muted/30 group-hover:shadow-sm">
                          <CardContent className="flex items-start justify-between gap-4 pt-5">
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex items-center gap-2">
                                <FileText className="size-4 shrink-0 text-primary" />
                                <p className="truncate font-medium transition-colors group-hover:text-primary">
                                  {session.document_name}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <span className="flex items-center gap-1.5">
                                  <Calendar className="size-3.5" />
                                  {new Date(session.created_at).toLocaleDateString(
                                    "en-US",
                                    {
                                      year: "numeric",
                                      month: "short",
                                      day: "numeric",
                                    }
                                  )}
                                </span>
                                <Badge
                                  variant="outline"
                                  className="gap-1 text-[11px] font-medium text-muted-foreground transition-colors group-hover:border-primary/40 group-hover:text-primary"
                                >
                                  View Review
                                  <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
                                </Badge>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-start gap-2">
                              <div className="flex flex-col items-end gap-1.5">
                                <Badge variant="secondary">
                                  {session.score}/{session.total_questions} ({accuracy}%)
                                </Badge>
                                {needsReview && (
                                  <Badge variant="destructive" className="gap-1">
                                    <AlertTriangle className="size-3" />
                                    Needs Review
                                  </Badge>
                                )}
                              </div>

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Delete ${session.document_name} session`}
                                title="Delete study session"
                                className="size-7 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setHistoryError(null);
                                  setSessionToDelete(session);
                                }}
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            <Dialog
              open={sessionToDelete !== null}
              onOpenChange={(open) => {
                if (!open && !isDeletingSession) {
                  setSessionToDelete(null);
                  setHistoryError(null);
                }
              }}
            >
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Delete Study Session?</DialogTitle>
                  <DialogDescription>
                    This will permanently remove this quiz session
                    {sessionToDelete?.document_name
                      ? ` ("${sessionToDelete.document_name}")`
                      : ""}{" "}
                    from your study history.
                  </DialogDescription>
                </DialogHeader>

                {historyError && (
                  <Alert variant="destructive">
                    <AlertTriangle className="size-4" />
                    <AlertDescription>{historyError}</AlertDescription>
                  </Alert>
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isDeletingSession}
                    onClick={() => {
                      setSessionToDelete(null);
                      setHistoryError(null);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={isDeletingSession}
                    onClick={() => void handleDeleteSession()}
                  >
                    {isDeletingSession ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Deleting...
                      </>
                    ) : (
                      "Delete"
                    )}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        ) : (
          /* View B: Topic Selection & Quiz Configuration */
          <section className="space-y-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">
                    {extraction.documentType.toUpperCase()}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {extraction.topics.length} key topics extracted
                  </span>
                </div>
                <h1 className="text-2xl font-bold tracking-tight">
                  {extraction.documentName}
                </h1>
              </div>

              <Button
                type="button"
                variant="outline"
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
                  <h2 className="text-lg font-semibold">
                    Select Topics to Study ({selectedTopicIds.length}/
                    {extraction.topics.length})
                  </h2>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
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
                        className={`cursor-pointer transition-colors ${
                          isChecked
                            ? "border-primary bg-primary/[0.02]"
                            : "hover:border-muted-foreground/30"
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
                                className="cursor-pointer text-base font-semibold"
                              >
                                {topic.title}
                              </Label>
                              <Badge variant="outline">{citation}</Badge>
                            </div>
                            <p className="text-sm leading-relaxed text-muted-foreground">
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
                <Card className="sticky top-24">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <SlidersHorizontal className="size-4" />
                      Quiz Configuration
                    </CardTitle>
                    <CardDescription>
                      Customize your 4-option multiple-choice exam settings.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <div className="space-y-3">
                      <Label className="text-sm font-medium">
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
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
                              questionCount === count
                                ? "border-primary bg-primary/5"
                                : "hover:bg-muted/50"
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
                      <Label className="text-sm font-medium">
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
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
                              difficulty === level
                                ? "border-primary bg-primary/5"
                                : "hover:bg-muted/50"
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
                      <Alert variant="destructive">
                        <AlertTriangle className="size-4" />
                        <AlertDescription>
                          Select at least one topic to start a quiz.
                        </AlertDescription>
                      </Alert>
                    )}

                    <Button
                      type="button"
                      className="w-full"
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
      </main>
    </div>
  );
}
