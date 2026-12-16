// components/studio/FileExplorer.tsx
'use client';

import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FilePlus,
  Folder,
  FolderPlus,
  Pencil,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ProjectFileItem } from './types';

interface FileExplorerProps {
  files: ProjectFileItem[];
  activePath: string;
  canEdit: boolean;
  className?: string;
  onSelectFile: (path: string) => void;
  onCreateFile: (path: string, isFolder: boolean, content?: string) => Promise<void>;
  onRenameFile: (fileId: number, newPath: string) => Promise<void>;
  onDeleteFile: (fileId: number) => Promise<void>;
}

export function FileExplorer({
  files,
  activePath,
  canEdit,
  className,
  onSelectFile,
  onCreateFile,
  onRenameFile,
  onDeleteFile,
}: FileExplorerProps) {
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [creatingMode, setCreatingMode] = useState<'file' | 'folder' | null>(null);
  const [newPathInput, setNewPathInput] = useState('');
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const uploadRef = useRef<HTMLInputElement>(null);

  const visibleFiles = files.filter(
    (f) => !search.trim() || f.path.toLowerCase().includes(search.toLowerCase())
  );

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPathInput.trim() || !creatingMode) return;
    await onCreateFile(newPathInput.trim(), creatingMode === 'folder', '');
    setNewPathInput('');
    setCreatingMode(null);
  };

  const handleRenameSubmit = async (e: React.FormEvent, fileId: number) => {
    e.preventDefault();
    if (!renameInput.trim()) return;
    await onRenameFile(fileId, renameInput.trim());
    setRenamingId(null);
  };

  const handleUploadCode = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await onCreateFile(file.name, false, text);
    e.target.value = '';
  };

  const isHiddenByCollapsedFolder = (item: ProjectFileItem) => {
    if (!item.parentPath) return false;
    const parts = item.parentPath.split('/');
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      if (collapsed[acc]) return true;
    }
    return false;
  };

  return (
    <div
      className={
        className ??
        'w-full lg:w-56 shrink-0 bg-[#101116] flex flex-col select-none min-h-0'
      }
    >
      <div className="px-3 py-2.5 bg-[#12131A] flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A0A1AD]">
          Explorer
        </span>
        {canEdit && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setCreatingMode('file');
                setNewPathInput('');
              }}
              title="New file"
              className="min-h-[36px] min-w-[36px] lg:min-h-[28px] lg:min-w-[28px] inline-flex items-center justify-center rounded-lg text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/5"
            >
              <FilePlus className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatingMode('folder');
                setNewPathInput('');
              }}
              title="New folder"
              className="min-h-[36px] min-w-[36px] lg:min-h-[28px] lg:min-w-[28px] inline-flex items-center justify-center rounded-lg text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/5"
            >
              <FolderPlus className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              title="Upload code file"
              className="min-h-[36px] min-w-[36px] lg:min-h-[28px] lg:min-w-[28px] inline-flex items-center justify-center rounded-lg text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/5"
            >
              <Upload className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
            </button>
            <input
              ref={uploadRef}
              type="file"
              accept=".html,.css,.js,.jsx,.ts,.tsx,.json,.py,.java,.kt,.php,.sql,.md,.txt"
              onChange={handleUploadCode}
              className="hidden"
            />
          </div>
        )}
      </div>

      {/* File search */}
      <div className="p-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#71727F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter files..."
            className="w-full min-h-[40px] lg:min-h-[32px] pl-8 pr-2.5 py-1.5 rounded-xl bg-[#181922] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
          />
        </div>
      </div>

      {creatingMode && (
        <form onSubmit={handleCreateSubmit} className="mx-2.5 mb-2 p-2.5 rounded-xl bg-[#16171F] space-y-2">
          <input
            type="text"
            autoFocus
            value={newPathInput}
            onChange={(e) => setNewPathInput(e.target.value)}
            placeholder={creatingMode === 'folder' ? 'src/utils' : 'src/helper.ts'}
            className="w-full min-h-[38px] lg:min-h-[30px] px-2.5 py-1 rounded-lg bg-[#0E0F13] text-xs font-mono text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setCreatingMode(null)}
              className="min-h-[34px] lg:min-h-[26px] text-[11px] text-[#71727F] hover:text-[#F5F5F7] px-2.5 py-1 rounded-lg bg-[#1E202B]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[34px] lg:min-h-[26px] text-[11px] bg-[#8B7CFF] text-[#0E0F13] font-semibold px-3 py-1 rounded-lg"
            >
              Create
            </button>
          </div>
        </form>
      )}

      {/* File tree list */}
      <div className="flex-1 overflow-y-auto py-1 px-2 space-y-1">
        {visibleFiles.map((item) => {
          if (!search && isHiddenByCollapsedFolder(item)) return null;
          const depth = item.path.split('/').length - 1;
          const isSelected = item.path === activePath && !item.isFolder;
          const isCollapsed = collapsed[item.path];

          if (renamingId === item.id) {
            return (
              <form
                key={item.id}
                onSubmit={(e) => handleRenameSubmit(e, item.id)}
                className="px-1 py-1"
              >
                <input
                  type="text"
                  autoFocus
                  value={renameInput}
                  onChange={(e) => setRenameInput(e.target.value)}
                  onBlur={() => setRenamingId(null)}
                  className="w-full min-h-[38px] lg:min-h-[30px] px-2.5 py-1 rounded-lg bg-[#0E0F13] text-xs font-mono text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                />
              </form>
            );
          }

          return (
            <div
              key={item.id}
              style={{ paddingLeft: `${10 + depth * 12}px` }}
              className={`group flex items-center justify-between gap-1.5 pr-2 py-2 lg:py-1.5 min-h-[44px] lg:min-h-[32px] rounded-xl text-xs cursor-pointer transition-colors ${
                isSelected
                  ? 'bg-[#8B7CFF]/15 text-[#F5F5F7]'
                  : 'text-[#A0A1AD] hover:bg-white/[0.04] hover:text-[#F5F5F7]'
              }`}
              onClick={() => {
                if (item.isFolder) {
                  setCollapsed((prev) => ({ ...prev, [item.path]: !prev[item.path] }));
                } else {
                  onSelectFile(item.path);
                }
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                {item.isFolder ? (
                  <>
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-[#71727F] shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-[#71727F] shrink-0" />
                    )}
                    <Folder className="w-4 h-4 lg:w-3.5 lg:h-3.5 text-[#6B8CFF] shrink-0" />
                  </>
                ) : (
                  <FileCode2
                    className={`w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0 ${
                      isSelected ? 'text-[#8B7CFF]' : 'text-[#71727F]'
                    }`}
                  />
                )}
                <span className="truncate font-mono text-xs lg:text-[11.5px]">{item.name}</span>
              </div>

              {canEdit && (
                <div className="flex lg:hidden lg:group-hover:flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenamingId(item.id);
                      setRenameInput(item.path);
                    }}
                    className="p-2 lg:p-1 rounded-lg text-[#71727F] hover:text-[#F5F5F7] hover:bg-white/5"
                    title="Rename"
                  >
                    <Pencil className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteFile(item.id);
                    }}
                    className="p-2 lg:p-1 rounded-lg text-[#71727F] hover:text-[#F06C79] hover:bg-white/5"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
