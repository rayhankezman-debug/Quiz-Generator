# Project Rules — AI Study & Quiz Generator

These rules are strict and mandatory across all code, UI components, API routes, database queries, and AI prompts in this repository.

## 1. Language Policy
- **English Only**: ALL UI elements, pages, navigation labels, buttons, form placeholders, validation messages, alerts, tooltips, error states, and AI-generated outputs (extracted topics, quiz questions, options, explanations, and citations) MUST be written in English.

## 2. Authentication & Biometric Verification
- **Authentication**: Full Supabase Auth using Email and Password (`@supabase/supabase-js` and `@supabase/ssr`).
- **Biometric Face Verification**:
  - Powered client-side by `@vladmandic/face-api` using model weights served from `/public/models/` (`tiny_face_detector`, `face_landmark_68`, `face_recognition`).
  - Extracts a 128-dimensional face descriptor (`number[]` of length 128) and stores it in `profiles.face_descriptor`.
  - Verification matches the live webcam face descriptor against the stored `profiles.face_descriptor` via Euclidean distance (`distance < 0.5`).
- **Profile Management**:
  - Includes a dedicated Profile page where users can view overall study/quiz statistics and re-enroll (update) their face biometric data.

## 3. Core Study & Quiz Features
- **Multi-Format Document Upload**:
  - Supports `.pdf`, `.docx`, and `.pptx` files up to **50MB**.
- **AI Topic Extraction**:
  - Uses **Gemini 3.5 Flash** (`gemini-3.5-flash` via `@google/genai`) with **Structured Outputs** (JSON schema) to extract **5–10 key topics**, each with clear summaries, key concepts, and **page/slide citations**.
- **Quiz Configuration & Generation**:
  - 4-option Multiple Choice Questions (MCQs) strictly.
  - Configurable question counts: **5, 10, 15, or 20** questions.
  - Configurable difficulty levels: **Easy**, **Medium**, or **Hard**.
- **Exam Mode & Feedback**:
  - **Deferred feedback exam mode**: Answers and explanations are withheld during the exam and revealed only after submission.
  - Includes an interactive **question grid navigator** to jump between questions and track answered/unanswered items.
- **Results & Weak-Topic Remediation**:
  - Displays overall score and per-topic accuracy breakdown.
  - Flags any topic with accuracy **< 70%** as **Needs Review**.
  - Supports **one-click Retrain Weak Topics** directly from stored topics/context without requiring document re-upload.

## 4. Database & Persistence
- All user profiles, 128-d face descriptors, and quiz session histories MUST be persisted in **Supabase PostgreSQL**.
- Primary tables:
  - `profiles`: stores user metadata, `face_descriptor` (128-d array), and timestamps.
  - `quiz_sessions`: stores document metadata, `extracted_topics`, `quiz_config`, `questions`, `user_answers`, `score`, `accuracy_percentage`, `topic_performance`, `weak_topic_ids`, and timestamps.

## 5. Tech Stack & Conventions
- **Framework**: Next.js App Router with TypeScript (no `src/` directory).
- **Styling**: Tailwind CSS + shadcn/ui components.
- **Strict Typing**: All domain entities and database payloads must conform to the interfaces defined in `types/study.ts`.
