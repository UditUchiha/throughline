import type { KnownSource } from '@/lib/agent-events';
import { CORPUS_SIZE, lineLabel } from '@/lib/lines';
import { formatIsoDate } from '@/lib/passage';
import { RECORDINGS, START_FIGURE } from '@/lib/recordings';
import { Strip } from './Lines';

const { read, chat, notes, recorded, slug } = START_FIGURE;
const QUESTION = RECORDINGS.find((recording) => recording.slug === slug)?.question;

/** One recorded question drawn as a line map: every document it could have stopped at. */
export function StartFigure() {
  return (
    <figure>
      <div className="hidden overflow-hidden lg:block">
        <Wide />
      </div>
      <div className="gap-x-12 md:flex md:items-end lg:hidden">
        <Tall />
        <AnswerWithStops className="pop-late mt-9 max-w-[62ch] md:mt-0 md:pb-1" />
      </div>
      <figcaption className="mt-4 text-base leading-[23px] text-soft">
        A real run from {formatIsoDate(recorded)}. Every notch is a document. The tall ones were
        read, and the two numbered ones hold the answer.
      </figcaption>
    </figure>
  );
}

function Wide() {
  return (
    <div className="relative h-[512px] w-[1132px] max-xl:[zoom:0.775]">
      <svg aria-hidden="true" width="1132" height="512" className="absolute inset-0">
        <Track step={1} line="all" d="M226 250 H268" />
        <Track step={1} line="chat" d="M264 250 L334 180 H340" />
        <Track step={1} line="notes" d="M264 250 L334 320 H340" />
        <Track step={1} line="mail" d="M264 250 H340" />
        <Track step={2} line="chat" d="M340 180 H716" />
        <Track step={2} line="mail" d="M340 250 H712" />
        <Track step={2} line="notes" d="M340 320 H716" />
        <Track step={4} line="chat" d="M716 180 L786 250 H800" />
        <Track step={4} line="notes" d="M716 320 L786 250 H800" />
        <Track step={3} line="chat" d="M391 168 V134" thin />
        <Track step={3} line="notes" d="M417 332 V360" thin />
        {/* Nothing in the email answered it, so that line ends here. */}
        <path d="M714 236 V264" className="track pop on-mail [stroke-width:6]" />
      </svg>
      <Source line="chat" left={340} top={180} width={376} pitch={4.4} />
      <Source line="mail" left={340} top={250} width={376} pitch={4.4} />
      <Source line="notes" left={340} top={320} width={376} pitch={4.4} />
      <p className="heading absolute top-[178px] left-0 w-[214px] text-[23px] leading-[27px]">
        {QUESTION}
      </p>
      <span aria-hidden="true" className="node" style={{ left: 214, top: 238 }} />
      <Quote source={chat} style={{ left: 340, top: 36, width: 372, height: 98 }} />
      <Quote source={notes} style={{ left: 340, top: 360, width: 372, height: 148 }} />
      <Stop line="chat" label={1} x={391} y={180} />
      <Stop line="notes" label={2} x={417} y={320} />
      <span aria-hidden="true" className="node last pop-late" style={{ left: 797, top: 233 }} />
      <div className="pop-late absolute top-0 left-[846px] flex h-[500px] w-[286px] items-center">
        <AnswerWithStops />
      </div>
    </div>
  );
}

function Tall() {
  return (
    <div className="relative h-[640px] w-[350px] flex-none max-[389px]:[zoom:0.9] max-[359px]:[zoom:0.8]">
      <svg
        aria-hidden="true"
        width="350"
        height="640"
        className="absolute inset-0 overflow-visible"
      >
        <Track step={1} line="all" d="M12 100 V150" />
        <Track step={1} line="chat" d="M12 134 L32 154 H40" />
        <Track step={1} line="mail" d="M12 146 V310 L32 330 H40" />
        <Track step={1} line="notes" d="M3 100 V358 L23 378 H40" />
        <Track step={2} line="chat" d="M40 154 H318 L338 174 V620" />
        <Track step={2} line="mail" d="M40 330 H314" />
        <Track step={2} line="notes" d="M40 378 H309 L329 398 V620" />
        <Track step={3} line="chat" d="M78 166 V184" thin />
        <Track step={3} line="notes" d="M98 390 V408" thin />
        <path d="M314 317 V343" className="track pop on-mail [stroke-width:6]" />
      </svg>
      <p className="heading absolute top-0 left-0 w-[350px] text-[22px] leading-[26px]">
        {QUESTION}
      </p>
      <span
        aria-hidden="true"
        className="node"
        style={{ left: -4, top: 86, width: 26, height: 22, borderRadius: 11 }}
      />
      <Source line="chat" left={40} top={154} width={266} pitch={3.3} />
      <Source line="mail" left={40} top={330} width={266} pitch={3.3} />
      <Source line="notes" left={40} top={378} width={266} pitch={3.3} />
      <Quote source={chat} style={{ left: 40, top: 182, width: 276, height: 116 }} />
      <Quote source={notes} style={{ left: 40, top: 406, width: 276, height: 198 }} />
      <Stop line="chat" label={1} x={78} y={154} />
      <Stop line="notes" label={2} x={98} y={378} />
      <span
        aria-hidden="true"
        className="node last pop-late"
        style={{ left: 316, top: 608, width: 36, height: 30, borderRadius: 15 }}
      />
    </div>
  );
}

/** `step` is when it is drawn: out to the sources, along them, up to a quote, on to the answer. */
function Track({
  step,
  line,
  d,
  thin = false,
}: {
  step: 1 | 2 | 3 | 4;
  line: KnownSource | 'all';
  d: string;
  thin?: boolean;
}) {
  return (
    <path
      d={d}
      pathLength={1}
      className={`track draw on-${line} ${thin ? '[stroke-width:4]' : ''}`}
      style={{ animationDelay: `${[300, 700, 1250, 1450][step - 1]}ms` }}
    />
  );
}

function Source({
  line,
  left,
  top,
  width,
  pitch,
}: {
  line: KnownSource;
  left: number;
  top: number;
  width: number;
  pitch: number;
}) {
  return (
    <>
      <div className="absolute" style={{ left, top: top - 15 }}>
        <Strip line={line} count={CORPUS_SIZE[line]} read={read[line]} pitch={pitch} />
      </div>
      <span
        className={`on-${line} absolute text-right text-base leading-5 font-bold text-line`}
        style={{ left, top: top - 30, width: width - 30 }}
      >
        {lineLabel(line, CORPUS_SIZE[line])}
      </span>
    </>
  );
}

function Quote({
  source,
  style,
}: {
  source: { title: string; speaker?: string; quote: string };
  style: React.CSSProperties;
}) {
  return (
    <div className="pop absolute bg-tint px-4 pt-3 pb-3.5" style={style}>
      <p className="text-base leading-[22px] font-bold">{source.title}</p>
      <p className="mt-1 text-lg leading-[26px]">
        {source.speaker && <span className="font-semibold">{source.speaker}: </span>}
        <mark className="mark sweep [animation-delay:1500ms]">{source.quote}</mark>
      </p>
    </div>
  );
}

function Stop({ line, label, x, y }: { line: KnownSource; label: number; x: number; y: number }) {
  return (
    <span
      aria-hidden="true"
      className={`station pop on-${line} absolute`}
      style={{ left: x - 14, top: y - 14 }}
    >
      {label}
    </span>
  );
}

function AnswerWithStops({ className = '' }: { className?: string }) {
  return (
    <p className={`text-lg leading-7 ${className}`}>
      {([chat, notes] as const).map(({ claim }, index) => {
        const split = claim.lastIndexOf(' ') + 1;
        return (
          <span key={claim}>
            {claim.slice(0, split)}
            <span className="whitespace-nowrap">
              {claim.slice(split)}
              <span
                className={`station here ml-1.5 align-[1px] ${index === 0 ? 'on-chat' : 'on-notes'}`}
              >
                {index + 1}
              </span>
              .
            </span>{' '}
          </span>
        );
      })}
    </p>
  );
}
