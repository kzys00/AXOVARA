import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  ListTodo,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
  StickyNote,
  X,
} from 'lucide-react';
import type {
  CanvasItem,
  ResearchReport,
  SavedCloudNote,
  SupportedLanguageCode,
  WorkspaceExportTarget,
} from '../types/search';
import { APP_MODE_CONFIG } from '../utils/modeConfig';
import {
  createGmailDraftOrSend,
  createGoogleTask,
  formatCanvasTextBundle,
  formatResearchTextBundle,
  saveReportToGoogleDocs,
  WorkspaceUnauthorizedError,
} from '../utils/workspaceApi';

export type WorkspaceSaveSource =
  | { kind: 'report'; report: ResearchReport }
  | { kind: 'canvas'; items: CanvasItem[] };

interface GoogleWorkspaceSaveModalProps {
  isOpen: boolean;
  source: WorkspaceSaveSource | null;
  initialTab?: WorkspaceExportTarget;
  user: User | null;
  accessToken: string | null;
  targetLanguage: SupportedLanguageCode;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onReauthorizeScopes: () => Promise<string | null>;
  onSaveCloudNote: (note: {
    title: string;
    content: string;
    query: string;
    exportTarget: WorkspaceExportTarget;
    externalUrl?: string;
  }) => Promise<SavedCloudNote | null>;
}

const MODAL_TEXT: Record<
  SupportedLanguageCode,
  {
    title: string;
    subtitle: string;
    signInPromptTitle: string;
    signInPromptDesc: string;
    signInBtn: string;
    reauthNeeded: string;
    reauthBtn: string;
    tabs: { gmail: string; keep: string; docs: string; tasks: string };
    gmailModeDraft: string;
    gmailModeSend: string;
    gmailToLabel: string;
    gmailSubjectLabel: string;
    gmailConfirmLabel: string;
    gmailDraftConfirmLabel: string;
    gmailSaveDraftBtn: string;
    gmailSendBtn: string;
    keepDesc: string;
    keepConfirmBtn: string;
    keepOpenBtn: string;
    docsDesc: string;
    docsConfirmLabel: string;
    docsSaveBtn: string;
    docsOpenBtn: string;
    tasksDesc: string;
    tasksTitleLabel: string;
    tasksConfirmLabel: string;
    tasksSaveBtn: string;
    successTitle: string;
    closeBtn: string;
    previewLabel: string;
  }
> = {
  ja: {
    title: 'Google アカウント保存・連携',
    subtitle: 'Gmail・Google Keep・Google ドキュメント・Google ToDo にリサーチ結果を保存できます',
    signInPromptTitle: 'Google アカウントでログインすると利用できます',
    signInPromptDesc:
      'ログインすると、調査結果のGmail下書き/送信・Google Keepメモ保存・Googleドキュメント作成・他デバイスとの履歴同期が有効になります。',
    signInBtn: 'Google でログイン',
    reauthNeeded: 'Gmail / Docs / ToDo への保存許可トークンが必要です（セッション更新のため再認証してください）。',
    reauthBtn: 'Google 連携を再承認',
    tabs: {
      gmail: 'Gmail',
      keep: 'Google Keep',
      docs: 'Google ドキュメント',
      tasks: 'Google ToDo',
    },
    gmailModeDraft: '下書きに保存',
    gmailModeSend: 'メールを送信',
    gmailToLabel: '宛先メールアドレス',
    gmailSubjectLabel: '件名',
    gmailConfirmLabel: '内容と宛先を確認し、このメール送信/下書き作成を実行することに同意します',
    gmailDraftConfirmLabel: 'この内容を自分の Gmail 下書きとして作成します',
    gmailSaveDraftBtn: 'Gmail に下書き保存',
    gmailSendBtn: '確認して Gmail 送信',
    keepDesc:
      'メモ内容をクリップボードへ自動コピーし、Google Keep を開いてすぐ貼り付け保存できます。同時に他デバイスと共有できるクラウドメモにも自動バックアップします。',
    keepConfirmBtn: 'メモをコピーしてクラウド保存 & Keep を開く',
    keepOpenBtn: 'Google Keep を開く',
    docsDesc:
      '調査レポートのタイトル・要約・本文・出典を整理して、あなたの Google ドライブに新しい Google ドキュメントを作成します。',
    docsConfirmLabel: 'この内容で Google ドライブに新しいドキュメントを作成します',
    docsSaveBtn: 'Google ドキュメントを作成',
    docsOpenBtn: '作成したドキュメントを開く',
    tasksDesc: '次に確認・調査したいテーマと参考リンクを Google ToDo リストに登録します。',
    tasksTitleLabel: 'タスク名',
    tasksConfirmLabel: 'Google ToDo リストにこのタスクを追加します',
    tasksSaveBtn: 'Google ToDo に登録',
    successTitle: '保存が完了しました',
    closeBtn: '閉じる',
    previewLabel: '保存内容プレビュー',
  },
  en: {
    title: 'Save to Google Workspace',
    subtitle: 'Export your research to Gmail, Google Keep, Google Docs, or Google Tasks',
    signInPromptTitle: 'Sign in with Google to enable Workspace saves',
    signInPromptDesc:
      'Connecting your Google account unlocks Gmail drafts/sending, Google Keep note export, Google Docs creation, and cross-device sync.',
    signInBtn: 'Sign in with Google',
    reauthNeeded: 'Workspace permission token is needed for this session. Please grant access again.',
    reauthBtn: 'Authorize Google Workspace',
    tabs: {
      gmail: 'Gmail',
      keep: 'Google Keep',
      docs: 'Google Docs',
      tasks: 'Google Tasks',
    },
    gmailModeDraft: 'Save Draft',
    gmailModeSend: 'Send Email',
    gmailToLabel: 'Recipient Email',
    gmailSubjectLabel: 'Subject',
    gmailConfirmLabel: 'I confirm sending/saving this email to the recipient above',
    gmailDraftConfirmLabel: 'Create this message as a draft in my Gmail account',
    gmailSaveDraftBtn: 'Save to Gmail Drafts',
    gmailSendBtn: 'Confirm & Send Gmail',
    keepDesc:
      'Copies your formatted research note to the clipboard, saves a cross-device cloud backup note, and lets you open Google Keep in one click.',
    keepConfirmBtn: 'Copy Note, Save Backup & Open Keep',
    keepOpenBtn: 'Open Google Keep',
    docsDesc: 'Creates a formatted Google Doc inside your Google Drive with summary, sections, and citations.',
    docsConfirmLabel: 'Create a new Google Doc in my Drive with this content',
    docsSaveBtn: 'Create Google Doc',
    docsOpenBtn: 'Open Created Google Doc',
    tasksDesc: 'Add a follow-up investigation reminder and key references to Google Tasks.',
    tasksTitleLabel: 'Task Title',
    tasksConfirmLabel: 'Add this task to my Google Tasks list',
    tasksSaveBtn: 'Add to Google Tasks',
    successTitle: 'Saved Successfully',
    closeBtn: 'Close',
    previewLabel: 'Content Preview',
  },
  zh: {
    title: '保存到 Google 服务',
    subtitle: '将研究结果保存至 Gmail、Google Keep、Google 文档或 Google Tasks',
    signInPromptTitle: '登录 Google 账号即可使用',
    signInPromptDesc: '登录后可使用 Gmail 草稿/发送、Google Keep 笔记导出、Google 文档创建及跨设备同步。',
    signInBtn: '使用 Google 登录',
    reauthNeeded: '需要重新授予 Google Workspace 访问令牌。',
    reauthBtn: '重新授权 Google 联动',
    tabs: { gmail: 'Gmail', keep: 'Google Keep', docs: 'Google 文档', tasks: 'Google Tasks' },
    gmailModeDraft: '存为草稿',
    gmailModeSend: '发送邮件',
    gmailToLabel: '收件人邮箱',
    gmailSubjectLabel: '主题',
    gmailConfirmLabel: '确认收件人及正文无误并执行发送',
    gmailDraftConfirmLabel: '确认在 Gmail 中创建此草稿',
    gmailSaveDraftBtn: '保存到 Gmail 草稿',
    gmailSendBtn: '确认发送 Gmail',
    keepDesc: '自动复制整理好的笔记内容、保存跨设备云端备份，并一键打开 Google Keep 粘贴保存。',
    keepConfirmBtn: '复制笔记、保存备份并打开 Keep',
    keepOpenBtn: '打开 Google Keep',
    docsDesc: '在您的 Google 云端硬盘中创建结构化 Google 文档。',
    docsConfirmLabel: '确认创建新的 Google 文档',
    docsSaveBtn: '创建 Google 文档',
    docsOpenBtn: '打开创建的文档',
    tasksDesc: '将后续待查事项保存到 Google Tasks。',
    tasksTitleLabel: '任务名称',
    tasksConfirmLabel: '确认添加到 Google Tasks',
    tasksSaveBtn: '添加到 Google Tasks',
    successTitle: '保存成功',
    closeBtn: '关闭',
    previewLabel: '内容预览',
  },
  ko: {
    title: 'Google 계정 저장 및 연동',
    subtitle: '조사 결과를 Gmail, Google Keep, Google 문서, Google Tasks에 저장합니다',
    signInPromptTitle: 'Google 로그인 후 이용할 수 있습니다',
    signInPromptDesc: '로그인하면 Gmail 저장/발송, Google Keep 메모 저장, Google 문서 생성, 기기 간 동기화가 활성화됩니다.',
    signInBtn: 'Google로 로그인',
    reauthNeeded: '이 세션에서 Workspace 권한 토큰이 필요합니다.',
    reauthBtn: 'Google 연동 재승인',
    tabs: { gmail: 'Gmail', keep: 'Google Keep', docs: 'Google 문서', tasks: 'Google Tasks' },
    gmailModeDraft: '임시보관함 저장',
    gmailModeSend: '메일 발송',
    gmailToLabel: '받는 사람 이메일',
    gmailSubjectLabel: '제목',
    gmailConfirmLabel: '내용과 수신자를 확인하고 실행에 동의합니다',
    gmailDraftConfirmLabel: '이 내용을 내 Gmail 임시보관함에 저장합니다',
    gmailSaveDraftBtn: 'Gmail 임시저장',
    gmailSendBtn: '확인 후 Gmail 발송',
    keepDesc: '정리된 노트를 클립보드에 복사하고 클라우드 백업에 저장한 뒤 Google Keep을 바로 열 수 있습니다.',
    keepConfirmBtn: '노트 복사·백업 저장 후 Keep 열기',
    keepOpenBtn: 'Google Keep 열기',
    docsDesc: '내 Google 드라이브에 새 Google 문서를 생성합니다.',
    docsConfirmLabel: '이 내용으로 새 Google 문서를 생성합니다',
    docsSaveBtn: 'Google 문서 생성',
    docsOpenBtn: '생성된 문서 열기',
    tasksDesc: '후속 조사 항목을 Google Tasks에 추가합니다.',
    tasksTitleLabel: '할 일 제목',
    tasksConfirmLabel: 'Google Tasks 목록에 추가합니다',
    tasksSaveBtn: 'Google Tasks 등록',
    successTitle: '저장이 완료되었습니다',
    closeBtn: '닫기',
    previewLabel: '내용 미리보기',
  },
  es: {
    title: 'Guardar en Google Workspace',
    subtitle: 'Exporta a Gmail, Google Keep, Google Docs o Google Tasks',
    signInPromptTitle: 'Inicia sesión con Google para guardar',
    signInPromptDesc: 'Conecta tu cuenta para guardar en Gmail, Keep, Docs y sincronizar entre dispositivos.',
    signInBtn: 'Iniciar sesión con Google',
    reauthNeeded: 'Se requiere autorización de Workspace para esta sesión.',
    reauthBtn: 'Autorizar Google Workspace',
    tabs: { gmail: 'Gmail', keep: 'Google Keep', docs: 'Google Docs', tasks: 'Google Tasks' },
    gmailModeDraft: 'Guardar borrador',
    gmailModeSend: 'Enviar correo',
    gmailToLabel: 'Destinatario',
    gmailSubjectLabel: 'Asunto',
    gmailConfirmLabel: 'Confirmo enviar/guardar este correo',
    gmailDraftConfirmLabel: 'Crear borrador en mi Gmail',
    gmailSaveDraftBtn: 'Guardar en Gmail',
    gmailSendBtn: 'Confirmar y enviar',
    keepDesc: 'Copia la nota al portapapeles, guarda respaldo en la nube y abre Google Keep.',
    keepConfirmBtn: 'Copiar, respaldar y abrir Keep',
    keepOpenBtn: 'Abrir Google Keep',
    docsDesc: 'Crea un documento de Google Docs en tu Google Drive.',
    docsConfirmLabel: 'Crear nuevo documento en Google Drive',
    docsSaveBtn: 'Crear Google Doc',
    docsOpenBtn: 'Abrir documento',
    tasksDesc: 'Añade una tarea de seguimiento en Google Tasks.',
    tasksTitleLabel: 'Título de tarea',
    tasksConfirmLabel: 'Añadir a Google Tasks',
    tasksSaveBtn: 'Añadir a Tasks',
    successTitle: 'Guardado',
    closeBtn: 'Cerrar',
    previewLabel: 'Vista previa',
  },
  fr: {
    title: 'Enregistrer dans Google Workspace',
    subtitle: 'Exportez vers Gmail, Google Keep, Google Docs ou Google Tasks',
    signInPromptTitle: 'Connectez-vous avec Google pour continuer',
    signInPromptDesc: 'Synchronisez vos recherches et enregistrez dans Gmail, Keep et Google Docs.',
    signInBtn: 'Se connecter avec Google',
    reauthNeeded: 'Autorisation Google Workspace requise pour cette session.',
    reauthBtn: 'Autoriser Google Workspace',
    tabs: { gmail: 'Gmail', keep: 'Google Keep', docs: 'Google Docs', tasks: 'Google Tasks' },
    gmailModeDraft: 'Brouillon',
    gmailModeSend: 'Envoyer',
    gmailToLabel: 'Destinataire',
    gmailSubjectLabel: 'Objet',
    gmailConfirmLabel: 'Je confirme l’envoi/enregistrement de cet e-mail',
    gmailDraftConfirmLabel: 'Créer un brouillon dans Gmail',
    gmailSaveDraftBtn: 'Enregistrer dans Gmail',
    gmailSendBtn: 'Confirmer et envoyer',
    keepDesc: 'Copie la note, enregistre une sauvegarde cloud et ouvre Google Keep.',
    keepConfirmBtn: 'Copier, sauvegarder et ouvrir Keep',
    keepOpenBtn: 'Ouvrir Google Keep',
    docsDesc: 'Crée un document Google Docs dans votre Google Drive.',
    docsConfirmLabel: 'Créer ce document dans Google Drive',
    docsSaveBtn: 'Créer un Google Doc',
    docsOpenBtn: 'Ouvrir le document',
    tasksDesc: 'Ajoutez une tâche de suivi dans Google Tasks.',
    tasksTitleLabel: 'Titre de la tâche',
    tasksConfirmLabel: 'Ajouter à Google Tasks',
    tasksSaveBtn: 'Ajouter à Tasks',
    successTitle: 'Enregistré',
    closeBtn: 'Fermer',
    previewLabel: 'Aperçu',
  },
  de: {
    title: 'In Google Workspace speichern',
    subtitle: 'In Gmail, Google Keep, Google Docs oder Google Tasks sichern',
    signInPromptTitle: 'Mit Google anmelden, um zu speichern',
    signInPromptDesc: 'Synchronisieren Sie Geräte und speichern Sie Ergebnisse in Gmail, Keep und Docs.',
    signInBtn: 'Mit Google anmelden',
    reauthNeeded: 'Google Workspace-Berechtigung für diese Sitzung erforderlich.',
    reauthBtn: 'Google Workspace autorisieren',
    tabs: { gmail: 'Gmail', keep: 'Google Keep', docs: 'Google Docs', tasks: 'Google Tasks' },
    gmailModeDraft: 'Entwurf',
    gmailModeSend: 'Senden',
    gmailToLabel: 'Empfänger',
    gmailSubjectLabel: 'Betreff',
    gmailConfirmLabel: 'Ich bestätige das Senden/Speichern dieser E-Mail',
    gmailDraftConfirmLabel: 'Als Entwurf in Gmail speichern',
    gmailSaveDraftBtn: 'In Gmail speichern',
    gmailSendBtn: 'Bestätigen & senden',
    keepDesc: 'Kopiert die Notiz, speichert ein Cloud-Backup und öffnet Google Keep.',
    keepConfirmBtn: 'Kopieren, sichern & Keep öffnen',
    keepOpenBtn: 'Google Keep öffnen',
    docsDesc: 'Erstellt ein Google-Dokument in Ihrem Google Drive.',
    docsConfirmLabel: 'Neues Dokument in Google Drive erstellen',
    docsSaveBtn: 'Google Doc erstellen',
    docsOpenBtn: 'Dokument öffnen',
    tasksDesc: 'Aufgabe zur Weiterverfolgung in Google Tasks hinzufügen.',
    tasksTitleLabel: 'Aufgabentitel',
    tasksConfirmLabel: 'Zu Google Tasks hinzufügen',
    tasksSaveBtn: 'Zu Tasks hinzufügen',
    successTitle: 'Gespeichert',
    closeBtn: 'Schließen',
    previewLabel: 'Vorschau',
  },
};

export const GoogleWorkspaceSaveModal: React.FC<GoogleWorkspaceSaveModalProps> = ({
  isOpen,
  source,
  initialTab = 'gmail',
  user,
  accessToken,
  targetLanguage,
  onClose,
  onSignIn,
  onReauthorizeScopes,
  onSaveCloudNote,
}) => {
  const txt = MODAL_TEXT[targetLanguage] || MODAL_TEXT.ja;
  const modeCfg = APP_MODE_CONFIG.research;

  const bundle = useMemo(() => {
    if (!source) {
      return { title: '', keepText: '', fullText: '', query: '' };
    }
    if (source.kind === 'report') {
      const b = formatResearchTextBundle(source.report);
      return { ...b, query: source.report.query };
    }
    const b = formatCanvasTextBundle(source.items);
    return { ...b, query: source.items[0]?.tags?.[0] || 'Action Canvas' };
  }, [source]);

  const [activeTab, setActiveTab] = useState<'gmail' | 'keep' | 'docs' | 'tasks'>('gmail');
  const [gmailMode, setGmailMode] = useState<'draft' | 'send'>('draft');
  const [gmailTo, setGmailTo] = useState('');
  const [gmailSubject, setGmailSubject] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultInfo, setResultInfo] = useState<{
    message: string;
    externalUrl?: string;
    externalLabel?: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(
      initialTab === 'keep' || initialTab === 'docs' || initialTab === 'tasks' ? initialTab : 'gmail'
    );
    setGmailTo(user?.email || '');
    setGmailSubject(bundle.title ? `[Axovara] ${bundle.title}` : 'Axovara Research Summary');
    setTaskTitle(bundle.query ? `追加確認: ${bundle.query}` : 'Axovara 調査の確認');
    setIsConfirmed(false);
    setErrorMsg(null);
    setResultInfo(null);
  }, [isOpen, initialTab, user?.email, bundle.title, bundle.query]);

  if (!isOpen || !source) return null;

  const handleGoogleLoginClick = async () => {
    setIsSigningIn(true);
    setErrorMsg(null);
    try {
      await onSignIn();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google ログインがキャンセルされたか失敗しました。');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleReauthClick = async () => {
    setIsSigningIn(true);
    setErrorMsg(null);
    try {
      await onReauthorizeScopes();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google 連携の再承認に失敗しました。');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleExecuteGmail = async () => {
    if (!isConfirmed || isSubmitting) return;
    if (!accessToken) {
      setErrorMsg(txt.reauthNeeded);
      return;
    }
    setIsSubmitting(true);
    setErrorMsg(null);
    setResultInfo(null);
    try {
      const res = await createGmailDraftOrSend({
        accessToken,
        mode: gmailMode,
        to: gmailTo.trim() || user?.email || '',
        subject: gmailSubject,
        bodyText: bundle.fullText,
      });
      await onSaveCloudNote({
        title: gmailSubject,
        content: bundle.fullText,
        query: bundle.query,
        exportTarget: 'gmail',
        externalUrl: res.webUrl,
      });
      setResultInfo({
        message:
          gmailMode === 'draft'
            ? 'Gmail の下書きフォルダに保存しました。'
            : `${gmailTo.trim() || user?.email} 宛てにメールを送信しました。`,
        externalUrl: res.webUrl,
        externalLabel: 'Gmail を開く',
      });
    } catch (err: any) {
      if (err instanceof WorkspaceUnauthorizedError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err?.message || 'Gmail 保存に失敗しました。');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExecuteKeepSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg(null);
    setResultInfo(null);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(bundle.keepText);
      }
      await onSaveCloudNote({
        title: bundle.title,
        content: bundle.keepText,
        query: bundle.query,
        exportTarget: 'keep',
        externalUrl: 'https://keep.google.com/',
      });
      setResultInfo({
        message:
          'Keep用メモをクリップボードにコピーし、Googleアカウントのクラウドメモにも保存しました。下のリンクから Google Keep にそのまま貼り付けできます。',
        externalUrl: 'https://keep.google.com/',
        externalLabel: txt.keepOpenBtn,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'メモの保存に失敗しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExecuteGoogleDocs = async () => {
    if (!isConfirmed || isSubmitting) return;
    if (!accessToken) {
      setErrorMsg(txt.reauthNeeded);
      return;
    }
    setIsSubmitting(true);
    setErrorMsg(null);
    setResultInfo(null);
    try {
      const docRes = await saveReportToGoogleDocs({
        accessToken,
        title: bundle.title,
        bodyText: bundle.fullText,
      });
      await onSaveCloudNote({
        title: bundle.title,
        content: bundle.fullText,
        query: bundle.query,
        exportTarget: 'docs',
        externalUrl: docRes.url,
      });
      setResultInfo({
        message: 'Google ドライブ上に新しい Google ドキュメントを作成しました。',
        externalUrl: docRes.url,
        externalLabel: txt.docsOpenBtn,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google ドキュメントの作成に失敗しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExecuteGoogleTasks = async () => {
    if (!isConfirmed || isSubmitting) return;
    if (!accessToken) {
      setErrorMsg(txt.reauthNeeded);
      return;
    }
    setIsSubmitting(true);
    setErrorMsg(null);
    setResultInfo(null);
    try {
      const taskRes = await createGoogleTask({
        accessToken,
        title: taskTitle.trim() || bundle.title,
        notes: bundle.keepText,
      });
      await onSaveCloudNote({
        title: taskRes.title,
        content: bundle.keepText,
        query: bundle.query,
        exportTarget: 'tasks',
        externalUrl: 'https://tasks.google.com/',
      });
      setResultInfo({
        message: `Google ToDo リストに「${taskRes.title}」を登録しました。`,
        externalUrl: 'https://tasks.google.com/',
        externalLabel: 'Google Tasks を開く',
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google Tasks への登録に失敗しました。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const needsTokenForActiveTab =
    Boolean(user) && !accessToken && (activeTab === 'gmail' || activeTab === 'docs' || activeTab === 'tasks');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={txt.title}
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#0d142b] border border-slate-200 dark:border-indigo-900/70 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className={`w-5 h-5 ${modeCfg.accentText}`} />
              <span>{txt.title}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{txt.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={txt.closeBtn}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!user ? (
            <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-center space-y-4">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {txt.signInPromptTitle}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                {txt.signInPromptDesc}
              </p>
              <button
                type="button"
                disabled={isSigningIn}
                onClick={handleGoogleLoginClick}
                className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 shadow-sm text-sm font-semibold cursor-pointer disabled:opacity-60 mx-auto"
              >
                {isSigningIn ? (
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 48 48" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                )}
                <span>{txt.signInBtn}</span>
              </button>
              {errorMsg && <p className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>}
            </div>
          ) : (
            <>
              {/* Target Switcher */}
              <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                {(
                  [
                    { id: 'gmail', label: txt.tabs.gmail, icon: <Mail className="w-3.5 h-3.5" /> },
                    { id: 'keep', label: txt.tabs.keep, icon: <StickyNote className="w-3.5 h-3.5" /> },
                    { id: 'docs', label: txt.tabs.docs, icon: <FileText className="w-3.5 h-3.5" /> },
                    { id: 'tasks', label: txt.tabs.tasks, icon: <ListTodo className="w-3.5 h-3.5" /> },
                  ] as const
                ).map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(t.id);
                        setIsConfirmed(false);
                        setErrorMsg(null);
                        setResultInfo(null);
                      }}
                      className={`flex-1 min-w-[110px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        active
                          ? `${modeCfg.accentBg} text-white shadow-sm`
                          : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-white/10'
                      }`}
                    >
                      {t.icon}
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {needsTokenForActiveTab && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-center justify-between gap-3 flex-wrap">
                  <p className="text-xs text-amber-800 dark:text-amber-200 flex-1 min-w-[200px]">
                    {txt.reauthNeeded}
                  </p>
                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={handleReauthClick}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    {isSigningIn ? '...' : txt.reauthBtn}
                  </button>
                </div>
              )}

              {/* Tab 1: Gmail */}
              {activeTab === 'gmail' && (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setGmailMode('draft');
                        setIsConfirmed(false);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                        gmailMode === 'draft'
                          ? `${modeCfg.softBadgeBg} ${modeCfg.accentBorder} ${modeCfg.accentText}`
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {txt.gmailModeDraft}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGmailMode('send');
                        setIsConfirmed(false);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                        gmailMode === 'send'
                          ? `${modeCfg.softBadgeBg} ${modeCfg.accentBorder} ${modeCfg.accentText}`
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {txt.gmailModeSend}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        {txt.gmailToLabel}
                      </label>
                      <input
                        type="email"
                        value={gmailTo}
                        onChange={(e) => setGmailTo(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        {txt.gmailSubjectLabel}
                      </label>
                      <input
                        type="text"
                        value={gmailSubject}
                        onChange={(e) => setGmailSubject(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <label className="flex items-start gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isConfirmed}
                      onChange={(e) => setIsConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-slate-400"
                    />
                    <span>
                      {gmailMode === 'send' ? txt.gmailConfirmLabel : txt.gmailDraftConfirmLabel}
                    </span>
                  </label>

                  <button
                    type="button"
                    disabled={!isConfirmed || isSubmitting || !accessToken}
                    onClick={handleExecuteGmail}
                    className={`w-full py-2.5 rounded-xl ${modeCfg.accentBg} ${modeCfg.accentBgHover} disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer`}
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : gmailMode === 'send' ? (
                      <Send className="w-4 h-4" />
                    ) : (
                      <Mail className="w-4 h-4" />
                    )}
                    <span>{gmailMode === 'send' ? txt.gmailSendBtn : txt.gmailSaveDraftBtn}</span>
                  </button>
                </div>
              )}

              {/* Tab 2: Google Keep + Cloud Note Backup */}
              {activeTab === 'keep' && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/70 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {txt.keepDesc}
                  </div>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleExecuteKeepSave}
                    className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ClipboardCheck className="w-4 h-4" />
                    )}
                    <span>{txt.keepConfirmBtn}</span>
                  </button>
                </div>
              )}

              {/* Tab 3: Google Docs */}
              {activeTab === 'docs' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {txt.docsDesc}
                  </p>
                  <label className="flex items-start gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isConfirmed}
                      onChange={(e) => setIsConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-slate-400"
                    />
                    <span>{txt.docsConfirmLabel}</span>
                  </label>
                  <button
                    type="button"
                    disabled={!isConfirmed || isSubmitting || !accessToken}
                    onClick={handleExecuteGoogleDocs}
                    className={`w-full py-2.5 rounded-xl ${modeCfg.accentBg} ${modeCfg.accentBgHover} disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer`}
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                    <span>{txt.docsSaveBtn}</span>
                  </button>
                </div>
              )}

              {/* Tab 4: Google Tasks */}
              {activeTab === 'tasks' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {txt.tasksDesc}
                  </p>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      {txt.tasksTitleLabel}
                    </label>
                    <input
                      type="text"
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <label className="flex items-start gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isConfirmed}
                      onChange={(e) => setIsConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-slate-400"
                    />
                    <span>{txt.tasksConfirmLabel}</span>
                  </label>
                  <button
                    type="button"
                    disabled={!isConfirmed || isSubmitting || !accessToken}
                    onClick={handleExecuteGoogleTasks}
                    className={`w-full py-2.5 rounded-xl ${modeCfg.accentBg} ${modeCfg.accentBgHover} disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer`}
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ListTodo className="w-4 h-4" />
                    )}
                    <span>{txt.tasksSaveBtn}</span>
                  </button>
                </div>
              )}

              {/* Result or Error */}
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
                  {errorMsg}
                </div>
              )}

              {resultInfo && (
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{txt.successTitle}</span>
                  </div>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed">
                    {resultInfo.message}
                  </p>
                  {resultInfo.externalUrl && (
                    <a
                      href={resultInfo.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      <span>{resultInfo.externalLabel || '開く'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              )}

              {/* Content Preview */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {txt.previewLabel}
                </div>
                <pre className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-40 overflow-y-auto font-sans leading-relaxed">
                  {activeTab === 'keep' || activeTab === 'tasks' ? bundle.keepText : bundle.fullText}
                </pre>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
