import { IxIconButton, IxTypography } from '@siemens/ix-react';
import { iconFitToScreen, iconZoomIn, iconZoomOut } from '@siemens/ix-icons/icons';
import { useEffect, useRef, useState } from 'react';

const MAX_ZOOM = 8;
const CLICK_ZOOM = 3;
// A press that moves less than this is a click (zoom in), more is a drag (pan).
const DRAG_THRESHOLD_PX = 4;

// The selected photo, large, beside the fields. Zooming happens in place so the form stays visible:
// the operator reads the ID No line here while typing it on the right. A click zooms in on that point,
// the wheel zooms around the pointer, dragging pans, the buttons zoom from the centre and fit again.
export function PhotoViewer({ src, alt }) {
  const frame = useRef(null);
  const [natural, setNatural] = useState(null);
  const [view, setView] = useState(null);
  const drag = useRef(null);

  const fitView = (size = natural) => {
    const box = frame.current?.getBoundingClientRect();
    if (!size || !box?.width) return null;
    const scale = Math.min(box.width / size.width, box.height / size.height);
    return {
      scale,
      x: (box.width - size.width * scale) / 2,
      y: (box.height - size.height * scale) / 2,
    };
  };

  // Keeps the photo covering the frame when it is larger, centred when it is smaller.
  const clamp = ({ scale, x, y }) => {
    const box = frame.current.getBoundingClientRect();
    const axis = (pos, frameSize, imageSize) =>
      imageSize <= frameSize ? (frameSize - imageSize) / 2 : Math.min(0, Math.max(frameSize - imageSize, pos));
    return { scale, x: axis(x, box.width, natural.width * scale), y: axis(y, box.height, natural.height * scale) };
  };

  // Zoom to `scale` keeping the photo point under (px, py) — frame coordinates — where it is.
  const zoomAt = (current, scale, px, py) => {
    const fit = fitView();
    const next = Math.min(Math.max(scale, fit.scale), fit.scale * MAX_ZOOM);
    const ratio = next / current.scale;
    return clamp({ scale: next, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio });
  };

  useEffect(() => {
    setNatural(null);
    setView(null);
  }, [src]);

  // The wheel listener must not be passive: it prevents the page from scrolling while zooming.
  useEffect(() => {
    const el = frame.current;
    if (!el || !view) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      const box = el.getBoundingClientRect();
      setView((current) =>
        zoomAt(current, current.scale * Math.exp(-event.deltaY * 0.002), event.clientX - box.left, event.clientY - box.top),
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  if (!src) {
    return (
      <div className="photo-viewer empty">
        <IxTypography textColor="secondary">Fotoğraf seçilmedi</IxTypography>
      </div>
    );
  }

  const fit = view && fitView();
  const zoomed = view && fit && view.scale > fit.scale * 1.01;
  const zoomFromCentre = (factor) => {
    const box = frame.current.getBoundingClientRect();
    setView((current) => zoomAt(current, current.scale * factor, box.width / 2, box.height / 2));
  };

  const onPointerDown = (event) => {
    if (!view) return;
    frame.current.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startY: event.clientY, view, moved: false };
  };
  const onPointerMove = (event) => {
    const d = drag.current;
    if (!d) return;
    const dx = event.clientX - d.startX;
    const dy = event.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    d.moved = true;
    setView(clamp({ ...d.view, x: d.view.x + dx, y: d.view.y + dy }));
  };
  const onPointerUp = (event) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const box = frame.current.getBoundingClientRect();
    setView(zoomAt(view, zoomed ? view.scale * 1.5 : fit.scale * CLICK_ZOOM, event.clientX - box.left, event.clientY - box.top));
  };

  return (
    <div className="photo-viewer">
      <div
        ref={frame}
        className={`photo-viewer-frame${zoomed ? ' zoomed' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          onLoad={(event) => {
            const size = { width: event.target.naturalWidth, height: event.target.naturalHeight };
            setNatural(size);
            setView(fitView(size));
          }}
          style={
            view
              ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, visibility: 'visible' }
              : { visibility: 'hidden' }
          }
        />
      </div>
      <div className="photo-viewer-tools">
        <IxTypography format="body-sm" textColor="secondary">
          {zoomed ? 'Sürükleyerek kaydır · tekerlekle yakınlaştır' : 'Yakınlaştırmak için fotoğrafa tıkla'}
        </IxTypography>
        <span className="photo-viewer-buttons">
          <IxIconButton icon={iconZoomOut} variant="tertiary" aria-label="Uzaklaştır" disabled={!zoomed} onClick={() => zoomFromCentre(1 / 1.5)} />
          <IxIconButton icon={iconZoomIn} variant="tertiary" aria-label="Yakınlaştır" disabled={!view} onClick={() => zoomFromCentre(1.5)} />
          <IxIconButton icon={iconFitToScreen} variant="tertiary" aria-label="Sığdır" disabled={!zoomed} onClick={() => setView(fitView())} />
        </span>
      </div>
    </div>
  );
}
