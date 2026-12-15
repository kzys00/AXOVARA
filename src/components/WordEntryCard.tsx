import React from 'react';
import {
  Check,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Plus,
  Quote,
  Volume2,
} from 'lucide-react';
import {
  CanvasItem,
  SearchResultCard,
  SupportedLanguageCode,
  WordEntry,
} from '../types/search';
import { getUiText } from '../utils/i18n';

interface WordEntryCardProps {
  entry: WordEntry;
  targetLanguage?: SupportedLanguageCode;
  canvasItems?: CanvasItem[];
  onAddToCanvas?: (card: SearchResultCard) => void;
  onSelectRelatedWord?: (word: string) => void;
  compact?: boolean;
  showPicturesLink?: boolean;
}

export const WordEntryCard: React.FC<WordEntryCardProps> = ({
  entry,
  targetLanguage = 'ja',
  canvasItems = [],
  onAddToCanvas,
  onSelectRelatedWord,
  compact = false,
  showPicturesLink = true,
}) => {
  const ui = getUiText(targetLanguage);

  const speakWord = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const hasJapanese = /[\u3040-\u30ff\u4e00-\u9faf]/.test(text);
      utter.lang = hasJapanese ? 'ja-JP' : 'en-US';
      utter.rate = 0.95;
      window.speechSynthesis.speak(utter);
    } catch {}
  };

  const handleSaveEntry = () => {
    if (!onAddToCanvas) return;
    const primaryCit = entry.citations[0];
    onAddToCanvas({
      id: entry.id,
      title: `${entry.word} ${entry.phonetics}`,
      originalTitle: entry.word,
      source: primaryCit?.domain || 'AXOVARA WORDS',
      sourceType: 'official',
      url: primaryCit?.url || '#',
      lens: ['all'],
      credibilityScore: 92,
      snippet: entry.meaning,
      keyPoints: [
        `${ui.wordPhoneticsLabel} ${entry.phonetics}`,
        ...entry.examples.slice(0, 2).map((ex) => ex.sentence),
      ],
      tags: ['WORDS', entry.readingOrPartOfSpeech],
    });
  };

  const isSaved = canvasItems.some((c) => c.id === entry.id);

  return (
    <article
      className={`${
        compact ? 'p-4' : 'p-6'
      } rounded-2xl bg-white/95 dark:bg-[#231708]/92 border border-amber-200/80 dark:border-amber-900/60 space-y-4`}
    >
      {/* 1. 単語 & 2. 発音記号 */}
      <div className="flex items-start justify-between gap-4 flex-wrap pb-3 border-b border-amber-200/60 dark:border-amber-900/50">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-orange-700 dark:text-amber-300">
            {entry.readingOrPartOfSpeech}
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3
              className={`${
                compact ? 'text-lg sm:text-xl' : 'text-2xl sm:text-3xl'
              } font-black text-slate-900 dark:text-white tracking-tight`}
            >
              {entry.word}
            </h3>
            <button
              type="button"
              onClick={() => speakWord(entry.word)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-orange-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-semibold cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{ui.wordListen}</span>
            </button>
            {showPicturesLink && (
              <a
                href={`/?mode=pictures&q=${encodeURIComponent(entry.word)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-semibold"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{ui.wordSeeImages}</span>
              </a>
            )}
          </div>
          <div className="flex items-center gap-2 text-sm font-mono text-slate-600 dark:text-slate-300">
            <span className="text-xs font-sans font-semibold text-slate-400">
              {ui.wordPhoneticsLabel}
            </span>
            <span>{entry.phonetics}</span>
          </div>
        </div>

        {onAddToCanvas && (
          <button
            type="button"
            onClick={handleSaveEntry}
            disabled={isSaved}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              isSaved
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                : 'bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white'
            }`}
          >
            {isSaved ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{isSaved ? ui.addedToCanvas : ui.addToCanvas}</span>
          </button>
        )}
      </div>

      {/* 3. 意味 */}
      <div className="space-y-1.5">
        <h4 className="text-xs font-bold tracking-wide text-slate-500 dark:text-slate-400">
          {ui.wordMeaningLabel}
        </h4>
        <p className="text-sm sm:text-base text-slate-900 dark:text-slate-100 font-medium leading-relaxed">
          {entry.meaning}
        </p>
        {entry.detailedMeanings && entry.detailedMeanings.length > 0 && (
          <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            {entry.detailedMeanings.map((dm, idx) => (
              <li key={idx}>{dm}</li>
            ))}
          </ul>
        )}
      </div>

      {/* 4. 例文 */}
      {entry.examples.length > 0 && (
        <div className="space-y-2 pt-3 border-t border-amber-200/60 dark:border-amber-900/50">
          <h4 className="text-xs font-bold tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Quote className="w-3.5 h-3.5 text-orange-600 dark:text-amber-400" />
            <span>{ui.wordExamplesLabel}</span>
          </h4>
          <div className="space-y-2">
            {entry.examples.map((ex, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-[#fffbf2] dark:bg-[#191005]/80 border border-amber-200/70 dark:border-amber-900/50 space-y-1"
              >
                <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100">
                  {ex.sentence}
                </p>
                {ex.translation && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {ex.translation}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. 引用源 */}
      {entry.citations.length > 0 && (
        <div className="space-y-2 pt-3 border-t border-amber-200/60 dark:border-amber-900/50">
          <h4 className="text-xs font-bold tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5 text-orange-600 dark:text-amber-400" />
            <span>{ui.wordCitationsLabel}</span>
          </h4>
          <div className="space-y-2">
            {entry.citations.map((cit, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-[#fffbf2]/80 dark:bg-[#191005]/70 border border-amber-200/70 dark:border-amber-900/50 text-xs space-y-1"
              >
                <a
                  href={cit.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-orange-700 dark:text-amber-300 hover:underline inline-flex items-center gap-1.5"
                >
                  <span>{cit.title}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
                <div className="font-mono text-[11px] text-slate-500 break-all">
                  {cit.url}
                </div>
                {cit.excerpt && (
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    {cit.excerpt}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Related Words */}
      {entry.relatedWords.length > 0 && (
        <div className="pt-3 border-t border-amber-200/60 dark:border-amber-900/50 flex items-center gap-2 flex-wrap">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {ui.wordRelatedLabel}
          </span>
          {entry.relatedWords.map((rw, idx) =>
            onSelectRelatedWord ? (
              <button
                key={idx}
                type="button"
                onClick={() => onSelectRelatedWord(rw)}
                className="px-2.5 py-1 rounded-lg bg-[#fffbf2] hover:bg-amber-100 dark:bg-[#191005] dark:hover:bg-amber-950/60 text-xs font-medium text-slate-700 dark:text-slate-200 border border-amber-200 dark:border-amber-900/60 cursor-pointer"
              >
                {rw}
              </button>
            ) : (
              <a
                key={idx}
                href={`/?mode=words&q=${encodeURIComponent(rw)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded-lg bg-[#fffbf2] hover:bg-amber-100 dark:bg-[#191005] dark:hover:bg-amber-950/60 text-xs font-medium text-slate-700 dark:text-slate-200 border border-amber-200 dark:border-amber-900/60"
              >
                {rw}
              </a>
            )
          )}
        </div>
      )}
    </article>
  );
};
