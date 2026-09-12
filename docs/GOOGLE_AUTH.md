# Google sign-in setup

"Continue with Google" appears on `/login` and `/signup`. Until the two variables below are set,
the button is visible but clicking it returns the user to the login page with a clear "not set up
on this server yet" message — nothing is faked.

The implementation is OpenID Connect authorization-code flow with PKCE, a signed single-use
`state` bound to the browser by an HttpOnly cookie, and the profile fetched from Google's userinfo
endpoint over TLS. Code lives in `src/lib/auth/google.ts`, `src/app/api/auth/google/`, and
`auth.service.loginWithGoogle`.

## 1. Where to obtain the credentials

1. Open [Google Cloud Console](https://console.cloud.google.com/) and pick or create a project
   (a free project is fine; no billing needed for sign-in).
2. **APIs & Services → OAuth consent screen**
   - User type: **External**.
   - App name: `RevenueRecover AI` (or your brand), support email, developer contact email.
   - App domain / privacy policy / terms links: use your `APP_URL` + `/privacy` and `/terms`.
   - Scopes: add `openid`, `email`, `profile` (these are non-sensitive; no verification review is
     required for them).
   - Publishing status: **In production** once you're done testing. While it is "Testing", only
     listed test users can sign in.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**
   - Application type: **Web application**.
   - Authorised JavaScript origins: your `APP_URL` (e.g. `https://app.yourdomain.com`). For local
     testing also add `http://localhost:3000`.
   - Authorised redirect URIs — must match **exactly**, including scheme and no trailing slash:
     - `https://app.yourdomain.com/api/auth/google/callback`
     - `http://localhost:3000/api/auth/google/callback` (local testing)
4. Copy the **Client ID** (looks like `1234567890-abc123.apps.googleusercontent.com`) and the
   **Client secret** (`GOCSPX-…`).

## 2. Where the values go

| Variable | Value |
|---|---|
| `GOOGLE_CLIENT_ID` | the Client ID |
| `GOOGLE_CLIENT_SECRET` | the Client secret |

Put them in your hosting provider's environment settings (Vercel → Project → Settings →
Environment Variables; Docker → the `web` service environment). Locally, add them to `.env`.
Restart the app after changing them — configuration is read once at boot.

## 3. Configure securely

- The client secret is a server secret. Never put it in `NEXT_PUBLIC_*`, client code, or the repo.
  `npm run secrets:scan` flags `GOCSPX-` strings if one slips into the tree.
- Keep the redirect-URI list minimal. Remove the `localhost` entry from the production OAuth client
  once you are done testing, or use a separate OAuth client for development.
- Rotate the secret from the Credentials page if it ever leaks; update the variable and redeploy.
- `APP_URL` must be the real public origin: the callback URL is derived from it, and a mismatch is
  the number-one cause of `redirect_uri_mismatch` errors from Google.

## 4. How accounts are matched

- The Google account's stable subject id (`sub`) is stored in `oauth_accounts`; the email is not
  the identity, so a user who renames their Google address keeps their RevenueRecover account.
- First Google sign-in with an email that already has a **password** account links the two, but
  only if Google reports the email as verified. Unverified Google emails are refused.
- Accounts created via Google have no password. They can add one under **Settings → Security →
  Set a password** (no current password required), after which email + password also works.
  Turning off two-factor requires a password, so a Google-only user sets one first.
- Two-factor authentication still applies: an MFA-enabled user is sent to the code prompt after
  Google confirms their identity.
- Google sign-in is rate limited per IP with the same rule as password sign-in.

## 5. How to test it

1. Set both variables locally, restart `npm run dev`, open `http://localhost:3000/login`.
2. Click **Continue with Google**, pick an account, approve. You should land on `/app` (or
   `/app/create-business` for a brand-new user) with no "verify your email" step.
3. Open **Settings → Security**: the card reads "Google sign-in is connected (…)". Set a password
   and confirm email + password sign-in works too.
4. Negative checks: open `/api/auth/google/callback?code=x&state=y` directly → you are returned to
   `/login?error=google_state`. Remove the env variables and restart → the button returns
   `/login?error=google_unavailable`.
5. Automated coverage: `npx vitest run src/tests/security/google-auth.test.ts`.

## Common errors

| Google shows | Cause | Fix |
|---|---|---|
| `redirect_uri_mismatch` | Redirect URI in the console differs from `<APP_URL>/api/auth/google/callback` | Add the exact URI; check scheme and trailing slash |
| `access_denied` / "app not verified" | Consent screen still in Testing and this user is not a test user | Add test users or publish the consent screen |
| Returned to `/login?error=google_state` | Cookie expired (10 min) or blocked, or the link was reused | Try again; make sure cookies aren't blocked for the app domain |
| `/login?error=google_refused` | Google email unverified, or account locked | Verify the Google email or wait out the lockout |
