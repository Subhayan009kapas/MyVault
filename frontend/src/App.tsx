import { Navigate, Route, Routes } from "react-router-dom";
import { AuthPage } from "./pages/AuthPage";
import { VaultPage } from "./pages/VaultPage";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<AuthPage />} />
      <Route path="/vault" element={<VaultPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
