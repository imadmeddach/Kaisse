import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuthStore } from './store/useAuthStore';
import { LoginPage } from './pages/LoginPage';
import { PosPage } from './pages/pos/PosPage';
import { ManagerLayout } from './pages/manager/ManagerLayout';
import { ManagerLivePage } from './pages/manager/ManagerLivePage';
import { ManagerShiftsPage } from './pages/manager/ManagerShiftsPage';
import { ManagerOrdersPage } from './pages/manager/ManagerOrdersPage';
import { ManagerSettingsPage } from './pages/manager/ManagerSettingsPage';
import { MenuPage } from './pages/admin/MenuPage';
import { CustomersPage } from './pages/admin/CustomersPage';
import { UsersPage } from './pages/admin/UsersPage';
import { AuditLogsPage } from './pages/admin/AuditLogsPage';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const token = useAuthStore((s) => s.token);
  if (!token) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireSupervisor({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'cashier') return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/"
          element={
            <RequireAuth>
              <PosPage />
            </RequireAuth>
          }
        />
        <Route
          path="/manager"
          element={
            <RequireAuth>
              <RequireSupervisor>
                <ManagerLayout />
              </RequireSupervisor>
            </RequireAuth>
          }
        >
          <Route index element={<ManagerLivePage />} />
          <Route path="shifts" element={<ManagerShiftsPage />} />
          <Route path="orders" element={<ManagerOrdersPage />} />
          <Route path="menu" element={<MenuPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="audit" element={<AuditLogsPage />} />
          <Route path="settings" element={<ManagerSettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
