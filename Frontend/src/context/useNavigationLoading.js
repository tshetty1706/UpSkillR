import { createContext, useContext, useLayoutEffect } from 'react';

export const NavigationLoadingContext = createContext(null);

const LEARNER_LOADING_ROUTE_PATTERNS = [
  /^\/learn(\/|$)/i,
  /^\/courses\/[^/]+/i,
  /^\/course\/[^/]+/i,
  /^\/learner(\/|$)/i,
  /^\/dashboard(\/|$)/i,
  /^\/quiz\//i,
  /^\/assessment\//i
];

export const shouldShowTransitionLoaderForPath = (path = '') => {
  if (!path || typeof path !== 'string') return false;
  const cleanPath = path.split('?')[0].split('#')[0];
  return LEARNER_LOADING_ROUTE_PATTERNS.some((re) => re.test(cleanPath));
};

export const useNavigationLoading = () => {
  return useContext(NavigationLoadingContext);
};

/**
 * Connects a page's real data-fetching loading state directly to the FullScreenLoader.
 * Uses useLayoutEffect so handoff on route mount happens synchronously before paint,
 * and guarantees cleanup on completion, error, or unmount.
 */
export const usePageLoading = (isBusy, sourceKey) => {
  const ctx = useNavigationLoading();
  const setSourceLoading = ctx?.setSourceLoading;

  useLayoutEffect(() => {
    if (!setSourceLoading || !sourceKey) return undefined;
    setSourceLoading(sourceKey, Boolean(isBusy));
    return () => {
      setSourceLoading(sourceKey, false);
    };
  }, [setSourceLoading, sourceKey, isBusy]);
};
