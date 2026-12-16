// components/MotionPrimitives.tsx
'use client';

import React from 'react';
import { motion, useReducedMotion } from 'motion/react';

type Direction = 'up' | 'down' | 'left' | 'right' | 'none';

const LIGHT_SPEED_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
const LIGHT_SPEED_DURATION = 0.095; // 95ms light-speed snap
const LIGHT_SPEED_TEXT_DURATION = 0.085; // 85ms text snap

function getOffset(direction: Direction, distance: number) {
  switch (direction) {
    case 'up':
      return { x: 0, y: distance };
    case 'down':
      return { x: 0, y: -distance };
    case 'left':
      return { x: distance, y: 0 };
    case 'right':
      return { x: -distance, y: 0 };
    default:
      return { x: 0, y: 0 };
  }
}

export interface FastScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  direction?: Direction;
  distance?: number;
  delay?: number;
  scale?: number;
  id?: string;
}

export function FastScrollReveal({
  children,
  className = '',
  direction = 'up',
  distance = 12,
  delay = 0,
  scale = 0.988,
  id,
}: FastScrollRevealProps) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return (
      <div id={id} className={className}>
        {children}
      </div>
    );
  }

  const offset = getOffset(direction, distance);

  return (
    <motion.div
      id={id}
      initial={{ opacity: 0, x: offset.x, y: offset.y, scale }}
      whileInView={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      viewport={{ once: false, amount: 'some' }}
      transition={{
        duration: LIGHT_SPEED_DURATION,
        delay: Math.min(delay, 0.06),
        ease: LIGHT_SPEED_EASE,
      }}
      style={{ willChange: 'transform, opacity' }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export interface FastScrollTextProps {
  children: React.ReactNode;
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'span' | 'div';
  className?: string;
  direction?: Direction;
  distance?: number;
  delay?: number;
  style?: React.CSSProperties;
  id?: string;
}

export function FastScrollText({
  children,
  as = 'div',
  className = '',
  direction = 'up',
  distance = 8,
  delay = 0,
  style,
  id,
}: FastScrollTextProps) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    const Tag = as;
    return (
      <Tag id={id} style={style} className={className}>
        {children}
      </Tag>
    );
  }

  const offset = getOffset(direction, distance);
  const MotionTag = motion[as];

  return (
    <MotionTag
      id={id}
      initial={{ opacity: 0, x: offset.x, y: offset.y }}
      whileInView={{ opacity: 1, x: 0, y: 0 }}
      viewport={{ once: false, amount: 'some' }}
      transition={{
        duration: LIGHT_SPEED_TEXT_DURATION,
        delay: Math.min(delay, 0.045),
        ease: LIGHT_SPEED_EASE,
      }}
      style={{ ...style, willChange: 'transform, opacity' }}
      className={className}
    >
      {children}
    </MotionTag>
  );
}
