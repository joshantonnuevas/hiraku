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

Security notes: every table has row-level security so users can only read their own data. Users can edit only their name, bio, daily goal and photo directly; XP, streaks and stats change only through the `record_progress` database function, which validates the input. The anon key is meant to be public; never put the `service_role` key in this app.
