import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { PwaInstallDialog } from "@/components/pwa/install-dialog";
import { PwaRegister } from "@/components/pwa/pwa-register";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "ISSM College OS",
  description: "Academic Operations for ISSM College",
  icons: {
    icon: [{ url: "/issm-logo.png", type: "image/png" }],
    apple: [{ url: "/issm-logo.png", type: "image/png" }],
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
      </body>
    </html>
  );
}
