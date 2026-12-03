import type { PaletteTokens } from "@/engine/scenes/presets";

export interface BotanicalAssetDefinition {
  id: string;
  width: number;
  height: number;
  viewBox: string;
  anchorX: number; // 0..1 normalized pivot
  anchorY: number;
  buildMarkup: (palette: PaletteTokens, uid: string) => string;
}

/**
 * Bespoke vector botanical artwork for LYRICA's Kinetic Botanical Typography identity.
 * Elements use `data-bloom="outer|mid|inner"` and `data-grow-len="..."` so the renderer
 * animates organic blooming and vine growth smoothly without recreating DOM nodes.
 */
const REGISTRY: Record<string, BotanicalAssetDefinition> = {
  "flower.rose.red": {
    id: "flower.rose.red",
    width: 340,
    height: 380,
    viewBox: "0 0 340 380",
    anchorX: 0.5,
    anchorY: 0.48,
    buildMarkup: (p, uid) => `
      <defs>
        <radialGradient id="rose-g-${uid}" cx="45%" cy="40%" r="65%">
          <stop offset="0%" stop-color="${p.flowerHighlight}"/>
          <stop offset="52%" stop-color="${p.flowerPrimary}"/>
          <stop offset="100%" stop-color="${p.flowerDeep}"/>
        </radialGradient>
        <linearGradient id="stem-g-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${p.stemAccent}"/>
          <stop offset="100%" stop-color="${p.stemPrimary}"/>
        </linearGradient>
      </defs>
      <!-- Electric cobalt botanical stem & thorns -->
      <g class="botanical-stem">
        <path data-grow-path="1" data-grow-len="240"
          d="M170 198 C164 248, 184 295, 152 368"
          fill="none" stroke="url(#stem-g-${uid})" stroke-width="3.2" stroke-linecap="round"/>
        <path data-grow-path="1" data-grow-len="120"
          d="M167 260 C130 245, 96 254, 72 284 C106 286, 138 278, 166 266"
          fill="${p.stemPrimary}" fill-opacity="0.22" stroke="${p.stemAccent}" stroke-width="1.6"/>
        <path data-grow-path="1" data-grow-len="110"
          d="M168 296 C206 278, 240 286, 264 316 C230 322, 198 314, 167 302"
          fill="${p.stemPrimary}" fill-opacity="0.2" stroke="${p.stemAccent}" stroke-width="1.5"/>
        <!-- Fine cobalt vein filigree -->
        <path data-grow-path="1" data-grow-len="95"
          d="M166 263 C136 262, 108 269, 82 281 M167 299 C198 296, 226 302, 254 313"
          fill="none" stroke="${p.stemAccent}" stroke-width="1.1" stroke-opacity="0.85"/>
        <!-- Sepals cradling the rose -->
        <path d="M144 192 C128 212, 114 218, 96 212 C116 200, 132 190, 148 186 Z"
          fill="${p.stemPrimary}" stroke="${p.stemAccent}" stroke-width="1.1"/>
        <path d="M196 192 C214 212, 230 218, 248 210 C226 198, 210 189, 192 186 Z"
          fill="${p.stemPrimary}" stroke="${p.stemAccent}" stroke-width="1.1"/>
      </g>
      <!-- Outer blooming crimson petals -->
      <g data-bloom="outer" style="transform-origin: 170px 146px">
        <path d="M170 42 C218 32, 254 78, 234 128 C216 146, 188 148, 170 142 C152 148, 124 146, 106 128 C86 78, 122 32, 170 42 Z"
          fill="url(#rose-g-${uid})" stroke="${p.flowerHighlight}" stroke-opacity="0.45" stroke-width="1.1"/>
        <path d="M112 96 C62 96, 46 154, 82 192 C112 214, 148 202, 168 176 C144 156, 134 122, 112 96 Z"
          fill="url(#rose-g-${uid})" stroke="${p.flowerHighlight}" stroke-opacity="0.4" stroke-width="1.1"/>
        <path d="M228 96 C278 96, 294 154, 258 192 C228 214, 192 202, 172 176 C196 156, 206 122, 228 96 Z"
          fill="url(#rose-g-${uid})" stroke="${p.flowerHighlight}" stroke-opacity="0.4" stroke-width="1.1"/>
        <path d="M118 164 C104 212, 144 236, 170 222 C196 236, 236 212, 222 164 C202 182, 138 182, 118 164 Z"
          fill="${p.flowerDeep}" stroke="${p.flowerPrimary}" stroke-width="1.2"/>
      </g>
      <!-- Mid-tier sculpted petals -->
      <g data-bloom="mid" style="transform-origin: 170px 142px">
        <path d="M170 68 C206 66, 226 102, 208 136 C194 156, 146 156, 132 136 C114 102, 134 66, 170 68 Z"
          fill="${p.flowerPrimary}" stroke="${p.flowerHighlight}" stroke-opacity="0.55" stroke-width="1"/>
        <path d="M126 114 C94 128, 96 176, 136 188 C158 194, 178 184, 182 164 C158 158, 138 138, 126 114 Z"
          fill="url(#rose-g-${uid})" stroke="${p.flowerHighlight}" stroke-opacity="0.5" stroke-width="1"/>
        <path d="M214 114 C246 128, 244 176, 204 188 C182 194, 162 184, 158 164 C182 158, 202 138, 214 114 Z"
          fill="url(#rose-g-${uid})" stroke="${p.flowerHighlight}" stroke-opacity="0.5" stroke-width="1"/>
      </g>
      <!-- Inner velvet rose spiral & fine botanical ink contour -->
      <g data-bloom="inner" style="transform-origin: 170px 138px">
        <path d="M170 96 C194 96, 204 122, 190 144 C176 164, 146 160, 142 138 C138 118, 154 102, 174 108 C188 112, 190 130, 178 140 C168 148, 154 142, 156 130 C158 122, 168 120, 172 126"
          fill="${p.flowerDeep}" fill-opacity="0.72" stroke="${p.flowerHighlight}" stroke-width="1.45" stroke-linecap="round"/>
        <circle cx="170" cy="131" r="6" fill="${p.flowerHighlight}" fill-opacity="0.35"/>
      </g>
    `,
  },

  "flower.rose.crimson": {
    id: "flower.rose.crimson",
    width: 320,
    height: 360,
    viewBox: "0 0 320 360",
    anchorX: 0.5,
    anchorY: 0.45,
    buildMarkup: (p, uid) => `
      <defs>
        <radialGradient id="crim-${uid}" cx="50%" cy="38%" r="60%">
          <stop offset="0%" stop-color="${p.flowerHighlight}"/>
          <stop offset="48%" stop-color="${p.flowerPrimary}"/>
          <stop offset="100%" stop-color="${p.flowerDeep}"/>
        </radialGradient>
      </defs>
      <path data-grow-path="1" data-grow-len="230"
        d="M160 184 C178 238, 142 292, 168 350"
        fill="none" stroke="${p.stemPrimary}" stroke-width="2.8" stroke-linecap="round"/>
      <path data-grow-path="1" data-grow-len="120"
        d="M164 246 C126 232, 92 246, 74 276 C108 278, 138 266, 162 254"
        fill="${p.stemPrimary}" fill-opacity="0.18" stroke="${p.stemAccent}" stroke-width="1.4"/>
      <g data-bloom="outer" style="transform-origin: 160px 134px">
        <path d="M160 32 C214 30, 256 76, 232 134 C252 174, 210 218, 160 198 C110 218, 68 174, 88 134 C64 76, 106 30, 160 32 Z"
          fill="url(#crim-${uid})" stroke="${p.flowerHighlight}" stroke-opacity="0.5" stroke-width="1.2"/>
        <!-- Fine ink botanical hatching lines -->
        <path d="M160 52 C142 74, 128 96, 124 120 M160 52 C178 74, 192 96, 196 120 M100 144 C122 152, 140 162, 152 176 M220 144 C198 152, 180 162, 168 176"
          fill="none" stroke="${p.ivory}" stroke-opacity="0.18" stroke-width="0.9"/>
      </g>
      <g data-bloom="mid" style="transform-origin: 160px 134px">
        <path d="M160 66 C198 68, 222 108, 198 152 C178 178, 142 178, 122 152 C98 108, 122 68, 160 66 Z"
          fill="${p.flowerPrimary}" stroke="${p.flowerHighlight}" stroke-width="1.15"/>
      </g>
      <g data-bloom="inner" style="transform-origin: 160px 132px">
        <path d="M160 94 C182 94, 192 118, 178 140 C166 156, 142 150, 140 130 C138 112, 152 104, 166 112 C174 118, 172 132, 160 134"
          fill="${p.flowerDeep}" stroke="${p.flowerHighlight}" stroke-width="1.4" stroke-linecap="round"/>
      </g>
    `,
  },

  "flower.bud.red": {
    id: "flower.bud.red",
    width: 180,
    height: 240,
    viewBox: "0 0 180 240",
    anchorX: 0.5,
    anchorY: 0.5,
    buildMarkup: (p, uid) => `
      <defs>
        <linearGradient id="bud-${uid}" x1="20%" y1="0%" x2="80%" y2="100%">
          <stop offset="0%" stop-color="${p.flowerHighlight}"/>
          <stop offset="65%" stop-color="${p.flowerPrimary}"/>
          <stop offset="100%" stop-color="${p.flowerDeep}"/>
        </linearGradient>
      </defs>
      <path data-grow-path="1" data-grow-len="150"
        d="M90 136 C96 172, 78 202, 88 234"
        fill="none" stroke="${p.stemPrimary}" stroke-width="2.4" stroke-linecap="round"/>
      <g data-bloom="outer" style="transform-origin: 90px 118px">
        <path d="M90 34 C124 58, 126 110, 90 138 C54 110, 56 58, 90 34 Z"
          fill="url(#bud-${uid})" stroke="${p.flowerHighlight}" stroke-opacity="0.55" stroke-width="1.1"/>
      </g>
      <g data-bloom="inner" style="transform-origin: 90px 112px">
        <path d="M90 54 C108 72, 108 106, 90 128 C72 106, 72 72, 90 54 Z"
          fill="${p.flowerDeep}" fill-opacity="0.55" stroke="${p.flowerHighlight}" stroke-width="1"/>
      </g>
      <path d="M90 138 C72 134, 58 118, 54 96 C66 112, 78 124, 90 132 C102 124, 114 112, 126 96 C122 118, 108 134, 90 138 Z"
        fill="${p.stemPrimary}" stroke="${p.stemAccent}" stroke-width="1.1"/>
    `,
  },

  "vine.organic.left": {
    id: "vine.organic.left",
    width: 360,
    height: 540,
    viewBox: "0 0 360 540",
    anchorX: 0.45,
    anchorY: 0.5,
    buildMarkup: (p) => `
      <g fill="none" stroke-linecap="round">
        <!-- Main electric cobalt calligraphic vine -->
        <path data-grow-path="1" data-grow-len="620"
          d="M64 520 C122 430, 56 336, 146 254 C216 190, 138 110, 224 28"
          stroke="${p.stemPrimary}" stroke-width="3.2"/>
        <!-- Secondary sweeping tendril -->
        <path data-grow-path="1" data-grow-len="340"
          d="M112 368 C184 344, 246 376, 304 328 C332 304, 314 268, 286 282"
          stroke="${p.stemAccent}" stroke-width="1.9" stroke-opacity="0.9"/>
        <!-- Upper curling tendril -->
        <path data-grow-path="1" data-grow-len="280"
          d="M158 214 C94 186, 56 122, 94 74 C116 46, 146 66, 132 90"
          stroke="${p.stemAccent}" stroke-width="1.6" stroke-opacity="0.82"/>
        <!-- Delicate thorns -->
        <path data-grow-path="1" data-grow-len="80"
          d="M96 420 L114 412 M138 266 L124 252 M186 128 L204 122"
          stroke="${p.stemAccent}" stroke-width="1.6"/>
      </g>
      <!-- Veined botanical leaves sprouting along the cobalt vine -->
      <g data-bloom="outer" style="transform-origin: 146px 254px">
        <path d="M146 254 C194 224, 244 236, 264 268 C220 278, 178 274, 146 254 Z"
          fill="${p.stemPrimary}" fill-opacity="0.24" stroke="${p.stemAccent}" stroke-width="1.4"/>
        <path d="M146 254 C188 250, 222 256, 254 266"
          fill="none" stroke="${p.stemAccent}" stroke-width="0.95"/>
        <path d="M104 342 C60 326, 32 350, 22 384 C58 386, 88 370, 104 342 Z"
          fill="${p.stemPrimary}" fill-opacity="0.22" stroke="${p.stemAccent}" stroke-width="1.35"/>
        <path d="M192 92 C232 76, 272 86, 290 116 C252 124, 218 114, 192 92 Z"
          fill="${p.stemPrimary}" fill-opacity="0.22" stroke="${p.stemAccent}" stroke-width="1.3"/>
      </g>
      <!-- Accent scarlet bud tip -->
      <g data-bloom="inner" style="transform-origin: 224px 30px">
        <path d="M224 10 C240 24, 238 46, 220 56 C206 42, 208 20, 224 10 Z"
          fill="${p.flowerPrimary}" stroke="${p.flowerHighlight}" stroke-width="1"/>
      </g>
    `,
  },

  "vine.organic.right": {
    id: "vine.organic.right",
    width: 480,
    height: 360,
    viewBox: "0 0 480 360",
    anchorX: 0.5,
    anchorY: 0.5,
    buildMarkup: (p) => `
      <g fill="none" stroke-linecap="round">
        <!-- Diagonal organic line weaving gracefully across editorial type -->
        <path data-grow-path="1" data-grow-len="580"
          d="M24 294 C118 256, 174 150, 276 142 C360 136, 408 82, 456 32"
          stroke="${p.stemPrimary}" stroke-width="2.4" stroke-opacity="0.9"/>
        <path data-grow-path="1" data-grow-len="300"
          d="M220 160 C272 214, 344 252, 424 226 C452 216, 452 184, 426 184"
          stroke="${p.stemAccent}" stroke-width="1.5" stroke-opacity="0.8"/>
      </g>
      <g data-bloom="outer" style="transform-origin: 276px 142px">
        <path d="M276 142 C258 98, 280 62, 316 48 C318 86, 304 118, 276 142 Z"
          fill="${p.stemPrimary}" fill-opacity="0.2" stroke="${p.stemAccent}" stroke-width="1.3"/>
        <path d="M138 228 C108 192, 114 150, 144 128 C158 162, 156 198, 138 228 Z"
          fill="${p.stemPrimary}" fill-opacity="0.18" stroke="${p.stemAccent}" stroke-width="1.25"/>
      </g>
      <g data-bloom="inner" style="transform-origin: 452px 34px">
        <circle cx="452" cy="34" r="7" fill="${p.flowerPrimary}" fill-opacity="0.9"/>
        <circle cx="452" cy="34" r="13" fill="none" stroke="${p.flowerHighlight}" stroke-opacity="0.45" stroke-width="1"/>
      </g>
    `,
  },

  "leaf.botanical.bluegreen": {
    id: "leaf.botanical.bluegreen",
    width: 240,
    height: 180,
    viewBox: "0 0 240 180",
    anchorX: 0.5,
    anchorY: 0.5,
    buildMarkup: (p) => `
      <g data-bloom="outer" style="transform-origin: 120px 90px">
        <path d="M22 146 C62 56, 148 22, 222 36 C192 108, 120 156, 22 146 Z"
          fill="${p.stemPrimary}" fill-opacity="0.24" stroke="${p.stemAccent}" stroke-width="1.8"/>
        <path data-grow-path="1" data-grow-len="230"
          d="M22 146 C86 112, 152 76, 218 38"
          fill="none" stroke="${p.stemAccent}" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M84 112 C94 86, 110 70, 130 60 M122 92 C142 94, 162 88, 178 76 M68 122 C88 128, 110 128, 132 120"
          fill="none" stroke="${p.stemAccent}" stroke-opacity="0.72" stroke-width="1"/>
      </g>
    `,
  },

  "leaf.botanical.emerald": {
    id: "leaf.botanical.emerald",
    width: 220,
    height: 190,
    viewBox: "0 0 220 190",
    anchorX: 0.5,
    anchorY: 0.5,
    buildMarkup: (p) => `
      <g data-bloom="outer" style="transform-origin: 110px 95px">
        <path d="M36 164 C28 96, 82 34, 178 24 C174 106, 122 162, 36 164 Z"
          fill="${p.stemPrimary}" fill-opacity="0.2" stroke="${p.stemAccent}" stroke-width="1.6"/>
        <path d="M108 164 C138 124, 176 106, 208 112 C188 148, 152 172, 108 164 Z"
          fill="${p.stemPrimary}" fill-opacity="0.16" stroke="${p.stemAccent}" stroke-width="1.2"/>
        <path data-grow-path="1" data-grow-len="210"
          d="M36 164 C84 118, 130 74, 176 26"
          fill="none" stroke="${p.stemAccent}" stroke-width="1.5"/>
      </g>
    `,
  },

  "decoration.frame.minimal": {
    id: "decoration.frame.minimal",
    width: 400,
    height: 260,
    viewBox: "0 0 400 260",
    anchorX: 0.5,
    anchorY: 0.5,
    buildMarkup: (p) => `
      <g fill="none" stroke="${p.ivory}" stroke-opacity="0.18" stroke-width="0.9">
        <path data-grow-path="1" data-grow-len="400" d="M16 56 L16 16 L84 16 M316 16 L384 16 L384 56"/>
        <path data-grow-path="1" data-grow-len="400" d="M16 204 L16 244 L84 244 M316 244 L384 244 L384 204"/>
      </g>
    `,
  },
};

const FALLBACK_ASSET: BotanicalAssetDefinition = {
  id: "fallback.botanical",
  width: 140,
  height: 140,
  viewBox: "0 0 140 140",
  anchorX: 0.5,
  anchorY: 0.5,
  buildMarkup: (p) => `
    <g data-bloom="outer" style="transform-origin: 70px 70px">
      <circle cx="70" cy="70" r="34" fill="none" stroke="${p.stemAccent}" stroke-opacity="0.35" stroke-width="1.2"/>
      <circle cx="70" cy="70" r="8" fill="${p.flowerPrimary}" fill-opacity="0.6"/>
    </g>
  `,
};

export interface AssetLookupResult {
  definition: BotanicalAssetDefinition;
  isFallback: boolean;
}

export function getBotanicalAsset(assetId: string): AssetLookupResult {
  const found = REGISTRY[assetId];
  if (found) {
    return { definition: found, isFallback: false };
  }
  return { definition: FALLBACK_ASSET, isFallback: true };
}

export function listRegisteredBotanicalAssets(): string[] {
  return Object.keys(REGISTRY);
}
