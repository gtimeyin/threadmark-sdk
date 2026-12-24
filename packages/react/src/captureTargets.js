export function createScreenshotTargetDescriptor(rect, { route = "/", windowRef = window } = {}) {
  const width = Math.max(1, windowRef.innerWidth);
  const height = Math.max(1, windowRef.innerHeight);
  const bounds = {
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
  return {
    kind: "screenshot",
    tagName: "html",
    role: "img",
    accessibleName: "Selected screenshot area",
    visibleText: "",
    bounds,
    viewportBounds: bounds,
    pageBounds: {
      ...bounds,
      x: Math.round(rect.left + windowRef.scrollX),
      y: Math.round(rect.top + windowRef.scrollY),
    },
    normalizedBounds: {
      x: rect.left / width,
      y: rect.top / height,
      width: rect.width / width,
      height: rect.height / height,
    },
    viewport: {
      width,
      height,
      scrollX: Math.round(windowRef.scrollX),
      scrollY: Math.round(windowRef.scrollY),
      devicePixelRatio: Number(windowRef.devicePixelRatio) || 1,
      visualScale: Number(windowRef.visualViewport?.scale) || 1,
    },
    locatorCandidates: { stableId: null, id: null, domPath: "" },
    route,
    capturedAt: new Date().toISOString(),
  };
}

export function createInteractionPageTarget({ route = "/", windowRef = window } = {}) {
  const width = Math.max(1, windowRef.innerWidth);
  const height = Math.max(1, windowRef.innerHeight);
  return {
    tagName: "html",
    role: "document",
    accessibleName: "Page interaction",
    visibleText: "",
    bounds: { x: 0, y: 0, width, height },
    viewportBounds: { x: 0, y: 0, width, height },
    pageBounds: {
      x: Math.round(windowRef.scrollX),
      y: Math.round(windowRef.scrollY),
      width,
      height,
    },
    normalizedBounds: { x: 0, y: 0, width: 1, height: 1 },
    viewport: {
      width,
      height,
      scrollX: Math.round(windowRef.scrollX),
      scrollY: Math.round(windowRef.scrollY),
      devicePixelRatio: Number(windowRef.devicePixelRatio) || 1,
      visualScale: Number(windowRef.visualViewport?.scale) || 1,
    },
    locatorCandidates: { stableId: null, id: null, domPath: "html" },
    route,
    capturedAt: new Date().toISOString(),
  };
}

export function interactionTargetKey(target) {
  return target?.locatorCandidates?.stableId
    || target?.locatorCandidates?.domPath
    || [target?.tagName, target?.role, target?.accessibleName].join(":");
}
