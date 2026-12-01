<div align="center">

<img src="public/logo.svg" alt="Hiraku fox logo" width="112" height="112">

# Hiraku <sub><sup>ひらく</sup></sub>

**Learn Hiragana, Katakana and N5 kanji, one card a day.**

Flashcards, reading challenges, writing practice and daily streaks, in English and 日本語.

[**Open Hiraku →**](https://hiraku-nu.vercel.app)

<br>

![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?style=flat-square&logo=supabase&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-bf3a22?style=flat-square)

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png">
  <img src="docs/home-light.png" alt="Hiraku home page with the daily goal ring, streak, flashcard setup and word of the day">
</picture>

## Features

| | |
|---|---|
| **Flashcards** | Hiragana and Katakana, with optional dakuten, handakuten, combinations and a timer. Study only, no points to farm. |
| **N5 kanji** | Vocabulary by topic. Answer with the reading or the meaning. |
| **Reading challenges** | Hiragana, Katakana, Kanji, Time Attack and a Daily Set. These earn XP. |
| **Writing practice** | Trace or write from memory, stroke by stroke, with stroke-order hints. |
| **Leaderboard** | This week and all time, ranked by XP. Players can hide themselves. |
| **Live chat** | Real-time over WebSockets, with replies and reactions. |
| **Profile** | Streak calendar, mastery charts, achievements and stats. |
| **Themes** | Five color themes (Classic, Sakura, Shu, Ai, Matcha), each in light and dark. |
| **Bilingual** | Every screen in English and 日本語. |

<p align="center">
  <img src="docs/phone.png" alt="Hiraku on a phone: home, writing practice, live chat and profile">
</p>

### Color themes

<p align="center">
  <img src="docs/themes.png" alt="The five color themes: Classic, Sakura, Shu, Ai and Matcha">
</p>

<p align="center">
  <img src="docs/welcome.gif" alt="The welcome animation after signing in" width="616">
  <br><sub>ようこそ for a new account, おかえり for a returning one.</sub>
</p>

## Fair play

Scores are worked out on the server, so the browser can't hand itself points.

- The server deals every round and grades every answer. Answer times come from the server clock.
- Study days come from when the round started on the server, in the player's saved time zone. The browser never sends a date.
- XP comes only from reading challenges, with a daily cap.
- Every action is rate limited. Repeated abuse locks the account for a while, and the lockout grows if it keeps happening.
- Tables are protected with row level security. Players change their data only through checked server functions.

## Built with

Plain HTML, CSS and JavaScript with no framework or build step for the app itself.
[Supabase](https://supabase.com) provides sign-in, the Postgres database, storage for profile photos and Realtime for the chat.
[Vercel](https://vercel.com) hosts it, and every push to `main` goes live.

```
public/      the site: index.html, app.js, backend.js, styles.css, i18n.js, kana and kanji data
supabase/    schema.sql (the full database), migrations/ and verify.sql
scripts/     local dev server, config build, item and stroke-data generators
docs/        README images
```

## Run it yourself

1. Create a Supabase project and run `supabase/schema.sql` in the SQL Editor. Then run `supabase/verify.sql`: every row should say OK.
2. Import the repo into Vercel and set `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
3. To run locally, use `npm run dev`. Without keys it runs in demo mode and saves to the browser.

Updating an existing database? Run the files in `supabase/migrations/` that you haven't run yet, oldest first.

## Credits

Stroke data comes from [KanjiVG](https://kanjivg.tagaini.net) by Ulrich Apel, licensed under
[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). See [`public/strokes-LICENSE.txt`](public/strokes-LICENSE.txt).
Fonts are Zen Kaku Gothic New, Zen Maru Gothic and Klee One from Google Fonts.

## License

MIT
