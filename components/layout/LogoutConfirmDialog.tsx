"use client";

import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface LogoutConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void | Promise<void>;
  isLoading?: boolean;
}

export function LogoutConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  isLoading = false,
}: LogoutConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-[#0F172A]">
            Confirm Logout
          </DialogTitle>
          <DialogDescription className="text-sm text-[#52657A]">
            Are you sure you want to log out of your StudyPulse AI account?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-2 gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="rounded-full border-[#E2E8F0] text-[#0F172A] hover:bg-slate-50"
            disabled={isLoading}
            onClick={() => onOpenChange(false)}
          >
            No
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="rounded-full"
            disabled={isLoading}
            onClick={() => void onConfirm()}
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-1.5 size-4 animate-spin" />
                Logging out...
              </>
            ) : (
              "Yes"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
