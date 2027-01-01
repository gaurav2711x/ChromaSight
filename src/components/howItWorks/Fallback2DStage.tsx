import type { SharedPipelineState } from './sharedPipeline';

interface Fallback2DStageProps {
  step: number;
  state: SharedPipelineState;
}

/**
 * Clean 2D SVG fallback displayed when WebGL is unavailable or context is lost.
 * Keeps all 7 steps visually distinct using the same shared signal state.
 */
export function Fallback2DStage({ step, state }: Fallback2DStageProps) {
  const dim = state.scenario === 'dim-room';
  const noFace = state.scenario === 'no-face';

  return (
    <div className="flex h-full w-full flex-col items-center justify-center rounded-xl bg-[#F2F4FA] p-6">
      <div className="mb-3 rounded-full bg-[#FFFFFF] px-3 py-1 text-[11px] font-semibold text-[#56627A]">
        2D fallback view (WebGL unavailable)
      </div>

      <svg
        viewBox="0 0 420 280"
        className="h-full max-h-[360px] w-full max-w-[460px]"
        aria-label={`2D illustration for step ${step}`}
      >
        {/* Background studio halo */}
        <circle cx="210" cy="145" r="108" fill={dim ? '#CFD5E0' : '#FFFFFF'} />

        {/* Stylized anatomical head silhouette */}
        <g opacity={noFace ? 0.2 : 1}>
          <ellipse cx="210" cy="142" rx="64" ry="82" fill={dim ? '#6F584B' : '#CBA089'} />
          <path d="M148 118c4-46 28-68 62-68s58 22 62 68c-18-16-38-22-62-22s-44 6-62 22z" fill="#2B2626" />
          <ellipse cx="186" cy="134" rx="7" ry="5" fill="#14203A" />
          <ellipse cx="234" cy="134" rx="7" ry="5" fill="#14203A" />
          <path d="M194 182c6 6 26 6 32 0" fill="none" stroke="#8C534E" strokeWidth="3" strokeLinecap="round" />

          {/* Step 2 / Step 4 ROI patches */}
          {(step === 2 || step === 4) && (
            <>
              <rect x="176" y="88" width="68" height="22" rx="4" fill="#E5486A" fillOpacity="0.28" stroke="#E5486A" strokeWidth="2" />
              <rect x="160" y="148" width="28" height="22" rx="4" fill="#E5486A" fillOpacity="0.28" stroke="#E5486A" strokeWidth="2" />
              <rect x="232" y="148" width="28" height="22" rx="4" fill="#E5486A" fillOpacity="0.28" stroke="#E5486A" strokeWidth="2" />
            </>
          )}

          {/* Step 4 arterial cutaway paths */}
          {(step === 4 || step === 7) && (
            <g stroke="#E5486A" strokeWidth="2.5" fill="none" strokeLinecap="round">
              <path d="M238 224 Q246 184 242 152 Q238 124 228 96" />
              <path d="M242 152 Q258 142 266 130" />
              <path d="M228 96 Q216 86 206 84" />
            </g>
          )}
        </g>

        {/* Step 1 virtual webcam */}
        {step === 1 && (
          <g>
            <rect x="28" y="114" width="64" height="44" rx="10" fill="#14203A" />
            <circle cx="60" cy="136" r="12" fill="#3B3FD8" />
            <line x1="94" y1="136" x2="146" y2="110" stroke="#3B3FD8" strokeDasharray="4 4" strokeWidth="2" />
            <line x1="94" y1="136" x2="146" y2="170" stroke="#3B3FD8" strokeDasharray="4 4" strokeWidth="2" />
          </g>
        )}

        {/* Step 3 even timing markers */}
        {step === 3 && (
          <g>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <g key={i}>
                <circle cx={90 + i * 48 + (i % 2 === 0 ? -9 : 7)} cy="242" r="5" fill="#9A5300" />
                <circle cx={90 + i * 48} cy="260" r="5" fill="#0B7F62" />
              </g>
            ))}
          </g>
        )}

        {/* Step 6 quality gate ring */}
        {step === 6 && (
          <circle
            cx="210"
            cy="142"
            r="96"
            fill="none"
            stroke={state.gatePassed ? '#0B7F62' : '#9A5300'}
            strokeWidth="5"
          />
        )}

        {/* Step 7 readout pill */}
        {step === 7 && (
          <g>
            <rect x="118" y="232" width="184" height="36" rx="10" fill="#FFFFFF" stroke="#E2E6F0" />
            <text x="210" y="255" textAnchor="middle" fontSize="14" fontWeight="700" fill={state.gatePassed ? '#14203A' : '#9A5300'}>
              {state.gatePassed && state.cameraBpm !== null && state.uncertaintyBpm !== null
                ? `${state.cameraBpm.toFixed(1)} ± ${state.uncertaintyBpm.toFixed(1)} BPM`
                : 'NO READING'}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
