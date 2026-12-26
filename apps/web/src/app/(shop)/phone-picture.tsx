/** A drawing of one kept thing in the app. Only a picture: nothing in it can be pressed. */
export function PhonePicture() {
  return (
    <figure className="mx-auto w-full max-w-[17rem]">
      <div
        role="img"
        aria-label="The app on a phone, showing a pair of vintage skis kept in storage"
        className="rounded-[2.6rem] border-[7px] border-[#1d3a2e] bg-paper p-3 text-ink shadow-2xl"
      >
        <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-line-strong" />
        <svg viewBox="0 0 240 250" className="w-full rounded-2xl bg-ivory" aria-hidden="true">
          <ellipse cx="120" cy="229" rx="62" ry="5" fill="#e3cfa4" />
          <Ski at={101} turn={-2.5} />
          <Ski at={139} turn={2.5} />
        </svg>
        <div aria-hidden="true" className="px-1 pb-3 pt-3">
          <p className="font-display text-lg font-bold">Vintage skis</p>
          <p className="text-sm text-muted">In storage</p>
          <p className="mt-3 rounded-xl bg-ink py-3 text-center text-sm font-semibold text-white">
            Bring it home
          </p>
        </div>
      </div>
      <figcaption className="mt-5 text-center font-display text-xl">
        Winter will be back.
      </figcaption>
    </figure>
  );
}

/** One wooden ski standing on its tail, `at` so far from the left, leaning by `turn` degrees. */
function Ski({ at, turn }: { at: number; turn: number }) {
  return (
    <g transform={`translate(${at} 0) rotate(${turn} 0 228)`}>
      <path
        d="M0 14C6 20 10.5 31 10.5 44C10.5 80 7.5 100 7.5 135C7.5 170 9.5 195 9.5 222Q9.5 228 4 228H-4Q-9.5 228 -9.5 222C-9.5 195 -7.5 170 -7.5 135C-7.5 100 -10.5 80 -10.5 44C-10.5 31 -6 20 0 14Z"
        fill="#b06a35"
        stroke="#6f3d1a"
        strokeWidth="1"
      />
      <path d="M0 48V120M0 172V218" stroke="#7d4720" strokeWidth="1.6" />
      <path d="M-10.3 50H10.3M-10.2 55H10.2" stroke="#fbf1dc" strokeWidth="2" />
      {/* Worn varnish. */}
      <path
        d="M-5 72L-4 88M5 184L6 200M4.5 98L4 106"
        stroke="#d89d63"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      {/* Leather binding on a metal plate. */}
      <rect x="-7.5" y="130" width="15" height="34" rx="1.5" fill="#9a9d98" />
      <path d="M-11 136Q0 129 11 136V145Q0 138 -11 145Z" fill="#3b2417" />
      <path d="M-9 154Q0 159 9 154V159Q0 164 -9 159Z" fill="#3b2417" />
      <rect x="-2.5" y="133" width="5" height="7" rx="1" fill="#d8c27a" />
    </g>
  );
}
