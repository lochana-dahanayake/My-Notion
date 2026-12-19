import React, { useState } from 'react';
import { Module, UploadedFile, ChatMessage, Task, ChatSession } from '../types';
import { ChevronLeft, FileText, Upload, FileUp, Sparkles, MessageSquare, Loader2, X, ChevronDown, CheckSquare, Plus, Paperclip, Image as ImageIcon, PanelLeftClose, PanelLeftOpen, ArrowRight, ChevronRight, Trash2, ArrowUp } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import Markdown from 'react-markdown';
import { apiFetch } from '../lib/api';
import { AI_MODELS, AIModelId, DEFAULT_AI_MODEL, readStoredAIModel, writeStoredAIModel } from '../lib/models';
import { TaskList } from './TaskList';
import { cn } from '../lib/utils';
import { useTheme } from '../context/ThemeContext';
import { isThemeId } from '../lib/themes/applyTheme';

// Import UI primitives
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { Input, Textarea } from './ui/Input';
import { Dropdown } from './ui/Dropdown';
import { Tabs } from './ui/Tabs';
import { Modal } from './ui/Modal';

interface ModuleDetailProps {
  module: Module;
  tasks: Task[];
  onToggleTask: (taskId: string) => void;
  onAddTask: (title: string, dueDate?: string) => void;
  onEditTask?: (taskId: string, updates: Partial<Task>) => void;
  onRemoveTask?: (taskId: string) => void;
  onBack: () => void;
  updateModule: (moduleId: string, updates: Partial<Module>) => void;
  refreshWorkspace: () => Promise<void>;
}

const LOCAL_MODEL_KEY = 'myNotion.moduleChat.model';
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

export function ModuleDetail({
  module,
  tasks,
  onToggleTask,
  onAddTask,
  onEditTask,
  onRemoveTask,
  onBack,
  updateModule,
  refreshWorkspace
}: ModuleDetailProps) {
  const [activeTab, setActiveTab] = useState<'files' | 'chat' | 'tasks'>('files');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [chatModel, setChatModel] = useState<AIModelId>(() => readStoredAIModel(LOCAL_MODEL_KEY, DEFAULT_AI_MODEL));
  const [fileSort, setFileSort] = useState<'newest' | 'oldest' | 'alpha'>('newest');
  const [chatAttachments, setChatAttachments] = useState<{ name: string; type: string; data: string }[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(true);
  const [isMobileSessionsOpen, setIsMobileSessionsOpen] = useState(false);
  const { setTheme } = useTheme();

  // Get sessions, or migrate from chatHistory if none exist
  const sessions: ChatSession[] = module.chatSessions || [];

  React.useEffect(() => {
    if (!activeSessionId && sessions.length > 0) {
      setActiveSessionId(sessions[0].id);
    }
  }, [sessions, activeSessionId]);

  // Migration logic
  React.useEffect(() => {
    if (sessions.length === 0 && module.chatHistory && module.chatHistory.length > 0) {
       const migratedSession = {
         id: uuidv4(),
         title: 'Previous Chat',
         history: module.chatHistory,
         createdAt: new Date().toISOString(),
         updatedAt: new Date().toISOString()
       };
       updateModule(module.id, { 
         chatSessions: [migratedSession],
         chatHistory: [] 
       });
       setActiveSessionId(migratedSession.id);
    }
  }, [module.chatHistory, sessions.length]);

  const activeSession = sessions.find(s => s.id === activeSessionId);
  const currentChatHistory = activeSession ? activeSession.history : [];

  React.useEffect(() => {
    if (scrollRef.current && activeTab === 'chat') {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [currentChatHistory, activeTab]);

  React.useEffect(() => {
    if (activeTab !== 'chat') {
      setIsMobileSessionsOpen(false);
    }
  }, [activeTab]);

  React.useEffect(() => {
    writeStoredAIModel(LOCAL_MODEL_KEY, chatModel);
  }, [chatModel]);

  const handleNewChat = () => {
    const newSession = {
      id: uuidv4(),
      title: 'New Chat',
      history: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    updateModule(module.id, { 
      chatSessions: [newSession, ...sessions] 
    });
    setActiveSessionId(newSession.id);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset so picking the same file again still fires onChange.
    e.target.value = '';
    if (!file) return;

    setIsUploading(true);
    setUploadError(null);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await apiFetch(`/api/upload`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setUploadError(typeof data?.error === 'string' ? data.error : 'Upload failed.');
      } else if (data.id) {
        if (!data.extractedText) {
          setUploadError(`Uploaded "${data.name}", but no text could be read from it, so the study chat can't use it.`);
        }
        const newFile: UploadedFile = {
          id: data.id,
          name: data.name,
          size: data.size,
          geminiFileUri: data.geminiFileUri,
          extractedText: data.extractedText,
          uploadedAt: new Date().toISOString(),
        };
        updateModule(module.id, { files: [...module.files, newFile] });
      }
    } catch (error) {
      console.error(error);
      setUploadError('Upload failed. Check your connection and try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSendMessage = async () => {
    if ((!chatInput.trim() && chatAttachments.length === 0) || isChatLoading) return;

    let currentSessionId = activeSessionId;
    let currentSessions = [...sessions];
    
    // Create first session if none exists
    if (!currentSessionId) {
      currentSessionId = uuidv4();
      const newSession = {
        id: currentSessionId,
        title: 'New Chat',
        history: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      currentSessions = [newSession, ...currentSessions];
      setActiveSessionId(currentSessionId);
    }

    const userMessage: ChatMessage = {
      id: uuidv4(),
      role: 'user',
      text: chatInput,
      timestamp: new Date().toISOString(),
      attachments: chatAttachments.length > 0 ? [...chatAttachments] : undefined,
    };

    const sessionIndex = currentSessions.findIndex(s => s.id === currentSessionId);
    if (sessionIndex === -1) return;

    const updatedHistory = [...currentSessions[sessionIndex].history, userMessage];
    const isFirstMessage = updatedHistory.length === 1;

    // Optimistic update
    currentSessions[sessionIndex] = {
      ...currentSessions[sessionIndex],
      history: updatedHistory,
      updatedAt: new Date().toISOString()
    };
    updateModule(module.id, { chatSessions: currentSessions });

    const currentInput = chatInput;
    const currentAttachments = [...chatAttachments];
    setChatInput('');
    setChatAttachments([]);
    setIsChatLoading(true);

    try {
      const res = await apiFetch(`/api/chat/module`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: currentInput,
          moduleId: module.id,
          moduleName: module.title,
          history: updatedHistory.slice(0, -1),
          files: module.files,
          model: chatModel,
          attachments: currentAttachments,
          generateTitle: isFirstMessage
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data?.error === 'string' ? data.error : 'The study assistant could not answer. Try again.');
      }

      if (data.action === 'switch_theme' && typeof data.theme === 'string' && isThemeId(data.theme)) {
        setTheme(data.theme);
      }

      const modelMessage: ChatMessage = {
        id: uuidv4(),
        role: 'model',
        text: data.text || 'The study assistant returned an empty answer. Try asking again.',
        timestamp: new Date().toISOString(),
      };

      const finalSessions = [...currentSessions];
      const finalSessionIndex = finalSessions.findIndex(s => s.id === currentSessionId);
      if (finalSessionIndex !== -1) {
        finalSessions[finalSessionIndex] = {
          ...finalSessions[finalSessionIndex],
          history: [...finalSessions[finalSessionIndex].history, modelMessage],
          title: data.title || finalSessions[finalSessionIndex].title,
          updatedAt: new Date().toISOString()
        };
        
        const updates: Partial<Module> = { chatSessions: finalSessions };
        if (data.files) {
          updates.files = data.files;
        }
        updateModule(module.id, updates);
      }

      if (data.action) {
        await refreshWorkspace();
      }
    } catch (error) {
      console.error(error);
      // Show the failure in the conversation instead of leaving the question unanswered.
      const message =
        error instanceof TypeError
          ? 'Could not reach the server. Check your connection and try again.'
          : error instanceof Error
            ? error.message
            : 'Something went wrong. Try again.';
      const errorSessions = [...currentSessions];
      const errorIndex = errorSessions.findIndex((s) => s.id === currentSessionId);
      if (errorIndex !== -1) {
        errorSessions[errorIndex] = {
          ...errorSessions[errorIndex],
          history: [
            ...errorSessions[errorIndex].history,
            { id: uuidv4(), role: 'model', text: `⚠️ ${message}`, timestamp: new Date().toISOString() },
          ],
        };
        updateModule(module.id, { chatSessions: errorSessions });
      }
    } finally {
      setIsChatLoading(false);
    }
  };

  const modelOptions = AI_MODELS.map(model => ({
    id: model.id,
    label: model.label,
    badge: model.badge
  }));

  const fileSortOptions = [
    { id: 'newest', label: 'Newest first' },
    { id: 'oldest', label: 'Oldest first' },
    { id: 'alpha', label: 'Alphabetical' }
  ];

  const detailTabs = [
    { id: 'files', label: 'Files', icon: <FileText className="h-4 w-4" /> },
    { id: 'chat', label: 'Study chat', icon: <MessageSquare className="h-4 w-4" /> },
    { id: 'tasks', label: 'Tasks', icon: <CheckSquare className="h-4 w-4" /> }
  ];

  return (
    <div className="flex min-h-0 flex-col text-[color:var(--text)]">
      
      {/* 1. Module Header */}
      <header className={`flex shrink-0 flex-col sm:flex-row sm:items-start sm:justify-between ${activeTab === 'chat' ? 'mb-1 gap-1.5' : 'mb-6 gap-2.5'}`}>
        <div>
          <button 
            onClick={onBack} 
            className={`inline-flex items-center gap-1.5 text-[color:var(--muted)] transition duration-150 ease-out hover:text-[color:var(--text)] ${activeTab === 'chat' ? 'mb-0.5 text-[10px]' : 'mb-2 text-xs'}`}
          >
            <ChevronLeft className="h-3 w-3" /> Back to overview
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className={`font-semibold tracking-tight ${activeTab === 'chat' ? 'text-xl' : 'text-[26px] sm:text-[28px] leading-tight tracking-[-0.025em]'}`}>{module.title}</h1>
            <span className={`rounded-full border border-[color:var(--border)] bg-[color:var(--surface-low)] px-2 py-0.5 font-mono text-[color:var(--muted)] ${activeTab === 'chat' ? 'text-[10px]' : 'text-xs'}`}>
              {module.code}
            </span>
          </div>
        </div>
      </header>

      {/* 2. Responsive Tabs and Model selects */}
      <div className={`flex flex-col gap-2 border-b border-[color:var(--border)] lg:flex-row lg:items-end lg:justify-between shrink-0 ${activeTab === 'chat' ? 'mb-0 pb-2' : 'mb-6 pb-3 gap-3'}`}>
        <div className="flex-1 min-w-0 pr-4">
          <Tabs
            tabs={detailTabs}
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as any)}
          />
        </div>

        {activeTab === 'chat' && (
          <div className="flex flex-wrap items-center gap-2 self-start shrink-0 lg:self-auto">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsMobileSessionsOpen(true)}
              className="lg:hidden"
            >
              Sessions
            </Button>
            <div className="w-full sm:w-40">
              <Dropdown
                options={modelOptions}
                selectedId={chatModel}
                onSelect={(id) => setChatModel(id as AIModelId)}
                placeholder="Choose model"
              />
            </div>
          </div>
        )}
      </div>

      {/* 3. Render Tabs details */}
      <div className="flex-1 min-h-0">
        {activeTab === 'files' && (
          <div className="pb-8 space-y-5">
            
            {/* Upload area */}
            <div className="rounded-2xl border border-dashed border-[color:color-mix(in_srgb,var(--text)_18%,transparent)] bg-[color:var(--surface-low)]/60 px-5 py-8 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-med)] text-[color:var(--muted)]">
                {isUploading ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Upload className="h-[18px] w-[18px]" />}
              </div>
              <h3 className="text-[15px] font-medium text-[color:var(--text)]">{isUploading ? 'Uploading…' : 'Upload course files'}</h3>
              <p className="mx-auto mt-1 max-w-md text-[13px] text-[color:var(--muted)]">
                The study chat reads these to answer your questions. PDF, DOCX, TXT or MD, up to 25 MB.
              </p>
              <label className={cn('btn-primary mt-4 h-9 cursor-pointer px-4 text-[13px]', isUploading && 'pointer-events-none opacity-60')}>
                Select files
                <input type="file" className="hidden" onChange={handleFileUpload} accept=".pdf,.docx,.txt,.md" disabled={isUploading} />
              </label>
              {uploadError && (
                <p role="alert" className="mx-auto mt-3 max-w-md rounded-[10px] border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[13px] text-[color:var(--danger-text)]">
                  {uploadError}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <h3 className="min-w-0 text-[15px] font-semibold text-[color:var(--text)]">Files <span className="font-normal text-[color:var(--muted)] tabular-nums">{module.files.length}</span></h3>
              <div className="w-full sm:w-36">
                <Dropdown
                  options={fileSortOptions}
                  selectedId={fileSort}
                  onSelect={(id) => setFileSort(id as any)}
                  placeholder="Sort files"
                />
              </div>
            </div>

            {/* Files list */}
            <div className={cn('overflow-hidden rounded-2xl', module.files.length > 0 && 'divide-y divide-[color:var(--border)] border border-[color:var(--border)] bg-[color:var(--surface-low)]')}>
              {[...module.files]
                .sort((a, b) => {
                  if (fileSort === 'alpha') return a.name.localeCompare(b.name);
                  if (fileSort === 'oldest') return new Date(a.uploadedAt).getTime() - new Date(b.uploadedAt).getTime();
                  return new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime();
                })
                .map((file) => (
                  <div key={file.id} className="group flex items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_3%,transparent)]">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[color:var(--border)] bg-[color:var(--surface-med)] text-[color:var(--muted)]">
                      <FileUp className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[color:var(--text)]" title={file.name}>{file.name}</p>
                      <p className="text-xs tabular-nums text-[color:var(--muted)]">
                        {(file.size / 1024 / 1024).toFixed(2)} MB · {new Date(file.uploadedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        if (confirm(`Remove "${file.name}" from this module? The study chat will no longer use it.`)) {
                          updateModule(module.id, { files: module.files.filter((currentFile) => currentFile.id !== file.id) });
                        }
                      }}
                      className="icon-btn h-8 w-8 shrink-0 rounded-md text-[color:var(--muted)] hover:bg-rose-500/10 hover:text-[color:var(--danger-text)] focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
                      aria-label={`Remove ${file.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              {module.files.length === 0 && (
                <div className="py-10 text-center text-[13px] text-[color:var(--muted)]">
                  No files uploaded yet.
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'chat' && (
          <div className="flex min-h-[min(80vh,680px)] max-h-[80vh] flex-col gap-4 lg:flex-row">
            
            {/* Desktop Sessions list sidebar (Collapsible) */}
            <div className={cn(
              "hidden lg:flex flex-col rounded-2xl bg-[color:var(--surface-low)] border border-[color:var(--border)] overflow-hidden transition-[width] duration-200 ease-out shrink-0 min-w-0",
              isSidebarCollapsed ? "w-20" : "w-60"
            )}>
              <div className="flex items-center justify-between gap-2 border-b border-[color:var(--border)] p-2">
                {!isSidebarCollapsed && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleNewChat}
                    className="flex-1"
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                  >
                    New chat
                  </Button>
                )}
                <button 
                  onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                  aria-label={isSidebarCollapsed ? 'Expand study sessions' : 'Collapse study sessions'}
                  className={cn(
                    "icon-btn h-8 w-8 shrink-0 rounded-md text-[color:var(--muted)] hover:bg-[color:var(--surface-med)] hover:text-[color:var(--text)]",
                    isSidebarCollapsed && "mx-auto"
                  )}
                  title={isSidebarCollapsed ? "Expand study sessions" : "Collapse study sessions"}
                >
                  {isSidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
                {sessions.map((s) => (
                  <div key={s.id} className="group relative">
                  <button
                    onClick={() => setActiveSessionId(s.id)}
                    title={isSidebarCollapsed ? s.title : undefined}
                    className={cn(
                      "flex w-full flex-col justify-center rounded-lg py-2 text-left text-[13px] transition-colors duration-150",
                      activeSessionId === s.id 
                        ? "bg-[color:color-mix(in_srgb,var(--accent)_14%,transparent)] font-medium text-[color:var(--text)]" 
                        : "text-[color:var(--muted)] hover:bg-[color:color-mix(in_srgb,var(--text)_5%,transparent)] hover:text-[color:var(--text)]",
                      isSidebarCollapsed ? "px-0 items-center" : "px-3"
                    )}
                  >
                    {isSidebarCollapsed ? (
                      <MessageSquare className="h-4.5 w-4.5" />
                    ) : (
                      <>
                        <div className="truncate pr-5">{s.title}</div>
                        <div className="mt-0.5 text-[11px] font-normal tabular-nums text-[color:var(--muted)]">
                          {new Date(s.updatedAt).toLocaleDateString()}
                        </div>
                      </>
                    )}
                  </button>
                  {!isSidebarCollapsed && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!confirm(`Delete the chat "${s.title}"?`)) return;
                        updateModule(module.id, { chatSessions: sessions.filter(sess => sess.id !== s.id) });
                        if (activeSessionId === s.id) setActiveSessionId(null);
                      }}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[color:var(--muted)] opacity-0 transition-opacity duration-150 hover:bg-rose-500/10 hover:text-[color:var(--danger-text)] focus-visible:opacity-100 group-hover:opacity-100"
                      aria-label={`Delete chat ${s.title}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                  </div>
                ))}
                {sessions.length === 0 && (
                  <div className="px-2 py-8 text-center text-xs text-[color:var(--muted)]">
                    {isSidebarCollapsed ? <Plus className="h-4 w-4 mx-auto" /> : "No chats yet"}
                  </div>
                )}
              </div>
            </div>

              {/* Chat dialog panel container */}
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-low)]">
              
              {/* Mobile Sessions strip */}
              <div className="flex shrink-0 items-center justify-between border-b border-[color:var(--border)] py-2 pl-4 pr-2 lg:hidden">
                <span className="truncate text-sm font-medium text-[color:var(--text)]">
                  {activeSession?.title || 'Study chat'}
                </span>
                <button 
                  onClick={handleNewChat}
                  className="icon-btn h-9 w-9 text-[color:var(--muted)] hover:bg-[color:var(--surface-med)] hover:text-[color:var(--text)]"
                  aria-label="New study chat session"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {/* Message scroll list */}
              <div className="flex-1 space-y-5 overflow-y-auto overflow-x-hidden px-4 py-5 text-sm leading-relaxed scroll-smooth sm:px-6" ref={scrollRef}>
                {currentChatHistory.length === 0 && (
                  <div className="mx-auto flex max-w-md flex-col items-center pt-8 text-center">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-med)] text-[color:var(--accent)]">
                      <Sparkles className="h-[18px] w-[18px]" />
                    </span>
                    <p className="mt-3 text-[15px] font-medium text-[color:var(--text)]">Study {module.code} with AI</p>
                    <p className="mt-1 text-[13px] text-[color:var(--muted)]">
                      Ask for summaries, flashcards, syllabus breakdowns or practice questions, grounded in this module's files.
                    </p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {[
                        { label: 'Explain the first topic', prompt: 'Explain the first topic from the uploaded lectures.' },
                        { label: 'Quiz me', prompt: 'Give me a quiz question about the lecture content.' },
                      ].map((chip) => (
                        <button
                          key={chip.label}
                          onClick={() => setChatInput(chip.prompt)}
                          className="pressable rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-med)] px-3 py-1.5 text-xs text-[color:var(--muted)] transition-colors hover:text-[color:var(--text)]"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {currentChatHistory.map((message) => (
                  <div key={message.id} className={cn('flex min-w-0 gap-3', message.role === 'user' && 'justify-end')}>
                    {message.role !== 'user' && (
                      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-med)] text-[color:var(--accent)]">
                        <Sparkles className="h-3.5 w-3.5" />
                      </div>
                    )}
                    <div className={cn(
                      'min-w-0 overflow-hidden text-[color:var(--text)]',
                      message.role === 'user' 
                        ? 'max-w-[80%] rounded-2xl rounded-br-md bg-[color:color-mix(in_srgb,var(--accent)_18%,var(--surface-med))] px-3.5 py-2' 
                        : 'max-w-[calc(100%-2.5rem)] pt-0.5'
                    )}>
                      {message.attachments && message.attachments.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-2">
                          {message.attachments.map((att, i) => (
                            <div key={i} className="flex items-center gap-1.5 rounded-md border border-[color:var(--border)] bg-[color:var(--surface-low)] px-2 py-1 text-[11px] font-medium">
                              {att.type.startsWith('image/') ? <ImageIcon className="h-3 w-3" /> : <Paperclip className="h-3 w-3" />}
                              <span className="max-w-[100px] truncate">{att.name}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="prose prose-sm max-w-none break-words dark:prose-invert text-sm [&_p]:break-words [&_li]:break-words [&_pre]:max-w-full [&_pre]:whitespace-pre-wrap [&_pre]:break-words [&_code]:break-words">
                        <Markdown>{message.text}</Markdown>
                      </div>
                    </div>
                  </div>
                ))}

                {isChatLoading && (
                  <div className="flex gap-3">
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-med)] text-[color:var(--accent)]">
                      <Sparkles className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex items-center pt-0.5 text-sm text-[color:var(--muted)]" role="status">
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Thinking…
                    </div>
                  </div>
                )}
              </div>

              {/* Chat Input panel */}
              <div className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1 sm:px-4">
                {attachmentError && (
                  <p role="alert" className="mb-2 rounded-[10px] border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[13px] text-[color:var(--danger-text)]">
                    {attachmentError}
                  </p>
                )}
                {chatAttachments.length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-2 px-1">
                    {chatAttachments.map((att, i) => (
                      <div key={i} className="group relative flex items-center gap-2 rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-med)] px-2.5 py-1.5 text-xs">
                        {att.type.startsWith('image/') ? <ImageIcon className="h-3.5 w-3.5 text-[color:var(--accent)]" /> : <Paperclip className="h-3.5 w-3.5 text-[color:var(--accent)]" />}
                        <span className="max-w-[120px] truncate font-medium text-xs">{att.name}</span>
                        <button 
                          type="button"
                          aria-label={`Remove ${att.name}`}
                          onClick={() => setChatAttachments(prev => prev.filter((_, index) => index !== i))}
                          className="ml-1 rounded-full p-0.5 text-[color:var(--muted)] transition duration-150 ease-out hover:bg-[color:var(--surface-med)] hover:text-[color:var(--text)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                
                <form onSubmit={(e) => { e.preventDefault(); handleSendMessage(); }} className="flex items-center gap-1.5 rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-med)] p-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.15)] transition-[border-color,box-shadow] duration-150 focus-within:border-[color:var(--accent)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_16%,transparent)]">
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={(e) => {
                      const files = e.target.files;
                      if (!files) return;
                      setAttachmentError(null);
                      Array.from(files).forEach(file => {
                        if (file.size > MAX_ATTACHMENT_BYTES) {
                          setAttachmentError(`"${file.name}" is larger than 8 MB. Upload big documents in the Files tab instead.`);
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = (prev) => {
                          const base64 = prev.target?.result as string;
                          setChatAttachments(current => [...current, {
                            name: file.name,
                            type: file.type,
                            data: base64
                          }]);
                        };
                        reader.readAsDataURL(file);
                      });
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="hidden"
                    multiple
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="icon-btn h-9 w-9 shrink-0 rounded-lg text-[color:var(--muted)] hover:bg-[color:var(--surface-high)] hover:text-[color:var(--text)]"
                    title="Attach images or slides"
                    aria-label="Attach images or slides"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>
                  
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <input
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage();
                        }
                      }}
                      placeholder={`Ask about ${module.code}…`}
                      aria-label="Message"
                      className="h-9 min-w-0 flex-1 bg-transparent px-1 text-sm text-[color:var(--text)] outline-none placeholder:text-[color:var(--muted)] focus-visible:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Send message"
                      disabled={isChatLoading || (!chatInput.trim() && chatAttachments.length === 0)}
                      className="btn-primary h-9 w-9 shrink-0 px-0 disabled:pointer-events-none disabled:opacity-40"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                  </div>
                </form>
              </div>

            </div>
          </div>
        )}

        {activeTab === 'tasks' && (
          <div className="pb-8 pt-2">
            <Card className="card-pad bg-[color:var(--surface-low)]">
              <TaskList 
                tasks={tasks}
                onToggleTask={onToggleTask}
                onAddTask={onAddTask}
                onEditTask={onEditTask}
                onRemoveTask={onRemoveTask}
                title="Module tasks"
              />
            </Card>
          </div>
        )}
      </div>

      {/* 4. Mobile Session overlay list primitive modal */}
      <Modal
        isOpen={isMobileSessionsOpen}
        onClose={() => setIsMobileSessionsOpen(false)}
        title={module.title}
        subtitle="Sessions"
        maxWidthClassName="max-w-sm"
      >
        <div className="space-y-3">
          <Button
            variant="primary"
            onClick={() => {
              handleNewChat();
              setIsMobileSessionsOpen(false);
            }}
            className="w-full"
            leftIcon={<Plus className="h-4 w-4" />}
          >
            New chat
          </Button>
          <div className="max-h-[50vh] overflow-y-auto space-y-1 -mr-1 pr-1">
            {sessions.map((session) => (
              <button
                key={session.id}
                onClick={() => {
                  setActiveSessionId(session.id);
                  setIsMobileSessionsOpen(false);
                }}
                className={cn(
                  'flex w-full items-start justify-between gap-3 rounded-[10px] px-3 py-2.5 text-left text-[13px] transition-colors duration-150',
                  activeSessionId === session.id 
                    ? 'bg-[color:color-mix(in_srgb,var(--accent)_14%,transparent)]' 
                    : 'hover:bg-[color:color-mix(in_srgb,var(--text)_5%,transparent)]'
                )}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-[color:var(--text)]">{session.title}</div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-[color:var(--muted)]">{new Date(session.updatedAt).toLocaleDateString()}</div>
                </div>
              </button>
            ))}
            {sessions.length === 0 && (
              <div className="py-8 text-center text-[13px] text-[color:var(--muted)]">
                No chats yet.
              </div>
            )}
          </div>
        </div>
      </Modal>

    </div>
  );
}
