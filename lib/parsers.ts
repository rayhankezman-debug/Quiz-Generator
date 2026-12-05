import { XMLParser } from "fast-xml-parser";
import JSZip from "jszip";
import mammoth from "mammoth";

/**
 * Extracts plain text from a `.docx` file buffer using `mammoth`.
 */
export async function extractDocxText(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer });
  return result.value.trim();
}

/**
 * Recursively collects all `<a:t>` text node values from a parsed PowerPoint slide XML object.
 */
function collectSlideTextNodes(node: unknown, output: string[]): void {
  if (node === null || node === undefined) {
    return;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      collectSlideTextNodes(item, output);
    }
    return;
  }

  if (typeof node !== "object") {
    return;
  }

  const record = node as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    if (key === "a:t") {
      if (Array.isArray(value)) {
        for (const entry of value) {
          if (typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean") {
            const text = String(entry).trim();
            if (text) output.push(text);
          }
        }
      } else if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
      ) {
        const text = String(value).trim();
        if (text) output.push(text);
      }
    } else {
      collectSlideTextNodes(value, output);
    }
  }
}

/**
 * Extracts text from all slides inside a `.pptx` buffer in numerical slide order,
 * prefixing each slide as `[Slide 1]`, `[Slide 2]`, etc. for accurate AI citations.
 */
export async function extractPptxText(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const slideRegex = /^ppt\/slides\/slide(\d+)\.xml$/i;

  const slideEntries = Object.keys(zip.files)
    .map((filePath) => {
      const match = filePath.match(slideRegex);
      if (!match) return null;
      return {
        filePath,
        slideNumber: Number.parseInt(match[1], 10),
      };
    })
    .filter((entry): entry is { filePath: string; slideNumber: number } => entry !== null)
    .sort((a, b) => a.slideNumber - b.slideNumber);

  if (slideEntries.length === 0) {
    return "";
  }

  const parser = new XMLParser({
    ignoreAttributes: true,
    trimValues: true,
  });

  const slideBlocks: string[] = [];

  for (const { filePath, slideNumber } of slideEntries) {
    const file = zip.file(filePath);
    if (!file) continue;

    const xmlContent = await file.async("string");
    const parsedXml = parser.parse(xmlContent) as unknown;

    const textParts: string[] = [];
    collectSlideTextNodes(parsedXml, textParts);

    const slideText = textParts.join(" ").replace(/\s+/g, " ").trim();
    if (slideText) {
      slideBlocks.push(`[Slide ${slideNumber}]\n${slideText}`);
    } else {
      slideBlocks.push(`[Slide ${slideNumber}]\n(No text content)`);
    }
  }

  return slideBlocks.join("\n\n");
}
