// Aja from the side, for when he walks. Drawn in the same flat style as the front view: green outline,
// white thobe, red shemagh, a badge on his chest (placeholder art, see aja-bot.tsx). Coordinates are those of the 640×975 front drawing, so he stands in the same place and at the
// same size; he faces right (the caller mirrors him to face left).
//
// He is made of parts that move on their own (aja.css, .aja-side__*): each shoe, each arm (upper arm
// and forearm, so the elbow bends), the hem of the thobe (it swings forward as a leg passes), the body (bobs
// and leans) and the head. A part that moves is wrapped in a <g transform="translate(pivot)"> and the <g>
// inside it is animated, so it turns about the pivot.

const INK = "#005d45";
const THOBE = "#f6fbf8";
const GROUND = 959;
const SHOULDER = { x: 300, y: 292 };
const HIP_Y = 560; // the skirt of the thobe swings about here
const STROKE = 5;

const outline = { stroke: INK, strokeWidth: STROKE, strokeLinejoin: "round", strokeLinecap: "round" } as const;

// The thobe, from the shoulders to the hem: a slight chest, a straight back, a skirt that flares a little.
const THOBE_PATH =
  "M246 292C250 272 274 266 300 266H336C352 270 360 290 360 312C364 380 362 460 364 540C366 660 374 780 386 906Q300 926 214 906C226 790 236 670 240 550C242 460 240 380 246 292Z";

/** One arm hanging from the shoulder; the forearm is its own part so the elbow can bend. */
function Arm({ x, which }: { x: number; which: "near" | "far" }) {
  return (
    <g transform={`translate(${x} ${SHOULDER.y})`}>
      <g className={`aja-side__arm aja-side__arm--${which}`}>
        <path d="M-24 2Q-24 -22 0 -22Q24 -22 24 2L22 132H-21Z" fill={THOBE} {...outline} />
        <g transform="translate(0 130)">
          <g className={`aja-side__forearm aja-side__forearm--${which}`}>
            <circle r="21" fill={THOBE} />
            <path d="M-21 0H22L19 104H-18Z" fill={THOBE} {...outline} />
            <rect x="-21" y="96" width="42" height="14" rx="3" fill={THOBE} {...outline} />
            <path d="M-14 110C-17 134-14 154 0 156C13 154 16 134 14 110Z" fill="#fff" {...outline} />
            <path d="M14 116C24 124 26 138 20 146" fill="none" {...outline} />
          </g>
        </g>
      </g>
    </g>
  );
}

/** One shoe, its origin at the heel on the ground. */
function Shoe({ className }: { className: string }) {
  return (
    <g transform={`translate(296 ${GROUND})`}>
      <g className={`aja-side__shoe ${className}`}>
        <path d="M-38 -2H46Q62 -2 62 -16Q62 -30 44 -32L-18 -36Q-38 -36 -38 -18Z" fill={INK} />
        <path d="M-24 -24H8" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" fill="none" />
      </g>
    </g>
  );
}

export function AjaSide({ id }: { id: string }) {
  const ghutra = `${id}-ghutra`;
  const skirt = `${id}-skirt`;
  const upper = `${id}-upper`;
  return (
    <g className="aja-side">
      <defs>
        <pattern id={ghutra} width="12" height="12" patternUnits="userSpaceOnUse">
          <rect width="12" height="12" fill="#fff" />
          <path d="M0 0L12 12M12 0L0 12" stroke="#c20f2f" strokeWidth="2.6" />
        </pattern>
        {/* the thobe is drawn twice: the top half stays still, the skirt below the hips swings */}
        <clipPath id={upper}>
          <rect x="0" y="0" width="640" height={HIP_Y} />
        </clipPath>
        <clipPath id={skirt}>
          <rect x="0" y={HIP_Y} width="640" height="400" />
        </clipPath>
      </defs>

      <Shoe className="aja-side__shoe--far" />
      <Shoe className="aja-side__shoe--near" />

      <g transform={`translate(${SHOULDER.x} 926)`}>
        <g className="aja-side__body">
          <g transform={`translate(${-SHOULDER.x} -926)`}>
            <Arm x={288} which="far" />

            <g clipPath={`url(#${skirt})`}>
              <g transform={`translate(0 ${HIP_Y})`}>
                <g className="aja-side__skirt">
                  <g transform={`translate(0 ${-HIP_Y})`}>
                    <path d={THOBE_PATH} fill={THOBE} {...outline} />
                    <path d="M300 590L303 880" stroke={INK} strokeWidth="3.5" strokeLinecap="round" opacity="0.5" />
                  </g>
                </g>
              </g>
            </g>
            <g clipPath={`url(#${upper})`}>
              <path d={THOBE_PATH} fill={THOBE} {...outline} />
            </g>
            <path d="M298 266H338L342 284H294Z" fill={THOBE} {...outline} />
            <circle cx="338" cy="278" r="3" fill={INK} />
            <path d="M340 290L343 420" stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none" />
            {/* the badge on its lanyard */}
            <path d="M322 268L358 344" stroke={INK} strokeWidth="3" strokeLinecap="round" />
            <rect x="354" y="336" width="20" height="100" rx="5" fill={INK} />
            <circle cx="364" cy="402" r="5.5" fill="#fff" />

            {/* the head turns a little against the body's bounce */}
            <g transform="translate(306 262) scale(1.2)">
              <g className="aja-side__head">
                <g transform="translate(-306 -262)">
                  <path d="M304 248L306 274H338L336 248Z" fill="#fff" {...outline} />
                  <path
                    d="M298 150L338 148C341 160 342 168 346 176L358 192C360 198 354 200 347 201L347 213C349 218 347 223 343 225L338 246C332 254 318 256 300 254Z"
                    fill="#fff"
                    {...outline}
                  />
                  <path d="M308 205C312 232 324 254 342 252L338 240C342 232 346 228 347 222C330 228 318 222 308 205Z" fill={INK} />
                  <circle cx="331" cy="172" r="4" fill={INK} />
                  <path d="M321 163Q331 158 342 162" stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none" />
                  <path
                    d="M236 140C236 112 262 98 292 98C322 98 340 118 340 148C328 154 316 162 312 184L308 236L300 258L252 270C236 252 228 190 236 140Z"
                    fill={`url(#${ghutra})`}
                    {...outline}
                  />
                  <path d="M238 134C268 118 312 118 340 136" stroke={INK} strokeWidth="9" strokeLinecap="round" fill="none" />
                </g>
              </g>
            </g>

            <Arm x={SHOULDER.x} which="near" />
          </g>
        </g>
      </g>
    </g>
  );
}
