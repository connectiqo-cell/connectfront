import {
  anyPhoneError,
  isValidPhone,
  needsPhoneNumber,
  phoneError,
  sanitizeAnyPhoneInput,
  sanitizePhoneInput,
} from '../phone';

describe('sanitizePhoneInput', () => {
  it('keeps digits only and caps at ten', () => {
    expect(sanitizePhoneInput('98765 43210')).toBe('9876543210');
    expect(sanitizePhoneInput('98765432109999')).toBe('9876543210');
    expect(sanitizePhoneInput('abc')).toBe('');
    expect(sanitizePhoneInput(null)).toBe('');
  });

  it('drops a pasted country code instead of truncating the number', () => {
    expect(sanitizePhoneInput('+91 98765-43210')).toBe('9876543210');
    expect(sanitizePhoneInput('919876543210')).toBe('9876543210');
    expect(sanitizePhoneInput('09876543210')).toBe('9876543210');
  });

  it('leaves a real number that merely starts with 91 alone', () => {
    expect(sanitizePhoneInput('9123456789')).toBe('9123456789');
    expect(isValidPhone('9123456789')).toBe(true);
  });
});

describe('isValidPhone', () => {
  it.each(['6000000000', '7123456789', '8123456789', '9876543210'])('accepts %s', n => {
    expect(isValidPhone(n)).toBe(true);
  });

  it.each([
    ['5123456789', 'starts below 6'],
    ['0123456789', 'starts with zero'],
    ['987654321', 'only nine digits'],
    ['', 'empty'],
  ])('rejects %s (%s)', n => {
    expect(isValidPhone(n)).toBe(false);
  });

  it('accepts a number the user typed with spacing', () => {
    expect(isValidPhone('+91 98765 43210')).toBe(true);
  });
});

describe('phoneError', () => {
  it('requires a number at signup', () => {
    expect(phoneError('')).toBe('Phone number is required');
  });

  it('allows an empty number when optional, as in profile editing', () => {
    expect(phoneError('', { required: false })).toBeNull();
  });

  it('distinguishes an unfinished number from an invalid one', () => {
    expect(phoneError('98765')).toBe('Enter all 10 digits');
    expect(phoneError('5123456789')).toBe('Enter a valid Indian mobile number');
  });

  it('passes a valid number', () => {
    expect(phoneError('9876543210')).toBeNull();
  });
});

/**
 * The any-country pair is what signup, finish-profile and profile editing
 * actually use — kept in step with the web portal's src/lib/utils/phone.ts, so
 * a number saved on one platform is never rejected by the other.
 */
describe('sanitizeAnyPhoneInput', () => {
  it('keeps a leading + and strips everything else that is not a digit', () => {
    expect(sanitizeAnyPhoneInput('+1 (415) 555-2671')).toBe('+14155552671');
    expect(sanitizeAnyPhoneInput('98765 43210')).toBe('9876543210');
    expect(sanitizeAnyPhoneInput(null)).toBe('');
  });

  it('does not strip a country code, unlike the Indian-only sanitizer', () => {
    // The strict rule drops "91" to fit 10 digits; here the number is kept
    // whole, which is the whole point of accepting other countries.
    expect(sanitizeAnyPhoneInput('+91 98765 43210')).toBe('+919876543210');
    expect(sanitizePhoneInput('+91 98765 43210')).toBe('9876543210');
  });

  it('caps at 15 digits, the longest an E.164 number can be', () => {
    expect(sanitizeAnyPhoneInput('+1234567890123456789')).toBe('+123456789012345');
  });

  it('drops a lone + so it is not mistaken for a number', () => {
    expect(sanitizeAnyPhoneInput('+')).toBe('');
  });
});

describe('anyPhoneError', () => {
  it('accepts numbers from any country', () => {
    expect(anyPhoneError('9876543210')).toBeNull();
    expect(anyPhoneError('+14155552671')).toBeNull();
    // Rejected by the strict rule (starts below 6), fine here.
    expect(anyPhoneError('5123456789')).toBeNull();
  });

  it('requires a number at signup but not when editing a profile', () => {
    expect(anyPhoneError('')).toBe('Phone number is required');
    expect(anyPhoneError('', { required: false })).toBeNull();
  });

  it('rejects lengths outside the real-world range', () => {
    expect(anyPhoneError('123456')).toBe('Enter a valid phone number');
    expect(anyPhoneError('1234567')).toBeNull();
  });
});

describe('needsPhoneNumber', () => {
  it('gates an account with no number', () => {
    expect(needsPhoneNumber(null, null)).toBe(true);
    expect(needsPhoneNumber('', null)).toBe(true);
    expect(needsPhoneNumber(undefined, undefined)).toBe(true);
  });

  it('gates a number that is only whitespace', () => {
    expect(needsPhoneNumber('   ', null)).toBe(true);
  });

  it('lets an account with a number through', () => {
    expect(needsPhoneNumber('+919876543210', null)).toBe(false);
    expect(needsPhoneNumber('9876543210', undefined)).toBe(false);
  });

  // The important one: a failing RPC must not lock every user out of the app.
  it('fails open when the number could not be read', () => {
    expect(needsPhoneNumber(null, { message: 'network error' })).toBe(false);
    expect(needsPhoneNumber(undefined, new Error('boom'))).toBe(false);
  });
});
