import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import {
  CategoryChip,
  PriorityBadge,
  StatusBadge,
} from '@/features/tickets/components/Badges';
import { APP_NAME } from '@/lib/title';
import {
  AI_LIMITS,
  DECISIONS,
  DEMO_ACCOUNTS,
  DEMO_PASSWORD,
  EVAL,
  JOURNEY,
  MODEL_REASONS,
  OKF_BENEFITS,
  PIPELINES,
  PRICES,
  PRICES_DATE,
  STACK,
  TOKEN_SAVERS,
} from './content';

const WRAP = 'mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8';
const NAV_LINK =
  'inline-flex min-h-11 items-center border-2 border-transparent px-1.5 text-xs font-bold sm:px-3 sm:text-sm hover:border-ink hover:bg-sheet';

export function LandingPage() {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:border-2 focus:border-ink focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:font-bold"
      >
        Skip to content
      </a>
      <Header />
      <main id="main">
        <Hero />
        <Demo />
        <Results />
        <Knowledge />
        <Model />
        <Journey />
        <Decisions />
        <Limits />
        <Stack />
      </main>
      <Footer />
    </>
  );
}

function Header() {
  return (
    <header className="border-b-2 border-ink bg-sheet">
      <div
        className={`${WRAP} flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2`}
      >
        <p className="text-base font-bold tracking-tight">{APP_NAME}</p>
        <nav aria-label="Main" className="-mx-1.5 flex flex-wrap sm:mx-0">
          <a href="#demo" className={NAV_LINK}>
            Try the demo
          </a>
          <a href="#results" className={NAV_LINK}>
            Results
          </a>
          <a href="#stack" className={NAV_LINK}>
            Tech stack
          </a>
          <a href="#journey" className={NAV_LINK}>
            How it works
          </a>
          <a href="#decisions" className={NAV_LINK}>
            How it was built
          </a>
          <Link to="/login" className={NAV_LINK}>
            Sign in
          </Link>
        </nav>
      </div>
    </header>
  );
}

/** Focal point: the mustard button. The ticket beside it shows the product. */
function Hero() {
  return (
    <section
      className={`${WRAP} grid items-center gap-10 py-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-14 lg:py-20`}
    >
      <div>
        <h1 className="text-4xl leading-tight font-bold sm:text-5xl">
          Every support reply is sent by a person.
        </h1>
        <p className="mt-5 max-w-xl font-prose text-lg text-ink-soft">
          This is the help desk for PulseHook, a service that delivers your
          app’s events as webhooks. Raise a ticket about deliveries, billing or
          your account and follow it to the end. AI suggests how to sort a
          ticket and drafts a reply when asked. A person decides and sends.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/register" className={buttonClass('primary')}>
            Create a customer account
          </Link>
          <Link to="/login" className={buttonClass('secondary')}>
            Sign in
          </Link>
        </div>
      </div>
      <SampleTicket />
    </section>
  );
}

/** Built from the app's own badges, so it can't drift from the real screens. */
function SampleTicket() {
  return (
    <figure>
      <div className="border-2 border-ink bg-sheet shadow-hard-lg">
        <div className="space-y-2 border-b-2 border-ink px-4 py-3">
          <p className="font-bold">Charged twice for March</p>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status="in_progress" />
            <PriorityBadge priority="high" />
            <CategoryChip category="billing" />
          </div>
        </div>
        <ol className="space-y-3 p-4">
          <Bubble from="Customer">
            My card shows two payments for the same month.
          </Bubble>
          <Bubble from="Internal note" note>
            Both charges found. The second one is ours to refund.
          </Bubble>
          <Bubble from="Agent" own>
            You were charged twice, and I’ve refunded the second payment.
          </Bubble>
        </ol>
      </div>
      <figcaption className="mt-4 text-xs text-ink-soft">
        An example ticket as an agent sees it. The customer sees everything
        except the internal note.
      </figcaption>
    </figure>
  );
}

function Bubble({
  from,
  own,
  note,
  children,
}: {
  from: string;
  own?: boolean;
  note?: boolean;
  children: ReactNode;
}) {
  return (
    <li
      className={`w-11/12 border-2 border-ink px-3 py-2 ${own || note ? 'ml-auto bg-accent-soft' : 'bg-sheet'} ${note ? 'border-dashed' : ''}`}
    >
      <p className="flex items-center gap-1.5 text-xs font-bold">
        {note ? <Icon name="lock" size={12} /> : null}
        {from}
      </p>
      <p className="mt-1 font-prose text-sm">{children}</p>
    </li>
  );
}

function Demo() {
  return (
    <section
      id="demo"
      aria-labelledby="demo-title"
      className={`${WRAP} scroll-mt-4 pb-14 lg:pb-20`}
    >
      <h2 id="demo-title" className="text-2xl font-bold sm:text-3xl">
        Try the demo
      </h2>
      <p className="mt-2 max-w-xl font-prose text-ink-soft">
        <Link to="/login" className="link font-bold">
          Sign in
        </Link>{' '}
        with any of these. The password for all four is{' '}
        <code className="font-bold text-ink">{DEMO_PASSWORD}</code>. The data is
        made up and shared with other visitors.
      </p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {DEMO_ACCOUNTS.map(({ role, name, email }) => (
          <li key={email} className="border-2 border-ink bg-sheet p-4">
            <p className="text-xs text-ink-soft">{role}</p>
            <p className="font-bold">{name}</p>
            <p className="mt-2 font-prose text-sm break-all">{email}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const TH = 'border-b-2 border-ink px-3 py-2 text-left font-bold';
const TD = 'border-b border-line-strong px-3 py-3';

/** Dollars for 1,000 questions of this size at a model's list price. */
function costPerThousand(
  tokens: { inputTokens: number; outputTokens: number },
  price: { input: number; output: number },
) {
  const dollars =
    (tokens.inputTokens * price.input + tokens.outputTokens * price.output) /
    1000;
  return `$${dollars.toFixed(2)}`;
}

function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`${WRAP} scroll-mt-4 pb-14 lg:pb-20`}
    >
      <h2 id={`${id}-title`} className="text-2xl font-bold sm:text-3xl">
        {title}
      </h2>
      <p className="mt-2 max-w-2xl font-prose text-ink-soft">{intro}</p>
      {children}
    </section>
  );
}

/** Focusable so a keyboard user can scroll a wide table on a phone. */
function Table({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="mt-8 overflow-x-auto border-2 border-ink bg-sheet shadow-hard"
    >
      <table className="w-full min-w-xl border-collapse text-sm">
        <caption className="sr-only">{label}</caption>
        {children}
      </table>
    </div>
  );
}

function Results() {
  const [ours, search, index] = PIPELINES;
  const fewerThan = (p: (typeof PIPELINES)[number]) =>
    Math.round(
      (1 -
        (ours.inputTokens + ours.outputTokens) /
          (p.inputTokens + p.outputTokens)) *
        100,
    );
  return (
    <Section
      id="results"
      title="Measured against other pipelines"
      intro={`Three ways of giving the same model the same help library, run on ${EVAL.questions} questions, ${EVAL.unanswerable} of which the library cannot answer. Measured on ${EVAL.date}.`}
    >
      <p className="mt-6 max-w-2xl border-2 border-ink bg-accent-soft p-4 font-prose shadow-hard">
        Sending the whole library used{' '}
        <strong>{fewerThan(search)}% fewer tokens than search</strong> and{' '}
        <strong>{fewerThan(index)}% fewer than the two-call index</strong>, with
        the fastest replies and no wrong answers in this run.
      </p>
      <Table label="Results by pipeline">
        <thead>
          <tr>
            <th scope="col" className={TH}>
              Pipeline
            </th>
            <th scope="col" className={TH}>
              Right article cited
            </th>
            <th scope="col" className={TH}>
              Unanswerable refused
            </th>
            <th scope="col" className={TH}>
              Tokens per question
            </th>
            <th scope="col" className={TH}>
              Typical / slow reply
            </th>
          </tr>
        </thead>
        <tbody>
          {PIPELINES.map((p) => (
            <tr key={p.name} className={p === ours ? 'bg-accent-soft' : ''}>
              <th scope="row" className={`${TD} text-left`}>
                {p.name}
                <span className="block font-prose font-normal text-ink-soft">
                  {p.how}
                </span>
              </th>
              <td className={TD}>{p.cited}</td>
              <td className={TD}>{p.refused}</td>
              <td className={TD}>
                {(p.inputTokens + p.outputTokens).toLocaleString('en-US')}
              </td>
              <td className={TD}>
                {p.median} / {p.slow}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="mt-4 max-w-2xl font-prose text-sm text-ink-soft">
        One run each on {EVAL.articles} short articles, so a difference of one
        or two questions is noise. Sending the whole library costs more as it
        grows, and the system switches to search when it no longer fits.
      </p>

      <h3 className="mt-12 text-lg font-bold">
        What 1,000 questions would cost
      </h3>
      <p className="mt-2 max-w-2xl font-prose text-ink-soft">
        The measured token counts at each model’s list price on {PRICES_DATE}.
        Other models would count tokens a little differently, and we have not
        measured their accuracy.
      </p>
      <Table label="Cost of 1,000 questions by model and pipeline">
        <thead>
          <tr>
            <th scope="col" className={TH}>
              Model
            </th>
            <th scope="col" className={TH}>
              Price per million tokens, in / out
            </th>
            {PIPELINES.map((p) => (
              <th key={p.name} scope="col" className={TH}>
                {p.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PRICES.map((price) => (
            <tr
              key={price.model}
              className={price.ours ? 'bg-accent-soft' : ''}
            >
              <th scope="row" className={`${TD} text-left`}>
                {price.model}
                {price.ours ? ' (ours)' : ''}
              </th>
              <td className={TD}>
                ${price.input} / ${price.output}
              </td>
              {PIPELINES.map((p) => (
                <td key={p.name} className={TD}>
                  {costPerThousand(p, price)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
    </Section>
  );
}

function Cards({
  items,
}: {
  items: readonly { title: string; text: string }[];
}) {
  return (
    <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(({ title, text }) => (
        <li key={title} className="border-2 border-ink bg-sheet p-4">
          <h3 className="text-base font-bold">{title}</h3>
          <p className="mt-2 font-prose text-sm text-ink-soft">{text}</p>
        </li>
      ))}
    </ul>
  );
}

function Knowledge() {
  return (
    <Section
      id="knowledge"
      title="Why the articles are an OKF bundle"
      intro="OKF, the Open Knowledge Format, is a folder of Markdown files with a small header on each. Here is what that bought us."
    >
      <Cards items={OKF_BENEFITS} />
      <h3 className="mt-12 text-lg font-bold">Where tokens are saved</h3>
      <dl className="mt-4 border-t-2 border-ink">
        {TOKEN_SAVERS.map(({ step, saving }) => (
          <div
            key={step}
            className="grid gap-x-10 gap-y-1 border-b border-line-strong py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
          >
            <dt className="font-bold">{step}</dt>
            <dd className="font-prose text-ink-soft">{saving}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function Model() {
  return (
    <Section
      id="model"
      title="Why Nemotron 3.5 Lightning"
      intro="The work here is narrow: sort a ticket, draft a reply, answer from an article. A large model is not needed for it."
    >
      <Cards items={MODEL_REASONS} />
    </Section>
  );
}

function Stack() {
  return (
    <Section
      id="stack"
      title="Tech stack"
      intro="One TypeScript codebase, with types shared between the server and the screens."
    >
      <dl className="mt-8 border-t-2 border-ink">
        {STACK.map(({ area, tools, why }) => (
          <div
            key={area}
            className="grid gap-x-10 gap-y-1 border-b border-line-strong py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,2fr)]"
          >
            <dt className="font-bold">{area}</dt>
            <dd className="font-prose">{tools}</dd>
            <dd className="font-prose text-ink-soft">{why}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

/** A ledger, because the order of events is the content. */
function Journey() {
  return (
    <section
      id="journey"
      aria-labelledby="journey-title"
      className="scroll-mt-4 border-y-2 border-ink bg-sheet"
    >
      <div className={`${WRAP} py-14 lg:py-20`}>
        <h2 id="journey-title" className="text-2xl font-bold sm:text-3xl">
          Follow one ticket
        </h2>
        <p className="mt-2 max-w-xl font-prose text-ink-soft">
          What people see happen, and what the system makes sure of each time.
        </p>
        <ol className="mt-10 border-t-2 border-ink">
          {JOURNEY.map(({ event, behind }) => (
            <li
              key={event}
              className="grid gap-x-10 gap-y-2 border-b border-line-strong py-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
            >
              <h3 className="text-base font-bold">{event}</h3>
              <p className="font-prose text-ink-soft">{behind}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Decisions() {
  return (
    <section
      id="decisions"
      aria-labelledby="decisions-title"
      className={`${WRAP} scroll-mt-4 py-14 lg:py-20`}
    >
      <h2 id="decisions-title" className="text-2xl font-bold sm:text-3xl">
        Where we did it differently
      </h2>
      <p className="mt-2 max-w-xl font-prose text-ink-soft">
        Six places where the common approach did not fit, what we built instead,
        and what it gives you.
      </p>

      <dl className="mt-10 columns-1 gap-8 md:columns-2">
        {DECISIONS.map(({ topic, usual, ours, why }) => (
          <div key={topic} className="mb-10 break-inside-avoid">
            <dt className="border-b-2 border-ink pb-2 text-lg font-bold">
              {topic}
            </dt>
            <dd className="mt-3 font-prose text-sm text-ink-soft">
              <span className="font-bold">The usual way: </span>
              {usual}
            </dd>
            <dd className="mt-3 font-prose">
              <span className="font-bold">What we did: </span>
              {ours}
            </dd>
            <dd className="mt-3 font-prose text-sm text-ink-soft">
              <span className="font-bold">What it gives: </span>
              {why}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The one highlighted block below the fold: the promise people ask about. */
function Limits() {
  return (
    <section
      aria-labelledby="limits-title"
      className={`${WRAP} pb-16 lg:pb-24`}
    >
      <div className="grid gap-8 border-2 border-ink bg-accent-soft p-6 shadow-hard sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:p-10">
        <div>
          <h2 id="limits-title" className="text-2xl font-bold sm:text-3xl">
            What the AI is not allowed to do
          </h2>
          <Link to="/register" className={buttonClass('primary', 'md', 'mt-6')}>
            Raise your first ticket
          </Link>
        </div>
        <ul className="font-prose">
          {AI_LIMITS.map((limit) => (
            <li
              key={limit}
              className="border-b border-line-strong py-3 first:pt-0 last:border-b-0 last:pb-0"
            >
              {limit}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t-2 border-ink bg-sheet">
      <div className={`${WRAP} py-6 font-prose text-sm text-ink-soft`}>
        <p>
          Built with React, TanStack Router and Query, Express, PostgreSQL and
          Drizzle, with one set of shared types from the database to the screen.
        </p>
      </div>
    </footer>
  );
}
