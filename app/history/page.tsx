"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  Eye,
  FileText,
  Loader2,
  Trash2,
} from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import type { QuizSessionHistory, UserProfile } from "@/types/study";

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

export default function StudyHistoryPage() {
  const router = useRouter();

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

  useEffect(() => {
    let cancelled = false;

    async function loadHistoryData() {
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
            .limit(25),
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
            full_name:
              (user.user_metadata?.full_name as string | undefined) ?? null,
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

    void loadHistoryData();

    return () => {
      cancelled = true;
    };
  }, [router]);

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

  return (
    <div className="min-h-screen bg-[#F4F8FB] md:flex">
      <Navbar userName={profile?.full_name} userEmail={profile?.email} />

      <main className="min-w-0 max-w-full flex-1 overflow-x-hidden px-4 py-5 md:px-8 md:py-8">
        <div className="mx-auto max-w-6xl space-y-6">
          {/* Page Header */}
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] sm:text-[28px]">
                Study History
              </h1>
              <p className="text-sm text-[#52657A]">
                Review past quiz sessions, inspect tutor explanations, or manage
                saved records.
              </p>
            </div>

            {!isLoadingHistory && (
              <span className="font-mono text-xs font-medium text-[#52657A]">
                {history.length} {history.length === 1 ? "session" : "sessions"}
              </span>
            )}
          </div>

          {/* Sessions Table / Card */}
          {isLoadingHistory ? (
            <div className="space-y-3">
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
            </div>
          ) : history.length === 0 ? (
            <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
              <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                <BookOpen className="size-9 text-[#52657A]/60" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#0F172A]">
                    No quiz sessions yet
                  </p>
                  <p className="text-xs text-[#52657A]">
                    Upload a document or start a diagnostic quiz in your
                    Workspace to see your history here.
                  </p>
                </div>
                <Link href="/">
                  <Button
                    type="button"
                    className="mt-1 h-9 rounded-full bg-[#3674B5] px-4 text-xs font-semibold text-white hover:bg-[#2B5D94]"
                  >
                    Go to Workspace
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ) : (
            <Card className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white py-0 shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
              {/* Table Header */}
              <div className="hidden grid-cols-[minmax(0,1fr)_150px_110px_120px_96px] items-center gap-4 border-b border-[#E2E8F0] bg-[#F4F8FB]/70 px-6 py-3 text-[11px] font-semibold tracking-wider text-[#52657A] uppercase md:grid">
                <span>Document / Topic</span>
                <span>Mode</span>
                <span>Score</span>
                <span>Date</span>
                <span className="text-right">Actions</span>
              </div>

              <div className="divide-y divide-[#E2E8F0]">
                {history.map((session) => {
                  const needsReview = hasWeakTopic(session);
                  const accuracy = Math.round(session.accuracy_percentage ?? 0);
                  const isDiagnostic =
                    session.document_type === "AI_GUIDED_PATH";

                  return (
                    <div
                      key={session.id}
                      className="group grid grid-cols-1 items-center gap-3 px-5 py-4 transition-colors hover:bg-[#F4F8FB]/70 md:grid-cols-[minmax(0,1fr)_150px_110px_120px_96px] md:gap-4 md:px-6"
                    >
                      <Link
                        href={`/quiz?sessionId=${encodeURIComponent(session.id)}`}
                        className="flex min-w-0 items-center gap-2.5 focus-visible:outline-none"
                      >
                        <FileText className="size-4 shrink-0 text-[#3674B5]" />
                        <span className="truncate text-sm font-semibold text-[#0F172A] transition-colors group-hover:text-[#3674B5]">
                          {session.document_name}
                        </span>
                        {needsReview && (
                          <span
                            title="Contains weak topics below 70%"
                            className="inline-block size-2 shrink-0 rounded-full bg-amber-500"
                          />
                        )}
                      </Link>

                      <div>
                        <Badge className="rounded-full bg-[#D1F8EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#3674B5] hover:bg-[#D1F8EF]">
                          {isDiagnostic ? "Diagnostic Quiz" : "Upload Document"}
                        </Badge>
                      </div>

                      <div>
                        <span className="inline-flex items-center rounded-full border border-[#E2E8F0] bg-[#F4F8FB] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#0F172A]">
                          {accuracy}%
                        </span>
                      </div>

                      <div className="text-xs font-medium text-[#52657A]">
                        {new Date(session.created_at).toLocaleDateString(
                          "en-US",
                          {
                            year: "numeric",
                            month: "short",
                            day: "2-digit",
                          }
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <Link
                          href={`/quiz?sessionId=${encodeURIComponent(session.id)}`}
                          aria-label={`Review ${session.document_name}`}
                          title="View Review"
                          className="inline-flex size-8 items-center justify-center rounded-full border border-[#E2E8F0] bg-white text-[#52657A] transition-colors hover:border-[#3674B5] hover:text-[#3674B5]"
                        >
                          <Eye className="size-3.5" />
                        </Link>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          aria-label={`Delete ${session.document_name} session`}
                          title="Delete study session"
                          className="size-8 rounded-full border-[#E2E8F0] bg-white text-[#52657A] hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setHistoryError(null);
                            setSessionToDelete(session);
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      </main>

      <Dialog
        open={sessionToDelete !== null}
        onOpenChange={(open) => {
          if (!open && !isDeletingSession) {
            setSessionToDelete(null);
            setHistoryError(null);
          }
        }}
      >
        <DialogContent className="rounded-2xl border-[#E2E8F0] bg-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#0F172A]">
              Delete Study Session?
            </DialogTitle>
            <DialogDescription className="text-[#52657A]">
              This will permanently remove this quiz session
              {sessionToDelete?.document_name
                ? ` ("${sessionToDelete.document_name}")`
                : ""}{" "}
              from your study history.
            </DialogDescription>
          </DialogHeader>

          {historyError && (
            <Alert variant="destructive" className="rounded-xl">
              <AlertTriangle className="size-4" />
              <AlertDescription>{historyError}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="rounded-xl border-[#E2E8F0]"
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
              className="rounded-xl"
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
    </div>
  );
}
