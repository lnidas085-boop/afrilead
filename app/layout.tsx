import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/plus-jakarta-sans";
import Nav from "@/components/Nav";
import Tracker from "@/components/analytics/Tracker";
import "./globals.css";

export const metadata: Metadata = {
  title: "AfriLead — Prospection assistée par IA",
  description:
    "Cockpit de prospection assistée par IA : profil d'entreprise, instructions IA, tableau de prospects, recherche de leads, WhatsApp IA, appels d'offres BOAMP et assistant conversationnel — sans rien inventer.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f4f5fb",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full">
        <a
          href="#contenu"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-xl focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-brand-700 focus:shadow-lift focus:ring-2 focus:ring-brand-500"
        >
          Aller au contenu
        </a>
        <Nav />
        <Tracker />
        <main id="contenu" className="min-h-screen lg:pl-[276px] print:pl-0">
          <div className="mx-auto w-full max-w-[1560px] px-4 pb-12 pt-5 sm:px-6 sm:pt-7 lg:px-8 lg:pb-12 lg:pt-8 xl:px-10 xl:pt-10 2xl:px-12 print:max-w-none print:p-0">
            {children}
          </div>
        </main>
      </body>
    </html>
  );
}
