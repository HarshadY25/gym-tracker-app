# Gym

A free iPhone app (installable web app) for logging workouts and daily stats, with one-tap **Push** into your Google Sheet fitness tracker, in the same format you already use.

- Pick a workout day (Anterior, Posterior, or one you add), tap reps to log each set, and the rest timer starts on its own.
- The order you do exercises in is recorded for you. In the sheet it's written the way you write it, e.g. `20x8,6 (1)`.
- History, progression graph and PRs for every exercise. Daily stats (calories, protein, fats, carbs, weight, steps, sleep, waist) with trend graphs.
- Drag to reorder exercises in a day, add exercises from your library, or create new ones.
- Works offline. Everything is stored on the phone. This repository holds only the app's code, none of your data.

## What Push does to your sheet

- Workouts: one cell per exercise, in the row for that date and the column with that exercise's name. Hidden columns stay hidden.
- Daily stats: the Macros row for that date.
- It only fills an **empty** cell, or a cell that still holds exactly what the app wrote there before (so you can fix an entry in the app and push again). If you typed something else into that cell, it leaves it alone and the app shows you which one.
- It never sorts, deletes, reformats or moves your rows or columns. If a date has no row yet, it inserts one in date order with the same date format. A new exercise gets a new column after the last one. A new workout day gets a new tab.

## Setup (once)

### 1. Connect your Google Sheet
1. Open your fitness tracker sheet on a computer. Go to **Extensions > Apps Script**.
2. Click **+** next to Files, choose **Script**, name it `Gym`, and paste the contents of [`apps-script/Gym.gs`](apps-script/Gym.gs).
3. Change `SECRET` at the top to any long password-like text. Save.
4. Click **Deploy > New deployment**. Type: **Web app**. Execute as: **Me**. Who has access: **Anyone**. Click **Deploy** and allow access when Google asks.
5. Copy the **Web app URL** (ends in `/exec`).

"Anyone" only means someone who has both the secret link and the secret text can use it. Keep both private: with them, someone could read your workout data or add to it.

### 2. Install on iPhone
1. Open the app link in **Safari**.
2. Tap **Share > Add to Home Screen**.
3. Open it from the home screen, go to **Settings**, paste the Web app URL and your secret, and tap **Test connection**.
4. Tap **Import from Google Sheet**. This brings in all your exercises (hidden columns too), your full workout history, Macros and machine settings. It only reads the sheet.

## Files
- `index.html` the app
- `sw.js` offline support
- `apps-script/Gym.gs` the Google Sheet bridge
