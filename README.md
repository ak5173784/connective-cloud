# Welcome to your Lovable project

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Open your project in the [Lovable editor](https://lovable.dev) and keep building.

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: connect the project to GitHub and every change made in Lovable is committed straight to your repository.
- **Full ownership**: this code is yours. Push to your repository and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS

## Deploy to Render

Deploy as a **Web Service** with the **Node** runtime, not a Static Site. Keep the Root Directory blank so commands run from the repository root. The included `render.yaml` captures these settings:

| Setting | Value |
| --- | --- |
| Build Command | `bun install --frozen-lockfile && NITRO_PRESET=node-server bun run build` |
| Start Command | `node .output/server/index.mjs` |
| Publish Directory | Not applicable to a Web Service |
| Health Check Path | `/` |

`NITRO_PRESET=node-server` is required: this application uses server-side rendering and server functions. The build writes the Node server to `.output/server/index.mjs` and browser assets to `.output/public`.

Set these environment variables in Render before deploying; `.env.example` lists the same names without values:

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for the browser.
- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for authenticated server functions.
- `LOVABLE_API_KEY` for the existing AI assistant.

Do not commit the real `.env` file or place secret values in `VITE_*` variables. After the first deployment, add the Render site URL and its `/auth/callback` URL to the existing sign-in redirect settings.
