import { IxBreadcrumb, IxBreadcrumbItem } from '@siemens/ix-react';
import { useNavigate } from 'react-router';

// Siparişler › Sipariş › Pano: the order → panel → device hierarchy (§4.4), each level a link back.
// The last item is the current page. Items navigate on a native click, like the other ix items here.
export function PageBreadcrumb({ items }) {
  const navigate = useNavigate();
  return (
    <IxBreadcrumb className="page-breadcrumb" subtle>
      {items.map((item, index) => {
        const current = index === items.length - 1;
        return (
          <IxBreadcrumbItem
            key={item.label}
            breadcrumbKey={item.label}
            label={item.label}
            isCurrentPage={current}
            onClick={current ? undefined : () => navigate(item.to)}
          />
        );
      })}
    </IxBreadcrumb>
  );
}
