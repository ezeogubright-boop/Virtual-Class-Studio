// components/studio/RightClassroomPanel.tsx
'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  CornerUpLeft,
  Download,
  FileText,
  FolderOpen,
  HelpCircle,
  MessageSquare,
  Mic,
  MicOff,
  PanelRightOpen,
  Presentation,
  Send,
  SmilePlus,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { TeachingBoardTab } from './TeachingBoardTab';
import { QuestionsTab } from './QuestionsTab';
import type {
  BoardState,
  QuestionPermissionState,
  StudioChatMessage,
  StudioParticipant,
  StudioQuestion,
  StudioQuestionReply,
  StudioResource,
} from './types';

export type RightPanelTab = 'participants' | 'board' | 'questions' | 'resources' | 'chat';

const CHAT_EMOJI_PALETTE = ['👍', '❤️', '🔥', '🎉', '👏', '🤔', '✅', '😂'];

interface RightClassroomPanelProps {
  classroomId: number;
  currentUserId: number;
  isInstructor: boolean;
  activeTab: RightPanelTab;
  onChangeTab: (tab: RightPanelTab) => void;
  activeFilePath: string;
  participants: StudioParticipant[];
  onlineUserIds: number[];
  resources: StudioResource[];
  boardState: BoardState;
  questionPermission: QuestionPermissionState;
  questions: StudioQuestion[];
  chatMessages: StudioChatMessage[];
  onToggleMicPermission: (userId: number, allowed: boolean) => Promise<void>;
  onToggleCodeEditPermission: (userId: number, allowed: boolean) => Promise<void>;
  onMembershipAction: (userId: number, status: 'approved' | 'removed') => Promise<void>;
  onUploadResource: (file: File) => Promise<void>;
  onDeleteResource: (resourceId: number) => Promise<void>;
  onUpdateBoardState: (patch: Partial<BoardState>) => void;
  onQuestionCreated: (q: StudioQuestion) => void;
  onQuestionUpdated: (q: StudioQuestion) => void;
  onQuestionReplyAdded: (questionId: number, reply: StudioQuestionReply) => void;
  onPermissionUpdated: (p: QuestionPermissionState) => void;
  onSendChat: (
    message: string,
    options?: {
      isAnnouncement?: boolean;
      messageType?: 'message' | 'question' | 'announcement';
      replyToId?: number | null;
    }
  ) => void;
  onToggleChatReaction: (chatMessageId: number, emoji: string) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function RightClassroomPanel({
  classroomId,
  currentUserId,
  isInstructor,
  activeTab,
  onChangeTab,
  activeFilePath,
  participants,
  onlineUserIds,
  resources,
  boardState,
  questionPermission,
  questions,
  chatMessages,
  onToggleMicPermission,
  onToggleCodeEditPermission,
  onMembershipAction,
  onUploadResource,
  onDeleteResource,
  onUpdateBoardState,
  onQuestionCreated,
  onQuestionUpdated,
  onQuestionReplyAdded,
  onPermissionUpdated,
  onSendChat,
  onToggleChatReaction,
  onToast,
}: RightClassroomPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [panelWidth, setPanelWidth] = useState(375);
  const [resourceFilter, setResourceFilter] = useState<string>('all');
  const [chatInput, setChatInput] = useState('');
  const [isAnnouncement, setIsAnnouncement] = useState(false);
  const [markAsQuestion, setMarkAsQuestion] = useState(false);
  const [replyingTo, setReplyingTo] = useState<StudioChatMessage | null>(null);
  const [emojiPickerMsgId, setEmojiPickerMsgId] = useState<number | null>(null);

  const resUploadRef = useRef<HTMLInputElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeTab === 'chat' && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages.length, activeTab]);

  if (collapsed) {
    return (
      <div className="hidden lg:flex w-11 shrink-0 bg-[#101116] flex-col items-center py-3 gap-3">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="p-2 rounded-xl text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/5"
          title="Expand classroom panel"
        >
          <PanelRightOpen className="w-4 h-4" />
        </button>
      </div>
    );
  }

  const startResize = (e: React.MouseEvent) => {
    const startX = e.clientX;
    const startW = panelWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(560, Math.max(290, startW - (ev.clientX - startX)));
      setPanelWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const tabs: Array<{
    key: RightPanelTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { key: 'participants', label: 'People', icon: Users },
    { key: 'board', label: 'Board', icon: Presentation },
    {
      key: 'questions',
      label: 'Questions',
      icon: HelpCircle,
      badge: questions.filter((q) => q.status === 'pending').length || undefined,
    },
    { key: 'resources', label: 'Resources', icon: FolderOpen },
    { key: 'chat', label: 'Chat', icon: MessageSquare },
  ];

  const filteredResources = resources.filter(
    (r) => resourceFilter === 'all' || r.resourceType === resourceFilter
  );

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;

    const inferredType: 'message' | 'question' | 'announcement' = isAnnouncement
      ? 'announcement'
      : markAsQuestion || (!isInstructor && !replyingTo && trimmed.endsWith('?'))
      ? 'question'
      : 'message';

    onSendChat(trimmed, {
      isAnnouncement: isInstructor && isAnnouncement,
      messageType: inferredType,
      replyToId: replyingTo?.id ?? null,
    });
    setChatInput('');
    setMarkAsQuestion(false);
    setReplyingTo(null);
  };

  return (
    <div
      style={{ '--panel-w': `${panelWidth}px` } as React.CSSProperties}
      className="relative w-full lg:w-[var(--panel-w)] flex-1 lg:flex-none shrink-0 bg-[#101116] flex flex-col min-h-0"
    >
      {/* Drag Resize Handle */}
      <div
        onMouseDown={startResize}
        className="hidden lg:block absolute inset-y-0 left-0 w-1 cursor-col-resize hover:bg-[#8B7CFF]/60 transition-colors"
      />

      {/* Panel Tabs */}
      <div className="px-2.5 py-2 bg-[#12131A] flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 overflow-x-auto min-w-0">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChangeTab(tab.key)}
                className={`inline-flex items-center gap-1.5 min-h-[40px] lg:min-h-[32px] px-3 lg:px-2.5 py-1.5 rounded-xl text-xs lg:text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#22232D] text-[#F5F5F7]'
                    : 'text-[#71727F] hover:text-[#A0A1AD]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#8B7CFF]' : ''}`} />
                <span>{tab.label}</span>
                {tab.badge && tab.badge > 0 && (
                  <span className="px-1.5 py-0.2 rounded-md bg-[#8B7CFF]/20 text-[#8B7CFF] text-[10px] font-mono tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          className="hidden lg:inline-flex p-1.5 rounded-lg text-[#71727F] hover:text-[#F5F5F7]"
          title="Collapse panel"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5">
        {activeTab === 'participants' && (
          <div className="space-y-2.5">
            <p className="text-xs text-[#71727F]">
              {isInstructor ? (
                <>
                  {participants.filter((p) => p.membershipStatus === 'approved').length} admitted ·{' '}
                  {onlineUserIds.length} connected live
                </>
              ) : (
                <>
                  Private studio session ·{' '}
                  {participants.some(
                    (p) =>
                      p.userId === currentUserId &&
                      (onlineUserIds.includes(p.userId) || p.isOnline)
                  )
                    ? 'Connected'
                    : 'Active'}
                </>
              )}
            </p>
            {participants.map((p) => {
              const live = onlineUserIds.includes(p.userId) || p.isOnline;
              return (
                <div
                  key={p.id}
                  className="rounded-2xl bg-[#14151B] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#F5F5F7] truncate">{p.name}</p>
                      <p className="text-[11px] text-[#71727F] truncate">
                        {live ? 'Connected' : 'Offline'} · {p.membershipStatus}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-medium shrink-0 px-2 py-0.5 rounded-md ${
                        live ? 'bg-[#35C98A]/12 text-[#35C98A]' : 'bg-[#1B1C24] text-[#71727F]'
                      }`}
                    >
                      {live ? 'Online' : 'Offline'}
                    </span>
                  </div>

                  {isInstructor && (
                    <div className="pt-1 flex flex-wrap items-center gap-1.5">
                      {p.membershipStatus === 'pending' && (
                        <button
                          type="button"
                          onClick={() => onMembershipAction(p.userId, 'approved')}
                          className="inline-flex items-center gap-1 min-h-[36px] lg:min-h-[28px] px-2.5 py-1 rounded-xl bg-[#35C98A]/15 text-[#35C98A] text-[11px] font-medium"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Admit</span>
                        </button>
                      )}
                      {p.membershipStatus === 'approved' && (
                        <>
                          <button
                            type="button"
                            onClick={() => onToggleMicPermission(p.userId, !p.micAllowed)}
                            className={`inline-flex items-center gap-1 min-h-[36px] lg:min-h-[28px] px-2.5 py-1 rounded-xl text-[11px] font-medium ${
                              p.micAllowed
                                ? 'bg-[#35C98A]/15 text-[#35C98A]'
                                : 'bg-[#1B1C24] text-[#A0A1AD]'
                            }`}
                          >
                            {p.micAllowed ? (
                              <Mic className="w-3.5 h-3.5" />
                            ) : (
                              <MicOff className="w-3.5 h-3.5" />
                            )}
                            <span>{p.micAllowed ? 'Mic Allowed' : 'Allow Mic'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleCodeEditPermission(p.userId, !p.canEditCode)}
                            className={`min-h-[36px] lg:min-h-[28px] px-2.5 py-1 rounded-xl text-[11px] font-medium ${
                              p.canEditCode
                                ? 'bg-[#8B7CFF]/20 text-[#8B7CFF]'
                                : 'bg-[#1B1C24] text-[#A0A1AD]'
                            }`}
                          >
                            {p.canEditCode ? 'Co-Editor' : 'Read-Only'}
                          </button>
                        </>
                      )}
                      {p.membershipStatus !== 'removed' && (
                        <button
                          type="button"
                          onClick={() => onMembershipAction(p.userId, 'removed')}
                          className="ml-auto p-2 lg:p-1.5 rounded-xl bg-[#1B1C24] text-[#71727F] hover:text-[#F06C79]"
                          title="Remove participant"
                        >
                          <UserX className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {activeTab === 'board' && (
          <TeachingBoardTab
            classroomId={classroomId}
            isInstructor={isInstructor}
            resources={resources}
            boardState={boardState}
            onUploadResource={onUploadResource}
            onUpdateBoardState={onUpdateBoardState}
          />
        )}

        {activeTab === 'questions' && (
          <QuestionsTab
            classroomId={classroomId}
            currentUserId={currentUserId}
            isInstructor={isInstructor}
            activeFilePath={activeFilePath}
            permission={questionPermission}
            questions={questions}
            onQuestionCreated={onQuestionCreated}
            onQuestionUpdated={onQuestionUpdated}
            onQuestionReplyAdded={onQuestionReplyAdded}
            onPermissionUpdated={onPermissionUpdated}
            onToast={onToast}
          />
        )}

        {activeTab === 'resources' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 overflow-x-auto text-[11px]">
                {['all', 'pdf', 'image', 'video', 'gif'].map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setResourceFilter(f)}
                    className={`min-h-[34px] lg:min-h-[28px] px-2.5 py-1 rounded-xl uppercase ${
                      resourceFilter === f ? 'bg-[#22232D] text-[#F5F5F7]' : 'text-[#71727F]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              {isInstructor && (
                <>
                  <button
                    type="button"
                    onClick={() => resUploadRef.current?.click()}
                    className="inline-flex items-center gap-1.5 min-h-[36px] lg:min-h-[28px] px-3 py-1 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-[11px] font-semibold shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                  </button>
                  <input
                    ref={resUploadRef}
                    type="file"
                    accept=".pdf,image/*,video/mp4,video/webm"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (file) await onUploadResource(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </>
              )}
            </div>

            {filteredResources.length === 0 ? (
              <div className="rounded-2xl bg-[#14151B] p-6 text-center">
                <FolderOpen className="w-5 h-5 text-[#71727F] mx-auto mb-2" />
                <p className="text-xs text-[#71727F]">No resources uploaded yet.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredResources.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-2xl bg-[#14151B] p-3.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-[#1B1C24] text-[#8B7CFF] flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#F5F5F7] truncate">{r.title}</p>
                        <p className="text-[11px] text-[#71727F] uppercase">
                          {r.resourceType} · {(r.sizeBytes / 1024).toFixed(0)} KB
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {isInstructor && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateBoardState({ activeResourceId: r.id, currentPage: 1 });
                            onChangeTab('board');
                          }}
                          className="min-h-[34px] lg:min-h-[28px] px-2.5 py-1 rounded-xl bg-[#1B1C24] text-[11px] font-medium text-[#8B7CFF]"
                        >
                          Present
                        </button>
                      )}
                      {(r.allowDownload || isInstructor) && (
                        <a
                          href={`/api/v1/resources/${r.id}/file?download=1`}
                          className="p-2 lg:p-1.5 rounded-xl text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/5"
                          title="Download"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {isInstructor && (
                        <button
                          type="button"
                          onClick={() => onDeleteResource(r.id)}
                          className="p-2 lg:p-1.5 rounded-xl text-[#71727F] hover:text-[#F06C79] hover:bg-white/5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'chat' && (
          <div className="flex flex-col h-full">
            <div ref={chatScrollRef} className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {chatMessages.length === 0 ? (
                <div className="rounded-2xl bg-[#14151B] p-6 text-center">
                  <MessageSquare className="w-5 h-5 text-[#71727F] mx-auto mb-2" />
                  <p className="text-xs text-[#71727F]">
                    Start a live discussion, ask tagged questions, or react with emojis.
                  </p>
                </div>
              ) : (
                chatMessages.map((msg) => {
                  const senderIsInst = msg.userRole === 'instructor';
                  const isQuestionMsg = msg.messageType === 'question';
                  const msgReactions = msg.reactions || [];
                  const pickerOpen = emojiPickerMsgId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className={`rounded-2xl p-3 text-xs space-y-2 ${
                        msg.isAnnouncement
                          ? 'bg-[#8B7CFF]/15'
                          : isQuestionMsg
                          ? 'bg-[#F5B942]/10'
                          : 'bg-[#14151B]'
                      }`}
                    >
                      {/* Sender Name Tag & Timestamp */}
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium truncate max-w-[220px] ${
                            msg.isAnnouncement
                              ? 'bg-[#8B7CFF]/25 text-[#F5F5F7]'
                              : senderIsInst
                              ? 'bg-[#8B7CFF]/18 text-[#A497FF]'
                              : isQuestionMsg
                              ? 'bg-[#F5B942]/18 text-[#F5B942]'
                              : 'bg-[#35C98A]/14 text-[#35C98A]'
                          }`}
                        >
                          {msg.isAnnouncement
                            ? `Announcement · ${msg.userName}`
                            : senderIsInst
                            ? `Instructor · ${msg.userName}`
                            : isQuestionMsg
                            ? `Question · ${msg.userName}`
                            : `Student · ${msg.userName}`}
                        </span>
                        <span className="font-mono text-[10px] text-[#71727F] shrink-0">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      {/* Quoted Parent Message if Reply */}
                      {msg.replyTo && (
                        <div className="rounded-xl bg-[#0E0F13] px-2.5 py-1.5 text-[11px] space-y-0.5">
                          <p className="text-[#8B7CFF] font-medium truncate">
                            Replying to{' '}
                            {msg.replyTo.userRole === 'instructor' ? 'Instructor' : 'Student'} ·{' '}
                            {msg.replyTo.userName}
                          </p>
                          <p className="text-[#71727F] truncate">{msg.replyTo.message}</p>
                        </div>
                      )}

                      {/* Message Content */}
                      <p className="text-[#E6E7EE] leading-relaxed break-words">{msg.message}</p>

                      {/* Emoji Reactions + Reply / React Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {msgReactions.map((r) => {
                            const reactedByMe = r.userIds.includes(currentUserId);
                            return (
                              <button
                                key={r.emoji}
                                type="button"
                                onClick={() => onToggleChatReaction(msg.id, r.emoji)}
                                title={r.userNames.join(', ')}
                                className={`inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 rounded-lg text-[11px] transition-colors ${
                                  reactedByMe
                                    ? 'bg-[#8B7CFF]/25 text-[#F5F5F7]'
                                    : 'bg-[#1B1C24] text-[#A0A1AD] hover:bg-[#22232D]'
                                }`}
                              >
                                <span>{r.emoji}</span>
                                <span className="font-mono tabular-nums text-[10px]">
                                  {r.count}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-1 ml-auto">
                          <button
                            type="button"
                            onClick={() =>
                              setEmojiPickerMsgId(pickerOpen ? null : msg.id)
                            }
                            className={`inline-flex items-center gap-1 min-h-[30px] px-2 py-1 rounded-lg text-[11px] transition-colors ${
                              pickerOpen
                                ? 'bg-[#8B7CFF]/20 text-[#8B7CFF]'
                                : 'text-[#71727F] hover:text-[#F5F5F7] hover:bg-white/5'
                            }`}
                            title="React with emoji"
                          >
                            <SmilePlus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingTo(msg);
                              chatInputRef.current?.focus();
                            }}
                            className="inline-flex items-center gap-1 min-h-[30px] px-2 py-1 rounded-lg text-[11px] text-[#71727F] hover:text-[#8B7CFF] hover:bg-white/5 transition-colors"
                            title="Reply to message"
                          >
                            <CornerUpLeft className="w-3 h-3" />
                            <span>Reply</span>
                          </button>
                        </div>
                      </div>

                      {pickerOpen && (
                        <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-xl bg-[#0E0F13]">
                          {CHAT_EMOJI_PALETTE.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => {
                                onToggleChatReaction(msg.id, em);
                                setEmojiPickerMsgId(null);
                              }}
                              className="w-8 h-8 rounded-lg hover:bg-[#1C1D26] flex items-center justify-center text-sm transition-transform hover:scale-110"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <form onSubmit={handleChatSubmit} className="pt-3 mt-2 space-y-2">
              {replyingTo && (
                <div className="rounded-xl bg-[#181922] px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0">
                    <span className="text-[#8B7CFF] font-medium">
                      Replying to{' '}
                      {replyingTo.userRole === 'instructor' ? 'Instructor' : 'Student'} ·{' '}
                      {replyingTo.userName}:{' '}
                    </span>
                    <span className="text-[#A0A1AD] truncate">{replyingTo.message}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    className="p-1 rounded-lg text-[#71727F] hover:text-[#F5F5F7] shrink-0"
                    aria-label="Cancel reply"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                {isInstructor ? (
                  <label className="flex items-center gap-1.5 text-[11px] text-[#A0A1AD] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isAnnouncement}
                      onChange={(e) => setIsAnnouncement(e.target.checked)}
                      className="accent-[#8B7CFF]"
                    />
                    <span>Send as announcement</span>
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMarkAsQuestion((v) => !v)}
                    className={`inline-flex items-center gap-1.5 min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                      markAsQuestion
                        ? 'bg-[#F5B942]/20 text-[#F5B942]'
                        : 'bg-[#181922] text-[#A0A1AD] hover:text-[#F5F5F7]'
                    }`}
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>{markAsQuestion ? 'Tagged as Question' : 'Tag as Question'}</span>
                  </button>
                )}
              </div>

              <div className="flex gap-1.5">
                <input
                  ref={chatInputRef}
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={
                    replyingTo
                      ? `Reply to ${replyingTo.userName}...`
                      : markAsQuestion
                      ? 'Ask your tagged question...'
                      : 'Message classroom...'
                  }
                  className="flex-1 min-h-[42px] lg:min-h-[36px] px-3 py-2 rounded-xl bg-[#181922] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                />
                <button
                  type="submit"
                  className="min-h-[42px] lg:min-h-[36px] px-3.5 py-2 rounded-xl bg-[#8B7CFF] text-[#0E0F13] font-semibold inline-flex items-center justify-center"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
