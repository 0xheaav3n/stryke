import { Suspense, ViewTransition } from "react";

/**
 * Suspense dont le passage du squelette au contenu est animé (API View Transitions) : le squelette s'efface, le
 * contenu monte doucement. Sans prise en charge du navigateur, l'échange se fait simplement.
 */
export function Reveal({
  fallback,
  children,
}: {
  fallback: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <ViewTransition exit="skel-out" default="none">
          <div>{fallback}</div>
        </ViewTransition>
      }
    >
      <ViewTransition enter="content-in" default="none">
        <div>{children}</div>
      </ViewTransition>
    </Suspense>
  );
}
