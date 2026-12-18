// Thin wrapper over Telegram's Mini App object (window.Telegram.WebApp).
type Inset = { top: number; bottom: number; left: number; right: number };
interface WebApp {
  initData: string;
  version: string;
  platform: string;
  ready(): void;
  expand(): void;
  isVersionAtLeast(v: string): boolean;
  requestFullscreen?(): void;
  disableVerticalSwipes?(): void;
  setHeaderColor?(c: string): void;
  setBackgroundColor?(c: string): void;
  safeAreaInset?: Inset;
  contentSafeAreaInset?: Inset;
  onEvent(e: string, cb: () => void): void;
  openInvoice?(url: string, cb: (status: "paid" | "cancelled" | "failed" | "pending") => void): void;
  openTelegramLink?(url: string): void;
  BackButton?: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  HapticFeedback?: { impactOccurred(s: "light" | "medium" | "soft"): void; notificationOccurred(s: "success" | "error"): void };
  initDataUnsafe?: { start_param?: string; user?: { first_name?: string } };
}
declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

export const tg: WebApp | undefined = window.Telegram?.WebApp?.initData ? window.Telegram.WebApp : undefined;

export function initTelegram() {
  const setInsets = () => {
    const a = tg?.safeAreaInset?.top ?? 0;
    const b = tg?.contentSafeAreaInset?.top ?? 0;
    // Outside Telegram keep a small top margin; in full screen leave room for Telegram's own buttons.
    document.documentElement.style.setProperty("--top", `${tg ? Math.max(a + b, 12) + 8 : 16}px`);
    document.documentElement.style.setProperty("--bottom", `${(tg?.safeAreaInset?.bottom ?? 0) + 12}px`);
  };
  if (tg) {
    tg.ready();
    tg.expand();
    if (tg.isVersionAtLeast("8.0")) tg.requestFullscreen?.();
    if (tg.isVersionAtLeast("7.7")) tg.disableVerticalSwipes?.();
    if (tg.isVersionAtLeast("6.1")) {
      tg.setHeaderColor?.("#FAFAF8");
      tg.setBackgroundColor?.("#FAFAF8");
    }
    tg.onEvent("safeAreaChanged", setInsets);
    tg.onEvent("contentSafeAreaChanged", setInsets);
    tg.onEvent("fullscreenChanged", setInsets);
  }
  setInsets();
}

export const haptic = (kind: "light" | "success" | "error" = "light") => {
  if (kind === "light") tg?.HapticFeedback?.impactOccurred("light");
  else tg?.HapticFeedback?.notificationOccurred(kind);
};

export function shareLink(text: string) {
  const url = `https://t.me/share/url?url=${encodeURIComponent(location.origin)}&text=${encodeURIComponent(text)}`;
  if (tg?.openTelegramLink) tg.openTelegramLink(url);
  else window.open(url, "_blank");
}
