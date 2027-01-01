import { SCENARIOS } from '../simulator/scenarios';
import type { ScenarioId, SignalSourceConfig } from '../types/signal';

interface PresenterPanelProps {
  open: boolean;
  onClose: () => void;
  config: SignalSourceConfig;
  onChangeConfig: (partial: Partial<SignalSourceConfig>) => void;
  onResetDemo: () => void;
}

/**
 * Small presenter panel toggled with the D key.
 * Changes only the simulated input signal so every displayed number and gate
 * result follows strictly from the real DSP maths.
 */
export function PresenterPanel({
  open,
  onClose,
  config,
  onChangeConfig,
  onResetDemo,
}: PresenterPanelProps) {
  if (!open) return null;

  return (
    <aside
      aria-label="Presenter demo controls"
      className="cs-enter fixed top-16 right-4 z-40 w-[336px] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-xl border border-[#D5DBE8] bg-[#FFFFFF] p-4 shadow-lg"
    >
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E2E6F0] pb-2.5">
        <div>
          <h2 className="text-sm font-semibold text-[#14203A]">Presenter panel</h2>
          <p className="text-[11px] text-[#56627A]">Toggle with D key · Esc to close</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-[#E2E6F0] bg-[#F7F8FC] px-2.5 py-1 text-xs font-medium text-[#14203A] hover:border-[#3B3FD8]"
        >
          Close
        </button>
      </div>

      {/* True-pulse slider (45-170 BPM) */}
      <div className="mb-4">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="true-pulse-slider" className="font-semibold text-[#14203A]">
            Simulated true pulse
          </label>
          <span className="font-bold text-[#E5486A] tabular-nums">
            {config.truePulseBpm} BPM
          </span>
        </div>
        <input
          id="true-pulse-slider"
          type="range"
          min={45}
          max={170}
          step={1}
          value={config.truePulseBpm}
          onChange={(e) => onChangeConfig({ truePulseBpm: Number(e.target.value) })}
          className="mt-1.5 w-full cursor-pointer"
        />
        <div className="flex justify-between text-[10px] text-[#56627A] tabular-nums">
          <span>45 BPM</span>
          <span>72 BPM</span>
          <span>170 BPM</span>
        </div>
      </div>

      {/* Demo scenarios */}
      <div className="mb-4">
        <div className="mb-1.5 text-xs font-semibold text-[#14203A]">Demo scenarios</div>
        <div className="grid grid-cols-1 gap-1.5">
          {SCENARIOS.map((s) => {
            const active = config.scenario === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onChangeConfig({ scenario: s.id as ScenarioId })}
                aria-pressed={active}
                className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors duration-200 ${
                  active
                    ? 'border-[#3B3FD8] bg-[#EEF0FF] text-[#14203A]'
                    : 'border-[#E2E6F0] bg-[#F7F8FC] text-[#56627A] hover:text-[#14203A]'
                }`}
              >
                <div className="font-semibold text-[#14203A]">
                  {active ? '● ' : '○ '}
                  {s.label}
                </div>
                <div className="mt-0.5 text-[11px] text-[#56627A]">{s.shortDescription}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Configurable agreement threshold */}
      <div className="mb-3">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="agreement-threshold" className="font-semibold text-[#14203A]">
            POS / ME-rPPG agreement limit
          </label>
          <span className="font-semibold text-[#3B3FD8] tabular-nums">
            ≤ {config.agreementThresholdBpm} BPM
          </span>
        </div>
        <input
          id="agreement-threshold"
          type="range"
          min={1}
          max={15}
          step={1}
          value={config.agreementThresholdBpm}
          onChange={(e) => onChangeConfig({ agreementThresholdBpm: Number(e.target.value) })}
          className="mt-1.5 w-full cursor-pointer"
        />
      </div>

      {/* Deterministic seed replay */}
      <div className="flex items-center justify-between gap-2 border-t border-[#E2E6F0] pt-3 text-xs">
        <span className="text-[#56627A] tabular-nums">Seed: {config.seed}</span>
        <button
          type="button"
          onClick={onResetDemo}
          className="rounded-lg border border-[#E2E6F0] bg-[#F7F8FC] px-2.5 py-1 font-semibold text-[#14203A] hover:border-[#3B3FD8]"
        >
          Replay from 0 s
        </button>
      </div>
    </aside>
  );
}
