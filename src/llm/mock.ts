import { FILE_SYSTEM_PROMPT, WITHHELD_NOTE } from "./prompt.js";
import type { LlmProvider, LlmRequest, LlmResponse } from "./provider.js";

/**
 * A provider that needs no API key and makes no network calls, for demos and local runs.
 *
 * It does NOT understand code. It reads only the structure of the prompt (title, file paths,
 * line counts) and fills in a template, so the rest of the pipeline (JSON parsing, validation,
 * comment rendering) runs exactly as it does with a real model. Its output says so plainly,
 * because a template must never be mistaken for a real review.
 */

export const MOCK_PREFIX = "Demo mode (no AI model was called): this is a template summary built from file names and line counts only.";

const FILE_TAG = /<file path="([^"]*)" status="([^"]*)" additions="(\d+)" deletions="(\d+)">/g;
const SUMMARY_TAG = /<file_summary path="([^"]*)">/g;
const TITLE_TAG = /<title>([\s\S]*?)<\/title>/;

const MAX_KEY_CHANGES = 6;
const MAX_PATH_CHARS = 120;
const MAX_TITLE_CHARS = 100;

interface MockFile {
  path: string;
  status: string;
  additions: number;
  deletions: number;
}

/** Undo the escaping the prompt renderer applies to attribute values and our tag names. */
function unescape(text: string): string {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function readTitle(user: string): string {
  const raw = TITLE_TAG.exec(user)?.[1] ?? "";
  return clip(unescape(raw).replace(/\s+/g, " ").trim(), MAX_TITLE_CHARS) || "(untitled)";
}

function readFiles(user: string): MockFile[] {
  const detailed = [...user.matchAll(FILE_TAG)].map((m) => ({
    path: unescape(m[1] ?? ""),
    status: m[2] ?? "modified",
    additions: Number(m[3]),
    deletions: Number(m[4]),
  }));
  if (detailed.length > 0) return detailed;
  // Combine step of a large PR: only per-file summaries are present, so line counts are unknown.
  return [...user.matchAll(SUMMARY_TAG)].map((m) => ({
    path: unescape(m[1] ?? ""),
    status: "modified",
    additions: 0,
    deletions: 0,
  }));
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
const isTestPath = (path: string): boolean => /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i.test(path);
const isCodePath = (path: string): boolean => /\.(js|jsx|ts|tsx|py|go|rs|java|kt|rb|php|cs|c|cc|cpp|swift)$/i.test(path);

function describeFile(file: MockFile): string {
  const path = clip(file.path, MAX_PATH_CHARS);
  const counts = file.additions + file.deletions > 0 ? ` (+${file.additions} −${file.deletions})` : "";
  return `${path}: ${file.status}${counts}`;
}

function reviewJson(request: LlmRequest): string {
  const files = readFiles(request.user);
  const title = readTitle(request.user);
  const additions = files.reduce((sum, f) => sum + f.additions, 0);
  const deletions = files.reduce((sum, f) => sum + f.deletions, 0);

  const sizeNote = additions + deletions > 0 ? ` with ${additions} added and ${deletions} removed lines` : "";
  const withheld = request.user.includes(WITHHELD_NOTE)
    ? " At least one file's diff was withheld because it contains a likely secret."
    : "";
  const summary =
    `${MOCK_PREFIX} The PR "${title}" changes ${plural(files.length, "file")}${sizeNote}.${withheld} ` +
    "Review the automated checks above first.";

  const biggest = [...files].sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions));
  const keyChanges = biggest.slice(0, MAX_KEY_CHANGES).map(describeFile);

  const changedCode = files.filter((f) => isCodePath(f.path) && !isTestPath(f.path) && f.status !== "removed");
  const touchedTests = files.some((f) => isTestPath(f.path));
  const testingSuggestions: string[] = [];
  const firstCode = changedCode[0];
  if (firstCode && !touchedTests) {
    testingSuggestions.push(`Add or update tests for the changed code, such as ${clip(firstCode.path, MAX_PATH_CHARS)}.`);
  }
  if (files.some((f) => isTestPath(f.path) && f.status === "removed")) {
    testingSuggestions.push("Confirm that the deleted test file is covered elsewhere or is no longer needed.");
  }

  return JSON.stringify({ summary, keyChanges, risks: [], testingSuggestions });
}

function fileJson(request: LlmRequest): string {
  const [file] = readFiles(request.user);
  const summary = file
    ? `Demo mode: ${describeFile(file)}.`
    : "Demo mode: no file details were available.";
  return JSON.stringify({ summary: clip(summary, 500), risks: [] });
}

const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

export function createMockProvider(): LlmProvider {
  return {
    name: "mock",
    model: "demo-template",

    async complete(request: LlmRequest): Promise<LlmResponse> {
      const text = request.system === FILE_SYSTEM_PROMPT ? fileJson(request) : reviewJson(request);
      return {
        text,
        usage: { inputTokens: estimateTokens(request.system + request.user), outputTokens: estimateTokens(text) },
      };
    },
  };
}
