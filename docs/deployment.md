# Deploy VYNTRIX CHAT with Render and Vercel

Render runs the FastAPI service and PostgreSQL. Vercel serves the frontend and forwards `/api/*` to Render. The browser makes requests to one origin, so the Secure, HttpOnly session cookie works for sign-in, voice, and protected API calls.

Deploy both services from the same Git revision. The Render Blueprint uses paid compute for the API and database and provisions an empty database. Review the plan and region before creating resources. Existing workspaces require a separate database transfer if you want to retain their data. [Render plans](https://render.com/docs/compute-plans)

## 1. Deploy the backend on Render

1. On Render, choose **New → Blueprint** and select this repository and the branch you want to deploy. Keep the Blueprint path at `render.yaml`.
2. When prompted, enter fresh `GEMINI_API_KEY` and `SARVAM_API_KEY` values in Render. Set `VYNTRIX_ALLOWED_ORIGINS` to your intended Vercel site origin, for example `https://your-project.vercel.app`. If you do not know it yet, use `https://placeholder.invalid`, then update it after Vercel gives you the real URL.
3. Create the resources. Render supplies the database connection and generates `VYNTRIX_JWT_SECRET`. Before starting the API, it runs Alembic migrations against the private database. The service waits for `/api/v1/health` to respond before taking traffic. [Blueprint reference](https://render.com/docs/blueprint-spec) · [Pre-deploy commands](https://render.com/docs/deploys#pre-deploy-command)
4. Copy the API service's HTTPS origin, such as `https://your-api.onrender.com`. Visit `/api/v1/health` on that origin and check for `{"status":"ok","database":"postgresql"}`.

The Blueprint defaults to Singapore and PostgreSQL 16. If connecting a different PostgreSQL database, use a direct connection and a database role that can run migrations and enable `pg_trgm`. Production starts with demo login disabled. [Render PostgreSQL extensions](https://render.com/docs/postgresql-extensions)

## 2. Deploy the frontend on Vercel

1. Import the same Git repository into Vercel. Set **Root Directory** to `frontend` and select the same production branch as on Render.
2. Add `RENDER_API_ORIGIN` to **Production** environment variables. Use the HTTPS origin from Render without `/api` or any other path. Leave `VITE_API_BASE_URL` unset. Keep database credentials, JWT secrets, and provider keys in Render.
3. Deploy. The project config selects Vite, installs with `npm ci`, builds `dist`, forwards API requests to Render, and serves the app for direct browser routes such as `/login` and `/chat`. The frontend uses Node.js 24. [Vercel programmatic configuration](https://vercel.com/docs/project-configuration/vercel-ts) · [Vercel external rewrites](https://vercel.com/docs/routing/rewrites)
4. Set `VYNTRIX_ALLOWED_ORIGINS` in Render to the actual Vercel origin and redeploy Render if you changed it. For a custom frontend domain, add its exact HTTPS origin too. Use a comma-separated list with no paths or wildcards. Configure previews with a separate backend and its own allowed origins if you want preview sign-in.

## 3. Verify the deployed app

- Open `/api/v1/health` on the **Vercel** URL. It should return the same JSON as Render.
- Open `/register` on the Vercel URL, create a test business workspace, and refresh `/chat` after signing in. Confirm that the session survives the refresh and sign-out ends it.
- Verify that the cookie on the Vercel origin has `Secure`, `HttpOnly`, `SameSite=Lax`, and `Path=/api/v1`. A `403 origin_not_allowed` on sign-in or registration usually means the Vercel origin is missing from Render's allowlist.
- Send a short AI message. For voice, record a brief clip and use **Listen** on the reply to confirm the Sarvam key and proxy work.

Public business and customer signup is enabled. Customer accounts support sign-in, profile management, and private assistant conversations. The assistant uses the configured Gemini or Groq key, and voice uses Sarvam. Email verification, password recovery, customer ordering, and payments are outside this release.
