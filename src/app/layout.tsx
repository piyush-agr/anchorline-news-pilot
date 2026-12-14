import type { Metadata, Viewport } from "next";
import { Instrument_Sans } from "next/font/google";
import { ViewSwitcher } from "@/components/view-switcher";
import "./globals.css";

const instrument = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Anchorline news pilot", template: "%s, Anchorline news pilot" },
  description: "A practice portfolio that buys US stocks on company news and explains every trade.",
};

export const viewport: Viewport = { themeColor: "#F3F6F8" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={instrument.variable}>
      <body>
        <ViewSwitcher />
        {children}
      </body>
    </html>
  );
}
