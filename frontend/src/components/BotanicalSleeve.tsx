"use client";

import { useMemo } from "react";
import { createSeededRandom } from "@/engine/core/math";

interface BotanicalSleeveProps {
  seed: number;
  title: string;
  className?: string;
}

/**
 * Generates deterministic botanical cover artwork for local tracks that have no embedded artwork.
 */
export function BotanicalSleeve({ seed, title, className = "" }: BotanicalSleeveProps) {
  const art = useMemo(() => {
    const rng = createSeededRandom(seed || 101);
    const roseX = 52 + rng() * 56;
    const roseY = 44 + rng() * 44;
    const roseScale = 0.72 + rng() * 0.42;
    const rot = (rng() - 0.5) * 40;
    const curveMidX = 24 + rng() * 112;
    const curveMidY = 30 + rng() * 100;
    const petalCount = 4 + Math.floor(rng() * 4);
    const petals = Array.from({ length: petalCount }, () => ({
      x: 16 + rng() * 128,
      y: 16 + rng() * 128,
      r: 3 + rng() * 6,
      rot: rng() * 180,
      blue: rng() > 0.65,
    }));
    return { roseX, roseY, roseScale, rot, curveMidX, curveMidY, petals };
  }, [seed]);

  const initial = (title.trim()[0] || "L").toUpperCase();

  return (
    <div
      className={`relative overflow-hidden bg-[#08080a] border border-[rgba(244,239,230,0.1)] ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 160 160" className="h-full w-full">
        <defs>
          <radialGradient id={`sl-bg-${seed}`} cx="50%" cy="45%" r="65%">
            <stop offset="0%" stopColor="#dc1e35" stopOpacity="0.2" />
            <stop offset="65%" stopColor="#1d63ff" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#050506" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="160" height="160" fill="#070709" />
        <rect width="160" height="160" fill={`url(#sl-bg-${seed})`} />

        {/* Electric cobalt organic stem */}
        <path
          d={`M 18 152 Q ${art.curveMidX.toFixed(0)} ${art.curveMidY.toFixed(0)}, 142 18`}
          fill="none"
          stroke="#1d63ff"
          strokeWidth="1.6"
          strokeOpacity="0.82"
        />
        <path
          d={`M 38 148 Q ${(160 - art.curveMidX).toFixed(0)} ${(art.curveMidY + 14).toFixed(0)}, 126 38`}
          fill="none"
          stroke="#5691ff"
          strokeWidth="0.9"
          strokeOpacity="0.55"
        />

        {/* Sculpted crimson botanical bloom */}
        <g
          transform={`translate(${art.roseX.toFixed(1)}, ${art.roseY.toFixed(1)}) rotate(${art.rot.toFixed(1)}) scale(${art.roseScale.toFixed(2)})`}
        >
          <path
            d="M0 -28 C20 -26, 30 -8, 18 10 C22 24, 6 32, 0 24 C-6 32, -22 24, -18 10 C-30 -8, -20 -26, 0 -28 Z"
            fill="#dc1e35"
            fillOpacity="0.88"
            stroke="#ff475d"
            strokeWidth="0.8"
          />
          <path
            d="M0 -14 C12 -14, 16 -2, 8 8 C2 16, -10 14, -10 2 C-10 -8, -2 -12, 4 -6"
            fill="#7a0c1b"
            fillOpacity="0.7"
            stroke="#ff6b7d"
            strokeWidth="1"
          />
        </g>

        {/* Floating petals */}
        {art.petals.map((p, idx) => (
          <ellipse
            key={idx}
            cx={p.x}
            cy={p.y}
            rx={p.r}
            ry={p.r * 0.45}
            transform={`rotate(${p.rot.toFixed(0)} ${p.x.toFixed(0)} ${p.y.toFixed(0)})`}
            fill={p.blue ? "#1d63ff" : "#dc1e35"}
            fillOpacity="0.55"
          />
        ))}

        {/* Subtle editorial monogram */}
        <text
          x="14"
          y="28"
          fill="#f4efe6"
          fillOpacity="0.28"
          fontSize="16"
          fontFamily="Georgia, serif"
          fontStyle="italic"
        >
          {initial}
        </text>
      </svg>
    </div>
  );
}
