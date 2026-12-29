/**
 * What is done to people's text before a model sees it: fewer tokens spent on
 * noise, and no personal data or secrets sent to the AI host that it doesn't
 * need. Pure code, so it costs nothing.
 */

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]*[a-z]/gi;
const CARD_CANDIDATE = /\b\d(?:[ -]?\d){12,18}\b/g;
const API_KEY = /\b(?:sk|nvapi|ghp|gho|xox[abp])[-_][A-Za-z0-9_-]{16,}/g;
const BEARER = /\bBearer\s+[A-Za-z0-9._-]{16,}/g;
const SPOKEN_SECRET =
  /\b(password|passcode|pin|otp|cvv)(\s*(?:is|:|=)\s*)(\S+)/gi;

/** The checksum every payment card number satisfies. */
function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let value = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) value = value > 4 ? value * 2 - 9 : value * 2;
    sum += value;
  }
  return sum % 10 === 0;
}

export function redact(text: string): string {
  return text
    .replace(API_KEY, '[secret]')
    .replace(BEARER, '[secret]')
    .replace(EMAIL, '[email]')
    .replace(CARD_CANDIDATE, (match) =>
      passesLuhn(match.replace(/\D/g, '')) ? '[card number]' : match,
    )
    .replace(SPOKEN_SECRET, (_match, word: string, link: string) => {
      return `${word}${link}[secret]`;
    });
}

const REPLY_HEADER = /^on .{0,120} wrote:\s*$/im;
const SIGNATURE = /\n(?:-- ?\n|sent from my [^\n]{0,40})[\s\S]*$/i;

/** Drops quoted email history, signatures and repeated white space. */
export function stripNoise(text: string): string {
  let cleaned = text.replace(/\r\n?/g, '\n');
  // Lines with ">" are only mail quoting when a reply header introduces them;
  // otherwise they may be a pasted error message.
  const header = REPLY_HEADER.exec(cleaned);
  if (header) {
    const after = cleaned
      .slice(header.index + header[0].length)
      .split('\n')
      .filter((line) => !line.startsWith('>'))
      .join('\n');
    cleaned = cleaned.slice(0, header.index) + after;
  }
  return cleaned
    .replace(SIGNATURE, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Keeps the start and the end: error messages are usually pasted last. */
export function clip(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const marker = '\n[...]\n';
  const head = Math.ceil((maxChars - marker.length) * 0.7);
  const tail = maxChars - marker.length - head;
  return `${text.slice(0, head)}${marker}${text.slice(-tail)}`;
}

export function prepareText(text: string, maxChars = 5000): string {
  return clip(redact(stripNoise(text)), maxChars);
}
