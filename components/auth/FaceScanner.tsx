"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, Loader2, RefreshCw, ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  detectAndExtractDescriptor,
  loadFaceModels,
} from "@/lib/face-recognition";

type ScannerStatus =
  | "loading_models"
  | "requesting_camera"
  | "searching"
  | "face_detected"
  | "capturing"
  | "error";

interface FaceScannerProps {
  mode?: "enroll" | "verify";
  title?: string;
  description?: string;
  captureLabel?: string;
  isSubmitting?: boolean;
  disabled?: boolean;
  onCapture: (descriptor: number[]) => void | Promise<void>;
}

export function FaceScanner({
  mode = "verify",
  title,
  description,
  captureLabel,
  isSubmitting = false,
  disabled = false,
  onCapture,
}: FaceScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isMountedRef = useRef(true);

  const [status, setStatus] = useState<ScannerStatus>("loading_models");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleRetryCamera = useCallback(() => {
    setErrorMessage(null);
    setStatus("loading_models");
    setRetryKey((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    isMountedRef.current = true;
    stopCamera();

    async function startScanner() {
      try {
        await loadFaceModels();
        if (cancelled || !isMountedRef.current) return;

        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            "Your browser does not support webcam access. Please use a modern browser over HTTPS or localhost."
          );
        }

        setStatus("requesting_camera");
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });

        if (cancelled || !isMountedRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {
            // Autoplay promise may reject silently if already playing.
          });
        }

        if (!cancelled && isMountedRef.current) {
          setStatus("searching");
        }
      } catch (error) {
        if (cancelled || !isMountedRef.current) return;

        let message = "Unable to initialize the webcam face scanner.";
        if (error instanceof DOMException) {
          if (
            error.name === "NotAllowedError" ||
            error.name === "PermissionDeniedError"
          ) {
            message =
              "Camera permission was denied. Please allow webcam access in your browser settings and try again.";
          } else if (
            error.name === "NotFoundError" ||
            error.name === "DevicesNotFoundError"
          ) {
            message =
              "No webcam was detected on this device. Please connect a camera and retry.";
          } else if (
            error.name === "NotReadableError" ||
            error.name === "TrackStartError"
          ) {
            message =
              "Your webcam is currently in use by another application. Close other apps using the camera and retry.";
          }
        } else if (error instanceof Error && error.message) {
          message = error.message;
        }

        setErrorMessage(message);
        setStatus("error");
      }
    }

    void startScanner();

    return () => {
      cancelled = true;
      isMountedRef.current = false;
      stopCamera();
    };
  }, [retryKey, stopCamera]);

  // Poll video frames to show live face-detection status without blocking the UI.
  useEffect(() => {
    if (status !== "searching" && status !== "face_detected") {
      return;
    }

    let cancelled = false;
    const intervalId = window.setInterval(async () => {
      if (cancelled || !videoRef.current || isSubmitting) return;

      try {
        const descriptor = await detectAndExtractDescriptor(videoRef.current);
        if (cancelled || !isMountedRef.current) return;

        setStatus((prev) => {
          if (prev === "capturing" || prev === "error") return prev;
          return descriptor ? "face_detected" : "searching";
        });
      } catch {
        // Ignore transient frame detection errors during live preview.
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [status, isSubmitting]);

  const handleCapture = async () => {
    if (!videoRef.current || isSubmitting || disabled) return;

    setErrorMessage(null);
    setStatus("capturing");

    try {
      const descriptor = await detectAndExtractDescriptor(videoRef.current);
      if (!descriptor) {
        setErrorMessage(
          "No clear face detected. Center your face in good lighting and try again."
        );
        setStatus("searching");
        return;
      }

      await onCapture(descriptor);
      if (isMountedRef.current) {
        setStatus("face_detected");
      }
    } catch (error) {
      if (!isMountedRef.current) return;
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Failed to process face scan. Please try again."
      );
      setStatus("searching");
    }
  };

  const resolvedTitle =
    title ?? (mode === "enroll" ? "Face Enrollment" : "Biometric Face Verification");
  const resolvedDescription =
    description ??
    (mode === "enroll"
      ? "Look directly at the camera so we can securely enroll your 128-point facial signature."
      : "Look directly at the camera to verify your identity.");
  const resolvedCaptureLabel =
    captureLabel ?? (mode === "enroll" ? "Capture & Enroll Face" : "Verify My Face");

  const renderStatusBadge = () => {
    switch (status) {
      case "loading_models":
        return (
          <Badge variant="secondary" className="gap-1.5">
            <Loader2 className="size-3 animate-spin" />
            Loading AI Models...
          </Badge>
        );
      case "requesting_camera":
        return (
          <Badge variant="secondary" className="gap-1.5">
            <Loader2 className="size-3 animate-spin" />
            Starting Camera...
          </Badge>
        );
      case "searching":
        return (
          <Badge variant="outline" className="gap-1.5 bg-background/80">
            <Camera className="size-3" />
            Position your face in the frame
          </Badge>
        );
      case "face_detected":
        return (
          <Badge className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-600">
            <CheckCircle2 className="size-3" />
            Face Detected
          </Badge>
        );
      case "capturing":
        return (
          <Badge variant="secondary" className="gap-1.5">
            <Loader2 className="size-3 animate-spin" />
            Processing Scan...
          </Badge>
        );
      case "error":
        return (
          <Badge variant="destructive" className="gap-1.5">
            <ShieldAlert className="size-3" />
            Camera Unavailable
          </Badge>
        );
    }
  };

  const isReadyToCapture =
    (status === "searching" || status === "face_detected") &&
    !isSubmitting &&
    !disabled;

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="text-center space-y-1">
        <h3 className="text-base font-semibold tracking-tight">{resolvedTitle}</h3>
        <p className="text-sm text-muted-foreground">{resolvedDescription}</p>
      </div>

      <div className="flex items-center justify-center">{renderStatusBadge()}</div>

      <div className="relative flex size-64 items-center justify-center overflow-hidden rounded-full border-4 border-muted bg-muted/40 shadow-inner sm:size-72">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="size-full scale-x-[-1] object-cover"
        />

        {(status === "loading_models" || status === "requesting_camera") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/80 backdrop-blur-xs">
            <Loader2 className="size-7 animate-spin text-primary" />
            <span className="text-xs font-medium text-muted-foreground">
              {status === "loading_models"
                ? "Loading AI Models..."
                : "Requesting Camera Access..."}
            </span>
          </div>
        )}

        {status === "face_detected" && (
          <div className="pointer-events-none absolute inset-0 rounded-full ring-4 ring-emerald-500/70 ring-inset" />
        )}

        {status === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/90 p-6 text-center">
            <ShieldAlert className="size-8 text-destructive" />
            <span className="text-xs text-muted-foreground">
              Camera access is required for biometric verification.
            </span>
          </div>
        )}
      </div>

      {errorMessage && (
        <Alert variant="destructive" className="w-full">
          <ShieldAlert className="size-4" />
          <AlertTitle>Scanner Error</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      <div className="flex w-full flex-col gap-2 sm:flex-row">
        {status === "error" ? (
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={handleRetryCamera}
          >
            <RefreshCw className="size-4" />
            Retry Camera
          </Button>
        ) : (
          <Button
            type="button"
            className="w-full"
            disabled={!isReadyToCapture}
            onClick={() => void handleCapture()}
          >
            {status === "capturing" || isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {mode === "enroll" ? "Enrolling Face..." : "Verifying Face..."}
              </>
            ) : (
              <>
                <Camera className="size-4" />
                {resolvedCaptureLabel}
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
