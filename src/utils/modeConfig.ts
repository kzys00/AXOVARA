import type { AppMode, SupportedLanguageCode } from '../types/search';

export interface ModeThemeTokens {
  id: AppMode;
  bracketText: 'RESEARCH' | 'PICTURES' | 'WORDS' | 'SITES';
  title: Record<SupportedLanguageCode, string>;
  subtitle: Record<SupportedLanguageCode, string>;
  helperNote: Record<SupportedLanguageCode, string>;
  placeholder: Record<SupportedLanguageCode, string>;
  actionLabel: Record<SupportedLanguageCode, string>;
  sampleQueries: Record<SupportedLanguageCode, string[]>;
  // Opaque light & dark base canvas + atmospheric wash + matching structural accents
  pageBgLight: string;
  pageBgDark: string;
  ambientGlowLight: string;
  ambientGlowDark: string;
  headerBgLight: string;
  headerBgDark: string;
  footerBgLight: string;
  footerBgDark: string;
  cardSurface: string;
  cardMutedSurface: string;
  cardBorder: string;
  headerAccentLine: string;
  bracketColor: string;
  accentText: string;
  accentBg: string;
  accentBgHover: string;
  accentBorder: string;
  accentHoverBorder: string;
  focusBorder: string;
  ringAccent: string;
  softBadgeBg: string;
  softBadgeBorder: string;
  canvasIconBox: string;
}

export const APP_MODE_ORDER: AppMode[] = ['research', 'pictures', 'words', 'sites'];

export const APP_MODE_CONFIG: Record<AppMode, ModeThemeTokens> = {
  // RESEARCH: 青・紫 (Light: 青っぽい白 / Dark: 青っぽい黒)
  research: {
    id: 'research',
    bracketText: 'RESEARCH',
    title: {
      ja: '深掘りリサーチ＆レポート生成',
      en: 'Guided Research & Reports',
      zh: '深度调研与报告生成',
      ko: '심층 리서치 및 보고서 생성',
      es: 'Investigación guiada e informes',
      fr: 'Recherche guidée et rapports',
      de: 'Geführte Recherche & Berichte',
    },
    subtitle: {
      ja: 'AIのやさしい質問に答えるだけで、公式サイトや論文・ネット図表を集めたわかりやすいレポートを作成',
      en: 'Answer a few plain-language questions to generate an easy-to-read report backed by official docs, papers, and web figures',
      zh: '只需回答几个通俗问题，即可汇集官方网站、学术论文与网络图表，生成清晰易懂的调研报告',
      ko: '쉬운 질문에 답하면 공식 문서·논문·웹 도표를 모은 알기 쉬운 보고서를 만들어 드립니다',
      es: 'Responde preguntas sencillas para crear un informe claro con fuentes oficiales, estudios y diagramas web',
      fr: 'Répondez à quelques questions simples pour générer un rapport clair appuyé par des sources officielles et schémas',
      de: 'Beantworten Sie einfache Fragen und erhalten Sie einen klaren Bericht mit offiziellen Quellen, Studien und Diagrammen',
    },
    helperNote: {
      ja: '次にやさしい質問で方向性・調査時間を選びます',
      en: 'Next: pick your focus & search duration with simple questions',
      zh: '下一步通过简单问题选择方向与检索时长',
      ko: '다음 단계에서 쉬운 질문으로 방향과 조사 시간을 선택합니다',
      es: 'Siguiente: elige enfoque y duración con preguntas sencillas',
      fr: 'Étape suivante : précisez l’angle et la durée de recherche',
      de: 'Nächster Schritt: Fokus & Suchdauer per einfacher Rückfrage wählen',
    },
    placeholder: {
      ja: '知りたいことや調べたいテーマを入力（左の＋から資料追加もOK）',
      en: 'Enter a topic to research (or add files with + on the left)',
      zh: '输入想了解的主题（也可点击左侧 + 上传资料）',
      ko: '알아보고 싶은 주제를 입력하세요 (왼쪽 + 버튼으로 자료 첨부)',
      es: 'Escribe el tema que deseas investigar (o adjunta archivos con +)',
      fr: 'Saisissez un sujet (ou joignez un fichier via + à gauche)',
      de: 'Thema eingeben (oder links über + Dateien anhängen)',
    },
    actionLabel: {
      ja: '調査へ進む',
      en: 'Start Research',
      zh: '开始调研',
      ko: '조사 시작',
      es: 'Investigar',
      fr: 'Rechercher',
      de: 'Recherchieren',
    },
    sampleQueries: {
      ja: [
        '量子コンピュータって何ができるの？',
        '電気自動車とハイブリッド車の違いと維持費',
        '生成AIを仕事で安全に使うためのポイント',
      ],
      en: [
        'What can quantum computers actually do?',
        'EV vs Hybrid total cost of ownership',
        'Safe guidelines for using generative AI at work',
      ],
      zh: [
        '量子计算机能做些什么？',
        '纯电动车与混动车的维护成本对比',
        '在工作中安全使用生成式 AI 的要点',
      ],
      ko: [
        '양자 컴퓨터로 무엇을 할 수 있나요?',
        '전기차와 하이브리드차 유지비 비교',
        '업무에서 생성형 AI를 안전하게 쓰는 방법',
      ],
      es: [
        '¿Qué puede hacer un ordenador cuántico?',
        'Coche eléctrico vs híbrido: costes reales',
        'Buenas prácticas para usar IA generativa en el trabajo',
      ],
      fr: [
        'Que peut faire un ordinateur quantique ?',
        'Voiture électrique vs hybride : coûts d’entretien',
        'Bonnes pratiques pour utiliser l’IA au travail',
      ],
      de: [
        'Was können Quantencomputer leisten?',
        'Elektroauto vs. Hybrid: Unterhaltskosten',
        'Sichere Regeln für generative KI im Beruf',
      ],
    },
    pageBgLight: 'bg-[#eef3ff]',
    pageBgDark: 'bg-[#060a18]',
    ambientGlowLight:
      'bg-[radial-gradient(ellipse_at_top,_rgba(79,70,229,0.12),_rgba(59,130,246,0.06)_45%,_transparent_75%)]',
    ambientGlowDark:
      'bg-[radial-gradient(ellipse_at_top,_rgba(99,102,241,0.22),_rgba(37,99,235,0.10)_45%,_transparent_75%)]',
    headerBgLight: 'bg-[#f4f7ff]/90',
    headerBgDark: 'bg-[#080e23]/90',
    footerBgLight: 'bg-[#f4f7ff]/85',
    footerBgDark: 'bg-[#070c1e]/85',
    cardSurface: 'bg-white/95 dark:bg-[#0d142b]/92',
    cardMutedSurface: 'bg-[#f6f8ff]/90 dark:bg-[#080d1f]/80',
    cardBorder: 'border-indigo-200/80 dark:border-indigo-900/60',
    headerAccentLine: 'via-indigo-500/60',
    bracketColor: 'text-indigo-700 dark:text-indigo-300',
    accentText: 'text-indigo-700 dark:text-indigo-300',
    accentBg: 'bg-gradient-to-r from-blue-600 to-indigo-600',
    accentBgHover: 'hover:from-blue-500 hover:to-indigo-500',
    accentBorder: 'border-indigo-500',
    accentHoverBorder: 'hover:border-indigo-400 dark:hover:border-indigo-500',
    focusBorder: 'focus-within:border-indigo-500',
    ringAccent: 'ring-indigo-500/20',
    softBadgeBg: 'bg-indigo-50 dark:bg-indigo-950/60',
    softBadgeBorder: 'border-indigo-300 dark:border-indigo-800',
    canvasIconBox: 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-800',
  },

  // PICTURES: 桃・赤 (Light: ほんのり桃色っぽい白 / Dark: 赤黒っぽいベース)
  pictures: {
    id: 'pictures',
    bracketText: 'PICTURES',
    title: {
      ja: 'キーワード拡張ビジュアル探索',
      en: 'Visual Keyword Explorer',
      zh: '关键词扩展图片检索',
      ko: '키워드 확장 이미지 탐색',
      es: 'Explorador visual de imágenes',
      fr: 'Explorateur visuel par mots-clés',
      de: 'Visuelle Bildersuche',
    },
    subtitle: {
      ja: '入力キーワードに「+1語」足した関連タブを自動展開し、Web上の画像や図版を一覧表示・キャンバス保存',
      en: 'Automatically expands your keyword into +1 sub-tabs and displays an image grid ready to save to your Canvas',
      zh: '自动为输入关键词扩展「+1词」相关标签页，像图片搜索一样整齐展示并可保存至画布',
      ko: '입력 키워드에 +1 단어를 더한 탭을 자동 생성해 이미지를 나열하고 캔버스에 저장합니다',
      es: 'Amplía tu búsqueda en pestañas +1 palabra clave y guarda imágenes directamente en el Lienzo',
      fr: 'Ajoute automatiquement des onglets +1 mot-clé et affiche les images à enregistrer sur le Canevas',
      de: 'Erweitert Begriffe automatisch um +1-Schlagwort-Tabs und speichert Bilder direkt ins Canvas',
    },
    helperNote: {
      ja: 'キーワード+1語のタブで画像を一覧表示・キャンバス保存',
      en: '+1 keyword tabs with gallery grid & Canvas saving',
      zh: '+1 关键词标签页浏览图片并保存至画布',
      ko: '+1 키워드 탭으로 이미지 탐색 및 캔버스 저장',
      es: 'Pestañas +1 palabra clave y guardado en Lienzo',
      fr: 'Onglets +1 mot-clé et ajout au Canevas',
      de: '+1-Schlagwort-Tabs mit Galerie & Canvas-Speicherung',
    },
    placeholder: {
      ja: '画像を探したいキーワードを入力（例: 富士山、太陽系、北欧インテリア）',
      en: 'Enter an image keyword (e.g. Mount Fuji, Solar System, Architecture)',
      zh: '输入图片搜索关键词（例如：富士山、太阳系、建筑设计）',
      ko: '이미지를 찾을 키워드 입력 (예: 후지산, 태양계, 건축 디자인)',
      es: 'Introduce una palabra clave de imagen',
      fr: 'Saisissez un mot-clé pour rechercher des images',
      de: 'Suchbegriff für Bilder eingeben',
    },
    actionLabel: {
      ja: '画像をさがす',
      en: 'Find Pictures',
      zh: '搜索图片',
      ko: '이미지 찾기',
      es: 'Buscar imágenes',
      fr: 'Images',
      de: 'Bilder suchen',
    },
    sampleQueries: {
      ja: ['富士山', '太陽系 惑星', '日本庭園'],
      en: ['Mount Fuji', 'Solar System', 'Japanese Garden'],
      zh: ['富士山', '太阳系 行星', '日本庭园'],
      ko: ['후지산', '태양계 행성', '일본 정원'],
      es: ['Monte Fuji', 'Sistema Solar', 'Arquitectura moderna'],
      fr: ['Mont Fuji', 'Système solaire', 'Jardin japonais'],
      de: ['Berg Fuji', 'Sonnensystem', 'Japanischer Garten'],
    },
    pageBgLight: 'bg-[#fff2f5]',
    pageBgDark: 'bg-[#18070d]',
    ambientGlowLight:
      'bg-[radial-gradient(ellipse_at_top,_rgba(244,63,94,0.13),_rgba(236,72,153,0.06)_45%,_transparent_75%)]',
    ambientGlowDark:
      'bg-[radial-gradient(ellipse_at_top,_rgba(244,63,94,0.22),_rgba(225,29,72,0.10)_45%,_transparent_75%)]',
    headerBgLight: 'bg-[#fff6f8]/90',
    headerBgDark: 'bg-[#210912]/90',
    footerBgLight: 'bg-[#fff6f8]/85',
    footerBgDark: 'bg-[#1b080f]/85',
    cardSurface: 'bg-white/95 dark:bg-[#240c15]/92',
    cardMutedSurface: 'bg-[#fff7f9]/90 dark:bg-[#19070e]/80',
    cardBorder: 'border-rose-200/80 dark:border-rose-900/60',
    headerAccentLine: 'via-rose-500/60',
    bracketColor: 'text-rose-700 dark:text-rose-300',
    accentText: 'text-rose-700 dark:text-rose-300',
    accentBg: 'bg-gradient-to-r from-pink-600 to-rose-600',
    accentBgHover: 'hover:from-pink-500 hover:to-rose-500',
    accentBorder: 'border-rose-500',
    accentHoverBorder: 'hover:border-rose-400 dark:hover:border-rose-500',
    focusBorder: 'focus-within:border-rose-500',
    ringAccent: 'ring-rose-500/20',
    softBadgeBg: 'bg-rose-50 dark:bg-rose-950/60',
    softBadgeBorder: 'border-rose-300 dark:border-rose-800',
    canvasIconBox: 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800',
  },

  // WORDS: 橙・黄 (Light: 温かみのあるクリーム・橙白 / Dark: 深いアンバー・黒)
  words: {
    id: 'words',
    bracketText: 'WORDS',
    title: {
      ja: '単語・専門用語ディクショナリー',
      en: 'Word & Term Dictionary',
      zh: '单词与术语词典',
      ko: '단어 및 전문 용어 사전',
      es: 'Diccionario de palabras y términos',
      fr: 'Dictionnaire de mots et termes',
      de: 'Wörter- & Fachbegriff-Lexikon',
    },
    subtitle: {
      ja: '単語・発音記号・やさしい意味・実用的な例文・信頼できる引用源をすっきり縦に並べて確認',
      en: 'Displays word, phonetic symbols, clear meaning, example sentences, and verified citations in a clean vertical layout',
      zh: '清晰纵向展示单词、音标、通俗释义、实用例句与可靠引用来源',
      ko: '단어, 발음기호, 쉬운 의미, 예문, 신뢰할 수 있는 인용 출처를 세로로 깔끔하게 보여줍니다',
      es: 'Muestra palabra, fonética, significado claro, ejemplos y fuentes citadas en orden vertical',
      fr: 'Affiche mot, phonétique, définition claire, exemples et sources citées',
      de: 'Zeigt Wort, Lautschrift, klare Bedeutung, Beispiele und verlässliche Quellen',
    },
    helperNote: {
      ja: '単語・発音記号・意味・例文・引用源を縦に表示',
      en: 'Word · Phonetics · Meaning · Examples · Citations',
      zh: '纵向显示单词、音标、释义、例句与引用源',
      ko: '단어·발음기호·의미·예문·출처를 세로로 표시',
      es: 'Palabra · Fonética · Significado · Ejemplos · Citas',
      fr: 'Mot · Phonétique · Sens · Exemples · Citations',
      de: 'Wort · Lautschrift · Bedeutung · Beispiele · Quellen',
    },
    placeholder: {
      ja: '意味や発音を調べたい単語・用語を入力（例: ephemeral, 量子もつれ, RAG）',
      en: 'Enter a word or term (e.g. ephemeral, resilience, quantum entanglement)',
      zh: '输入想查询的单词或术语（例如：ephemeral、量子纠缠）',
      ko: '의미와 발음을 확인할 단어 또는 용어 입력',
      es: 'Introduce una palabra o término',
      fr: 'Saisissez un mot ou un terme technique',
      de: 'Wort oder Fachbegriff eingeben',
    },
    actionLabel: {
      ja: '用語を調べる',
      en: 'Look Up',
      zh: '查询词义',
      ko: '용어 찾기',
      es: 'Consultar',
      fr: 'Définir',
      de: 'Nachschlagen',
    },
    sampleQueries: {
      ja: ['ephemeral', 'レジリエンス', 'serendipity'],
      en: ['ephemeral', 'resilience', 'serendipity'],
      zh: ['ephemeral', 'resilience', 'serendipity'],
      ko: ['ephemeral', 'resilience', 'serendipity'],
      es: ['ephemeral', 'resilience', 'serendipity'],
      fr: ['ephemeral', 'resilience', 'serendipity'],
      de: ['ephemeral', 'resilience', 'serendipity'],
    },
    pageBgLight: 'bg-[#fff8eb]',
    pageBgDark: 'bg-[#170f05]',
    ambientGlowLight:
      'bg-[radial-gradient(ellipse_at_top,_rgba(245,158,11,0.14),_rgba(249,115,22,0.07)_45%,_transparent_75%)]',
    ambientGlowDark:
      'bg-[radial-gradient(ellipse_at_top,_rgba(245,158,11,0.20),_rgba(234,88,12,0.10)_45%,_transparent_75%)]',
    headerBgLight: 'bg-[#fffaf0]/90',
    headerBgDark: 'bg-[#201407]/90',
    footerBgLight: 'bg-[#fffaf0]/85',
    footerBgDark: 'bg-[#1b1106]/85',
    cardSurface: 'bg-white/95 dark:bg-[#231708]/92',
    cardMutedSurface: 'bg-[#fffbf2]/90 dark:bg-[#191005]/80',
    cardBorder: 'border-amber-200/80 dark:border-amber-900/60',
    headerAccentLine: 'via-amber-500/60',
    bracketColor: 'text-orange-700 dark:text-amber-300',
    accentText: 'text-orange-700 dark:text-amber-300',
    accentBg: 'bg-gradient-to-r from-orange-600 to-amber-600',
    accentBgHover: 'hover:from-orange-500 hover:to-amber-500',
    accentBorder: 'border-amber-500',
    accentHoverBorder: 'hover:border-amber-400 dark:hover:border-amber-500',
    focusBorder: 'focus-within:border-amber-500',
    ringAccent: 'ring-amber-500/20',
    softBadgeBg: 'bg-amber-50 dark:bg-amber-950/60',
    softBadgeBorder: 'border-amber-300 dark:border-amber-800',
    canvasIconBox: 'bg-amber-100 dark:bg-amber-950 text-orange-700 dark:text-amber-300 border-amber-300 dark:border-amber-800',
  },

  // SITES: 緑・ターコイズ (Light: ミント・ターコイズ白 / Dark: 深緑・ティール黒)
  sites: {
    id: 'sites',
    bracketText: 'SITES',
    title: {
      ja: 'クラシック Web サイト検索',
      en: 'Classic Web Site Search',
      zh: '经典网页列表搜索',
      ko: '클래식 웹사이트 검색',
      es: 'Búsqueda clásica de sitios web',
      fr: 'Recherche classique de sites Web',
      de: 'Klassische Website-Suche',
    },
    subtitle: {
      ja: 'サイト名・ダイレクトURL・キーワードに一致した本文の書抜をシンプルに一覧表示',
      en: 'Clean classic web search list showing site name, direct URL, and keyword-matched page excerpts',
      zh: '像传统搜索引擎一样纵向列出网站名称、直达 URL 与匹配正文摘录',
      ko: '사이트 이름, 직접 URL, 키워드에 맞는 본문 발췌를 깔끔한 목록으로 표시합니다',
      es: 'Lista clásica de sitios con nombre, URL directa y extracto coincidente',
      fr: 'Liste classique de sites avec nom, URL directe et extrait pertinent',
      de: 'Klassische Trefferliste mit Website-Name, direkter URL und Textauszug',
    },
    helperNote: {
      ja: 'サイト名・URL・キーワードに合う本文書抜を一覧表示',
      en: 'Site name · Direct URL · Matched page excerpt',
      zh: '列出网站名称、直达 URL 与匹配正文摘录',
      ko: '사이트명·URL·키워드 일치 발췌 목록 표시',
      es: 'Sitio · URL · Extracto coincidente',
      fr: 'Site · URL · Extrait pertinent',
      de: 'Website · URL · Passender Auszug',
    },
    placeholder: {
      ja: '探したいサイトやキーワードを入力（サイト名・URL・本文書抜を表示）',
      en: 'Search the web for direct sites, URLs, and matched excerpts',
      zh: '输入关键词检索网页（显示网站名称、链接与正文摘录）',
      ko: '웹사이트를 검색할 키워드 입력 (사이트명, URL, 본문 발췌 표시)',
      es: 'Buscar sitios web con enlace directo y extracto',
      fr: 'Rechercher des sites Web avec lien direct et extrait',
      de: 'Websites mit direkter URL und Textauszug suchen',
    },
    actionLabel: {
      ja: 'サイト検索',
      en: 'Search Sites',
      zh: '网页搜索',
      ko: '사이트 검색',
      es: 'Buscar sitios',
      fr: 'Sites Web',
      de: 'Websuche',
    },
    sampleQueries: {
      ja: [
        '日本の宇宙開発 JAXA 最新ミッション',
        'TypeScript 公式ドキュメント 入門',
        '再生可能エネルギー 発電コスト 統計',
      ],
      en: [
        'NASA Artemis latest mission',
        'TypeScript official documentation',
        'Renewable energy cost statistics IEA',
      ],
      zh: [
        'TypeScript 官方文档',
        '可再生能源 发电成本 统计',
        'Web 性能优化 最佳实践',
      ],
      ko: [
        'TypeScript 공식 문서',
        '재생에너지 발전 비용 통계',
        '웹 성능 최적화 가이드',
      ],
      es: [
        'Documentación oficial de TypeScript',
        'Energías renovables estadísticas de costes',
        'Guía de rendimiento web',
      ],
      fr: [
        'Documentation officielle TypeScript',
        'Coût des énergies renouvelables statistiques',
        'Bonnes pratiques performance web',
      ],
      de: [
        'Offizielle TypeScript-Dokumentation',
        'Erneuerbare Energien Kostenstatistik',
        'Web-Performance Leitfaden',
      ],
    },
    pageBgLight: 'bg-[#effcf8]',
    pageBgDark: 'bg-[#051614]',
    ambientGlowLight:
      'bg-[radial-gradient(ellipse_at_top,_rgba(20,184,166,0.13),_rgba(16,185,129,0.07)_45%,_transparent_75%)]',
    ambientGlowDark:
      'bg-[radial-gradient(ellipse_at_top,_rgba(20,184,166,0.22),_rgba(16,185,129,0.10)_45%,_transparent_75%)]',
    headerBgLight: 'bg-[#f4fdf9]/90',
    headerBgDark: 'bg-[#071f1c]/90',
    footerBgLight: 'bg-[#f4fdf9]/85',
    footerBgDark: 'bg-[#061916]/85',
    cardSurface: 'bg-white/95 dark:bg-[#08221e]/92',
    cardMutedSurface: 'bg-[#f3fcf9]/90 dark:bg-[#051815]/80',
    cardBorder: 'border-teal-200/80 dark:border-teal-900/60',
    headerAccentLine: 'via-teal-500/60',
    bracketColor: 'text-teal-700 dark:text-teal-300',
    accentText: 'text-teal-700 dark:text-teal-300',
    accentBg: 'bg-gradient-to-r from-emerald-600 to-teal-600',
    accentBgHover: 'hover:from-emerald-500 hover:to-teal-500',
    accentBorder: 'border-teal-500',
    accentHoverBorder: 'hover:border-teal-400 dark:hover:border-teal-500',
    focusBorder: 'focus-within:border-teal-500',
    ringAccent: 'ring-teal-500/20',
    softBadgeBg: 'bg-teal-50 dark:bg-teal-950/60',
    softBadgeBorder: 'border-teal-300 dark:border-teal-800',
    canvasIconBox: 'bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-300 border-teal-300 dark:border-teal-800',
  },
};

export function cycleAppMode(current: AppMode, step: 1 | -1): AppMode {
  const idx = APP_MODE_ORDER.indexOf(current);
  const nextIdx = (idx + step + APP_MODE_ORDER.length) % APP_MODE_ORDER.length;
  return APP_MODE_ORDER[nextIdx];
}
