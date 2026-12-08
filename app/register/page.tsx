"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, ShieldCheck } from "lucide-react";
import { AuthSplitShell } from "@/components/auth/AuthSplitShell";
import { FaceScanner } from "@/components/auth/FaceScanner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
    <AuthSplitShell activeTab="register">
      <div className="space-y-5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Badge className="rounded-full bg-[#D1F8EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#3674B5] hover:bg-[#D1F8EF]">
              {step === "account"
                ? "Step 1 of 2"
                : step === "face"
                  ? "Step 2 of 2"
                  : "Verification Sent"}
            </Badge>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#52657A]">
              <ShieldCheck className="size-3.5 text-[#3674B5]" />
              Face-Protected Auth
            </span>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            {step === "account"
              ? "Create your account"
              : step === "face"
                ? "Enroll your face biometric"
                : "Confirm your email"}
          </h2>
          <p className="text-sm text-[#52657A]">
            {step === "account"
              ? "Create your account with your email and register your face for secure access."
              : step === "face"
                ? "Complete face enrollment to protect your workspace with biometric verification."
                : "Your account and face signature have been saved."}
          </p>
        </div>

        {error && (
          <Alert variant="destructive" className="rounded-xl">
            <AlertTitle>Registration Error</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {step === "account" && (
          <form id="register-account-form" onSubmit={handleAccountNext} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="full-name" className="text-xs font-semibold text-[#0F172A]">
                Full Name
              </Label>
              <Input
                id="full-name"
                type="text"
                placeholder="Alex Johnson"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                autoComplete="name"
                className="h-11 rounded-xl border-[#E2E8F0] bg-[#F4F8FB] px-3.5 text-sm text-[#0F172A] placeholder:text-[#52657A]/60 focus-visible:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email" className="text-xs font-semibold text-[#0F172A]">
                Email Address
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="alex@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                className="h-11 rounded-xl border-[#E2E8F0] bg-[#F4F8FB] px-3.5 text-sm text-[#0F172A] placeholder:text-[#52657A]/60 focus-visible:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password" className="text-xs font-semibold text-[#0F172A]">
                Password
              </Label>
              <Input
                id="password"
                type="password"
                placeholder="Minimum 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                required
                autoComplete="new-password"
                className="h-11 rounded-xl border-[#E2E8F0] bg-[#F4F8FB] px-3.5 text-sm text-[#0F172A] placeholder:text-[#52657A]/60 focus-visible:bg-white"
              />
            </div>

            <Button
              type="submit"
              className="h-11 w-full rounded-xl bg-[#3674B5] font-semibold text-white shadow-sm hover:bg-[#2B5D94]"
            >
              <span>Continue to Face Enrollment</span>
              <ArrowRight className="size-4" />
            </Button>
          </form>
        )}

        {step === "face" && (
          <div className="space-y-3">
            <FaceScanner
              mode="enroll"
              title="Face Enrollment"
              description="Center your face in the frame and click Capture & Complete Sign Up."
              captureLabel="Capture & Complete Sign Up"
              isSubmitting={isSubmitting}
              onCapture={handleFaceCapture}
            />

            <Button
              type="button"
              variant="ghost"
              className="h-10 w-full rounded-xl text-[#52657A] hover:bg-[#F4F8FB] hover:text-[#0F172A]"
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
          <Alert className="rounded-xl border-[#A1E3F9] bg-[#D1F8EF]/60 text-[#0F172A]">
            <CheckCircle2 className="size-4 text-[#3674B5]" />
            <AlertTitle className="text-[#3674B5]">Check your inbox</AlertTitle>
            <AlertDescription className="text-[#52657A]">
              We sent a confirmation link to <strong>{email}</strong>. Please confirm your
              email address, then sign in with your password and face verification.
            </AlertDescription>
          </Alert>
        )}

        <div className="border-t border-[#E2E8F0] pt-4 text-center">
          <p className="text-sm text-[#52657A]">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-[#578FCA] hover:text-[#3674B5] hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </AuthSplitShell>
  );
}
