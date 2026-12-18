/**
 * Centralized authentication session & protected-route helpers.
 */

export const getRoleDashboardPath = (user) => {
  if (!user) return '/login';
  if (user.role === 'admin') return '/admin';
  if (user.role === 'instructor') {
    if (user.accountStatus === 'paused') return '/instructor/paused';
    if (user.applicationStatus === 'approved') return '/instructor/dashboard';
    return '/instructor/application';
  }
  return '/learner/dashboard';
};

export const isProtectedPath = (rawPathname = '') => {
  const path = String(rawPathname || '')
    .toLowerCase()
    .split('?')[0]
    .split('#')[0];

  return (
    path === '/dashboard' ||
    path === '/profile' ||
    path === '/settings' ||
    path === '/learner' ||
    path.startsWith('/learner/') ||
    path === '/instructor' ||
    path.startsWith('/instructor/') ||
    path === '/admin' ||
    path.startsWith('/admin/') ||
    path.startsWith('/my-learning/') ||
    path.startsWith('/learn/') ||
    path.startsWith('/quiz/') ||
    path.startsWith('/assessment/') ||
    path.startsWith('/contest/')
  );
};

export const clearAuthSession = ({ accountDeleted = false } = {}) => {
  try {
    const sessionKeysToRemove = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith('upskillr_')) {
        sessionKeysToRemove.push(key);
      }
    }
    sessionKeysToRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch (e) {}

  try {
    localStorage.removeItem('upskillr_token');
    localStorage.removeItem('upskillr_user');
    localStorage.removeItem('upskillr_redirect_after_login');
    localStorage.removeItem('upskillr_course_return_url');
  } catch (e) {}

  window.dispatchEvent(
    new CustomEvent('upskillr_auth_invalidated', { detail: { accountDeleted } })
  );
  window.dispatchEvent(new Event('upskillr_user_updated'));
};
