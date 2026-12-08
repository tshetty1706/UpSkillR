# UpSkillR Backend

Node.js + Express 5 + MongoDB (Mongoose 9) REST API for UpSkillR.

## Folder Structure
```text
Backend/
├── config/                  # Database and service configuration
├── controller/              # Route handlers (admin, analytics, course, learner, quiz, etc.)
├── middleware/              # Auth (JWT), role guards, file upload (multer)
├── model/                   # Mongoose schemas & indexes
├── routes/                  # Express route definitions
├── services/                # Email (nodemailer) and helper services
├── uploads/                 # Local upload directory (ignored by Git)
└── server.js                # Express app entry point
```

## Scripts
- `npm run dev` — Start development server with `nodemon server.js`
- `npm start` — Start production server with `node server.js`

## Environment Variables
Copy `Backend/.env.example` to `Backend/.env` and provide your MongoDB URI, JWT secret, and email/service credentials.
