# NFR-06: Application Compatibility – Admin and Instructor Dashboards

## 1. NFR-06 Requirement
> **"The application shall function on current versions of major desktop browsers and shall remain usable at tablet screen sizes."**

This document describes the responsive and cross-browser compatibility implementation across the **Admin Dashboard** and **Instructor Dashboard (Instructor Studio)** of UpSkillR, while preserving all existing functionality, business logic, APIs, and light/dark theme support.

---

## 2. Browser Compatibility Targets
- **Google Chrome** (current stable)
- **Microsoft Edge** (current stable)
- **Mozilla Firefox** (current stable)
- **Apple Safari** (current stable — verified at code/CSS level, including `-webkit-backdrop-filter` and `-webkit-overflow-scrolling: touch` prefixes; live macOS/iOS Safari testing noted as a local environment limitation on Windows)

---

## 3. Tablet & Desktop Viewport Targets
| Viewport Width | Category | Expected Behavior |
|---|---|---|
| **768px** | Tablet Portrait | Sidebar collapses/adapts; single/two-column grids; no horizontal page overflow |
| **820px** | Tablet Portrait | Cards, tables, and forms fit cleanly without overlapping controls |
| **834px** | Tablet Portrait | Readable typography, accessible pagination and action buttons |
| **1024px** | Tablet Landscape / Small Desktop | Full layout with adapted sidebar/grid columns and fluid spacing |
| **1280px** | Standard Desktop | Full desktop layout preserved |
| **1440px** | Large Desktop | Full desktop layout (`--max-width: 1440px`) preserved |

---

## 4. Existing Responsive Architecture & Breakpoints
UpSkillR uses custom CSS with CSS custom properties (`Frontend/src/index.css`) for theming (Light & Dark modes) and responsive media queries:
- **`<= 1200px`**: Intermediate desktop/laptop grid adjustments (e.g., 4-column stat grids → 3-column).
- **`<= 1023px`**: Tablet breakpoint (padding `24px`, adapted sidebars, 2-column grids, wrapped toolbars).
- **`<= 767px`**: Small tablet / mobile breakpoint (padding `16px`, stacked headers, 1-column grids).

---

## 5. Responsive Behavior of Admin Dashboard
- **Sidebar (`.admin-sidebar`)**: At `<= 1023px`, transitions to a slide-out drawer (`position: fixed; transform: translateX(-100%)`) toggled by `.admin-mobile-menu-btn` in the topbar, preventing content overlap.
- **Topbar (`.admin-topbar`)**: At `<= 1023px`, `.admin-search-box` constrains to `max-width: 220px; width: 100%` so title, search, theme toggle, and profile controls fit cleanly.
- **Cards & Grids**: `.admin-stats-grid` adapts from 4 columns → 3 columns (`<= 1200px`) → 2 columns (`<= 1023px`) → 1 column (`<= 767px`). `.admin-overview-grid-meta` adapts from `2fr 1fr 1fr` to 2 columns (`<= 1023px`) and 1 column (`<= 767px`). `.admin-cd-rating-grid` stacks to `1fr` at `<= 1023px`.
- **Tables (`.admin-table-card`)**: Uses `overflow-x: auto` and `-webkit-overflow-scrolling: touch` so all columns, long text, and row actions remain accessible without breaking page width.
- **Modals (`.admin-modal-card`, `.admin-modal-body`)**: Constrained to `max-height: calc(100vh - 32px)` with `display: flex; flex-direction: column;` and scrollable `.admin-modal-body` (`overflow-y: auto; flex: 1; min-height: 0;`), ensuring modals never clip off-screen on tablet portrait or landscape. `.admin-modal-meta-grid` stacks to `1fr` at `<= 767px`.

---

## 6. Responsive Behavior of Instructor Dashboard
- **Sidebar & Layout (`.instructor-sidebar`, `.instructor-main-workspace`)**: At `<= 1023px`, `.instructor-sidebar` narrows to `220px` and `.workspace-container` uses `padding: 0 24px`. `.instructor-main-workspace` has `min-width: 0; overflow-x: hidden;` to prevent flex-item overflow. At `<= 767px`, the layout stacks vertically.
- **My Courses (`.courses-card-grid`)**: Uses `repeat(auto-fill, minmax(min(320px, 100%), 1fr))` so course cards never overflow narrow tablet containers. `.courses-page-header` and `.courses-toolbar` wrap cleanly at `<= 1023px` and stack at `<= 767px`.
- **Course Workspace, Analytics, Profile, & Creation Flow**: Existing responsive breakpoints (`1024px`, `1023px`, `900px`, `768px`, `767px`, `640px`) in `CourseManager.css`, `CourseModules.css`, `InstructorAnalytics.css`, `InstructorProfile.css`, and `InstructorDashboardOverview.css` handle tab wrapping, chart resizing, and form stacking.

---

## 7. Files Modified
- `Frontend/src/pages/Admin/AdminDashboard.css` (tablet & phone responsive improvements)
- `Frontend/src/components/instructor/common/InstructorSidebar/InstructorSidebar.css` (phone horizontal-scroll & overflow containment)
- `Frontend/src/components/instructor/courses/MyCourses/MyCourses.css` (tablet & phone grid/toolbar responsiveness)
- `NFR06_COMPATIBILITY.md` (created)

---

## 8. Testing & Build Verification
- **Production Build (`npm run build` in `Frontend/`)**: Passed cleanly with Vite (`vite build`), 0 errors.
- **Lint (`npm run lint` in `Frontend/`)**: Baseline repo has pre-existing lint errors in unrelated files; no new lint errors were introduced in modified CSS files.
- **Limitations**: Live Apple Safari testing was not performed on Windows; Safari-specific CSS prefixes (`-webkit-backdrop-filter`, `-webkit-overflow-scrolling: touch`) were verified at the code level.
