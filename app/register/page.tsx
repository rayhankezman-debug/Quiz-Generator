"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, GraduationCap, ShieldCheck } from "lucide-react";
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
import { createClient } from "@/lib/supabase/client";

type RegisterStep = "account" | "face" | "email_confirmation";

export default function RegisterPage() {
  const router = useRouter();

  const [step, setStep] = useState<RegisterStep>("account");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleAccountNext = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setError("Please enter your full name (at least 2 characters).");
      return;
    }

    if (!trimmedEmail) {
      setError("Please enter a valid email address.");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }

    setStep("face");
  };

  const handleFaceCapture = async (descriptor: number[]) => {
    setError(null);
    setIsSubmitting(true);

    try {
      const supabase = createClient();
      const trimmedName = fullName.trim();
      const trimmedEmail = email.trim();

      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: {
            full_name: trimmedName,
          },
        },
      });

      if (signUpError) {
        console.error("[Register] Supabase auth.signUp error:", signUpError);
        throw new Error(signUpError.message);
      }

      const user = signUpData.user;
      if (!user) {
        throw new Error("Account creation did not return a user record. Please try again.");
      }

      const now = new Date().toISOString();
      const { error: profileError } = await supabase.from("profiles").upsert(
        {
          id: user.id,
          email: user.email ?? trimmedEmail,
          full_name: trimmedName,
          face_descriptor: descriptor,
          face_enrolled_at: now,
          updated_at: now,
        },
        { onConflict: "id" }
      );

      if (profileError) {
        console.error("[Register] Supabase profiles upsert error:", profileError);
        throw new Error(
          `Account created, but saving your face profile failed: ${profileError.message}`
        );
      }

      if (!signUpData.session) {
        setStep("email_confirmation");
        return;
      }

      router.push("/");
      router.refresh();
    } catch (err) {
      console.error("[Register] Registration failure:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Unable to complete registration. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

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

      <Card className="w-full max-w-md shadow-sm">
        <CardHeader className="space-y-2">
          <div className="flex items-center justify-between">
            <Badge variant="secondary">
              {step === "account"
                ? "Step 1 of 2"
                : step === "face"
                  ? "Step 2 of 2"
                  : "Verification Sent"}
            </Badge>
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 text-primary" />
              Face-Protected Auth
            </span>
          </div>
          <CardTitle className="text-xl">
            {step === "account"
              ? "Create your account"
              : step === "face"
                ? "Enroll your face biometric"
                : "Confirm your email"}
          </CardTitle>
          <CardDescription>
            {step === "account"
              ? "Enter your details to get started with AI-powered study quizzes."
              : step === "face"
                ? "Complete face enrollment to protect your workspace with biometric verification."
                : "Your account and face signature have been saved."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertTitle>Registration Error</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {step === "account" && (
            <form id="register-account-form" onSubmit={handleAccountNext} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="full-name">Full Name</Label>
                <Input
                  id="full-name"
                  type="text"
                  placeholder="Alex Johnson"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  autoComplete="name"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Email Address</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="alex@university.edu"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="Minimum 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={6}
                  required
                  autoComplete="new-password"
                />
              </div>

              <Button type="submit" className="w-full">
                <span>Continue to Face Enrollment</span>
                <ArrowRight className="size-4" />
              </Button>
            </form>
          )}

          {step === "face" && (
            <div className="space-y-4">
              <FaceScanner
                mode="enroll"
                title="Face Enrollment"
                description="Center your face in the circle and click Capture & Enroll Face to complete registration."
                captureLabel="Capture & Complete Sign Up"
                isSubmitting={isSubmitting}
                onCapture={handleFaceCapture}
              />

              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={isSubmitting}
                onClick={() => {
                  setError(null);
                  setStep("account");
                }}
              >
                <ArrowLeft className="size-4" />
                Back to Account Details
              </Button>
            </div>
          )}

          {step === "email_confirmation" && (
            <Alert>
              <CheckCircle2 className="size-4 text-emerald-600" />
              <AlertTitle>Check your inbox</AlertTitle>
              <AlertDescription>
                We sent a confirmation link to <strong>{email}</strong>. Please confirm your
                email address, then sign in with your password and face verification.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>

        <CardFooter className="justify-center border-t pt-4">
          <p className="text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </CardFooter>
      </Card>
    </main>
  );
}
