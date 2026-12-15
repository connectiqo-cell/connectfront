/**
 * Phone rules, kept identical to the web portal's src/lib/utils/phone.ts so a
 * number accepted on one platform is never rejected on the other.
 *
 * The app collects numbers with the any-country pair at the bottom
 * (sanitizeAnyPhoneInput / anyPhoneError) — see the web portal's "Allow
 * international phone numbers at signup and profile editing". The strict
 * Indian rules below are kept because the web portal still exports them for
 * its legacy /auth pages; nothing in this app validates with them.
 */

/**
 * Indian mobile number rules, shared by signup and profile editing so a
 * number accepted at signup can never be rejected (or silently widened) later.
 * Same rule the web portal's legacy auth pages enforce.
 */
export const PHONE_LENGTH = 10;

/** 10 digits starting 6-9. */
const PHONE_REGEX = /^[6-9]\d{9}$/;

/**
 * Digits only, capped at 10 — for onChangeText as the user types.
 *
 * A pasted "+91 98765 43210" would otherwise keep the country code and cut
 * the last two digits, producing a different number that still looks valid.
 * So a leading 91 or 0 is dropped only when exactly 10 digits remain without
 * it — never from a real number that happens to start "91", like 9123456789.
 */
export function sanitizePhoneInput(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === PHONE_LENGTH + 2 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === PHONE_LENGTH + 1 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits.slice(0, PHONE_LENGTH);
}

export function isValidPhone(value) {
  return PHONE_REGEX.test(sanitizePhoneInput(value));
}

/**
 * Validation message, or null when acceptable.
 * @param required when false, an empty value is allowed (profile editing).
 */
export function phoneError(value, { required = true } = {}) {
  const digits = sanitizePhoneInput(value);
  if (!digits) return required ? 'Phone number is required' : null;
  if (digits.length < PHONE_LENGTH) return `Enter all ${PHONE_LENGTH} digits`;
  if (!PHONE_REGEX.test(digits)) return 'Enter a valid Indian mobile number';
  return null;
}

/** Longest value the any-country input accepts: "+" plus 15 digits, the
 * maximum an E.164 number can be. */
export const ANY_PHONE_MAX_LENGTH = 16;

/**
 * Generic phone input — no country picker, accepts any country's number.
 * Digits only (an optional leading "+" is kept), 7-15 digits (the real-world
 * range across countries), no fixed length or starting-digit rule.
 */
export function sanitizeAnyPhoneInput(value) {
  const raw = String(value ?? '').trim();
  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '').slice(0, 15);
  return hasPlus && digits ? `+${digits}` : digits;
}

export function anyPhoneError(value, { required = true } = {}) {
  const digits = sanitizeAnyPhoneInput(value).replace(/\D/g, '');
  if (!digits) return required ? 'Phone number is required' : null;
  if (digits.length < 7 || digits.length > 15) return 'Enter a valid phone number';
  return null;
}

/**
 * Whether a signed-in account must be held on the phone screen.
 *
 * Fails OPEN on a read error: get_my_phone() failing means "unknown", not
 * "missing". Treating an error as missing would put every user behind the
 * gate whenever that RPC has a bad minute.
 *
 * @param ownPhone the RPC's value (null/'' when the account has no number)
 * @param readError the RPC's error, if it failed
 */
export function needsPhoneNumber(ownPhone, readError) {
  if (readError) return false;
  return !String(ownPhone ?? '').trim();
}
