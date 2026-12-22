import type { ReactNode } from "react";
import { Providers } from "../components/provider";

export const metadata = { title: "Osthelia example site" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav aria-label="Main">
          <a href="/">Home</a> <a href="/login">Log in</a> <a href="/register">Register</a> <a href="/settings">Settings</a>{" "}
          <a href="/organization">Organization</a> <a href="/logout">Log out</a>
        </nav>
        <main>
          <Providers>{children}</Providers>
        </main>
      </body>
    </html>
  );
}
