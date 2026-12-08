"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { AuthSplitShell } from "@/components/auth/AuthSplitShell";
import { FaceScanner } from "@/components/auth/FaceScanner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { verifyFaceMatch } from "@/lib/face-recognition";
import { createClient } from "@/lib/supabase/client";

type LoginStep = "credentials" | "face_verify";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("redirectTo") || "/";

  const [step, setStep] = useState<LoginStep>("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [storedDescriptor, setStoredDescriptor] = useState<number[] | null>(null);
  const [userName, setUserName] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationFailed, setVerificationFailed] = useState(false);
  const [verificationSuccess, setVerificationSuccess] = useState(false);

  const handleCredentialsSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const supabase = createClient();
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (authError) {
        throw new Error(authError.message);
      }

      if (!authData.user) {
        throw new Error("Sign in failed. Please check your credentials and try again.");
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("full_name, face_descriptor")
        .eq("id", authData.user.id)
        .single();

      if (profileError || !profile) {
        await supabase.auth.signOut();
        throw new Error(
          "Could not load your biometric profile. Please ensure your account completed registration."
        );
      }

      const descriptor = profile.face_descriptor as number[] | null;
      if (!Array.isArray(descriptor) || descriptor.length !== 128) {
        await supabase.auth.signOut();
        throw new Error(
          "No valid face biometric data is enrolled for this account. Please register a new account or contact support."
        );
      }

      setUserName(profile.full_name ?? authData.user.email ?? null);
      setStoredDescriptor(descriptor);
      setVerificationFailed(false);
      setStep("face_verify");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to sign in. Please try again."
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleFaceVerify = async (liveDescriptor: number[]) => {
    if (!storedDescriptor) return;

    setError(null);
    setVerificationFailed(false);

    const { isMatch, distance } = verifyFaceMatch(liveDescriptor, storedDescriptor, 0.5);

    if (!isMatch) {
      setVerificationFailed(true);
      setError(
        `Face verification failed (Euclidean distance: ${distance.toFixed(3)}, required < 0.500). Please adjust your lighting and try again.`
      );
      return;
    }

    setVerificationSuccess(true);
    router.push(redirectTo);
    router.refresh();
  };

  const handleSignOutCancel = async () => {
    setIsLoading(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      setStoredDescriptor(null);
      setUserName(null);
      setVerificationFailed(false);
      setVerificationSuccess(false);
      setError(null);
      setStep("credentials");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Badge className="rounded-full bg-[#D1F8EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#3674B5] hover:bg-[#D1F8EF]">
            {step === "credentials" ? "Step 1 of 2" : "Step 2 of 2"}
          </Badge>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#52657A]">
            <ShieldCheck className="size-3.5 text-[#3674B5]" />
            Biometric MFA
          </span>
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-[#0F172A]">
          {step === "credentials" ? "Welcome back" : "Biometric Face Verification"}
        </h2>
        <p className="text-sm text-[#52657A]">
          {step === "credentials"
            ? "Sign in with your university email and quick face verification."
            : userName
              ? `Welcome back, ${userName}. Verify your face to unlock your workspace.`
              : "Verify your face to unlock your workspace."}
        </p>
      </div>

      {error && (
        <Alert variant="destructive" className="rounded-xl">
          <ShieldAlert className="size-4" />
          <AlertTitle>
            {verificationFailed ? "Verification Mismatch" : "Authentication Error"}
          </AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {verificationSuccess && (
        <Alert className="rounded-xl border-[#A1E3F9] bg-[#D1F8EF]/60 text-[#0F172A]">
          <CheckCircle2 className="size-4 text-[#3674B5]" />
          <AlertTitle className="text-[#3674B5]">Face Verified</AlertTitle>
          <AlertDescription className="text-[#52657A]">
            Identity confirmed. Redirecting to your workspace...
          </AlertDescription>
        </Alert>
      )}

      {step === "credentials" && (
        <form onSubmit={handleCredentialsSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="login-email" className="text-xs font-semibold text-[#0F172A]">
              Email address
            </Label>
            <Input
              id="login-email"
              type="email"
              placeholder="alex@university.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              className="h-11 rounded-xl border-[#E2E8F0] bg-[#F4F8FB] px-3.5 text-sm text-[#0F172A] placeholder:text-[#52657A]/60 focus-visible:bg-white"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="login-password" className="text-xs font-semibold text-[#0F172A]">
              Password
            </Label>
            <Input
              id="login-password"
              type="password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              className="h-11 rounded-xl border-[#E2E8F0] bg-[#F4F8FB] px-3.5 text-sm text-[#0F172A] placeholder:text-[#52657A]/60 focus-visible:bg-white"
            />
          </div>

          <Button
            type="submit"
            className="h-11 w-full rounded-xl bg-[#3674B5] font-semibold text-white shadow-sm hover:bg-[#2B5D94]"
            disabled={isLoading}
          >
            <KeyRound className="size-4" />
            <span>{isLoading ? "Signing in..." : "Continue to Face Verification"}</span>
          </Button>
        </form>
      )}

      {step === "face_verify" && (
        <div className="space-y-3">
          <FaceScanner
            mode="verify"
            title="Biometric Face Verification"
            description="Look at the camera to verify your identity (Euclidean distance < 0.5)."
            captureLabel="Verify Face & Enter Workspace"
            isSubmitting={verificationSuccess}
            disabled={verificationSuccess || isLoading}
            onCapture={handleFaceVerify}
          />

          <div className="flex flex-col gap-2 sm:flex-row">
            {verificationFailed && (
              <Button
                type="button"
                variant="secondary"
                className="h-10 w-full rounded-xl bg-[#D1F8EF] font-semibold text-[#3674B5] hover:bg-[#D1F8EF]/80"
                onClick={() => {
                  setVerificationFailed(false);
                  setError(null);
                }}
              >
                <RefreshCw className="size-4" />
                Retry Scan
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              className="h-10 w-full rounded-xl border-[#E2E8F0] text-[#52657A] hover:bg-[#F4F8FB] hover:text-[#0F172A]"
              disabled={isLoading || verificationSuccess}
              onClick={() => void handleSignOutCancel()}
            >
              <LogOut className="size-4" />
              Sign Out
            </Button>
          </div>
        </div>
      )}

      <div className="border-t border-[#E2E8F0] pt-4 text-center">
        <p className="text-sm text-[#52657A]">
          Don&apos;t have an account?{" "}
          <Link href="/register" className="font-semibold text-[#578FCA] hover:text-[#3674B5] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <AuthSplitShell activeTab="login">
      <Suspense
        fallback={
          <div className="rounded-2xl border border-[#E2E8F0] bg-[#F4F8FB] p-6 text-center text-sm text-[#52657A]">
            Loading sign-in form...
          </div>
        }
      >
        <LoginFormContent />
      </Suspense>
    </AuthSplitShell>
  );
}
