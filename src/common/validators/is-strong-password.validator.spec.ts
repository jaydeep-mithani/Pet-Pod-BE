import {
  MIN_PASSWORD_STRENGTH,
  isPasswordStrongEnough,
  scorePasswordStrength,
} from './is-strong-password.validator';

describe('scorePasswordStrength', () => {
  it.each([
    ['', 0],
    ['abc', 1], // nothing earns a point, floor is 1
    ['abcdefgh', 1], // length 8
    ['abcdefgh1', 2], // + digit
    ['Abcdefgh1', 3], // + mixed case
    ['Abcdefgh1!', 4], // + symbol
    ['Abcdefgh1!xy', 5], // + 12 chars
  ])('scores %j as %i', (password, expected) => {
    expect(scorePasswordStrength(password)).toBe(expected);
  });
});

describe('isPasswordStrongEnough', () => {
  it('uses Medium (3) as the minimum', () => {
    expect(MIN_PASSWORD_STRENGTH).toBe(3);
    expect(isPasswordStrongEnough('abcdefgh1')).toBe(false);
    expect(isPasswordStrongEnough('Abcdefgh1')).toBe(true);
  });

  it('rejects non-strings', () => {
    expect(isPasswordStrongEnough(undefined)).toBe(false);
    expect(isPasswordStrongEnough(12345678)).toBe(false);
  });
});
