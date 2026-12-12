import React, { useState, useEffect } from 'react';
import { Sparkles, Brain, Cpu, Compass, Layers, ListOrdered, Scale } from 'lucide-react';

interface AiLoadingIndicatorProps {
  query: string;
}

const ANALYSIS_PHASES = [
  { icon: Brain, label: '多次元検索意図と概念グラフの展開中...' },
  { icon: ListOrdered, label: '「工程（手順）」ステップとロードマップを構造化中...' },
  { icon: Scale, label: '「肯定 vs 否定（Pros/Cons）」の客観的対比を抽出中...' },
  { icon: Layers, label: 'コスト試算およびエビデンス信頼度スコアリング中...' },
  { icon: Compass, label: 'セレンディピティ（異分野アナロジー）知見を結合中...' }
];

export const AiLoadingIndicator: React.FC<AiLoadingIndicatorProps> = ({ query }) => {
  const [phaseIndex, setPhaseIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setPhaseIndex(prev => (prev + 1) % ANALYSIS_PHASES.length);
    }, 900);
    return () => clearInterval(timer);
  }, []);

  const currentPhase = ANALYSIS_PHASES[phaseIndex];
  const CurrentIcon = currentPhase.icon;

  return (
    <div className="relative overflow-hidden p-6 sm:p-8 rounded-3xl border border-cyan-500/40 bg-gradient-to-br from-slate-900/90 via-slate-950/95 to-indigo-950/80 shadow-2xl shadow-cyan-950/40 my-6 animate-fade-in backdrop-blur-md">
      {/* Futuristic cybernetic glowing scan line */}
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent animate-pulse" />
      <div className="absolute -inset-1 bg-gradient-to-r from-cyan-500/10 via-indigo-500/10 to-purple-500/10 blur-xl -z-10" />

      <div className="flex flex-col sm:flex-row items-center gap-6">
        {/* Animated Cyber Core Icon */}
        <div className="relative shrink-0 flex items-center justify-center w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-cyan-950/60 border border-cyan-400/50 shadow-lg shadow-cyan-500/20">
          <div className="absolute inset-0 rounded-2xl border-2 border-cyan-400/30 animate-ping opacity-30" />
          <Cpu className="w-8 h-8 sm:w-10 sm:h-10 text-cyan-400 animate-spin [animation-duration:8s]" />
          <Sparkles className="w-4 h-4 text-amber-400 absolute top-2 right-2 animate-bounce" />
        </div>

        {/* Text & Dynamic Status */}
        <div className="flex-1 space-y-3 text-center sm:text-left min-w-0">
          <div className="flex items-center justify-center sm:justify-start gap-2.5">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-widest bg-cyan-900/80 text-cyan-300 border border-cyan-600/60 animate-pulse">
              Axovara AI • Real-time Web Grounding
            </span>
            <span className="text-xs text-slate-400 font-mono hidden md:inline">
              Processing: <strong className="text-cyan-300 truncate font-semibold">"{query}"</strong>
            </span>
          </div>

          <h3 className="text-lg sm:text-xl font-bold bg-gradient-to-r from-cyan-300 via-sky-200 to-indigo-300 bg-clip-text text-transparent font-['Outfit']">
            AI分析中... 多次元知見をリアルタイム生成中
          </h3>

          {/* Phase ticker */}
          <div className="flex items-center justify-center sm:justify-start gap-2 text-xs sm:text-sm text-cyan-200/90 font-medium h-6">
            <CurrentIcon className="w-4 h-4 text-cyan-400 shrink-0 animate-pulse" />
            <span className="animate-fade-in transition-all">
              {currentPhase.label}
            </span>
          </div>

          {/* Futuristic animated progress track */}
          <div className="w-full bg-slate-800/80 rounded-full h-1.5 overflow-hidden p-[1px]">
            <div className="bg-gradient-to-r from-cyan-500 via-sky-400 to-indigo-500 h-full rounded-full animate-[shimmer_2s_infinite] w-full" />
          </div>
        </div>
      </div>
    </div>
  );
};
