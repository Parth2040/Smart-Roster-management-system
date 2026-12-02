import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { Sidebar } from "@/components/sidebar";
import { PageSkeleton } from "@/components/ui";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Smart Roster", template: "%s · Smart Roster" },
  description: "Monthly roster planning for support teams: brand-level coverage, weekly offs, backups and conflict detection.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-screen font-sans">
        <div className="flex min-h-screen flex-col md:flex-row">
          <Sidebar />
          <main className="min-w-0 flex-1">
            {/* Every page reads live data per request, so pages stream in behind this fallback. */}
            <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
          </main>
        </div>
      </body>
    </html>
  );
}
