import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Home } from "./pages/Home";
import { Play } from "./pages/Play";

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-[var(--loopa-vh,100dvh)] h-[var(--loopa-vh,100dvh)]">
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/solo" element={<Play solo />} />
        <Route path="/room/:code" element={<Play />} />
        <Route path="/room/:code/tv" element={<Play tv />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </div>
    </BrowserRouter>
  );
}
