/** Customer text can't close the block it sits in and pose as instructions. */
export function escapeBlockText(text: string): string {
  return text.replaceAll('</', '<\\/');
}

/** Day precision is enough for a prompt and keeps identical requests cacheable. */
export function formatDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}
