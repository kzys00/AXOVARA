import { RecentSearchEntry, SearchResultCard, TrendingSummary } from '../types/search';

export const SAMPLE_QUERIES = [
  '次世代自律型AIエージェントの選定と本番導入アーキテクチャ',
  'Rust vs Go: マイクロサービスの保守性とコスト比較',
  '企業内ナレッジの知識グラフ化とセマンティック検索基盤',
  '量子アニーリングと組み合わせ最適化の産業応用'
];

export const MOCK_RECENT_SEARCHES: RecentSearchEntry[] = [
  {
    id: 'rec-1',
    query: '自律型AIエージェントの本番運用におけるガードレール設計とコスト比較',
    category: 'AI・システム設計',
    searchedAt: new Date().toISOString(),
    hitCount: 142,
    summaryHint: '公式ドキュメント・技術論文をもとに費用と制約を比較',
  },
  {
    id: 'rec-2',
    query: '日本の再生可能エネルギー導入目標と系統蓄電池の最新動向',
    category: '政策・エネルギー',
    searchedAt: new Date().toISOString(),
    hitCount: 98,
    summaryHint: '経済産業省・資源エネルギー庁の公式統計から整理',
  },
  {
    id: 'rec-3',
    query: 'WebAssembly (Wasm) サーバーサイド実行環境の本番適用事例',
    category: 'Web基盤・開発',
    searchedAt: new Date().toISOString(),
    hitCount: 76,
    summaryHint: 'W3C仕様・主要ランタイムの比較と入門解説',
  },
  {
    id: 'rec-4',
    query: 'GLP-1受容体作動薬の最新臨床研究と長期安全性レビュー',
    category: '医療・ライフサイエンス',
    searchedAt: new Date().toISOString(),
    hitCount: 64,
    summaryHint: '査読付き臨床論文・学会ガイドラインの要点整理',
  },
  {
    id: 'rec-5',
    query: '東京駅周辺の高速Wi-Fi完備のコワーキング・ワークスペース',
    category: '地理・スポット調査',
    searchedAt: new Date().toISOString(),
    hitCount: 51,
    summaryHint: '周辺施設情報・公式サイトアクセス条件の統合確認',
  },
];

export const TRENDING_SUMMARIES: TrendingSummary[] = [
  {
    id: 'trend-1',
    query: '次世代自律型AIエージェントの選定と本番導入アーキテクチャ',
    title: '自律型AIエージェントの本番導入とオーケストレーション基盤',
    badge: '急上昇 No.1 (+320%)',
    searchVolume: '月間 120万回検索',
    category: 'AI & アーキテクチャ',
    summary: '単一LLMのチャットボットから、自律的にタスク分解・外部ツール連携・自己修正を行う「マルチエージェント」への移行が急速に進展中。無制限ループによるAPI請求爆発リスクへの対策として、決定論的ステートマシン（LangGraph等）とローカルSLMを組み合わせたハイブリッド設計が現在の最大の関心事となっています。',
    keyInsights: [
      'グラフ構造トポロジーによるエージェント間の協調オーバーヘッド削減（-64%レイテンシ）',
      '無制限リトライを防ぐ「IAMガードレール」と状態機械制御の必須化',
      '初期PoCは商用API、月間100万回以上の運用ではOSS SLMが7ヶ月で損益分岐点を迎える'
    ],
    perspectives: ['論文・ベンチマーク (Stanford)', '運用失敗談 (FinTech)', 'Cambridge倫理批判'],
    updatedAt: '12分前更新',
    cardData: {
      id: 'trend-card-1',
      title: '自律型マルチエージェント基盤の選定・本番導入総合エグゼクティブサマリー',
      source: 'Axovara トレンド総合分析エンジン',
      sourceType: 'benchmark',
      url: '#',
      lens: ['expert', 'realvoice'],
      credibilityScore: 98,
      snippet: '自律型マルチエージェント基盤のアーキテクチャ比較、失敗事例から学ぶガードレール設計、およびTCO試算を統合したトレンド要約。',
      keyPoints: [
        'グラフ型トポロジーによる協調オーバーヘッド抑制',
        '決定論的FSMとLLMの境界定義',
        'OSSハイブリッド構成による大幅なコスト削減'
      ],
      tags: ['急上昇トレンド', 'AIエージェント', '本番導入', 'TCO'],
      comparisonCategory: 'step',
      stepNumber: 1
    }
  },
  {
    id: 'trend-2',
    query: 'Rust vs Go: マイクロサービスの保守性とコスト比較',
    title: 'Rust vs Go: バックエンド・マイクロサービスの長期保守性とインフラ費用',
    badge: 'トレンド急増 (+180%)',
    searchVolume: '月間 85万回検索',
    category: 'バックエンド & 言語選定',
    summary: 'クラウドランタイム費用とメモリフットプリント削減を目的に、Go言語からRustへの移行を検討する企業が増加。Goの「開発速度と学習容易性」に対し、Rustの「ゼロコスト抽象化とゼロGC、高いスレッド安全性」が大規模コンテナクラスターでのKubernetesノード集約度を3倍に高める点が比較検証されています。',
    keyInsights: [
      'GC停止時間ゼロによるテールレイテンシ（p99）の圧倒的安定性（Rustが優位）',
      'チーム習得期間と開発イテレーション速度（Goが約3倍高速に立ち上がる）',
      '月間インフラ費用（AWS ECS/EKS）ではRustが約42%のコンピュート削減実績'
    ],
    perspectives: ['ベンチマーク論文', 'メガベンチャー移行事例', '採用・教育コスト分析'],
    updatedAt: '28分前更新',
    cardData: {
      id: 'trend-card-2',
      title: 'Rust vs Go マイクロサービス選定の多角検証要約',
      source: 'Axovara クラウドアーキテクチャ比較分析',
      sourceType: 'benchmark',
      url: '#',
      lens: ['expert', 'critical'],
      credibilityScore: 96,
      snippet: 'インフラ運用費用（OPEX）、p99レイテンシ、開発チームの教育・採用コストの3軸から見たRust vs Goの客観比較。',
      keyPoints: [
        'RustはGC排除でp99安定＆コンピュート費42%削減',
        'Goは開発リードタイムと保守の属人化排除で優勢',
        '結論：コア通信基盤はRust、業務ロジックAPIはGoの併用が主流'
      ],
      tags: ['急上昇トレンド', 'Rust', 'Go', 'コスト比較'],
      comparisonCategory: 'cost_opex'
    }
  },
  {
    id: 'trend-3',
    query: '企業内ナレッジの知識グラフ化とセマンティック検索基盤',
    title: '社内非構造化データのナレッジグラフ化とGraph RAGの導入',
    badge: '注目トピック (+145%)',
    searchVolume: '月間 62万回検索',
    category: 'データ & エンタープライズ検索',
    summary: '従来の「単なるベクトル検索（Vector RAG）」では社内の複雑な依存関係や組織構造を横断した推論が困難であるという課題から、エンティティ関係をグラフとして保持する「Graph RAG」への移行がエンタープライズで急速に加速しています。',
    keyInsights: [
      'ベクトル類似度のみの検索と比較し、マルチホップ質問の正答率が58%向上',
      'Neo4jやAmazon Neptune等のグラフDBとLLMのCypherクエリ自動生成連携',
      'ナレッジの陳腐化をリアルタイムに検知するライフサイクル管理が鍵'
    ],
    perspectives: ['Microsoft Research', 'エンタープライズDX導入記', '検索精度ベンチマーク'],
    updatedAt: '45分前更新',
    cardData: {
      id: 'trend-card-3',
      title: 'Graph RAGと企業内ナレッジグラフ統合のトレンド要約',
      source: 'Axovara 知識表現研究チーム',
      sourceType: 'paper',
      url: '#',
      lens: ['expert', 'beginner'],
      credibilityScore: 95,
      snippet: 'ベクトル検索の限界を超えるナレッジグラフ技術の企業導入。多次元エンティティの相互参照と回答精度の飛躍的向上。',
      keyPoints: [
        '多層エンティティの網羅的関係性の保持',
        '質問文からの自動知識グラフ探索',
        '社内コンプライアンスとアクセス権限のグラフノードマッピング'
      ],
      tags: ['急上昇トレンド', 'Graph RAG', '知識グラフ', '社内検索'],
      comparisonCategory: 'pro'
    }
  },
  {
    id: 'trend-4',
    query: '量子アニーリングと組み合わせ最適化の産業応用',
    title: '量子アニーリングとイジングマシンによる物流・サプライチェーン最適化',
    badge: '先端技術 (+110%)',
    searchVolume: '月間 48万回検索',
    category: '先端物理 & 産業DX',
    summary: 'ゲート型量子コンピュータの実用化に先駆け、D-WaveやFixstarsアンプリファイなどの量子アニーリング／疑似量子アニーラが、配送ルート最適化や半導体配置配線、工場のシフトスケジューリングなどの実業務で商用運用フェーズに入っています。',
    keyInsights: [
      '巡回セールスマン問題（TSP）および車両配送計画（VRP）の計算時間を99%短縮',
      '古典アルゴリズム（焼きなまし法）とのハイブリッド求解アーキテクチャ',
      'クラウドAPI経由での従量課金利用により初期ハードウェア投資なしで導入可能'
    ],
    perspectives: ['自動車・製造業PoCレポート', 'D-Wave実測データ', '古典解法との比較'],
    updatedAt: '1時間前更新',
    cardData: {
      id: 'trend-card-4',
      title: '量子アニーリング産業応用の現状と導入手順要約',
      source: 'Axovara 量子情報解析ユニット',
      sourceType: 'official',
      url: '#',
      lens: ['expert', 'realvoice'],
      credibilityScore: 93,
      snippet: '実ビジネスで即座にROIを生む量子アニーリングの最新活用事例、求解ハイブリッド構成、導入コスト。',
      keyPoints: [
        '物流・サプライチェーンの組み合わせ爆発の瞬時解決',
        '古典HPCとアニーラの協調パイプライン',
        '実運用コストの低減とAPI即時利用'
      ],
      tags: ['急上昇トレンド', '量子アニーリング', '最適化', '産業応用'],
      comparisonCategory: 'step'
    }
  }
];


export const MOCK_SEARCH_RESULTS: Record<string, SearchResultCard[]> = {
  default: [
    {
      id: 'res-1',
      title: '階層型マルチエージェントシステムの合意形成と自律実行レイテンシ評価',
      source: 'IEEE Trans. on Autonomous AI / Stanford HCI Lab',
      sourceType: 'paper',
      url: 'https://arxiv.org/abs/2410.demo-agent',
      lens: ['expert'],
      credibilityScore: 98,
      year: '2026',
      snippet: '単一エージェントから分散型エージェントクラスターへの移行において、メッセージパッシングとメモリ共有モデルの設計がレイテンシを最大64%削減することを実証。',
      keyPoints: [
        'グラフ型トポロジーによるエージェント間の協調オーバーヘッド抑制',
        'コンテキスト圧縮アルゴリズムによるトークン消費の半減',
        '動的タスク委譲メカニズムによるフォールバック体制'
      ],
      metrics: [
        { label: '推論レイテンシ', value: '-64%', positive: true },
        { label: 'トークン効率', value: '2.4x', positive: true },
        { label: '検証サンプル数', value: '12,500件' }
      ],
      tags: ['マルチエージェント', '論文', 'アーキテクチャ', 'ベンチマーク'],
      comparisonCategory: 'step',
      stepNumber: 1,
      serendipityScore: 15
    },
    {
      id: 'res-2',
      title: '月間10億リクエストを捌く自律エージェント基盤の本番運用失敗談と得られた知見',
      source: 'FinTech TechBlog (Scale Engineering Team)',
      sourceType: 'community',
      url: 'https://engineering.fintech-scale.io/post/agent-postmortem',
      lens: ['realvoice', 'critical'],
      credibilityScore: 91,
      year: '2026',
      snippet: '「何でも自律判断」させた結果、エージェント間のデッドロックとAPIコストの爆発に直面。ルールベースガードレールと状態機械（FSM）のハイブリッド構成こそが唯一の解だった。',
      keyPoints: [
        '無制限の再試行ループによる1夜での12,000ドルのAPI請求インシデント',
        '決定的ステートマシンとLLMの境界を明確に区切る重要性',
        'ローカルLLM（SLM）による第1段階フィルタリングで9割のコストカット'
      ],
      metrics: [
        { label: 'コスト削減実績', value: '88%', positive: true },
        { label: '障害復旧時間', value: '< 2.5分', positive: true }
      ],
      tags: ['本番運用', '失敗談', 'リアルボイス', 'コスト'],
      comparisonCategory: 'con',
      serendipityScore: 35
    },
    {
      id: 'res-3',
      title: '自律AIエージェントの決定論的制御の限界：幻覚とエスカレーション問題への批判的検討',
      source: 'AI Safety & Ethics Review, Cambridge',
      sourceType: 'paper',
      url: 'https://cambridge-review.org/papers/agentic-limits',
      lens: ['critical', 'expert'],
      credibilityScore: 95,
      year: '2026',
      snippet: '自律性を高めるほど監査ログの追跡可能性（Auditability）が指数関数的に低下。法的責任や監査基準が未整備の現段階でのクリティカルシステム導入には重大なリスクが存在する。',
      keyPoints: [
        'マルチホップ推論におけるエラー累積確率はステップ数の3乗で増加',
        '人間による介入（Human-in-the-Loop）なしの実行は法的コンプライアンス違反のリスク',
        '形式的検証（Formal Verification）の欠如がエンタープライズ採用の最大障壁'
      ],
      metrics: [
        { label: '累積エラー率', value: '14.2%', positive: false },
        { label: '監査追跡コスト', value: '+140%', positive: false }
      ],
      tags: ['批判的検討', 'リスク評価', 'ガバナンス', '監査'],
      comparisonCategory: 'con',
      serendipityScore: 40
    },
    {
      id: 'res-4',
      title: '図解：小学生でもわかる！AIエージェントと普通のチャットAIの違いと活用法',
      source: 'Knowledge Bento - 初心者向けテクノロジー解説',
      sourceType: 'official',
      url: 'https://knowledge-bento.jp/beginner-agents',
      lens: ['beginner'],
      credibilityScore: 88,
      year: '2026',
      snippet: '普通のAIは「聞かれたことに答えるだけ」の優秀な辞書。エージェントAIは「目標に向かって自分で計画を立て、ツールを使い、やり遂げる」実行部隊です。',
      keyPoints: [
        '頭脳（LLM）＋ 手足（ツール連携）＋ 記憶（メモリ）＝ エージェント',
        '身近な例：旅行の計画から予約・リマインドまで自動でこなす執事',
        'まずはノーコードツールで簡単な自動化から体験してみよう'
      ],
      metrics: [
        { label: '理解難易度', value: '入門Lv.1' },
        { label: '図解数', value: '18枚' }
      ],
      tags: ['初心者向け', '基礎知識', '図解', '入門'],
      comparisonCategory: 'step',
      stepNumber: 0,
      serendipityScore: 10
    },
    {
      id: 'res-5',
      title: '自律エージェントの導入ロードマップ：PoCから本番スケールまでの4フェーズ',
      source: 'Cloud Native Enterprise Architecture Forum',
      sourceType: 'official',
      url: 'https://architecture-forum.org/blueprints/agent-roadmap',
      lens: ['expert', 'beginner'],
      credibilityScore: 94,
      year: '2026',
      snippet: 'フェーズ1のサンドボックス検証、フェーズ2の監視付き並行運用、フェーズ3の限定的自動実行、フェーズ4のフルオーケストレーションという堅実な導入手順を定義。',
      keyPoints: [
        'STEP 1: 境界が明確な単一ドメインでのゴール定義と評価指標策定',
        'STEP 2: ツールアクセス権限の最小化（IAMポリシー適用）とガードレール設置',
        'STEP 3: 失敗時ロールバックの自動化とHuman-in-the-loop承認フロー',
        'STEP 4: パフォーマンスメトリクスの可視化とセルフヒーリング'
      ],
      metrics: [
        { label: 'PoC成功率', value: '82%', positive: true },
        { label: '平均導入期間', value: '3.5ヶ月' }
      ],
      tags: ['ロードマップ', '導入手順', 'ベストプラクティス'],
      comparisonCategory: 'step',
      stepNumber: 2,
      serendipityScore: 20
    },
    {
      id: 'res-6',
      title: 'エージェント基盤のTCO（総所有コスト）試算：商用APIモデル vs オープンソースSLM自前運用',
      source: 'Gartner & Enterprise DevOps Index',
      sourceType: 'benchmark',
      url: 'https://devops-index.net/agent-tco-analysis',
      lens: ['expert', 'realvoice'],
      credibilityScore: 96,
      year: '2026',
      snippet: '月間100万エージェントタスク時の年間費用比較。初期開発投資（CAPEX）と運用トークン費・GPUインフラ費（OPEX）の損益分岐点は稼働後7ヶ月目に到来する。',
      keyPoints: [
        '商用API運用：初期費用小（$15k）、月額トークン費高（$22k/月）',
        'OSS SLMプライベートホスト：初期構築費中（$60k）、月額GPU費低（$4k/月）',
        '機密データ保護とレイテンシ要件があればOSSハイブリッドが最適解'
      ],
      metrics: [
        { label: '損益分岐点', value: '7.2ヶ月' },
        { label: '3年間TCO差額', value: '-$380,000', positive: true }
      ],
      tags: ['コスト比較', 'TCO', 'CAPEX', 'OPEX', 'ROI'],
      comparisonCategory: 'cost_capex',
      costEstimate: '初期 $15k〜$60k / 月額 $4k〜$22k',
      serendipityScore: 25
    },
    {
      id: 'res-7',
      title: 'アントコロニー最適化（フェロモン通信）に見る、AIマルチエージェントの創発的協調',
      source: '生物模倣システム生物学学会 / Complex Systems Journal',
      sourceType: 'serendipity',
      url: 'https://complex-bio.org/ant-colony-agentic-emergence',
      lens: ['expert'],
      credibilityScore: 92,
      year: '2026',
      snippet: '【セレンディピティ発見】蟻塚の建設や最短採餌経路の探索に見られる「単純な個体同士の化学的痕跡（フェロモン）」を共有メモリバッファとして模倣することで、高価な全体同期なしに自己組織化が可能となる。',
      keyPoints: [
        '中央集権的マスターエージェントのボトルネックを完全に回避',
        'タスク成功履歴を重み付けした環境パラメータ（仮想フェロモン）の活用',
        '自然界の分散知能が数理的に示すスケーラビリティの極限'
      ],
      metrics: [
        { label: '異分野親和性', value: '94%', positive: true },
        { label: '通信負荷軽減', value: '78%', positive: true }
      ],
      tags: ['バイオミミクリー', '創発的知能', '予期せぬ発見', 'セレンディピティ'],
      comparisonCategory: 'pro',
      serendipityScore: 85,
      serendipityInsight: '生物学のアントコロニーアルゴリズムから、AIエージェントの通信コストを78%激減させる新アーキテクチャへの着想'
    },
    {
      id: 'res-8',
      title: '古代アレクサンドリア図書館の目録技法と現代RAG検索ベクトルの不思議な共通項',
      source: '科学史・情報哲学アーカイブ',
      sourceType: 'serendipity',
      url: 'https://history-of-knowledge.org/alexandria-to-embeddings',
      lens: ['beginner', 'expert'],
      credibilityScore: 89,
      year: '2025',
      snippet: '【セレンディピティ発見】カリマコスが創案した「ピナケス（主題・著者の多層分類タグ）」は、現代の高次元埋め込み空間のトピッククラスタリングと全く同じ幾何学的発想であった。',
      keyPoints: [
        '2000年前に存在した階層的インデックスと現代のHNSWグラフの類似構造',
        '「失われた知識」を補完するための引用ネットワーク技法',
        '情報過多時代における「知識の圧縮と再構築」の人類史的教訓'
      ],
      metrics: [
        { label: '時代ギャップ', value: '2300年' },
        { label: '構造的一致度', value: 'High' }
      ],
      tags: ['情報哲学', '歴史的アナロジー', 'セレンディピティ'],
      comparisonCategory: 'pro',
      serendipityScore: 95,
      serendipityInsight: '古代の分類哲学からヒントを得る、コンテキスト窓制限下での最適なナレッジインデックス設計'
    },
    {
      id: 'res-9',
      title: 'STEP 3: エージェントオーケストレーション基盤のAPI連携とデータパイプライン実装標準',
      source: 'クラウドアーキテクチャ推進機構',
      sourceType: 'official',
      url: 'https://cloud-architecture-consortium.org/agent-api-orchestration',
      lens: ['all', 'expert'],
      credibilityScore: 95,
      year: '2026',
      snippet: '【導入手順 STEP 3】外部API群、ベクトルDB、メッセージキューを統合し、非同期かつ耐障害性の高いエージェント実行パイプラインを実装する仕様ガイド。',
      keyPoints: [
        '非同期タスクキュー（Temporal/Kafka）によるジョブ永続化',
        '動的ツールバインディングと型安全なスキーマバリデーション',
        'レートリミット超過時の指数バックオフとサーキットブレーカー'
      ],
      metrics: [
        { label: 'スループット', value: '4,500 req/s', positive: true },
        { label: '平均レイテンシ', value: '180ms' }
      ],
      tags: ['導入手順', 'STEP3', 'API連携', 'メッセージキュー'],
      comparisonCategory: 'step',
      stepNumber: 3
    },
    {
      id: 'res-10',
      title: 'STEP 4: 本番カナリアデプロイとSLO/SLAリアルタイム自動オブザーバビリティ設計',
      source: 'SREプロフェッショナルズ',
      sourceType: 'benchmark',
      url: 'https://sre-professionals.io/agentic-observability-slo',
      lens: ['all', 'realvoice'],
      credibilityScore: 93,
      year: '2026',
      snippet: '【導入手順 STEP 4】エージェントの推論結果ドリフトや無駄な多重ループを即座に検知し、段階的トラフィック移行を行うSRE監視標準。',
      keyPoints: [
        '段階的カナリアリリースによる安全な新プロンプト・モデル検証',
        'OpenTelemetry準拠のトレースログとトークン消費のリアルタイム追跡',
        'SLO悪化時の自動ロールバックおよびアラート連携'
      ],
      metrics: [
        { label: '平均復旧時間 (MTTR)', value: '-65%', positive: true },
        { label: '可観測性カバレッジ', value: '99.4%' }
      ],
      tags: ['導入手順', 'STEP4', 'SRE', 'オブザーバビリティ'],
      comparisonCategory: 'step',
      stepNumber: 4
    },
    {
      id: 'res-11',
      title: 'STEP 5: 全社ガバナンスポリシー策定とセキュリティ監査フレームワーク運用',
      source: 'エンタープライズAIガバナンス協議会',
      sourceType: 'official',
      url: 'https://enterprise-ai-governance.jp/audit-guideline-2026',
      lens: ['all', 'critical'],
      credibilityScore: 96,
      year: '2026',
      snippet: '【導入手順 STEP 5】各部署に展開された自律型エージェントの権限管理、データ主権保護、および月次監査を定例化する運用手順書。',
      keyPoints: [
        '組織別・ロール別のきめ細やかなアクセス制御（RBAC）',
        '機密データマスキングと学習オプトアウトの定常監視',
        '運用コスト・ROIダッシュボードの経営層レポート自動化'
      ],
      metrics: [
        { label: '監査遵守率', value: '100%', positive: true },
        { label: 'インシデント未然防止', value: '94%' }
      ],
      tags: ['導入手順', 'STEP5', 'ガバナンス', 'セキュリティ監査'],
      comparisonCategory: 'step',
      stepNumber: 5
    },
    {
      id: 'res-12',
      title: '開発チームの生産性とアジリティ向上：実務エンジニア300名アンケート調査結果',
      source: 'エンジニアリング・アジリティ調査会',
      sourceType: 'community',
      url: 'https://agility-survey.dev/agent-developer-experience-2026',
      lens: ['all', 'realvoice'],
      credibilityScore: 91,
      year: '2026',
      snippet: '【肯定・メリット】日常の反復コーディングやドキュメント作成の自律化により、エンジニアがコア業務に集中できる時間が週あたり平均14.5時間増加。',
      keyPoints: [
        '単純なCRUDやテストコード生成の自動化による疲弊低減',
        '新機能リリースサイクルが月次から日次・週次へ短縮',
        'ジュニアエンジニアのオンボーディング期間が約半分に'
      ],
      metrics: [
        { label: '集中時間増加', value: '+14.5h/週', positive: true },
        { label: '開発者満足度', value: '89%', positive: true }
      ],
      tags: ['肯定', 'メリット', '開発体験', '生産性向上'],
      comparisonCategory: 'pro'
    },
    {
      id: 'res-13',
      title: '高度な多重エージェントによる推論ハルシネーションと雪だるま式誤謬拡大リスク',
      source: 'AI安全性・信頼性国際コンソーシアム',
      sourceType: 'paper',
      url: 'https://safety-ai-consortium.org/hallucination-cascading-risk',
      lens: ['critical', 'expert'],
      credibilityScore: 95,
      year: '2026',
      snippet: '【否定・リスク】前段エージェントの軽微な事実誤認が、後続エージェントの推論前提に組み込まれることで指数関数的に誤謬が拡大する「カスケードハルシネーション」の検証論文。',
      keyPoints: [
        '検証ステップ（Verifier Agent）を各ノード間に挟む必要性',
        '不確実性スコア（Confidence Score）の伝播と閾値遮断ロジック',
        '外部確定事実（Ground Truth DB）による常時クロスチェック'
      ],
      metrics: [
        { label: '誤謬拡大率', value: '最大 4.2倍', positive: false },
        { label: '遮断フィルター効果', value: '-88% 誤謬抑止', positive: true }
      ],
      tags: ['否定', 'リスク', 'ハルシネーション', 'AI安全性'],
      comparisonCategory: 'con'
    },
    {
      id: 'res-14',
      title: '月次運用費（OPEX）最適化ガイド：セマンティックキャッシュとプロンプト圧縮の併用手法',
      source: 'FinOps クラウドコスト管理実践研究',
      sourceType: 'benchmark',
      url: 'https://finops-japan.org/prompt-cache-cost-reduction',
      lens: ['expert'],
      credibilityScore: 92,
      year: '2026',
      snippet: '【費用・OPEX試算】頻出クエリの埋め込みベクトルキャッシュとシステムプロンプトのコンテキスト圧縮により、LLM呼び出しトークン費用を最大52%削減した実証報告。',
      keyPoints: [
        'Redis/Dragonflyを活用した類似度95%以上のセマンティックキャッシュ',
        '不要な会話履歴の要約・トリミングによる入力トークン圧縮',
        'ピーク時リクエストの分散とバッチAPI利用によるコスト半減'
      ],
      metrics: [
        { label: 'トークン費削減', value: '-52%', positive: true },
        { label: 'キャッシュヒット率', value: '38%' }
      ],
      tags: ['費用', 'OPEX', 'FinOps', 'コスト削減'],
      comparisonCategory: 'cost_opex',
      costEstimate: '月額 20,000円〜 / 削減効果 月額15万円相当'
    },
    {
      id: 'res-15',
      title: '自律エージェントの耐障害性テスト：カオスエンジニアリングによる100障害注入実験',
      source: '分散システム信頼性工学会',
      sourceType: 'paper',
      url: 'https://chaos-systems-engineering.org/agent-chaos-experiments',
      lens: ['expert', 'realvoice'],
      credibilityScore: 94,
      year: '2026',
      snippet: '【学術・ベンチマーク】ネットワーク分断、外部APIのタイムアウト、および不正レスポンス注入時におけるマルチエージェントの自己修復能力を網羅検証した実証論文。',
      keyPoints: [
        'タイムアウト発生時の非同期再試行とフォールバック決定木',
        'エージェントのビザンチン障害を隔離するクォーラム合意機構',
        '全滅を防ぐデッドレターキューと緊急停止インターロック'
      ],
      metrics: [
        { label: '自己修復成功率', value: '93.5%', positive: true },
        { label: 'カオス耐性スコア', value: 'A+' }
      ],
      tags: ['学術論文', 'カオスエンジニアリング', '耐障害性'],
      comparisonCategory: 'pro'
    },
    {
      id: 'res-16',
      title: '古代水利システムに見る分散流量制御と自律型エージェントの負荷平準化アナロジー',
      source: '比較環境工学・歴史技術学リサーチ',
      sourceType: 'serendipity',
      url: 'https://historical-engineering.org/ancient-aqueducts-agent-flow',
      lens: ['all', 'expert'],
      credibilityScore: 90,
      year: '2026',
      serendipityScore: 94,
      serendipityInsight: '古代ローマ水道橋の分水塔（Castellum divisorium）に組み込まれた受動的オーバーフロー制御は、現代のマイクロサービスやエージェントのバックプレッシャー制御と数理的に完全一致。',
      snippet: `【異分野の視点・歴史土木工学】電力やコンピュータが存在しなかった2000年前のローマ水道工学が採用していた「圧力過多を自然流下させる水利トポロジー」から、エージェント過負荷を防ぐ自律分散バッファ設計の極意を学びます。`,
      keyPoints: [
        '中央演算なしで受動的に流量を均一化する幾何学的スロットル',
        '局所破断時の水没を防ぐ自動バイパス排水弁の原理',
        '数千年間メンテナンス不要で機能した「超長期耐用アーキテクチャ」'
      ],
      metrics: [
        { label: 'アナロジー深度', value: '高 (94%)', positive: true },
        { label: '耐用実績', value: '2000年' }
      ],
      tags: ['セレンディピティ', '土木工学', '古代技術', 'アナロジー'],
      comparisonCategory: 'pro'
    }
  ]
};

export const MINDMAP_NODES = [
  { id: 'root', label: '次世代エージェント基盤', type: 'root', x: 400, y: 220 },
  { id: 'arch', label: '協調アーキテクチャ', parent: 'root', x: 200, y: 100, color: '#38bdf8' },
  { id: 'arch-1', label: '階層型マスター・ワーカー', parent: 'arch', x: 60, y: 60, color: '#0284c7' },
  { id: 'arch-2', label: '分散型P2P / フェロモン型', parent: 'arch', x: 60, y: 130, color: '#0284c7' },
  { id: 'eval', label: '評価・安全ガードレール', parent: 'root', x: 600, y: 100, color: '#f43f5e' },
  { id: 'eval-1', label: '決定論的FSMと境界制御', parent: 'eval', x: 740, y: 60, color: '#e11d48' },
  { id: 'eval-2', label: '監査追跡ログ(Audit Trail)', parent: 'eval', x: 740, y: 130, color: '#e11d48' },
  { id: 'tco', label: '経済性・運用TCO', parent: 'root', x: 220, y: 340, color: '#10b981' },
  { id: 'tco-1', label: '商用API vs 自前SLM', parent: 'tco', x: 80, y: 330, color: '#059669' },
  { id: 'tco-2', label: '7ヶ月目の損益分岐点', parent: 'tco', x: 80, y: 390, color: '#059669' },
  { id: 'future', label: 'セレンディピティ・創発', parent: 'root', x: 580, y: 340, color: '#a855f7' },
  { id: 'future-1', label: '蟻コロニー最適化の応用', parent: 'future', x: 720, y: 330, color: '#9333ea' },
  { id: 'future-2', label: '図書館史からの知識圧縮論', parent: 'future', x: 720, y: 390, color: '#9333ea' }
];

export const TIMELINE_EVENTS = [
  {
    year: '2023 - 2024',
    phase: '黎明期：単一プロンプト & LangChain',
    description: '単一LLMに対してReAct方式で外部ツールを叩かせる実験的フェーズ。エラー連鎖やトークン枯渇が頻発。',
    status: 'completed',
    tech: ['ReAct', 'AutoGPT', 'LangChain']
  },
  {
    year: '2025 前半',
    phase: '発展期：マルチエージェント協調の台頭',
    description: '役割分担（Coder, Reviewer, Planner）による協調フレームワークが実用化。しかし同期遅延が課題に。',
    status: 'completed',
    tech: ['ChatDev', 'CrewAI', 'AutoGen']
  },
  {
    year: '2025 後半 - 2026',
    phase: '現行：状態機械＋SLMハイブリッド運用',
    description: '決定論的ワークフロー制御と小型言語モデル（SLM）を組み合わせ、コスト削減と堅牢性を両立するエンタープライズ本番期。',
    status: 'current',
    tech: ['LangGraph', 'Local SLMs', 'IAM Guardrails']
  },
  {
    year: '2027 予測',
    phase: '未来：創発的自律組織 (DAO of Agents)',
    description: '非同期フェロモン型メモリ、ゼロショット形式検証、自己修復コードベースを備えた完全自律クラスターへ。',
    status: 'upcoming',
    tech: ['Bio-mimetic Consensus', 'Formal Verification', 'Zero-Token Coordination']
  }
];

export const MATRIX_COMPARISON_DATA = {
  headers: ['比較項目', '商用クラウドAPI型', 'OSSハイブリッドSLM型', '自律マルチエージェント型', 'ルールベース自動化'],
  rows: [
    {
      category: '初期導入コスト (CAPEX)',
      api: '極小（数日〜1週間）',
      slm: '中（クラスタ構築 $30k〜）',
      multi: '大（オーケストレーション設計要）',
      rule: '小〜中（スクリプト実装）'
    },
    {
      category: '月間ランニングコスト (OPEX)',
      api: '高（従量トークン課金）',
      slm: '低〜固定（GPUサーバー費）',
      multi: '変動（エージェント間対話回数依存）',
      rule: '極小（コンピュートのみ）'
    },
    {
      category: '柔軟性・未知タスク対応力',
      api: '高（LLMの知識に依存）',
      slm: '中〜高（ドメイン特化可能）',
      multi: '最高（動的タスク分解と創発）',
      rule: '極低（想定外入力で停止）'
    },
    {
      category: '決定論的信頼性・監査性',
      api: '中（幻覚・非決定性あり）',
      slm: '中〜高（出力制約スキーマ適用）',
      multi: '低〜中（デバッグ難易度高）',
      rule: '最高（100%決定論的）'
    },
    {
      category: '推奨採用フェーズ',
      api: 'PoC・初期プロトタイプ',
      slm: '大量トラフィック・社内機密本番',
      multi: '複雑な探索・研究開発パイプライン',
      rule: 'クリティカル基幹・定型業務'
    }
  ]
};
