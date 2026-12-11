import { ComingSoonPage } from "../features/coming-soon/ComingSoonPage";
import { HomePage } from "../features/home/HomePage";
import { VideoRankingPage } from "../features/video-ranking/VideoRankingPage";
import { AppShell } from "./AppShell";
import { getNavItemById } from "./navigation";
import { useAppNavigation } from "./useAppNavigation";

export function App() {
  const { activeRoute, navigate, goHome } = useAppNavigation("home");

  const renderContent = () => {
    if (activeRoute === "home") {
      return <HomePage onNavigate={navigate} />;
    }

    if (activeRoute === "video-ranking") {
      return <VideoRankingPage />;
    }

    const activeItem = getNavItemById(activeRoute);
    return <ComingSoonPage item={activeItem} onBackHome={goHome} onNavigate={navigate} />;
  };

  return (
    <AppShell activeRoute={activeRoute} onNavigate={navigate}>
      {renderContent()}
    </AppShell>
  );
}
