import bcrypt from 'bcryptjs';
import config from '@/config/environment.js';

// Precomputed valid bcrypt hash (cost 12) for timing-safe login comparisons
// when the supplied email does not correspond to any user account.
const DUMMY_PASSWORD_HASH =
  '$2a$12$C6UzMDM.H6dfI/f/IKcEeO9u6Q7yY4hX1oN3bF8mJ9qR2tK5wL6eW';

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, config.bcryptRounds);
}

export async function verifyPassword(
  plainPassword: string,
  passwordHash: string,
): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

export async function verifyDummyPassword(
  plainPassword: string,
): Promise<false> {
  await bcrypt.compare(plainPassword, DUMMY_PASSWORD_HASH);
  return false;
}
