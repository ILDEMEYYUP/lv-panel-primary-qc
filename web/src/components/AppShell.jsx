import { IxApplication, IxApplicationHeader, IxMenu, IxMenuItem } from '@siemens/ix-react';
import { iconHome, iconHourglass, iconList, iconUpload } from '@siemens/ix-icons/icons';
import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useMatch, useNavigate } from 'react-router';
import { getPendingCount } from '../api/images.js';
import { onPendingChanged } from '../lib/pending.js';
import { panelPath } from '../lib/routes.js';
import { loadLastPanel, saveLastPanel } from '../lib/storage.js';

export function AppShell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const workspaceMatch = useMatch('/orders/:orderNo/panels/:panelNo');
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

  // The side menu opens while the pointer is over it and closes when it leaves; it has no expand button.
  // The md breakpoint keeps it a narrow rail that opens over the content, so hovering never moves the page.
  const [hovered, setHovered] = useState(false);
  const menuRef = useRef(null);

  // iX offers no switch for the expand button at the top of the rail; it is hidden inside the menu's shadow root.
  useEffect(() => {
    let cancelled = false;
    customElements.whenDefined('ix-menu').then(() => {
      const root = menuRef.current?.shadowRoot;
      if (cancelled || !root) return;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('.menu-buttons { display: none; }');
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // The menu closes itself after an item is chosen: that ends the hover until the pointer comes back.
  function onExpandChange(event) {
    if (!event.detail) setHovered(false);
  }

  return (
    <IxApplication breakpoints={['md']}>
      <IxApplicationHeader slot="application-header" name="Pano Kalite Kontrol" />
      <IxMenu
        ref={menuRef}
        slot="menu"
        expand={hovered}
        onExpandChange={onExpandChange}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <IxMenuItem icon={iconHome} label="Ana sayfa" active={pathname === '/'} onClick={() => navigate('/')} />
        <IxMenuItem
          icon={iconList}
          label="Siparişler"
          active={pathname === '/orders' || !!orderMatch}
          // Orders and device search are one page with two tabs (OrdersPage).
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
      </IxMenu>
      <Outlet />
    </IxApplication>
  );
}

