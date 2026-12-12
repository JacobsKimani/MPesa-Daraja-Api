import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './auth.ts';

describe('password authentication', () => {
  it('verifies the password used to create a stored hash', () => {
    const storedHash = hashPassword('test-password');

    expect(verifyPassword('test-password', storedHash)).toBe(true);
    expect(verifyPassword('wrong-password', storedHash)).toBe(false);
  });
});
