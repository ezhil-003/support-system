/*
 * Everything the landing page claims is implemented in this repository. When a
 * behaviour changes, change its row here in the same commit.
 */

export const JOURNEY = [
  {
    event: 'A customer raises a ticket',
    behind:
      'The ticket, its attachment record and the request to sort it are saved together. Either all of it exists or none of it does.',
  },
  {
    event: 'AI suggests a category and priority',
    behind:
      'It runs after the ticket is safe, from a job stored in the database. If the model is slow or down, the ticket is not affected and the job is tried again.',
  },
  {
    event: 'An agent takes it',
    behind:
      'If a colleague changed the ticket a moment earlier, the second change is refused and the latest version is shown. Nobody overwrites anybody.',
  },
  {
    event: 'The agent answers',
    behind:
      'They can ask for a draft, edit it and send it. Notes between agents are left out by the database query, so a customer never receives them.',
  },
  {
    event: 'The ticket is resolved, or reopened',
    behind:
      'A new message from the customer opens it again. Nobody has to start over with a second ticket.',
  },
] as const;

export const DECISIONS = [
  {
    topic: 'Knowledge for the chatbot',
    usual: 'Split articles into chunks and search them with embeddings.',
    ours: 'Give the model the whole help library while it fits, and search it by meaning and by words once it does not.',
    why: 'Today no passage can be missed, and the search lives in the same PostgreSQL.',
  },
  {
    topic: 'Trusting an AI answer',
    usual: 'Ask the model to name its sources.',
    ours: 'Check each quote against the article in code before showing it.',
    why: 'A source the model made up never reaches the customer.',
  },
  {
    topic: 'Pressing Send twice',
    usual: 'Disable the button and hope.',
    ours: 'Give each write a key and save the key in the same transaction as the write.',
    why: 'After a lost connection, sending again returns the first result.',
  },
  {
    topic: 'Background work',
    usual: 'Add a queue server.',
    ours: 'Keep jobs in PostgreSQL, next to the ticket they belong to.',
    why: 'A restart loses nothing, and there is one less service to operate.',
  },
  {
    topic: "Someone else's ticket",
    usual: 'Answer "forbidden".',
    ours: 'Answer "not found", exactly as for a ticket that does not exist.',
    why: 'Guessing addresses tells a stranger nothing.',
  },
  {
    topic: 'Finding out what went wrong',
    usual: 'Many small log lines per request.',
    ours: 'One event per request with the route, person, database time and AI usage.',
    why: 'One search answers the question, without piecing lines together.',
  },
] as const;

export const AI_LIMITS = [
  'It cannot send a message. Drafts land in the agent’s text box.',
  'It cannot change, close or escalate a ticket.',
  'It cannot show a customer any ticket but their own.',
  'With no article or ticket to back an answer, it says so and offers a ticket.',
] as const;

// Public by design: `pnpm db:seed` creates these, and the README lists them.
export const DEMO_PASSWORD = 'Passw0rd!demo';

export const DEMO_ACCOUNTS = [
  { role: 'Agent', name: 'Alex Agent', email: 'agent1@support.test' },
  { role: 'Agent', name: 'Sam Support', email: 'agent2@support.test' },
  { role: 'Customer', name: 'Chris Customer', email: 'customer1@support.test' },
  { role: 'Customer', name: 'Jamie Customer', email: 'customer2@support.test' },
] as const;

/*
 * Measured with `pnpm kb:eval full index rag`. Rerun it and update these rows
 * whenever the articles, prompts, model or golden questions change.
 */
export const EVAL = {
  date: '30 December 2026',
  questions: 40,
  unanswerable: 8,
  articles: 11,
} as const;

/** The first row is the one this app uses. */
export const PIPELINES = [
  {
    name: 'Whole OKF library',
    how: 'One model call with every article. What we use.',
    cited: '100%',
    refused: '100%',
    inputTokens: 3543,
    outputTokens: 132,
    median: '1.7 s',
    slow: '4.3 s',
  },
  {
    name: 'Search (RAG)',
    how: 'Meaning and keyword search picks three articles.',
    cited: '100%',
    refused: '88%',
    inputTokens: 4141,
    outputTokens: 168,
    median: '2.9 s',
    slow: '7.4 s',
  },
  {
    name: 'Index, then read',
    how: 'One call picks articles, a second answers.',
    cited: '100%',
    refused: '88%',
    inputTokens: 4565,
    outputTokens: 196,
    median: '3.5 s',
    slow: '10.3 s',
  },
] as const;

/** US dollars per million tokens, from openrouter.ai/api/v1/models. */
export const PRICES_DATE = '30 December 2026';
export const PRICES = [
  { model: 'Nemotron 3.5 Lightning', input: 0.05, output: 0.16, ours: true },
  { model: 'Claude Haiku 5.5', input: 0.1, output: 0.5, ours: false },
  { model: 'GPT-6 Luna', input: 0.1, output: 0.5, ours: false },
  { model: 'Gemini 3.5 Flash-Lite', input: 0.3, output: 2.5, ours: false },
  { model: 'Claude Sonnet 5.6', input: 2, output: 10, ours: false },
] as const;

export const OKF_BENEFITS = [
  {
    title: 'Writers edit plain files',
    text: 'Each article is a Markdown file with a short header. A change is reviewed and rolled back in git like code.',
  },
  {
    title: 'Every article says how far to trust it',
    text: 'The header carries its status and review date, and the model sees them with the text.',
  },
  {
    title: 'Nothing is cut into pieces',
    text: 'The model reads whole articles, so a rule is never separated from its exception.',
  },
  {
    title: 'Quotes can be checked',
    text: 'Each article has a fixed id and body, so code can confirm a quote is really there.',
  },
  {
    title: 'No lock-in',
    text: 'It is an open format. The same folder works with another model, host or search engine.',
  },
] as const;

export const TOKEN_SAVERS = [
  {
    step: 'Greetings and thanks',
    saving: 'A fixed reply. No model call, so no tokens.',
  },
  {
    step: 'A question asked before',
    saving: 'A checked answer is reused from a cache. No model call.',
  },
  {
    step: 'Long conversations',
    saving: 'Only the last four turns are sent as written.',
  },
  {
    step: 'Long pasted emails',
    saving: 'Quoted mail and signatures are removed before sending.',
  },
  {
    step: 'Ticket summaries',
    saving: 'Only messages newer than the last summary are sent.',
  },
  {
    step: 'Reasoning mode',
    saving: 'Switched off, so no hidden reasoning tokens are billed.',
  },
] as const;

export const MODEL_REASONS = [
  {
    title: 'Small and fast',
    text: '30 billion parameters, about 3 billion active per token. That is enough to sort a ticket or answer from an article.',
  },
  {
    title: 'Low price',
    text: 'The lowest list price in the table above, and free on NVIDIA’s trial endpoint, which this demo uses.',
  },
  {
    title: 'Open weights',
    text: 'It can be hosted on your own hardware if customer data must not leave it.',
  },
  {
    title: 'Replaceable',
    text: 'It is called through the OpenAI-compatible standard. Host and model are settings, not code.',
  },
  {
    title: 'What we do about its limits',
    text: 'A small model is weaker at strict formats and long instructions, so code validates every output and checks every quote.',
  },
] as const;

export const STACK = [
  {
    area: 'Screens',
    tools:
      'React 19, Vite, TanStack Router, Query, Form and Table, Tailwind CSS 4, ky',
    why: 'Typed routes and one way to load, cache and submit data.',
  },
  {
    area: 'Server',
    tools: 'Node.js, Express 5, TypeScript, Zod',
    why: 'Every request is validated before any logic runs.',
  },
  {
    area: 'Data',
    tools: 'PostgreSQL on Neon, Drizzle ORM, pgvector, full-text search',
    why: 'Tickets, jobs and article search live in one database.',
  },
  {
    area: 'AI',
    tools:
      'Vercel AI SDK, Nemotron 3.5 Lightning, Nemotron embeddings, OKF articles',
    why: 'One provider interface, with answers checked in code.',
  },
  {
    area: 'Security',
    tools: 'bcrypt, JWT bound to database sessions, role checks, rate limits',
    why: 'Signing out really ends the session.',
  },
  {
    area: 'Delivery',
    tools:
      'pnpm monorepo, Vitest, Oxlint, GitHub Actions, Vercel, Vercel Blob, Docker',
    why: 'A push to main is tested, migrated and deployed.',
  },
] as const;
