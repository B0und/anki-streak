# Google sign-in on Linux

The desktop uses the same Google web client and Friends API as Android.
In [Google Cloud](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid),
add both `http://localhost` and `http://localhost:43829` to **Authorized
JavaScript origins** for that web client. The app needs no Google client
secret or additional public callback route.

Choose **Sign in with Google** in Friends or Agent mode. The app opens a
one-use localhost page in the default browser. Choose your account, then
return to Anki Streak. The listener binds to IPv4 loopback only and closes
after sign-in or five minutes. Leave port 43829 free during sign-in.

Google Identity Services includes the server challenge in its ID token.
The [transport](transport.ts) exchanges it with the existing
[Friends API](../docs/turso-oauth.md) and saves the session through
Bun's Secret Service integration. Provide an unlocked Secret Service wallet
such as KWallet or GNOME Keyring. Signing out clears the stored session.
