"use client";

import { useEffect } from "react";

type TelegramWebAppApi = {
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebAppApi };
  }
}

export default function TelegramWebApp() {
  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp) return;
    webApp.ready();
    webApp.expand();
    webApp.setHeaderColor?.("#030705");
    webApp.setBackgroundColor?.("#030705");
  }, []);

  return null;
}
