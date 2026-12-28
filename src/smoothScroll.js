const FOLLOW = 8.4;
const SETTLE = 0.35;

function wheelPixels(event) {
  if (event.deltaMode === 1) return event.deltaY * 16;
  if (event.deltaMode === 2) return event.deltaY * window.innerHeight;
  return event.deltaY;
}

function maxScroll() {
  return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
}

function overflowY(node) {
  return /(auto|scroll)/.test(getComputedStyle(node).overflowY);
}

function nestedMax(node) {
  return Math.max(0, node.scrollHeight - node.clientHeight);
}

function verticalScroller(target) {
  let node = target instanceof Element ? target : null;
  while (node && node !== document.body && node !== document.documentElement) {
    if (overflowY(node) && node.scrollHeight > node.clientHeight + 1) return node;
    node = node.parentElement;
  }
  return null;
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

function follow(current, target, dt) {
  return current + (target - current) * (1 - Math.exp(-FOLLOW * dt));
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
  let last = 0;
  const nested = new Map();

  const stopPage = () => {
    if (!raf) return;
    cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };

  const tickPage = (now) => {
    const dt = last ? Math.min(0.034, (now - last) / 1000) : 1 / 60;
    last = now;
    current = follow(current, target, dt);
    if (Math.abs(target - current) < SETTLE) {
      current = target;
      window.scrollTo(0, current);
      raf = 0;
      last = 0;
      return;
    }
    window.scrollTo(0, current);
    raf = requestAnimationFrame(tickPage);
  };

  const go = (next) => {
    target = Math.max(0, Math.min(maxScroll(), next));
    if (!raf) raf = requestAnimationFrame(tickPage);
  };

  const nestedState = (node) => {
    let state = nested.get(node);
    if (state) return state;
    state = { target: node.scrollTop, current: node.scrollTop, raf: 0, last: 0 };
    nested.set(node, state);
    return state;
  };

  const tickNested = (node, state, now) => {
    const dt = state.last ? Math.min(0.034, (now - state.last) / 1000) : 1 / 60;
    state.last = now;
    state.current = follow(state.current, state.target, dt);
    if (Math.abs(state.target - state.current) < SETTLE) {
      state.current = state.target;
      node.scrollTop = state.current;
      state.raf = 0;
      state.last = 0;
      return;
    }
    node.scrollTop = state.current;
    state.raf = requestAnimationFrame((time) => tickNested(node, state, time));
  };

  const goNested = (node, next) => {
    const state = nestedState(node);
    state.target = Math.max(0, Math.min(nestedMax(node), next));
    if (!state.raf) state.raf = requestAnimationFrame((time) => tickNested(node, state, time));
  };

  const onWheel = (event) => {
    if (event.ctrlKey || event.defaultPrevented) return;
    const dy = wheelPixels(event);
    const scroller = Math.abs(dy) >= Math.abs(event.deltaX) ? verticalScroller(event.target) : null;
    if (scroller) {
      const state = nestedState(scroller);
      const max = nestedMax(scroller);
      const can = (dy < 0 && state.target > 0.5) || (dy > 0 && state.target < max - 0.5);
      if (can) {
        event.preventDefault();
        goNested(scroller, state.target + dy);
        return;
      }
    }
    if (nestedCanScroll(event.target, event.deltaX, event.deltaY)) return;
    event.preventDefault();
    go(target + dy);
  };

  const onScroll = () => {
    if (raf) return;
    target = window.scrollY;
    current = window.scrollY;
  };

  const onNestedScroll = (event) => {
    const node = event.target;
    if (!(node instanceof Element)) return;
    const state = nested.get(node);
    if (!state || state.raf) return;
    state.target = node.scrollTop;
    state.current = node.scrollTop;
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
    nested.forEach((state, node) => {
      if (!node.isConnected) {
        if (state.raf) cancelAnimationFrame(state.raf);
        nested.delete(node);
        return;
      }
      state.target = Math.max(0, Math.min(nestedMax(node), state.target));
      state.current = node.scrollTop;
    });
  };

  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize);
  document.addEventListener("scroll", onNestedScroll, { passive: true, capture: true });
  document.addEventListener("click", onClick);

  return () => {
    stopPage();
    nested.forEach((state) => {
      if (state.raf) cancelAnimationFrame(state.raf);
    });
    nested.clear();
    root.classList.remove("has-smooth-scroll");
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("scroll", onNestedScroll, { capture: true });
    document.removeEventListener("click", onClick);
  };
}
