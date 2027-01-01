export type AppScreen = 'start' | 'live' | 'how';

interface TopBarProps {
  screen: AppScreen;
  onNavigate: (screen: AppScreen) => void;
  onStartAnalysis: () => void;
  onTogglePresenter: () => void;
  presenterOpen: boolean;
}

const START_LINKS = [
  { href: '#problem', label: 'Problem' },
  { href: '#science', label: 'Science' },
  { href: '#what-you-get', label: 'Features' },
  { href: '#how-short', label: 'How it works' },
  { href: '#best-results', label: 'Tips' },
];

export function TopBar({
  screen,
  onNavigate,
  onStartAnalysis,
  onTogglePresenter,
  presenterOpen,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 w-full border-b border-[#E2E6F0] bg-[#FFFFFF]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-4 lg:gap-7">
          <button
            type="button"
            onClick={() => onNavigate('start')}
            className="flex items-center gap-2 text-lg font-bold tracking-tight text-[#14203A] transition-colors duration-200 hover:text-[#3B3FD8]"
          >
            <svg
              aria-hidden="true"
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              className="shrink-0"
            >
              <rect width="24" height="24" rx="6" fill="#3B3FD8" />
              <path
                d="M4 13h3.5l2.2-5 3 9 2.4-6 1.5 2H20"
                stroke="#FFFFFF"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>ChromaSight</span>
          </button>

          {screen === 'start' ? (
            <nav aria-label="Page sections" className="hidden items-center gap-5 text-sm md:flex">
              {START_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="font-medium text-[#56627A] transition-colors duration-200 hover:text-[#14203A]"
                >
                  {link.label}
                </a>
              ))}
            </nav>
          ) : (
            <nav aria-label="App navigation" className="flex flex-wrap items-center gap-1.5 text-sm">
              <button
                type="button"
                onClick={() => onNavigate('live')}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors duration-200 ${
                  screen === 'live'
                    ? 'bg-[#EEF0FF] text-[#3B3FD8]'
                    : 'text-[#56627A] hover:bg-[#F7F8FC] hover:text-[#14203A]'
                }`}
                aria-current={screen === 'live' ? 'page' : undefined}
              >
                Mode 1 Pulse
              </button>

              <button
                type="button"
                onClick={() => onNavigate('how')}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors duration-200 ${
                  screen === 'how'
                    ? 'bg-[#EEF0FF] text-[#3B3FD8]'
                    : 'text-[#56627A] hover:bg-[#F7F8FC] hover:text-[#14203A]'
                }`}
                aria-current={screen === 'how' ? 'page' : undefined}
              >
                How it works
              </button>
            </nav>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {screen === 'start' ? (
            <button
              type="button"
              onClick={onStartAnalysis}
              className="rounded-lg bg-[#3B3FD8] px-4 py-2 text-sm font-semibold text-[#FFFFFF] transition-colors duration-200 hover:bg-[#2F33B5]"
            >
              Start Analysis
            </button>
          ) : (
            <button
              type="button"
              onClick={onTogglePresenter}
              aria-expanded={presenterOpen}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-200 ${
                presenterOpen
                  ? 'border-[#3B3FD8] bg-[#EEF0FF] text-[#3B3FD8]'
                  : 'border-[#E2E6F0] bg-[#FFFFFF] text-[#56627A] hover:text-[#14203A]'
              }`}
              title="Toggle presenter controls (D key)"
            >
              Demo controls (D)
            </button>
          )}

          {/* Always visible, cannot be hidden */}
          <span
            role="status"
            className="inline-flex items-center rounded-md bg-[#B5192F] px-2.5 py-1 text-xs font-bold tracking-wide text-[#FFFFFF]"
          >
            SIMULATED DEMO
          </span>
        </div>
      </div>
    </header>
  );
}
