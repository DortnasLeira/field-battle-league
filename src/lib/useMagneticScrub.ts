import { useEffect, useRef } from "react";

type Bounds = number[];
type Detent = { item: HTMLElement; bounds: Bounds; x: number; y: number };

const stiffness = 520;
const damping = 34;
const mass = 0.78;
const magnetRadius = 26;
const magnetPull = 0.28;
const flickFactor = 120; // Velocity is measured in pixels per millisecond.

export function useMagneticScrub<T extends HTMLElement>(mode: "tabs" | "menu") {
  const ref = useRef<T>(null);

  useEffect(() => {
    const track = ref.current;
    const thumb = track?.querySelector<HTMLElement>(":scope > .magnetic-thumb");
    if (!track || !thumb) return;
    const itemSelector = mode === "menu" ? "a[href]" : '[role="tab"]:not(:disabled)';
    const selectedSelector = mode === "menu" ? '[aria-current="page"]' : '[aria-selected="true"]';
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

    let target: Bounds | undefined;
    let position: Bounds | undefined;
    let speed = [0, 0, 0, 0];
    let frame = 0;
    let lastFrame = 0;
    let suppressClickUntil = 0;
    let gesture: { id: number; x: number; y: number; lastX: number; time: number; velocity: number; active: boolean } | undefined;

    function paint(bounds: Bounds, moving = 0) {
      const [x, y, width, height] = bounds;
      const stretch = Math.min(Math.abs(moving) / 6000, 0.12);
      thumb!.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${1 + stretch}, ${mode === "tabs" ? 1 - stretch / 2 : 1})`;
      thumb!.style.width = `${Math.max(0, width)}px`;
      thumb!.style.height = `${Math.max(0, height)}px`;
    }

    function animate(now: number) {
      frame = 0;
      if (!target || !position) return;
      const elapsed = Math.min((now - lastFrame) / 1000, 1 / 30);
      lastFrame = now;
      const steps = Math.max(1, Math.ceil(elapsed / 0.008));
      const dt = elapsed / steps;
      for (let step = 0; step < steps; step++) {
        position = position.map((value, i) => {
          speed[i] += ((target![i] - value) * stiffness - speed[i] * damping) / mass * dt;
          return value + speed[i] * dt;
        });
      }
      if (position.every((value, i) => Math.abs(target![i] - value) < 0.25 && Math.abs(speed[i]) < 2)) {
        position = [...target];
        speed = [0, 0, 0, 0];
        paint(position);
      } else {
        paint(position, speed[0]);
        frame = requestAnimationFrame(animate);
      }
    }

    function moveTo(bounds: Bounds, instant = false) {
      if (!instant && target?.every((value, i) => value === bounds[i])) return;
      target = bounds;
      if (!position || instant || reducedMotion.matches) {
        cancelAnimationFrame(frame);
        frame = 0;
        position = [...bounds];
        speed = [0, 0, 0, 0];
        paint(position);
      } else if (!frame) {
        lastFrame = performance.now();
        frame = requestAnimationFrame(animate);
      }
    }

    function measure() {
      const origin = track!.getBoundingClientRect();
      if (!origin.width || !origin.height) return { origin, detents: [] };
      const detents: Detent[] = [];
      for (const item of track!.querySelectorAll<HTMLElement>(itemSelector)) {
        const box = item.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        const x = box.left - origin.left - track!.clientLeft;
        const y = box.top - origin.top - track!.clientTop;
        const bounds = mode === "menu"
          ? [x + 8, y + box.height - 5, box.width - 16, 3]
          : [x, y, box.width, box.height];
        detents.push({ item, bounds, x: x + box.width / 2, y: y + box.height / 2 });
      }
      return { origin, detents };
    }

    function sync(instant = false) {
      if (gesture?.active) return;
      const selected = measure().detents.find(({ item }) => item.matches(selectedSelector));
      track!.toggleAttribute("data-scrub-ready", !!selected);
      if (selected) moveTo(selected.bounds, instant);
      else {
        position = target = undefined;
        speed = [0, 0, 0, 0];
      }
    }

    function nearest(detents: Detent[], x: number, y: number) {
      return detents.reduce<{ detent?: Detent; distance: number }>((best, detent) => {
        const distance = Math.hypot(detent.x - x, detent.y - y);
        return distance < best.distance ? { detent, distance } : best;
      }, { distance: Infinity });
    }

    function start(event: PointerEvent) {
      if (!event.isPrimary || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || gesture) return;
      suppressClickUntil = 0;
      const item = (event.target as Element).closest(itemSelector);
      if (!item || !track!.contains(item) || (mode === "tabs" && !item.matches(selectedSelector))) return;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, time: event.timeStamp, velocity: 0, active: false };
    }

    function move(event: PointerEvent) {
      if (!gesture || event.pointerId !== gesture.id) return;
      if (!gesture.active) {
        if (Math.abs(event.clientX - gesture.x) < 7) return;
        gesture.active = true;
        track!.setPointerCapture(event.pointerId);
        track!.setAttribute("data-scrubbing", "");
      }
      event.preventDefault();
      gesture.velocity = (event.clientX - gesture.lastX) / Math.max(1, event.timeStamp - gesture.time);
      gesture.lastX = event.clientX;
      gesture.time = event.timeStamp;

      if (mode === "menu") {
        const viewport = track!.parentElement!;
        const visible = viewport.getBoundingClientRect();
        if (event.clientX >= visible.right - 18) viewport.scrollLeft += 16;
        if (event.clientX <= visible.left + 18) viewport.scrollLeft -= 16;
      }

      const { origin, detents } = measure();
      if (detents.length < 2) return;
      const x = event.clientX - origin.left - track!.clientLeft;
      const y = event.clientY - origin.top - track!.clientTop;
      const { detent, distance } = nearest(detents, x, y);
      if (!detent) return;
      const magnetic = distance < magnetRadius;
      track!.toggleAttribute("data-scrub-detent", magnetic);
      const left = detent.bounds[0] + (x - detent.x) * (magnetic ? 1 - magnetPull : 1);
      const maxLeft = Math.max(0, track!.clientWidth - detent.bounds[2]);
      moveTo([Math.max(0, Math.min(left, maxLeft)), ...detent.bounds.slice(1)]);
    }

    function finish(event: PointerEvent) {
      if (event.type === "lostpointercapture" && event.target !== track) return;
      if (!gesture || event.pointerId !== gesture.id) return;
      const completed = gesture;
      gesture = undefined;
      track!.removeAttribute("data-scrubbing");
      track!.removeAttribute("data-scrub-detent");
      if (track!.hasPointerCapture(event.pointerId)) track!.releasePointerCapture(event.pointerId);
      if (completed.active) suppressClickUntil = performance.now() + 400;
      if (completed.active && event.type === "pointerup") {
        const { origin, detents } = measure();
        const velocity = event.timeStamp - completed.time < 80 ? completed.velocity : 0;
        const projection = Math.max(-160, Math.min(160, velocity * flickFactor));
        const x = event.clientX - origin.left - track!.clientLeft + projection;
        const y = event.clientY - origin.top - track!.clientTop;
        const { detent } = nearest(detents, x, y);
        if (detent && !detent.item.matches(selectedSelector)) {
          moveTo(detent.bounds);
          if (mode === "menu") detent.item.click();
          else detent.item.focus({ preventScroll: true });
          return;
        }
      }
      sync();
    }

    function blockDragClick(event: MouseEvent) {
      if (!event.detail || performance.now() > suppressClickUntil) return;
      suppressClickUntil = 0;
      event.preventDefault();
      event.stopPropagation();
    }

    function keydown(event: KeyboardEvent) {
      const items = measure().detents.map(({ item }) => item);
      const index = items.indexOf(event.target as HTMLElement);
      if (index < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      let nextIndex: number;
      switch (event.key) {
        case "Home": nextIndex = 0; break;
        case "End": nextIndex = items.length - 1; break;
        case "ArrowUp":
        case "ArrowLeft": nextIndex = (index - 1 + items.length) % items.length; break;
        case "ArrowDown":
        case "ArrowRight": nextIndex = (index + 1) % items.length; break;
        default: return;
      }
      event.preventDefault();
      items[nextIndex].focus();
    }

    const resize = new ResizeObserver(() => sync(!position));
    resize.observe(track);
    let observedItems = new Set<Element>();
    function observeItems() {
      const items = new Set(track!.querySelectorAll(itemSelector));
      for (const item of observedItems) if (!items.has(item)) resize.unobserve(item);
      for (const item of items) if (!observedItems.has(item)) resize.observe(item);
      observedItems = items;
      sync();
    }
    const mutations = new MutationObserver(observeItems);
    mutations.observe(track, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ["aria-current", "aria-selected", "disabled"],
    });
    const theme = new MutationObserver(() => sync(true));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const onMotionChange = () => sync(true);
    reducedMotion.addEventListener("change", onMotionChange);
    track.addEventListener("pointerdown", start);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    track.addEventListener("lostpointercapture", finish);
    track.addEventListener("click", blockDragClick, true);
    if (mode === "menu") track.addEventListener("keydown", keydown);
    observeItems();

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      theme.disconnect();
      reducedMotion.removeEventListener("change", onMotionChange);
      track.removeEventListener("pointerdown", start);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      track.removeEventListener("lostpointercapture", finish);
      track.removeEventListener("click", blockDragClick, true);
      track.removeEventListener("keydown", keydown);
    };
  }, [mode]);

  return ref;
}
