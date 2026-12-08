/**
 * Strict TypeScript interfaces matching the Supabase PostgreSQL schema
 * (`profiles` and `quiz_sessions`) and core AI study/quiz workflows.
 */

export type SupportedDocumentType = "pdf" | "docx" | "pptx";

export type QuizDocumentType = SupportedDocumentType | "AI_GUIDED_PATH";

export type QuizDifficulty = "Easy" | "Medium" | "Hard";

export type QuizQuestionCount = 5 | 10 | 15 | 20;

export interface UserProfile {
  /** UUID matching `auth.users.id` */
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  /** 128-dimensional face embedding from @vladmandic/face-api, null if not enrolled */
  face_descriptor: number[] | null;
  face_enrolled_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExtractedTopic {
  id: string;
  title: string;
  summary: string;
  key_concepts: string[];
  /** Page or slide citations, e.g. ["Page 3", "Page 4"] or ["Slide 7"] */
  citations: string[];
}

export interface QuizQuestion {
  id: string;
  topic_id: string;
  topic_title: string;
  question: string;
  /** Strictly 4 multiple-choice options */
  options: [string, string, string, string];
  /** Zero-based index (0..3) of the correct option */
  correct_option_index: 0 | 1 | 2 | 3;
  explanation: string;
  /** Specific page or slide citation supporting the answer */
  citation: string;
}

export interface QuizConfig {
  question_count: QuizQuestionCount;
  difficulty: QuizDifficulty;
  selected_topic_ids: string[];
  is_retrain_mode?: boolean;
}

export interface TopicPerformance {
  topic_id: string;
  topic_title: string;
  correct_count: number;
  total_count: number;
  /** Accuracy percentage from 0 to 100 */
  accuracy: number;
  /** True when accuracy < 70% */
  needs_review: boolean;
}

export interface QuizSessionHistory {
  id: string;
  user_id: string;
  document_name: string;
  document_type: QuizDocumentType;
  extracted_topics: ExtractedTopic[];
  quiz_config: QuizConfig;
  questions: QuizQuestion[];
  /** Map of question.id -> selected option index (0..3) */
  user_answers: Record<string, number>;
  score: number;
  total_questions: number;
  accuracy_percentage: number;
  topic_performance: TopicPerformance[];
  weak_topic_ids: string[];
  completed_at: string;
  created_at: string;
}
