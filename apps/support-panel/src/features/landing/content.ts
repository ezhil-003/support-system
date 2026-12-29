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
    ours: 'Give the model the whole help library, because it is small enough to fit.',
    why: 'No chunk can be missed, and there is no vector database to run.',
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
