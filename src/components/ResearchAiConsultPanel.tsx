import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  FilePlus2,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CanvasItem,
  ChatMessage,
  ReportSection,
  ResearchAppendResponse,
  ResearchReport,
  SupportedLanguageCode,
} from '../types/search';
import {
  analyzeUploadedDocument,
  appendResearchToReport,
  sendChatTurn,
  transcribeAudioFile,
} from '../utils/geminiClient';
import { stripCitationsFromReportText } from '../utils/researchHelpers';

interface ResearchAiConsultPanelProps {
  report: ResearchReport;
  targetLanguage: SupportedLanguageCode;
  canvasItems: CanvasItem[];
  onAppendSectionToReport: (section: ReportSection) => void;
  onAppendResearchPackage: (pkg: ResearchAppendResponse) => void;
  onRunFreshResearch?: (topic: string) => void;
}

const CONSULT_UI: Record<
  SupportedLanguageCode,
  {
    title: string;
    subtitle: string;
    clearChat: string;
    roleStrategist: string;
    roleCritic: string;
    roleTutor: string;
    roleArchitect: string;
    modeBalanced: string;
    modeDeep: string;
    modeFast: string;
    followUpBarTitle: string;
    followUpPlaceholder: string;
    followUpSearchAndAdd: string;
    followUpFreshSearch: string;
    uploadExtraBtn: string;
    uploadExtraLoading: string;
    emptyPrompt: string;
    quickChips: string[];
    thinkingText: string;
    inputPlaceholder: string;
    addReplyToReport: string;
    addedToReport: string;
    searchThisTopic: string;
  }
> = {
  ja: {
    title: 'AI相談・連続検索 ＆ レポート資料追加',
    subtitle: '現在のレポート内容をもとに深掘り相談し、関連検索や添付資料をそのままレポートへ追記できます',
    clearChat: '履歴クリア',
    roleStrategist: '役割: リサーチ参謀',
    roleCritic: '役割: 批判的レビューア',
    roleTutor: '役割: やさしい先生',
    roleArchitect: '役割: 実装アーキテクト',
    modeBalanced: '標準 (Hydrogen)',
    modeDeep: '深層推論 (High Think)',
    modeFast: '高速 (Flash Lite)',
    followUpBarTitle: '連続検索・資料アップロードでレポートに追加',
    followUpPlaceholder: '続けて調べたい関連キーワードや疑問を入力してレポートへ追記...',
    followUpSearchAndAdd: '検索してレポートに追加',
    followUpFreshSearch: '別テーマで新規調査',
    uploadExtraBtn: '資料・音声を追加して追記',
    uploadExtraLoading: '資料解析中...',
    emptyPrompt: 'レポートの疑問点や比較したい視点をAIに相談したり、下の検索バーから連続して関連情報をレポートに追記できます。',
    quickChips: [
      '初心者向けに3行で言い換えて',
      'メリットと注意点・リスクを整理して',
      '今後の最新動向を続けて調べて追加したい',
    ],
    thinkingText: 'レポートを参照して回答を作成中...',
    inputPlaceholder: 'レポートについて質問・相談する...',
    addReplyToReport: 'この内容をレポートに追記',
    addedToReport: 'レポートに追記済',
    searchThisTopic: 'この話題で連続検索して追記',
  },
  en: {
    title: 'AI Consult, Continuous Search & Report Addendum',
    subtitle: 'Discuss this report, run continuous follow-up searches, or attach extra files directly to the report',
    clearChat: 'Clear',
    roleStrategist: 'Role: Strategist',
    roleCritic: 'Role: Critical Reviewer',
    roleTutor: 'Role: Friendly Tutor',
    roleArchitect: 'Role: Architect',
    modeBalanced: 'Balanced (Hydrogen)',
    modeDeep: 'Deep Thinking',
    modeFast: 'Fast (Flash Lite)',
    followUpBarTitle: 'Continuous Search & Add Material to Report',
    followUpPlaceholder: 'Enter a related topic to search and append to this report...',
    followUpSearchAndAdd: 'Search & Add to Report',
    followUpFreshSearch: 'New Research',
    uploadExtraBtn: 'Upload File to Append',
    uploadExtraLoading: 'Analyzing file...',
    emptyPrompt: 'Ask follow-up questions about this report, or search related topics below to append new sections and citations.',
    quickChips: [
      'Summarize this in 3 plain sentences',
      'Compare pros, cons, and risks',
      'Suggest related follow-up topics to search',
    ],
    thinkingText: 'Thinking with report context...',
    inputPlaceholder: 'Ask AI about this report...',
    addReplyToReport: 'Add to Report',
    addedToReport: 'Added to Report',
    searchThisTopic: 'Follow-up Search & Append',
  },
  zh: {
    title: 'AI 咨询、连续检索与报告资料追加',
    subtitle: '结合当前报告深入对话，连续搜索相关主题或上传资料并直接追加到报告中',
    clearChat: '清空记录',
    roleStrategist: '角色: 调研参谋',
    roleCritic: '角色: 批判审阅',
    roleTutor: '角色: 通俗导师',
    roleArchitect: '角色: 架构师',
    modeBalanced: '标准 (Hydrogen)',
    modeDeep: '深度思考',
    modeFast: '快速 (Flash Lite)',
    followUpBarTitle: '连续搜索或上传文件追加至报告',
    followUpPlaceholder: '输入想继续检索的相关关键词，直接追加到当前报告...',
    followUpSearchAndAdd: '检索并追加到报告',
    followUpFreshSearch: '发起新调研',
    uploadExtraBtn: '上传资料追加',
    uploadExtraLoading: '解析资料中...',
    emptyPrompt: '针对当前报告继续向 AI 提问，或通过上方输入栏连续检索相关内容并追加到报告。',
    quickChips: ['用3句通俗语言总结', '梳理优缺点与注意事项', '推荐可以继续深挖的相关主题'],
    thinkingText: '正在结合报告内容思考...',
    inputPlaceholder: '针对报告内容提问或咨询...',
    addReplyToReport: '将此回答追加到报告',
    addedToReport: '已追加到报告',
    searchThisTopic: '继续检索此话题并追加',
  },
  ko: {
    title: 'AI 상담 · 연속 검색 및 보고서 자료 추가',
    subtitle: '현재 보고서를 바탕으로 질문하고, 연관 검색 결과나 파일을 보고서에 바로 추가할 수 있습니다',
    clearChat: '기록 삭제',
    roleStrategist: '역할: 리서치 참모',
    roleCritic: '역할: 비판적 리뷰어',
    roleTutor: '역할: 쉬운 튜터',
    roleArchitect: '역할: 아키텍트',
    modeBalanced: '표준 (Hydrogen)',
    modeDeep: '심층 추론',
    modeFast: '고속 (Flash Lite)',
    followUpBarTitle: '연속 검색 · 파일 추가로 보고서 보강',
    followUpPlaceholder: '이어서 조사해 보고서에 추가할 관련 주제를 입력...',
    followUpSearchAndAdd: '검색해 보고서에 추가',
    followUpFreshSearch: '새 주제로 조사',
    uploadExtraBtn: '자료 업로드 추가',
    uploadExtraLoading: '자료 분석 중...',
    emptyPrompt: '보고서에 대한 질문을 하거나, 관련 주제를 연속 검색해 새 섹션과 출처로 추가해 보세요.',
    quickChips: ['초보자 눈높이로 3줄 요약해 줘', '장단점과 주의사항을 정리해 줘', '이어서 찾아볼 관련 주제를 추천해 줘'],
    thinkingText: '보고서를 참고해 답변 작성 중...',
    inputPlaceholder: '보고서에 대해 AI에게 물어보기...',
    addReplyToReport: '이 내용을 보고서에 추가',
    addedToReport: '보고서에 추가됨',
    searchThisTopic: '이 주제로 연속 검색해 추가',
  },
  es: {
    title: 'Consulta IA, Búsqueda Continua y Anexos al Informe',
    subtitle: 'Consulta sobre este informe, realiza búsquedas relacionadas continuas o adjunta archivos al informe',
    clearChat: 'Limpiar',
    roleStrategist: 'Rol: Estratega',
    roleCritic: 'Rol: Revisor crítico',
    roleTutor: 'Rol: Tutor claro',
    roleArchitect: 'Rol: Arquitecto',
    modeBalanced: 'Estándar (Hydrogen)',
    modeDeep: 'Pensamiento profundo',
    modeFast: 'Rápido (Flash Lite)',
    followUpBarTitle: 'Búsqueda continua y subida de material al informe',
    followUpPlaceholder: 'Escribe un tema relacionado para buscar y añadir al informe...',
    followUpSearchAndAdd: 'Buscar y añadir al informe',
    followUpFreshSearch: 'Nueva investigación',
    uploadExtraBtn: 'Subir archivo al informe',
    uploadExtraLoading: 'Analizando archivo...',
    emptyPrompt: 'Haz preguntas de seguimiento sobre el informe o busca temas relacionados para añadirlos.',
    quickChips: ['Resúmelo en 3 frases simples', 'Ventajas, desventajas y riesgos', 'Sugiere temas relacionados para seguir'],
    thinkingText: 'Analizando el informe...',
    inputPlaceholder: 'Pregunta sobre este informe...',
    addReplyToReport: 'Añadir al informe',
    addedToReport: 'Añadido al informe',
    searchThisTopic: 'Buscar y añadir al informe',
  },
  fr: {
    title: 'Conseil IA, Recherche Continue & Ajout au Rapport',
    subtitle: 'Échangez sur ce rapport, lancez des recherches continues ou ajoutez des fichiers directement au rapport',
    clearChat: 'Effacer',
    roleStrategist: 'Rôle : Stratège',
    roleCritic: 'Rôle : Critique',
    roleTutor: 'Rôle : Tuteur',
    roleArchitect: 'Rôle : Architecte',
    modeBalanced: 'Standard (Hydrogen)',
    modeDeep: 'Réflexion approfondie',
    modeFast: 'Rapide (Flash Lite)',
    followUpBarTitle: 'Recherche continue et ajout de documents au rapport',
    followUpPlaceholder: 'Saisissez un thème connexe à rechercher et ajouter au rapport...',
    followUpSearchAndAdd: 'Chercher & ajouter',
    followUpFreshSearch: 'Nouvelle recherche',
    uploadExtraBtn: 'Joindre un fichier',
    uploadExtraLoading: 'Analyse du fichier...',
    emptyPrompt: 'Posez des questions sur le rapport ou recherchez des sujets liés pour enrichir directement le rapport.',
    quickChips: ['Résume en 3 phrases simples', 'Compare avantages et risques', 'Propose des pistes de suivi'],
    thinkingText: 'Rédaction avec le rapport...',
    inputPlaceholder: 'Poser une question sur le rapport...',
    addReplyToReport: 'Ajouter au rapport',
    addedToReport: 'Ajouté au rapport',
    searchThisTopic: 'Rechercher & ajouter au rapport',
  },
  de: {
    title: 'KI-Beratung, Folgesuche & Berichtsergänzung',
    subtitle: 'Fragen Sie zu diesem Bericht, suchen Sie fortlaufend weiter oder hängen Sie zusätzliche Dateien direkt an',
    clearChat: 'Leeren',
    roleStrategist: 'Rolle: Stratege',
    roleCritic: 'Rolle: Kritiker',
    roleTutor: 'Rolle: Tutor',
    roleArchitect: 'Rolle: Architekt',
    modeBalanced: 'Standard (Hydrogen)',
    modeDeep: 'Tiefes Denken',
    modeFast: 'Schnell (Flash Lite)',
    followUpBarTitle: 'Folgesuche & Dateien zum Bericht hinzufügen',
    followUpPlaceholder: 'Verwandtes Thema eingeben, suchen und dem Bericht anfügen...',
    followUpSearchAndAdd: 'Suchen & anfügen',
    followUpFreshSearch: 'Neue Recherche',
    uploadExtraBtn: 'Datei anfügen',
    uploadExtraLoading: 'Datei wird analysiert...',
    emptyPrompt: 'Stellen Sie Rückfragen zum Bericht oder starten Sie hier direkt eine Folgesuche zur Ergänzung.',
    quickChips: ['In 3 einfachen Sätzen erklären', 'Vorteile und Risiken vergleichen', 'Verwandte Themen vorschlagen'],
    thinkingText: 'Antwort wird erstellt...',
    inputPlaceholder: 'Frage zum Bericht stellen...',
    addReplyToReport: 'Zum Bericht hinzufügen',
    addedToReport: 'Hinzugefügt',
    searchThisTopic: 'Folgesuche & anfügen',
  },
};

export const ResearchAiConsultPanel: React.FC<ResearchAiConsultPanelProps> = ({
  report,
  targetLanguage,
  canvasItems,
  onAppendSectionToReport,
  onAppendResearchPackage,
  onRunFreshResearch,
}) => {
  const txt = CONSULT_UI[targetLanguage] || CONSULT_UI.ja;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [rolePreset, setRolePreset] = useState<'strategist' | 'critic' | 'tutor' | 'architect'>('strategist');
  const [modelMode, setModelMode] = useState<'balanced' | 'deep' | 'fast'>('balanced');
  const [error, setError] = useState<string | null>(null);
  const [addedMsgIds, setAddedMsgIds] = useState<Record<string, boolean>>({});

  // Continuous follow-up search & material upload state
  const [followUpQuery, setFollowUpQuery] = useState('');
  const [isAppendingSearch, setIsAppendingSearch] = useState(false);
  const [isUploadingMaterial, setIsUploadingMaterial] = useState(false);
  const [appendFeedback, setAppendFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const buildReportContext = () => {
    const secLines = report.sections
      .slice(0, 6)
      .map((s) => `- ${s.heading}: ${s.body.slice(0, 260)}`)
      .join('\n');
    const citLines = report.citations
      .slice(0, 6)
      .map((c) => `- ${c.title} (${c.domain}): ${c.excerpt.slice(0, 140)}`)
      .join('\n');
    const canvasLines = canvasItems
      .slice(0, 4)
      .map((c) => `- [Canvas] ${c.title}: ${c.snippet.slice(0, 120)}`)
      .join('\n');
    return `レポート題名: ${report.title}\nテーマ: ${report.query}\n要約: ${report.executiveSummary}\nセクション:\n${secLines}\n引用元:\n${citLines}${
      canvasLines ? `\nキャンバス:\n${canvasLines}` : ''
    }`;
  };

  const sendMessageText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: Date.now(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    setError(null);

    try {
      const res = await sendChatTurn({
        messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        rolePreset,
        modelMode,
        targetLanguage,
        searchContext: buildReportContext(),
      });

      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: res.reply,
          timestamp: Date.now(),
          modelLabel: res.modelUsed,
        },
      ]);
    } catch (err: any) {
      setError(err?.message || 'AI相談の応答取得に失敗しました。');
    } finally {
      setLoading(false);
    }
  };

  const handleFollowUpSearchAndAppend = async (topicRaw: string) => {
    const topic = topicRaw.trim();
    if (!topic || isAppendingSearch) return;
    setIsAppendingSearch(true);
    setError(null);
    setAppendFeedback(null);
    try {
      const pkg = await appendResearchToReport({
        followUpQuery: topic,
        baseQuery: report.query,
        expertiseLevel: report.expertiseLevel,
        targetLanguage,
      });
      onAppendResearchPackage(pkg);
      setFollowUpQuery('');
      setAppendFeedback(`「${pkg.section.heading}」(${pkg.citations.length} citations)`);
    } catch (err: any) {
      setError(err?.message || '追加検索に失敗しました。');
    } finally {
      setIsAppendingSearch(false);
    }
  };

  const handleUploadExtraMaterial = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isUploadingMaterial) return;
    setIsUploadingMaterial(true);
    setError(null);
    setAppendFeedback(null);
    try {
      const lower = file.name.toLowerCase();
      const isAudio =
        file.type.startsWith('audio/') ||
        ['.mp3', '.wav', '.webm', '.m4a', '.ogg', '.aac', '.flac'].some((ext) =>
          lower.endsWith(ext)
        );
      if (isAudio) {
        const res = await transcribeAudioFile(file, targetLanguage);
        onAppendSectionToReport({
          id: `sec-file-${Date.now()}`,
          heading: res.fileName,
          body: res.transcript,
        });
        setAppendFeedback(res.fileName);
      } else {
        const res = await analyzeUploadedDocument(file, report.query, targetLanguage);
        const body = [
          res.summary,
          ...res.keyPoints.slice(0, 5).map((kp) => `・${kp.location}: ${kp.point}`),
        ]
          .filter(Boolean)
          .join('\n');
        onAppendSectionToReport({
          id: `sec-file-${Date.now()}`,
          heading: res.fileName,
          body,
        });
        setAppendFeedback(res.fileName);
      }
    } catch (err: any) {
      setError(err?.message || '資料の解析に失敗しました。');
    } finally {
      setIsUploadingMaterial(false);
    }
  };

  const handleAddMessageAsReportSection = (msg: ChatMessage, idx: number) => {
    if (addedMsgIds[msg.id]) return;
    const prevUser = messages
      .slice(0, idx)
      .reverse()
      .find((m) => m.role === 'user');
    const heading = prevUser ? prevUser.text.slice(0, 48) : `${report.query} (AI Consult)`;
    onAppendSectionToReport({
      id: `sec-chat-${Date.now()}`,
      heading,
      body: stripCitationsFromReportText(msg.text),
    });
    setAddedMsgIds((prev) => ({ ...prev, [msg.id]: true }));
    setAppendFeedback(heading);
  };

  return (
    <div className="space-y-4">
      {/* Continuous Related Search & Material Upload Bar */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
            <Search className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <span>{txt.followUpBarTitle}</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.mp3,.wav,.webm,.m4a,.ogg"
            onChange={handleUploadExtraMaterial}
            className="hidden"
          />
          <button
            type="button"
            disabled={isUploadingMaterial}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-cyan-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isUploadingMaterial ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-600" />
            ) : (
              <Upload className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            )}
            <span>{isUploadingMaterial ? txt.uploadExtraLoading : txt.uploadExtraBtn}</span>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleFollowUpSearchAndAppend(followUpQuery);
          }}
          className="flex items-center gap-2 flex-wrap sm:flex-nowrap"
        >
          <input
            type="text"
            value={followUpQuery}
            onChange={(e) => setFollowUpQuery(e.target.value)}
            placeholder={txt.followUpPlaceholder}
            className="flex-1 min-w-[200px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-cyan-500 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!followUpQuery.trim() || isAppendingSearch}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            {isAppendingSearch ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FilePlus2 className="w-3.5 h-3.5" />
            )}
            <span>{txt.followUpSearchAndAdd}</span>
          </button>
          {onRunFreshResearch && followUpQuery.trim() && (
            <button
              type="button"
              onClick={() => onRunFreshResearch(followUpQuery.trim())}
              className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>{txt.followUpFreshSearch}</span>
            </button>
          )}
        </form>

        {appendFeedback && (
          <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {txt.addedToReport}: {appendFeedback}
            </span>
          </div>
        )}
      </div>

      {/* Embedded Multi-Turn AI Consultation Panel */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
        {/* Header & Role Controls */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-800 text-cyan-600 dark:text-cyan-400">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                  {txt.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">{txt.subtitle}</p>
              </div>
            </div>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-slate-500 hover:text-rose-500 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{txt.clearChat}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <select
              value={rolePreset}
              onChange={(e) => setRolePreset(e.target.value as any)}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
            >
              <option value="strategist">{txt.roleStrategist}</option>
              <option value="critic">{txt.roleCritic}</option>
              <option value="tutor">{txt.roleTutor}</option>
              <option value="architect">{txt.roleArchitect}</option>
            </select>

            <select
              value={modelMode}
              onChange={(e) => setModelMode(e.target.value as any)}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
            >
              <option value="balanced">{txt.modeBalanced}</option>
              <option value="deep">{txt.modeDeep}</option>
              <option value="fast">{txt.modeFast}</option>
            </select>
          </div>
        </div>

        {/* Messages Thread */}
        <div className="p-4 space-y-3 min-h-[260px] max-h-[480px] overflow-y-auto bg-slate-50/40 dark:bg-slate-950/30">
          {messages.length === 0 && (
            <div className="py-8 text-center space-y-4">
              <MessageSquare className="w-7 h-7 mx-auto text-cyan-600 dark:text-cyan-400 opacity-75" />
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
                {txt.emptyPrompt}
              </p>
              <div className="flex items-center justify-center flex-wrap gap-2">
                {txt.quickChips.map((chip, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => sendMessageText(chip)}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-cyan-50 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, idx) => {
            const isAdded = Boolean(addedMsgIds[m.id]);
            return (
              <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} gap-1.5`}>
                <div
                  className={`max-w-[88%] px-4 py-2.5 rounded-2xl text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-cyan-600 text-white'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {m.text}
                </div>

                {m.role === 'model' && (
                  <div className="flex items-center flex-wrap gap-2 px-1">
                    <button
                      type="button"
                      disabled={isAdded}
                      onClick={() => handleAddMessageAsReportSection(m, idx)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        isAdded
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300'
                          : 'bg-white hover:bg-cyan-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-cyan-700 dark:text-cyan-400 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {isAdded ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      <span>{isAdded ? txt.addedToReport : txt.addReplyToReport}</span>
                    </button>

                    {messages[idx - 1]?.role === 'user' && (
                      <button
                        type="button"
                        disabled={isAppendingSearch}
                        onClick={() => handleFollowUpSearchAndAppend(messages[idx - 1].text)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                      >
                        <Search className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
                        <span>{txt.searchThisTopic}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {loading && (
            <div className="flex justify-start">
              <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Loader2 className="w-4 h-4 animate-spin text-cyan-600 dark:text-cyan-400" />
                <span>{txt.thinkingText}</span>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessageText(input);
          }}
          className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={txt.inputPlaceholder}
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="p-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
