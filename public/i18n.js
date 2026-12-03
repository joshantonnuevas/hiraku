// English / Japanese UI text. English strings are the keys, so any text without
// a Japanese entry (including raw server errors) simply falls back to English.
const KEY = 'hiraku-lang';

function initialLang() {
  try { const v = localStorage.getItem(KEY); if (v === 'en' || v === 'ja') return v; } catch {}
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
  return /^ja\b/i.test(prefs[0] || '') ? 'ja' : 'en';
}

export let lang = initialLang();
document.documentElement.lang = lang;
export const locale = () => (lang === 'ja' ? 'ja-JP' : 'en-US');
export function setLang(v) {
  lang = v === 'ja' ? 'ja' : 'en';
  document.documentElement.lang = lang;
  try { localStorage.setItem(KEY, lang); } catch {}
}
export function t(s, vars) {
  let out = (lang === 'ja' && JA[s]) || s;
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return out;
}

const JA = {
  // ---- general
  'Confirm': '確認', 'Cancel': 'キャンセル', 'Password': 'パスワード', 'Close': '閉じる',
  'Switch to light mode': 'ライトモードに切り替え', 'Switch to dark mode': 'ダークモードに切り替え',
  'Light Mode': 'ライトモード', 'Dark Mode': 'ダークモード',
  'Language': '言語', 'Switch to English': '英語に切り替え', 'Switch to Japanese': '日本語に切り替え',
  'Just now': 'たった今', '{n} min ago': '{n}分前', '{n} h ago': '{n}時間前', 'Yesterday': '昨日', '{n} days ago': '{n}日前',
  '{s}s': '{s}秒', '{m}m {s}s': '{m}分{s}秒', '{h}h {m}m': '{h}時間{m}分', '{m}m': '{m}分', '<1s': '1秒未満',
  'Tip': 'ヒント',

  // ---- tips
  'シ or ツ?': 'シとツの見分け方',
  'Look at the long stroke. In シ (shi) it sweeps up from the bottom left. In ツ (tsu) it falls down from the top. ン (n) and ソ (so) follow the same rule.':
    '長い画に注目。シ (shi) は左下から上へはらい、ツ (tsu) は上から下へおります。ン (n) とソ (so) も同じルールです。',
  'Dakuten adds a voice': '濁点で音がにごる',
  'The two little marks ゛ turn k into g, s into z, t into d and h into b: か→が, さ→ざ, た→だ, は→ば.':
    '小さな二つの点「゛」をつけると、k→g、s→z、t→d、h→b に変わります。か→が、さ→ざ、た→だ、は→ば。',
  'Handakuten is only for h': '半濁点はは行だけ',
  'The small circle ゜ only goes on the h-row and turns it into p: は→ぱ, ひ→ぴ, ふ→ぷ.':
    '小さな丸「゜」がつくのはは行だけで、p の音になります。は→ぱ、ひ→ぴ、ふ→ぷ。',
  'Small っ means double': '小さい「っ」は促音',
  'A small っ or ッ is a tiny pause that doubles the next consonant: きって is kitte, ロボット is robotto.':
    '小さい「っ」「ッ」は一拍のつまる音で、次の子音を重ねて書きます。きって は kitte、ロボット は robotto。',
  'Stretch with ー': '「ー」でのばす',
  'Katakana uses a long dash ー to hold a vowel: コーヒー is koohii (coffee), ケーキ is keeki (cake).':
    'カタカナでは長音符「ー」で母音をのばします。コーヒー は koohii、ケーキ は keeki。',
  'Why two scripts?': 'なぜ文字が二種類?',
  'Hiragana writes native words and grammar endings. Katakana writes loanwords, foreign names and sound effects.':
    'ひらがなは和語や送りがなに、カタカナは外来語・外国の名前・擬音語に使います。',
  'ぬ or め?': 'ぬとめの見分け方',
  'They look alike, but ぬ (nu) ends with a little loop and め (me) does not.':
    '形は似ていますが、ぬ (nu) は最後に小さな輪があり、め (me) にはありません。',
  'わ, れ and ね': 'わ・れ・ね',
  'All three share the same left stroke. わ (wa) ends in a curve, れ (re) kicks outward and ね (ne) finishes with a loop.':
    '三つとも左側は同じ形。わ (wa) は丸くカーブ、れ (re) は外にはね、ね (ne) は輪で終わります。',
  'る or ろ?': 'るとろの見分け方',
  'る (ru) has a loop at the bottom. ろ (ro) stays open.': 'る (ru) は下に輪があり、ろ (ro) は開いたままです。',
  'き or さ?': 'きとさの見分け方',
  'き (ki) has two horizontal strokes, さ (sa) has only one.': 'き (ki) は横画が二本、さ (sa) は一本です。',
  'Small ゃ ゅ ょ': '小さい「ゃゅょ」',
  'A small ゃ, ゅ or ょ blends with the kana before it into one sound: き + ゃ = きゃ (kya), not ki-ya.':
    '小さい「ゃ・ゅ・ょ」は前の文字とくっついて一つの音になります。き + ゃ = きゃ (kya)。ki-ya ではありません。',
  'は is sometimes "wa"': '「は」を wa と読むとき',
  'When は is the topic particle, as in わたしは, it is read "wa". Inside normal words it stays "ha".':
    '「わたしは」のように助詞として使うときは wa と読みます。ふつうの単語の中では ha のままです。',
  'を is a particle': '「を」は助詞',
  'を almost only appears as the object particle and is usually pronounced simply "o".':
    '「を」はほぼ目的語を表す助詞としてだけ使われ、ふつうは「o」と発音します。',
  'Little and often': '少しずつ、毎日',
  'Ten minutes every day beats an hour once a week. That is exactly what your streak is tracking.':
    '週に一回一時間より、毎日十分のほうが効果的。連続記録はまさにそれを記録しています。',
  'Say it out loud': '声に出して読もう',
  'Reading each card aloud adds sound memory to visual memory, so the kana sticks faster.':
    'カードを声に出して読むと、目の記憶に音の記憶が加わって早く覚えられます。',
  'Same sounds, two shapes': '同じ音、二つの形',
  'Every hiragana has a katakana twin with the same sound. Learning them in pairs (か/カ, き/キ) halves the work.':
    'ひらがなにはそれぞれ同じ音のカタカナがあります。か/カ、き/キ のようにペアで覚えれば半分の手間です。',

  // ---- week chart
  'This Week': '今週', '{n} reviews': '{n}回', '{n} review': '{n}回', 'goal {n}': '目標 {n}', 'Today': '今日',
  '{day}: {n} reviews': '{day}: {n}回', '{day}: {n} review': '{day}: {n}回',
  'Days Practiced': '練習した日', 'Goal met': '目標達成', 'Daily Average': '1日平均',

  // ---- levels
  'Beginner 初心者': '初心者', 'Learner 学習者': '学習者', 'Reader 読者': '読者', 'Scholar 学者': '学者', 'Master 達人': '達人', 'Sensei 先生': '先生',

  // ---- achievements
  'First Steps': 'はじめの一歩', 'Finish your first session': '初めてのセッションを終える',
  'Century': '百回達成', 'Review 100 cards or words': 'カードか単語を100回復習する',
  'Thousand Cranes': '千羽鶴', 'Review 1,000 cards or words': 'カードか単語を1,000回復習する',
  'Kindling': '火種', 'Reach a 3-day streak': '3日連続で練習する',
  'Full Week': '一週間', 'Reach a 7-day streak': '7日連続で練習する',
  'Moon Cycle': 'ひと月', 'Reach a 30-day streak': '30日連続で練習する',
  'Flawless': '完璧', 'Score 100% in a session of 10+': '10問以上のセッションで全問正解',
  'Hiragana Hero': 'ひらがな名人', 'Master all 46 basic hiragana': '基本のひらがな46字をすべてマスター',
  'Katakana Knight': 'カタカナ名人', 'Master all 46 basic katakana': '基本のカタカナ46字をすべてマスター',
  'Lightning Reader': '速読王', 'Read 15 words in Time Attack': 'タイムアタックで15語読む',
  'Wordsmith': '言葉の達人', 'Answer 100 challenge words': 'チャレンジで100語に答える',
  'Night Owl': '夜ふかし', 'Study after 11 PM': '夜11時以降に勉強する',

  // ---- top bar + menu
  'Demo mode · progress is saved in this browser only': 'デモモード・進捗はこのブラウザにのみ保存されます',
  'Learn': '学ぶ', 'Profile': 'プロフィール',
  'You practiced today': '今日は練習済みです', 'Practice today to keep your streak': '今日練習して連続記録を続けよう',
  'Account menu': 'アカウントメニュー', 'View Profile': 'プロフィールを見る', 'Settings': '設定', 'Practice': '練習する', 'Log Out': 'ログアウト',
  'Logged out. またね!': 'ログアウトしました。またね!',

  // ---- auth
  'ひらく — to open': 'ひらく — 扉をひらく',
  'Open the door to Japanese. Learn hiragana, katakana and N5 kanji, and read your first real words.':
    '日本語への扉をひらこう。ひらがな・カタカナ・N5の漢字を覚えて、本物の単語を読んでみましょう。',
  'Flashcards for every kana and 80 N5 kanji': 'すべてのかなとN5漢字80語のフラッシュカード',
  'Reading challenges and a fresh daily set': '読みチャレンジと毎日の新しいセット',
  'Streaks and progress that keep you going': '続けたくなる連続記録と進捗グラフ',
  'Log in': 'ログイン', 'Create Account': '新規登録',
  'ようこそ! Welcome': 'ようこそ!', 'はじめまして! Nice to Meet You': 'はじめまして!',
  'Log in to start learning.': 'ログインして学習を始めましょう。',
  'Could not start: {msg}': '開始できませんでした: {msg}',
  'Create a free account to track your progress.': '無料アカウントを作って進捗を記録しましょう。',
  'Email': 'メールアドレス', 'Username': 'ユーザー名', 'Display Name': '表示名', '(optional)': '(任意)',
  'Show password': 'パスワードを表示', 'Confirm Password': 'パスワード(確認)',
  'Demo mode: accounts are saved in this browser only. Add your Supabase keys to go live.':
    'デモモード: アカウントはこのブラウザにのみ保存されます。公開するには Supabase のキーを設定してください。',
  'Start Learning': '学習をはじめる',
  'New here?': 'はじめての方は', 'Create an Account': 'アカウントを作成',
  'Already have an account?': 'アカウントをお持ちの方は',
  'Passwords do not match.': 'パスワードが一致しません。',
  'ようこそ, {name}! Your journey starts now.': 'ようこそ、{name}さん!さあ、はじめましょう。',
  'Check Your Email': 'メールを確認してください',
  'We sent a confirmation link to {email}. Click it, then come back and log in.': '{email} に確認用リンクを送りました。リンクを開いてから、ここでログインしてください。',
  'Go to Log In': 'ログイン画面へ',

  // ---- home
  'Good morning': 'おはようございます', 'Good afternoon': 'こんにちは', 'Good evening': 'こんばんは',
  '{greet}, {name}': '{greet}、{name}さん',
  'Hiragana Words': 'ひらがなの単語', 'Read 10 everyday words written in hiragana.': 'ひらがなで書かれた身近な単語を10個読もう。',
  'Katakana Words': 'カタカナの単語', 'Decode 10 loanwords like コーヒー and テレビ.': 'コーヒーやテレビのような外来語を10個読もう。',
  'Time Attack': 'タイムアタック', 'How many words can you read in 60 seconds?': '60秒で何語読めるかな?',
  'Daily Set': '今日のセット', 'Eight hand-picked words, new every day.': '毎日かわる厳選8語。',
  'Pick a script below and flip your first flashcards. Every card counts toward your streak.':
    '下で文字を選んで、最初のフラッシュカードをめくってみましょう。1枚ごとに連続記録にカウントされます。',
  'Daily goal reached. すごい! Anything more today is a bonus.': '今日の目標を達成!すごい!ここからはボーナスです。',
  'Your {n}-day streak is waiting. A few cards today keeps it alive.': '{n}日連続の記録が待っています。今日も少し練習して記録をつなげましょう。',
  '{n} more reviews to hit today\'s goal.': '今日の目標まであと{n}回。',
  '{n} more review to hit today\'s goal.': '今日の目標まであと{n}回。',
  'Tip of the Day': '今日のヒント',
  '{n} of {goal} reviews today': '今日は{goal}回中{n}回',
  '/ {n} today': '/ 今日 {n}', 'Day Streak': '日連続', 'Lv': 'Lv',
  'Flashcards': 'フラッシュカード', 'Characters': '文字', 'Hiragana': 'ひらがな', 'Katakana': 'カタカナ', 'Both': '両方',
  'Include': '追加する', 'Dakuten': '濁音', 'Handakuten': '半濁音', 'Combinations': '拗音',
  'Timer per Card': '1枚ごとのタイマー', 'Off': 'なし', 'Cards': '枚数', 'All': '全部',
  'Answer Style': '答え方', 'Type the Reading': '入力', 'Flip & Self-Check': '自己採点',
  'Start Flashcards →': 'フラッシュカードをはじめる →',
  'Word of the Day': '今日の単語', 'Reveal Reading': '読みを見る',
  'Trouble Spots': '苦手な文字', '{n}% correct': '正答率 {n}%', 'Drill These {n}': 'この{n}字を練習',
  'Kana you keep missing will show up here so you can drill them. Nothing yet — nice!':
    'よく間違える文字がここに表示され、集中して練習できます。今のところなし。いい調子!',
  'Reading Challenges': '読みチャレンジ', 'Read the word, type it in romaji or kana.': '単語を読んで、ローマ字かかなで入力しよう。',
  '✓ Done Today': '✓ 今日はクリア', 'New': 'NEW', 'Best {n} words': 'ベスト {n}語', 'Best {n} pts': 'ベスト {n}点', 'Play →': 'プレイ →', 'Play': 'プレイ',
  '{n} characters in deck': 'デッキの文字数 {n}', 'Trouble Spots Drill': '苦手な文字の特訓',
  'Hiragana + Katakana': 'ひらがな + カタカナ', 'dakuten': '濁音', 'handakuten': '半濁音', 'combos': '拗音', ', ': '、',

  // ---- sessions
  'Session Stats': 'セッションの記録', 'Live Stats': 'リアルタイム記録', 'Correct': '正解', 'Missed': 'ミス', 'Accuracy': '正答率', 'Elapsed': '経過時間',
  'Quit Session': 'セッションをやめる', 'Quit (Esc)': 'やめる (Esc)', 'Recent Answers': '最近の回答',
  'Your answers will appear here as you go.': '答えるとここに表示されます。',
  'Quit this session?': 'このセッションをやめますか?', 'Your answers so far will still be saved to your progress.': 'ここまでの回答は進捗に保存されます。',
  'Quit and Save': 'やめて保存',
  'Level up! You reached level {n}': 'レベルアップ!レベル{n}になりました',
  'Could not save progress: {msg}': '進捗を保存できませんでした: {msg}',
  'Perfect!': 'パーフェクト!', 'Excellent!': 'すばらしい!', 'Nice work!': 'よくできました!', 'Keep going!': 'その調子!', "It's okay, practice makes perfect": '大丈夫、練習あるのみ!',
  '{verdict} {title} complete.': '「{title}」完了!',
  'New personal best!': '自己ベスト更新!', 'Time': '時間', 'XP Earned': '獲得XP',
  'Words You Read': '読んだ単語', 'Review These': '復習しよう', "You didn't miss a single one.": '全問正解です。', 'Done': '完了',
  'Tap or press Space to flip': 'タップかスペースキーでめくる', 'Your answer in romaji or kana': 'ローマ字かかなでの答え',
  'Check': '答え合わせ', "I don't know": 'わからない', '✗ Missed': '✗ ミス', '✓ Got It': '✓ 正解', 'Flip Card': 'めくる',
  "Time's up": '時間切れ', '{n} in a row': '{n}連続', 'Correct!': '正解!', 'You typed “{v}”': '入力: 「{v}」', 'Not quite': '惜しい',
  'Press Enter to continue': 'Enter キーで次へ', 'Saving…': '保存中…',
  'Practice {n} Missed': 'ミスした{n}枚を練習', 'Missed Cards': 'ミスしたカード', 'New Round': 'もう一度', 'Home': 'ホーム',
  'Best Combo': '最大連続正解', 'Per Card': '1枚あたり',
  '{n} read': '{n}語', 'Score': 'スコア', 'Skip →': 'スキップ →', 'Hint (−3)': 'ヒント (−3)', 'Give Up': 'ギブアップ',
  '+{n} pts': '+{n}点', 'You typed “{v}” · Press Enter': '入力: 「{v}」・Enter で次へ',
  'Play Again': 'もう一度プレイ', 'Words Read': '読んだ語数', 'Points': '点数', 'Personal Best': '自己ベスト',

  // ---- heatmap
  'No practice on {date}': '{date}: 練習なし', '{n} reviews on {date}': '{date}: {n}回', '{n} review on {date}': '{date}: {n}回',
  'Mon': '月', 'Wed': '水', 'Fri': '金', 'Less': '少', 'More': '多',
  'Shades follow your daily goal of {n}.': '色の濃さは1日の目標({n}回)が基準です。',

  // ---- profile
  'Change Photo': '写真を変更', '@{user} · Learning since {date}': '@{user}・{date}から学習中',
  'No bio yet. Add one in settings below.': '自己紹介はまだありません。下の設定から追加できます。',
  '{a} / {b} XP to level {n}': 'レベル{n}まで {a} / {b} XP',
  'Current Streak': '現在の連続記録', 'Longest Streak': '最長連続記録', 'Total Reviews': '合計復習回数', 'Time Studied': '学習時間', 'Kana Mastered': 'マスターした文字',
  'Kana Mastery': '文字の習得状況', 'Not Seen': '未学習', 'Learning': '学習中', 'Familiar': 'なじみあり', 'Mastered': 'マスター',
  'Dakuten · Handakuten': '濁音・半濁音', '{c}/{s} correct': '{s}回中{c}回正解', 'not seen yet': 'まだ出題なし',
  'Achievements': '実績', 'Personal Bests': '自己ベスト', '{n} words': '{n}語', '{n} pts': '{n}点', 'Daily Sets Completed': 'クリアした今日のセット',
  'Recent Sessions': '最近のセッション', 'Challenge': 'チャレンジ', 'No sessions yet.': 'まだセッションがありません。', 'Start your first one →': '最初のセッションをはじめる →',
  'Streak Calendar': '連続記録カレンダー', '{n} reviews in the last 4 months': '過去4か月で{n}回', '⤢ Full Year': '⤢ 1年分を表示',
  'Active Days': '練習した日数', 'Most in a Day': '1日の最多', 'Goal Days': '目標達成日',
  '{n} Reviews in the Last Year': '過去1年で{n}回',
  '{n} active days · longest streak {m} days': '練習した日数 {n}日・最長連続 {m}日',
  '{n} active day · longest streak {m} days': '練習した日数 {n}日・最長連続 {m}日',
  '{n} active days · longest streak {m} day': '練習した日数 {n}日・最長連続 {m}日',
  '{n} active day · longest streak {m} day': '練習した日数 {n}日・最長連続 {m}日',
  'Study Rhythm': '学習のリズム',
  'Practice on a few different days and this chart will show your best day, favorite time of day and average session size.':
    '何日か練習すると、よく練習する曜日・時間帯や1回あたりの平均がここに表示されます。',
  'Late night': '深夜', 'Morning': '朝', 'Afternoon': '昼', 'Evening': '夕方', 'Night': '夜',
  '{n} reviews on {day}s': '{day}: 合計{n}回', '{n} review on {day}s': '{day}: 合計{n}回',
  'Best Day': 'よく練習する曜日', 'Favorite Time': 'よく練習する時間帯', 'Avg. per Session': '1回あたりの平均',

  // ---- settings
  'Profile': 'プロフィール', 'Password': 'パスワード', 'Appearance': '表示と言語', 'Account': 'アカウント',
  'Bio': '自己紹介', 'Daily Goal': '1日の目標', '(reviews per day)': '(1日の復習回数)',
  'Upload Photo': '写真をアップロード', 'Remove Photo': '写真を削除', 'Save Profile': 'プロフィールを保存',
  'Current Password': '現在のパスワード', 'New Password': '新しいパスワード', 'Confirm New Password': '新しいパスワード(確認)', 'Change Password': 'パスワードを変更',
  'Theme': 'テーマ',
  "System follows your device's setting. You can also switch any time with the sun/moon button at the top of every page.":
    '「システム」は端末の設定に合わせます。各ページ上部の太陽/月ボタンでもいつでも切り替えられます。',
  'System': 'システム', 'Light': 'ライト', 'Dark': 'ダーク',
  'Choose the language for menus, buttons and messages. The language button at the top of every page does the same.':
    'メニューやボタン、メッセージの言語を選べます。各ページ上部の言語ボタンでも切り替えられます。',
  'Reset Progress': '進捗をリセット', 'Clears your streak, stats and history. Your account stays.': '連続記録・統計・履歴を消去します。アカウントは残ります。', 'Reset': 'リセット',
  'Delete Account': 'アカウントを削除', 'Permanently removes your account and all data.': 'アカウントとすべてのデータを完全に削除します。', 'Delete': '削除',
  'Photo updated': '写真を更新しました', 'Could not read that image.': 'この画像を読み込めませんでした。', 'Photo removed': '写真を削除しました',
  'That image is too large (max 15 MB).': '画像が大きすぎます(最大15MB)。',
  'Profile saved': 'プロフィールを保存しました',
  'New password must be at least 8 characters.': '新しいパスワードは8文字以上にしてください。', 'New passwords do not match.': '新しいパスワードが一致しません。',
  'Password changed': 'パスワードを変更しました',
  'Reset all progress?': 'すべての進捗をリセットしますか?',
  'Your streak, heatmap, stats and achievements will be cleared. This cannot be undone.': '連続記録・カレンダー・統計・実績が消去されます。元に戻すことはできません。',
  'Progress reset. A fresh start!': '進捗をリセットしました。新しいスタート!',
  'Delete your account?': 'アカウントを削除しますか?',
  'This permanently deletes your account and all progress. This cannot be undone.': 'アカウントとすべての進捗が完全に削除されます。元に戻すことはできません。',
  'Delete Forever': '完全に削除', 'Account deleted. さようなら!': 'アカウントを削除しました。さようなら!',

  // ---- N5 kanji
  'Kanji Words': '漢字の単語', 'Read 10 N5 Kanji words and type how they are read.': 'N5の漢字の単語を10個読んで、読み方を入力しよう。',
  'N5 Kanji Vocabulary': 'N5 漢字の単語', 'Real JLPT N5 words. Read the kanji, then type its reading or its meaning.': 'JLPT N5 の単語です。漢字を見て、読み方か意味を入力しましょう。',
  'Topics': 'テーマ', 'Numbers & Time': '数字と時間', 'People & Family': '人と家族', 'Places & Directions': '場所と方角',
  'Nature, Objects & Body': '自然・もの・体', 'Verbs': '動詞', 'Adjectives': '形容詞',
  'Answer with': '答え方', 'Reading': '読み方', 'Meaning': '意味', 'Flip': 'めくる',
  'Start Kanji Flashcards →': '漢字カードをはじめる →', '{n} words selected': '{n}語を選択中', 'Pick at least one topic.': 'テーマを1つ以上選んでください。',
  'Type how the word is read, in romaji or kana. 四 accepts yon, shi, よん or し.': '読み方をローマ字かかなで入力します。四は yon・shi・よん・し のどれでも正解です。',
  'Type the English meaning. Any listed meaning counts.': '英語の意味を入力します。いくつかある意味のどれでも正解です。',
  'Flip the card and mark whether you knew it.': 'カードをめくって、わかったかどうかを自分で採点します。',
  'N5 Kanji': 'N5 漢字', 'Type the meaning in English': '英語で意味を入力', 'Kanji Mastery': '漢字の習得状況',
  '{n} of {total} N5 words mastered': 'N5の単語 {total}語中 {n}語をマスター',

  // ---- placeholders
  'Enter your email': 'メールアドレスを入力', 'Enter a username': 'ユーザー名を入力', 'Enter your name': '名前を入力',
  'Enter your password': 'パスワードを入力', 'Create a password (8+ characters)': 'パスワードを作成(8文字以上)',
  'Re-enter your password': 'パスワードをもう一度入力', 'Type in romaji or kana': 'ローマ字かかなで入力',
  'Share why you are learning Japanese': '日本語を学んでいる理由を入力', 'Enter your display name': '表示名を入力',
  'Enter a number from 5 to 500': '5〜500の数字を入力', 'Enter your current password': '現在のパスワードを入力',
  'Create a new password (8+ characters)': '新しいパスワードを作成(8文字以上)', 'Re-enter your new password': '新しいパスワードをもう一度入力',

  // ---- server / validation errors (backend.js)
  'Please enter a valid email address.': '正しいメールアドレスを入力してください。',
  'Username must be 3–20 letters, numbers or underscores.': 'ユーザー名は英数字とアンダースコアで3〜20文字にしてください。',
  'Password must be at least 8 characters.': 'パスワードは8文字以上にしてください。',
  'This session looked unusual, so it was not saved.': 'このセッションは不自然なデータだったため保存されませんでした。',
  'Please choose a stronger password (at least 8 characters, not a common or leaked one).': 'もっと強いパスワードにしてください(8文字以上で、よくあるものや流出したものは使えません)。',
  'Too many sessions. Please wait a minute and try again.': 'セッションが多すぎます。1分ほど待ってからもう一度お試しください。',
  'Daily limit reached. See you tomorrow!': '今日の上限に達しました。また明日!',
  'Wrong email or password.': 'メールアドレスまたはパスワードが違います。',
  'Please confirm your email first. Check your inbox for the link.': '先にメールアドレスを確認してください。受信トレイのリンクを開いてください。',
  'An account with that email already exists.': 'このメールアドレスのアカウントはすでに存在します。',
  'Too many attempts. Please wait a minute and try again.': '試行回数が多すぎます。1分ほど待ってからもう一度お試しください。',
  'Daily goal must be between 5 and 500.': '1日の目標は5〜500の間にしてください。',
  'Display name must be 1–40 characters.': '表示名は1〜40文字にしてください。',
  'Could not reach the server. Check your connection.': 'サーバーに接続できません。通信環境を確認してください。',
  'Please log in again.': 'もう一度ログインしてください。',
  'That username is already taken.': 'このユーザー名はすでに使われています。',
  'Your profile could not be loaded.': 'プロフィールを読み込めませんでした。',
  'Display name cannot be empty.': '表示名を入力してください。',
  'That password is incorrect.': 'パスワードが正しくありません。',
  'Your browser blocked local storage, so demo mode cannot save.': 'ブラウザがローカルストレージをブロックしているため、デモモードで保存できません。',
  'Leaderboard': 'ランキング', 'Ranked by XP earned. Updates after every session.': '獲得XPの順位です。セッションを終えるたびに更新されます。',
  'All Time': '累計', 'You': 'あなた', 'Loading…': '読み込み中…',
  'The leaderboard could not be loaded. Try again later.': 'ランキングを読み込めませんでした。あとでもう一度お試しください。',
  'No one has earned XP this week yet. Finish a session to take first place!': '今週はまだ誰もXPを獲得していません。セッションを終えて1位になろう!',
  'No one has earned XP yet. Finish a session to take first place!': 'まだ誰もXPを獲得していません。セッションを終えて1位になろう!',
  'You are hidden from the leaderboard. You can change this in Profile → Settings.': 'あなたはランキングに表示されていません。プロフィール → 設定で変更できます。',
  'Earn XP this week to join the leaderboard.': '今週XPを獲得するとランキングに参加できます。',
  'Earn XP to join the leaderboard.': 'XPを獲得するとランキングに参加できます。',
  'You are #{rank} of {n} with {pts} XP.': 'あなたは{n}人中{rank}位({pts} XP)です。',
  'Show Me on the Leaderboard': 'ランキングに表示する',
  'Others see your display name, username, photo and XP.': '表示名、ユーザー名、写真、XPが他の人に表示されます。',
  'Toward Daily Goal': '今日の目標へ',
  'Flashcards are for practice, so they give no XP. Earn XP and climb the leaderboard in the Reading Challenges.': 'フラッシュカードは練習用なのでXPはもらえません。読みチャレンジでXPを獲得してランキングを上がろう。',
  'Ranked by XP from Reading Challenges. Updates after every challenge.': '読みチャレンジで獲得したXPの順位です。チャレンジのたびに更新されます。',
  'Read the word, type it in romaji or kana. Challenges earn XP.': '単語を読んで、ローマ字かかなで入力しよう。チャレンジでXPがもらえます。',
  'day': '日', 'days': '日',
  'Writing Practice': '書き方の練習',
  'Draw each character stroke by stroke, in the right order. Study only, no XP.': '正しい書き順で、一画ずつ書いてみよう。練習用なのでXPはありません。',
  'Kanji': '漢字', 'Like': 'いいね', 'Love': '好き', 'Haha': '笑', 'Wow': 'すごい', 'Sad': '悲しい', 'Celebrate': 'おめでとう', 'Kana': 'かな',
  'Mode': 'モード',
  'Trace': 'なぞり書き',
  'From Memory': '見ないで書く',
  'Order': '順番',
  'In Order': '順番通り',
  'Shuffled': 'シャッフル',
  'Basic': '基本',
  '+ Dakuten': '+ 濁音',
  'Start Writing →': '書き始める →',
  '{n} characters': '{n}文字',
  '{n} stroke': '{n}画',
  '{n} strokes': '{n}画', 'Replay': 'もう一度', 'Practice Writing': '書いて練習',
  'Writing': '書き方',
  'Could not load the stroke data. Check your connection.': '書き順データを読み込めませんでした。接続を確認してください。',
  'Drawing area': '書くエリア',
  'Hint': 'ヒント',
  'Show Strokes': '書き順を見る',
  'Restart': 'やり直す',
  'Practice Set': '練習する文字',
  'Character': '文字',
  'Romaji': 'ローマ字',
  'Strokes': '画数',
  'Used In': '使われる言葉',
  'Write it from memory. Tap Hint if you get stuck.': '見ないで書いてみよう。困ったらヒントをタップ。',
  'Start at the dot and follow the stroke order.': '点から、書き順通りに書こう。',
  'Now you try. Start with stroke 1.': 'やってみよう。1画目から書こう。',
  'Perfect strokes!': '完璧な書き順!',
  'Done, with {n} retries.': 'できた!やり直し{n}回。',
  'Next →': '次へ →',
  'Finish': '終了',
  'Clean': 'ミスなし',
  'Retries': 'やり直し',
  'Good. Stroke {n} next.': 'いいね。次は{n}画目。',
  'Watch stroke {n}, then try again.': '{n}画目を見て、もう一度書こう。',
  'Not quite. Check where stroke {n} starts and which way it goes.': 'ちょっと違うよ。{n}画目の書き始めと向きを確かめよう。',
  'Start again from stroke 1.': '1画目からもう一度。',
  'Done, with {n} retry.': 'できた!やり直し{n}回。', 'Skipped': 'スキップ',
  'Please wait {n} second before starting a new round.': '次のラウンドまで{n}秒お待ちください。', 'Please wait {n} seconds before starting a new round.': '次のラウンドまで{n}秒お待ちください。',
  'Rate Limited. Please try again later.': 'レート制限中です。しばらくしてからもう一度お試しください。',
  'Live Chat': 'ライブチャット', 'online': '人がオンライン', 'Close Chat': 'チャットを閉じる', 'Open Live Chat': 'ライブチャットを開く',
  'Write a message': 'メッセージを入力', 'Send': '送信', 'No messages yet. Say hello!': 'まだメッセージはありません。あいさつしよう!',
  'Could not load the chat.': 'チャットを読み込めませんでした。', 'Message is empty.': 'メッセージが空です。',
  'Messages can be at most 300 characters.': 'メッセージは300文字までです。',
  'Reply': '返信', 'Cancel Reply': '返信をやめる', 'Replying to {name}': '{name} に返信', 'Yourself': '自分',
  'Message Actions': 'メッセージの操作', 'React or Reply': 'リアクション・返信', 'That message is no longer available.': 'そのメッセージはもうありません。',
  'Unknown reaction': '使えないリアクションです。',
  'Someone': 'だれか', '{a} and {b}': '{a}、{b}', '{a} and {n} others': '{a} ほか{n}人',
  'The leaderboard could not be loaded.': 'ランキングを読み込めませんでした。', 'Try Again': 'もう一度',
  'Color Theme': 'カラーテーマ', 'Pick the colors for buttons, links and highlights. It is saved to your account.': 'ボタンやリンク、強調の色を選べます。アカウントに保存されます。',
  'Welcome back, {name}!': 'おかえりなさい、{name}さん!', 'Welcome, {name}!': 'ようこそ、{name}さん!',
};
