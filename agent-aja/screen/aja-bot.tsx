import { createContext, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { AjaSide } from "./aja-bot-side";
import { AjaFrontArm } from "./aja-bot-arm";

export type BotMood =
  | "idle"
  | "blink"
  | "happy"
  | "thinking"
  | "sad"
  | "wave"
  | "hello"
  | "beckon"
  | "offer"
  | "watch"
  | "surprised";

// Aja's character: a man in a white thobe and red shemagh. TODO: the drawings in aja-mascot*.svg are
// still the placeholder art this folder started from (they carry another organisation's badge on the chest):
// replace them with Aja's own art, keeping the same file names and the 640×975 frame.
// One picture per gesture (screen/aja-mascot-*.svg), chosen by his mood:
//   idle, blink, surprised,  standing, arms relaxed at his sides                      aja-mascot.svg
//   wave, happy, sad

//   hello                   one polite wave of the hand                              -wave
//   beckon                  arm up, the hand keeps beckoning (peeking from the edge) -beckon
//   thinking                a hand to his chin                                       -think
//   offer                   "please, go ahead": the arm held out to his side         -offer
//   watch                   looking at his wrist                                     -watch
// While he walks he turns and walks in profile (aja-bot-side.tsx), then turns back to face you.
// On top of these his head nods (wave: hello; happy: thanks), bows (sad: apology) or tilts (watch): aja.css.
// (written out in full: the bundler only finds the files from `new URL("…", import.meta.url)` as it stands)
const ART: Record<BotMood, string> = {
  idle: new URL("./aja-mascot.svg", import.meta.url).href,
  wave: new URL("./aja-mascot.svg", import.meta.url).href,
  happy: new URL("./aja-mascot.svg", import.meta.url).href,
  sad: new URL("./aja-mascot.svg", import.meta.url).href,
  blink: new URL("./aja-mascot.svg", import.meta.url).href,
  surprised: new URL("./aja-mascot.svg", import.meta.url).href,
  hello: new URL("./aja-mascot-wave.svg", import.meta.url).href,
  beckon: new URL("./aja-mascot-beckon.svg", import.meta.url).href,
  thinking: new URL("./aja-mascot-think.svg", import.meta.url).href,
  offer: new URL("./aja-mascot-offer.svg", import.meta.url).href,
  watch: new URL("./aja-mascot-watch.svg", import.meta.url).href,
};

// A picture's own animation starts when the picture is first shown, and every <image> of the same
// address shares one clock. So each time a gesture is shown it gets an address of its own
// (…svg?play=7): the gesture then always starts from the beginning and is never "already over".
let plays = 0;
const fresh = (base: string) => `${base}?play=${++plays}`;

// The drawings are 640×975, one picture. To make him move like a person it is shown in layers, each
// the same picture clipped to a part of him: the head (turns toward the pointer), the body, and a
// foot on each side (they take turns to step). At his size a seam of a few units is under a pixel.
// The drawing is only a reference: his body is drawn smaller and his head bigger, so his face and badge read.
const BODY_SCALE = 0.88;
const CROP = { x: 50, y: 40, width: 520, height: 940 };
const ART_WIDTH = 640;
const ART_HEIGHT = 975;
const NECK = { x: 290, y: 240 }; // where the head turns
const HEAD = { x: 160, y: 0, width: 240, height: NECK.y };
const FEET_Y = 926; // below this are his shoes and the hem of the thobe (also where he stands)
const MIDDLE_X = 290;
const SIDE_MIDDLE_X = 300; // the middle of his side view (aja-bot-side.tsx)
// His eyes, eyebrows and mouth are not in the drawing: they are drawn here so they can blink, look
// around and change with his mood. (Coordinates are those of the 640×975 picture.)
const MOUTHS = {
  calm: "M273 205.5Q285 209.5 298 204.5",
  happy: "M270.5 203.5Q285 214 299.5 203.5",
  sad: "M273.5 209.5Q285.5 203.5 297 209.5",
  thinking: "M274 207Q283 208.5 296 204",
} as const;
/** Half of a turn: the figure squeezes to a sliver, changes view, and opens out again (aja.css). */
const TURN_MS = 150;
const EYES = [
  { x: 267.3, y: 175.9 },
  { x: 301.9, y: 175.9 },
];

/** Kept for <Aja emblem=…/>: the badge on his chest is fixed in the drawing. */
export const AjaEmblemContext = createContext<string | undefined>(undefined);

/**
 * "أجا". His mood chooses the gesture and the expression; `look` turns his head and eyes toward
 * the pointer (-1..1 on each axis). While his button has the `is-walking` class (aja.css) his
 * feet take turns to step.
 */
export function AjaBot({
  mood = "idle",
  look = { x: 0, y: 0 },
  size = 72,
  className = "",
  walking = false,
  walkDir = 1,
  portrait = false,
}: {
  /** Head and shoulders only, for small avatars (the chat's header): his face reads at that size. */
  portrait?: boolean;
  mood?: BotMood;
  /** Walking: he turns to the side and takes steps (toward `walkDir`: +1 right, -1 left), then turns back. */
  walking?: boolean;
  walkDir?: 1 | -1;
  look?: { x: number; y: number };
  size?: number;
  className?: string;
  /** Kept for the existing callers; see AjaEmblemContext. */
  emblem?: string;
}) {
  const base = ART[mood];
  // The picture shown. A new gesture is fetched under a fresh address first, so that he never
  // loses a layer while it loads.
  const [shown, setShown] = useState(() => ({ base, src: fresh(base) }));
  const wanted = useRef(base);
  useEffect(() => {
    if (wanted.current === base) return;
    wanted.current = base;
    const next = fresh(base);
    let live = true;
    const loader = new Image();
    loader.onload = loader.onerror = () => {
      if (live) setShown({ base, src: next });
    };
    loader.src = next;
    return () => {
      live = false;
    };
  }, [base]);
  const art = shown.src;

  // Walking: he turns (a quick squeeze of the whole figure), is drawn from the side while he walks, and turns
  // back when he stops. Beckoning from the edge or holding out his hand, he stays facing you.
  const walkingNow = walking && mood !== "beckon" && mood !== "offer";
  const [side, setSide] = useState(walkingNow);
  const [turn, setTurn] = useState<"out" | "in" | null>(null);
  useEffect(() => {
    if (walkingNow === side) {
      setTurn(null);
      return;
    }
    let inTimer = 0;
    setTurn("out");
    const outTimer = window.setTimeout(() => {
      setSide(walkingNow);
      setTurn("in");
      inTimer = window.setTimeout(() => setTurn(null), TURN_MS);
    }, TURN_MS);
    return () => {
      window.clearTimeout(outTimer);
      window.clearTimeout(inTimer);
    };
  }, [walkingNow, side]);

  const expression =
    mood === "happy" || mood === "wave"
      ? "happy"
      : mood === "sad" || mood === "watch" || mood === "surprised" || mood === "thinking"
        ? mood === "watch"
          ? "sad" // checking the time because the answer is taking long: he is a little fed up
          : mood
        : "calm";
  const eyeState = mood === "blink" ? "closed" : expression === "calm" ? "open" : expression;
  // Thinking: looks up and to the side, the way a person does while he works something out.
  // Watching his wrist: looks down at it.
  const gaze = mood === "thinking" ? { x: 0.8, y: -0.9 } : mood === "watch" ? { x: -0.5, y: 1.4 } : look;
  const id = useId().replace(/:/g, "");
  const layer = (clip: string) => (
    <image key={`${art}-${clip}`} href={art} width={ART_WIDTH} height={ART_HEIGHT} clipPath={`url(#${id}-${clip})`} />
  );
  const feetPath = (x: number, width: number) => `M${x} ${FEET_Y}h${width}v${ART_HEIGHT - FEET_Y}h-${width}z`;

  return (
    <svg
      viewBox={portrait ? "162 172 256 256" : `${CROP.x} ${CROP.y} ${CROP.width} ${CROP.height}`}
      width={size}
      height={portrait ? size : (size * 20) / 16}
      preserveAspectRatio="xMidYMax meet"
      className={`aja-bot aja-bot--${mood}${turn ? ` is-turning-${turn}` : ""} ${className}`}
      style={{ "--look-x": look.x, "--look-y": look.y } as CSSProperties}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={`${id}-body`}>
          {/* everything but the head and the feet */}
          <path
            clipRule="evenodd"
            d={`M0 0H${ART_WIDTH}V${ART_HEIGHT}H0z M${HEAD.x} ${HEAD.y}h${HEAD.width}v${HEAD.height}h-${HEAD.width}z ${feetPath(0, ART_WIDTH)}`}
          />
        </clipPath>
        <clipPath id={`${id}-head`}>
          <rect x={HEAD.x} y={HEAD.y} width={HEAD.width} height={HEAD.height} />
        </clipPath>
        <clipPath id={`${id}-footL`}>
          <path d={feetPath(0, MIDDLE_X)} />
        </clipPath>
        <clipPath id={`${id}-footR`}>
          <path d={feetPath(MIDDLE_X, ART_WIDTH - MIDDLE_X)} />
        </clipPath>
      </defs>

      <ellipse className="aja-bot__ground" cx="290" cy="959" rx={190 * BODY_SCALE} ry="6" />
      <g transform={`translate(${MIDDLE_X} ${FEET_Y}) scale(${BODY_SCALE}) translate(${-MIDDLE_X} ${-FEET_Y})`}>
        {side ? (
          // he faces right; walking left he is mirrored about the middle of the drawing
          <g transform={walkDir === 1 ? undefined : `translate(${SIDE_MIDDLE_X * 2} 0) scale(-1 1)`}>
            <AjaSide id={id} />
          </g>
        ) : (
          <>
          {layer("footL")}
          {layer("footR")}
          <g className="aja-bot__body">
            {layer("body")}
            {(mood === "hello" || mood === "watch") && <AjaFrontArm gesture={mood === "hello" ? "wave" : "watch"} />}
            <g className="aja-bot__nod">
              <g className="aja-bot__head">
                {layer("head")}
                <g className={`aja-bot__face aja-bot__face--${expression}`}>
                  <path className="aja-bot__brow aja-bot__brow--l" d="M254 172Q265 165.5 277.5 169.5" />
                  <path className="aja-bot__brow aja-bot__brow--r" d="M291.5 169.5Q304 165.5 316 172" />
                  <g
                    className={`aja-bot__eyes aja-bot__eyes--${eyeState}`}
                    style={{ transform: `translate(${gaze.x * 2.6}px, ${gaze.y * 1.8}px)` }}
                  >
                    {EYES.map((eye) => (
                      <ellipse key={eye.x} className="aja-bot__eye" cx={eye.x} cy={eye.y} rx="3.8" ry="4.8" />
                    ))}
                  </g>
                  {expression === "surprised" ? (
                    <ellipse className="aja-bot__mouth aja-bot__mouth--open" cx="285.5" cy="207" rx="4.2" ry="5.6" />
                  ) : (
                    <path className="aja-bot__mouth" d={MOUTHS[expression]} />
                  )}
                </g>
              </g>
            </g>
            {mood === "watch" && (
              <g className="aja-bot__watch">
                {/* the watch on his wrist: it shows once his arm is up */}
                <g transform="translate(256 361) rotate(-38)">
                  <rect x="-17" y="-6" width="34" height="12" rx="3" className="aja-bot__strap" />
                  <circle r="13" className="aja-bot__clock-face" />
                  <line x1="0" y1="0" x2="0" y2="-6.5" className="aja-bot__clock-hand aja-bot__clock-hand--thick" />
                  <line x1="0" y1="0" x2="0" y2="-9.5" className="aja-bot__clock-hand">
                    <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="3s" repeatCount="indefinite" />
                  </line>
                </g>
              </g>
            )}
          </g>
          </>
        )}
      </g>
    </svg>
  );
}




