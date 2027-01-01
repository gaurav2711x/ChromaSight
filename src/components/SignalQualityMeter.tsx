interface SignalQualityMeterProps {
  snrDb: number | null;
  gateDb: number;
  gatePassed: boolean;
}

/**
 * Signal quality bar showing SNR (dB) with the 4 dB gate clearly marked.
 * State never depends on colour alone: icon, numeric value, and pass/fail text are shown.
 */
export function SignalQualityMeter({
  snrDb,
  gateDb,
  gatePassed,
}: SignalQualityMeterProps) {
  const minDb = -6;
  const maxDb = 18;
  const clamped = snrDb === null ? minDb : Math.max(minDb, Math.min(maxDb, snrDb));
  const fillPct = ((clamped - minDb) / (maxDb - minDb)) * 100;
  const gatePct = ((gateDb - minDb) / (maxDb - minDb)) * 100;

  return (
    <div className="rounded-lg bg-[#F7F8FC] p-3.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#14203A]">Signal quality (SNR)</span>
        <span
          className={`font-semibold tabular-nums ${
            gatePassed ? 'text-[#0B7F62]' : 'text-[#9A5300]'
          }`}
        >
          {snrDb === null
            ? '— · Waiting'
            : `${snrDb.toFixed(1)} dB · ${gatePassed ? '✓ Pass' : '✗ Fail'}`}
        </span>
      </div>

      <div className="relative mt-2.5 h-3.5 w-full overflow-hidden rounded-full bg-[#E2E6F0]">
        <div
          className={`h-full rounded-full transition-[width] duration-250 ease-out ${
            gatePassed ? 'bg-[#0B7F62]' : 'bg-[#9A5300]'
          }`}
          style={{ width: `${Math.max(0, Math.min(100, fillPct))}%` }}
        />

        <div
          className="absolute top-0 bottom-0 w-0.5 bg-[#14203A]"
          style={{ left: `${gatePct}%` }}
          aria-hidden="true"
        />
      </div>

      <div className="relative mt-1.5 flex justify-between text-[11px] text-[#56627A] tabular-nums">
        <span>{minDb} dB</span>
        <span
          className="absolute font-semibold text-[#14203A]"
          style={{ left: `${gatePct}%`, transform: 'translateX(-50%)' }}
        >
          ▲ {gateDb} dB gate
        </span>
        <span>{maxDb} dB</span>
      </div>
    </div>
  );
}
