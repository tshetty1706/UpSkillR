import { QueryClient } from '@tanstack/react-query';
import { API_BASE, BACKEND_URL } from '../config/api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      gcTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1
    }
  }
});

// ─── Cold-Start Slow Request Observer (> 5s initial wake-up banner) ───
const coldStartListeners = new Set();
let activeSlowRequests = 0;

function emitColdStartState() {
  const isWakingUp = activeSlowRequests > 0;
  coldStartListeners.forEach((cb) => {
    try {
      cb(isWakingUp);
    } catch (_) {}
  });
}

export function subscribeColdStart(listener) {
  coldStartListeners.add(listener);
  listener(activeSlowRequests > 0);
  return () => {
    coldStartListeners.delete(listener);
  };
}

let warmUpFired = false;
export function warmUpBackend() {
  if (warmUpFired || typeof window === 'undefined') return;
  warmUpFired = true;
  const healthUrl = BACKEND_URL ? `${BACKEND_URL}/health` : '/health';
  fetch(healthUrl, { method: 'GET', credentials: 'omit', cache: 'no-store' }).catch(() => {});
}

export function getAuthHeaders() {
  const token = sessionStorage.getItem('upskillr_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Fetch wrapper with automatic >5s cold-start tracking + automatic 503 retry hint support.
 */
export async function trackedFetch(url, options = {}) {
  let markedSlow = false;
  const slowTimer = setTimeout(() => {
    markedSlow = true;
    activeSlowRequests += 1;
    emitColdStartState();
  }, 5000);

  try {
    let res = await fetch(url, {
      credentials: 'include',
      ...options
    });
    if (res.status === 503) {
      const retryAfterSec = Math.min(5, Math.max(1, Number(res.headers.get('Retry-After')) || 2));
      await new Promise((r) => setTimeout(r, retryAfterSec * 1000));
      res = await fetch(url, {
        credentials: 'include',
        ...options
      });
    }
    return res;
  } finally {
    clearTimeout(slowTimer);
    if (markedSlow) {
      activeSlowRequests = Math.max(0, activeSlowRequests - 1);
      emitColdStartState();
    }
  }
}

export async function prefetchCourseOverview(courseId) {
  if (!courseId) return;
  return queryClient.prefetchQuery({
    queryKey: ['course', 'publicOverview', String(courseId)],
    staleTime: 60 * 1000,
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/courses/public/${courseId}/overview`, {
        headers: getAuthHeaders()
      });
      if (!res.ok) throw new Error('Failed to prefetch course overview');
      return res.json();
    }
  });
}

export async function prefetchEnrolledCourseBundle(courseId) {
  if (!courseId) return;
  const token = sessionStorage.getItem('upskillr_token');
  if (!token) return;
  return queryClient.prefetchQuery({
    queryKey: ['course', 'overviewBundle', String(courseId)],
    staleTime: 45 * 1000,
    queryFn: async () => {
      const res = await fetch(`${API_BASE}/courses/${courseId}/overview-bundle`, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      if (!res.ok) throw new Error('Failed to prefetch course bundle');
      return res.json();
    }
  });
}

export async function fetchLessonContentApi(courseId, lessonId) {
  const res = await trackedFetch(`${API_BASE}/courses/${courseId}/lessons/${lessonId}/content`, {
    headers: getAuthHeaders()
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.message || 'Failed to load lesson content.');
  }
  return data.lesson;
}

export async function prefetchLessonContent(courseId, lessonId) {
  if (!courseId || !lessonId) return;
  return queryClient.prefetchQuery({
    queryKey: ['course', String(courseId), 'lessonContent', String(lessonId)],
    staleTime: 5 * 60 * 1000,
    queryFn: () => fetchLessonContentApi(courseId, lessonId)
  });
}
