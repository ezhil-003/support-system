import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { helpSuggestionsQuery } from '@/features/insights/queries';

const PAUSE_MS = 500;

/** Articles that may answer the question before a ticket is needed. */
export function HelpSuggestions({ subject }: { subject: string }) {
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(subject.trim()), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [subject]);
  // A failed lookup just shows nothing: the form works without it.
  const { data } = useQuery(helpSuggestionsQuery(settled.slice(0, 200)));

  if (settled.length < 3 || !data?.length) return null;
  return (
    <aside
      aria-label="Help articles that may answer this"
      className="border-2 border-ink bg-accent-soft p-3"
    >
      <p className="text-xs font-bold">
        These may already answer your question
      </p>
      <ul className="mt-2 space-y-2">
        {data.map((article) => (
          <li key={article.id}>
            <details className="text-xs">
              <summary className="font-bold">{article.title}</summary>
              <p className="mt-1 font-prose text-sm whitespace-pre-wrap">
                {article.body
                  .replace(/^#+ |\*\*/gm, '')
                  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')}
              </p>
            </details>
          </li>
        ))}
      </ul>
    </aside>
  );
}
