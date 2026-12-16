// app/classes/new/page.tsx
'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  BookOpen,
  Calendar,
  Clock,
  Code2,
  Eye,
  KeyRound,
  Palette,
  Plus,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth, useGlobalLoading } from '@/components/Providers';
import { UpgradeModal } from '@/components/UpgradeModal';
import { ApiError, apiFetch } from '@/src/lib/api-client';
import { PieBurstLoader } from '@/components/PieBurstLoader';

const createSchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters'),
  description: z.string().min(5, 'Provide a concise classroom description'),
  category: z.string().min(2),
  language: z.string().min(1),
  thumbnailColor: z.string(),
  scheduledAt: z.string(),
  durationMinutes: z.number().int().min(15).max(480),
  maxCapacity: z.number().int().min(1).max(1000),
  visibility: z.enum(['private', 'public', 'unlisted']),
  requireApproval: z.boolean(),
  accessCode: z.string().optional(),
  recordingConsentEnabled: z.boolean(),
});

type CreateForm = z.infer<typeof createSchema>;

export default function CreateClassroomPage() {
  const router = useRouter();
  const { entitlements, toast } = useAuth();
  const { startNavigation } = useGlobalLoading();
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const planLimit = entitlements?.plan.maxStudentsPerClassroom ?? 10;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateForm>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      category: 'Web Development',
      language: 'TypeScript',
      thumbnailColor: '#8B7CFF',
      scheduledAt: new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 16),
      durationMinutes: 60,
      maxCapacity: planLimit,
      visibility: 'private',
      requireApproval: false,
      recordingConsentEnabled: false,
    },
  });

  const selectedColor = watch('thumbnailColor');

  const onSubmit = async (data: CreateForm) => {
    setErrorMsg(null);
    if (data.maxCapacity > planLimit) {
      setUpgradeOpen(true);
      return;
    }
    try {
      const res = await apiFetch<{ classroom: { id: number } }>('/api/v1/classrooms', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      toast('Classroom created with live studio & invite link.', 'success');
      const target = `/classes/${res.classroom.id}`;
      startNavigation('Opening classroom...', target);
      router.push(target);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'CAPACITY_LIMIT_REACHED') {
        setUpgradeOpen(true);
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create classroom.');
    }
  };

  return (
    <AppShell
      title="Create New Classroom"
      subtitle="Configure your virtual studio, schedule, capacity, and access controls"
    >
      <div className="w-full">
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="rounded-2xl bg-[#14151B] p-5 sm:p-8 space-y-6"
        >
          {errorMsg && (
            <div className="rounded-xl bg-[#F06C79]/12 p-3.5 text-xs text-[#F06C79]">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
            <div className="sm:col-span-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Classroom Title</span>
              </label>
              <input
                type="text"
                {...register('title')}
                placeholder="e.g. Full-Stack TypeScript & Real-Time Architecture"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              />
              {errors.title && (
                <p className="text-xs text-[#F06C79] mt-1">{errors.title.message}</p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
                Description
              </label>
              <textarea
                rows={3}
                {...register('description')}
                placeholder="Describe what students will build and learn in this session."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              />
              {errors.description && (
                <p className="text-xs text-[#F06C79] mt-1">{errors.description.message}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
                Course Category
              </label>
              <select
                {...register('category')}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              >
                <option value="Web Development">Web Development</option>
                <option value="Software Engineering">Software Engineering</option>
                <option value="Mobile App Development">Mobile App Development</option>
                <option value="Cybersecurity">Cybersecurity</option>
                <option value="UI/UX Design">UI/UX Design</option>
                <option value="Data Structures & Algorithms">Data Structures &amp; Algorithms</option>
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
                <Code2 className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Programming Language / Stack</span>
              </label>
              <select
                {...register('language')}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              >
                <option value="TypeScript">TypeScript / HTML / JS</option>
                <option value="JavaScript">JavaScript</option>
                <option value="Python">Python</option>
                <option value="HTML/CSS">HTML / CSS</option>
                <option value="SQL">SQL</option>
                <option value="Java">Java</option>
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Scheduled Date &amp; Time</span>
              </label>
              <input
                type="datetime-local"
                {...register('scheduledAt')}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
                <Clock className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Expected Duration (minutes)</span>
              </label>
              <input
                type="number"
                {...register('durationMinutes', { valueAsNumber: true })}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm font-mono text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
                <Users className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Max Student Capacity (Plan max: {planLimit})</span>
              </label>
              <input
                type="number"
                {...register('maxCapacity', { valueAsNumber: true })}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm font-mono text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
                <Eye className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Classroom Visibility</span>
              </label>
              <select
                {...register('visibility')}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              >
                <option value="private">Private (Invite link only)</option>
                <option value="public">Public (Listed for students)</option>
                <option value="unlisted">Unlisted (Code required)</option>
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Optional Access Passcode</span>
              </label>
              <input
                type="text"
                {...register('accessCode')}
                placeholder="Leave empty for none"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm font-mono text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
                <Palette className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Class Accent Color</span>
              </label>
              <div className="flex items-center gap-3 pt-1">
                {['#8B7CFF', '#6B8CFF', '#35C98A', '#F5B942', '#F06C79'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setValue('thumbnailColor', c)}
                    style={{ backgroundColor: c }}
                    className={`w-9 h-9 rounded-xl transition-transform ${
                      selectedColor === c ? 'ring-2 ring-white scale-110' : 'opacity-70'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#101116] p-4 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5F5F7]">
              <ShieldCheck className="w-4 h-4 text-[#8B7CFF]" />
              <span>Admission &amp; Privacy Controls</span>
            </div>
            <label className="flex items-center gap-3 text-sm text-[#A0A1AD] cursor-pointer py-1">
              <input
                type="checkbox"
                {...register('requireApproval')}
                className="rounded bg-[#14151B] accent-[#8B7CFF] w-4 h-4"
              />
              <span>Require instructor approval before admitting students</span>
            </label>
            <label className="flex items-center gap-3 text-sm text-[#A0A1AD] cursor-pointer py-1">
              <input
                type="checkbox"
                {...register('recordingConsentEnabled')}
                className="rounded bg-[#14151B] accent-[#8B7CFF] w-4 h-4"
              />
              <span>Enable session summary &amp; recording consent notice</span>
            </label>
          </div>

          <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1B1C24] text-xs font-medium text-[#A0A1AD] hover:text-[#F5F5F7]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF]"
            >
              {isSubmitting ? (
                <PieBurstLoader size={18} baseColor="#0E0F13" accentColor="#22232D" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>Create Classroom &amp; Generate Link</span>
            </button>
          </div>
        </form>
      </div>

      <UpgradeModal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        currentPlan={entitlements?.plan.name}
        limit={planLimit}
      />
    </AppShell>
  );
}
