// components/studio/types.ts
export interface StudioProject {
  id: number;
  classroomId: number;
  name: string;
  framework: string;
  activeFilePath: string;
  yjsStateBase64: string | null;
}

export interface ProjectFileItem {
  id: number;
  projectId: number;
  path: string;
  name: string;
  isFolder: boolean;
  parentPath: string;
  language: string;
  content: string;
  updatedAt?: string;
}

export interface StudioParticipant {
  id: number;
  userId: number;
  name: string;
  email: string;
  avatarUrl: string | null;
  membershipStatus: string;
  micAllowed: boolean;
  canEditCode: boolean;
  questionAllowed: boolean;
  isOnline: boolean;
  attendanceStatus: string;
}

export interface StudioResource {
  id: number;
  classroomId: number;
  title: string;
  fileName: string;
  mimeType: string;
  resourceType: 'pdf' | 'image' | 'video' | 'gif' | 'other';
  sizeBytes: number;
  allowDownload: boolean;
  createdAt: string;
}

export interface BoardState {
  classroomId: number;
  activeResourceId: number | null;
  currentPage: number;
  totalPages: number;
  zoomLevel: number;
  fitMode: string;
  videoTimeSeconds: number;
  videoPlaying: boolean;
}

export interface QuestionPermissionState {
  classroomId: number;
  writtenEnabled: boolean;
  voiceEnabled: boolean;
  windowMode: 'open' | 'timed' | 'closed' | 'selective';
  windowExpiresAt: string | null;
  durationSeconds: number;
  allowedUserIds: number[];
}

export interface StudioQuestionReply {
  id: number;
  questionId: number;
  authorId: number;
  authorName: string;
  authorRole: string;
  body: string;
  createdAt: string;
}

export interface StudioQuestion {
  id: number;
  classroomId: number;
  authorId: number;
  authorName: string;
  authorRole?: string;
  authorAvatar: string | null;
  type: 'written' | 'voice';
  title: string;
  body: string;
  fileRef: string;
  screenshotPath: string | null;
  voiceNotePath: string | null;
  voiceDurationSeconds: number;
  status: 'pending' | 'in_progress' | 'answered' | 'archived';
  isPinned: boolean;
  responseText: string | null;
  replies?: StudioQuestionReply[];
  createdAt: string;
}

export interface ChatEmojiReaction {
  emoji: string;
  count: number;
  userIds: number[];
  userNames: string[];
}

export interface StudioChatMessage {
  id: number;
  userId: number;
  userName: string;
  userRole: string;
  message: string;
  messageType?: 'message' | 'question' | 'announcement';
  replyToId?: number | null;
  replyTo?: {
    id: number;
    userId: number;
    userName: string;
    userRole: string;
    message: string;
    messageType?: string;
  } | null;
  reactions?: ChatEmojiReaction[];
  isAnnouncement: boolean;
  createdAt: string;
}

export interface StudioReaction {
  id: number;
  type: string;
  userId: number;
  userName: string;
  isActive: boolean;
}

export interface TerminalLogEntry {
  id: string;
  level: 'info' | 'warn' | 'error' | 'stdout' | 'cmd';
  text: string;
  timestamp: string;
}

export interface StudioPeer {
  userId: number;
  userName: string;
  userRole?: string;
  isInstructor: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  isSpeaking?: boolean;
  audioLevel?: number;
}

export interface CursorUpdate {
  filePath: string;
  lineNumber: number;
  column: number;
  authorName?: string;
}
