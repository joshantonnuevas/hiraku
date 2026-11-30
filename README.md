# ひらく Hiraku

Learn Japanese kana and N5 kanji with flashcards, reading challenges and daily streaks. Available in English and 日本語.

## Features

- Hiragana and Katakana flashcards, with optional dakuten, handakuten, combinations and a timer
- N5 kanji vocabulary by topic: answer with the reading or the meaning
- Reading challenges: Hiragana, Katakana, Kanji, Time Attack and a Daily Set
- Profile with a streak calendar, mastery charts, achievements and stats
- Light and dark themes

## Tech

Plain HTML, CSS and JavaScript · Supabase (auth, database, storage) · Vercel

## Setup

1. Create a Supabase project and run `supabase/schema.sql` in the SQL Editor.
2. Import the repo into Vercel and set `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
3. To run locally: `npm run dev`. Without keys it runs in demo mode and saves to the browser.
