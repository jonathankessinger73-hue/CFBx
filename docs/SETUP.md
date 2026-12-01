# Setting up CFBx: Supabase + CollegeFootballData

This guide assumes you've never used Supabase, Postgres or GitHub Actions
before. Budget about an hour. Each part ends with a check, so you know it
worked before moving on.

You'll set up four things:

1. **Supabase**: the database (teams, prices, accounts) and email sign-in.
2. **Your computer**: run the app locally against Supabase.
3. **CollegeFootballData (CFBD)**: real results, lines and ratings.
4. **GitHub Actions**: runs the jobs on a schedule, so your computer can be off.

A **secret** below means a value that must never be shared, posted or
committed to git. Secrets go only in your `.env` file (which git ignores) and
in GitHub's secret settings.

---

## Part 0: Prerequisites

1. **Node.js 22 or newer.** Check with `node --version` in a terminal. If it's
   missing or older than v22.9, install the LTS version from https://nodejs.org.
2. **Git.** Check with `git --version`. Install from https://git-scm.com if missing.
3. **The code.** All the work so far is on the branch
   `claude/session-start-78jjym`, not on `main` yet:

   ```
   git clone https://github.com/jonathankessinger73-hue/CFBx.git
   cd CFBx
   git checkout claude/session-start-78jjym
   npm install
   ```

   ✅ `npm install` ends with "found 0 vulnerabilities" (or similar) and no errors.

---

## Part 1: Supabase

### 1.1 Create the project

1. Sign up at https://supabase.com (GitHub login is easiest).
2. Click **New project**.
   - **Name:** `cfbx`
   - **Database password:** click **Generate a password**, then **copy it
     somewhere safe** (a password manager). This is a secret. You'll need it in
     step 1.3, and Supabase won't show it again (you can reset it later).
     Tip: a password made of only letters and numbers avoids a URL-encoding
     headache in step 1.3.
   - **Region:** the one closest to you (or to where you'll host the app later).
3. Click **Create new project** and wait a minute or two while it sets up.

### 1.2 Get the project URL and the public key

1. In the left sidebar, open **Project Settings** (gear icon) → **Data API**.
   Copy the **Project URL** (looks like `https://abcdefghijkl.supabase.co`).
2. Open **Project Settings** → **API Keys**. Copy the **publishable** key
   (starts with `sb_publishable_`). If your project only shows **Legacy API
   keys**, copy the one labelled **anon** / **public** instead. Either works.

   ⚠️ Do **not** use the **secret** / **service_role** key anywhere in this
   app. It bypasses all security. The app doesn't need it.

### 1.3 Get the database connection string

1. Click the **Connect** button at the top of the project dashboard.
2. Pick the **Connection String** tab, and under the connection method choose
   **Session pooler**. It looks like:

   ```
   postgresql://postgres.abcdefghijkl:[YOUR-PASSWORD]@aws-0-us-east-1.pooler.supabase.com:5432/postgres
   ```

   Use the **Session pooler**, not "Direct connection". The direct address is
   IPv6-only, and GitHub Actions (and many home networks) can't reach it.
3. Replace `[YOUR-PASSWORD]`, including the brackets, with the password from 1.1.
   If your password contains any of `@ : / ? # % &`, either reset it to one
   with only letters and numbers (**Project Settings → Database → Reset database
   password**) or URL-encode those characters (for example `@` → `%40`).

This whole string is a **secret**; it contains your password.

### 1.4 Download the SSL certificate

This makes the connection to the database encrypted and verified.

1. **Project Settings → Database → SSL Configuration → Download certificate.**
2. Save the file into your `CFBx` folder as `supabase-ca.crt`. (`*.crt` files
   are git-ignored, so it won't be committed.)

### 1.5 Set up email sign-in

1. **Authentication → URL Configuration**
   - **Site URL:** `http://localhost:3000`
   - **Redirect URLs:** add `http://localhost:3000/**`

   Sign-in links send people back to these addresses. When you deploy the app
   later, add its real address here too.
2. **Authentication → Sign In / Providers**: make sure **Email** is enabled
   (it is by default).
3. **About emails:** Supabase's built-in email sender is for testing only. It
   only delivers to email addresses of members of your Supabase organization
   (so, **your own address**), and only a few per hour. That's fine for now.
   Before letting other people sign in, set up your own email provider under
   **Authentication → Emails → SMTP Settings** (Resend, Postmark and SendGrid
   all have free tiers).

---

## Part 2: Run it on your computer

### 2.1 Create your `.env` file

In the `CFBx` folder:

```
cp .env.example .env        # on Windows: copy .env.example .env
```

Open `.env` in a text editor and fill in:

```
CFBD_API_KEY=                       # leave blank until Part 3
SUPABASE_URL=https://abcdefghijkl.supabase.co          # from 1.2
SUPABASE_ANON_KEY=sb_publishable_...                   # from 1.2
DATABASE_URL=postgresql://postgres.abcdefghijkl:...    # from 1.3, password filled in
DATABASE_CA_CERT_FILE=./supabase-ca.crt                # from 1.4
PORT=3000
```

Leave the other lines as they are. Don't add `?sslmode=...` to `DATABASE_URL`.
The certificate file handles encryption.

### 2.2 Create the tables

```
npm run migrate
```

✅ You should see four lines: `applied 001_schema.sql` through
`applied 004_strength_and_prestige.sql`. Running it again prints nothing,
because each migration only applies once.

### 2.3 Load the teams and the season so far

```
npm run seed
```

✅ `seeded 138 teams, 761 schedule rows, 314 price events`.
Check it in Supabase: **Table Editor → teams** shows 138 rows.

The seed only runs on an empty database. If you run it again it refuses on
purpose, so it can't reset a live market.

### 2.4 Start the app and sign in

```
npm run dev
```

1. Open http://localhost:3000. The market shows all 138 programs.
2. Click **Sign in** and enter the **same email you used for Supabase** (see 1.5.3).
3. Open the email, click the link, and you're back in the app, signed in with
   $10,000 in cash.
4. Buy a few shares of something. Then check **Table Editor → transactions** in
   Supabase: your trade is there.

Stop the app with `Ctrl+C`.

---

## Part 3: CollegeFootballData

### 3.1 Add your API key

If you don't have a key yet, request one at https://collegefootballdata.com/key.
It arrives by email. The key is a **secret**. Put it in `.env`:

```
CFBD_API_KEY=your-key-here
```

About usage limits: CFBD plans have a monthly API call limit (check yours on
your CFBD account page). With the schedules in Part 4, CFBx uses roughly 110
calls a month. A prestige rebuild uses about 25 more, and repeat runs are
cached on disk.

### 3.2 Try each job in dry-run mode first

Dry runs fetch real data and print what *would* happen, but change nothing.

**Daily results + lines:**

```
npm run job:daily -- --dry-run
```

✅ Look for lines like `line posted: week 5 ...` and `final: week 4 ...`, then a
summary: `[dry run] season 2026: N lines posted, N games applied, N unmatched`.
"Unmatched" should be 0 or close to it. If you see real FBS games listed as
unmatched, send me the list: it usually means a team name needs an alias in
`src/cfbd/teamNames.js`.

**Weekly strength (SP+):**

```
npm run job:strength -- --dry-run
```

✅ A list of the biggest strength changes, then
`[dry run] season 2026 week N: 138 rated, N strengths changed`. If it says
"not enough SP+ ratings yet", CFBD hasn't published this season's SP+ yet.
That's safe; the job just waits.

**Prestige rebuild (report only):**

```
npm run job:prestige -- --season 2026
```

This rebuilds *this* season's opening prices from 2014–2025, just to compare
with the prices you're using now. It never applies anything without
`--apply`, and applying for 2026 would be refused anyway because the season has
started. Open `reports/prestige-2026.json` and look at:
- the price and `change_vs_current_ipo` for each team: do the rankings look
  sensible?
- `report.championships`: are the conference title games right (including
  hosted ones marked `on campus`)?
- `unmatchedFbsSchools`: schools that aren't in the market. Fine for programs
  that left FBS, but tell me about any that should match.

### 3.3 Run them for real

When the dry runs look right:

```
npm run job:daily
npm run job:strength
```

✅ `npm run dev` again: team pages show any new results in the game log, and
upcoming games show REAL LINE tags where lines were posted.

---

## Part 4: GitHub Actions (automatic schedule)

### 4.1 Merge the code into `main`

GitHub only runs scheduled workflows from the repository's **default branch**
(`main`). Until the work is merged, the schedules won't run and the workflows
won't show a **Run workflow** button. Open a pull request from
`claude/session-start-78jjym` into `main` and merge it. I can open the pull
request for you if you'd like.

### 4.2 Add the secrets

1. On GitHub, open the repo → **Settings → Environments → New environment**.
   Name it exactly `staging`.
2. Under **Environment secrets**, click **Add environment secret** three times:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the full connection string from 1.3 |
   | `DATABASE_CA_CERT` | open `supabase-ca.crt` in a text editor and paste **all** of it, including the `-----BEGIN CERTIFICATE-----` and `-----END CERTIFICATE-----` lines |
   | `CFBD_API_KEY` | your CFBD key |

The workflows use the `staging` environment by default. Later, if you create a
second Supabase project for production, make a `production` environment with
its secrets. Then, under **Settings → Secrets and variables → Actions →
Variables**, add a repository variable `CFBX_JOB_ENVIRONMENT` = `production`.

### 4.3 Run each workflow once by hand

**Actions** tab → pick a workflow → **Run workflow**:

1. **CFBD sync** with **dry run** checked. ✅ Green check; open the run and read
   the log, which matches what you saw locally.
2. **Weekly strength refresh** with **dry run** checked.
3. Run both again with dry run unchecked.

After that they run by themselves:

| Workflow | Schedule |
|---|---|
| CFBD sync | runs on the Render server instead (Part 5), on game days and every morning; this workflow is the manual "run now" button |
| Weekly strength refresh | Tuesdays, August–January |
| Prestige rebuild | never automatically; run it by hand before each new season |

A red ✗ on a run means something failed; GitHub emails you. Open the run to see
the error.

---

## Part 5: Put it online (Render)

1. Sign in at **render.com** with GitHub. Click **+ New → Web Service** and connect the CFBx repo.
2. Set these fields: **Branch** `main`, **Runtime** Node, **Build Command** `npm ci`,
   **Start Command** `npm start`, **Instance Type** Free.
3. Add these **Environment Variables**. Paste each value with no quotes, spaces or
   `# comments`:

   | Name | Value |
   |---|---|
   | `NODE_VERSION` | `24` |
   | `DATABASE_URL` | same as your `.env` |
   | `DATABASE_CA_CERT` | the whole text of `supabase-ca.crt`, including the BEGIN and END lines |
   | `SUPABASE_URL` | same as your `.env` |
   | `SUPABASE_ANON_KEY` | same as your `.env` |
   | `AUTH_EMAIL_FROM` | the sender address from Part 6, e.g. `noreply@mail.cfbxchange.com` |
   | `AUTH_PROVIDERS` | `google`, once Part 7 is done |
   | `GOOGLE_CLIENT_ID` | the Google **Client ID** from Part 7 (public, not the secret) |
   | `CANONICAL_HOST` | your own domain, e.g. `cfbxchange.com`, once Part 6b is done |
   | `CFBD_API_KEY` | your CollegeFootballData key. With it, the server runs the CFBD sync on its own schedule and moves live prices |
   | `AUTO_SYNC` | optional; `false` turns off the server's scheduled CFBD sync |
   | `LIVE_GAMES` | `true` to move prices during games (needs an always-on plan, not Free) |
   | `LIVE_POLL_SECONDS` | optional, default `180`; raise it if you get near your CFBD monthly call limit |

4. In Supabase, go to **Authentication → URL Configuration**. Set **Site URL** to the
   Render address and add `https://<your-app>.onrender.com/**` to **Redirect URLs**.
   Keep the localhost entry.

To check the sync, open `https://<your-site>/status`. It shows when results last
updated and whether that run was clean.

Free Render services sleep after 15 minutes with no visitors. The first visit after
that takes 30–60 seconds. Every merge to `main` redeploys automatically.

## Part 6: Sign-in emails that reach the inbox (Resend)

Supabase's built-in sender only emails your own address, a couple of times an
hour. To let anyone sign in, send through Resend from a domain you own.

1. **Domain:** buy one, for example on Cloudflare. In Resend, go to **Domains → Add
   Domain** and add a `mail.` subdomain, like `mail.cfbxchange.com`. Then add every
   DNS record Resend lists. In Cloudflare, set CNAME records to **DNS only** (grey
   cloud). Wait for **Verified**.
2. **DMARC:** in Cloudflare, add a **TXT** record with Name `_dmarc` and Content
   `v=DMARC1; p=none;`. Outlook and Yahoo trust new domains much more with one.
3. **Tracking off:** under Resend → Domains → your domain, turn off click and open
   tracking. Tracked links look suspicious in sign-in emails.
4. **API key:** go to Resend → **API Keys → Create**, with **Sending access** for
   that domain.
5. **Supabase SMTP:** go to **Authentication → Emails → SMTP Settings** and enable
   custom SMTP:
   - host `smtp.resend.com`, port `465`, username `resend`
   - password: the API key
   - sender `noreply@mail.<your-domain>`, sender name `CFBx`

   Then go to **Authentication → Rate Limits** and raise emails per hour to `100`.
6. **Templates:** paste [`docs/email/sign-in.html`](email/sign-in.html) into both
   the **Magic Link** and **Confirm signup** templates, with the subject
   `Your CFBx sign-in code: {{ .Token }}`. The template includes a 6-digit code, and
   the sign-in page has a box to type it. That helps when the link opens in the
   wrong browser, or when an email scanner (common with Outlook) has already
   "clicked" the one-time link.
7. **On Render,** set `AUTH_EMAIL_FROM` to the sender address. The "check your email"
   screen then tells people exactly which sender to look for in spam.

New domains land in spam at first. It improves as people mark the emails **Not
spam** over the first couple of weeks. For Outlook, you can also ask Microsoft to
review the domain at https://olcsupport.office.com.

## Part 6b: Use your own domain (needed for Google sign-in)

Google's consent screen requires a home page, privacy policy and terms on a domain you
own. The app serves `/privacy` and `/terms`. `onrender.com` isn't accepted, so move the
site to your domain first:

1. In Render, go to **Settings → Custom Domains → Add Custom Domain** and add
   `cfbxchange.com`. Render shows the DNS record to create.
2. In Cloudflare, go to **DNS → Records → Add record**: type **CNAME**, name `@`,
   target your `….onrender.com` address, **DNS only** (grey cloud). Then click
   **Verify** in Render and wait for the certificate.
   Add `www.cfbxchange.com` the same way, with a second CNAME named `www`.
3. In Supabase, go to **Authentication → URL Configuration**. Change **Site URL** to
   `https://cfbxchange.com` and add `https://cfbxchange.com/**` to Redirect URLs.
   Keep the onrender.com entry, so email links sent before the switch still work.
4. On Render, set `CANONICAL_HOST` = `cfbxchange.com`. Visits to `www.` or the
   onrender.com address then move to the main domain. Sign-ins are saved per
   address, so this keeps people from looking signed out on one of them.
5. In Google Cloud (if you did Part 7), add `https://cfbxchange.com` to the client's
   **Authorized JavaScript origins**.
6. The pages list `contact@cfbxchange.com`. To receive those emails, go to Cloudflare
   → **Email → Email Routing** and forward `contact@` to your own inbox. Email Routing
   uses the main domain, so it doesn't clash with Resend's `mail.` subdomain.

## Part 7: Sign in with Google

People who sign in with Google skip email entirely.

1. Go to **console.cloud.google.com**. Create a project named `CFBx`.
2. Open **Google Auth Platform** (shown as "OAuth consent screen" in older menus).
   - **Branding:** app name `CFBx`, support email: yours. Home page
     `https://cfbxchange.com`, privacy `https://cfbxchange.com/privacy`, terms
     `https://cfbxchange.com/terms`, authorized domain `cfbxchange.com`. Don't upload
     a logo, because a logo means Google has to review the app.
   - **Audience:** choose **External**, then click **Publish app**, so it's "In
     production". Otherwise only test users you list can sign in.
   - **Data access:** leave it alone. The default email/profile access is all
     that's needed.
3. Go to **Clients → Create client**. Pick **Web application**, name it `CFBx`.
   - **Authorized JavaScript origins:** `https://cfbxchange.com`
   - **Authorized redirect URIs:** the **Callback URL** shown in Supabase under
     **Authentication → Sign In / Providers → Google**. It looks like
     `https://<project-ref>.supabase.co/auth/v1/callback`.

   Click **Create**, then copy the **Client ID** and **Client secret**.
4. In Supabase, go to **Authentication → Sign In / Providers → Google**. Turn it on,
   paste the Client ID and Client secret, and click **Save**.
5. On Render, add the environment variable `AUTH_PROVIDERS` = `google` and save.
   The **Continue with Google** button appears after the redeploy. For local use, add
   the same line to `.env` and add `http://localhost:3000` as another JavaScript origin.

6. On Render, also add `GOOGLE_CLIENT_ID` = the same **Client ID** (it's public; the
   secret stays only in Supabase). The site then shows Google's own button, and
   Google's screen says "to continue to cfbxchange.com" instead of your
   `….supabase.co` address. Without it, the button still works through Supabase.
   This needs `https://cfbxchange.com` in the client's JavaScript origins (Part 6b).

Someone who used an email link before and then picks Google with the same address
gets the same account.

---

## Updating the database after new code

When a change adds files to `db/migrations/`, apply them by either:
- running `npm run migrate` on your computer, or
- on GitHub, clicking **Actions → Migrate database → Run workflow** (no setup needed;
  it uses the same secrets as the daily job).

It's safe to run either one any time, because migrations that already ran are skipped.

## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `password authentication failed` | Wrong password in `DATABASE_URL`, or it contains special characters that need URL-encoding (1.3). |
| `ENOTFOUND` / `ENETUNREACH` / timeout connecting | You used the Direct connection string. Use the **Session pooler** one (1.3). |
| `self-signed certificate in certificate chain` | `DATABASE_CA_CERT_FILE` is missing or points at the wrong file, or `DATABASE_URL` has `?sslmode=require` on the end (remove it). |
| `migrate` fails on `001_schema.sql` with a permission error on `auth.users` | Open Supabase **SQL Editor**, paste each file from `db/migrations/` in order, and click **Run**. Tell me which statement failed. |
| Sign-in says `Invalid path specified in request URL` | `SUPABASE_URL` has extra text after `.supabase.co` (e.g. `/rest/v1/`). Current code strips it automatically; on older code, edit `.env` so it's just `https://<ref>.supabase.co`, then restart the app. |
| Sign-in email never arrives | The built-in email sender only delivers to your Supabase organization's members and is heavily rate-limited (1.5.3). Check spam, wait a few minutes, or set up custom SMTP. |
| Clicking the email link opens a "can't reach" page | The Site URL / Redirect URLs in 1.5.1 don't match where the app is running. |
| `CFBD /games failed: 401` | `CFBD_API_KEY` is wrong or missing. |
| `CFBD ... 429` | You've hit your CFBD plan's call limit for the month. |
| Scheduled workflows never run | The code isn't merged into `main` yet (4.1). |
| Supabase says the project is paused | Free projects pause after a period of inactivity. Click **Restore project** in the dashboard. |
