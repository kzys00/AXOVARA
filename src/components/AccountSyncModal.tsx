import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  Copy,
  ExternalLink,
  FileText,
  History,
  ListTodo,
  LogOut,
  Mail,
  Pin,
  PinOff,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type {
  RecentSearchEntry,
  SavedCloudNote,
  SupportedLanguageCode,
} from '../types/search';

interface AccountSyncModalProps {
  isOpen: boolean;
  user: User | null;
  targetLanguage: SupportedLanguageCode;
  personalSearches: RecentSearchEntry[];
  cloudNotes: SavedCloudNote[];
  canvasCount: number;
  onClose: () => void;
  onSignOut: () => Promise<void>;
  onRunSearch: (query: string) => void;
  onTogglePinSearch: (entry: RecentSearchEntry) => Promise<void>;
  onDeleteSearch: (entry: RecentSearchEntry) => Promise<void>;
  onDeleteCloudNote: (noteId: string) => Promise<void>;
}

export const AccountSyncModal: React.FC<AccountSyncModalProps> = ({
  isOpen,
  user,
  personalSearches,
  cloudNotes,
  canvasCount,
  onClose,
  onSignOut,
  onRunSearch,
  onTogglePinSearch,
  onDeleteSearch,
  onDeleteCloudNote,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'searches' | 'notes'>('searches');

  if (!isOpen || !user) return null;

  const pinnedItems = personalSearches.filter((s) => s.pinned);
  const handleCopyNote = async (note: SavedCloudNote) => {
    try {
      await navigator.clipboard.writeText(note.content);
      setCopiedId(note.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {}
  };

  const getTargetIcon = (target: SavedCloudNote['exportTarget']) => {
    if (target === 'gmail') return <Mail className="w-3.5 h-3.5 text-rose-500 shrink-0" />;
    if (target === 'docs') return <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />;
    if (target === 'tasks') return <ListTodo className="w-3.5 h-3.5 text-emerald-500 shrink-0" />;
    return <StickyNote className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Google アカウント連携・他デバイス同期"
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0d142b] border border-slate-200 dark:border-indigo-900/70 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Profile Header */}
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Google User'}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full border border-slate-300 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold shrink-0">
                {(user.displayName || user.email || 'A').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {user.displayName || 'Google Account'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.email}</div>
              <div className="inline-flex items-center gap-1 mt-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                <Cloud className="w-3.5 h-3.5" />
                <span>
                  他デバイス同期 ON · 検索 {personalSearches.length}件 · キャンバス {canvasCount}件 · メモ {cloudNotes.length}件
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await onSignOut();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>ログアウト</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Account-only Tabs */}
        <div className="px-5 pt-3 flex items-center gap-2 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('searches')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'searches'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>他デバイス共有検索 ({personalSearches.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('notes')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'notes'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>Keepバックアップ・Google連携保存 ({cloudNotes.length})</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeTab === 'searches' ? (
            <>
              {pinnedItems.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Pin className="w-3.5 h-3.5 text-amber-500" />
                    <span>ピン留め済みテーマ（全デバイス共通）</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {pinnedItems.map((item) => (
                      <button
                        key={`pin-${item.id}`}
                        type="button"
                        onClick={() => {
                          onRunSearch(item.query);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 cursor-pointer"
                      >
                        <Search className="w-3 h-3" />
                        <span>{item.query}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {personalSearches.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  まだクラウドに同期された検索履歴がありません。検索すると他のデバイスにも自動で共有されます。
                </div>
              ) : (
                <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                  {personalSearches.map((entry) => (
                    <li key={entry.id} className="py-2.5 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          onRunSearch(entry.query);
                          onClose();
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer group"
                      >
                        <div className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate">
                          {entry.query}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {entry.category} · {entry.hitCount}回検索
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onTogglePinSearch(entry)}
                          title={entry.pinned ? 'ピン留め解除' : '他デバイス向けにピン留め'}
                          className={`p-1.5 rounded-lg border cursor-pointer ${
                            entry.pinned
                              ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-600'
                              : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-amber-500'
                          }`}
                        >
                          {entry.pinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSearch(entry)}
                          aria-label={`${entry.query} を削除`}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : cloudNotes.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Gmail・Google Keep・Google ドキュメント・Google Tasks に保存した内容がここに記録され、他のデバイスからも参照できます。
            </div>
          ) : (
            <div className="space-y-3">
              {cloudNotes.map((note) => (
                <div
                  key={note.id}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {getTargetIcon(note.exportTarget)}
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {note.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyNote(note)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedId === note.id ? 'コピー済' : 'コピー'}</span>
                      </button>
                      {note.externalUrl && (
                        <a
                          href={note.externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-600 text-white text-[11px] font-semibold"
                        >
                          <span>開く</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteCloudNote(note.id)}
                        aria-label={`${note.title} を削除`}
                        className="p-1 rounded-md text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-3 whitespace-pre-line">
                    {note.content}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
