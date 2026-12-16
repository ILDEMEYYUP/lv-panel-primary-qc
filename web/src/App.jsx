import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './components/AppShell.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { OrderPage } from './pages/OrderPage.jsx';
import { OrdersPage } from './pages/OrdersPage.jsx';
import { PendingPage } from './pages/PendingPage.jsx';
import { ReportPage } from './pages/ReportPage.jsx';
import { WorkspacePage } from './pages/WorkspacePage.jsx';

// Orders and panels are addressed by their numbers (orderNo / panelNo): that is how the
// API identifies them today, and how operators read them off the panel label.
export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<HomePage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="orders/:orderNo" element={<OrderPage />} />
          <Route path="orders/:orderNo/panels/:panelNo" element={<WorkspacePage />} />
          <Route path="orders/:orderNo/report" element={<ReportPage />} />
          <Route path="pending" element={<PendingPage />} />
          <Route path="devices" element={<DevicesRedirect />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

// Device search is the "Cihaz ara" tab of the orders page; the old /devices?q=…&type=… address keeps working.
function DevicesRedirect() {
  const { search } = useLocation();
  const query = new URLSearchParams(search);
  query.set('tab', 'devices');
  return <Navigate to={`/orders?${query}`} replace />;
}
