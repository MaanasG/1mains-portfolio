const EASE = 0.12;
const SETTLE = 0.35;

function wheelPixels(event) {
  if (event.deltaMode === 1) return event.deltaY * 16;
  if (event.deltaMode === 2) return event.deltaY * window.innerHeight;
  return event.deltaY;
}

function maxScroll() {
  return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
}

function nestedCanScroll(target, deltaX, deltaY) {
  let node = target instanceof Element ? target : null;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = getComputedStyle(node);
    const canY = /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1;
    const canX = /(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1;
    if (canY && Math.abs(deltaY) >= Math.abs(deltaX)) {
      const top = node.scrollTop <= 0;
      const bottom = node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
      if ((deltaY < 0 && !top) || (deltaY > 0 && !bottom)) return true;
    }
    if (canX && Math.abs(deltaX) > Math.abs(deltaY)) {
      const left = node.scrollLeft <= 0;
      const right = node.scrollLeft + node.clientWidth >= node.scrollWidth - 1;
      if ((deltaX < 0 && !left) || (deltaX > 0 && !right)) return true;
    }
    node = node.parentElement;
  }
  return false;
}

function hashTarget(hash) {
  if (!hash || hash === "#") return 0;
  const id = decodeURIComponent(hash.slice(1));
  if (id === "top") return 0;
  const el = document.getElementById(id);
  if (!el) return null;
  const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
  return Math.max(0, Math.min(maxScroll(), el.getBoundingClientRect().top + window.scrollY - margin));
}

export function startSmoothScroll() {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const coarse = window.matchMedia("(pointer: coarse)");
  if (reduce.matches || coarse.matches) return () => {};

  const root = document.documentElement;
  root.classList.add("has-smooth-scroll");

  let target = window.scrollY;
  let current = window.scrollY;
  let raf = 0;

  const stop = () => {
    if (!raf) return;
    cancelAnimationFrame(raf);
    raf = 0;
  };

  const tick = () => {
    current += (target - current) * EASE;
    if (Math.abs(target - current) < SETTLE) {
      current = target;
      window.scrollTo(0, current);
      raf = 0;
      return;
    }
    window.scrollTo(0, current);
    raf = requestAnimationFrame(tick);
  };

  const go = (next) => {
    target = Math.max(0, Math.min(maxScroll(), next));
    if (!raf) raf = requestAnimationFrame(tick);
  };

  const onWheel = (event) => {
    if (event.ctrlKey || event.defaultPrevented) return;
    if (nestedCanScroll(event.target, event.deltaX, event.deltaY)) return;
    event.preventDefault();
    go(target + wheelPixels(event));
  };

  const onScroll = () => {
    if (raf) return;
    target = window.scrollY;
    current = window.scrollY;
  };

  const onClick = (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.("a[href^='#']");
    if (!link || link.target === "_blank") return;
    const next = hashTarget(link.getAttribute("href"));
    if (next == null) return;
    event.preventDefault();
    history.pushState(null, "", link.getAttribute("href"));
    go(next);
  };

  const onResize = () => {
    target = Math.max(0, Math.min(maxScroll(), target));
    current = window.scrollY;
  };

  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize);
  document.addEventListener("click", onClick);

  return () => {
    stop();
    root.classList.remove("has-smooth-scroll");
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("click", onClick);
  };
}
