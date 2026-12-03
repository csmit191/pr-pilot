/** Cheapest tier; override with LLM_MODEL. Check Anthropic's docs for current model IDs. */
export const DEFAULT_LLM_MODEL = "claude-haiku-5-5";

/** "mock" needs no API key: it fills a template instead of calling a model (see src/llm/mock.ts). */
export const LLM_PROVIDERS = ["anthropic", "mock"] as const;
export type LlmProviderName = (typeof LLM_PROVIDERS)[number];

export interface Config {
  port: number;
  webhookSecret: string;
  appId: number;
  privateKey: string;
  /** Optional: without it the app still works, it just skips LLM summaries. */
  anthropicApiKey: string | undefined;
  llmModel: string;
  /** Which summarizer to use. Defaults to "anthropic" (which needs ANTHROPIC_API_KEY). */
  llmProvider: LlmProviderName;
}

/** Reads config from env vars only. Fails fast at startup if anything required is missing. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const required = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`Missing required env var: ${name}`);
    return value;
  };

  const llmProvider = env.LLM_PROVIDER || "anthropic";
  if (!(LLM_PROVIDERS as readonly string[]).includes(llmProvider)) {
    throw new Error(`Invalid LLM_PROVIDER "${llmProvider}". Use one of: ${LLM_PROVIDERS.join(", ")}`);
  }

  return {
    port: Number(env.PORT ?? 3000),
    webhookSecret: required("WEBHOOK_SECRET"),
    appId: Number(required("GITHUB_APP_ID")),
    // .env files can't hold real newlines in one line, so we store "\n" and expand it here.
    privateKey: required("GITHUB_PRIVATE_KEY").replace(/\\n/g, "\n"),
    anthropicApiKey: env.ANTHROPIC_API_KEY || undefined,
    llmModel: env.LLM_MODEL || DEFAULT_LLM_MODEL,
    llmProvider: llmProvider as LlmProviderName,
  };
}
