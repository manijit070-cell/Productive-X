# Productive-X

> "One Workspace. Every Goal."

Productive-X is an all-in-one productivity, personal finance, fitness, and voice-driven automation web application. It combines a Kanban task manager, habit streak tracker, goal milestones, expense/income ledger, Masonry notes, Pomodoro focus timer, AI fitness planner, and **Sage** — a multilingual AI voice assistant and workflow automation engine.

Live App: **https://productive-x-theta.vercel.app/**

---

## Features

- **Sage AI Voice Assistant & Kinetic Voice Dock**:
  - Hands-free `"Hey Sage"` wake-word activation (Web Speech API) with word-boundary filtering, VAD silence detection, follow-up listening, and farewell/cancel detection.
  - Distinct visual animations for **Listening** (sonar radar), **Thinking** (neural orbital constellation), and **Speaking** (11-bar harmonic equalizer).
  - Powered by **Google Gemini** (`@google/genai`) with automatic model fallback and a deterministic local NLU fallback parser when offline/unconfigured.
  - Supports compound commands (`"add high priority task ... and then start a 25 minute focus timer"`), task completion, habit check-ins, goal updates, note creation, expense logging, theme switching, and workspace briefings.
- **Multilingual Neural Voice (TTS)**:
  - Natural neural speech synthesis via Microsoft Edge TTS (`@andresaya/edge-tts`) with automatic script/language detection and selectable English, Hindi, Spanish, French, German, Arabic, Japanese, Korean, Chinese, and more.
- **Sage Automations & Routines**:
  - Create scheduled daily rules (`schedule`) or event-driven rules (`app_opened`, `task_completed`, `habit_checked_in`, `goal_reached`, `expense_added`, `pomodoro_completed`) via the **Sage** tab or by voice/chat.
  - Execute actions automatically (`ADD_TASK`, `ADD_NOTE`, `ADD_EXPENSE`, `START_POMODORO`, `NOTIFY`) with one-click templates, run history, and enable/disable toggles.
- **AI Fitness & Nutrition Coach**:
  - Generates personalized 7-day workout splits and daily calorie/macro targets, supports conversational plan edits with Sage, daily workout/macro logging, and CSV history export.
- **Analytics Dashboard**:
  - Live productivity momentum gauge, interactive priority task check-off, milestone progress bumps, daily habit check-ins, and Chart.js doughnut visualizations.
- **Smart Kanban Task Manager**:
  - Drag-and-drop tasks (SortableJS) across `To Do`, `In Progress`, `Review`, and `Completed`, inline title editing, and mobile move controls.
- **Expense & Income Tracker**:
  - Log income and expenses, filter by `All Time` or `This Month`, view net balance, and inspect category breakdowns.
- **Goals, Habits, Notes & Pomodoro**:
  - Deadline-tracked goal milestones with progress sliders, 7-day habit history bars & streaks, color-coded pinnable Masonry notes, and a customizable Pomodoro timer with 24h session history.
- **Secure Auth & Email Availability Verification**:
  - Password + 6-digit OTP authentication with `bcryptjs`, JWT (`30d`), rate limiting, OTP attempt lockouts, resend cooldowns, disposable domain blocking, DNS MX verification, and best-effort SMTP mailbox checks.
- **Theme & Workspace Data Management**:
  - Dark & Light themes, real JSON workspace backup export (`GET /api/auth/export`), and full account deletion (`DELETE /api/auth/account`).

---

## Tech Stack

- **Frontend**: HTML5, CSS3 (Glassmorphism, Light/Dark themes), Vanilla JS (ES6 Modules), Motion (`motion`), Chart.js, SortableJS, Masonry, Canvas Confetti
- **Backend**: Node.js, Express 5, Mongoose 9
- **Database**: MongoDB (MongoDB Atlas or local MongoDB)
- **AI & Voice**: Google Gemini (`@google/genai`), Edge Neural TTS (`@andresaya/edge-tts`), Web Speech API
- **Security & Email**: JWT (`jsonwebtoken`), `bcryptjs`, `helmet`, `express-rate-limit`, `cors`, `nodemailer`, custom Express 5-safe NoSQL key sanitizer & DNS/SMTP email validator

---

## Project Structure

```text
Productive-X/
├── client/
│   ├── css/
│   │   ├── style.css              # Theme variables, dashboard, Sage chat & layout styles
│   │   └── components.css         # Cards, buttons, modals, toasts & Sage Kinetic Voice Dock
│   ├── js/
│   │   ├── components/ui.js       # Toasts, modal prompts/alerts/confirms, escapeHtml
│   │   ├── pages/
│   │   │   ├── automations.js     # Sage automation rules UI & event/schedule runner
│   │   │   ├── dashboard.js       # Dashboard KPIs, widgets & Chart.js doughnuts
│   │   │   ├── expenses.js        # Expense & income tracker
│   │   │   ├── fitness.js         # AI fitness plan, nutrition logging & CSV export
│   │   │   ├── goals.js           # Goal milestones & progress tracking
│   │   │   ├── habits.js          # Habit streaks & 7-day history
│   │   │   ├── notes.js           # Pinnable Masonry notes
│   │   │   ├── pomodoro.js        # Focus/break timer & 24h session log
│   │   │   └── tasks.js           # SortableJS Kanban board
│   │   ├── ai.js                  # Sage voice/text client, VAD, TTS playback & action runner
│   │   ├── animations.js          # MotionKit spring/stagger/confetti helpers
│   │   ├── api.js                 # Fetch API wrapper with JWT injection
│   │   ├── app.js                 # SPA navigation, theme/settings sync & startup
│   │   ├── auth.js                # Login, registration & OTP verification UI logic
│   │   └── wakeword.js            # Word-boundary "Hey Sage" & cancel/farewell detection
│   ├── index.html                 # Authentication landing page
│   ├── app.html                   # Main workspace SPA
│   └── sound_test.html            # Wake-word audio feedback test page
├── server/
│   ├── config/db.js               # Cached MongoDB connection helper
│   ├── controllers/               # Auth, AI, Automations, Dashboard, Tasks, Expenses, Goals, Habits, Notes, Fitness, Settings
│   ├── middleware/auth.js         # JWT Bearer authentication middleware
│   ├── models/                    # Mongoose schemas (User, Otp, Task, Expense, Goal, Habit, Note, Fitness, Automation, Settings, Notification)
│   ├── routes/                    # Express API routers (/api/*)
│   ├── tests/                     # Node built-in test runner suites (node --test)
│   ├── utils/
│   │   ├── emailValidator.js      # Email syntax, disposable blocklist, DNS MX & SMTP RCPT probe
│   │   ├── gemini.js              # Gemini client & model fallback config
│   │   ├── generateToken.js       # JWT token generator
│   │   └── tts.js                 # EdgeTTS neural voice selection & MP3 synthesis
│   └── server.js                  # Express app entry point & static hosting
├── package.json
├── vercel.json                    # Vercel Node + static deployment routing
└── README.md
```

---

## Setup & Local Development

### 1. Prerequisites
- Node.js (v18+ recommended; tested on Node v24)
- MongoDB Atlas URI or local MongoDB instance

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Create a `.env` file in the project root:

```env
PORT=5000
NODE_ENV=development
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_jwt_secret

# AI (Gemini)
GEMINI_API_KEY=your_gemini_api_key
# Optional override (defaults to gemini-3.1-flash-lite with fallbacks)
GEMINI_MODEL=gemini-3.1-flash-lite

# Email OTP Delivery (Gmail App Password)
EMAIL_USER=your_gmail_address@gmail.com
EMAIL_PASS=your_gmail_app_password
```

### 4. Run Locally & Run Tests
Start the server (serves both `/api/*` and `client/` static files):
```bash
npm start
```
Then open `http://localhost:5000`.

Run the test suite:
```bash
npm test
```

---

## Deployment (Vercel)

The repository includes [vercel.json](vercel.json), which deploys `server/server.js` via `@vercel/node` for `/api/(.*)` and serves `client/**` via `@vercel/static`.

1. Push the repository to GitHub and import it into Vercel.
2. Add the environment variables (`MONGO_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, `EMAIL_USER`, `EMAIL_PASS`, and optionally `GEMINI_MODEL`) in **Project Settings -> Environment Variables**.
3. Deploy — Vercel routes `/api/*` to the Express serverless function and serves the frontend from `client/`.
