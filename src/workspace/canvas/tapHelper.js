/**
 * Touch-friendly tap helper for D3 SVG elements inside a `d3.zoom()` container.
 *
 * Why this is needed:
 * `d3.zoom()` attaches `touchstart` / `touchend` listeners on the root `<svg>` and calls
 * `event.preventDefault()` to inhibit page scroll/pinch, which suppresses synthetic `click`
 * events on child SVG nodes in iOS Safari and mobile Chrome.
 *
 * `bindTapOrClick` recognizes a single-finger touch tap (`< 10px` movement, `< 600ms`) via
 * Pointer Events while preserving normal `click` events for desktop mice, keyboard, and
 * Playwright E2E tests, deduplicating any browser that fires both.
 */

const TAP_MAX_DISTANCE_PX = 10;
const TAP_MAX_DURATION_MS = 600;
const SYNTHETIC_CLICK_DEDUP_MS = 450;

export function bindTapOrClick(selection, handler) {
  let activePointers = new Set();
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let trackedId = null;
  let multiTouch = false;
  let lastTouchTapTime = 0;

  selection
    .on('pointerdown.cgratap', function onPointerDown(event) {
      if (event.pointerType !== 'touch') return;
      activePointers.add(event.pointerId);
      if (activePointers.size > 1) {
        multiTouch = true;
        trackedId = null;
        return;
      }
      multiTouch = false;
      trackedId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      startTime = Date.now();
    })
    .on('pointercancel.cgratap', function onPointerCancel(event) {
      activePointers.delete(event.pointerId);
      if (activePointers.size === 0) {
        trackedId = null;
        multiTouch = false;
      }
    })
    .on('pointerup.cgratap', function onPointerUp(event, datum) {
      if (event.pointerType !== 'touch') return;
      const wasTracked = trackedId === event.pointerId && !multiTouch && activePointers.size <= 1;
      activePointers.delete(event.pointerId);
      if (activePointers.size === 0) {
        trackedId = null;
        multiTouch = false;
      }
      if (!wasTracked) return;

      const dist = Math.hypot(event.clientX - startX, event.clientY - startY);
      const elapsed = Date.now() - startTime;
      if (dist <= TAP_MAX_DISTANCE_PX && elapsed <= TAP_MAX_DURATION_MS) {
        lastTouchTapTime = Date.now();
        event._cgraTapHandled = true;
        handler.call(this, event, datum);
      }
    })
    .on('click', function onClick(event, datum) {
      if (Date.now() - lastTouchTapTime < SYNTHETIC_CLICK_DEDUP_MS) {
        event.stopPropagation();
        return;
      }
      handler.call(this, event, datum);
    });

  return selection;
}

export function bindBackgroundTapOrClick(svgSelection, svgElement, handler) {
  let activePointers = new Set();
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let trackedId = null;
  let multiTouch = false;
  let lastTouchTapTime = 0;

  svgSelection
    .on('pointerdown.cgrabgtap', (event) => {
      if (event.pointerType !== 'touch') return;
      activePointers.add(event.pointerId);
      if (activePointers.size > 1) {
        multiTouch = true;
        trackedId = null;
        return;
      }
      multiTouch = false;
      trackedId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      startTime = Date.now();
    })
    .on('pointercancel.cgrabgtap', (event) => {
      activePointers.delete(event.pointerId);
      if (activePointers.size === 0) {
        trackedId = null;
        multiTouch = false;
      }
    })
    .on('pointerup.cgrabgtap', (event) => {
      if (event.pointerType !== 'touch') return;
      const wasTracked = trackedId === event.pointerId && !multiTouch && activePointers.size <= 1;
      activePointers.delete(event.pointerId);
      if (activePointers.size === 0) {
        trackedId = null;
        multiTouch = false;
      }
      if (!wasTracked || event._cgraTapHandled) return;
      if (event.target !== svgElement) return;

      const dist = Math.hypot(event.clientX - startX, event.clientY - startY);
      const elapsed = Date.now() - startTime;
      if (dist <= TAP_MAX_DISTANCE_PX && elapsed <= TAP_MAX_DURATION_MS) {
        lastTouchTapTime = Date.now();
        handler(event);
      }
    })
    .on('click', (event) => {
      if (Date.now() - lastTouchTapTime < SYNTHETIC_CLICK_DEDUP_MS) return;
      if (event.defaultPrevented || event._cgraTapHandled) return;
      handler(event);
    });
}
