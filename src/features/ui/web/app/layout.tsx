import type { Metadata } from "next";
import "./globals.css";



export const metadata: Metadata = {
  title: "Quorum · Agents",
  description: "See every agent working on your project, and what each one is doing.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="antialiased">
      <body>{children}</body>
    </html>
  );
}
