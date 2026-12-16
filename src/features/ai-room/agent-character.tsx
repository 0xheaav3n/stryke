"use client";

import { memo } from "react";
import { motion } from "motion/react";

/**
 * Personnages originaux du Lab, dessinés en SVG (aucune image externe).
 * Chaque agent a son visage, sa coiffure, sa tenue et un accessoire qui le rend reconnaissable.
 * Les animations d'attente (respiration, clignement) sont en CSS pour rester fluides.
 */

interface Look {
  skin: string;
  shade: string;
  hair: string;
  brow: string;
  iris: string;
  mouth: "smile" | "grin" | "smirk" | "calm";
}

export const LOOKS: Record<string, Look> = {
  DATA_SCIENTIST: { skin: "#e0aa8b", shade: "#c48a6c", hair: "#2b1b15", brow: "#2b1b15", iris: "#5a3a22", mouth: "smile" },
  SCOUT: { skin: "#8f5d3f", shade: "#744a31", hair: "#1c1411", brow: "#1c1411", iris: "#3a2414", mouth: "grin" },
  QUANT: { skin: "#f0c8a6", shade: "#d6a885", hair: "#9b4a26", brow: "#7a3a1e", iris: "#3f6b4f", mouth: "smile" },
  CONTRARIAN: { skin: "#c4957a", shade: "#a0765c", hair: "#1d1517", brow: "#1d1517", iris: "#8a2a2e", mouth: "smirk" },
  CHAIRMAN: { skin: "#e4b597", shade: "#c79677", hair: "#c9ccd3", brow: "#a3a6ad", iris: "#46586e", mouth: "calm" },
};

/* ------------------------------------------------------------------ cheveux, arrière */
function HairBack({ id, look }: { id: string; look: Look }) {
  if (id === "DATA_SCIENTIST")
    return <path d="M41 70 C37 40 54 31 70 31 C88 31 104 41 99 70 L101 99 C95 104 87 102 85 97 L85 74 L55 74 L55 97 C53 102 45 104 39 99 Z" fill={look.hair} />;
  if (id === "CONTRARIAN")
    return (
      <>
        <path d="M33 108 C26 62 42 27 70 25 C98 27 114 62 107 108 Z" fill="#17121a" />
        <path d="M33 108 C26 62 42 27 70 25 C98 27 114 62 107 108" fill="none" stroke="#e5484d" strokeOpacity="0.35" strokeWidth="1.2" />
      </>
    );
  if (id === "QUANT")
    return (
      <g fill={look.hair}>
        <circle cx="45" cy="70" r="7" />
        <circle cx="95" cy="70" r="7" />
      </g>
    );
  return null;
}

/* ------------------------------------------------------------------ cheveux, avant + couvre-chef */
function HairFront({ id, look, accent }: { id: string; look: Look; accent: string }) {
  switch (id) {
    case "DATA_SCIENTIST":
      return (
        <>
          <path d="M44 66 C42 44 56 36 71 36 C87 36 99 46 96 66 C93 56 86 50 78 49 C72 56 58 59 48 59 C46 61 45 63 44 66 Z" fill={look.hair} />
          <path d="M57 41 C64 38 74 38 82 41" fill="none" stroke="#fff" strokeOpacity="0.12" strokeWidth="2" strokeLinecap="round" />
        </>
      );
    case "SCOUT":
      return (
        <>
          <path d="M45 62 L45 70 L48 70 L48 60 Z M95 62 L95 70 L92 70 L92 60 Z" fill={look.hair} />
          <path d="M43 58 C43 37 56 29 70 29 C84 29 97 37 97 58 Z" fill="#5d4d18" />
          <path d="M51 56 C52 41 59 33 70 32" fill="none" stroke="#fff" strokeOpacity="0.1" strokeWidth="3" strokeLinecap="round" />
          <path d="M43 58 C43 37 56 29 70 29 C84 29 97 37 97 58" fill="none" stroke={accent} strokeOpacity="0.6" strokeWidth="1.3" />
          <path d="M70 54 L110 53 C112 58 104 62 93 62 L70 60 Z" fill="#46390f" />
          <circle cx="70" cy="30.5" r="2.2" fill={accent} />
          <path d="M60 46 L80 46" stroke={accent} strokeWidth="2.2" strokeLinecap="round" />
        </>
      );
    case "QUANT":
      return (
        <>
          <g fill={look.hair}>
            <circle cx="49" cy="51" r="9" />
            <circle cx="58" cy="41" r="10" />
            <circle cx="70" cy="37" r="10.5" />
            <circle cx="82" cy="41" r="10" />
            <circle cx="91" cy="51" r="9" />
            <circle cx="46" cy="60" r="6.5" />
            <circle cx="94" cy="60" r="6.5" />
            <circle cx="64" cy="49" r="7" />
            <circle cx="77" cy="49" r="7" />
          </g>
          <g fill="#fff" fillOpacity="0.1">
            <circle cx="66" cy="34" r="3" />
            <circle cx="56" cy="40" r="2.4" />
          </g>
          {/* casque audio */}
          <path d="M42 64 C40 25 100 25 98 64" fill="none" stroke="#2b2e34" strokeWidth="4.5" strokeLinecap="round" />
          <rect x="35" y="59" width="10" height="18" rx="4.5" fill={accent} />
          <rect x="95" y="59" width="10" height="18" rx="4.5" fill={accent} />
          <rect x="37" y="62" width="3" height="12" rx="1.5" fill="#fff" fillOpacity="0.25" />
        </>
      );
    case "CONTRARIAN":
      return (
        <>
          {/* capuche : encadre le visage, ombre sur le front */}
          <path d="M40 92 C34 52 48 33 70 33 C92 33 106 52 100 92 C99 70 93 52 84 47 C78 44 62 44 56 47 C47 52 41 70 40 92 Z" fill="#251c24" />
          <path d="M56 47 C62 44 78 44 84 47 C80 52 60 52 56 47 Z" fill="#000" opacity="0.35" />
          <path d="M40 92 C41 70 47 52 56 47 C62 44 78 44 84 47 C93 52 99 70 100 92" fill="none" stroke={accent} strokeOpacity="0.55" strokeWidth="1.3" />
          <path d="M52 40 C60 35 78 35 88 40" fill="none" stroke="#fff" strokeOpacity="0.07" strokeWidth="2.5" strokeLinecap="round" />
        </>
      );
    case "CHAIRMAN":
      return (
        <>
          <path d="M44 66 C41 42 56 33 70 33 C86 33 99 42 96 66 C95 54 91 47 85 45 C77 42 62 42 55 45 C50 49 46 57 44 66 Z" fill={look.hair} />
          <path d="M56 41 C64 37 78 37 86 41" fill="none" stroke="#fff" strokeOpacity="0.25" strokeWidth="1.6" strokeLinecap="round" />
        </>
      );
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ barbes */
function Beard({ id, look }: { id: string; look: Look }) {
  if (id === "SCOUT")
    return <path d="M46 76 C48 93 58 99 70 99 C82 99 92 93 94 76 C90 86 82 91 70 91 C58 91 50 86 46 76 Z" fill={look.hair} opacity="0.5" />;
  if (id === "CONTRARIAN")
    return (
      <>
        <path d="M45 72 C46 94 57 104 70 104 C83 104 94 94 95 72 C92 82 87 88 81 89 C77 86 63 86 59 89 C53 88 48 82 45 72 Z" fill={look.hair} />
        <path d="M61 83 C65 80 75 80 79 83 C75 82.5 65 82.5 61 83 Z" fill={look.hair} />
      </>
    );
  if (id === "CHAIRMAN")
    return (
      <>
        <path d="M47 76 C49 95 59 101 70 101 C81 101 91 95 93 76 C90 86 85 91 79 92 C75 90 65 90 61 92 C55 91 50 86 47 76 Z" fill={look.hair} />
        <path d="M61 84 C65 81 75 81 79 84 C75 83.4 65 83.4 61 84 Z" fill={look.hair} />
      </>
    );
  return null;
}

/* ------------------------------------------------------------------ bouche */
function Mouth({ look, speaking }: { look: Look; speaking: boolean }) {
  if (speaking)
    return (
      <g transform="translate(70 87)">
        <g className="room-talk" style={{ transformBox: "fill-box", transformOrigin: "center" }}>
          <ellipse rx="5.4" ry="3.6" fill="#3a1212" />
          <ellipse cy="1.7" rx="3.2" ry="1.5" fill="#c8615e" />
          <path d="M-4 -2.4 Q0 -3.4 4 -2.4" stroke="#fff" strokeOpacity="0.85" strokeWidth="1.2" fill="none" strokeLinecap="round" />
        </g>
      </g>
    );
  const stroke = { stroke: "#5c2a1f", strokeWidth: 1.9, fill: "none", strokeLinecap: "round" as const };
  switch (look.mouth) {
    case "grin":
      return (
        <>
          <path d="M62 85 Q70 94 78 85 Q70 88 62 85 Z" fill="#4a1b17" />
          <path d="M64 85.6 Q70 87.6 76 85.6 L75.3 86.9 Q70 88.6 64.7 86.9 Z" fill="#fff" />
        </>
      );
    case "smirk":
      return <path d="M63 88 Q71 90 78 84.5" {...stroke} />;
    case "calm":
      return <path d="M64 87.5 Q70 90 76 87.5" {...stroke} />;
    default:
      return <path d="M63 86 Q70 91.5 77 86" {...stroke} />;
  }
}

/* ------------------------------------------------------------------ visage complet */
function Head({ id, look, accent, speaking, gaze, still }: { id: string; look: Look; accent: string; speaking: boolean; gaze: number; still: boolean }) {
  const px = gaze * 1.7;
  const skeptic = id === "CONTRARIAN";
  return (
    <>
      <HairBack id={id} look={look} />
      {/* oreilles (cachées par la capuche de Ghost) */}
      {id !== "CONTRARIAN" && (
        <>
          <ellipse cx="45" cy="72" rx="4.5" ry="6.5" fill={look.shade} />
          <ellipse cx="95" cy="72" rx="4.5" ry="6.5" fill={look.shade} />
        </>
      )}
      {/* visage */}
      <ellipse cx="70" cy="70" rx="25" ry="28" fill={look.skin} />
      <path d="M82 46 C96 56 97 82 82 96 C90 82 91 62 82 46 Z" fill={look.shade} opacity="0.4" />
      {/* joues */}
      <ellipse cx="56" cy="81" rx="5" ry="2.8" fill="#ff7468" opacity="0.22" />
      <ellipse cx="84" cy="81" rx="5" ry="2.8" fill="#ff7468" opacity="0.22" />
      {id === "QUANT" && (
        <g fill={look.shade}>
          <circle cx="54" cy="78" r="0.8" />
          <circle cx="57" cy="80" r="0.8" />
          <circle cx="86" cy="78" r="0.8" />
          <circle cx="83" cy="80" r="0.8" />
        </g>
      )}
      {/* yeux : blanc, iris et pupille qui suivent l'orateur */}
      <g className="room-blink">
        <ellipse cx="60" cy="70" rx="4.8" ry="5.2" fill="#fbf8f4" />
        <ellipse cx="80" cy="70" rx="4.8" ry="5.2" fill="#fbf8f4" />
        <g style={{ transform: `translateX(${px}px)`, transition: "transform 450ms cubic-bezier(.3,.7,.3,1)" }}>
          <circle cx="60" cy="70.6" r="3.2" fill={look.iris} />
          <circle cx="80" cy="70.6" r="3.2" fill={look.iris} />
          <circle cx="60" cy="70.6" r="1.7" fill="#0b0b0c" />
          <circle cx="80" cy="70.6" r="1.7" fill="#0b0b0c" />
          <circle cx="61.2" cy="69.3" r="1" fill="#fff" />
          <circle cx="81.2" cy="69.3" r="1" fill="#fff" />
        </g>
        <path d="M55 67 Q60 64 65 67 M75 67 Q80 64 85 67" stroke={look.shade} strokeWidth="1" fill="none" opacity="0.7" />
      </g>
      {/* sourcils */}
      <path
        d={skeptic ? "M53 59 Q59 54.5 65 58.5 M75 61.5 L86.5 59.5" : speaking ? "M54 59.5 Q60 55.5 65.5 59 M74.5 59 Q80 55.5 86 59.5" : "M54 61 Q60 58 65.5 61 M74.5 61 Q80 58 86 61"}
        stroke={look.brow}
        strokeWidth="2.4"
        strokeLinecap="round"
        fill="none"
      />
      {/* nez */}
      <path d="M70 72 Q67.5 79 70.5 80.5" stroke={look.shade} strokeWidth="1.5" fill="none" strokeLinecap="round" />
      <Beard id={id} look={look} />
      <Mouth look={look} speaking={speaking} />
      {/* lunettes */}
      {id === "DATA_SCIENTIST" && (
        <g fill="#ffffff" fillOpacity="0.07" stroke="#e6e9ee" strokeWidth="1.5">
          <circle cx="60" cy="70" r="7.6" />
          <circle cx="80" cy="70" r="7.6" />
          <path d="M67.6 69 Q70 67 72.4 69" fill="none" />
          <path d="M52.4 69 L46 67 M87.6 69 L94 67" fill="none" />
        </g>
      )}
      {id === "DATA_SCIENTIST" && <circle cx="45" cy="80" r="1.8" fill={accent} />}
      {id === "CHAIRMAN" && (
        <g fill="#ffffff" fillOpacity="0.06" stroke="#c9a227" strokeWidth="1.3">
          <path d="M52.5 70.5 L67 70.5 Q66.5 78 59.8 78 Q53 78 52.5 70.5 Z" />
          <path d="M73 70.5 L87.5 70.5 Q87 78 80.2 78 Q73.5 78 73 70.5 Z" />
          <path d="M67 71.2 Q70 69.6 73 71.2" fill="none" />
        </g>
      )}
      <HairFront id={id} look={look} accent={accent} />
      <Signature id={id} accent={accent} still={still} />
    </>
  );
}

/* ------------------------------------------------------------------ signes distinctifs : rôle lisible au premier regard */
function Signature({ id, accent, still }: { id: string; accent: string; still: boolean }) {
  switch (id) {
    case "DATA_SCIENTIST":
      // Atlas : une orbite de données autour de la tête
      return (
        <g>
          <ellipse cx="70" cy="44" rx="33" ry="7" fill="none" stroke={accent} strokeOpacity="0.45" strokeWidth="1" strokeDasharray="2 3" transform="rotate(-10 70 44)" />
          {still ? (
            <circle cx="101" cy="40" r="2.4" fill={accent} />
          ) : (
            <circle r="2.4" fill={accent}>
              <animateMotion dur="5s" repeatCount="indefinite" path="M37 49.7 A33 7 -10 1 1 103 38.3 A33 7 -10 1 1 37 49.7" />
            </circle>
          )}
        </g>
      );
    case "QUANT":
      // Vector : visière d'analyse, une flèche de tendance
      return (
        <g>
          <rect x="50" y="64.5" width="40" height="11" rx="5.5" fill={accent} fillOpacity="0.14" stroke={accent} strokeOpacity="0.7" strokeWidth="1" />
          <path d="M53 73 L60 69 L66 71 L74 66.5" fill="none" stroke={accent} strokeOpacity="0.9" strokeWidth="0.9" strokeLinecap="round" className="room-scan" />
          <path d="M71.5 66 L74.6 66.3 L73.9 69.2" fill="none" stroke={accent} strokeOpacity="0.9" strokeWidth="0.9" strokeLinecap="round" />
        </g>
      );
    case "CONTRARIAN":
      // Ghost : lueur dans le regard
      return (
        <g className="room-glint">
          <circle cx="60" cy="70.6" r="4.2" fill={accent} fillOpacity="0.18" />
          <circle cx="80" cy="70.6" r="4.2" fill={accent} fillOpacity="0.18" />
        </g>
      );
    case "CHAIRMAN":
      // Oracle : halo doré et pierre frontale
      return (
        <g>
          <ellipse cx="70" cy="33" rx="17" ry="3.6" fill="none" stroke={accent} strokeWidth="2.2" className="room-halo" />
          <ellipse cx="70" cy="33" rx="17" ry="3.6" fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="0.6" />
          <path d="M70 49 L72.6 52.2 L70 55.4 L67.4 52.2 Z" fill={accent} />
          <path d="M70 49.8 L71.2 52.2 L70 53" fill="#fff" fillOpacity="0.6" />
        </g>
      );
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ tenue */
function Outfit({ id, accent }: { id: string; accent: string }) {
  const body = "M8 160 C10 126 33 110 70 110 C107 110 130 126 132 160 Z";
  switch (id) {
    case "DATA_SCIENTIST":
      return (
        <>
          <path d={body} fill="#1d2b4a" />
          <path d="M57 110 L70 132 L83 110 Z" fill="#eef0f4" />
          <path d="M57 110 L70 132 L62 140 L50 114 Z M83 110 L70 132 L78 140 L90 114 Z" fill="#2c4374" />
          <circle cx="94" cy="128" r="2.6" fill={accent} />
        </>
      );
    case "SCOUT":
      return (
        <>
          <path d={body} fill="#3a3a22" />
          <path d="M54 110 C60 118 80 118 86 110 L84 106 C78 112 62 112 56 106 Z" fill="#4c4b2c" />
          <path d="M70 116 L70 160" stroke="#26261a" strokeWidth="2" />
          <path d="M58 112 L66 138 M82 112 L74 138" stroke={accent} strokeWidth="1.6" />
          <rect x="65" y="137" width="10" height="6" rx="2.5" fill="#c8cbd1" />
        </>
      );
    case "QUANT":
      return (
        <>
          <path d={body} fill="#17382a" />
          <path d="M42 120 C46 104 94 104 98 120 C88 126 52 126 42 120 Z" fill="#11291f" />
          <path d="M63 122 L61 142 M77 122 L79 142" stroke="#cfe9da" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M56 148 L84 148" stroke="#0f2219" strokeWidth="2" />
          <rect x="88" y="134" width="12" height="3" rx="1.5" fill={accent} />
        </>
      );
    case "CONTRARIAN":
      return (
        <>
          <path d="M14 160 C14 122 30 104 70 104 C110 104 126 122 126 160 Z" fill="#17121a" />
          <path d={body} fill="#3a161b" />
          <path d="M58 110 C62 117 78 117 82 110 L82 160 L58 160 Z" fill="#141416" />
          <path d="M58 110 L52 140 L46 116 Z M82 110 L88 140 L94 116 Z" fill="#622529" />
          <circle cx="100" cy="130" r="2.6" fill={accent} />
        </>
      );
    default:
      return (
        <>
          <path d={body} fill="#202329" />
          <path d="M57 110 L70 134 L83 110 Z" fill="#eceef1" />
          <path d="M67 114 L73 114 L75 134 L70 142 L65 134 Z" fill="#7a2533" />
          <path d="M57 110 L70 134 L62 142 L49 114 Z M83 110 L70 134 L78 142 L91 114 Z" fill="#30343c" />
          <path d="M96 126 L106 126 L104 131 L97 131 Z" fill={accent} />
        </>
      );
  }
}

export const AgentCharacter = memo(function AgentCharacter({
  id,
  accent,
  speaking,
  addressed,
  lookAt,
  blinkDelay,
  reduceMotion,
  face = false,
}: {
  id: string;
  accent: string;
  speaking: boolean;
  addressed: boolean;
  /** -1 (regarde à gauche) … 1 (regarde à droite) */
  lookAt: number;
  blinkDelay: number;
  reduceMotion: boolean;
  /** portrait : cadré sur le visage (avatar des messages) */
  face?: boolean;
}) {
  const look = LOOKS[id] ?? LOOKS.CHAIRMAN;
  const lit = speaking || addressed;
  return (
    <svg viewBox={face ? "28 26 84 84" : "0 0 140 160"} className={face ? "block size-full" : "block h-auto w-full overflow-visible"} style={{ ["--blink-delay" as string]: `${blinkDelay}s` }} aria-hidden>
      {/* fauteuil */}
      <rect x="22" y="30" width="96" height="134" rx="26" fill="#15171b" />
      <rect
        x="22"
        y="30"
        width="96"
        height="134"
        rx="26"
        fill="none"
        stroke={lit ? accent : "#2a2c31"}
        strokeOpacity={speaking ? 0.95 : addressed ? 0.6 : 1}
        strokeWidth="1.6"
        style={{ transition: "stroke 300ms, stroke-opacity 300ms" }}
      />
      <rect x="34" y="38" width="72" height="10" rx="5" fill="#1d1f24" />
      <g className="room-breathe">
        <Outfit id={id} accent={accent} />
        <rect x="61" y="90" width="18" height="24" rx="7" fill={look.shade} />
        <motion.g
          style={{ transformOrigin: "70px 104px" }}
          animate={reduceMotion ? { rotate: 0, y: 0 } : { rotate: lookAt * 6, y: speaking ? [0, -2.5, 0, -1.5, 0] : 0 }}
          transition={{
            rotate: { type: "spring", stiffness: 110, damping: 14 },
            y: speaking ? { duration: 1.4, repeat: Infinity, ease: "easeInOut" } : { duration: 0.3 },
          }}
        >
          <Head id={id} look={look} accent={accent} speaking={speaking} gaze={reduceMotion ? 0 : lookAt} still={reduceMotion} />
        </motion.g>
      </g>
    </svg>
  );
});

/**
 * Accessoires posés sur la table devant chaque agent : ordinateur vu de dos, mains, tasse, dossiers.
 * Dessinés dans un calque au-dessus de la table.
 */
export const SeatProps = memo(function SeatProps({ id, accent, speaking, reduceMotion }: { id: string; accent: string; speaking: boolean; reduceMotion: boolean }) {
  const look = LOOKS[id] ?? LOOKS.CHAIRMAN;
  const mug = id === "SCOUT" || id === "CHAIRMAN" || id === "CONTRARIAN";
  const mugX = id === "SCOUT" ? 14 : 124;
  const mugColor = id === "SCOUT" ? "#e6e1d4" : "#33363e";
  return (
    <svg viewBox="0 0 140 56" className="block h-auto w-full overflow-visible" aria-hidden>
      <ellipse cx="70" cy="47" rx="52" ry="5" fill="#000" opacity="0.35" />
      {id === "CHAIRMAN" ? (
        <>
          {/* dossiers et maillet */}
          <path d="M38 44 L48 30 L92 30 L102 44 Z" fill="#cfd2d8" opacity="0.9" />
          <path d="M41 42 L50 32 L90 32 L99 42 Z" fill="#e8e9ec" />
          <path d="M55 36 L85 36 M53 39 L80 39" stroke="#9a9ea6" strokeWidth="1" />
          <rect x="60" y="25" width="20" height="5" rx="1" fill={accent} opacity="0.5" />
          <g transform="rotate(-18 104 34)">
            <rect x="88" y="33" width="26" height="3" rx="1.5" fill="#6b4a2b" />
            <rect x="106" y="27" width="7" height="14" rx="2" fill="#7d5733" />
          </g>
        </>
      ) : (
        <>
          {/* ordinateur portable vu de dos */}
          <path d="M42 6 L98 6 C100 6 101 7 101 9 L102 42 L38 42 L39 9 C39 7 40 6 42 6 Z" fill="#2a2d33" stroke="#454952" strokeWidth="1" />
          <path d="M44 9 L96 9" stroke="#fff" strokeOpacity="0.08" strokeWidth="1.5" />
          <circle cx="70" cy="24" r="8" fill={accent} opacity={speaking ? 0.35 : 0.14} style={{ transition: "opacity 300ms" }} />
          <circle cx="70" cy="24" r="3.4" fill={accent} />
          <rect x="33" y="42" width="74" height="4" rx="2" fill="#41454d" />
        </>
      )}
      {/* mains */}
      <ellipse cx="30" cy="44" rx="8" ry="4.6" fill={look.skin} />
      <path d="M24 43 Q30 41 36 43" stroke={look.shade} strokeWidth="0.8" fill="none" />
      <motion.g
        style={{ transformOrigin: "110px 46px" }}
        animate={speaking && !reduceMotion ? { y: [0, -13, -7, -15, -2, 0], rotate: [0, -14, -4, -18, -6, 0] } : { y: 0, rotate: 0 }}
        transition={speaking && !reduceMotion ? { duration: 2.4, repeat: Infinity, ease: "easeInOut" } : { duration: 0.4 }}
      >
        <ellipse cx="110" cy="44" rx="8" ry="4.6" fill={look.skin} />
        <path d="M104 43 Q110 41 116 43" stroke={look.shade} strokeWidth="0.8" fill="none" />
      </motion.g>
      {mug && (
        <g transform={`translate(${mugX} 0)`}>
          <rect x="-6" y="32" width="12" height="13" rx="2.5" fill={mugColor} />
          <path d="M6 35 C11 35 11 42 6 42" fill="none" stroke={mugColor} strokeWidth="2" />
          <rect x="-6" y="35" width="12" height="2" fill={accent} opacity="0.7" />
          {!reduceMotion && (
            <g fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.2" strokeLinecap="round">
              <path className="room-steam" d="M-2 28 C-4 24 0 22 -2 18" />
              <path className="room-steam" style={{ animationDelay: "1.2s" }} d="M2 28 C0 24 4 22 2 18" />
            </g>
          )}
        </g>
      )}
    </svg>
  );
});
