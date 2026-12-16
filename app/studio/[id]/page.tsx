// app/studio/[id]/page.tsx
'use client';

import React, { use, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as Y from 'yjs';
import {
  ArrowLeft,
  Check,
  Code2,
  Eye,
  FolderTree,
  Hand,
  HelpCircle,
  Lightbulb,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pause,
  Play,
  Save,
  Share2,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  ThumbsUp,
} from 'lucide-react';
import { useAuth } from '@/components/Providers';
import { PieBurstScreen } from '@/components/PieBurstLoader';
import { UpgradeModal } from '@/components/UpgradeModal';
import { FileExplorer } from '@/components/studio/FileExplorer';
import { CodeWorkspace } from '@/components/studio/CodeWorkspace';
import {
  MediaAudioBar,
  type IncomingWebRtcSignal,
} from '@/components/studio/MediaAudioBar';
import {
  RightClassroomPanel,
  type RightPanelTab,
} from '@/components/studio/RightClassroomPanel';
import { ApiError, apiFetch } from '@/src/lib/api-client';
import type {
  BoardState,
  ChatEmojiReaction,
  CursorUpdate,
  ProjectFileItem,
  QuestionPermissionState,
  StudioChatMessage,
  StudioParticipant,
  StudioPeer,
  StudioProject,
  StudioQuestion,
  StudioQuestionReply,
  StudioReaction,
  StudioResource,
  TerminalLogEntry,
} from '@/components/studio/types';

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

interface StudioInitialResponse {
  classroom: {
    id: number;
    code: string;
    title: string;
    language: string;
    status: string;
    instructorName: string;
  };
  isInstructor: boolean;
  membership: {
    micAllowed: boolean;
    canEditCode: boolean;
    questionAllowed: boolean;
  } | null;
  project: StudioProject;
  files: ProjectFileItem[];
  participants: StudioParticipant[];
  resources: StudioResource[];
  boardState: BoardState;
  questionPermission: QuestionPermissionState;
  questions: StudioQuestion[];
  invitations: Array<{ token: string; revokedAt: string | null }>;
  instructorPlanLimit: number;
}

export default function LiveStudioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const classroomId = Number(id);
  const router = useRouter();
  const { user, wsToken, entitlements, toast } = useAuth();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [classroom, setClassroom] = useState<StudioInitialResponse['classroom'] | null>(null);
  const [isInstructor, setIsInstructor] = useState(false);
  const [micAllowed, setMicAllowed] = useState(false);
  const [canEditCode, setCanEditCode] = useState(false);
  const [project, setProject] = useState<StudioProject | null>(null);
  const [files, setFiles] = useState<ProjectFileItem[]>([]);
  const [activePath, setActivePath] = useState('index.html');
  const [openTabs, setOpenTabs] = useState<string[]>(['index.html']);
  const [participants, setParticipants] = useState<StudioParticipant[]>([]);
  const [resources, setResources] = useState<StudioResource[]>([]);
  const [boardState, setBoardState] = useState<BoardState>({
    classroomId,
    activeResourceId: null,
    currentPage: 1,
    totalPages: 1,
    zoomLevel: 100,
    fitMode: 'contain',
    videoTimeSeconds: 0,
    videoPlaying: false,
  });
  const [questionPermission, setQuestionPermission] = useState<QuestionPermissionState>({
    classroomId,
    writtenEnabled: true,
    voiceEnabled: true,
    windowMode: 'open',
    windowExpiresAt: null,
    durationSeconds: 300,
    allowedUserIds: [],
  });
  const [questions, setQuestions] = useState<StudioQuestion[]>([]);
  const [chatMessages, setChatMessages] = useState<StudioChatMessage[]>([]);
  const [reactions, setReactions] = useState<StudioReaction[]>([]);
  const [terminalLogs, setTerminalLogs] = useState<TerminalLogEntry[]>([]);
  const [terminalCwd, setTerminalCwd] = useState('');
  const [remoteCursor, setRemoteCursor] = useState<CursorUpdate | null>(null);
  const [remoteScrollTop, setRemoteScrollTop] = useState(0);
  const [previewRevision, setPreviewRevision] = useState(1);
  const [rightTab, setRightTab] = useState<RightPanelTab>('participants');
  const [mobilePane, setMobilePane] = useState<
    'code' | 'files' | 'preview' | 'terminal' | 'class'
  >('code');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [planLimit, setPlanLimit] = useState(10);

  // Real-time WebSocket & Yjs refs
  const wsRef = useRef<WebSocket | null>(null);
  const ydocRef = useRef<Y.Doc | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [peers, setPeers] = useState<StudioPeer[]>([]);
  const webrtcSignalHandlerRef = useRef<((sig: IncomingWebRtcSignal) => void) | null>(null);
  const pendingSignalBufferRef = useRef<IncomingWebRtcSignal[]>([]);
  const outboundQueueRef = useRef<Array<{ event: string; payload: Record<string, unknown> }>>([]);
  const editDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cursorThrottleRef = useRef<number>(0);
  const scrollThrottleRef = useRef<number>(0);

  const registerSignalHandler = useCallback(
    (handler: ((sig: IncomingWebRtcSignal) => void) | null) => {
      webrtcSignalHandlerRef.current = handler;
      if (handler && pendingSignalBufferRef.current.length > 0) {
        const buffered = pendingSignalBufferRef.current.splice(0);
        buffered.forEach((sig) => handler(sig));
      }
    },
    []
  );

  const sendWsEvent = useCallback(
    (event: string, payload: Record<string, unknown> = {}, queueIfOffline = false) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event, payload }));
        return;
      }
      if (queueIfOffline) {
        // Keep queue bounded cleanly; coalesce repeated document updates per file
        if (event === 'editor:document-updated') {
          outboundQueueRef.current = outboundQueueRef.current.filter(
            (item) =>
              !(
                item.event === 'editor:document-updated' &&
                item.payload.filePath === payload.filePath
              )
          );
        }
        outboundQueueRef.current = [...outboundQueueRef.current.slice(-49), { event, payload }];
      }
    },
    []
  );

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      try {
        const data = await apiFetch<StudioInitialResponse>(`/api/v1/classrooms/${classroomId}`);
        if (!active) return;
        setClassroom(data.classroom);
        setIsInstructor(data.isInstructor);
        setRightTab(data.isInstructor ? 'participants' : 'chat');
        setMicAllowed(data.isInstructor || Boolean(data.membership?.micAllowed));
        setCanEditCode(data.isInstructor || Boolean(data.membership?.canEditCode));
        setProject(data.project);
        setFiles(data.files);
        const initialActive =
          data.project?.activeFilePath ||
          data.files.find((f) => !f.isFolder)?.path ||
          'index.html';
        setActivePath(initialActive);
        setOpenTabs([initialActive]);
        setParticipants(data.participants);
        setResources(data.resources);
        if (data.boardState) setBoardState((prev) => ({ ...prev, ...data.boardState }));
        if (data.questionPermission) {
          setQuestionPermission((prev) => ({ ...prev, ...data.questionPermission }));
        }
        setQuestions(data.questions);
        setPlanLimit(data.instructorPlanLimit);
        const activeInvite = data.invitations.find((i) => !i.revokedAt);
        if (activeInvite) setInviteToken(activeInvite.token);
        setLoadError(null);
      } catch (err: unknown) {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Unable to open studio.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, classroomId]);

  const activeClassroomId = classroom?.id ?? null;

  // Connect WebSocket + Yjs CRDT synchronization
  useEffect(() => {
    if (!user || !activeClassroomId) return;

    const ydoc = new Y.Doc();
    ydocRef.current = ydoc;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const tokenQuery = wsToken ? `&token=${encodeURIComponent(wsToken)}` : '';
    const wsUrl = `${proto}//${window.location.host}/ws?classroomId=${classroomId}${tokenQuery}`;

    let ws: WebSocket;
    let heartbeat: ReturnType<typeof setInterval>;
    let pongTimeout: ReturnType<typeof setTimeout>;
    let reconnectTimer: ReturnType<typeof setTimeout>;
    let retryAttempt = 0;
    let closedByUnmount = false;

    const connect = () => {
      if (closedByUnmount) return;
      clearTimeout(reconnectTimer);
      clearInterval(heartbeat);
      clearTimeout(pongTimeout);

      ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        retryAttempt = 0;
        setWsConnected(true);

        // Flush any queued messages sent during transient disconnect
        if (outboundQueueRef.current.length > 0) {
          const pending = outboundQueueRef.current.splice(0);
          for (const msg of pending) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify(msg));
            }
          }
        }

        heartbeat = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'ping' }));
            clearTimeout(pongTimeout);
            pongTimeout = setTimeout(() => {
              // Half-open dead socket detected; force fast reconnect
              if (ws.readyState === WebSocket.OPEN) {
                ws.close();
              }
            }, 10000);
          }
        }, 15000);
      };

      ws.onmessage = (ev) => {
        clearTimeout(pongTimeout);
        let msg: { event: string; payload: Record<string, unknown> };
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        const { event, payload } = msg;

        switch (event) {
          case 'sync:init': {
            if (Array.isArray(payload.peers)) {
              setPeers(payload.peers as StudioPeer[]);
            }
            if (Array.isArray(payload.chat)) {
              setChatMessages(payload.chat as StudioChatMessage[]);
            }
            if (Array.isArray(payload.reactions)) {
              setReactions(payload.reactions as StudioReaction[]);
            }
            if (typeof payload.terminalCwd === 'string') {
              setTerminalCwd(payload.terminalCwd);
            }
            if (Array.isArray(payload.terminalLogs)) {
              setTerminalLogs(payload.terminalLogs as TerminalLogEntry[]);
            }
            if (payload.cursor) setRemoteCursor(payload.cursor as CursorUpdate);
            if (typeof payload.scrollTop === 'number') setRemoteScrollTop(payload.scrollTop);
            if (payload.boardState) {
              setBoardState((prev) => ({ ...prev, ...(payload.boardState as Partial<BoardState>) }));
            }
            if (payload.questionPermission) {
              setQuestionPermission((prev) => ({
                ...prev,
                ...(payload.questionPermission as Partial<QuestionPermissionState>),
              }));
            }
            if (Array.isArray(payload.files)) {
              setFiles(payload.files as ProjectFileItem[]);
            }
            break;
          }
          case 'classroom:joined': {
            const p = payload as {
              userId: number;
              userName: string;
              userRole?: string;
              isInstructor: boolean;
            };
            setPeers((prev) => [
              ...prev.filter((x) => x.userId !== p.userId),
              {
                ...p,
                micEnabled: false,
                cameraEnabled: false,
                isSpeaking: false,
                audioLevel: 0,
              },
            ]);
            break;
          }
          case 'classroom:left': {
            const p = payload as { userId: number };
            setPeers((prev) => prev.filter((x) => x.userId !== p.userId));
            break;
          }
          case 'classroom:status-changed': {
            const st = String(payload.status || '');
            setClassroom((prev) => (prev ? { ...prev, status: st } : prev));
            toast(`Classroom is now ${st}.`, 'info');
            break;
          }
          case 'editor:document-updated': {
            const filePath = String(payload.filePath || '');
            const content = String(payload.content ?? '');
            setFiles((prev) =>
              prev.map((f) => (f.path === filePath ? { ...f, content } : f))
            );
            break;
          }
          case 'editor:cursor-updated': {
            setRemoteCursor(payload as unknown as CursorUpdate);
            break;
          }
          case 'editor:scroll-updated': {
            setRemoteScrollTop(Number(payload.scrollTop || 0));
            break;
          }
          case 'editor:active-file-changed': {
            const filePath = String(payload.filePath || '');
            if (filePath) {
              setActivePath(filePath);
              setOpenTabs((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));
            }
            break;
          }
          case 'project:file-created': {
            const f = payload as unknown as ProjectFileItem;
            setFiles((prev) => [...prev.filter((x) => x.id !== f.id), f]);
            break;
          }
          case 'project:file-updated': {
            const f = payload as unknown as ProjectFileItem;
            setFiles((prev) => prev.map((x) => (x.id === f.id ? f : x)));
            break;
          }
          case 'project:file-deleted': {
            const fileId = Number(payload.fileId);
            setFiles((prev) => prev.filter((x) => x.id !== fileId));
            break;
          }
          case 'preview:updated': {
            setPreviewRevision((r) => r + 1);
            break;
          }
          case 'terminal:cwd': {
            setTerminalCwd(String(payload.cwd || ''));
            break;
          }
          case 'terminal:output': {
            const entry = payload as unknown as TerminalLogEntry;
            setTerminalLogs((prev) => [...prev.slice(-190), entry]);
            break;
          }
          case 'board:state-updated': {
            setBoardState((prev) => ({ ...prev, ...(payload as Partial<BoardState>) }));
            break;
          }
          case 'resource:uploaded': {
            const r = payload as unknown as StudioResource;
            setResources((prev) => [r, ...prev.filter((x) => x.id !== r.id)]);
            break;
          }
          case 'resource:deleted': {
            const rId = Number(payload.resourceId);
            setResources((prev) => prev.filter((x) => x.id !== rId));
            break;
          }
          case 'question:submitted': {
            const q = payload as unknown as StudioQuestion;
            setQuestions((prev) => [q, ...prev.filter((x) => x.id !== q.id)]);
            break;
          }
          case 'question:updated': {
            const q = payload as unknown as StudioQuestion;
            setQuestions((prev) =>
              prev.map((x) => (x.id === q.id ? { ...x, ...q } : x))
            );
            break;
          }
          case 'question:reply-added': {
            const questionId = Number(payload.questionId);
            const reply = payload.reply as StudioQuestionReply | undefined;
            if (questionId && reply) {
              setQuestions((prev) =>
                prev.map((q) => {
                  if (q.id !== questionId) return q;
                  const existing = q.replies || [];
                  if (existing.some((r) => r.id === reply.id)) return q;
                  return { ...q, replies: [...existing, reply] };
                })
              );
            }
            break;
          }
          case 'question:permission-updated': {
            setQuestionPermission((prev) => ({
              ...prev,
              ...(payload as Partial<QuestionPermissionState>),
            }));
            break;
          }
          case 'participant:updated': {
            const updated = payload as unknown as StudioParticipant;
            setParticipants((prev) => {
              const exists = prev.some((p) => p.userId === updated.userId);
              if (exists) {
                return prev.map((p) => (p.userId === updated.userId ? { ...p, ...updated } : p));
              }
              return [updated, ...prev];
            });
            if (updated.userId === user.id) {
              setMicAllowed(Boolean(updated.micAllowed));
              setCanEditCode(Boolean(updated.canEditCode));
            }
            break;
          }
          case 'participant:removed': {
            toast('You were removed from this classroom.', 'error');
            router.push(user.role === 'student' ? '/student' : '/classes');
            break;
          }
          case 'chat:message': {
            const cMsg = payload as unknown as StudioChatMessage;
            setChatMessages((prev) => [...prev.filter((x) => x.id !== cMsg.id), cMsg]);
            break;
          }
          case 'chat:reaction-updated': {
            const chatMessageId = Number(payload.chatMessageId);
            const nextReactions = (payload.reactions || []) as ChatEmojiReaction[];
            setChatMessages((prev) =>
              prev.map((m) =>
                m.id === chatMessageId ? { ...m, reactions: nextReactions } : m
              )
            );
            break;
          }
          case 'reaction:updated': {
            if (Array.isArray(payload.reactions)) {
              setReactions(payload.reactions as StudioReaction[]);
            }
            break;
          }
          case 'media:state': {
            const uId = Number(payload.userId);
            const micEnabled = Boolean(payload.micEnabled);
            setPeers((prev) =>
              prev.map((p) =>
                p.userId === uId
                  ? {
                      ...p,
                      micEnabled,
                      cameraEnabled: Boolean(payload.cameraEnabled),
                      isSpeaking: micEnabled ? Boolean(payload.isSpeaking) : false,
                      audioLevel: micEnabled ? Number(payload.audioLevel || 0) : 0,
                    }
                  : p
              )
            );
            break;
          }
          case 'media:speaking': {
            const uId = Number(payload.userId);
            const speaking = Boolean(payload.isSpeaking);
            const level = Number(payload.audioLevel || 0);
            setPeers((prev) =>
              prev.map((p) =>
                p.userId === uId
                  ? { ...p, isSpeaking: speaking, audioLevel: speaking ? level : 0 }
                  : p
              )
            );
            break;
          }
          case 'webrtc:signal': {
            const sig = payload as unknown as IncomingWebRtcSignal;
            if (webrtcSignalHandlerRef.current) {
              webrtcSignalHandlerRef.current(sig);
            } else {
              pendingSignalBufferRef.current.push(sig);
            }
            break;
          }
        }
      };

      ws.onerror = () => {
        // Close triggers exponential reconnect cleanly
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        clearInterval(heartbeat);
        clearTimeout(pongTimeout);
        if (!closedByUnmount) {
          const baseDelay = Math.min(5000, 350 * Math.pow(2, retryAttempt));
          const jitter = Math.round(Math.random() * 200);
          retryAttempt = Math.min(retryAttempt + 1, 5);
          reconnectTimer = setTimeout(connect, baseDelay + jitter);
        }
      };
    };

    const handleOnlineOrVisible = () => {
      if (closedByUnmount) return;
      const cur = wsRef.current;
      if (!cur || cur.readyState === WebSocket.CLOSED) {
        retryAttempt = 0;
        connect();
      } else if (cur.readyState === WebSocket.OPEN) {
        cur.send(JSON.stringify({ event: 'ping' }));
      }
    };

    window.addEventListener('online', handleOnlineOrVisible);
    document.addEventListener('visibilitychange', handleOnlineOrVisible);
    connect();

    return () => {
      closedByUnmount = true;
      window.removeEventListener('online', handleOnlineOrVisible);
      document.removeEventListener('visibilitychange', handleOnlineOrVisible);
      clearInterval(heartbeat);
      clearTimeout(pongTimeout);
      clearTimeout(reconnectTimer);
      ws?.close();
      ydoc.destroy();
    };
  }, [user, activeClassroomId, wsToken, classroomId, router, toast]);

  const handleSelectFile = (path: string) => {
    setActivePath(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setMobilePane('code');
    if (canEditCode) {
      sendWsEvent('editor:active-file-changed', { filePath: path }, true);
    }
  };

  const handleCloseTab = (path: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((p) => p !== path);
      if (activePath === path && next[0]) setActivePath(next[0]);
      return next;
    });
  };

  const handleCodeChange = (path: string, content: string) => {
    setFiles((prev) => prev.map((f) => (f.path === path ? { ...f, content } : f)));
    if (!canEditCode) return;

    if (ydocRef.current) {
      const ytext = ydocRef.current.getText(path);
      ydocRef.current.transact(() => {
        ytext.delete(0, ytext.length);
        ytext.insert(0, content);
      });
    }

    if (editDebounceRef.current) clearTimeout(editDebounceRef.current);
    editDebounceRef.current = setTimeout(() => {
      const stateBase64 = ydocRef.current
        ? uint8ToBase64(Y.encodeStateAsUpdate(ydocRef.current))
        : undefined;
      sendWsEvent(
        'editor:document-updated',
        { filePath: path, content, yjsStateBase64: stateBase64 },
        true
      );
    }, 90);
  };

  const handleCursorChange = (cursor: CursorUpdate) => {
    const now = performance.now();
    if (now - cursorThrottleRef.current < 50) return;
    cursorThrottleRef.current = now;
    sendWsEvent('editor:cursor-updated', cursor as unknown as Record<string, unknown>);
  };

  const handleScrollChange = (scrollTop: number) => {
    const now = performance.now();
    if (now - scrollThrottleRef.current < 50) return;
    scrollThrottleRef.current = now;
    sendWsEvent('editor:scroll-updated', { scrollTop, filePath: activePath });
  };

  const handleCreateFile = async (path: string, isFolder: boolean, content = '') => {
    if (!project) return;
    try {
      const res = await apiFetch<{ file: ProjectFileItem }>(
        `/api/v1/projects/${project.id}/files`,
        {
          method: 'POST',
          body: JSON.stringify({ path, isFolder, content }),
        }
      );
      setFiles((prev) => [...prev.filter((f) => f.id !== res.file.id), res.file]);
      if (!isFolder) handleSelectFile(res.file.path);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to create file.', 'error');
    }
  };

  const handleRenameFile = async (fileId: number, newPath: string) => {
    if (!project) return;
    try {
      const res = await apiFetch<{ file: ProjectFileItem }>(
        `/api/v1/projects/${project.id}/files`,
        {
          method: 'PATCH',
          body: JSON.stringify({ fileId, newPath }),
        }
      );
      setFiles((prev) => prev.map((f) => (f.id === fileId ? res.file : f)));
      setActivePath(res.file.path);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Rename failed.', 'error');
    }
  };

  const handleDeleteFile = async (fileId: number) => {
    if (!project) return;
    try {
      await apiFetch(`/api/v1/projects/${project.id}/files?fileId=${fileId}`, {
        method: 'DELETE',
      });
      setFiles((prev) => prev.filter((f) => f.id !== fileId));
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const handleSaveSnapshot = async () => {
    if (!project) return;
    try {
      await apiFetch(`/api/v1/projects/${project.id}/save`, {
        method: 'POST',
        body: JSON.stringify({ label: `Manual save · ${new Date().toLocaleTimeString()}` }),
      });
      toast('Project snapshot saved.', 'success');
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Save failed.', 'error');
    }
  };

  const handleRunCode = async () => {
    if (!project) return;
    try {
      const res = await apiFetch<{ cwd?: string }>(`/api/v1/projects/${project.id}/run`, {
        method: 'POST',
        body: JSON.stringify({ entryPath: activePath, cwd: terminalCwd }),
      });
      if (typeof res.cwd === 'string') setTerminalCwd(res.cwd);
      setPreviewRevision((r) => r + 1);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Execution failed.', 'error');
    }
  };

  const handleRunTerminalCommand = async (command: string) => {
    if (!project) return;
    try {
      const res = await apiFetch<{ cwd?: string }>(`/api/v1/projects/${project.id}/run`, {
        method: 'POST',
        body: JSON.stringify({ command, cwd: terminalCwd }),
      });
      if (typeof res.cwd === 'string') setTerminalCwd(res.cwd);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Command error.', 'error');
    }
  };

  const handleLifecycle = async (action: 'start' | 'pause' | 'resume' | 'end') => {
    try {
      const res = await apiFetch<{ status: string }>(
        `/api/v1/classrooms/${classroomId}/lifecycle`,
        {
          method: 'POST',
          body: JSON.stringify({ action }),
        }
      );
      setClassroom((prev) => (prev ? { ...prev, status: res.status } : prev));
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Session action failed.', 'error');
    }
  };

  const handleUploadResource = async (file: File) => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('classroomId', String(classroomId));
      fd.append('title', file.name);
      const res = await apiFetch<{ resource: StudioResource }>('/api/v1/resources/upload', {
        method: 'POST',
        body: fd,
      });
      setResources((prev) => [res.resource, ...prev.filter((r) => r.id !== res.resource.id)]);
      sendWsEvent(
        'board:state-updated',
        { activeResourceId: res.resource.id, currentPage: 1 },
        true
      );
      toast(`${res.resource.title} uploaded and synchronized.`, 'success');
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'CAPACITY_LIMIT_REACHED') {
        setUpgradeOpen(true);
        return;
      }
      toast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    }
  };

  const handleShareInvite = async () => {
    let token = inviteToken;
    if (!token) {
      const res = await apiFetch<{ invitation: { token: string } }>(
        `/api/v1/classrooms/${classroomId}/invitations`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      token = res.invitation.token;
      setInviteToken(token);
    }
    const url = `${window.location.origin}/join/${token}`;
    navigator.clipboard.writeText(url);
    setCopiedInvite(true);
    toast('Student invitation link copied.', 'success');
    setTimeout(() => setCopiedInvite(false), 2000);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const sendReaction = (type: string) => {
    sendWsEvent('reaction:toggled', { type }, true);
  };

  const appendPreviewLog = useCallback(
    (level: 'info' | 'warn' | 'error' | 'stdout', text: string) => {
      setTerminalLogs((prev) => [
        ...prev.slice(-190),
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          level,
          text,
          timestamp: new Date().toISOString(),
        },
      ]);
    },
    []
  );

  if (loading) {
    return <PieBurstScreen fullViewport label="Loading synchronized classroom studio..." />;
  }

  if (loadError || !classroom || !user) {
    return (
      <div className="min-h-dvh bg-[#0E0F13] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-[#14151B] shadow-2xl p-8 text-center">
          <p className="text-sm text-[#F06C79]">
            {loadError || 'Please sign in to access this studio.'}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link
              href={user?.role === 'student' ? '/student' : '/classes'}
              className="min-h-[44px] inline-flex items-center px-5 py-2.5 rounded-xl bg-[#1B1C24] text-xs font-medium text-[#F5F5F7]"
            >
              {user?.role === 'student' ? 'Back to Student Dashboard' : 'Back to Classes'}
            </Link>
            {!user && (
              <Link
                href={`/login?redirect=/studio/${classroomId}`}
                className="min-h-[44px] inline-flex items-center px-5 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold"
              >
                Sign In
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  const raisedHandsCount = reactions.filter((r) => r.type === 'raise_hand').length;
  const handRaisedByMe = reactions.some((r) => r.type === 'raise_hand' && r.userId === user.id);

  return (
    <div className="h-dvh w-full overflow-hidden flex flex-col bg-[#0E0F13] text-[#F5F5F7]">
      {/* Studio Top Toolbar */}
      <header className="shrink-0 px-2.5 sm:px-4 py-2 bg-[#101116] flex flex-wrap lg:flex-nowrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1 lg:flex-initial">
          <Link
            href={isInstructor ? `/classes/${classroom.id}` : '/student'}
            className="min-h-[40px] min-w-[40px] lg:min-h-[32px] lg:min-w-[32px] inline-flex items-center justify-center rounded-xl text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/5 shrink-0"
            title={isInstructor ? 'Back to Classroom Details' : 'Back to Student Dashboard'}
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold text-[#F5F5F7] truncate">{classroom.title}</h1>
              {classroom.status === 'live' ? (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#35C98A]/15 text-[#35C98A] text-[10px] font-bold tracking-wider uppercase shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#35C98A] animate-pulse" />
                  LIVE
                </span>
              ) : (
                <span className="text-[11px] capitalize text-[#71727F] shrink-0">
                  {classroom.status}
                </span>
              )}
              <span
                className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium shrink-0 ${
                  isInstructor
                    ? 'bg-[#8B7CFF]/15 text-[#A497FF]'
                    : canEditCode
                    ? 'bg-[#F5B942]/15 text-[#F5B942]'
                    : 'bg-[#35C98A]/12 text-[#35C98A]'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                <span>
                  {isInstructor
                    ? 'Instructor Studio'
                    : canEditCode
                    ? 'Student · Co-Editor'
                    : 'Student Classroom · Read-Only'}
                </span>
              </span>
            </div>
            <p className="text-[11px] text-[#71727F] truncate">
              {classroom.code} · {wsConnected ? 'Synced' : 'Reconnecting...'} ·{' '}
              {classroom.instructorName}
            </p>
          </div>
        </div>

        {/* Audio / Video Bar */}
        <div className="order-3 lg:order-2 w-full lg:w-auto flex items-center justify-between lg:justify-center gap-2">
          <MediaAudioBar
            classroomId={classroomId}
            currentUserId={user.id}
            isInstructor={isInstructor}
            micAllowed={micAllowed}
            peers={peers}
            sendWsEvent={sendWsEvent}
            registerSignalHandler={registerSignalHandler}
          />
          {!isInstructor && (
            <button
              type="button"
              onClick={() => sendReaction('raise_hand')}
              className={`lg:hidden inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-xl text-xs transition-colors ${
                handRaisedByMe
                  ? 'bg-[#F5B942]/20 text-[#F5B942]'
                  : 'bg-[#1B1C24] text-[#A0A1AD]'
              }`}
              title="Raise Hand"
            >
              <Hand className="w-3.5 h-3.5" />
              <span>Hand</span>
              {raisedHandsCount > 0 && (
                <span className="font-mono tabular-nums text-[11px]">{raisedHandsCount}</span>
              )}
            </button>
          )}
        </div>

        {/* Right Toolbar Actions & Reactions */}
        <div className="order-2 lg:order-3 flex items-center gap-1.5 shrink-0">
          <div className="hidden lg:flex items-center gap-1 px-1.5 py-1 rounded-xl bg-[#16171F]">
            <button
              type="button"
              onClick={() => sendReaction('like')}
              className="p-1.5 rounded-lg text-[#A0A1AD] hover:text-[#8B7CFF] hover:bg-white/5"
              title="Like"
            >
              <ThumbsUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => sendReaction('applause')}
              className="p-1.5 rounded-lg text-[#A0A1AD] hover:text-[#35C98A] hover:bg-white/5"
              title="Applause"
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => sendReaction('understanding')}
              className="p-1.5 rounded-lg text-[#A0A1AD] hover:text-[#35C98A] hover:bg-white/5"
              title="I understand"
            >
              <Lightbulb className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => sendReaction('clarification')}
              className="p-1.5 rounded-lg text-[#A0A1AD] hover:text-[#F5B942] hover:bg-white/5"
              title="Need clarification"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => sendReaction('raise_hand')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs transition-colors ${
                handRaisedByMe
                  ? 'bg-[#F5B942]/20 text-[#F5B942]'
                  : 'text-[#A0A1AD] hover:text-[#F5B942] hover:bg-white/5'
              }`}
              title="Raise Hand"
            >
              <Hand className="w-3.5 h-3.5" />
              {raisedHandsCount > 0 && (
                <span className="font-mono tabular-nums text-[11px]">{raisedHandsCount}</span>
              )}
            </button>
          </div>

          {isInstructor && (
            <>
              <button
                type="button"
                onClick={handleSaveSnapshot}
                className="hidden sm:inline-flex items-center gap-1.5 min-h-[38px] lg:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-[#1B1C24] text-xs text-[#F5F5F7] hover:bg-[#22232D]"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
              <button
                type="button"
                onClick={handleRunCode}
                className="inline-flex items-center gap-1.5 min-h-[38px] lg:min-h-[32px] px-3 py-1.5 rounded-xl bg-[#35C98A] text-[#0E0F13] text-xs font-semibold hover:opacity-90"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run</span>
              </button>
              {classroom.status !== 'live' ? (
                <button
                  type="button"
                  onClick={() => handleLifecycle(classroom.status === 'paused' ? 'resume' : 'start')}
                  className="inline-flex items-center gap-1.5 min-h-[38px] lg:min-h-[32px] px-3 py-1.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold"
                >
                  <span>{classroom.status === 'paused' ? 'Resume' : 'Go Live'}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => handleLifecycle('pause')}
                    className="min-h-[38px] min-w-[38px] lg:min-h-[32px] lg:min-w-[32px] inline-flex items-center justify-center rounded-xl bg-[#F5B942]/15 text-[#F5B942]"
                    title="Pause class"
                  >
                    <Pause className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLifecycle('end')}
                    className="min-h-[38px] min-w-[38px] lg:min-h-[32px] lg:min-w-[32px] inline-flex items-center justify-center rounded-xl bg-[#F06C79]/15 text-[#F06C79]"
                    title="End class"
                  >
                    <Square className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleShareInvite}
                className="min-h-[38px] min-w-[38px] lg:min-h-[32px] lg:min-w-[32px] inline-flex items-center justify-center rounded-xl bg-[#1B1C24] text-[#A0A1AD] hover:text-[#F5F5F7]"
                title="Share invitation link"
              >
                {copiedInvite ? (
                  <Check className="w-3.5 h-3.5 text-[#35C98A]" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="hidden sm:inline-flex min-h-[38px] min-w-[38px] lg:min-h-[32px] lg:min-w-[32px] items-center justify-center rounded-xl text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/5"
            title="Fullscreen"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </header>

      {/* Main 3-Pane Synchronized Studio Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden gap-0.5 bg-[#0E0F13]">
        <div
          className={`${
            mobilePane === 'files' ? 'flex w-full lg:w-auto' : 'hidden lg:flex'
          } min-h-0`}
        >
          <FileExplorer
            files={files}
            activePath={activePath}
            canEdit={canEditCode}
            onSelectFile={handleSelectFile}
            onCreateFile={handleCreateFile}
            onRenameFile={handleRenameFile}
            onDeleteFile={handleDeleteFile}
          />
        </div>

        <div
          className={`${
            mobilePane === 'code' || mobilePane === 'preview' || mobilePane === 'terminal'
              ? 'flex'
              : 'hidden lg:flex'
          } flex-1 min-w-0 min-h-0`}
        >
          <CodeWorkspace
            files={files}
            activePath={activePath}
            openTabs={openTabs}
            canEdit={canEditCode}
            isInstructor={isInstructor}
            instructorName={classroom.instructorName}
            mobilePane={
              mobilePane === 'preview'
                ? 'preview'
                : mobilePane === 'terminal'
                ? 'terminal'
                : mobilePane === 'code'
                ? 'code'
                : 'all'
            }
            remoteCursor={remoteCursor}
            remoteScrollTop={remoteScrollTop}
            previewRevision={previewRevision}
            terminalLogs={terminalLogs}
            terminalCwd={terminalCwd}
            onSelectTab={handleSelectFile}
            onCloseTab={handleCloseTab}
            onCodeChange={handleCodeChange}
            onCursorChange={handleCursorChange}
            onScrollChange={handleScrollChange}
            onRunCode={handleRunCode}
            onRunTerminalCommand={handleRunTerminalCommand}
            onClearTerminal={() => setTerminalLogs([])}
            onAppendPreviewLog={appendPreviewLog}
          />
        </div>

        <div
          className={`${
            mobilePane === 'class' ? 'flex w-full lg:w-auto' : 'hidden lg:flex'
          } min-h-0`}
        >
          <RightClassroomPanel
            classroomId={classroomId}
            currentUserId={user.id}
            isInstructor={isInstructor}
            activeTab={rightTab}
            onChangeTab={setRightTab}
            activeFilePath={activePath}
            participants={participants}
            onlineUserIds={peers.map((p) => p.userId)}
            resources={resources}
            boardState={boardState}
            questionPermission={questionPermission}
            questions={questions}
            chatMessages={chatMessages}
            onToggleMicPermission={async (userId, allowed) => {
              await apiFetch(`/api/v1/classrooms/${classroomId}/participants`, {
                method: 'PATCH',
                body: JSON.stringify({ userId, micAllowed: allowed }),
              });
            }}
            onToggleCodeEditPermission={async (userId, allowed) => {
              await apiFetch(`/api/v1/classrooms/${classroomId}/participants`, {
                method: 'PATCH',
                body: JSON.stringify({ userId, canEditCode: allowed }),
              });
            }}
            onMembershipAction={async (userId, membershipStatus) => {
              try {
                await apiFetch(`/api/v1/classrooms/${classroomId}/participants`, {
                  method: 'PATCH',
                  body: JSON.stringify({ userId, membershipStatus }),
                });
              } catch (err: unknown) {
                if (err instanceof ApiError && err.code === 'CAPACITY_LIMIT_REACHED') {
                  setUpgradeOpen(true);
                  return;
                }
                toast(err instanceof Error ? err.message : 'Action failed.', 'error');
              }
            }}
            onUploadResource={handleUploadResource}
            onDeleteResource={async (resourceId) => {
              await apiFetch(`/api/v1/resources/${resourceId}/file`, { method: 'DELETE' });
              setResources((prev) => prev.filter((r) => r.id !== resourceId));
            }}
            onUpdateBoardState={(patch) => {
              setBoardState((prev) => ({ ...prev, ...patch }));
              sendWsEvent('board:state-updated', patch as Record<string, unknown>, true);
            }}
            onQuestionCreated={(q) =>
              setQuestions((prev) => [q, ...prev.filter((x) => x.id !== q.id)])
            }
            onQuestionUpdated={(q) =>
              setQuestions((prev) => prev.map((x) => (x.id === q.id ? { ...x, ...q } : x)))
            }
            onQuestionReplyAdded={(questionId, reply) =>
              setQuestions((prev) =>
                prev.map((q) => {
                  if (q.id !== questionId) return q;
                  const existing = q.replies || [];
                  if (existing.some((r) => r.id === reply.id)) return q;
                  return { ...q, replies: [...existing, reply] };
                })
              )
            }
            onPermissionUpdated={(p) => setQuestionPermission(p)}
            onSendChat={(message, options) => {
              sendWsEvent(
                'chat:send',
                {
                  message,
                  isAnnouncement: Boolean(options?.isAnnouncement),
                  messageType: options?.messageType || 'message',
                  replyToId: options?.replyToId ?? null,
                },
                true
              );
            }}
            onToggleChatReaction={(chatMessageId, emoji) => {
              sendWsEvent('chat:react', { chatMessageId, emoji }, true);
            }}
            onToast={toast}
          />
        </div>
      </div>

      {/* Mobile 5-Tab Studio Workspace Switcher */}
      <nav
        aria-label="Studio workspace views"
        className="lg:hidden shrink-0 h-16 bg-[#101116] px-1.5 grid grid-cols-5 gap-1 items-center"
      >
        {(
          [
            { key: 'code', label: 'Code', icon: Code2 },
            { key: 'files', label: 'Files', icon: FolderTree },
            { key: 'preview', label: 'Preview', icon: Eye },
            { key: 'terminal', label: 'Terminal', icon: TerminalIcon },
            { key: 'class', label: 'Class', icon: MessageSquare },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = mobilePane === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setMobilePane(item.key)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium transition-colors ${
                active ? 'bg-[#8B7CFF]/15 text-[#8B7CFF]' : 'text-[#71727F] hover:text-[#A0A1AD]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <UpgradeModal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        currentPlan={entitlements?.plan.name}
        limit={planLimit}
      />
    </div>
  );
}
