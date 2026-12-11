import { ComingSoonPage } from "../features/coming-soon/ComingSoonPage";
import { HomePage } from "../features/home/HomePage";
import { LibraryPage } from "../features/projects/LibraryPage";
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

    if (activeRoute === "library") {
      return <LibraryPage onOpenProjectWorkspace={() => navigate("video-ranking")} />;
    }

    if (activeRoute === "video-ranking") {
      return <VideoRankingPage onNavigate={navigate} />;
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
