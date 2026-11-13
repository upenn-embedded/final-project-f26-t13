import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Paw Pulse — Smart Collar Dashboard", description: "Dog collar session steps, behavior logs, sensor readings, location and alerts. ESE 5190 Team 13.", icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" } };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
