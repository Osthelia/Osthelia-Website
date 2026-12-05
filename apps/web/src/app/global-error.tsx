"use client";

import { useEffect } from "react";
import { captureBoundaryError } from "@/lib/monitoring/capture-boundary-error";

/** Root fallback, only rendered if the locale layout itself throws. No i18n context here, so both languages are shown. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    captureBoundaryError(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          display: "flex",
          minHeight: "100vh",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "0.75rem",
          padding: "2rem",
          textAlign: "center",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <style>{`.global-error-btn:hover { background-color: #f0e9fb; } .global-error-btn:active { transform: translateY(1px); }`}</style>
        <h1 style={{ fontSize: "1.5rem", margin: 0 }}>Something went wrong / Une erreur est survenue</h1>
        <p style={{ color: "#555", maxWidth: "28rem" }}>Please reload the page. / Veuillez recharger la page.</p>
        <button
          type="button"
          onClick={reset}
          className="global-error-btn"
          style={{
            padding: "0.5rem 1.25rem",
            borderRadius: "0.5rem",
            border: "1px solid #6e35c8",
            backgroundColor: "#fff",
            color: "#6e35c8",
            cursor: "pointer",
            transition: "background-color 0.15s ease",
          }}
        >
          Reload / Recharger
        </button>
      </body>
    </html>
  );
}
