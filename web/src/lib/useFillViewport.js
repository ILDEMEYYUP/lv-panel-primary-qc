import { useLayoutEffect } from 'react';

// Sets --fill-height on the element: the room from its top to the bottom of the page's scroll area (ix-content),
// so a layout can be exactly as tall as what is visible and scroll inside instead of making the page scroll.
// It follows everything that moves the element: a resized window, and the elements above it growing or
// shrinking (a message bar appearing, a table opening).
export function useFillViewport(ref) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const scroller = scrollParent(element);

    const update = () => {
      const bottom = scroller ? scroller.getBoundingClientRect().bottom - paddingBottom(scroller) : window.innerHeight;
      // The top as it is with the page scrolled to the start, so scrolling does not change the height.
      const top = element.getBoundingClientRect().top + (scroller?.scrollTop ?? 0);
      element.style.setProperty('--fill-height', `${Math.max(0, Math.floor(bottom - top))}px`);
    };

    const resize = new ResizeObserver(update);
    const observeAbove = () => {
      resize.disconnect();
      if (scroller) resize.observe(scroller);
      for (let sibling = element.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        resize.observe(sibling);
      }
    };
    // Message bars come and go above the element.
    const children = new MutationObserver(() => {
      observeAbove();
      update();
    });
    observeAbove();
    if (element.parentElement) children.observe(element.parentElement, { childList: true });
    window.addEventListener('resize', update);
    update();
    return () => {
      resize.disconnect();
      children.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [ref]);
}

// The nearest ancestor that scrolls, crossing shadow roots (ix-content scrolls inside its own shadow root).
function scrollParent(element) {
  for (let node = parentOf(element); node; node = parentOf(node)) {
    if (!(node instanceof Element)) continue;
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

function parentOf(node) {
  if (node.assignedSlot) return node.assignedSlot;
  if (node.parentNode instanceof ShadowRoot) return node.parentNode.host;
  return node.parentNode;
}

function paddingBottom(element) {
  return parseFloat(getComputedStyle(element).paddingBottom) || 0;
}
