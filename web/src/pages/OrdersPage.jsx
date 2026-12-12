import { IxButton, IxContent, IxContentHeader, IxInput, IxTypography } from '@siemens/ix-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { NotAvailable } from '../components/NotAvailable.jsx';
import { panelPath } from '../lib/routes.js';
import { loadLastPanel } from '../lib/storage.js';

export function OrdersPage() {
  const navigate = useNavigate();
  const [lastPanel] = useState(loadLastPanel);
  const [orderNo, setOrderNo] = useState('');
  const [panelNo, setPanelNo] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const order = orderNo.trim();
  const panel = panelNo.trim();

  function openPanel(event) {
    event.preventDefault();
    setSubmitted(true);
    if (order && panel) navigate(panelPath({ orderNo: order, panelNo: panel }));
  }

  return (
    <IxContent>
      <IxContentHeader slot="header" headerTitle="Siparişler" />

      {/* Until the order list exists, the operator opens a panel by the numbers on its label. */}
      <section className="card open-panel">
        <IxTypography format="h4">Panoya git</IxTypography>
        <IxTypography textColor="secondary">
          Pano etiketindeki sipariş ve pano numarasını gir. Sipariş ve pano ilk fotoğraf yüklendiğinde kaydedilir.
        </IxTypography>
        <form className="open-panel-form" onSubmit={openPanel} noValidate>
          <IxInput
            label="Sipariş no"
            placeholder="7024…"
            value={orderNo}
            required
            className={submitted && !order ? 'ix-invalid' : undefined}
            invalidText="Sipariş no gerekli"
            onValueChange={(e) => setOrderNo(e.detail)}
          />
          <IxInput
            label="Pano no"
            placeholder="11"
            value={panelNo}
            required
            className={submitted && !panel ? 'ix-invalid' : undefined}
            invalidText="Pano no gerekli"
            onValueChange={(e) => setPanelNo(e.detail)}
          />
          <IxButton type="submit">Çalışma alanını aç</IxButton>
        </form>
        {lastPanel && (
          <IxButton variant="tertiary" onClick={() => navigate(panelPath(lastPanel))}>
            Son açılan: Sipariş {lastPanel.orderNo} · Pano {lastPanel.panelNo}
          </IxButton>
        )}
      </section>

      <NotAvailable
        header="Sipariş listesi henüz hazır değil"
        description="Sipariş servisi eklendiğinde siparişler müşteri, pano tipi ve durumlarıyla burada listelenecek."
      />
    </IxContent>
  );
}
