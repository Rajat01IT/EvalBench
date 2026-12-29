export interface GlossaryEntry {
  key: string;
  term: string;
  short: string;
  example: string;
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    key: "accuracy",
    term: "Accuracy",
    short: "The percentage of test questions where the AI model gave a passing answer according to the question's grading rule.",
    example: "If a model passes 8 out of 10 questions, its accuracy is 80%.",
  },
  {
    key: "latency",
    term: "Latency",
    short: "How long it takes (in milliseconds) from sending a question to receiving the model's complete reply. Lower is faster.",
    example: "500 ms means half a second; 2,000 ms means two full seconds.",
  },
  {
    key: "avg_response_time",
    term: "Average response time",
    short: "The typical wait time across all successful requests in a test run (failed requests are tracked separately so they don't skew speed).",
    example: "Three replies taking 400 ms, 600 ms, and 800 ms have an average of 600 ms.",
  },
  {
    key: "p50",
    term: "P50 (Median)",
    short: "The middle response time: half of all answers are faster than P50 and half are slower.",
    example: "A P50 of 700 ms means users wait 0.7 seconds or less most of the time.",
  },
  {
    key: "p95",
    term: "P95",
    short: "The 95th-percentile response time: 95% of answers finish faster than this number, highlighting occasional slow responses.",
    example: "If P50 is 600 ms but P95 is 3,200 ms, users occasionally wait over 3 seconds.",
  },
  {
    key: "tokens",
    term: "Tokens",
    short: "Small chunks of text (roughly ¾ of an English word on average) that AI models read and write to measure length and billing.",
    example: "100 tokens is about 75 words.",
  },
  {
    key: "input_tokens",
    term: "Input tokens",
    short: "The number of tokens in what you send to the AI model, including instructions and the question itself.",
    example: "A 2-sentence question plus system instructions might use 40–60 input tokens.",
  },
  {
    key: "output_tokens",
    term: "Output tokens",
    short: "The number of tokens the AI model writes back in its reply. Output tokens typically cost more than input tokens.",
    example: "A crisp 1-paragraph summary might generate around 80 output tokens.",
  },
  {
    key: "cost_per_request",
    term: "Cost per request",
    short: "Estimated price of asking one question based on token usage and official sourced pricing. Unknown models show 'Pricing unavailable'.",
    example: "At $0.0001 per request, 10,000 similar questions would cost about $1.00.",
  },
  {
    key: "cost_per_correct",
    term: "Cost per correct answer",
    short: "Total cost divided by the number of correct answers—helps you avoid paying for cheap models that get questions wrong.",
    example: "A model that costs $0.01 and gets 5 right costs $0.002 per correct answer.",
  },
  {
    key: "throughput",
    term: "Throughput (Tokens/sec)",
    short: "How fast the model writes words once it starts answering. Higher means smoother, faster streaming text.",
    example: "80 tok/s feels near-instant for reading; 15 tok/s feels noticeably slow.",
  },
  {
    key: "ttft",
    term: "Time to First Token (TTFT)",
    short: "How long until the very first piece of text appears on screen when streaming is turned on.",
    example: "A 200 ms TTFT makes a chat app feel snappy even for longer answers.",
  },
  {
    key: "reliability",
    term: "Reliability (Success rate)",
    short: "The percentage of requests that returned an answer without errors, timeouts, or rate limits.",
    example: "100% means every request succeeded; 90% means 1 in 10 failed.",
  },
  {
    key: "consistency",
    term: "Consistency",
    short: "When you run the same question more than once, how often the model gives the exact same answer.",
    example: "If you ask the same question twice and both answers match, consistency is 100%.",
  },
  {
    key: "statistical_significance",
    term: "Statistical significance",
    short: "A mathematical check for whether a difference between two models is likely real or just random luck from a small test.",
    example: "With only 4 questions, a tie or 1-question gap is NOT statistically significant.",
  },
];

export const GLOSSARY_MAP = Object.fromEntries(GLOSSARY.map((g) => [g.key, g]));

export interface HelpGuide {
  id: string;
  category: string;
  title: string;
  summary: string;
  steps: string[];
}

export const HELP_GUIDES: HelpGuide[] = [
  {
    id: "getting-started",
    category: "Basics",
    title: "Getting started with EvalBench",
    summary: "Understand what EvalBench does and run your first comparison in under 2 minutes—no API keys needed.",
    steps: [
      "Click 'Compare Models' in the sidebar to open the 4-step wizard.",
      "Keep 'Demo Mode' enabled to test the full platform for free with clearly labeled sample outputs.",
      "Pick two or more models (for example, GPT-4o mini and Gemini 2.5 Flash) and select the Demo Reasoning Dataset.",
      "Click 'Start Benchmark' to watch live progress and open the comparison report.",
      "When ready for real AI answers, connect your own provider keys under 'AI Connections'.",
    ],
  },
  {
    id: "connect-openai",
    category: "AI Connections",
    title: "Connecting OpenAI",
    summary: "Use GPT-4o mini, GPT-4o, GPT-4.1, or other models available in your OpenAI account.",
    steps: [
      "Open 'AI Connections' in the left sidebar.",
      "Enter a friendly name (e.g., 'OpenAI Production'), select 'openai', and paste your API key.",
      "Click 'Save provider' — your key is encrypted server-side and never sent back to the browser.",
      "Click 'Validate' (free check) and then 'Discover models' to list models enabled on your account.",
    ],
  },
  {
    id: "connect-gemini",
    category: "AI Connections",
    title: "Connecting Google Gemini",
    summary: "Connect Gemini 2.5 Flash, Gemini 2.5 Flash Lite, or Gemini 2.5 Pro safely using header authentication.",
    steps: [
      "Create an API key in Google AI Studio.",
      "In 'AI Connections', select provider type 'gemini' and save your key.",
      "Click 'Validate' and 'Discover models' to confirm which Gemini versions your key supports (older 1.5/2.0 models may not be enabled on newer accounts).",
      "Select 'gemini-2.5-flash' or another discovered model for fast, affordable comparisons.",
    ],
  },
  {
    id: "connect-groq",
    category: "AI Connections",
    title: "Connecting Groq",
    summary: "Compare ultra-fast Llama and Mixtral models served via Groq.",
    steps: [
      "Generate a key in the Groq Console.",
      "In 'AI Connections', choose provider type 'groq' and save your key.",
      "Use 'Validate' and 'Discover models' to load models available on your Groq tier.",
    ],
  },
  {
    id: "connect-anthropic",
    category: "AI Connections",
    title: "Connecting Anthropic Claude",
    summary: "Benchmark Claude Sonnet and Claude Haiku alongside other providers.",
    steps: [
      "Generate an API key in the Anthropic Console.",
      "In 'AI Connections', choose provider type 'anthropic' and save your key.",
      "Click 'Validate' — EvalBench uses the free /models endpoint so validation costs nothing.",
    ],
  },
  {
    id: "creating-datasets",
    category: "Question Sets",
    title: "Creating & uploading question sets",
    summary: "Build reusable test questions in CSV, JSON, or JSONL format.",
    steps: [
      "Go to 'Question Sets' and create a new dataset with a clear name.",
      "Add questions one-by-one using the form, OR upload a .csv, .json, or .jsonl file.",
      "Required field: 'input' (your prompt). Optional fields: 'id', 'category', 'expected_output', 'evaluation_type', and 'metadata'.",
      "Use 'Preview' to verify questions and edit any row inline — every edit increments the version number automatically.",
    ],
  },
  {
    id: "running-benchmarks",
    category: "Benchmarks",
    title: "Running fair benchmarks",
    summary: "Keep tests reproducible and avoid accidental API spend.",
    steps: [
      "Start with Temperature = 0 for factual/math tasks so answers stay consistent.",
      "Keep Max Output Tokens concise (e.g., 128–256) when testing simple questions to control cost.",
      "Start with Demo Mode ON to double-check your dataset and grading rules before switching to Real Mode.",
      "In Real Mode, EvalBench requires an explicit confirmation checkbox before sending any paid request.",
    ],
  },
  {
    id: "understanding-results",
    category: "Results",
    title: "Understanding results & winners",
    summary: "Read quality, speed, cost, and reliability winners without falling for tiny-sample noise.",
    steps: [
      "Winner badges highlight the best model separately for Quality, Speed, Cost, and Reliability.",
      "Look at the 95% confidence interval next to accuracy—with fewer than 30 questions, treat small differences cautiously.",
      "Open 'Per-test-case side-by-side inspection' and toggle 'Disagreements only' to see exactly why one model beat another.",
      "Export CSV or JSON anytime to share findings with your team.",
    ],
  },
  {
    id: "tokens-and-cost",
    category: "Costs",
    title: "Understanding tokens & API costs",
    summary: "How EvalBench calculates prices honestly—and what 'Pricing unavailable' means.",
    steps: [
      "Cost = (input tokens / 1M × input price) + (output tokens / 1M × output price).",
      "EvalBench only displays dollar costs when a sourced pricing entry exists in Settings → Pricing.",
      "If a model has no verified rate configured, EvalBench shows 'Pricing unavailable' rather than inventing a guess.",
      "Compare 'Cost per correct answer' to spot models that are both accurate and economical.",
    ],
  },
  {
    id: "troubleshooting",
    category: "Troubleshooting",
    title: "Troubleshooting common provider errors",
    summary: "Quick fixes for the most frequent API connection and benchmark errors.",
    steps: [
      "auth (401 / 403): Your API key is invalid, revoked, or missing permission. Update it using 'Edit / Key' in AI Connections.",
      "model_not_found (404): That model ID is not enabled on your account. Click 'Discover models' and pick one from the returned list.",
      "insufficient_quota (429): Your provider account ran out of credits or billing is not set up. Check your provider billing dashboard.",
      "rate_limit (429): Too many requests per minute. Lower 'Concurrency' in Advanced settings or increase 'Max retries'.",
      "timeout: The provider took too long to respond. Retry with fewer concurrent requests or a faster model.",
      "SSRF policy error: Custom base URLs cannot point to cloud metadata or private/localhost addresses unless explicitly enabled for local dev.",
    ],
  },
];
