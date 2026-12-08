import modelArtifactJson from "./nlp-recommender-model.json";
import type { QuizDifficulty } from "@/types/study";

interface NlpModelMetadata {
  algorithm: string;
  datasetSize: number;
  vocabularySize: number;
  testAccuracy: number;
}

interface NlpModelArtifact {
  modelMetadata: NlpModelMetadata;
  classes: QuizDifficulty[];
  vocabulary: Record<string, number>;
  idf: number[];
  coef: number[][];
  intercept: number[];
}

export interface NlpDifficultyProbabilities {
  Easy: number;
  Medium: number;
  Hard: number;
}

export interface NlpRecommendationResult {
  predictedDifficulty: QuizDifficulty;
  confidenceScore: number;
  probabilities: NlpDifficultyProbabilities;
  algorithm: string;
  modelAccuracy: number;
  matchedFeatureCount: number;
}

const modelArtifact = modelArtifactJson as NlpModelArtifact;

/**
 * Tokenizes text identically to scikit-learn's default TfidfVectorizer
 * (`lowercase=True`, `token_pattern=r"(?u)\\b\\w\\w+\\b"`).
 */
function tokenize(text: string): string[] {
  const matches = text.toLowerCase().match(/\b[a-z0-9_]{2,}\b/g);
  return matches ?? [];
}

/**
 * Generates unigram and bigram terms matching `ngram_range=(1, 2)`.
 */
function extractNgrams(tokens: string[]): string[] {
  const ngrams: string[] = [...tokens];
  for (let i = 0; i < tokens.length - 1; i++) {
    ngrams.push(`${tokens[i]} ${tokens[i + 1]}`);
  }
  return ngrams;
}

/**
 * Runs TF-IDF (1-2 ngrams) + Multinomial Logistic Regression inference
 * using the exported scikit-learn weights in `lib/nlp-recommender-model.json`.
 */
export function predictDifficultyFromPrompt(
  prompt: string
): NlpRecommendationResult {
  const { vocabulary, idf, coef, intercept, classes, modelMetadata } =
    modelArtifact;

  const tokens = tokenize(prompt);
  const ngrams = extractNgrams(tokens);

  // Count term frequencies for known vocabulary entries
  const tfCounts = new Map<number, number>();
  for (const term of ngrams) {
    const featureIndex = vocabulary[term];
    if (featureIndex !== undefined) {
      tfCounts.set(featureIndex, (tfCounts.get(featureIndex) ?? 0) + 1);
    }
  }

  // Compute raw TF-IDF weights and L2 norm
  const weightedFeatures = new Map<number, number>();
  let squaredNorm = 0;

  for (const [featureIndex, count] of tfCounts.entries()) {
    const idfWeight = idf[featureIndex] ?? 0;
    const tfidfValue = count * idfWeight;
    weightedFeatures.set(featureIndex, tfidfValue);
    squaredNorm += tfidfValue * tfidfValue;
  }

  const l2Norm = Math.sqrt(squaredNorm);

  // Compute class logits: intercept[c] + dot(coef[c], normalizedTfidf)
  const logits = classes.map((_, classIdx) => {
    const classWeights = coef[classIdx] ?? [];
    let score = intercept[classIdx] ?? 0;

    if (l2Norm > 0) {
      for (const [featureIndex, rawValue] of weightedFeatures.entries()) {
        const normalizedValue = rawValue / l2Norm;
        score += (classWeights[featureIndex] ?? 0) * normalizedValue;
      }
    }

    return score;
  });

  // Numerically stable softmax
  const maxLogit = Math.max(...logits);
  const expScores = logits.map((logit) => Math.exp(logit - maxLogit));
  const expSum = expScores.reduce((acc, val) => acc + val, 0);
  const classProbs = expScores.map((val) => (expSum > 0 ? val / expSum : 0));

  const probabilities: NlpDifficultyProbabilities = {
    Easy: 0,
    Medium: 0,
    Hard: 0,
  };

  let predictedDifficulty: QuizDifficulty = classes[0] ?? "Medium";
  let confidenceScore = -1;

  classes.forEach((label, idx) => {
    const prob = classProbs[idx] ?? 0;
    probabilities[label] = prob;
    if (prob > confidenceScore) {
      confidenceScore = prob;
      predictedDifficulty = label;
    }
  });

  return {
    predictedDifficulty,
    confidenceScore: Math.max(0, confidenceScore),
    probabilities,
    algorithm: modelArtifact.modelMetadata.algorithm,
    modelAccuracy: modelMetadata.testAccuracy,
    matchedFeatureCount: weightedFeatures.size,
  };
}
