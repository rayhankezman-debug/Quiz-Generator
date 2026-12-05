"use client";

import type * as FaceApi from "@vladmandic/face-api";

const MODELS_URI = "/models";

let faceApiModule: typeof FaceApi | null = null;
let modelLoadPromise: Promise<typeof FaceApi> | null = null;

/**
 * Dynamically imports `@vladmandic/face-api` in the browser and loads
 * `tinyFaceDetector`, `faceLandmark68Net`, and `faceRecognitionNet` once.
 */
export async function loadFaceModels(): Promise<typeof FaceApi> {
  if (typeof window === "undefined") {
    throw new Error("Face recognition models can only be loaded in a browser environment.");
  }

  if (
    faceApiModule &&
    faceApiModule.nets.tinyFaceDetector.isLoaded &&
    faceApiModule.nets.faceLandmark68Net.isLoaded &&
    faceApiModule.nets.faceRecognitionNet.isLoaded
  ) {
    return faceApiModule;
  }

  if (!modelLoadPromise) {
    modelLoadPromise = (async () => {
      const faceapi = await import("@vladmandic/face-api");

      await Promise.all([
        faceapi.nets.tinyFaceDetector.isLoaded
          ? Promise.resolve()
          : faceapi.nets.tinyFaceDetector.loadFromUri(MODELS_URI),
        faceapi.nets.faceLandmark68Net.isLoaded
          ? Promise.resolve()
          : faceapi.nets.faceLandmark68Net.loadFromUri(MODELS_URI),
        faceapi.nets.faceRecognitionNet.isLoaded
          ? Promise.resolve()
          : faceapi.nets.faceRecognitionNet.loadFromUri(MODELS_URI),
      ]);

      faceApiModule = faceapi;
      return faceapi;
    })().catch((error) => {
      // Allow retrying model initialization if a transient fetch error occurs.
      modelLoadPromise = null;
      throw error;
    });
  }

  return modelLoadPromise;
}

/**
 * Detects a single clear face in the provided HTMLVideoElement using
 * TinyFaceDetectorOptions and returns its 128-dimensional descriptor as `number[]`.
 * Returns `null` if the video stream is not ready or no face is detected.
 */
export async function detectAndExtractDescriptor(
  videoElement: HTMLVideoElement
): Promise<number[] | null> {
  if (typeof window === "undefined") {
    return null;
  }

  if (
    videoElement.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
    videoElement.videoWidth === 0 ||
    videoElement.videoHeight === 0
  ) {
    return null;
  }

  const faceapi = await loadFaceModels();
  const detectorOptions = new faceapi.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.5,
  });

  const detection = await faceapi
    .detectSingleFace(videoElement, detectorOptions)
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!detection?.descriptor) {
    return null;
  }

  return Array.from(detection.descriptor);
}

/**
 * Compares a live 128-d face descriptor against a stored descriptor using
 * Euclidean distance and checks whether `distance < threshold` (default: 0.5).
 */
export function verifyFaceMatch(
  liveDescriptor: number[],
  storedDescriptor: number[],
  threshold = 0.5
): { isMatch: boolean; distance: number } {
  if (
    liveDescriptor.length === 0 ||
    liveDescriptor.length !== storedDescriptor.length
  ) {
    return {
      isMatch: false,
      distance: Number.POSITIVE_INFINITY,
    };
  }

  let squaredSum = 0;
  for (let i = 0; i < liveDescriptor.length; i++) {
    const diff = liveDescriptor[i] - storedDescriptor[i];
    squaredSum += diff * diff;
  }

  const distance = Math.sqrt(squaredSum);

  return {
    isMatch: distance < threshold,
    distance,
  };
}
