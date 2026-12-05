import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { FullScreenLoader } from '../components/common/FullScreenLoader/FullScreenLoader';
import {
  NavigationLoadingContext,
  shouldShowTransitionLoaderForPath
} from './useNavigationLoading';

const LOADER_DELAY_MS = 300;

export const NavigationLoadingProvider = ({ children }) => {
  const [activeSources, setActiveSources] = useState(() => new Set());
  const [visibleLoading, setVisibleLoading] = useState(false);
  const routeTimerRef = useRef(null);
  const watchdogTimerRef = useRef(null);
  const delayTimerRef = useRef(null);

  const setSourceLoading = useCallback((sourceKey, isLoading) => {
    if (!sourceKey) return;
    setActiveSources((prev) => {
      const hasKey = prev.has(sourceKey);
      if (isLoading && hasKey) return prev;
      if (!isLoading && !hasKey) return prev;
      const next = new Set(prev);
      if (isLoading) {
        next.add(sourceKey);
      } else {
        next.delete(sourceKey);
      }
      return next;
    });
  }, []);

  const clearRouteTransition = useCallback(() => {
    if (routeTimerRef.current) {
      clearTimeout(routeTimerRef.current);
      routeTimerRef.current = null;
    }
    if (watchdogTimerRef.current) {
      clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
    setSourceLoading('route-transition', false);
  }, [setSourceLoading]);

  /**
   * Immediately shows the loading screen when navigation begins,
   * then hands off cleanly once the destination route mounts and tracks its own data-fetching state.
   */
  const beginNavigation = useCallback((targetPath = '') => {
    if (targetPath && !shouldShowTransitionLoaderForPath(targetPath)) {
      return;
    }

    setSourceLoading('route-transition', true);

    if (routeTimerRef.current) clearTimeout(routeTimerRef.current);
    if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);

    // Release route-transition after React commits the destination route;
    // any page actively fetching data keeps the loader alive via usePageLoading().
    routeTimerRef.current = setTimeout(() => {
      setSourceLoading('route-transition', false);
      routeTimerRef.current = null;
    }, 140);

    // Failsafe watchdog so route-transition can never linger if navigation aborts
    watchdogTimerRef.current = setTimeout(() => {
      setSourceLoading('route-transition', false);
      watchdogTimerRef.current = null;
    }, 10000);
  }, [setSourceLoading]);

  useEffect(() => {
    return () => {
      if (routeTimerRef.current) clearTimeout(routeTimerRef.current);
      if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);
      if (delayTimerRef.current) clearTimeout(delayTimerRef.current);
    };
  }, []);

  const isLoading = activeSources.size > 0;

  useEffect(() => {
    if (isLoading) {
      if (!delayTimerRef.current && !visibleLoading) {
        delayTimerRef.current = setTimeout(() => {
          delayTimerRef.current = null;
          setVisibleLoading(true);
        }, LOADER_DELAY_MS);
      }
    } else {
      if (delayTimerRef.current) {
        clearTimeout(delayTimerRef.current);
        delayTimerRef.current = null;
      }
      setVisibleLoading(false);
    }
  }, [isLoading, visibleLoading]);

  const value = useMemo(
    () => ({
      isLoading,
      setSourceLoading,
      beginNavigation,
      clearRouteTransition
    }),
    [isLoading, setSourceLoading, beginNavigation, clearRouteTransition]
  );

  return (
    <NavigationLoadingContext.Provider value={value}>
      {children}
      <FullScreenLoader isVisible={visibleLoading} />
    </NavigationLoadingContext.Provider>
  );
};

export default NavigationLoadingProvider;
