"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { answerInvitation } from "@/actions/organizations";
import { Button, ButtonLink } from "@/components/ui/button";
import { useOrganizationAction } from "./use-organization-action";

export function InvitationAnswer({ invitationId }: { invitationId: string }) {
  const t = useTranslations("organizations");
  const [accepted, setAccepted] = useState<boolean | null>(null);
  const action = useOrganizationAction();
  const answer = (accept: boolean) =>
    action.run(
      () => answerInvitation(invitationId, accept),
      undefined,
      () => setAccepted(accept),
    );

  return (
    <div className="profile-panel flex flex-col gap-4">
      {action.alert}
      {accepted === null ? (
        <div className="flex gap-3">
          <Button disabled={action.pending} onClick={() => answer(true)}>
            {t("accept")}
            {action.pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          </Button>
          <Button variant="secondary" disabled={action.pending} onClick={() => answer(false)}>
            {t("decline")}
          </Button>
        </div>
      ) : (
        <>
          <p className="lead" role="status">
            {t(accepted ? "accepted" : "declined")}
          </p>
          <div>
            <ButtonLink href="/organizations" variant="secondary" small>
              {t("title")}
            </ButtonLink>
          </div>
        </>
      )}
    </div>
  );
}
