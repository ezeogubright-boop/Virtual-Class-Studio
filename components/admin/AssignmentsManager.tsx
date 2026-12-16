// components/admin/AssignmentsManager.tsx
'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Code2,
  Plus,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch } from '@/src/lib/api-client';
import { useAuth } from '@/components/Providers';
import { PieBurstLoader, PieBurstScreen } from '@/components/PieBurstLoader';

export interface AdminAssignmentSubmission {
  id: number;
  assignmentId: number;
  studentId: number;
  studentName: string;
  studentEmail: string;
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

export interface AdminAssignmentItem {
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
  status: 'published' | 'draft' | 'closed';
  createdAt: string;
  submissions: AdminAssignmentSubmission[];
}

interface ClassroomOption {
  id: number;
  title: string;
  code: string;
}

export function AssignmentsManager() {
  const { user, toast } = useAuth();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [assignmentType, setAssignmentType] = useState<'coding' | 'written' | 'project'>('coding');
  const [language, setLanguage] = useState('JavaScript');
  const [classroomId, setClassroomId] = useState<string>('');
  const [dueAt, setDueAt] = useState('');
  const [maxScore, setMaxScore] = useState(100);
  const [starterCode, setStarterCode] = useState('');
  const [creating, setCreating] = useState(false);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [gradeDrafts, setGradeDrafts] = useState<
    Record<number, { score: string; feedback: string }>
  >({});
  const [gradingId, setGradingId] = useState<number | null>(null);

  const { data: assignData, isLoading } = useQuery({
    queryKey: ['admin-assignments'],
    queryFn: () =>
      apiFetch<{
        isInstructor: boolean;
        summary?: {
          totalAssignments: number;
          totalSubmissions: number;
          pendingGrading: number;
        };
        assignments: AdminAssignmentItem[];
      }>('/api/v1/assignments'),
    enabled: Boolean(user),
  });

  const { data: clsData } = useQuery({
    queryKey: ['classrooms'],
    queryFn: () => apiFetch<{ classrooms: ClassroomOption[] }>('/api/v1/classrooms'),
    enabled: Boolean(user),
  });

  const assignments = assignData?.assignments || [];
  const classrooms = clsData?.classrooms || [];
  const activeAssignment =
    assignments.find((a) => a.id === selectedId) || assignments[0] || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !instructions.trim()) {
      toast('Enter assignment title and instructions.', 'error');
      return;
    }
    setCreating(true);
    try {
      const res = await apiFetch<{ assignment: AdminAssignmentItem }>('/api/v1/assignments', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          instructions: instructions.trim(),
          assignmentType,
          language,
          classroomId: classroomId ? Number(classroomId) : null,
          dueAt: dueAt || null,
          maxScore: Number(maxScore) || 100,
          starterCode,
          status: 'published',
        }),
      });
      toast('Assignment published to student dashboard.', 'success');
      setTitle('');
      setDescription('');
      setInstructions('');
      setStarterCode('');
      setDueAt('');
      setSelectedId(res.assignment.id);
      await queryClient.invalidateQueries({ queryKey: ['admin-assignments'] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to publish assignment.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleStatusToggle = async (item: AdminAssignmentItem) => {
    const nextStatus = item.status === 'closed' ? 'published' : 'closed';
    try {
      await apiFetch(`/api/v1/assignments/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'update', status: nextStatus }),
      });
      toast(`Assignment ${nextStatus === 'closed' ? 'closed' : 'reopened'}.`, 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin-assignments'] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/v1/assignments/${id}`, { method: 'DELETE' });
      toast('Assignment deleted.', 'info');
      if (selectedId === id) setSelectedId(null);
      await queryClient.invalidateQueries({ queryKey: ['admin-assignments'] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const handleGrade = async (assignmentId: number, sub: AdminAssignmentSubmission, max: number) => {
    const draft = gradeDrafts[sub.id] ?? {
      score: sub.score !== null ? String(sub.score) : String(max),
      feedback: sub.feedback || '',
    };
    const numericScore = Number(draft.score);
    if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > max) {
      toast(`Score must be between 0 and ${max}.`, 'error');
      return;
    }
    setGradingId(sub.id);
    try {
      await apiFetch(`/api/v1/assignments/${assignmentId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'grade',
          submissionId: sub.id,
          score: Math.round(numericScore),
          feedback: draft.feedback.trim(),
        }),
      });
      toast(`Graded ${sub.studentName}'s submission.`, 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin-assignments'] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Grading failed.', 'error');
    } finally {
      setGradingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Create Assignment Card */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl bg-[#14151B] border border-white/[0.06] p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#8B7CFF]" />
            <h3 className="text-sm sm:text-base font-semibold text-[#F5F5F7]">
              Give New Assignment
            </h3>
          </div>
          <span className="text-[11px] text-[#71727F]">
            Appears immediately on Student Dashboards
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
          <div className="md:col-span-2">
            <label className="block text-[#A0A1AD] font-medium mb-1.5">Assignment Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Build a Responsive Counter Component"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>

          <div>
            <label className="block text-[#A0A1AD] font-medium mb-1.5">Type</label>
            <select
              value={assignmentType}
              onChange={(e) =>
                setAssignmentType(e.target.value as 'coding' | 'written' | 'project')
              }
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#101116] text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            >
              <option value="coding">Coding Exercise</option>
              <option value="written">Written Response</option>
              <option value="project">Project Task</option>
            </select>
          </div>

          <div>
            <label className="block text-[#A0A1AD] font-medium mb-1.5">Language / Topic</label>
            <input
              type="text"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              placeholder="JavaScript / Python / General"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#101116] text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[#A0A1AD] font-medium mb-1.5">
              Target Classroom (optional)
            </label>
            <select
              value={classroomId}
              onChange={(e) => setClassroomId(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#101116] text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            >
              <option value="">All Registered Students</option>
              {classrooms.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.title} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[#A0A1AD] font-medium mb-1.5">Due Date (optional)</label>
            <input
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#101116] text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>

          <div>
            <label className="block text-[#A0A1AD] font-medium mb-1.5">Max Score</label>
            <input
              type="number"
              min={1}
              max={1000}
              value={maxScore}
              onChange={(e) => setMaxScore(Number(e.target.value))}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#101116] font-mono text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>

          <div className="md:col-span-2 lg:col-span-4">
            <label className="block text-[#A0A1AD] font-medium mb-1.5">Short Summary</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="One-line overview shown in the student assignment queue"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#101116] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[#A0A1AD] font-medium mb-1.5">
              Detailed Assignment Instructions
            </label>
            <textarea
              rows={4}
              required
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Describe requirements, test expectations, and what students need to submit..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#101116] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[#A0A1AD] font-medium mb-1.5">
              Starter Code (optional)
            </label>
            <textarea
              rows={4}
              value={starterCode}
              onChange={(e) => setStarterCode(e.target.value)}
              placeholder="// Optional starter template provided to students"
              spellCheck={false}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#101116] font-mono text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-xs font-semibold disabled:opacity-60"
          >
            {creating ? (
              <PieBurstLoader size={16} baseColor="#0E0F13" accentColor="#22232D" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>Publish Assignment</span>
          </button>
        </div>
      </form>

      {/* Given Assignments & Submissions Review */}
      {isLoading ? (
        <PieBurstScreen label="Loading assignments and submissions..." />
      ) : assignments.length === 0 ? (
        <div className="rounded-2xl bg-[#14151B] border border-white/[0.06] p-10 text-center space-y-2">
          <ClipboardList className="w-6 h-6 text-[#8B7CFF] mx-auto" />
          <p className="text-sm font-medium text-[#F5F5F7]">No assignments published yet</p>
          <p className="text-xs text-[#71727F]">
            Publish an assignment above so students can complete and submit it from their Student
            Dashboard.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Published Assignments List */}
          <div className="lg:col-span-5 space-y-3">
            {assignments.map((item) => {
              const isSelected = activeAssignment?.id === item.id;
              const submittedCount = item.submissions.filter(
                (s) => s.status === 'submitted' || s.status === 'graded'
              ).length;

              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedId(item.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(item.id);
                    }
                  }}
                  className={`rounded-2xl p-4 cursor-pointer transition-colors border ${
                    isSelected
                      ? 'bg-[#1B1C24] border-[#8B7CFF]/45'
                      : 'bg-[#14151B] border-white/[0.06] hover:bg-[#171820]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-[#71727F] truncate">
                      {item.language} · {item.classroomCode || 'All Students'}
                    </span>
                    <span
                      className={`capitalize font-semibold ${
                        item.status === 'published' ? 'text-[#35C98A]' : 'text-[#71727F]'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <h4 className="mt-1.5 text-sm font-semibold text-[#F5F5F7] truncate">
                    {item.title}
                  </h4>
                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#A0A1AD] font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-[#8B7CFF]" />
                      {submittedCount} submitted
                    </span>
                    <span>{item.maxScore} pts</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Selected Assignment Submissions & Grading */}
          <div className="lg:col-span-7 rounded-2xl bg-[#14151B] border border-white/[0.06] p-5 sm:p-6 space-y-5">
            {activeAssignment && (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-white/[0.06]">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#71727F]">
                      <BookOpen className="w-3.5 h-3.5 text-[#8B7CFF]" />
                      <span>
                        {activeAssignment.language} ·{' '}
                        {activeAssignment.classroomTitle || 'All Students'}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base sm:text-lg font-semibold text-[#F5F5F7]">
                      {activeAssignment.title}
                    </h3>
                    {activeAssignment.dueAt && (
                      <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#71727F] font-mono">
                        <Clock className="w-3 h-3" />
                        Due {new Date(activeAssignment.dueAt).toLocaleString()}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStatusToggle(activeAssignment)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#101116] hover:bg-[#1B1C24] text-xs font-medium text-[#A0A1AD]"
                    >
                      {activeAssignment.status === 'closed' ? 'Reopen' : 'Close'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(activeAssignment.id)}
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl bg-[#F06C79]/12 text-[#F06C79] hover:bg-[#F06C79]/20"
                      title="Delete assignment"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#71727F]">
                    Student Submissions ({activeAssignment.submissions.length})
                  </h4>

                  {activeAssignment.submissions.length === 0 ? (
                    <div className="rounded-xl bg-[#101116] p-6 text-center text-xs text-[#71727F]">
                      No students have saved or submitted work for this assignment yet.
                    </div>
                  ) : (
                    activeAssignment.submissions.map((sub) => {
                      const draft = gradeDrafts[sub.id] ?? {
                        score:
                          sub.score !== null
                            ? String(sub.score)
                            : String(activeAssignment.maxScore),
                        feedback: sub.feedback || '',
                      };

                      return (
                        <div
                          key={sub.id}
                          className="rounded-xl bg-[#101116] border border-white/[0.05] p-4 space-y-3 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-[#F5F5F7]">
                                {sub.studentName}
                              </p>
                              <p className="text-[11px] font-mono text-[#71727F]">
                                {sub.studentEmail} ·{' '}
                                {sub.submittedAt
                                  ? `Submitted ${new Date(sub.submittedAt).toLocaleString()}`
                                  : 'Draft'}
                              </p>
                            </div>
                            <span
                              className={`capitalize font-semibold ${
                                sub.status === 'graded'
                                  ? 'text-[#35C98A]'
                                  : sub.status === 'submitted'
                                  ? 'text-[#8B7CFF]'
                                  : 'text-[#F5B942]'
                              }`}
                            >
                              {sub.status === 'graded'
                                ? `Graded · ${sub.score}/${activeAssignment.maxScore}`
                                : sub.status}
                            </span>
                          </div>

                          {sub.codeAnswer && (
                            <div className="space-y-1">
                              <p className="text-[11px] text-[#71727F] inline-flex items-center gap-1">
                                <Code2 className="w-3 h-3 text-[#8B7CFF]" />
                                <span>Code Submission</span>
                              </p>
                              <pre className="rounded-lg bg-[#0E0F13] p-3 font-mono text-[11px] text-[#E5E6EF] overflow-x-auto max-h-56">
                                {sub.codeAnswer}
                              </pre>
                            </div>
                          )}

                          {sub.content && (
                            <div className="rounded-lg bg-[#0E0F13] p-3 text-xs text-[#D6D7E2] whitespace-pre-wrap">
                              {sub.content}
                            </div>
                          )}

                          {sub.notes && (
                            <p className="text-[11px] text-[#A0A1AD]">
                              <span className="text-[#71727F]">Note: </span>
                              {sub.notes}
                            </p>
                          )}

                          {/* Grade & Feedback Controls */}
                          <div className="pt-2 border-t border-white/[0.05] flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              max={activeAssignment.maxScore}
                              value={draft.score}
                              onChange={(e) =>
                                setGradeDrafts((prev) => ({
                                  ...prev,
                                  [sub.id]: { ...draft, score: e.target.value },
                                }))
                              }
                              aria-label={`Score for ${sub.studentName}`}
                              className="w-full sm:w-24 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#14151B] font-mono text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                            />
                            <input
                              type="text"
                              value={draft.feedback}
                              onChange={(e) =>
                                setGradeDrafts((prev) => ({
                                  ...prev,
                                  [sub.id]: { ...draft, feedback: e.target.value },
                                }))
                              }
                              placeholder="Optional feedback for student"
                              className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#14151B] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                            />
                            <button
                              type="button"
                              disabled={gradingId === sub.id}
                              onClick={() =>
                                handleGrade(activeAssignment.id, sub, activeAssignment.maxScore)
                              }
                              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#35C98A] hover:bg-[#46D89A] text-[#0E0F13] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-60"
                            >
                              {gradingId === sub.id ? (
                                <PieBurstLoader
                                  size={14}
                                  baseColor="#0E0F13"
                                  accentColor="#22232D"
                                />
                              ) : sub.status === 'graded' ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <Award className="w-3.5 h-3.5" />
                              )}
                              <span>{sub.status === 'graded' ? 'Update Grade' : 'Save Grade'}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
