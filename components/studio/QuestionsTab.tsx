// components/studio/QuestionsTab.tsx
'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Clock,
  CornerDownRight,
  HelpCircle,
  Lock,
  MessageSquarePlus,
  Mic,
  Pause,
  Pin,
  Play,
  Send,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '@/src/lib/api-client';
import { getNetworkProfile } from '@/src/lib/network-monitor';
import type {
  QuestionPermissionState,
  StudioQuestion,
  StudioQuestionReply,
} from './types';

interface QuestionsTabProps {
  classroomId: number;
  currentUserId: number;
  isInstructor: boolean;
  activeFilePath: string;
  permission: QuestionPermissionState;
  questions: StudioQuestion[];
  onQuestionCreated: (q: StudioQuestion) => void;
  onQuestionUpdated: (q: StudioQuestion) => void;
  onQuestionReplyAdded: (questionId: number, reply: StudioQuestionReply) => void;
  onPermissionUpdated: (p: QuestionPermissionState) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function QuestionsTab({
  classroomId,
  currentUserId,
  isInstructor,
  activeFilePath,
  permission,
  questions,
  onQuestionCreated,
  onQuestionUpdated,
  onQuestionReplyAdded,
  onPermissionUpdated,
  onToast,
}: QuestionsTabProps) {
  const [mode, setMode] = useState<'written' | 'voice'>('written');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [customFileRef, setCustomFileRef] = useState<string | null>(null);
  const fileRef = customFileRef ?? activeFilePath ?? '';
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Voice recording state
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused' | 'ready'>('idle');
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Thread reply & moderation state
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [replyTargetId, setReplyTargetId] = useState<number | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [countdownLabel, setCountdownLabel] = useState<string | null>(null);
  const [windowExpired, setWindowExpired] = useState(false);

  // Live countdown ticker for timed question permission window
  useEffect(() => {
    const updateTimer = () => {
      if (permission.windowMode !== 'timed' || !permission.windowExpiresAt) {
        setCountdownLabel(null);
        setWindowExpired(false);
        return;
      }
      const remainingMs = new Date(permission.windowExpiresAt).getTime() - Date.now();
      if (remainingMs <= 0) {
        setCountdownLabel('00:00');
        setWindowExpired(true);
        return;
      }
      setWindowExpired(false);
      const totalSec = Math.ceil(remainingMs / 1000);
      const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
      const s = String(totalSec % 60).padStart(2, '0');
      setCountdownLabel(`${m}:${s}`);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [permission.windowMode, permission.windowExpiresAt]);

  const isSubmissionAllowed = (() => {
    if (isInstructor) return true;
    if (permission.windowMode === 'closed') return false;
    if (permission.windowMode === 'timed' && windowExpired) return false;
    if (permission.windowMode === 'selective') {
      return (permission.allowedUserIds || []).includes(currentUserId);
    }
    return true;
  })();

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      const tier = getNetworkProfile().tier;
      const mimeType =
        typeof MediaRecorder !== 'undefined' &&
        MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : undefined;
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: tier === 'slow' ? 24_000 : 48_000,
      });
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        setRecordedBlob(blob);
        setRecordedUrl(URL.createObjectURL(blob));
        setRecordingState('ready');
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecordedSeconds(0);
      setRecordingState('recording');
      timerRef.current = setInterval(() => {
        setRecordedSeconds((s) => s + 1);
      }, 1000);
    } catch {
      onToast('Microphone access denied or unavailable.', 'error');
    }
  };

  const pauseRecording = () => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.pause();
      setRecordingState('paused');
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const resumeRecording = () => {
    if (mediaRecorderRef.current?.state === 'paused') {
      mediaRecorderRef.current.resume();
      setRecordingState('recording');
      timerRef.current = setInterval(() => {
        setRecordedSeconds((s) => s + 1);
      }, 1000);
    }
  };

  const stopRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const discardRecording = () => {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedBlob(null);
    setRecordedUrl(null);
    setRecordedSeconds(0);
    setRecordingState('idle');
  };

  const handleSubmitWritten = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSubmitting(true);
    try {
      let screenshotPath: string | undefined;
      if (screenshotFile) {
        const fd = new FormData();
        fd.append('file', screenshotFile);
        fd.append('classroomId', String(classroomId));
        fd.append('purpose', 'screenshot');
        const up = await apiFetch<{ storagePath: string }>('/api/v1/resources/upload', {
          method: 'POST',
          body: fd,
        });
        screenshotPath = up.storagePath;
      }

      const res = await apiFetch<{ question: StudioQuestion }>(
        `/api/v1/classrooms/${classroomId}/questions`,
        {
          method: 'POST',
          body: JSON.stringify({
            type: 'written',
            title: title.trim() || (isInstructor ? 'Instructor Prompt' : 'Code Question'),
            body: body.trim(),
            fileRef,
            screenshotPath,
          }),
        }
      );
      onQuestionCreated(res.question);
      setTitle('');
      setBody('');
      setScreenshotFile(null);
      onToast(isInstructor ? 'Prompt posted to class.' : 'Question submitted.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Submission blocked.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitVoice = async () => {
    if (!recordedBlob) return;
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('file', new File([recordedBlob], `voice-${Date.now()}.webm`, { type: 'audio/webm' }));
      fd.append('classroomId', String(classroomId));
      fd.append('purpose', 'voice_note');
      const up = await apiFetch<{ storagePath: string }>('/api/v1/resources/upload', {
        method: 'POST',
        body: fd,
      });

      const res = await apiFetch<{ question: StudioQuestion }>(
        `/api/v1/classrooms/${classroomId}/questions`,
        {
          method: 'POST',
          body: JSON.stringify({
            type: 'voice',
            title: title.trim() || 'Voice Note Question',
            fileRef,
            voiceNotePath: up.storagePath,
            voiceDurationSeconds: recordedSeconds,
          }),
        }
      );
      onQuestionCreated(res.question);
      setTitle('');
      discardRecording();
      onToast('Voice question submitted.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Voice submission blocked.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdatePermission = async (patch: Record<string, unknown>) => {
    try {
      const res = await apiFetch<{ permission: QuestionPermissionState }>(
        `/api/v1/classrooms/${classroomId}/question-permissions`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        }
      );
      onPermissionUpdated(res.permission);
      onToast('Question permissions updated.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to update permissions.', 'error');
    }
  };

  const handleManageQuestion = async (
    questionId: number,
    patch: { status?: string; isPinned?: boolean; responseText?: string }
  ) => {
    try {
      const res = await apiFetch<{ question: StudioQuestion }>(
        `/api/v1/classrooms/${classroomId}/questions`,
        {
          method: 'PATCH',
          body: JSON.stringify({ questionId, ...patch }),
        }
      );
      onQuestionUpdated(res.question);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleSendThreadReply = async (questionId: number) => {
    const trimmed = replyText.trim();
    if (!trimmed || sendingReply) return;
    setSendingReply(true);
    try {
      const res = await apiFetch<{ reply: StudioQuestionReply }>(
        `/api/v1/classrooms/${classroomId}/questions/replies`,
        {
          method: 'POST',
          body: JSON.stringify({ questionId, body: trimmed }),
        }
      );
      onQuestionReplyAdded(questionId, res.reply);
      setReplyTargetId(null);
      setReplyText('');
      onToast('Reply posted.', 'success');
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Failed to send reply.', 'error');
    } finally {
      setSendingReply(false);
    }
  };

  const filteredQuestions = questions.filter(
    (q) => statusFilter === 'all' || q.status === statusFilter
  );

  return (
    <div className="flex flex-col h-full space-y-3.5">
      {/* Permission Status & Timer Banner */}
      <div className="rounded-2xl bg-[#14151B] p-3.5 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[#F5F5F7] inline-flex items-center gap-1.5">
            <HelpCircle className="w-3.5 h-3.5 text-[#8B7CFF]" />
            Question Window
          </span>
          {countdownLabel ? (
            <span
              className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                windowExpired ? 'text-[#F06C79]' : 'text-[#F5B942]'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {windowExpired ? 'Expired' : countdownLabel}
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1 capitalize font-medium ${
                permission.windowMode === 'closed' ? 'text-[#F06C79]' : 'text-[#35C98A]'
              }`}
            >
              {permission.windowMode === 'closed' ? (
                <Lock className="w-3 h-3" />
              ) : (
                <CheckCircle2 className="w-3 h-3" />
              )}
              {permission.windowMode}
            </span>
          )}
        </div>

        {isInstructor && (
          <div className="space-y-2.5 pt-2 bg-[#111218] rounded-xl p-2.5">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleUpdatePermission({ windowMode: 'open' })}
                className={`min-h-[34px] lg:min-h-[28px] px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                  permission.windowMode === 'open'
                    ? 'bg-[#35C98A]/20 text-[#35C98A]'
                    : 'bg-[#1B1C24] text-[#A0A1AD]'
                }`}
              >
                Open
              </button>
              <button
                type="button"
                onClick={() =>
                  handleUpdatePermission({ windowMode: 'timed', durationSeconds: 300 })
                }
                className={`min-h-[34px] lg:min-h-[28px] px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                  permission.windowMode === 'timed'
                    ? 'bg-[#F5B942]/20 text-[#F5B942]'
                    : 'bg-[#1B1C24] text-[#A0A1AD]'
                }`}
              >
                5m Timer
              </button>
              {permission.windowMode === 'timed' && (
                <button
                  type="button"
                  onClick={() => handleUpdatePermission({ extendSeconds: 120 })}
                  className="min-h-[34px] lg:min-h-[28px] px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#1B1C24] text-[#8B7CFF]"
                >
                  +2m
                </button>
              )}
              <button
                type="button"
                onClick={() => handleUpdatePermission({ windowMode: 'closed' })}
                className={`min-h-[34px] lg:min-h-[28px] px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                  permission.windowMode === 'closed'
                    ? 'bg-[#F06C79]/20 text-[#F06C79]'
                    : 'bg-[#1B1C24] text-[#A0A1AD]'
                }`}
              >
                Close
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#A0A1AD]">
              <label className="flex items-center gap-1.5 cursor-pointer py-0.5">
                <input
                  type="checkbox"
                  checked={permission.writtenEnabled ?? true}
                  onChange={(e) =>
                    handleUpdatePermission({ writtenEnabled: e.target.checked })
                  }
                  className="accent-[#8B7CFF]"
                />
                <span>Written</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer py-0.5">
                <input
                  type="checkbox"
                  checked={permission.voiceEnabled ?? true}
                  onChange={(e) => handleUpdatePermission({ voiceEnabled: e.target.checked })}
                  className="accent-[#8B7CFF]"
                />
                <span>Voice Notes</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Submission Form (Students & Instructors) */}
      {isSubmissionAllowed ? (
        <div className="rounded-2xl bg-[#14151B] p-3.5 space-y-3">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0E0F13]">
            <button
              type="button"
              disabled={!permission.writtenEnabled && !isInstructor}
              onClick={() => setMode('written')}
              className={`flex-1 min-h-[36px] lg:min-h-[30px] inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                mode === 'written' ? 'bg-[#22232D] text-[#F5F5F7]' : 'text-[#71727F]'
              }`}
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>{isInstructor ? 'Post Prompt' : 'Written'}</span>
            </button>
            <button
              type="button"
              disabled={!permission.voiceEnabled && !isInstructor}
              onClick={() => setMode('voice')}
              className={`flex-1 min-h-[36px] lg:min-h-[30px] inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                mode === 'voice' ? 'bg-[#22232D] text-[#F5F5F7]' : 'text-[#71727F]'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Voice Note</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={title ?? ''}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isInstructor ? 'Prompt title' : 'Topic / summary'}
              className="min-h-[40px] lg:min-h-[34px] px-3 py-1.5 rounded-xl bg-[#0E0F13] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
            <input
              type="text"
              value={fileRef ?? ''}
              onChange={(e) => setCustomFileRef(e.target.value)}
              placeholder="File reference"
              className="min-h-[40px] lg:min-h-[34px] px-3 py-1.5 rounded-xl bg-[#0E0F13] text-xs font-mono text-[#A0A1AD] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>

          {mode === 'written' ? (
            <form onSubmit={handleSubmitWritten} className="space-y-2.5">
              <textarea
                rows={2}
                value={body ?? ''}
                onChange={(e) => setBody(e.target.value)}
                placeholder={
                  isInstructor
                    ? 'Ask the class a question for students to answer...'
                    : 'Ask a question about the current code or lesson...'
                }
                className="w-full px-3 py-2.5 rounded-xl bg-[#0E0F13] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#181922] text-[11px] text-[#A0A1AD] cursor-pointer hover:text-[#F5F5F7]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{screenshotFile ? screenshotFile.name.slice(0, 16) : 'Attach screenshot'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setScreenshotFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
                <button
                  type="submit"
                  disabled={submitting || !body.trim()}
                  className="min-h-[40px] lg:min-h-[34px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isInstructor ? 'Post' : 'Ask'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-2.5">
              {recordingState === 'idle' && (
                <button
                  type="button"
                  onClick={startRecording}
                  className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#8B7CFF]/15 text-xs font-medium text-[#8B7CFF] hover:bg-[#8B7CFF]/20 flex items-center justify-center gap-2 transition-colors"
                >
                  <Mic className="w-4 h-4" />
                  <span>Start Voice Recording</span>
                </button>
              )}

              {(recordingState === 'recording' || recordingState === 'paused') && (
                <div className="flex items-center justify-between p-3 rounded-xl bg-[#F06C79]/12">
                  <span className="text-xs font-mono tabular-nums text-[#F06C79]">
                    {recordingState === 'recording' ? 'Recording' : 'Paused'} · {recordedSeconds}s
                  </span>
                  <div className="flex items-center gap-1.5">
                    {recordingState === 'recording' ? (
                      <button
                        type="button"
                        onClick={pauseRecording}
                        className="p-2 rounded-lg bg-[#1B1C24] text-[#F5F5F7]"
                        title="Pause"
                      >
                        <Pause className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={resumeRecording}
                        className="p-2 rounded-lg bg-[#1B1C24] text-[#35C98A]"
                        title="Resume"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="p-2 rounded-lg bg-[#F06C79] text-[#0E0F13]"
                      title="Stop"
                    >
                      <Square className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {recordingState === 'ready' && recordedUrl && (
                <div className="space-y-2.5">
                  <audio controls src={recordedUrl} className="w-full h-9" />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={discardRecording}
                      className="min-h-[38px] px-2.5 inline-flex items-center gap-1.5 rounded-xl bg-[#F06C79]/12 text-xs text-[#F06C79]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleSubmitVoice}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Submit Voice Note</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl bg-[#14151B] p-3.5 flex items-center gap-2.5 text-xs text-[#71727F]">
          <Lock className="w-4 h-4 text-[#F06C79] shrink-0" />
          <span>Question submissions are currently paused or the timed window has closed.</span>
        </div>
      )}

      {/* Question Queue Filter */}
      <div className="flex items-center gap-1 text-[11px] overflow-x-auto pb-0.5">
        {['all', 'pending', 'in_progress', 'answered', 'archived'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`min-h-[34px] lg:min-h-[28px] px-3 py-1 rounded-xl capitalize whitespace-nowrap transition-colors ${
              statusFilter === st ? 'bg-[#22232D] text-[#F5F5F7]' : 'text-[#71727F] hover:text-[#A0A1AD]'
            }`}
          >
            {st.replace('_', ' ')}
          </button>
        ))}
      </div>

      {/* Question Queue */}
      <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
        {filteredQuestions.length === 0 ? (
          <div className="rounded-2xl bg-[#14151B] p-6 text-center">
            <HelpCircle className="w-5 h-5 text-[#71727F] mx-auto mb-2" />
            <p className="text-xs text-[#71727F]">No questions in this queue.</p>
          </div>
        ) : (
          filteredQuestions.map((q) => {
            const byInstructor = q.authorRole === 'instructor';
            const threadReplies = q.replies || [];
            return (
              <div
                key={q.id}
                className={`rounded-2xl p-3.5 space-y-2.5 ${
                  q.isPinned ? 'bg-[#8B7CFF]/12' : 'bg-[#14151B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#71727F]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {q.isPinned && <Pin className="w-3 h-3 text-[#8B7CFF] shrink-0" />}
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md font-medium truncate max-w-[170px] ${
                        byInstructor
                          ? 'bg-[#8B7CFF]/18 text-[#A497FF]'
                          : 'bg-[#35C98A]/14 text-[#35C98A]'
                      }`}
                    >
                      {byInstructor ? 'Instructor' : 'Student'} · {q.authorName}
                    </span>
                    {q.fileRef && (
                      <span className="truncate font-mono text-[10px] text-[#71727F]">
                        {q.fileRef}
                      </span>
                    )}
                  </div>
                  <span
                    className={`capitalize shrink-0 font-medium ${
                      q.status === 'answered'
                        ? 'text-[#35C98A]'
                        : q.status === 'in_progress'
                        ? 'text-[#F5B942]'
                        : 'text-[#8B7CFF]'
                    }`}
                  >
                    {q.status.replace('_', ' ')}
                  </span>
                </div>

                {q.title && <p className="text-xs font-semibold text-[#F5F5F7]">{q.title}</p>}
                {q.body && <p className="text-xs text-[#A0A1AD] leading-relaxed">{q.body}</p>}

                {q.screenshotPath && (
                  <img
                    src={`/api/v1/resources/${q.id}/file?kind=screenshot`}
                    alt="Question attachment"
                    referrerPolicy="no-referrer"
                    className="rounded-xl max-h-36 shadow-lg"
                  />
                )}

                {q.type === 'voice' && q.voiceNotePath && (
                  <audio
                    controls
                    src={`/api/v1/resources/${q.id}/file?kind=voice`}
                    className="w-full h-9"
                  />
                )}

                {q.responseText && (
                  <div className="rounded-xl bg-[#0E0F13] p-2.5 text-xs text-[#A0A1AD]">
                    <span className="text-[#8B7CFF] font-medium">Instructor feedback: </span>
                    {q.responseText}
                  </div>
                )}

                {/* Threaded Replies with Author Name Tags */}
                {threadReplies.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {threadReplies.map((rep) => {
                      const repInst = rep.authorRole === 'instructor';
                      return (
                        <div
                          key={rep.id}
                          className="rounded-xl bg-[#0E0F13] p-2.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded-md font-medium ${
                                repInst
                                  ? 'bg-[#8B7CFF]/18 text-[#A497FF]'
                                  : 'bg-[#35C98A]/14 text-[#35C98A]'
                              }`}
                            >
                              {repInst ? 'Instructor' : 'Student'} · {rep.authorName}
                            </span>
                            <span className="font-mono text-[#71727F]">
                              {new Date(rep.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="text-[#D0D1DC] leading-relaxed break-words">{rep.body}</p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Actions Row */}
                <div className="pt-1 flex items-center justify-between gap-2">
                  {isInstructor ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleManageQuestion(q.id, { isPinned: !q.isPinned })}
                        className={`p-2 lg:p-1.5 rounded-lg bg-[#1B1C24] ${
                          q.isPinned ? 'text-[#8B7CFF]' : 'text-[#71727F] hover:text-[#F5F5F7]'
                        }`}
                        title="Pin"
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleManageQuestion(q.id, { status: 'answered' })}
                        className="p-2 lg:p-1.5 rounded-lg bg-[#1B1C24] text-[#71727F] hover:text-[#35C98A]"
                        title="Mark answered"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleManageQuestion(q.id, { status: 'archived' })}
                        className="p-2 lg:p-1.5 rounded-lg bg-[#1B1C24] text-[#71727F] hover:text-[#F5F5F7]"
                        title="Archive"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[#71727F]">
                      {threadReplies.length > 0
                        ? `${threadReplies.length} ${threadReplies.length === 1 ? 'reply' : 'replies'}`
                        : 'Open for replies'}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setReplyTargetId(replyTargetId === q.id ? null : q.id);
                      setReplyText('');
                    }}
                    className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#1B1C24] text-[11px] font-medium text-[#8B7CFF] hover:text-[#A497FF]"
                  >
                    <CornerDownRight className="w-3 h-3" />
                    <span>{byInstructor && !isInstructor ? 'Answer' : 'Reply'}</span>
                  </button>
                </div>

                {replyTargetId === q.id && (
                  <div className="flex gap-1.5 pt-1">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSendThreadReply(q.id);
                        }
                      }}
                      placeholder={
                        isInstructor
                          ? 'Write reply or feedback...'
                          : 'Write your answer or reply...'
                      }
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0E0F13] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                    />
                    <button
                      type="button"
                      disabled={sendingReply || !replyText.trim()}
                      onClick={() => handleSendThreadReply(q.id)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold disabled:opacity-50"
                    >
                      Send
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
