# Instructor Dashboard Data Flow & State Synchronization

This document explains how the UpSkillR Instructor Studio fetches, caches, and synchronizes data across all sections without requiring manual page reloads.

---

## 1. Architecture Overview

The Instructor Studio uses **React 19** (`useState`, `useEffect`, `useCallback`) with a **lifted-state + callback propagation** pattern centered in `InstructorDashboard.jsx`, combined with section-level `fetch` calls to the Express/MongoDB backend (`API_BASE`).

- **Top-level coordinator**: `Frontend/src/pages/Instructor/InstructorDashboard.jsx`
  - Holds shared state: `courses`, `stats`, `adminMessages`, `unreadMessagesCount`, `unreadInquiriesCount`, `activeTab`, and `selectedCourseId`.
  - Passes data and update callbacks (`onUpdateCourse`, `onPublishToggle`, `onMarkMessageRead`, `onNavigate`) down to child sections.
- **Cross-component events**:
  - `upskillr_user_updated`: Dispatched when profile details or avatar change in `InstructorProfile.jsx` so the navbar/sidebar/layout stay synchronized.
  - `upskillr_navigate`: Dispatched on navigation so URL and `activeTab` stay in sync.
  - `upskillr_issues_read`: Dispatched when issues are viewed in `InstructorIssuesView.jsx`.

---

## 2. How Data Is Fetched

| Section | Component | Primary Endpoint(s) |
| :--- | :--- | :--- |
| **Dashboard Home & My Courses** | `InstructorDashboard.jsx` | `GET /api/courses/instructor/my-courses` |
| **Course Workspace** | `CourseManager.jsx` | `GET /api/courses/:courseId` (and overview/announcements endpoints) |
| **Course Content** | `CourseModules.jsx`, `DedicatedContentEditorPage.jsx` | `/api/courses/:courseId/modules/...` |
| **Admin Messages** | `InstructorDashboard.jsx` | `GET /api/instructor/application/messages` |
| **Course Inquiries** | `InstructorQuestionsManager.jsx` | `GET /api/courses/instructor/questions` |
| **Notifications** | `InstructorNotifications.jsx` | `GET /api/courses/instructor/notifications` |
| **Issues** | `InstructorIssuesView.jsx` | `/api/issues/...` |
| **Analytics** | `InstructorAnalytics.jsx` | Receives `stats` & `courses` props + analytics endpoints |
| **Profile & Settings** | `InstructorProfile.jsx` | `/api/users/...` / `/api/instructor/...` |

---

## 3. How Mutations Update the UI Immediately

### A. Direct State Propagation (Server as Source of Truth)
- **Course Creation (`CourseCreationFlow.jsx`)**: Calls `onCourseCreated()`, which triggers `fetchInstructorData()` in `InstructorDashboard.jsx` to refresh `courses` and `stats`.
- **Course Details / Overview Update (`CourseManager.jsx`)**: Updates local `course` state and calls `onUpdateCourse(mergedCourse)` so `InstructorDashboard.jsx` updates `courses` and recalculates `stats` immediately.
- **Course Publish / Unpublish / Complete (`InstructorDashboard.jsx` + `CourseManager.jsx`)**:
  - `handlePublishToggle` sends `POST /api/courses/:courseId/publish`, updates `InstructorDashboard` state via `handleUpdateCourse(data.course)`, and **returns `data.course`**.
  - `CourseManager.jsx` awaits `onPublishToggle(...)` and merges the returned `updatedCourse` into its own local `course` state so the workspace header, Publish Status tab, and Completed read-only locks update immediately.

### B. Optimistic Updates with Rollback
- **Mark All Admin Messages Read (`InstructorDashboard.jsx`)**: Optimistically sets `unreadMessagesCount` to `0` and marks messages as read; if the `PATCH` fails, it restores the previous `unreadMessagesCount` and `adminMessages` and shows an error toast.
- **Mark All Notifications Read (`InstructorNotifications.jsx`)**: Optimistically sets `unreadCount` to `0` and marks notifications as read; if the `PATCH` fails, it restores the previous `unreadCount` and `notifications`.
- **Delete Admin Message (`InstructorDashboard.jsx`)**: Removes the message and decrements `unreadMessagesCount` on `res.ok && data.success`, or shows an error toast on failure.

---

## 4. Adding Future Instructor Features Safely

1. **Always return the updated record** from mutation handlers (e.g., `return data.course`) if both a parent list and a child detail view hold copies of the record.
2. **Always roll back optimistic updates** on `!res.ok` or network `catch` blocks.
3. **Avoid `window.location.reload()`**—update React state from the server response or re-fetch only the affected slice.
4. **Preserve Completed-course read-only guards** (`course.status === 'completed'`).
