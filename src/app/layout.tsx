import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { PwaInstallDialog } from "@/components/pwa/install-dialog";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { ConnectivityMonitor } from "@/components/ux/connectivity-monitor";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

export const viewport: Viewport = {
  themeColor: "#283068",
};

export const metadata: Metadata = {
  title: "ISSM College OS",
  description: "Academic Operations for ISSM College",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} ${inter.className} antialiased`}>
        {children}
        <PwaRegister />
        <PwaInstallDialog />
        <ConnectivityMonitor />
      </body>
    </html>
  );
}
