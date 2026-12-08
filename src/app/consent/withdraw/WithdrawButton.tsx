"use client";
import { useState } from "react";
import type { Dict } from "@/i18n/dict";
import { api } from "@/lib/api";

export function WithdrawButton({ t, token }: { t: Dict; token: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  if (state === "done") return <p role="status">{t.withdrawn}</p>;
  return (
    <>
      <button
        className="btn btn-primary"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          try {
            await api("/chat/api/consent/withdraw", { method: "POST", body: JSON.stringify({ token }) });
            setState("done");
          } catch {
            setState("error");
          }
        }}
      >
        {t.withdrawBtn}
      </button>
      {state === "error" && <p className="err" role="alert">{t.linkInvalid}</p>}
    </>
  );
}
