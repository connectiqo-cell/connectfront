export const getSupabaseErrorMessage = (error) => {
  if (!error) return 'An unknown error occurred';

  const message = error.message || '';
  const code = error.code || '';
  const status = error.status;

  // Auth — credentials
  if (
    code === 'invalid_credentials' ||
    message.includes('Invalid login credentials') ||
    message.includes('Incorrect email or password')
  ) {
    return 'Incorrect email or password. Please try again.';
  }

  // Auth — account state
  if (code === 'email_not_confirmed' || message.includes('Email not confirmed')) {
    return 'Please verify your email before signing in. Check your inbox.';
  }
  if (message.includes('User already registered')) {
    return 'This email is already registered. Try signing in instead.';
  }
  if (code === 'user_not_found') {
    return 'No account found with this email.';
  }

  // Auth — rate limiting
  if (
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    status === 429 ||
    message.includes('too many requests') ||
    message.includes('rate limit')
  ) {
    return 'Too many attempts. Please wait a moment and try again.';
  }

  // Auth — session
  if (code === 'PGRST301' || code === 'session_not_found') {
    return 'Your session has expired. Please sign in again.';
  }

  // Auth — weak password
  if (code === 'weak_password') {
    return 'Password is too weak. Use at least 8 characters with letters and numbers.';
  }

  // Database errors
  // Unique-constraint violation. Postgres only names the index, so without a
  // case per index the user gets "This record already exists" and no idea
  // which field to change.
  if (code === '23505') {
    if (message.includes('user_reports') || message.includes('report')) {
      return 'You already have an open report for this item.';
    }
    if (message.includes('phone')) {
      return 'This phone number is already linked to another account. Use a different number, or log in to that account instead.';
    }
    if (message.includes('username')) {
      return 'That username is already taken. Please choose another.';
    }
    if (message.includes('email')) {
      return 'This email is already registered. Try signing in instead.';
    }
    return 'This record already exists.';
  }
  if (code === '23502') {
    return 'A required field is missing.';
  }
  if (code === '42P01') {
    return 'Database error. Please contact support.';
  }

  // RLS rejection. Postgres phrases every one of these identically, so the
  // table name in the message is the only clue about what was actually
  // refused — without this branch the raw SQL text reaches the user.
  if (code === '42501' || message.includes('row-level security policy')) {
    if (message.includes('campaign_submissions')) {
      return 'This campaign is not accepting your video right now — the deadline may have passed, or your application is no longer shortlisted. Contact support if that looks wrong.';
    }
    return "You do not have permission to do that.";
  }

  // Network errors
  if (
    message.includes('Network request failed') ||
    message.includes('Failed to fetch') ||
    message.includes('network error')
  ) {
    return 'No internet connection. Please check your network and try again.';
  }

  return message || 'Something went wrong. Please try again.';
};
