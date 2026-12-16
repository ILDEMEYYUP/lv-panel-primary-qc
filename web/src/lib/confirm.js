import { showMessage } from '@siemens/ix-react';

// A question before an action that cannot be undone. Resolves true only for the confirming button;
// "Vazgeç" or closing the dialog resolves false.
export async function confirmAction({ title, message, okay, cancel = 'Vazgeç' }) {
  const event = await showMessage.warning(title, message, okay, cancel);
  return new Promise((resolve) => event.once((result) => resolve(result?.actionId === 'okay')));
}
