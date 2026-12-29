import { useSuspenseQuery } from '@tanstack/react-query';
import { Card, CardHeader } from '@/components/ui/Card';
import { DayColumns } from './charts';
import { aiAnalyticsQuery } from './queries';

const FEATURE_LABEL: Record<string, string> = {
  chat: 'Chat assistant',
  classify: 'Triage',
  draft: 'Reply drafts',
  summarize: 'Summaries',
};

export function AiInsights() {
  const { data } = useSuspenseQuery(aiAnalyticsQuery());

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="lg:col-span-2">
        <CardHeader title="AI tokens, last 7 days" />
        <div className="p-4">
          <DayColumns
            unit="tokens"
            data={data.days.map((d) => ({ label: d.date, value: d.tokens }))}
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Usage by feature" />
        <div className="overflow-x-auto p-4">
          {data.features.length === 0 ? (
            <p className="text-xs text-ink-soft">No AI calls yet.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left">
                  <th scope="col">Feature</th>
                  <th scope="col" className="text-right">
                    Calls
                  </th>
                  <th scope="col" className="text-right">
                    Free
                  </th>
                  <th scope="col" className="text-right">
                    Tokens
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.features.map((row) => (
                  <tr key={row.feature} className="border-t border-line">
                    <td className="py-1.5">
                      {FEATURE_LABEL[row.feature] ?? row.feature}
                    </td>
                    <td className="text-right tabular-nums">{row.calls}</td>
                    <td className="text-right tabular-nums">{row.free}</td>
                    <td className="text-right tabular-nums">
                      {(row.inputTokens + row.outputTokens).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-3 text-[11px] text-ink-faint">
            Free calls were answered from the cache or without needing a model.
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader title="Questions the articles could not answer" />
        <div className="p-4">
          {data.gaps.length === 0 ? (
            <p className="text-xs text-ink-soft">None so far.</p>
          ) : (
            <ul className="space-y-2">
              {data.gaps.map((gap) => (
                <li
                  key={gap.question}
                  className="flex justify-between gap-3 border-b border-line pb-2 text-xs last:border-b-0"
                >
                  <span className="min-w-0 break-words">{gap.question}</span>
                  <span className="shrink-0 font-bold">
                    {gap.timesAsked}&times;
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}
