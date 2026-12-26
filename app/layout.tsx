import type { Metadata, Viewport } from "next";
import "./globals.css";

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
  return <html lang="en"><body>{children}</body></html>;
}