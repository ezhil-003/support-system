import config from '@/config/environment.js';
import { loadBundle } from '@/knowledge/bundle.js';
import { resolveKnowledgeDir } from '@/knowledge/knowledge.service.js';

function main(): void {
  const dir = resolveKnowledgeDir();
  const result = loadBundle(dir, {
    budgetTokens: config.kb.contextBudgetTokens,
  });

  if (result.isErr()) {
    process.stderr.write(`KB lint failed: ${result.error.message}\n`);
    process.exit(1);
  }

  const bundle = result.value;
  const strategy =
    config.kb.strategy === 'auto'
      ? bundle.totalTokens <= config.kb.contextBudgetTokens
        ? 'full'
        : 'index'
      : config.kb.strategy;

  process.stdout.write(
    `OKF bundle: ${bundle.dir}\n` +
      `OKF version: ${bundle.okfVersion ?? '(unspecified)'}\n` +
      `Concepts: ${bundle.concepts.length} total, ${bundle.activeConcepts.length} active\n` +
      `Estimated active tokens: ${bundle.totalTokens} / ${config.kb.contextBudgetTokens} (strategy: ${strategy})\n`,
  );

  const errors = bundle.issues.filter((i) => i.level === 'error');
  const warnings = bundle.issues.filter((i) => i.level === 'warn');

  for (const warning of warnings) {
    process.stdout.write(`WARN  [${warning.file}] ${warning.message}\n`);
  }
  for (const error of errors) {
    process.stderr.write(`ERROR [${error.file}] ${error.message}\n`);
  }

  if (errors.length > 0) {
    process.stderr.write(
      `KB lint failed with ${errors.length} error(s) and ${warnings.length} warning(s).\n`,
    );
    process.exit(1);
  }

  process.stdout.write(`KB lint passed (${warnings.length} warning(s)).\n`);
}

main();
