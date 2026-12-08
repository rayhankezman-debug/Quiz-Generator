"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  LogOut,
  Save,
  ShieldCheck,
} from "lucide-react";
import { FaceScanner } from "@/components/auth/FaceScanner";
import { LogoutConfirmDialog } from "@/components/layout/LogoutConfirmDialog";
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
import type { UserProfile } from "@/types/study";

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
  const [isLogoutDialogOpen, setIsLogoutDialogOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push("/login");
      router.refresh();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [fullNameInput, setFullNameInput] = useState("");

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

        const { data: profileData, error: profileError } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .single();

        if (cancelled) return;

        if (profileError && profileError.code !== "PGRST116") {
          throw new Error(profileError.message);
        }

        const loadedProfile: UserProfile = profileData
          ? (profileData as UserProfile)
          : {
              id: user.id,
              email: user.email ?? "",
              full_name:
                (user.user_metadata?.full_name as string | undefined) ?? null,
              avatar_url: null,
              face_descriptor: null,
              face_enrolled_at: null,
              created_at: user.created_at,
              updated_at: user.created_at,
            };

        setProfile(loadedProfile);
        setFullNameInput(loadedProfile.full_name ?? "");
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
      setSuccessMessage(
        "Your face biometric data has been re-enrolled successfully."
      );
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
    Array.isArray(profile?.face_descriptor) &&
    profile.face_descriptor.length === 128;

  return (
    <div className="min-h-screen bg-[#F4F8FB] md:flex">
      <Navbar userName={profile?.full_name} userEmail={profile?.email} />

      <main className="min-w-0 max-w-full flex-1 overflow-x-hidden px-4 py-5 md:px-8 md:py-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] sm:text-[28px]">
              Account &amp; Biometric Settings
            </h1>
            <p className="text-sm text-[#52657A]">
              Manage your profile details and on-device facial verification
              credentials.
            </p>
          </div>

          {error && (
            <Alert variant="destructive" className="rounded-2xl">
              <AlertTriangle className="size-4" />
              <AlertTitle>Error</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {successMessage && (
            <Alert className="rounded-2xl border-[#A1E3F9] bg-[#D1F8EF]/60 text-[#0F172A]">
              <CheckCircle2 className="size-4 text-[#3674B5]" />
              <AlertTitle className="text-[#3674B5]">Saved</AlertTitle>
              <AlertDescription className="text-[#52657A]">
                {successMessage}
              </AlertDescription>
            </Alert>
          )}

          {isLoading ? (
            <div className="space-y-6">
              <Skeleton className="h-32 rounded-2xl" />
              <Skeleton className="h-60 rounded-2xl" />
            </div>
          ) : (
            <>
              {/* Profile Identity & Biometric Banner Card */}
              <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                <CardContent className="flex flex-col justify-between gap-4 p-6 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-4">
                    <Avatar className="size-14 bg-[#3674B5] text-white">
                      <AvatarFallback className="bg-[#3674B5] text-base font-bold text-white">
                        {getInitials(profile?.full_name, profile?.email)}
                      </AvatarFallback>
                    </Avatar>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="truncate text-lg font-bold text-[#0F172A]">
                          {profile?.full_name || "Unnamed Student"}
                        </h2>
                        <Badge
                          className={`gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            isFaceEnrolled
                              ? "bg-[#D1F8EF] text-[#3674B5] hover:bg-[#D1F8EF]"
                              : "bg-rose-100 text-rose-700 hover:bg-rose-100"
                          }`}
                        >
                          <ShieldCheck className="size-3" />
                          {isFaceEnrolled
                            ? "Biometric Face ID Enrolled"
                            : "Face ID Not Enrolled"}
                        </Badge>
                      </div>
                      <p className="truncate font-mono text-xs text-[#52657A]">
                        {profile?.email}
                      </p>
                      <p className="text-xs text-[#52657A]">
                        Last Biometric Enrollment:{" "}
                        <span className="font-medium text-[#0F172A]">
                          {profile?.face_enrolled_at
                            ? new Date(
                                profile.face_enrolled_at
                              ).toLocaleDateString("en-US", {
                                year: "numeric",
                                month: "short",
                                day: "numeric",
                              })
                            : "No face data recorded yet"}
                        </span>
                      </p>
                    </div>
                  </div>

                  <Dialog
                    open={isFaceDialogOpen}
                    onOpenChange={setIsFaceDialogOpen}
                  >
                    <DialogTrigger
                      render={
                        <Button
                          type="button"
                          variant="outline"
                          className="h-10 shrink-0 rounded-full border-[#E2E8F0] bg-white px-4 text-xs font-semibold text-[#0F172A] hover:bg-[#F4F8FB]"
                        />
                      }
                    >
                      <Camera className="size-4 text-[#3674B5]" />
                      <span>Re-scan Face Descriptor</span>
                    </DialogTrigger>
                    <DialogContent className="rounded-2xl border-[#E2E8F0] bg-white sm:max-w-md">
                      <DialogHeader>
                        <DialogTitle className="text-[#0F172A]">
                          Re-enroll Face Biometric Data
                        </DialogTitle>
                        <DialogDescription className="text-[#52657A]">
                          Capture a fresh scan to replace your stored facial
                          signature.
                        </DialogDescription>
                      </DialogHeader>
                      <FaceScanner
                        mode="enroll"
                        title="Capture New Face Scan"
                        description="Position your face clearly inside the frame."
                        captureLabel="Save New Face Data"
                        isSubmitting={isUpdatingFace}
                        onCapture={handleReEnrollFace}
                      />
                    </DialogContent>
                  </Dialog>
                </CardContent>
              </Card>

              {/* Account Information Form */}
              <Card className="rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_8px_28px_rgba(54,116,181,0.06)]">
                <CardHeader>
                  <CardTitle className="text-base font-bold text-[#0F172A]">
                    Account Information
                  </CardTitle>
                  <CardDescription className="text-xs text-[#52657A]">
                    Update your display name shown across StudyPulse AI.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleSaveName} className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="profile-full-name"
                          className="text-xs font-semibold text-[#0F172A]"
                        >
                          Full Name
                        </Label>
                        <Input
                          id="profile-full-name"
                          type="text"
                          value={fullNameInput}
                          onChange={(e) => setFullNameInput(e.target.value)}
                          placeholder="Enter your full name"
                          required
                          className="h-10 rounded-xl border-[#E2E8F0] bg-[#F4F8FB] px-3 text-sm text-[#0F172A] focus-visible:bg-white"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label
                          htmlFor="profile-email"
                          className="text-xs font-semibold text-[#0F172A]"
                        >
                          Email Address
                        </Label>
                        <Input
                          id="profile-email"
                          type="email"
                          value={profile?.email ?? ""}
                          disabled
                          className="h-10 rounded-xl border-[#E2E8F0] bg-[#F4F8FB] px-3 font-mono text-xs text-[#52657A]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <Button
                        type="submit"
                        disabled={isSavingName}
                        className="h-10 rounded-xl bg-[#3674B5] px-5 text-xs font-semibold text-white shadow-sm hover:bg-[#2B5D94]"
                      >
                        <Save className="size-3.5" />
                        <span>{isSavingName ? "Saving..." : "Save Changes"}</span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        disabled={isLoggingOut}
                        onClick={() => setIsLogoutDialogOpen(true)}
                        className="h-10 rounded-full border-rose-200 px-5 text-xs font-semibold text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <LogOut className="size-3.5" />
                        <span>Logout</span>
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </main>

      <LogoutConfirmDialog
        open={isLogoutDialogOpen}
        onOpenChange={setIsLogoutDialogOpen}
        isLoading={isLoggingOut}
        onConfirm={handleLogout}
      />
    </div>
  );
}
