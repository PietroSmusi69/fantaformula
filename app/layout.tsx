import type { Metadata } from "next";
import "@fontsource-variable/inter/index.css";
import "@fontsource/barlow-condensed/latin-700-italic.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "./style.css";
export const metadata: Metadata = {
  title: "FantaF1 · Lega privata",
  description: "La tua scuderia, ogni weekend di gara.",
  icons: { icon: "/mark.svg" },
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="it">
      <body>{children}</body>
    </html>
  );
}
