// Story-scoped MSW handlers. Never register a worker at the preview origin.
// Fetch and XHR stay in this document, including cross-origin mock matches.
import { getResponse } from "msw";
import { FetchInterceptor } from "@mswjs/interceptors/fetch";
import { XMLHttpRequestInterceptor } from "@mswjs/interceptors/XMLHttpRequest";

let original = [], active = [], installed = false;
const api = {
  use(...handlers) { active.unshift(...handlers); },
  resetHandlers(...handlers) { active = handlers.length ? handlers : [...original]; },
  listHandlers() { return [...active]; },
  restoreHandlers() { active.forEach(handler => { handler.isUsed = false; }); },
};
export function initialize(_options, handlers = []) {
  original = handlers;
  api.resetHandlers();
  if (!installed) {
    installed = true;
    for (const interceptor of [new FetchInterceptor(), new XMLHttpRequestInterceptor()]) {
      interceptor.on("request", async ({ request, controller }) => {
        const url = new URL(request.url);
        const response = await getResponse(active, request);
        if (response) controller.respondWith(response);
        else if (url.origin !== location.origin || request.method !== "GET" || /^\/api(?:\/|$)/.test(url.pathname)) {
          controller.respondWith(new Response("Unmocked request", { status: 503 }));
        }
      });
      interceptor.apply();
      addEventListener("pagehide", () => interceptor.dispose(), { once: true });
    }
  }
  return api;
}
export const getWorker = () => api;
export function applyRequestHandlers(config) {
  if (!installed) initialize();
  const handlers = Array.isArray(config) ? config : Object.values(config?.handlers || {}).flat().filter(Boolean);
  api.resetHandlers();
  api.use(...handlers);
  api.restoreHandlers();
}
export function mswLoader({ parameters }) {
  applyRequestHandlers(parameters.msw);
  return {};
}
export function mswDecorator(story, context) {
  applyRequestHandlers(context.parameters.msw);
  return story();
}
