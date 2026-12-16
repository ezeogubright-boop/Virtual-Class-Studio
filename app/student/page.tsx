// app/student/page.tsx
'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Code2,
  FileText,
  Hand,
  HelpCircle,
  KeyRound,
  Lightbulb,
  Lock,
  MessageSquare,
  Play,
  Radio,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  ThumbsUp,
} from 'lucide-react';
import { StudentShell, type StudentTab } from '@/components/StudentShell';
import { useAuth, useDashboardRealtime, useGlobalLoading } from '@/components/Providers';
import { apiFetch } from '@/src/lib/api-client';
import { PieBurstLoader, PieBurstScreen } from '@/components/PieBurstLoader';
import { FastScrollReveal, FastScrollText } from '@/components/MotionPrimitives';

interface StudentClassroom {
  id: number;
  code: string;
  title: string;
  description: string;
  category: string;
  language: string;
  scheduledAt: string;
  durationMinutes: number;
  status: string;
  instructorName: string;
  requiresAccessCode?: boolean;
  requireApproval?: boolean;
  membershipStatus?: string;
}

interface StudentSubmission {
  id: number;
  assignmentId: number;
  studentId: number;
  content: string;
  codeAnswer: string;
  notes: string;
  status: 'draft' | 'submitted' | 'graded';
  score: number | null;
  feedback: string | null;
  submittedAt: string | null;
  gradedAt: string | null;
  updatedAt: string;
}

interface StudentAssignment {
  id: number;
  classroomId: number | null;
  classroomTitle: string | null;
  classroomCode: string | null;
  instructorName: string;
  title: string;
  description: string;
  instructions: string;
  assignmentType: 'coding' | 'written' | 'project';
  language: string;
  starterCode: string;
  dueAt: string | null;
  maxScore: number;
  status: 'published' | 'closed' | 'draft';
  createdAt: string;
  mySubmission: StudentSubmission | null;
}

function formatDueDate(iso: string | null): string {
  if (!iso) return 'No due date';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'No due date';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface StudentQuestionItem {
  id: number;
  classroomId: number | null;
  classroomTitle: string | null;
  classroomCode: string | null;
  title: string | null;
  body: string | null;
  status: string;
  responseText: string | null;
  createdAt: string;
  replies: Array<{
    id: number;
    authorName: string;
    authorRole: string;
    body: string;
    createdAt: string;
  }>;
}

interface StudentActivityResponse {
  questions: StudentQuestionItem[];
  reactionCounts: Record<string, number>;
  myActiveReactions: string[];
}

function StudentDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { user, toast } = useAuth();
  const { wsConnected: studentWsConnected } = useDashboardRealtime();
  const { startNavigation } = useGlobalLoading();

  const rawTabParam = searchParams.get('tab');
  const urlTab: StudentTab | null =
    rawTabParam === 'overview' ||
    rawTabParam === 'sessions' ||
    rawTabParam === 'assignments' ||
    rawTabParam === 'submissions'
      ? rawTabParam
      : null;

  const [manualTab, setManualTab] = useState<{
    tab: StudentTab;
    forUrlTab: StudentTab | null;
  } | null>(null);
  const activeTab: StudentTab =
    manualTab && manualTab.forUrlTab === urlTab ? manualTab.tab : urlTab || 'overview';
  const setActiveTab = (next: StudentTab) => {
    setManualTab({ tab: next, forUrlTab: urlTab });
  };

  // Class Session Login State
  const [sessionCode, setSessionCode] = useState('');
  const [sessionPasscode, setSessionPasscode] = useState('');
  const [joiningSession, setJoiningSession] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [pendingSession, setPendingSession] = useState<{
    classroomId: number;
    title: string;
    state: 'pending' | 'waiting';
  } | null>(null);
  const [passcodePromptRoom, setPasscodePromptRoom] = useState<StudentClassroom | null>(null);
  const [cardPasscode, setCardPasscode] = useState('');

  // Assignment Workbench State
  const [assignmentFilter, setAssignmentFilter] = useState<'all' | 'todo' | 'submitted' | 'graded'>(
    'all'
  );
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<number | null>(null);
  const [draftById, setDraftById] = useState<
    Record<number, { code: string; written: string; notes: string }>
  >({});
  const [submittingMode, setSubmittingMode] = useState<'draft' | 'submit' | null>(null);

  // Ask Instructor & Reactions State
  const [questionText, setQuestionText] = useState('');
  const [questionClassroomId, setQuestionClassroomId] = useState<string>('');
  const [sendingQuestion, setSendingQuestion] = useState(false);
  const [sendingReaction, setSendingReaction] = useState<string | null>(null);

  const { data: classroomsData, isLoading: clsLoading } = useQuery({
    queryKey: ['student-classrooms'],
    queryFn: () =>
      apiFetch<{
        classrooms: StudentClassroom[];
        discover?: StudentClassroom[];
        ongoingSessions?: StudentClassroom[];
      }>('/api/v1/classrooms'),
    enabled: Boolean(user),
    refetchInterval: studentWsConnected ? false : 30_000,
  });

  const { data: assignmentsData, isLoading: assignLoading } = useQuery({
    queryKey: ['student-assignments'],
    queryFn: () =>
      apiFetch<{ isInstructor: boolean; assignments: StudentAssignment[] }>('/api/v1/assignments'),
    enabled: Boolean(user),
    refetchInterval: studentWsConnected ? false : 30_000,
  });

  const { data: activityData } = useQuery({
    queryKey: ['student-activity'],
    queryFn: () => apiFetch<StudentActivityResponse>('/api/v1/student/activity'),
    enabled: Boolean(user),
    refetchInterval: studentWsConnected ? false : 30_000,
  });

  // Poll pending/waiting class room so student automatically enters when approved/live
  useEffect(() => {
    if (!pendingSession) return;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch<{ classroom: { status: string } }>(
          `/api/v1/classrooms/${pendingSession.classroomId}`
        );
        if (res.classroom.status === 'live') {
          const target = `/studio/${pendingSession.classroomId}`;
          setPendingSession(null);
          startNavigation('Entering live studio...', target);
          router.push(target);
        }
      } catch {
        // Still waiting
      }
    }, 3500);
    return () => clearInterval(timer);
  }, [pendingSession, router, startNavigation]);

  const joinedClassrooms = classroomsData?.classrooms || [];
  const ongoingSessions = classroomsData?.ongoingSessions || [];
  const discoverClassrooms = classroomsData?.discover || [];
  const assignments = assignmentsData?.assignments || [];

  // Deduplicate live/ongoing + enrolled sessions cleanly
  const ongoingIds = new Set(ongoingSessions.map((c) => c.id));
  const otherJoinedClassrooms = joinedClassrooms.filter((c) => !ongoingIds.has(c.id));

  const pendingAssignmentsCount = assignments.filter(
    (a) =>
      a.status === 'published' &&
      (!a.mySubmission || a.mySubmission.status === 'draft')
  ).length;
  const submittedAssignmentsCount = assignments.filter(
    (a) => a.mySubmission?.status === 'submitted' || a.mySubmission?.status === 'graded'
  ).length;
  const gradedList = assignments.filter((a) => a.mySubmission?.status === 'graded');
  const averageGradePct = gradedList.length
    ? Math.round(
        gradedList.reduce((acc, a) => {
          const score = a.mySubmission?.score ?? 0;
          return acc + (a.maxScore > 0 ? (score / a.maxScore) * 100 : 0);
        }, 0) / gradedList.length
      )
    : null;

  const filteredAssignments = assignments.filter((a) => {
    const subStatus = a.mySubmission?.status;
    if (assignmentFilter === 'todo') {
      return a.status === 'published' && (!subStatus || subStatus === 'draft');
    }
    if (assignmentFilter === 'submitted') {
      return subStatus === 'submitted';
    }
    if (assignmentFilter === 'graded') {
      return subStatus === 'graded';
    }
    return true;
  });

  const activeAssignment =
    assignments.find((a) => a.id === selectedAssignmentId) ||
    filteredAssignments[0] ||
    assignments[0] ||
    null;

  const activeDraft = activeAssignment
    ? draftById[activeAssignment.id] ?? {
        code: activeAssignment.mySubmission?.codeAnswer || activeAssignment.starterCode || '',
        written: activeAssignment.mySubmission?.content || '',
        notes: activeAssignment.mySubmission?.notes || '',
      }
    : { code: '', written: '', notes: '' };

  const draftCode = activeDraft.code;
  const draftWritten = activeDraft.written;
  const draftNotes = activeDraft.notes;

  const updateActiveDraft = (patch: Partial<{ code: string; written: string; notes: string }>) => {
    if (!activeAssignment) return;
    const id = activeAssignment.id;
    setDraftById((prev) => {
      const base = prev[id] ?? {
        code: activeAssignment.mySubmission?.codeAnswer || activeAssignment.starterCode || '',
        written: activeAssignment.mySubmission?.content || '',
        notes: activeAssignment.mySubmission?.notes || '',
      };
      return {
        ...prev,
        [id]: { ...base, ...patch },
      };
    });
  };

  const enterSessionWithJoin = async (rawCode: string, accessCode = '', roomTitle?: string) => {
    let cleanCode = rawCode.trim();
    if (!cleanCode) {
      setSessionError('Enter a classroom code or invitation token.');
      return;
    }
    // Support pasting full invite URLs cleanly
    if (cleanCode.includes('/join/')) {
      const idx = cleanCode.lastIndexOf('/join/');
      cleanCode = cleanCode.slice(idx + 6).split(/[?#]/)[0];
    }

    setJoiningSession(true);
    setSessionError(null);
    try {
      const res = await apiFetch<{
        classroomId: number;
        membershipStatus: string;
        classroomStatus: string;
      }>('/api/v1/join', {
        method: 'POST',
        body: JSON.stringify({ code: cleanCode, accessCode }),
      });

      await queryClient.invalidateQueries({ queryKey: ['student-classrooms'] });
      await queryClient.invalidateQueries({ queryKey: ['student-assignments'] });

      if (res.membershipStatus === 'pending') {
        setPendingSession({
          classroomId: res.classroomId,
          title: roomTitle || cleanCode,
          state: 'pending',
        });
        toast('Join request sent to the instructor.', 'info');
      } else if (res.classroomStatus === 'live' || res.classroomStatus === 'paused') {
        const target = `/studio/${res.classroomId}`;
        toast('Connecting to live classroom...', 'success');
        startNavigation('Opening live class studio...', target);
        router.push(target);
      } else {
        setPendingSession({
          classroomId: res.classroomId,
          title: roomTitle || cleanCode,
          state: 'waiting',
        });
        toast('Joined classroom waiting room.', 'success');
      }
      setPasscodePromptRoom(null);
      setCardPasscode('');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to log in to class session.';
      setSessionError(msg);
      toast(msg, 'error');
    } finally {
      setJoiningSession(false);
    }
  };

  const handleSessionFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await enterSessionWithJoin(sessionCode, sessionPasscode);
  };

  const handleDirectRoomEnter = async (room: StudentClassroom) => {
    if (room.membershipStatus === 'approved') {
      const target = `/studio/${room.id}`;
      startNavigation('Opening live studio...', target);
      router.push(target);
      return;
    }
    if (room.requiresAccessCode) {
      setPasscodePromptRoom(room);
      setCardPasscode('');
      return;
    }
    await enterSessionWithJoin(room.code, '', room.title);
  };

  const handleSaveOrSubmitAssignment = async (mode: 'draft' | 'submit') => {
    if (!activeAssignment) return;
    if (mode === 'submit' && !draftCode.trim() && !draftWritten.trim()) {
      toast('Enter your code or written solution before submitting.', 'error');
      return;
    }
    setSubmittingMode(mode);
    try {
      await apiFetch(`/api/v1/assignments/${activeAssignment.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          codeAnswer: draftCode,
          content: draftWritten,
          notes: draftNotes,
          mode,
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['student-assignments'] });
      setDraftById((prev) => {
        const next = { ...prev };
        delete next[activeAssignment.id];
        return next;
      });
      toast(
        mode === 'submit'
          ? `Submitted "${activeAssignment.title}" successfully.`
          : 'Assignment draft saved.',
        'success'
      );
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to save assignment.', 'error');
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleStudentReaction = async (
    type: 'like' | 'applause' | 'understanding' | 'clarification' | 'raise_hand'
  ) => {
    setSendingReaction(type);
    try {
      const parsedClassId = Number(questionClassroomId);
      const res = await apiFetch<{ active: boolean; type: string }>(
        '/api/v1/student/activity',
        {
          method: 'POST',
          body: JSON.stringify({
            kind: 'reaction',
            type,
            classroomId:
              Number.isInteger(parsedClassId) && parsedClassId > 0 ? parsedClassId : null,
          }),
        }
      );
      await queryClient.invalidateQueries({ queryKey: ['student-activity'] });
      if (type === 'like') {
        toast(res.active ? 'Liked! Sent to your instructor.' : 'Like removed.', 'success');
      } else if (type === 'raise_hand') {
        toast(res.active ? 'Hand raised!' : 'Hand lowered.', 'info');
      } else {
        toast('Reaction sent to your instructor!', 'success');
      }
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Unable to send reaction.', 'error');
    } finally {
      setSendingReaction(null);
    }
  };

  const handleAskInstructor = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = questionText.trim();
    if (trimmed.length < 2) {
      toast('Please enter your question before sending.', 'error');
      return;
    }
    setSendingQuestion(true);
    try {
      const parsedClassId = Number(questionClassroomId);
      await apiFetch('/api/v1/student/activity', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'question',
          body: trimmed,
          classroomId:
            Number.isInteger(parsedClassId) && parsedClassId > 0 ? parsedClassId : null,
        }),
      });
      setQuestionText('');
      await queryClient.invalidateQueries({ queryKey: ['student-activity'] });
      toast('Question sent directly to your instructor!', 'success');
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to send question.', 'error');
    } finally {
      setSendingQuestion(false);
    }
  };

  const studentDisplayName =
    user?.name && !/lead instructor|admin/i.test(user.name)
      ? user.name
      : user?.email?.split('@')[0] || 'Student';

  const myQuestions = activityData?.questions || [];
  const reactionCounts = activityData?.reactionCounts || {
    like: 0,
    applause: 0,
    understanding: 0,
    clarification: 0,
    raise_hand: 0,
  };
  const myActiveReactions = activityData?.myActiveReactions || [];

  const showSessionsSection = activeTab === 'overview' || activeTab === 'sessions';
  const showAssignmentsSection = activeTab === 'overview' || activeTab === 'assignments';
  const showSubmissionsSection = activeTab === 'submissions';

  return (
    <StudentShell
      activeTab={activeTab}
      onChangeTab={setActiveTab}
      pendingAssignmentsCount={pendingAssignmentsCount}
      liveSessionsCount={ongoingSessions.length}
    >
      <div className="space-y-8">
        {/* Welcome Header & Metric Summary */}
        <FastScrollReveal className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div>
            <p className="text-xs font-medium text-[#8B7CFF] flex items-center gap-2">
              <span>Student Dashboard · {studentDisplayName}</span>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#35C98A]">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    studentWsConnected ? 'bg-[#35C98A] animate-pulse' : 'bg-[#71727F]'
                  }`}
                />
                <span>{studentWsConnected ? 'Live Sync' : 'Connecting...'}</span>
              </span>
            </p>
            <FastScrollText
              as="h1"
              className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-[#F5F5F7]"
            >
              Join live lessons &amp; submit your assignments
            </FastScrollText>
            <FastScrollText as="p" delay={0.02} className="mt-1.5 text-sm text-[#A0A1AD]">
              Log in to an ongoing instructor session to watch real-time coding, or work through and
              submit assigned tasks below.
            </FastScrollText>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0">
            <div className="rounded-xl bg-[#14151B] border border-white/[0.06] px-4 py-3">
              <p className="text-[11px] text-[#71727F]">Ongoing Live</p>
              <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-[#35C98A]">
                {ongoingSessions.length}
              </p>
            </div>
            <div className="rounded-xl bg-[#14151B] border border-white/[0.06] px-4 py-3">
              <p className="text-[11px] text-[#71727F]">To Do</p>
              <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-[#F5B942]">
                {pendingAssignmentsCount}
              </p>
            </div>
            <div className="rounded-xl bg-[#14151B] border border-white/[0.06] px-4 py-3">
              <p className="text-[11px] text-[#71727F]">Submitted</p>
              <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-[#F5F5F7]">
                {submittedAssignmentsCount}
              </p>
            </div>
            <div className="rounded-xl bg-[#14151B] border border-white/[0.06] px-4 py-3">
              <p className="text-[11px] text-[#71727F]">Avg Score</p>
              <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-[#8B7CFF]">
                {averageGradePct !== null ? `${averageGradePct}%` : '—'}
              </p>
            </div>
          </div>
        </FastScrollReveal>

        {/* SECTION 1: LOG IN TO AN ONGOING CLASS SESSION */}
        {showSessionsSection && (
          <section aria-label="Live class session login" className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Session Login Form */}
              <FastScrollReveal className="lg:col-span-5 rounded-2xl bg-[#14151B] border border-white/[0.07] p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#8B7CFF]/15 text-[#8B7CFF] flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-[#F5F5F7]">
                      Log In to a Class Session
                    </h2>
                    <p className="text-xs text-[#71727F]">
                      Enter the class code or invitation link from your instructor
                    </p>
                  </div>
                </div>

                {sessionError && (
                  <div className="rounded-xl bg-[#F06C79]/12 px-3.5 py-2.5 text-xs text-[#F06C79]">
                    {sessionError}
                  </div>
                )}

                {pendingSession && (
                  <div className="rounded-xl bg-[#8B7CFF]/12 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F5F7]">
                      <PieBurstLoader size={16} />
                      <span>
                        {pendingSession.state === 'pending'
                          ? `Waiting for instructor approval · ${pendingSession.title}`
                          : `Admitted to ${pendingSession.title} · Waiting for instructor to go live`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const target = `/studio/${pendingSession.classroomId}`;
                        startNavigation('Opening classroom...', target);
                        router.push(target);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8B7CFF] hover:underline"
                    >
                      <span>Open Classroom Studio Now</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <form onSubmit={handleSessionFormSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
                      Class Code or Invite Link
                    </label>
                    <input
                      type="text"
                      required
                      value={sessionCode}
                      onChange={(e) => setSessionCode(e.target.value)}
                      placeholder="e.g. VCS-A1B2C3 or /join/token"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] border border-white/[0.06] text-sm font-mono text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                    />
                  </div>

                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
                      <Lock className="w-3.5 h-3.5 text-[#71727F]" />
                      <span>Session Passcode (if required)</span>
                    </label>
                    <input
                      type="password"
                      value={sessionPasscode}
                      onChange={(e) => setSessionPasscode(e.target.value)}
                      placeholder="Optional passcode"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] border border-white/[0.06] text-sm font-mono text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={joiningSession || !sessionCode.trim()}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                  >
                    {joiningSession ? (
                      <PieBurstLoader size={18} baseColor="#0E0F13" accentColor="#22232D" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    <span>Join &amp; Watch Live Session</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              </FastScrollReveal>

              {/* Ongoing & Enrolled Live Sessions Panel */}
              <FastScrollReveal
                delay={0.02}
                className="lg:col-span-7 rounded-2xl bg-[#14151B] border border-white/[0.07] p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Radio className="w-4 h-4 text-[#35C98A]" />
                    <h2 className="text-base font-semibold text-[#F5F5F7]">
                      Ongoing &amp; Enrolled Class Sessions
                    </h2>
                  </div>
                  <span className="text-xs font-mono text-[#71727F]">
                    {ongoingSessions.length} live now
                  </span>
                </div>

                {clsLoading ? (
                  <PieBurstScreen label="Checking live sessions..." />
                ) : ongoingSessions.length === 0 && otherJoinedClassrooms.length === 0 ? (
                  <div className="rounded-xl bg-[#0E0F13] p-8 text-center space-y-2">
                    <Radio className="w-6 h-6 text-[#71727F] mx-auto" />
                    <p className="text-sm font-medium text-[#F5F5F7]">
                      No ongoing class sessions at the moment
                    </p>
                    <p className="text-xs text-[#71727F] max-w-md mx-auto">
                      When the instructor starts a live class, it appears here automatically — or
                      enter your classroom code in the form on the left.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {ongoingSessions.map((cls) => (
                      <div
                        key={`live-${cls.id}`}
                        className="rounded-xl bg-[#0E0F13] border border-[#35C98A]/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#35C98A]">
                              <span className="w-2 h-2 rounded-full bg-[#35C98A] animate-pulse" />
                              {cls.status === 'live' ? 'LIVE NOW' : 'PAUSED'}
                            </span>
                            <span className="text-[#71727F]">·</span>
                            <span className="font-mono text-[#A0A1AD]">{cls.code}</span>
                            <span className="text-[#71727F]">·</span>
                            <span className="text-[#A0A1AD]">{cls.language}</span>
                          </div>
                          <h3 className="text-sm font-semibold text-[#F5F5F7] truncate">
                            {cls.title}
                          </h3>
                          <p className="text-xs text-[#71727F] truncate">
                            Instructor: {cls.instructorName}
                            {cls.requiresAccessCode && cls.membershipStatus !== 'approved'
                              ? ' · Passcode required'
                              : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDirectRoomEnter(cls)}
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#35C98A] hover:bg-[#46D89A] text-[#0E0F13] text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>
                            {cls.membershipStatus === 'approved'
                              ? 'Watch Live Session'
                              : 'Log In & Watch'}
                          </span>
                        </button>
                      </div>
                    ))}

                    {otherJoinedClassrooms.map((cls) => (
                      <div
                        key={`joined-${cls.id}`}
                        className="rounded-xl bg-[#0E0F13] border border-white/[0.05] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#71727F]">
                            <span className="capitalize font-medium text-[#A0A1AD]">
                              {cls.status}
                            </span>
                            <span>·</span>
                            <span className="font-mono">{cls.code}</span>
                            <span>·</span>
                            <span>{cls.language}</span>
                          </div>
                          <h3 className="text-sm font-semibold text-[#F5F5F7] truncate">
                            {cls.title}
                          </h3>
                          <p className="text-xs text-[#71727F] truncate">
                            Instructor: {cls.instructorName} · Membership:{' '}
                            <span className="capitalize">{cls.membershipStatus || 'enrolled'}</span>
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDirectRoomEnter(cls)}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-[#F5F5F7] text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
                        >
                          <Code2 className="w-3.5 h-3.5 text-[#8B7CFF]" />
                          <span>Open Classroom</span>
                        </button>
                      </div>
                    ))}

                    {passcodePromptRoom && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          enterSessionWithJoin(
                            passcodePromptRoom.code,
                            cardPasscode,
                            passcodePromptRoom.title
                          );
                        }}
                        className="rounded-xl bg-[#1B1C24] border border-[#8B7CFF]/30 p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-[#F5F5F7] truncate">
                            Enter passcode for {passcodePromptRoom.title}
                          </p>
                          <input
                            type="password"
                            required
                            autoFocus
                            value={cardPasscode}
                            onChange={(e) => setCardPasscode(e.target.value)}
                            placeholder="Session passcode"
                            className="mt-2 w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0E0F13] text-xs font-mono text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                          />
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPasscodePromptRoom(null)}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#101116] text-xs text-[#A0A1AD]"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={joiningSession}
                            className="min-h-[40px] px-4 py-1.5 rounded-lg bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold"
                          >
                            Enter
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {discoverClassrooms.length > 0 && activeTab === 'sessions' && (
                  <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
                    <p className="text-xs font-medium text-[#A0A1AD]">Public Classrooms</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {discoverClassrooms.slice(0, 4).map((cls) => (
                        <div
                          key={cls.id}
                          className="rounded-xl bg-[#0E0F13] p-3.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#F5F5F7] truncate">
                              {cls.title}
                            </p>
                            <p className="text-[11px] font-mono text-[#71727F] truncate">
                              {cls.code} · {cls.language}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDirectRoomEnter(cls)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#1B1C24] hover:bg-[#22232D] text-xs font-medium text-[#8B7CFF] shrink-0"
                          >
                            Join
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </FastScrollReveal>
            </div>
          </section>
        )}

        {/* SECTION 1B: ASK INSTRUCTOR & LIVE REACTIONS (Synced directly to Admin Dashboard) */}
        {activeTab === 'overview' && (
          <section aria-label="Ask instructor and live reactions" className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Reactions + Ask Question Form */}
            <FastScrollReveal className="lg:col-span-6 rounded-2xl bg-[#14151B] border border-white/[0.07] p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#35C98A]/15 text-[#35C98A] flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-[#F5F5F7]">
                      Ask Instructor &amp; Live Reactions
                    </h2>
                    <p className="text-xs text-[#71727F]">
                      Questions and likes sync directly to the instructor dashboard with your name tag
                    </p>
                  </div>
                </div>
              </div>

              {/* Quick Like & Classroom Reactions */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#A0A1AD]">Quick Reactions</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={sendingReaction !== null}
                    onClick={() => handleStudentReaction('like')}
                    className={`min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                      myActiveReactions.includes('like')
                        ? 'bg-[#8B7CFF] text-[#0E0F13]'
                        : 'bg-[#1B1C24] hover:bg-[#22232D] text-[#F5F5F7]'
                    }`}
                  >
                    <ThumbsUp className="w-4 h-4" />
                    <span>{myActiveReactions.includes('like') ? 'Liked' : 'Like'}</span>
                    <span className="font-mono tabular-nums text-[11px] opacity-85">
                      {reactionCounts.like ?? 0}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={sendingReaction !== null}
                    onClick={() => handleStudentReaction('applause')}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-[#35C98A] text-xs font-medium transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Applause</span>
                    {(reactionCounts.applause ?? 0) > 0 && (
                      <span className="font-mono tabular-nums text-[11px]">
                        {reactionCounts.applause}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={sendingReaction !== null}
                    onClick={() => handleStudentReaction('understanding')}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-[#F5F5F7] text-xs font-medium transition-colors"
                  >
                    <Lightbulb className="w-3.5 h-3.5 text-[#35C98A]" />
                    <span>Understand</span>
                  </button>

                  <button
                    type="button"
                    disabled={sendingReaction !== null}
                    onClick={() => handleStudentReaction('raise_hand')}
                    className={`min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                      myActiveReactions.includes('raise_hand')
                        ? 'bg-[#F5B942]/20 text-[#F5B942]'
                        : 'bg-[#1B1C24] hover:bg-[#22232D] text-[#F5B942]'
                    }`}
                  >
                    <Hand className="w-3.5 h-3.5" />
                    <span>{myActiveReactions.includes('raise_hand') ? 'Hand Raised' : 'Raise Hand'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={sendingReaction !== null}
                    onClick={() => handleStudentReaction('clarification')}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-[#A0A1AD] hover:text-[#F5F5F7] text-xs font-medium transition-colors"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-[#F5B942]" />
                    <span>Need Help</span>
                  </button>
                </div>
              </div>

              {/* Ask a Question Form */}
              <form onSubmit={handleAskInstructor} className="space-y-3 pt-2 border-t border-white/[0.06]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[#A0A1AD]">
                    Ask Your Instructor a Question
                  </label>
                  {joinedClassrooms.length > 0 && (
                    <select
                      value={questionClassroomId}
                      onChange={(e) => setQuestionClassroomId(e.target.value)}
                      aria-label="Select classroom for question"
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0E0F13] border border-white/[0.06] text-xs text-[#A0A1AD] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                    >
                      <option value="">General Dashboard</option>
                      {joinedClassrooms.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.title} ({c.code})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <textarea
                  rows={3}
                  required
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  placeholder="Type your question for the instructor..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0E0F13] border border-white/[0.06] text-xs sm:text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                />

                <button
                  type="submit"
                  disabled={sendingQuestion || questionText.trim().length < 2}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  {sendingQuestion ? (
                    <PieBurstLoader size={16} baseColor="#0E0F13" accentColor="#22232D" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Send Question to Instructor</span>
                </button>
              </form>
            </FastScrollReveal>

            {/* Student's Questions & Instructor Replies Thread */}
            <FastScrollReveal
              delay={0.02}
              className="lg:col-span-6 rounded-2xl bg-[#14151B] border border-white/[0.07] p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[#F5F5F7] flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-[#8B7CFF]" />
                  <span>Your Questions &amp; Replies</span>
                </h2>
                <span className="text-xs font-mono text-[#71727F]">
                  {myQuestions.length} asked
                </span>
              </div>

              {myQuestions.length === 0 ? (
                <div className="rounded-xl bg-[#0E0F13] p-8 text-center space-y-1.5">
                  <HelpCircle className="w-6 h-6 text-[#71727F] mx-auto" />
                  <p className="text-sm font-medium text-[#F5F5F7]">No questions asked yet</p>
                  <p className="text-xs text-[#71727F]">
                    Submit a question on the left and your instructor&apos;s answer will appear here
                    immediately.
                  </p>
                </div>
              ) : (
                <div className="max-h-[340px] overflow-y-auto space-y-3 pr-1">
                  {myQuestions.map((q) => {
                    const answered =
                      q.status === 'answered' ||
                      Boolean(q.responseText) ||
                      q.replies.length > 0;
                    return (
                      <div
                        key={q.id}
                        className="rounded-xl bg-[#0E0F13] border border-white/[0.05] p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono text-[#71727F]">
                            {q.classroomTitle || 'Student Dashboard'} ·{' '}
                            {new Date(q.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          <span
                            className={`font-semibold ${
                              answered ? 'text-[#35C98A]' : 'text-[#F5B942]'
                            }`}
                          >
                            {answered ? 'Answered' : 'Pending'}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-[#F5F5F7] leading-relaxed">
                          {q.body || q.title}
                        </p>

                        {q.replies.length > 0 ? (
                          <div className="space-y-1.5 pt-1">
                            {q.replies.map((rep) => (
                              <div
                                key={rep.id}
                                className="rounded-lg bg-[#14151B] border border-[#35C98A]/20 px-3 py-2 text-xs space-y-0.5"
                              >
                                <p className="text-[11px] font-semibold text-[#35C98A]">
                                  {rep.authorName}
                                </p>
                                <p className="text-[#E6E7EE] leading-relaxed">{rep.body}</p>
                              </div>
                            ))}
                          </div>
                        ) : q.responseText ? (
                          <div className="rounded-lg bg-[#14151B] border border-[#35C98A]/20 px-3 py-2 text-xs space-y-0.5">
                            <p className="text-[11px] font-semibold text-[#35C98A]">
                              Instructor Response
                            </p>
                            <p className="text-[#E6E7EE] leading-relaxed">{q.responseText}</p>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </FastScrollReveal>
          </section>
        )}

        {/* SECTION 2: ASSIGNMENTS GIVEN — VIEW, DO & SUBMIT */}
        {showAssignmentsSection && (
          <section aria-label="Assignments workspace" className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <FastScrollText as="h2" className="text-lg font-semibold text-[#F5F5F7] flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#8B7CFF]" />
                  <span>Assignments Given</span>
                </FastScrollText>
                <p className="text-xs text-[#71727F] mt-0.5">
                  Select an assignment to read instructions, write your solution, and submit for grading.
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#14151B] border border-white/[0.06] overflow-x-auto">
                {(
                  [
                    { key: 'all', label: 'All' },
                    { key: 'todo', label: 'To Do' },
                    { key: 'submitted', label: 'Submitted' },
                    { key: 'graded', label: 'Graded' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setAssignmentFilter(f.key)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      assignmentFilter === f.key
                        ? 'bg-[#22232D] text-[#F5F5F7]'
                        : 'text-[#71727F] hover:text-[#A0A1AD]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {assignLoading ? (
              <PieBurstScreen label="Loading assignments..." />
            ) : assignments.length === 0 ? (
              <div className="rounded-2xl bg-[#14151B] border border-white/[0.06] p-10 text-center space-y-2">
                <BookOpen className="w-7 h-7 text-[#8B7CFF] mx-auto" />
                <p className="text-sm font-semibold text-[#F5F5F7]">No assignments given yet</p>
                <p className="text-xs text-[#71727F] max-w-md mx-auto">
                  When your instructor creates and publishes an assignment, it will appear here so
                  you can complete and submit it directly.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Assignment Queue */}
                <div className="lg:col-span-5 space-y-2.5">
                  {filteredAssignments.length === 0 ? (
                    <div className="rounded-2xl bg-[#14151B] p-6 text-center text-xs text-[#71727F]">
                      No assignments match this filter.
                    </div>
                  ) : (
                    filteredAssignments.map((item) => {
                      const isSelected = activeAssignment?.id === item.id;
                      const sub = item.mySubmission;
                      const statusText =
                        sub?.status === 'graded'
                          ? `Graded · ${sub.score}/${item.maxScore}`
                          : sub?.status === 'submitted'
                          ? 'Submitted'
                          : sub?.status === 'draft'
                          ? 'Draft saved'
                          : item.status === 'closed'
                          ? 'Closed'
                          : 'Pending';

                      const statusColor =
                        sub?.status === 'graded'
                          ? 'text-[#35C98A]'
                          : sub?.status === 'submitted'
                          ? 'text-[#8B7CFF]'
                          : sub?.status === 'draft'
                          ? 'text-[#F5B942]'
                          : item.status === 'closed'
                          ? 'text-[#71727F]'
                          : 'text-[#F5B942]';

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedAssignmentId(item.id)}
                          className={`w-full text-left rounded-2xl p-4 transition-colors border ${
                            isSelected
                              ? 'bg-[#1B1C24] border-[#8B7CFF]/45'
                              : 'bg-[#14151B] border-white/[0.06] hover:bg-[#171820]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-mono text-[#71727F] truncate">
                              {item.language} · {item.assignmentType}
                              {item.classroomCode ? ` · ${item.classroomCode}` : ''}
                            </span>
                            <span className={`font-semibold shrink-0 ${statusColor}`}>
                              {statusText}
                            </span>
                          </div>
                          <h3 className="mt-1.5 text-sm font-semibold text-[#F5F5F7] line-clamp-1">
                            {item.title}
                          </h3>
                          {item.description && (
                            <p className="mt-1 text-xs text-[#A0A1AD] line-clamp-2">
                              {item.description}
                            </p>
                          )}
                          <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#71727F] font-mono tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatDueDate(item.dueAt)}
                            </span>
                            <span>{item.maxScore} pts</span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Interactive Do & Submit Assignment Workbench */}
                <div className="lg:col-span-7 rounded-2xl bg-[#14151B] border border-white/[0.07] p-5 sm:p-6 space-y-5">
                  {!activeAssignment ? (
                    <p className="text-xs text-[#71727F] py-8 text-center">
                      Select an assignment from the list to view instructions and submit your work.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-white/[0.06]">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#71727F]">
                            <span className="font-medium text-[#8B7CFF]">
                              {activeAssignment.language}
                            </span>
                            <span>·</span>
                            <span className="capitalize">{activeAssignment.assignmentType}</span>
                            {activeAssignment.classroomTitle && (
                              <>
                                <span>·</span>
                                <span>{activeAssignment.classroomTitle}</span>
                              </>
                            )}
                          </div>
                          <h3 className="text-lg sm:text-xl font-semibold text-[#F5F5F7]">
                            {activeAssignment.title}
                          </h3>
                          <p className="text-xs text-[#71727F]">
                            Assigned by {activeAssignment.instructorName} · Due{' '}
                            {formatDueDate(activeAssignment.dueAt)} · Max{' '}
                            <span className="font-mono text-[#F5F5F7]">
                              {activeAssignment.maxScore}
                            </span>{' '}
                            pts
                          </p>
                        </div>

                        {activeAssignment.mySubmission?.status === 'graded' ? (
                          <div className="rounded-xl bg-[#35C98A]/12 px-3.5 py-2 text-right shrink-0">
                            <p className="text-[11px] text-[#35C98A] font-medium">Graded Score</p>
                            <p className="text-lg font-bold font-mono tabular-nums text-[#35C98A]">
                              {activeAssignment.mySubmission.score} / {activeAssignment.maxScore}
                            </p>
                          </div>
                        ) : activeAssignment.mySubmission?.status === 'submitted' ? (
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#35C98A] shrink-0">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Submitted</span>
                          </div>
                        ) : null}
                      </div>

                      {/* Instructions */}
                      <div className="rounded-xl bg-[#0E0F13] border border-white/[0.05] p-4 space-y-1.5">
                        <p className="text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-[#8B7CFF]" />
                          <span>Instructions</span>
                        </p>
                        <p className="text-xs sm:text-sm text-[#D6D7E2] whitespace-pre-wrap leading-relaxed">
                          {activeAssignment.instructions}
                        </p>
                      </div>

                      {/* Instructor Feedback (if graded) */}
                      {activeAssignment.mySubmission?.status === 'graded' &&
                        activeAssignment.mySubmission.feedback && (
                          <div className="rounded-xl bg-[#35C98A]/10 border border-[#35C98A]/20 p-4 space-y-1">
                            <p className="text-xs font-semibold text-[#35C98A] flex items-center gap-1.5">
                              <Award className="w-3.5 h-3.5" />
                              <span>Instructor Feedback</span>
                            </p>
                            <p className="text-xs text-[#F5F5F7] whitespace-pre-wrap leading-relaxed">
                              {activeAssignment.mySubmission.feedback}
                            </p>
                          </div>
                        )}

                      {/* Code Workspace (for coding/project or optional snippet) */}
                      {(activeAssignment.assignmentType !== 'written' ||
                        activeAssignment.starterCode.trim().length > 0) && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-medium text-[#A0A1AD] flex items-center gap-1.5">
                              <Code2 className="w-3.5 h-3.5 text-[#8B7CFF]" />
                              <span>Code Solution ({activeAssignment.language})</span>
                            </label>
                            {activeAssignment.starterCode && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateActiveDraft({ code: activeAssignment.starterCode })
                                }
                                className="inline-flex items-center gap-1 text-[11px] text-[#8B7CFF] hover:underline"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Reset to Starter Code</span>
                              </button>
                            )}
                          </div>
                          <textarea
                            rows={10}
                            value={draftCode}
                            onChange={(e) => updateActiveDraft({ code: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Tab') {
                                e.preventDefault();
                                const target = e.currentTarget;
                                const start = target.selectionStart;
                                const end = target.selectionEnd;
                                const nextVal = `${draftCode.slice(0, start)}  ${draftCode.slice(end)}`;
                                updateActiveDraft({ code: nextVal });
                                requestAnimationFrame(() => {
                                  target.selectionStart = target.selectionEnd = start + 2;
                                });
                              }
                            }}
                            disabled={activeAssignment.status === 'closed'}
                            placeholder="// Write your code solution here..."
                            spellCheck={false}
                            className="w-full px-4 py-3 rounded-xl bg-[#0E0F13] border border-white/[0.06] font-mono text-xs sm:text-[13px] leading-relaxed text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60 disabled:opacity-60"
                          />
                        </div>
                      )}

                      {/* Written Response */}
                      <div className="space-y-2">
                        <label className="block text-xs font-medium text-[#A0A1AD]">
                          {activeAssignment.assignmentType === 'written'
                            ? 'Your Written Response'
                            : 'Explanation / Summary of Solution'}
                        </label>
                        <textarea
                          rows={activeAssignment.assignmentType === 'written' ? 7 : 3}
                          value={draftWritten}
                          onChange={(e) => updateActiveDraft({ written: e.target.value })}
                          disabled={activeAssignment.status === 'closed'}
                          placeholder={
                            activeAssignment.assignmentType === 'written'
                              ? 'Write your complete answer here...'
                              : 'Explain your approach or output (optional if submitting code)...'
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0E0F13] border border-white/[0.06] text-xs sm:text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60 disabled:opacity-60"
                        />
                      </div>

                      {/* Notes / Link */}
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-[#A0A1AD]">
                          Additional Notes (optional)
                        </label>
                        <input
                          type="text"
                          value={draftNotes}
                          onChange={(e) => updateActiveDraft({ notes: e.target.value })}
                          disabled={activeAssignment.status === 'closed'}
                          placeholder="Questions or notes for your instructor"
                          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0E0F13] border border-white/[0.06] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60 disabled:opacity-60"
                        />
                      </div>

                      {/* Footer Action Bar */}
                      <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <span className="text-[11px] font-mono text-[#71727F]">
                          {activeAssignment.mySubmission?.submittedAt
                            ? `Submitted ${new Date(
                                activeAssignment.mySubmission.submittedAt
                              ).toLocaleString()}`
                            : activeAssignment.mySubmission?.status === 'draft'
                            ? 'Draft saved locally & in cloud'
                            : 'Not submitted yet'}
                        </span>

                        {activeAssignment.status !== 'closed' && (
                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              disabled={submittingMode !== null}
                              onClick={() => handleSaveOrSubmitAssignment('draft')}
                              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-xs font-medium text-[#F5F5F7] inline-flex items-center gap-1.5 disabled:opacity-60"
                            >
                              {submittingMode === 'draft' ? (
                                <PieBurstLoader size={16} />
                              ) : (
                                <Save className="w-3.5 h-3.5 text-[#8B7CFF]" />
                              )}
                              <span>Save Draft</span>
                            </button>

                            <button
                              type="button"
                              disabled={submittingMode !== null}
                              onClick={() => handleSaveOrSubmitAssignment('submit')}
                              className="min-h-[42px] px-5 py-2 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
                            >
                              {submittingMode === 'submit' ? (
                                <PieBurstLoader
                                  size={16}
                                  baseColor="#0E0F13"
                                  accentColor="#22232D"
                                />
                              ) : (
                                <Send className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {activeAssignment.mySubmission?.status === 'submitted'
                                  ? 'Update Submission'
                                  : 'Submit Assignment'}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* SECTION 3: SUBMISSIONS & GRADES HISTORY */}
        {showSubmissionsSection && (
          <section aria-label="Submitted assignments" className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#F5F5F7] flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-[#8B7CFF]" />
                  <span>Submitted Assignments &amp; Grades</span>
                </h2>
                <p className="text-xs text-[#71727F] mt-0.5">
                  Review your submitted work, timestamps, and instructor grading feedback.
                </p>
              </div>
            </div>

            {assignments.filter((a) => a.mySubmission).length === 0 ? (
              <div className="rounded-2xl bg-[#14151B] border border-white/[0.06] p-10 text-center space-y-2">
                <Sparkles className="w-6 h-6 text-[#8B7CFF] mx-auto" />
                <p className="text-sm font-medium text-[#F5F5F7]">No submissions recorded yet</p>
                <p className="text-xs text-[#71727F]">
                  Open the Assignments tab to complete and submit an assignment.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {assignments
                  .filter((a) => a.mySubmission)
                  .map((a) => {
                    const sub = a.mySubmission!;
                    return (
                      <div
                        key={a.id}
                        className="rounded-2xl bg-[#14151B] border border-white/[0.06] p-5 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[11px] font-mono text-[#71727F]">
                              {a.language} · {a.classroomTitle || 'General'}
                            </p>
                            <h3 className="mt-1 text-sm font-semibold text-[#F5F5F7] truncate">
                              {a.title}
                            </h3>
                          </div>
                          <span
                            className={`text-xs font-semibold shrink-0 ${
                              sub.status === 'graded'
                                ? 'text-[#35C98A]'
                                : sub.status === 'submitted'
                                ? 'text-[#8B7CFF]'
                                : 'text-[#F5B942]'
                            }`}
                          >
                            {sub.status === 'graded'
                              ? `${sub.score}/${a.maxScore}`
                              : sub.status === 'submitted'
                              ? 'Submitted'
                              : 'Draft'}
                          </span>
                        </div>

                        {sub.feedback && (
                          <div className="rounded-xl bg-[#0E0F13] p-3 text-xs text-[#A0A1AD]">
                            <span className="font-semibold text-[#35C98A]">Feedback: </span>
                            {sub.feedback}
                          </div>
                        )}

                        <div className="flex items-center justify-between pt-1 text-xs">
                          <span className="font-mono text-[11px] text-[#71727F]">
                            {sub.submittedAt
                              ? `Submitted ${new Date(sub.submittedAt).toLocaleString()}`
                              : `Updated ${new Date(sub.updatedAt).toLocaleString()}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedAssignmentId(a.id);
                              setActiveTab('assignments');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#8B7CFF] hover:underline"
                          >
                            <span>Open Work</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </section>
        )}
      </div>
    </StudentShell>
  );
}

export default function StudentDashboardPage() {
  return (
    <Suspense fallback={<PieBurstScreen fullViewport label="Loading student dashboard..." />}>
      <StudentDashboardContent />
    </Suspense>
  );
}
