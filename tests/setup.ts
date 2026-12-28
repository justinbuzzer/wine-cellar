// What a real browser has and the test one doesn't, plus a pretend Microsoft sign-in.

import { afterEach, beforeEach, vi } from "vitest";

vi.mock("@azure/msal-browser", () => {
  const account = { homeAccountId: "test-account", username: "test@example.com", name: "Test Person" };
  class PublicClientApplication {
    initialize = async () => {};
    handleRedirectPromise = async () => null;
    getActiveAccount = () => account;
    getAllAccounts = () => [account];
    setActiveAccount = () => {};
    acquireTokenSilent = async () => ({ accessToken: "test-token" });
    acquireTokenRedirect = async () => {};
    loginRedirect = async () => {};
    logoutRedirect = async () => {};
  }
  return { PublicClientApplication, InteractionRequiredAuthError: class extends Error {} };
});

class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
Object.assign(globalThis, { ResizeObserver: Watcher, IntersectionObserver: Watcher, IS_REACT_ACT_ENVIRONMENT: true });
window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
window.scrollTo = () => {};
Element.prototype.scrollIntoView = () => {};
HTMLCanvasElement.prototype.getContext = () => null;
Object.assign(SVGElement.prototype, { getComputedTextLength: () => 100 }); // the logo measures its lettering

/** Every test starts on this day, with nothing saved on the device. */
export const TODAY = "2026-06-15";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T12:00:00+08:00`) });
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
