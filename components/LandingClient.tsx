// components/LandingClient.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Code2,
  Headphones,
  HelpCircle,
  Layers,
  LogIn,
  Menu,
  MonitorPlay,
  Presentation,
  Sparkles,
  Terminal,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import type { PlanInfo } from './Providers';
import { FastScrollReveal, FastScrollText } from './MotionPrimitives';
import { AppLogo } from './AppLogo';
import { StudioEarlyAccessCta } from './StudioEarlyAccessCta';
import MovingGradientButton from './MovingGradientButton';

const GlimmerVale = dynamic(() => import('./GlimmerVale'), {
  ssr: false,
  loading: () => <div className="w-full h-full bg-[#0E0F13]" />,
});

export function LandingClient({ plans }: { plans: PlanInfo[] }) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeWorkflowIndex, setActiveWorkflowIndex] = useState(1);

  const faqs = [
    {
      q: 'How does real-time code synchronization work between instructor and students?',
      a: 'Every classroom connects over an authenticated WebSocket channel backed by Yjs CRDT synchronization and PostgreSQL persistence. As the instructor types in Monaco Editor, switches files, scrolls, or runs code, every admitted student sees the exact update in real time without refreshing.',
    },
    {
      q: 'Can students accidentally overwrite the instructor’s code?',
      a: 'No. Students join in read-only observation mode by default, seeing the instructor’s live cursor, active file, and live application preview. Instructors can selectively toggle co-editing permission for individual students when running pair-programming exercises.',
    },
    {
      q: 'What file types are supported on the collaborative Teaching Board?',
      a: 'Instructors can upload and present PDF documents, PNG/JPG/WEBP images, animated GIFs, and MP4/WEBM videos. PDF page navigation, zoom level, and video playback state synchronize directly to student screens.',
    },
    {
      q: 'How do question permission timers and voice notes work?',
      a: 'Instructors can enable or disable written and voice-note questions, or open a timed question window (for example, 5 minutes). The backend enforces the countdown window and stores voice recordings securely for playback in the instructor queue.',
    },
    {
      q: 'How are Free and Paid subscription capacities enforced?',
      a: 'Free accounts support up to 10 students per classroom. When an eleventh student attempts to join, the platform prompts an upgrade to Starter ($20/mo), Professional ($100/mo), or Enterprise ($250/mo), with configurable limits managed from the Administrator Console.',
    },
  ];

  const workflowStages = [
    {
      id: 'create',
      title: 'Create & invite',
      icon: UserPlus,
      desc: 'Configure your classroom, schedule, programming language, and student capacity. Share a secure joining link with optional passcode controls.',
      ctaLabel: 'Create a classroom',
      href: '/classes/new',
      gradient:
        'radial-gradient(120% 80% at 30% 90%, rgba(188, 134, 102, 0.24) 0%, transparent 56%), radial-gradient(90% 60% at 20% 10%, rgba(255, 255, 255, 0.08) 0%, transparent 50%), linear-gradient(160deg, #13131A 0%, #09090D 56%, #181316 100%)',
    },
    {
      id: 'code-sync',
      title: 'Code & sync live',
      icon: Code2,
      desc: 'Write code inside Monaco Editor with a full file explorer, isolated execution sandbox, and instant synchronization so students watch every keystroke safely in read-only view.',
      ctaLabel: 'Open instructor studio',
      href: '/login?mode=instructor',
      gradient:
        'radial-gradient(90% 80% at 92% 96%, rgba(226, 224, 242, 0.26) 0%, transparent 54%), radial-gradient(85% 65% at 8% 8%, rgba(214, 212, 232, 0.19) 0%, transparent 52%), linear-gradient(138deg, #211F2D 0%, #0A0A0E 48%, #1A1826 100%)',
    },
    {
      id: 'live-preview',
      title: 'Live app preview',
      icon: MonitorPlay,
      desc: 'Render live HTML, CSS, JavaScript, and Markdown directly beside the editor. Every UI update reflects immediately on connected student viewports.',
      ctaLabel: 'Explore studio layout',
      href: '#studio',
      gradient:
        'radial-gradient(100% 70% at 50% 24%, rgba(107, 140, 255, 0.22) 0%, transparent 58%), radial-gradient(80% 60% at 80% 90%, rgba(160, 178, 255, 0.14) 0%, transparent 50%), linear-gradient(165deg, #15192A 0%, #090A0F 58%, #121524 100%)',
    },
    {
      id: 'terminal',
      title: 'Real-time terminal',
      icon: Terminal,
      desc: 'Run scripts, test runtime commands, and inspect color-coded logs inside a VS Code-style classroom terminal synchronized live with learners.',
      ctaLabel: 'View terminal capabilities',
      href: '#studio',
      gradient:
        'linear-gradient(142deg, #0D0E12 12%, rgba(232, 232, 240, 0.28) 46%, #0B0B0F 74%, rgba(176, 172, 134, 0.18) 100%)',
    },
    {
      id: 'teach-present',
      title: 'Teach & present',
      icon: Presentation,
      desc: 'Speak over live audio with a reactive speaking waveform and moderated student mic permissions while synchronizing PDFs, images, and videos.',
      ctaLabel: 'See teaching board',
      href: '#board',
      gradient:
        'radial-gradient(110% 75% at 45% 78%, rgba(139, 124, 255, 0.24) 0%, transparent 58%), radial-gradient(80% 60% at 30% 15%, rgba(255, 255, 255, 0.08) 0%, transparent 46%), linear-gradient(165deg, #161425 0%, #09090D 58%, #1C172E 100%)',
    },
    {
      id: 'qa-archive',
      title: 'Answer & archive',
      icon: Headphones,
      desc: 'Open timed written or voice-note question windows with student-tagged threads and emoji chat reactions, then review full attendance logs.',
      ctaLabel: 'Join a classroom',
      href: '/join',
      gradient:
        'radial-gradient(110% 75% at 72% 84%, rgba(53, 201, 138, 0.16) 0%, transparent 54%), radial-gradient(80% 60% at 20% 12%, rgba(210, 214, 226, 0.1) 0%, transparent 48%), linear-gradient(162deg, #12151B 0%, #09090D 60%, #111816 100%)',
    },
  ];

  return (
    <div className="min-h-dvh w-full bg-[#0E0F13] text-[#F5F5F7] flex flex-col overflow-x-hidden">
      {/* Borderless 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 w-full bg-[#0E0F13]/92 backdrop-blur-md">
        <div className="w-full px-4 sm:px-8 lg:px-12 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-sm sm:text-base font-semibold tracking-tight text-[#F5F5F7] whitespace-nowrap shrink-0"
          >
            <AppLogo size="sm" />
            <span>Virtual Class Studio</span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm text-[#A0A1AD]">
            <a href="#workflow" className="hover:text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#studio" className="hover:text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0">
              Live Studio
            </a>
            <a href="#board" className="hover:text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0">
              Teaching Board
            </a>
            <a href="#pricing" className="hover:text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0">
              Pricing
            </a>
            <a href="#faq" className="hover:text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:inline-flex shrink-0">
              <MovingGradientButton
                link="/login?mode=instructor"
                newTab={false}
                label="Start Teaching"
                padding="9px 16px"
                rounded={40}
                font={{
                  fontWeight: 600,
                  fontSize: 12,
                  lineHeight: '1.2em',
                }}
                colors={{
                  fill: '#12131A',
                  hoverFill: '#1C1D28',
                  textColor: '#F5F5F7',
                  hoverTextColor: '#FFFFFF',
                }}
                border={{
                  borderWidth: 1.5,
                  borderColor: 'rgba(139, 124, 255, 0.25)',
                }}
                stroke={{
                  color: '#8B7CFF',
                  headColor: '#35C98A',
                  count: 2,
                  speed: 24,
                  trail: 95,
                  movement: 'step',
                  direction: 'cw',
                }}
                addIcon
                icon={{
                  side: 'right',
                  type: 'symbol',
                  symbol: '→',
                  size: 14,
                  color: '#A497FF',
                  hoverColor: '#35C98A',
                }}
                gap={6}
                style={{ minHeight: 40, flexShrink: 0 }}
              />
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#14151B] text-[#F5F5F7] hover:bg-[#1B1C24]"
              aria-label="Toggle mobile menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Slide-Down Navigation Sheet */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="md:hidden bg-[#101116] px-4 pb-5 pt-2 space-y-2 shadow-2xl shadow-black/50"
            >
              {[
                { href: '#workflow', label: 'Workflow', icon: Layers },
                { href: '#studio', label: 'Live Studio', icon: Terminal },
                { href: '#board', label: 'Teaching Board', icon: MonitorPlay },
                { href: '#pricing', label: 'Pricing', icon: Sparkles },
                { href: '#faq', label: 'FAQ', icon: HelpCircle },
              ].map((nav) => {
                const Icon = nav.icon;
                return (
                  <a
                    key={nav.href}
                    href={nav.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[#14151B] text-sm text-[#F5F5F7]"
                  >
                    <Icon className="w-4 h-4 text-[#8B7CFF]" />
                    <span>{nav.label}</span>
                  </a>
                );
              })}
              <div className="pt-2 grid grid-cols-2 gap-2.5">
                <Link
                  href="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-[#1B1C24] text-xs font-medium text-[#F5F5F7]"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign In</span>
                </Link>
                <MovingGradientButton
                  link="/login?mode=instructor"
                  newTab={false}
                  onClick={() => setMobileMenuOpen(false)}
                  label="Start Teaching"
                  padding="10px 14px"
                  rounded={36}
                  font={{
                    fontWeight: 600,
                    fontSize: 12,
                    lineHeight: '1.2em',
                  }}
                  colors={{
                    fill: '#12131A',
                    hoverFill: '#1C1D28',
                    textColor: '#F5F5F7',
                    hoverTextColor: '#FFFFFF',
                  }}
                  border={{
                    borderWidth: 1.5,
                    borderColor: 'rgba(139, 124, 255, 0.25)',
                  }}
                  stroke={{
                    color: '#8B7CFF',
                    headColor: '#35C98A',
                    count: 2,
                    speed: 24,
                    trail: 95,
                    movement: 'step',
                    direction: 'cw',
                  }}
                  addIcon
                  icon={{
                    side: 'right',
                    type: 'symbol',
                    symbol: '→',
                    size: 14,
                    color: '#A497FF',
                    hoverColor: '#35C98A',
                  }}
                  gap={6}
                  style={{ width: '100%', minHeight: 44 }}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* Hero Section (Full Screen Width & Height) */}
      <section className="relative overflow-hidden w-full min-h-[calc(100dvh-4rem)] flex items-center justify-center">
        {/* GlimmerVale WebGL2 Animated Background */}
        <div aria-hidden="true" className="absolute inset-0 z-0 pointer-events-none overflow-hidden">
          <GlimmerVale
            style={{
              minWidth: 0,
              minHeight: 0,
              width: '100%',
              height: '100%',
            }}
          />
        </div>
        {/* Subtle readability scrim & seamless bottom fade into #0E0F13 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-b from-[#0E0F13]/70 via-[#0E0F13]/45 to-[#0E0F13]"
        />

        <div className="relative z-10 w-full px-4 sm:px-8 lg:px-12 py-16 sm:py-24 text-center">
          <div className="w-full max-w-5xl mx-auto">
            <FastScrollText
              as="h1"
              direction="up"
              distance={10}
              className="text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-[#F5F5F7] leading-[1.1] drop-shadow-sm"
              style={{ textWrap: 'balance' }}
            >
              Learn to Code. Watch It Happen. Build Together.
            </FastScrollText>
            <FastScrollText
              as="p"
              direction="up"
              distance={8}
              delay={0.02}
              className="mt-4 sm:mt-6 text-sm sm:text-lg text-[#D6D7E2] leading-relaxed max-w-2xl mx-auto drop-shadow-sm"
            >
              Virtual Class Studio brings instructors and learners into one interactive environment
              where coding, live demonstrations, collaborative learning and real-time
              communication happen together.
            </FastScrollText>

            <FastScrollReveal
              direction="up"
              distance={10}
              delay={0.03}
              className="mt-8 sm:mt-10 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-3"
            >
              <MovingGradientButton
                link="/login?mode=instructor"
                newTab={false}
                label="Start Teaching"
                padding="13px 26px"
                rounded={42}
                font={{
                  fontWeight: 600,
                  fontSize: 14,
                  lineHeight: '1.2em',
                }}
                colors={{
                  fill: '#12131A',
                  hoverFill: '#1C1D28',
                  textColor: '#F5F5F7',
                  hoverTextColor: '#FFFFFF',
                }}
                border={{
                  borderWidth: 2,
                  borderColor: 'rgba(139, 124, 255, 0.25)',
                }}
                stroke={{
                  color: '#8B7CFF',
                  headColor: '#35C98A',
                  count: 2,
                  speed: 24,
                  trail: 95,
                  movement: 'step',
                  direction: 'cw',
                }}
                addIcon
                icon={{
                  side: 'right',
                  type: 'symbol',
                  symbol: '→',
                  size: 15,
                  color: '#A497FF',
                  hoverColor: '#35C98A',
                }}
                gap={8}
                style={{
                  minHeight: 48,
                  boxShadow: '0 12px 32px rgba(139, 124, 255, 0.18)',
                }}
              />
              <Link
                href="/join"
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#1B1C24]/90 hover:bg-[#22232D] backdrop-blur-sm text-[#F5F5F7] text-sm font-medium transition-colors whitespace-nowrap"
              >
                <Users className="w-4 h-4 text-[#8B7CFF]" />
                <span>Join a Classroom</span>
              </Link>
              <Link
                href="/login"
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 text-sm text-[#E5E6EF] hover:text-[#F5F5F7] px-4 py-2 rounded-xl bg-[#0E0F13]/45 backdrop-blur-sm transition-colors whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In</span>
              </Link>
            </FastScrollReveal>
          </div>
        </div>
      </section>

      {/* Section 2: How Virtual Class Studio Works (Full-Screen Expanding Blade Showcase) */}
      <section
        id="workflow"
        className="relative overflow-hidden w-full min-h-dvh flex flex-col justify-center bg-[#060609] py-16 sm:py-24"
      >
        {/* Soft obsidian studio ambient rim fade at top and bottom */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#0E0F13] to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0E0F13] via-[#0E0F13]/60 to-transparent"
        />
        {/* Subtle luminous floor sheen echoing liquid silk wave */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-12 inset-x-0 h-32 opacity-75"
          style={{
            background:
              'radial-gradient(60% 90% at 32% 100%, rgba(230,232,244,0.18) 0%, rgba(160,164,192,0.06) 45%, transparent 75%), radial-gradient(45% 80% at 74% 100%, rgba(210,206,238,0.12) 0%, transparent 70%)',
            filter: 'blur(18px)',
          }}
        />

        <div className="relative z-10 w-full px-4 sm:px-8 lg:px-12">
          <div className="max-w-2xl mx-auto text-center mb-10 sm:mb-14">
            <FastScrollText
              as="h2"
              direction="up"
              distance={10}
              className="font-display text-2xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              <span className="line-through text-white/30 font-semibold mr-2.5">Four</span>
              <span>How Virtual Class Studio Works.</span>
            </FastScrollText>
            <FastScrollText
              as="p"
              direction="up"
              distance={8}
              delay={0.02}
              className="mt-3 text-sm sm:text-base text-[#9092A0] leading-relaxed"
            >
              Every tool designed to bring live coding, synchronized teaching boards, and
              real-time student interaction into one seamless workflow.
            </FastScrollText>
          </div>

          <FastScrollReveal direction="up" distance={14}>

          {/* Desktop Expanding Vertical-to-Wide Accordion Blades */}
          <div
            className="hidden md:flex items-stretch justify-center gap-3.5 w-full h-[min(62vh,560px)] min-h-[430px]"
            role="tablist"
            aria-label="How Virtual Class Studio Works stages"
          >
            {workflowStages.map((stage, idx) => {
              const Icon = stage.icon;
              const isActive = activeWorkflowIndex === idx;
              return (
                <div
                  key={stage.id}
                  role="tab"
                  tabIndex={0}
                  aria-selected={isActive}
                  onMouseEnter={() => setActiveWorkflowIndex(idx)}
                  onFocus={() => setActiveWorkflowIndex(idx)}
                  onClick={() => setActiveWorkflowIndex(idx)}
                  style={{
                    flex: isActive ? '4.4 1 0%' : '0.82 1 0%',
                    backgroundImage: stage.gradient,
                  }}
                  className={`relative rounded-xl overflow-hidden cursor-pointer select-none outline-none border transition-[flex-grow,border-color,box-shadow] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:ring-2 focus-visible:ring-white/60 ${
                    isActive
                      ? 'border-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_28px_70px_rgba(0,0,0,0.75)]'
                      : 'border-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-white/[0.14]'
                  }`}
                >
                  {/* Top-left Vertical Title (stays aligned cleanly on collapse & expand) */}
                  <div
                    className={`absolute top-6 z-10 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                      isActive ? 'left-7' : 'left-1/2 -translate-x-1/2'
                    }`}
                  >
                    <h3
                      className={`font-display text-sm font-medium tracking-tight whitespace-nowrap transition-colors duration-300 ${
                        isActive ? 'text-white' : 'text-[#C8CAD6]'
                      }`}
                      style={{ writingMode: 'vertical-rl' }}
                    >
                      {stage.title}
                    </h3>
                  </div>

                  {/* Collapsed bottom small icon */}
                  <div
                    className={`absolute bottom-6 left-1/2 -translate-x-1/2 transition-opacity duration-300 ${
                      isActive ? 'opacity-0 pointer-events-none' : 'opacity-65'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-[#D6D7E2]" />
                  </div>

                  {/* Expanded Card Narrative + Preview Action */}
                  <AnimatePresence mode="wait">
                    {isActive && (
                      <motion.div
                        key={stage.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 6 }}
                        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-x-0 bottom-0 p-7 pt-10 flex flex-col justify-end"
                      >
                        <p className="text-[13px] sm:text-sm text-[#D6D8E4] leading-relaxed max-w-[310px]">
                          {stage.desc}
                        </p>
                        <div className="mt-5">
                          <Link
                            href={stage.href}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-2 text-xs font-semibold text-white hover:text-[#CECAEE] transition-colors group"
                          >
                            <Icon className="w-3.5 h-3.5 text-[#CECAEE]" />
                            <span>{stage.ctaLabel}</span>
                            <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                          </Link>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          {/* Mobile Responsive Accordion Stack */}
          <div className="md:hidden space-y-3">
            {workflowStages.map((stage, idx) => {
              const Icon = stage.icon;
              const isActive = activeWorkflowIndex === idx;
              return (
                <div
                  key={stage.id}
                  style={{ backgroundImage: stage.gradient }}
                  className={`rounded-2xl overflow-hidden border transition-colors ${
                    isActive ? 'border-white/[0.16]' : 'border-white/[0.07]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveWorkflowIndex(idx)}
                    aria-expanded={isActive}
                    className="w-full min-h-[56px] px-5 py-4 flex items-center justify-between gap-3 text-left"
                  >
                    <div className="flex items-center gap-3">
                      <Icon className="w-4 h-4 text-[#CECAEE] shrink-0" />
                      <span className="font-display text-sm font-semibold text-white">
                        {stage.title}
                      </span>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-[#A0A1AD] transition-transform duration-300 ${
                        isActive ? 'rotate-180 text-white' : ''
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isActive && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.22 }}
                        className="px-5 pb-5 space-y-3"
                      >
                        <p className="text-xs sm:text-sm text-[#D6D8E4] leading-relaxed">
                          {stage.desc}
                        </p>
                        <Link
                          href={stage.href}
                          className="inline-flex items-center gap-2 text-xs font-semibold text-white hover:text-[#CECAEE]"
                        >
                          <span>{stage.ctaLabel}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
          </FastScrollReveal>
        </div>
      </section>

      {/* Capabilities Asymmetric Grid (Full Screen Width) */}
      <section
        id="studio"
        className="w-full min-h-[82dvh] flex flex-col justify-center px-4 sm:px-8 lg:px-12 py-16 sm:py-24"
      >
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-5">
          <FastScrollReveal direction="up" className="lg:col-span-7 rounded-3xl bg-[#14151B] p-6 sm:p-8">
            <div className="flex items-center gap-3 text-[#8B7CFF] mb-4">
              <Terminal className="w-5 h-5" />
              <FastScrollText as="span" className="text-sm font-medium">
                Live Coding Environment
              </FastScrollText>
            </div>
            <FastScrollText as="h3" className="text-xl sm:text-2xl font-semibold text-[#F5F5F7]">
              VS Code-Grade Workspace Built for Classroom Sync
            </FastScrollText>
            <FastScrollText as="p" delay={0.02} className="mt-3 text-sm text-[#A0A1AD] leading-relaxed">
              Manage multi-file projects, switch tabs, and demonstrate real HTML/CSS/JS previews or
              Python and Node.js execution inside an isolated sandbox. Students observe your exact
              cursor and scroll position in read-only safety.
            </FastScrollText>
          </FastScrollReveal>

          <FastScrollReveal direction="up" delay={0.02} className="lg:col-span-5 rounded-3xl bg-[#14151B] p-6 sm:p-8">
            <div className="flex items-center gap-3 text-[#6B8CFF] mb-4">
              <Headphones className="w-5 h-5" />
              <FastScrollText as="span" className="text-sm font-medium">
                Real-Time Learning &amp; Audio
              </FastScrollText>
            </div>
            <FastScrollText as="h3" className="text-xl font-semibold text-[#F5F5F7]">
              Instructor-Controlled Classroom Audio
            </FastScrollText>
            <FastScrollText as="p" delay={0.02} className="mt-3 text-sm text-[#A0A1AD] leading-relaxed">
              Teach with live microphone and optional video while student microphones stay muted by
              default until you selectively grant speaking access.
            </FastScrollText>
          </FastScrollReveal>

          <FastScrollReveal id="board" direction="up" delay={0.02} className="lg:col-span-5 rounded-3xl bg-[#14151B] p-6 sm:p-8">
            <div className="flex items-center gap-3 text-[#8B7CFF] mb-4">
              <MonitorPlay className="w-5 h-5" />
              <FastScrollText as="span" className="text-sm font-medium">
                Interactive Teaching Board
              </FastScrollText>
            </div>
            <FastScrollText as="h3" className="text-xl font-semibold text-[#F5F5F7]">
              Synchronized PDFs, Diagrams &amp; Video
            </FastScrollText>
            <FastScrollText as="p" delay={0.02} className="mt-3 text-sm text-[#A0A1AD] leading-relaxed">
              Present slides, screenshots, GIFs, and walkthrough videos. Every page turn, zoom
              adjustment, and seek updates connected students automatically.
            </FastScrollText>
          </FastScrollReveal>

          <FastScrollReveal direction="up" delay={0.03} className="lg:col-span-7 rounded-3xl bg-[#14151B] p-6 sm:p-8">
            <div className="flex items-center gap-3 text-[#35C98A] mb-4">
              <Layers className="w-5 h-5" />
              <FastScrollText as="span" className="text-sm font-medium">
                Student Questions &amp; Feedback
              </FastScrollText>
            </div>
            <FastScrollText as="h3" className="text-xl sm:text-2xl font-semibold text-[#F5F5F7]">
              Written &amp; Voice Questions with Enforced Timers
            </FastScrollText>
            <FastScrollText as="p" delay={0.02} className="mt-3 text-sm text-[#A0A1AD] leading-relaxed">
              Open a 5-minute question window, accept written questions with screenshots or
              browser-recorded voice notes, pin key inquiries, and respond verbally or in writing.
            </FastScrollText>
          </FastScrollReveal>
        </div>
      </section>

      {/* Section 4: Flexible Subscription Plans (Full-Screen Frosted Glass UI) */}
      <section
        id="pricing"
        className="relative overflow-hidden w-full min-h-dvh flex flex-col justify-center bg-[#050508] py-16 sm:py-24"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#0E0F13] to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0E0F13] to-transparent"
        />

        <div className="relative w-full px-4 sm:px-8 lg:px-12">
          <div className="text-center mb-2">
            <FastScrollText as="p" className="text-xs sm:text-sm font-medium text-[#A0A1AD] tracking-wide">
              Flexible Subscription Plans
            </FastScrollText>
          </div>

          {/* Giant Display Heading tucked cleanly behind the frosted glass card headers */}
          <FastScrollText
            as="h2"
            direction="up"
            distance={12}
            aria-label="Pricing"
            className="font-display text-center text-[clamp(4.5rem,15.5vw,13rem)] font-bold tracking-[-0.045em] leading-[0.84] text-white select-none relative z-0 pointer-events-none"
          >
            Pricing
          </FastScrollText>

          {/* Glass Cards Row overlapping bottom half of Pricing wordmark */}
          <div className="relative z-10 -mt-7 sm:-mt-14 lg:-mt-20 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
            {plans.map((plan, idx) => {
              const cents =
                billingCycle === 'annual' ? plan.priceAnnualCents : plan.priceMonthlyCents;
              const dollars = Math.round(cents / 100);
              const isFeatured = plan.slug === 'professional';
              const storageText =
                plan.storageLimitMb >= 1024
                  ? `${Math.round(plan.storageLimitMb / 1024)} GB board storage`
                  : `${plan.storageLimitMb} MB board storage`;

              const checklist = [
                `Up to ${plan.maxStudentsPerClassroom} students per class`,
                `${plan.maxActiveClassrooms} active classrooms`,
                storageText,
                ...(plan.features || []).slice(0, 2),
              ];

              return (
                <FastScrollReveal
                  key={plan.slug}
                  delay={idx * 0.015}
                  className={`group relative rounded-[22px] backdrop-blur-2xl overflow-hidden flex flex-col justify-between transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-1 ${
                    isFeatured
                      ? 'bg-white/[0.055] border border-white/[0.17] shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_28px_72px_rgba(0,0,0,0.82)]'
                      : 'bg-white/[0.032] border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_24px_60px_rgba(0,0,0,0.72)]'
                  }`}
                >
                  <div>
                    {/* Frosted Upper Price Chamber */}
                    <div className="px-6 pt-6 pb-6 border-b border-white/[0.08] bg-gradient-to-b from-white/[0.09] via-white/[0.03] to-transparent">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-[13px] font-medium text-[#D6D8E4]">
                          {plan.name} Plan
                        </h3>
                        {isFeatured && (
                          <span className="font-display text-[11px] font-medium text-white/75">
                            Popular
                          </span>
                        )}
                      </div>

                      <div className="mt-4 flex items-baseline font-display tabular-nums">
                        {dollars === 0 ? (
                          <span className="text-4xl sm:text-[42px] font-bold tracking-tight text-white leading-none">
                            Free
                          </span>
                        ) : (
                          <>
                            <span className="text-4xl sm:text-[42px] font-bold tracking-tight text-white leading-none">
                              ${dollars}
                            </span>
                            <span className="text-2xl sm:text-[26px] font-semibold text-white/55 ml-0.5 leading-none">
                              /{billingCycle === 'annual' ? 'y' : 'm'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Feature Checklist with Circular Glass Check Icons */}
                    <ul className="px-6 py-6 space-y-3.5">
                      {checklist.map((item) => (
                        <li
                          key={item}
                          className="flex items-start gap-3 text-[13px] text-[#B8BAC7] leading-snug"
                        >
                          <span className="w-5 h-5 rounded-full bg-white/[0.07] border border-white/[0.12] flex items-center justify-center shrink-0 mt-0.5">
                            <Check className="w-2.5 h-2.5 text-white stroke-[2.6]" />
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Pill CTA */}
                  <div className="px-6 pb-6 pt-2">
                    <Link
                      href={`/subscription?plan=${plan.slug}`}
                      className={`w-full min-h-[46px] inline-flex items-center justify-center rounded-full px-5 py-2.5 font-display text-xs font-semibold transition-all duration-200 ${
                        isFeatured
                          ? 'bg-white text-[#09090D] hover:bg-white/90 shadow-[0_8px_24px_rgba(255,255,255,0.2)]'
                          : 'bg-[#09090D]/80 text-[#F5F5F7] border border-white/[0.12] hover:bg-white/[0.08] hover:border-white/[0.2]'
                      }`}
                    >
                      <span>Get Started</span>
                    </Link>
                  </div>
                </FastScrollReveal>
              );
            })}
          </div>

          {/* Bottom-Left Billed Yearly Switch + Provider Note */}
          <div className="relative z-10 mt-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={billingCycle === 'annual'}
                aria-label="Toggle annual billing"
                onClick={() =>
                  setBillingCycle((prev) => (prev === 'annual' ? 'monthly' : 'annual'))
                }
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 ${
                  billingCycle === 'annual'
                    ? 'bg-white border-white'
                    : 'bg-white/[0.12] border-white/[0.18]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform duration-200 ${
                    billingCycle === 'annual'
                      ? 'translate-x-6 bg-[#09090D]'
                      : 'translate-x-1 bg-white'
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={() =>
                  setBillingCycle((prev) => (prev === 'annual' ? 'monthly' : 'annual'))
                }
                className="font-display text-xs sm:text-[13px] font-medium text-[#D6D8E4] hover:text-white transition-colors"
              >
                Billed Yearly
              </button>
              {billingCycle === 'annual' && (
                <span className="text-xs text-[#35C98A] font-medium">· 2 months free</span>
              )}
            </div>

            <p className="text-xs text-[#71727F]">
              Secure global billing powered by Stripe &amp; Paystack
            </p>
          </div>
        </div>
      </section>

      {/* FAQ (Full-Width Split Layout) */}
      <section id="faq" className="w-full px-4 sm:px-8 lg:px-12 py-16 sm:py-24">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          <div className="lg:col-span-4 lg:sticky lg:top-24">
            <FastScrollText as="h2" className="font-display text-2xl sm:text-3xl lg:text-4xl font-semibold tracking-tight text-[#F5F5F7]">
              Frequently Asked Questions
            </FastScrollText>
            <FastScrollText as="p" delay={0.02} className="mt-3 text-sm text-[#A0A1AD] leading-relaxed">
              Everything you need to know about classroom code sync, interactive teaching boards,
              permissions, and plans.
            </FastScrollText>
          </div>

          <div className="lg:col-span-8 space-y-3">
            {faqs.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <FastScrollReveal
                  key={item.q}
                  delay={idx * 0.01}
                  className="rounded-2xl bg-[#14151B] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full min-h-[56px] px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left text-sm sm:text-base font-medium text-[#F5F5F7] hover:bg-[#1B1C24] transition-colors"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#71727F] shrink-0 transition-transform duration-150 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 sm:px-6 pb-5 pt-1 text-sm text-[#A0A1AD] leading-relaxed">
                      {item.a}
                    </div>
                  )}
                </FastScrollReveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pre-Footer Studio Access CTA Section */}
      <StudioEarlyAccessCta />

      {/* Quiet Borderless Full-Width Footer */}
      <footer className="w-full bg-[#101116] mt-auto">
        <div className="w-full px-4 sm:px-8 lg:px-12 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#71727F]">
          <div className="flex items-center gap-2.5">
            <AppLogo size="xs" />
            <span className="font-medium text-[#A0A1AD]">Virtual Class Studio</span>
            <span>·</span>
            <span>© {new Date().getFullYear()} All rights reserved</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-5 sm:gap-6">
            <Link href="/login" className="min-h-[36px] inline-flex items-center hover:text-[#F5F5F7]">
              Sign In
            </Link>
            <Link href="/join" className="min-h-[36px] inline-flex items-center hover:text-[#F5F5F7]">
              Join Classroom
            </Link>
            <Link href="/support" className="min-h-[36px] inline-flex items-center hover:text-[#F5F5F7]">
              Help &amp; Support
            </Link>
            <Link href="/legal" className="min-h-[36px] inline-flex items-center hover:text-[#F5F5F7]">
              Privacy &amp; Terms
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
