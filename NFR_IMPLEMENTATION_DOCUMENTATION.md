# UpSkillR – Non-Functional Requirements (NFR-01, NFR-02, NFR-06) Implementation Documentation

## 1. Introduction
This document explains the non-functional improvements implemented across the **Admin** and **Instructor** modules of **UpSkillR**:
- **NFR-01 (Performance):** Ensure the application responds smoothly to user actions without noticeable delay during normal usage.
- **NFR-02 (Scalability):** Ensure the application remains responsive as the number of users, courses, enrollments, and assessment records grows.
- **NFR-06 (Compatibility):** Ensure the application functions reliably on current versions of major desktop browsers (Chrome, Firefox, Edge, Safari) and remains usable at tablet screen sizes (`768px – 1023px`).

---

## 2. Existing Architecture
- **Frontend (`c:\UpSkillR\Frontend\src`)**: React + Vite SPA.
  - Routing & Role Entry: `App.jsx`
  - Theme System: `context/ThemeContext.jsx` (CSS variables `--surface`, `--border`, `--text-primary`, `--brand-primary`, etc.)
  - Admin Module: `pages/Admin/AdminDashboard.jsx`, `pages/Admin/AdminDashboard.css`, `pages/Admin/InstructorReviewDetail.jsx`
  - Instructor Module: `pages/Instructor/InstructorDashboard.jsx`, `components/instructor/analytics/InstructorAnalytics/InstructorAnalytics.jsx`, `InstructorAnalytics.css`, `components/instructor/common/InstructorSidebar/InstructorSidebar.jsx`
- **Backend (`c:\UpSkillR\Backend`)**: Node.js + Express + MongoDB (Mongoose).
  - Routes: `routes/courseRoutes.js`, `routes/adminRoutes.js`
  - Controllers: `controller/analyticsController.js`, `controller/adminController.js`, `controller/courseController.js`
  - Models: `model/Course.js`, `model/Enrolment.js`, `model/Instructor.js`, `model/QuizAttempt.js`, `model/AssessmentAttempt.js`

---

## 3. Performance Improvements (NFR-01)

| Item | Explanation |
|---|---|
| **Problem** | `AdminDashboard` and `InstructorDashboard` were eagerly imported in `App.jsx`, increasing the initial JavaScript bundle size for all users. |
| **Location** | `Frontend/src/App.jsx` |
| **Root Cause** | Static ES imports bundled Admin and Instructor code into the main entry chunk. |
| **Implementation** | Converted `AdminDashboard` and `InstructorDashboard` to `React.lazy()` dynamic imports. |
| **Working** | Vite splits Admin and Instructor dashboards into separate chunks loaded on demand when an Admin or Instructor logs in. |
| **Benefit** | Smaller initial bundle and faster initial page load. |

| Item | Explanation |
|---|---|
| **Problem** | Rapidly switching course or date-range filters (`7D`, `30D`, `3M`, `6M`, `1Y`) in Instructor Analytics could trigger overlapping API requests. |
| **Location** | `Frontend/src/components/instructor/analytics/InstructorAnalytics/InstructorAnalytics.jsx` |
| **Root Cause** | `fetchAnalyticsData` did not cancel previous in-flight `fetch` calls when dependencies changed. |
| **Implementation** | Added `AbortController` in `useEffect` and passed `signal` to `fetch`, ignoring `AbortError`. |
| **Working** | When a filter changes, any pending previous request is aborted before the new request runs. |
| **Benefit** | Prevents stale responses from overwriting newer filter selections and reduces wasted network/UI work. |

---

## 4. Scalability Improvements (NFR-02)

### Database Indexes Added
- **`Backend/model/Enrolment.js`**:
  - `enrolmentSchema.index({ courseId: 1, enrolledAt: -1 })` — speeds up Instructor Analytics enrollment trend queries (`buildEnrollmentTrend`) and course-level enrollment lookups.
  - `enrolmentSchema.index({ enrolledAt: -1 })` — speeds up Admin Platform Analytics date-range queries.
- **`Backend/model/Course.js`**:
  - `courseSchema.index({ instructorId: 1, status: 1 })` — speeds up Instructor dashboard and analytics course ownership queries.
  - `courseSchema.index({ status: 1, createdAt: -1 })` — speeds up Admin course management filtering.
- **`Backend/model/Instructor.js`**:
  - `instructorSchema.index({ applicationStatus: 1, createdAt: -1 })` — speeds up Admin instructor application review queues.

### Analytics Scalability & Accuracy
- **`Backend/controller/analyticsController.js`**:
  - `buildEnrollmentTrend` queries `Enrolment` using `enrolledAt` (the actual schema timestamp) with `.select('enrolledAt').lean()`, grouping into daily (`7D`, `30D`), weekly (`3M`), or monthly (`6M`, `1Y`) buckets.
  - `participation` filters `QuizAttempt` and `AssessmentAttempt` by `assessmentType` (`'quiz'` vs `'assessment'`) and computes unique attempted learners against eligible enrolled learners (`status !== 'dropped'`), avoiding double-counting.

---

## 5. Browser Compatibility & Tablet Usability (NFR-06)
- **Theme & Control Compatibility (`InstructorAnalytics.css`, `InstructorSidebar.css`)**:
  - Styled `<select class="course-selector-dropdown"> option` with `var(--surface)` and `var(--text-primary)` so native dropdowns do not render with white backgrounds in Dark Mode.
  - Replaced inline-styled filter buttons with `.analytics-filter-group` and `.analytics-filter-btn` using standard CSS variables and `:focus-visible` outlines.
  - Added `display: block; color: var(--text-primary);` to `button.sidebar-user-card .sidebar-user-name` in `InstructorSidebar.css` so the instructor name is visible in both Light and Dark Mode.
- **Tablet Responsiveness**:
  - Added `@media (max-width: 1023px)` on `.analytics-charts-grid` to stack 2-column chart grids to 1 column on tablet/mobile viewports.
  - Used `clamp(120px, 18vw, 200px)` for Top Performing Courses progress bars with `min-width: 0` on text containers to prevent horizontal overflow.
- **Browser Support**: Uses standard Flexbox, CSS Grid, SVG, and `AbortController` supported across current Chrome, Firefox, Edge, and Safari. (Note: Automated cross-browser UI testing in Safari/Firefox was not executed in this environment; verified via Vite production build.)

---

## 6. Admin Module – Implementation Details
- **Dashboard & Platform Analytics (`Frontend/src/pages/Admin/AdminDashboard.jsx`)**: Lazy-loaded via `App.jsx`. Uses `Enrolment` (`enrolledAt` index) and `Instructor` (`applicationStatus` index) for fast metric and queue retrieval.

## 7. Instructor Module – Implementation Details
- **Dashboard & Sidebar (`InstructorDashboard.jsx`, `InstructorSidebar.jsx`)**: Lazy-loaded via `App.jsx`; sidebar footer displays the authenticated instructor's name and `Profile & Settings`.
- **Analytics (`InstructorAnalytics.jsx`, `analyticsController.js`)**: Dynamic enrollment trend chart matching Admin Platform Analytics UI, accurate Quiz/Assessment participation counts and rates, and responsive horizontal progress bars for Overall Learner Engagement and Top Performing Courses.

---

## 8. Before vs After Comparison

| Area | Before | After | Improvement |
|---|---|---|---|
| **Bundle Loading (`App.jsx`)** | Eagerly imported `AdminDashboard` & `InstructorDashboard` | `React.lazy()` code-splitting | Smaller initial bundle |
| **Filter Switching (`InstructorAnalytics.jsx`)** | Overlapping `fetch` calls possible | `AbortController` cancels stale requests | No race-condition state overwrites |
| **DB Queries (`Enrolment`, `Course`, `Instructor`)** | Missing indexes on `enrolledAt`, `instructorId`, `applicationStatus` | Targeted compound indexes added | Faster indexed lookups as records grow |
| **Tablet Layout (`InstructorAnalytics.css`)** | 2-column chart grid could crowd tablet widths | Stacks to 1 column at `<= 1023px` | Clean tablet usability |

---

## 9. Testing and Verification
- **Frontend Production Build**: Ran `npm run build` in `c:\UpSkillR\Frontend` (`vite build`) — succeeded with exit code `0`.
- **Limitation**: Live browser rendering across Safari/Firefox and load testing with thousands of concurrent users were not executed in this local CLI environment.

---

## 10. Project Demonstration – How to Explain These Improvements
- **NFR-01 (Performance)**: Show `App.jsx` (`React.lazy` splitting Admin/Instructor dashboards) and `InstructorAnalytics.jsx` (`AbortController` cancelling stale filter requests).
- **NFR-02 (Scalability)**: Open `Backend/model/Enrolment.js`, `Course.js`, and `Instructor.js` to show the compound indexes, and `analyticsController.js` to show `.lean()` + `.select()` projections.
- **NFR-06 (Compatibility)**: Open `InstructorAnalytics.css` to show CSS variable theming (Light/Dark Mode), `@media (max-width: 1023px)` responsive grid stacking, and standard SVG/Flexbox/Grid usage.
