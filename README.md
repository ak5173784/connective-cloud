# Connective Cloud

One Cloud. Every Connection. Chat, calls, communities and an AI assistant.

## Run it
Needs Node 22.13 or newer. There are no packages to install and no build step.

    npm start          # http://localhost:3000

Sign up, then copy the email code from the terminal. To try chat and calls, open a second browser
(or a private window) and make a second account. Camera and microphone work only on localhost or HTTPS.

## Deploy on Render
1. Push this folder to a GitHub repository.
2. In Render choose New > Blueprint and pick the repository (`render.yaml` is included).
3. Enter the environment variables. **Email is required in production** (nobody can sign up without it).
4. Set `APP_URL` to the address Render gives you.

The database is a file, so it needs the persistent disk, which needs a paid instance.
Without a disk, all data is lost on every restart. Run one instance only.

## Integrations (`.env.example`)
| Feature | Variables | Without it |
|---|---|---|
| Email verification, password reset | BREVO_API_KEY, BREVO_SENDER (a verified sender, no domain needed) or RESEND_API_KEY, EMAIL_FROM | codes print in the terminal (development only) |
| Phone verification and sign-in | TWILIO_* | same |
| Google sign-in | GOOGLE_*, APP_URL | button explains the setup |
| AI assistant | OPENAI_API_KEY or ANTHROPIC_API_KEY | AI screen shows setup notice |
| Calls on strict networks | TURN_* | some calls will not connect |

SMS to some countries, including India, has extra sender-registration rules. Check with your provider.

## Layout
- `server/`: `index.js` (HTTP, WebSocket), `db.js` (schema and migrations), `core.js` (security, permissions),
  `auth.js`, `chat.js`, `servers.js`, `calls.js`, `ai.js`, `ws.js`
- `public/`: browser app (plain ES modules)

API routes are declared with `route('METHOD /path', ...)` in each server file.
WebSocket events: from the browser `typing`, `call:join|leave|reject|signal`; from the server
`msg`, `receipt`, `typing`, `presence`, `notify`, `refresh`, `server`, `toast`,
`call:ring|joined|signal|left|rejected|ended`.

## Differences from the original brief
- Stack: plain JavaScript and Node's built-in SQLite, not Next.js, TypeScript, Tailwind, Socket.IO,
  PostgreSQL or Prisma. Files are stored on disk, not S3.
- Encryption is **experimental and unaudited**: text in one-to-one chats only, one device per account,
  no forward secrecy. Do not market it as end-to-end encrypted until it has had a security review.
- Calls are peer-to-peer, up to 8 people. Larger groups need a media server.
- Push notifications when the app is closed: not built.
- GIF search and a sticker store: not built (GIF files can be sent; stickers are large emoji).
- Phone contact sync: only in browsers with the Contact Picker. SIM control is not possible from a browser.
- Rich text is bold, italic, code and links.
- Search history stays in the browser. Reports are saved to the database; there is no moderator screen.
- The privacy policy and terms in the app are placeholders.
- Removing or blocking someone does not end a call already in progress.
- Rate limits are held in memory and reset on restart.

## Test
    npm test

Runs two real browser users through sign-up, chat, a video call, servers and permissions.
Needs Playwright (global) and Google Chrome.
