import type { Metadata } from "next";
// Geist ships inside the `geist` package, so builds never fetch fonts from Google
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "Revaik · Trade Document Extraction",
  description: "Prototype on synthetic documents. Built on IBM Granite and Docling.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
