import type { ReactNode } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

interface AuthSplitShellProps {
  activeTab: "login" | "register";
  children: ReactNode;
}

export function AuthSplitShell({ activeTab, children }: AuthSplitShellProps) {
  return (
    <main className="min-h-screen grid lg:grid-cols-[48%_52%] bg-white">
      {/* Left 48%: Deep Steel-Blue Showcase Panel */}
      <section className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-[#3674B5] to-[#2B5D94] p-10 text-white">
        <div className="flex items-center gap-2.5">
          <div className="flex size-11 items-center justify-center rounded-xl border border-slate-100 bg-white p-1 shadow-xs">
            <img
              src="/logo.jpg"
              alt="StudyPulse AI Logo"
              className="size-full object-contain mix-blend-multiply"
            />
          </div>
          <span className="text-base font-bold tracking-tight">
            StudyPulse AI
          </span>
        </div>

        <div className="mx-auto w-full max-w-md space-y-6">
          <div className="space-y-3">
            <h1 className="text-3xl font-bold leading-tight tracking-tight xl:text-4xl">
              Study smarter with active recall, verified by you.
            </h1>
            <p className="text-sm leading-relaxed text-white/80">
              Adaptive NLP diagnostics paired with on-device biometric
              verification so every exam prep session stays focused and yours
              alone.
            </p>
          </div>

          <div className="flex items-center gap-4 rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-md">
            <div className="relative flex size-14 shrink-0 items-center justify-center">
              <svg className="size-14 -rotate-90" viewBox="0 0 56 56">
                <circle
                  cx="28"
                  cy="28"
                  r="23"
                  fill="none"
                  stroke="rgba(255,255,255,0.2)"
                  strokeWidth="4.5"
                />
                <circle
                  cx="28"
                  cy="28"
                  r="23"
                  fill="none"
                  stroke="#A1E3F9"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 23}
                  strokeDashoffset={2 * Math.PI * 23 * (1 - 0.92)}
                />
              </svg>
              <span className="absolute font-mono text-xs font-bold text-white">
                92%
              </span>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-white/95">
                Sample Quiz Accuracy
              </p>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#D1F8EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#3674B5]">
                <ShieldCheck className="size-3" />
                Biometric &amp; Ephemeral Privacy
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-white/70">
          <span>AI-Powered Exam &amp; Study Workspace</span>
          <span className="font-mono">v2.4 · NLP</span>
        </div>
      </section>

      {/* Right 52%: Form Panel */}
      <section className="flex flex-col items-center justify-center bg-white px-5 py-10 sm:px-10">
        {/* Mobile Brand Header */}
        <div className="mb-6 flex items-center gap-2.5 lg:hidden">
          <div className="flex size-11 items-center justify-center rounded-xl border border-slate-100 bg-white p-1 shadow-xs">
            <img
              src="/logo.jpg"
              alt="StudyPulse AI Logo"
              className="size-full object-contain mix-blend-multiply"
            />
          </div>
          <span className="text-lg font-bold tracking-tight text-[#0F172A]">
            StudyPulse AI
          </span>
        </div>

        <div className="w-full max-w-[440px] space-y-6">
          {/* Pill Tab Switcher */}
          <div className="grid grid-cols-2 rounded-full border border-[#E2E8F0] bg-[#F4F8FB] p-1">
            <Link
              href="/login"
              className={`rounded-full py-2 text-center text-sm font-semibold transition-all ${
                activeTab === "login"
                  ? "bg-[#3674B5] text-white shadow-xs"
                  : "text-[#52657A] hover:text-[#0F172A]"
              }`}
            >
              Sign In
            </Link>
            <Link
              href="/register"
              className={`rounded-full py-2 text-center text-sm font-semibold transition-all ${
                activeTab === "register"
                  ? "bg-[#3674B5] text-white shadow-xs"
                  : "text-[#52657A] hover:text-[#0F172A]"
              }`}
            >
              Create Account
            </Link>
          </div>

          {children}
        </div>
      </section>
    </main>
  );
}
