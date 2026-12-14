import { IxTypography } from '@siemens/ix-react';

// The workspace reads as three steps: upload, check, the devices that result. Each step says in one
// sentence what it is for, so someone new to the page knows why each part is there.
export function StepHeader({ step, title, description, children }) {
  return (
    <header className="step-header">
      <div className="step-title">
        <IxTypography format="h4">
          {step} · {title}
        </IxTypography>
        {children}
      </div>
      <IxTypography format="body" textColor="secondary">
        {description}
      </IxTypography>
    </header>
  );
}
