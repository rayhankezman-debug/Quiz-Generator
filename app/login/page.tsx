"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  GraduationCap,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { FaceScanner } from "@/components/auth/FaceScanner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
    <Card className="w-full max-w-md shadow-sm">
      <CardHeader className="space-y-2">
        <div className="flex items-center justify-between">
          <Badge variant="secondary">
            {step === "credentials" ? "Step 1 of 2" : "Step 2 of 2"}
          </Badge>
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 text-primary" />
            Biometric MFA
          </span>
        </div>
        <CardTitle className="text-xl">
          {step === "credentials"
            ? "Sign in to StudyPulse AI"
            : "Biometric Face Verification"}
        </CardTitle>
        <CardDescription>
          {step === "credentials"
            ? "Enter your email and password to proceed to face verification."
            : userName
              ? `Welcome back, ${userName}. Verify your face to unlock your workspace.`
              : "Verify your face to unlock your workspace."}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {error && (
          <Alert variant="destructive">
            <ShieldAlert className="size-4" />
            <AlertTitle>
              {verificationFailed ? "Verification Mismatch" : "Authentication Error"}
            </AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {verificationSuccess && (
          <Alert>
            <CheckCircle2 className="size-4 text-emerald-600" />
            <AlertTitle>Face Verified</AlertTitle>
            <AlertDescription>
              Identity confirmed. Redirecting to your workspace...
            </AlertDescription>
          </Alert>
        )}

        {step === "credentials" && (
          <form onSubmit={handleCredentialsSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="login-email">Email Address</Label>
              <Input
                id="login-email"
                type="email"
                placeholder="alex@university.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="login-password">Password</Label>
              <Input
                id="login-password"
                type="password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>

            <Button type="submit" className="w-full" disabled={isLoading}>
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
              captureLabel="Verify Identity"
              isSubmitting={verificationSuccess}
              disabled={verificationSuccess || isLoading}
              onCapture={handleFaceVerify}
            />

            <div className="flex flex-col gap-2 sm:flex-row">
              {verificationFailed && (
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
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
                className="w-full"
                disabled={isLoading || verificationSuccess}
                onClick={() => void handleSignOutCancel()}
              >
                <LogOut className="size-4" />
                Sign Out
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      <CardFooter className="justify-center border-t pt-4">
        <p className="text-sm text-muted-foreground">
          Don&apos;t have an account?{" "}
          <Link href="/register" className="font-medium text-primary hover:underline">
            Create an account
          </Link>
        </p>
      </CardFooter>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-muted/30 px-4 py-10">
      <div className="mb-6 flex items-center gap-2.5">
        <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
          <GraduationCap className="size-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight">StudyPulse AI</h1>
          <p className="text-xs text-muted-foreground">
            Biometric Study &amp; Quiz Workspace
          </p>
        </div>
      </div>

      <Suspense
        fallback={
          <Card className="w-full max-w-md p-6 text-center text-sm text-muted-foreground">
            Loading sign-in form...
          </Card>
        }
      >
        <LoginFormContent />
      </Suspense>
    </main>
  );
}
