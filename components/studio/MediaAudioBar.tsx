// components/studio/MediaAudioBar.tsx
'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LocalTrack, Room, RoomEvent, Track, createLocalTracks } from 'livekit-client';
import { Mic, MicOff, Video, VideoOff, Volume2 } from 'lucide-react';
import { apiFetch } from '@/src/lib/api-client';
import { getNetworkProfile } from '@/src/lib/network-monitor';
import type { StudioPeer } from './types';

export interface IncomingWebRtcSignal {
  fromUserId: number;
  signal: {
    type: string;
    sdp?: RTCSessionDescriptionInit;
    candidate?: RTCIceCandidateInit;
  };
}

interface MediaAudioBarProps {
  classroomId: number;
  currentUserId: number;
  isInstructor: boolean;
  micAllowed: boolean;
  peers: StudioPeer[];
  sendWsEvent: (event: string, payload?: Record<string, unknown>, queue?: boolean) => void;
  registerSignalHandler: (handler: ((sig: IncomingWebRtcSignal) => void) | null) => void;
}

const WAVE_WEIGHTS = [0.48, 0.85, 1.0, 0.78, 0.45];

function VoiceWaveform({
  active,
  level,
  colorClass = 'bg-[#35C98A]',
}: {
  active: boolean;
  level: number;
  colorClass?: string;
}) {
  const clamped = active ? Math.min(1, Math.max(0.18, level)) : 0;

  return (
    <span
      className="inline-flex items-center gap-[2.5px] h-4 px-0.5 select-none"
      aria-label={active ? 'Speaking' : 'Silent'}
    >
      {WAVE_WEIGHTS.map((weight, idx) => {
        const scale = active
          ? Math.min(1, Math.max(0.22, 0.22 + clamped * weight * 0.92))
          : 0.16;
        return (
          <span
            key={idx}
            style={{ transform: `scaleY(${scale.toFixed(2)})` }}
            className={`w-[2.5px] h-3.5 rounded-full origin-center ${
              active
                ? `${colorClass} transition-transform duration-75`
                : 'bg-[#71727F]/45 transition-none'
            }`}
          />
        );
      })}
    </span>
  );
}

interface LiveKitTokenPayload {
  mode: 'livekit' | 'webrtc-p2p';
  url?: string;
  token?: string;
}

function tuneOpusSdp(sdp: string | undefined, targetBps: number): string | undefined {
  if (!sdp) return sdp;
  const lines = sdp.split('\r\n');
  let opusPayload: string | null = null;
  for (const line of lines) {
    const m = line.match(/^a=rtpmap:(\d+)\s+opus\/48000/i);
    if (m) {
      opusPayload = m[1];
      break;
    }
  }
  if (!opusPayload) return sdp;

  const extraParams = `minptime=10;useinbandfec=1;usedtx=1;stereo=0;sprop-stereo=0;maxaveragebitrate=${targetBps}`;
  let fmtpPatched = false;
  const patched = lines.map((line) => {
    if (line.startsWith(`a=fmtp:${opusPayload} `)) {
      fmtpPatched = true;
      const base = line
        .replace(/;?maxaveragebitrate=\d+/gi, '')
        .replace(/;?useinbandfec=\d+/gi, '')
        .replace(/;?usedtx=\d+/gi, '')
        .replace(/;?minptime=\d+/gi, '');
      return `${base};${extraParams}`;
    }
    return line;
  });

  if (!fmtpPatched) {
    const rtpmapIdx = patched.findIndex((l) => l.startsWith(`a=rtpmap:${opusPayload} `));
    if (rtpmapIdx >= 0) {
      patched.splice(rtpmapIdx + 1, 0, `a=fmtp:${opusPayload} ${extraParams}`);
    }
  }
  return patched.join('\r\n');
}

interface VadEntry {
  kind: 'local' | 'remote';
  userId: number;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  data: Uint8Array<ArrayBuffer>;
  lastVoiceMs: number;
  lastUiMs: number;
  wasSpeaking: boolean;
  lastLevel: number;
}

export const MediaAudioBar = React.memo(function MediaAudioBar({
  classroomId,
  currentUserId,
  isInstructor,
  micAllowed,
  peers,
  sendWsEvent,
  registerSignalHandler,
}: MediaAudioBarProps) {
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [audioMode, setAudioMode] = useState<'livekit' | 'webrtc-p2p'>('webrtc-p2p');
  const [mediaDevices, setMediaDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [localLevel, setLocalLevel] = useState(0);
  const [remoteLevels, setRemoteLevels] = useState<
    Record<number, { isSpeaking: boolean; level: number }>
  >({});

  const localStreamRef = useRef<MediaStream | null>(null);
  const peerConnsRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<number, RTCIceCandidateInit[]>>(new Map());
  const iceRestartTimersRef = useRef<Map<number, number>>(new Map());
  const makingOfferRef = useRef<Map<number, boolean>>(new Map());
  const signalChainRef = useRef<Promise<void>>(Promise.resolve());
  const audioModeRef = useRef<'livekit' | 'webrtc-p2p'>('webrtc-p2p');
  const tokenCacheRef = useRef<LiveKitTokenPayload | null>(null);
  const micOnRef = useRef(false);
  const camOnRef = useRef(false);

  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const livekitRoomRef = useRef<Room | null>(null);
  const audioContainerRef = useRef<HTMLDivElement | null>(null);

  // Single shared AudioContext & consolidated low-rate (~18fps) sampler across all streams
  const sharedAudioCtxRef = useRef<AudioContext | null>(null);
  const vadEntriesRef = useRef<Map<string, VadEntry>>(new Map());
  const vadTimerRef = useRef<number | null>(null);
  const lastEmitRef = useRef<number>(0);
  const lastSpeakingRef = useRef<boolean>(false);

  const getSharedAudioContext = useCallback((): AudioContext | null => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtxRef.current || sharedAudioCtxRef.current.state === 'closed') {
      sharedAudioCtxRef.current = new AudioCtx({ latencyHint: 'playback' });
    }
    if (sharedAudioCtxRef.current.state === 'suspended') {
      sharedAudioCtxRef.current.resume().catch(() => {});
    }
    return sharedAudioCtxRef.current;
  }, []);

  // Pre-fetch media token silently so clicking mic toggles audio at 0ms network delay
  useEffect(() => {
    let active = true;
    apiFetch<LiveKitTokenPayload>(`/api/v1/classrooms/${classroomId}/livekit-token`)
      .then((res) => {
        if (!active) return;
        tokenCacheRef.current = res;
        audioModeRef.current = res.mode;
        setAudioMode(res.mode);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [classroomId, micAllowed]);

  // Enumerate microphones once + listen to hardware hot-plugging
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    const refreshDevices = () => {
      navigator.mediaDevices
        .enumerateDevices()
        .then((devs) => {
          const mics = devs.filter((d) => d.kind === 'audioinput');
          setMediaDevices(mics);
          setSelectedMicId((prev) => prev || mics[0]?.deviceId || '');
        })
        .catch(() => {});
    };
    refreshDevices();
    navigator.mediaDevices.addEventListener?.('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices.removeEventListener?.('devicechange', refreshDevices);
    };
  }, []);

  const emitSpeakingState = useCallback(
    (speaking: boolean, level: number, force = false) => {
      const now = performance.now();
      const stateFlipped = speaking !== lastSpeakingRef.current;
      if (!force && !stateFlipped && (!speaking || now - lastEmitRef.current < 160)) {
        return;
      }
      lastSpeakingRef.current = speaking;
      lastEmitRef.current = now;
      setLocalSpeaking(speaking);
      setLocalLevel(speaking ? level : 0);
      sendWsEvent('media:speaking', { isSpeaking: speaking, level: speaking ? level : 0 }, false);
    },
    [sendWsEvent]
  );

  const ensureVadLoopRunning = useCallback(() => {
    if (vadTimerRef.current !== null || vadEntriesRef.current.size === 0) return;
    vadTimerRef.current = window.setInterval(() => {
      if (document.hidden || vadEntriesRef.current.size === 0) return;
      const now = performance.now();
      let remoteBatch: Record<number, { isSpeaking: boolean; level: number }> | null = null;

      for (const entry of vadEntriesRef.current.values()) {
        entry.analyser.getByteTimeDomainData(entry.data);
        let sumSq = 0;
        const arr = entry.data;
        for (let i = 0; i < arr.length; i += 2) {
          const norm = (arr[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / (arr.length / 2));
        const level = Math.min(1, Math.max(0, (rms - 0.015) / 0.14));

        if (entry.kind === 'local') {
          if (level > 0.08) {
            entry.lastVoiceMs = now;
            if (!lastSpeakingRef.current || now - entry.lastUiMs > 85) {
              entry.lastUiMs = now;
              setLocalSpeaking(true);
              setLocalLevel(level);
            }
            emitSpeakingState(true, level);
          } else if (lastSpeakingRef.current && now - entry.lastVoiceMs > 160) {
            emitSpeakingState(false, 0, true);
          }
        } else {
          if (level > 0.08) {
            entry.lastVoiceMs = now;
            if (
              !entry.wasSpeaking ||
              (now - entry.lastUiMs > 90 && Math.abs(level - entry.lastLevel) > 0.08)
            ) {
              entry.wasSpeaking = true;
              entry.lastUiMs = now;
              entry.lastLevel = level;
              if (!remoteBatch) remoteBatch = {};
              remoteBatch[entry.userId] = { isSpeaking: true, level };
            }
          } else if (entry.wasSpeaking && now - entry.lastVoiceMs > 160) {
            entry.wasSpeaking = false;
            entry.lastLevel = 0;
            if (!remoteBatch) remoteBatch = {};
            remoteBatch[entry.userId] = { isSpeaking: false, level: 0 };
          }
        }
      }

      if (remoteBatch) {
        const patch = remoteBatch;
        setRemoteLevels((prev) => ({ ...prev, ...patch }));
      }
    }, 55);
  }, [emitSpeakingState]);

  const removeVadEntry = useCallback((key: string) => {
    const existing = vadEntriesRef.current.get(key);
    if (existing) {
      try {
        existing.source.disconnect();
        existing.analyser.disconnect();
      } catch {
        // Ignore cleanup
      }
      vadEntriesRef.current.delete(key);
    }
    if (vadEntriesRef.current.size === 0 && vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
  }, []);

  const stopLocalVad = useCallback(() => {
    removeVadEntry('local');
    if (lastSpeakingRef.current) {
      emitSpeakingState(false, 0, true);
    } else {
      setLocalSpeaking(false);
      setLocalLevel(0);
    }
  }, [emitSpeakingState, removeVadEntry]);

  const registerVadStream = useCallback(
    (key: string, kind: 'local' | 'remote', userId: number, stream: MediaStream) => {
      removeVadEntry(key);
      const ctx = getSharedAudioContext();
      if (!ctx || stream.getAudioTracks().length === 0) return;

      try {
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.25;
        source.connect(analyser);

        vadEntriesRef.current.set(key, {
          kind,
          userId,
          source,
          analyser,
          data: new Uint8Array(new ArrayBuffer(analyser.fftSize)),
          lastVoiceMs: 0,
          lastUiMs: 0,
          wasSpeaking: false,
          lastLevel: 0,
        });
        ensureVadLoopRunning();
      } catch {
        // Ignore if Web Audio is blocked
      }
    },
    [ensureVadLoopRunning, getSharedAudioContext, removeVadEntry]
  );

  const startLocalVad = useCallback(
    (stream: MediaStream) => {
      registerVadStream('local', 'local', currentUserId, stream);
    },
    [currentUserId, registerVadStream]
  );

  const monitorRemoteStream = useCallback(
    (userId: number, stream: MediaStream) => {
      registerVadStream(`remote-${userId}`, 'remote', userId, stream);
    },
    [registerVadStream]
  );

  const effectiveMicOn = micOn && (isInstructor || micAllowed);

  // Enforce instructor mute restriction immediately
  useEffect(() => {
    if (!isInstructor && !micAllowed && micOn) {
      stopLocalVad();
      micOnRef.current = false;
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = false;
          t.stop();
        });
      }
      if (livekitRoomRef.current) {
        for (const pub of livekitRoomRef.current.localParticipant.audioTrackPublications.values()) {
          pub.track?.mute().catch(() => {});
        }
      }
      sendWsEvent('media:state', { micEnabled: false, cameraEnabled: false }, true);
    }
  }, [isInstructor, micAllowed, micOn, sendWsEvent, stopLocalVad]);

  const attachRemoteStream = useCallback(
    (userId: number, stream: MediaStream) => {
      const hasVideo = stream.getVideoTracks().length > 0;
      if (hasVideo && remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = stream;
      }
      if (audioContainerRef.current && stream.getAudioTracks().length > 0) {
        let audioEl = document.getElementById(`vcs-audio-${userId}`) as HTMLAudioElement | null;
        if (!audioEl) {
          audioEl = document.createElement('audio');
          audioEl.id = `vcs-audio-${userId}`;
          audioEl.autoplay = true;
          audioEl.setAttribute('playsinline', 'true');
          audioContainerRef.current.appendChild(audioEl);
        }
        if (audioEl.srcObject !== stream) {
          audioEl.srcObject = null;
          audioEl.srcObject = stream;
          audioEl.play().catch(() => {
            const resume = () => {
              audioEl?.play().catch(() => {});
              window.removeEventListener('pointerdown', resume);
            };
            window.addEventListener('pointerdown', resume, { once: true });
          });
        }
      }
      monitorRemoteStream(userId, stream);
    },
    [monitorRemoteStream]
  );

  const getTargetAudioBitrate = useCallback(() => {
    const profile = getNetworkProfile();
    return profile.tier === 'slow' ? 24_000 : profile.tier === 'moderate' ? 36_000 : 48_000;
  }, []);

  const tuneAudioSender = useCallback(
    async (pc: RTCPeerConnection) => {
      const targetBitrate = getTargetAudioBitrate();
      for (const sender of pc.getSenders()) {
        if (sender.track?.kind !== 'audio') continue;
        try {
          const params = sender.getParameters();
          if (!params.encodings || params.encodings.length === 0) {
            params.encodings = [{}];
          }
          params.encodings[0].maxBitrate = targetBitrate;
          await sender.setParameters(params);
        } catch {
          // Safely ignore on browsers that restrict setParameters
        }
      }
    },
    [getTargetAudioBitrate]
  );

  const syncStreamToPeerConn = useCallback(
    async (pc: RTCPeerConnection, stream: MediaStream | null) => {
      const senders = pc.getSenders();
      const tracks = stream ? stream.getTracks() : [];

      for (const kind of ['audio', 'video'] as const) {
        const track = tracks.find((t) => t.kind === kind) || null;
        const sender = senders.find((s) => s.track?.kind === kind);
        if (sender) {
          await sender.replaceTrack(track);
        } else if (track && stream) {
          pc.addTrack(track, stream);
        }
      }
      await tuneAudioSender(pc);
    },
    [tuneAudioSender]
  );

  const setLocalDescriptionWithOpus = useCallback(
    async (pc: RTCPeerConnection, desc: RTCSessionDescriptionInit) => {
      const tunedSdp = tuneOpusSdp(desc.sdp, getTargetAudioBitrate());
      const nextDesc: RTCSessionDescriptionInit = { type: desc.type, sdp: tunedSdp };
      await pc.setLocalDescription(nextDesc);
      return nextDesc;
    },
    [getTargetAudioBitrate]
  );

  const getOrCreatePeerConn = useCallback(
    (targetUserId: number) => {
      let pc = peerConnsRef.current.get(targetUserId);
      if (pc && pc.signalingState !== 'closed') return pc;

      pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' },
          { urls: 'stun:stun3.l.google.com:19302' },
        ],
        iceCandidatePoolSize: 6,
        bundlePolicy: 'max-bundle',
      });

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
        void tuneAudioSender(pc);
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWsEvent('webrtc:signal', {
            targetUserId,
            signal: { type: 'candidate', candidate: ev.candidate },
          });
        }
      };

      const triggerIceRestart = () => {
        if (!pc || pc.signalingState === 'closed' || pc.signalingState !== 'stable') return;
        if (typeof pc.restartIce !== 'function') return;
        pc.restartIce();
        pc.createOffer({ iceRestart: true })
          .then(async (offer) => {
            if (pc && pc.signalingState === 'stable') {
              const tuned = await setLocalDescriptionWithOpus(pc, offer);
              sendWsEvent('webrtc:signal', {
                targetUserId,
                signal: { type: 'offer', sdp: tuned },
              });
            }
          })
          .catch(() => {});
      };

      pc.oniceconnectionstatechange = () => {
        if (!pc || pc.signalingState === 'closed') return;
        const prevTimer = iceRestartTimersRef.current.get(targetUserId);
        if (prevTimer) {
          window.clearTimeout(prevTimer);
          iceRestartTimersRef.current.delete(targetUserId);
        }

        if (pc.iceConnectionState === 'failed') {
          triggerIceRestart();
        } else if (pc.iceConnectionState === 'disconnected') {
          // Wait 1.5s before restarting ICE so brief network jitters heal naturally without audio clicks
          const timer = window.setTimeout(() => {
            iceRestartTimersRef.current.delete(targetUserId);
            if (
              pc &&
              pc.signalingState !== 'closed' &&
              (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed')
            ) {
              triggerIceRestart();
            }
          }, 1500);
          iceRestartTimersRef.current.set(targetUserId, timer);
        }
      };

      pc.ontrack = (ev) => {
        if (ev.streams[0]) {
          attachRemoteStream(targetUserId, ev.streams[0]);
        } else if (ev.track) {
          attachRemoteStream(targetUserId, new MediaStream([ev.track]));
        }
      };

      peerConnsRef.current.set(targetUserId, pc);
      return pc;
    },
    [attachRemoteStream, sendWsEvent, setLocalDescriptionWithOpus, tuneAudioSender]
  );

  // Clean up disconnected peers' WebRTC & audio elements + push offers cleanly to late-joining peers
  useEffect(() => {
    const activeIds = new Set(peers.map((p) => p.userId));
    for (const [uid, pc] of peerConnsRef.current.entries()) {
      if (!activeIds.has(uid)) {
        const timer = iceRestartTimersRef.current.get(uid);
        if (timer) {
          window.clearTimeout(timer);
          iceRestartTimersRef.current.delete(uid);
        }
        pc.close();
        peerConnsRef.current.delete(uid);
        pendingIceRef.current.delete(uid);
        removeVadEntry(`remote-${uid}`);
        document.getElementById(`vcs-audio-${uid}`)?.remove();
      }
    }

    if (
      audioModeRef.current === 'webrtc-p2p' &&
      (micOnRef.current || camOnRef.current) &&
      localStreamRef.current
    ) {
      for (const peer of peers) {
        if (peer.userId === currentUserId) continue;
        const existingPc = peerConnsRef.current.get(peer.userId);
        if (
          !existingPc ||
          existingPc.iceConnectionState === 'failed' ||
          existingPc.signalingState === 'closed'
        ) {
          if (existingPc && existingPc.signalingState !== 'closed') {
            existingPc.close();
          }
          peerConnsRef.current.delete(peer.userId);
          const pc = getOrCreatePeerConn(peer.userId);
          makingOfferRef.current.set(peer.userId, true);
          pc.createOffer()
            .then(async (offer) => {
              const tuned = await setLocalDescriptionWithOpus(pc, offer);
              sendWsEvent('webrtc:signal', {
                targetUserId: peer.userId,
                signal: { type: 'offer', sdp: tuned },
              });
            })
            .catch(() => {})
            .finally(() => {
              makingOfferRef.current.set(peer.userId, false);
            });
        }
      }
    }
  }, [
    currentUserId,
    getOrCreatePeerConn,
    peers,
    removeVadEntry,
    sendWsEvent,
    setLocalDescriptionWithOpus,
  ]);

  // Sequential zero-drop WebRTC signaling processor (handles ICE buffering & glare rollback)
  useEffect(() => {
    const handleSignal = (incoming: IncomingWebRtcSignal) => {
      if (audioModeRef.current !== 'webrtc-p2p') return;
      signalChainRef.current = signalChainRef.current
        .then(async () => {
          const { fromUserId, signal } = incoming;
          const pc = getOrCreatePeerConn(fromUserId);

          if (signal.type === 'offer' && signal.sdp) {
            const polite = currentUserId < fromUserId;
            const offerCollision =
              Boolean(makingOfferRef.current.get(fromUserId)) || pc.signalingState !== 'stable';
            if (offerCollision && !polite) return;
            if (offerCollision && polite) {
              await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
            }
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            const queued = pendingIceRef.current.get(fromUserId) || [];
            pendingIceRef.current.delete(fromUserId);
            for (const c of queued) {
              await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }
            const answer = await pc.createAnswer();
            const tuned = await setLocalDescriptionWithOpus(pc, answer);
            sendWsEvent('webrtc:signal', {
              targetUserId: fromUserId,
              signal: { type: 'answer', sdp: tuned },
            });
          } else if (signal.type === 'answer' && signal.sdp) {
            if (pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
              const queued = pendingIceRef.current.get(fromUserId) || [];
              pendingIceRef.current.delete(fromUserId);
              for (const c of queued) {
                await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
              }
            }
          } else if (signal.type === 'candidate' && signal.candidate) {
            if (pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(signal.candidate)).catch(() => {});
            } else {
              const list = pendingIceRef.current.get(fromUserId) || [];
              list.push(signal.candidate);
              pendingIceRef.current.set(fromUserId, list);
            }
          }
        })
        .catch(() => {});
    };

    registerSignalHandler(handleSignal);
    return () => registerSignalHandler(null);
  }, [currentUserId, getOrCreatePeerConn, registerSignalHandler, sendWsEvent, setLocalDescriptionWithOpus]);

  const toggleMedia = async (nextMic: boolean, nextCam: boolean) => {
    setMediaError(null);
    if (!isInstructor && nextMic && !micAllowed) {
      setMediaError('Microphone requires instructor permission.');
      return;
    }

    try {
      const tokenInfo =
        tokenCacheRef.current ||
        (await apiFetch<LiveKitTokenPayload>(`/api/v1/classrooms/${classroomId}/livekit-token`));
      tokenCacheRef.current = tokenInfo;
      audioModeRef.current = tokenInfo.mode;
      setAudioMode(tokenInfo.mode);

      if (tokenInfo.mode === 'livekit' && tokenInfo.url && tokenInfo.token) {
        let room = livekitRoomRef.current;
        if (!room) {
          room = new Room({
            adaptiveStream: true,
            dynacast: true,
            publishDefaults: { dtx: true, red: true },
          });
          room.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => {
            const el = track.attach();
            if (track.kind === 'audio' && audioContainerRef.current) {
              const uid = Number(participant.identity);
              if (Number.isInteger(uid)) {
                document.getElementById(`vcs-lk-audio-${uid}`)?.remove();
                el.id = `vcs-lk-audio-${uid}`;
              }
              el.setAttribute('playsinline', 'true');
              audioContainerRef.current.appendChild(el);
              if (Number.isInteger(uid)) {
                monitorRemoteStream(uid, new MediaStream([track.mediaStreamTrack]));
              }
            } else if (track.kind === 'video' && remoteVideoRef.current) {
              remoteVideoRef.current.srcObject = new MediaStream([track.mediaStreamTrack]);
            }
          });
          room.on(RoomEvent.TrackUnsubscribed, (track, _pub, participant) => {
            track.detach().forEach((el) => el.remove());
            const uid = Number(participant.identity);
            if (Number.isInteger(uid) && track.kind === 'audio') {
              removeVadEntry(`remote-${uid}`);
            }
          });
          room.on(RoomEvent.Disconnected, () => {
            livekitRoomRef.current = null;
          });
          await room.connect(tokenInfo.url, tokenInfo.token);
          livekitRoomRef.current = room;
        }

        // Mute or unpublish stale local tracks cleanly before publishing new ones
        for (const pub of room.localParticipant.trackPublications.values()) {
          if (pub.track) {
            await room.localParticipant.unpublishTrack(pub.track).catch(() => {});
            pub.track.stop();
          }
        }

        if (nextMic || nextCam) {
          const tracks = await createLocalTracks({
            audio: nextMic
              ? {
                  deviceId: selectedMicId || undefined,
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                }
              : false,
            video: nextCam,
          });
          for (const t of tracks) {
            await room.localParticipant.publishTrack(t);
          }
          if (nextMic) {
            const audioTrack = tracks.find((t) => t.kind === 'audio');
            if (audioTrack) {
              startLocalVad(new MediaStream([audioTrack.mediaStreamTrack]));
            }
          } else {
            stopLocalVad();
          }
        } else {
          stopLocalVad();
        }
      } else {
        if (nextMic || nextCam) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: nextMic
              ? {
                  deviceId: selectedMicId ? { exact: selectedMicId } : undefined,
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                  channelCount: 1,
                }
              : false,
            video: nextCam && isInstructor,
          });
          localStreamRef.current?.getTracks().forEach((t) => t.stop());
          localStreamRef.current = stream;
          if (nextCam && localVideoRef.current) {
            localVideoRef.current.srcObject = stream;
          }
          if (nextMic) {
            startLocalVad(stream);
          } else {
            stopLocalVad();
          }

          for (const peer of peers) {
            if (peer.userId === currentUserId) continue;
            const pc = getOrCreatePeerConn(peer.userId);
            await syncStreamToPeerConn(pc, stream);
            makingOfferRef.current.set(peer.userId, true);
            try {
              const offer = await pc.createOffer();
              const tuned = await setLocalDescriptionWithOpus(pc, offer);
              sendWsEvent('webrtc:signal', {
                targetUserId: peer.userId,
                signal: { type: 'offer', sdp: tuned },
              });
            } finally {
              makingOfferRef.current.set(peer.userId, false);
            }
          }
        } else {
          stopLocalVad();
          if (localStreamRef.current) {
            localStreamRef.current.getTracks().forEach((t) => t.stop());
            localStreamRef.current = null;
          }
          for (const pc of peerConnsRef.current.values()) {
            await syncStreamToPeerConn(pc, null);
          }
        }
      }

      micOnRef.current = nextMic;
      camOnRef.current = nextCam;
      setMicOn(nextMic);
      setCamOn(nextCam);
      sendWsEvent('media:state', { micEnabled: nextMic, cameraEnabled: nextCam }, true);
      if (!nextMic) {
        emitSpeakingState(false, 0, true);
      }
    } catch (err: unknown) {
      stopLocalVad();
      setMediaError(err instanceof Error ? err.message : 'Unable to access microphone/camera.');
    }
  };

  useEffect(() => {
    const peerConns = peerConnsRef.current;
    const vadEntries = vadEntriesRef.current;
    const restartTimers = iceRestartTimersRef.current;
    return () => {
      if (vadTimerRef.current !== null) {
        window.clearInterval(vadTimerRef.current);
        vadTimerRef.current = null;
      }
      restartTimers.forEach((t) => window.clearTimeout(t));
      restartTimers.clear();
      for (const entry of vadEntries.values()) {
        try {
          entry.source.disconnect();
          entry.analyser.disconnect();
        } catch {
          // Ignore
        }
      }
      vadEntries.clear();
      sharedAudioCtxRef.current?.close().catch(() => {});
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      peerConns.forEach((pc) => pc.close());
      livekitRoomRef.current?.disconnect();
    };
  }, []);

  // Live instructor voice indicator (isolated inside MediaAudioBar so parent studio never re-renders on audio pulses)
  const instructorPeer = peers.find((p) => p.isInstructor);
  const instructorMicActive = isInstructor
    ? effectiveMicOn
    : Boolean(instructorPeer?.micEnabled);
  const remoteInstVad = instructorPeer ? remoteLevels[instructorPeer.userId] : undefined;
  const instructorSpeaking = isInstructor
    ? effectiveMicOn && localSpeaking
    : Boolean(
        instructorMicActive && (instructorPeer?.isSpeaking || remoteInstVad?.isSpeaking)
      );
  const instructorLevel = isInstructor
    ? localLevel
    : Math.max(instructorPeer?.audioLevel || 0, remoteInstVad?.level || 0);

  return (
    <div className="flex flex-wrap items-center gap-2" data-audio-mode={audioMode}>
      <div ref={audioContainerRef} className="hidden" />

      {isInstructor || micAllowed ? (
        <button
          type="button"
          onClick={() => toggleMedia(!effectiveMicOn, camOn)}
          className={`inline-flex items-center gap-1.5 min-h-[40px] lg:min-h-[32px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
            effectiveMicOn
              ? 'bg-[#35C98A]/18 text-[#35C98A]'
              : 'bg-[#1B1C24] text-[#A0A1AD] hover:text-[#F5F5F7]'
          }`}
        >
          {effectiveMicOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          <span>{effectiveMicOn ? 'Mic Live' : 'Mic Off'}</span>
          {effectiveMicOn && (
            <VoiceWaveform active={localSpeaking} level={localLevel} colorClass="bg-[#35C98A]" />
          )}
        </button>
      ) : (
        <span className="inline-flex items-center gap-1.5 min-h-[40px] lg:min-h-[32px] px-3 py-1.5 rounded-xl bg-[#181922] text-[11px] text-[#71727F]">
          <MicOff className="w-3 h-3" />
          <span className="hidden sm:inline">Muted by Instructor</span>
          <span className="sm:hidden">Muted</span>
        </span>
      )}

      {!isInstructor && instructorMicActive && (
        <div
          className={`inline-flex items-center gap-2 min-h-[36px] lg:min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-medium transition-colors ${
            instructorSpeaking ? 'bg-[#35C98A]/16 text-[#35C98A]' : 'bg-[#181922] text-[#A0A1AD]'
          }`}
        >
          <Volume2 className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate max-w-[120px]">
            {instructorSpeaking
              ? `${instructorPeer?.userName || 'Instructor'} talking`
              : `${instructorPeer?.userName || 'Instructor'} mic live`}
          </span>
          <VoiceWaveform
            active={instructorSpeaking}
            level={instructorLevel}
            colorClass="bg-[#35C98A]"
          />
        </div>
      )}

      {isInstructor && (
        <button
          type="button"
          onClick={() => toggleMedia(effectiveMicOn, !camOn)}
          className={`inline-flex items-center justify-center min-h-[40px] min-w-[40px] lg:min-h-[32px] lg:min-w-[32px] px-2.5 py-1.5 rounded-xl text-xs transition-colors ${
            camOn
              ? 'bg-[#8B7CFF]/18 text-[#8B7CFF]'
              : 'bg-[#1B1C24] text-[#A0A1AD] hover:text-[#F5F5F7]'
          }`}
          title="Toggle optional instructor camera"
        >
          {camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
        </button>
      )}

      {mediaDevices.length > 1 && (isInstructor || micAllowed) && (
        <select
          value={selectedMicId || ''}
          onChange={(e) => setSelectedMicId(e.target.value)}
          className="hidden xl:block max-w-[140px] px-2.5 py-1.5 rounded-xl bg-[#181922] text-[11px] text-[#A0A1AD] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
          aria-label="Select microphone"
        >
          {mediaDevices.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || 'Microphone'}
            </option>
          ))}
        </select>
      )}

      {mediaError && (
        <span className="text-[11px] text-[#F06C79] truncate max-w-[180px]">{mediaError}</span>
      )}

      {(camOn || peers.some((p) => p.cameraEnabled && p.isInstructor)) && (
        <div className="fixed bottom-20 lg:bottom-4 left-3 lg:left-4 z-40 w-40 sm:w-44 h-24 sm:h-28 rounded-2xl overflow-hidden bg-[#101116] shadow-2xl">
          <video
            ref={isInstructor ? localVideoRef : remoteVideoRef}
            autoPlay
            muted={isInstructor}
            playsInline
            className="w-full h-full object-cover"
          />
        </div>
      )}
    </div>
  );
});
