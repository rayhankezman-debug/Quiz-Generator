"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  History,
  LayoutGrid,
  LogOut,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { LogoutConfirmDialog } from "@/components/layout/LogoutConfirmDialog";
import { createClient } from "@/lib/supabase/client";

interface NavbarProps {
  userName?: string | null;
  userEmail?: string | null;
}

function getInitials(name?: string | null, email?: string | null): string {
  const source = name?.trim() || email?.trim() || "U";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function Navbar({ userName, userEmail }: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isLogoutDialogOpen, setIsLogoutDialogOpen] = useState(false);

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

  const displayName = userName?.trim() || userEmail || "Student";
  const initials = getInitials(userName, userEmail);

  const isWorkspaceActive = pathname === "/" || pathname === "/quiz";
  const isHistoryActive = pathname === "/history";
  const isProfileActive = pathname === "/profile";

  const navItems = [
    {
      label: "Workspace",
      href: "/",
      icon: LayoutGrid,
      active: isWorkspaceActive,
    },
    {
      label: "Study History",
      href: "/history",
      icon: History,
      active: isHistoryActive,
    },
  ];

  return (
    <>
      {/* Desktop Left Sidebar (240px) */}
      <aside className="hidden md:flex md:w-[240px] md:shrink-0 md:flex-col md:border-r md:border-[#E2E8F0] md:bg-white md:sticky md:top-0 md:h-screen">
        <div className="flex h-full flex-col justify-between p-4">
          <div className="space-y-6">
            {/* Brand Logo */}
            <Link
              href="/"
              className="flex items-center gap-2.5 px-2 py-1.5 text-[#0F172A] transition-opacity hover:opacity-90"
            >
              <div className="flex size-9 items-center justify-center rounded-xl border border-slate-100 bg-white p-1 shadow-xs">
                <img
                  src="/logo.jpg"
                  alt="StudyPulse AI Logo"
                  className="size-full object-contain mix-blend-multiply"
                />
              </div>
              <span className="text-[16px] font-bold tracking-tight">
                StudyPulse AI
              </span>
            </Link>

            {/* Navigation Links */}
            <nav className="space-y-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${item.active
                      ? "bg-[#D1F8EF] font-semibold text-[#3674B5]"
                      : "font-medium text-[#52657A] hover:bg-[#F4F8FB] hover:text-[#0F172A]"
                      }`}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Compact Bottom User Profile & Logout Card */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
            <Link
              href="/profile"
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-0.5 transition-colors hover:bg-white/80"
            >
              <Avatar className="size-8 shrink-0 bg-[#3674B5] text-white">
                <AvatarFallback className="bg-[#3674B5] text-xs font-bold text-white">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-[#0F172A]">
                  {displayName}
                </p>
                <p className="flex items-center gap-1 text-[11px] font-medium text-[#52657A]">
                  <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
                  <span className="truncate">Face ID Active</span>
                </p>
              </div>
            </Link>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              title="Logout"
              aria-label="Logout"
              className="size-8 shrink-0 rounded-lg text-[#52657A] hover:bg-white hover:text-[#0F172A]"
              disabled={isLoggingOut}
              onClick={() => setIsLogoutDialogOpen(true)}
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="sticky top-0 z-40 w-full border-b border-[#E2E8F0] bg-white/95 backdrop-blur-xs md:hidden">
        <div className="flex items-center justify-between gap-2 px-3 py-2.5">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2 font-bold tracking-tight text-[#0F172A]"
          >
            <div className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-white p-1 shadow-xs">
              <img
                src="/logo.jpg"
                alt="StudyPulse AI Logo"
                className="size-full object-contain mix-blend-multiply"
              />
            </div>
            <span className="whitespace-nowrap text-sm font-bold sm:text-base">
              StudyPulse AI
            </span>
          </Link>

          <div className="flex shrink-0 items-center gap-1">
            <Link
              href="/"
              className={`whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-semibold ${
                isWorkspaceActive
                  ? "bg-[#D1F8EF] text-[#3674B5]"
                  : "text-[#52657A]"
              }`}
            >
              Workspace
            </Link>
            <Link
              href="/history"
              className={`whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-semibold ${
                isHistoryActive
                  ? "bg-[#D1F8EF] text-[#3674B5]"
                  : "text-[#52657A]"
              }`}
            >
              History
            </Link>
            <Link
              href="/profile"
              aria-label="Profile"
              className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition-opacity hover:opacity-80 ${
                isProfileActive
                  ? "bg-[#3674B5] text-white ring-2 ring-[#D1F8EF]"
                  : "bg-[#3674B5] text-white"
              }`}
            >
              {initials}
            </Link>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Logout"
              className="size-8 shrink-0 text-[#52657A] hover:text-[#0F172A]"
              disabled={isLoggingOut}
              onClick={() => setIsLogoutDialogOpen(true)}
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        </div>
      </header>

      <LogoutConfirmDialog
        open={isLogoutDialogOpen}
        onOpenChange={setIsLogoutDialogOpen}
        isLoading={isLoggingOut}
        onConfirm={handleLogout}
      />
    </>
  );
}
