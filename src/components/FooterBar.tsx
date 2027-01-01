import type { ReadingSnapshot } from '../types/signal';
import { formatFps } from '../utils/format';

interface FooterBarProps {
  snapshot: ReadingSnapshot;
  cameraActive: boolean;
}

export function FooterBar({ snapshot, cameraActive }: FooterBarProps) {
  return (
    <footer className="w-full shrink-0 border-t border-[#E2E6F0] bg-[#FFFFFF] px-4 py-2.5 text-xs text-[#56627A] sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-5 gap-y-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
          <span className={cameraActive ? 'font-semibold text-[#0B7F62]' : 'font-semibold text-[#56627A]'}>
            {cameraActive ? '● Camera on' : '○ Camera off'}
          </span>
          <span aria-hidden="true">·</span>
          <span>{cameraActive ? formatFps(snapshot.fps) : '0 fps'}</span>
          <span aria-hidden="true">·</span>
          <span>{cameraActive ? `${snapshot.framesLost} frames lost` : 'buffers clear'}</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-[#14203A]">offline</span>
          <span aria-hidden="true">·</span>
          <span>No video leaves laptop</span>
        </div>

        <div className="font-medium text-[#56627A]">
          Not a medical device · All vital signs are simulated
        </div>
      </div>
    </footer>
  );
}
