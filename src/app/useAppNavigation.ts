import { useCallback, useEffect, useState } from "react";
import { isAppRouteId, type AppRouteId } from "./navigation";

export interface AppNavigation {
  activeRoute: AppRouteId;
  navigate: (route: AppRouteId) => void;
  goHome: () => void;
}

function readRouteFromHash(fallback: AppRouteId): AppRouteId {
  const raw = window.location.hash.replace(/^#\/?/, "").trim();
  if (raw && isAppRouteId(raw)) {
    return raw;
  }
  return fallback;
}

export function useAppNavigation(initialRoute: AppRouteId = "home"): AppNavigation {
  const [activeRoute, setActiveRoute] = useState<AppRouteId>(() =>
    readRouteFromHash(initialRoute),
  );

  useEffect(() => {
    const handleHashChange = () => {
      setActiveRoute(readRouteFromHash(initialRoute));
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [initialRoute]);

  const navigate = useCallback((route: AppRouteId) => {
    setActiveRoute(route);
    const nextHash = `#${route}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, "", nextHash);
    }
  }, []);

  const goHome = useCallback(() => {
    navigate("home");
  }, [navigate]);

  return {
    activeRoute,
    navigate,
    goHome,
  };
}
