# UpSkillR

UpSkillR is a full-stack Learning Management System (LMS) built with the MERN stack, supporting **Learners**, **Instructors**, and **Administrators**.

## Key Features
- **Learner Portal**: Course discovery, enrollment, video/HLS lesson playback (`hls.js`), quizzes, assessments, bookmarks, library, and certificates.
- **Instructor Studio**: Course creation and module/lesson management, assessment review, learner Q&A, notifications, and real-time analytics (enrollment trends, learner engagement, top performing courses, module completion, and quiz/assessment participation).
- **Admin Dashboard**: Platform analytics, user and instructor management, instructor application review workflow, course moderation, weekly contests, and platform announcements.
- **Theme Support**: Global Light Mode and Dark Mode (`ThemeContext.jsx`) with responsive desktop and tablet layouts.

## Technology Stack
- **Frontend**: React 19, Vite 8, Lucide React, HLS.js, CSS Variables
- **Backend**: Node.js, Express 5, MongoDB (Mongoose 9), JWT (`jsonwebtoken`), `bcryptjs`, `multer`, `nodemailer`, `sharp`, `qrcode`

## Repository Structure
```text
UpSkillR/
├── Backend/                 # Express API server, Mongoose models, controllers, routes
├── Frontend/                # React + Vite single-page application
├── .gitignore               # Root Git ignore rules
├── AGENTS.md                # Project-wide responsiveness & browser compatibility rules
├── NFR_IMPLEMENTATION_DOCUMENTATION.md  # NFR-01, NFR-02, NFR-06 technical documentation
└── README.md                # Project overview and setup guide
```

## Prerequisites
- Node.js (v18+ recommended)
- MongoDB (local instance or MongoDB Atlas)

## Installation and Setup

### 1. Backend Setup
```bash
cd Backend
npm install
```
Create a `.env` file in `Backend/` using `Backend/.env.example` as a template.

### 2. Frontend Setup
```bash
cd Frontend
npm install
```
Create a `.env` file in `Frontend/` using `Frontend/.env.example` as a template.

## Running the Application
- **Backend (Development)**: `cd Backend && npm run dev` (runs `nodemon server.js`)
- **Backend (Production)**: `cd Backend && npm start` (runs `node server.js`)
- **Frontend (Development)**: `cd Frontend && npm run dev` (runs `vite`)
- **Frontend (Production Build)**: `cd Frontend && npm run build` (runs `vite build`)

## Production Deployment (Vercel + Render)
When deploying the Frontend on Vercel and the Backend on Render (cross-site HTTPS), configure the following environment variables (no trailing slashes on URLs):

### Render (Backend) Environment Variables
- `NODE_ENV=production` (enables `HttpOnly; Secure; SameSite=None` auth cookies)
- `CLIENT_URL=https://upskillr-learn-build-level-up.vercel.app` (and/or `FRONTEND_URL`)
- `CORS_ORIGINS=https://upskillr-learn-build-level-up.vercel.app,http://localhost:5173`
- `GOOGLE_CALLBACK_URL=https://upskillr-uhey.onrender.com/api/auth/google/callback`
- `GITHUB_CALLBACK_URL=https://upskillr-uhey.onrender.com/api/auth/github/callback`
- Plus `MONGO_URL`, `JWT_SECRET`, `RESET_TOKEN_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and mail/media credentials.
- **Video reverse proxy & Mux upstream signing**:
  - `MUX_TOKEN_ID` and `MUX_TOKEN_SECRET` (Mux API access token)
  - `MUX_SIGNING_KEY_ID` (Mux Signing Key ID for server-side upstream signing; never sent to browser)
  - `MUX_SIGNING_PRIVATE_KEY` (base64-encoded RSA private key for `MUX_SIGNING_KEY_ID`)
  - `MUX_WEBHOOK_SECRET` (Mux Webhook Signing Secret for verifying `mux-signature` on `POST /api/media/mux-webhook`)
  - `VIDEO_PROXY_SESSION_TTL_SECONDS` (default `900` = 15 minutes; session TTL for Safari native HLS / MP4 fallback)
  - Optional: `VIDEO_PROXY_SECRET`, `VIDEO_PROXY_RATE_LIMIT_PER_MIN` (`300`), `VIDEO_PROXY_MAX_CONCURRENT` (`40`), `VIDEO_PROXY_MAX_CONCURRENT_PER_USER` (`6`), `VIDEO_PROXY_BIND_IP` (`false`), `MUX_TOKEN_TTL_SECONDS` (`10800`)
  - Note: Missing signing keys cause new Mux uploads and signed-asset upstream requests to fail closed (HTTP 503). Missing `MUX_WEBHOOK_SECRET` rejects webhook requests (HTTP 503).

### Vercel (Frontend) Environment Variables
- `VITE_API_URL=https://upskillr-uhey.onrender.com`
- Ensure `Frontend/vercel.json` contains the SPA catch-all rewrite so deep links and page refreshes resolve to `/index.html`.

### OAuth Provider Console Redirect URIs
- **Google Cloud Console**: `https://upskillr-uhey.onrender.com/api/auth/google/callback`
- **GitHub OAuth App**: `https://upskillr-uhey.onrender.com/api/auth/github/callback`

## Documentation
- [Frontend README](Frontend/README.md)
- [Backend README](Backend/README.md)
- [NFR Implementation Documentation](NFR_IMPLEMENTATION_DOCUMENTATION.md)
