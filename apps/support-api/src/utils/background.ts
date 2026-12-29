import { AppErrors } from '@support-system/result';
import appLogger from '@/utils/logger.js';

export function runInBackground(
  name: string,
  task: () => Promise<unknown>,
): void {
  void task().catch((cause: unknown) => {
    appLogger
      .wide(`background.${name}`)
      .error(AppErrors.internal(`${name} failed`, cause))
      .emit('error');
  });
}
