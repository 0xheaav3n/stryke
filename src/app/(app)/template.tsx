import { ViewTransition } from "react";

/**
 * Transition entre les pages (API View Transitions du navigateur, via React) : l'ancienne page s'efface pendant que
 * la nouvelle arrive. Depuis les onglets, elle glisse dans le sens de l'onglet touché ; ailleurs elle monte doucement.
 * Le cadre (en-tête, onglets) ne bouge pas. Navigateur trop ancien : la page change simplement, sans animation.
 * Une mise à jour de la même page (enregistrement, actualisation) ne déclenche rien.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition
      enter={{
        "nav-forward": "nav-forward",
        "nav-back": "nav-back",
        default: "page-in",
      }}
      exit={{
        "nav-forward": "nav-forward",
        "nav-back": "nav-back",
        default: "page-out",
      }}
      default="none"
    >
      {/* repère des décors en position absolue des pages (stade du Lab) */}
      <div className="relative">{children}</div>
    </ViewTransition>
  );
}
