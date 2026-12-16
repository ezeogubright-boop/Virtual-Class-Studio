// components/studio/TeachingBoardTab.tsx
'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Film,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Presentation,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { BoardState, StudioResource } from './types';

interface TeachingBoardTabProps {
  classroomId: number;
  isInstructor: boolean;
  resources: StudioResource[];
  boardState: BoardState;
  onUploadResource: (file: File) => Promise<void>;
  onUpdateBoardState: (patch: Partial<BoardState>) => void;
}

export function TeachingBoardTab({
  isInstructor,
  resources,
  boardState,
  onUploadResource,
  onUpdateBoardState,
}: TeachingBoardTabProps) {
  const [fullscreen, setFullscreen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const activeResource =
    resources.find((r) => r.id === boardState.activeResourceId) || resources[0] || null;

  // Synchronize video playback state for students
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || isInstructor || !activeResource || activeResource.resourceType !== 'video') {
      return;
    }
    if (Math.abs(vid.currentTime - boardState.videoTimeSeconds) > 1.5) {
      vid.currentTime = boardState.videoTimeSeconds;
    }
    if (boardState.videoPlaying && vid.paused) {
      vid.play().catch(() => {});
    } else if (!boardState.videoPlaying && !vid.paused) {
      vid.pause();
    }
  }, [boardState.videoTimeSeconds, boardState.videoPlaying, isInstructor, activeResource]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await onUploadResource(file);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const fileUrl = activeResource ? `/api/v1/resources/${activeResource.id}/file` : '';
  const pdfSrc = activeResource
    ? `${fileUrl}#page=${boardState.currentPage}&zoom=${boardState.zoomLevel}`
    : '';

  const content = (
    <div
      className={`flex flex-col ${
        fullscreen
          ? 'fixed inset-0 z-50 bg-[#0E0F13] p-4 sm:p-6'
          : 'h-full'
      }`}
    >
      {/* Board Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isInstructor && resources.length > 0 && (
            <select
              value={activeResource?.id ? String(activeResource.id) : ''}
              onChange={(e) =>
                onUpdateBoardState({
                  activeResourceId: Number(e.target.value),
                  currentPage: 1,
                  videoTimeSeconds: 0,
                  videoPlaying: false,
                })
              }
              className="w-full max-w-[200px] min-h-[38px] lg:min-h-[32px] px-2.5 py-1.5 rounded-xl bg-[#181922] text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            >
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          )}
          {!isInstructor && activeResource && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F5F5F7] truncate max-w-[200px]">
              <Presentation className="w-3.5 h-3.5 text-[#8B7CFF] shrink-0" />
              <span className="truncate">{activeResource.title}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isInstructor && (
            <>
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 min-h-[38px] lg:min-h-[30px] px-3 py-1.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-[11px] font-semibold hover:bg-[#9D90FF]"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? 'Uploading...' : 'Present File'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,image/*,video/mp4,video/webm"
                onChange={handleFileChange}
                className="hidden"
              />
            </>
          )}
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className="min-h-[38px] min-w-[38px] lg:min-h-[30px] lg:min-w-[30px] inline-flex items-center justify-center rounded-xl bg-[#181922] text-[#A0A1AD] hover:text-[#F5F5F7]"
            title="Toggle fullscreen board"
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Synchronized Presentation Toolbar */}
      {activeResource && (
        <div className="px-3 py-2 rounded-xl bg-[#14151B] flex flex-wrap items-center justify-between gap-2 text-xs text-[#A0A1AD]">
          {activeResource.resourceType === 'pdf' ? (
            <div className="flex items-center gap-1.5">
              {isInstructor && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBoardState({ currentPage: Math.max(1, boardState.currentPage - 1) })
                  }
                  className="p-1.5 rounded-lg bg-[#1E202B] hover:text-[#F5F5F7]"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              )}
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[11px]">
                <FileText className="w-3 h-3 text-[#8B7CFF]" />
                Page {boardState.currentPage}
              </span>
              {isInstructor && (
                <button
                  type="button"
                  onClick={() => onUpdateBoardState({ currentPage: boardState.currentPage + 1 })}
                  className="p-1.5 rounded-lg bg-[#1E202B] hover:text-[#F5F5F7]"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11px] capitalize">
              {activeResource.resourceType === 'video' ? (
                <Film className="w-3.5 h-3.5 text-[#8B7CFF]" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5 text-[#8B7CFF]" />
              )}
              {activeResource.resourceType}
            </span>
          )}

          <div className="flex items-center gap-1.5">
            {isInstructor && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBoardState({ zoomLevel: Math.max(50, boardState.zoomLevel - 15) })
                  }
                  className="p-1.5 rounded-lg bg-[#1E202B] hover:text-[#F5F5F7]"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono tabular-nums text-[11px] px-1">{boardState.zoomLevel}%</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBoardState({ zoomLevel: Math.min(250, boardState.zoomLevel + 15) })
                  }
                  className="p-1.5 rounded-lg bg-[#1E202B] hover:text-[#F5F5F7]"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBoardState({
                      zoomLevel: 100,
                      fitMode: boardState.fitMode === 'contain' ? 'width' : 'contain',
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#1E202B] text-[11px] hover:text-[#F5F5F7]"
                >
                  Fit
                </button>
              </>
            )}
            {!isInstructor && (
              <span className="font-mono tabular-nums text-[11px]">
                Synced · {boardState.zoomLevel}%
              </span>
            )}
          </div>
        </div>
      )}

      {/* Presentation Canvas */}
      <div className="flex-1 min-h-[280px] mt-3 rounded-2xl bg-[#0E0F13] overflow-auto flex items-center justify-center p-2">
        {!activeResource ? (
          <div className="text-center p-6 max-w-xs">
            <div className="w-11 h-11 rounded-2xl bg-[#181922] text-[#8B7CFF] flex items-center justify-center mx-auto mb-3">
              <Presentation className="w-5 h-5" />
            </div>
            <p className="text-xs font-medium text-[#A0A1AD]">No teaching material presented yet</p>
            <p className="text-[11px] text-[#71727F] mt-1 leading-relaxed">
              {isInstructor
                ? 'Upload a PDF, image, GIF, or video to synchronize with students.'
                : 'Materials shared by your instructor will appear here automatically.'}
            </p>
          </div>
        ) : activeResource.resourceType === 'pdf' ? (
          <iframe
            key={pdfSrc}
            src={pdfSrc}
            title={activeResource.title}
            className="w-full h-full min-h-[360px] rounded-xl bg-[#14151B]"
          />
        ) : activeResource.resourceType === 'video' ? (
          <video
            ref={videoRef}
            src={fileUrl}
            controls={isInstructor}
            onPlay={() =>
              isInstructor &&
              onUpdateBoardState({
                videoPlaying: true,
                videoTimeSeconds: Math.floor(videoRef.current?.currentTime || 0),
              })
            }
            onPause={() =>
              isInstructor &&
              onUpdateBoardState({
                videoPlaying: false,
                videoTimeSeconds: Math.floor(videoRef.current?.currentTime || 0),
              })
            }
            onSeeked={() =>
              isInstructor &&
              onUpdateBoardState({
                videoTimeSeconds: Math.floor(videoRef.current?.currentTime || 0),
              })
            }
            className="max-w-full max-h-full rounded-xl"
          />
        ) : (
          <img
            src={fileUrl}
            alt={activeResource.title}
            referrerPolicy="no-referrer"
            style={{
              transform: `scale(${boardState.zoomLevel / 100})`,
              transformOrigin: 'center',
            }}
            className={`transition-transform duration-150 rounded-xl ${
              boardState.fitMode === 'contain' ? 'max-w-full max-h-full object-contain' : 'w-full'
            }`}
          />
        )}
      </div>
    </div>
  );

  return content;
}
