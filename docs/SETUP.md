# Setup, one stage at a time

Each stage says what you do, and where. Finish one stage, then move to the next.

## Stage 1: Create the Supabase project (the database and sign-in)

1. Open https://supabase.com in your browser and sign in (or create a free account).
2. Click **New project**.
3. Fill in: **Name** `mission-me`. **Database password**: click **Generate a password**, then copy it into a password manager. **Region**: choose the one nearest to you (for example Mumbai).
4. Click **Create new project** and wait about two minutes.
5. When the project page opens, click the **gear icon (Project Settings)** in the left menu, then **API** (under Configuration).
6. Copy these two values into a notepad for Stage 5:
   - **Project URL** (looks like `https://abcd1234.supabase.co`)
   - **anon public** key (a long string, under "Project API keys")
7. Copy the **service_role** key too. Treat it like a password. It is for the server only. Never put it in the code and never share it.

Tell me when Stage 1 is done.

## Stage 2: Create the database tables (run the migrations)

Run the two migration files in order. Each one is run once.

1. In Supabase, click **SQL Editor** in the left menu, then **New query**.
2. Open `supabase/migrations/0001_phase1_foundation.sql` from this project in a text editor. Select all, copy.
3. Paste it into the SQL editor and click **Run** (bottom right).
4. You should see "Success. No rows returned." If you see an error, copy the red message and send it to me. Do not run it twice.
5. Repeat steps 1 to 4 with `supabase/migrations/0002_signed_in_table_access.sql`. It lets signed-in users use the tables. Row Level Security still keeps each person's rows private.

Tell me when Stage 2 is done.

## Stage 3: Sign-in settings

1. In Supabase, click **Authentication** → **URL Configuration**.
2. **Site URL**: for now type `http://localhost:3000`. We change it to your Vercel address in Stage 6.
3. **Redirect URLs**: click **Add URL** and add `http://localhost:3000/auth/callback`. Save.
4. Click **Authentication** → **Sign In / Providers** → **Email**. Keep Email enabled.
5. Decide on email confirmation. The simplest for a personal app: turn **Confirm email** OFF (you then sign in right after creating the account). If you keep it ON, you must click the link in the confirmation email before signing in.
6. Click **Save**.

Tell me when Stage 3 is done.

## Stage 4: Choose who may sign up, and create test accounts

The app only lets emails in the `ALLOWED_EMAILS` list sign up or sign in. That list lives in your environment settings (Stage 5), not in Supabase.

1. Decide your own email address (the one you will use every day).
2. For the automated tests you need a second, separate email address that is also allowed. Use a `+` address of your own (for example `you+test@gmail.com`), which most email providers deliver to your inbox.
3. Keep both addresses and their passwords handy for Stage 5.

Tell me when Stage 4 is done.

## Stage 5: Environment variables on your laptop

1. In the project folder `c:\Users\Lenovo\Mission-Me`, copy the file `.env.example` and name the copy `.env.local`.
2. Open `.env.local` in a text editor and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL` = the Project URL from Stage 1
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = the publishable key (starts with `sb_publishable_`)
   - `SUPABASE_SERVICE_ROLE_KEY` = the service_role key
   - `ALLOWED_EMAILS` = your email, and the test email, separated by commas
   - `E2E_USER_EMAIL`, `E2E_USER_PASSWORD`, `E2E_OTHER_EMAIL`, `E2E_OTHER_PASSWORD` for the tests
3. Save the file. It is ignored by git, so it will not be published.
4. In a terminal in the project folder, run `npm run dev`, then open http://localhost:3000.

Tell me when Stage 5 is done and the app opens.

## Stage 6: Put the app online (Vercel)

1. Make sure the code is on GitHub (see Stage 7 first if there is no repository).
2. Open https://vercel.com, sign in with GitHub, click **Add New… → Project**, and pick the Mission-Me repository.
3. Under **Environment Variables**, add the same names and values as in `.env.local` (except the `E2E_` ones). Mark `SUPABASE_SERVICE_ROLE_KEY` as **Sensitive**.
4. Click **Deploy**. When it finishes, copy the address Vercel gives you.
5. Back in Supabase: **Authentication → URL Configuration**. Set **Site URL** to the Vercel address, and add `https://YOUR-ADDRESS.vercel.app/auth/callback` to **Redirect URLs**. Save.

Tell me when Stage 6 is done.

## Stage 7: Create the GitHub repository and push the branch

There is already an `origin` remote in this project: `https://github.com/HimanshuGangwar-Git/Mission-Me.git`.

1. Open that address in your browser. If it says "Not Found", create the repository: click **+ → New repository**, name it `Mission-Me`, keep it **Private**, and do not add a README.
2. In a terminal in the project folder, run `git push -u origin feature/mission-me-phase-1`.
3. GitHub may ask you to sign in. Use the browser sign-in that opens, or a personal access token.
4. Do not merge into `main`. Open a pull request only when you decide to.

Tell me when Stage 7 is done.

## Stage 8: Use it on your laptop and install it on your phone

**Laptop:** open the Vercel address in Chrome or Edge. Click the install icon in the address bar, then **Install**.

**Phone (Android, Chrome):** open the Vercel address, tap the menu (⋮), then **Install app** or **Add to Home screen**.

**Phone (iPhone, Safari):** open the Vercel address, tap the **Share** button, then **Add to Home Screen**.

The app needs the internet to sign in. Once signed in, Today and Quick Add work offline.
