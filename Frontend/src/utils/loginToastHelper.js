const STORAGE_KEY_PREFIX = 'upskillr_login_toast_date_';
export const DAILY_LOGIN_TOAST_MESSAGE = '🎉 You earned +1 point for logging in today!';

/**
 * Formats a Date into the user's local calendar date string (YYYY-MM-DD).
 *
 * @param {Date} [date=new Date()]
 * @returns {string}
 */
export const getLocalCalendarDateKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Shows the "+1 point for logging in today" toast strictly once per local calendar day
 * after a learner successfully authenticates. Stores only the local calendar date in
 * localStorage and never triggers any backend point award or database write.
 *
 * @param {Object|null} user
 * @param {Object|null} toastApi
 * @param {Date} [now=new Date()]
 * @returns {boolean} True if the toast was triggered
 */
export const showDailyLoginToastOnce = (user, toastApi, now = new Date()) => {
  if (!user || user.role !== 'learner' || !toastApi || typeof toastApi.success !== 'function') {
    return false;
  }

  const userIdentifier = String(user._id || user.id || user.email || 'learner').trim().toLowerCase();
  const storageKey = `${STORAGE_KEY_PREFIX}${userIdentifier}`;
  const todayKey = getLocalCalendarDateKey(now);

  try {
    const lastShownDate = localStorage.getItem(storageKey);
    if (lastShownDate === todayKey) {
      return false;
    }
    localStorage.setItem(storageKey, todayKey);
  } catch {
    // Proceed cleanly if localStorage is blocked; ToastContext active deduplication still prevents doubles
  }

  toastApi.success(DAILY_LOGIN_TOAST_MESSAGE);
  return true;
};
