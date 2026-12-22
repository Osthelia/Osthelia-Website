import { ErrorCode } from "@osthelia/id-contract";
import type { ComponentType } from "preact";
import { useEffect, useState } from "preact/hooks";
import { Accounts } from "./Accounts.tsx";
import { Activity } from "./Activity.tsx";
import { Admins } from "./Admins.tsx";
import { Clients } from "./Clients.tsx";
import { Groups } from "./Groups.tsx";
import { Sites } from "./Sites.tsx";
import { call, isError } from "./api.ts";

const screens: Record<string, { title: string; Screen: ComponentType }> = {
  accounts: { title: "Accounts", Screen: Accounts },
  admins: { title: "Admins", Screen: Admins },
  groups: { title: "Groups", Screen: Groups },
  sites: { title: "Sites", Screen: Sites },
  clients: { title: "OAuth clients", Screen: Clients },
  activity: { title: "Activity", Screen: Activity },
};

type Access = "checking" | "allowed" | { problem: string };

const problems: Record<string, string> = {
  [ErrorCode.NOT_ADMIN]: "This account is not an Osthelia admin.",
  [ErrorCode.TWO_FACTOR_REQUIRED]: "Sign in with two-factor authentication or a passkey to use the admin app.",
};

const currentScreen = () => (location.hash.slice(1) in screens ? location.hash.slice(1) : "accounts");

export function App() {
  const [access, setAccess] = useState<Access>("checking");
  const [screen, setScreen] = useState(currentScreen);

  useEffect(() => {
    void call("/admin/admins", { method: "GET" }).then((result) => {
      // The login page comes back here after the sign-in.
      if (isError(result) && result.code === ErrorCode.UNAUTHORIZED) return location.replace("/login#admin");
      setAccess(isError(result) ? { problem: problems[result.code ?? ""] ?? result.error } : "allowed");
    });
    const onHash = () => setScreen(currentScreen());
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  if (access === "checking") return <main class="page">Loading…</main>;
  if (access !== "allowed")
    return (
      <main class="page">
        <h1>Osthelia ID admin</h1>
        <p class="error" role="alert">
          {access.problem}
        </p>
        <a class="button" href="/login#admin">
          Go to the login page
        </a>
      </main>
    );

  const { Screen } = screens[screen]!;
  return (
    <div class="page">
      <header>
        <h1>Osthelia ID admin</h1>
        <nav aria-label="Admin sections">
          {Object.entries(screens).map(([key, { title }]) => (
            <a key={key} href={`#${key}`} aria-current={key === screen ? "page" : undefined}>
              {title}
            </a>
          ))}
        </nav>
      </header>
      <main>
        <Screen />
      </main>
    </div>
  );
}
