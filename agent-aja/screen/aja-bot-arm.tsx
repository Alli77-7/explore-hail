// The arm he moves in front of you: the right one (viewer's right) to wave "hello", the left one (mirrored)
// to look at his watch. The drawings of those gestures (aja-mascot-wave.svg, -watch.svg) have no such arm:
// it is drawn here, in two parts (upper arm, then forearm with the hand) so the elbow really bends and each
// part can be timed on its own (aja.css, .aja-arm--wave / --watch). The pieces are the guide's own,
// as they hang in the standing drawing, so he does not change shape when the gesture starts or ends.
// Coordinates are those of that drawing (its viewBox starts at -20 -100).

const INK = "#005d45";
const THOBE = "#f6fbf8";
const line = { fill: "none", stroke: INK, strokeWidth: 4.21, strokeLinejoin: "round", strokeLinecap: "round" } as const;

const SHOULDER = { x: 356, y: 183 };
const ELBOW = { x: 389, y: 331 };

export function AjaFrontArm({ gesture }: { gesture: "wave" | "watch" }) {
  return (
    <g transform={`translate(20 100)${gesture === "watch" ? " matrix(-1 0 0 1 533 0)" : ""}`} className={`aja-arm aja-arm--${gesture}`}>
      <g transform={`translate(${SHOULDER.x} ${SHOULDER.y})`}>
        <g className="aja-arm__upper">
          <g transform={`translate(${-SHOULDER.x} ${-SHOULDER.y})`}>
            {/* the round of the elbow: under the sleeves, so it only shows (with its outline) where the bend opens */}
            <circle cx={ELBOW.x} cy={ELBOW.y} r="28.4" fill={THOBE} stroke={INK} strokeWidth="4.21" />
            <path d="M347 298L363.5 342.5L415 319L367 183L355 173L345 185Z" fill={THOBE} />
            <path d="M347 298L363.5 342.5" {...line} />
            <path d="M367 183L415 319" {...line} />
            <g transform={`translate(${ELBOW.x} ${ELBOW.y})`}>
              <g className="aja-arm__fore">
                <g transform={`translate(${-ELBOW.x} ${-ELBOW.y})`}>
                 <g transform={`translate(${ELBOW.x} ${ELBOW.y})`}>
                  <g className="aja-arm__squash">
                   <g transform={`translate(${-ELBOW.x} ${-ELBOW.y})`}>
                  <path d="M359.5 350.5Q373.5 359.5 389.5 353.5" {...line} />
                  <circle cx={ELBOW.x} cy={ELBOW.y} r="27" fill={THOBE} />
                  <path d="M363.5 342.5L415 319L464 455L413 476Z" fill={THOBE} />
                  <path d="M418.3 455L458.3 439.2" stroke={INK} strokeWidth="4.21" fill="none" />
                  <g transform="translate(438.5 465.5)">
                    <g className="aja-arm__hand">
                      <g transform="rotate(-20.2)">
                        <path d="M-21 -3L-22 36Q-22 62-7 64Q9 66 16 58Q22 49 21 32L21 -3Z" fill="#fff" stroke={INK} strokeWidth="4.21" strokeLinejoin="round" />
                        <path d="M-21 12Q-38 24-34 42Q-31 50-23 42L-20 32" fill="#fff" stroke={INK} strokeWidth="4.21" strokeLinejoin="round" strokeLinecap="round" />
                        <path d="M-9 44L-9 60M2 46L2 63M12 44L12 59" fill="none" stroke={INK} strokeWidth="2.88" strokeLinecap="round" />
                      </g>
                    </g>
                  </g>
                  <path d="M363.5 342.5L413 476L464 455L415 319" {...line} />
                   </g>
                  </g>
                 </g>
                </g>
              </g>
            </g>
          </g>
        </g>
      </g>
    </g>
  );
}
