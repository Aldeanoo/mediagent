"use client";

import * as React from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { useActiveBundleOptional } from "@/components/providers/workspace-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ACTION_REQUIREMENTS,
  COMPLETE_PROFILE_HREF,
  missingForAction,
  type ActionId,
  type MissingGroup,
} from "@/lib/profile-requirements";

/** Says, before the action, which profile data is missing and where to complete it. It never blocks. */
export function MissingProfileNotice({
  action,
  missing,
  className,
}: {
  action: ActionId;
  missing: readonly MissingGroup[];
  className?: string;
}) {
  if (missing.length === 0) return null;
  return (
    <Alert variant="warning" className={className}>
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>Te faltan datos del perfil</AlertTitle>
      <AlertDescription>
        <p>
          Para {ACTION_REQUIREMENTS[action].label} usamos: {missing.map((group) => group.label).join(", ")}. Puedes continuar igual, pero
          saldrá con valores por defecto en lo que falte.
        </p>
        <Link href={COMPLETE_PROFILE_HREF} className="font-medium text-foreground underline underline-offset-4">
          Completa tu perfil
        </Link>
      </AlertDescription>
    </Alert>
  );
}

function ProfileGateDialog({
  action,
  missing,
  open,
  onCancel,
  onContinue,
}: {
  action: ActionId;
  missing: readonly MissingGroup[];
  open: boolean;
  onCancel: () => void;
  onContinue: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Antes de {ACTION_REQUIREMENTS[action].label}</DialogTitle>
          <DialogDescription>Es un aviso, no un bloqueo: tú decides si completas el perfil o sigues.</DialogDescription>
        </DialogHeader>
        <MissingProfileNotice action={action} missing={missing} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="button" onClick={onContinue}>
            Continuar igual
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * What an action button needs to warn before it runs. `missing` feeds an inline notice;
 * `guard(run)` runs `run` at once when nothing is missing and otherwise asks first.
 * Render `dialog` once next to the button. Without a workspace, or for another
 * business than the active one, nothing is known to be missing and nothing is asked.
 */
export function useProfileGate(action: ActionId, businessId: string) {
  const bundle = useActiveBundleOptional();
  const missing = React.useMemo(
    () => (bundle && bundle.business.id === businessId ? missingForAction(action, bundle) : []),
    [action, bundle, businessId],
  );
  const [waiting, setWaiting] = React.useState<(() => void) | null>(null);

  const guard = (run: () => void) => {
    if (missing.length === 0) run();
    else setWaiting(() => run);
  };

  const dialog = (
    <ProfileGateDialog
      action={action}
      missing={missing}
      open={waiting !== null}
      onCancel={() => setWaiting(null)}
      onContinue={() => {
        const run = waiting;
        setWaiting(null);
        run?.();
      }}
    />
  );

  return { missing, guard, dialog };
}
