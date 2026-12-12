import { SupportedLanguageCode } from '../types/search';

export interface LanguageOption {
  code: SupportedLanguageCode;
  label: string;
  nativeLabel: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'ja', label: '日本語', nativeLabel: '日本語' },
  { code: 'en', label: '英語', nativeLabel: 'English' },
  { code: 'zh', label: '中国語', nativeLabel: '中文' },
  { code: 'ko', label: '韓国語', nativeLabel: '한국어' },
  { code: 'es', label: 'スペイン語', nativeLabel: 'Español' },
  { code: 'fr', label: 'フランス語', nativeLabel: 'Français' },
  { code: 'de', label: 'ドイツ語', nativeLabel: 'Deutsch' },
];

export interface UiDictionary {
  tagline: string;
  betaBadge: string;
  searchPlaceholder: string;
  searchAction: string;
  searching: string;
  voiceSearch: string;
  liveTranslate: string;
  deepResearch: string;
  docAnalysis: string;
  aiChat: string;
  reportTab: string;
  citationsTab: string;
  chainView: string;
  recentSearchesTitle: string;
  recentSearchesSubtitle: string;
  canvasTitle: string;
  canvasSubtitle: string;
  summarizeCard: string;
  chainFromCard: string;
  openSite: string;
  addToCanvas: string;
  addedToCanvas: string;
  translatingNotice: string;
}

const DICTIONARIES: Record<SupportedLanguageCode, UiDictionary> = {
  ja: {
    tagline: '対話型リサーチ＆根拠統合エンジン',
    betaBadge: '試験版',
    searchPlaceholder: '知りたいことや調査テーマを入力',
    searchAction: '調査へ進む',
    searching: '調査中',
    voiceSearch: '音声対話',
    liveTranslate: '音声翻訳',
    deepResearch: '詳細調査',
    docAnalysis: '資料分析',
    aiChat: 'AI相談',
    reportTab: '調査結果',
    citationsTab: '引用元',
    chainView: '芋づる式探索',
    recentSearchesTitle: '最近検索された内容',
    recentSearchesSubtitle: '1時間ごとに軽量更新',
    canvasTitle: 'アクション・キャンバス',
    canvasSubtitle: '調査レポート保存・統合要約・MD/PDF出力',
    summarizeCard: '根拠付きAI要約',
    chainFromCard: '芋づる探索',
    openSite: 'サイトを開く',
    addToCanvas: 'キャンバスへ',
    addedToCanvas: '保存済',
    translatingNotice: '選択言語へ自動翻訳中...',
  },
  en: {
    tagline: 'Guided Research & Grounded Synthesis Engine',
    betaBadge: 'Beta',
    searchPlaceholder: 'Enter what you want to research (supports file upload & voice transcription)',
    searchAction: 'Start Flow',
    searching: 'Researching',
    voiceSearch: 'Voice Chat',
    liveTranslate: 'Live Translate',
    deepResearch: 'Deep Research',
    docAnalysis: 'Doc Analysis',
    aiChat: 'AI Chat',
    reportTab: 'Research Report',
    citationsTab: 'Citations',
    chainView: 'Chain Discovery',
    recentSearchesTitle: 'Recent Searches',
    recentSearchesSubtitle: 'Updated hourly',
    canvasTitle: 'Action Canvas',
    canvasSubtitle: 'Save reports, synthesize summaries & export MD/PDF',
    summarizeCard: 'Grounded Summary',
    chainFromCard: 'Chain Explore',
    openSite: 'Open Site',
    addToCanvas: 'Save to Canvas',
    addedToCanvas: 'Saved',
    translatingNotice: 'Auto-translating results...',
  },
  zh: {
    tagline: '引导式深度调研与循证报告引擎',
    betaBadge: '测试版',
    searchPlaceholder: '输入您想了解的主题（支持上传文件与语音转文字）',
    searchAction: '开始调研',
    searching: '调研中',
    voiceSearch: '语音对话',
    liveTranslate: '同声传译',
    deepResearch: '深度调研',
    docAnalysis: '文档分析',
    aiChat: 'AI 助手',
    reportTab: '调查结果',
    citationsTab: '引用来源',
    chainView: '顺藤摸瓜探索',
    recentSearchesTitle: '近期搜索内容',
    recentSearchesSubtitle: '每小时轻量更新',
    canvasTitle: '行动画布',
    canvasSubtitle: '保存调研报告并一键导出总结',
    summarizeCard: '循证 AI 摘要',
    chainFromCard: '顺藤探索',
    openSite: '访问原网页',
    addToCanvas: '加入画布',
    addedToCanvas: '已保存',
    translatingNotice: '正在自动翻译...',
  },
  ko: {
    tagline: '가이드형 심층 리서치 및 근거 통합 엔진',
    betaBadge: '베타',
    searchPlaceholder: '알고 싶은 주제를 입력하세요 (파일 업로드 및 음성 받아쓰기 지원)',
    searchAction: '조사 시작',
    searching: '조사 중',
    voiceSearch: '음성 대화',
    liveTranslate: '실시간 통역',
    deepResearch: '심층 리서치',
    docAnalysis: '문서 분석',
    aiChat: 'AI 챗',
    reportTab: '조사 결과',
    citationsTab: '인용 출처',
    chainView: '연쇄 탐색',
    recentSearchesTitle: '최근 검색된 내용',
    recentSearchesSubtitle: '1시간마다 업데이트',
    canvasTitle: '액션 캔버스',
    canvasSubtitle: '보고서 저장 및 요약 리포트 내보내기',
    summarizeCard: '근거 기반 요약',
    chainFromCard: '연쇄 탐색',
    openSite: '사이트 열기',
    addToCanvas: '캔버스 저장',
    addedToCanvas: '저장됨',
    translatingNotice: '자동 번역 중...',
  },
  es: {
    tagline: 'Motor de Investigación Guiada y Síntesis',
    betaBadge: 'Beta',
    searchPlaceholder: 'Escribe qué deseas investigar (admite archivos y transcripción por voz)',
    searchAction: 'Iniciar flujo',
    searching: 'Investigando',
    voiceSearch: 'Voz en vivo',
    liveTranslate: 'Traductor',
    deepResearch: 'Investigación',
    docAnalysis: 'Documentos',
    aiChat: 'Chat IA',
    reportTab: 'Resultados',
    citationsTab: 'Fuentes citadas',
    chainView: 'Exploración en cadena',
    recentSearchesTitle: 'Búsquedas recientes',
    recentSearchesSubtitle: 'Actualizado cada hora',
    canvasTitle: 'Lienzo de Acción',
    canvasSubtitle: 'Guarda informes y exporta en MD o PDF',
    summarizeCard: 'Resumen citado',
    chainFromCard: 'Seguir cadena',
    openSite: 'Abrir sitio',
    addToCanvas: 'Guardar',
    addedToCanvas: 'Guardado',
    translatingNotice: 'Traduciendo automáticamente...',
  },
  fr: {
    tagline: 'Moteur de Recherche Guidée et Synthèse Sourcée',
    betaBadge: 'Bêta',
    searchPlaceholder: 'Saisissez votre sujet (fichiers et dictée vocale pris en charge)',
    searchAction: 'Lancer',
    searching: 'Recherche',
    voiceSearch: 'Voix en direct',
    liveTranslate: 'Traduction',
    deepResearch: 'Recherche approfondie',
    docAnalysis: 'Documents',
    aiChat: 'Chat IA',
    reportTab: 'Résultats',
    citationsTab: 'Sources citées',
    chainView: 'Exploration en chaîne',
    recentSearchesTitle: 'Recherches récentes',
    recentSearchesSubtitle: 'Actualisé chaque heure',
    canvasTitle: 'Canevas d’Action',
    canvasSubtitle: 'Enregistrez les rapports et exportez en MD/PDF',
    summarizeCard: 'Résumé sourcé',
    chainFromCard: 'Explorer la suite',
    openSite: 'Ouvrir le site',
    addToCanvas: 'Enregistrer',
    addedToCanvas: 'Enregistré',
    translatingNotice: 'Traduction automatique en cours...',
  },
  de: {
    tagline: 'Geführte Recherche- & Synthese-Plattform',
    betaBadge: 'Beta',
    searchPlaceholder: 'Thema eingeben (Datei-Upload & Sprachtranskription unterstützt)',
    searchAction: 'Starten',
    searching: 'Recherchiert',
    voiceSearch: 'Sprachsuche',
    liveTranslate: 'Live-Übersetzung',
    deepResearch: 'Tiefenrecherche',
    docAnalysis: 'Dokumente',
    aiChat: 'KI-Chat',
    reportTab: 'Ergebnisse',
    citationsTab: 'Quellen',
    chainView: 'Ketten-Suche',
    recentSearchesTitle: 'Kürzliche Suchen',
    recentSearchesSubtitle: 'Stündlich aktualisiert',
    canvasTitle: 'Aktions-Canvas',
    canvasSubtitle: 'Berichte speichern & als MD/PDF exportieren',
    summarizeCard: 'Beleg-Zusammenfassung',
    chainFromCard: 'Kette folgen',
    openSite: 'Website öffnen',
    addToCanvas: 'Speichern',
    addedToCanvas: 'Gespeichert',
    translatingNotice: 'Automatische Übersetzung...',
  },
};

export function getUiText(lang: SupportedLanguageCode): UiDictionary {
  return DICTIONARIES[lang] || DICTIONARIES.ja;
}

export function getLanguageName(code: SupportedLanguageCode): string {
  const found = SUPPORTED_LANGUAGES.find((l) => l.code === code);
  return found ? `${found.nativeLabel} (${found.label})` : '日本語';
}
