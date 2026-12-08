# UpSkillR Frontend

React 19 + Vite 8 single-page application for UpSkillR.

## Tech Stack
- **React 19** (`react`, `react-dom`)
- **Vite 8** (`vite`, `@vitejs/plugin-react`)
- **Lucide React** (`lucide-react`) for icons
- **HLS.js** (`hls.js`) for adaptive video streaming
- **libphonenumber-js** for phone validation

## Folder Structure
```text
Frontend/src/
├── components/
│   ├── admin/               # Admin UI components
│   ├── authentication/      # Login, signup, password reset
│   ├── common/              # Shared UI (Avatar, etc.)
│   ├── home/                # Landing & public course exploration
│   ├── instructor/          # Instructor Studio (analytics, courses, assessments, sidebar)
│   └── learner/             # Learner dashboard, player, library, contests
├── config/                  # API base URL configuration
├── context/                 # ThemeContext (Light/Dark mode)
├── pages/                   # Route-level pages (AdminDashboard, InstructorDashboard, LearnerDashboard)
└── App.jsx                  # Main router with React.lazy code-splitting
```

## Scripts
- `npm run dev` — Start Vite development server
- `npm run build` — Build production bundle (`dist/`)
- `npm run lint` — Run ESLint
- `npm run preview` — Preview production build locally

## Environment Variables
Copy `Frontend/.env.example` to `Frontend/.env` and configure the API base URL.
