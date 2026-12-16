// components/UpgradeModal.tsx
'use client';

import React from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowRight, Crown, ShieldAlert, Sparkles, X, Zap } from 'lucide-react';

interface UpgradeModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  currentPlan?: string;
  limit?: number;
}

export function UpgradeModal({
  open,
  onClose,
  title = 'Classroom Capacity Limit Reached',
  description = 'Your current plan limit has been reached. Upgrade your Virtual Class Studio subscription to admit more students, unlock expanded storage, and host concurrent live classrooms.',
  currentPlan = 'Free',
  limit = 10,
}: UpgradeModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 16 }}
            transition={{ duration: 0.18 }}
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#1B1C24] p-5 sm:p-6 shadow-2xl shadow-black/60 max-h-[90dvh] overflow-y-auto"
          >
            <div className="w-10 h-1 rounded-full bg-white/15 mx-auto mb-4 sm:hidden" />

            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#8B7CFF]/15 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5 text-[#8B7CFF]" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-semibold text-[#F5F5F7]">{title}</h3>
                  <p className="text-xs text-[#A0A1AD] mt-0.5">
                    Current plan: {currentPlan} · Limit: {limit}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#71727F] hover:text-[#F5F5F7] hover:bg-white/5 transition-colors"
                aria-label="Close upgrade dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-4 text-sm text-[#A0A1AD] leading-relaxed">{description}</p>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl bg-[#14151B] p-4">
                <div className="flex items-center gap-1.5 text-xs text-[#A0A1AD]">
                  <Zap className="w-3.5 h-3.5 text-[#6B8CFF]" />
                  <span>Starter</span>
                </div>
                <p className="text-lg font-semibold text-[#F5F5F7] mt-1 font-mono tabular-nums">
                  $20<span className="text-xs font-normal text-[#71727F]">/mo</span>
                </p>
                <p className="text-xs text-[#71727F] mt-1">Higher capacity + audio &amp; board</p>
              </div>
              <div className="rounded-2xl bg-[#22232D] p-4 shadow-lg shadow-[#8B7CFF]/15">
                <div className="flex items-center gap-1.5 text-xs text-[#8B7CFF] font-medium">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Professional</span>
                </div>
                <p className="text-lg font-semibold text-[#F5F5F7] mt-1 font-mono tabular-nums">
                  $100<span className="text-xs font-normal text-[#71727F]">/mo</span>
                </p>
                <p className="text-xs text-[#71727F] mt-1">Multi-classroom &amp; 20 GB storage</p>
              </div>
              <div className="rounded-2xl bg-[#14151B] p-4">
                <div className="flex items-center gap-1.5 text-xs text-[#A0A1AD]">
                  <Crown className="w-3.5 h-3.5 text-[#F5B942]" />
                  <span>Enterprise</span>
                </div>
                <p className="text-lg font-semibold text-[#F5F5F7] mt-1 font-mono tabular-nums">
                  $250<span className="text-xs font-normal text-[#71727F]">/mo</span>
                </p>
                <p className="text-xs text-[#71727F] mt-1">Org seats &amp; custom limits</p>
              </div>
            </div>

            <div className="mt-6 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#14151B] text-sm font-medium text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-[#22232D] transition-colors"
              >
                Maybe Later
              </button>
              <Link
                href="/subscription"
                onClick={onClose}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#8B7CFF] text-[#0E0F13] hover:bg-[#9D90FF] transition-colors"
              >
                <span>View Upgrade Plans</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
