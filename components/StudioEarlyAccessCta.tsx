// components/StudioEarlyAccessCta.tsx
'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, User } from 'lucide-react';
import { FastScrollReveal, FastScrollText } from './MotionPrimitives';
import { FloatingCtaGallery } from './FloatingCtaGallery';
import MovingGradientButton from './MovingGradientButton';

import portraitOne from '@/src/assets/images/cta_instructor_portrait_one_1796717661554.jpg';
import portraitTwo from '@/src/assets/images/cta_learner_portrait_two_1796717660274.jpg';
import portraitThree from '@/src/assets/images/cta_learner_portrait_three_1796717661716.jpg';
import portraitFour from '@/src/assets/images/cta_instructor_portrait_four_1796717661500.jpg';
import portraitFive from '@/src/assets/images/cta_learner_portrait_five_1796717661613.jpg';
import portraitSix from '@/src/assets/images/cta_learner_portrait_six_1796717662134.jpg';

interface PortraitTileProps {
  src: string;
  alt: string;
  initials: string;
  className: string;
}

function PortraitTile({ src, alt, initials, className }: PortraitTileProps) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={`rounded-2xl p-1 bg-[#181922] border border-white/[0.14] shadow-[0_22px_54px_rgba(0,0,0,0.72)] overflow-hidden transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-1 ${className}`}
    >
      <div className="w-full h-full rounded-[12px] overflow-hidden bg-gradient-to-br from-[#23213A] to-[#14151B]">
        {failed ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-[#A497FF] gap-1">
            <User className="w-4 h-4 opacity-80" />
            <span className="text-[11px] font-semibold tracking-wide">{initials}</span>
          </div>
        ) : (
          <img
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        )}
      </div>
    </div>
  );
}

function LaurelWreath({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 28 36"
      fill="none"
      className={`w-5 h-6 shrink-0 text-[#8B7CFF]/75 ${flip ? '-scale-x-100' : ''}`}
    >
      <path
        d="M17 32C11.5 28.5 7.5 22.5 7.5 15.5C7.5 10.5 9.5 6 13.5 2.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M8 23.5C4.5 23 2.5 20.5 2.5 17.5C5.5 17.5 8 19.5 8 23.5Z"
        fill="currentColor"
        fillOpacity="0.8"
      />
      <path
        d="M7.5 16.5C4 15.5 2.5 12.8 3 9.8C6 10.2 8 12.6 7.5 16.5Z"
        fill="currentColor"
        fillOpacity="0.85"
      />
      <path
        d="M9.5 10C6.8 8.5 6 5.6 7.2 3C9.6 4.2 10.8 6.8 9.5 10Z"
        fill="currentColor"
        fillOpacity="0.9"
      />
      <path
        d="M12.5 28.5C9.2 29 6.8 27.2 6 24.4C9 23.8 11.6 25.4 12.5 28.5Z"
        fill="currentColor"
        fillOpacity="0.72"
      />
    </svg>
  );
}

const PROOF_AVATARS = [
  { src: portraitTwo.src, alt: 'Software developer participating in studio', initials: 'AM' },
  { src: portraitOne.src, alt: 'Coding instructor leading a session', initials: 'KL' },
  { src: portraitFour.src, alt: 'Computer science mentor', initials: 'DR' },
  { src: portraitFive.src, alt: 'Engineering student writing code live', initials: 'SL' },
];

export function StudioEarlyAccessCta() {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = useState('');

  const galleryImages = useMemo(
    () => [
      { src: portraitOne.src, alt: 'Software engineering instructor' },
      { src: portraitTwo.src, alt: 'Developer collaborating live' },
      { src: portraitThree.src, alt: 'Instructor teaching code live' },
      { src: portraitFour.src, alt: 'Computer science mentor' },
      { src: portraitFive.src, alt: 'Coding classroom learner' },
      { src: portraitSix.src, alt: 'Developer following studio session' },
    ],
    []
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);

    if (!isValidEmail) {
      setStatus('error');
      setFeedback('Please enter a valid email address.');
      return;
    }

    setStatus('submitting');
    setFeedback(null);

    try {
      const res = await fetch('/api/v1/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed, source: 'landing_cta_footer' }),
      });

      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        setStatus('error');
        setFeedback(data.error || 'Could not process your email. Please try again.');
        return;
      }

      setSubmittedEmail(trimmed);
      setStatus('success');
      setFeedback(data.message || 'Ready! Continue with your account below.');
      setEmail('');
    } catch {
      setStatus('error');
      setFeedback('Network error. Please try again.');
    }
  };

  return (
    <section
      aria-label="Start teaching or learning in Virtual Class Studio"
      className="relative overflow-hidden w-full bg-[#0E0F13] py-20 sm:py-28 lg:min-h-[780px] lg:py-36 flex items-center justify-center px-4 sm:px-8 lg:px-12"
    >
      {/* Dynamic GSAP Floating Portrait Animation Layer (Desktop & Tablet) */}
      <div className="hidden md:block motion-reduce:hidden absolute inset-0 z-0 pointer-events-none">
        <FloatingCtaGallery
          images={galleryImages}
          background="transparent"
          type="straight"
          direction="clockwise"
          appear={{
            style: 'outToIn',
            ease: { type: 'tween', duration: 2, delay: 2, ease: 'easeInOut' },
          }}
          disappear={{
            style: 'outToIn',
            ease: { type: 'tween', duration: 1, ease: 'easeInOut' },
            fadeOut: 100,
          }}
          blankArea={54}
          imageScale={2.5}
          crowdDensity={9}
          crowdDelay={0}
          showDotGrid
        />
      </div>

      {/* Reduced-motion static fallback tiles when prefers-reduced-motion is enabled */}
      <div
        aria-hidden="true"
        className="hidden motion-reduce:md:block pointer-events-none absolute inset-0 z-0 max-w-[1440px] mx-auto"
      >
        <PortraitTile
          src={portraitOne.src}
          alt="Software engineering instructor in studio"
          initials="KL"
          className="absolute top-10 left-1/2 -translate-x-[68%] w-[112px] h-[112px]"
        />
        <PortraitTile
          src={portraitTwo.src}
          alt="Developer collaborating live"
          initials="AM"
          className="absolute top-[68px] left-1/2 translate-x-[74%] w-[76px] h-[76px]"
        />
        <PortraitTile
          src={portraitThree.src}
          alt="Instructor teaching code live"
          initials="SO"
          className="absolute top-[24%] left-[14%] w-[92px] h-[92px]"
        />
        <PortraitTile
          src={portraitFour.src}
          alt="Computer science mentor"
          initials="DR"
          className="absolute top-[54%] left-[12%] w-[74px] h-[74px]"
        />
        <PortraitTile
          src={portraitFive.src}
          alt="Coding classroom learner"
          initials="SL"
          className="absolute bottom-[14%] left-[18%] w-[66px] h-[66px]"
        />
        <PortraitTile
          src={portraitSix.src}
          alt="Learner following live studio demo"
          initials="NP"
          className="absolute top-[34%] right-[15%] w-[74px] h-[74px]"
        />
      </div>

      {/* Center Legibility Halo & Brand Violet Studio Aura */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background:
            'radial-gradient(44% 52% at 50% 50%, rgba(14, 15, 19, 0.94) 45%, rgba(14, 15, 19, 0.62) 72%, rgba(14, 15, 19, 0.15) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background:
            'radial-gradient(48% 44% at 50% 48%, rgba(139, 124, 255, 0.13) 0%, rgba(107, 140, 255, 0.05) 52%, transparent 80%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-24 bg-gradient-to-b from-[#0E0F13] via-[#0E0F13]/70 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-24 bg-gradient-to-t from-[#101116] via-[#101116]/75 to-transparent"
      />

      {/* Central Branded CTA Block */}
      <div className="relative z-10 w-full max-w-2xl mx-auto text-center">
        {/* Compact Mobile Portrait Strip (visible only below md) */}
        <div className="flex md:hidden items-center justify-center gap-2.5 mb-7">
          {[portraitThree, portraitOne, portraitTwo, portraitSix].map((img, i) => (
            <PortraitTile
              key={i}
              src={img.src}
              alt="Virtual Class Studio member"
              initials={`S${i + 1}`}
              className={i === 1 ? 'w-14 h-14' : 'w-11 h-11'}
            />
          ))}
        </div>

        <FastScrollText
          as="h2"
          direction="up"
          distance={12}
          className="font-display text-3xl sm:text-5xl lg:text-[54px] font-bold tracking-tight text-[#F5F5F7] leading-[1.12]"
          style={{ textWrap: 'balance' }}
        >
          <span className="relative inline-block pb-2">
            <span>Teach &amp; Code Live</span>
            {/* Curved Branded Studio Underline Stroke */}
            <svg
              aria-hidden="true"
              viewBox="0 0 320 34"
              fill="none"
              className="pointer-events-none absolute -bottom-1.5 sm:-bottom-2 left-1/2 -translate-x-1/2 w-[106%] h-6 sm:h-7"
            >
              <defs>
                <linearGradient id="vcs-cta-underline" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#8B7CFF" />
                  <stop offset="62%" stopColor="#A497FF" />
                  <stop offset="100%" stopColor="#6B8CFF" />
                </linearGradient>
              </defs>
              <path
                d="M6 22C64 11 152 9 212 16C223 17.4 230 11.8 224 8C218 4.4 209 9.5 213 16.5C218 24.5 256 23.5 314 14"
                stroke="url(#vcs-cta-underline)"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="block mt-1">In One Shared Studio</span>
        </FastScrollText>

        <FastScrollText
          as="p"
          direction="up"
          distance={8}
          delay={0.02}
          className="mt-5 text-sm sm:text-base text-[#A0A1AD] leading-relaxed max-w-lg mx-auto"
        >
          Bring your synchronized code editor, interactive teaching board, live preview, and
          real-time student Q&amp;A into one classroom. Enter your email to begin.
        </FastScrollText>

        {/* Capsule Email Capture Form */}
        <FastScrollReveal direction="up" distance={10} delay={0.03}>
          <form
            onSubmit={handleSubmit}
            noValidate
            className="mt-8 mx-auto max-w-[460px] rounded-full bg-[#14151B] border border-white/[0.12] p-1.5 pl-4 sm:pl-5 flex items-center gap-2 shadow-[0_20px_56px_rgba(0,0,0,0.58)] focus-within:border-[#8B7CFF]/75 focus-within:ring-2 focus-within:ring-[#8B7CFF]/25 transition-all"
          >
            <label htmlFor="cta-early-access-email" className="sr-only">
              Email address
            </label>
            <input
              id="cta-early-access-email"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (status === 'error') {
                  setStatus('idle');
                  setFeedback(null);
                }
              }}
              placeholder="Enter your email"
              autoComplete="email"
              className="min-w-0 flex-1 bg-transparent text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none py-2"
            />
            <MovingGradientButton
              type="submit"
              disabled={status === 'submitting'}
              label={status === 'submitting' ? 'Saving...' : 'Start Teaching'}
              padding="11px 22px"
              rounded={100}
              font={{
                fontWeight: 600,
                fontSize: 13,
                lineHeight: '1.2em',
              }}
              colors={{
                fill: '#101116',
                hoverFill: '#1B1C26',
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
              style={{ minHeight: 44, flexShrink: 0 }}
            />
          </form>

          {/* Form Feedback & Instant Studio Launch Links */}
          {status === 'error' && feedback && (
            <p role="alert" className="mt-3 text-xs text-[#F06C79] font-medium">
              {feedback}
            </p>
          )}

          {status === 'success' && (
            <div className="mt-4 inline-flex flex-col sm:flex-row items-center gap-3 rounded-2xl bg-[#14151B] border border-white/[0.1] px-4 py-3 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#35C98A] font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{feedback}</span>
              </span>
              <div className="flex items-center gap-3">
                <Link
                  href={`/register?email=${encodeURIComponent(submittedEmail)}`}
                  className="font-semibold text-[#8B7CFF] hover:text-[#A497FF] underline underline-offset-2 whitespace-nowrap"
                >
                  Continue as Student
                </Link>
                <span className="text-[#71727F]" aria-hidden="true">
                  ·
                </span>
                <Link
                  href={`/login?mode=instructor&email=${encodeURIComponent(submittedEmail)}`}
                  className="font-semibold text-[#F5F5F7] hover:text-[#A497FF] underline underline-offset-2 whitespace-nowrap"
                >
                  Instructor Login
                </Link>
              </div>
            </div>
          )}

          {/* Proof Row with Overlapping Avatars & Laurels */}
          <div className="mt-6 flex items-center justify-center gap-2.5 text-xs text-[#A0A1AD]">
            <LaurelWreath />
            <div className="flex items-center" aria-hidden="true">
              {PROOF_AVATARS.map((av, idx) => (
                <img
                  key={av.initials}
                  src={av.src}
                  alt={av.alt}
                  referrerPolicy="no-referrer"
                  className={`w-6 h-6 rounded-full object-cover ring-2 ring-[#0E0F13] bg-[#1B1C24] ${
                    idx > 0 ? '-ml-1.5' : ''
                  }`}
                />
              ))}
            </div>
            <span className="font-medium text-[#D6D7E2]">
              Instructors and students building live together
            </span>
            <LaurelWreath flip />
          </div>
        </FastScrollReveal>
      </div>
    </section>
  );
}
