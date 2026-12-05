"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Award,
  BookCheck,
  Camera,
  CheckCircle2,
  Save,
  ShieldCheck,
  User as UserIcon,
} from "lucide-react";
import { FaceScanner } from "@/components/auth/FaceScanner";
import { Navbar } from "@/components/layout/Navbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import type { QuizSessionHistory, UserProfile } from "@/types/study";

interface StudyStats {
  totalQuizzes: number;
  averageScore: number;
  weakTopicsCount: number;
}

function getInitials(name?: string | null, email?: string | null): string {
  const source = name?.trim() || email?.trim() || "U";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export default function ProfilePage() {
  const router = useRouter();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [fullNameInput, setFullNameInput] = useState("");
  const [stats, setStats] = useState<StudyStats>({
    totalQuizzes: 0,
    averageScore: 0,
    weakTopicsCount: 0,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isSavingName, setIsSavingName] = useState(false);
  const [isUpdatingFace, setIsUpdatingFace] = useState(false);
  const [isFaceDialogOpen, setIsFaceDialogOpen] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadProfileData() {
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
          supabase.from("profiles").select("*").eq("id", user.id).single(),
          supabase
            .from("quiz_sessions")
            .select("id, accuracy_percentage, weak_topic_ids")
            .eq("user_id", user.id),
        ]);

        if (cancelled) return;

        if (profileResult.error && profileResult.error.code !== "PGRST116") {
          throw new Error(profileResult.error.message);
        }

        const loadedProfile: UserProfile = profileResult.data
          ? (profileResult.data as UserProfile)
          : {
              id: user.id,
              email: user.email ?? "",
              full_name: (user.user_metadata?.full_name as string | undefined) ?? null,
              avatar_url: null,
              face_descriptor: null,
              face_enrolled_at: null,
              created_at: user.created_at,
              updated_at: user.created_at,
            };

        setProfile(loadedProfile);
        setFullNameInput(loadedProfile.full_name ?? "");

        if (sessionsResult.error) {
          throw new Error(sessionsResult.error.message);
        }

        const sessions = (sessionsResult.data ?? []) as Pick<
          QuizSessionHistory,
          "id" | "accuracy_percentage" | "weak_topic_ids"
        >[];

        const totalQuizzes = sessions.length;
        const averageScore =
          totalQuizzes > 0
            ? Math.round(
                sessions.reduce((sum, item) => sum + (item.accuracy_percentage ?? 0), 0) /
                  totalQuizzes
              )
            : 0;

        const uniqueWeakTopics = new Set<string>();
        sessions.forEach((session) => {
          (session.weak_topic_ids ?? []).forEach((topicId) => {
            uniqueWeakTopics.add(topicId);
          });
        });

        setStats({
          totalQuizzes,
          averageScore,
          weakTopicsCount: uniqueWeakTopics.size,
        });
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load profile data."
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadProfileData();

    return () => {
      cancelled = true;
    };
  }, [router]);

  const handleSaveName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile) return;

    const trimmedName = fullNameInput.trim();
    if (trimmedName.length < 2) {
      setError("Full name must be at least 2 characters long.");
      return;
    }

    setError(null);
    setSuccessMessage(null);
    setIsSavingName(true);

    try {
      const supabase = createClient();
      const now = new Date().toISOString();

      const { error: updateError } = await supabase
        .from("profiles")
        .upsert(
          {
            id: profile.id,
            email: profile.email,
            full_name: trimmedName,
            updated_at: now,
          },
          { onConflict: "id" }
        );

      if (updateError) {
        throw new Error(updateError.message);
      }

      setProfile((prev) =>
        prev ? { ...prev, full_name: trimmedName, updated_at: now } : prev
      );
      setSuccessMessage("Your full name has been updated.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update your full name."
      );
    } finally {
      setIsSavingName(false);
    }
  };

  const handleReEnrollFace = async (descriptor: number[]) => {
    if (!profile) return;

    setError(null);
    setSuccessMessage(null);
    setIsUpdatingFace(true);

    try {
      const supabase = createClient();
      const now = new Date().toISOString();

      const { error: updateError } = await supabase
        .from("profiles")
        .upsert(
          {
            id: profile.id,
            email: profile.email,
            full_name: profile.full_name,
            face_descriptor: descriptor,
            face_enrolled_at: now,
            updated_at: now,
          },
          { onConflict: "id" }
        );

      if (updateError) {
        throw new Error(updateError.message);
      }

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              face_descriptor: descriptor,
              face_enrolled_at: now,
              updated_at: now,
            }
          : prev
      );
      setIsFaceDialogOpen(false);
      setSuccessMessage("Your face biometric data has been re-enrolled successfully.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update face biometric data."
      );
    } finally {
      setIsUpdatingFace(false);
    }
  };

  const isFaceEnrolled =
    Array.isArray(profile?.face_descriptor) && profile.face_descriptor.length === 128;

  return (
    <div className="min-h-screen bg-muted/20">
      <Navbar userName={profile?.full_name} userEmail={profile?.email} />

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">Student Profile</h1>
          <p className="text-sm text-muted-foreground">
            Manage your account details, review overall quiz performance, and update your
            biometric face enrollment.
          </p>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>Error</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {successMessage && (
          <Alert>
            <CheckCircle2 className="size-4 text-emerald-600" />
            <AlertTitle>Saved</AlertTitle>
            <AlertDescription>{successMessage}</AlertDescription>
          </Alert>
        )}

        {isLoading ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <Skeleton className="h-28 rounded-xl" />
              <Skeleton className="h-28 rounded-xl" />
              <Skeleton className="h-28 rounded-xl" />
            </div>
            <Skeleton className="h-64 rounded-xl" />
          </div>
        ) : (
          <>
            <section className="grid gap-4 sm:grid-cols-3">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardDescription>Total Quizzes Taken</CardDescription>
                  <BookCheck className="size-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold">{stats.totalQuizzes}</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardDescription>Average Score</CardDescription>
                  <Award className="size-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold">{stats.averageScore}%</p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardDescription>Weak Topics Count</CardDescription>
                  <AlertTriangle className="size-4 text-amber-500" />
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold">{stats.weakTopicsCount}</p>
                </CardContent>
              </Card>
            </section>

            <div className="grid gap-6 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <UserIcon className="size-4" />
                    Account Information
                  </CardTitle>
                  <CardDescription>
                    Update your display name shown across StudyPulse AI.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="flex items-center gap-4">
                    <Avatar size="lg">
                      <AvatarFallback>
                        {getInitials(profile?.full_name, profile?.email)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {profile?.full_name || "Unnamed Student"}
                      </p>
                      <p className="truncate text-sm text-muted-foreground">
                        {profile?.email}
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleSaveName} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="profile-full-name">Full Name</Label>
                      <Input
                        id="profile-full-name"
                        type="text"
                        value={fullNameInput}
                        onChange={(e) => setFullNameInput(e.target.value)}
                        placeholder="Enter your full name"
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="profile-email">Email Address</Label>
                      <Input
                        id="profile-email"
                        type="email"
                        value={profile?.email ?? ""}
                        disabled
                      />
                    </div>

                    <Button type="submit" disabled={isSavingName}>
                      <Save className="size-4" />
                      <span>{isSavingName ? "Saving..." : "Save Changes"}</span>
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <ShieldCheck className="size-4" />
                    Biometric Face Data
                  </CardTitle>
                  <CardDescription>
                    Your 128-dimensional face signature is used for login verification.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-4">
                    <div className="space-y-1">
                      <p className="text-sm font-medium">Enrollment Status</p>
                      <p className="text-xs text-muted-foreground">
                        {profile?.face_enrolled_at
                          ? `Last updated on ${new Date(
                              profile.face_enrolled_at
                            ).toLocaleDateString("en-US", {
                              year: "numeric",
                              month: "short",
                              day: "numeric",
                            })}`
                          : "No face data recorded yet."}
                      </p>
                    </div>
                    <Badge
                      variant={isFaceEnrolled ? "default" : "destructive"}
                      className={
                        isFaceEnrolled
                          ? "bg-emerald-600 text-white hover:bg-emerald-600"
                          : undefined
                      }
                    >
                      {isFaceEnrolled ? "Enrolled" : "Not Enrolled"}
                    </Badge>
                  </div>

                  <Dialog open={isFaceDialogOpen} onOpenChange={setIsFaceDialogOpen}>
                    <DialogTrigger
                      render={<Button type="button" variant="outline" className="w-full" />}
                    >
                      <Camera className="size-4" />
                      <span>Re-enroll Face Data</span>
                    </DialogTrigger>
                    <DialogContent className="sm:max-w-md">
                      <DialogHeader>
                        <DialogTitle>Re-enroll Face Biometric Data</DialogTitle>
                        <DialogDescription>
                          Capture a fresh scan to replace your stored facial signature.
                        </DialogDescription>
                      </DialogHeader>
                      <FaceScanner
                        mode="enroll"
                        title="Capture New Face Scan"
                        description="Position your face clearly inside the circle."
                        captureLabel="Save New Face Data"
                        isSubmitting={isUpdatingFace}
                        onCapture={handleReEnrollFace}
                      />
                    </DialogContent>
                  </Dialog>
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
