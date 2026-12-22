import { BrowserRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { RadioProvider } from "@/hooks/useRadio";
import RadioPage from "./pages/RadioPage";
import AdminPage from "./pages/AdminPage";
import SongPage from "./pages/SongPage";
import WorkoutMusicPage from "./pages/WorkoutMusicPage";
import NotFound from "./pages/NotFound";
import GlobalPlayer from "./components/GlobalPlayer";

const queryClient = new QueryClient();

const App = () => {
  return (
    <QueryClientProvider client={queryClient}>
    <RadioProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<RadioPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/admin/workout-music" element={<WorkoutMusicPage />} />
          <Route path="/song/:id" element={<SongPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        <GlobalPlayer />
        <Toaster />
      </BrowserRouter>
    </RadioProvider>
    </QueryClientProvider>
  );
};

export default App;
