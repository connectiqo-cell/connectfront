// Supabase Edge Function: apple-revoke
//
// Revokes a user's Sign in with Apple tokens when they delete their account.
// App Store Review Guideline 5.1.1(v) requires this: deleting your own rows is
// not enough, the Apple grant itself has to go. See Apple TN3194.
//
// The client sends a FRESH authorization code, obtained by re-running the Apple
// sheet at deletion time. Codes expire in about five minutes, so we exchange it
// for a refresh token here and revoke that in the same request. Nothing Apple
// issues is ever stored — which is why no token table exists for this.
//
// Required secrets (all distinct from the IAP ones used by
// verify-apple-purchase, which are a DIFFERENT Apple key — do not reuse):
//   SIWA_TEAM_ID      Apple Developer team id (Membership page)
//   SIWA_KEY_ID       key id of a "Sign in with Apple" .p8 key
//   SIWA_PRIVATE_KEY  contents of that .p8 file, BEGIN/END lines included
//   SIWA_CLIENT_ID    optional, defaults to the app's bundle id
//
// Deployed with verify_jwt = true: only a signed-in user can revoke, and only
// their own grant, because the code comes from their own device's Apple sheet.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const DEFAULT_CLIENT_ID = 'com.connectiqo.app';

function base64url(bytes: Uint8Array | string): string {
  const s = typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

/**
 * Apple's client_secret: a short-lived ES256 JWT signed with the .p8 key.
 * Same construction as verify-apple-purchase's getAppleJwt, different audience
 * and a different key — this one is the Sign in with Apple key.
 */
async function clientSecret(clientId: string): Promise<string> {
  const teamId     = Deno.env.get('SIWA_TEAM_ID');
  const keyId      = Deno.env.get('SIWA_KEY_ID');
  const privateKey = Deno.env.get('SIWA_PRIVATE_KEY');
  if (!teamId || !keyId || !privateKey) {
    throw new Error('Sign in with Apple revoke secrets are not configured');
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
  const payload = base64url(JSON.stringify({
    iss: teamId,
    iat: now,
    // Apple allows up to 6 months; minutes is all we need and leaks less.
    exp: now + 300,
    aud: 'https://appleid.apple.com',
    sub: clientId,
  }));
  const signingInput = `${header}.${payload}`;

  const pemBody = privateKey
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s/g, '');
  const keyBuffer = Uint8Array.from(atob(pemBody), c => c.charCodeAt(0));
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyBuffer,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );

  // Web Crypto emits raw IEEE P1363 (r||s), which is exactly what JWS ES256
  // wants — no DER unwrapping needed.
  const sigBuffer = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    cryptoKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64url(new Uint8Array(sigBuffer))}`;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  try {
    const { authorizationCode } = await req.json().catch(() => ({}));
    if (!authorizationCode || typeof authorizationCode !== 'string') {
      return json({ error: 'authorizationCode is required' }, 400);
    }

    const clientId = Deno.env.get('SIWA_CLIENT_ID') || DEFAULT_CLIENT_ID;
    const secret = await clientSecret(clientId);

    // 1. Exchange the one-time code for tokens. An authorization code cannot
    //    be revoked directly; only the tokens it produces can.
    const tokenRes = await fetch('https://appleid.apple.com/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        code: authorizationCode,
        grant_type: 'authorization_code',
      }),
    });
    const tokenBody = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok) {
      console.error('apple token exchange failed', tokenRes.status, tokenBody?.error);
      return json({ error: tokenBody?.error || 'token_exchange_failed' }, 502);
    }

    // Prefer the refresh token: revoking it invalidates the whole grant.
    const token = tokenBody.refresh_token || tokenBody.access_token;
    const tokenTypeHint = tokenBody.refresh_token ? 'refresh_token' : 'access_token';
    if (!token) return json({ error: 'apple_returned_no_token' }, 502);

    // 2. Revoke it.
    const revokeRes = await fetch('https://appleid.apple.com/auth/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        token,
        token_type_hint: tokenTypeHint,
      }),
    });
    if (!revokeRes.ok) {
      const text = await revokeRes.text().catch(() => '');
      console.error('apple revoke failed', revokeRes.status, text);
      return json({ error: 'revoke_failed', status: revokeRes.status }, 502);
    }

    // Apple returns 200 with an empty body on success.
    return json({ revoked: true });
  } catch (error) {
    console.error('apple-revoke error', error?.message || error);
    return json({ error: error?.message || 'unexpected_error' }, 500);
  }
});
