import type { Metadata, Viewport } from "next";
import "./globals.css";
import Script from "next/script";
import TelegramWebApp from "./components/telegram-webapp";

export const metadata: Metadata = {
  title: "MADARA GOLD // MATRIX TERMINAL",
  description: "MADARA GOLD cyber terminal for live XAUUSD market analysis and technical signals.",
  applicationName: "MADARA GOLD"
};

export const viewport: Viewport = {
  themeColor: "#030705",
  width: "device-width",
  initialScale: 1
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" /><TelegramWebApp />{children}</body></html>;
}