import { IxApplication, IxApplicationHeader, IxMenu, IxMenuItem } from '@siemens/ix-react';
import { iconHourglass, iconList, iconReportText, iconUpload } from '@siemens/ix-icons/icons';
import { useEffect, useState } from 'react';
import { Outlet, useLocation, useMatch, useNavigate } from 'react-router';
import { getPendingCount } from '../api/images.js';
import { onPendingChanged } from '../lib/pending.js';
import { panelPath, reportPath } from '../lib/routes.js';
import { loadLastPanel, saveLastPanel } from '../lib/storage.js';

export function AppShell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const workspaceMatch = useMatch('/orders/:orderNo/panels/:panelNo');
  const reportMatch = useMatch('/orders/:orderNo/report');
  const orderMatch = useMatch('/orders/:orderNo');

  // The workspace menu item reopens the last panel the operator worked on.
  const [lastPanel, setLastPanel] = useState(loadLastPanel);
  const orderNo = workspaceMatch?.params.orderNo;
  const panelNo = workspaceMatch?.params.panelNo;
  useEffect(() => {
    if (!orderNo || !panelNo) return;
    const panel = { orderNo, panelNo };
    setLastPanel(panel);
    saveLastPanel(panel);
  }, [orderNo, panelNo]);

  const reportOrderNo = reportMatch?.params.orderNo ?? orderMatch?.params.orderNo ?? lastPanel?.orderNo;

  // Pending badge: re-read on every navigation and whenever a screen reports a change.
  // A failed read just hides the badge; it must not block navigation.
  const [pendingCount, setPendingCount] = useState(0);
  useEffect(() => {
    const refresh = () =>
      getPendingCount()
        .then(({ count }) => setPendingCount(count))
        .catch(() => setPendingCount(0));
    refresh();
    return onPendingChanged(refresh);
  }, [pathname]);

  // Only the md breakpoint: the menu stays a narrow rail on every screen and, when expanded, opens over the
  // content instead of pushing it 240 px to the right (the lg default on wide screens).
  return (
    <IxApplication breakpoints={['md']}>
      <IxApplicationHeader slot="application-header" name="Pano Kalite Kontrol" />
      <IxMenu slot="menu">
        <IxMenuItem
          icon={iconList}
          label="Siparişler"
          active={pathname === '/orders' || !!orderMatch}
          onClick={() => navigate('/orders')}
        />
        <IxMenuItem
          icon={iconUpload}
          label="Çalışma alanı"
          active={!!workspaceMatch}
          disabled={!lastPanel}
          onClick={() => lastPanel && navigate(panelPath(lastPanel))}
        />
        <IxMenuItem
          icon={iconHourglass}
          label="Onay bekleyenler"
          notifications={pendingCount || undefined}
          active={pathname === '/pending'}
          onClick={() => navigate('/pending')}
        />
        <IxMenuItem
          icon={iconReportText}
          label="Raporlar"
          active={!!reportMatch}
          disabled={!reportOrderNo}
          onClick={() => reportOrderNo && navigate(reportPath(reportOrderNo))}
        />
      </IxMenu>
      <Outlet />
    </IxApplication>
  );
}

