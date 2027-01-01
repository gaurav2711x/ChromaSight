import { useEffect, useRef } from 'react';

interface StartScreenProps {
  onStart: () => void;
  onHowItWorks: () => void;
}

/**
 * Animated hero illustration: a face whose skin tint pulses subtly in time
 * with a drawn pulse waveform on <canvas>. Zero external assets.
 */
function HeroPulseIllustration() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    const start = performance.now();

    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 360;
      const h = canvas.clientHeight || 82;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const t = prefersReduced ? 0 : (now - start) / 1000;
      const freq = 1.2; // 72 BPM illustrative rhythm
      const midY = h / 2;

      // Grid line
      ctx.strokeStyle = '#E2E6F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();

      // Scrolling pulse wave
      ctx.strokeStyle = '#E5486A';
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();

      let headY = midY;
      const samples = 140;
      for (let i = 0; i < samples; i++) {
        const u = i / (samples - 1);
        const phase = 2 * Math.PI * (freq * (u * 3.0 - t * 0.75));
        const p =
          Math.sin(phase) +
          0.32 * Math.sin(2 * phase - 0.5) +
          0.1 * Math.sin(3 * phase - 1.0);
        const x = u * (w - 10);
        const y = midY - p * (h * 0.25);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        if (i === samples - 1) headY = y;
      }
      ctx.stroke();

      ctx.fillStyle = '#E5486A';
      ctx.beginPath();
      ctx.arc(w - 10, headY, 4.5, 0, Math.PI * 2);
      ctx.fill();

      if (!prefersReduced) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-[#E2E6F0] bg-[#FFFFFF] p-6 shadow-sm">
      <div className="flex items-center justify-between text-xs text-[#56627A]">
        <span className="font-semibold text-[#14203A]">Example illustration</span>
        <span className="rounded-full bg-[#FDECEF] px-2.5 py-0.5 font-semibold text-[#E5486A]">
          ~1% tint shift
        </span>
      </div>

      {/* Drawn face whose skin tint pulses subtly */}
      <div className="mt-4 flex justify-center">
        <div className="relative flex h-56 w-56 items-center justify-center rounded-2xl bg-[#F7F8FC]">
          <svg
            viewBox="0 0 200 220"
            className="h-48 w-48"
            aria-label="Illustration of a face with forehead and cheek skin patches pulsing subtly"
          >
            {/* Face frame box */}
            <rect
              x="28"
              y="18"
              width="144"
              height="184"
              rx="16"
              fill="none"
              stroke="#3B3FD8"
              strokeWidth="2"
              strokeDasharray="6 5"
            />
            {/* Shoulders */}
            <path d="M40 202c10-28 32-40 60-40s50 12 60 40" fill="#D8DFEE" />
            {/* Neck */}
            <rect x="82" y="140" width="36" height="32" rx="10" fill="#E3BCA6" className="cs-skin-pulse" />
            {/* Head */}
            <ellipse cx="100" cy="104" rx="52" ry="64" fill="#EAC6B0" className="cs-skin-pulse" />
            {/* Hair */}
            <path d="M48 92c2-34 22-56 52-56s50 22 52 56c-14-14-30-20-52-20s-38 6-52 20z" fill="#2A3347" />
            {/* Eyes */}
            <ellipse cx="81" cy="100" rx="5" ry="4" fill="#14203A" />
            <ellipse cx="119" cy="100" rx="5" ry="4" fill="#14203A" />
            {/* Subtle smile */}
            <path d="M88 134c4 5 20 5 24 0" fill="none" stroke="#9B6E5C" strokeWidth="2.5" strokeLinecap="round" />
            {/* Forehead skin patch */}
            <rect
              x="72"
              y="58"
              width="56"
              height="20"
              rx="4"
              fill="#E5486A"
              fillOpacity="0.24"
              stroke="#E5486A"
              strokeWidth="1.6"
            />
            {/* Cheek skin patches */}
            <rect
              x="60"
              y="112"
              width="24"
              height="16"
              rx="4"
              fill="#E5486A"
              fillOpacity="0.24"
              stroke="#E5486A"
              strokeWidth="1.6"
            />
            <rect
              x="116"
              y="112"
              width="24"
              height="16"
              rx="4"
              fill="#E5486A"
              fillOpacity="0.24"
              stroke="#E5486A"
              strokeWidth="1.6"
            />
          </svg>
        </div>
      </div>

      {/* Drawn waveform synced with tint pulse */}
      <div className="mt-4 rounded-xl bg-[#F7F8FC] px-3 py-2">
        <canvas
          ref={canvasRef}
          className="h-[76px] w-full"
          aria-label="Animated illustrative heartbeat waveform"
        />
      </div>
    </div>
  );
}

export function StartScreen({ onStart, onHowItWorks }: StartScreenProps) {
  return (
    <main className="cs-enter w-full flex-1 bg-[#F7F8FC] text-[#14203A]">
      {/* 2. Hero — full viewport height (100dvh) */}
      <section className="flex min-h-[calc(100dvh-64px)] w-full items-center bg-[#FFFFFF] px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto grid w-full max-w-[1280px] grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <h1 className="text-4xl font-bold tracking-tight text-[#14203A] sm:text-5xl lg:text-6xl">
              ChromaSight
            </h1>
            <p className="mt-5 max-w-xl text-xl leading-relaxed text-[#56627A] sm:text-2xl">
              Mode 1 estimates a person’s pulse from an ordinary laptop webcam.
            </p>
            <p className="mt-3 max-w-xl text-sm text-[#56627A]">
              Runs offline in your browser with real signal processing and simulated vital signs for demonstration.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onStart}
                className="rounded-xl bg-[#3B3FD8] px-7 py-3.5 text-base font-semibold text-[#FFFFFF] transition-colors duration-200 hover:bg-[#2F33B5]"
              >
                Start Analysis
              </button>
              <button
                type="button"
                onClick={onHowItWorks}
                className="rounded-xl border border-[#D5DBE8] bg-[#FFFFFF] px-6 py-3.5 text-base font-semibold text-[#14203A] transition-colors duration-200 hover:border-[#3B3FD8] hover:text-[#3B3FD8]"
              >
                See how it works
              </button>
            </div>
          </div>

          <div className="lg:col-span-5">
            <HeroPulseIllustration />
          </div>
        </div>
      </section>

      {/* 3. The problem */}
      <section id="problem" className="w-full px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-[1280px]">
          <div className="max-w-3xl">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#3B3FD8]">
              The problem
            </h2>
            <p className="mt-3 text-2xl font-semibold leading-snug text-[#14203A] sm:text-3xl">
              Measuring a pulse usually needs a finger clip, chest strap or watch. A camera is already in most laptops and phones.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[
              { title: 'Finger clips', body: 'Need dedicated hardware placed directly on the fingertip.' },
              { title: 'Chest straps & watches', body: 'Must be worn continuously and charged separately.' },
              { title: 'Laptop webcam', body: 'Already built in—no extra sensor needed to explore contactless sensing.' },
            ].map((item) => (
              <div key={item.title} className="rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-6">
                <h3 className="text-base font-semibold text-[#14203A]">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#56627A]">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. The science */}
      <section id="science" className="w-full bg-[#FFFFFF] px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#E5486A]">
              The science
            </h2>
            <p className="mt-3 text-2xl font-semibold leading-snug text-[#14203A] sm:text-3xl">
              Each heartbeat brings a little more blood into the skin. Blood absorbs green light strongly, so the face darkens very slightly, about 1%, too little to see.
            </p>
            <p className="mt-4 text-base leading-relaxed text-[#56627A]">
              This is remote photoplethysmography (rPPG), first shown in 2008. By averaging many skin pixels and separating pulse colours from brightness changes, software can pull that faint rhythm out of ordinary video.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E2E6F0] bg-[#F7F8FC] p-6 lg:col-span-5">
            <div className="text-sm font-semibold text-[#14203A]">Relative colour change per beat</div>
            <div className="mt-4 space-y-3 text-xs font-medium text-[#56627A]">
              <div>
                <div className="mb-1 flex justify-between"><span>Red</span><span className="tabular-nums">0.33</span></div>
                <div className="h-3 rounded-full bg-[#E2E6F0]"><div className="h-3 w-[43%] rounded-full bg-[#B5192F]" /></div>
              </div>
              <div>
                <div className="mb-1 flex justify-between"><span className="font-semibold text-[#14203A]">Green (strongest)</span><span className="tabular-nums font-semibold text-[#14203A]">0.77</span></div>
                <div className="h-3 rounded-full bg-[#E2E6F0]"><div className="h-3 w-[100%] rounded-full bg-[#0B7F62]" /></div>
              </div>
              <div>
                <div className="mb-1 flex justify-between"><span>Blue</span><span className="tabular-nums">0.53</span></div>
                <div className="h-3 rounded-full bg-[#E2E6F0]"><div className="h-3 w-[69%] rounded-full bg-[#3B3FD8]" /></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. What you get */}
      <section id="what-you-get" className="w-full px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-[1280px]">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#3B3FD8]">
            What you get
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                badge: '±',
                title: 'Pulse with a ± range',
                body: 'Every estimate shows its uncertainty width derived from the frequency peak.',
              },
              {
                badge: '▲',
                title: 'NO READING when weak',
                body: 'If lighting, motion or signal quality drops below the 4 dB gate, it refuses to guess.',
              },
              {
                badge: '●',
                title: 'Works offline',
                body: 'Runs locally in the browser with bundled fonts and local face detection files.',
              },
              {
                badge: '⇄',
                title: 'Reference finger sensor',
                body: 'Displays a finger sensor side by side to compare against (simulated in this prototype).',
              },
            ].map((card) => (
              <div key={card.title} className="rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-6">
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#EEF0FF] text-base font-bold text-[#3B3FD8]">
                  {card.badge}
                </div>
                <h3 className="mt-4 text-base font-semibold text-[#14203A]">{card.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#56627A]">{card.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. How it works, in short */}
      <section id="how-short" className="w-full bg-[#FFFFFF] px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-[1280px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#3B3FD8]">
                How it works, in short
              </h2>
              <p className="mt-2 text-2xl font-semibold text-[#14203A]">
                Five simple stages from webcam frame to pulse estimate.
              </p>
            </div>
            <button
              type="button"
              onClick={onHowItWorks}
              className="rounded-lg border border-[#3B3FD8] px-4 py-2 text-sm font-semibold text-[#3B3FD8] transition-colors duration-200 hover:bg-[#EEF0FF]"
            >
              Open full step-by-step page →
            </button>
          </div>

          <ol className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-5">
            {[
              { n: '1', t: 'Camera', d: 'Frames with timestamps' },
              { n: '2', t: 'Face', d: 'Locate forehead & cheeks' },
              { n: '3', t: 'Skin colour', d: 'Average R, G, B pixels' },
              { n: '4', t: 'Cleaned signal', d: 'Remove glare via POS' },
              { n: '5', t: 'Pulse', d: 'FFT peak + 4 dB gate' },
            ].map((step) => (
              <li key={step.n} className="rounded-xl border border-[#E2E6F0] bg-[#F7F8FC] p-4">
                <div className="text-xs font-bold text-[#3B3FD8]">Step {step.n}</div>
                <div className="mt-1 text-base font-semibold text-[#14203A]">{step.t}</div>
                <div className="mt-1 text-xs text-[#56627A]">{step.d}</div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 7. Also measured */}
      <section className="w-full px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-[1280px]">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#3B3FD8]">
            Also measured
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-semibold text-[#14203A]">Breathing</h3>
                <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-xs font-semibold text-[#3B3FD8]">
                  Preview, simulated
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[#56627A]">
                Normal resting adult range is 12–18 breaths per minute, shown with a ± range and a slow breathing wave. Requires quiet sitting and shows NO READING while talking or moving.
              </p>
            </div>

            <div className="rounded-xl border border-[#E2E6F0] bg-[#FFFFFF] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-semibold text-[#14203A]">Blinks</h3>
                <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-xs font-semibold text-[#3B3FD8]">
                  Preview, simulated
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[#56627A]">
                Shows blinks per minute (about 17 is typical at rest), a running count, and an eye-openness trace where each dip below 0.2 counts as one blink. Reported only as a fact about screen use.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 8. For best results */}
      <section id="best-results" className="w-full bg-[#FFFFFF] px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-[1280px]">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#0B7F62]">
            For best results
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { title: 'Face the camera', body: 'Keep your forehead and cheeks clearly visible inside the box.' },
              { title: 'Sit still', body: 'Avoid swaying or walking while the signal window fills.' },
              { title: 'Use even light', body: 'Steady front lighting helps keep glare and shadows low.' },
              { title: 'Do not talk', body: 'Speaking adds jaw movement that weakens signal quality.' },
            ].map((tip) => (
              <div key={tip.title} className="rounded-xl bg-[#F7F8FC] p-5">
                <div className="text-sm font-semibold text-[#0B7F62]">✓ {tip.title}</div>
                <p className="mt-1.5 text-sm text-[#56627A]">{tip.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 9. What it is not */}
      <section className="w-full px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1280px] rounded-2xl border border-[#9A5300]/30 bg-[#FEF3E6] p-6 sm:p-8">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#9A5300]">
            What it is not
          </h2>
          <p className="mt-2 text-lg font-semibold text-[#14203A]">
            ChromaSight is not a medical device. It provides no diagnosis, oxygen level or blood pressure.
          </p>
          <p className="mt-2 text-sm text-[#56627A]">
            Every camera pulse reading is an estimate, and all vital signs shown in this prototype are simulated—not measured from you.
          </p>
        </div>
      </section>

      {/* 10. Closing section + simple footer */}
      <section className="w-full bg-[#FFFFFF] px-4 py-16 text-center sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-2xl">
          <h2 className="text-3xl font-bold tracking-tight text-[#14203A]">
            Ready to try Mode 1?
          </h2>
          <p className="mt-3 text-base text-[#56627A]">
            Launch the live view to locate your face locally and watch the full rPPG signal pipeline run in real time.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onStart}
              className="rounded-xl bg-[#3B3FD8] px-8 py-3.5 text-base font-semibold text-[#FFFFFF] transition-colors duration-200 hover:bg-[#2F33B5]"
            >
              Start Analysis
            </button>
          </div>
        </div>
      </section>

      <footer className="w-full border-t border-[#E2E6F0] bg-[#F7F8FC] px-4 py-6 text-center text-xs text-[#56627A] sm:px-6 lg:px-8">
        ChromaSight · Mode 1 Pulse · Offline prototype · Simulated demo values only · Not a medical device
      </footer>
    </main>
  );
}
