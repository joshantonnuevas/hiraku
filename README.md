# ひらく Hiraku — learn Hiragana & Katakana

A flashcard website for learning every Hiragana and Katakana character, with reading challenges, daily streaks and a GitHub-style activity heatmap.

**Stack:** plain HTML/CSS/JavaScript (no framework, no build step) · **Supabase** for accounts, database and profile photos · **Vercel** for hosting.

## Features

- **Log in / register** with email and password (Supabase Auth). Pick a username and display name.
- **Flashcards**: choose Hiragana, Katakana or both; optionally add dakuten (が), handakuten (ぱ) and combination sounds (きゃ); optional 3/5/10 second timer per card; 10/20/50/all cards; type the romaji or flip and self-check. Missed cards can be re-drilled straight away.
- **Reading challenges** on the home screen: Hiragana words, Katakana words, a 60-second Time Attack and a Daily Set that changes every day. Read the word, type it in romaji. Hints reveal one syllable at a time.
- Lenient answer checking: accepts Hepburn and Kunrei spellings (shi/si, tsu/tu, fu/hu…), macrons (kōhī), dashes (ko-hi-) and ou/oo.
- **Profile**: photo upload, display name, bio, daily goal, change password, light/dark theme, reset progress, delete account. Shows current and longest streak, a year-long activity heatmap, a mastery chart for every kana, achievements, personal bests, level/XP and recent sessions.
- Trouble spots: kana you keep missing appear on the home screen with a one-click drill.

## 1. Set up Supabase (about 5 minutes)

1. Create a free project at [supabase.com](https://supabase.com/dashboard).
2. Open **SQL Editor → New query**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**. This creates the tables, security rules, the `avatars` storage bucket and the functions the app uses.
3. Open **Project Settings → API** and copy the **Project URL** and the **anon / public** key.
4. Optional, for quicker testing: **Authentication → Sign In / Providers → Email** and turn off **Confirm email**. If you leave it on, new users get a confirmation email before they can log in.
5. After you deploy, add your Vercel URL under **Authentication → URL Configuration → Site URL** so confirmation links point to your site.

## 2. Deploy on Vercel

1. In Vercel, click **Add New → Project** and import this GitHub repository.
2. Framework preset: **Other**. The build and output settings come from `vercel.json`.
3. Under **Environment Variables** add:
   - `SUPABASE_URL` = your Project URL
   - `SUPABASE_ANON_KEY` = your anon / public key
4. Click **Deploy**. Every push to `main` redeploys automatically.

(If you connect Supabase through Vercel's Supabase integration instead, its `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` variables work too.)

## Run locally

Requires Node.js 18 or newer. There are no dependencies to install.

```bash
cp .env.example .env      # then paste your Supabase URL and anon key
npm run dev               # http://localhost:3000
```

Without a `.env`, the app runs in **demo mode**: everything works, but accounts and progress are stored only in your browser. Handy for trying it out before Supabase is set up.

## How it fits together

```
public/            the whole website (served as static files)
  index.html
  app.js           screens: auth, home, flashcards, challenges, profile
  backend.js       Supabase data layer (+ browser-only demo fallback)
  kana.js          kana tables, romaji conversion, answer checking
  words.js         word lists for the challenges
  styles.css
supabase/schema.sql  tables, row-level security, RPC functions, storage bucket
scripts/build-config.js  writes public/config.js from env vars (Vercel build step)
scripts/dev.js           local dev server
```

## Security

What the app does:

- **Row-level security** on every table: people can only read their own profile, activity and sessions. Nobody can read other users' data.
- **No direct writes to progress.** Users can only edit their name, bio, daily goal and photo. XP, streaks, stats and personal bests change only through the `record_progress` database function. That function rejects impossible sessions: faster than 0.25 s per card, longer than the time since the last save, unknown challenges, over 12 sessions a minute or 6,000 reviews a day. It only tracks real kana and kanji keys.
- **Profile photos:** the photo link must point at the user's own folder in the `avatars` bucket. Uploads are limited to JPEG/PNG/WebP up to 1 MB, and users can only write to their own folder.
- **No script injection:** every name, bio, label and photo link is escaped before it is shown. A strict Content-Security-Policy, locked to your Supabase URL, blocks any script that isn't ours.
- **Headers:** HSTS, `X-Frame-Options: DENY` (no embedding in other sites), `nosniff`, a strict Referrer-Policy, Permissions-Policy and COOP.
- **Passwords:** minimum 8 characters. Reset progress and delete account both ask for the password again.
- **Secrets:** only the public anon key is used. The build stops if a `service_role` / secret key is put in `SUPABASE_ANON_KEY`. `.env` and `public/config.js` are git-ignored.

**Updating an existing project:** run [`supabase/migrations/2026-11-30-security.sql`](supabase/migrations/2026-11-30-security.sql) once in the SQL Editor. New projects get it automatically from `schema.sql`.

**Supabase dashboard settings to check:**

1. **Authentication → Sign In / Providers → Email:** set *Minimum password length* to 8. Turn on *Prevent use of leaked passwords* if your plan has it.
2. **Authentication → URL Configuration:** set *Site URL* to your Vercel URL. Keep *Redirect URLs* limited to that URL.
3. **Authentication → Rate Limits:** the defaults are fine. Lower the sign-up and sign-in limits if you see abuse.
4. **Authentication → Attack Protection (optional):** CAPTCHA (Cloudflare Turnstile) stops bot sign-ups. Email confirmation is off, so CAPTCHA is the best defence against bots. Don't switch it on until the app has been updated to send the CAPTCHA token. If you switch it on first, sign-ups and logins will fail.
